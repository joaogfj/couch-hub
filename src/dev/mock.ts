// Backend falso para abrir a interface num navegador comum (pnpm dev) sem o
// Rust. Usa src/dev/fixture.json, gerado por `node src/dev/make-fixture.mjs`.

const fixtures = import.meta.glob<{ default: { games: unknown[]; meta: Record<string, unknown> } }>("./fixture.json");

let settings = {
  steamApiKey: "",
  steamId: "",
  killList: [
    { process: "Discord", label: "Discord", enabled: true },
    { process: "firefox", label: "Firefox", enabled: true },
    { process: "chrome", label: "Google Chrome", enabled: true },
    { process: "Spotify", label: "Spotify", enabled: true },
    { process: "wallpaper64", label: "Wallpaper Engine", enabled: true },
    { process: "EpicGamesLauncher", label: "Epic Games Launcher", enabled: false },
  ] as Record<string, unknown>[],
  launchOnEnter: [] as unknown[],
  launchOnExit: [] as unknown[],
  shutdownWsl: true,
  highPerformancePower: true,
  reopenOnExit: true,
  muteNotifications: true,
  trailerSound: false,
  consoleOnStartup: false,
  accentColor: "#2f7dff",
  font: "system",
  clockFormat: "24h",
  buttonStyle: "auto",
  startupAnimation: true,
  customAvatar: null as string | null,
  displayName: "",
  homeRowLimit: 12,
  homeInstalledSort: "recent",
  homeLibrarySort: "playtime",
  overlayEnabled: true,
  overlayTrigger: "guide+combo",
};

