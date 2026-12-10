/* Documentação controlada: políticas, POPs, SLAs internos, requisitos Padi (CBR) e LGPD. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const CATEGORIAS = [
    ["politica", "Política"], ["diretriz", "Diretriz"], ["pop", "POP — procedimento"], ["sla", "SLA interno"],
    ["plano", "Plano (contingência / continuidade)"], ["padi", "Requisito Padi (CBR)"], ["lgpd", "LGPD"],
    ["registro", "Registro / evidência"], ["manual", "Manual técnico"], ["modelo", "Modelo / formulário"], ["norma", "Norma / lei (referência)"], ["outro", "Outro"]
  ];
  const STATUS = [["rascunho", "Rascunho"], ["vigente", "Vigente"], ["revisao", "Em revisão"], ["obsoleto", "Obsoleto"]];
  const COR_STATUS = { rascunho: "cinza", vigente: "verde", revisao: "amarelo", obsoleto: "" };
  const CLASSIFICACAO = [["interno", "Interno — todos"], ["restrito", "Restrito — técnicos e admins"], ["confidencial", "Confidencial — só admins"]];
  const COR_CLASS = { interno: "", restrito: "amarelo", confidencial: "vermelho" };
  const rot = (lista, v) => (lista.find((x) => x[0] === v) || [v, v])[1];

  // Modelos para começar um documento já estruturado
  const MODELOS = {
    "Política": { categoria: "politica", conteudo: "# Objetivo\n\n# Abrangência\n\nUnidades, sistemas e pessoas a que se aplica.\n\n# Responsabilidades\n\n- **TI:** \n- **Gestores:** \n- **Colaboradores:** \n\n# Diretrizes\n\n1. \n2. \n\n# Descumprimento\n\n# Referências\n\n- LGPD (Lei 13.709/2018)\n- Norma Padi (CBR)\n\n# Controle de revisões\n\n| Versão | Data | Alteração | Responsável |\n|---|---|---|---|\n| 1.0 |  | Emissão inicial |  |" },
    "POP — procedimento": { categoria: "pop", conteudo: "# Objetivo\n\n# Quando usar\n\n# Responsável pela execução\n\n# Materiais / acessos necessários\n\n- \n\n# Passo a passo\n\n1. \n2. \n3. \n\n# Pontos de atenção\n\n> Não registre senhas neste documento. Use o cofre de senhas.\n\n# Registros gerados\n\n- Chamado no GLPI nº ___\n\n# Referências" },
    "SLA interno": { categoria: "sla", conteudo: "# Escopo do serviço\n\n# Horário de atendimento\n\n# Prioridades e prazos\n\n| Prioridade | Exemplo | 1º atendimento | Solução |\n|---|---|---|---|\n| Crítica | Parada de equipamento de exame / PACS / RIS | 15 min | 4 h |\n| Alta | Setor inteiro sem sistema | 30 min | 8 h |\n| Média | Um usuário sem acesso | 2 h | 1 dia útil |\n| Baixa | Dúvidas, instalações | 1 dia útil | 3 dias úteis |\n\n# Canais de abertura\n\n- GLPI\n\n# Escalonamento\n\n# Indicadores acompanhados\n\n- % de chamados dentro do prazo\n- Tempo médio de solução" },
    "Plano de contingência": { categoria: "plano", conteudo: "# Objetivo\n\nGarantir a continuidade do atendimento em caso de falha de TI.\n\n# Cenários\n\n## Queda de internet\n\n- Impacto:\n- Ação imediata:\n- Responsável:\n\n## Falha do PACS / RIS\n\n- Impacto:\n- Ação imediata:\n\n## Falta de energia\n\n- Autonomia dos nobreaks: \n\n## Perda de dados / ransomware\n\n- Último backup válido testado em: \n\n# Contatos de emergência\n\nVer aba Fornecedores.\n\n# Testes do plano\n\n| Data | Cenário testado | Resultado |\n|---|---|---|" },
    "Registro de incidente (LGPD)": { categoria: "lgpd", classificacao: "confidencial", conteudo: "# Identificação\n\n- **Data/hora da detecção:** \n- **Quem detectou:** \n- **Unidade:** \n\n# Descrição do incidente\n\n# Dados pessoais envolvidos\n\n- Categorias de dados (comuns / sensíveis — saúde):\n- Quantidade aproximada de titulares:\n\n# Medidas de contenção\n\n# Avaliação de risco aos titulares\n\n# Comunicação\n\n- Encarregado (DPO) comunicado em: \n- Comunicação à ANPD necessária? \n- Comunicação aos titulares necessária? \n\n# Lições aprendidas" }
  };

  let estado = {};

  async function editar(item, modelo) {
    const ctx = estado.ctx;
    let doc = item;
    if (item) {
      try { doc = await api.get(ctx.rotaUnidade(`documentos/${item.id}`)); } catch (e) { Util.toast(e.message, "erro"); return; }
    }
    let requisitos = [];
    try { requisitos = await api.get("/api/requisitos"); } catch (e) { /* segue sem */ }
    const NOME_NORMA = { lgpd: "LGPD", padi: "Padi", interno: "Interno" };
    const classificacoes = CLASSIFICACAO.filter(([k]) => k !== "confidencial" || ctx.ehAdmin).filter(([k]) => k !== "restrito" || ctx.podeEscrever);
    const valores = doc ? { ...doc, requisitos: (doc.requisitos || []).map(String) } : { versao: "1.0", status: "rascunho", classificacao: "interno", ...(modelo || {}) };
    if (valores.requisitos) valores.requisitos = valores.requisitos.map(String);
    UI.formulario({
      titulo: doc ? `Editar ${doc.codigo || doc.titulo}` : "Novo documento",
      enorme: true,
      campos: [
        { nome: "codigo", rotulo: "Código", max: 30, placeholder: "POL-TI-001" },
        { nome: "titulo", rotulo: "Título", obrig: true, max: 200 },
        { nome: "categoria", rotulo: "Categoria", tipo: "select", opcoes: CATEGORIAS },
        { nome: "referencia", rotulo: "Referência / requisito", max: 200, placeholder: "Ex.: Norma Padi — item ___ / LGPD art. 46" },
        { nome: "versao", rotulo: "Versão", max: 20 },
        { nome: "status", rotulo: "Status", tipo: "select", opcoes: STATUS },
        { nome: "classificacao", rotulo: "Classificação", tipo: "select", opcoes: classificacoes },
        { nome: "elaborado_por", rotulo: "Elaborado por", max: 100 },
        { nome: "aprovado_por", rotulo: "Aprovado por", max: 100 },
        { nome: "publicado_em", rotulo: "Publicado em", tipo: "date" },
        { nome: "proxima_revisao", rotulo: "Próxima revisão", tipo: "date", dica: "Gera alerta no Início 30 dias antes" },
        { nome: "url_referencia", rotulo: "Link oficial (opcional)", tipo: "url", largura: "inteira", placeholder: "https://…" },
        { nome: "conteudo", rotulo: "Conteúdo", tipo: "textarea", linhas: 18, max: 200000, dica: "Formatação: # Título, ## Subtítulo, - lista, 1. lista numerada, **negrito**, | tabela |. Nada de senhas aqui." },
        ...(requisitos.length ? [{ nome: "requisitos", rotulo: "Requisitos que este documento atende (LGPD / Padi)", tipo: "checkboxes",
          opcoes: requisitos.map((r) => [String(r.id), `${NOME_NORMA[r.norma]} · ${r.codigo} — ${r.titulo}`]),
          dica: "Conta para o % de conformidade quando o documento estiver vigente e com a revisão em dia." }] : []),
        ...(doc ? [{ nome: "motivo", rotulo: "Motivo da alteração", max: 300, largura: "inteira", dica: "Obrigatório quando o documento está vigente. Fica no histórico de versões." }] : []),
        ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Vale para todas as unidades" }] : [])
      ],
      valores,
      salvar: async (d) => {
        const r = doc ? await api.put(ctx.rotaUnidade(`documentos/${doc.id}`), d) : await api.post(ctx.rotaUnidade("documentos"), d);
        Util.toast("Documento salvo.");
        await carregar();
        visualizar(r);
      }
    });
  }

  function escolherModelo() {
    UI.modal({
      titulo: "Novo documento",
      conteudo: [
        Util.el("p", { class: "texto-modal", text: "Comece em branco ou a partir de um modelo já estruturado:" }),
        Util.el("div", { class: "lista-modelos" },
          Util.el("button", { type: "button", class: "modelo-opcao", onclick: (e) => { e.target.closest("dialog").close(); editar(null); } }, Util.svg("arquivo"), Util.el("strong", { text: "Em branco" })),
          Object.entries(MODELOS).map(([nome, m]) => Util.el("button", {
            type: "button", class: "modelo-opcao", onclick: (e) => { e.target.closest("dialog").close(); editar(null, { ...m, titulo: nome }); }
          }, Util.svg("documento"), Util.el("strong", { text: nome }), Util.el("span", { text: rot(CATEGORIAS, m.categoria) })))
        )
      ]
    });
  }

  async function visualizar(item) {
    const ctx = estado.ctx;
    let d;
    try { d = await api.get(ctx.rotaUnidade(`documentos/${item.id}`)); } catch (e) { Util.toast(e.message, "erro"); return; }
    const podeEditar = ctx.podeEscrever && (!d.global || ctx.ehAdmin);
    UI.modal({
      titulo: `${d.codigo ? d.codigo + " — " : ""}${d.titulo}`,
      enorme: true,
      conteudo: [
        Util.el("div", { class: "meta-linha topo-detalhe" },
          UI.selo(rot(STATUS, d.status), COR_STATUS[d.status]),
          UI.selo("v" + d.versao),
          UI.selo(rot(CATEGORIAS, d.categoria)),
          UI.selo(rot(CLASSIFICACAO, d.classificacao).split(" —")[0], COR_CLASS[d.classificacao]),
          d.global ? UI.selo("Todas as unidades", "azul") : null,
          d.proxima_revisao ? UI.seloData(d.proxima_revisao, "Revisão: ") : null
        ),
        Util.el("div", { class: "ficha-doc" },
          d.referencia ? Util.el("span", {}, "Referência: ", Util.el("strong", { text: d.referencia })) : null,
          Util.urlSegura(d.url_referencia) ? Util.el("a", { href: Util.urlSegura(d.url_referencia), target: "_blank", rel: "noopener noreferrer", class: "chip" }, Util.svg("externo"), "Texto oficial") : null,
          d.elaborado_por ? Util.el("span", {}, "Elaborado: ", Util.el("strong", { text: d.elaborado_por })) : null,
          d.aprovado_por ? Util.el("span", {}, "Aprovado: ", Util.el("strong", { text: d.aprovado_por })) : null,
          d.publicado_em ? Util.el("span", {}, "Publicado: ", Util.el("strong", { text: Util.data(d.publicado_em) })) : null,
          Util.el("span", {}, "Atualizado: ", Util.el("strong", { text: Util.dataHora(d.atualizado_em) }))
        ),
        d.conteudo ? UI.markdown(d.conteudo) : Util.el("p", { class: "dica", text: "Sem conteúdo em texto. Veja os anexos." }),
        UI.anexos({ ctx, entidade: "documento", id: d.id, podeEditar, aoMudar: carregar })
      ],
      acoes: [
        { texto: "Histórico de versões", aoClicar: () => historico(d) },
        ...(podeEditar ? [{ texto: "Editar", aoClicar: (e, f) => { f(); editar(d); } }] : []),
        { texto: "Fechar", primaria: true, aoClicar: (e, f) => f() }
      ]
    });
  }

  async function historico(d) {
    const ctx = estado.ctx;
    let lista;
    try { lista = await api.get(ctx.rotaUnidade(`documentos/${d.id}/historico`)); } catch (e) { Util.toast(e.message, "erro"); return; }
    UI.modal({
      titulo: `Histórico — ${d.titulo}`,
      largo: true,
      conteudo: lista.length ? Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela compacta clicavel" },
        Util.el("thead", {}, Util.el("tr", {}, ["Versão", "Status", "Substituída em", "Por", "Motivo"].map((h) => Util.el("th", { text: h })))),
        Util.el("tbody", {}, lista.map((h) => Util.el("tr", {
          onclick: async () => {
            const v = await api.get(ctx.rotaUnidade(`documentos/${d.id}/historico/${h.id}`));
            UI.modal({ titulo: `${v.titulo} — v${v.versao} (versão anterior)`, enorme: true, conteudo: [Util.el("p", { class: "faixa-aviso", text: "Versão antiga, apenas para consulta." }), UI.markdown(v.conteudo)] });
          }
        },
          Util.el("td", { text: "v" + h.versao }), Util.el("td", {}, UI.selo(rot(STATUS, h.status), COR_STATUS[h.status])),
          Util.el("td", { text: Util.dataHora(h.alterado_em) }), Util.el("td", { text: h.alterado_por || "—" }), Util.el("td", { text: h.motivo || "—" })
        )))
      )) : Util.el("p", { class: "texto-modal", text: "Ainda não há versões anteriores." })
    });
  }

  async function excluir(d) {
    if (!(await UI.confirmar(`Excluir "${d.titulo}" com histórico e anexos? Para documentos que deixaram de valer, prefira marcar como Obsoleto.`, { textoOk: "Excluir", perigo: true }))) return;
    try { await api.del(estado.ctx.rotaUnidade(`documentos/${d.id}`)); Util.toast("Documento excluído."); carregar(); }
    catch (e) { Util.toast(e.message, "erro"); }
  }

  function desenhar(todos) {
    const { corpo, ctx } = estado;
    const lista = todos.filter((d) => d.categoria !== "norma");
    if (!lista.length) {
      corpo.replaceChildren(UI.vazio("documento", "Nenhum documento cadastrado",
        "Guarde políticas, POPs, SLAs internos e evidências dos requisitos da Norma Padi e da LGPD, com versão, aprovação e data de revisão.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Criar documento", onclick: escolherModelo }) : null));
      return;
    }
    const filtroCat = Util.el("select", { class: "filtro-select", "aria-label": "Categoria" },
      Util.el("option", { value: "", text: "Todas as categorias" }),
      CATEGORIAS.filter(([k]) => lista.some((d) => d.categoria === k)).map(([k, r]) => Util.el("option", { value: k, text: r, selected: k === estado.categoria })));
    const filtroStatus = Util.el("select", { class: "filtro-select", "aria-label": "Status" },
      Util.el("option", { value: "", text: "Ativos (sem obsoletos)" }),
      Util.el("option", { value: "*", text: "Todos", selected: estado.status === "*" }),
      STATUS.map(([k, r]) => Util.el("option", { value: k, text: r, selected: k === estado.status })));
    const tbody = Util.el("tbody");
    const aplicar = () => {
      estado.categoria = filtroCat.value;
      estado.status = filtroStatus.value;
      const vis = lista.filter((d) => (!estado.categoria || d.categoria === estado.categoria)
        && (estado.status === "*" ? true : estado.status ? d.status === estado.status : d.status !== "obsoleto"));
      tbody.replaceChildren(...vis.map((d) => {
        const tr = Util.el("tr", { class: d.status === "obsoleto" ? "inativo" : "", onclick: (ev) => { if (!ev.target.closest("button,a")) visualizar(d); } },
          Util.el("td", { class: "mono nowrap", text: d.codigo || "—" }),
          Util.el("td", {}, Util.el("strong", { text: d.titulo }), d.referencia ? Util.el("small", { class: "sub-celula", text: d.referencia }) : null,
            d.requisitos_codigos ? Util.el("small", { class: "sub-celula", text: "Atende: " + d.requisitos_codigos }) : null),
          Util.el("td", { text: rot(CATEGORIAS, d.categoria) }),
          Util.el("td", {}, UI.selo("v" + d.versao), UI.selo(rot(STATUS, d.status), COR_STATUS[d.status])),
          Util.el("td", {}, UI.selo(rot(CLASSIFICACAO, d.classificacao).split(" —")[0], COR_CLASS[d.classificacao]), d.global ? UI.selo("Todas", "azul") : null),
          Util.el("td", {}, d.proxima_revisao ? UI.seloData(d.proxima_revisao) : "—"),
          Util.el("td", {}, d.qtd_anexos ? UI.selo(`${d.qtd_anexos}`, "azul") : "—"),
          Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
            UI.botaoIcone("olho", "Abrir", () => visualizar(d)),
            ctx.podeEscrever && (!d.global || ctx.ehAdmin) ? UI.botaoIcone("editar", "Editar", () => editar(d)) : null,
            ctx.podeEscrever && (!d.global || ctx.ehAdmin) && (d.status !== "vigente" || ctx.ehAdmin) ? UI.botaoIcone("lixo", "Excluir", () => excluir(d), "perigo") : null
          ))
        );
        tr.dataset.busca = Util.normalizar(`${d.codigo} ${d.titulo} ${d.referencia} ${d.elaborado_por} ${d.aprovado_por} ${rot(CATEGORIAS, d.categoria)}`);
        return tr;
      }));
      filtrar(ctx.termoBusca);
    };
    filtroCat.addEventListener("change", aplicar);
    filtroStatus.addEventListener("change", aplicar);
    corpo.replaceChildren(
      Util.el("div", { class: "filtros" }, filtroCat, filtroStatus),
      Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela clicavel" },
        Util.el("thead", {}, Util.el("tr", {}, ["Código", "Documento", "Categoria", "Versão", "Acesso", "Revisão", "Anexos", ""].map((h) => Util.el("th", { text: h })))),
        tbody))
    );
    aplicar();
  }


  // ======================= CONFORMIDADE =======================
  const STATUS_REQ = {
    atendido: ["Atendido", "verde"], revisao_vencida: ["Revisão vencida", "vermelho"],
    em_andamento: ["Em elaboração", "amarelo"], pendente: ["Pendente", "cinza"]
  };
  const NOMES_NORMA = { lgpd: "LGPD — Lei 13.709/2018", padi: "Norma Padi (CBR) — itens de TI", interno: "Requisitos internos" };

  function editarRequisito(r) {
    UI.formulario({
      titulo: r ? `Editar ${r.codigo}` : "Novo requisito",
      campos: [
        { nome: "norma", rotulo: "Norma", tipo: "select", opcoes: [["lgpd", "LGPD"], ["padi", "Norma Padi"], ["interno", "Interno"]] },
        { nome: "codigo", rotulo: "Código", obrig: true, max: 30, placeholder: "Ex.: item da norma" },
        { nome: "titulo", rotulo: "Título", obrig: true, max: 200, largura: "inteira" },
        { nome: "referencia", rotulo: "Referência", max: 120, placeholder: "Art. 46 / item 6.3" },
        { nome: "ordem", rotulo: "Ordem", tipo: "number", min: 0 },
        { nome: "descricao", rotulo: "O que se espera", tipo: "textarea", max: 1000 }
      ],
      valores: r || { norma: "padi", ordem: 0 },
      salvar: async (d) => {
        if (r) await api.put(`/api/admin/requisitos/${r.id}`, d); else await api.post("/api/admin/requisitos", d);
        Util.toast("Requisito salvo."); carregarConformidade();
      },
      extraAcoes: r ? [{ texto: "Desativar", classe: "botao-sec perigo-texto", aoClicar: async (e, f) => {
        if (!(await UI.confirmar(`Desativar o requisito ${r.codigo}? Ele sai do cálculo de conformidade.`, { textoOk: "Desativar", perigo: true }))) return;
        await api.del(`/api/admin/requisitos/${r.id}`); f(); carregarConformidade();
      } }] : []
    });
  }

  async function carregarConformidade() {
    const { ctx, corpo } = estado;
    corpo.replaceChildren(UI.carregando());
    let c;
    try { c = await api.get(ctx.rotaUnidade("conformidade")); } catch (e) { corpo.replaceChildren(UI.erro(e.message, carregarConformidade)); return; }
    const resumo = Util.el("div", { class: "conf-resumo" },
      Util.el("div", { class: "conf-geral" }, Util.el("span", { text: "Conformidade documental" }), Util.el("strong", { text: c.geral.percentual == null ? "—" : `${c.geral.percentual}%` }),
        Util.el("small", { text: `${c.geral.atendidos} de ${c.geral.total} requisitos atendidos` })),
      Object.entries(c.resumo).map(([norma, r]) => Util.el("div", { class: "conf-norma" }, Util.el("span", { text: NOMES_NORMA[norma] }), UI.barraPct(r.percentual, `${r.atendidos}/${r.total}`)))
    );
    const evid = Util.el("div", { class: "grafico-card" },
      Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Evidências automáticas" }), Util.el("span", { text: "calculadas a partir dos cadastros do portal" })),
      c.evidencias.length ? Util.el("ul", { class: "lista-evidencias" }, c.evidencias.map((e) => Util.el("li", {},
        Util.el("div", {}, Util.el("strong", { text: e.rotulo }), Util.el("small", { class: "sub-celula", text: `${e.requisito}${e.total != null ? ` · ${e.ok} de ${e.total}` : ` · ${e.ok} registros`}${e.semData ? ` · ${e.semData} sem data cadastrada` : ""}` })),
        UI.barraPct(e.percentual)))) : Util.el("p", { class: "dica", text: "Cadastre equipamentos, contratos e serviços para gerar evidências." })
    );
    const grupos = ["lgpd", "padi", "interno"].map((norma) => {
      const reqs = c.requisitos.filter((r) => r.norma === norma);
      if (!reqs.length) return null;
      return Util.el("section", { class: "grupo-req" },
        Util.el("h3", { class: "titulo-grupo" }, NOMES_NORMA[norma], Util.el("span", { text: String(reqs.length) })),
        norma === "padi" ? Util.el("p", { class: "dica", text: "Lista sugerida de itens de TI. Ajuste códigos e títulos aos requisitos da Norma Padi vigente (administradores podem editar)." }) : null,
        Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela" },
          Util.el("thead", {}, Util.el("tr", {}, ["Requisito", "Situação", "Documentos", ""].map((h) => Util.el("th", { text: h })))),
          Util.el("tbody", {}, reqs.map((r) => {
            const [rotulo, cor] = STATUS_REQ[r.status];
            return Util.el("tr", {},
              Util.el("td", {}, Util.el("strong", { text: `${r.codigo} — ${r.titulo}` }), Util.el("small", { class: "sub-celula", text: [r.referencia, r.descricao].filter(Boolean).join(" · ") })),
              Util.el("td", {}, UI.selo(rotulo, cor)),
              Util.el("td", {}, r.documentos.length ? r.documentos.map((d) => d.id
                ? Util.el("button", { type: "button", class: "link-botao doc-vinculado", onclick: () => visualizar(d), text: `${d.codigo ? d.codigo + " " : ""}${d.titulo} (v${d.versao})` })
                : Util.el("span", { class: "dica", text: d.titulo })) : Util.el("span", { class: "dica", text: "—" })),
              Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
                estado.ctx.podeEscrever && r.status === "pendente" ? Util.el("button", { type: "button", class: "botao-sec compacto", onclick: () => editar(null, { titulo: r.titulo, referencia: r.referencia, categoria: r.norma === "lgpd" ? "lgpd" : r.norma === "padi" ? "padi" : "politica", requisitos: [String(r.id)] }) }, Util.svg("mais"), "Criar documento") : null,
                estado.ctx.ehAdmin ? UI.botaoIcone("editar", "Editar requisito", () => editarRequisito(r)) : null)));
          }))
        ))
      );
    });
    corpo.replaceChildren(resumo, evid, ...grupos.filter(Boolean));
  }

  // ======================= NORMAS E LEIS =======================
  async function carregarNormas() {
    const { ctx, corpo } = estado;
    corpo.replaceChildren(UI.carregando());
    let lista;
    try { lista = (await api.get(ctx.rotaUnidade("documentos"))).filter((d) => d.categoria === "norma"); }
    catch (e) { corpo.replaceChildren(UI.erro(e.message, carregarNormas)); return; }
    if (!lista.length) {
      corpo.replaceChildren(UI.vazio("documento", "Nenhuma norma cadastrada", "Guarde aqui as leis e normas que a clínica segue, com o PDF oficial anexado."));
      return;
    }
    corpo.replaceChildren(Util.el("div", { class: "grade-normas" }, lista.map((d) => {
      const url = Util.urlSegura(d.url_referencia);
      const card = Util.el("article", { class: "norma-card" },
        Util.el("div", { class: "norma-icone" }, Util.svg("escudo")),
        Util.el("div", { class: "norma-texto" },
          Util.el("strong", { text: d.titulo }),
          Util.el("span", { text: [d.referencia, d.versao && d.versao !== "1.0" ? "versão " + d.versao : ""].filter(Boolean).join(" · ") }),
          Util.el("div", { class: "meta-linha" },
            d.qtd_anexos ? UI.selo(`${d.qtd_anexos} arquivo(s)`, "azul") : UI.selo("PDF oficial não anexado", "amarelo"),
            d.global ? UI.selo("Todas as unidades") : null)),
        Util.el("div", { class: "acoes-linha" },
          Util.el("button", { type: "button", class: "botao compacto", onclick: () => visualizar(d) }, Util.svg("olho"), "Abrir"),
          url ? Util.el("a", { class: "botao-sec", href: url, target: "_blank", rel: "noopener noreferrer" }, Util.svg("externo"), "Site oficial") : null)
      );
      card.dataset.busca = Util.normalizar(`${d.titulo} ${d.referencia}`);
      return card;
    })),
    Util.el("p", { class: "nota" }, Util.svg("arquivo"), "Abra a norma e use \"Anexar arquivo\" para guardar o PDF oficial (LGPD do site do Planalto, Norma Padi fornecida pelo CBR). O resumo da LGPD é material de apoio e não substitui o texto da lei."));
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    if (!estado.corpo) return;
    estado.corpo.querySelectorAll("tbody tr[data-busca], .norma-card").forEach((tr) => tr.classList.toggle("oculto", !!t && !tr.dataset.busca.includes(t)));
  }

  async function carregar() {
    if (estado.aba === "conformidade") return carregarConformidade();
    if (estado.aba === "normas") return carregarNormas();
    try { desenhar(await api.get(estado.ctx.rotaUnidade("documentos"))); }
    catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.documentacao = {
    render(alvo, ctx, params) {
      const aba = ["conformidade", "normas"].includes(params[0]) ? params[0] : "documentos";
      estado = { ctx, aba, corpo: Util.el("div", {}, UI.carregando()), categoria: "", status: "" };
      const titulos = { documentos: "Documentação", conformidade: "Conformidade LGPD e Padi", normas: "Normas e leis" };
      const botoes = {
        documentos: ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: escolherModelo }, Util.svg("mais"), "Novo documento") : null,
        conformidade: ctx.ehAdmin ? Util.el("button", { type: "button", class: "botao-sec", onclick: () => editarRequisito(null) }, Util.svg("mais"), "Novo requisito") : null,
        normas: ctx.ehAdmin ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null, { categoria: "norma", status: "vigente", global: true }) }, Util.svg("mais"), "Adicionar norma ou lei") : null
      };
      alvo.append(...[
        UI.subabas([["#/documentacao", "Documentos"], ["#/documentacao/conformidade", "Conformidade"], ["#/documentacao/normas", "Normas e leis"]],
          aba === "documentos" ? "#/documentacao" : `#/documentacao/${aba}`),
        Util.el("div", { class: "secao-topo" }, Util.el("h2", { text: titulos[aba] }), botoes[aba]),
        aba === "documentos" ? Util.el("p", { class: "nota" }, Util.svg("escudo"),
          "Controle de documentos: versão, aprovação, revisão e histórico. Leitura de documentos restritos e confidenciais fica registrada na auditoria.") : null,
        estado.corpo
      ].filter(Boolean));
      carregar();
    },
    filtrar
  };
})();
