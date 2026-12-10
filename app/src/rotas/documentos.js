// Documentação controlada: políticas, POPs, SLAs internos, requisitos da Norma Padi (CBR), LGPD...
// Controle de documentos: código, versão, status, aprovação, próxima revisão e histórico de versões.
// Classificação da informação define quem pode ver (interno / restrito / confidencial).
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { classificacoesVisiveis, podeVerClassificacao } from "../permissoes.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";
import { removerAnexosDe } from "./anexos.js";

export const CATEGORIAS_DOC = [
  "politica", "diretriz", "pop", "sla", "plano", "padi", "lgpd", "registro", "manual", "modelo", "norma", "outro"
];

const CAMPOS = {
  codigo: { tipo: "texto", max: 30, rotulo: "Código" },
  titulo: { tipo: "texto", obrig: true, max: 200, rotulo: "Título" },
  categoria: { tipo: "enum", valores: CATEGORIAS_DOC, obrig: true, rotulo: "Categoria" },
  referencia: { tipo: "texto", max: 200, rotulo: "Referência / requisito" },
  versao: { tipo: "texto", max: 20, padrao: "1.0", rotulo: "Versão" },
  status: { tipo: "enum", valores: ["rascunho", "vigente", "revisao", "obsoleto"], padrao: "rascunho", rotulo: "Status" },
  classificacao: { tipo: "enum", valores: ["interno", "restrito", "confidencial"], padrao: "interno", rotulo: "Classificação" },
  elaborado_por: { tipo: "texto", max: 100, rotulo: "Elaborado por" },
  aprovado_por: { tipo: "texto", max: 100, rotulo: "Aprovado por" },
  publicado_em: { tipo: "data", rotulo: "Data de publicação" },
  proxima_revisao: { tipo: "data", rotulo: "Próxima revisão" },
  conteudo: { tipo: "texto", max: 200000, rotulo: "Conteúdo" },
  url_referencia: { tipo: "url", rotulo: "Link oficial" }
};

