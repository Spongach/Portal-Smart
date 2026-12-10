/* Casca do portal: carrega o usuário, monta topo/abas e faz o roteamento por #hash. */
(function () {
  "use strict";
  const { api, Util, UI, sair, views } = window.Smart;
  const $ = (id) => document.getElementById(id);

  const ABAS = [
    { rota: "inicio", rotulo: "Início", icone: "inicio", view: "inicio", busca: "Buscar sistemas e links…" },
    { rota: "chamados", rotulo: "Chamados", icone: "chamado", view: "chamados", busca: "Buscar chamados…" },
    { rota: "equipamentos", rotulo: "Equipamentos", icone: "equipamento", view: "equipamentos", busca: "Buscar por nome, patrimônio, série, setor, IP…" },
    { rota: "servidores", rotulo: "Servidores", icone: "servidor", view: "servidores", busca: "Buscar por nome, IP, função…" },
    { rota: "racks", rotulo: "Racks", icone: "rack", view: "racks", busca: null },
    { rota: "fornecedores", rotulo: "Fornecedores", icone: "contato", view: "fornecedores", busca: "Buscar…" },
    { rota: "projetos", rotulo: "Projetos", icone: "kanban", view: "projetos", busca: "Buscar projetos e tarefas…" },
    { rota: "documentacao", rotulo: "Documentação", icone: "documento", view: "documentacao", busca: "Buscar documentos…" },
    { rota: "admin", rotulo: "Administração", icone: "admin", view: "admin", busca: null, soAdmin: true }
  ];

  const ctx = {
    me: null,
    unidade: null,
    get podeEscrever() { return ["admin", "tecnico"].includes(ctx.me.usuario.perfil); },
    get ehAdmin() { return ctx.me.usuario.perfil === "admin"; },
    rotaUnidade: (sufixo) => `/api/u/${encodeURIComponent(ctx.unidade.id)}/${sufixo}`,
    termoBusca: ""
  };
  window.Smart.ctx = ctx;

  let viewAtual = null;

  // ---------- Topo ----------
  function montarTopo() {
    const u = ctx.me.usuario;
    $("avatar").textContent = Util.iniciais(u.nome);
    $("usuario-nome").textContent = u.nome;
    $("usuario-login").textContent = `${u.usuario} · ${({ admin: "Administrador", tecnico: "Técnico", leitura: "Leitura" })[u.perfil]}`;
    $("btn-sair").addEventListener("click", sair);
    $("btn-conta").addEventListener("click", () => { fecharMenus(); abrirMinhaConta(); });

    const seletor = $("seletor-unidade");
    const menuUsuario = $("menu-usuario");
    $("seletor-botao").addEventListener("click", (e) => {
      e.stopPropagation();
      const abrir = !seletor.classList.contains("aberto");
      fecharMenus();
      seletor.classList.toggle("aberto", abrir);
      $("seletor-botao").setAttribute("aria-expanded", String(abrir));
    });
    $("avatar").addEventListener("click", (e) => {
      e.stopPropagation();
      const abrir = !menuUsuario.classList.contains("aberto");
      fecharMenus();
      menuUsuario.classList.toggle("aberto", abrir);
      $("avatar").setAttribute("aria-expanded", String(abrir));
    });
    document.addEventListener("click", (e) => {
      if (!seletor.contains(e.target) && !menuUsuario.contains(e.target)) fecharMenus();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharMenus(); });

    const abas = $("abas");
    ABAS.filter((a) => !a.soAdmin || ctx.ehAdmin).forEach((a) => {
      abas.append(Util.el("a", { href: "#/" + a.rota, class: "aba", dataset: { rota: a.rota } }, Util.svg(a.icone), Util.el("span", { text: a.rotulo })));
    });

    let atraso;
    $("busca").addEventListener("input", (e) => {
      clearTimeout(atraso);
      atraso = setTimeout(() => {
        ctx.termoBusca = e.target.value;
        if (viewAtual && viewAtual.filtrar) viewAtual.filtrar(ctx.termoBusca);
      }, 120);
    });
  }

  function fecharMenus() {
    $("seletor-unidade").classList.remove("aberto");
    $("menu-usuario").classList.remove("aberto");
    $("seletor-botao").setAttribute("aria-expanded", "false");
    $("avatar").setAttribute("aria-expanded", "false");
  }

  function montarMenuUnidades() {
    const menu = $("menu-unidades");
    menu.querySelectorAll(".menu-item").forEach((n) => n.remove());
    ctx.me.unidades.forEach((u) => {
      const atual = u.id === ctx.unidade.id;
      menu.append(Util.el("button", {
        type: "button", class: "menu-item" + (atual ? " atual" : ""), role: "menuitemradio", "aria-checked": atual ? "true" : "false",
        onclick: () => trocarUnidade(u.id)
      },
        Util.el("span", { class: "unidade-sigla", text: u.sigla }),
        Util.el("span", { text: u.nome }),
        atual ? Util.el("span", { class: "check", text: "✓" }) : null
      ));
    });
  }

  async function trocarUnidade(id) {
    fecharMenus();
    if (id === ctx.unidade.id) return;
    try {
      await api.put("/api/me/unidade", { unidade: id });
      ctx.unidade = ctx.me.unidades.find((u) => u.id === id);
      atualizarUnidadeNaTela();
      // ao trocar de unidade dentro de um projeto, volta para a lista
      if (location.hash.startsWith("#/projetos/")) location.hash = "#/projetos";
      else rotear();
      Util.toast("Unidade alterada para " + ctx.unidade.nome);
    } catch (e) {
      Util.toast(e.message, "erro");
    }
  }

  function atualizarUnidadeNaTela() {
    $("seletor-sigla").textContent = ctx.unidade.sigla;
    $("seletor-nome").textContent = ctx.unidade.nome;
    $("titulo-unidade").textContent = ctx.unidade.nome;
    $("cidade-unidade").textContent = ctx.unidade.cidade;
    montarMenuUnidades();
  }

  // ---------- Roteamento ----------
  function rotear() {
    const partes = (location.hash.replace(/^#\/?/, "") || "inicio").split("/");
    let aba = ABAS.find((a) => a.rota === partes[0] && (!a.soAdmin || ctx.ehAdmin));
    if (!aba) { location.replace("#/inicio"); return; }

    document.querySelectorAll(".aba").forEach((el) => el.classList.toggle("ativa", el.dataset.rota === aba.rota));
    document.title = `${aba.rotulo} · ${ctx.unidade.nome} · Portal Smart`;
    const ehAdminAba = aba.rota === "admin";
    $("secao-atual").textContent = ehAdminAba ? "Configurações gerais" : `${aba.rotulo} · você está em`;
    $("titulo-unidade").textContent = ehAdminAba ? "Administração" : ctx.unidade.nome;
    $("cidade-unidade").textContent = ehAdminAba ? "Usuários, unidades e auditoria — vale para todas as unidades" : ctx.unidade.cidade;
    $("caixa-busca").classList.toggle("oculto", !aba.busca);
    if (aba.busca) $("busca").placeholder = aba.busca;
    $("busca").value = "";
    ctx.termoBusca = "";

    const vista = $("vista");
    vista.replaceChildren();
    viewAtual = views[aba.view];
    viewAtual.render(vista, ctx, partes.slice(1));
    window.scrollTo(0, 0);
  }

  // ---------- Minha conta ----------
  function abrirMinhaConta() {
    const u = ctx.me.usuario;
    const blocoSenha = Util.el("div", { class: "bloco-conta" },
      Util.el("h3", {}, Util.svg("chave"), "Senha"),
      Util.el("p", { text: "Troque sua senha periodicamente. As outras sessões abertas serão encerradas." }),
      Util.el("button", { type: "button", class: "botao-sec", text: "Trocar senha", onclick: () => { m.fechar(); trocarSenha(); } })
    );
    const bloco2fa = Util.el("div", { class: "bloco-conta" },
      Util.el("h3", {}, Util.svg("escudo"), "Verificação em duas etapas"),
      Util.el("p", { text: `Ativa (Google Authenticator). Códigos de recuperação restantes: ${ctx.me.codigosRecuperacaoRestantes}.` }),
      Util.el("button", { type: "button", class: "botao-sec", text: "Gerar novos códigos de recuperação", onclick: () => { m.fechar(); novosCodigos(); } }),
      Util.el("p", { class: "dica", text: "Trocou de celular? Peça a um administrador para redefinir seu 2FA — no próximo login você cadastra de novo." })
    );
    const m = UI.modal({
      titulo: "Minha conta",
      conteudo: [
        Util.el("div", { class: "resumo-conta" },
          Util.el("span", { class: "avatar grande", text: Util.iniciais(u.nome) }),
          Util.el("div", {}, Util.el("strong", { text: u.nome }), Util.el("span", { text: `${u.usuario}${u.email ? " · " + u.email : ""}` }))
        ),
        blocoSenha, bloco2fa
      ],
      acoes: [{ texto: "Fechar", aoClicar: (e, f) => f() }]
    });
  }

  function trocarSenha() {
    UI.formulario({
      titulo: "Trocar senha",
      campos: [
        { nome: "senhaAtual", rotulo: "Senha atual", tipo: "password", obrig: true, largura: "inteira" },
        { nome: "novaSenha", rotulo: "Nova senha", tipo: "password", obrig: true, dica: "Mínimo 10 caracteres, com letras e números.", largura: "inteira" },
        { nome: "confirmar", rotulo: "Confirmar nova senha", tipo: "password", obrig: true, largura: "inteira" }
      ],
      salvar: async (d) => {
        if (d.novaSenha !== d.confirmar) throw new Error("A confirmação não confere com a nova senha.");
        await api.post("/api/me/senha", { senhaAtual: d.senhaAtual, novaSenha: d.novaSenha });
        Util.toast("Senha alterada.");
      }
    });
  }

  function novosCodigos() {
    UI.formulario({
      titulo: "Novos códigos de recuperação",
      campos: [{ nome: "codigo", rotulo: "Código atual do Google Authenticator", obrig: true, max: 6, largura: "inteira", dica: "Os códigos antigos deixam de funcionar." }],
      textoSalvar: "Gerar",
      salvar: async (d) => {
        const r = await api.post("/api/me/2fa/novos-codigos", { codigo: d.codigo });
        ctx.me.codigosRecuperacaoRestantes = r.codigosRecuperacao.length;
        atualizarAvisoCodigos();
        const texto = "Portal Smart — códigos de recuperação do 2FA\n\n" + r.codigosRecuperacao.join("\n") + "\n";
        UI.modal({
          titulo: "Guarde seus novos códigos",
          conteudo: [
            Util.el("p", { class: "texto-modal", text: "Cada código funciona uma única vez. Eles não serão mostrados de novo." }),
            Util.el("div", { class: "codigos-grade" }, r.codigosRecuperacao.map((c) => Util.el("code", { text: c })))
          ],
          acoes: [
            { texto: "Copiar", aoClicar: () => Util.copiar(texto) },
            { texto: "Baixar .txt", aoClicar: () => Util.baixar("portal-smart-codigos-recuperacao.txt", texto) },
            { texto: "Concluir", primaria: true, aoClicar: (e, f) => f() }
          ]
        });
      }
    });
  }

  function atualizarAvisoCodigos() {
    const n = ctx.me.codigosRecuperacaoRestantes;
    const aviso = $("aviso-codigos");
    aviso.classList.toggle("oculto", n > 2);
    aviso.replaceChildren(
      `Você tem apenas ${n} código(s) de recuperação do 2FA. `,
      Util.el("button", { type: "button", class: "link-botao", text: "Gerar novos", onclick: novosCodigos })
    );
  }

  // ---------- Início ----------
  api.get("/api/me").then((me) => {
    ctx.me = me;
    if (!me.unidadeAtual) { window.location.replace("unidade.html"); return; }
    ctx.unidade = me.unidades.find((u) => u.id === me.unidadeAtual);
    montarTopo();
    atualizarUnidadeNaTela();
    atualizarAvisoCodigos();
    window.addEventListener("hashchange", rotear);
    rotear();
  }).catch(() => { /* api() redireciona para o login */ });
})();
