import { For, onMount, Show } from "solid-js";
import { api, type Settings as S } from "../api";
import { refresh, setSettings, settings, setStatus, status, toast } from "../store";
import { focusFirst } from "../input";
import { enterConsole } from "../console";

export default function Settings() {
  onMount(async () => {
    setSettings(await api.getSettings());
    setStatus(await api.status());
    requestAnimationFrame(() => focusFirst(".settings .btn, .settings .toggle"));
  });

  const update = (patch: Partial<S>) => {
    const next = { ...settings()!, ...patch };
    setSettings(next);
    api.saveSettings(next).catch((e) => toast(String(e)));
  };

  const toggleKill = (i: number) => {
    const list = settings()!.killList.map((k, j) => (j === i ? { ...k, enabled: !k.enabled } : k));
    update({ killList: list });
  };

  const sunshine = async () => {
    toast("Aceite o aviso de administrador do Windows para cadastrar no Sunshine.");
    try {
      await api.registerSunshine();
      setStatus(await api.status());
      toast("Pronto! A Couch Hub aparece no Moonlight como app.");
    } catch (e) {
      toast(String(e));
    }
  };

  return (
    <Show when={settings()}>
      {(s) => (
        <div class="settings" data-scroll-y>
          <section data-row>
            <h2>Contas</h2>
            <p class="help">
              Sem chave, a Couch Hub mostra só os jogos da Steam instalados neste PC. Com a chave, aparece a conta inteira.
              Pegue a sua em <b>steamcommunity.com/dev/apikey</b> (qualquer domínio serve). Epic e GOG são lidos
              direto dos launchers quando estão instalados e logados.
            </p>
            <label class="field">
              <span>Chave da Steam Web API</span>
              <input
                data-nav
                type="password"
                value={s().steamApiKey}
                placeholder="Cole aqui"
                onChange={(e) => update({ steamApiKey: e.currentTarget.value.trim() })}
              />
            </label>
            <label class="field">
              <span>SteamID64 (opcional, detectado sozinho)</span>
              <input
                data-nav
                value={s().steamId}
                placeholder="765611…"
                onChange={(e) => update({ steamId: e.currentTarget.value.trim() })}
              />
            </label>
            <button class="btn" data-nav onClick={() => refresh(true).then(() => toast("Biblioteca atualizada"))}>
              Atualizar biblioteca
            </button>
          </section>

          <section data-row>
            <h2>Modo console</h2>
            <p class="help">
              Ao entrar no modo console, a Couch Hub vai para tela cheia e fecha tudo que estiver marcado abaixo para liberar
              RAM e CPU para o jogo. Steam, Sunshine e o Windows nunca são fechados.
            </p>
            <div class="toggles">
              <For each={s().killList}>
                {(k, i) => (
                  <button class="toggle" classList={{ on: k.enabled }} data-nav onClick={() => toggleKill(i())}>
                    <span class="switch" /> {k.label}
                  </button>
                )}
              </For>
              <button class="toggle" classList={{ on: s().shutdownWsl }} data-nav onClick={() => update({ shutdownWsl: !s().shutdownWsl })}>
                <span class="switch" /> Desligar o WSL (e o Docker que roda nele)
              </button>
              <button
                class="toggle"
                classList={{ on: s().highPerformancePower }}
                data-nav
                onClick={() => update({ highPerformancePower: !s().highPerformancePower })}
              >
                <span class="switch" /> Plano de energia em alto desempenho
              </button>
              <button
                class="toggle"
                classList={{ on: s().consoleOnStartup }}
                data-nav
                onClick={() => update({ consoleOnStartup: !s().consoleOnStartup })}
              >
                <span class="switch" /> Sempre abrir em tela cheia no modo console
              </button>
              <button class="toggle" classList={{ on: s().restoreOnExit }} data-nav onClick={() => update({ restoreOnExit: !s().restoreOnExit })}>
                <span class="switch" /> Reabrir o que foi fechado ao sair do modo console
              </button>
            </div>
            <button class="btn primary" data-nav onClick={enterConsole}>
              Ativar modo console agora
            </button>
          </section>

          <section data-row>
            <h2>Sunshine</h2>
            <Show
              when={status()?.sunshineInstalled}
              fallback={<p class="help">Sunshine não encontrado neste PC.</p>}
            >
              <p class="help">
                {status()?.sunshineRegistered
                  ? "A Couch Hub já está cadastrada no Sunshine. No Moonlight, abra \"Couch Hub\": ela entra direto no modo console e, quando a transmissão acaba, desfaz o modo console."
                  : "Cadastre a Couch Hub como app no Sunshine. No Moonlight, ela abre direto no modo console."}
              </p>
              <button class="btn" data-nav onClick={sunshine}>
                {status()?.sunshineRegistered ? "Atualizar cadastro no Sunshine" : "Cadastrar no Sunshine"}
              </button>
            </Show>
          </section>
        </div>
      )}
    </Show>
  );
}
