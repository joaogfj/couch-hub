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
  ],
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
};
let consoleActive = false;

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

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  switch (cmd) {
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
    case "launch_game":
    case "install_game":
      console.info(cmd, args.id);
      return;
    default:
      return;
  }
}
