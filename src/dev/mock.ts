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

async function data() {
  const load = fixtures["./fixture.json"];
  return load ? (await load()).default : { games: [], meta: {} };
}

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  switch (cmd) {
    case "cached_library":
    case "scan_library":
      return (await data()).games;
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
