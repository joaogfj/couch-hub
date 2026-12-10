import { createSignal, createMemo, batch } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { api, on, type Game, type Meta, type Status, type Settings, type Profile } from "./api";

// ---------- Biblioteca ----------

export const [games, setGames] = createStore<Game[]>([]);
export const [loading, setLoading] = createSignal(true);
export const [meta, setMeta] = createStore<Record<number, Meta>>({});
export const [status, setStatus] = createSignal<Status | null>(null);
export const [runningId, setRunningId] = createSignal<string | null>(null);

export const recent = createMemo(() =>
  games
    .filter((g) => g.lastPlayed)
    .slice()
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
    .slice(0, 14),
);
export const installed = createMemo(() => games.filter((g) => g.installed));
export const downloading = createMemo(() => games.filter((g) => g.busy));
export const notInstalled = createMemo(() => games.filter((g) => !g.installed));

export const gameById = (id: string) => games.find((g) => g.id === id);

function setLibrary(list: Game[]) {
  setGames(reconcile(list, { key: "id" }));
  requestMeta(list.map((g) => g.steamAppId).filter((x): x is number => !!x));
}

export async function loadLibrary() {
  const cached = await api.cachedLibrary();
  if (cached.length) {
    setLibrary(cached);
    setLoading(false);
  }
  await refresh(true);
  setLoading(false);
}

let refreshing = false;
export async function refresh(online = false) {
  if (refreshing) return;
  refreshing = true;
  try {
    setLibrary(await api.scanLibrary(online));
  } catch (e) {
    toast(`Erro ao ler a biblioteca: ${e}`);
  } finally {
    refreshing = false;
  }
}

// Metadados em lote: pede o que falta, no máximo um lote por vez.
const pending = new Set<number>();
let flushTimer: number | undefined;
export function requestMeta(ids: number[]) {
  for (const id of ids) if (!meta[id]) pending.add(id);
  if (pending.size && flushTimer === undefined) {
    flushTimer = window.setTimeout(async () => {
      const batchIds = [...pending];
      pending.clear();
      flushTimer = undefined;
      try {
        const list = await api.getMeta(batchIds);
        batch(() => list.forEach((m) => setMeta(m.appId, m)));
      } catch {
        /* sem rede: segue com o que tem */
      }
    }, 60);
  }
}

// ---------- Navegação entre telas ----------

export type View =
  | { name: "home" }
  | { name: "library" }
  | { name: "storage" }
  | { name: "settings" }
  | { name: "stats" }
  | { name: "details"; id: string };

export const TABS = ["home", "library", "storage", "settings"] as const;
export const [stack, setStack] = createSignal<View[]>([{ name: "home" }]);
export const view = () => stack()[stack().length - 1];
export const push = (v: View) => setStack((s) => [...s, v]);
export const pop = () => {
  if (stack().length <= 1) return false;
  setStack((s) => s.slice(0, -1));
  return true;
};
export const switchTab = (name: (typeof TABS)[number]) => setStack([{ name } as View]);

/** Jogo em destaque (fundo da tela). */
export const [featured, setFeatured] = createSignal<string | null>(null);

// ---------- Avisos ----------

export const [toasts, setToasts] = createSignal<{ id: number; text: string }[]>([]);
let toastId = 0;
export function toast(text: string, ms = 4200) {
  const id = ++toastId;
  setToasts((t) => [...t, { id, text }]);
  setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
}

// ---------- Configurações ----------

export const [settings, setSettings] = createSignal<Settings | null>(null);

/** Altera e salva os ajustes. */
export function updateSettings(patch: Partial<Settings>) {
  const cur = settings();
  if (!cur) return;
  const next = { ...cur, ...patch };
  setSettings(next);
  api.saveSettings(next).catch((e) => toast(String(e)));
}

/** Carrega os ajustes uma vez na abertura (aparência, fileiras etc. dependem deles). */
export const loadSettings = () => api.getSettings().then(setSettings).catch(() => {});

// ---------- Conta ----------

export const [profile, setProfile] = createSignal<Profile | null>(null);
export const loadProfile = () => api.profile().then(setProfile).catch(() => {});
/** Nome e foto exibidos: os escolhidos em Ajustes > Aparência ou, sem eles, os da Steam. */
export const myName = () => settings()?.displayName?.trim() || profile()?.name || undefined;
export const myAvatar = () => settings()?.customAvatar || profile()?.avatar || undefined;

// ---------- Eventos do backend ----------

export function wireEvents() {
  on<{ id: string; running: boolean }>("game-state", ({ id, running }) => {
    setRunningId(running ? id : null);
    if (!running) refresh(false);
  });
  on("library-stale", () => refresh(true));
  // Login na Steam concluído (ou sessão expirada): atualiza perfil e biblioteca.
  on("accounts-changed", async () => {
    await loadProfile();
    if (profile()?.steamConnected) toast("Steam conectada. Buscando todos os seus jogos…");
    refresh(true);
  });
  loadProfile();
}

// Enquanto houver download, atualiza o progresso a cada 4s (só leitura local).
setInterval(() => {
  if (!document.hidden && downloading().length) refresh(false);
}, 4000);
