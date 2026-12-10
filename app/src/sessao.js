// Sessões no servidor + guardas de acesso (autenticação, perfil e unidade).
import { db } from "./db.js";
import { config } from "./config.js";
import { tokenAleatorio, sha256 } from "./seguranca.js";

export const COOKIE = "smart_sessao";

export class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.statusCode = status;
  }
}

// ---------- Sessões ----------
export function criarSessao(reply, req, usuarioId, estagio) {
  const token = tokenAleatorio(32);
  const agora = Date.now();
  const duracao = estagio === "completa" ? config.sessaoHoras * 3600_000 : config.sessaoParcialMinutos * 60_000;
  db.prepare(
    `INSERT INTO sessoes (id_hash, usuario_id, estagio, criada_em, expira_em, ultimo_uso, ip, agente)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sha256(token), usuarioId, estagio, agora, agora + duracao, agora, req.ip, String(req.headers["user-agent"] || "").slice(0, 200));
  reply.setCookie(COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: "auto",
    maxAge: Math.floor(duracao / 1000)
  });
  return token;
}

/** Promove a sessão parcial (senha ok) para completa (2FA ok), trocando o token (evita fixação de sessão). */
export function promoverSessao(reply, req) {
  encerrarSessaoAtual(reply, req, false);
  return criarSessao(reply, req, req.sessao.usuario_id, "completa");
}

export function encerrarSessaoAtual(reply, req, limparCookie = true) {
  const token = req.cookies?.[COOKIE];
  if (token) db.prepare("DELETE FROM sessoes WHERE id_hash = ?").run(sha256(token));
  if (limparCookie) reply.clearCookie(COOKIE, { path: "/" });
}

export function encerrarSessoesDoUsuario(usuarioId, excetoHash = null) {
  db.prepare("DELETE FROM sessoes WHERE usuario_id = ? AND id_hash IS NOT ?").run(usuarioId, excetoHash);
}

export function limparSessoesExpiradas() {
  db.prepare("DELETE FROM sessoes WHERE expira_em < ?").run(Date.now());
}

/** Hook: carrega sessão + usuário a partir do cookie (não bloqueia; quem bloqueia são os guardas). */
export function carregarSessao(req) {
  req.sessao = null;
  req.usuario = null;
  const token = req.cookies?.[COOKIE];
  if (!token) return;
  const hash = sha256(token);
  const s = db.prepare("SELECT * FROM sessoes WHERE id_hash = ?").get(hash);
  if (!s) return;
  const agora = Date.now();
  const inativo = s.estagio === "completa" && agora - s.ultimo_uso > config.inatividadeMinutos * 60_000;
  if (s.expira_em < agora || inativo) {
    db.prepare("DELETE FROM sessoes WHERE id_hash = ?").run(hash);
    return;
  }
  const u = db.prepare("SELECT * FROM usuarios WHERE id = ? AND ativo = 1").get(s.usuario_id);
  if (!u) return;
  if (agora - s.ultimo_uso > 60_000) db.prepare("UPDATE sessoes SET ultimo_uso = ? WHERE id_hash = ?").run(agora, hash);
  req.sessao = { ...s, hash };
  req.usuario = u;
}

// ---------- Unidades permitidas ----------
export function unidadesDoUsuario(u) {
  if (u.perfil === "admin") {
    return db.prepare("SELECT * FROM unidades WHERE ativa = 1 ORDER BY ordem, nome").all();
  }
  return db.prepare(
    `SELECT un.* FROM unidades un
     JOIN usuario_unidades uu ON uu.unidade_id = un.id
     WHERE uu.usuario_id = ? AND un.ativa = 1 ORDER BY un.ordem, un.nome`
  ).all(u.id);
}

export function podeAcessarUnidade(u, unidadeId) {
  return unidadesDoUsuario(u).some((x) => x.id === unidadeId);
}

// ---------- Guardas (preHandler) ----------
export async function exigirLogin(req) {
  if (!req.sessao || req.sessao.estagio !== "completa") throw new ErroHttp(401, "Sessão expirada. Faça login novamente.");
  if (req.usuario.trocar_senha || !req.usuario.totp_ativo) throw new ErroHttp(403, "Conclua a configuração de acesso.");
}

export async function exigirSessaoParcial(req) {
  if (!req.sessao || req.sessao.estagio !== "parcial") throw new ErroHttp(401, "Etapa de login expirada. Entre novamente.");
}

export async function exigirAdmin(req) {
  await exigirLogin(req);
  if (req.usuario.perfil !== "admin") throw new ErroHttp(403, "Acesso restrito a administradores.");
}

/** Para rotas /api/u/:unidade/... — checa acesso à unidade. */
export async function exigirUnidade(req) {
  await exigirLogin(req);
  const id = req.params.unidade;
  if (!id || !podeAcessarUnidade(req.usuario, id)) throw new ErroHttp(403, "Você não tem acesso a esta unidade.");
  req.unidadeId = id;
}

/** Perfis que podem criar/editar/excluir conteúdo. */
export function exigirEscrita(req) {
  if (!["admin", "tecnico"].includes(req.usuario.perfil)) throw new ErroHttp(403, "Seu perfil é somente leitura.");
}

// ---------- Limite de tentativas por IP (memória) ----------
const tentativas = new Map();
export function limitarPorIp(req, chave, max = 10, janelaMs = 5 * 60_000) {
  const k = `${chave}:${req.ip}`;
  const agora = Date.now();
  const lista = (tentativas.get(k) || []).filter((t) => agora - t < janelaMs);
  if (lista.length >= max) throw new ErroHttp(429, "Muitas tentativas. Aguarde alguns minutos e tente novamente.");
  lista.push(agora);
  tentativas.set(k, lista);
}
setInterval(() => {
  const agora = Date.now();
  for (const [k, v] of tentativas) if (!v.some((t) => agora - t < 15 * 60_000)) tentativas.delete(k);
}, 10 * 60_000).unref();
