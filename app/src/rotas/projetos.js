// Projetos e tarefas (kanban) por unidade.
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";

export const COLUNAS = ["a_fazer", "fazendo", "revisao", "concluido"];

const CAMPOS_PROJETO = {
  nome: { tipo: "texto", obrig: true, max: 120, rotulo: "Nome" },
  descricao: { tipo: "texto", max: 2000, rotulo: "Descrição" },
  responsavel: { tipo: "texto", max: 80, rotulo: "Responsável" },
  prazo: { tipo: "data", rotulo: "Prazo" },
  status: { tipo: "enum", valores: ["planejado", "andamento", "pausado", "concluido"], padrao: "planejado", rotulo: "Status" }
};

const CAMPOS_TAREFA = {
  titulo: { tipo: "texto", obrig: true, max: 150, rotulo: "Título" },
  descricao: { tipo: "texto", max: 2000, rotulo: "Descrição" },
  coluna: { tipo: "enum", valores: COLUNAS, padrao: "a_fazer", rotulo: "Coluna" },
  responsavel: { tipo: "texto", max: 80, rotulo: "Responsável" },
  prazo: { tipo: "data", rotulo: "Prazo" },
  prioridade: { tipo: "enum", valores: ["baixa", "media", "alta"], padrao: "media", rotulo: "Prioridade" }
};

function projetoDaUnidade(req, id = req.params.projeto) {
  const p = db.prepare("SELECT * FROM projetos WHERE id = ? AND unidade_id = ?").get(idNumerico(id), req.unidadeId);
  if (!p) throw new ErroHttp(404, "Projeto não encontrado.");
  return p;
}

function tarefaDoProjeto(projetoId, id) {
  const t = db.prepare("SELECT * FROM tarefas WHERE id = ? AND projeto_id = ?").get(idNumerico(id), projetoId);
  if (!t) throw new ErroHttp(404, "Tarefa não encontrada.");
  return t;
}

/** Reposiciona a tarefa na coluna destino, antes da tarefa `antesDe` (ou no fim). */
function posicionar(projetoId, tarefaId, coluna, antesDe) {
  const ids = db.prepare("SELECT id FROM tarefas WHERE projeto_id = ? AND coluna = ? AND id != ? ORDER BY ordem, id")
    .all(projetoId, coluna, tarefaId).map((x) => x.id);
  const pos = antesDe ? ids.indexOf(Number(antesDe)) : -1;
  ids.splice(pos >= 0 ? pos : ids.length, 0, tarefaId);
  const upd = db.prepare("UPDATE tarefas SET coluna = ?, ordem = ?, atualizado_em = ? WHERE id = ?");
  const agora = Date.now();
  ids.forEach((id, i) => upd.run(coluna, i, agora, id));
}

