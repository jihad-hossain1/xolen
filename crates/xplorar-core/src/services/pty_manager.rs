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
    writer: Box<dyn Write + Send>,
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
            self.spawn_pty(session_id, cols, rows, cmd, None, on_data, on_exit)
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
            self.spawn_pty(session_id, cols, rows, cmd, startup_command, on_data, on_exit)
        }
    }

    #[cfg(not(target_os = "android"))]
    fn spawn_pty<F, E>(
        &self,
        session_id: String,
        cols: u16,
        rows: u16,
        cmd: CommandBuilder,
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
        let mut writer = pair
            .master
            .take_writer()
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to take PTY writer: {e}")))?;

        if let Some(startup) = startup_command {
            let trimmed = startup.trim();
            if !trimmed.is_empty() {
                let _ = writer.write_all(format!("{trimmed}\n").as_bytes());
                let _ = writer.flush();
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
                    writer,
                    child,
                },
            );
        }

        let sessions_ref = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        on_data(chunk);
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
            let mut map = self
                .sessions
                .lock()
                .map_err(|_| XplorarError::CommandFailed("PTY session lock poisoned".to_string()))?;
            if let Some(sess) = map.get_mut(session_id) {
                sess.writer
                    .write_all(data.as_bytes())
                    .map_err(|e| XplorarError::CommandFailed(format!("PTY write failed: {e}")))?;
                let _ = sess.writer.flush();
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