/** Lista de ids de requisitos enviada pelo formulário. */
function lerRequisitos(body) {
  if (!Array.isArray(body?.requisitos)) return null;
  const ids = [...new Set(body.requisitos.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (ids.length) {
    const validos = db.prepare(`SELECT COUNT(*) AS n FROM requisitos WHERE id IN (${ids.map(() => "?").join(",")})`).get(...ids).n;
    if (validos !== ids.length) throw new ErroHttp(400, "Requisito inválido.");
  }
  return ids;
}
function gravarRequisitos(docId, ids) {
  if (ids === null) return;
  db.prepare("DELETE FROM documento_requisitos WHERE documento_id = ?").run(docId);
  const ins = db.prepare("INSERT INTO documento_requisitos (documento_id, requisito_id) VALUES (?, ?)");
  ids.forEach((r) => ins.run(docId, r));
}
const requisitosDo = (docId) => db.prepare("SELECT requisito_id FROM documento_requisitos WHERE documento_id = ?").all(docId).map((x) => x.requisito_id);

const SELECT_LISTA = `SELECT t.id, t.unidade_id, t.codigo, t.titulo, t.categoria, t.referencia, t.versao, t.status, t.classificacao,
  t.elaborado_por, t.aprovado_por, t.publicado_em, t.proxima_revisao, t.atualizado_em, t.url_referencia, length(t.conteudo) AS tamanho_conteudo,
  (SELECT group_concat(r.codigo, ', ') FROM documento_requisitos dr JOIN requisitos r ON r.id = dr.requisito_id WHERE dr.documento_id = t.id AND r.ativo = 1) AS requisitos_codigos,
  (SELECT COUNT(*) FROM anexos a WHERE a.entidade = 'documento' AND a.entidade_id = t.id) AS qtd_anexos,
  (SELECT COUNT(*) FROM documento_historico h WHERE h.documento_id = t.id) AS qtd_versoes
  FROM documentos t`;

const formatar = (row) => ({ ...row, global: row.unidade_id === null });

export default async function rotasDocumentos(app) {
  const base = "/api/u/:unidade/documentos";

  function filtroVisivel(req) {
    const cls = classificacoesVisiveis(req.usuario);
    return { sql: `(t.unidade_id = ? OR t.unidade_id IS NULL) AND t.classificacao IN (${cls.map(() => "?").join(",")})`, params: [req.unidadeId, ...cls] };
  }

  function buscar(req, escrita = false) {
    const { sql, params } = filtroVisivel(req);
    const d = db.prepare(`SELECT t.* FROM documentos t WHERE t.id = ? AND ${sql}`).get(idNumerico(req.params.id), ...params);
    if (!d) throw new ErroHttp(404, "Documento não encontrado.");
    if (escrita) {
      exigirEscrita(req);
      if (d.unidade_id === null && req.usuario.perfil !== "admin") throw new ErroHttp(403, "Somente administradores alteram documentos de todas as unidades.");
    }
    return d;
  }

  function conferirClassificacao(req, classificacao) {
    if (!podeVerClassificacao(req.usuario, classificacao)) throw new ErroHttp(403, "Seu perfil não pode usar essa classificação.");
  }

  function destino(req) {
    if (req.body?.global) {
      if (req.usuario.perfil !== "admin") throw new ErroHttp(403, "Somente administradores criam documentos para todas as unidades.");
      return null;
    }
    return req.unidadeId;
  }

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    const { sql, params } = filtroVisivel(req);
    return db.prepare(`${SELECT_LISTA} WHERE ${sql} ORDER BY t.categoria, t.codigo COLLATE NOCASE, t.titulo COLLATE NOCASE`).all(...params).map(formatar);
  });

  app.get(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    const d = buscar(req);
    // leitura de documento restrito/confidencial fica registrada (rastreabilidade LGPD)
    if (d.classificacao !== "interno") auditar(req, "documento.ler", { unidade: d.unidade_id ?? "todas", alvo: `#${d.id} ${d.titulo}`, detalhe: d.classificacao });
    return { ...formatar(d), requisitos: requisitosDo(d.id) };
  });

  app.get(`${base}/:id/historico`, { preHandler: exigirUnidade }, async (req) => {
    const d = buscar(req);
    return db.prepare("SELECT id, versao, status, titulo, alterado_por, alterado_em, motivo FROM documento_historico WHERE documento_id = ? ORDER BY alterado_em DESC, id DESC").all(d.id);
  });

  app.get(`${base}/:id/historico/:versao`, { preHandler: exigirUnidade }, async (req) => {
    const d = buscar(req);
    const h = db.prepare("SELECT * FROM documento_historico WHERE id = ? AND documento_id = ?").get(idNumerico(req.params.versao), d.id);
    if (!h) throw new ErroHttp(404, "Versão não encontrada.");
    return h;
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const d = validar(req.body, CAMPOS);
    conferirClassificacao(req, d.classificacao);
    const unidade = destino(req);
    const cols = Object.keys(CAMPOS);
    const agora = Date.now();
    const reqs = lerRequisitos(req.body);
    const r = transacao(() => {
      const ins = db.prepare(
        `INSERT INTO documentos (unidade_id, ${cols.join(", ")}, criado_por, criado_em, atualizado_em)
         VALUES (?, ${cols.map(() => "?").join(", ")}, ?, ?, ?)`
      ).run(unidade, ...cols.map((c) => d[c]), req.usuario.id, agora, agora);
      gravarRequisitos(ins.lastInsertRowid, reqs);
      return ins;
    });
    auditar(req, "documento.criar", { unidade: unidade ?? "todas", alvo: `#${r.lastInsertRowid} ${d.titulo}`, detalhe: `v${d.versao} · ${d.status} · ${d.classificacao}` });
    reply.code(201);
    return { ...formatar(db.prepare("SELECT * FROM documentos WHERE id = ?").get(r.lastInsertRowid)), requisitos: requisitosDo(r.lastInsertRowid) };
  });

  app.put(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    const atual = buscar(req, true);
    const d = validar(req.body, CAMPOS);
    conferirClassificacao(req, d.classificacao);
    const unidade = "global" in (req.body || {}) ? destino(req) : atual.unidade_id;
    const motivo = String(req.body?.motivo || "").trim().slice(0, 300);
    const mudouConteudo = atual.conteudo !== d.conteudo || atual.versao !== d.versao || atual.status !== d.status || atual.titulo !== d.titulo;
    if (mudouConteudo && atual.status === "vigente" && !motivo) {
      throw new ErroHttp(400, "Informe o motivo da alteração (o documento está vigente).");
    }
    const cols = Object.keys(CAMPOS);
    const reqs = lerRequisitos(req.body);
    transacao(() => {
      gravarRequisitos(atual.id, reqs);
      if (mudouConteudo) {
        // guarda a versão anterior antes de sobrescrever
        db.prepare(
          `INSERT INTO documento_historico (documento_id, versao, status, titulo, conteudo, alterado_por, alterado_em, motivo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(atual.id, atual.versao, atual.status, atual.titulo, atual.conteudo, req.usuario.nome, Date.now(), motivo);
      }
      db.prepare(`UPDATE documentos SET unidade_id = ?, ${cols.map((c) => `${c} = ?`).join(", ")}, atualizado_em = ? WHERE id = ?`)
        .run(unidade, ...cols.map((c) => d[c]), Date.now(), atual.id);
    });
    auditar(req, "documento.editar", {
      unidade: unidade ?? "todas", alvo: `#${atual.id} ${d.titulo}`,
      detalhe: `v${atual.versao} → v${d.versao}; ${atual.status} → ${d.status}${motivo ? "; motivo: " + motivo : ""}`
    });
    return { ...formatar(db.prepare("SELECT * FROM documentos WHERE id = ?").get(atual.id)), requisitos: requisitosDo(atual.id) };
  });

  app.delete(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    const atual = buscar(req, true);
    if (atual.status === "vigente" && req.usuario.perfil !== "admin") {
      throw new ErroHttp(403, "Documento vigente: marque como obsoleto ou peça a um administrador para excluir.");
    }
    db.prepare("DELETE FROM documentos WHERE id = ?").run(atual.id);
    removerAnexosDe("documento", atual.id);
    auditar(req, "documento.excluir", { unidade: atual.unidade_id ?? "todas", alvo: `#${atual.id} ${atual.titulo}`, detalhe: `v${atual.versao}` });
    return { ok: true };
  });
}
