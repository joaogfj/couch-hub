// Menu dentro do jogo: liga/desliga e escolhe o atalho do controle.
import { Show } from "solid-js";
import { settings, updateSettings as update } from "../../store";
import { Glyph } from "../../ui";
import { Option, Segmented } from "./controls";

const TRIGGERS = [
  { value: "guide+combo", label: "View + Menu ou Guide" },
  { value: "combo", label: "Só View + Menu" },
] as const;

export default function Overlay() {
  const s = () => settings()!;
  return (
    <section data-row>
      <h2>Menu dentro do jogo</h2>
      <p class="help">
        Com um jogo aberto pela Couch Hub, segure <Glyph b="⧉" /> + <Glyph b="☰" /> (View + Menu, ou Create + Options no
        DualSense) por meio segundo para abrir o menu por cima do jogo: voltar ao jogo, fechar o jogo ou ir para a hub. Jogos
        em tela cheia exclusiva podem minimizar enquanto o menu está aberto; "Voltar ao jogo" restaura a janela.
      </p>
      <div class="toggles" data-row>
        <button class="toggle" classList={{ on: s().overlayEnabled }} data-nav onClick={() => update({ overlayEnabled: !s().overlayEnabled })}>
          <span class="switch" /> Abrir o menu pelo controle durante o jogo
        </button>
      </div>
      <Show when={s().overlayEnabled}>
        <Option label="Atalho" hint="Com a Steam aberta, o botão Guide (Xbox) costuma abrir o overlay dela">
          <Segmented id="overlay-trigger" value={s().overlayTrigger} options={TRIGGERS} onChange={(v) => update({ overlayTrigger: v })} />
        </Option>
      </Show>
    </section>
  );
}
