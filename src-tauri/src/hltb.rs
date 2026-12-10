//! Quanto tempo leva para zerar, pelo HowLongToBeat. Não há API oficial: usa a
//! mesma busca do site (POST /api/search/site com um token de /init). Se o site
//! mudar e algo quebrar, devolve erro e a interface só esconde o painel.

use crate::settings::data_dir;
use crate::{err, AppState, Res};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

const SITE: &str = "https://howlongtobeat.com";
/// O token do /init vem amarrado ao User-Agent: as duas chamadas usam o mesmo.
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/// Caminho atual da busca; se o /init sumir, é redescoberto no JS do site.
const DEFAULT_PATH: &str = "/api/search/site";
const HIT_MAX_AGE: u64 = 30 * 86400;
const MISS_MAX_AGE: u64 = 3 * 86400;
const MIN_SCORE: f64 = 0.75;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HltbTimes {
    id: u64,
    name: String,
    /// Horas; None quando ninguém registrou aquele estilo.
    main: Option<f64>,
    extra: Option<f64>,
    complete: Option<f64>,
}

#[derive(Serialize, Deserialize)]
struct Cached {
    at: u64,
    times: Option<HltbTimes>,
}

struct Session {
    path: String,
    token: Option<(String, Instant)>,
}

static SESSION: Mutex<Session> = Mutex::new(Session { path: String::new(), token: None });

fn cache_file() -> std::path::PathBuf {
    data_dir().join("hltb-cache.json")
}

