// Login em etapas: senha → (2FA) → (trocar senha) → (cadastrar 2FA) → sessão completa.
import QRCode from "qrcode";
import { db, transacao } from "../db.js";
import { config } from "../config.js";
import { auditar } from "../auditoria.js";
import {
  conferirSenha, gastarTempoSenha, hashSenha, validarPoliticaSenha,
  gerarSegredoTotp, verificarTotp, uriOtpAuth, cifrar, decifrar,
  gerarCodigosRecuperacao, normalizarCodigoRecuperacao, sha256
} from "../seguranca.js";
import {
  ErroHttp, criarSessao, promoverSessao, encerrarSessaoAtual, encerrarSessoesDoUsuario,
  exigirSessaoParcial, limitarPorIp, unidadesDoUsuario
} from "../sessao.js";

const MAX_FALHAS_2FA = 5;

/** Qual é a próxima etapa do login para este usuário/sessão. */
function proximaEtapa(u, s) {
  if (u.totp_ativo && !s.fator2_ok) return "validar_2fa";
  if (u.trocar_senha) return "trocar_senha";
  if (!u.totp_ativo) return "cadastrar_2fa";
  return "concluido";
}

/** Recarrega usuário/sessão e, se tudo estiver ok, promove a sessão para completa. */
function avancar(req, reply, extra = {}) {
  const u = db.prepare("SELECT * FROM usuarios WHERE id = ?").get(req.usuario.id);
  const s = db.prepare("SELECT * FROM sessoes WHERE id_hash = ?").get(req.sessao.hash);
  const proximo = proximaEtapa(u, s);
  if (proximo !== "concluido") return { proximo, ...extra };

  promoverSessao(reply, req);
  db.prepare("UPDATE usuarios SET ultimo_login = ?, falhas_login = 0 WHERE id = ?").run(Date.now(), u.id);
  auditar(req, "login.sucesso", { usuario: u });
  const unidades = unidadesDoUsuario(u);
  const ultima = unidades.find((x) => x.id === u.ultima_unidade) ? u.ultima_unidade : null;
  return { proximo: "concluido", unidadeAtual: ultima, ...extra };
}

function registrarFalha2fa(req, reply, motivo) {
  const falhas = req.sessao.falhas_2fa + 1;
  auditar(req, "2fa.falha", { detalhe: motivo });
  if (falhas >= MAX_FALHAS_2FA) {
    encerrarSessaoAtual(reply, req);
    db.prepare("UPDATE usuarios SET falhas_login = falhas_login + 1 WHERE id = ?").run(req.usuario.id);
    throw new ErroHttp(401, "Muitos códigos incorretos. Faça login novamente.");
  }
  db.prepare("UPDATE sessoes SET falhas_2fa = ? WHERE id_hash = ?").run(falhas, req.sessao.hash);
  throw new ErroHttp(400, "Código inválido. Confira o app autenticador e tente de novo.");
}

