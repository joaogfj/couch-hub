mod accounts;
mod console_mode;
mod epic;
mod gog;
mod hltb;
mod metadata;
mod models;
mod sessions;
mod overlay;
mod news;
mod settings;
mod steam;
mod storage;
mod sunshine;
mod vdf;

use metadata::MetaCache;
use models::{Game, Meta};
use settings::{data_dir, Settings};
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

struct AppState {
    client: reqwest::Client,
    meta: MetaCache,
    library: Mutex<Vec<Game>>,
    launched_with_console: bool,
}

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

/// Traz a janela para frente mesmo com o Windows bloqueando roubo de foco.
fn bring_to_front(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        let _ = w.set_always_on_top(false);
        if console_mode::is_active() {
            let _ = w.set_fullscreen(true);
        }
    }
}

// ---------- Biblioteca ----------

fn library_file() -> std::path::PathBuf {
    data_dir().join("library.json")
}

fn merge(local_steam: Vec<Game>, owned_steam: Vec<Game>, others: Vec<Game>) -> Vec<Game> {
    let mut by_id: HashMap<String, Game> = HashMap::new();
    for g in owned_steam {
        by_id.insert(g.id.clone(), g);
    }
    // Dados locais (instalado, tamanho, progresso) têm prioridade.
    for mut g in local_steam {
        if let Some(o) = by_id.get(&g.id) {
            g.playtime_min = g.playtime_min.or(o.playtime_min);
            g.last_played = g.last_played.max(o.last_played);
            g.shared = o.shared;
        }
        by_id.insert(g.id.clone(), g);
    }
    for g in others {
        by_id.entry(g.id.clone()).or_insert(g);
    }
    let mut games: Vec<Game> = by_id.into_values().collect();
    games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    games
}