fn load_cache() -> HashMap<String, Cached> {
    std::fs::read_to_string(cache_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[tauri::command]
pub async fn hltb_times(state: State<'_, AppState>, title: String, year: Option<i32>) -> Res<Option<HltbTimes>> {
    let query = clean_title(&title);
    if query.is_empty() {
        return Ok(None);
    }
    let key = format!("{}|{}", normalize(&query), year.unwrap_or(0));
    if let Some(c) = load_cache().get(&key) {
        let max = if c.times.is_some() { HIT_MAX_AGE } else { MISS_MAX_AGE };
        if now().saturating_sub(c.at) < max {
            return Ok(c.times.clone());
        }
    }
    // Erro de rede/site não vira "não encontrado" no cache: tenta de novo na próxima.
    let times = lookup(&state.client, &query, year).await.map_err(err)?;
    let mut cache = load_cache();
    cache.insert(key, Cached { at: now(), times: times.clone() });
    let _ = std::fs::write(cache_file(), serde_json::to_string(&cache).unwrap_or_default());
    Ok(times)
}

async fn lookup(client: &reqwest::Client, query: &str, year: Option<i32>) -> anyhow::Result<Option<HltbTimes>> {
    let results = search(client, query).await?;
    Ok(best_match(&results, query, year))
}

fn site_get(client: &reqwest::Client, url: &str) -> reqwest::RequestBuilder {
    client
        .get(url)
        .header(reqwest::header::USER_AGENT, UA)
        .header(reqwest::header::REFERER, format!("{SITE}/"))
        .timeout(Duration::from_secs(15))
}

async fn init_token(client: &reqwest::Client, path: &str) -> anyhow::Result<String> {
    let t = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis();
    let body: Value = site_get(client, &format!("{SITE}{path}/init?t={t}")).send().await?.error_for_status()?.json().await?;
    body.get("token")
        .and_then(Value::as_str)
        .map(String::from)
        .ok_or_else(|| anyhow::anyhow!("init sem token"))
}

/// Procura no JS do site o caminho que antecede "/init?t=" (ex.: `/api/search/site`).
async fn discover_path(client: &reqwest::Client) -> anyhow::Result<String> {
    let html = site_get(client, SITE).send().await?.text().await?;
    let mut chunks: Vec<&str> = html
        .match_indices("/_next/static/chunks/")
        .filter_map(|(i, _)| {
            let rest = &html[i..];
            let end = rest.find('"')?;
            rest[..end].ends_with(".js").then_some(&rest[..end])
        })
        .collect();
    chunks.dedup();
    for chunk in chunks {
        let Ok(resp) = site_get(client, &format!("{SITE}{chunk}")).send().await else { continue };
        let Ok(js) = resp.text().await else { continue };
        if let Some(path) = path_in_js(&js) {
            return Ok(path);
        }
    }
    anyhow::bail!("busca do HowLongToBeat não encontrada no site")
}

fn path_in_js(js: &str) -> Option<String> {
    let i = js.find("/init?t=")?;
    let start = js[..i].rfind("/api/")?;
    let path = &js[start..i];
    (path.len() < 60 && path.chars().all(|c| c.is_ascii_alphanumeric() || c == '/' || c == '_' || c == '-'))
        .then(|| path.to_string())
}

/// Token válido (reaproveitado por alguns minutos) e o caminho da busca.
async fn session(client: &reqwest::Client, fresh: bool) -> anyhow::Result<(String, String)> {
    let (path, cached) = {
        let s = SESSION.lock().unwrap();
        let path = if s.path.is_empty() { DEFAULT_PATH.to_string() } else { s.path.clone() };
        let tok = s.token.as_ref().filter(|(_, at)| !fresh && at.elapsed() < Duration::from_secs(10 * 60)).map(|(t, _)| t.clone());
        (path, tok)
    };
    if let Some(tok) = cached {
        return Ok((path, tok));
    }
    let (path, token) = match init_token(client, &path).await {
        Ok(t) => (path, t),
        Err(_) => {
            let found = discover_path(client).await?;
            let t = init_token(client, &found).await?;
            (found, t)
        }
    };
    let mut s = SESSION.lock().unwrap();
    s.path = path.clone();
    s.token = Some((token.clone(), Instant::now()));
    Ok((path, token))
}

async fn search(client: &reqwest::Client, query: &str) -> anyhow::Result<Vec<Value>> {
    let body = json!({
        "searchType": "games",
        "searchTerms": query.split_whitespace().collect::<Vec<_>>(),
        "searchPage": 1,
        "size": 20,
        "searchOptions": {
            "games": {
                "userId": 0, "platform": "", "sortCategory": "popular", "rangeCategory": "main",
                "rangeTime": { "min": null, "max": null },
                "gameplay": { "perspective": "", "flow": "", "genre": "", "difficulty": "" },
                "rangeYear": { "min": "", "max": "" }, "modifier": ""
            },
            "users": { "sortCategory": "postcount" },
            "lists": { "sortCategory": "follows" },
            "filter": "", "sort": 0, "randomizer": 0
        },
        "useCache": true
    });
    for attempt in 0..2 {
        let (path, token) = session(client, attempt > 0).await?;
        let resp = client
            .post(format!("{SITE}{path}"))
            .header(reqwest::header::USER_AGENT, UA)
            .header(reqwest::header::REFERER, format!("{SITE}/"))
            .header(reqwest::header::ORIGIN, SITE)
            .header("x-auth-token", token)
            .timeout(Duration::from_secs(15))
            .json(&body)
            .send()
            .await?;
        // 403 = token vencido; 404 = caminho mudou (a segunda volta pega token novo).
        if matches!(resp.status().as_u16(), 403 | 404) && attempt == 0 {
            if resp.status().as_u16() == 404 {
                SESSION.lock().unwrap().path.clear();
            }
            continue;
        }
        let v: Value = resp.error_for_status()?.json().await?;
        return Ok(v.get("data").and_then(Value::as_array).cloned().unwrap_or_default());
    }
    anyhow::bail!("HowLongToBeat recusou a busca")
}

// ---------- Escolha do resultado ----------

/// Palavras que antecedem "Edition" e não fazem parte do nome no HLTB.
const EDITION_WORDS: &[&str] = &[
    "game", "of", "the", "year", "goty", "definitive", "deluxe", "complete", "ultimate", "gold", "enhanced", "special",
    "standard", "anniversary", "digital", "premium", "collector's", "collectors", "legendary", "director's", "directors",
    "royal", "final", "remastered", "extended", "classic", "maximum", "platinum",
];

/// Tira ™®© e sufixos de edição ("- Game of the Year Edition", "Definitive Edition").
pub fn clean_title(title: &str) -> String {
    let t: String = title.chars().filter(|c| !matches!(c, '™' | '®' | '©')).collect();
    let mut words: Vec<&str> = t.split_whitespace().collect();
    let last_is = |w: &[&str], s: &str| w.last().is_some_and(|x| x.eq_ignore_ascii_case(s));
    if last_is(&words, "edition") {
        words.pop();
        while words.last().is_some_and(|w| EDITION_WORDS.contains(&w.to_lowercase().as_str())) {
            words.pop();
        }
    } else if last_is(&words, "goty") {
        words.pop();
    }
    while words.last().is_some_and(|w| matches!(*w, "-" | "–" | "—" | ":")) {
        words.pop();
    }
    let mut out = words.join(" ");
    while out.ends_with([':', '-', ',']) {
        out.pop();
    }
    out.trim().to_string()
}

fn normalize(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

fn levenshtein(a: &[char], b: &[char]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            cur[j + 1] = (prev[j] + usize::from(ca != cb)).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()]
}

/// 1.0 = mesmo nome (ignorando caixa e pontuação).
fn similarity(a: &str, b: &str) -> f64 {
    let (a, b): (Vec<char>, Vec<char>) = (normalize(a).chars().collect(), normalize(b).chars().collect());
    let len = a.len().max(b.len());
    if len == 0 {
        return 0.0;
    }
    1.0 - levenshtein(&a, &b) as f64 / len as f64
}

fn hours(secs: Option<u64>) -> Option<f64> {
    secs.filter(|&s| s > 0).map(|s| (s as f64 / 360.0).round() / 10.0)
}

fn best_match(results: &[Value], query: &str, year: Option<i32>) -> Option<HltbTimes> {
    let mut best: Option<(f64, &Value)> = None;
    for r in results {
        let name = r.get("game_name").and_then(Value::as_str).unwrap_or("");
        let alias = r.get("game_alias").and_then(Value::as_str).unwrap_or("");
        let mut score = std::iter::once(name)
            .chain(alias.split(','))
            .map(|n| similarity(query, n.trim()))
            .fold(0.0, f64::max);
        // Remakes e reboots com o mesmo nome: o ano de lançamento desempata.
        let released = r.get("release_world").and_then(Value::as_i64).unwrap_or(0) as i32;
        if let (Some(y), true) = (year, released > 0) {
            if (y - released).abs() <= 1 {
                score += 0.1;
            }
        }
        if score >= MIN_SCORE && best.is_none_or(|(s, _)| score > s) {
            best = Some((score, r));
        }
    }
    let (_, r) = best?;
    let n = |k: &str| r.get(k).and_then(Value::as_u64);
    let times = HltbTimes {
        id: n("game_id")?,
        name: r.get("game_name").and_then(Value::as_str).unwrap_or("").to_string(),
        main: hours(n("comp_main")),
        extra: hours(n("comp_plus")),
        complete: hours(n("comp_100")),
    };
    (times.main.is_some() || times.extra.is_some() || times.complete.is_some()).then_some(times)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limpa_titulos() {
        assert_eq!(clean_title("Cyberpunk 2077™"), "Cyberpunk 2077");
        assert_eq!(clean_title("The Witcher 3: Wild Hunt - Game of the Year Edition"), "The Witcher 3: Wild Hunt");
        assert_eq!(clean_title("Divinity: Original Sin 2 - Definitive Edition"), "Divinity: Original Sin 2");
        assert_eq!(clean_title("DARK SOULS™: REMASTERED"), "DARK SOULS: REMASTERED");
        assert_eq!(clean_title("Borderlands GOTY"), "Borderlands");
        assert_eq!(clean_title("Celeste"), "Celeste");
    }

    #[test]
    fn escolhe_pelo_nome_e_ano() {
        let results = vec![
            json!({ "game_id": 1, "game_name": "Resident Evil 4 (2005)", "game_alias": "Biohazard 4", "release_world": 2005, "comp_main": 57600, "comp_plus": 0, "comp_100": 90000 }),
            json!({ "game_id": 2, "game_name": "Resident Evil 4", "game_alias": "", "release_world": 2023, "comp_main": 57600, "comp_plus": 72000, "comp_100": 0 }),
            json!({ "game_id": 3, "game_name": "Hades II", "game_alias": "Hades 2", "release_world": 2025, "comp_main": 115099 }),
        ];
        let hit = best_match(&results, "Resident Evil 4", Some(2023)).unwrap();
        assert_eq!(hit.id, 2);
        assert_eq!(hit.main, Some(16.0));
        assert_eq!(hit.complete, None);
        assert_eq!(best_match(&results, "Hades 2", None).unwrap().id, 3);
        assert!(best_match(&results, "Celeste", None).is_none());
    }

    #[test]
    fn acha_caminho_no_js() {
        let js = r#"er=async()=>{try{let e=await fetch(`/api/search/site/init?t=${Date.now()}`);"#;
        assert_eq!(path_in_js(js).as_deref(), Some("/api/search/site"));
    }

    /// `cargo test --lib -- --ignored hltb_ao_vivo --nocapture` (precisa de internet).
    #[test]
    #[ignore]
    fn hltb_ao_vivo() {
        tauri::async_runtime::block_on(async {
            let client = reqwest::Client::new();
            for (title, year, min_main) in [("Hades", 2020, 15.0), ("Cyberpunk 2077™", 2020, 15.0), ("Celeste", 2018, 5.0)] {
                let t = lookup(&client, &clean_title(title), Some(year)).await.unwrap().unwrap_or_else(|| panic!("{title} sem resultado"));
                println!("{title}: {t:?}");
                assert!(t.main.unwrap() > min_main);
            }
            assert!(discover_path(&client).await.is_ok());
        });
    }
}
