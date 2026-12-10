import { Show } from "solid-js";
import { api } from "../../api";
import { setStatus, status, toast } from "../../store";

export default function Sunshine() {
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
  );
}
