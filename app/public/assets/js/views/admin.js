/* Administração: usuários, unidades e auditoria. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const PERFIS = [["tecnico", "Técnico — usa e cadastra"], ["leitura", "Leitura — só consulta"], ["admin", "Administrador — acesso total"]];
  const nomePerfil = { admin: "Administrador", tecnico: "Técnico", leitura: "Leitura" };

  let estado = {};

  // ---------------- Senha temporária (mostrada uma única vez) ----------------
  function mostrarSenhaTemporaria(usuario, senha) {
    UI.modal({
      titulo: "Senha temporária",
      conteudo: [
        Util.el("p", { class: "texto-modal", text: `Passe esta senha para ${usuario} por um canal seguro (pessoalmente ou ligação). Ela não será mostrada de novo. No primeiro acesso o portal vai exigir a troca da senha e o cadastro do Google Authenticator.` }),
        Util.el("div", { class: "segredo-linha destaque" }, Util.el("code", { text: senha }))
      ],
      acoes: [
        { texto: "Copiar", aoClicar: () => Util.copiar(senha, "Senha copiada.") },
        { texto: "Concluir", primaria: true, aoClicar: (e, f) => f() }
      ]
    });
  }

  // ======================= Usuários =======================
  async function abaUsuarios(corpo) {
    corpo.replaceChildren(UI.carregando());
    const [usuarios, unidades] = await Promise.all([api.get("/api/admin/usuarios"), api.get("/api/admin/unidades")]);
    const siglas = Object.fromEntries(unidades.map((u) => [u.id, u.sigla]));
    const opcoesUnidades = unidades.map((u) => [u.id, u.nome]);

    const editar = (u) => UI.formulario({
      titulo: u ? `Editar ${u.usuario}` : "Novo usuário",
      campos: [
        ...(u ? [] : [{ nome: "usuario", rotulo: "Login", obrig: true, max: 40, placeholder: "nome.sobrenome", dica: "Letras minúsculas, números, ponto, hífen ou _" }]),
        { nome: "nome", rotulo: "Nome completo", obrig: true, max: 100 },
        { nome: "email", rotulo: "E-mail", tipo: "email" },
        { nome: "perfil", rotulo: "Perfil", tipo: "select", opcoes: PERFIS, padrao: "tecnico" },
        ...(u ? [{ nome: "ativo", tipo: "checkbox", textoCheck: "Usuário ativo (desmarque para bloquear o acesso)" }] : []),
        { nome: "unidades", rotulo: "Unidades liberadas", tipo: "checkboxes", opcoes: opcoesUnidades, dica: "Administradores enxergam todas as unidades automaticamente." }
      ],
      valores: u || { perfil: "tecnico", unidades: [] },
      textoSalvar: u ? "Salvar" : "Criar usuário",
      salvar: async (d) => {
        if (u) {
          await api.put(`/api/admin/usuarios/${u.id}`, d);
          Util.toast("Usuário atualizado.");
        } else {
          const r = await api.post("/api/admin/usuarios", d);
          mostrarSenhaTemporaria(r.usuario.usuario, r.senhaTemporaria);
        }
        abaUsuarios(corpo);
      }
    });

    const acao = async (u, rota, pergunta, sucesso) => {
      if (!(await UI.confirmar(pergunta, { textoOk: "Confirmar", perigo: true }))) return;
      try {
        const r = await api.post(`/api/admin/usuarios/${u.id}/${rota}`);
        if (r.senhaTemporaria) mostrarSenhaTemporaria(u.usuario, r.senhaTemporaria);
        else Util.toast(sucesso);
        abaUsuarios(corpo);
      } catch (e) { Util.toast(e.message, "erro"); }
    };

    const linhas = usuarios.map((u) => {
      const tr = Util.el("tr", { class: u.ativo ? "" : "inativo" },
        Util.el("td", {}, Util.el("strong", { text: u.nome }), Util.el("small", { class: "sub-celula", text: u.usuario + (u.email ? " · " + u.email : "") })),
        Util.el("td", {}, UI.selo(nomePerfil[u.perfil], "perfil-" + u.perfil)),
        Util.el("td", {}, u.perfil === "admin" ? Util.el("span", { class: "sub-celula", text: "Todas" }) :
          (u.unidades.length ? u.unidades.map((id) => UI.selo(siglas[id] || id)) : Util.el("span", { class: "sub-celula", text: "Nenhuma" }))),
        Util.el("td", {},
          !u.ativo ? UI.selo("Inativo", "cinza") : u.bloqueado ? UI.selo("Bloqueado", "vermelho") : UI.selo("Ativo", "verde"),
          u.doisFatores ? UI.selo("2FA", "verde") : UI.selo("Sem 2FA", "amarelo"),
          u.trocarSenha ? UI.selo("Troca de senha pendente", "amarelo") : null
        ),
        Util.el("td", { text: Util.dataHora(u.ultimoLogin) }),
        Util.el("td", { class: "col-acoes" }, Util.el("div", { class: "acoes-linha" },
          UI.botaoIcone("editar", "Editar", () => editar(u)),
          UI.botaoIcone("chave", "Redefinir senha", () => acao(u, "resetar-senha", `Gerar uma nova senha temporária para ${u.usuario}? As sessões abertas dele serão encerradas.`)),
          u.doisFatores ? UI.botaoIcone("escudo", "Redefinir 2FA", () => acao(u, "resetar-2fa", `Redefinir o 2FA de ${u.usuario}? No próximo login ele terá que cadastrar o Google Authenticator de novo (use quando trocar/perder o celular).`, "2FA redefinido.")) : null,
          u.bloqueado ? UI.botaoIcone("cadeado", "Desbloquear", () => acao(u, "desbloquear", `Desbloquear ${u.usuario}?`, "Usuário desbloqueado.")) : null
        ))
      );
      return tr;
    });

    corpo.replaceChildren(
      Util.el("div", { class: "secao-topo" },
        Util.el("h2", {}, "Usuários ", Util.el("span", { text: `(${usuarios.length})` })),
        Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Novo usuário")
      ),
      Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela" },
        Util.el("thead", {}, Util.el("tr", {}, ["Usuário", "Perfil", "Unidades", "Situação", "Último acesso", ""].map((h) => Util.el("th", { text: h })))),
        Util.el("tbody", {}, linhas)
      ))
    );
  }

  // ======================= Unidades =======================
  async function abaUnidades(corpo) {
    corpo.replaceChildren(UI.carregando());
    const unidades = await api.get("/api/admin/unidades");
    const campos = (nova) => [
      ...(nova ? [{ nome: "id", rotulo: "Identificador", obrig: true, max: 40, placeholder: "ex.: cra-novo", dica: "Minúsculas, números e hífen. Não muda depois." }] : []),
      { nome: "nome", rotulo: "Nome", obrig: true, max: 80 },
      { nome: "sigla", rotulo: "Sigla", obrig: true, max: 4, dica: "Até 4 letras" },
      { nome: "cidade", rotulo: "Cidade", max: 80 },
      { nome: "glpi_entidade_id", rotulo: "ID da entidade no GLPI", tipo: "number", min: 0, dica: "Para filtrar os chamados desta unidade" },
      { nome: "ordem", rotulo: "Ordem", tipo: "number", min: 0 },
      { nome: "ativa", tipo: "checkbox", textoCheck: "Unidade ativa" }
    ];
    const editar = (u) => UI.formulario({
      titulo: u ? `Editar ${u.nome}` : "Nova unidade",
      campos: campos(!u),
      valores: u ? { ...u, ativa: !!u.ativa } : { ativa: true, ordem: unidades.length },
      salvar: async (d) => {
        if (u) await api.put(`/api/admin/unidades/${encodeURIComponent(u.id)}`, d);
        else await api.post("/api/admin/unidades", d);
        Util.toast("Unidade salva. Recarregue a página para ver no seletor.");
        abaUnidades(corpo);
      }
    });
    corpo.replaceChildren(
      Util.el("div", { class: "secao-topo" },
        Util.el("h2", { text: "Unidades" }),
        Util.el("button", { type: "button", class: "botao compacto", onclick: () => editar(null) }, Util.svg("mais"), "Nova unidade")
      ),
      Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela" },
        Util.el("thead", {}, Util.el("tr", {}, ["Sigla", "Nome", "Cidade", "Entidade GLPI", "Situação", ""].map((h) => Util.el("th", { text: h })))),
        Util.el("tbody", {}, unidades.map((u) => Util.el("tr", { class: u.ativa ? "" : "inativo" },
          Util.el("td", {}, Util.el("span", { class: "unidade-sigla mini", text: u.sigla })),
          Util.el("td", {}, Util.el("strong", { text: u.nome }), Util.el("small", { class: "sub-celula", text: u.id })),
          Util.el("td", { text: u.cidade || "—" }),
          Util.el("td", { class: "mono", text: u.glpi_entidade_id ?? "—" }),
          Util.el("td", {}, u.ativa ? UI.selo("Ativa", "verde") : UI.selo("Inativa", "cinza")),
          Util.el("td", { class: "col-acoes" }, UI.botaoIcone("editar", "Editar", () => editar(u)))
        )))
      ))
    );
  }

  // ======================= Auditoria =======================
  async function abaAuditoria(corpo, filtros = {}, pagina = 1) {
    const form = Util.el("form", { class: "filtros" },
      Util.el("input", { type: "search", name: "usuario", placeholder: "Usuário", value: filtros.usuario || "" }),
      Util.el("input", { type: "search", name: "acao", placeholder: "Ação (ex.: login, link, 2fa)", value: filtros.acao || "" }),
      Util.el("button", { type: "submit", class: "botao-sec", text: "Filtrar" })
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      abaAuditoria(corpo, { usuario: form.elements.usuario.value.trim(), acao: form.elements.acao.value.trim() }, 1);
    });
    const tabela = Util.el("div", {}, UI.carregando());
    corpo.replaceChildren(
      Util.el("div", { class: "secao-topo" }, Util.el("h2", { text: "Auditoria" })),
      Util.el("p", { class: "nota" }, Util.svg("escudo"), "Registro de acessos e alterações. Mantido por 180 dias (LGPD / Marco Civil) e expurgado automaticamente."),
      form, tabela
    );
    try {
      const q = new URLSearchParams({ pagina: String(pagina) });
      if (filtros.usuario) q.set("usuario", filtros.usuario);
      if (filtros.acao) q.set("acao", filtros.acao);
      const r = await api.get("/api/admin/auditoria?" + q.toString());
      const corAcao = (a) => (/falha|bloque/.test(a) ? "vermelho" : /excluir|resetar/.test(a) ? "amarelo" : /login\.sucesso|ativado/.test(a) ? "verde" : "");
      tabela.replaceChildren(
        Util.el("div", { class: "tabela-caixa" }, Util.el("table", { class: "tabela compacta" },
          Util.el("thead", {}, Util.el("tr", {}, ["Quando", "Usuário", "Ação", "Unidade", "Alvo / detalhe", "IP"].map((h) => Util.el("th", { text: h })))),
          Util.el("tbody", {}, r.itens.map((i) => Util.el("tr", {},
            Util.el("td", { class: "nowrap", text: Util.dataHora(i.quando) }),
            Util.el("td", { text: i.usuario || "—" }),
            Util.el("td", {}, UI.selo(i.acao, corAcao(i.acao))),
            Util.el("td", { text: i.unidade_id || "—" }),
            Util.el("td", {}, i.alvo || "", i.detalhe ? Util.el("small", { class: "sub-celula", text: i.detalhe }) : null),
            Util.el("td", { class: "mono", text: i.ip || "" })
          )))
        )),
        Util.el("div", { class: "paginacao" },
          Util.el("button", { type: "button", class: "botao-sec", text: "← Anteriores", disabled: r.pagina <= 1, onclick: () => abaAuditoria(corpo, filtros, r.pagina - 1) }),
          Util.el("span", { text: `Página ${r.pagina} de ${r.paginas} · ${r.total} registros` }),
          Util.el("button", { type: "button", class: "botao-sec", text: "Próximos →", disabled: r.pagina >= r.paginas, onclick: () => abaAuditoria(corpo, filtros, r.pagina + 1) })
        )
      );
    } catch (e) { tabela.replaceChildren(UI.erro(e.message)); }
  }

  const SUBABAS = [["usuarios", "Usuários", abaUsuarios], ["unidades", "Unidades", abaUnidades], ["auditoria", "Auditoria", abaAuditoria]];

  window.Smart.views.admin = {
    render(alvo, ctx, params) {
      const atual = SUBABAS.find((s) => s[0] === params[0]) || SUBABAS[0];
      const corpo = Util.el("div", {});
      estado = { ctx, corpo };
      alvo.append(
        Util.el("div", { class: "subabas" }, SUBABAS.map(([k, r]) => Util.el("a", { href: `#/admin/${k}`, class: "subaba" + (k === atual[0] ? " ativa" : ""), text: r }))),
        corpo
      );
      atual[2](corpo).catch((e) => corpo.replaceChildren(UI.erro(e.message)));
    }
  };
})();
