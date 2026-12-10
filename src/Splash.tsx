import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { settings } from "./store";
import { onAction } from "./input";

// Abertura estilo console: as peças da marca se montam, o azulejo acende, um brilho passa
// e o nome aparece; depois tudo se dissolve na tela inicial. Só transform/opacity (GPU).
// As peças são as mesmas de design/icon.svg (caixa de 1024 unidades).

const PIECES = {
  back: () => <path fill-rule="evenodd" d="M368 280h288a72 72 0 0 1 72 72v144a20 20 0 0 1-20 20H316a20 20 0 0 1-20-20V352a72 72 0 0 1 72-72Z M475 334v128l112-64Z" />,
  seat: () => <rect x="296" y="544" width="432" height="168" rx="40" />,
  armL: () => <rect x="140" y="424" width="128" height="320" rx="64" />,
  armR: () => <rect x="756" y="424" width="128" height="320" rx="64" />,
};

/** Quanto esperar pelos ajustes antes de decidir (a janela ainda está escondida nesse meio-tempo). */
const SETTINGS_WAIT_MS = 600;

export default function Splash() {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // "wait": fundo liso até saber se deve animar; "play": animando; "skip": saída rápida.
  const [phase, setPhase] = createSignal<"wait" | "play" | "skip">("wait");
  const [done, setDone] = createSignal(reduced);
  let root: HTMLDivElement | undefined;

  const decide = () => {
    if (done() || phase() !== "wait") return;
    if (settings()?.startupAnimation === false) setDone(true);
    else setPhase("play");
  };
  const skip = () => {
    if (done()) return;
    if (phase() === "wait") setDone(true);
    else setPhase("skip");
  };

  onMount(() => {
    if (done()) return;
    // Ajustes já carregados: decide na hora; senão espera um pouco e mostra por padrão.
    const started = performance.now();
    const tick = () => {
      if (done() || phase() !== "wait") return;
      if (settings() || performance.now() - started > SETTINGS_WAIT_MS) decide();
      else requestAnimationFrame(tick);
    };
    tick();
    // Com a janela ainda escondida o rAF pode não rodar: garante a decisão mesmo assim.
    const t = window.setTimeout(decide, SETTINGS_WAIT_MS);
    onCleanup(() => clearTimeout(t));

    window.addEventListener("keydown", skip, true);
    window.addEventListener("pointerdown", skip, true);
    onCleanup(() => {
      window.removeEventListener("keydown", skip, true);
      window.removeEventListener("pointerdown", skip, true);
    });
  });

  // Qualquer botão do controle pula; nada vaza para a tela de trás enquanto a abertura está na frente.
  onCleanup(
    onAction(() => {
      if (done()) return false;
      skip();
      return true;
    }),
  );

  return (
    <Show when={!done()}>
      <div
        ref={root}
        class={`splash ${phase()}`}
        aria-hidden="true"
        onAnimationEnd={(e) => {
          if (e.target === root && e.animationName.startsWith("splash-out")) setDone(true);
        }}
      >
        <div class="splash-glow" />
        <div class="splash-mark">
          <div class="splash-tile">
            <div class="splash-sweep" />
          </div>
          <svg class="splash-piece sp-back" viewBox="0 0 1024 1024">{PIECES.back()}</svg>
          <svg class="splash-piece sp-seat" viewBox="0 0 1024 1024">{PIECES.seat()}</svg>
          <svg class="splash-piece sp-arm-l" viewBox="0 0 1024 1024">{PIECES.armL()}</svg>
          <svg class="splash-piece sp-arm-r" viewBox="0 0 1024 1024">{PIECES.armR()}</svg>
        </div>
        <div class="splash-word">Couch Hub</div>
      </div>
    </Show>
  );
}
