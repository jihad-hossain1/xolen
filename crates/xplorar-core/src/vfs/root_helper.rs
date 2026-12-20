use std::path::Path;
#[cfg(all(not(target_os = "android"), not(target_os = "windows")))]
use std::process::Command;

use crate::error::{XplorarError, XplorarResult};

fn run_pkexec(program: &str, args: &[&str]) -> XplorarResult<String> {
    #[cfg(all(not(target_os = "android"), not(target_os = "windows")))]
    {
        let out = Command::new("pkexec")
            .arg(program)
            .args(args)
            .output()
            .map_err(|e| XplorarError::CommandFailed(format!("Failed to invoke pkexec: {e}")))?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(XplorarError::PermissionDenied(if stderr.is_empty() {
                "Elevated operation cancelled or failed".to_string()
            } else {
                stderr
            }));
        }

        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    }
    #[cfg(any(target_os = "android", target_os = "windows"))]
    {
        let _ = (program, args);
        Err(XplorarError::PermissionDenied(
            "Elevated pkexec root operations are only available on Linux desktop".to_string(),
        ))
    }
}

pub fn root_copy(src: &Path, dst: &Path) -> XplorarResult<()> {
    let s = src.to_string_lossy();
    let d = dst.to_string_lossy();
    run_pkexec("cp", &["-a", &s, &d])?;
    Ok(())
}

pub fn root_move(src: &Path, dst: &Path) -> XplorarResult<()> {
    let s = src.to_string_lossy();
    let d = dst.to_string_lossy();
    run_pkexec("mv", &[&s, &d])?;
    Ok(())
}

pub fn root_delete(target: &Path) -> XplorarResult<()> {
    let t = target.to_string_lossy();
    run_pkexec("rm", &["-rf", &t])?;
    Ok(())
}

pub fn root_mkdir(target: &Path) -> XplorarResult<()> {
    let t = target.to_string_lossy();
    run_pkexec("mkdir", &["-p", &t])?;
    Ok(())
}

pub fn root_chmod(target: &Path, octal: &str) -> XplorarResult<()> {
    let t = target.to_string_lossy();
    run_pkexec("chmod", &[octal, &t])?;
    Ok(())
}
