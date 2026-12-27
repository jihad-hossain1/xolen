use crate::error::XolenResult;
use crate::services::ssh_shell::SshHostExecOptions;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::error::XolenError;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::collections::HashMap;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::io::{Read, Write};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::{mpsc, Arc, Mutex};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::time::{Duration, Instant};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
const AUTH_WATCH_WINDOW: Duration = Duration::from_secs(12);
const PTY_BATCH_MAX_BYTES: usize = 64 * 1024;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const PTY_BATCH_INTERVAL: Duration = Duration::from_millis(16);

/// Truncates `buf` from the front so its length is at most `max_bytes`
/// without ever slicing inside a multi-byte UTF-8 character.
pub fn truncate_tail_utf8(buf: &mut String, max_bytes: usize) {
    if buf.len() <= max_bytes {
        return;
    }
    let mut cut = buf.len() - max_bytes;
    while cut < buf.len() && !buf.is_char_boundary(cut) {
        cut += 1;
    }
    buf.drain(..cut);
}

/// Decodes a streaming byte chunk into UTF-8, carrying any incomplete trailing
/// multi-byte sequence into `carry` for the next read so glyphs are never split.
pub fn decode_utf8_stream_chunk(carry: &mut Vec<u8>, incoming: &[u8]) -> String {
    let mut combined = if carry.is_empty() {
        incoming.to_vec()
    } else {
        let mut buf = Vec::with_capacity(carry.len() + incoming.len());
        buf.extend_from_slice(carry);
        buf.extend_from_slice(incoming);
        carry.clear();
        buf
    };

    let mut out = String::with_capacity(combined.len());
    let mut start = 0usize;
    while start < combined.len() {
        match std::str::from_utf8(&combined[start..]) {
            Ok(valid) => {
                out.push_str(valid);
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    // SAFETY: `from_utf8` verified this prefix is valid UTF-8.
                    let prefix = unsafe {
                        std::str::from_utf8_unchecked(&combined[start..start + valid_up_to])
                    };
                    out.push_str(prefix);
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        start += valid_up_to + invalid_len;
                    }
                    None => {
                        // Incomplete multi-byte sequence at the end of the chunk; save for next read.
                        carry.extend_from_slice(&combined[start + valid_up_to..]);
                        break;
                    }
                }
            }
        }
    }
    combined.clear();
    out
}

/// Returns `true` only when the last non-empty line looks like an actual
/// OpenSSH password prompt (preventing false positives in build logs/errors).
pub fn looks_like_ssh_password_prompt(tail: &str) -> bool {
    let Some(last_line) = tail
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
    else {
        return false;
    };
    let lower = last_line.to_lowercase();
    if lower == "password:" {
        return true;
    }
    lower.ends_with("'s password:")
        || ((lower.starts_with("password for ") || lower.starts_with("enter password for "))
            && lower.ends_with(':'))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    child: Box<dyn Child + Send + Sync>,
}

#[cfg(any(target_os = "android", target_os = "ios"))]
enum RusshPtyCmd {
    Data(Vec<u8>),
    Resize(u16, u16),
    Close,
}

#[derive(Default)]
pub struct PtyManager {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
    #[cfg(any(target_os = "android", target_os = "ios"))]
    android_sessions: std::sync::Arc<
        std::sync::Mutex<std::collections::HashMap<String, tokio::sync::mpsc::UnboundedSender<RusshPtyCmd>>>,
    >,
}

