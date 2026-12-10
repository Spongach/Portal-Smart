/* Fornecedores e contatos de suporte. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const CAMPOS = (ctx) => [
    { nome: "nome", rotulo: "Empresa", obrig: true, max: 100 },
    { nome: "servico", rotulo: "Serviço / sistema", max: 150, placeholder: "Ex.: Suporte PACS, link de internet" },
    { nome: "contato", rotulo: "Pessoa de contato", max: 100 },
    { nome: "telefone", rotulo: "Telefone", max: 30, placeholder: "(62) 0000-0000" },
    { nome: "whatsapp", rotulo: "WhatsApp", max: 30, placeholder: "(62) 90000-0000" },
    { nome: "email", rotulo: "E-mail", tipo: "email" },
    { nome: "site", rotulo: "Site / portal de suporte", tipo: "url", placeholder: "https://…" },
    { nome: "contrato", rotulo: "Contrato", max: 100, placeholder: "Nº / vigência" },
    { nome: "sla", rotulo: "SLA", max: 100, placeholder: "Ex.: 4h úteis" },
    { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 1000 },
    ...(ctx.ehAdmin ? [{ nome: "global", tipo: "checkbox", textoCheck: "Atende todas as unidades" }] : [])
  ];

  let estado = {};

  function editar(item) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: item ? "Editar fornecedor" : "Novo fornecedor",
      campos: CAMPOS(ctx),
      valores: item || {},
      salvar: async (d) => {
        if (item) await api.put(ctx.rotaUnidade(`fornecedores/${item.id}`), d);
        else await api.post(ctx.rotaUnidade("fornecedores"), d);
        Util.toast("Fornecedor salvo.");
        await carregar();
      }
    });
  }

  async function excluir(item) {
    if (!(await UI.confirmar(`Excluir o fornecedor "${item.nome}"?`, { textoOk: "Excluir", perigo: true }))) return;
    try {
      await api.del(estado.ctx.rotaUnidade(`fornecedores/${item.id}`));
      Util.toast("Fornecedor excluído.");
      await carregar();
    } catch (e) { Util.toast(e.message, "erro"); }
  }

  const soDigitos = (t) => String(t || "").replace(/\D/g, "");
  const linkWhats = (n) => { let d = soDigitos(n); if (d.length <= 11) d = "55" + d; return `https://wa.me/${d}`; };

  function contato(icone, texto, href, externo) {
    return Util.el("a", { class: "contato-linha", href, target: externo ? "_blank" : null, rel: externo ? "noopener noreferrer" : null }, Util.svg(icone), Util.el("span", { text: texto }));
  }

  function cartao(f) {
    const ctx = estado.ctx;
    const site = Util.urlSegura(f.site);
    const card = Util.el("article", { class: "fornecedor-card" },
      Util.el("header", {},
        Util.el("span", { class: "link-ico", text: Util.iniciais(f.nome) }),
        Util.el("div", {}, Util.el("strong", { text: f.nome }), f.servico ? Util.el("span", { text: f.servico }) : null),
        f.global ? Util.el("span", { class: "selo-canto estatico", text: "Todas" }) : null
      ),
      Util.el("div", { class: "contatos" },
        f.contato ? Util.el("div", { class: "contato-linha" }, Util.svg("usuario"), Util.el("span", { text: f.contato })) : null,
        f.telefone ? contato("telefone", f.telefone, "tel:" + soDigitos(f.telefone)) : null,
        f.whatsapp ? contato("whatsapp", f.whatsapp, linkWhats(f.whatsapp), true) : null,
        f.email ? contato("email", f.email, "mailto:" + f.email) : null,
        site ? contato("globo", Util.host(site), site, true) : null
      ),
      (f.contrato || f.sla) ? Util.el("div", { class: "meta-linha" },
        f.contrato ? UI.selo("Contrato: " + f.contrato) : null,
        f.sla ? UI.selo("SLA: " + f.sla, "azul") : null
      ) : null,
      f.observacao ? Util.el("p", { class: "obs", text: f.observacao }) : null,
      ctx.podeEscrever && (!f.global || ctx.ehAdmin) ? Util.el("div", { class: "card-acoes fixo" },
        UI.botaoIcone("editar", "Editar", () => editar(f)),
        UI.botaoIcone("lixo", "Excluir", () => excluir(f), "perigo")
      ) : null
    );
    card.dataset.busca = Util.normalizar(Object.values(f).join(" "));
    return card;
  }

  function desenhar() {
    const { itens, corpo, ctx } = estado;
    corpo.replaceChildren();
    if (!itens.length) {
      corpo.append(UI.vazio("contato", "Nenhum fornecedor cadastrado", "Centralize os contatos de suporte: telefone, WhatsApp, e-mail, contrato e SLA.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar fornecedor", onclick: () => editar(null) }) : null));
      return;
    }
    corpo.append(Util.el("div", { class: "grade-fornecedores" }, itens.map(cartao)));
    filtrar(ctx.termoBusca);
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    estado.corpo.querySelectorAll(".fornecedor-card").forEach((c) => c.classList.toggle("oculto", !!t && !c.dataset.busca.includes(t)));
  }

  async function carregar() {
    try {
      estado.itens = await api.get(estado.ctx.rotaUnidade("fornecedores"));
      desenhar();
    } catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.fornecedores = {
    render(alvo, ctx) {
      estado = { itens: [], ctx, corpo: Util.el("div", {}, UI.carregando()) };
      alvo.append(
        Util.el("div", { class: "secao-topo" },
          Util.el("h2", { text: "Fornecedores e suporte" }),
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Novo fornecedor") : null
        ),
        estado.corpo
      );
      carregar();
    },
    filtrar
  };
})();
