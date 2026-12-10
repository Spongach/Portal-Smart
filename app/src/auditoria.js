// Trilha de auditoria: quem fez o quê, quando, de onde.
// Não registra senhas, códigos 2FA nem conteúdo sensível — só a ação e o alvo.
import { db } from "./db.js";
import { config } from "./config.js";

let _inserir = null;
const inserir = () => (_inserir ??= db.prepare(
  `INSERT INTO auditoria (quando, usuario_id, usuario, ip, acao, unidade_id, alvo, detalhe)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
));

/**
 * @param {object} req  requisição Fastify (para IP e usuário logado)
 * @param {string} acao ex.: "login.sucesso", "link.criar"
 * @param {object} [extra] { unidade, alvo, detalhe, usuario }
 */
export function auditar(req, acao, extra = {}) {
  const u = extra.usuario || req?.usuario || null;
  try {
    inserir().run(
      Date.now(),
      u?.id ?? null,
      u?.usuario ?? extra.usuarioTexto ?? null,
      req?.ip ?? null,
      acao,
      extra.unidade ?? null,
      extra.alvo != null ? String(extra.alvo).slice(0, 200) : null,
      extra.detalhe != null ? String(extra.detalhe).slice(0, 1000) : null
    );
  } catch (e) {
    console.error("[auditoria] falha ao registrar", e.message);
  }
}

/** Expurgo LGPD: remove registros mais antigos que o prazo de retenção. */
export function expurgarAuditoria() {
  const limite = Date.now() - config.auditoriaDias * 86400_000;
  const r = db.prepare("DELETE FROM auditoria WHERE quando < ?").run(limite);
  if (r.changes) console.log(`[auditoria] ${r.changes} registros expurgados (retenção ${config.auditoriaDias} dias)`);
}
