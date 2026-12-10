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
    if (corpo !== undefined) {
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
    calendario: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'
  };

  // ---------------- Componentes ----------------
  const UI = {
    /** Abre um modal. Retorna { fechar, dialog }. */
    modal({ titulo, conteudo, acoes = [], largo = false, aoFechar }) {
      const dlg = Util.el("dialog", { class: "modal" + (largo ? " largo" : "") });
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
     * campo: { nome, rotulo, tipo: text|url|email|number|date|textarea|select|checkbox|checkboxes, opcoes, obrig, dica, largura: 'inteira' }
     * salvar(dados) → Promise; se lançar erro, a mensagem aparece no topo do formulário.
     */
    formulario({ titulo, campos, valores = {}, salvar, textoSalvar = "Salvar", extraAcoes = [] }) {
      const id = "f" + Math.random().toString(36).slice(2);
      const erro = Util.el("div", { class: "mensagem-erro", role: "alert" });
      const form = Util.el("form", { id, class: "form-grade", novalidate: true });

      campos.forEach((c) => {
        const v = valores[c.nome];
        let entrada;
        if (c.tipo === "textarea") {
          entrada = Util.el("textarea", { name: c.nome, rows: c.linhas || 3, maxlength: c.max || null });
          entrada.value = v ?? "";
        } else if (c.tipo === "select") {
          entrada = Util.el("select", { name: c.nome },
            c.opcoes.map(([val, rot]) => Util.el("option", { value: val, text: rot, selected: String(v ?? c.padrao ?? "") === String(val) })));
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
            maxlength: c.max || null, min: c.min ?? null, max: c.maxNum ?? null, autocomplete: "off"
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
        campos.forEach((c) => {
          if (c.tipo === "checkbox") d[c.nome] = form.elements[c.nome].checked;
          else if (c.tipo === "checkboxes") d[c.nome] = [...form.querySelectorAll(`input[name="${c.nome}"]:checked`)].map((x) => x.value);
          else {
            const val = form.elements[c.nome].value.trim();
            d[c.nome] = c.tipo === "number" ? (val === "" ? null : Number(val)) : val;
          }
        });
        return d;
      };

      const m = UI.modal({
        titulo,
        largo: campos.length > 5,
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

  async function sair() {
    try { await api.post("/api/auth/sair"); } catch (e) { /* ignora */ }
    window.location.replace("index.html");
  }

  window.Smart = { api, Util, UI, sair, views: {} };
})();
