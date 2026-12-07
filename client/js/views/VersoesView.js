import { View } from "../app/View.js";
import { avisoRapido } from "../components/AvisosRapidos.js";
import { iconeSvg } from "../utils/icones.js";
import { estadoVazio } from "../components/estadoVazio.js";
import { escaparAtributo, escaparHtml, plural } from "../utils/html.js";
import { formatarDataHora, tempoRelativo, formatarBytes } from "../utils/data.js";
import { Modal } from "../components/Modal.js";
import { ErroApi } from "../api/ApiPainel.js";
import { casaBusca } from "../utils/busca.js";
import { botaoFiltros, conectarPopover, pintarBotaoFiltros } from "../components/popover.js";

const STATUS = {
  publicada: { texto: "No ar", classe: "badge--success" },
  rascunho: { texto: "Rascunho", classe: "badge--warning" },
  substituida: { texto: "Substituída", classe: "badge--muted" },
  piloto: { texto: "Piloto", classe: "badge--info" },
};

/**
 * Catálogo das versões do atualizador automático.
 *
 * Esta tela usa somente `versoes_atualizador`. O histórico operacional da
 * aba Atualizações não representa uma publicação e, por isso, não pode ser
 * apresentado como "versão registrada" nem fornecer a data de uma release.
 */
export class VersoesView extends View {
  constructor(container, api, ctx) {
    super(container, api, ctx);
    this.versions = [];
    this.systems = [];
    this.clients = [];
    this.pilotCodes = new Set();
    this.busca = "";
    this.filtroStatus = "todos";
    this._montarDom();
  }

  aplicarParams({ novo } = {}) {
    if (!novo || this.user?.role === "consulta") return;
    this.container.querySelector('input, select, textarea')?.focus();
  }