// F9 simula o atalho do controle durante um jogo: abre o menu dentro do jogo
// com o primeiro jogo instalado como "rodando".
const emit = (event: string, detail: unknown) => window.dispatchEvent(new CustomEvent(`mock:${event}`, { detail }));
let mockRunning: { id: string; title: string; startedAt: number } | null = null;
window.addEventListener("keydown", async (e) => {
  if (e.key !== "F9") return;
  e.preventDefault();
  if (!mockRunning) {
    const g = ((await data()).games as { id: string; title: string; installed: boolean }[]).find((g) => g.installed);
    mockRunning = { id: g?.id ?? "steam:0", title: g?.title ?? "Jogo de teste", startedAt: Date.now() - 83 * 60_000 };
    emit("game-state", { id: mockRunning.id, running: true });
  }
  emit("ingame-menu", mockRunning);
});
let consoleActive = false;
const defaultKillList = settings.killList.map((k) => ({ ...k }));
const mockApps = [
  { process: "chrome", exe: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", label: "Google Chrome", memoryMb: 2240 },
  { process: "firefox", exe: "C:\\Program Files\\Mozilla Firefox\\firefox.exe", label: "Firefox", memoryMb: 1830 },
  { process: "Code", exe: "C:\\Users\\voce\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe", label: "Visual Studio Code", memoryMb: 1210 },
  { process: "Discord", exe: "C:\\Users\\voce\\AppData\\Local\\Discord\\app-1.0.9180\\Discord.exe", label: "Discord", memoryMb: 410 },
  { process: "Spotify", exe: "C:\\Users\\voce\\AppData\\Roaming\\Spotify\\Spotify.exe", label: "Spotify", memoryMb: 260 },
  { process: "python", exe: "C:\\Ferramentas\\bot\\python.exe", label: "Python", memoryMb: 180 },
  { process: "python", exe: "C:\\Python312\\python.exe", label: "Python", memoryMb: 95 },
  { process: "DS4Windows", exe: "C:\\Ferramentas\\DS4Windows\\DS4Windows.exe", label: "DS4Windows", memoryMb: 85 },
];

const GB = 1024 ** 3;
const DRIVES = [
  { letter: "C:", label: "Windows", total: 1000 * GB, free: 182 * GB },
  { letter: "D:", label: "Jogos", total: 2000 * GB, free: 940 * GB },
];

// A fixture não tem pasta de instalação: espalha os jogos entre C: e D: e
// inclui um do GOG sem tamanho (medido por folder_sizes).
function withDirs(games: unknown[]) {
  const list = (games as { installed: boolean; installDir?: string; title: string }[]).map((g, i) =>
    g.installed && !g.installDir
      ? { ...g, installDir: `${i % 3 ? "D:\\SteamLibrary" : "C:\\Program Files (x86)\\Steam"}\\steamapps\\common\\${g.title}` }
      : g,
  );
  return [...list, { id: "gog:1207658924", source: "gog", title: "The Witcher: Enhanced Edition", installed: true, installDir: "D:\\GOG Games\\The Witcher" }];
}

async function data() {
  const load = fixtures["./fixture.json"];
  return load ? (await load()).default : { games: [], meta: {} };
}

// Sessões fictícias dos últimos 40 dias (sempre as mesmas): os 5 últimos dias seguidos com jogo,
// para a sequência aparecer na tela de Estatísticas.
function mockSessions(games: { id: string; installed: boolean }[]) {
  const ids = games.filter((g) => g.installed).slice(0, 6).map((g) => g.id);
  if (!ids.length) return [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: { gameId: string; start: number; end: number; duration: number }[] = [];
  const today = new Date();
  for (let back = 40; back >= 0; back--) {
    if (back > 4 && rand() < 0.45) continue;
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 19, 0).getTime() / 1000;
    const n = 1 + Math.floor(rand() * 2);
    let t = day + Math.floor(rand() * 3600);
    for (let k = 0; k < n; k++) {
      const duration = 60 * (15 + Math.floor(rand() * 150));
      // Hoje: só sessões que já terminaram.
      if (t + duration > Date.now() / 1000) break;
      out.push({ gameId: ids[Math.floor(rand() * ids.length)], start: t, end: t + duration, duration });
      t += duration + 600;
    }
  }
  return out;
}

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  switch (cmd) {
    case "play_sessions":
      return mockSessions(withDirs((await data()).games) as { id: string; installed: boolean }[]);
    case "cached_library":
    case "scan_library":
      return withDirs((await data()).games);
    case "storage_drives":
      return DRIVES;
    case "install_targets":
      return args.source === "steam"
        ? [
            { ...DRIVES[0], path: "C:\\Program Files (x86)\\Steam" },
            { ...DRIVES[1], path: "D:\\SteamLibrary" },
          ]
        : DRIVES.map((d) => ({ ...d, path: `${d.letter}\\` }));
    case "folder_sizes":
      // Tamanho "calculado" estável por id, para a tela de armazenamento.
      return Object.fromEntries(
        (args.items as { id: string }[]).map(({ id }) => [id, ([...id].reduce((s, c) => s + c.charCodeAt(0), 0) % 60) * GB + 2 * GB]),
      );
    case "uninstall_game":
      console.info(cmd, args.id);
      return "steam";
    case "open_steam_storage":
      return;
    case "get_meta": {
      const m = (await data()).meta;
      return (args.ids as number[]).map((id) => m[id]).filter(Boolean);
    }
    case "status":
      return { consoleActive, launchedWithConsole: location.search.includes("console"), sunshineInstalled: true, sunshineRegistered: false };
    case "enter_console":
      consoleActive = true;
      return { closed: ["Discord", "Firefox", "WSL"], freedMb: 3810, wslStopped: true };
    case "exit_console":
      consoleActive = false;
      return;
    case "console_running_apps":
      return mockApps;
    case "console_usage": {
      // Memória fictícia por nome de processo; "não aberto" para o resto.
      const list = args.list as { process: string }[];
      const mem: Record<string, number> = { discord: 410, firefox: 1830, chrome: 2240, spotify: 260, ds4windows: 85 };
      return { entries: list.map((k) => mem[k.process.toLowerCase()] ?? null), wslMb: 2150 };
    }
    case "console_defaults":
      return defaultKillList.map((k) => ({ ...k }));
    case "console_pick_file":
      return args.launch
        ? { process: "DS4Windows", exe: "C:\\Ferramentas\\DS4Windows\\DS4Windows.exe", label: "DS4Windows", memoryMb: 0 }
        : { process: "obs64", exe: "C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe", label: "OBS Studio", memoryMb: 0 };
    case "get_settings":
      return settings;
    case "save_settings":
      settings = args.value as typeof settings;
      return;
    case "profile":
      return { name: "Jogador", avatar: null, steamConnected: false };
    case "achievements":
      return [
        { name: "Primeira vitória", description: "Vença uma partida", icon: "", unlocked: true, unlockedAt: 1765000000 },
        { name: "Mestre", description: "Vença 100 partidas", icon: "", unlocked: false },
      ];
    case "ingame_resume":
    case "ingame_stay":
      console.info(cmd);
      return;
    case "ingame_close_game": {
      // Fecha "depois de um tempo", como o jogo de verdade.
      const g = mockRunning;
      mockRunning = null;
      setTimeout(() => g && emit("game-state", { id: g.id, running: false }), 1500);
      return;
    }
    case "game_news": {
      // Uma novidade de ontem (aparece como "Novo") e duas antigas.
      const day = 86400;
      const t = Math.floor(Date.now() / 1000);
      const img = "https://clan.akamai.steamstatic.com/images/43315153/9a34c5cc606f196b2c47bda595f056ef4c26e8f7.png";
      const intro = "Correções de missões, melhorias de desempenho e mais de 70 mods novos. Veja a lista completa das mudanças abaixo.";
      return [
        {
          id: "3", title: "Atualização 2.51 já disponível", date: t - day, url: "", image: img, excerpt: intro,
          blocks: [
            { kind: "image", src: img },
            { kind: "paragraph", text: intro },
            { kind: "heading", text: "Jogabilidade" },
            ...Array.from({ length: 14 }, (_, i) => ({ kind: "item", text: `Corrigido o problema ${i + 1}, que acontecia em situações bem específicas.` })),
            { kind: "heading", text: "Desempenho" },
            { kind: "paragraph", text: "Melhorias gerais de estabilidade e de uso de memória em todas as plataformas." },
          ],
        },
        {
          id: "2", title: "Trilha sonora ao vivo", date: t - 40 * day, url: "", image: null,
          excerpt: "Assista ao concerto orquestral gravado em Londres, com as músicas do jogo.",
          blocks: [{ kind: "paragraph", text: "Assista ao concerto orquestral gravado em Londres, com as músicas do jogo." }],
        },
        {
          id: "1", title: "Versão 1.0 chegou!", date: t - 400 * day, url: "", image: null,
          excerpt: "Depois de um ano em acesso antecipado, o jogo está completo.",
          blocks: [{ kind: "paragraph", text: "Depois de um ano em acesso antecipado, o jogo está completo." }],
        },
      ];
    }
    case "hltb_times": {
      // Tempos estáveis por título; alguns jogos ficam sem dados (o painel some).
      const n = [...String(args.title)].reduce((s, c) => s + c.charCodeAt(0), 0);
      if (n % 5 === 0) return null;
      const main = 6 + (n % 40);
      return { id: n, name: args.title, main, extra: main * 1.8, complete: n % 3 ? main * 3.2 : null };
    }
    case "launch_game":
    case "install_game":
      console.info(cmd, args.id);
      return;
    default:
      return;
  }
}
