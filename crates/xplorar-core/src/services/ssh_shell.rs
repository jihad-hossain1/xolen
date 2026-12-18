use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SshExecResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
}

pub async fn run_ssh_command(
    host: String,
    port: Option<u16>,
    username: Option<String>,
    command: String,
) -> XplorarResult<SshExecResult> {
    tokio::task::spawn_blocking(move || {
        let target = match &username {
            Some(u) if !u.trim().is_empty() => format!("{}@{}", u.trim(), host.trim()),
            _ => host.trim().to_string(),
        };

        let mut cmd = Command::new("ssh");
        cmd.args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]);
        if let Some(p) = port {
            cmd.args(["-p", &p.to_string()]);
        }
        let out = cmd
            .arg(&target)
            .arg(&command)
            .output()
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to invoke ssh: {e}")))?;

        Ok(SshExecResult {
            stdout: String::from_utf8_lossy(&out.stdout).to_string(),
            stderr: String::from_utf8_lossy(&out.stderr).to_string(),
            exit_code: out.status.code().unwrap_or(-1),
        })
    })
    .await
    .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
}
