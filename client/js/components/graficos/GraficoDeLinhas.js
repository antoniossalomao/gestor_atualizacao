const SVG_NS = "http://www.w3.org/2000/svg";
let proximoId = 0;

/** Doze meses de atualizações; pontos reais unidos por retas, sem picos artificiais. */
export class GraficoDeLinhas {
  /** @param {HTMLElement} container */
  constructor(container) {
    this.container = container;
    this.id = `linechart-${proximoId++}`;
    this.pontos = [];
    this.maxRotulos = 0;
    this.renderWidth = 0;
    this.renderHeight = 0;
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => {
        if (!this.container.clientWidth && !this.container.clientHeight) return;
        const largura = this._larguraGrafico();
        const altura = this._alturaGrafico();
        if (this.pontos.length && (Math.abs(largura - this.renderWidth) > 2 || Math.abs(altura - this.renderHeight) > 2)) {
          this.render(this.pontos);
        }
      });
      this.observer.observe(container);
    }
  }

  _larguraGrafico() {
    const estilo = getComputedStyle(this.container);
    const padding = parseFloat(estilo.paddingLeft) + parseFloat(estilo.paddingRight);
    return Math.max(280, Math.round((this.container.clientWidth || 640) - padding));
  }

  _maxRotulos(largura) {
    return largura < 340 ? 3 : largura < 520 ? 4 : 6;
  }

  _alturaGrafico() {
    return Math.max(220, Math.round(this.container.clientHeight - 26));
  }

  /** @param {Array<{label: string, total: number, parcial?: boolean}>} pontos */
  render(pontos) {
    this.pontos = pontos;
    const W = this._larguraGrafico();
    const H = this._alturaGrafico();
    this.renderWidth = W;
    this.renderHeight = H;
    this.maxRotulos = this._maxRotulos(W);
    this.container.replaceChildren();
    const wrap = document.createElement("div");
    wrap.className = "line-chart";
    this.container.appendChild(wrap);
    if (!pontos.length) {
      const vazio = document.createElement("p");
      vazio.className = "text-muted";
      vazio.textContent = "Nenhum dado para mostrar.";
      wrap.appendChild(vazio);
      return;
    }

    const L = 37, R = 18, T = 23, B = 32;
    const plotW = W - L - R, plotH = H - T - B;
    const maximo = Math.max(0, ...pontos.map((p) => p.total));
    const teto = maximoRedondo(maximo * 1.12);
    const xAt = (i) => pontos.length > 1 ? L + i * plotW / (pontos.length - 1) : L + plotW / 2;
    const yAt = (v) => T + plotH - v * plotH / teto;
    const coords = pontos.map((p, i) => ({ x: xAt(i), y: yAt(p.total) }));
    const base = yAt(0);

    const svg = elemento("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": "Tendência mensal de atualizações" });
    const defs = elemento("defs");
    const gradiente = elemento("linearGradient", { id: `${this.id}-area`, x1: "0", y1: "0", x2: "0", y2: "1" });
    gradiente.append(elemento("stop", { offset: "0%", class: "line-chart__area-topo" }), elemento("stop", { offset: "100%", class: "line-chart__area-base" }));
    defs.appendChild(gradiente);
    svg.appendChild(defs);

    const ticks = maximo === 0 ? [0, 1] : [...new Set([0, Math.round(teto / 2), teto])];
    for (const tick of ticks) {
      const y = yAt(tick);
      svg.appendChild(elemento("line", { x1: L, x2: W - R, y1: y, y2: y, class: "line-chart__grade" }));
      const rotulo = elemento("text", { x: L - 8, y: y + 3, "text-anchor": "end", class: "line-chart__eixo" });
      rotulo.textContent = String(tick);
      svg.appendChild(rotulo);
    }

    const caminho = coords.length < 2
      ? `M ${coords[0].x},${coords[0].y}`
      : (() => {
          const n = coords.length;
          const dx = [];
          const dy = [];
          const d = [];
          for (let i = 0; i < n - 1; i++) {
            dx[i] = Math.max(1e-6, coords[i + 1].x - coords[i].x);
            dy[i] = coords[i + 1].y - coords[i].y;
            d[i] = dy[i] / dx[i];
          }
          const m = new Array(n).fill(0);
          m[0] = d[0];
          m[n - 1] = d[n - 2];
          for (let i = 1; i < n - 1; i++) {
            if (d[i - 1] * d[i] > 0) m[i] = (d[i - 1] + d[i]) / 2;
          }
          for (let i = 0; i < n - 1; i++) {
            if (Math.abs(d[i]) < 1e-9) {
              m[i] = 0;
              m[i + 1] = 0;
            } else {
              const a = m[i] / d[i];
              const b = m[i + 1] / d[i];
              const h = Math.hypot(a, b);
              if (h > 3) {
                const s = 3 / h;
                m[i] = s * a * d[i];
                m[i + 1] = s * b * d[i];
              }
            }
          }
          let path = `M ${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
          for (let i = 0; i < n - 1; i++) {
            const p0 = coords[i];
            const p1 = coords[i + 1];
            const c1x = p0.x + dx[i] / 3;
            const c1y = Math.min(base, p0.y + (dx[i] * m[i]) / 3);
            const c2x = p1.x - dx[i] / 3;
            const c2y = Math.min(base, p1.y - (dx[i] * m[i + 1]) / 3);
            path += ` C ${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
          }
          return path;
        })();
    svg.appendChild(elemento("path", { d: `M ${coords[0].x.toFixed(1)},${base} ${caminho.replace(/^M/, "L")} L ${coords.at(-1).x.toFixed(1)},${base} Z`, fill: `url(#${this.id}-area)`, class: "line-chart__area" }));
    svg.appendChild(elemento("path", { d: caminho, pathLength: 1, class: "line-chart__linha" }));

    const crosshair = elemento("line", { y1: T, y2: base, class: "line-chart__crosshair" });
    svg.appendChild(crosshair);
    const destaque = elemento("circle", { r: 5, class: "line-chart__ponto line-chart__ponto--destaque" });
    svg.appendChild(destaque);

    const tooltip = document.createElement("div");
    tooltip.className = "line-chart__tooltip";
    tooltip.setAttribute("aria-live", "polite");
    const valor = document.createElement("strong");
    const mes = document.createElement("span");
    tooltip.append(valor, mes);

    const mostrar = (i) => {
      const ponto = pontos[i], { x, y } = coords[i];
      crosshair.setAttribute("x1", String(x));
      crosshair.setAttribute("x2", String(x));
      crosshair.classList.add("is-visivel");
      destaque.setAttribute("cx", String(x));
      destaque.setAttribute("cy", String(y));
      destaque.classList.add("is-visivel");
      valor.textContent = `${ponto.total} ${ponto.total === 1 ? "atualização" : "atualizações"}`;
      mes.textContent = `${ponto.label}${ponto.parcial ? " · mês em andamento" : ""}`;
      tooltip.classList.add("is-visivel");
    };
    const esconder = () => {
      crosshair.classList.remove("is-visivel");
      destaque.classList.remove("is-visivel");
      tooltip.classList.remove("is-visivel");
    };

    const focaveis = [];
    pontos.forEach((p, i) => {
      const { x, y } = coords[i];
      const ehFim = i === pontos.length - 1;
      const classePonto = [
        "line-chart__ponto",
        ehFim ? "line-chart__ponto--fim" : "",
        p.total === 0 && !ehFim ? "is-zero" : "",
      ].filter(Boolean).join(" ");
      const ponto = elemento("circle", {
        cx: x, cy: y, r: ehFim ? 4 : 3,
        class: classePonto,
        tabindex: "0", role: "button", "aria-label": `${p.label}: ${p.total} ${p.total === 1 ? "atualização" : "atualizações"}${p.parcial ? ", mês em andamento" : ""}`,
      });
      ponto.addEventListener("focus", () => mostrar(i));
      ponto.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          focaveis[Math.max(0, Math.min(focaveis.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)))].focus();
        }
        if (e.key === "Escape") esconder();
      });
      focaveis.push(ponto);
      svg.appendChild(ponto);
    });

    for (const i of indicesRotulo(pontos.length, this.maxRotulos)) {
      const rotulo = elemento("text", { x: xAt(i), y: H - 5, "text-anchor": i === 0 ? "start" : i === pontos.length - 1 ? "end" : "middle", class: "line-chart__eixo" });
      rotulo.textContent = pontos[i].label;
      svg.appendChild(rotulo);
    }

    svg.addEventListener("pointermove", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const i = Math.round((x - L) / plotW * (pontos.length - 1));
      mostrar(Math.max(0, Math.min(pontos.length - 1, i)));
    });
    svg.addEventListener("pointerdown", (e) => {
      const rect = svg.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      mostrar(Math.max(0, Math.min(pontos.length - 1, Math.round((x - L) / plotW * (pontos.length - 1)))));
    });
    svg.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") esconder(); });
    svg.addEventListener("focusout", (e) => { if (!svg.contains(e.relatedTarget)) esconder(); });
    wrap.append(svg, tooltip);
  }

  destroy() { this.observer?.disconnect(); }
}

function elemento(nome, atributos = {}) {
  const el = document.createElementNS(SVG_NS, nome);
  for (const [chave, valor] of Object.entries(atributos)) el.setAttribute(chave, String(valor));
  return el;
}

function indicesRotulo(n, limite) {
  if (n <= limite) return Array.from({ length: n }, (_, i) => i);
  return [...new Set(Array.from({ length: limite }, (_, i) => Math.round(i * (n - 1) / (limite - 1))))];
}

function maximoRedondo(valor) {
  if (valor <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(valor));
  const residual = valor / magnitude;
  return (residual > 5 ? 10 : residual > 2 ? 5 : residual > 1 ? 2 : 1) * magnitude;
}
