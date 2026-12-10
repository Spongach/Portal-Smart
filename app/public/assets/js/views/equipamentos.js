/* Equipamentos da unidade: computadores, médicos, nobreaks e impressoras (com importação do GLPI). */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const CATEGORIAS = [
    ["computador", "Computadores", "Novo computador"],
    ["medico", "Equipamentos médicos", "Novo equipamento médico"],
    ["nobreak", "Nobreaks", "Novo nobreak"],
    ["impressora", "Impressoras", "Nova impressora"]
  ];
  const STATUS = [["ativo", "Ativo"], ["manutencao", "Em manutenção"], ["reserva", "Reserva"], ["baixado", "Baixado"]];
  const COR_STATUS = { ativo: "verde", manutencao: "amarelo", reserva: "", baixado: "cinza" };
  const rot = (lista, v) => (lista.find((x) => x[0] === v) || [v, v])[1];
  const simNao = [["0", "Não"], ["1", "Sim"]];

  // Campos específicos por categoria (espelham o backend)
  const CAMPOS_CAT = {
    computador: [
      { nome: "dados.tipo_maquina", rotulo: "Tipo", tipo: "select", opcoes: [["desktop", "Desktop"], ["notebook", "Notebook"], ["all-in-one", "All-in-one"], ["mini-pc", "Mini PC"], ["thin-client", "Thin client"], ["outro", "Outro"]] },
      { nome: "dados.hostname", rotulo: "Hostname", max: 120 },
      { nome: "dados.sistema_operacional", rotulo: "Sistema operacional", max: 120 },
      { nome: "dados.processador", rotulo: "Processador", max: 120 },
      { nome: "dados.memoria", rotulo: "Memória", max: 40, placeholder: "16 GB" },
      { nome: "dados.armazenamento", rotulo: "Armazenamento", max: 80, placeholder: "SSD 256 GB" },
      { nome: "dados.usuario_principal", rotulo: "Usuário principal", max: 80 }
    ],
    medico: [
      { nome: "dados.tipo_equipamento", rotulo: "Tipo de equipamento", max: 80, placeholder: "Ultrassom, Raio-X, Tomógrafo…" },
      { nome: "dados.registro_anvisa", rotulo: "Registro ANVISA", max: 40 },
      { nome: "dados.classe_risco", rotulo: "Classe de risco", tipo: "select", vazio: "—", opcoes: [["I", "Classe I"], ["II", "Classe II"], ["III", "Classe III"], ["IV", "Classe IV"]] },
      { nome: "dados.criticidade", rotulo: "Criticidade", tipo: "select", opcoes: [["baixa", "Baixa"], ["media", "Média"], ["alta", "Alta"]], padrao: "media" },
      { nome: "dados.periodicidade_preventiva_meses", rotulo: "Preventiva a cada (meses)", tipo: "number", min: 1 },
      { nome: "dados.ultima_preventiva", rotulo: "Última preventiva", tipo: "date" },
      { nome: "dados.proxima_preventiva", rotulo: "Próxima preventiva", tipo: "date" },
      { nome: "dados.ultima_calibracao", rotulo: "Última calibração", tipo: "date" },
      { nome: "dados.proxima_calibracao", rotulo: "Próxima calibração", tipo: "date" },
      { nome: "dados.ultimo_controle_qualidade", rotulo: "Último controle de qualidade", tipo: "date" },
      { nome: "dados.proximo_controle_qualidade", rotulo: "Próximo controle de qualidade", tipo: "date" }
    ],
    nobreak: [
      { nome: "dados.potencia_va", rotulo: "Potência (VA)", tipo: "number", min: 0 },
      { nome: "dados.autonomia_min", rotulo: "Autonomia (min)", tipo: "number", min: 0 },
      { nome: "dados.qtd_baterias", rotulo: "Qtd. de baterias", tipo: "number", min: 0 },
      { nome: "dados.modelo_bateria", rotulo: "Modelo da bateria", max: 80, placeholder: "12V 7Ah" },
      { nome: "dados.data_troca_baterias", rotulo: "Última troca de baterias", tipo: "date" },
      { nome: "dados.proxima_troca_baterias", rotulo: "Próxima troca de baterias", tipo: "date" },
      { nome: "dados.equipamentos_protegidos", rotulo: "Equipamentos protegidos", max: 300, largura: "inteira" }
    ],
    impressora: [
      { nome: "dados.tecnologia", rotulo: "Tecnologia", tipo: "select", opcoes: [["laser", "Laser"], ["jato", "Jato de tinta"], ["termica", "Térmica"], ["matricial", "Matricial"], ["outro", "Outro"]] },
      { nome: "dados.conexao", rotulo: "Conexão", tipo: "select", opcoes: [["rede", "Rede"], ["usb", "USB"], ["wifi", "Wi-Fi"]] },
      { nome: "dados.multifuncional", rotulo: "Multifuncional", tipo: "select", opcoes: simNao, numerico: true },
      { nome: "dados.colorida", rotulo: "Colorida", tipo: "select", opcoes: simNao, numerico: true },
      { nome: "dados.locada", rotulo: "Locada", tipo: "select", opcoes: simNao, numerico: true },
      { nome: "dados.suprimento", rotulo: "Toner / suprimento", max: 80 },
      { nome: "dados.contador_paginas", rotulo: "Contador de páginas", tipo: "number", min: 0 }
    ]
  };

  let estado = {};

  function camposFormulario(cat, fornecedores) {
    return [
      { tipo: "secao", rotulo: "Identificação" },
      { nome: "nome", rotulo: "Nome", obrig: true, max: 120 },
      { nome: "status", rotulo: "Status", tipo: "select", opcoes: STATUS },
      { nome: "patrimonio", rotulo: "Patrimônio", max: 40 },
      { nome: "numero_serie", rotulo: "Número de série", max: 80 },
      { nome: "fabricante", rotulo: "Fabricante", max: 80 },
      { nome: "modelo", rotulo: "Modelo", max: 100 },
      { nome: "setor", rotulo: "Setor / local", max: 100 },
      { nome: "responsavel", rotulo: "Responsável", max: 100 },
      { nome: "ip", rotulo: "IP", placeholder: "10.0.0.0" },
      { tipo: "secao", rotulo: rot(CATEGORIAS, cat) },
      ...CAMPOS_CAT[cat],
      { tipo: "secao", rotulo: "Aquisição e suporte" },
      { nome: "data_aquisicao", rotulo: "Data de aquisição", tipo: "date" },
      { nome: "garantia_ate", rotulo: "Garantia até", tipo: "date" },
      { nome: "fornecedor_id", rotulo: "Fornecedor / assistência", tipo: "select", vazio: "— nenhum —", numerico: true, opcoes: fornecedores.map((f) => [String(f.id), f.nome]) },
      { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 2000 }
    ];
  }

  async function editar(item) {
    const { ctx, categoria } = estado;
    let fornecedores = [];
    try { fornecedores = await api.get(ctx.rotaUnidade("fornecedores")); } catch (e) { /* segue sem a lista */ }
    const valores = item ? { ...item, fornecedor_id: item.fornecedor_id ? String(item.fornecedor_id) : "", dados: { ...item.dados } } : { status: "ativo", dados: {} };
    ["multifuncional", "colorida", "locada"].forEach((k) => { if (valores.dados[k] !== undefined) valores.dados[k] = String(valores.dados[k] ? 1 : 0); });
    UI.formulario({
      titulo: item ? `Editar ${item.nome}` : rot(CATEGORIAS.map((c) => [c[0], c[2]]), categoria),
      campos: camposFormulario(item ? item.categoria : categoria, fornecedores),
      valores,
      salvar: async (d) => {
        d.categoria = item ? item.categoria : categoria;
        if (item) await api.put(ctx.rotaUnidade(`equipamentos/${item.id}`), d);
        else await api.post(ctx.rotaUnidade("equipamentos"), d);
        Util.toast("Equipamento salvo.");
        carregar();
      }
    });
  }

  async function excluir(item) {
    const aviso = item.origem === "glpi" ? " Ele veio do GLPI: se continuar no inventário, volta na próxima importação." : "";
    if (!(await UI.confirmar(`Excluir "${item.nome}"?${aviso}`, { textoOk: "Excluir", perigo: true }))) return;
    try { await api.del(estado.ctx.rotaUnidade(`equipamentos/${item.id}`)); Util.toast("Equipamento excluído."); carregar(); }
    catch (e) { Util.toast(e.message, "erro"); }
  }

  async function detalhes(item) {
    const { ctx } = estado;
    let e;
    try { e = await api.get(ctx.rotaUnidade(`equipamentos/${item.id}`)); } catch (ex) { Util.toast(ex.message, "erro"); return; }
    const campo = (rotulo, valor) => (valor === null || valor === undefined || valor === "" ? null :
      Util.el("div", { class: "info-item" }, Util.el("span", { text: rotulo }), valor instanceof Node ? valor : Util.el("strong", { text: String(valor) })));
    const especificos = CAMPOS_CAT[e.categoria].map((c) => {
      const k = c.nome.split(".")[1];
      let v = e.dados[k];
      if (c.tipo === "date") v = v ? UI.seloData(v, "", 30) : null;
      else if (c.opcoes && v !== undefined && v !== null && v !== "") v = rot(c.opcoes, String(v));
      return campo(c.rotulo, v);
    });
    const glpiLink = Util.urlSegura(e.glpi_link);
    UI.modal({
      titulo: e.nome,
      largo: true,
      conteudo: [
        Util.el("div", { class: "meta-linha topo-detalhe" },
          UI.selo(rot(STATUS, e.status), COR_STATUS[e.status]),
          e.origem === "glpi" ? UI.selo("Inventário GLPI", "azul") : UI.selo("Cadastro manual"),
          glpiLink ? Util.el("a", { class: "chip", href: glpiLink, target: "_blank", rel: "noopener noreferrer" }, Util.svg("externo"), "Abrir no GLPI") : null
        ),
        Util.el("div", { class: "info-grade" },
          campo("Patrimônio", e.patrimonio), campo("Nº de série", e.numero_serie), campo("Fabricante", e.fabricante), campo("Modelo", e.modelo),
          campo("Setor", e.setor), campo("Responsável", e.responsavel), campo("IP", e.ip),
          campo("Aquisição", e.data_aquisicao ? Util.data(e.data_aquisicao) : null), campo("Garantia", e.garantia_ate ? UI.seloData(e.garantia_ate, "até ") : null),
          campo("Fornecedor", e.fornecedor_nome), ...especificos
        ),
        e.observacao ? Util.el("p", { class: "obs", text: e.observacao }) : null,
        e.glpi ? Util.el("p", { class: "dica", text: `Sincronizado com o GLPI em ${Util.dataHora(e.glpi_sincronizado_em)}. Nome, série, fabricante e modelo vêm do GLPI; os demais campos são do portal.` }) : null,
        Util.el("h3", { class: "secao-form", text: `Serviços realizados (${e.servicos.length})` }),
        e.servicos.length ? Util.el("ul", { class: "lista-simples" }, e.servicos.map((s) => Util.el("li", {},
          Util.el("strong", { text: Util.data(s.data) }), ` · ${s.descricao}`, s.fornecedor_nome ? ` · ${s.fornecedor_nome}` : "", s.valor ? ` · ${Util.moeda(s.valor)}` : ""
        ))) : Util.el("p", { class: "dica", text: "Nenhum serviço vinculado. Registre em Fornecedores → Serviços realizados." }),
        UI.anexos({ ctx, entidade: "equipamento", id: e.id, podeEditar: ctx.podeEscrever, aoMudar: carregar })
      ],
      acoes: [
        ...(ctx.podeEscrever ? [{ texto: "Excluir", classe: "botao-sec perigo-texto", aoClicar: (ev, f) => { f(); excluir(e); } }, { texto: "Editar", aoClicar: (ev, f) => { f(); editar(e); } }] : []),
        { texto: "Fechar", primaria: true, aoClicar: (ev, f) => f() }
      ]
    });
  }

  async function importar() {
    const { ctx, categoria } = estado;
    const ok = await UI.confirmar(
      `Importar ${rot(CATEGORIAS, categoria).toLowerCase()} do inventário do GLPI para ${ctx.unidade.nome}? Itens novos são criados; os existentes têm nome, série, fabricante e modelo atualizados. Setor, responsável, status e demais dados do portal são mantidos.`,
      { titulo: "Importar do GLPI", textoOk: "Importar" }
    );
    if (!ok) return;
    Util.toast("Importando do GLPI…");
    try {
      const r = await api.post(ctx.rotaUnidade("equipamentos/importar-glpi"), { categoria });
      Util.toast(`GLPI: ${r.total} encontrados · ${r.novos} novos · ${r.atualizados} atualizados${r.ignorados ? ` · ${r.ignorados} de outra unidade` : ""}`);
      carregar();
    } catch (e) { Util.toast(e.message, "erro"); }
  }

  // ---------- colunas da tabela por categoria ----------
  const dataCelula = (v) => (v ? UI.seloData(v) : "—");
  const COLUNAS = {
    computador: [
      ["Setor", (e) => e.setor || "—"],
      ["Usuário", (e) => e.dados.usuario_principal || e.responsavel || "—"],
      ["Sistema", (e) => e.dados.sistema_operacional || "—"],
      ["IP", (e) => (e.ip ? Util.el("span", { class: "mono", text: e.ip }) : "—")]
    ],
    medico: [
      ["Setor", (e) => e.setor || "—"],
      ["Risco", (e) => [e.dados.classe_risco ? UI.selo("Classe " + e.dados.classe_risco) : null, e.dados.criticidade === "alta" ? UI.selo("Crítico", "vermelho") : null]],
      ["Preventiva", (e) => dataCelula(e.dados.proxima_preventiva)],
      ["Calibração", (e) => dataCelula(e.dados.proxima_calibracao)],
      ["Controle de qualidade", (e) => dataCelula(e.dados.proximo_controle_qualidade)]
    ],
    nobreak: [
      ["Setor", (e) => e.setor || "—"],
      ["Potência", (e) => [e.dados.potencia_va ? `${e.dados.potencia_va} VA` : "—", e.dados.autonomia_min ? Util.el("small", { class: "sub-celula", text: `${e.dados.autonomia_min} min de autonomia` }) : null]],
      ["Protege", (e) => e.dados.equipamentos_protegidos || "—"],
      ["Troca de baterias", (e) => dataCelula(e.dados.proxima_troca_baterias)]
    ],
    impressora: [
      ["Setor", (e) => e.setor || "—"],
      ["IP", (e) => (e.ip ? Util.el("span", { class: "mono", text: e.ip }) : "—")],
      ["Tipo", (e) => [rot([["laser", "Laser"], ["jato", "Jato"], ["termica", "Térmica"], ["matricial", "Matricial"], ["outro", "Outro"]], e.dados.tecnologia || "laser"),
        e.dados.multifuncional ? UI.selo("Multi") : null, e.dados.colorida ? UI.selo("Cor") : null, e.dados.locada ? UI.selo("Locada", "azul") : null]],
      ["Suprimento", (e) => e.dados.suprimento || "—"]
    ]
  };

  function desenhar(r) {
    const { corpo, ctx, categoria, cabecalho } = estado;
    cabecalho.replaceChildren(
      UI.subabas(CATEGORIAS.map(([k, n]) => [`#/equipamentos/${k}`, n, r.contagem[k]]), `#/equipamentos/${categoria}`),
      Util.el("div", { class: "secao-topo" },
        Util.el("h2", { text: rot(CATEGORIAS, categoria) }),
        Util.el("div", { class: "acoes-linha" },
          ctx.podeEscrever && r.importavel[categoria] ? Util.el("button", { type: "button", class: "botao-sec", onclick: importar }, Util.svg("importar"), "Importar do GLPI") : null,
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), rot(CATEGORIAS.map((c) => [c[0], c[2]]), categoria)) : null
        )
      )
    );
    corpo.replaceChildren();
    if (!r.itens.length) {
      const dica = r.importavel[categoria] ? "Cadastre manualmente ou importe do inventário do GLPI (GLPI Agent)." : "Cadastre manualmente. A importação do GLPI para esta categoria pode ser configurada no .env do servidor.";
      corpo.append(UI.vazio("equipamento", `Nenhum item em ${rot(CATEGORIAS, categoria).toLowerCase()}`, dica));
      return;
    }
    const cols = COLUNAS[categoria];
    corpo.append(Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela clicavel" },
      Util.el("thead", {}, Util.el("tr", {}, ["Equipamento", ...cols.map((c) => c[0]), "Status", ""].map((h) => Util.el("th", { text: h })))),
      Util.el("tbody", {}, r.itens.map((e) => {
        const tr = Util.el("tr", { class: e.status === "baixado" ? "inativo" : "", onclick: (ev) => { if (!ev.target.closest("button,a")) detalhes(e); } },
          Util.el("td", {},
            Util.el("strong", { text: e.nome }),
            Util.el("small", { class: "sub-celula" },
              [e.fabricante, e.modelo].filter(Boolean).join(" ") || (categoria === "medico" ? e.dados.tipo_equipamento : "") || "",
              e.patrimonio ? ` · Pat. ${e.patrimonio}` : ""),
            e.origem === "glpi" ? UI.selo("GLPI", "azul") : null,
            e.qtd_anexos ? UI.selo(`${e.qtd_anexos} anexo(s)`) : null
          ),
          cols.map(([, fn]) => Util.el("td", {}, fn(e))),
          Util.el("td", {}, UI.selo(rot(STATUS, e.status), COR_STATUS[e.status])),
          Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
            UI.botaoIcone("olho", "Detalhes", () => detalhes(e)),
            ctx.podeEscrever ? UI.botaoIcone("editar", "Editar", () => editar(e)) : null
          ))
        );
        tr.dataset.busca = Util.normalizar([e.nome, e.patrimonio, e.numero_serie, e.fabricante, e.modelo, e.setor, e.responsavel, e.ip, Object.values(e.dados).join(" ")].join(" "));
        return tr;
      }))
    )));
    filtrar(ctx.termoBusca);
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    if (!estado.corpo) return;
    estado.corpo.querySelectorAll("tbody tr").forEach((tr) => tr.classList.toggle("oculto", !!t && !tr.dataset.busca.includes(t)));
  }

  async function carregar() {
    try {
      desenhar(await api.get(estado.ctx.rotaUnidade(`equipamentos?categoria=${estado.categoria}`)));
    } catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.equipamentos = {
    render(alvo, ctx, params) {
      const categoria = CATEGORIAS.some((c) => c[0] === params[0]) ? params[0] : "computador";
      estado = { ctx, categoria, cabecalho: Util.el("div", {}), corpo: Util.el("div", {}, UI.carregando()) };
      alvo.append(estado.cabecalho, estado.corpo);
      carregar();
    },
    filtrar
  };
})();
