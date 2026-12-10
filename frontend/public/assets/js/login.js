(function () {
  "use strict";
  const { Auth, Unidade } = window.Smart;

  // Já logado? Pula direto para a próxima etapa.
  const existente = Auth.sessao();
  if (existente) {
    window.location.replace(Unidade.atual(existente.usuario) ? "portal.html" : "unidade.html");
    return;
  }

  document.getElementById("ano").textContent = new Date().getFullYear();

  const form = document.getElementById("form-login");
  const erro = document.getElementById("erro");
  const senha = document.getElementById("senha");
  const btn = document.getElementById("btn-entrar");

  document.getElementById("ver-senha").addEventListener("click", (e) => {
    const mostrar = senha.type === "password";
    senha.type = mostrar ? "text" : "password";
    e.currentTarget.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    erro.classList.remove("visivel");
    btn.disabled = true;
    btn.textContent = "Entrando…";

    const r = Auth.entrar(
      document.getElementById("usuario").value,
      senha.value,
      document.getElementById("lembrar").checked
    );

    if (!r.ok) {
      erro.textContent = r.erro;
      erro.classList.add("visivel");
      btn.disabled = false;
      btn.textContent = "Entrar";
      senha.value = "";
      senha.focus();
      return;
    }

    // Primeiro acesso (sem unidade salva) → obriga a escolher.
    window.location.replace(Unidade.atual(r.sessao.usuario) ? "portal.html" : "unidade.html");
  });
})();
