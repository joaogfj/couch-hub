import { Show } from "solid-js";
import { api } from "../../api";
import { myAvatar, myName, profile, refresh, toast } from "../../store";

export default function Accounts() {
  const connectSteam = () => {
    toast("Entre na sua conta na janela da Steam. Ela fecha sozinha quando terminar.", 7000);
    api.connectSteam().catch((e) => toast(String(e)));
  };

  return (
    <section data-row>
      <h2>Contas</h2>
      <div class="account">
        <Show when={myAvatar()} fallback={<div class="avatar empty" />}>
          {(src) => <img class="avatar" src={src()} alt="" />}
        </Show>
        <div>
          <b>{myName() ?? "Steam não encontrada"}</b>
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
  );
}
