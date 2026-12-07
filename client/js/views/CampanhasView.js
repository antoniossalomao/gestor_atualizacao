import { View } from "../app/View.js";
import { TabelaOrdenavel } from "../components/TabelaOrdenavel.js";
import { Modal } from "../components/Modal.js";
import { avisoRapido } from "../components/AvisosRapidos.js";
import { estadoVazio } from "../components/estadoVazio.js";
import { ErroApi } from "../api/ApiPainel.js";
import { prefs } from "../app/preferencias.js";
import { aguardarPausa } from "../utils/aguardarPausa.js";
import { dataBRValida, mascaraDataBR, hojeBR } from "../utils/data.js";
import { html, plural } from "../utils/html.js";
import { iconeHtml } from "../utils/icones.js";
import { comBotaoOcupado } from "../components/botaoOcupado.js";
import { EscolhaDeClientes } from "../components/EscolhaDeClientes.js";
import { filtrarClientesCampanha, modeloComQuemFalta } from "../domain/campanhas.js";
import { ocuparAlturaDisponivel } from "../components/alturaDisponivel.js";
import { botaoFiltros, conectarPopover, pintarBotaoFiltros } from "../components/popover.js";
import {
  listaCampanhas,
  cabecalhoCampanha,
  filtrosCampanha,
  celulaSituacaoCampanha,
  celulaClienteCampanha,
  celulaUltimaCampanha,
  acoesClienteCampanha,
  formularioAdicionarClientes,
  formularioAgendarPendentes,
  formularioCampanha,
  contagemClientes,
} from "../templates/campanhas.js";
import { AcessosModal } from "./AcessosModal.js";
import { cabecalhoSecao } from "../templates/secao.js";

/**
 * Aba Campanhas (E11): metas temporárias de versão -- "todo cliente de B_NFe
 * na 25/09/2026 até o dia 30" -- e o andamento delas.
 *
 * A tela não decide quem está atendido: o servidor calcula a partir dos
 * atualizações (ver server/src/services/CampanhaService.js). Por isso não
 * existe botão de "dar baixa": a baixa é registrar a atualização, como
 * sempre, e a campanha só enxerga isso.
 *
 * Duas colunas: a lista de campanhas à esquerda e o detalhe da escolhida à
 * direita. No celular, uma embaixo da outra.
 */
export class CampanhasView extends View {
  constructor(container, api, ctx) {
    super(container, api, ctx);
    const salvo = prefs.get("campanhas:filtros", {});
    this.mostrarEncerradas = salvo.encerradas === true;
    this.filtro = salvo.filtro || "pendente";
    this.busca = "";
    this.selecionadaId = salvo.selecionadaId ?? null;
    this.campanhas = [];
    this.detalhe = null;
    this._montarDom();
  }

