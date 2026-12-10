/* Racks: cadastro e montagem visual por posição (U). Versão inicial — a evoluir com portas e cabeamento. */
(function () {
  "use strict";
  const { api, Util, UI } = window.Smart;

  const TIPOS = [
    ["switch", "Switch"], ["patch-panel", "Patch panel"], ["roteador", "Roteador"], ["firewall", "Firewall"],
    ["servidor", "Servidor"], ["storage", "Storage / NAS"], ["nobreak", "Nobreak"], ["dio", "DIO (fibra)"],
    ["organizador", "Organizador de cabos"], ["bandeja", "Bandeja"], ["regua", "Régua de energia"], ["dvr-nvr", "DVR / NVR"], ["outro", "Outro"]
  ];
  const rot = (v) => (TIPOS.find((x) => x[0] === v) || [v, v])[1];
  let estado = {};

  // ======================= lista =======================
  function editarRack(r) {
    const ctx = estado.ctx;
    UI.formulario({
      titulo: r ? "Editar rack" : "Novo rack",
      campos: [
        { nome: "nome", rotulo: "Nome", obrig: true, max: 80, placeholder: "Rack principal" },
        { nome: "local", rotulo: "Local", max: 120, placeholder: "Sala de servidores, 1º andar" },
        { nome: "altura_u", rotulo: "Altura (U)", tipo: "number", min: 1, maxNum: 60, obrig: true, dica: "Comuns: 6U, 8U, 12U, 16U, 24U, 44U" },
        { nome: "tipo", rotulo: "Tipo", tipo: "select", opcoes: [["parede", "De parede"], ["piso", "De piso"], ["aberto", "Aberto (open frame)"]] },
        { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 1000 }
      ],
      valores: r || { altura_u: 12, tipo: "parede" },
      salvar: async (d) => {
        const res = r ? await api.put(ctx.rotaUnidade(`racks/${r.id}`), d) : await api.post(ctx.rotaUnidade("racks"), d);
        Util.toast("Rack salvo.");
        if (!r) location.hash = `#/racks/${res.id}`;
        else carregarRack();
      }
    });
  }

  async function renderLista(alvo, ctx) {
    const corpo = Util.el("div", {}, UI.carregando());
    alvo.append(
      Util.el("div", { class: "secao-topo" },
        Util.el("h2", { text: "Racks" }),
        ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao compacto", onclick: () => editarRack(null) }, Util.svg("mais"), "Novo rack") : null
      ),
      corpo
    );
    try {
      const lista = await api.get(ctx.rotaUnidade("racks"));
      if (!lista.length) {
        corpo.replaceChildren(UI.vazio("rack", "Nenhum rack cadastrado", "Cadastre os racks da unidade e monte cada um na posição real dos equipamentos.",
          ctx.podeEscrever ? Util.el("button", { type: "button", class: "botao-sec", text: "+ Cadastrar rack", onclick: () => editarRack(null) }) : null));
        return;
      }
      corpo.replaceChildren(Util.el("div", { class: "grade-projetos" }, lista.map((r) => {
        const pct = Math.round((r.u_ocupadas / r.altura_u) * 100);
        const barra = Util.el("span", { class: "progresso-barra" });
        barra.style.width = pct + "%";
        return Util.el("a", { class: "projeto-card", href: `#/racks/${r.id}` },
          Util.el("div", { class: "projeto-topo" }, UI.selo(`${r.altura_u}U`), Util.el("span", { text: r.local || "" })),
          Util.el("strong", { text: r.nome }),
          Util.el("div", { class: "progresso" }, barra),
          Util.el("div", { class: "projeto-rodape" }, Util.el("span", { text: `${r.u_ocupadas}U ocupadas de ${r.altura_u}U · ${r.qtd_itens} item(ns)` }), Util.el("span", { text: `${r.altura_u - r.u_ocupadas}U livres` }))
        );
      })));
    } catch (e) { corpo.replaceChildren(UI.erro(e.message)); }
  }

  // ======================= montagem =======================
  async function editarItem(item, uInicial) {
    const { ctx, rack } = estado;
    let servidores = [];
    try { servidores = await api.get(ctx.rotaUnidade("servidores")); } catch (e) { /* opcional */ }
    UI.formulario({
      titulo: item ? `Editar ${item.nome}` : `Adicionar na posição ${uInicial}U`,
      campos: [
        { nome: "nome", rotulo: "Nome", obrig: true, max: 80, placeholder: "Switch core 24p" },
        { nome: "tipo", rotulo: "Tipo", tipo: "select", opcoes: TIPOS },
        { nome: "u_inicio", rotulo: "Posição (U inicial, de baixo pra cima)", tipo: "number", min: 1, maxNum: rack.altura_u, obrig: true },
        { nome: "altura_u", rotulo: "Altura (U)", tipo: "number", min: 1, maxNum: 20, obrig: true },
        { nome: "portas", rotulo: "Portas", tipo: "number", min: 0 },
        { nome: "servidor_id", rotulo: "Vincular a servidor cadastrado", tipo: "select", vazio: "— nenhum —", numerico: true, opcoes: servidores.map((s) => [String(s.id), `${s.nome}${s.ip ? " (" + s.ip + ")" : ""}`]) },
        { nome: "observacao", rotulo: "Observação", tipo: "textarea", max: 500 }
      ],
      valores: item ? { ...item, servidor_id: item.servidor_id ? String(item.servidor_id) : "" } : { u_inicio: uInicial, altura_u: 1, tipo: "switch" },
      extraAcoes: item ? [{
        texto: "Remover", classe: "botao-sec perigo-texto",
        aoClicar: async (e, fechar) => {
          if (!(await UI.confirmar(`Remover "${item.nome}" do rack?`, { textoOk: "Remover", perigo: true }))) return;
          await api.del(ctx.rotaUnidade(`racks/${rack.id}/itens/${item.id}`));
          fechar(); carregarRack();
        }
      }] : [],
      salvar: async (d) => {
        if (item) await api.put(ctx.rotaUnidade(`racks/${rack.id}/itens/${item.id}`), d);
        else await api.post(ctx.rotaUnidade(`racks/${rack.id}/itens`), d);
        carregarRack();
      }
    });
  }

  /** Desenha a vista frontal do rack: U1 embaixo, U mais alta em cima. */
  function desenharRack(rack, itens) {
    const { ctx } = estado;
    const ocupado = new Map();
    itens.forEach((i) => { for (let u = i.u_inicio; u < i.u_inicio + i.altura_u; u++) ocupado.set(u, i); });
    const gabinete = Util.el("div", { class: "rack-gabinete" });
    gabinete.style.setProperty("--us", rack.altura_u);
    const corpo = Util.el("div", { class: "rack-corpo" });
    for (let u = rack.altura_u; u >= 1; u--) {
      const linha = Util.el("div", { class: "rack-u" },
        Util.el("span", { class: "rack-num", text: String(u) }),
        Util.el("span", { class: "rack-num direita", text: String(u) })
      );
      const item = ocupado.get(u);
      if (!item) {
        linha.append(Util.el("button", {
          type: "button", class: "rack-livre", disabled: !ctx.podeEscrever,
          title: ctx.podeEscrever ? `Adicionar equipamento em ${u}U` : "Livre",
          onclick: () => editarItem(null, u)
        }, ctx.podeEscrever ? "+" : ""));
      } else if (u === item.u_inicio + item.altura_u - 1) {
        // desenha o equipamento uma vez, na sua U mais alta, ocupando a altura toda
        const bloco = Util.el("button", {
          type: "button", class: `rack-item tipo-${item.tipo}`,
          title: `${item.nome} · ${rot(item.tipo)} · ${item.u_inicio}U–${item.u_inicio + item.altura_u - 1}U`,
          onclick: () => (ctx.podeEscrever ? editarItem(item) : null)
        },
          Util.el("span", { class: "rack-led" }),
          Util.el("strong", { text: item.nome }),
          Util.el("span", { class: "rack-tipo", text: rot(item.tipo) + (item.portas ? ` · ${item.portas}p` : "") + (item.servidor_ip ? ` · ${item.servidor_ip}` : "") })
        );
        bloco.style.setProperty("--altura", item.altura_u);
        linha.append(bloco);
      }
      corpo.append(linha);
    }
    gabinete.append(Util.el("div", { class: "rack-topo", text: rack.nome }), corpo, Util.el("div", { class: "rack-base" }));

    const legenda = Util.el("div", { class: "rack-lista" },
      Util.el("h3", { text: "Itens montados" }),
      itens.length ? Util.el("ul", { class: "lista-simples" }, itens.map((i) => Util.el("li", {},
        Util.el("span", { class: `rack-cor tipo-${i.tipo}` }),
        Util.el("strong", { text: `${i.u_inicio}U${i.altura_u > 1 ? "–" + (i.u_inicio + i.altura_u - 1) + "U" : ""}` }),
        ` ${i.nome} · ${rot(i.tipo)}`, i.servidor_nome ? ` · ${i.servidor_nome}` : "", i.observacao ? Util.el("small", { class: "sub-celula", text: i.observacao }) : null
      ))) : Util.el("p", { class: "dica", text: ctx.podeEscrever ? "Clique num espaço livre do rack para adicionar." : "Rack vazio." }),
      Util.el("p", { class: "nota" }, Util.svg("rack"), `${itens.reduce((s, i) => s + i.altura_u, 0)}U ocupadas de ${rack.altura_u}U`)
    );
    return Util.el("div", { class: "rack-area" }, gabinete, legenda);
  }

  async function carregarRack() {
    const { ctx, cabecalho, corpo } = estado;
    try {
      const { rack, itens } = await api.get(ctx.rotaUnidade(`racks/${estado.rackId}`));
      estado.rack = rack;
      cabecalho.replaceChildren(
        Util.el("a", { href: "#/racks", class: "voltar" }, Util.svg("voltar"), "Racks"),
        Util.el("div", { class: "projeto-cabecalho" },
          Util.el("div", {}, Util.el("h2", { text: rack.nome }),
            Util.el("div", { class: "meta-linha" }, UI.selo(`${rack.altura_u}U`), rack.local ? UI.selo(rack.local) : null, UI.selo({ parede: "De parede", piso: "De piso", aberto: "Aberto" }[rack.tipo])),
            rack.observacao ? Util.el("p", { class: "obs", text: rack.observacao }) : null),
          ctx.podeEscrever ? Util.el("div", { class: "acoes-linha" },
            Util.el("button", { type: "button", class: "botao-sec", text: "Editar rack", onclick: () => editarRack(rack) }),
            Util.el("button", {
              type: "button", class: "botao-sec perigo-texto", text: "Excluir",
              onclick: async () => {
                if (!(await UI.confirmar(`Excluir o rack "${rack.nome}" e a montagem dele?`, { textoOk: "Excluir", perigo: true }))) return;
                await api.del(ctx.rotaUnidade(`racks/${rack.id}`)); location.hash = "#/racks";
              }
            })
          ) : null
        )
      );
      corpo.replaceChildren(desenharRack(rack, itens));
    } catch (e) {
      if (e.status === 404) { location.hash = "#/racks"; return; }
      corpo.replaceChildren(UI.erro(e.message, carregarRack));
    }
  }

  window.Smart.views.racks = {
    render(alvo, ctx, params) {
      estado = { ctx };
      if (params[0]) {
        estado.rackId = Number(params[0]);
        estado.cabecalho = Util.el("div", {});
        estado.corpo = Util.el("div", {}, UI.carregando());
        alvo.append(estado.cabecalho, estado.corpo);
        carregarRack();
      } else {
        renderLista(alvo, ctx);
      }
    }
  };
})();
