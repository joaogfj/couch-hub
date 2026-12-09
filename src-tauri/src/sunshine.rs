//! Cadastra a Couch Hub como app no Sunshine (apps.json). O arquivo fica em
//! Program Files, então a cópia final pede permissão de administrador (UAC).

use crate::settings::data_dir;
use serde_json::{json, Value};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;

const NAME: &str = "Couch Hub";
const COVER: &[u8] = include_bytes!("../icons/sunshine-cover.png");

fn apps_json() -> PathBuf {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".into());
    PathBuf::from(pf).join(r"Sunshine\config\apps.json")
}

pub fn is_installed() -> bool {
    apps_json().exists()
}

pub fn is_registered() -> bool {
    std::fs::read_to_string(apps_json())
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("apps")?.as_array().cloned())
        .is_some_and(|apps| apps.iter().any(|a| a.get("name").and_then(Value::as_str) == Some(NAME)))
}

pub fn register() -> anyhow::Result<()> {
    let target = apps_json();
    let mut doc: Value = serde_json::from_str(&std::fs::read_to_string(&target)?)?;
    let exe = std::env::current_exe()?.to_string_lossy().to_string();

    let cover = data_dir().join("sunshine-cover.png");
    std::fs::write(&cover, COVER)?;

    let entry = json!({
        "name": NAME,
        "cmd": format!("\"{exe}\" --console"),
        "prep-cmd": [{ "do": "", "undo": format!("\"{exe}\" --exit-console") }],
        "image-path": cover.to_string_lossy(),
        "auto-detach": true,
        "wait-all": true,
        "exit-timeout": 5
    });
    let apps = doc
        .get_mut("apps")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| anyhow::anyhow!("apps.json sem lista de apps"))?;
    apps.retain(|a| a.get("name").and_then(Value::as_str) != Some(NAME));
    // Logo depois do "Desktop", para ser a primeira opção útil no Moonlight.
    let pos = apps
        .iter()
        .position(|a| a.get("name").and_then(Value::as_str) == Some("Desktop"))
        .map_or(0, |i| i + 1);
    apps.insert(pos, entry);

    let staged = data_dir().join("apps.json");
    std::fs::write(&staged, serde_json::to_string_pretty(&doc)?)?;

    // Copia com UAC e reinicia o serviço para o Sunshine reler a lista.
    let inner = format!(
        "Copy-Item -LiteralPath '{}' -Destination '{}' -Force; if ((Get-Service SunshineService -ErrorAction SilentlyContinue).Status -eq 'Running') {{ Restart-Service SunshineService }}",
        staged.display(),
        target.display()
    );
    let outer = format!(
        "Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',\"{}\"",
        inner.replace('"', "`\"")
    );
    let status = Command::new("powershell")
        .args(["-NoProfile", "-Command", &outer])
        .creation_flags(0x0800_0000)
        .status()?;
    if !status.success() || !is_registered() {
        anyhow::bail!("Permissão de administrador negada ou Sunshine não atualizado");
    }
    Ok(())
}
