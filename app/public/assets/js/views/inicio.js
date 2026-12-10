/* Início: sistemas e links da unidade, agrupados por categoria. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  let estado = { itens: [], ctx: null, corpo: null };

  const CAMPOS = (ctx) => [
    { nome: "nome", rotulo: "Nome", obrig: true, max: 80, placeholder: "Ex.: GLPI" },
    { nome: "categoria", rotulo: "Categoria", max: 40, placeholder: "Ex.: Suporte, PACS, Câmeras" },
    { nome: "url", rotulo: "Endereço (URL)", tipo: "url", obrig: true, largura: "inteira", placeholder: "https://…" },
    { nome: "descricao", rotulo: "Descrição", max: 200, largura: "inteira" },
    { nome: "ordem", rotulo: "Ordem", tipo: "number", min: 0, dica: "Menor aparece primeiro" },
    { nome: "monitorar", tipo: "checkbox", textoCheck: "Monitorar se o sistema está no ar (HTTP, a cada minuto)" },
    ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Mostrar em todas as unidades" }] : [])
  ];

  function editar(item) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: item ? "Editar link" : "Novo link",
      campos: CAMPOS(ctx),
      valores: item ? { ...item, monitorar: !!item.monitor } : { categoria: "Geral", ordem: 0 },
      salvar: async (d) => {
        if (item) await api.put(ctx.rotaUnidade(`links/${item.id}`), d);
        else await api.post(ctx.rotaUnidade("links"), d);
        Util.toast(item ? "Link atualizado." : "Link cadastrado.");
        await carregar();
      }
    });
  }

  async function excluir(item) {
    if (!(await UI.confirmar(`Excluir o link "${item.nome}"?`, { textoOk: "Excluir", perigo: true }))) return;
    try {
      await api.del(estado.ctx.rotaUnidade(`links/${item.id}`));
      Util.toast("Link excluído.");
      await carregar();
    } catch (e) { Util.toast(e.message, "erro"); }
  }

  function podeAlterar(item) {
    return estado.ctx.podeEscrever && (!item.global || estado.ctx.ehAdmin);
  }

  function cartao(item) {
    const url = Util.urlSegura(item.url);
    const card = Util.el("div", { class: "link-card" },
      Util.el("a", { class: "link-area", href: url || "#", target: "_blank", rel: "noopener noreferrer" },
        Util.el("span", { class: "link-ico", text: Util.iniciais(item.nome) }, item.monitor ? UI.statusMonitor(item.monitor, true) : null),
        Util.el("span", { class: "link-texto" },
          Util.el("strong", { text: item.nome }),
          Util.el("span", { text: item.descricao || Util.host(item.url) })
        ),
        Util.svg("externo", "link-seta")
      ),
      item.global ? Util.el("span", { class: "selo-canto", title: "Aparece em todas as unidades", text: "Todas" }) : null,
      podeAlterar(item) ? Util.el("div", { class: "card-acoes" },
        UI.botaoIcone("editar", "Editar", () => editar(item)),
        UI.botaoIcone("lixo", "Excluir", () => excluir(item), "perigo")
      ) : null
    );
    card.dataset.busca = Util.normalizar(`${item.nome} ${item.categoria} ${item.descricao} ${item.url}`);
    return card;
  }

  function desenhar() {
    const { itens, corpo, ctx } = estado;
    corpo.replaceChildren();
    if (!itens.length) {
      corpo.append(UI.vazio("link", `Nenhum link cadastrado em ${ctx.unidade.nome}`,
        "Cadastre os sistemas usados nesta unidade (GLPI, PACS, RIS, câmeras, impressoras…) e pare de depender dos favoritos do navegador.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar o primeiro link", onclick: () => editar(null) }) : null));
      return;
    }
    const grupos = new Map();
    itens.forEach((i) => { const c = i.categoria || "Geral"; if (!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(i); });
    [...grupos.entries()].forEach(([cat, lista]) => {
      corpo.append(Util.el("section", { class: "grupo-links", dataset: { grupo: "1" } },
        Util.el("h3", { class: "titulo-grupo" }, cat, Util.el("span", { text: String(lista.length) })),
        Util.el("div", { class: "grade-links" }, lista.map(cartao))
      ));
    });
    filtrar(ctx.termoBusca);
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    estado.corpo.querySelectorAll(".link-card").forEach((c) => c.classList.toggle("oculto", !!t && !c.dataset.busca.includes(t)));
    estado.corpo.querySelectorAll("[data-grupo]").forEach((g) => g.classList.toggle("oculto", !g.querySelector(".link-card:not(.oculto)")));
  }

  async function carregar() {
    try {
      estado.itens = await api.get(estado.ctx.rotaUnidade("links"));
      desenhar();
    } catch (e) {
      estado.corpo.replaceChildren(UI.erro(e.message, carregar));
    }
  }


  // ======================= Painel (números + alertas) =======================
  const NOMES_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  function tile(icone, rotulo, valor, sub, href, alerta) {
    return Util.el(href ? "a" : "div", { class: "tile" + (alerta ? " alerta" : ""), href: href || null },
      Util.el("span", { class: "tile-rotulo" }, Util.svg(icone), rotulo),
      Util.el("strong", { class: "tile-valor", text: valor }),
      sub ? Util.el("span", { class: "tile-sub", text: sub }) : null
    );
  }

  /** Barras simples (uma série): gasto com serviços por mês. Hover mostra o valor. */
  function graficoGastos(dados) {
    const hoje = new Date();
    const meses = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      meses.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    const mapa = Object.fromEntries(dados.map((d) => [d.mes, d.total]));
    const valores = meses.map((m) => mapa[m] || 0);
    const max = Math.max(...valores, 1);
    const tabela = Util.el("table", { class: "oculto-visual" },
      Util.el("caption", { text: "Gasto com serviços por mês" }),
      meses.map((m, i) => Util.el("tr", {}, Util.el("th", { text: m }), Util.el("td", { text: Util.moeda(valores[i]) }))));
    return Util.el("div", { class: "grafico-card" },
      Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Gasto com serviços por mês" }), Util.el("span", { text: "últimos 6 meses · R$" })),
      Util.el("div", { class: "barras", role: "img", "aria-label": "Gasto com serviços nos últimos 6 meses" },
        meses.map((m, i) => {
          const barra = Util.el("span", { class: "barra" + (valores[i] ? "" : " zero") });
          barra.style.height = Math.max(2, Math.round((valores[i] / max) * 100)) + "%";
          return Util.el("div", { class: "barra-col", tabindex: "0", "data-dica": `${NOMES_MES[+m.slice(5) - 1]}/${m.slice(2, 4)}: ${Util.moeda(valores[i])}` },
            Util.el("div", { class: "barra-trilho" }, barra),
            Util.el("span", { class: "barra-rotulo", text: NOMES_MES[+m.slice(5) - 1] }));
        })),
      tabela
    );
  }

  async function carregarPainel(alvo, ctx) {
    alvo.replaceChildren(UI.carregando());
    let p;
    try { p = await api.get(ctx.rotaUnidade("painel")); }
    catch (e) { alvo.replaceChildren(); return; }
    const n = p.numeros;
    const eq = n.equipamentos;
    const totalEq = Object.values(eq).reduce((a, b) => a + b, 0);
    const disp = p.disponibilidade;
    const conf = p.conformidade.geral;
    const tiles = [
      p.chamados && !p.chamados.erro
        ? tile("chamado", "Chamados abertos", String(p.chamados.abertos), p.chamados.altaPrioridade ? `${p.chamados.altaPrioridade} de prioridade alta` : "no GLPI", "#/chamados", p.chamados.altaPrioridade > 0)
        : null,
      tile("servidor", "Disponibilidade", disp.total ? `${disp.online}/${disp.total}` : "—",
        disp.total ? (disp.offline ? `${disp.offline} fora do ar` : "tudo no ar") : "nada monitorado ainda", "#/servidores", disp.offline > 0),
      tile("equipamento", "Equipamentos", String(totalEq), n.emManutencao ? `${n.emManutencao} em manutenção` : `${eq.computador} PCs · ${eq.medico} médicos`, "#/equipamentos", n.emManutencao > 0),
      tile("dinheiro", "Serviços no mês", Util.moeda(n.gastoMes), `${n.servicosMes} serviço(s)`, "#/fornecedores/servicos"),
      tile("dinheiro", "A pagar", Util.moeda(n.pagamentosPendentes), `${n.qtdPagamentosPendentes} pendente(s)`, "#/fornecedores/servicos", n.qtdPagamentosPendentes > 0),
      tile("kanban", "Projetos ativos", String(n.projetosAtivos), n.projetosAtrasados ? `${n.projetosAtrasados} com prazo vencido` : "em dia", "#/projetos", n.projetosAtrasados > 0),
      tile("escudo", "Conformidade", conf.percentual == null ? "—" : `${conf.percentual}%`, `${conf.atendidos}/${conf.total} requisitos LGPD/Padi`, "#/documentacao/conformidade", conf.percentual != null && conf.percentual < 60)
    ];

    const COR = { vencido: "vermelho", proximo: "amarelo" };
    const listaAlertas = p.alertas.length
      ? Util.el("ul", { class: "lista-alertas" }, p.alertas.map((a) => Util.el("li", { class: a.nivel },
          Util.el("a", { href: a.rota },
            Util.el("span", { class: "alerta-icone" }, Util.svg(a.nivel === "vencido" ? "alerta" : "calendario")),
            Util.el("span", { class: "alerta-texto" }, Util.el("strong", { text: a.grupo }), Util.el("span", { text: a.titulo })),
            a.grupo === "Fora do ar" ? UI.selo("agora", "vermelho")
              : a.grupo === "Suprimento baixo" ? UI.selo("trocar", COR[a.nivel])
              : UI.selo((a.nivel === "vencido" ? "venceu " : "vence ") + Util.data(a.data), COR[a.nivel])
          ))))
      : Util.el("div", { class: "sem-alertas" }, Util.svg("escudo"), "Nada vencendo nos próximos 30 dias.");

    const linha3 = Util.el("div", { class: "painel-linha tres" },
      cardChamados(ctx), cardFornecedores(p.gastoFornecedores), cardParque(ctx));
    alvo.replaceChildren(
      Util.el("div", { class: "tiles" }, tiles),
      Util.el("div", { class: "painel-linha" },
        Util.el("div", { class: "alertas-card" },
          Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Atenção" }),
            Util.el("span", { text: p.totalAlertas ? `${p.totalAlertas} item(ns) vencidos ou vencendo` : "" })),
          listaAlertas),
        graficoGastos(p.gastos6m)
      ),
      linha3
    );
  }

  /** Barras horizontais de uma série (valor ao lado, texto nas cores de texto). */
  function barrasH(itens, formatar, maxItens = 6) {
    const lista = itens.slice(0, maxItens);
    const max = Math.max(...lista.map((i) => i.valor), 1);
    return Util.el("ul", { class: "barras-h" }, lista.map((i) => {
      const b = Util.el("span", { class: "barra-h" });
      b.style.width = Math.max(2, Math.round((i.valor / max) * 100)) + "%";
      return Util.el("li", { title: `${i.rotulo}: ${formatar(i.valor)}` },
        Util.el("span", { class: "barra-h-rotulo", text: i.rotulo }),
        Util.el("span", { class: "barra-h-trilho" }, b),
        Util.el("span", { class: "barra-h-valor", text: formatar(i.valor) }, i.extra ? Util.el("small", { text: i.extra }) : null));
    }));
  }

  function cardChamados(ctx) {
    const card = Util.el("div", { class: "grafico-card" },
      Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Chamados por categoria" }), Util.el("span", { text: "últimos 90 dias" })),
      UI.carregando());
    api.get(ctx.rotaUnidade("chamados/indicadores?dias=90")).then((r) => {
      card.lastChild.remove();
      if (!r.configurado) { card.append(Util.el("p", { class: "dica", text: "Configure a integração com o GLPI para ver os indicadores." })); return; }
      if (!r.total) { card.append(Util.el("p", { class: "dica", text: "Nenhum chamado no período." })); return; }
      const horas = (h) => (h == null ? "—" : h < 24 ? `${h.toLocaleString("pt-BR")} h` : `${(h / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${Math.round((h / 24) * 10) / 10 === 1 ? "dia" : "dias"}`);
      card.append(
        Util.el("div", { class: "mini-numeros" },
          Util.el("div", {}, Util.el("strong", { text: String(r.total) }), Util.el("span", { text: "abertos no período" })),
          Util.el("div", {}, Util.el("strong", { text: horas(r.tempoMedioHoras) }), Util.el("span", { text: "tempo médio de solução" }))),
        barrasH(r.porCategoria.map((c) => ({ rotulo: c.categoria, valor: c.total, extra: c.tempoMedioHoras != null ? ` · ${horas(c.tempoMedioHoras)}` : "" })), (v) => String(v)),
        Util.el("a", { class: "link-card-rodape", href: "#/chamados", text: "Ver indicadores completos →" })
      );
    }).catch(() => { card.lastChild.replaceWith(Util.el("p", { class: "dica", text: "GLPI indisponível agora." })); });
    return card;
  }

  function cardFornecedores(g) {
    const total = g.itens.reduce((t, i) => t + i.total, 0);
    return Util.el("div", { class: "grafico-card" },
      Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: `Gasto por fornecedor em ${g.ano}` }), Util.el("span", { text: Util.moeda(total) })),
      g.itens.length ? barrasH(g.itens.map((i) => ({ rotulo: i.fornecedor, valor: i.total })), (v) => Util.moeda(v)) : Util.el("p", { class: "dica", text: "Nenhum serviço com valor lançado no ano." }),
      Util.el("a", { class: "link-card-rodape", href: "#/fornecedores/servicos", text: "Ver serviços realizados →" })
    );
  }

  function cardParque(ctx) {
    const card = Util.el("div", { class: "grafico-card" },
      Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Parque de computadores" }), Util.el("span", { text: "" })),
      UI.carregando());
    api.get(ctx.rotaUnidade("equipamentos/resumo-parque")).then((r) => {
      card.lastChild.remove();
      card.querySelector(".grafico-titulo span").textContent = `${r.total} ativo(s)`;
      if (!r.total) { card.append(Util.el("p", { class: "dica", text: "Nenhum computador cadastrado. Importe do GLPI em Equipamentos." })); return; }
      card.append(
        Util.el("h4", { class: "sub-card", text: "Idade (pela data de compra)" }),
        barrasH(r.idade.filter((i) => i.n).map((i) => ({ rotulo: i.faixa, valor: i.n })), (v) => String(v)),
        Util.el("h4", { class: "sub-card", text: "Sistema operacional" }),
        barrasH(r.sistemas.map((i) => ({ rotulo: i.nome, valor: i.n })), (v) => String(v), 5),
        Util.el("a", { class: "link-card-rodape", href: "#/equipamentos/computador", text: "Ver computadores →" })
      );
    }).catch(() => card.lastChild.remove());
    return card;
  }

  window.Smart.views.inicio = {
    render(alvo, ctx) {
      estado = { itens: [], ctx, corpo: Util.el("div", {}, UI.carregando()) };
      const painel = Util.el("section", { class: "painel" });
      alvo.append(
        painel,
        Util.el("div", { class: "secao-topo" },
          Util.el("h2", { text: "Sistemas e links" }),
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Novo link") : null
        ),
        estado.corpo
      );
      carregar();
      carregarPainel(painel, ctx);
    },
    filtrar
  };
})();
