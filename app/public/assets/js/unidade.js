(function () {
  "use strict";
  const { api, Util, sair } = window.Smart;
  const $ = (id) => document.getElementById(id);

  const grade = $("grade-unidades");
  const btn = $("btn-continuar");
  let unidades = [];
  let escolhida = null;

  function marcar(id) {
    escolhida = id;
    grade.querySelectorAll(".unidade-opcao").forEach((b) => {
      const sel = b.dataset.id === id;
      b.classList.toggle("selecionada", sel);
      b.setAttribute("aria-checked", sel ? "true" : "false");
    });
    const u = unidades.find((x) => x.id === id);
    btn.disabled = !u;
    btn.textContent = u ? "Entrar em " + u.nome : "Selecione uma unidade";
  }

  async function continuar() {
    if (!escolhida) return;
    btn.disabled = true;
    try {
      await api.put("/api/me/unidade", { unidade: escolhida });
      window.location.replace("portal.html");
    } catch (e) {
      $("erro").textContent = e.message;
      $("erro").classList.add("visivel");
      btn.disabled = false;
    }
  }

  btn.addEventListener("click", continuar);
  $("btn-sair").addEventListener("click", sair);

  api.get("/api/me").then((me) => {
    $("nome-usuario").textContent = me.usuario.nome.split(" ")[0];
    unidades = me.unidades;
    if (!unidades.length) {
      grade.replaceChildren(Util.el("p", { class: "aviso-demo", text: "Seu usuário ainda não tem acesso a nenhuma unidade. Peça a um administrador para liberar." }));
      return;
    }
    unidades.forEach((u) => {
      grade.append(Util.el("button", {
        type: "button", class: "unidade-opcao", role: "radio", "aria-checked": "false",
        dataset: { id: u.id },
        onclick: () => marcar(u.id),
        ondblclick: () => { marcar(u.id); continuar(); }
      },
        Util.el("span", { class: "unidade-sigla", text: u.sigla }),
        Util.el("span", { class: "unidade-info" }, Util.el("strong", { text: u.nome }), Util.el("span", { text: u.cidade }))
      ));
    });
    if (me.unidadeAtual) marcar(me.unidadeAtual);
    else if (unidades.length === 1) marcar(unidades[0].id);
  }).catch(() => { /* api() já redireciona para o login */ });
})();
