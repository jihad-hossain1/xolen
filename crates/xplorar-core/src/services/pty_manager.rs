use crate::error::XplorarResult;
use crate::services::ssh_shell::SshHostExecOptions;
#[cfg(not(target_os = "android"))]
use crate::error::XplorarError;
#[cfg(not(target_os = "android"))]
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
#[cfg(not(target_os = "android"))]
use std::collections::HashMap;
#[cfg(not(target_os = "android"))]
use std::io::{Read, Write};
#[cfg(not(target_os = "android"))]
use std::sync::{Arc, Mutex};

#[cfg(not(target_os = "android"))]
struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct PtyManager {
    #[cfg(not(target_os = "android"))]
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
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
    ) -> XplorarResult<()>
    where
        F: Fn(String) + Send + 'static,
        E: Fn(i32) + Send + 'static,
    {
        #[cfg(target_os = "android")]
        {
            let _ = (session_id, cols, rows, cwd, on_data, on_exit);
            Err(crate::error::XplorarError::InvalidArgument(
                "Local PTY terminal is not available on Android".to_string(),
            ))
        }
        #[cfg(not(target_os = "android"))]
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
    ) -> XplorarResult<()>
    where
        F: Fn(String) + Send + 'static,
        E: Fn(i32) + Send + 'static,
    {
        #[cfg(target_os = "android")]
        {
            let _ = (session_id, cols, rows, opts, startup_command, on_data, on_exit);
            Err(crate::error::XplorarError::InvalidArgument(
                "Interactive SSH PTY terminal is not available on Android".to_string(),
            ))
        }
        #[cfg(not(target_os = "android"))]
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

    #[cfg(not(target_os = "android"))]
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
    ) -> XplorarResult<()>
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
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to open PTY: {e}")))?;

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to spawn shell: {e}")))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to clone PTY reader: {e}")))?;
        let writer = Arc::new(Mutex::new(
            pair.master
                .take_writer()
                .map_err(|e| XplorarError::CommandFailed(format!("Failed to take PTY writer: {e}")))?,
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
                .map_err(|_| XplorarError::CommandFailed("PTY session lock poisoned".to_string()))?;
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

    pub fn write(&self, session_id: &str, data: &str) -> XplorarResult<()> {
        #[cfg(target_os = "android")]
        {
            let _ = (session_id, data);
            Ok(())
        }
        #[cfg(not(target_os = "android"))]
        {
            let writer_arc = {
                let map = self
                    .sessions
                    .lock()
                    .map_err(|_| XplorarError::CommandFailed("PTY session lock poisoned".to_string()))?;
                map.get(session_id).map(|s| Arc::clone(&s.writer))
            };
            if let Some(w_arc) = writer_arc {
                let mut w = w_arc
                    .lock()
                    .map_err(|_| XplorarError::CommandFailed("PTY writer lock poisoned".to_string()))?;
                w.write_all(data.as_bytes())
                    .map_err(|e| XplorarError::CommandFailed(format!("PTY write failed: {e}")))?;
                let _ = w.flush();
            }
            Ok(())
        }
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> XplorarResult<()> {
        #[cfg(target_os = "android")]
        {
            let _ = (session_id, cols, rows);
            Ok(())
        }
        #[cfg(not(target_os = "android"))]
        {
            let map = self
                .sessions
                .lock()
                .map_err(|_| XplorarError::CommandFailed("PTY session lock poisoned".to_string()))?;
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

    pub fn close(&self, session_id: &str) -> XplorarResult<()> {
        #[cfg(target_os = "android")]
        {
            let _ = session_id;
            Ok(())
        }
        #[cfg(not(target_os = "android"))]
        {
            let mut map = self
                .sessions
                .lock()
                .map_err(|_| XplorarError::CommandFailed("PTY session lock poisoned".to_string()))?;
            if let Some(mut sess) = map.remove(session_id) {
                let _ = sess.child.kill();
            }
            Ok(())
        }
    }
}

#[cfg(not(target_os = "android"))]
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
