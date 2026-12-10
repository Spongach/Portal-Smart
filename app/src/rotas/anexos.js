// Anexos (contratos, notas fiscais, documentos, laudos de equipamentos).
// Arquivos ficam em DATA_DIR/anexos com nome aleatório; o nome original só existe no banco.
// Tipo do arquivo é conferido pelo conteúdo (assinatura), não só pela extensão.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db } from "../db.js";
import { config } from "../config.js";
import { auditar } from "../auditoria.js";
import { idNumerico } from "../validacao.js";
import { podeVerClassificacao } from "../permissoes.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";

export const TAMANHO_MAXIMO = 20 * 1024 * 1024; // 20 MB
const DIR = path.join(config.dataDir, "anexos");
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });

const zip = (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const TIPOS = {
  pdf: { mime: "application/pdf", ok: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-", inline: true },
  png: { mime: "image/png", ok: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47, inline: true },
  jpg: { mime: "image/jpeg", ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, inline: true },
  jpeg: { mime: "image/jpeg", ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, inline: true },
  xml: { mime: "application/xml", ok: (b) => /^﻿?\s*</.test(b.subarray(0, 200).toString("utf8")) },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ok: zip },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ok: zip },
  odt: { mime: "application/vnd.oasis.opendocument.text", ok: zip },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", ok: zip }
};
export const EXTENSOES_ACEITAS = Object.keys(TIPOS);

// A quem cada anexo pode pertencer e como checar o acesso ao "pai"
const ENTIDADES = {
  contrato: { tabela: "contratos", global: true },
  servico: { tabela: "servicos", global: false },
  documento: { tabela: "documentos", global: true, visivel: (u, row) => podeVerClassificacao(u, row.classificacao) },
  equipamento: { tabela: "equipamentos", global: false }
};

function carregarPai(req, entidade, id, escrita = false) {
  const cfg = ENTIDADES[entidade];
  if (!cfg) throw new ErroHttp(404, "Tipo de anexo inválido.");
  const row = db.prepare(`SELECT * FROM ${cfg.tabela} WHERE id = ?`).get(idNumerico(id));
  const daUnidade = row && (row.unidade_id === req.unidadeId || (cfg.global && row.unidade_id === null));
  if (!daUnidade || (cfg.visivel && !cfg.visivel(req.usuario, row))) throw new ErroHttp(404, "Registro não encontrado.");
  if (escrita) {
    exigirEscrita(req);
    if (row.unidade_id === null && req.usuario.perfil !== "admin") {
      throw new ErroHttp(403, "Somente administradores alteram itens compartilhados com todas as unidades.");
    }
  }
  return row;
}

function nomeSeguro(nome) {
  const base = path.basename(String(nome || "arquivo")).replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_").trim();
  return (base || "arquivo").slice(0, 150);
}

const caminhoDe = (arquivo) => path.join(DIR, arquivo.slice(0, 2), arquivo);

function apagarArquivo(arquivo) {
  try { fs.unlinkSync(caminhoDe(arquivo)); } catch { /* já não existe */ }
}

/** Remove os anexos de um registro excluído. */
export function removerAnexosDe(entidade, id) {
  const lista = db.prepare("SELECT arquivo FROM anexos WHERE entidade = ? AND entidade_id = ?").all(entidade, id);
  db.prepare("DELETE FROM anexos WHERE entidade = ? AND entidade_id = ?").run(entidade, id);
  lista.forEach((a) => apagarArquivo(a.arquivo));
}

/** Limpa anexos cujo registro foi apagado em cascata (ex.: fornecedor excluído → contratos). */
export function limparAnexosOrfaos() {
  let total = 0;
  for (const [entidade, cfg] of Object.entries(ENTIDADES)) {
    const orfaos = db.prepare(
      `SELECT a.id, a.arquivo FROM anexos a WHERE a.entidade = ? AND NOT EXISTS (SELECT 1 FROM ${cfg.tabela} t WHERE t.id = a.entidade_id)`
    ).all(entidade);
    orfaos.forEach((a) => { db.prepare("DELETE FROM anexos WHERE id = ?").run(a.id); apagarArquivo(a.arquivo); });
    total += orfaos.length;
  }
  if (total) console.log(`[anexos] ${total} anexo(s) órfão(s) removido(s)`);
}

const publico = (a) => ({
  id: a.id, nome: a.nome_original, tipo: a.tipo_mime, tamanho: a.tamanho,
  enviadoEm: a.enviado_em, enviadoPor: a.enviado_por_nome || null
});