  _montarDom() {
    const podeCriar = this.user?.role !== "consulta";
    this.container.innerHTML = String(html`
      <div class="card campanhas">
        <div class="campanhas__topo">
          ${cabecalhoSecao({
            titulo: "Metas de atualização",
            descricao: "Acompanhe o público, o prazo e quem ainda precisa receber a versão-alvo.",
            acoes: podeCriar ? html`<button type="button" class="btn btn--accent" data-action="nova">${iconeHtml("plus")} Nova campanha</button>` : null,
          })}
          <div class="campanhas__alternar" role="group" aria-label="Campanhas exibidas">
            <button type="button" class="filtro-rapido" data-lista="ativas">Ativas</button>
            <button type="button" class="filtro-rapido" data-lista="encerradas">Encerradas</button>
          </div>
        </div>
        <div class="campanhas__grade">
          <nav class="campanhas__lista" data-role="lista" aria-label="Campanhas"></nav>
          <section class="campanhas__detalhe" data-role="detalhe" aria-live="polite">
            <div data-role="cabecalho"></div>
            <div class="toolbar toolbar--filtros campanhas__toolbar" data-role="toolbar-clientes" hidden>
              <div class="toolbar__busca">
                <div class="field">
                  <input class="input" data-role="busca" type="search" autocomplete="off" placeholder="Buscar cliente, código ou cidade" aria-label="Buscar cliente, código ou cidade" />
                </div>
                ${botaoFiltros("campanhas-filtros")}
              </div>
              <div class="toolbar__acoes">
                <span class="result-count" data-role="count" aria-live="polite"></span>
              </div>
            </div>
            <div class="filtros-popover" id="campanhas-filtros" popover="auto" aria-label="Filtros de clientes da campanha">
              <span class="filtros-popover__title">Situação dos clientes</span>
              <div class="filtros-rapidos" data-role="filtros" role="group" aria-label="Filtrar clientes da campanha"></div>
            </div>
            <div class="campanhas__tabela" data-role="table" hidden></div>
          </section>
        </div>
      </div>`);

    this.listaEl = this.container.querySelector('[data-role="lista"]');
    this.cabecalhoEl = this.container.querySelector('[data-role="cabecalho"]');
    this.toolbarClientes = this.container.querySelector('[data-role="toolbar-clientes"]');
    this.btnFiltros = this.container.querySelector('[data-action="toggle-filtros"]');
    const { fechar } = conectarPopover(this.btnFiltros, this.container.querySelector("#campanhas-filtros"));
    this.filtrosEl = this.container.querySelector('[data-role="filtros"]');
    this.tableEl = this.container.querySelector('[data-role="table"]');

    const cartao = this.container.querySelector(".campanhas");
    if (cartao) ocuparAlturaDisponivel(cartao, { minimo: 540 });

    this.table = new TabelaOrdenavel(this.tableEl, {
      // Ao lado da lista de campanhas não cabem sete colunas: código e
      // cidade vão embaixo do nome, a versão recebida embaixo da data (a
      // busca continua com tudo). Larguras proporcionais reservam espaço
      // para o nome; as ações podem quebrar dentro da própria célula.
      columns: [
        { key: "nome", label: "Cliente", largura: "32%", title: (row) => row.nome, render: (row) => no(celulaClienteCampanha(row)) },
        { key: "ultima", label: "Última atualização", type: "date", largura: "23%", render: (row) => no(celulaUltimaCampanha(row)) },
        { key: "situacao", label: "Situação", largura: "27%", render: (row) => no(celulaSituacaoCampanha(row)) },
        { key: "acoes", label: "Ações", largura: "18%", render: (row) => no(acoesClienteCampanha(row, { role: this.user?.role, encerrada: Boolean(this.detalhe?.encerradaEm), podeRetirar: this.detalhe?.publico === "escolhidos" && this.detalhe.clientes.length > 1 })) },
      ],
      rowKey: (row) => row.id,
      caption: "Clientes da campanha",
      onSelect: () => {},
      emptyNode: () => estadoVazio({
        titulo: "Nenhum cliente neste filtro",
        descricao: this.filtro === "pendente" ? "Ninguém pendente: todos atualizados ou já agendados." : "Troque o filtro ou limpe a busca.",
        icone: "busca",
      }),
    });

    this.container.querySelector(".campanhas__alternar").addEventListener("click", (e) => {
      const botao = e.target.closest("[data-lista]");
      if (!botao) return;
      this.mostrarEncerradas = botao.dataset.lista === "encerradas";
      this.selecionadaId = null;
      this._salvar();
      this.refresh();
    });
    this.container.querySelector('[data-action="nova"]')?.addEventListener("click", () => this._abrirFormulario());
    this.listaEl.addEventListener("click", (e) => {
      const cartao = e.target.closest("[data-campanha]");
      if (!cartao) return;
      this.selecionadaId = Number(cartao.dataset.campanha);
      this._salvar();
      this._pintarLista();
      this._carregarDetalhe();
    });
    this.cabecalhoEl.addEventListener("click", (e) => this._acaoCampanha(e));
    this.filtrosEl.addEventListener("click", (e) => {
      const botao = e.target.closest("[data-filtro]");
      if (!botao) return;
      this.filtro = botao.dataset.filtro;
      fechar();
      this._salvar();
      this._pintarClientes();
      this.btnFiltros.focus();
    });
    const buscar = aguardarPausa(() => this._pintarClientes(), 180);
    this.container.querySelector('[data-role="busca"]').addEventListener("input", (e) => {
      this.busca = /** @type {HTMLInputElement} */ (e.target).value;
      buscar();
    });
    this.tableEl.addEventListener("click", (e) => this._acaoLinha(e));
  }

