/* Projetos da unidade + quadro kanban com arrastar e soltar. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const STATUS = [["planejado", "Planejado"], ["andamento", "Em andamento"], ["pausado", "Pausado"], ["concluido", "Concluído"]];
  const COLUNAS = [["a_fazer", "A fazer"], ["fazendo", "Fazendo"], ["revisao", "Revisão"], ["concluido", "Concluído"]];
  const PRIORIDADES = [["baixa", "Baixa"], ["media", "Média"], ["alta", "Alta"]];
  const rotulo = (lista, v) => (lista.find((x) => x[0] === v) || [v, v])[1];

  const CAMPOS_PROJETO = [
    { nome: "nome", rotulo: "Nome do projeto", obrig: true, max: 120, largura: "inteira" },
    { nome: "status", rotulo: "Status", tipo: "select", opcoes: STATUS, padrao: "planejado" },
    { nome: "responsavel", rotulo: "Responsável", max: 80 },
    { nome: "prazo", rotulo: "Prazo", tipo: "date" },
    { nome: "descricao", rotulo: "Descrição", tipo: "textarea", max: 2000 }
  ];
  const CAMPOS_TAREFA = [
    { nome: "titulo", rotulo: "Título", obrig: true, max: 150, largura: "inteira" },
    { nome: "coluna", rotulo: "Coluna", tipo: "select", opcoes: COLUNAS, padrao: "a_fazer" },
    { nome: "prioridade", rotulo: "Prioridade", tipo: "select", opcoes: PRIORIDADES, padrao: "media" },
    { nome: "responsavel", rotulo: "Responsável", max: 80 },
    { nome: "prazo", rotulo: "Prazo", tipo: "date" },
    { nome: "descricao", rotulo: "Descrição", tipo: "textarea", max: 2000 }
  ];

  let estado = {};
  const hoje = () => new Date().toISOString().slice(0, 10);

  // ======================= Lista de projetos =======================
  function editarProjeto(p, aoSalvar) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: p ? "Editar projeto" : "Novo projeto",
      campos: CAMPOS_PROJETO,
      valores: p || { status: "planejado" },
      salvar: async (d) => {
        const r = p ? await api.put(ctx.rotaUnidade(`projetos/${p.id}`), d) : await api.post(ctx.rotaUnidade("projetos"), d);
        Util.toast("Projeto salvo.");
        if (aoSalvar) aoSalvar(r);
        else location.hash = `#/projetos/${r.id}`;
      }
    });
  }

  function cartaoProjeto(p) {
    const pct = p.total_tarefas ? Math.round((p.tarefas_concluidas / p.total_tarefas) * 100) : 0;
    const barra = Util.el("span", { class: "progresso-barra" });
    barra.style.width = pct + "%";
    const atrasado = p.prazo && p.prazo < hoje() && p.status !== "concluido";
    const card = Util.el("a", { class: "projeto-card", href: `#/projetos/${p.id}` },
      Util.el("div", { class: "projeto-topo" },
        UI.selo(rotulo(STATUS, p.status), "status-" + p.status),
        p.prazo ? Util.el("span", { class: "prazo" + (atrasado ? " atrasado" : "") }, Util.svg("calendario"), Util.data(p.prazo)) : null
      ),
      Util.el("strong", { text: p.nome }),
      p.descricao ? Util.el("p", { text: p.descricao }) : null,
      Util.el("div", { class: "progresso" }, barra),
      Util.el("div", { class: "projeto-rodape" },
        Util.el("span", { text: `${p.tarefas_concluidas}/${p.total_tarefas} tarefas · ${pct}%` }),
        p.responsavel ? Util.el("span", { text: p.responsavel }) : null
      )
    );
    card.dataset.busca = Util.normalizar(`${p.nome} ${p.descricao} ${p.responsavel} ${p.status}`);
    return card;
  }

  async function renderLista(alvo, ctx) {
    const corpo = Util.el("div", {}, UI.carregando());
    alvo.append(
      Util.el("div", { class: "secao-topo" },
        Util.el("h2", { text: "Projetos" }),
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editarProjeto(null) }, Util.svg("mais"), "Novo projeto") : null
      ),
      corpo
    );
    estado.corpo = corpo;
    try {
      const lista = await api.get(ctx.rotaUnidade("projetos"));
      corpo.replaceChildren();
      if (!lista.length) {
        corpo.append(UI.vazio("kanban", "Nenhum projeto nesta unidade", "Crie um projeto e acompanhe as tarefas num quadro kanban.",
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Criar projeto", onclick: () => editarProjeto(null) }) : null));
        return;
      }
      corpo.append(Util.el("div", { class: "grade-projetos" }, lista.map(cartaoProjeto)));
      filtrar(ctx.termoBusca);
    } catch (e) {
      corpo.replaceChildren(UI.erro(e.message, () => { alvo.replaceChildren(); renderLista(alvo, ctx); }));
    }
  }

  // ======================= Quadro kanban =======================
  function editarTarefa(t, colunaPadrao) {
    const { ctx, projeto } = estado;
    const base = ctx.rotaUnidade(`projetos/${projeto.id}/tarefas`);
    UI.formulario({
      titulo: t ? "Editar tarefa" : "Nova tarefa",
      campos: CAMPOS_TAREFA,
      valores: t || { coluna: colunaPadrao || "a_fazer", prioridade: "media" },
      extraAcoes: t && ctx.podeEscrever ? [{
        texto: "Excluir", classe: "botao-sec perigo-texto",
        aoClicar: async (e, fechar) => {
          if (!(await UI.confirmar(`Excluir a tarefa "${t.titulo}"?`, { textoOk: "Excluir", perigo: true }))) return;
          await api.del(`${base}/${t.id}`);
          fechar();
          Util.toast("Tarefa excluída.");
          carregarQuadro();
        }
      }] : [],
      salvar: async (d) => {
        if (t) await api.put(`${base}/${t.id}`, d);
        else await api.post(base, d);
        carregarQuadro();
      }
    });
  }

  function cartaoTarefa(t) {
    const { ctx } = estado;
    const atrasada = t.prazo && t.prazo < hoje() && t.coluna !== "concluido";
    const card = Util.el("div", {
      class: `tarefa prioridade-${t.prioridade}`,
      draggable: ctx.podeEscrever ? "true" : null,
      tabindex: "0",
      dataset: { id: String(t.id) },
      onclick: () => editarTarefa(t),
      onkeydown: (e) => { if (e.key === "Enter") editarTarefa(t); }
    },
      Util.el("strong", { text: t.titulo }),
      t.descricao ? Util.el("p", { text: t.descricao.length > 120 ? t.descricao.slice(0, 120) + "…" : t.descricao }) : null,
      Util.el("div", { class: "tarefa-meta" },
        UI.selo(rotulo(PRIORIDADES, t.prioridade), "prio-" + t.prioridade),
        t.prazo ? Util.el("span", { class: "prazo" + (atrasada ? " atrasado" : "") }, Util.svg("calendario"), Util.data(t.prazo)) : null,
        t.responsavel ? Util.el("span", { class: "resp", title: t.responsavel, text: Util.iniciais(t.responsavel) }) : null
      )
    );
    card.dataset.busca = Util.normalizar(`${t.titulo} ${t.descricao} ${t.responsavel}`);
    if (ctx.podeEscrever) {
      card.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", String(t.id));
        e.dataTransfer.effectAllowed = "move";
        card.classList.add("arrastando");
      });
      card.addEventListener("dragend", () => card.classList.remove("arrastando"));
    }
    return card;
  }

  function colunaKanban(chave, titulo, tarefas) {
    const { ctx } = estado;
    const lista = Util.el("div", { class: "kanban-lista", dataset: { coluna: chave } }, tarefas.map(cartaoTarefa));
    const col = Util.el("section", { class: `kanban-coluna col-${chave}` },
      Util.el("header", {},
        Util.el("h3", { text: titulo }),
        Util.el("span", { class: "contagem", text: String(tarefas.length) }),
        ctx.podeEscrever ? UI.botaoIcone("mais", "Nova tarefa em " + titulo, () => editarTarefa(null, chave)) : null
      ),
      lista
    );

    if (ctx.podeEscrever) {
      const posicaoAntes = (y) => {
        const cards = [...lista.querySelectorAll(".tarefa:not(.arrastando)")];
        return cards.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
      };
      lista.addEventListener("dragover", (e) => {
        e.preventDefault();
        lista.classList.add("alvo");
        const arrastando = document.querySelector(".tarefa.arrastando");
        const antes = posicaoAntes(e.clientY);
        if (arrastando) lista.insertBefore(arrastando, antes);
      });
      lista.addEventListener("dragleave", (e) => { if (!lista.contains(e.relatedTarget)) lista.classList.remove("alvo"); });
      lista.addEventListener("drop", async (e) => {
        e.preventDefault();
        lista.classList.remove("alvo");
        const id = e.dataTransfer.getData("text/plain");
        const card = lista.querySelector(`.tarefa[data-id="${CSS.escape(id)}"]`);
        const proximo = card ? card.nextElementSibling : null;
        try {
          await api.put(ctx.rotaUnidade(`projetos/${estado.projeto.id}/tarefas/${id}/mover`), {
            coluna: chave, antesDe: proximo ? Number(proximo.dataset.id) : null
          });
        } catch (ex) { Util.toast(ex.message, "erro"); }
        carregarQuadro();
      });
    }
    return col;
  }

  async function carregarQuadro() {
    const { ctx, corpo } = estado;
    try {
      const r = await api.get(ctx.rotaUnidade(`projetos/${estado.projetoId}`));
      estado.projeto = r.projeto;
      desenharCabecalhoProjeto();
      corpo.replaceChildren(Util.el("div", { class: "kanban" },
        COLUNAS.map(([k, t]) => colunaKanban(k, t, r.tarefas.filter((x) => x.coluna === k)))));
      filtrar(ctx.termoBusca);
    } catch (e) {
      if (e.status === 404) { location.hash = "#/projetos"; Util.toast("Projeto não encontrado nesta unidade.", "erro"); return; }
      corpo.replaceChildren(UI.erro(e.message, carregarQuadro));
    }
  }

  function desenharCabecalhoProjeto() {
    const { ctx, projeto: p, cabecalho } = estado;
    cabecalho.replaceChildren(
      Util.el("a", { href: "#/projetos", class: "voltar" }, Util.svg("voltar"), "Projetos"),
      Util.el("div", { class: "projeto-cabecalho" },
        Util.el("div", {},
          Util.el("h2", { text: p.nome }),
          Util.el("div", { class: "meta-linha" },
            UI.selo(rotulo(STATUS, p.status), "status-" + p.status),
            p.responsavel ? UI.selo("Responsável: " + p.responsavel) : null,
            p.prazo ? UI.selo("Prazo: " + Util.data(p.prazo)) : null
          ),
          p.descricao ? Util.el("p", { class: "obs", text: p.descricao }) : null
        ),
        ctx.podeEscrever ? Util.el("div", { class: "acoes-linha" },
          Util.el("button", { type: "button", class: "botao-sec", text: "Editar projeto", onclick: () => editarProjeto(p, () => carregarQuadro()) }),
          Util.el("button", {
            type: "button", class: "botao-sec perigo-texto", text: "Excluir",
            onclick: async () => {
              if (!(await UI.confirmar(`Excluir o projeto "${p.nome}" e todas as suas tarefas?`, { textoOk: "Excluir projeto", perigo: true }))) return;
              try { await api.del(ctx.rotaUnidade(`projetos/${p.id}`)); Util.toast("Projeto excluído."); location.hash = "#/projetos"; }
              catch (e) { Util.toast(e.message, "erro"); }
            }
          })
        ) : null
      )
    );
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    if (!estado.corpo) return;
    estado.corpo.querySelectorAll(".projeto-card, .tarefa").forEach((c) => c.classList.toggle("esmaecido", !!t && !c.dataset.busca.includes(t)));
  }

  window.Smart.views.projetos = {
    render(alvo, ctx, params) {
      estado = { ctx };
      if (params[0]) {
        estado.projetoId = Number(params[0]);
        estado.cabecalho = Util.el("div", {});
        estado.corpo = Util.el("div", {}, UI.carregando());
        alvo.append(estado.cabecalho, estado.corpo);
        carregarQuadro();
      } else {
        renderLista(alvo, ctx);
      }
    },
    filtrar
  };
})();
