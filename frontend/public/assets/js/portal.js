(function () {
  "use strict";
  const { Auth, Unidade, Util } = window.Smart;

  // ---------- Guardas de acesso ----------
  const sessao = Auth.exigir();
  if (!sessao) return;

  let unidade = Unidade.atual(sessao.usuario);
  if (!unidade) { window.location.replace("unidade.html"); return; }

  // ---------- Ícones (SVG inline) ----------
  const ICONES = {
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    chamado: '<path d="M4 4h16v12H7l-3 3z"/><path d="M8 9h8M8 12h5"/>',
    servidor: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    contato: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M5.5 7h1.5M11 7h2M17 7h1.5M11 11h2"/>'
  };
  const svg = (nome) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.innerHTML = ICONES[nome]; // conteúdo fixo do código, não vem de usuário
    return s;
  };

  // Módulos planejados (fase 2+). Ficam visíveis como "em breve".
  const MODULOS = [
    { icone: "chamado",  titulo: "Chamados GLPI",   desc: "Abertura e acompanhamento dos chamados da unidade, integrados ao GLPI." },
    { icone: "servidor", titulo: "Servidores",      desc: "Mapa de servidores e equipamentos com acesso SSH, remoto e web." },
    { icone: "contato",  titulo: "Fornecedores",    desc: "Contatos de suporte e fornecedores, com contratos e SLA." },
    { icone: "kanban",   titulo: "Projetos",        desc: "Projetos da TI em quadro kanban, por unidade." }
  ];

  // ---------- Topo: usuário ----------
  document.getElementById("avatar").textContent = Util.iniciais(sessao.nome);
  document.getElementById("usuario-nome").textContent = sessao.nome;
  document.getElementById("usuario-login").textContent = sessao.usuario;
  document.getElementById("btn-sair").addEventListener("click", () => Auth.sair());

  // ---------- Topo: seletor de unidade ----------
  const seletor = document.getElementById("seletor-unidade");
  const seletorBtn = document.getElementById("seletor-botao");
  const menuUnidades = document.getElementById("menu-unidades");
  const menuUsuario = document.getElementById("menu-usuario");
  const avatar = document.getElementById("avatar");

  function montarMenuUnidades() {
    menuUnidades.querySelectorAll(".menu-item").forEach((n) => n.remove());
    Unidade.lista.forEach((u) => {
      const atual = u.id === unidade.id;
      const item = Util.el("button", {
        type: "button",
        class: "menu-item" + (atual ? " atual" : ""),
        role: "menuitemradio",
        "aria-checked": atual ? "true" : "false",
        onclick: () => trocarUnidade(u.id)
      },
        Util.el("span", { class: "unidade-sigla", text: u.sigla }),
        Util.el("span", { text: u.nome }),
        atual ? Util.el("span", { class: "check", text: "✓" }) : ""
      );
      menuUnidades.append(item);
    });
  }

  function fecharMenus() {
    seletor.classList.remove("aberto");
    menuUsuario.classList.remove("aberto");
    seletorBtn.setAttribute("aria-expanded", "false");
    avatar.setAttribute("aria-expanded", "false");
  }

  seletorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const abrir = !seletor.classList.contains("aberto");
    fecharMenus();
    seletor.classList.toggle("aberto", abrir);
    seletorBtn.setAttribute("aria-expanded", String(abrir));
  });
  avatar.addEventListener("click", (e) => {
    e.stopPropagation();
    const abrir = !menuUsuario.classList.contains("aberto");
    fecharMenus();
    menuUsuario.classList.toggle("aberto", abrir);
    avatar.setAttribute("aria-expanded", String(abrir));
  });
  document.addEventListener("click", (e) => {
    if (!seletor.contains(e.target) && !menuUsuario.contains(e.target)) fecharMenus();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharMenus(); });

  function trocarUnidade(id) {
    fecharMenus();
    if (id === unidade.id) return;
    Unidade.definir(sessao.usuario, id);
    unidade = Unidade.porId(id);
    renderizar();
    Util.toast("Unidade alterada para " + unidade.nome);
  }

  // ---------- Conteúdo da unidade ----------
  // Fase 1: cada unidade ainda não tem links cadastrados.
  // Fase 2: os links virão da API filtrados por unidade (GET /api/unidades/:id/links).
  function linksDaUnidade(/* unidadeId */) {
    return [];
  }

  function renderizarLinks() {
    const area = document.getElementById("area-links");
    area.replaceChildren();
    const links = linksDaUnidade(unidade.id);
    document.getElementById("contagem-links").textContent = links.length ? "(" + links.length + ")" : "";

    if (!links.length) {
      const icone = svg("link");
      area.append(
        Util.el("div", { class: "vazio" },
          icone,
          Util.el("strong", { text: "Nenhum link cadastrado em " + unidade.nome }),
          Util.el("p", { text: "Os sistemas desta unidade (GLPI, PACS, RIS, câmeras, impressoras…) vão aparecer aqui conforme forem cadastrados." }),
          Util.el("button", {
            type: "button",
            class: "botao-sec",
            text: "+ Cadastrar link",
            onclick: () => Util.toast("Cadastro de links chega na próxima etapa.")
          })
        )
      );
    }
  }

  function renderizarModulos() {
    const grade = document.getElementById("grade-modulos");
    grade.replaceChildren();
    MODULOS.forEach((m) => {
      grade.append(
        Util.el("div", { class: "modulo" },
          Util.el("span", { class: "selo", text: "Em breve" }),
          Util.el("div", { class: "icone" }, svg(m.icone)),
          Util.el("strong", { text: m.titulo }),
          Util.el("p", { text: m.desc })
        )
      );
    });
  }

  function renderizar() {
    document.title = unidade.nome + " · Portal Smart";
    document.getElementById("seletor-sigla").textContent = unidade.sigla;
    document.getElementById("seletor-nome").textContent = unidade.nome;
    document.getElementById("titulo-unidade").textContent = unidade.nome;
    document.getElementById("cidade-unidade").textContent = unidade.cidade;
    montarMenuUnidades();
    renderizarLinks();
    renderizarModulos();
  }

  renderizar();
})();
