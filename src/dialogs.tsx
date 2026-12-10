import { For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { InstallTarget, Source } from "./api";
import { onAction, focusFirst } from "./input";
import { size, SOURCE_LABEL } from "./format";
import { Glyph } from "./ui";

/** Prende o controle no modal: B cancela e LB/RB/menu não vazam para a tela de trás. */
function useModalKeys(onCancel: () => void) {
  onCleanup(
    onAction((a) => {
      if (a === "back") return onCancel(), true;
      if (a === "lb" || a === "rb" || a === "menu" || a === "x" || a === "y" || a === "view") return true;
    }),
  );
}

function Modal(props: { class?: string; children: JSX.Element; focus: string }) {
  onMount(() => requestAnimationFrame(() => focusFirst(props.focus)));
  return (
    <div class="modal-backdrop">
      <div class={`modal ${props.class ?? ""}`} data-nav-scope>
        {props.children}
      </div>
    </div>
  );
}

// ---------- Confirmação ----------

export function ConfirmDialog(props: {
  title: string;
  text?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useModalKeys(() => props.onCancel());
  // Foco começa em Cancelar: apertar A sem querer não apaga nada.
  return (
    <Modal focus="[data-cancel]">
      <h2>{props.title}</h2>
      <Show when={props.text}>
        <p class="modal-text">{props.text}</p>
      </Show>
      <div class="modal-actions">
        <button class="btn danger" data-nav onClick={() => props.onConfirm()}>
          {props.confirmLabel}
        </button>
        <button class="btn" data-nav data-cancel onClick={() => props.onCancel()}>
          <Glyph b="B" /> Cancelar
        </button>
      </div>
    </Modal>
  );
}

// ---------- Onde instalar ----------

const pct = (n: number, total: number) => `${total ? Math.min(100, (n / total) * 100) : 0}%`;

export function InstallPicker(props: {
  source: Source;
  targets: InstallTarget[];
  onPick: (t: InstallTarget) => void;
  onAddFolder?: () => void;
  onCancel: () => void;
}) {
  useModalKeys(() => props.onCancel());
  // Sugere o lugar com mais espaço livre.
  const best = () => props.targets.reduce((a, b) => (b.free > a.free ? b : a));
  return (
    <Modal class="picker" focus=".picker [data-best]">
      <h2>Onde instalar?</h2>
      <p class="modal-text">
        {props.source === "steam"
          ? "A Steam não deixa escolher por fora: depois de escolher aqui, selecione a mesma biblioteca na janela de instalação dela."
          : `Depois de escolher aqui, selecione uma pasta nesse disco na janela da ${SOURCE_LABEL[props.source]}.`}
      </p>
      <div class="picker-list">
        <For each={props.targets}>
          {(t) => (
            <button class="picker-item" data-nav data-best={t === best() ? "" : undefined} onClick={() => props.onPick(t)}>
              <span class="picker-name">
                <b>{t.label || "Disco local"} ({t.letter})</b>
                <Show when={props.source === "steam"}>
                  <span class="picker-path">{t.path}</span>
                </Show>
              </span>
              <span class="picker-bar">
                <i style={{ width: pct(t.total - t.free, t.total) }} />
              </span>
              <span class="picker-free">
                {size(t.free) ?? "0 GB"} livres <small>de {size(t.total)}</small>
              </span>
            </button>
          )}
        </For>
      </div>
      <div class="modal-actions">
        <Show when={props.onAddFolder}>
          <button class="btn" data-nav onClick={() => props.onAddFolder?.()}>
            + Nova pasta na Steam
          </button>
        </Show>
        <button class="btn" data-nav onClick={() => props.onCancel()}>
          <Glyph b="B" /> Cancelar
        </button>
      </div>
    </Modal>
  );
}