#[tauri::command]
fn cached_library() -> Vec<Game> {
    std::fs::read_to_string(library_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

#[tauri::command]
async fn scan_library(app: AppHandle, state: State<'_, AppState>, online: bool) -> Res<Vec<Game>> {
    let (local_steam, detected_id) = steam::scan_local();
    let others: Vec<Game> = tauri::async_runtime::spawn_blocking(|| {
        let mut v = epic::scan();
        v.extend(gog::scan());
        v
    })
    .await
    .map_err(err)?;

    let cfg = settings::load();
    let steam_id = cfg.steam_id.parse::<u64>().ok().or(detected_id);
    let mut owned = Vec::new();
    if online && !cfg.steam_api_key.trim().is_empty() {
        if let Some(id) = steam_id {
            match steam::owned_games(&state.client, cfg.steam_api_key.trim(), id).await {
                Ok(list) => owned = list,
                Err(e) => eprintln!("GetOwnedGames falhou: {e}"),
            }
        }
    } else if let (true, Some(cookie)) = (online, accounts::steam_cookie()) {
        // Conta conectada pela janela de login: lista tudo pela loja.
        match steam::owned_appids(&state.client, &cookie).await {
            Ok(ids) => {
                metadata::fetch_missing(&state.client, &state.meta, &ids).await;
                let names: HashMap<u32, String> = state
                    .meta
                    .meta
                    .lock()
                    .unwrap()
                    .iter()
                    .filter(|(_, m)| !m.name.is_empty() && m.kind.unwrap_or(0) == 0)
                    .map(|(id, m)| (*id, m.name.clone()))
                    .collect();
                owned = steam::games_from_ids(&ids, &names);

                // Família Steam: jogos dos outros membros que você pode jogar.
                if let Some(id) = steam_id {
                    match steam::family_apps(&state.client, &cookie, id).await {
                        Ok(family) => {
                            let fam_ids: Vec<u32> = family.iter().map(|(a, _)| *a).filter(|a| !ids.contains(a)).collect();
                            let mut fam_names: HashMap<u32, String> = family.into_iter().collect();
                            for (a, n) in &names {
                                fam_names.entry(*a).or_insert_with(|| n.clone());
                            }
                            owned.extend(steam::games_from_ids(&fam_ids, &fam_names).into_iter().map(|mut g| {
                                g.shared = true;
                                g
                            }));
                        }
                        Err(e) => eprintln!("Família Steam falhou: {e}"),
                    }
                }
            }
            Err(e) => {
                eprintln!("Biblioteca da Steam falhou: {e}");
                if e.to_string().contains("expirou") {
                    accounts::disconnect_steam();
                    let _ = app.emit("accounts-changed", ());
                }
            }
        }
    }
    // Sem rede, mantém os jogos da conta vistos na última vez.
    if !online || owned.is_empty() {
        owned = state
            .library
            .lock()
            .unwrap()
            .iter()
            .filter(|g| g.source == "steam")
            .cloned()
            .map(|mut g| {
                g.installed = false;
                g.download_progress = None;
                g.busy = false;
                g
            })
            .collect();
    }

    let mut games = merge(local_steam, owned, others);
    sessions::apply(&mut games);
    {
        let matches = state.meta.matches.lock().unwrap();
        for g in games.iter_mut().filter(|g| g.steam_app_id.is_none()) {
            g.steam_app_id = matches.get(&metadata::normalize(&g.title)).copied().flatten();
        }
    }
    let _ = std::fs::write(library_file(), serde_json::to_string(&games).unwrap_or_default());
    *state.library.lock().unwrap() = games.clone();

    // Casa jogos de outras lojas com a Steam em segundo plano (para capas).
    if online {
        let pending: Vec<(String, String)> = games
            .iter()
            .filter(|g| g.steam_app_id.is_none() && !state.meta.matches.lock().unwrap().contains_key(&metadata::normalize(&g.title)))
            .map(|g| (g.id.clone(), g.title.clone()))
            .collect();
        if !pending.is_empty() {
            let app2 = app.clone();
            tauri::async_runtime::spawn(async move {
                let st = app2.state::<AppState>();
                let mut found = false;
                for (_, title) in &pending {
                    found |= metadata::match_title(&st.client, &st.meta, title).await.is_some();
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
                st.meta.persist();
                if found {
                    let _ = app2.emit("library-stale", ());
                }
            });
        }
    }
    Ok(games)
}

#[tauri::command]
async fn get_meta(state: State<'_, AppState>, ids: Vec<u32>) -> Res<Vec<Meta>> {
    metadata::fetch_missing(&state.client, &state.meta, &ids).await;
    let m = state.meta.meta.lock().unwrap();
    Ok(ids.iter().filter_map(|id| m.get(id).cloned()).collect())
}

// ---------- Jogar / instalar ----------

fn find_game(state: &AppState, id: &str) -> Res<Game> {
    state
        .library
        .lock()
        .unwrap()
        .iter()
        .find(|g| g.id == id)
        .cloned()
        .ok_or_else(|| format!("Jogo {id} não encontrado"))
}

fn is_running(game: &Game, sys: &mut sysinfo::System) -> bool {
    if game.source == "steam" {
        if let Some(app_id) = game.steam_app_id {
            if steam::running_app_id() == app_id {
                return true;
            }
        }
    }
    let Some(dir) = game.install_dir.as_deref().filter(|d| !d.is_empty()) else { return false };
    let dir = Path::new(dir);
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    sys.processes().values().any(|p| p.exe().is_some_and(|e| e.starts_with(dir)))
}

/// Esconde a hub enquanto o jogo roda e volta quando ele fecha.
fn watch_game(app: AppHandle, game: Game) {
    std::thread::spawn(move || {
        let mut sys = sysinfo::System::new();
        let start = Instant::now();
        while !is_running(&game, &mut sys) {
            if start.elapsed() > Duration::from_secs(180) {
                let _ = app.emit("game-state", serde_json::json!({ "id": game.id, "running": false }));
                bring_to_front(&app);
                return;
            }
            std::thread::sleep(Duration::from_secs(2));
        }
        let _ = app.emit("game-state", serde_json::json!({ "id": game.id, "running": true }));
        if let Some(w) = main_window(&app) {
            let _ = w.hide();
        }
        let session = sessions::start(&game.id);
        let mut beat = Instant::now();
        overlay::start(&app, &game);
        // Folga para launchers que trocam de processo ao abrir.
        let mut misses = 0;
        loop {
            std::thread::sleep(Duration::from_secs(3));
            if is_running(&game, &mut sys) {
                misses = 0;
            } else {
                misses += 1;
                if misses >= 3 {
                    break;
                }
            }
            if beat.elapsed() >= Duration::from_secs(60) {
                sessions::heartbeat(&game.id, session);
                beat = Instant::now();
            }
        }
        sessions::finish(&game.id, session);
        overlay::stop(&app);
        let _ = app.emit("game-state", serde_json::json!({ "id": game.id, "running": false }));
        bring_to_front(&app);
    });
}

fn open_target(target: &str, dir: Option<&str>) -> Res<()> {
    if target.contains("://") {
        tauri_plugin_opener::open_url(target, None::<&str>).map_err(err)
    } else {
        let mut cmd = std::process::Command::new(target);
        if let Some(d) = dir {
            cmd.current_dir(d);
        }
        cmd.creation_flags(0x0000_0008).spawn().map(|_| ()).map_err(err)
    }
}

#[tauri::command]
fn launch_game(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let game = find_game(&state, &id)?;
    open_target(&game.launch, game.launch_dir.as_deref())?;
    watch_game(app, game);
    Ok(())
}

#[tauri::command]
fn install_game(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<()> {
    let game = find_game(&state, &id)?;
    let uri = game.install_uri.clone().ok_or("Esse jogo não tem como instalar por aqui")?;
    open_target(&uri, None)?;
    // A loja abre a janela de confirmação; volta para a hub quando o download começar.
    if game.source == "steam" {
        if let (Some(app_id), Some(root)) = (game.steam_app_id, steam::root()) {
            std::thread::spawn(move || {
                let start = Instant::now();
                let manifest = format!("appmanifest_{app_id}.acf");
                while start.elapsed() < Duration::from_secs(240) {
                    std::thread::sleep(Duration::from_secs(2));
                    let found = steam_libraries_contain(&root, &manifest);
                    if found {
                        let _ = app.emit("library-stale", ());
                        bring_to_front(&app);
                        return;
                    }
                }
            });
        }
    }
    Ok(())
}

fn steam_libraries_contain(root: &Path, manifest: &str) -> bool {
    let vdf_path = root.join(r"steamapps\libraryfolders.vdf");
    let mut libs = vec![root.to_path_buf()];
    if let Ok(t) = std::fs::read_to_string(vdf_path) {
        let v = vdf::parse(&t);
        if let Some(f) = v.get("libraryfolders") {
            for (_, l) in f.entries() {
                if let Some(p) = l.str("path") {
                    libs.push(p.replace("\\\\", "\\").into());
                }
            }
        }
    }
    libs.iter().any(|l| l.join("steamapps").join(manifest).exists())
}

// ---------- Modo console ----------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    console_active: bool,
    launched_with_console: bool,
    sunshine_installed: bool,
    sunshine_registered: bool,
}

#[tauri::command]
fn status(state: State<'_, AppState>) -> Status {
    Status {
        console_active: console_mode::is_active(),
        launched_with_console: state.launched_with_console,
        sunshine_installed: sunshine::is_installed(),
        sunshine_registered: sunshine::is_registered(),
    }
}

#[tauri::command]
async fn enter_console(app: AppHandle) -> Res<console_mode::Report> {
    if let Some(w) = main_window(&app) {
        let _ = w.set_fullscreen(true);
    }
    let cfg = settings::load();
    tauri::async_runtime::spawn_blocking(move || console_mode::enter(&cfg))
        .await
        .map_err(err)
}

#[tauri::command]
async fn exit_console(app: AppHandle, quit: bool) -> Res<()> {
    tauri::async_runtime::spawn_blocking(console_mode::exit).await.map_err(err)?;
    if quit {
        app.exit(0);
    } else if let Some(w) = main_window(&app) {
        let _ = w.set_fullscreen(false);
    }
    Ok(())
}

// ---------- Contas ----------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    name: Option<String>,
    avatar: Option<String>,
    steam_connected: bool,
}

#[tauri::command]
fn profile() -> Profile {
    let p = steam::profile();
    Profile {
        name: p.as_ref().map(|p| p.1.clone()),
        avatar: p.and_then(|p| p.2),
        steam_connected: accounts::steam_cookie().is_some() || !settings::load().steam_api_key.trim().is_empty(),
    }
}

// Precisa ser async: no Windows, janela criada em comando síncrono fica em branco (trava o WebView2).
#[tauri::command]
async fn connect_steam(app: AppHandle) -> Res<()> {
    accounts::open_steam_login(&app).map_err(err)
}

#[tauri::command]
fn disconnect_steam(app: AppHandle) {
    accounts::disconnect_steam();
    let _ = app.emit("accounts-changed", ());
}

#[tauri::command]
async fn achievements(state: State<'_, AppState>, app_id: u32) -> Res<Vec<steam::Achievement>> {
    let cfg = settings::load();
    let id = cfg
        .steam_id
        .parse::<u64>()
        .ok()
        .or_else(|| steam::profile().map(|p| p.0))
        .ok_or("Steam não encontrada neste PC")?;
    steam::achievements(&state.client, id, app_id).await.map_err(err)
}

#[tauri::command]
fn toggle_fullscreen(app: AppHandle) {
    if let Some(w) = main_window(&app) {
        let fs = w.is_fullscreen().unwrap_or(false);
        let _ = w.set_fullscreen(!fs);
    }
}

#[tauri::command]
fn app_ready(app: AppHandle) {
    if let Some(w) = main_window(&app) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

// ---------- Configurações ----------

#[tauri::command]
fn get_settings() -> Settings {
    settings::load()
}

#[tauri::command]
fn save_settings(value: Settings) -> Res<()> {
    settings::save(&value).map_err(err)
}

#[tauri::command]
async fn register_sunshine() -> Res<()> {
    tauri::async_runtime::spawn_blocking(sunshine::register)
        .await
        .map_err(err)?
        .map_err(err)
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();

    // Chamado pelo Sunshine ao encerrar a transmissão: só desfaz e sai.
    if args.iter().any(|a| a == "--exit-console") {
        console_mode::exit();
        return;
    }
    // --console força o modo console; --no-console abre como app comum (para desenvolver).
    // No build de desenvolvimento nunca liga sozinho (fecharia o editor/terminal de quem está testando).
    let console = !args.iter().any(|a| a == "--no-console")
        && (args.iter().any(|a| a == "--console")
            || (!cfg!(debug_assertions) && settings::load().console_on_startup));

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _| {
            if argv.iter().any(|a| a == "--console") {
                let _ = app.emit("request-console", ());
            }
            bring_to_front(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            // Aqui (e não antes): a segunda instância sai antes do setup e não fecha a sessão aberta.
            sessions::recover();
            if console {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_fullscreen(true);
                }
            }
            Ok(())
        })
        .manage(AppState {
            client: reqwest::Client::builder()
                .user_agent("CouchHub/0.1")
                .timeout(Duration::from_secs(20))
                .build()
                .expect("http client"),
            meta: MetaCache::load(),
            library: Mutex::new(cached_library()),
            launched_with_console: console,
        })
        .invoke_handler(tauri::generate_handler![
            cached_library,
            scan_library,
            get_meta,
            launch_game,
            install_game,
            status,
            enter_console,
            exit_console,
            toggle_fullscreen,
            app_ready,
            quit_app,
            get_settings,
            save_settings,
            register_sunshine,
            profile,
            connect_steam,
            disconnect_steam,
            achievements,
            sessions::play_sessions,
            news::game_news,
            hltb::hltb_times,
            storage::storage_drives,
            storage::folder_sizes,
            storage::install_targets,
            storage::uninstall_game,
            storage::open_steam_storage,
            console_mode::console_running_apps,
            console_mode::console_usage,
            console_mode::console_defaults,
            console_mode::console_pick_file,
            overlay::ingame_resume,
            overlay::ingame_stay,
            overlay::ingame_close_game,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar a Couch Hub");
}
