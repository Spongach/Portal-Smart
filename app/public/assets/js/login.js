(function () {
  "use strict";
  const { api, Util } = window.Smart;
  const $ = (id) => document.getElementById(id);

  $("ano").textContent = new Date().getFullYear();
  const erro = $("erro");
  let codigosAtuais = [];

  const ETAPAS = {
    login: "etapa-login",
    validar_2fa: "etapa-2fa",
    trocar_senha: "etapa-senha",
    cadastrar_2fa: "etapa-cadastro-2fa",
    codigos: "etapa-codigos"
  };

  function mostrarErro(msg) {
    erro.textContent = msg;
    erro.classList.add("visivel");
  }
  function limparErro() { erro.classList.remove("visivel"); }

  async function irPara(proximo, dados = {}) {
    limparErro();
    if (proximo === "concluido") {
      if (dados.codigosRecuperacao) return irPara("codigos", dados);
      return entrarNoPortal(dados.unidadeAtual);
    }
    document.querySelectorAll(".etapa").forEach((e) => e.classList.add("oculto"));
    const etapa = $(ETAPAS[proximo] || ETAPAS.login);
    etapa.classList.remove("oculto");

    if (proximo === "cadastrar_2fa") await carregarQr();
    if (proximo === "codigos") mostrarCodigos(dados.codigosRecuperacao, dados.unidadeAtual);

    const foco = etapa.querySelector("input:not([type=checkbox])");
    if (foco) setTimeout(() => foco.focus(), 30);
  }

  async function entrarNoPortal(unidadeAtual) {
    if (unidadeAtual === undefined) {
      try { unidadeAtual = (await api.get("/api/me")).unidadeAtual; } catch (e) { unidadeAtual = null; }
    }
    window.location.replace(unidadeAtual ? "portal.html" : "unidade.html");
  }

  /** Envia o formulário com botão em estado de carregamento. */
  function aoEnviar(formId, fn) {
    const form = $(formId);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      limparErro();
      const btn = form.querySelector('button[type="submit"]');
      const texto = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Aguarde…";
      try {
        await fn(form);
      } catch (ex) {
        mostrarErro(ex.message);
        if (ex.status === 401 && formId !== "form-login") setTimeout(() => irPara("login"), 1500);
      } finally {
        btn.disabled = false;
        btn.textContent = texto;
      }
    });
  }

  // ---------- mostrar/ocultar senha ----------
  document.querySelectorAll(".ver-senha").forEach((b) => b.addEventListener("click", () => {
    const alvo = $(b.dataset.alvo);
    const mostrar = alvo.type === "password";
    alvo.type = mostrar ? "text" : "password";
    b.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
  }));

  document.querySelectorAll("[data-voltar]").forEach((b) => b.addEventListener("click", async () => {
    try { await api.post("/api/auth/sair"); } catch (e) { /* ignora */ }
    irPara("login");
  }));

  // só números nos campos de código
  document.querySelectorAll(".codigo-otp").forEach((i) => i.addEventListener("input", () => {
    i.value = i.value.replace(/\D/g, "").slice(0, 6);
    if (i.value.length === 6) i.form.requestSubmit();
  }));

  // ---------- Etapa: login ----------
  aoEnviar("form-login", async () => {
    const r = await api.post("/api/auth/login", { usuario: $("usuario").value, senha: $("senha").value });
    $("senha").value = "";
    await irPara(r.proximo, r);
  });

  // ---------- Etapa: validar 2FA ----------
  let usandoRecuperacao = false;
  $("alternar-recuperacao").addEventListener("click", () => {
    usandoRecuperacao = !usandoRecuperacao;
    $("campo-codigo").classList.toggle("oculto", usandoRecuperacao);
    $("campo-recuperacao").classList.toggle("oculto", !usandoRecuperacao);
    $("alternar-recuperacao").textContent = usandoRecuperacao ? "Usar o código do app autenticador" : "Perdi o celular — usar código de recuperação";
    (usandoRecuperacao ? $("codigo-recuperacao") : $("codigo-2fa")).focus();
  });

  aoEnviar("form-2fa", async () => {
    const corpo = usandoRecuperacao ? { recuperacao: $("codigo-recuperacao").value } : { codigo: $("codigo-2fa").value };
    try {
      const r = await api.post("/api/auth/2fa/validar", corpo);
      if (r.codigosRestantes !== undefined) {
        Util.toast(`Código de recuperação aceito. Restam ${r.codigosRestantes}.`);
      }
      await irPara(r.proximo, r);
    } finally {
      $("codigo-2fa").value = "";
    }
  });

  // ---------- Etapa: trocar senha ----------
  function conferirRequisitos() {
    const s = $("nova-senha").value;
    const c = $("confirma-senha").value;
    const regras = {
      tamanho: s.length >= 10,
      letra: /[a-zA-Z]/.test(s),
      numero: /[0-9]/.test(s),
      igual: s.length > 0 && s === c
    };
    Object.entries(regras).forEach(([k, ok]) => document.querySelector(`[data-req="${k}"]`).classList.toggle("ok", ok));
    return Object.values(regras).every(Boolean);
  }
  $("nova-senha").addEventListener("input", conferirRequisitos);
  $("confirma-senha").addEventListener("input", conferirRequisitos);

  aoEnviar("form-senha", async () => {
    if (!conferirRequisitos()) throw new Error("A senha ainda não atende aos requisitos.");
    const r = await api.post("/api/auth/trocar-senha", { novaSenha: $("nova-senha").value });
    $("nova-senha").value = $("confirma-senha").value = "";
    Util.toast("Senha definida com sucesso.");
    await irPara(r.proximo, r);
  });

  // ---------- Etapa: cadastrar 2FA ----------
  async function carregarQr() {
    try {
      const r = await api.get("/api/auth/2fa/configurar");
      $("qr-img").src = r.qr;
      $("qr-segredo").textContent = r.segredo;
      $("qr-conta").textContent = `${r.emissor} (${r.conta})`;
    } catch (ex) {
      mostrarErro(ex.message);
    }
  }
  $("copiar-segredo").addEventListener("click", () => Util.copiar($("qr-segredo").textContent.replace(/\s/g, ""), "Chave copiada."));

  aoEnviar("form-ativar-2fa", async () => {
    try {
      const r = await api.post("/api/auth/2fa/ativar", { codigo: $("codigo-ativar").value });
      await irPara(r.proximo, r);
    } finally {
      $("codigo-ativar").value = "";
    }
  });

  // ---------- Etapa: códigos de recuperação ----------
  let unidadeAposCodigos = null;
  function mostrarCodigos(codigos, unidadeAtual) {
    codigosAtuais = codigos || [];
    unidadeAposCodigos = unidadeAtual ?? null;
    $("codigos-grade").replaceChildren(...codigosAtuais.map((c) => Util.el("code", { text: c })));
  }
  const textoCodigos = () =>
    "Portal Smart — códigos de recuperação do 2FA\n" +
    "Cada código funciona uma única vez. Guarde em local seguro.\n\n" +
    codigosAtuais.join("\n") + "\n";
  $("copiar-codigos").addEventListener("click", () => Util.copiar(textoCodigos(), "Códigos copiados."));
  $("baixar-codigos").addEventListener("click", () => Util.baixar("portal-smart-codigos-recuperacao.txt", textoCodigos()));
  $("guardei").addEventListener("change", (e) => { $("continuar-codigos").disabled = !e.target.checked; });
  $("continuar-codigos").addEventListener("click", () => entrarNoPortal(unidadeAposCodigos));

  // ---------- Início: retoma de onde parou ----------
  api.get("/api/auth/estado")
    .then((r) => (r.proximo === "concluido" ? entrarNoPortal() : irPara(r.proximo)))
    .catch(() => irPara("login"));
})();
