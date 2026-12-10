import { createEffect, createResource, createSignal, For, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, type InstallTarget, type UninstallMode } from "../api";
import { gameById, games, meta, pop, runningId, setFeatured, toast } from "../store";
import { Carousel, GameLogo, Glyph, TrailerPlayer } from "../ui";
import { ConfirmDialog, InstallPicker } from "../dialogs";
import { gameStatus, lastPlayed, playtime, size, SOURCE_LABEL, year } from "../format";
import { focusEl, focusFirst } from "../input";
import GameFacts, { GenreTags } from "./GameFacts";
import { LastSession } from "./Stats";
import GameNews from "./News";
import HltbPanel from "./Hltb";

export default function Details(props: { id: string }) {
  // O mesmo jogo pode estar em mais de uma loja: `copy` é a cópia que Jogar/Instalar usam.
  const group = () => games.find((x) => x.id === props.id || x.copies?.includes(props.id));
  const copies = () => (group()?.copies ?? [props.id]).map(gameById).filter((x) => !!x);
  const [copy, setCopy] = createSignal(props.id);
  const g = () => gameById(copy()) ?? gameById(props.id);
  const m = () => {
    const id = g()?.steamAppId;
    return id ? meta[id] : undefined;
  };
  const [trailer, setTrailer] = createSignal(false);
  const [shot, setShot] = createSignal<number | null>(null);
  const [busy, setBusy] = createSignal(false);
  // Conquistas pelo perfil público da Steam (só jogos da própria Steam).
  const [achievements] = createResource(
    () => copies().find((c) => c!.source === "steam")?.steamAppId,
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

  const [picker, setPicker] = createSignal<InstallTarget[] | null>(null);
  const [confirm, setConfirm] = createSignal(false);
  const refocus = () => requestAnimationFrame(() => focusFirst(".actions [data-nav]"));

  // Se o jogo sumir da biblioteca (desinstalado sem conta da Steam ligada), volta.
  let seen = false;
  createEffect(() => {
    if (g()) seen = true;
    else if (seen) pop();
  });

  const install = async (target?: InstallTarget) => {
    const game = g();
    if (!game) return;
    await api.install(game.id);
    const store = SOURCE_LABEL[game.source];
    const where = target
      ? game.source === "steam"
        ? ` e escolha a biblioteca ${target.path}`
        : ` e escolha uma pasta no disco ${target.letter}`
      : "";
    toast(
      game.source === "steam"
        ? `Confirme a instalação na janela da Steam${where}. A Couch Hub volta sozinha quando o download começar.`
        : `Confirme a instalação na ${store}${where}.`,
      8000,
    );
  };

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
        // Com mais de um disco/biblioteca, pergunta onde antes de abrir a loja.
        const targets =
          !game.busy ? await api.installTargets(game.source).catch(() => []) : [];
        if (targets.length > 1) setPicker(targets);
        else await install();
      }
    } catch (e) {
      toast(String(e));
    } finally {
      setTimeout(() => setBusy(false), 3000);
    }
  };

  const pick = async (t: InstallTarget) => {
    setPicker(null);
    refocus();
    try {
      await install(t);
    } catch (e) {
      toast(String(e));
    }
  };

  const uninstall = async () => {
    const game = g();
    setConfirm(false);
    refocus();
    if (!game) return;
    try {
      const mode = await api.uninstall(game.id);
      const msg: Record<UninstallMode, string> = {
        steam: "Confirme na janela da Steam. A biblioteca atualiza sozinha quando terminar.",
        uninstaller: `Desinstalando ${game.title}… Se o Windows pedir permissão, confirme.`,
        epic: "A Epic não deixa desinstalar por fora: na biblioteca dela, abra ⋯ no jogo e escolha Desinstalar.",
        galaxy: "Desinstalador não encontrado: no GOG Galaxy, abra o jogo e use Gerenciar instalação › Desinstalar.",
      };
      toast(msg[mode], 9000);
    } catch (e) {
      toast(String(e));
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
            <Show when={copies().length > 1}>
              <div class="store-pick" data-nav-group="stores">
                <span>Abrir pela</span>
                <div class="seg" role="radiogroup">
                  <For each={copies()}>
                    {(c) => (
                      <button
                        class="seg-btn"
                        classList={{ active: c!.id === game().id }}
                        role="radio"
                        aria-checked={c!.id === game().id}
                        data-nav
                        onClick={() => setCopy(c!.id)}
                      >
                        {SOURCE_LABEL[c!.source]}
                        {c!.installed ? " · instalado" : ""}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </Show>
            <div class="actions" data-nav-group="actions">
              <button class="btn primary" data-nav onClick={play}>
                <Glyph b="A" /> {primaryLabel()}
              </button>
              <Show when={m()?.trailer}>
                <button class="btn" data-nav onClick={() => setTrailer(true)}>
                  ▶ Trailer
                </button>
              </Show>
              <Show when={game().installed && !game().busy && runningId() !== game().id}>
                <button class="btn subtle" data-nav onClick={() => setConfirm(true)}>
                  Desinstalar
                </button>
              </Show>
            </div>
            <div class="stats">
              <Show when={playtime(group()?.playtimeMin ?? game().playtimeMin)}>{(t) => <div><b>{t()}</b></div>}</Show>
              <Show when={lastPlayed(group()?.lastPlayed ?? game().lastPlayed)}>{(t) => <div>{t()}</div>}</Show>
              <LastSession id={game().id} />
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
            <HltbPanel title={m()?.name || game().title} year={year(m()?.release)} playtimeMin={game().playtimeMin} />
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

          <GameNews appId={game().steamAppId} lastPlayed={game().lastPlayed} art={m()?.header ?? undefined} />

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
          <Show when={picker()}>
            {(targets) => (
              <InstallPicker
                source={game().source}
                targets={targets()}
                onPick={pick}
                onAddFolder={
                  game().source === "steam"
                    ? () => {
                        setPicker(null);
                        refocus();
                        api.openSteamStorage().catch((e) => toast(String(e)));
                        toast("Em Armazenamento, use o menu do disco para adicionar uma pasta. Depois é só instalar de novo.", 8000);
                      }
                    : undefined
                }
                onCancel={() => {
                  setPicker(null);
                  refocus();
                }}
              />
            )}
          </Show>
          <Show when={confirm()}>
            <ConfirmDialog
              title={`Desinstalar ${game().title}?`}
              text={`${size(game().sizeBytes) ? `Libera ${size(game().sizeBytes)}. ` : ""}Os arquivos do jogo serão apagados do disco.`}
              confirmLabel="Desinstalar"
              onConfirm={uninstall}
              onCancel={() => {
                setConfirm(false);
                refocus();
              }}
            />
          </Show>
        </div>
      )}
    </Show>
  );
}

