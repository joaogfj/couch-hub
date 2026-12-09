//! Login na Steam numa janela da própria loja. Só guardamos os cookies da
//! loja (como o navegador faria), para listar todos os jogos da conta.

use crate::settings::data_dir;
use std::path::PathBuf;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const LOGIN_LABEL: &str = "steam-login";
const STORE: &str = "https://store.steampowered.com/";

fn session_file() -> PathBuf {
    data_dir().join("steam-session.txt")
}

pub fn steam_cookie() -> Option<String> {
    std::fs::read_to_string(session_file()).ok().filter(|s| !s.trim().is_empty())
}

pub fn disconnect_steam() {
    let _ = std::fs::remove_file(session_file());
}

pub fn open_steam_login(app: &AppHandle) -> anyhow::Result<()> {
    if let Some(w) = app.get_webview_window(LOGIN_LABEL) {
        let _ = w.set_focus();
        return Ok(());
    }
    // Sai da tela cheia para a janela de login aparecer por cima.
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_fullscreen(false);
    }
    let handle = app.clone();
    WebviewWindowBuilder::new(
        app,
        LOGIN_LABEL,
        WebviewUrl::External(format!("{STORE}login/?redir=account%2F").parse()?),
    )
    .title("Entrar na Steam — Couch Hub")
    .inner_size(560.0, 780.0)
    .center()
    .focused(true)
    .on_page_load(move |wv, payload| {
        if payload.event() != PageLoadEvent::Finished {
            return;
        }
        let url = payload.url();
        let logged_in = url.host_str() == Some("store.steampowered.com") && !url.path().starts_with("/login");
        if !logged_in {
            return;
        }
        let app = handle.clone();
        // Ler cookies dentro do callback trava o WebView2: faz em outra thread.
        std::thread::spawn(move || {
            let Ok(cookies) = wv.cookies_for_url(STORE.parse().unwrap()) else { return };
            if !cookies.iter().any(|c| c.name() == "steamLoginSecure") {
                return;
            }
            let header = cookies
                .iter()
                .map(|c| format!("{}={}", c.name(), c.value()))
                .collect::<Vec<_>>()
                .join("; ");
            let _ = std::fs::write(session_file(), header);
            let _ = wv.close();
            let _ = app.emit("accounts-changed", ());
        });
    })
    .build()?;
    Ok(())
}
