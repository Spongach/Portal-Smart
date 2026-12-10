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
      { nome: "dados.contador_paginas", rotulo: "Contador de páginas", tipo: "number", min: 0, dica: "Preenchido sozinho pela leitura SNMP" },
      { nome: "dados.snmp_comunidade", rotulo: "Comunidade SNMP", max: 60, placeholder: "public" }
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
    try {
      await api.del(estado.ctx.rotaUnidade(`equipamentos/${item.id}`)); Util.toast("Equipamento excluído.");
      if (estado.idDetalhe) location.hash = `#/equipamentos/${item.categoria}`; else carregar();
    }
    catch (e) { Util.toast(e.message, "erro"); }
  }

  // ======================= ficha completa do equipamento (tela própria) =======================
  const abrir = (e) => { location.hash = `#/equipamentos/${e.categoria}/${e.id}`; };
  const mb = (v) => (v == null ? "—" : v >= 1024 * 1024 ? `${(v / 1048576).toFixed(1)} TB` : v >= 1024 ? `${Math.round(v / 1024)} GB` : `${v} MB`);

  function campoInfo(rotulo, valor) {
    if (valor === null || valor === undefined || valor === "" || (Array.isArray(valor) && !valor.filter(Boolean).length)) return null;
    return Util.el("div", { class: "info-item" }, Util.el("span", { text: rotulo }), valor instanceof Node || Array.isArray(valor) ? Util.el("div", {}, valor) : Util.el("strong", { text: String(valor) }));
  }

  function blocoFicha(titulo, icone, ...conteudo) {
    const itens = conteudo.flat().filter(Boolean);
    if (!itens.length) return null;
    return Util.el("section", { class: "ficha-bloco" }, Util.el("h3", {}, Util.svg(icone), titulo), ...itens);
  }

  /** Hardware, sistema, rede, compra e softwares vindos do GLPI. */
  function blocoGlpi(r, e) {
    const { ctx } = estado;
    const caixa = Util.el("div", { class: "ficha-glpi" });
    const desenharDetalhe = (res) => {
      caixa.replaceChildren();
      if (!res.disponivel) { caixa.append(Util.el("p", { class: "dica", text: res.motivo })); return; }
      const d = res.detalhe;
      const g = d.geral || {};
      const discos = d.discos.map((k) => {
        const usado = k.total_mb ? Math.round(((k.total_mb - (k.livre_mb || 0)) / k.total_mb) * 100) : null;
        return Util.el("div", { class: "disco" },
          Util.el("div", { class: "disco-topo" }, Util.el("strong", { text: k.ponto || k.nome }), Util.el("span", { text: `${mb(k.livre_mb)} livres de ${mb(k.total_mb)}` })),
          (() => { const pct = UI.barraPct(usado); pct.classList.add("invertido"); return pct; })());
      });
      const softBusca = Util.el("input", { type: "search", class: "filtro-select", placeholder: "Filtrar softwares…" });
      const softLista = Util.el("ul", { class: "lista-soft" }, d.softwares.map((sw) => Util.el("li", { dataset: { b: Util.normalizar(sw.nome) } }, Util.el("span", { text: sw.nome }), Util.el("small", { text: sw.versao }))));
      softBusca.addEventListener("input", () => { const t = Util.normalizar(softBusca.value); softLista.querySelectorAll("li").forEach((li) => li.classList.toggle("oculto", !!t && !li.dataset.b.includes(t))); });
      caixa.append(
        Util.el("p", { class: "dica" }, `Inventariado pelo GLPI Agent${g.ultimo_inventario ? " em " + Util.dataHora(g.ultimo_inventario) : ""} · leitura no portal ${Util.tempoRelativo(res.em)}`, res.aviso ? ` · ${res.aviso}` : ""),
        Util.el("div", { class: "ficha-grade" },
          blocoFicha("Sistema", "monitor",
            Util.el("div", { class: "info-grade" },
              campoInfo("Sistema operacional", d.sistema ? [d.sistema.nome, d.sistema.versao].filter(Boolean).join(" ") : null),
              campoInfo("Edição", d.sistema?.edicao), campoInfo("Arquitetura", d.sistema?.arquitetura),
              campoInfo("Usuário logado", g.usuario_logado), campoInfo("Último boot", g.ultimo_boot ? Util.dataHora(g.ultimo_boot) : null),
              campoInfo("UUID", g.uuid))),
          blocoFicha("Processador e memória", "equipamento",
            Util.el("div", { class: "info-grade" },
              ...d.processadores.map((c) => campoInfo("Processador", [c.nome, [c.nucleos ? `${c.nucleos} núcleos` : "", c.threads ? `${c.threads} threads` : "", c.frequencia_mhz ? `${(c.frequencia_mhz / 1000).toFixed(1)} GHz` : ""].filter(Boolean).join(" · ")].filter(Boolean).join(" — "))),
              campoInfo("Memória total", d.memoria.total_mb ? mb(d.memoria.total_mb) : null),
              campoInfo("Módulos", d.memoria.modulos.length ? d.memoria.modulos.map((m) => `${mb(m.tamanho_mb)} ${m.nome}`).join(" + ") : null),
              ...d.video.map((v) => campoInfo("Vídeo", v)))),
          blocoFicha("Armazenamento", "servidor",
            d.armazenamento.length ? Util.el("div", { class: "info-grade" }, d.armazenamento.map((a) => campoInfo("Disco físico", `${a.nome} · ${mb(a.capacidade_mb)}`))) : null,
            discos),
          blocoFicha("Rede", "globo",
            d.rede.length ? Util.el("ul", { class: "lista-simples" }, d.rede.map((p) => Util.el("li", {}, Util.el("strong", { text: p.nome || "Interface" }),
              p.mac ? Util.el("span", { class: "mono", text: `  ${p.mac}` }) : null, p.ips.length ? Util.el("small", { class: "sub-celula mono", text: p.ips.join(", ") }) : null))) : null),
          blocoFicha("Compra e garantia (GLPI)", "dinheiro",
            d.compra ? Util.el("div", { class: "info-grade" },
              campoInfo("Data de compra", d.compra.data ? Util.data(d.compra.data) : null),
              campoInfo("Garantia até", d.compra.garantia_ate ? UI.seloData(d.compra.garantia_ate) : null),
              campoInfo("Valor", d.compra.valor ? Util.moeda(d.compra.valor) : null),
              campoInfo("Fornecedor", d.compra.fornecedor), campoInfo("Nota fiscal", d.compra.nota_fiscal)) : null)
        ),
        d.softwares.length ? Util.el("details", { class: "ficha-bloco softwares" },
          Util.el("summary", {}, Util.svg("arquivo"), `Softwares instalados (${d.softwares.length})`),
          softBusca, softLista) : null
      );
    };
    const carregarGlpi = async (atualizar) => {
      caixa.replaceChildren(UI.carregando());
      try { desenharDetalhe(await api.get(ctx.rotaUnidade(`equipamentos/${e.id}/glpi-detalhe${atualizar ? "?atualizar=1" : ""}`))); }
      catch (ex) { caixa.replaceChildren(UI.erro(ex.message, () => carregarGlpi(true))); }
    };
    // primeira abertura: se ainda não há leitura guardada, busca no GLPI
    api.get(ctx.rotaUnidade(`equipamentos/${e.id}/glpi-detalhe`)).then((res) => {
      if (res.disponivel || !ctx.podeEscrever || /não configurada|não veio/.test(res.motivo || "")) desenharDetalhe(res);
      else carregarGlpi(true);
    }).catch((ex) => caixa.replaceChildren(UI.erro(ex.message)));
    estado.atualizarGlpi = () => carregarGlpi(true);
    return caixa;
  }

  function barrasSuprimentos(sup) {
    if (!sup?.length) return null;
    return Util.el("div", { class: "suprimentos" }, sup.map((s) => {
      const b = Util.el("span", { class: `sup-barra ${s.situacao}` });
      b.style.width = (s.percentual ?? (s.situacao === "ok" ? 100 : 0)) + "%";
      return Util.el("div", { class: "sup-linha", title: s.descricao },
        Util.el("span", { class: "sup-nome", text: s.descricao }),
        Util.el("span", { class: "sup-trilho" }, b),
        Util.el("span", { class: "sup-valor", text: s.percentual != null ? `${s.percentual}%` : s.situacao === "residuo" ? "—" : "ok" }));
    }));
  }

  function blocoImpressao(imp, e) {
    const { ctx } = estado;
    const sit = imp?.situacao;
    const max = Math.max(...(imp?.meses || []).map((m) => m.paginas), 1);
    return blocoFicha("Toner e contador (SNMP)", "importar",
      !e.ip ? Util.el("p", { class: "dica", text: "Cadastre o IP da impressora para ler toner e contador automaticamente." }) : null,
      sit?.erro && (!sit.lidoEm || sit.tentativaEm > sit.lidoEm) ? Util.el("p", { class: "faixa-aviso", text: `Última tentativa ${Util.tempoRelativo(sit.tentativaEm)}: ${sit.erro}` }) : null,
      sit?.lidoEm ? Util.el("div", { class: "info-grade" },
        campoInfo("Contador total", sit.contador != null ? sit.contador.toLocaleString("pt-BR") + " páginas" : null),
        campoInfo("Últimos 30 dias", sit.paginas30d != null ? sit.paginas30d.toLocaleString("pt-BR") + " páginas" : "aguardando mais leituras"),
        campoInfo("Lido", Util.tempoRelativo(sit.lidoEm))) : null,
      barrasSuprimentos(sit?.suprimentos),
      imp?.meses?.length ? Util.el("div", {}, Util.el("h4", { class: "sub-card", text: "Páginas por mês" }),
        Util.el("ul", { class: "barras-h" }, imp.meses.map((m) => {
          const b = Util.el("span", { class: "barra-h" }); b.style.width = Math.max(2, Math.round((m.paginas / max) * 100)) + "%";
          return Util.el("li", {}, Util.el("span", { class: "barra-h-rotulo", text: `${m.mes.slice(5)}/${m.mes.slice(0, 4)}` }), Util.el("span", { class: "barra-h-trilho" }, b), Util.el("span", { class: "barra-h-valor", text: m.paginas.toLocaleString("pt-BR") }));
        }))) : null,
      ctx.podeEscrever && e.ip ? Util.el("button", { type: "button", class: "botao-sec compacto", onclick: async () => {
        Util.toast("Lendo a impressora…");
        try { const r = await api.post(ctx.rotaUnidade(`equipamentos/${e.id}/ler-snmp`)); Util.toast(r.ok ? "Leitura concluída." : r.erro, r.ok ? null : "erro"); renderDetalhe(); }
        catch (ex) { Util.toast(ex.message, "erro"); }
      } }, Util.svg("atualizar"), "Ler agora") : null,
      Util.el("p", { class: "dica", text: "Leitura automática a cada 30 min pela Printer-MIB (SNMP). Comunidade padrão \"public\"; dá pra trocar no cadastro." })
    );
  }

  async function renderDetalhe() {
    const { ctx, corpo, cabecalho, idDetalhe } = estado;
    let e;
    try { e = await api.get(ctx.rotaUnidade(`equipamentos/${idDetalhe}`)); }
    catch (ex) { if (ex.status === 404) { location.hash = `#/equipamentos/${estado.categoria}`; return; } corpo.replaceChildren(UI.erro(ex.message)); return; }
    const glpiLink = Util.urlSegura(e.glpi_link);
    cabecalho.replaceChildren(
      Util.el("a", { href: `#/equipamentos/${e.categoria}`, class: "voltar" }, Util.svg("voltar"), rot(CATEGORIAS, e.categoria)),
      Util.el("div", { class: "projeto-cabecalho" },
        Util.el("div", {},
          Util.el("h2", { text: e.nome }),
          Util.el("div", { class: "meta-linha" },
            UI.selo(rot(STATUS, e.status), COR_STATUS[e.status]),
            e.origem === "glpi" ? UI.selo("Inventário GLPI", "azul") : UI.selo("Cadastro manual"),
            [e.fabricante, e.modelo].filter(Boolean).length ? UI.selo([e.fabricante, e.modelo].filter(Boolean).join(" ")) : null,
            e.patrimonio ? UI.selo("Pat. " + e.patrimonio) : null)),
        Util.el("div", { class: "acoes-linha" },
          glpiLink ? Util.el("a", { class: "botao-sec", href: glpiLink, target: "_blank", rel: "noopener noreferrer" }, Util.svg("externo"), "Abrir no GLPI") : null,
          ctx.podeEscrever && e.glpi_itemtype === "Computer" ? Util.el("button", { type: "button", class: "botao-sec", onclick: () => estado.atualizarGlpi && estado.atualizarGlpi() }, Util.svg("atualizar"), "Atualizar do GLPI") : null,
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", onclick: () => editar(e) }, Util.svg("editar"), "Editar") : null,
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec perigo-texto", onclick: () => excluir(e) }, "Excluir") : null))
    );
    const especificos = CAMPOS_CAT[e.categoria].map((c) => {
      const k = c.nome.split(".")[1];
      let v = e.dados[k];
      if (c.tipo === "date") v = v ? UI.seloData(v, "", 30) : null;
      else if (c.opcoes && v !== undefined && v !== null && v !== "") v = rot(c.opcoes, String(v));
      else if (k === "contador_paginas" && v) v = Number(v).toLocaleString("pt-BR");
      return campoInfo(c.rotulo, v);
    });
    corpo.replaceChildren(...[
      Util.el("div", { class: "ficha-grade" },
        blocoFicha("Cadastro", "arquivo", Util.el("div", { class: "info-grade" },
          campoInfo("Nº de série", e.numero_serie), campoInfo("Setor", e.setor), campoInfo("Responsável", e.responsavel),
          campoInfo("IP", e.ip ? Util.el("span", { class: "mono", text: e.ip }) : null),
          campoInfo("Aquisição", e.data_aquisicao ? Util.data(e.data_aquisicao) : null), campoInfo("Garantia", e.garantia_ate ? UI.seloData(e.garantia_ate, "até ") : null),
          campoInfo("Fornecedor / assistência", e.fornecedor_nome)),
          e.observacao ? Util.el("p", { class: "obs", text: e.observacao }) : null),
        blocoFicha({ computador: "Dados do computador", medico: "Dados do equipamento médico", nobreak: "Dados do nobreak", impressora: "Dados da impressora" }[e.categoria], "equipamento", Util.el("div", { class: "info-grade" }, especificos.filter(Boolean).length ? especificos : Util.el("p", { class: "dica", text: "Sem dados específicos cadastrados." })))
      ),
      e.categoria === "impressora" ? blocoImpressao(e.impressao, e) : null,
      e.glpi_itemtype === "Computer" ? Util.el("section", {}, Util.el("h3", { class: "titulo-ficha", text: "Hardware, sistema e softwares (GLPI)" }), blocoGlpi(null, e)) : null,
      blocoFicha(`Serviços realizados (${e.servicos.length})`, "chamado",
        e.servicos.length ? Util.el("ul", { class: "lista-simples" }, e.servicos.map((s) => Util.el("li", {},
          Util.el("strong", { text: Util.data(s.data) }), ` · ${s.descricao}`, s.fornecedor_nome ? ` · ${s.fornecedor_nome}` : "", s.valor ? ` · ${Util.moeda(s.valor)}` : ""
        ))) : Util.el("p", { class: "dica", text: "Nenhum serviço vinculado. Registre em Fornecedores → Serviços realizados." })),
      UI.anexos({ ctx, entidade: "equipamento", id: e.id, podeEditar: ctx.podeEscrever })
    ].filter(Boolean));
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
      ["Toner", (e) => { const sit = estado.impressoras?.[e.id]; return sit?.suprimentos?.length ? barrasSuprimentos(sit.suprimentos.filter((x) => x.situacao !== "residuo").slice(0, 4)) : (sit?.erro ? UI.selo("sem leitura", "amarelo") : e.dados.suprimento || "—"); }],
      ["Páginas", (e) => { const sit = estado.impressoras?.[e.id]; return sit?.contador != null ? [sit.contador.toLocaleString("pt-BR"), sit.paginas30d != null ? Util.el("small", { class: "sub-celula", text: `${sit.paginas30d.toLocaleString("pt-BR")} em 30 dias` }) : null] : "—"; }]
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
        const tr = Util.el("tr", { class: e.status === "baixado" ? "inativo" : "", onclick: (ev) => { if (!ev.target.closest("button,a")) abrir(e); } },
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
            UI.botaoIcone("olho", "Abrir ficha", () => abrir(e)),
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
      if (estado.idDetalhe) { renderDetalhe(); return; }
      if (estado.categoria === "impressora") {
        try { estado.impressoras = Object.fromEntries((await api.get(estado.ctx.rotaUnidade("impressoras/situacao"))).map((i) => [i.id, i])); } catch (e) { estado.impressoras = {}; }
      }
      desenhar(await api.get(estado.ctx.rotaUnidade(`equipamentos?categoria=${estado.categoria}`)));
    } catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.equipamentos = {
    render(alvo, ctx, params) {
      const categoria = CATEGORIAS.some((c) => c[0] === params[0]) ? params[0] : "computador";
      estado = { ctx, categoria, idDetalhe: params[1] ? Number(params[1]) : null, cabecalho: Util.el("div", {}), corpo: Util.el("div", {}, UI.carregando()) };
      alvo.append(estado.cabecalho, estado.corpo);
      carregar();
    },
    filtrar
  };
})();
