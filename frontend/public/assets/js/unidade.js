(function () {
  "use strict";
  const { Auth, Unidade, Util } = window.Smart;

  const sessao = Auth.exigir();
  if (!sessao) return;

  document.getElementById("nome-usuario").textContent = sessao.nome.split(" ")[0];

  const grade = document.getElementById("grade-unidades");
  const btn = document.getElementById("btn-continuar");
  const atual = Unidade.atual(sessao.usuario);
  let escolhida = atual ? atual.id : null;

  function marcar(id) {
    escolhida = id;
    grade.querySelectorAll(".unidade-opcao").forEach((b) => {
      const sel = b.dataset.id === id;
      b.classList.toggle("selecionada", sel);
      b.setAttribute("aria-checked", sel ? "true" : "false");
    });
    const u = Unidade.porId(id);
    btn.disabled = !u;
    btn.textContent = u ? "Entrar em " + u.nome : "Selecione uma unidade";
  }

  Unidade.lista.forEach((u) => {
    const opcao = Util.el("button", {
      type: "button",
      class: "unidade-opcao",
      role: "radio",
      "aria-checked": "false",
      "data-id": u.id,
      onclick: () => marcar(u.id),
      ondblclick: () => { marcar(u.id); continuar(); }
    },
      Util.el("span", { class: "unidade-sigla", text: u.sigla }),
      Util.el("span", { class: "unidade-info" },
        Util.el("strong", { text: u.nome }),
        Util.el("span", { text: u.cidade })
      )
    );
    grade.append(opcao);
  });

  if (escolhida) marcar(escolhida);

  function continuar() {
    if (!escolhida) return;
    Unidade.definir(sessao.usuario, escolhida);
    window.location.replace("portal.html");
  }

  btn.addEventListener("click", continuar);
  document.getElementById("btn-sair").addEventListener("click", () => Auth.sair());
})();
