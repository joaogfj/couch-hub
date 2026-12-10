// Aparência: cor principal, fonte, relógio, botões do controle, foto de perfil, animação de abertura.
import { createSignal, For, Show } from "solid-js";
import { myAvatar, profile, settings, toast, updateSettings as update } from "../../store";
import { padKind } from "../../input";
import { ACCENTS, applyAppearance, FONTS, fontFamily, squareAvatar } from "../../appearance";
import ColorPicker from "./ColorPicker";
import { Option, Segmented } from "./controls";

export default function Appearance() {
  const s = () => settings()!;
  const isCustom = () => !ACCENTS.some((a) => a.color === s().accentColor.toLowerCase());
  const [picking, setPicking] = createSignal(false);
  let fileInput!: HTMLInputElement;
  let photoBtn!: HTMLButtonElement;

  const pickPhoto = async (file?: File) => {
    // Devolve o foco ao botão (o seletor de arquivos do Windows tira o foco da janela).
    requestAnimationFrame(() => photoBtn?.focus({ preventScroll: true }));
    if (!file) return;
    try {
      update({ customAvatar: await squareAvatar(file) });
      toast("Foto de perfil atualizada");
    } catch {
      toast("Não deu para abrir essa imagem.");
    }
  };

  const detected = () => {
    const k = padKind();
    return k === "xbox" ? "Xbox" : k === "playstation" ? "PlayStation" : "nenhum controle";
  };

  return (
    <section data-row>
      <h2>Aparência</h2>

      <Option label="Cor principal">
        <div class="swatches" role="radiogroup" data-nav-group="accent">
          <For each={ACCENTS}>
            {(a) => (
              <button
                class="swatch"
                classList={{ active: s().accentColor.toLowerCase() === a.color }}
                role="radio"
                aria-checked={s().accentColor.toLowerCase() === a.color}
                aria-label={a.label}
                title={a.label}
                style={{ "--swatch": a.color }}
                data-nav
                onClick={() => { setPicking(false); update({ accentColor: a.color }); }}
              />
            )}
          </For>
          <button
            class="swatch custom"
            classList={{ active: isCustom(), open: picking() }}
            role="radio"
            aria-checked={isCustom()}
            aria-label="Cor personalizada"
            title="Cor personalizada"
            style={{ "--swatch": isCustom() ? s().accentColor : "transparent" }}
            data-nav
            onClick={() => setPicking(!picking())}
          >
            <span class="icon">+</span>
          </button>
        </div>
      </Option>
      <Show when={picking()}>
        <Option label="Cor personalizada" hint="←/→ ajustam a barra; ou digite o código (#ff3d6e)">
          <ColorPicker
            value={s().accentColor}
            onPreview={(c) => applyAppearance({ ...s(), accentColor: c })}
            onCommit={(c) => c !== s().accentColor && update({ accentColor: c })}
          />
        </Option>
      </Show>

      <Option label="Fonte">
        <Segmented
          id="font"
          value={s().font}
          options={FONTS.map((f) => ({ value: f.id, label: f.label, style: { "font-family": fontFamily(f.id) } }))}
          onChange={(v) => update({ font: v })}
        />
      </Option>

      <Option label="Relógio">
        <Segmented
          id="clock"
          value={s().clockFormat}
          options={[
            { value: "24h", label: "24 horas" },
            { value: "12h", label: "12 horas (AM/PM)" },
          ]}
          onChange={(v) => update({ clockFormat: v })}
        />
      </Option>

      <Option label="Botões do controle" hint={`Automático: segue o controle em uso (${detected()})`}>
        <Segmented
          id="buttons"
          value={s().buttonStyle}
          options={[
            { value: "auto", label: "Automático" },
            { value: "playstation", label: "PlayStation" },
            { value: "xbox", label: "Xbox" },
          ]}
          onChange={(v) => update({ buttonStyle: v })}
        />
      </Option>

      <Option label="Foto de perfil" hint="Fica no canto da tela, no lugar da foto da Steam">
        <div class="photo-pick">
          <Show when={myAvatar()} fallback={<div class="avatar empty" />}>
            {(src) => <img class="avatar" src={src()} alt="" />}
          </Show>
          <button class="btn" data-nav ref={photoBtn} onClick={() => fileInput.click()}>
            Escolher foto…
          </button>
          <Show when={s().customAvatar}>
            <button class="btn" data-nav onClick={() => update({ customAvatar: null })}>
              Usar a foto da Steam
            </button>
          </Show>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const input = e.currentTarget;
              pickPhoto(input.files?.[0]);
              input.value = ""; // permite escolher o mesmo arquivo de novo
            }}
          />
        </div>
      </Option>

      <Option label="Nome" hint="Opcional. Em branco, usa o nome da Steam">
        <label class="field name-field">
          <input
            type="text"
            maxLength={32}
            placeholder={profile()?.name ?? "Seu nome"}
            value={s().displayName}
            data-nav
            // change: ao sair do campo ou apertar Enter.
            onChange={(e) => update({ displayName: e.currentTarget.value.trim() })}
          />
        </label>
      </Option>

      <div class="toggles" data-row>
        <button
          class="toggle"
          classList={{ on: s().startupAnimation }}
          data-nav
          onClick={() => update({ startupAnimation: !s().startupAnimation })}
        >
          <span class="switch" /> Animação de abertura
        </button>
      </div>
    </section>
  );
}