export default async function rotasProjetos(app) {
  const base = "/api/u/:unidade/projetos";

  // Lista com progresso
  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    return db.prepare(
      `SELECT p.*,
         (SELECT COUNT(*) FROM tarefas t WHERE t.projeto_id = p.id) AS total_tarefas,
         (SELECT COUNT(*) FROM tarefas t WHERE t.projeto_id = p.id AND t.coluna = 'concluido') AS tarefas_concluidas
       FROM projetos p WHERE p.unidade_id = ?
       ORDER BY CASE p.status WHEN 'andamento' THEN 0 WHEN 'planejado' THEN 1 WHEN 'pausado' THEN 2 ELSE 3 END,
                p.prazo IS NULL, p.prazo, p.nome COLLATE NOCASE`
    ).all(req.unidadeId);
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const d = validar(req.body, CAMPOS_PROJETO);
    const agora = Date.now();
    const r = db.prepare(
      `INSERT INTO projetos (unidade_id, nome, descricao, responsavel, prazo, status, criado_por, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(req.unidadeId, d.nome, d.descricao, d.responsavel, d.prazo, d.status, req.usuario.id, agora, agora);
    auditar(req, "projeto.criar", { unidade: req.unidadeId, alvo: `#${r.lastInsertRowid} ${d.nome}` });
    reply.code(201);
    return db.prepare("SELECT * FROM projetos WHERE id = ?").get(r.lastInsertRowid);
  });

  // Projeto + quadro
  app.get(`${base}/:projeto`, { preHandler: exigirUnidade }, async (req) => {
    const p = projetoDaUnidade(req);
    const tarefas = db.prepare("SELECT * FROM tarefas WHERE projeto_id = ? ORDER BY ordem, id").all(p.id);
    return { projeto: p, colunas: COLUNAS, tarefas };
  });

  app.put(`${base}/:projeto`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    const d = validar(req.body, CAMPOS_PROJETO);
    db.prepare("UPDATE projetos SET nome = ?, descricao = ?, responsavel = ?, prazo = ?, status = ?, atualizado_em = ? WHERE id = ?")
      .run(d.nome, d.descricao, d.responsavel, d.prazo, d.status, Date.now(), p.id);
    auditar(req, "projeto.editar", { unidade: req.unidadeId, alvo: `#${p.id} ${d.nome}` });
    return db.prepare("SELECT * FROM projetos WHERE id = ?").get(p.id);
  });

  app.delete(`${base}/:projeto`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    db.prepare("DELETE FROM projetos WHERE id = ?").run(p.id);
    auditar(req, "projeto.excluir", { unidade: req.unidadeId, alvo: `#${p.id} ${p.nome}` });
    return { ok: true };
  });

  // ---------- Tarefas ----------
  app.post(`${base}/:projeto/tarefas`, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    const d = validar(req.body, CAMPOS_TAREFA);
    const agora = Date.now();
    const ordem = db.prepare("SELECT COALESCE(MAX(ordem), -1) + 1 AS o FROM tarefas WHERE projeto_id = ? AND coluna = ?").get(p.id, d.coluna).o;
    const r = db.prepare(
      `INSERT INTO tarefas (projeto_id, titulo, descricao, coluna, responsavel, prazo, prioridade, ordem, criado_por, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(p.id, d.titulo, d.descricao, d.coluna, d.responsavel, d.prazo, d.prioridade, ordem, req.usuario.id, agora, agora);
    auditar(req, "tarefa.criar", { unidade: req.unidadeId, alvo: `projeto #${p.id} / tarefa #${r.lastInsertRowid} ${d.titulo}` });
    reply.code(201);
    return db.prepare("SELECT * FROM tarefas WHERE id = ?").get(r.lastInsertRowid);
  });

  app.put(`${base}/:projeto/tarefas/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    const t = tarefaDoProjeto(p.id, req.params.id);
    const d = validar(req.body, CAMPOS_TAREFA);
    transacao(() => {
      db.prepare("UPDATE tarefas SET titulo = ?, descricao = ?, responsavel = ?, prazo = ?, prioridade = ?, atualizado_em = ? WHERE id = ?")
        .run(d.titulo, d.descricao, d.responsavel, d.prazo, d.prioridade, Date.now(), t.id);
      if (d.coluna !== t.coluna) posicionar(p.id, t.id, d.coluna, null);
    });
    auditar(req, "tarefa.editar", { unidade: req.unidadeId, alvo: `projeto #${p.id} / tarefa #${t.id} ${d.titulo}` });
    return db.prepare("SELECT * FROM tarefas WHERE id = ?").get(t.id);
  });

  // Arrastar e soltar no kanban
  app.put(`${base}/:projeto/tarefas/:id/mover`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    const t = tarefaDoProjeto(p.id, req.params.id);
    const coluna = String(req.body?.coluna || "");
    if (!COLUNAS.includes(coluna)) throw new ErroHttp(400, "Coluna inválida.");
    const antesDe = req.body?.antesDe ? idNumerico(req.body.antesDe) : null;
    transacao(() => posicionar(p.id, t.id, coluna, antesDe));
    if (coluna !== t.coluna) auditar(req, "tarefa.mover", { unidade: req.unidadeId, alvo: `tarefa #${t.id} ${t.titulo}`, detalhe: `${t.coluna} → ${coluna}` });
    return db.prepare("SELECT * FROM tarefas WHERE projeto_id = ? ORDER BY ordem, id").all(p.id);
  });

  app.delete(`${base}/:projeto/tarefas/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const p = projetoDaUnidade(req);
    const t = tarefaDoProjeto(p.id, req.params.id);
    db.prepare("DELETE FROM tarefas WHERE id = ?").run(t.id);
    auditar(req, "tarefa.excluir", { unidade: req.unidadeId, alvo: `tarefa #${t.id} ${t.titulo}` });
    return { ok: true };
  });
}
