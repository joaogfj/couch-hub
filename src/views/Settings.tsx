import { onMount, Show } from "solid-js";
import { api } from "../api";
import { setSettings, settings, setStatus } from "../store";
import { focusFirst } from "../input";
import Accounts from "./settings/Accounts";
import Appearance from "./settings/Appearance";
import HomeScreen from "./settings/HomeScreen";
import ConsoleMode from "./settings/ConsoleMode";
import Overlay from "./settings/Overlay";
import Sunshine from "./settings/Sunshine";

// Cada seção dos Ajustes fica em src/views/settings/.
export default function Settings() {
  onMount(async () => {
    setSettings(await api.getSettings());
    setStatus(await api.status());
    requestAnimationFrame(() => focusFirst(".settings .btn, .settings .toggle"));
  });

  return (
    <Show when={settings()}>
      <div class="settings" data-scroll-y>
        <Accounts />
        <Appearance />
        <HomeScreen />
        <Overlay />
        <ConsoleMode />
        <Sunshine />
      </div>
    </Show>
  );
}
