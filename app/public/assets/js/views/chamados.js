/* Chamados abertos no GLPI para a unidade. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  let estado = {};

  function linha(c) {
    const tr = Util.el("tr", {},
      Util.el("td", { class: "mono" }, Util.el("a", { href: Util.urlSegura(c.link) || "#", target: "_blank", rel: "noopener noreferrer", text: "#" + c.id })),
      Util.el("td", {}, Util.el("strong", { text: c.titulo }), c.categoria ? Util.el("small", { class: "sub-celula", text: c.categoria }) : null),
      Util.el("td", {}, UI.selo(c.status, "glpi-status-" + (c.statusCodigo || 0))),
      Util.el("td", {}, c.prioridade ? UI.selo(c.prioridade, "glpi-prio-" + (c.prioridadeCodigo || 0)) : "—"),
      Util.el("td", { text: c.tecnico || "—" }),
      Util.el("td", { text: Util.dataHora(c.atualizacao) })
    );
    tr.dataset.busca = Util.normalizar(`${c.id} ${c.titulo} ${c.categoria} ${c.status} ${c.tecnico}`);
    return tr;
  }

  async function carregar(forcar) {
    const { ctx, corpo, acoes } = estado;
    corpo.replaceChildren(UI.carregando());
    try {
      const r = await api.get(ctx.rotaUnidade("chamados") + (forcar ? "?atualizar=1" : ""));
      acoes.replaceChildren();
      if (!r.configurado) {
        corpo.replaceChildren(UI.vazio("chamado", "Integração com o GLPI ainda não configurada",
          "Um administrador precisa preencher GLPI_URL, GLPI_APP_TOKEN e GLPI_USER_TOKEN no arquivo .env do servidor (veja o README)."));
        return;
      }
      acoes.append(
        Util.el("button", { type: "button", class: "botao-sec", onclick: () => carregar(true) }, Util.svg("atualizar"), "Atualizar"),
        Util.el("a", { class: "botao compacto", href: Util.urlSegura(r.urlNovo) || "#", target: "_blank", rel: "noopener noreferrer" }, Util.svg("mais"), "Abrir chamado no GLPI")
      );
      const info = Util.el("p", { class: "nota" },
        `${r.chamados.length} chamado(s) em aberto` + (r.filtradoPorEntidade ? "" : " — atenção: esta unidade ainda não tem entidade do GLPI vinculada, então aparecem todos os chamados visíveis ao token") +
        ` · atualizado ${Util.dataHora(r.atualizadoEm)}`);
      if (!r.chamados.length) {
        corpo.replaceChildren(info, UI.vazio("chamado", "Nenhum chamado em aberto", "Tudo em dia nesta unidade."));
        return;
      }
      corpo.replaceChildren(info, Util.el("div", { class: "tabela-caixa" },
        Util.el("table", { class: "tabela" },
          Util.el("thead", {}, Util.el("tr", {}, ["Nº", "Título", "Status", "Prioridade", "Técnico", "Atualizado"].map((h) => Util.el("th", { text: h })))),
          Util.el("tbody", {}, r.chamados.map(linha))
        )));
      filtrar(ctx.termoBusca);
    } catch (e) {
      corpo.replaceChildren(UI.erro(e.message, () => carregar(true)));
    }
  }

  // ---------- indicadores (por categoria + tempo médio de solução) ----------
  const horas = (h) => (h == null ? "—" : h < 24 ? `${h.toLocaleString("pt-BR")} h` : `${(h / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${Math.round((h / 24) * 10) / 10 === 1 ? "dia" : "dias"}`);

  async function carregarIndicadores(dias) {
    const { ctx, indicadores } = estado;
    estado.dias = dias;
    const seletor = Util.el("select", { class: "filtro-select", "aria-label": "Período" },
      [[30, "Últimos 30 dias"], [90, "Últimos 90 dias"], [180, "Últimos 6 meses"], [365, "Últimos 12 meses"]].map(([v, r]) => Util.el("option", { value: String(v), text: r, selected: v === dias })));
    seletor.addEventListener("change", () => carregarIndicadores(Number(seletor.value)));
    indicadores.replaceChildren(UI.carregando());
    try {
      const r = await api.get(ctx.rotaUnidade(`chamados/indicadores?dias=${dias}`));
      if (!r.configurado) { indicadores.replaceChildren(); return; }
      const max = Math.max(...r.porCategoria.map((c) => c.total), 1);
      indicadores.replaceChildren(Util.el("div", { class: "grafico-card indicadores-chamados" },
        Util.el("div", { class: "grafico-titulo" }, Util.el("strong", { text: "Indicadores" }), seletor),
        Util.el("div", { class: "resumo-numeros" },
          Util.el("div", {}, Util.el("span", { text: "Abertos no período" }), Util.el("strong", { text: String(r.total) })),
          Util.el("div", {}, Util.el("span", { text: "Ainda em aberto" }), Util.el("strong", { text: String(r.abertos) })),
          Util.el("div", {}, Util.el("span", { text: "Solucionados" }), Util.el("strong", { text: String(r.resolvidos) })),
          Util.el("div", {}, Util.el("span", { text: "Tempo médio de solução" }), Util.el("strong", { text: horas(r.tempoMedioHoras) }))),
        r.porCategoria.length ? Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela compacta" },
          Util.el("thead", {}, Util.el("tr", {}, ["Categoria", "Chamados", "", "Em aberto", "Tempo médio"].map((h) => Util.el("th", { text: h })))),
          Util.el("tbody", {}, r.porCategoria.map((c) => {
            const b = Util.el("span", { class: "barra-h" }); b.style.width = Math.max(2, Math.round((c.total / max) * 100)) + "%";
            return Util.el("tr", {},
              Util.el("td", { text: c.categoria }), Util.el("td", { class: "nowrap", text: String(c.total) }),
              Util.el("td", { class: "col-barra" }, Util.el("span", { class: "barra-h-trilho" }, b)),
              Util.el("td", { text: c.abertos ? String(c.abertos) : "—" }), Util.el("td", { class: "nowrap", text: horas(c.tempoMedioHoras) }));
          })))) : Util.el("p", { class: "dica", text: "Nenhum chamado no período." }),
        Util.el("p", { class: "dica", text: "Tempo corrido entre abertura e solução (não desconta fins de semana nem horário comercial)." })
      ));
    } catch (e) {
      indicadores.replaceChildren(Util.el("p", { class: "dica", text: "Indicadores indisponíveis: " + e.message }));
    }
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    estado.corpo.querySelectorAll("tbody tr").forEach((tr) => tr.classList.toggle("oculto", !!t && !tr.dataset.busca.includes(t)));
  }

  window.Smart.views.chamados = {
    render(alvo, ctx) {
      estado = { ctx, corpo: Util.el("div", {}), acoes: Util.el("div", { class: "acoes-linha" }), indicadores: Util.el("div", {}) };
      alvo.append(estado.indicadores, Util.el("div", { class: "secao-topo" }, Util.el("h2", { text: "Chamados em aberto (GLPI)" }), estado.acoes), estado.corpo);
      carregarIndicadores(90);
      carregar(false);
    },
    filtrar
  };
})();
