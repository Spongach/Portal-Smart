// Racks de rede por unidade, com montagem por posição (U).
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";

export const TIPOS_ITEM = ["switch", "patch-panel", "roteador", "firewall", "servidor", "storage", "nobreak", "dio", "organizador", "bandeja", "regua", "dvr-nvr", "outro"];

const CAMPOS_RACK = {
  nome: { tipo: "texto", obrig: true, max: 80, rotulo: "Nome" },
  local: { tipo: "texto", max: 120, rotulo: "Local" },
  altura_u: { tipo: "inteiro", obrig: true, min: 1, max: 60, rotulo: "Altura (U)" },
  tipo: { tipo: "enum", valores: ["parede", "piso", "aberto"], padrao: "parede", rotulo: "Tipo" },
  observacao: { tipo: "texto", max: 1000, rotulo: "Observação" }
};

const CAMPOS_ITEM = {
  nome: { tipo: "texto", obrig: true, max: 80, rotulo: "Nome" },
  tipo: { tipo: "enum", valores: TIPOS_ITEM, padrao: "outro", rotulo: "Tipo" },
  u_inicio: { tipo: "inteiro", obrig: true, min: 1, max: 60, rotulo: "Posição (U inicial)" },
  altura_u: { tipo: "inteiro", obrig: true, min: 1, max: 20, rotulo: "Altura (U)" },
  servidor_id: { tipo: "inteiro", min: 1, rotulo: "Servidor vinculado" },
  portas: { tipo: "inteiro", min: 0, max: 512, rotulo: "Portas" },
  observacao: { tipo: "texto", max: 500, rotulo: "Observação" }
};

function rackDaUnidade(req, id = req.params.rack) {
  const r = db.prepare("SELECT * FROM racks WHERE id = ? AND unidade_id = ?").get(idNumerico(id), req.unidadeId);
  if (!r) throw new ErroHttp(404, "Rack não encontrado.");
  return r;
}

/** Garante que o item cabe no rack e não sobrepõe outro item. */
function conferirEspaco(rack, d, ignorarId = null) {
  const topo = d.u_inicio + d.altura_u - 1;
  if (topo > rack.altura_u) throw new ErroHttp(400, `O item ocuparia até a ${topo}U, mas o rack tem ${rack.altura_u}U.`);
  const conflito = db.prepare(
    `SELECT nome, u_inicio, altura_u FROM rack_itens
     WHERE rack_id = ? AND id IS NOT ? AND u_inicio <= ? AND (u_inicio + altura_u - 1) >= ?`
  ).get(rack.id, ignorarId, topo, d.u_inicio);
  if (conflito) {
    throw new ErroHttp(409, `Espaço ocupado por "${conflito.nome}" (${conflito.u_inicio}U–${conflito.u_inicio + conflito.altura_u - 1}U).`);
  }
}

function conferirServidor(req, d) {
  if (d.servidor_id == null) return;
  const ok = db.prepare("SELECT 1 FROM servidores WHERE id = ? AND unidade_id = ?").get(d.servidor_id, req.unidadeId);
  if (!ok) throw new ErroHttp(400, "Servidor vinculado inválido para esta unidade.");
}

const ocupacao = (rackId) => db.prepare("SELECT COALESCE(SUM(altura_u), 0) AS u FROM rack_itens WHERE rack_id = ?").get(rackId).u;

