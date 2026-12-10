import { createResource, createSignal, For, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api } from "../api";
import { gameById, meta, runningId, setFeatured, toast } from "../store";
import { Carousel, GameLogo, Glyph, TrailerPlayer } from "../ui";
import { gameStatus, lastPlayed, playtime, size, SOURCE_LABEL, year } from "../format";
import { focusEl, focusFirst } from "../input";
import GameFacts, { GenreTags } from "./GameFacts";

export default function Details(props: { id: string }) {
  const g = () => gameById(props.id);
  const m = () => {
    const id = g()?.steamAppId;
    return id ? meta[id] : undefined;
  };
  const [trailer, setTrailer] = createSignal(false);
  const [shot, setShot] = createSignal<number | null>(null);
  const [busy, setBusy] = createSignal(false);
  // Conquistas pelo perfil público da Steam (só jogos da própria Steam).
  const [achievements] = createResource(
    () => (g()?.source === "steam" ? g()?.steamAppId : undefined),
    (id) =>
      api
        .achievements(id)
        .then((list) =>
          [...list].sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || (b.unlockedAt ?? 0) - (a.unlockedAt ?? 0)),
        )
        .catch(() => []),
  );
  const unlocked = () => achievements()?.filter((a) => a.unlocked).length ?? 0;

  onMount(() => {
    setFeatured(props.id);
    requestAnimationFrame(() => focusFirst(".actions [data-nav]"));
  });

  const play = async () => {
    const game = g();
    if (!game || busy()) return;
    if (!game.installed && game.busy) {
      toast(`${game.title} ainda está baixando na ${SOURCE_LABEL[game.source]}.`);
      return;
    }
    setBusy(true);
    try {
      if (game.installed) {
        await api.launch(game.id);
        toast(`Abrindo ${game.title}…`);
      } else {
        await api.install(game.id);
        toast(
          game.source === "steam"
            ? "Confirme a instalação na janela da Steam. A Couch Hub volta sozinha quando o download começar."
            : `Confirme a instalação na ${SOURCE_LABEL[game.source]}.`,
          7000,
        );
      }
    } catch (e) {
      toast(String(e));
    } finally {
      setTimeout(() => setBusy(false), 3000);
    }
  };

  const primaryLabel = () => {
    const game = g()!;
    if (runningId() === game.id) return "Rodando";
    if (game.installed) return "Jogar";
    return game.busy ? gameStatus(game).label : "Instalar";
  };

  return (
    <Show when={g()}>
      {(game) => (
        <div class="details" data-scroll-y>
          <div class="details-head" data-row>
            <GameLogo game={game()} class="big" />
            <div class="hero-meta">
              <span class={`pill ${gameStatus(game()).kind}`}>{gameStatus(game()).label}</span>
              <span>{SOURCE_LABEL[game().source]}{game().shared ? " · Família" : ""}</span>
              <Show when={year(m()?.release)}>{(y) => <span>{y()}</span>}</Show>
              <Show when={m()?.developers.length}>
                <span>{m()!.developers.join(", ")}</span>
              </Show>
            </div>
            <GenreTags meta={m()} />
            <div class="actions" data-nav-group="actions">
              <button class="btn primary" data-nav onClick={play}>
                <Glyph b="A" /> {primaryLabel()}
              </button>
              <Show when={m()?.trailer}>
                <button class="btn" data-nav onClick={() => setTrailer(true)}>
                  ▶ Trailer
                </button>
              </Show>
            </div>
            <div class="stats">
              <Show when={playtime(game().playtimeMin)}>{(t) => <div><b>{t()}</b></div>}</Show>
              <Show when={lastPlayed(game().lastPlayed)}>{(t) => <div>{t()}</div>}</Show>
              <Show when={size(game().sizeBytes)}>{(t) => <div>{t()} no disco</div>}</Show>
              <Show when={achievements()?.length}>
                <div>
                  🏆 <b>{unlocked()}</b> de {achievements()!.length} conquistas
                </div>
              </Show>
            </div>
            <Show when={m()?.description}>
              <p class="details-desc">{m()!.description}</p>
            </Show>
            <GameFacts meta={m()} />
          </div>

          <Show when={m()?.screenshots.length}>
            <section class="row" data-row>
              <h2>Imagens</h2>
              <div class="row-track shots" data-scroll-x data-nav-group="shots">
                <For each={m()!.screenshots}>
                  {(s, idx) => (
                    <button class="shot" data-nav onClick={() => setShot(idx())}>
                      <img src={s.replace(".jpg", ".600x338.jpg")} onError={(e) => (e.currentTarget.src = s)} loading="lazy" alt="" />
                    </button>
                  )}
                </For>
              </div>
            </section>
          </Show>

          <Show when={achievements()?.length}>
            <section class="row" data-row>
              <h2>
                Conquistas <span class="count">{unlocked()} de {achievements()!.length}</span>
              </h2>
              <div class="ach-bar">
                <div style={{ width: `${(unlocked() / achievements()!.length) * 100}%` }} />
              </div>
              <div class="achs">
                <For each={achievements()}>
                  {(a) => (
                    <button class="ach" classList={{ locked: !a.unlocked }} data-nav>
                      <img src={a.icon} alt="" loading="lazy" />
                      <span class="ach-text">
                        <b>{a.name}</b>
                        <small>{a.description || (a.unlocked ? "Desbloqueada" : "Conquista secreta")}</small>
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </section>
          </Show>

          <Show when={trailer() && m()?.trailer}>
            <TrailerPlayer
              src={m()!.trailer!}
              poster={m()!.trailerPoster}
              onClose={() => {
                setTrailer(false);
                requestAnimationFrame(() => focusFirst(".actions [data-nav]"));
              }}
            />
          </Show>
          <Show when={shot() !== null}>
            <Carousel
              images={m()?.screenshots ?? []}
              start={shot()!}
              onClose={(i) => {
                setShot(null);
                // Volta o foco para a imagem em que parou.
                requestAnimationFrame(() => {
                  const el = document.querySelectorAll<HTMLElement>(".shots [data-nav]")[i];
                  if (el) focusEl(el);
                });
              }}
            />
          </Show>
        </div>
      )}
    </Show>
  );
}