  /** "Nova Campanha" da Ação rápida (App._abrirAcoesRapidas) chega aqui com `novo`. */
  aplicarParams({ novo } = {}) {
    if (!novo || this.user?.role === "consulta") return;
    this._abrirFormulario();
  }

  async refresh() {
    for (const b of this.container.querySelectorAll("[data-lista]")) {
      const ativo = (b.getAttribute("data-lista") === "encerradas") === this.mostrarEncerradas;
      b.classList.toggle("is-active", ativo);
      b.setAttribute("aria-pressed", String(ativo));
    }
    const situacao = this.mostrarEncerradas ? "encerradas" : "ativas";
    try {
      await this.swr(`campanhas:lista:${situacao}`, () => this.api.get("/campanhas", { situacao }, { key: "campanhas:lista" }), (lista) => {
        this.campanhas = lista;
        if (!lista.some((c) => c.id === this.selecionadaId)) this.selecionadaId = lista[0]?.id ?? null;
        this._pintarLista();
      });
    } catch (err) {
      // Falha de carga já aparece no aviso fixo da tela (View.swr); um modal
      // em cima dele era o mesmo recado duas vezes.
      if (!err?.cancelled && !err?.avisadoNaTela) Modal.alert("Erro", mensagem(err), "error");
      return;
    }
    await this._carregarDetalhe();
  }

  _pintarLista() {
    // Sem nenhuma campanha, a coluna da lista some e o vazio do detalhe ocupa
    // o cartão inteiro (ver .campanhas.is-vazia no CSS).
    const vazia = this.campanhas.length === 0;
    this.container.querySelector(".campanhas").classList.toggle("is-vazia", vazia);
    if (this.listaEl) this.listaEl.hidden = vazia;
    this.listaEl.innerHTML = String(listaCampanhas(this.campanhas, this.selecionadaId, { encerradas: this.mostrarEncerradas, podeCriar: this.user?.role !== "consulta" }));
  }

  async _carregarDetalhe() {
    if (this.selecionadaId == null) {
      this.detalhe = null;
      this.cabecalhoEl.replaceChildren(estadoVazio({
        titulo: this.mostrarEncerradas ? "Nenhuma campanha encerrada" : "Nenhuma campanha ativa",
        descricao: "Uma campanha acompanha quantos clientes já receberam uma versão crítica, como a de uma Nota Técnica da SEFAZ.",
        icone: "campanhas",
        acao: this.user?.role !== "consulta" && !this.mostrarEncerradas ? { label: "Nova campanha", onClick: () => this._abrirFormulario() } : undefined,
      }));
      this.toolbarClientes.hidden = true;
      this.tableEl.hidden = true;
      return;
    }
    const id = this.selecionadaId;
    this.table.definirRecarregando(true);
    try {
      await this.swr(`campanhas:detalhe:${id}`, () => this.api.get(`/campanhas/${id}`, null, { key: "campanhas:detalhe" }), (d) => {
        if (d.id !== this.selecionadaId) return;
        this.detalhe = d;
        this.cabecalhoEl.innerHTML = String(cabecalhoCampanha(d, this.user));
        this.toolbarClientes.hidden = false;
        this.tableEl.hidden = false;
        this._pintarClientes();
      });
    } catch (err) {
      if (err?.status === 404) {
        this.selecionadaId = null;
        this.cache?.invalidar();
        return this.refresh();
      }
      if (!err?.cancelled && !err?.avisadoNaTela) Modal.alert("Erro", mensagem(err), "error");
    } finally {
      this.table.definirRecarregando(false);
    }
  }

