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
};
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
    case "launch_game":
    case "install_game":
      console.info(cmd, args.id);
      return;
    default:
      return;
  }
}
