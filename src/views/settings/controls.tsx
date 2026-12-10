import { For, type JSX } from "solid-js";

/** Linha de ajuste: rótulo à esquerda, controles à direita. É uma "fileira" para a rolagem do controle. */
export function Option(props: { label: string; hint?: string; children: JSX.Element }) {
  return (
    <div class="opt" data-row>
      <div class="opt-label">
        <b>{props.label}</b>
        {props.hint && <small>{props.hint}</small>}
      </div>
      <div class="opt-body">{props.children}</div>
    </div>
  );
}

/** Grupo de botões em que só um fica ativo (escolha sem digitar, boa para o controle). */
export function Segmented<T extends string | number>(props: {
  id: string;
  value: T;
  options: readonly { value: T; label: string; style?: JSX.CSSProperties }[];
  onChange: (v: T) => void;
}) {
  return (
    <div class="seg" role="radiogroup" data-nav-group={props.id}>
      <For each={props.options}>
        {(o) => (
          <button
            class="seg-btn"
            classList={{ active: props.value === o.value }}
            role="radio"
            aria-checked={props.value === o.value}
            style={o.style}
            data-nav
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}
