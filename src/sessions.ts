// Sessões dos jogos abertos pela hub: base da tela de Estatísticas e da "última sessão" nos detalhes.

import { createSignal } from "solid-js";
import { api, on, type PlaySession } from "./api";

export const [sessions, setSessions] = createSignal<PlaySession[]>([]);

let loaded = false;
const reload = () => api.playSessions().then(setSessions).catch(() => {});

/** Carrega na primeira tela que precisar; depois o fim de cada jogo atualiza sozinho. */
export function ensureSessions() {
  if (loaded) return;
  loaded = true;
  reload();
  on<{ running: boolean }>("game-state", ({ running }) => {
    if (!running) reload();
  });
}

/** Última sessão e quantas foram registradas para um jogo. */
export function gameSessions(id: string) {
  const list = sessions().filter((s) => s.gameId === id);
  return { count: list.length, last: list.reduce<PlaySession | undefined>((a, s) => (!a || s.end > a.end ? s : a), undefined) };
}

// ---------- Agregação por dia (calendário local) ----------

const DAY = 86_400_000;
export const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const nextDay = (dayStart: number) => {
  const d = new Date(dayStart);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** Minutos jogados por dia (chave = início do dia em ms). Sessão que vira a noite é dividida. */
export function minutesByDay(list: PlaySession[]) {
  const out = new Map<number, number>();
  for (const s of list) {
    let a = s.start * 1000;
    const b = s.end * 1000;
    while (a < b) {
      const day = startOfDay(a);
      const cut = Math.min(b, nextDay(day));
      out.set(day, (out.get(day) ?? 0) + (cut - a) / 60_000);
      a = cut;
    }
  }
  return out;
}

/** Minutos de cada jogo a partir de `since` (ms), do mais jogado ao menos. */
export function minutesByGame(list: PlaySession[], since = 0) {
  const out = new Map<string, number>();
  for (const s of list) {
    const a = Math.max(s.start * 1000, since);
    const b = s.end * 1000;
    if (b > a) out.set(s.gameId, (out.get(s.gameId) ?? 0) + (b - a) / 60_000);
  }
  return [...out].sort((x, y) => y[1] - x[1]);
}

/** Dias seguidos com jogo até hoje; se hoje ainda não teve, conta até ontem (a sequência segue viva). */
export function streak(byDay: Map<number, number>, now = Date.now()) {
  let day = startOfDay(now);
  if (!byDay.get(day)) day = startOfDay(day - DAY / 2);
  let n = 0;
  while (byDay.get(day)) {
    n++;
    day = startOfDay(day - DAY / 2);
  }
  return n;
}

/** Início da semana (segunda-feira) e do mês, em ms. */
export function periodStarts(now = Date.now()) {
  const d = new Date(now);
  const week = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
  const month = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return { week, month };
}