export default async function rotasAnexos(app) {
  const base = "/api/u/:unidade/anexos";

  app.get(`${base}/:entidade/:id`, { preHandler: exigirUnidade }, async (req) => {
    const pai = carregarPai(req, req.params.entidade, req.params.id);
    return db.prepare(
      `SELECT a.*, u.nome AS enviado_por_nome FROM anexos a LEFT JOIN usuarios u ON u.id = a.enviado_por
       WHERE a.entidade = ? AND a.entidade_id = ? ORDER BY a.enviado_em DESC`
    ).all(req.params.entidade, pai.id).map(publico);
  });

  app.post(`${base}/:entidade/:id`, { preHandler: exigirUnidade }, async (req, reply) => {
    const pai = carregarPai(req, req.params.entidade, req.params.id, true);
    const qtd = db.prepare("SELECT COUNT(*) AS n FROM anexos WHERE entidade = ? AND entidade_id = ?").get(req.params.entidade, pai.id).n;
    if (qtd >= 30) throw new ErroHttp(400, "Limite de 30 anexos por registro.");

    const arq = await req.file({ limits: { fileSize: TAMANHO_MAXIMO, files: 1 } });
    if (!arq) throw new ErroHttp(400, "Nenhum arquivo enviado.");
    let buf;
    try {
      buf = await arq.toBuffer();
    } catch (e) {
      throw new ErroHttp(413, "Arquivo maior que 20 MB.");
    }
    const nome = nomeSeguro(arq.filename);
    const ext = path.extname(nome).slice(1).toLowerCase();
    const tipo = TIPOS[ext];
    if (!tipo) throw new ErroHttp(400, `Tipo não permitido. Aceitos: ${EXTENSOES_ACEITAS.join(", ")}.`);
    if (!buf.length) throw new ErroHttp(400, "Arquivo vazio.");
    if (!tipo.ok(buf)) throw new ErroHttp(400, "O conteúdo do arquivo não corresponde à extensão.");

    const arquivo = crypto.randomBytes(16).toString("hex");
    fs.mkdirSync(path.dirname(caminhoDe(arquivo)), { recursive: true, mode: 0o700 });
    fs.writeFileSync(caminhoDe(arquivo), buf, { mode: 0o600, flag: "wx" });
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    const r = db.prepare(
      `INSERT INTO anexos (entidade, entidade_id, nome_original, arquivo, tipo_mime, tamanho, sha256, enviado_por, enviado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(req.params.entidade, pai.id, nome, arquivo, tipo.mime, buf.length, sha, req.usuario.id, Date.now());
    auditar(req, "anexo.enviar", { unidade: pai.unidade_id ?? "todas", alvo: `${req.params.entidade} #${pai.id}`, detalhe: `${nome} (${buf.length} bytes, sha256 ${sha.slice(0, 16)}…)` });
    reply.code(201);
    return publico(db.prepare("SELECT * FROM anexos WHERE id = ?").get(r.lastInsertRowid));
  });

  function carregarAnexo(req, escrita) {
    const a = db.prepare("SELECT * FROM anexos WHERE id = ?").get(idNumerico(req.params.anexo));
    if (!a) throw new ErroHttp(404, "Anexo não encontrado.");
    const pai = carregarPai(req, a.entidade, a.entidade_id, escrita);
    return { a, pai };
  }

  app.get(`${base}/arquivo/:anexo`, { preHandler: exigirUnidade }, async (req, reply) => {
    const { a, pai } = carregarAnexo(req, false);
    const caminho = caminhoDe(a.arquivo);
    if (!fs.existsSync(caminho)) throw new ErroHttp(410, "O arquivo não está mais disponível no servidor.");
    auditar(req, "anexo.baixar", { unidade: pai.unidade_id ?? "todas", alvo: `${a.entidade} #${a.entidade_id}`, detalhe: a.nome_original });
    const ext = path.extname(a.nome_original).slice(1).toLowerCase();
    const inline = TIPOS[ext]?.inline && req.query?.baixar !== "1";
    const ascii = a.nome_original.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
    reply.semCsp = inline; // visualizador de PDF do navegador não convive com a CSP das páginas
    reply
      .header("Content-Type", a.tipo_mime)
      .header("Content-Length", a.tamanho)
      .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.nome_original)}`)
      .header("Cache-Control", "private, no-store");
    return reply.send(fs.createReadStream(caminho));
  });

  app.delete(`${base}/arquivo/:anexo`, { preHandler: exigirUnidade }, async (req) => {
    const { a, pai } = carregarAnexo(req, true);
    db.prepare("DELETE FROM anexos WHERE id = ?").run(a.id);
    apagarArquivo(a.arquivo);
    auditar(req, "anexo.excluir", { unidade: pai.unidade_id ?? "todas", alvo: `${a.entidade} #${a.entidade_id}`, detalhe: a.nome_original });
    return { ok: true };
  });
}
