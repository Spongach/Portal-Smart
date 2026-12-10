/* ==========================================================
   Núcleo do portal: sessão, unidade ativa e utilidades.

   ATENÇÃO — FASE 1 (protótipo de interface):
   A autenticação aqui é SIMULADA no navegador. Ela serve apenas
   para validar o fluxo de telas. NÃO há segurança real nesta fase.
   Na fase 2 a função `Auth.entrar` passa a redirecionar para o
   Keycloak (OIDC) e a sessão passa a ser validada no backend.
   ========================================================== */
(function () {
  "use strict";

  const CFG = window.SMART_CONFIG;
  const CHAVE_SESSAO = "smart.sessao";
  const prefixoUnidade = (usuario) => "smart.unidade." + usuario;

  // ---------- armazenamento seguro (navegadores com storage bloqueado) ----------
  const Store = {
    get(area, chave) {
      try { return JSON.parse(area.getItem(chave)); } catch (e) { return null; }
    },
    set(area, chave, valor) {
      try { area.setItem(chave, JSON.stringify(valor)); return true; } catch (e) { return false; }
    },
    del(area, chave) {
      try { area.removeItem(chave); } catch (e) { /* ignora */ }
    }
  };

  // ---------- Autenticação (simulada) ----------
  const Auth = {
    /**
     * Fase 1: aceita qualquer usuário com senha de 4+ caracteres.
     * Fase 2: substituir por redirecionamento OIDC (Keycloak).
     */
    entrar(usuario, senha, lembrar) {
      usuario = (usuario || "").trim().toLowerCase();
      if (!usuario || !senha) return { ok: false, erro: "Informe usuário e senha." };
      if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) return { ok: false, erro: "Usuário inválido. Use letras, números, ponto, hífen ou _." };
      if (senha.length < 4) return { ok: false, erro: "Usuário ou senha incorretos." };

      const agora = Date.now();
      const sessao = {
        usuario,
        nome: Util.nomeExibicao(usuario),
        criadaEm: agora,
        expiraEm: agora + CFG.sessaoMinutos * 60 * 1000
      };
      // "Lembrar" = mantém após fechar o navegador; senão, só nesta aba.
      Store.del(localStorage, CHAVE_SESSAO);
      Store.del(sessionStorage, CHAVE_SESSAO);
      Store.set(lembrar ? localStorage : sessionStorage, CHAVE_SESSAO, sessao);
      return { ok: true, sessao };
    },

    sessao() {
      const s = Store.get(sessionStorage, CHAVE_SESSAO) || Store.get(localStorage, CHAVE_SESSAO);
      if (!s) return null;
      if (Date.now() > s.expiraEm) { Auth.sair(false); return null; }
      return s;
    },

    sair(redirecionar = true) {
      Store.del(sessionStorage, CHAVE_SESSAO);
      Store.del(localStorage, CHAVE_SESSAO);
      if (redirecionar) window.location.replace("index.html");
    },

    /** Garante que há sessão; senão volta para o login. */
    exigir() {
      const s = Auth.sessao();
      if (!s) { window.location.replace("index.html"); return null; }
      return s;
    }
  };

  // ---------- Unidade ativa (por usuário) ----------
  const Unidade = {
    lista: CFG.unidades,

    porId(id) { return CFG.unidades.find((u) => u.id === id) || null; },

    atual(usuario) {
      const id = Store.get(localStorage, prefixoUnidade(usuario));
      return Unidade.porId(id);
    },

    definir(usuario, id) {
      if (!Unidade.porId(id)) return false;
      return Store.set(localStorage, prefixoUnidade(usuario), id);
    }
  };

  // ---------- Utilidades ----------
  const Util = {
    nomeExibicao(usuario) {
      return usuario
        .split(/[._-]/)
        .filter(Boolean)
        .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
        .join(" ");
    },
    iniciais(nome) {
      const partes = nome.split(" ").filter(Boolean);
      return ((partes[0] || "?")[0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
    },
    /** Cria elementos sem innerHTML para evitar XSS com dados cadastrados. */
    el(tag, attrs = {}, ...filhos) {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "class") e.className = v;
        else if (k === "text") e.textContent = v;
        else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v);
      }
      filhos.flat().forEach((f) => e.append(f instanceof Node ? f : document.createTextNode(f)));
      return e;
    },
    toast(msg) {
      let t = document.querySelector(".toast");
      if (!t) { t = Util.el("div", { class: "toast", role: "status" }); document.body.append(t); }
      t.textContent = msg;
      t.classList.add("visivel");
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove("visivel"), 2600);
    }
  };

  window.Smart = { CFG, Auth, Unidade, Util };
})();
