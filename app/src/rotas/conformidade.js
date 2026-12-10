// Conformidade documental (LGPD e Norma Padi): requisitos × documentos vigentes + evidências automáticas.
import { db } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { podeVerClassificacao } from "../permissoes.js";
import { ErroHttp, exigirUnidade, exigirAdmin, exigirLogin } from "../sessao.js";

const hojeISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const CAMPOS_REQ = {
  norma: { tipo: "enum", valores: ["lgpd", "padi", "interno"], obrig: true, rotulo: "Norma" },
  codigo: { tipo: "texto", obrig: true, max: 30, rotulo: "Código" },
  titulo: { tipo: "texto", obrig: true, max: 200, rotulo: "Título" },
  referencia: { tipo: "texto", max: 120, rotulo: "Referência" },
  descricao: { tipo: "texto", max: 1000, rotulo: "Descrição" },
  ordem: { tipo: "inteiro", min: 0, max: 999, padrao: 0, rotulo: "Ordem" }
};

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/** Calcula a situação de cada requisito para a unidade. */
export function calcularConformidade(unidadeId, usuario) {
  const hoje = hojeISO();
  const requisitos = db.prepare("SELECT * FROM requisitos WHERE ativo = 1 ORDER BY norma, ordem, codigo").all();
  const vinculos = db.prepare(
    `SELECT dr.requisito_id, d.id, d.codigo, d.titulo, d.status, d.versao, d.proxima_revisao, d.classificacao
     FROM documento_requisitos dr JOIN documentos d ON d.id = dr.documento_id
     WHERE d.unidade_id = ? OR d.unidade_id IS NULL`
  ).all(unidadeId);

  const itens = requisitos.map((r) => {
    const docs = vinculos.filter((v) => v.requisito_id === r.id);
    const emDia = (d) => d.status === "vigente" && (!d.proxima_revisao || d.proxima_revisao >= hoje);
    let status = "pendente";
    if (docs.some(emDia)) status = "atendido";
    else if (docs.some((d) => d.status === "vigente")) status = "revisao_vencida";
    else if (docs.some((d) => d.status === "rascunho" || d.status === "revisao")) status = "em_andamento";
    return {
      ...r,
      status,
      documentos: docs.map((d) => podeVerClassificacao(usuario, d.classificacao)
        ? { id: d.id, codigo: d.codigo, titulo: d.titulo, status: d.status, versao: d.versao, proxima_revisao: d.proxima_revisao }
        : { id: null, titulo: "(documento restrito)", status: d.status })
    };
  });

  const resumo = {};
  for (const norma of ["lgpd", "padi", "interno"]) {
    const lista = itens.filter((i) => i.norma === norma);
    if (!lista.length) continue;
    const atendidos = lista.filter((i) => i.status === "atendido").length;
    resumo[norma] = { total: lista.length, atendidos, percentual: pct(atendidos, lista.length) };
  }
  const geralTotal = itens.length;
  const geralOk = itens.filter((i) => i.status === "atendido").length;

  // ---------- evidências automáticas ----------
  const ev = [];
  const emDiaCampo = (cat, campo, rotulo, requisito) => {
    const linhas = db.prepare(
      `SELECT json_extract(dados, '$.${campo}') AS d FROM equipamentos WHERE unidade_id = ? AND categoria = ? AND status != 'baixado'`
    ).all(unidadeId, cat);
    if (!linhas.length) return;
    const comData = linhas.filter((l) => l.d);
    const ok = comData.filter((l) => l.d >= hoje).length;
    ev.push({ rotulo, requisito, ok, total: linhas.length, semData: linhas.length - comData.length, percentual: pct(ok, linhas.length) });
  };
  emDiaCampo("medico", "proxima_preventiva", "Equipamentos médicos com preventiva em dia", "PADI-TI-05");
  emDiaCampo("medico", "proxima_calibracao", "Equipamentos médicos com calibração em dia", "PADI-TI-05");
  emDiaCampo("medico", "proximo_controle_qualidade", "Equipamentos médicos com controle de qualidade em dia", "PADI-TI-05");
  emDiaCampo("nobreak", "proxima_troca_baterias", "Nobreaks com baterias dentro do prazo", "PADI-TI-04");

  const contratos = db.prepare(
    `SELECT (SELECT COUNT(*) FROM anexos a WHERE a.entidade = 'contrato' AND a.entidade_id = c.id) AS anexos
     FROM contratos c WHERE (c.unidade_id = ? OR c.unidade_id IS NULL) AND (c.fim IS NULL OR c.fim >= ? OR c.renovacao_automatica = 1)`
  ).all(unidadeId, hoje);
  if (contratos.length) {
    const ok = contratos.filter((c) => c.anexos > 0).length;
    ev.push({ rotulo: "Contratos vigentes com documento anexado", requisito: "PADI-TI-06 · LGPD-08", ok, total: contratos.length, percentual: pct(ok, contratos.length) });
  }
  const servicos = db.prepare(
    `SELECT (SELECT COUNT(*) FROM anexos a WHERE a.entidade = 'servico' AND a.entidade_id = s.id) AS anexos
     FROM servicos s WHERE s.unidade_id = ? AND s.valor > 0 AND s.data >= date('now', '-365 days')`
  ).all(unidadeId);
  if (servicos.length) {
    const ok = servicos.filter((s) => s.anexos > 0).length;
    ev.push({ rotulo: "Serviços pagos no último ano com nota fiscal anexada", requisito: "PADI-TI-06", ok, total: servicos.length, percentual: pct(ok, servicos.length) });
  }
  const docs = db.prepare(
    `SELECT proxima_revisao FROM documentos WHERE (unidade_id = ? OR unidade_id IS NULL) AND status = 'vigente' AND categoria != 'norma'`
  ).all(unidadeId);
  if (docs.length) {
    const ok = docs.filter((d) => !d.proxima_revisao || d.proxima_revisao >= hoje).length;
    ev.push({ rotulo: "Documentos vigentes com revisão em dia", requisito: "PADI-TI-01", ok, total: docs.length, percentual: pct(ok, docs.length) });
  }
  const auditoria30d = db.prepare("SELECT COUNT(*) AS n FROM auditoria WHERE quando > ?").get(Date.now() - 30 * 86400_000).n;
  ev.push({ rotulo: "Trilha de auditoria ativa (registros nos últimos 30 dias)", requisito: "PADI-TI-08 · LGPD-04", ok: auditoria30d, total: null, percentual: auditoria30d > 0 ? 100 : 0 });

  return { requisitos: itens, resumo, geral: { total: geralTotal, atendidos: geralOk, percentual: pct(geralOk, geralTotal) }, evidencias: ev };
}

