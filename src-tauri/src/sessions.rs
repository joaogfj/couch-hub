//! Sessões dos jogos abertos pela hub (sessions.json na pasta de dados). Dão tempo de jogo e
//! último acesso para lojas que não informam (Epic, GOG) e alimentam a tela de Estatísticas.

use crate::models::Game;
use crate::settings::data_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

/// Menos que isso é launcher que abriu e fechou (ou erro ao abrir), não uma sessão.
const MIN_SECS: i64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub game_id: String,
    /// Unix seconds.
    pub start: i64,
    /// None enquanto o jogo roda.
    #[serde(default)]
    pub end: Option<i64>,
    /// Segundos jogados (end - start), gravado ao fechar.
    #[serde(default)]
    pub duration: i64,
    /// Último sinal de vida: se a hub cair com o jogo aberto, a sessão fecha aqui.
    #[serde(default)]
    pub seen: i64,
}

// Uma thread por jogo grava no mesmo arquivo.
static LOCK: Mutex<()> = Mutex::new(());

fn file() -> PathBuf {
    data_dir().join("sessions.json")
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn load() -> Vec<Session> {
    std::fs::read_to_string(file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn with(f: impl FnOnce(&mut Vec<Session>)) {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load();
    f(&mut list);
    let _ = std::fs::write(file(), serde_json::to_string(&list).unwrap_or_default());
}

fn close(s: &mut Session, end: i64) {
    s.end = Some(end);
    s.duration = (end - s.start).max(0);
}

/// Grava o início já (sobrevive a uma queda da hub). Devolve o início, que identifica a sessão.
pub fn start(game_id: &str) -> i64 {
    let t = now();
    with(|v| {
        v.push(Session { game_id: game_id.into(), start: t, end: None, duration: 0, seen: t });
    });
    t
}

pub fn heartbeat(game_id: &str, start: i64) {
    with(|v| {
        if let Some(s) = v.iter_mut().find(|s| s.game_id == game_id && s.start == start) {
            s.seen = now();
        }
    });
}

pub fn finish(game_id: &str, start: i64) {
    let t = now();
    with(|v| {
        let Some(i) = v.iter().position(|s| s.game_id == game_id && s.start == start) else { return };
        if t - start < MIN_SECS {
            v.remove(i);
        } else {
            close(&mut v[i], t);
        }
    });
}

/// Na abertura: sessões que ficaram abertas (hub fechada ou travada com o jogo rodando)
/// terminam no último sinal de vida; as curtas demais somem.
pub fn recover() {
    with(|v| {
        v.retain_mut(|s| {
            if s.end.is_some() {
                return true;
            }
            if s.seen - s.start < MIN_SECS {
                return false;
            }
            let seen = s.seen;
            close(s, seen);
            true
        })
    });
}

/// Sessões encerradas, das mais antigas para as mais novas.
pub fn closed() -> Vec<Session> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load().into_iter().filter(|s| s.end.is_some()).collect()
}

#[derive(Debug, Default, PartialEq)]
pub struct Totals {
    pub minutes: u64,
    pub last_played: i64,
    pub count: u32,
}

pub fn totals(sessions: &[Session]) -> HashMap<String, Totals> {
    let mut secs: HashMap<String, (i64, i64, u32)> = HashMap::new();
    for s in sessions {
        let Some(end) = s.end else { continue };
        let e = secs.entry(s.game_id.clone()).or_default();
        e.0 += (end - s.start).max(0);
        e.1 = e.1.max(end);
        e.2 += 1;
    }
    secs.into_iter()
        .map(|(id, (sec, last, count))| (id, Totals { minutes: (sec / 60) as u64, last_played: last, count }))
        .collect()
}

/// Soma as sessões da hub na biblioteca. A Steam já conta o próprio tempo (inclusive dos jogos
/// abertos pela hub): lá só vale o maior dos dois, o que também evita somar duas vezes quando a
/// biblioteca vem do cache. Epic e GOG vêm sempre do disco, sem tempo nenhum: aí soma.
pub fn apply(games: &mut [Game]) {
    apply_totals(games, &totals(&closed()));
}

fn apply_totals(games: &mut [Game], totals: &HashMap<String, Totals>) {
    for g in games.iter_mut() {
        let Some(t) = totals.get(&g.id) else { continue };
        g.last_played = g.last_played.max(Some(t.last_played));
        if t.minutes == 0 {
            continue;
        }
        let cur = g.playtime_min.unwrap_or(0);
        g.playtime_min = Some(if g.source == "steam" { cur.max(t.minutes) } else { cur + t.minutes });
    }
}

#[tauri::command]
pub fn play_sessions() -> Vec<Session> {
    closed()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(id: &str, start: i64, end: Option<i64>) -> Session {
        Session { game_id: id.into(), start, end, duration: 0, seen: start }
    }

    #[test]
    fn totals_soma_so_sessoes_fechadas() {
        let list = vec![
            s("epic:a", 1000, Some(1000 + 30 * 60)),
            s("epic:a", 5000, Some(5000 + 90 * 60)),
            s("epic:a", 9000, None),
            s("gog:b", 100, Some(100 + 59)),
        ];
        let t = totals(&list);
        assert_eq!(t["epic:a"], Totals { minutes: 120, last_played: 5000 + 90 * 60, count: 2 });
        assert_eq!(t["gog:b"].minutes, 0);
        assert_eq!(t["gog:b"].count, 1);
    }

    #[test]
    fn apply_soma_em_outras_lojas_e_nao_duplica_na_steam() {
        let mut t = HashMap::new();
        t.insert("epic:a".to_string(), Totals { minutes: 50, last_played: 2000, count: 1 });
        t.insert("steam:1".to_string(), Totals { minutes: 50, last_played: 3000, count: 1 });
        t.insert("steam:2".to_string(), Totals { minutes: 50, last_played: 10, count: 1 });

        let mut epic = Game::new("epic", "a", "A");
        epic.playtime_min = Some(10);
        let mut steam_sem_dados = Game::new("steam", "1", "B");
        steam_sem_dados.last_played = Some(1000);
        let mut steam_com_dados = Game::new("steam", "2", "C");
        steam_com_dados.playtime_min = Some(600);
        steam_com_dados.last_played = Some(5000);
        let mut games = vec![epic, steam_sem_dados, steam_com_dados];

        apply_totals(&mut games, &t);
        assert_eq!(games[0].playtime_min, Some(60));
        assert_eq!(games[0].last_played, Some(2000));
        assert_eq!(games[1].playtime_min, Some(50));
        assert_eq!(games[1].last_played, Some(3000));
        assert_eq!(games[2].playtime_min, Some(600));
        assert_eq!(games[2].last_played, Some(5000));

        // Biblioteca da Steam vinda do cache (já com as sessões): aplicar de novo não muda nada.
        let mut again = vec![games[1].clone()];
        apply_totals(&mut again, &t);
        assert_eq!(again[0].playtime_min, Some(50));
    }
}
