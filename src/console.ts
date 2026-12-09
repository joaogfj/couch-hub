import { api } from "./api";
import { setStatus, toast } from "./store";

let entering = false;

export async function enterConsole() {
  if (entering) return;
  entering = true;
  toast("Entrando no modo console…", 2500);
  try {
    const r = await api.enterConsole();
    setStatus(await api.status());
    if (r.closed.length) {
      const gb = r.freedMb >= 1024 ? `${(r.freedMb / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB` : `${r.freedMb} MB`;
      toast(`Modo console ativo — ${gb} liberados (${r.closed.join(", ")})`, 6500);
    } else {
      toast("Modo console ativo — nada pesado aberto em segundo plano", 4500);
    }
  } catch (e) {
    toast(`Falha no modo console: ${e}`);
  } finally {
    entering = false;
  }
}

export async function leaveConsole(quit: boolean) {
  await api.exitConsole(quit);
  if (!quit) {
    setStatus(await api.status());
    toast("Modo console desligado");
  }
}
