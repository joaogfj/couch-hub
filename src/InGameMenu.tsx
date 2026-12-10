// Menu rápido dentro do jogo: o backend traz a hub por cima do jogo quando o
// atalho do controle é segurado (View + Menu, ou Guide) e emite "ingame-menu".
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, on, type InGameInfo } from "./api";
import { onAction, focusFirst } from "./input";
import { toast } from "./store";
import { ConfirmDialog } from "./dialogs";
import { Clock, Glyph, Hints } from "./ui";

function sessionTime(ms: number) {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

export default function InGameMenu() {
  const [info, setInfo] = createSignal<InGameInfo | null>(null);
  const close = () => setInfo(null);

  onMount(() => {
    const offs = [
      on<InGameInfo>("ingame-menu", (p) => setInfo(p)),
      // O jogo fechou sozinho com o menu aberto.
      on("ingame-menu-close", close),
      on<{ running: boolean }>("game-state", ({ running }) => !running && close()),
    ];
    onCleanup(() => offs.forEach((p) => p.then((off) => off())));
  });

  return (
    <Show when={info()} keyed>
      {(g) => <Panel info={g} onDone={close} />}
    </Show>
  );
}

function Panel(props: { info: InGameInfo; onDone: () => void }) {
  const [confirm, setConfirm] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 10_000);
  onCleanup(() => clearInterval(tick));

  const resume = () => {
    props.onDone();
    api.ingameResume().catch((e) => toast(String(e)));
  };
  const stay = () => {
    props.onDone();
    api.ingameStay().catch(() => {});
    requestAnimationFrame(() => focusFirst(".stage [data-nav]"));
  };
  const closeGame = () => {
    props.onDone();
    api
      .ingameCloseGame()
      .then(() => toast(`Fechando ${props.info.title}…`))
      .catch((e) => toast(String(e)));
    requestAnimationFrame(() => focusFirst(".stage [data-nav]"));
  };

  // Registrado ao abrir: roda antes dos handlers das telas. Segura tudo menos
  // navegação e A (View/Menu ainda podem estar apertados do atalho).
  onCleanup(
    onAction((a) => {
      if (confirm()) return false;
      if (a === "back") return resume(), true;
      if (a === "up" || a === "down" || a === "left" || a === "right" || a === "accept") return false;
      return true;
    }),
  );
  onMount(() => requestAnimationFrame(() => focusFirst(".ingame [data-nav]")));

  return (
    <Portal>
      <div class="ingame">
        <div class="menu-backdrop ingame-backdrop">
          <div class="menu ingame-menu" data-nav-scope>
            <div class="ingame-head">
              <small>Jogando agora</small>
              <h2>{props.info.title}</h2>
              <p class="ingame-meta">
                <span>Sessão: {sessionTime(now() - props.info.startedAt)}</span>
                <Clock />
              </p>
            </div>
            <button class="menu-item" data-nav onClick={resume}>
              Voltar ao jogo
            </button>
            <button class="menu-item" data-nav onClick={stay}>
              Ir para a Couch Hub
            </button>
            <button class="menu-item danger" data-nav onClick={() => setConfirm(true)}>
              Fechar jogo
            </button>
            <Hints items={[["A", "Escolher"], ["B", "Voltar ao jogo"]]} />
          </div>
        </div>
        <Show when={confirm()}>
          <ConfirmDialog
            title={`Fechar ${props.info.title}?`}
            text="O progresso que não foi salvo no jogo será perdido."
            confirmLabel="Fechar jogo"
            onConfirm={closeGame}
            onCancel={() => {
              setConfirm(false);
              requestAnimationFrame(() => focusFirst(".ingame-menu .danger"));
            }}
          />
        </Show>
      </div>
    </Portal>
  );
}
