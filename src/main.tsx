import { render } from "solid-js/web";
import "./styles.css";
import "./input";
import App from "./App";

// Sem menu de contexto nem zoom acidental: é uma interface de TV.
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });

render(() => <App />, document.getElementById("root")!);
