use std::fs;
use std::path::PathBuf;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};
use crate::platform::app_config_dir;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::platform::app_home_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SshExecResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshGroup {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub default_username: Option<String>,
    #[serde(default)]
    pub default_port: Option<u16>,
    #[serde(default)]
    pub default_identity_id: Option<String>,
}

fn default_identity_kind() -> String {
    "key".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshIdentity {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub agent_forwarding: bool,
    #[serde(default = "default_identity_kind")]
    pub kind: String,
    #[serde(default)]
    pub key_type: Option<String>,
    #[serde(default)]
    pub fingerprint: Option<String>,
    #[serde(default)]
    pub public_key: Option<String>,
    #[serde(default)]
    pub certificate_path: Option<String>,
    #[serde(default)]
    pub passphrase: Option<String>,
    #[serde(default)]
    pub is_encrypted: bool,
    #[serde(default)]
    pub is_managed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshSnippet {
    pub id: String,
    pub label: String,
    pub command: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshHost {
    pub id: String,
    pub label: String,
    pub address: String,
    #[serde(default = "default_ssh_port")]
    pub port: u16,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub os_icon: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub identity_id: Option<String>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub agent_forwarding: bool,
    #[serde(default)]
    pub startup_snippet_id: Option<String>,
    #[serde(default)]
    pub jump_host: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub color_theme: Option<String>,
}

fn default_ssh_port() -> u16 {
    22
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshWorkspaceData {
    #[serde(default)]
    pub groups: Vec<SshGroup>,
    #[serde(default)]
    pub identities: Vec<SshIdentity>,
    #[serde(default)]
    pub snippets: Vec<SshSnippet>,
    #[serde(default)]
    pub hosts: Vec<SshHost>,
    #[serde(default)]
    pub default_terminal_theme: Option<String>,
}

fn workspace_file_path() -> PathBuf {
    app_config_dir().join("ssh_workspace.json")
}

pub fn load_ssh_workspace() -> SshWorkspaceData {
    let path = workspace_file_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return SshWorkspaceData::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_ssh_workspace(data: &SshWorkspaceData) -> XolenResult<()> {
    let path = workspace_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(data)
        .map_err(|e| XolenError::InvalidArgument(format!("Failed to serialize SSH workspace: {e}")))?;
    fs::write(&path, json)?;
    Ok(())
}

pub fn list_local_ssh_keys() -> Vec<String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Vec::new()
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let ssh_dir = app_home_dir().join(".ssh");
        let Ok(rd) = fs::read_dir(&ssh_dir) else {
            return Vec::new();
        };
        let mut keys = Vec::new();
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            let lower = name.to_lowercase();
            if lower.ends_with(".pub")
                || lower == "known_hosts"
                || lower == "known_hosts.old"
                || lower == "authorized_keys"
                || lower == "config"
            {
                continue;
            }
            if lower.starts_with("id_") || lower.ends_with(".pem") || lower.ends_with(".key") {
                keys.push(path.to_string_lossy().to_string());
            }
        }
        keys.sort();
        keys
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshHostExecOptions {
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub key_passphrase: Option<String>,
    #[serde(default)]
    pub certificate_path: Option<String>,
    #[serde(default)]
    pub agent_forwarding: bool,
    #[serde(default)]
    pub jump_host: Option<String>,
    pub command: String,
}

pub async fn run_ssh_command(
    host: String,
    port: Option<u16>,
    username: Option<String>,
    command: String,
) -> XolenResult<SshExecResult> {
    run_ssh_host_command(SshHostExecOptions {
        host,
        port,
        username,
        password: None,
        key_path: None,
        key_passphrase: None,
        certificate_path: None,
        agent_forwarding: false,
        jump_host: None,
        command,
    })
    .await
}

pub async fn run_ssh_host_command(opts: SshHostExecOptions) -> XolenResult<SshExecResult> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = opts;
        Err(XolenError::InvalidArgument(
            "SSH shell CLI is not available on Android".to_string(),
        ))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tokio::task::spawn_blocking(move || {
            let target = match &opts.username {
                Some(u) if !u.trim().is_empty() => format!("{}@{}", u.trim(), opts.host.trim()),
                _ => opts.host.trim().to_string(),
            };

            let mut cmd = Command::new("ssh");
            cmd.args([
                "-o",
                "BatchMode=yes",
                "-o",
                "ConnectTimeout=10",
                "-o",
                "StrictHostKeyChecking=accept-new",
            ]);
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
            let out = cmd
                .arg(&target)
                .arg(&opts.command)
                .output()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to invoke ssh: {e}")))?;

            Ok(SshExecResult {
                stdout: String::from_utf8_lossy(&out.stdout).to_string(),
                stderr: String::from_utf8_lossy(&out.stderr).to_string(),
                exit_code: out.status.code().unwrap_or(-1),
            })
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }
}

pub async fn run_local_command(
    command: String,
    cwd: Option<String>,
) -> XolenResult<SshExecResult> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (command, cwd);
        Err(XolenError::InvalidArgument(
            "Local terminal shell is not available on Android".to_string(),
        ))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tokio::task::spawn_blocking(move || {
            #[cfg(target_os = "windows")]
            let mut cmd = {
                let mut c = Command::new("cmd");
                c.args(["/C", &command]);
                c
            };
            #[cfg(not(target_os = "windows"))]
            let mut cmd = {
                let mut c = Command::new("sh");
                c.args(["-c", &command]);
                c
            };

            if let Some(dir) = cwd {
                if !dir.trim().is_empty() {
                    cmd.current_dir(dir.trim());
                }
            }

            let out = cmd
                .output()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to run shell command: {e}")))?;

            Ok(SshExecResult {
                stdout: String::from_utf8_lossy(&out.stdout).to_string(),
                stderr: String::from_utf8_lossy(&out.stderr).to_string(),
                exit_code: out.status.code().unwrap_or(-1),
            })
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }
}

pub fn open_external_ssh_terminal(opts: &SshHostExecOptions) -> XolenResult<()> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = opts;
        Err(XolenError::InvalidArgument(
            "Opening an external terminal is not available on Android".to_string(),
        ))
    }
    #[cfg(target_os = "windows")]
    {
        let mut ssh_args = vec!["ssh".to_string()];
        if let Some(p) = opts.port {
            ssh_args.push("-p".to_string());
            ssh_args.push(p.to_string());
        }
        if let Some(ref kp) = opts.key_path {
            if !kp.trim().is_empty() {
                ssh_args.push("-i".to_string());
                ssh_args.push(kp.trim().to_string());
            }
        }
        if let Some(ref cp) = opts.certificate_path {
            if !cp.trim().is_empty() {
                ssh_args.push("-o".to_string());
                ssh_args.push(format!("CertificateFile={}", cp.trim()));
            }
        }
        if opts.agent_forwarding {
            ssh_args.push("-A".to_string());
        }
        if let Some(ref jh) = opts.jump_host {
            if !jh.trim().is_empty() {
                ssh_args.push("-J".to_string());
                ssh_args.push(jh.trim().to_string());
            }
        }
        let target = match &opts.username {
            Some(u) if !u.trim().is_empty() => format!("{}@{}", u.trim(), opts.host.trim()),
            _ => opts.host.trim().to_string(),
        };
        ssh_args.push(target);
        Command::new("cmd")
            .args(["/C", "start", "cmd", "/K"])
            .args(&ssh_args)
            .spawn()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to open Windows terminal: {e}")))?;
        Ok(())
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let mut ssh_args = vec!["ssh".to_string()];
        if let Some(p) = opts.port {
            ssh_args.push("-p".to_string());
            ssh_args.push(p.to_string());
        }
        if let Some(ref kp) = opts.key_path {
            if !kp.trim().is_empty() {
                ssh_args.push("-i".to_string());
                ssh_args.push(kp.trim().to_string());
            }
        }
        if let Some(ref cp) = opts.certificate_path {
            if !cp.trim().is_empty() {
                ssh_args.push("-o".to_string());
                ssh_args.push(format!("CertificateFile={}", cp.trim()));
            }
        }
        if opts.agent_forwarding {
            ssh_args.push("-A".to_string());
        }
        if let Some(ref jh) = opts.jump_host {
            if !jh.trim().is_empty() {
                ssh_args.push("-J".to_string());
                ssh_args.push(jh.trim().to_string());
            }
        }
        let target = match &opts.username {
            Some(u) if !u.trim().is_empty() => format!("{}@{}", u.trim(), opts.host.trim()),
            _ => opts.host.trim().to_string(),
        };
        ssh_args.push(target);

        let terminals: &[(&str, &[&str])] = &[
            ("x-terminal-emulator", &["-e"]),
            ("gnome-terminal", &["--"]),
            ("konsole", &["-e"]),
            ("xfce4-terminal", &["-x"]),
            ("kitty", &["--"]),
            ("alacritty", &["-e"]),
            ("xterm", &["-e"]),
        ];

        for (bin, flag) in terminals {
            let mut cmd = Command::new(bin);
            cmd.args(*flag).args(&ssh_args);
            if cmd.spawn().is_ok() {
                return Ok(());
            }
        }
        Err(XolenError::CommandFailed(
            "No supported system terminal emulator found (tried gnome-terminal, konsole, xfce4-terminal, kitty, alacritty, xterm).".to_string(),
        ))
    }
}

/// Splits a custom terminal command template safely (respecting single/double quotes)
/// and replaces any `{dir}` placeholder with `dir`.
pub fn build_custom_terminal_args(template: &str, dir: &str) -> Option<(String, Vec<String>)> {
    let trimmed = template.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;

    for ch in trimmed.chars() {
        match (quote, ch) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), c) => current.push(c),
            (None, '"' | '\'') => quote = Some(ch),
            (None, c) if c.is_whitespace() => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            (None, c) => current.push(c),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }

    if tokens.is_empty() {
        return None;
    }
    let bin = tokens.remove(0);
    let args = tokens
        .into_iter()
        .map(|a| a.replace("{dir}", dir))
        .collect();
    Some((bin, args))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn is_binary_in_path(bin: &str) -> bool {
    let path_var = std::env::var_os("PATH").unwrap_or_default();
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(bin);
        if candidate.is_file() {
            return true;
        }
        #[cfg(target_os = "windows")]
        {
            if !bin.to_lowercase().ends_with(".exe") {
                if dir.join(format!("{bin}.exe")).is_file() {
                    return true;
                }
            }
        }
    }
    false
}

