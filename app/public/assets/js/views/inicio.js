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
    ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Mostrar em todas as unidades" }] : [])
  ];

  function editar(item) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: item ? "Editar link" : "Novo link",
      campos: CAMPOS(ctx),
      valores: item || { categoria: "Geral", ordem: 0 },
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
        Util.el("span", { class: "link-ico", text: Util.iniciais(item.nome) }),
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

  window.Smart.views.inicio = {
    render(alvo, ctx) {
      estado = { itens: [], ctx, corpo: Util.el("div", {}, UI.carregando()) };
      alvo.append(
        Util.el("div", { class: "secao-topo" },
          Util.el("h2", { text: "Sistemas e links" }),
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Novo link") : null
        ),
        estado.corpo
      );
      carregar();
    },
    filtrar
  };
})();
