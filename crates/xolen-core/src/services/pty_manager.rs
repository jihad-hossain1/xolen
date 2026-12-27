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
use std::sync::{Arc, Mutex};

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
                                loop {
                                    tokio::select! {
                                        msg = channel.wait() => {
                                            match msg {
                                                Some(ChannelMsg::Data { data }) => {
                                                    on_data(String::from_utf8_lossy(&data).to_string());
                                                }
                                                Some(ChannelMsg::ExtendedData { data, .. }) => {
                                                    on_data(String::from_utf8_lossy(&data).to_string());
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
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            let mut password_to_send = saved_password;
            let mut password_sent = false;
            let mut startup_after_auth = pending_startup;
            let mut tail_buf = String::new();

            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        on_data(chunk.clone());

                        // Auto-send saved password once when OpenSSH prompts for it
                        if !password_sent {
                            if let Some(ref pw) = password_to_send {
                                tail_buf.push_str(&chunk.to_lowercase());
                                if tail_buf.len() > 512 {
                                    let drain = tail_buf.len() - 512;
                                    tail_buf.drain(..drain);
                                }
                                if tail_buf.contains("password:") {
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
                            // Wait until the remote shell prompt appears after authentication
                            tail_buf.push_str(&chunk);
                            if tail_buf.len() > 512 {
                                let drain = tail_buf.len() - 512;
                                tail_buf.drain(..drain);
                            }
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
                            } else {
                                // Not ready yet; put back until next chunk
                                startup_after_auth = Some(startup);
                            }
                        }
                    }
                    Err(_) => break,
                }
            }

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