export default async function rotasAuth(app) {
  // ---------- Etapa 1: usuário e senha ----------
  app.post("/api/auth/login", async (req, reply) => {
    limitarPorIp(req, "login", config.limiteLoginIp);
    const usuario = String(req.body?.usuario || "").trim().toLowerCase();
    const senha = String(req.body?.senha || "");
    const generico = new ErroHttp(401, "Usuário ou senha incorretos.");
    if (!usuario || !senha || usuario.length > 64 || senha.length > 128) throw generico;

    const u = db.prepare("SELECT * FROM usuarios WHERE usuario = ?").get(usuario);
    if (!u) {
      gastarTempoSenha(senha);
      auditar(req, "login.falha", { usuarioTexto: usuario, detalhe: "usuário inexistente" });
      throw generico;
    }
    if (u.bloqueado_ate && u.bloqueado_ate > Date.now()) {
      auditar(req, "login.bloqueado", { usuario: u });
      const min = Math.ceil((u.bloqueado_ate - Date.now()) / 60000);
      throw new ErroHttp(423, `Conta bloqueada por excesso de tentativas. Tente novamente em ${min} min.`);
    }
    if (!conferirSenha(senha, u.senha_hash) || !u.ativo) {
      const falhas = u.falhas_login + 1;
      if (falhas >= config.maxFalhasLogin) {
        db.prepare("UPDATE usuarios SET falhas_login = 0, bloqueado_ate = ? WHERE id = ?")
          .run(Date.now() + config.bloqueioMinutos * 60_000, u.id);
        auditar(req, "login.conta_bloqueada", { usuario: u });
      } else {
        db.prepare("UPDATE usuarios SET falhas_login = ? WHERE id = ?").run(falhas, u.id);
      }
      auditar(req, "login.falha", { usuario: u, detalhe: u.ativo ? "senha incorreta" : "usuário inativo" });
      throw generico;
    }

    db.prepare("UPDATE usuarios SET falhas_login = 0, bloqueado_ate = NULL WHERE id = ?").run(u.id);
    criarSessao(reply, req, u.id, "parcial");
    return { proximo: proximaEtapa(u, { fator2_ok: 0 }), nome: u.nome };
  });

  // Estado da etapa atual (para quando a página é recarregada no meio do login)
  app.get("/api/auth/estado", async (req) => {
    if (!req.sessao) return { proximo: "login" };
    if (req.sessao.estagio === "completa") return { proximo: "concluido" };
    return { proximo: proximaEtapa(req.usuario, req.sessao), nome: req.usuario.nome };
  });

  // ---------- Etapa: validar 2FA (usuário já tem 2FA) ----------
  app.post("/api/auth/2fa/validar", { preHandler: exigirSessaoParcial }, async (req, reply) => {
    limitarPorIp(req, "2fa", config.limiteLoginIp);
    const u = req.usuario;
    if (proximaEtapa(u, req.sessao) !== "validar_2fa") throw new ErroHttp(409, "Etapa inválida.");

    const recuperacao = normalizarCodigoRecuperacao(req.body?.recuperacao);
    if (recuperacao) {
      const linha = db.prepare("SELECT id FROM codigos_recuperacao WHERE usuario_id = ? AND hash = ? AND usado_em IS NULL")
        .get(u.id, sha256(recuperacao));
      if (!linha) registrarFalha2fa(req, reply, "código de recuperação inválido");
      db.prepare("UPDATE codigos_recuperacao SET usado_em = ? WHERE id = ?").run(Date.now(), linha.id);
      const restantes = db.prepare("SELECT COUNT(*) AS n FROM codigos_recuperacao WHERE usuario_id = ? AND usado_em IS NULL").get(u.id).n;
      auditar(req, "2fa.recuperacao_usada", { detalhe: `restam ${restantes}` });
      db.prepare("UPDATE sessoes SET fator2_ok = 1 WHERE id_hash = ?").run(req.sessao.hash);
      return avancar(req, reply, { codigosRestantes: restantes });
    }

    const passo = verificarTotp(decifrar(u.totp_segredo_cif), req.body?.codigo, u.totp_ultimo_passo);
    if (passo === null) registrarFalha2fa(req, reply, "código TOTP inválido");
    db.prepare("UPDATE usuarios SET totp_ultimo_passo = ? WHERE id = ?").run(passo, u.id);
    db.prepare("UPDATE sessoes SET fator2_ok = 1 WHERE id_hash = ?").run(req.sessao.hash);
    return avancar(req, reply);
  });

  // ---------- Etapa: trocar senha (primeiro acesso ou senha resetada) ----------
  app.post("/api/auth/trocar-senha", { preHandler: exigirSessaoParcial }, async (req, reply) => {
    const u = req.usuario;
    if (proximaEtapa(u, req.sessao) !== "trocar_senha") throw new ErroHttp(409, "Etapa inválida.");
    const nova = String(req.body?.novaSenha || "");
    const erro = validarPoliticaSenha(nova, u.usuario);
    if (erro) throw new ErroHttp(400, erro);
    if (conferirSenha(nova, u.senha_hash)) throw new ErroHttp(400, "A nova senha precisa ser diferente da atual.");
    db.prepare("UPDATE usuarios SET senha_hash = ?, trocar_senha = 0, atualizado_em = ? WHERE id = ?")
      .run(hashSenha(nova), Date.now(), u.id);
    encerrarSessoesDoUsuario(u.id, req.sessao.hash);
    auditar(req, "senha.trocada", { detalhe: "troca obrigatória no login" });
    return avancar(req, reply);
  });

  // ---------- Etapa: cadastrar 2FA ----------
  app.get("/api/auth/2fa/configurar", { preHandler: exigirSessaoParcial }, async (req) => {
    const u = req.usuario;
    if (proximaEtapa(u, req.sessao) !== "cadastrar_2fa") throw new ErroHttp(409, "Etapa inválida.");
    let segredo;
    if (req.sessao.totp_pendente_cif) {
      segredo = decifrar(req.sessao.totp_pendente_cif); // mantém o mesmo QR se a página recarregar
    } else {
      segredo = gerarSegredoTotp();
      db.prepare("UPDATE sessoes SET totp_pendente_cif = ? WHERE id_hash = ?").run(cifrar(segredo), req.sessao.hash);
    }
    const uri = uriOtpAuth(segredo, u.usuario);
    const qr = await QRCode.toDataURL(uri, { errorCorrectionLevel: "M", margin: 1, width: 220 });
    return { qr, segredo: segredo.match(/.{1,4}/g).join(" "), emissor: config.totpEmissor, conta: u.usuario };
  });

  app.post("/api/auth/2fa/ativar", { preHandler: exigirSessaoParcial }, async (req, reply) => {
    limitarPorIp(req, "2fa", config.limiteLoginIp);
    const u = req.usuario;
    if (proximaEtapa(u, req.sessao) !== "cadastrar_2fa" || !req.sessao.totp_pendente_cif) throw new ErroHttp(409, "Etapa inválida.");
    const segredo = decifrar(req.sessao.totp_pendente_cif);
    const passo = verificarTotp(segredo, req.body?.codigo);
    if (passo === null) registrarFalha2fa(req, reply, "código inválido no cadastro");

    const codigos = gerarCodigosRecuperacao();
    transacao(() => {
      db.prepare("UPDATE usuarios SET totp_segredo_cif = ?, totp_ativo = 1, totp_ultimo_passo = ?, atualizado_em = ? WHERE id = ?")
        .run(cifrar(segredo), passo, Date.now(), u.id);
      db.prepare("DELETE FROM codigos_recuperacao WHERE usuario_id = ?").run(u.id);
      const ins = db.prepare("INSERT INTO codigos_recuperacao (usuario_id, hash) VALUES (?, ?)");
      codigos.forEach((c) => ins.run(u.id, sha256(normalizarCodigoRecuperacao(c))));
      db.prepare("UPDATE sessoes SET totp_pendente_cif = NULL, fator2_ok = 1 WHERE id_hash = ?").run(req.sessao.hash);
    });
    auditar(req, "2fa.ativado");
    return avancar(req, reply, { codigosRecuperacao: codigos });
  });

  // ---------- Sair ----------
  app.post("/api/auth/sair", async (req, reply) => {
    if (req.usuario) auditar(req, "logout");
    encerrarSessaoAtual(reply, req);
    return { ok: true };
  });
}