/// Returns known system terminal executables currently found on `PATH`.
pub fn list_installed_terminals() -> Vec<String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Vec::new()
    }
    #[cfg(target_os = "windows")]
    {
        let candidates = ["wt", "pwsh", "powershell", "cmd"];
        candidates
            .iter()
            .filter(|b| is_binary_in_path(b))
            .map(|b| (*b).to_string())
            .collect()
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let candidates = [
            "ptyxis",
            "kgx",
            "gnome-terminal",
            "konsole",
            "xfce4-terminal",
            "tilix",
            "kitty",
            "alacritty",
            "wezterm",
            "foot",
            "x-terminal-emulator",
            "xterm",
        ];
        candidates
            .iter()
            .filter(|b| is_binary_in_path(b))
            .map(|b| (*b).to_string())
            .collect()
    }
}

/// Opens the system default (or custom configured) external terminal at `dir`.
pub fn open_local_terminal_here(dir: &str, custom_command: Option<&str>) -> XolenResult<()> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (dir, custom_command);
        Err(XolenError::InvalidArgument(
            "Opening an external terminal is not available on mobile".to_string(),
        ))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let target_dir = std::path::Path::new(dir);
        if !target_dir.is_dir() {
            return Err(XolenError::NotFound(dir.to_string()));
        }

        if let Some(raw_custom) = custom_command {
            if let Some((bin, args)) = build_custom_terminal_args(raw_custom, dir) {
                Command::new(&bin)
                    .args(&args)
                    .current_dir(target_dir)
                    .spawn()
                    .map_err(|e| {
                        XolenError::CommandFailed(format!(
                            "Failed to launch custom terminal \"{bin}\": {e}"
                        ))
                    })?;
                return Ok(());
            }
        }

        #[cfg(target_os = "windows")]
        {
            // 1. Windows Terminal (modern Windows 10/11 default)
            if Command::new("wt.exe")
                .args(["-d", dir])
                .current_dir(target_dir)
                .spawn()
                .is_ok()
            {
                return Ok(());
            }
            // 2. PowerShell 7 (pwsh) or Windows PowerShell
            for ps in ["pwsh", "powershell"] {
                if Command::new("cmd")
                    .args(["/C", "start", "", ps, "-NoExit", "-WorkingDirectory", dir])
                    .current_dir(target_dir)
                    .spawn()
                    .is_ok()
                {
                    return Ok(());
                }
            }
            // 3. Command Prompt fallback
            Command::new("cmd")
                .args(["/C", "start", "", "/D", dir, "cmd.exe"])
                .current_dir(target_dir)
                .spawn()
                .map_err(|e| {
                    XolenError::CommandFailed(format!("Failed to open Windows terminal: {e}"))
                })?;
            return Ok(());
        }

        #[cfg(not(target_os = "windows"))]
        {
            // Respect user's $TERMINAL first if set
            if let Ok(term_env) = std::env::var("TERMINAL") {
                if let Some((bin, args)) = build_custom_terminal_args(&term_env, dir) {
                    if Command::new(&bin)
                        .args(&args)
                        .current_dir(target_dir)
                        .spawn()
                        .is_ok()
                    {
                        return Ok(());
                    }
                }
            }

            let candidates: Vec<(&str, Vec<String>)> = vec![
                ("xdg-terminal-exec", vec![]),
                ("ptyxis", vec![format!("--working-directory={dir}")]),
                ("kgx", vec![format!("--working-directory={dir}")]),
                ("gnome-terminal", vec![format!("--working-directory={dir}")]),
                ("konsole", vec!["--workdir".to_string(), dir.to_string()]),
                (
                    "xfce4-terminal",
                    vec![format!("--working-directory={dir}")],
                ),
                ("tilix", vec![format!("--working-directory={dir}")]),
                (
                    "alacritty",
                    vec!["--working-directory".to_string(), dir.to_string()],
                ),
                ("kitty", vec!["--directory".to_string(), dir.to_string()]),
                (
                    "wezterm",
                    vec!["start".to_string(), "--cwd".to_string(), dir.to_string()],
                ),
                ("foot", vec![format!("--working-directory={dir}")]),
                ("x-terminal-emulator", vec![]),
                ("xterm", vec![]),
            ];

            for (bin, args) in candidates {
                if Command::new(bin)
                    .args(&args)
                    .current_dir(target_dir)
                    .spawn()
                    .is_ok()
                {
                    return Ok(());
                }
            }

            Err(XolenError::CommandFailed(
                "No supported system terminal emulator found. Configure a custom terminal command in Settings → View & Layout → Terminal.".to_string(),
            ))
        }
    }
}