  _pintarClientes() {
    if (!this.detalhe) return;
    pintarBotaoFiltros(this.btnFiltros, this.filtro !== "todos");
    const clientes = this.detalhe.clientes;
    const contagens = { todos: clientes.length };
    for (const c of clientes) contagens[c.situacao] = (contagens[c.situacao] || 0) + 1;
    this.filtrosEl.innerHTML = String(filtrosCampanha(this.filtro, contagens));
    const linhas = filtrarClientesCampanha(clientes, this.filtro, this.busca);
    this.table.definirLinhas(linhas);
    this.container.querySelector('[data-role="count"]').textContent = contagemClientes(linhas.length);
  }

  async _acaoCampanha(e) {
    const botao = /** @type {HTMLButtonElement|null} */ (e.target.closest("button[data-action]"));
    if (!botao || !this.detalhe) return;
    const c = this.detalhe;
    const acao = botao.dataset.action;
    if (acao === "editar") return this._abrirFormulario(c);
    if (acao === "adicionar") return this._abrirAdicionar(c);
    if (acao === "nova-quem-falta") return this._abrirFormulario(undefined, modeloComQuemFalta(c));
    if (acao === "agendar-pendentes") return this._abrirAgendarPendentes(c);
    if (acao === "encerrar") {
      const ok = await Modal.confirm("Encerrar campanha", `Encerrar "${c.titulo}"?\n\nO placar de hoje (${c.atendidos} de ${c.totalClientes} atualizados) fica registrado. As atualizações continuam sendo registradas normalmente, e dá para reabrir depois.`, { confirmLabel: "Encerrar", danger: false });
      if (ok) await this._mudar(() => this.api.patch(`/campanhas/${c.id}/encerrar`), "Campanha encerrada.");
    }
    if (acao === "reabrir") await this._mudar(() => this.api.patch(`/campanhas/${c.id}/reabrir`), "Campanha reaberta.");
    if (acao === "excluir") {
      const ok = await Modal.confirm("Excluir campanha", `Excluir "${c.titulo}"?\n\nSó a campanha sai. Atualizações e agendamentos feitos por causa dela continuam.`, { confirmLabel: "Excluir", danger: true });
      if (ok) await this._mudar(() => this.api.delete(`/campanhas/${c.id}`), "Campanha excluída.");
    }
  }

  async _mudar(fazer, sucesso) {
    try {
      await fazer();
      avisoRapido.sucesso(sucesso);
      this.cache?.invalidar();
      await this.refresh();
    } catch (err) {
      Modal.alert("Não foi possível concluir", mensagem(err), "error");
      this.cache?.invalidar();
      await this.refresh();
    }
  }

  async _acaoLinha(e) {
    const botao = /** @type {HTMLButtonElement|null} */ (e.target.closest("[data-row-action]"));
    if (!botao || !this.detalhe) return;
    e.stopPropagation();
    const row = this.detalhe.clientes.find((c) => String(c.id) === botao.dataset.id);
    if (!row) return;
    const acao = botao.dataset.rowAction;
    if (acao === "ficha") return this.navigate("consulta", { cliente: row.nome });
    if (acao === "acessos") return new AcessosModal(this.api, { id: row.id, nome: row.nome }).open();
    if (acao === "remover") {
      const c = this.detalhe;
      const ok = await Modal.confirm("Retirar da campanha", `Retirar "${row.nome}" de "${c.titulo}"?\n\nO cliente continua cadastrado, e as atualizações dele ficam. Só deixa de contar nesta campanha.`, { confirmLabel: "Retirar", danger: false });
      if (ok) await this._mudar(() => this.api.delete(`/campanhas/${c.id}/clientes/${row.id}`), "Cliente retirado da campanha.");
      return;
    }
    if (acao === "agendar") {
      // O servidor monta a tarefa (texto, prioridade, responsável): a linha e o
      // "Agendar pendentes" saem iguais, e o que ele julga pendente é o que vale.
      await comBotaoOcupado(botao, async () => {
        try {
          const { criadas } = await this.api.post(`/campanhas/${this.detalhe.id}/agendar`, { clientes: [row.id] });
          if (criadas === 0) avisoRapido.informar(`${row.nome} já está agendado ou atualizado.`);
          else avisoRapido.sucesso(`Agendamento criado para ${row.nome}.`);
          this.cache?.invalidar();
          await this.refresh();
        } catch (err) {
          Modal.alert("Não foi possível agendar", mensagem(err), "error");
        }
      })();
    }
  }