export default async function rotasRacks(app) {
  const base = "/api/u/:unidade/racks";

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    return db.prepare(
      `SELECT r.*, (SELECT COALESCE(SUM(altura_u), 0) FROM rack_itens i WHERE i.rack_id = r.id) AS u_ocupadas,
              (SELECT COUNT(*) FROM rack_itens i WHERE i.rack_id = r.id) AS qtd_itens
       FROM racks r WHERE r.unidade_id = ? ORDER BY r.nome COLLATE NOCASE`
    ).all(req.unidadeId);
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const d = validar(req.body, CAMPOS_RACK);
    const agora = Date.now();
    const r = db.prepare(
      `INSERT INTO racks (unidade_id, nome, local, altura_u, tipo, observacao, criado_por, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(req.unidadeId, d.nome, d.local, d.altura_u, d.tipo, d.observacao, req.usuario.id, agora, agora);
    auditar(req, "rack.criar", { unidade: req.unidadeId, alvo: `#${r.lastInsertRowid} ${d.nome}`, detalhe: `${d.altura_u}U` });
    reply.code(201);
    return db.prepare("SELECT * FROM racks WHERE id = ?").get(r.lastInsertRowid);
  });

  app.get(`${base}/:rack`, { preHandler: exigirUnidade }, async (req) => {
    const rack = rackDaUnidade(req);
    const itens = db.prepare(
      `SELECT i.*, s.nome AS servidor_nome, s.ip AS servidor_ip FROM rack_itens i
       LEFT JOIN servidores s ON s.id = i.servidor_id WHERE i.rack_id = ? ORDER BY i.u_inicio DESC`
    ).all(rack.id);
    return { rack, itens };
  });

  app.put(`${base}/:rack`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const rack = rackDaUnidade(req);
    const d = validar(req.body, CAMPOS_RACK);
    const maisAlto = db.prepare("SELECT MAX(u_inicio + altura_u - 1) AS topo FROM rack_itens WHERE rack_id = ?").get(rack.id).topo || 0;
    if (d.altura_u < maisAlto) throw new ErroHttp(400, `Há itens até a ${maisAlto}U. Reposicione-os antes de diminuir o rack.`);
    db.prepare("UPDATE racks SET nome = ?, local = ?, altura_u = ?, tipo = ?, observacao = ?, atualizado_em = ? WHERE id = ?")
      .run(d.nome, d.local, d.altura_u, d.tipo, d.observacao, Date.now(), rack.id);
    auditar(req, "rack.editar", { unidade: req.unidadeId, alvo: `#${rack.id} ${d.nome}` });
    return db.prepare("SELECT * FROM racks WHERE id = ?").get(rack.id);
  });

  app.delete(`${base}/:rack`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const rack = rackDaUnidade(req);
    db.prepare("DELETE FROM racks WHERE id = ?").run(rack.id);
    auditar(req, "rack.excluir", { unidade: req.unidadeId, alvo: `#${rack.id} ${rack.nome}` });
    return { ok: true };
  });

  // ---------- itens montados ----------
  app.post(`${base}/:rack/itens`, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const rack = rackDaUnidade(req);
    const d = validar(req.body, CAMPOS_ITEM);
    conferirServidor(req, d);
    const agora = Date.now();
    const id = transacao(() => {
      conferirEspaco(rack, d);
      return db.prepare(
        `INSERT INTO rack_itens (rack_id, nome, tipo, u_inicio, altura_u, servidor_id, portas, observacao, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(rack.id, d.nome, d.tipo, d.u_inicio, d.altura_u, d.servidor_id, d.portas, d.observacao, agora, agora).lastInsertRowid;
    });
    auditar(req, "rack.item_adicionar", { unidade: req.unidadeId, alvo: `${rack.nome} / ${d.nome}`, detalhe: `${d.u_inicio}U (+${d.altura_u}U)` });
    reply.code(201);
    return { item: db.prepare("SELECT * FROM rack_itens WHERE id = ?").get(id), u_ocupadas: ocupacao(rack.id) };
  });

  app.put(`${base}/:rack/itens/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const rack = rackDaUnidade(req);
    const item = db.prepare("SELECT * FROM rack_itens WHERE id = ? AND rack_id = ?").get(idNumerico(req.params.id), rack.id);
    if (!item) throw new ErroHttp(404, "Item não encontrado.");
    const d = validar(req.body, CAMPOS_ITEM);
    conferirServidor(req, d);
    transacao(() => {
      conferirEspaco(rack, d, item.id);
      db.prepare("UPDATE rack_itens SET nome = ?, tipo = ?, u_inicio = ?, altura_u = ?, servidor_id = ?, portas = ?, observacao = ?, atualizado_em = ? WHERE id = ?")
        .run(d.nome, d.tipo, d.u_inicio, d.altura_u, d.servidor_id, d.portas, d.observacao, Date.now(), item.id);
    });
    auditar(req, "rack.item_editar", { unidade: req.unidadeId, alvo: `${rack.nome} / ${d.nome}`, detalhe: item.u_inicio !== d.u_inicio ? `${item.u_inicio}U → ${d.u_inicio}U` : null });
    return db.prepare("SELECT * FROM rack_itens WHERE id = ?").get(item.id);
  });

  app.delete(`${base}/:rack/itens/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const rack = rackDaUnidade(req);
    const item = db.prepare("SELECT * FROM rack_itens WHERE id = ? AND rack_id = ?").get(idNumerico(req.params.id), rack.id);
    if (!item) throw new ErroHttp(404, "Item não encontrado.");
    db.prepare("DELETE FROM rack_itens WHERE id = ?").run(item.id);
    auditar(req, "rack.item_remover", { unidade: req.unidadeId, alvo: `${rack.nome} / ${item.nome}` });
    return { ok: true };
  });
}
