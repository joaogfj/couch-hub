import { For } from "solid-js";
import { settings, updateSettings as update } from "../../store";
import { enterConsole } from "../../console";

export default function ConsoleMode() {
  const s = () => settings()!;
  const toggleKill = (i: number) => {
    const list = s().killList.map((k, j) => (j === i ? { ...k, enabled: !k.enabled } : k));
    update({ killList: list });
  };

  return (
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
  );
}
