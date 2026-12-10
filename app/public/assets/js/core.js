/* ==========================================================
   Núcleo do frontend: chamadas à API, utilitários e componentes
   de interface (modal, formulário, confirmação, toast).
   Regra de ouro: dado vindo do servidor é SEMPRE inserido como
   texto (textContent), nunca como HTML — evita XSS.
   ========================================================== */
(function () {
  "use strict";

  // ---------------- API ----------------
  async function api(metodo, rota, corpo) {
    const opts = { method: metodo, credentials: "same-origin", headers: {} };
    if (metodo !== "GET") opts.headers["x-portal"] = "1";
    if (corpo instanceof FormData) {
      opts.body = corpo; // o navegador define o content-type multipart
    } else if (corpo !== undefined) {
      opts.headers["content-type"] = "application/json";
      opts.body = JSON.stringify(corpo);
    }
    let r;
    try {
      r = await fetch(rota, opts);
    } catch (e) {
      throw Object.assign(new Error("Sem conexão com o servidor."), { status: 0 });
    }
    let dados = null;
    try { dados = await r.json(); } catch (e) { /* sem corpo */ }
    if (!r.ok) {
      const erro = Object.assign(new Error((dados && dados.erro) || "Erro " + r.status), { status: r.status });
      // sessão caiu → volta para o login (exceto nas próprias rotas de login)
      if ((r.status === 401 || (r.status === 403 && /configura/i.test(erro.message))) && !rota.startsWith("/api/auth/")) {
        window.location.replace("index.html");
      }
      throw erro;
    }
    return dados;
  }
  api.get = (r) => api("GET", r);
  api.post = (r, c) => api("POST", r, c ?? {});
  api.put = (r, c) => api("PUT", r, c ?? {});
  api.del = (r) => api("DELETE", r);
  api.enviar = (r, arquivo) => { const fd = new FormData(); fd.append("arquivo", arquivo); return api("POST", r, fd); };

  // ---------------- Utilitários ----------------
  const Util = {
    el(tag, attrs, ...filhos) {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") e.className = v;
        else if (k === "text") e.textContent = v;
        else if (k === "dataset") Object.assign(e.dataset, v);
        else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? "" : v);
      }
      filhos.flat(Infinity).forEach((f) => {
        if (f === null || f === undefined || f === false || f === "") return;
        e.append(f instanceof Node ? f : document.createTextNode(String(f)));
      });
      return e;
    },
    iniciais(nome) {
      const p = String(nome || "?").split(/\s+/).filter(Boolean);
      return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
    },
    dataHora(ms) {
      if (!ms) return "—";
      const d = new Date(typeof ms === "string" ? ms.replace(" ", "T") : ms);
      return isNaN(d) ? String(ms) : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
    },
    data(iso) {
      if (!iso) return "";
      const [a, m, d] = String(iso).split("-");
      return d && m && a ? `${d}/${m}/${a}` : iso;
    },
    moeda(v) {
      if (v === null || v === undefined || v === "") return "—";
      return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    },
    hoje() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); },
    diasAte(iso) {
      if (!iso) return null;
      return Math.round((Date.parse(iso + "T00:00:00") - Date.parse(Util.hoje() + "T00:00:00")) / 86400000);
    },
    /** "vencido" | "proximo" (até `janela` dias) | "ok" | null */
    situacaoData(iso, janela = 30) {
      const d = Util.diasAte(iso);
      if (d === null) return null;
      return d < 0 ? "vencido" : d <= janela ? "proximo" : "ok";
    },
    tempoRelativo(ms) {
      if (!ms) return "";
      const s = Math.round((Date.now() - ms) / 1000);
      if (s < 60) return "agora";
      if (s < 3600) return `há ${Math.round(s / 60)} min`;
      if (s < 86400) return `há ${Math.round(s / 3600)} h`;
      return `há ${Math.round(s / 86400)} dia(s)`;
    },
    tamanho(bytes) {
      if (bytes < 1024) return bytes + " B";
      if (bytes < 1048576) return (bytes / 1024).toFixed(0) + " KB";
      return (bytes / 1048576).toFixed(1) + " MB";
    },
    /** só permite abrir http/https (defesa extra além da validação do servidor) */
    urlSegura(u) {
      try { const x = new URL(u); return ["http:", "https:"].includes(x.protocol) ? x.href : null; } catch (e) { return null; }
    },
    host(u) { try { return new URL(u).host; } catch (e) { return ""; } },
    normalizar(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); },
    async copiar(texto, aviso = "Copiado!") {
      try { await navigator.clipboard.writeText(texto); Util.toast(aviso); }
      catch (e) { Util.toast("Não foi possível copiar."); }
    },
    baixar(nomeArquivo, conteudo, tipo = "text/plain") {
      const url = URL.createObjectURL(new Blob([conteudo], { type: tipo + ";charset=utf-8" }));
      const a = Util.el("a", { href: url, download: nomeArquivo });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    toast(msg, tipo) {
      let t = document.querySelector(".toast");
      if (!t) { t = Util.el("div", { class: "toast", role: "status", "aria-live": "polite" }); document.body.append(t); }
      t.textContent = msg;
      t.classList.toggle("erro", tipo === "erro");
      t.classList.add("visivel");
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove("visivel"), 3200);
    },
    svg(nome, classe) {
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("viewBox", "0 0 24 24");
      s.setAttribute("fill", "none");
      s.setAttribute("stroke", "currentColor");
      s.setAttribute("stroke-width", "2");
      s.setAttribute("stroke-linecap", "round");
      s.setAttribute("stroke-linejoin", "round");
      s.setAttribute("aria-hidden", "true");
      if (classe) s.setAttribute("class", classe);
      s.innerHTML = ICONES[nome] || ICONES.ponto; // conteúdo fixo do código
      return s;
    }
  };

  const ICONES = {
    ponto: '<circle cx="12" cy="12" r="3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    inicio: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    chamado: '<path d="M4 4h16v12H7l-3 3z"/><path d="M8 9h8M8 12h5"/>',
    servidor: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    contato: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
    admin: '<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
    mais: '<path d="M12 5v14M5 12h14"/>',
    editar: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    lixo: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    copiar: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    externo: '<path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
    terminal: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 9l3 3-3 3M12 15h5"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    telefone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    whatsapp: '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l2-5.5A8.4 8.4 0 1 1 21 11.5z"/>',
    email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
    globo: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    atualizar: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    voltar: '<path d="M15 18l-6-6 6-6"/>',
    chave: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M11.5 11.5L21 2M17 6l3 3M15 8l2 2"/>',
    escudo: '<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/>',
    sair: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
    cadeado: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    usuario: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    calendario: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    clipe: '<path d="M21.4 11l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    arquivo: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    baixar: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    equipamento: '<rect x="2" y="3" width="20" height="13" rx="2"/><path d="M8 21h8M12 16v5"/>',
    documento: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h6M9 9h1"/>',
    rack: '<rect x="4" y="2" width="16" height="20" rx="1.5"/><path d="M7 6h10M7 10h10M7 14h10M7 18h10"/>',
    alerta: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    dinheiro: '<path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    historico: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/>',
    olho: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
    importar: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'
  };

  // ---------------- Componentes ----------------
  const UI = {
    /** Abre um modal. Retorna { fechar, dialog }. */
    modal({ titulo, conteudo, acoes = [], largo = false, enorme = false, aoFechar }) {
      const dlg = Util.el("dialog", { class: "modal" + (largo ? " largo" : "") + (enorme ? " enorme" : "") });
      const fechar = () => { dlg.close(); };
      dlg.addEventListener("close", () => { dlg.remove(); aoFechar && aoFechar(); });
      dlg.addEventListener("click", (e) => { if (e.target === dlg) fechar(); });
      const rodape = Util.el("div", { class: "modal-rodape" },
        acoes.map((a) => Util.el("button", {
          type: a.tipo === "submit" ? "submit" : "button",
          class: a.classe || (a.primaria ? "botao compacto" : "botao-sec"),
          form: a.form || null,
          text: a.texto,
          onclick: a.aoClicar ? (e) => a.aoClicar(e, fechar) : null
        }))
      );
      dlg.append(
        Util.el("div", { class: "modal-topo" },
          Util.el("h2", { text: titulo }),
          Util.el("button", { type: "button", class: "icone-botao", "aria-label": "Fechar", onclick: fechar }, "✕")
        ),
        Util.el("div", { class: "modal-corpo" }, conteudo),
        acoes.length ? rodape : null
      );
      document.body.append(dlg);
      dlg.showModal();
      const foco = dlg.querySelector("input:not([type=checkbox]), textarea, select");
      if (foco) foco.focus();
      return { fechar, dialog: dlg };
    },

    confirmar(mensagem, { titulo = "Confirmar", textoOk = "Confirmar", perigo = false } = {}) {
      return new Promise((resolve) => {
        let ok = false;
        UI.modal({
          titulo,
          conteudo: Util.el("p", { class: "texto-modal", text: mensagem }),
          aoFechar: () => resolve(ok),
          acoes: [
            { texto: "Cancelar", aoClicar: (e, f) => f() },
            { texto: textoOk, classe: perigo ? "botao compacto perigo" : "botao compacto", aoClicar: (e, f) => { ok = true; f(); } }
          ]
        });
      });
    },

    /**
     * Formulário em modal a partir de uma lista de campos.
     * campo: { nome, rotulo, tipo: text|url|email|number|date|password|textarea|select|checkbox|checkboxes|secao, opcoes, vazio, obrig, dica, largura: 'inteira', passo }
     * nome pode ser aninhado ("dados.hostname") → lido/gravado em valores.dados.hostname
     * salvar(dados) → Promise; se lançar erro, a mensagem aparece no topo do formulário.
     */
    formulario({ titulo, campos, valores = {}, salvar, textoSalvar = "Salvar", extraAcoes = [] }) {
      const id = "f" + Math.random().toString(36).slice(2);
      const erro = Util.el("div", { class: "mensagem-erro", role: "alert" });
      const form = Util.el("form", { id, class: "form-grade", novalidate: true });

      const pegar = (obj, nome) => nome.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
      campos.forEach((c) => {
        if (c.tipo === "secao") {
          form.append(Util.el("h3", { class: "secao-form", text: c.rotulo }));
          return;
        }
        const v = pegar(valores, c.nome);
        let entrada;
        if (c.tipo === "textarea") {
          entrada = Util.el("textarea", { name: c.nome, rows: c.linhas || 3, maxlength: c.max || null });
          entrada.value = v ?? "";
        } else if (c.tipo === "select") {
          const opcoes = c.vazio !== undefined ? [["", c.vazio], ...c.opcoes] : c.opcoes;
          entrada = Util.el("select", { name: c.nome },
            opcoes.map(([val, rot]) => Util.el("option", { value: val, text: rot, selected: String(v ?? c.padrao ?? "") === String(val) })));
        } else if (c.tipo === "checkbox") {
          entrada = Util.el("label", { class: "check-linha" },
            Util.el("input", { type: "checkbox", name: c.nome, checked: !!v }), c.textoCheck || c.rotulo);
        } else if (c.tipo === "checkboxes") {
          const marcados = new Set(v || []);
          entrada = Util.el("div", { class: "check-grade" },
            c.opcoes.map(([val, rot]) => Util.el("label", { class: "check-linha" },
              Util.el("input", { type: "checkbox", name: c.nome, value: val, checked: marcados.has(val) }), rot)));
        } else {
          entrada = Util.el("input", {
            type: c.tipo || "text", name: c.nome, placeholder: c.placeholder || null,
            maxlength: c.max || null, min: c.min ?? null, max: c.maxNum ?? null, step: c.passo || null, autocomplete: c.tipo === "password" ? "new-password" : "off"
          });
          entrada.value = v ?? "";
        }
        form.append(Util.el("div", { class: "campo" + (c.largura === "inteira" || c.tipo === "textarea" || c.tipo === "checkboxes" ? " inteira" : "") },
          c.tipo === "checkbox" ? null : Util.el("label", { text: c.rotulo + (c.obrig ? " *" : "") }),
          entrada,
          c.dica ? Util.el("small", { class: "dica", text: c.dica }) : null
        ));
      });

      const ler = () => {
        const d = {};
        const por = (nome, valor) => {
          const partes = nome.split(".");
          let o = d;
          partes.slice(0, -1).forEach((k) => { o = o[k] = o[k] || {}; });
          o[partes[partes.length - 1]] = valor;
        };
        campos.forEach((c) => {
          if (c.tipo === "secao") return;
          const el = form.elements[c.nome];
          if (c.tipo === "checkbox") por(c.nome, el.checked);
          else if (c.tipo === "checkboxes") por(c.nome, [...form.querySelectorAll(`input[name="${c.nome}"]:checked`)].map((x) => x.value));
          else {
            const val = el.value.trim();
            por(c.nome, c.tipo === "number" || c.numerico ? (val === "" ? null : Number(val)) : val);
          }
        });
        return d;
      };

      const m = UI.modal({
        titulo,
        largo: campos.length > 5,
        enorme: !!arguments[0].enorme,
        conteudo: [erro, form],
        acoes: [...extraAcoes, { texto: "Cancelar", aoClicar: (e, f) => f() }, { texto: textoSalvar, tipo: "submit", form: id, primaria: true }]
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        erro.classList.remove("visivel");
        const btn = m.dialog.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          await salvar(ler());
          m.fechar();
        } catch (ex) {
          erro.textContent = ex.message;
          erro.classList.add("visivel");
        } finally {
          btn.disabled = false;
        }
      });
      return m;
    },

    vazio(icone, titulo, texto, acao) {
      return Util.el("div", { class: "vazio" },
        Util.svg(icone),
        Util.el("strong", { text: titulo }),
        texto ? Util.el("p", { text: texto }) : null,
        acao || null
      );
    },

    carregando() {
      return Util.el("div", { class: "carregando" }, Util.el("span", { class: "spinner" }), "Carregando…");
    },

    erro(msg, tentarDeNovo) {
      return Util.el("div", { class: "vazio erro" },
        Util.el("strong", { text: "Não foi possível carregar" }),
        Util.el("p", { text: msg }),
        tentarDeNovo ? Util.el("button", { type: "button", class: "botao-sec", text: "Tentar de novo", onclick: tentarDeNovo }) : null
      );
    },

    botaoIcone(icone, rotulo, aoClicar, classe = "") {
      return Util.el("button", { type: "button", class: "icone-botao " + classe, title: rotulo, "aria-label": rotulo, onclick: aoClicar }, Util.svg(icone));
    },

    selo(texto, cor) {
      return Util.el("span", { class: "selo-inline" + (cor ? " " + cor : ""), text: texto });
    }
  };


  // ---------------- Anexos ----------------
  /**
   * Lista de anexos de um registro com envio e exclusão.
   * opts: { ctx, entidade: contrato|servico|documento|equipamento, id, podeEditar, aoMudar }
   */
  UI.anexos = function ({ ctx, entidade, id, podeEditar, aoMudar }) {
    const base = ctx.rotaUnidade(`anexos/${entidade}/${id}`);
    const lista = Util.el("ul", { class: "lista-anexos" });
    const status = Util.el("small", { class: "dica" });
    const caixa = Util.el("div", { class: "anexos" },
      Util.el("div", { class: "anexos-topo" }, Util.el("strong", {}, Util.svg("clipe"), "Anexos"), status),
      lista
    );

    async function carregar() {
      lista.replaceChildren(Util.el("li", { class: "dica", text: "Carregando…" }));
      try {
        const itens = await api.get(base);
        lista.replaceChildren();
        if (!itens.length) lista.append(Util.el("li", { class: "dica", text: "Nenhum arquivo anexado." }));
        itens.forEach((a) => {
          const url = ctx.rotaUnidade(`anexos/arquivo/${a.id}`);
          lista.append(Util.el("li", {},
            Util.el("a", { href: url, target: "_blank", rel: "noopener", class: "anexo-nome" }, Util.svg("arquivo"), a.nome),
            Util.el("span", { class: "dica", text: `${Util.tamanho(a.tamanho)} · ${Util.dataHora(a.enviadoEm)}${a.enviadoPor ? " · " + a.enviadoPor : ""}` }),
            Util.el("a", { href: url + "?baixar=1", class: "icone-botao", title: "Baixar", "aria-label": "Baixar" }, Util.svg("baixar")),
            podeEditar ? UI.botaoIcone("lixo", "Excluir anexo", async () => {
              if (!(await UI.confirmar(`Excluir o anexo "${a.nome}"?`, { textoOk: "Excluir", perigo: true }))) return;
              try { await api.del(url); Util.toast("Anexo excluído."); carregar(); aoMudar && aoMudar(); }
              catch (e) { Util.toast(e.message, "erro"); }
            }, "perigo") : null
          ));
        });
      } catch (e) {
        lista.replaceChildren(Util.el("li", { class: "dica", text: e.message }));
      }
    }

    if (podeEditar) {
      const entrada = Util.el("input", { type: "file", class: "oculto", accept: ".pdf,.xml,.png,.jpg,.jpeg,.docx,.xlsx,.odt,.ods", multiple: true });
      entrada.addEventListener("change", async () => {
        const arquivos = [...entrada.files];
        entrada.value = "";
        for (const [i, arq] of arquivos.entries()) {
          if (arq.size > 20 * 1024 * 1024) { Util.toast(`"${arq.name}" passa de 20 MB.`, "erro"); continue; }
          status.textContent = `Enviando ${i + 1}/${arquivos.length}…`;
          try { await api.enviar(base, arq); }
          catch (e) { Util.toast(`${arq.name}: ${e.message}`, "erro"); }
        }
        status.textContent = "";
        carregar();
        aoMudar && aoMudar();
      });
      caixa.append(entrada,
        Util.el("button", { type: "button", class: "botao-sec compacto", onclick: () => entrada.click() }, Util.svg("mais"), "Anexar arquivo"),
        Util.el("small", { class: "dica", text: "PDF, XML (NF-e), imagens, Word/Excel/ODF · até 20 MB" })
      );
    }
    carregar();
    return caixa;
  };

  // ---------------- Markdown seguro (sem HTML) ----------------
  // Suporta: # títulos, listas (- / 1.), **negrito**, *itálico*, `código`, [link](https://...), > citação, --- e tabelas simples.
  UI.markdown = function (texto) {
    const raiz = Util.el("div", { class: "markdown" });
    const linhas = String(texto || "").replace(/\r\n/g, "\n").split("\n");
    const inline = (t) => {
      const frag = document.createDocumentFragment();
      const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
      let ultimo = 0, m;
      while ((m = re.exec(t))) {
        if (m.index > ultimo) frag.append(t.slice(ultimo, m.index));
        if (m[2]) frag.append(Util.el("strong", { text: m[2] }));
        else if (m[3]) frag.append(Util.el("em", { text: m[3] }));
        else if (m[4]) frag.append(Util.el("code", { text: m[4] }));
        else if (m[5]) frag.append(Util.el("a", { href: Util.urlSegura(m[6]) || "#", target: "_blank", rel: "noopener noreferrer", text: m[5] }));
        ultimo = re.lastIndex;
      }
      if (ultimo < t.length) frag.append(t.slice(ultimo));
      return frag;
    };
    let lista = null, paragrafo = [], tabela = null;
    const fecharParagrafo = () => {
      if (paragrafo.length) { const p = Util.el("p"); paragrafo.forEach((l, i) => { if (i) p.append(Util.el("br")); p.append(inline(l)); }); raiz.append(p); }
      paragrafo = [];
    };
    const fecharTudo = () => { fecharParagrafo(); lista = null; tabela = null; };
    for (const bruta of linhas) {
      const l = bruta.trimEnd();
      let m;
      if (!l.trim()) { fecharTudo(); continue; }
      if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { fecharTudo(); raiz.append(Util.el("h" + (m[1].length + 1), {}, inline(m[2]))); continue; }
      if (/^-{3,}$/.test(l.trim())) { fecharTudo(); raiz.append(Util.el("hr")); continue; }
      if ((m = /^>\s?(.*)$/.exec(l))) { fecharTudo(); raiz.append(Util.el("blockquote", {}, inline(m[1]))); continue; }
      if (/^\|.*\|$/.test(l.trim())) {
        fecharParagrafo(); lista = null;
        const celulas = l.trim().slice(1, -1).split("|").map((c) => c.trim());
        if (celulas.every((c) => /^:?-{2,}:?$/.test(c))) continue; // linha separadora
        if (!tabela) { tabela = Util.el("table", { class: "tabela compacta" }); raiz.append(Util.el("div", { class: "tabela-caixa" }, tabela)); tabela.append(Util.el("tr", {}, celulas.map((c) => Util.el("th", {}, inline(c))))); }
        else tabela.append(Util.el("tr", {}, celulas.map((c) => Util.el("td", {}, inline(c)))));
        continue;
      }
      if ((m = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(l))) {
        fecharParagrafo(); tabela = null;
        const tipo = /\d/.test(m[1]) ? "ol" : "ul";
        if (!lista || lista.tagName.toLowerCase() !== tipo) { lista = Util.el(tipo); raiz.append(lista); }
        lista.append(Util.el("li", {}, inline(m[2])));
        continue;
      }
      lista = null; tabela = null;
      paragrafo.push(l);
    }
    fecharTudo();
    return raiz;
  };

  // ---------------- Sub-abas ----------------
  UI.subabas = function (lista, atual) {
    return Util.el("div", { class: "subabas" },
      lista.map(([rota, rotulo, contagem]) => Util.el("a", { href: rota, class: "subaba" + (rota === atual ? " ativa" : "") },
        rotulo, contagem !== undefined && contagem !== null ? Util.el("span", { class: "contagem", text: String(contagem) }) : null)));
  };

  /** Indicador de disponibilidade (bolinha + texto) para servidores e links monitorados. */
  UI.statusMonitor = function (m, compacto = false) {
    if (!m) return compacto ? null : Util.el("span", { class: "status-mon nenhum", text: "Não monitorado" });
    const rot = { online: "Online", offline: "Fora do ar", erro: "Erro na checagem", pendente: "Verificando…" }[m.status] || m.status;
    let detalhe = "";
    if (m.status === "online") detalhe = m.latencia != null ? `${m.latencia} ms` : "";
    else if (m.status === "offline") detalhe = m.mudou ? Util.tempoRelativo(m.mudou) : "";
    const titulo = [rot, m.erro, m.disponibilidade != null ? `${m.disponibilidade}% nas últimas 24h` : "", m.checagem ? `checado ${Util.tempoRelativo(m.checagem)}` : ""].filter(Boolean).join(" · ");
    return Util.el("span", { class: `status-mon ${m.status}${compacto ? " compacto" : ""}`, title: titulo },
      Util.el("span", { class: "bolinha" }),
      compacto ? null : Util.el("span", { class: "status-texto" }, Util.el("strong", { text: rot }), detalhe ? Util.el("small", { text: detalhe }) : null)
    );
  };

  /** Barra de percentual (uma série, uma cor). */
  UI.barraPct = function (pct, rotulo) {
    const cor = pct == null ? "" : pct >= 80 ? "ok" : pct >= 50 ? "medio" : "ruim";
    const barra = Util.el("span", { class: "pct-barra " + cor });
    barra.style.width = (pct || 0) + "%";
    return Util.el("div", { class: "pct" }, Util.el("div", { class: "pct-trilho" }, barra), Util.el("span", { class: "pct-valor", text: pct == null ? "—" : `${pct}%` }), rotulo ? Util.el("span", { class: "pct-rotulo", text: rotulo }) : null);
  };

  /** Selo colorido para uma data de vencimento. */
  UI.seloData = function (iso, prefixo = "", janela = 30) {
    if (!iso) return null;
    const sit = Util.situacaoData(iso, janela);
    const cor = sit === "vencido" ? "vermelho" : sit === "proximo" ? "amarelo" : "";
    return UI.selo(`${prefixo}${Util.data(iso)}`, cor);
  };

  async function sair() {
    try { await api.post("/api/auth/sair"); } catch (e) { /* ignora */ }
    window.location.replace("index.html");
  }

  window.Smart = { api, Util, UI, sair, views: {} };
})();
