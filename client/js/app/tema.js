import { duradouras } from "./preferencias.js";

/**
 * Alternância entre tema escuro e claro.
 *
 * O app era escuro fixo. Como todas as cores já estavam declaradas como
 * variáveis CSS em `:root` (ver css/theme.css), oferecer um tema claro não
 * exigiu mexer em nenhum componente: basta redefinir as MESMAS variáveis sob
 * `[data-tema="claro"]`. Nenhum arquivo além do theme.css conhece cor
 * literal, então a troca vale para o app inteiro de uma vez.
 *
 * Três estados, não dois: "escuro", "claro" e "sistema" (segue o
 * `prefers-color-scheme` do SO, que é o padrão -- o app respeita a escolha que
 * a pessoa já fez no computador em vez de impor a dele).
 */
const MODOS = ["sistema", "escuro", "claro"];
const CHAVE = "tema";

export const temaApp = {
  /** @returns {"sistema"|"escuro"|"claro"} */
  atual() {
    const salvo = duradouras.get(CHAVE, "sistema");
    return MODOS.includes(salvo) ? salvo : "sistema";
  },

  /** Qual tema está de fato pintado na tela agora ("escuro" ou "claro"). */
  efetivo() {
    const modo = this.atual();
    if (modo !== "sistema") return modo;
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "escuro";
  },

  /**
   * @param {"sistema"|"escuro"|"claro"} [modo]
   * @param {{animar?: boolean, origem?: {x: number, y: number}|null}} [opcoes]
   */
  aplicar(modo = this.atual(), { animar = true, origem = null } = {}) {
    const raiz = document.documentElement;
    const efetivoAntes = raiz.style.colorScheme === "light" ? "claro" : raiz.style.colorScheme === "dark" ? "escuro" : null;
    duradouras.set(CHAVE, modo);
    const efetivoDepois = this.efetivo();

    const executar = () => {
      if (modo === "sistema") raiz.removeAttribute("data-tema");
      else raiz.setAttribute("data-tema", modo);
      // Faz o navegador pintar os controles nativos (barra de rolagem, campos
      // de data, menus de <select>) no esquema certo. Sem isto, o calendário do
      // input de data abre escuro sobre um app claro.
      raiz.style.colorScheme = efetivoDepois === "claro" ? "light" : "dark";
      document.dispatchEvent(new CustomEvent("tema:mudou", { detail: { modo, efetivo: efetivoDepois } }));
    };

    const movimentoReduzido =
      raiz.getAttribute("data-movimento") === "reduzido" ||
      (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    if (
      animar &&
      efetivoAntes &&
      efetivoAntes !== efetivoDepois &&
      !movimentoReduzido &&
      typeof document.startViewTransition === "function" &&
      !raiz.classList.contains("is-theme-transitioning")
    ) {
      // O tema novo abre em circulo a partir do ponto clicado (estilo Dispatch),
      // animado direto no compositor via clip-path sem travar os elementos.
      const x = origem && Number.isFinite(origem.x) ? origem.x : window.innerWidth / 2;
      const y = origem && Number.isFinite(origem.y) ? origem.y : window.innerHeight / 2;
      const raio = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      raiz.classList.add("is-theme-transitioning");
      const transicao = document.startViewTransition(executar);
      transicao.ready
        .then(() => {
          raiz.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${raio}px at ${x}px ${y}px)`] },
            { duration: 680, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" }
          );
        })
        .catch(() => {});
      transicao.finished.catch(() => {}).finally(() => raiz.classList.remove("is-theme-transitioning"));
      return modo;
    }

    executar();
    return modo;
  },

  /** Avança para o próximo modo do ciclo e devolve qual ficou. */
  alternar() {
    const proximo = MODOS[(MODOS.indexOf(this.atual()) + 1) % MODOS.length];
    return this.aplicar(proximo);
  },

  rotulo(modo = this.atual()) {
    return { sistema: "Tema do sistema", escuro: "Tema escuro", claro: "Tema claro" }[modo];
  },
};

/**
 * Aplica o tema salvo antes de qualquer coisa aparecer na tela, e passa a
 * seguir o SO em tempo real quando o modo for "sistema" (alguns sistemas
 * trocam sozinhos ao anoitecer).
 */
export function iniciarTema() {
  temaApp.aplicar(undefined, { animar: false });
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (temaApp.atual() === "sistema") temaApp.aplicar("sistema");
  });
}
