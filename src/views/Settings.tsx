import { For, onMount, Show } from "solid-js";
import { api, type Settings as S } from "../api";
import { profile, refresh, setSettings, settings, setStatus, status, toast } from "../store";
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

  const connectSteam = () => {
    toast("Entre na sua conta na janela da Steam. Ela fecha sozinha quando terminar.", 7000);
    api.connectSteam().catch((e) => toast(String(e)));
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
            <div class="account">
              <Show when={profile()?.avatar} fallback={<div class="avatar empty" />}>
                {(src) => <img class="avatar" src={src()} alt="" />}
              </Show>
              <div>
                <b>{profile()?.name ?? "Steam não encontrada"}</b>
                <span>
                  {profile()?.steamConnected
                    ? "Steam conectada: todos os jogos da conta aparecem."
                    : "Steam não conectada: aparecem só os jogos instalados neste PC."}
                </span>
              </div>
            </div>
            <div class="actions">
              <Show
                when={profile()?.steamConnected}
                fallback={
                  <button class="btn primary" data-nav onClick={connectSteam}>
                    Conectar Steam
                  </button>
                }
              >
                <button class="btn" data-nav onClick={() => api.disconnectSteam()}>
                  Desconectar Steam
                </button>
              </Show>
            <button class="btn" data-nav onClick={() => refresh(true).then(() => toast("Biblioteca atualizada"))}>
              Atualizar biblioteca
            </button>
            </div>
            <p class="help">
              A Epic é lida do launcher da Epic neste PC, com os jogos que você já resgatou. Não precisa entrar de novo.
            </p>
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
              <button class="toggle" classList={{ on: s().reopenOnExit }} data-nav onClick={() => update({ reopenOnExit: !s().reopenOnExit })}>
                <span class="switch" /> Reabrir o que estava aberto ao sair do modo console
              </button>
              <button class="toggle" classList={{ on: s().muteNotifications }} data-nav onClick={() => update({ muteNotifications: !s().muteNotifications })}>
                <span class="switch" /> Silenciar notificações do Windows (Foco)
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
