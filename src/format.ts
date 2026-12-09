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

export const year = (ts?: number) => (ts ? new Date(ts * 1000).getFullYear() : null);

export type GameStatus = { label: string; kind: "ok" | "busy" | "missing"; pct?: number };

/** Status único do jogo, usado nas capas, no destaque e nos detalhes. */
export function gameStatus(g: { installed: boolean; busy: boolean; downloadProgress?: number | null }): GameStatus {
  const pct = g.downloadProgress == null ? undefined : Math.round(g.downloadProgress * 100);
  const suffix = pct === undefined ? "…" : ` ${pct}%`;
  if (g.busy) return { label: (g.installed ? "Atualizando" : "Baixando") + suffix, kind: "busy", pct };
  return g.installed ? { label: "Instalado", kind: "ok" } : { label: "Não instalado", kind: "missing" };
}