  /** "Agendar pendentes": uma tarefa para cada cliente pendente da campanha, na data escolhida. */
  async _abrirAgendarPendentes(campanha) {
    const { box, close } = Modal.abrirCaixa({ largura: 480 });
    box.setAttribute("aria-labelledby", "campanha-agendar-titulo");
    box.innerHTML = String(formularioAgendarPendentes(campanha, hojeBR()));
    const form = /** @type {HTMLFormElement} */ (box.querySelector('[data-role="form-agendar"]'));
    const data = /** @type {HTMLInputElement} */ (form.querySelector('[data-field="data"]'));
    const erro = form.querySelector('[data-role="erro"]');
    data.addEventListener("input", () => { data.value = mascaraDataBR(data.value); });
    form.querySelector('[data-action="cancelar"]').addEventListener("click", () => close());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!data.value.trim() || !dataBRValida(data.value.trim())) {
        erro.textContent = "Data precisa ser dd/mm/aaaa.";
        data.setAttribute("aria-invalid", "true");
        data.focus();
        return;
      }
      await comBotaoOcupado(/** @type {HTMLButtonElement} */ (form.querySelector('[data-action="salvar"]')), async () => {
        try {
          const { criadas } = await this.api.post(`/campanhas/${campanha.id}/agendar`, { data: data.value.trim() });
          close();
          if (criadas === 0) avisoRapido.informar("Ninguém estava pendente: todos já estão agendados ou atualizados.");
          else avisoRapido.sucesso(`${plural(criadas, "agendamento criado", "agendamentos criados")}.`);
          this.cache?.invalidar();
          await this.refresh();
        } catch (err) {
          erro.textContent = mensagem(err);
        }
      })();
    });
    data.focus();
    data.select();
  }

  /**
   * @param {any} [campanha] a campanha sendo editada (sem ela, é uma criação)
   * @param {ReturnType<typeof modeloComQuemFalta>} [modelo] pré-preenchimento de uma criação
   */
  async _abrirFormulario(campanha, modelo) {
    let sistemas = [];
    let cidades = [];
    try {
      cidades = await this.api.get("/clientes/cidades", null, { key: "clientes:cidades" });
    } catch (err) {
      return Modal.alert("Erro", mensagem(err), "error");
    }
    if (!campanha) {
      try {
        sistemas = await this.api.get("/sistemas/versoes", null, { key: "sistemas:versoes" });
      } catch (err) {
        return Modal.alert("Erro", mensagem(err), "error");
      }
      if (sistemas.length === 0) return Modal.alert("Nova campanha", "Nenhum sistema atualizável cadastrado. Os sistemas fixos não têm versão para cobrar.", "info");
      // Sem isto o formulário abriria no primeiro sistema da lista, calado, com a lista de clientes de outro.
      if (modelo && !sistemas.some((s) => s.nome === modelo.sistema)) return Modal.alert("Nova campanha", `"${modelo.sistema}" não aceita mais campanha (inativo ou sem controle de versão).`, "info");
    }
    const { box, close } = Modal.abrirCaixa({ largura: 600 });
    box.setAttribute("aria-labelledby", "campanha-form-titulo");
    box.innerHTML = String(formularioCampanha({ sistemas, cidades, campanha, modelo }));
    const form = /** @type {HTMLFormElement} */ (box.querySelector('[data-role="form"]'));
    const campo = (nome) => /** @type {HTMLInputElement} */ (form.querySelector(`[data-field="${nome}"]`));
    const erro = form.querySelector('[data-role="erro"]');
    for (const nome of ["versaoAlvo", "prazo"]) {
      campo(nome)?.addEventListener("input", (e) => {
        const alvo = /** @type {HTMLInputElement} */ (e.target);
        alvo.value = mascaraDataBR(alvo.value);
      });
    }
    // Sugere a oficial atual do sistema como versão-alvo: é o caso mais
    // comum ("todo mundo na versão que acabou de sair"), e dá para trocar.
    const sugerir = () => {
      const opcao = /** @type {HTMLSelectElement} */ (campo("sistema")).selectedOptions[0];
      if (!campo("versaoAlvo").dataset.editado) campo("versaoAlvo").value = opcao?.dataset.oficial || "";
    };
    if (!campanha) {
      campo("sistema").addEventListener("change", sugerir);
      campo("versaoAlvo").addEventListener("input", () => { campo("versaoAlvo").dataset.editado = "1"; });
      // A meta herdada de outra campanha vale mais que a oficial de hoje.
      if (modelo) campo("versaoAlvo").dataset.editado = "1";
      sugerir();
    }

    // Campanha só para clientes escolhidos: lista, busca e filtros ficam no
    // componente; aqui só se decide quando carregar e o que mandar.
    const escolha = new EscolhaDeClientes(form.querySelector('[data-role="escolha"]'), this.api, {
      marcados: campanha ? (campanha.publico === "escolhidos" ? campanha.clientes.map((c) => c.id) : []) : modelo?.clienteIds ?? [],
      aoErro: (err) => { erro.textContent = mensagem(err); },
    });
    const escolhendo = () => /** @type {HTMLInputElement} */ (form.querySelector('input[name="publico"]:checked')).value === "escolhidos";
    // Só uma data completa e real serve de versão-alvo para julgar quem já a cumpre.
    const alvoDaEscolha = () => {
      const texto = campanha ? campanha.versaoAlvo : campo("versaoAlvo").value.trim();
      return { sistema: campanha ? campanha.sistema : campo("sistema").value, versaoAlvo: texto && dataBRValida(texto) ? texto : "" };
    };
    const atualizarPublico = () => {
      form.querySelector('[data-role="campo-cidade"]').hidden = escolhendo();
      form.querySelector('[data-role="escolha"]').hidden = !escolhendo();
      if (escolhendo()) escolha.carregar(alvoDaEscolha());
    };
    form.addEventListener("change", (e) => {
      if (/** @type {HTMLInputElement} */ (e.target).name === "publico") atualizarPublico();
    });
    if (!campanha) {
      campo("sistema").addEventListener("change", () => {
        escolha.esquecer();
        if (escolhendo()) escolha.carregar(alvoDaEscolha());
      });
      // A versão-alvo decide quem "já cumpre": digitá-la refaz o julgamento.
      campo("versaoAlvo").addEventListener("input", () => { if (escolhendo()) escolha.carregar(alvoDaEscolha()); });
    }
    atualizarPublico();

    form.querySelector('[data-action="cancelar"]').addEventListener("click", () => close());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const dados = {
        titulo: campo("titulo").value.trim(),
        prazo: campo("prazo").value.trim(),
        publico: escolhendo() ? "escolhidos" : "todos",
        // Com clientes escolhidos a cidade não vale: a lista já é o filtro.
        cidade: escolhendo() ? "" : campo("cidade").value,
        ...(escolhendo() ? { clientes: escolha.ids() } : {}),
        descricao: /** @type {HTMLTextAreaElement} */ (form.querySelector('[data-field="descricao"]')).value.trim(),
        ...(campanha ? {} : { sistema: campo("sistema").value, versaoAlvo: campo("versaoAlvo").value.trim() }),
      };
      const versaoRuim = !campanha && (!dados.versaoAlvo || !dataBRValida(dados.versaoAlvo));
      const invalido = !dados.titulo ? ["titulo", "Informe o título."]
        : versaoRuim ? ["versaoAlvo", "Versão-alvo precisa ser uma data dd/mm/aaaa."]
          : dados.prazo && !dataBRValida(dados.prazo) ? ["prazo", "Prazo precisa ser uma data dd/mm/aaaa."] : null;
      for (const nome of ["titulo", "versaoAlvo", "prazo"]) campo(nome)?.setAttribute("aria-invalid", "false");
      if (!invalido && escolhendo() && escolha.ids().length === 0) {
        erro.textContent = "Escolha pelo menos um cliente.";
        escolha.focar();
        return;
      }
      if (invalido) {
        erro.textContent = invalido[1];
        campo(invalido[0]).setAttribute("aria-invalid", "true");
        campo(invalido[0]).focus();
        return;
      }
      const salvar = /** @type {HTMLButtonElement} */ (form.querySelector('[data-action="salvar"]'));
      await comBotaoOcupado(salvar, async () => {
        try {
          const salva = campanha ? await this.api.put(`/campanhas/${campanha.id}`, dados) : await this.api.post("/campanhas", dados);
          close();
          avisoRapido.sucesso(campanha ? "Campanha atualizada." : "Campanha criada.");
          this.mostrarEncerradas = Boolean(salva.encerradaEm);
          this.selecionadaId = salva.id;
          this._salvar();
          this.cache?.invalidar();
          await this.refresh();
        } catch (err) {
          erro.textContent = mensagem(err);
        }
      })();
    });
    campo(campanha ? "titulo" : "sistema").focus();
  }

  /** "Adicionar clientes" de uma campanha de clientes escolhidos: só quem ainda não está nela. */
  async _abrirAdicionar(campanha) {
    const { box, close } = Modal.abrirCaixa({ largura: 600 });
    box.setAttribute("aria-labelledby", "campanha-add-titulo");
    box.innerHTML = String(formularioAdicionarClientes(campanha));
    const form = /** @type {HTMLFormElement} */ (box.querySelector('[data-role="form-adicionar"]'));
    const erro = form.querySelector('[data-role="erro"]');
    const escolha = new EscolhaDeClientes(form.querySelector('[data-role="escolha"]'), this.api, {
      excluir: new Set(campanha.clientes.map((c) => c.id)),
      contagem: (n, total) => `${n} de ${total} ${total === 1 ? "cliente disponível" : "clientes disponíveis"} para adicionar`,
      aoErro: (err) => { erro.textContent = mensagem(err); },
    });
    await escolha.carregar({ sistema: campanha.sistema, versaoAlvo: campanha.versaoAlvo });
    form.querySelector('[data-action="cancelar"]').addEventListener("click", () => close());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (escolha.ids().length === 0) {
        erro.textContent = "Escolha pelo menos um cliente.";
        escolha.focar();
        return;
      }
      await comBotaoOcupado(/** @type {HTMLButtonElement} */ (form.querySelector('[data-action="salvar"]')), async () => {
        try {
          await this.api.post(`/campanhas/${campanha.id}/clientes`, { clientes: escolha.ids() });
          close();
          avisoRapido.sucesso(`${escolha.ids().length === 1 ? "Cliente adicionado" : "Clientes adicionados"} à campanha.`);
          this.cache?.invalidar();
          await this.refresh();
        } catch (err) {
          erro.textContent = mensagem(err);
        }
      })();
    });
    escolha.focar();
  }

  _salvar() {
    prefs.set("campanhas:filtros", { encerradas: this.mostrarEncerradas, filtro: this.filtro, selecionadaId: this.selecionadaId });
  }

  destroy() {
    this.table?.destroy?.();
    this.campanhas = [];
    this.detalhe = null;
    super.destroy();
  }
}

/** HtmlSeguro -> nó, para as colunas da TabelaOrdenavel (que pedem Node). */
function no(marcacao) {
  const t = document.createElement("template");
  t.innerHTML = String(marcacao);
  return t.content;
}

function mensagem(err) {
  return err instanceof ErroApi ? err.message : "Ocorreu um erro inesperado.";
}
