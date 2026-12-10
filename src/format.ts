import type { Source } from "./api";

export const SOURCE_LABEL: Record<Source, string> = { steam: "Steam", epic: "Epic Games", gog: "GOG" };

export function playtime(min?: number) {
  if (!min) return null;
  if (min < 60) return `${min} min jogados`;
  const h = Math.round(min / 6) / 10;
  return `${h.toLocaleString("pt-BR")} h jogadas`;
}

export function size(bytes?: number) {
  if (!bytes) return null;
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

export function lastPlayed(ts?: number) {
  if (!ts) return null;
  const days = Math.floor((Date.now() / 1000 - ts) / 86400);
  if (days <= 0) return "Jogado hoje";
  if (days === 1) return "Jogado ontem";
  if (days < 30) return `Jogado há ${days} dias`;
  return `Jogado em ${new Date(ts * 1000).toLocaleDateString("pt-BR", { month: "short", year: "numeric" })}`;
}

/** "1 h 20 min", "45 min", "3 h". */
export function duration(min: number) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** "hoje", "ontem", "há 3 dias" ou a data, pelo dia do calendário (não por 24 h corridas). */
export function dayAgo(ts: number) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(ts * 1000))) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `há ${days} dias`;
  return new Date(ts * 1000).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

export const year = (ts?: number) => (ts ? new Date(ts * 1000).getFullYear() : null);

export type GameStatus = { label: string; kind: "ok" | "busy" | "missing"; pct?: number };

/** Status único do jogo, usado nas capas, no destaque e nos detalhes. */
export function gameStatus(g: { installed: boolean; busy: boolean; downloadProgress?: number | null }): GameStatus {
  const pct = g.downloadProgress == null ? undefined : Math.round(g.downloadProgress * 100);
  const suffix = pct === undefined ? "…" : ` ${pct}%`;
  if (g.busy) return { label: (g.installed ? "Atualizando" : "Baixando") + suffix, kind: "busy", pct };
  return g.installed ? { label: "Instalado", kind: "ok" } : { label: "Não instalado", kind: "missing" };
}
