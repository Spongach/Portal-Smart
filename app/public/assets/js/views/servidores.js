/* Servidores e equipamentos da unidade, com atalhos SSH / RDP / Web. Sem senhas aqui. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const TIPOS = [
    ["servidor", "Servidor"], ["vm", "Máquina virtual"], ["firewall", "Firewall"], ["switch", "Switch"],
    ["roteador", "Roteador"], ["access-point", "Access point"], ["nobreak", "Nobreak"], ["impressora", "Impressora"],
    ["camera", "Câmera"], ["dvr-nvr", "DVR / NVR"], ["storage", "Storage / NAS"], ["outro", "Outro"]
  ];
  const nomeTipo = (t) => (TIPOS.find((x) => x[0] === t) || [t, t])[1];

  const CAMPOS = [
    { nome: "nome", rotulo: "Nome", obrig: true, max: 80, placeholder: "Ex.: fs-ana-cracen01" },
    { nome: "tipo", rotulo: "Tipo", tipo: "select", opcoes: TIPOS, padrao: "servidor" },
    { nome: "ip", rotulo: "IP", placeholder: "10.0.10.17" },
    { nome: "hostname", rotulo: "Hostname / DNS", max: 120 },
    { nome: "sistema", rotulo: "Sistema / modelo", max: 80, placeholder: "Ex.: Debian 12, UCS 5" },
    { nome: "funcao", rotulo: "Função", max: 200, placeholder: "Ex.: File server, AD" },
    { nome: "porta_ssh", rotulo: "Porta SSH", tipo: "number", min: 1, dica: "Deixe vazio se não usa SSH" },
    { nome: "usuario_ssh", rotulo: "Usuário SSH", max: 40 },
    { nome: "porta_rdp", rotulo: "Porta RDP", tipo: "number", min: 1, dica: "Normalmente 3389" },
    { nome: "url_web", rotulo: "Acesso web (URL)", tipo: "url", placeholder: "https://…" },
    { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 1000, dica: "Não coloque senhas aqui — use o cofre de senhas." }
  ];

  let estado = {};

  function editar(item) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: item ? "Editar equipamento" : "Novo equipamento",
      campos: CAMPOS,
      valores: item || { tipo: "servidor" },
      salvar: async (d) => {
        if (item) await api.put(ctx.rotaUnidade(`servidores/${item.id}`), d);
        else await api.post(ctx.rotaUnidade("servidores"), d);
        Util.toast("Equipamento salvo.");
        await carregar();
      }
    });
  }

  async function excluir(item) {
    if (!(await UI.confirmar(`Excluir "${item.nome}" do mapa de servidores?`, { textoOk: "Excluir", perigo: true }))) return;
    try {
      await api.del(estado.ctx.rotaUnidade(`servidores/${item.id}`));
      Util.toast("Equipamento excluído.");
      await carregar();
    } catch (e) { Util.toast(e.message, "erro"); }
  }

  function comandoSsh(s) {
    const alvo = s.ip || s.hostname;
    const usuario = s.usuario_ssh ? `${s.usuario_ssh}@` : "";
    return `ssh ${usuario}${alvo}${s.porta_ssh && s.porta_ssh !== 22 ? ` -p ${s.porta_ssh}` : ""}`;
  }

  function baixarRdp(s) {
    const alvo = s.ip || s.hostname;
    const conteudo = [
      `full address:s:${alvo}${s.porta_rdp && s.porta_rdp !== 3389 ? ":" + s.porta_rdp : ""}`,
      "prompt for credentials:i:1",
      "administrative session:i:0",
      "screen mode id:i:2"
    ].join("\r\n") + "\r\n";
    Util.baixar(`${s.nome.replace(/[^\w.-]+/g, "_")}.rdp`, conteudo, "application/x-rdp");
  }

  function linha(s) {
    const alvo = s.ip || s.hostname;
    const web = Util.urlSegura(s.url_web);
    const acoes = Util.el("div", { class: "acoes-linha" },
      s.porta_ssh && alvo ? Util.el("button", { type: "button", class: "chip", title: "Copiar comando SSH", onclick: () => Util.copiar(comandoSsh(s), "Comando SSH copiado.") }, Util.svg("terminal"), "SSH") : null,
      s.porta_rdp && alvo ? Util.el("button", { type: "button", class: "chip", title: "Baixar atalho de Área de Trabalho Remota", onclick: () => baixarRdp(s) }, Util.svg("monitor"), "RDP") : null,
      web ? Util.el("a", { class: "chip", href: web, target: "_blank", rel: "noopener noreferrer" }, Util.svg("globo"), "Web") : null,
      estado.ctx.podeEscrever ? UI.botaoIcone("editar", "Editar", () => editar(s)) : null,
      estado.ctx.podeEscrever ? UI.botaoIcone("lixo", "Excluir", () => excluir(s), "perigo") : null
    );
    const tr = Util.el("tr", {},
      Util.el("td", {}, UI.selo(nomeTipo(s.tipo), "tipo-" + s.tipo)),
      Util.el("td", {}, Util.el("strong", { text: s.nome }), s.hostname ? Util.el("small", { class: "sub-celula", text: s.hostname }) : null),
      Util.el("td", { class: "mono" }, s.ip ? Util.el("button", { type: "button", class: "ip-copiar", title: "Copiar IP", onclick: () => Util.copiar(s.ip, "IP copiado.") }, s.ip) : "—"),
      Util.el("td", {}, s.funcao || "—", s.observacao ? Util.el("small", { class: "sub-celula", text: s.observacao }) : null),
      Util.el("td", { text: s.sistema || "—" }),
      Util.el("td", { class: "col-acoes" }, acoes)
    );
    tr.dataset.busca = Util.normalizar(`${s.nome} ${s.hostname} ${s.ip} ${s.funcao} ${s.sistema} ${s.tipo} ${s.observacao}`);
    return tr;
  }

  function desenhar() {
    const { itens, corpo, ctx } = estado;
    corpo.replaceChildren();
    if (!itens.length) {
      corpo.append(UI.vazio("servidor", "Nenhum equipamento mapeado", "Cadastre servidores, firewalls, switches e outros equipamentos com IP e forma de acesso.",
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar equipamento", onclick: () => editar(null) }) : null));
      return;
    }
    corpo.append(Util.el("div", { class: "tabela-caixa" },
      Util.el("table", { class: "tabela" },
        Util.el("thead", {}, Util.el("tr", {}, ["Tipo", "Nome", "IP", "Função", "Sistema", ""].map((h) => Util.el("th", { text: h })))),
        Util.el("tbody", {}, itens.map(linha))
      )
    ));
    filtrar(ctx.termoBusca);
  }

  function filtrar(termo) {
    const t = Util.normalizar(termo);
    estado.corpo.querySelectorAll("tbody tr").forEach((tr) => tr.classList.toggle("oculto", !!t && !tr.dataset.busca.includes(t)));
  }

  async function carregar() {
    try {
      estado.itens = await api.get(estado.ctx.rotaUnidade("servidores"));
      desenhar();
    } catch (e) { estado.corpo.replaceChildren(UI.erro(e.message, carregar)); }
  }

  window.Smart.views.servidores = {
    render(alvo, ctx) {
      estado = { itens: [], ctx, corpo: Util.el("div", {}, UI.carregando()) };
      alvo.append(
        Util.el("div", { class: "secao-topo" },
          Util.el("h2", { text: "Servidores e equipamentos" }),
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Novo equipamento") : null
        ),
        Util.el("p", { class: "nota" }, Util.svg("cadeado"), "Senhas não ficam no portal. SSH copia o comando; RDP baixa um atalho que pede as credenciais na hora."),
        estado.corpo
      );
      carregar();
    },
    filtrar
  };
})();
