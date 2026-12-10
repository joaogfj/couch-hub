import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Fora do app (navegador comum em `pnpm dev`) usa um backend falso.
const inTauri = "__TAURI_INTERNALS__" in window;
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (inTauri) return tauriInvoke<T>(cmd, args);
  if (!import.meta.env.DEV) throw new Error("Couch Hub precisa rodar dentro do app");
  const { mockInvoke } = await import("./dev/mock");
  return (await mockInvoke(cmd, args)) as T;
}

export type Source = "steam" | "epic" | "gog";

export interface Game {
  id: string;
  source: Source;
  title: string;
  installed: boolean;
  installDir?: string;
  sizeBytes?: number;
  lastPlayed?: number;
  playtimeMin?: number;
  steamAppId?: number;
  busy: boolean;
  /** null quando a loja não informa progresso. */
  downloadProgress?: number | null;
  installUri?: string;
  /** Arte da própria loja (Epic), quando não há app da Steam correspondente. */
  cover?: string | null;
  hero?: string | null;
  /** Emprestado pela Família Steam. */
  shared?: boolean;
  /** Só na interface: ids do mesmo jogo em outras lojas (o primeiro é este). */
  copies?: string[];
}

export interface Profile {
  name?: string | null;
  avatar?: string | null;
  steamConnected: boolean;
}

export interface Achievement {
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt?: number | null;
}

export interface Meta {
  appId: number;
  name: string;
  description: string;
  developers: string[];
  release?: number;
  capsule?: string;
  hero?: string;
  header?: string;
  logo?: string;
  microTrailer?: string;
  trailer?: string;
  trailerPoster?: string;
  screenshots: string[];
  genres?: string[];
  controller?: "full" | "partial" | "none";
  playstation?: boolean;
  deck?: "verified" | "playable" | "unsupported";
  players?: PlayerMode[];
  reviews?: { label: string; percent: number; count: number };
  ageRating?: string;
  ageDescriptors?: string[];
  ptbr?: { interface: boolean; audio: boolean; subtitles: boolean };
}

export type PlayerMode =
  | "single"
  | "local-coop"
  | "split-screen"
  | "local-pvp"
  | "online-coop"
  | "online-pvp"
  | "lan"
  | "mmo"
  | "coop"
  | "multi"
  | "remote-play-together";

export interface KillEntry {
  process: string;
  label: string;
  enabled: boolean;
  /** Caminho do .exe (apps adicionados pelo usuário): separa apps com o mesmo nome de processo. */
  exe?: string | null;
  /** Adicionado pelo usuário; os padrões só podem ser desligados. */
  custom?: boolean;
  /** Reabrir ao sair do modo console. */
  reopen?: boolean;
}

/** Programa aberto ao entrar ou ao sair do modo console. */
export interface LaunchEntry {
  label: string;
  path: string;
  args: string;
  enabled: boolean;
  /** Só "ao entrar": fecha ao sair do modo console. */
  closeOnExit: boolean;
}

/** App aberto agora (ou escolhido pelo "Procurar…"). */
export interface AppInfo {
  process: string;
  exe?: string | null;
  label: string;
  memoryMb: number;
}

export interface ConsoleUsage {
  /** MB de cada entrada da lista de fechar, na mesma ordem; null = não está aberto. */
  entries: (number | null)[];
  wslMb: number | null;
}

export interface Settings {
  steamApiKey: string;
  steamId: string;
  killList: KillEntry[];
  launchOnEnter: LaunchEntry[];
  launchOnExit: LaunchEntry[];
  shutdownWsl: boolean;
  highPerformancePower: boolean;
  reopenOnExit: boolean;
  muteNotifications: boolean;
  trailerSound: boolean;
  consoleOnStartup: boolean;
  // Aparência
  accentColor: string;
  font: string;
  clockFormat: "24h" | "12h";
  buttonStyle: "auto" | "playstation" | "xbox";
  startupAnimation: boolean;
  customAvatar?: string | null;
  displayName: string;
  // Tela inicial
  /** Jogos por fileira antes do "Ver todos" (0 = todos). */
  homeRowLimit: number;
  homeInstalledSort: "recent" | "playtime" | "alpha" | "size";
  homeLibrarySort: "recent" | "playtime" | "alpha";
  // Menu dentro do jogo
  overlayEnabled: boolean;
  /** "guide+combo": Guide ou View+Menu; "combo": só View+Menu. */
  overlayTrigger: "guide+combo" | "combo";
}

/** Payload do evento "ingame-menu" (atalho do controle durante o jogo). */
export interface InGameInfo {
  id: string;
  title: string;
  /** Início da sessão, em ms (Unix). */
  startedAt: number;
}