export default async function rotasConformidade(app) {
  app.get("/api/u/:unidade/conformidade", { preHandler: exigirUnidade }, async (req) => calcularConformidade(req.unidadeId, req.usuario));

  app.get("/api/requisitos", { preHandler: exigirLogin }, async () =>
    db.prepare("SELECT id, norma, codigo, titulo, referencia FROM requisitos WHERE ativo = 1 ORDER BY norma, ordem, codigo").all()
  );

  app.post("/api/admin/requisitos", { preHandler: exigirAdmin }, async (req, reply) => {
    const d = validar(req.body, CAMPOS_REQ);
    if (db.prepare("SELECT 1 FROM requisitos WHERE codigo = ?").get(d.codigo)) throw new ErroHttp(409, "Já existe um requisito com esse código.");
    const r = db.prepare("INSERT INTO requisitos (norma, codigo, titulo, referencia, descricao, ordem) VALUES (?, ?, ?, ?, ?, ?)")
      .run(d.norma, d.codigo, d.titulo, d.referencia, d.descricao, d.ordem);
    auditar(req, "requisito.criar", { alvo: `${d.codigo} ${d.titulo}` });
    reply.code(201);
    return db.prepare("SELECT * FROM requisitos WHERE id = ?").get(r.lastInsertRowid);
  });

  app.put("/api/admin/requisitos/:id", { preHandler: exigirAdmin }, async (req) => {
    const atual = db.prepare("SELECT * FROM requisitos WHERE id = ?").get(idNumerico(req.params.id));
    if (!atual) throw new ErroHttp(404, "Requisito não encontrado.");
    const d = validar(req.body, CAMPOS_REQ);
    const dup = db.prepare("SELECT 1 FROM requisitos WHERE codigo = ? AND id != ?").get(d.codigo, atual.id);
    if (dup) throw new ErroHttp(409, "Já existe um requisito com esse código.");
    db.prepare("UPDATE requisitos SET norma = ?, codigo = ?, titulo = ?, referencia = ?, descricao = ?, ordem = ? WHERE id = ?")
      .run(d.norma, d.codigo, d.titulo, d.referencia, d.descricao, d.ordem, atual.id);
    auditar(req, "requisito.editar", { alvo: `${d.codigo} ${d.titulo}` });
    return db.prepare("SELECT * FROM requisitos WHERE id = ?").get(atual.id);
  });

  app.delete("/api/admin/requisitos/:id", { preHandler: exigirAdmin }, async (req) => {
    const atual = db.prepare("SELECT * FROM requisitos WHERE id = ?").get(idNumerico(req.params.id));
    if (!atual) throw new ErroHttp(404, "Requisito não encontrado.");
    db.prepare("UPDATE requisitos SET ativo = 0 WHERE id = ?").run(atual.id); // mantém o histórico de vínculos
    auditar(req, "requisito.desativar", { alvo: `${atual.codigo} ${atual.titulo}` });
    return { ok: true };
  });
}
