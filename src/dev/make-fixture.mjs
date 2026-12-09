// Gera src/dev/fixture.json com jogos instalados da Steam + metadados reais,
// para testar a interface no navegador sem o backend Rust.
import fs from "node:fs";
const steam = "C:/Program Files (x86)/Steam/steamapps";
const IMG = "https://shared.akamai.steamstatic.com/store_item_assets/";
const VID = "https://video.akamai.steamstatic.com/store_trailers/";
const skip = new Set([228980, 431960]);
const games = fs.readdirSync(steam).filter((f) => /^appmanifest_\d+\.acf$/.test(f)).map((f) => {
  const t = fs.readFileSync(`${steam}/${f}`, "latin1");
  const g = (k) => t.match(new RegExp(`"${k}"[ \\t]+"([^"]*)"`, "i"))?.[1];
  const id = +g("appid");
  return { id: `steam:${id}`, source: "steam", title: Buffer.from(g("name") ?? "?", "latin1").toString("utf8"), installed: true,
    sizeBytes: +g("SizeOnDisk"), lastPlayed: +g("LastPlayed") || undefined, steamAppId: id,
    playtimeMin: Math.round(Math.random() * 6000) };
}).filter((g) => g.title !== "?" && !skip.has(g.steamAppId));
// Alguns não instalados + um da Epic para ver os estados.
games.push({ id: "steam:1174180", source: "steam", title: "Red Dead Redemption 2", installed: false, steamAppId: 1174180, playtimeMin: 4200, lastPlayed: 1730000000 });
games.push({ id: "steam:292030", source: "steam", title: "The Witcher 3: Wild Hunt", installed: false, steamAppId: 292030, playtimeMin: 9100 });
games.push({ id: "steam:1145360", source: "steam", title: "Hades", installed: false, steamAppId: 1145360, downloadProgress: 0.42 });
games.push({ id: "epic:Fortnite", source: "epic", title: "Fortnite", installed: false, steamAppId: undefined });
const ids = games.map((g) => g.steamAppId).filter(Boolean);
const input = { ids: ids.map((appid) => ({ appid })), context: { language: "brazilian", country_code: "BR" },
  data_request: { include_assets: true, include_basic_info: true, include_trailers: true, include_screenshots: true, include_release: true } };
const r = await fetch("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(JSON.stringify(input))).then((r) => r.json());
const meta = {};
for (const it of r.response.store_items) {
  if (!it.appid) continue;
  const fmt = it.assets?.asset_url_format ?? "";
  const a = (k) => it.assets?.[k] ? IMG + fmt.replace("${FILENAME}", it.assets[k]) : undefined;
  const tr = it.trailers?.highlights?.[0] ?? it.trailers?.other_trailers?.[0];
  meta[it.appid] = { appId: it.appid, name: it.name, description: it.basic_info?.short_description ?? "",
    developers: (it.basic_info?.developers ?? []).map((d) => d.name), release: it.release?.steam_release_date,
    capsule: a("library_capsule_2x") ?? a("library_capsule"), hero: a("library_hero_2x") ?? a("library_hero") ?? a("page_background"),
    header: a("header_2x") ?? a("header"), logo: `${IMG}steam/apps/${it.appid}/logo.png`,
    microTrailer: tr?.microtrailer?.find((m) => m.type === "video/mp4") ? VID + tr.microtrailer.find((m) => m.type === "video/mp4").filename : undefined,
    trailer: tr?.adaptive_trailers?.find((m) => m.encoding === "hls_h264") ? VID + tr.adaptive_trailers.find((m) => m.encoding === "hls_h264").cdn_path : undefined,
    trailerPoster: tr?.screenshot_full ? `${IMG}steam/apps/${tr.screenshot_full}` : undefined,
    screenshots: (it.screenshots?.all_ages_screenshots ?? []).slice(0, 8).map((s) => IMG + s.filename) };
}
fs.writeFileSync("src/dev/fixture.json", JSON.stringify({ games, meta }, null, 1));
console.log(games.length, "jogos,", Object.keys(meta).length, "com metadados");