export interface Status {
  consoleActive: boolean;
  launchedWithConsole: boolean;
  sunshineInstalled: boolean;
  sunshineRegistered: boolean;
}

export interface ConsoleReport {
  closed: string[];
  freedMb: number;
  wslStopped: boolean;
}

export interface Drive {
  /** "C:" */
  letter: string;
  label: string;
  total: number;
  free: number;
}

/** Onde dá para instalar: biblioteca da Steam ou disco (Epic/GOG). */
export interface InstallTarget extends Drive {
  path: string;
}

/** Como a desinstalação foi entregue (para explicar o próximo passo). */
export type UninstallMode = "steam" | "uninstaller" | "epic" | "galaxy";

/** Bloco de texto de uma novidade (o backend converte BBCode/HTML; nunca HTML cru). */
export type NewsBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "item"; text: string }
  | { kind: "image"; src: string };

export interface NewsPost {
  id: string;
  title: string;
  /** Unix, segundos. */
  date: number;
  url: string;
  image?: string | null;
  excerpt: string;
  blocks: NewsBlock[];
}

/** Horas para zerar segundo o HowLongToBeat (null = sem dados daquele estilo). */
export interface HltbTimes {
  id: number;
  name: string;
  main?: number | null;
  extra?: number | null;
  complete?: number | null;
}

export const api = {
  cachedLibrary: () => invoke<Game[]>("cached_library"),
  scanLibrary: (online: boolean) => invoke<Game[]>("scan_library", { online }),
  getMeta: (ids: number[]) => invoke<Meta[]>("get_meta", { ids }),
  launch: (id: string) => invoke<void>("launch_game", { id }),
  install: (id: string) => invoke<void>("install_game", { id }),
  status: () => invoke<Status>("status"),
  enterConsole: () => invoke<ConsoleReport>("enter_console"),
  exitConsole: (quit: boolean) => invoke<void>("exit_console", { quit }),
  consoleRunningApps: () => invoke<AppInfo[]>("console_running_apps"),
  consoleUsage: (list: KillEntry[]) => invoke<ConsoleUsage>("console_usage", { list }),
  consoleDefaults: () => invoke<KillEntry[]>("console_defaults"),
  /** Abre a janela do Windows para escolher um programa (null = cancelou). */
  consolePickFile: (launch: boolean) => invoke<AppInfo | null>("console_pick_file", { launch }),
  toggleFullscreen: () => invoke<void>("toggle_fullscreen"),
  ready: () => invoke<void>("app_ready"),
  quit: () => invoke<void>("quit_app"),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (value: Settings) => invoke<void>("save_settings", { value }),
  registerSunshine: () => invoke<void>("register_sunshine"),
  profile: () => invoke<Profile>("profile"),
  connectSteam: () => invoke<void>("connect_steam"),
  disconnectSteam: () => invoke<void>("disconnect_steam"),
  achievements: (appId: number) => invoke<Achievement[]>("achievements", { appId }),
  uninstall: (id: string) => invoke<UninstallMode>("uninstall_game", { id }),
  drives: () => invoke<Drive[]>("storage_drives"),
  folderSizes: (items: { id: string; dir: string }[]) => invoke<Record<string, number>>("folder_sizes", { items }),
  installTargets: (source: Source) => invoke<InstallTarget[]>("install_targets", { source }),
  openSteamStorage: () => invoke<void>("open_steam_storage"),
  playSessions: () => invoke<PlaySession[]>("play_sessions"),
  ingameResume: () => invoke<void>("ingame_resume"),
  ingameStay: () => invoke<void>("ingame_stay"),
  ingameCloseGame: () => invoke<void>("ingame_close_game"),
  gameNews: (appId: number) => invoke<NewsPost[]>("game_news", { appId }),
  hltb: (title: string, year?: number) => invoke<HltbTimes | null>("hltb_times", { title, year }),
};

/** Sessão encerrada de um jogo aberto pela hub. Unix seconds. */
export interface PlaySession {
  gameId: string;
  start: number;
  end: number;
  /** Segundos jogados. */
  duration: number;
}

// No navegador (mock), eventos chegam como CustomEvent "mock:<nome>" na window.
export const on = <T>(event: string, fn: (payload: T) => void) => {
  if (inTauri) return listen<T>(event, (e) => fn(e.payload));
  const h = (e: Event) => fn((e as CustomEvent<T>).detail);
  window.addEventListener(`mock:${event}`, h);
  return Promise.resolve(() => window.removeEventListener(`mock:${event}`, h));
};
