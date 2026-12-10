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

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    estado.corpo.querySelectorAll("tbody tr").forEach((tr) => tr.classList.toggle("oculto", !!t && !tr.dataset.busca.includes(t)));
  }

  window.Smart.views.chamados = {
    render(alvo, ctx) {
      estado = { ctx, corpo: Util.el("div", {}), acoes: Util.el("div", { class: "acoes-linha" }) };
      alvo.append(Util.el("div", { class: "secao-topo" }, Util.el("h2", { text: "Chamados em aberto (GLPI)" }), estado.acoes), estado.corpo);
      carregar(false);
    },
    filtrar
  };
})();