  _montarDom() {
    this.container.innerHTML = `
      <div class="toolbar versions-toolbar">
        <button type="button" class="btn btn--accent btn--small" data-action="focar-preparo">${iconeSvg("plus")} Nova versão</button>
        <div class="toolbar-spacer"></div>
        <button type="button" class="btn btn--small btn--ghost" data-action="refresh">${iconeSvg("atualizar")} Atualizar dados</button>
      </div>

      <div class="version-management-layout">
        <div class="version-management-column">
          <form class="card distribution-form" data-role="form">
            <div class="section-heading">
              <div><span class="dashboard-intro__eyebrow">Nova entrega</span><h2>Preparar versão</h2></div>
            </div>

            <div class="form-grid form-grid--2">
              <div class="field">
                <label class="field__label" for="version-system">Sistema</label>
                <select class="input" id="version-system" name="sistema" required data-role="form-system">
                  <option value="">Selecione o sistema…</option>
                </select>
                <small class="field__help" data-role="system-help">Vem do cadastro da aba Sistemas.</small>
              </div>
              <div class="field">
                <label class="field__label" for="version-number">Versão</label>
                <input class="input" id="version-number" name="versao" placeholder="2026.08.10" required
                       pattern="\\d+(\\.\\d+){1,3}([-.][0-9A-Za-z.-]+)?" />
              </div>
            </div>

            <div class="field">
              <label class="field__label" for="version-package">Arquivo compactado</label>
              <div class="distribution-file" data-role="file-picker">
                <input class="distribution-file__input" id="version-package" type="file" name="pacote" accept=".7z,.zip,.rar" required />
                <span class="btn btn--small distribution-file__trigger" aria-hidden="true">Selecionar arquivo</span>
                <span class="distribution-file__name" data-role="file-name">Nenhum arquivo selecionado</span>
              </div>
              <small class="field__help">O SHA-256 e a URL de download serão gerados automaticamente.</small>
            </div>

            <fieldset class="release-scope-card">
              <legend>Alcance da publicação</legend>
              <div class="release-scope-options">
                <label class="release-scope-option">
                  <input type="radio" name="alcance" value="geral" checked />
                  <span class="release-scope-option__marker" aria-hidden="true"></span>
                  <span><strong>Publicação geral</strong><small>Disponível para todos os clientes aptos.</small></span>
                </label>
                <label class="release-scope-option">
                  <input type="radio" name="alcance" value="piloto" />
                  <span class="release-scope-option__marker" aria-hidden="true"></span>
                  <span><strong>Grupo piloto</strong><small>Liberação restrita para clientes selecionados.</small></span>
                </label>
              </div>
              <div class="pilot-picker" data-role="pilot-targets" hidden>
                <div class="pilot-picker__heading">
                  <div><label class="field__label" for="version-pilot-search">Clientes do piloto</label><small class="field__help">Busque pelo código ou nome cadastrado.</small></div>
                  <span class="pilot-picker__count" data-role="pilot-count">Nenhum selecionado</span>
                </div>
                <input type="hidden" name="codigosPiloto" data-role="pilot-value" value="[]" />
                <div class="pilot-picker__search-wrap">
                  ${iconeSvg("busca")}
                  <input class="input pilot-picker__search" id="version-pilot-search" type="search" autocomplete="off"
                         placeholder="Código ou nome" data-role="pilot-search" />
                </div>
                <div class="pilot-picker__selected" data-role="pilot-selected"></div>
                <div class="pilot-picker__suggestions" data-role="pilot-suggestions" aria-live="polite"></div>
                <small class="field__help">Somente os códigos selecionados receberão esta versão até a promoção para publicação geral.</small>
              </div>
            </fieldset>

            <div class="field">
              <span class="field__label" id="version-changelog-label">O que mudou nesta entrega</span>
              <div class="changelog-editor" data-role="changelog-items" aria-labelledby="version-changelog-label"></div>
              <button type="button" class="btn btn--small btn--ghost" data-action="add-changelog-item">${iconeSvg("plus")} Adicionar item</button>
              <textarea name="observacoes" hidden data-role="changelog-value"></textarea>
            </div>

            <div class="distribution-note" data-role="replacement-warning" hidden>
              <span class="distribution-note__icon" aria-hidden="true">i</span>
              <div><strong>Destino da publicação</strong><p data-role="replacement-text"></p></div>
            </div>

            <div class="upload-progress" data-role="upload-progress" hidden>
              <span class="upload-progress__track"><span class="upload-progress__fill"></span></span>
              <span data-role="upload-progress-text">0%</span>
            </div>

            <button class="btn btn--accent" type="submit">${iconeSvg("upload")} Enviar versão</button>
          </form>

          <div class="card version-overview-card">
            <div class="section-heading">
              <div><span class="dashboard-intro__eyebrow">Indicadores</span><h2 class="card__title">Resumo do catálogo</h2></div>
            </div>
            <div class="version-stats version-stats--compact" data-role="stats"></div>
            <div data-role="coverage" style="margin-top: var(--sp-2);"></div>
          </div>
        </div>

        <div class="card published-card">
          <div class="section-heading">
            <div><span class="dashboard-intro__eyebrow">Distribuição ativa</span><h2 class="card__title">No ar agora</h2></div>
            <span class="result-count" data-role="publishedCount"></span>
          </div>
          <div class="published-list" data-role="published"></div>
        </div>
      </div>

      <div class="card">
        <div class="section-heading">
          <div><span class="dashboard-intro__eyebrow">Catálogo</span><h2 class="card__title">Histórico de versões</h2></div>
          <span class="result-count" data-role="historyCount"></span>
        </div>
        <div class="toolbar toolbar--filtros">
          <div class="toolbar__busca">
            <div class="field">
              <label class="field__label" for="versions-search">Buscar</label>
              <input type="search" class="input" id="versions-search" data-role="search" placeholder="Filtrar versões" />
            </div>
            ${botaoFiltros("versions-filtros")}
          </div>
        </div>
        <div class="filtros-popover" id="versions-filtros" popover="auto" aria-label="Filtros de versões">
          <span class="filtros-popover__title">Filtros</span>
          <div class="field">
            <label class="field__label" id="versions-status-label" for="versions-status">Status</label>
            <select class="input" id="versions-status" data-role="status" aria-labelledby="versions-status-label">
              <option value="todos">Todos</option>
              <option value="publicada">No ar</option>
              <option value="rascunho">Rascunhos</option>
              <option value="substituida">Substituídas</option>
              <option value="piloto">Pilotos</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table versions-table">
            <thead><tr>
              <th scope="col">Sistema</th><th scope="col">Versão</th><th scope="col">Status</th>
              <th scope="col">Publicada em</th><th scope="col">Pacote</th><th scope="col">Tamanho</th>
              <th scope="col">Alterações</th><th scope="col">Ações</th>
            </tr></thead>
            <tbody data-role="history"></tbody>
          </table>
        </div>
      </div>
    `;

    this.form = this.container.querySelector('[data-role="form"]');
    this.fileInput = this.container.querySelector("#version-package");
    this.fileName = this.container.querySelector('[data-role="file-name"]');
    this.systemSelect = this.container.querySelector('[data-role="form-system"]');
    this.changelogItems = this.container.querySelector('[data-role="changelog-items"]');
    this.changelogValue = this.container.querySelector('[data-role="changelog-value"]');
    this.uploadProgress = this.container.querySelector('[data-role="upload-progress"]');
    this.pilotSearch = this.container.querySelector('[data-role="pilot-search"]');
    this.btnFiltros = this.container.querySelector('[data-action="toggle-filtros"]');
    conectarPopover(this.btnFiltros, this.container.querySelector("#versions-filtros"));

    if (this.user?.role === "consulta") {
      this.form.hidden = true;
    }

    this.fileInput?.addEventListener("change", () => this._atualizarNomeArquivo());
    this.form.addEventListener("reset", () => queueMicrotask(() => this._atualizarNomeArquivo()));
    this.form.addEventListener("submit", (event) => this._enviar(event));
    this.systemSelect.addEventListener("change", () => this._atualizarAvisoDeSubstituicao());
    for (const campo of this.form.querySelectorAll('[name="alcance"]')) campo.addEventListener("change", () => {
      this.form.querySelector('[data-role="pilot-targets"]').hidden = campo.value !== "piloto" || !campo.checked;
      this._desenharSeletorDePiloto();
      this._atualizarAvisoDeSubstituicao();
    });
    this.pilotSearch.addEventListener("input", () => this._desenharSeletorDePiloto());
    this.container.querySelector('[data-action="add-changelog-item"]').addEventListener("click", () => this._adicionarItemDeNovidades("", true));
    this.container.querySelector('[data-action="focar-preparo"]')?.addEventListener("click", () => {
      this.systemSelect?.focus();
      this.form?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    this._reiniciarNovidades();
    this.container.querySelector('[data-action="refresh"]').addEventListener("click", () => this.refresh(true));
    this.container.querySelector('[data-role="search"]').addEventListener("input", (event) => {
      this.busca = event.target.value.trim().toLowerCase();
      this._desenharHistorico();
    });
    this.container.querySelector('[data-role="status"]').addEventListener("change", (event) => {
      this.filtroStatus = event.target.value;
      this._desenharHistorico();
    });

    // Event delegation para ações das linhas da tabela de versões
    this.container.querySelector('[data-role="history"]')?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-row-action]");
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const item = this.versions.find((v) => v.id === id);
      if (!item) return;
      const acao = btn.dataset.rowAction;
      if (acao === "promover") this._promover(item, btn);
      else if (acao === "publicar") this._publicar(item, btn);
      else if (acao === "rollback") this._rollback(item, btn);
      else if (acao === "remover") this._remove(item, btn);
    });
  }

  async refresh(showToast = false) {
    const dados = await this.swr(
      "versoes:catalogo",
      async () => {
        const [systems, versions, clients] = await Promise.all([
          this.api.get("/sistemas", null, { key: "versoes:sistemas-cadastrados" }),
          this.api.get("/versoes", null, { key: "versoes:lista" }),
          this.api.get("/clientes/opcoes-por-codigo", null, { key: "versoes:clientes-por-codigo" }),
        ]);
        return { systems, versions, clients };
      },
      ({ systems, versions, clients }) => {
        this.systems = systems || [];
        this.versions = versions || [];
        this.clients = clients || [];
        this._preencherListaDeSistemas();
        this._desenharSeletorDePiloto();
        this._render();
      }
    );

    if (showToast && dados) avisoRapido.informar("Dados de versões atualizados.");
  }

  _render() {
    const publicadas = this.versions.filter((v) => v.status === "publicada");
    const rascunhos = this.versions.filter((v) => v.status === "rascunho");
    const substituidas = this.versions.filter((v) => v.status === "substituida");
    const pilotos = this.versions.filter((v) => v.status === "piloto");
    const sistemasPublicados = new Set(publicadas.map((v) => v.sistema));
    const semPublicacao = this.systems.filter((s) => !sistemasPublicados.has(s));

    this._desenharNumeros(publicadas.length, rascunhos.length + pilotos.length, substituidas.length, semPublicacao);
    this._desenharPublicadas([...pilotos, ...publicadas]);
    this._desenharHistorico();
    this._atualizarAvisoDeSubstituicao();
  }

  _desenharNumeros(publicadas, rascunhos, substituidas, semPublicacao) {
    this.container.querySelector('[data-role="stats"]').innerHTML = `
      <div class="version-stat"><span>No ar agora</span><strong>${publicadas}</strong></div>
      <div class="version-stat${rascunhos > 0 ? " version-stat--pending" : ""}"><span>Rascunhos</span><strong>${rascunhos}</strong></div>
      <div class="version-stat"><span>Substituídas</span><strong>${substituidas}</strong></div>
      <div class="version-stat${semPublicacao.length > 0 ? " version-stat--alerta" : ""}"><span>Sem versão</span><strong>${semPublicacao.length}</strong></div>
    `;

    const coverage = this.container.querySelector('[data-role="coverage"]');
    coverage.replaceChildren();
    if (!semPublicacao.length) {
      const ok = document.createElement("div");
      ok.className = "version-coverage__status is-ok";
      ok.innerHTML = `${iconeSvg("check")} <span>Todos os sistemas cadastrados possuem versão publicada ativa.</span>`;
      coverage.appendChild(ok);
      return;
    }

    const box = document.createElement("div");
    box.className = "version-coverage-box";
    box.innerHTML = `
      <div class="version-coverage-box__label">
        ${plural(semPublicacao.length, "sistema")} sem publicação ativa:
      </div>
      <div class="version-coverage__systems">
        ${semPublicacao.map((s) => `<span class="badge badge--warning">${escaparHtml(s)}</span>`).join("")}
      </div>
    `;
    coverage.appendChild(box);
  }

  _desenharPublicadas(versions) {
    const list = this.container.querySelector('[data-role="published"]');
    list.replaceChildren();
    this.container.querySelector('[data-role="publishedCount"]').textContent = plural(versions.length, "versão", "versões");

    if (!versions.length) {
      list.appendChild(
        estadoVazio({
          titulo: "Nenhuma versão publicada",
          descricao: "Prepare o primeiro pacote no formulário ao lado e publique quando estiver pronto para os agentes.",
          icone: "distribuicao",
        })
      );
      return;
    }

    for (const item of versions) {
      const article = document.createElement("article");
      article.className = "published-release";
      article.innerHTML = `
        <div class="published-release__header">
          <div class="published-release__identity">
            <span class="published-release__version">${escaparHtml(item.versao)}</span>
            <strong class="published-release__system">${escaparHtml(item.sistema || "Sistema não informado")}</strong>
          </div>
          <span class="badge ${item.status === "piloto" ? "badge--info" : "badge--success"}">${item.status === "piloto" ? "Piloto" : "No ar"}</span>
        </div>
        <div class="published-release__meta" data-role="meta"></div>
        <div class="published-release__changelog" data-role="changelog"></div>
        <div class="version-timeline">
          <div class="version-timeline__step is-done">
            <span class="version-timeline__dot">${iconeSvg("check")}</span>
            <span class="version-timeline__name">Rascunho</span>
          </div>
          <div class="version-timeline__line is-done"></div>
          <div class="version-timeline__step is-done">
            <span class="version-timeline__dot">${iconeSvg("check")}</span>
            <span class="version-timeline__name">Publicada</span>
          </div>
          <div class="version-timeline__line is-active"></div>
          <div class="version-timeline__step is-active">
            <span class="version-timeline__dot"><span class="status-dot status-dot--ok is-pulsing"></span></span>
            <span class="version-timeline__name">No ar</span>
          </div>
          <div class="version-timeline__line"></div>
          <div class="version-timeline__step">
            <span class="version-timeline__dot"></span>
            <span class="version-timeline__name">Substituída</span>
          </div>
        </div>
      `;
      const meta = article.querySelector('[data-role="meta"]');
      const pacotes = Array.isArray(item.pacotes) ? item.pacotes : [];
      meta.textContent = `${formatarDataHora(item.publicadoEm)} · ${plural(pacotes.length, "pacote")} · ${formatarBytes(item.tamanhoBytes)}`;
      if (item.status === "piloto") meta.textContent += ` · ${plural(item.codigosClientes?.length || 0, "cliente piloto")}`;
      if (item.status === "piloto" && item.metricasPiloto) {
        meta.textContent += ` · ${item.metricasPiloto.rodando} rodando · ${item.metricasPiloto.semErros} sem erros`;
      }
      meta.title = `Publicada ${tempoRelativo(item.publicadoEm)}`;
      article.querySelector('[data-role="changelog"]').appendChild(desenharNovidades(item.observacoes));
      list.appendChild(article);
    }
  }

  _desenharHistorico() {
    const body = this.container.querySelector('[data-role="history"]');
    if (!body) return;
    pintarBotaoFiltros(this.btnFiltros, this.filtroStatus !== "todos");
    body.replaceChildren();

    const filtradas = this.versions.filter((item) => {
      if (this.filtroStatus !== "todos" && item.status !== this.filtroStatus) return false;
      if (!this.busca) return true;
      return `${item.sistema || ""} ${item.versao || ""}`.toLowerCase().includes(this.busca);
    });

    const count = this.container.querySelector('[data-role="historyCount"]');
    count.textContent =
      filtradas.length === this.versions.length
        ? plural(this.versions.length, "versão", "versões")
        : `${filtradas.length} de ${plural(this.versions.length, "versão", "versões")}`;

    if (!filtradas.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 8;
      td.className = "table-empty";
      td.appendChild(
        estadoVazio({
          titulo: this.versions.length ? "Nenhuma versão com esse filtro" : "Nenhuma versão cadastrada",
          descricao: this.versions.length
            ? "Tente outro sistema ou selecione um status diferente."
            : "As versões enviadas pelo formulário acima aparecerão aqui.",
          icone: this.versions.length ? "busca" : "versoes",
        })
      );
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }

    for (const item of filtradas) {
      const status = STATUS[item.status] || STATUS.rascunho;
      const pacotes = Array.isArray(item.pacotes) ? item.pacotes : [];
      const nomesPacotes = pacotes.map((p) => p.file).filter(Boolean).join(", ");
      const observacoes = resumoObservacoes(item.observacoes);
      const row = document.createElement("tr");
      row.className = "is-readonly";
      row.innerHTML = `
        <td><strong>${escaparHtml(item.sistema || "—")}</strong></td>
        <td><span class="version-chip">${escaparHtml(item.versao)}</span></td>
        <td><span class="badge ${status.classe}">${status.texto}</span></td>
        <td>${item.publicadoEm ? escaparHtml(formatarDataHora(item.publicadoEm)) : "—"}</td>
        <td class="versions-table__package" title="${escaparAtributo(nomesPacotes)}">${escaparHtml(nomesPacotes || "—")}</td>
        <td>${formatarBytes(item.tamanhoBytes)}</td>
        <td class="versions-table__notes" title="${escaparAtributo(observacoes)}">${escaparHtml(observacoes || "Sem notas")}</td>
        <td class="table-actions" data-role="actions"></td>
      `;
      const actions = row.querySelector('[data-role="actions"]');
      const isAdmin = this.user?.role === "admin";

      if (item.status === "piloto") {
        const promote = document.createElement("button");
        promote.type = "button";
        promote.className = "btn btn--small btn--accent";
        promote.textContent = "Promover para geral";
        promote.disabled = !isAdmin;
        promote.dataset.rowAction = "promover";
        promote.dataset.id = String(item.id);
        actions.appendChild(promote);
      } else if (item.status !== "publicada") {
        if (isAdmin) {
          const publish = document.createElement("button");
          publish.type = "button";
          publish.className = "btn btn--small btn--accent";
          publish.textContent = "Publicar";
          publish.dataset.rowAction = "publicar";
          publish.dataset.id = String(item.id);
          actions.appendChild(publish);
        } else {
          const rascunho = document.createElement("span");
          rascunho.className = "text-muted";
          rascunho.textContent = "Rascunho";
          actions.appendChild(rascunho);
        }
      } else {
        const active = document.createElement("span");
        active.className = "text-muted";
        active.textContent = "No ar";
        actions.appendChild(active);
        if (isAdmin) {
          const rollback = document.createElement("button");
          rollback.type = "button";
          rollback.className = "btn btn--small btn--danger";
          rollback.textContent = "Rollback";
          rollback.dataset.rowAction = "rollback";
          rollback.dataset.id = String(item.id);
          actions.appendChild(rollback);
        }
      }

      if (isAdmin) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "btn btn--small btn--danger";
        remove.textContent = "Excluir";
        remove.dataset.rowAction = "remover";
        remove.dataset.id = String(item.id);
        actions.appendChild(remove);
      }
      body.appendChild(row);
    }
  }

  _preencherListaDeSistemas() {
    const current = this.systemSelect.value;
    this.systemSelect.innerHTML =
      `<option value="">Selecione o sistema…</option>` +
      this.systems.map((system) => `<option value="${escaparAtributo(system)}">${escaparHtml(system)}</option>`).join("");
    if (this.systems.includes(current)) this.systemSelect.value = current;
    this.container.querySelector('[data-role="system-help"]').textContent = this.systems.length
      ? "Vem do cadastro da aba Sistemas."
      : "Nenhum sistema cadastrado. Cadastre um na aba Clientes antes de enviar.";
  }

  _atualizarAvisoDeSubstituicao() {
    const warning = this.container.querySelector('[data-role="replacement-warning"]');
    const text = this.container.querySelector('[data-role="replacement-text"]');
    const system = this.systemSelect.value;
    if (!system) {
      warning.hidden = true;
      return;
    }
    const active = this.versions.find((item) => item.status === "publicada" && item.sistema === system);
    const piloto = this.form.querySelector('[name="alcance"]:checked')?.value === "piloto";
    warning.hidden = false;
    text.textContent = piloto
      ? `O envio cria um rascunho restrito. Ao publicar, apenas os códigos de cliente selecionados receberão ${system}; a produção atual não será substituída.`
      : active
      ? `O envio cria um rascunho. Quando ele for publicado, a versão ${active.versao} sairá do ar.`
      : `O envio cria um rascunho. Esta será a primeira versão publicada de ${system}.`;
  }

  _desenharSeletorDePiloto() {
    const selected = this.container.querySelector('[data-role="pilot-selected"]');
    const suggestions = this.container.querySelector('[data-role="pilot-suggestions"]');
    const count = this.container.querySelector('[data-role="pilot-count"]');
    const value = this.container.querySelector('[data-role="pilot-value"]');
    if (!selected || !suggestions || !count || !value) return;

    value.value = JSON.stringify([...this.pilotCodes]);
    count.textContent = this.pilotCodes.size ? plural(this.pilotCodes.size, "cliente selecionado", "clientes selecionados") : "Nenhum selecionado";
    selected.replaceChildren();
    for (const codigo of this.pilotCodes) {
      const cliente = this.clients.find((item) => item.codigo === codigo);
      const chip = document.createElement("span");
      chip.className = "pilot-chip";
      chip.innerHTML = `<strong>${escaparHtml(codigo)}</strong><span>${escaparHtml(cliente?.nome || "Cliente")}</span>`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remover ${cliente?.nome || codigo} do grupo piloto`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        this.pilotCodes.delete(codigo);
        this._desenharSeletorDePiloto();
      });
      chip.appendChild(remove);
      selected.appendChild(chip);
    }

    suggestions.replaceChildren();
    const query = this.pilotSearch?.value.trim() || "";
    const disponiveis = this.clients
      .filter((item) => !this.pilotCodes.has(item.codigo))
      .filter((item) => !query || casaBusca(`${item.codigo} ${item.nome} ${item.cidade || ""}`, query))
      .slice(0, 6);
    if (!disponiveis.length) {
      const empty = document.createElement("span");
      empty.className = "pilot-picker__empty";
      empty.textContent = this.clients.length ? "Nenhum cliente encontrado com essa busca." : "Cadastre clientes com código para montar um grupo piloto.";
      suggestions.appendChild(empty);
      return;
    }
    for (const cliente of disponiveis) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "pilot-picker__option";
      option.innerHTML = `<span><strong>${escaparHtml(cliente.codigo)}</strong><small>${escaparHtml(cliente.nome)}</small></span>${cliente.cidade ? `<em>${escaparHtml(cliente.cidade)}</em>` : ""}<b aria-hidden="true">+</b>`;
      option.addEventListener("click", () => {
        this.pilotCodes.add(cliente.codigo);
        this.pilotSearch.value = "";
        this._desenharSeletorDePiloto();
        this.pilotSearch.focus();
      });
      suggestions.appendChild(option);
    }
  }

  _reiniciarNovidades() {
    this.changelogItems.replaceChildren();
    this._adicionarItemDeNovidades("", false);
  }

  _adicionarItemDeNovidades(value = "", focus = false) {
    const line = document.createElement("div");
    line.className = "changelog-item";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "input";
    input.placeholder = "ex.: Corrige cálculo de desconto no orçamento";
    input.value = value;
    input.addEventListener("input", () => this._sincronizarNovidades());

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "changelog-item__remove";
    remove.setAttribute("aria-label", "Remover este item");
    remove.title = "Remover este item";
    remove.textContent = "✕";
    remove.addEventListener("click", () => {
      line.remove();
      if (!this.changelogItems.children.length) this._adicionarItemDeNovidades("", false);
      this._sincronizarNovidades();
    });

    line.append(input, remove);
    this.changelogItems.appendChild(line);
    if (focus) input.focus();
    this._sincronizarNovidades();
  }

  _sincronizarNovidades() {
    const items = [...this.changelogItems.querySelectorAll("input")]
      .map((input) => input.value.trim())
      .filter(Boolean);
    this.changelogValue.value = items.map((item) => `- ${item}`).join("\n");
  }

  _atualizarNomeArquivo() {
    if (!this.fileName) return;
    const arquivo = this.fileInput?.files?.[0];
    if (!arquivo) {
      this.fileName.textContent = "Nenhum arquivo selecionado";
      this.fileName.classList.remove("is-filled");
      return;
    }
    const mb = arquivo.size >= 1024 * 1024 ? `${(arquivo.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(arquivo.size / 1024))} KB`;
    this.fileName.textContent = `${arquivo.name} (${mb})`;
    this.fileName.classList.add("is-filled");
  }

  async _enviar(event) {
    event.preventDefault();
    const formData = new FormData(this.form);
    if (!formData.get("sistema")) {
      await Modal.alert("Validação", "Escolha a qual sistema esta versão pertence.", "warning");
      this.systemSelect.focus();
      return;
    }
    if (formData.get("alcance") === "piloto" && this.pilotCodes.size === 0) {
      await Modal.alert("Validação", "Selecione ao menos um cliente para o grupo piloto.", "warning");
      this.pilotSearch.focus();
      return;
    }

    const button = this.form.querySelector('button[type="submit"]');
    button.disabled = true;
    this._mostrarProgresso(0);
    try {
      await this.api.enviarFormulario("/versoes", formData, { onProgress: (percent) => this._mostrarProgresso(percent) });
      this.form.reset();
      this.pilotCodes.clear();
      this.pilotSearch.value = "";
      this.form.querySelector('[data-role="pilot-targets"]').hidden = true;
      this._desenharSeletorDePiloto();
      this._reiniciarNovidades();
      this._atualizarAvisoDeSubstituicao();
      avisoRapido.sucesso("Versão enviada como rascunho. Revise e publique no histórico abaixo.");
      this._invalidarVersoes();
      await this.refresh();
    } catch (error) {
      await Modal.alert("Não foi possível salvar", error instanceof ErroApi ? error.message : "Erro inesperado.", "error");
    } finally {
      button.disabled = false;
      this._esconderProgresso();
    }
  }

  _mostrarProgresso(percent) {
    this.uploadProgress.hidden = false;
    const fill = this.uploadProgress.querySelector(".upload-progress__fill");
    const text = this.uploadProgress.querySelector('[data-role="upload-progress-text"]');
    if (percent == null) {
      this.uploadProgress.classList.add("is-indeterminate");
      text.textContent = "Enviando…";
      return;
    }
    this.uploadProgress.classList.remove("is-indeterminate");
    fill.style.width = `${percent}%`;
    text.textContent = percent >= 100 ? "Processando no servidor…" : `${percent}%`;
  }

  _esconderProgresso() {
    this.uploadProgress.hidden = true;
    this.uploadProgress.classList.remove("is-indeterminate");
    this.uploadProgress.querySelector(".upload-progress__fill").style.width = "0";
  }

  async _publicar(item, button) {
    const current = this.versions.find((version) => version.status === "publicada" && version.sistema === item.sistema);
    const confirmed = await Modal.confirm(
      "Publicar versão",
      current
        ? `A versão ${item.versao} de ${item.sistema} passará a ser distribuída imediatamente.\n\nA versão ${current.versao} sairá do ar.`
        : `A versão ${item.versao} de ${item.sistema} passará a ser distribuída para os agentes.`,
      { confirmLabel: "Publicar", danger: false }
    );
    if (!confirmed) return;

    button.disabled = true;
    try {
      const resposta = await this.api.post(`/versoes/${item.id}/publicar`);
      const replaced = resposta?.substituidas || [];
      avisoRapido.sucesso(
        replaced.length ? `Versão ${item.versao} no ar. A ${replaced[0].versao} foi substituída.` : `Versão ${item.versao} publicada.`
      );
      this._invalidarVersoes();
      await this.refresh();
    } catch (error) {
      await Modal.alert("Não foi possível publicar", error instanceof ErroApi ? error.message : "Erro inesperado.", "error");
    } finally {
      button.disabled = false;
    }
  }

  async _remove(item, button) {
    const active = item.status === "publicada";
    const confirmed = await Modal.confirm(
      "Excluir versão",
      active
        ? `Esta é a versão no ar de ${item.sistema}. Excluí-la interrompe novas entregas desse sistema até outra publicação.\n\nO pacote também será apagado e a ação não pode ser desfeita.`
        : `Excluir a versão ${item.versao} de ${item.sistema}?\n\nO pacote também será apagado e a ação não pode ser desfeita.`,
      { confirmLabel: "Excluir" }
    );
    if (!confirmed) return;

    button.disabled = true;
    try {
      await this.api.delete(`/versoes/${item.id}`);
      avisoRapido.sucesso(`Versão ${item.versao} excluída.`);
      this._invalidarVersoes();
      await this.refresh();
    } catch (error) {
      await Modal.alert("Não foi possível excluir", error instanceof ErroApi ? error.message : "Erro inesperado.", "error");
      button.disabled = false;
    }
  }

  async _promover(item, button) {
    const ok = await Modal.confirm("Promover versão piloto", `Liberar ${item.sistema} ${item.versao} para todos os clientes e substituir a produção atual?`, { confirmLabel: "Promover", danger: false });
    if (!ok) return;
    button.disabled = true;
    try {
      await this.api.post(`/versoes/${item.id}/promover`);
      avisoRapido.sucesso("Versão promovida para produção geral.");
      this._invalidarVersoes();
      await this.refresh();
    } catch (error) {
      await Modal.alert("Não foi possível promover", error instanceof ErroApi ? error.message : "Erro inesperado.", "error");
      button.disabled = false;
    }
  }

  async _rollback(item, button) {
    const ok = await Modal.confirm("Rollback de emergência", `Retirar ${item.versao} do ar e restaurar imediatamente a versão anterior de ${item.sistema}?`, { confirmLabel: "Executar rollback", danger: true });
    if (!ok) return;
    button.disabled = true;
    try {
      const resultado = await this.api.post(`/versoes/${item.id}/rollback`);
      avisoRapido.sucesso(`Rollback concluído. ${resultado.versao.versao} voltou ao ar.`);
      this._invalidarVersoes();
      await this.refresh();
    } catch (error) {
      await Modal.alert("Não foi possível reverter", error instanceof ErroApi ? error.message : "Erro inesperado.", "error");
      button.disabled = false;
    }
  }

  _invalidarVersoes() {
    this.cache?.invalidar("versoes:");
    this.cache?.invalidar("distribuicao:");
  }

  destroy() {
    this.systems = [];
    this.versions = [];
    this.clients = [];
    super.destroy();
  }
}

function resumoObservacoes(observacoes) {
  return String(observacoes || "")
    .split("\n")
    .map((linha) => linha.trim().replace(/^-\s*/, ""))
    .filter(Boolean)
    .join(" · ");
}

function desenharNovidades(observacoes) {
  const linhas = String(observacoes || "")
    .split("\n")
    .map((linha) => linha.trim())
    .filter(Boolean);
  const itens = linhas.filter((linha) => linha.startsWith("- ")).map((linha) => linha.slice(2).trim());

  if (itens.length > 0 && itens.length === linhas.length) {
    const ul = document.createElement("ul");
    ul.className = "published-release__changelog";
    for (const item of itens) {
      const li = document.createElement("li");
      li.textContent = item;
      ul.appendChild(li);
    }
    return ul;
  }
  if (linhas.length === 0) {
    const span = document.createElement("span");
    span.className = "published-release__empty-notes";
    span.textContent = "Sem notas desta versão.";
    return span;
  }
  const p = document.createElement("p");
  p.textContent = linhas.join("\n");
  return p;
}
