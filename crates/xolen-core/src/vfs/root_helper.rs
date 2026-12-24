use std::path::Path;
#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
use std::io::Write;
#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
use std::process::{Command, Stdio};
use std::sync::Mutex;

use crate::error::{XolenError, XolenResult};

/// In-memory root password session for the current application lifetime.
/// Never persisted to disk; cleared on lock() or when the app exits.
pub struct RootSession {
    secret: Mutex<Option<Vec<u8>>>,
}

impl Default for RootSession {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for RootSession {
    fn drop(&mut self) {
        self.lock();
    }
}

impl RootSession {
    pub fn new() -> Self {
        Self {
            secret: Mutex::new(None),
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.secret
            .lock()
            .map(|guard| guard.is_some())
            .unwrap_or(false)
    }

    pub fn lock(&self) {
        if let Ok(mut guard) = self.secret.lock() {
            if let Some(mut buf) = guard.take() {
                buf.fill(0);
            }
        }
    }

    pub fn unlock(&self, password: String) -> XolenResult<()> {
        if password.is_empty() {
            return Err(XolenError::PermissionDenied(
                "Password cannot be empty".to_string(),
            ));
        }

        #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
        {
            let mut child = Command::new("sudo")
                .args(["-S", "-k", "-p", "", "-v"])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to invoke sudo: {e}")))?;

            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(password.as_bytes());
                let _ = stdin.write_all(b"\n");
            }

            let out = child
                .wait_with_output()
                .map_err(|e| XolenError::CommandFailed(format!("Failed waiting for sudo: {e}")))?;

            if !out.status.success() {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(XolenError::PermissionDenied(if stderr.is_empty() {
                    "Incorrect password or sudo access denied".to_string()
                } else {
                    stderr
                }));
            }

            let mut guard = self
                .secret
                .lock()
                .map_err(|_| XolenError::CommandFailed("Root session lock poisoned".to_string()))?;
            if let Some(mut old) = guard.take() {
                old.fill(0);
            }
            *guard = Some(password.into_bytes());
            Ok(())
        }

        #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
        {
            let _ = password;
            Err(XolenError::PermissionDenied(
                "Elevated sudo root session is only available on Linux desktop".to_string(),
            ))
        }
    }

    fn run_elevated(&self, program: &str, args: &[&str]) -> XolenResult<String> {
        #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
        {
            let pw_bytes = {
                let guard = self.secret.lock().map_err(|_| {
                    XolenError::CommandFailed("Root session lock poisoned".to_string())
                })?;
                guard.clone().ok_or_else(|| {
                    XolenError::PermissionDenied(
                        "Root session locked. Please enter your password to unlock Root Mode."
                            .to_string(),
                    )
                })?
            };

            let mut child = Command::new("sudo")
                .args(["-S", "-p", "", "--", program])
                .args(args)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to invoke sudo: {e}")))?;

            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(&pw_bytes);
                let _ = stdin.write_all(b"\n");
            }
            drop(pw_bytes);

            let out = child
                .wait_with_output()
                .map_err(|e| XolenError::CommandFailed(format!("Failed waiting for sudo: {e}")))?;

            if !out.status.success() {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let lower = stderr.to_lowercase();
                if lower.contains("incorrect password") || lower.contains("sorry, try again") {
                    self.lock();
                }
                return Err(XolenError::PermissionDenied(if stderr.is_empty() {
                    "Elevated operation cancelled or failed".to_string()
                } else {
                    stderr
                }));
            }

            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        }

        #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
        {
            let _ = (program, args);
            Err(XolenError::PermissionDenied(
                "Elevated sudo root operations are only available on Linux desktop".to_string(),
            ))
        }
    }
}

pub fn root_copy(session: &RootSession, src: &Path, dst: &Path) -> XolenResult<()> {
    let s = src.to_string_lossy();
    let d = dst.to_string_lossy();
    session.run_elevated("cp", &["-a", &s, &d])?;
    Ok(())
}

pub fn root_move(session: &RootSession, src: &Path, dst: &Path) -> XolenResult<()> {
    let s = src.to_string_lossy();
    let d = dst.to_string_lossy();
    session.run_elevated("mv", &[&s, &d])?;
    Ok(())
}

pub fn root_delete(session: &RootSession, target: &Path) -> XolenResult<()> {
    let t = target.to_string_lossy();
    session.run_elevated("rm", &["-rf", &t])?;
    Ok(())
}

pub fn root_mkdir(session: &RootSession, target: &Path) -> XolenResult<()> {
    let t = target.to_string_lossy();
    session.run_elevated("mkdir", &["-p", &t])?;
    Ok(())
}

pub fn root_chmod(session: &RootSession, target: &Path, octal: &str) -> XolenResult<()> {
    let t = target.to_string_lossy();
    session.run_elevated("chmod", &[octal, &t])?;
    Ok(())
}

/// Returns `true` when the current process is already running with Windows Administrator privileges.
pub fn is_windows_admin() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("net")
            .arg("session")
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// Triggers the native Windows UAC prompt to relaunch the current executable as Administrator.
/// Once elevated, Windows persists Administrator privileges for the entire session.
pub fn relaunch_as_admin() -> XolenResult<()> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let exe = std::env::current_exe()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to locate executable: {e}")))?;
        let escaped = exe.to_string_lossy().replace('\'', "''");
        let ps_cmd = format!("Start-Process -FilePath '{escaped}' -Verb RunAs");
        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_cmd])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to launch UAC prompt: {e}")))?;
        if !status.success() {
            return Err(XolenError::PermissionDenied(
                "Administrator elevation was cancelled or denied.".to_string(),
            ));
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err(XolenError::InvalidArgument(
            "UAC Administrator relaunch is only available on Windows.".to_string(),
        ))
    }
}