impl PtyManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start_local<F, E>(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
        cwd: Option<String>,
        on_data: F,
        on_exit: E,
    ) -> XolenResult<()>
    where
        F: Fn(String) + Send + 'static,
        E: Fn(i32) + Send + 'static,
    {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let _ = (session_id, cols, rows, cwd, on_data, on_exit);
            Err(crate::error::XolenError::InvalidArgument(
                "Local PTY terminal is not available on Android".to_string(),
            ))
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let mut cmd = build_local_shell_command();
            if let Some(dir) = cwd {
                if !dir.trim().is_empty() {
                    cmd.cwd(dir.trim());
                }
            } else {
                cmd.cwd(crate::platform::app_home_dir());
            }
            cmd.env("TERM", "xterm-256color");
            self.spawn_pty(session_id, cols, rows, cmd, None, None, on_data, on_exit)
        }
    }

    pub fn start_ssh<F, E>(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
        opts: SshHostExecOptions,
        startup_command: Option<String>,
        on_data: F,
        on_exit: E,
    ) -> XolenResult<()>
    where
        F: Fn(String) + Send + 'static,
        E: Fn(i32) + Send + 'static,
    {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            use russh::ChannelMsg;
            use std::sync::Arc;
            let _ = self.close(&session_id);

            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<RusshPtyCmd>();
            {
                let mut map = self.android_sessions.lock().map_err(|_| {
                    crate::error::XolenError::CommandFailed("PTY session lock poisoned".to_string())
                })?;
                map.insert(session_id.clone(), tx);
            }

            let sessions_ref = Arc::clone(&self.android_sessions);
            let sid = session_id.clone();

            tokio::spawn(async move {
                let mut exit_code: i32 = 0;
                match crate::services::sftp_client::connect_ssh_session(&opts).await {
                    Ok(handle) => match handle.channel_open_session().await {
                        Ok(mut channel) => {
                            let c = cols.max(20) as u32;
                            let r = rows.max(5) as u32;
                            if let Err(e) = channel
                                .request_pty(true, "xterm-256color", c, r, 0, 0, &[])
                                .await
                            {
                                on_data(format!("\r\n\x1b[31mPTY request failed: {e}\x1b[0m\r\n"));
                                exit_code = -1;
                            } else if let Err(e) = channel.request_shell(true).await {
                                on_data(format!("\r\n\x1b[31mShell request failed: {e}\x1b[0m\r\n"));
                                exit_code = -1;
                            } else {
                                if let Some(startup) = startup_command {
                                    let trimmed = startup.trim();
                                    if !trimmed.is_empty() {
                                        let _ = channel.data(format!("{trimmed}\n").as_bytes()).await;
                                    }
                                }
                                let mut utf8_carry: Vec<u8> = Vec::with_capacity(4);
                                let mut out_buf = String::new();
                                let mut flush_tick = tokio::time::interval(
                                    std::time::Duration::from_millis(20),
                                );
                                flush_tick.set_missed_tick_behavior(
                                    tokio::time::MissedTickBehavior::Skip,
                                );
                                loop {
                                    tokio::select! {
                                        msg = channel.wait() => {
                                            match msg {
                                                Some(ChannelMsg::Data { data }) => {
                                                    let decoded = decode_utf8_stream_chunk(&mut utf8_carry, &data);
                                                    out_buf.push_str(&decoded);
                                                    if out_buf.len() >= PTY_BATCH_MAX_BYTES {
                                                        on_data(std::mem::take(&mut out_buf));
                                                    }
                                                }
                                                Some(ChannelMsg::ExtendedData { data, .. }) => {
                                                    let decoded = decode_utf8_stream_chunk(&mut utf8_carry, &data);
                                                    out_buf.push_str(&decoded);
                                                    if out_buf.len() >= PTY_BATCH_MAX_BYTES {
                                                        on_data(std::mem::take(&mut out_buf));
                                                    }
                                                }
                                                Some(ChannelMsg::ExitStatus { exit_status }) => {
                                                    exit_code = exit_status as i32;
                                                }
                                                Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => {
                                                    break;
                                                }
                                                _ => {}
                                            }
                                        }
                                        _ = flush_tick.tick() => {
                                            if !out_buf.is_empty() {
                                                on_data(std::mem::take(&mut out_buf));
                                            }
                                        }
                                        cmd = rx.recv() => {
                                            match cmd {
                                                Some(RusshPtyCmd::Data(bytes)) => {
                                                    if channel.data(&bytes[..]).await.is_err() {
                                                        break;
                                                    }
                                                }
                                                Some(RusshPtyCmd::Resize(nc, nr)) => {
                                                    let _ = channel.window_change(
                                                        nc.max(20) as u32,
                                                        nr.max(5) as u32,
                                                        0,
                                                        0,
                                                    ).await;
                                                }
                                                Some(RusshPtyCmd::Close) | None => {
                                                    let _ = channel.eof().await;
                                                    let _ = channel.close().await;
                                                    break;
                                                }
                                            }
                                        }
                                    }
                                }
                                if !utf8_carry.is_empty() {
                                    out_buf.push_str(&String::from_utf8_lossy(&utf8_carry));
                                }
                                if !out_buf.is_empty() {
                                    on_data(out_buf);
                                }
                            }
                        }
                        Err(e) => {
                            on_data(format!("\r\n\x1b[31mFailed to open channel: {e}\x1b[0m\r\n"));
                            exit_code = -1;
                        }
                    },
                    Err(e) => {
                        on_data(format!("\r\n\x1b[31mSSH connect failed: {e}\x1b[0m\r\n"));
                        exit_code = -1;
                    }
                }

                if let Ok(mut map) = sessions_ref.lock() {
                    map.remove(&sid);
                }
                on_exit(exit_code);
            });

            Ok(())
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let mut cmd = CommandBuilder::new("ssh");
            cmd.arg("-tt");
            cmd.args(["-o", "StrictHostKeyChecking=accept-new"]);
            if let Some(p) = opts.port {
                cmd.args(["-p", &p.to_string()]);
            }
            if let Some(ref kp) = opts.key_path {
                if !kp.trim().is_empty() {
                    cmd.args(["-i", kp.trim()]);
                }
            }
            if let Some(ref cp) = opts.certificate_path {
                if !cp.trim().is_empty() {
                    cmd.args(["-o", &format!("CertificateFile={}", cp.trim())]);
                }
            }
            if opts.agent_forwarding {
                cmd.arg("-A");
            }
            if let Some(ref jh) = opts.jump_host {
                if !jh.trim().is_empty() {
                    cmd.args(["-J", jh.trim()]);
                }
            }
            let target = match &opts.username {
                Some(u) if !u.trim().is_empty() => format!("{}@{}", u.trim(), opts.host.trim()),
                _ => opts.host.trim().to_string(),
            };
            cmd.arg(target);
            cmd.env("TERM", "xterm-256color");
            let saved_password = opts
                .password
                .filter(|pw| !pw.is_empty());
            self.spawn_pty(
                session_id,
                cols,
                rows,
                cmd,
                saved_password,
                startup_command,
                on_data,
                on_exit,
            )
        }
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    #[allow(clippy::too_many_arguments)]
    fn spawn_pty<F, E>(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
        cmd: CommandBuilder,
        saved_password: Option<String>,
        startup_command: Option<String>,
        on_data: F,
        on_exit: E,
    ) -> XolenResult<()>
    where
        F: Fn(String) + Send + 'static,
        E: Fn(i32) + Send + 'static,
    {
        // Close any existing session with the same id first
        let _ = self.close(&session_id);

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(5),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| XolenError::CommandFailed(format!("Failed to open PTY: {e}")))?;

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| XolenError::CommandFailed(format!("Failed to spawn shell: {e}")))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to clone PTY reader: {e}")))?;
        let writer = Arc::new(Mutex::new(
            pair.master
                .take_writer()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to take PTY writer: {e}")))?,
        ));

        // Only run startup command immediately when we are NOT waiting to auto-send a password
        let mut pending_startup = startup_command
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if saved_password.is_none() {
            if let Some(startup) = pending_startup.take() {
                if let Ok(mut w) = writer.lock() {
                    let _ = w.write_all(format!("{startup}\n").as_bytes());
                    let _ = w.flush();
                }
            }
        }

        {
            let mut map = self
                .sessions
                .lock()
                .map_err(|_| XolenError::CommandFailed("PTY session lock poisoned".to_string()))?;
            map.insert(
                session_id.clone(),
                PtySession {
                    master: pair.master,
                    writer: Arc::clone(&writer),
                    child,
                },
            );
        }

        let sessions_ref = Arc::clone(&self.sessions);
        let (batch_tx, batch_rx) = mpsc::channel::<String>();
        let started_at = Instant::now();

        // Dedicated flusher thread coalesces high-throughput build output into
        // ~16ms / 64 KB chunks so WebKitGTK / WebView IPC is never flooded.
        let flusher_handle = std::thread::spawn(move || {
            let mut batch = String::new();
            let mut last_flush = Instant::now();
            loop {
                let wait = if batch.is_empty() {
                    Duration::from_millis(50)
                } else {
                    PTY_BATCH_INTERVAL.saturating_sub(last_flush.elapsed())
                };
                match batch_rx.recv_timeout(wait) {
                    Ok(chunk) => {
                        batch.push_str(&chunk);
                        if batch.len() >= PTY_BATCH_MAX_BYTES
                            || last_flush.elapsed() >= PTY_BATCH_INTERVAL
                        {
                            on_data(std::mem::take(&mut batch));
                            last_flush = Instant::now();
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if !batch.is_empty() {
                            on_data(std::mem::take(&mut batch));
                            last_flush = Instant::now();
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        if !batch.is_empty() {
                            on_data(std::mem::take(&mut batch));
                        }
                        break;
                    }
                }
            }
        });

        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            let mut utf8_carry: Vec<u8> = Vec::with_capacity(4);
            let mut password_to_send = saved_password;
            let mut password_sent = false;
            let mut startup_after_auth = pending_startup;
            let mut tail_buf = String::new();

            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let chunk = decode_utf8_stream_chunk(&mut utf8_carry, &buf[..n]);
                        if !chunk.is_empty() {
                            let _ = batch_tx.send(chunk.clone());
                        }

                        // Strictly bound auth/startup prompt watching to the initial handshake window
                        // so heavy build output never triggers truncation panics or password leaks.
                        if started_at.elapsed() > AUTH_WATCH_WINDOW {
                            if password_to_send.is_some() || startup_after_auth.is_some() {
                                password_to_send = None;
                                startup_after_auth = None;
                                tail_buf.clear();
                            }
                            continue;
                        }

                        if !password_sent {
                            if let Some(ref pw) = password_to_send {
                                tail_buf.push_str(&chunk);
                                truncate_tail_utf8(&mut tail_buf, 512);
                                if looks_like_ssh_password_prompt(&tail_buf) {
                                    password_sent = true;
                                    if let Ok(mut w) = writer.lock() {
                                        let _ = w.write_all(format!("{pw}\n").as_bytes());
                                        let _ = w.flush();
                                    }
                                    password_to_send = None;
                                    tail_buf.clear();
                                    continue;
                                }
                            }
                        } else if let Some(startup) = startup_after_auth.take() {
                            tail_buf.push_str(&chunk);
                            truncate_tail_utf8(&mut tail_buf, 512);
                            let lower = tail_buf.to_lowercase();
                            if !lower.contains("password:")
                                && !lower.contains("permission denied")
                                && (tail_buf.contains('$')
                                    || tail_buf.contains('#')
                                    || tail_buf.contains('>'))
                            {
                                if let Ok(mut w) = writer.lock() {
                                    let _ = w.write_all(format!("{startup}\n").as_bytes());
                                    let _ = w.flush();
                                }
                                tail_buf.clear();
                            } else {
                                startup_after_auth = Some(startup);
                            }
                        }
                    }
                    Err(_) => break,
                }
            }

            if !utf8_carry.is_empty() {
                let _ = batch_tx.send(String::from_utf8_lossy(&utf8_carry).to_string());
            }
            drop(batch_tx);
            let _ = flusher_handle.join();

            let exit_code = {
                let mut map = sessions_ref.lock().ok();
                if let Some(ref mut m) = map {
                    if let Some(mut sess) = m.remove(&session_id) {
                        sess.child
                            .wait()
                            .map(|st| st.exit_code() as i32)
                            .unwrap_or(-1)
                    } else {
                        0
                    }
                } else {
                    -1
                }
            };
            on_exit(exit_code);
        });

        Ok(())
    }

    pub fn write(&self, session_id: &str, data: &str) -> XolenResult<()> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            if let Ok(map) = self.android_sessions.lock() {
                if let Some(tx) = map.get(session_id) {
                    let _ = tx.send(RusshPtyCmd::Data(data.as_bytes().to_vec()));
                }
            }
            Ok(())
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let writer_arc = {
                let map = self
                    .sessions
                    .lock()
                    .map_err(|_| XolenError::CommandFailed("PTY session lock poisoned".to_string()))?;
                map.get(session_id).map(|s| Arc::clone(&s.writer))
            };
            if let Some(w_arc) = writer_arc {
                let mut w = w_arc
                    .lock()
                    .map_err(|_| XolenError::CommandFailed("PTY writer lock poisoned".to_string()))?;
                w.write_all(data.as_bytes())
                    .map_err(|e| XolenError::CommandFailed(format!("PTY write failed: {e}")))?;
                let _ = w.flush();
            }
            Ok(())
        }
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> XolenResult<()> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            if let Ok(map) = self.android_sessions.lock() {
                if let Some(tx) = map.get(session_id) {
                    let _ = tx.send(RusshPtyCmd::Resize(cols, rows));
                }
            }
            Ok(())
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let map = self
                .sessions
                .lock()
                .map_err(|_| XolenError::CommandFailed("PTY session lock poisoned".to_string()))?;
            if let Some(sess) = map.get(session_id) {
                let _ = sess.master.resize(PtySize {
                    rows: rows.max(5),
                    cols: cols.max(20),
                    pixel_width: 0,
                    pixel_height: 0,
                });
            }
            Ok(())
        }
    }

    pub fn close(&self, session_id: &str) -> XolenResult<()> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            if let Ok(mut map) = self.android_sessions.lock() {
                if let Some(tx) = map.remove(session_id) {
                    let _ = tx.send(RusshPtyCmd::Close);
                }
            }
            Ok(())
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let mut map = self
                .sessions
                .lock()
                .map_err(|_| XolenError::CommandFailed("PTY session lock poisoned".to_string()))?;
            if let Some(mut sess) = map.remove(session_id) {
                let _ = sess.child.kill();
            }
            Ok(())
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn build_local_shell_command() -> CommandBuilder {
    #[cfg(target_os = "windows")]
    {
        if std::env::var_os("COMSPEC").is_some() {
            CommandBuilder::new("powershell.exe")
        } else {
            CommandBuilder::new("cmd.exe")
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(shell) = std::env::var("SHELL") {
            if !shell.trim().is_empty() && std::path::Path::new(&shell).exists() {
                return CommandBuilder::new(shell);
            }
        }
        if std::path::Path::new("/bin/bash").exists() {
            CommandBuilder::new("/bin/bash")
        } else {
            CommandBuilder::new("/bin/sh")
        }
    }
}
