/* Fornecedores: cadastro, contratos e serviços realizados (com notas fiscais anexadas). */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const SUBABAS = [["fornecedores", "Fornecedores"], ["contratos", "Contratos"], ["servicos", "Serviços realizados"]];
  const TIPOS_SERVICO = [["preventiva", "Manutenção preventiva"], ["corretiva", "Manutenção corretiva"], ["calibracao", "Calibração"], ["instalacao", "Instalação"], ["consultoria", "Consultoria / suporte"], ["outro", "Outro"]];
  const PAGAMENTO = [["pendente", "Pendente"], ["pago", "Pago"], ["sem_custo", "Sem custo"], ["garantia", "Garantia"]];
  const COR_PAGAMENTO = { pendente: "amarelo", pago: "verde", sem_custo: "cinza", garantia: "azul" };
  const rot = (lista, v) => (lista.find((x) => x[0] === v) || [v, v])[1];

  let estado = {};
  const soDigitos = (t) => String(t || "").replace(/\D/g, "");
  const linkWhats = (n) => { let d = soDigitos(n); if (d.length <= 11) d = "55" + d; return `https://wa.me/${d}`; };
  const podeAlterar = (item) => estado.ctx.podeEscrever && (!item.global || estado.ctx.ehAdmin);

  async function remover(rota, rotulo) {
    if (!(await UI.confirmar(`Excluir ${rotulo}?`, { textoOk: "Excluir", perigo: true }))) return false;
    try { await api.del(estado.ctx.rotaUnidade(rota)); Util.toast("Excluído."); return true; }
    catch (e) { Util.toast(e.message, "erro"); return false; }
  }

  /** Situação de vigência de um contrato */
  function vigencia(fim, renovacao) {
    if (!fim) return UI.selo("Sem data de fim");
    const sit = Util.situacaoData(fim, 60);
    if (sit === "vencido") return renovacao ? UI.selo("Renovado automaticamente", "azul") : UI.selo("Vencido em " + Util.data(fim), "vermelho");
    if (sit === "proximo") return UI.selo(`Vence em ${Util.diasAte(fim)} dia(s)`, "amarelo");
    return UI.selo("Vigente até " + Util.data(fim), "verde");
  }

  // ======================= FORNECEDORES =======================
  const CAMPOS_FORN = (ctx) => [
    { tipo: "secao", rotulo: "Empresa" },
    { nome: "nome", rotulo: "Empresa", obrig: true, max: 100 },
    { nome: "servico", rotulo: "Serviço / sistema", max: 150, placeholder: "Ex.: Suporte PACS, link de internet" },
    { nome: "site", rotulo: "Site da empresa", tipo: "url", placeholder: "https://…" },
    { nome: "site_suporte", rotulo: "Site do suporte", tipo: "url", placeholder: "https://suporte…" },
    { tipo: "secao", rotulo: "Representante (nossa ponte com a empresa)" },
    { nome: "representante", rotulo: "Nome do representante", max: 100 },
    { nome: "representante_contato", rotulo: "Contato do representante", max: 120, placeholder: "Telefone ou e-mail" },
    { tipo: "secao", rotulo: "Suporte técnico" },
    { nome: "contato", rotulo: "Contato do suporte", max: 100, placeholder: "Central, técnico…" },
    { nome: "telefone", rotulo: "Telefone", max: 30, placeholder: "(62) 0000-0000" },
    { nome: "whatsapp", rotulo: "WhatsApp", max: 30, placeholder: "(62) 90000-0000" },
    { nome: "email", rotulo: "E-mail", tipo: "email" },
    { nome: "sla", rotulo: "SLA", max: 100, placeholder: "Ex.: 4h úteis" },
    { tipo: "secao", rotulo: "Contrato principal" },
    { nome: "contrato", rotulo: "Contrato", max: 100, placeholder: "Nº / descrição" },
    { nome: "contrato_inicio", rotulo: "Início do contrato", tipo: "date" },
    { nome: "contrato_fim", rotulo: "Fim do contrato", tipo: "date" },
    { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 1000 },
    ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Atende todas as unidades" }] : [])
  ];

  function editarFornecedor(item) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: item ? "Editar fornecedor" : "Novo fornecedor",
      campos: CAMPOS_FORN(ctx),
      valores: item || {},
      salvar: async (d) => {
        if (item) await api.put(ctx.rotaUnidade(`fornecedores/${item.id}`), d);
        else await api.post(ctx.rotaUnidade("fornecedores"), d);
        Util.toast("Fornecedor salvo.");
        carregar();
      }
    });
  }

  function contato(icone, texto, href, externo) {
    return Util.el("a", { class: "contato-linha", href, target: externo ? "_blank" : null, rel: externo ? "noopener noreferrer" : null }, Util.svg(icone), Util.el("span", { text: texto }));
  }

  function cartaoFornecedor(f) {
    const site = Util.urlSegura(f.site);
    const suporte = Util.urlSegura(f.site_suporte);
    const card = Util.el("article", { class: "fornecedor-card" },
      Util.el("header", {},
        Util.el("span", { class: "link-ico", text: Util.iniciais(f.nome) }),
        Util.el("div", {}, Util.el("strong", { text: f.nome }), f.servico ? Util.el("span", { text: f.servico }) : null),
        f.global ? Util.el("span", { class: "selo-canto estatico", text: "Todas" }) : null
      ),
      f.representante ? Util.el("div", { class: "representante" },
        Util.el("small", { text: "Representante" }),
        Util.el("strong", { text: f.representante }),
        f.representante_contato ? Util.el("span", { text: f.representante_contato }) : null
      ) : null,
      Util.el("div", { class: "contatos" },
        f.contato ? Util.el("div", { class: "contato-linha" }, Util.svg("usuario"), Util.el("span", { text: f.contato })) : null,
        f.telefone ? contato("telefone", f.telefone, "tel:" + soDigitos(f.telefone)) : null,
        f.whatsapp ? contato("whatsapp", f.whatsapp, linkWhats(f.whatsapp), true) : null,
        f.email ? contato("email", f.email, "mailto:" + f.email) : null,
        suporte ? contato("chamado", "Site do suporte", suporte, true) : null,
        site ? contato("globo", Util.host(site), site, true) : null
      ),
      Util.el("div", { class: "meta-linha" },
        f.contrato_fim || f.contrato_inicio ? vigencia(f.contrato_fim, false) : null,
        f.contrato ? UI.selo("Contrato: " + f.contrato) : null,
        f.sla ? UI.selo("SLA: " + f.sla, "azul") : null,
        f.qtd_contratos ? Util.el("a", { href: "#/fornecedores/contratos", class: "selo-inline", text: `${f.qtd_contratos} contrato(s)` }) : null,
        f.qtd_servicos ? Util.el("a", { href: "#/fornecedores/servicos", class: "selo-inline", text: `${f.qtd_servicos} serviço(s)` }) : null
      ),
      f.observacao ? Util.el("p", { class: "obs", text: f.observacao }) : null,
      podeAlterar(f) ? Util.el("div", { class: "card-acoes fixo" },
        UI.botaoIcone("editar", "Editar", () => editarFornecedor(f)),
        UI.botaoIcone("lixo", "Excluir", async () => { if (await remover(`fornecedores/${f.id}`, `o fornecedor "${f.nome}" (os contratos dele também serão excluídos)`)) carregar(); }, "perigo")
      ) : null
    );
    card.dataset.busca = Util.normalizar(Object.values(f).join(" "));
    return card;
  }

  function desenharFornecedores(lista) {
    const { corpo, ctx } = estado;
    if (!lista.length) {
      corpo.replaceChildren(UI.vazio("contato", "Nenhum fornecedor cadastrado", "Centralize representante, suporte, contrato e SLA de cada empresa.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar fornecedor", onclick: () => editarFornecedor(null) }) : null));
      return;
    }
    corpo.replaceChildren(Util.el("div", { class: "grade-fornecedores" }, lista.map(cartaoFornecedor)));
  }

  // ======================= CONTRATOS =======================
  async function editarContrato(item) {
    const ctx = estado.ctx;
    const fornecedores = await api.get(ctx.rotaUnidade("fornecedores"));
    if (!fornecedores.length) { Util.toast("Cadastre um fornecedor primeiro.", "erro"); return; }
    UI.formulario({
      titulo: item ? "Editar contrato" : "Novo contrato",
      campos: [
        { nome: "fornecedor_id", rotulo: "Fornecedor", tipo: "select", obrig: true, numerico: true, opcoes: fornecedores.map((f) => [String(f.id), f.nome + (f.global ? " (todas)" : "")]) },
        { nome: "numero", rotulo: "Número do contrato", max: 60 },
        { nome: "objeto", rotulo: "Objeto", obrig: true, max: 300, largura: "inteira", placeholder: "O que o contrato cobre" },
        { nome: "inicio", rotulo: "Início", tipo: "date" },
        { nome: "fim", rotulo: "Fim", tipo: "date" },
        { nome: "valor_mensal", rotulo: "Valor mensal (R$)", tipo: "number", min: 0, passo: "0.01" },
        { nome: "valor_total", rotulo: "Valor total (R$)", tipo: "number", min: 0, passo: "0.01" },
        { nome: "aviso_previo_dias", rotulo: "Aviso prévio (dias)", tipo: "number", min: 0 },
        { nome: "responsavel_interno", rotulo: "Responsável interno", max: 80 },
        { nome: "renovacao_automatica", tipo: "checkbox", textoCheck: "Renovação automática" },
        { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 2000 },
        ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Vale para todas as unidades (o fornecedor também precisa ser de todas)" }] : [])
      ],
      valores: item ? { ...item, fornecedor_id: String(item.fornecedor_id), renovacao_automatica: !!item.renovacao_automatica } : {},
      salvar: async (d) => {
        const r = item ? await api.put(ctx.rotaUnidade(`contratos/${item.id}`), d) : await api.post(ctx.rotaUnidade("contratos"), d);
        Util.toast("Contrato salvo." + (item ? "" : " Anexe o PDF do contrato."));
        await carregar();
        if (!item) detalhesContrato(r);
      }
    });
  }

  function detalhesContrato(c) {
    const ctx = estado.ctx;
    const info = (rotulo, v) => (v === null || v === undefined || v === "" ? null : Util.el("div", { class: "info-item" }, Util.el("span", { text: rotulo }), v instanceof Node ? v : Util.el("strong", { text: String(v) })));
    UI.modal({
      titulo: `${c.fornecedor_nome} — ${c.numero || "contrato"}`,
      largo: true,
      conteudo: [
        Util.el("p", { class: "texto-modal", text: c.objeto }),
        Util.el("div", { class: "info-grade" },
          info("Vigência", vigencia(c.fim, c.renovacao_automatica)), info("Início", Util.data(c.inicio)), info("Fim", Util.data(c.fim)),
          info("Valor mensal", c.valor_mensal != null ? Util.moeda(c.valor_mensal) : null), info("Valor total", c.valor_total != null ? Util.moeda(c.valor_total) : null),
          info("Aviso prévio", c.aviso_previo_dias != null ? `${c.aviso_previo_dias} dias` : null), info("Renovação automática", c.renovacao_automatica ? "Sim" : "Não"),
          info("Responsável interno", c.responsavel_interno), info("Abrangência", c.global ? "Todas as unidades" : ctx.unidade.nome)
        ),
        c.observacao ? Util.el("p", { class: "obs", text: c.observacao }) : null,
        UI.anexos({ ctx, entidade: "contrato", id: c.id, podeEditar: podeAlterar(c), aoMudar: carregar })
      ],
      acoes: [
        ...(podeAlterar(c) ? [{ texto: "Editar", aoClicar: (e, f) => { f(); editarContrato(c); } }] : []),
        { texto: "Fechar", primaria: true, aoClicar: (e, f) => f() }
      ]
    });
  }

  function desenharContratos(lista) {
    const { corpo, ctx } = estado;
    if (!lista.length) {
      corpo.replaceChildren(UI.vazio("arquivo", "Nenhum contrato cadastrado", "Guarde aqui os contratos vigentes com os fornecedores, com o PDF anexado e alerta de vencimento.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar contrato", onclick: () => editarContrato(null) }) : null));
      return;
    }
    const totalMensal = lista.filter((c) => !c.fim || c.fim >= Util.hoje() || c.renovacao_automatica).reduce((s, c) => s + (c.valor_mensal || 0), 0);
    corpo.replaceChildren(
      Util.el("p", { class: "nota" }, Util.svg("dinheiro"), `Custo mensal dos contratos vigentes: ${Util.moeda(totalMensal)}`),
      Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela clicavel" },
        Util.el("thead", {}, Util.el("tr", {}, ["Fornecedor", "Contrato", "Vigência", "Valor mensal", "Anexos", ""].map((h) => Util.el("th", { text: h })))),
        Util.el("tbody", {}, lista.map((c) => {
          const tr = Util.el("tr", { onclick: (ev) => { if (!ev.target.closest("button,a")) detalhesContrato(c); } },
            Util.el("td", {}, Util.el("strong", { text: c.fornecedor_nome || "—" }), c.global ? UI.selo("Todas") : null),
            Util.el("td", {}, c.numero ? Util.el("strong", { text: c.numero }) : null, Util.el("small", { class: "sub-celula", text: c.objeto })),
            Util.el("td", {}, vigencia(c.fim, c.renovacao_automatica), c.inicio ? Util.el("small", { class: "sub-celula", text: `desde ${Util.data(c.inicio)}` }) : null),
            Util.el("td", { class: "nowrap", text: c.valor_mensal != null ? Util.moeda(c.valor_mensal) : "—" }),
            Util.el("td", {}, c.qtd_anexos ? UI.selo(`${c.qtd_anexos} arquivo(s)`, "azul") : UI.selo("Sem PDF", "amarelo")),
            Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
              UI.botaoIcone("olho", "Detalhes e anexos", () => detalhesContrato(c)),
              podeAlterar(c) ? UI.botaoIcone("editar", "Editar", () => editarContrato(c)) : null,
              podeAlterar(c) ? UI.botaoIcone("lixo", "Excluir", async () => { if (await remover(`contratos/${c.id}`, "este contrato e seus anexos")) carregar(); }, "perigo") : null
            ))
          );
          tr.dataset.busca = Util.normalizar(`${c.fornecedor_nome} ${c.numero} ${c.objeto} ${c.responsavel_interno} ${c.observacao}`);
          return tr;
        }))
      ))
    );
  }

  // ======================= SERVIÇOS REALIZADOS =======================
  async function editarServico(item) {
    const ctx = estado.ctx;
    const [fornecedores, contratos, equip] = await Promise.all([
      api.get(ctx.rotaUnidade("fornecedores")), api.get(ctx.rotaUnidade("contratos")), api.get(ctx.rotaUnidade("equipamentos"))
    ]);
    const nomeCat = { computador: "PC", medico: "Médico", nobreak: "Nobreak", impressora: "Impressora" };
    const v = item ? { ...item } : { data: Util.hoje(), tipo: "corretiva", pagamento: "pendente" };
    ["fornecedor_id", "contrato_id", "equipamento_id"].forEach((k) => { v[k] = v[k] ? String(v[k]) : ""; });
    UI.formulario({
      titulo: item ? "Editar serviço realizado" : "Registrar serviço realizado",
      campos: [
        { tipo: "secao", rotulo: "Serviço" },
        { nome: "data", rotulo: "Data", tipo: "date", obrig: true },
        { nome: "tipo", rotulo: "Tipo", tipo: "select", opcoes: TIPOS_SERVICO },
        { nome: "descricao", rotulo: "Descrição do que foi feito", tipo: "textarea", obrig: true, max: 2000 },
        { nome: "fornecedor_id", rotulo: "Fornecedor", tipo: "select", vazio: "— nenhum —", numerico: true, opcoes: fornecedores.map((f) => [String(f.id), f.nome]) },
        { nome: "tecnico_fornecedor", rotulo: "Técnico que atendeu", max: 100 },
        { nome: "equipamento_id", rotulo: "Equipamento atendido", tipo: "select", vazio: "— nenhum —", numerico: true, opcoes: equip.itens.map((e) => [String(e.id), `${nomeCat[e.categoria]} · ${e.nome}${e.patrimonio ? " (" + e.patrimonio + ")" : ""}`]) },
        { nome: "contrato_id", rotulo: "Contrato relacionado", tipo: "select", vazio: "— nenhum —", numerico: true, opcoes: contratos.map((c) => [String(c.id), `${c.fornecedor_nome} — ${c.numero || c.objeto}`]) },
        { nome: "chamado_glpi", rotulo: "Chamado no GLPI (nº)", tipo: "number", min: 1 },
        { tipo: "secao", rotulo: "Financeiro" },
        { nome: "valor", rotulo: "Valor (R$)", tipo: "number", min: 0, passo: "0.01" },
        { nome: "pagamento", rotulo: "Pagamento", tipo: "select", opcoes: PAGAMENTO },
        { nome: "nf_numero", rotulo: "Nº da nota fiscal", max: 40 },
        { nome: "nf_emissao", rotulo: "Emissão da NF", tipo: "date" },
        { nome: "vencimento", rotulo: "Vencimento", tipo: "date" },
        { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 2000 }
      ],
      valores: v,
      salvar: async (d) => {
        const r = item ? await api.put(ctx.rotaUnidade(`servicos/${item.id}`), d) : await api.post(ctx.rotaUnidade("servicos"), d);
        Util.toast("Serviço salvo." + (item ? "" : " Anexe a nota fiscal."));
        await carregar();
        if (!item) detalhesServico(r);
      }
    });
  }

  function detalhesServico(s) {
    const ctx = estado.ctx;
    const info = (rotulo, v) => (v === null || v === undefined || v === "" ? null : Util.el("div", { class: "info-item" }, Util.el("span", { text: rotulo }), v instanceof Node ? v : Util.el("strong", { text: String(v) })));
    UI.modal({
      titulo: `${rot(TIPOS_SERVICO, s.tipo)} — ${Util.data(s.data)}`,
      largo: true,
      conteudo: [
        Util.el("p", { class: "texto-modal", text: s.descricao }),
        Util.el("div", { class: "info-grade" },
          info("Fornecedor", s.fornecedor_nome), info("Técnico", s.tecnico_fornecedor), info("Equipamento", s.equipamento_nome),
          info("Contrato", s.contrato_numero || s.contrato_objeto), info("Chamado GLPI", s.chamado_glpi ? "#" + s.chamado_glpi : null),
          info("Valor", s.valor != null ? Util.moeda(s.valor) : null), info("Pagamento", UI.selo(rot(PAGAMENTO, s.pagamento), COR_PAGAMENTO[s.pagamento])),
          info("Nota fiscal", s.nf_numero ? `${s.nf_numero}${s.nf_emissao ? " · " + Util.data(s.nf_emissao) : ""}` : null),
          info("Vencimento", s.vencimento ? UI.seloData(s.vencimento, "", 7) : null)
        ),
        s.observacao ? Util.el("p", { class: "obs", text: s.observacao }) : null,
        UI.anexos({ ctx, entidade: "servico", id: s.id, podeEditar: ctx.podeEscrever, aoMudar: carregar })
      ],
      acoes: [
        ...(ctx.podeEscrever ? [{ texto: "Editar", aoClicar: (e, f) => { f(); editarServico(s); } }] : []),
        { texto: "Fechar", primaria: true, aoClicar: (e, f) => f() }
      ]
    });
  }

  function desenharServicos(lista) {
    const { corpo, ctx } = estado;
    if (!lista.length) {
      corpo.replaceChildren(UI.vazio("arquivo", "Nenhum serviço registrado", "Registre manutenções, calibrações e atendimentos dos fornecedores, com a nota fiscal anexada.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Registrar serviço", onclick: () => editarServico(null) }) : null));
      return;
    }
    // filtro por ano/mês
    const meses = [...new Set(lista.map((s) => s.data.slice(0, 7)))].sort().reverse();
    const filtroMes = Util.el("select", { class: "filtro-select", "aria-label": "Filtrar por mês" },
      Util.el("option", { value: "", text: "Todos os meses" }),
      meses.map((m) => Util.el("option", { value: m, text: `${m.slice(5)}/${m.slice(0, 4)}`, selected: m === estado.mes })));
    const filtroPag = Util.el("select", { class: "filtro-select", "aria-label": "Filtrar por pagamento" },
      Util.el("option", { value: "", text: "Todos os pagamentos" }),
      PAGAMENTO.map(([k, r]) => Util.el("option", { value: k, text: r, selected: k === estado.pagamento })));
    const resumo = Util.el("div", { class: "resumo-numeros" });
    const tbody = Util.el("tbody");

    function aplicar() {
      estado.mes = filtroMes.value;
      estado.pagamento = filtroPag.value;
      const vis = lista.filter((s) => (!estado.mes || s.data.startsWith(estado.mes)) && (!estado.pagamento || s.pagamento === estado.pagamento));
      const soma = (arr) => arr.reduce((t, s) => t + (s.valor || 0), 0);
      resumo.replaceChildren(
        Util.el("div", {}, Util.el("span", { text: "Serviços" }), Util.el("strong", { text: String(vis.length) })),
        Util.el("div", {}, Util.el("span", { text: "Total" }), Util.el("strong", { text: Util.moeda(soma(vis)) })),
        Util.el("div", {}, Util.el("span", { text: "Pago" }), Util.el("strong", { text: Util.moeda(soma(vis.filter((s) => s.pagamento === "pago"))) })),
        Util.el("div", { class: "alerta" }, Util.el("span", { text: "A pagar" }), Util.el("strong", { text: Util.moeda(soma(vis.filter((s) => s.pagamento === "pendente"))) })),
        Util.el("div", {}, Util.el("span", { text: "Sem NF anexada" }), Util.el("strong", { text: String(vis.filter((s) => !s.qtd_anexos && s.valor).length) }))
      );
      tbody.replaceChildren(...vis.map((s) => {
        const tr = Util.el("tr", { onclick: (ev) => { if (!ev.target.closest("button,a")) detalhesServico(s); } },
          Util.el("td", { class: "nowrap", text: Util.data(s.data) }),
          Util.el("td", {}, Util.el("strong", { text: s.descricao.length > 70 ? s.descricao.slice(0, 70) + "…" : s.descricao }),
            Util.el("small", { class: "sub-celula", text: [rot(TIPOS_SERVICO, s.tipo), s.equipamento_nome].filter(Boolean).join(" · ") })),
          Util.el("td", { text: s.fornecedor_nome || "—" }),
          Util.el("td", { class: "nowrap" }, s.valor != null ? Util.moeda(s.valor) : "—", s.vencimento && s.pagamento === "pendente" ? Util.el("small", { class: "sub-celula" }, "vence ", UI.seloData(s.vencimento, "", 7)) : null),
          Util.el("td", {}, UI.selo(rot(PAGAMENTO, s.pagamento), COR_PAGAMENTO[s.pagamento])),
          Util.el("td", {}, s.nf_numero ? `NF ${s.nf_numero} ` : "— ", s.qtd_anexos ? UI.selo(`${s.qtd_anexos} arq.`, "azul") : (s.valor ? UI.selo("sem anexo", "amarelo") : null)),
          Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
            UI.botaoIcone("olho", "Detalhes e NF", () => detalhesServico(s)),
            ctx.podeEscrever ? UI.botaoIcone("editar", "Editar", () => editarServico(s)) : null,
            ctx.podeEscrever ? UI.botaoIcone("lixo", "Excluir", async () => { if (await remover(`servicos/${s.id}`, "este serviço e seus anexos")) carregar(); }, "perigo") : null
          ))
        );
        tr.dataset.busca = Util.normalizar(`${s.descricao} ${s.fornecedor_nome} ${s.equipamento_nome} ${s.nf_numero} ${s.tecnico_fornecedor} ${s.observacao}`);
        return tr;
      }));
      filtrar(ctx.termoBusca);
    }
    filtroMes.addEventListener("change", aplicar);
    filtroPag.addEventListener("change", aplicar);
    corpo.replaceChildren(
      Util.el("div", { class: "filtros" }, filtroMes, filtroPag),
      resumo,
      Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela clicavel" },
        Util.el("thead", {}, Util.el("tr", {}, ["Data", "Serviço", "Fornecedor", "Valor", "Pagamento", "Nota fiscal", ""].map((h) => Util.el("th", { text: h })))),
        tbody))
    );
    aplicar();
  }

  // ======================= casca =======================
  const CONFIG = {
    fornecedores: { titulo: "Fornecedores e suporte", novo: "Novo fornecedor", acao: () => editarFornecedor(null), rota: "fornecedores", desenhar: desenharFornecedores },
    contratos: { titulo: "Contratos", novo: "Novo contrato", acao: () => editarContrato(null), rota: "contratos", desenhar: desenharContratos },
    servicos: { titulo: "Serviços realizados", novo: "Registrar serviço", acao: () => editarServico(null), rota: "servicos", desenhar: desenharServicos }
  };

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    if (!estado.corpo) return;
    estado.corpo.querySelectorAll(".fornecedor-card, tbody tr").forEach((c) => c.classList.toggle("oculto", !!t && !c.dataset.busca.includes(t)));
  }

  async function carregar() {
    const cfg = CONFIG[estado.aba];
    try {
      cfg.desenhar(await api.get(estado.ctx.rotaUnidade(cfg.rota)));
      filtrar(estado.ctx.termoBusca);
    } catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.fornecedores = {
    render(alvo, ctx, params) {
      const aba = CONFIG[params[0]] ? params[0] : "fornecedores";
      const cfg = CONFIG[aba];
      estado = { ctx, aba, corpo: Util.el("div", {}, UI.carregando()), mes: "", pagamento: "" };
      alvo.append(
        UI.subabas(SUBABAS.map(([k, r]) => [k === "fornecedores" ? "#/fornecedores" : `#/fornecedores/${k}`, r]), aba === "fornecedores" ? "#/fornecedores" : `#/fornecedores/${aba}`),
        Util.el("div", { class: "secao-topo" },
          Util.el("h2", { text: cfg.titulo }),
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: cfg.acao }, Util.svg("mais"), cfg.novo) : null
        ),
        estado.corpo
      );
      carregar();
    },
    filtrar
  };
})();
