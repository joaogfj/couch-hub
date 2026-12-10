import { createMemo, For, onMount, Show } from "solid-js";
import type { Game } from "../api";
import { gameById, games, meta, push, setFeatured } from "../store";
import {
  ensureSessions, gameSessions, minutesByDay, minutesByGame, periodStarts, sessions, startOfDay, streak,
} from "../sessions";
import { dayAgo, duration, SOURCE_LABEL } from "../format";
import { focusFirst } from "../input";

const DAY = 86_400_000;
/** Rótulo curto da barra: "40 min", "1,5 h". */
const short = (min: number) =>
  min < 1 ? "—" : min < 60 ? `${Math.round(min)} min` : `${(Math.round(min / 6) / 10).toLocaleString("pt-BR")} h`;

export default function Stats() {
  ensureSessions();

  const byDay = createMemo(() => minutesByDay(sessions()));
  const sumSince = (since: number) => [...byDay()].reduce((s, [day, m]) => (day >= since ? s + m : s), 0);
  const totals = createMemo(() => {
    const { week, month } = periodStarts();
    // "No total" usa o tempo da biblioteca (Steam conta o dela; Epic/GOG já vêm com as sessões da hub somadas).
    const library = games.reduce((s, g) => s + (g.playtimeMin ?? 0), 0);
    return { week: sumSince(week), month: sumSince(month), all: library, streak: streak(byDay()) };
  });

  // Últimos 7 dias, de 6 dias atrás até hoje.
  const days = createMemo(() => {
    const today = startOfDay(Date.now());
    return Array.from({ length: 7 }, (_, i) => {
      const day = startOfDay(today - (6 - i) * DAY + DAY / 2);
      const label = i === 6 ? "hoje" : new Date(day).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      return { day, label, min: byDay().get(day) ?? 0 };
    });
  });
  const maxDay = () => Math.max(60, ...days().map((d) => d.min));

  const topMonth = createMemo(() =>
    minutesByGame(sessions(), periodStarts().month)
      .map(([id, min]) => ({ game: gameById(id), min }))
      .filter((x): x is { game: Game; min: number } => !!x.game)
      .slice(0, 5),
  );
  const topAll = createMemo(() =>
    games
      .filter((g) => g.playtimeMin)
      .slice()
      .sort((a, b) => (b.playtimeMin ?? 0) - (a.playtimeMin ?? 0))
      .slice(0, 5)
      .map((g) => ({ game: g, min: g.playtimeMin ?? 0 })),
  );

  onMount(() => requestAnimationFrame(() => focusFirst(".stats-page .stat-bar.today")));

  return (
    <div class="stats-page" data-scroll-y>
      <header class="storage-head" data-row>
        <h1>Estatísticas</h1>
        <p>Semana, mês e dias contam as sessões abertas pela Couch Hub.</p>
      </header>

      <div class="stat-tiles" data-row>
        <Tile label="Esta semana" value={duration(totals().week)} />
        <Tile label="Este mês" value={duration(totals().month)} />
        <Tile label="No total" value={`${Math.round(totals().all / 60).toLocaleString("pt-BR")} h`} sub="toda a biblioteca" />
        <Tile
          label="Sequência"
          value={`${totals().streak} ${totals().streak === 1 ? "dia" : "dias"}`}
          sub={totals().streak ? "jogando seguido" : "jogue hoje para começar"}
        />
      </div>

      <section class="stat-section" data-row>
        <h2>Últimos 7 dias</h2>
        <div class="stat-chart" data-nav-group="stat-days">
          <For each={days()}>
            {(d) => (
              <button
                class="stat-bar"
                classList={{ today: d.label === "hoje", zero: d.min < 1 }}
                data-nav
                aria-label={`${d.label}: ${short(d.min)}`}
              >
                <span class="stat-bar-val">{short(d.min)}</span>
                <span class="stat-bar-track">
                  <i style={{ height: `${(d.min / maxDay()) * 100}%` }} />
                </span>
                <span class="stat-bar-day">{d.label}</span>
              </button>
            )}
          </For>
        </div>
      </section>

      <div class="stat-tops">
        <TopList title="Mais jogados no mês" group="top-month" items={topMonth()} empty="Nenhuma sessão pela hub este mês." />
        <TopList title="Mais jogados de todos os tempos" group="top-all" items={topAll()} empty="Sem tempo de jogo registrado ainda." />
      </div>
    </div>
  );
}

/** Linha dos detalhes: "Última sessão: 1 h 20 min · ontem · 12 sessões". */
export function LastSession(props: { id: string }) {
  ensureSessions();
  const info = () => gameSessions(props.id);
  return (
    <Show when={info().last}>
      {(s) => (
        <div>
          Última sessão: <b>{duration(s().duration / 60)}</b> · {dayAgo(s().end)} · {info().count}{" "}
          {info().count === 1 ? "sessão" : "sessões"}
        </div>
      )}
    </Show>
  );
}

function Tile(props: { label: string; value: string; sub?: string }) {
  return (
    <div class="stat-tile">
      <span>{props.label}</span>
      <b>{props.value}</b>
      <Show when={props.sub}>
        <small>{props.sub}</small>
      </Show>
    </div>
  );
}

function TopList(props: { title: string; group: string; items: { game: Game; min: number }[]; empty: string }) {
  return (
    <section class="stat-section" data-row>
      <h2>{props.title}</h2>
      <Show when={props.items.length} fallback={<p class="storage-empty">{props.empty}</p>}>
        <div class="st-list" data-nav-group={props.group}>
          <For each={props.items}>
            {(x, i) => {
              const art = () => (x.game.steamAppId ? meta[x.game.steamAppId]?.header : undefined) ?? x.game.cover ?? undefined;
              return (
                <button
                  class="st-game stat-top"
                  data-nav
                  onFocus={() => setFeatured(x.game.id)}
                  onClick={() => push({ name: "details", id: x.game.id })}
                >
                  <span class="stat-rank">{i() + 1}</span>
                  <span class="st-art">
                    <Show when={art()}>
                      <img src={art()} alt="" loading="lazy" decoding="async" onError={(e) => e.currentTarget.remove()} />
                    </Show>
                  </span>
                  <span class="st-name">
                    <b>{x.game.title}</b>
                    <small>{SOURCE_LABEL[x.game.source]}</small>
                  </span>
                  <span class="st-size">{duration(x.min)}</span>
                </button>
              );
            }}
          </For>
        </div>
      </Show>
    </section>
  );
}
