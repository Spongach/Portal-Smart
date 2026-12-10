// Cadastros por unidade: links, servidores e fornecedores.
// Um mesmo "motor" de CRUD atende os três; cada um define só seus campos.
import { db } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";

const TIPOS_EQUIPAMENTO = ["servidor", "vm", "firewall", "switch", "roteador", "access-point", "nobreak", "impressora", "camera", "dvr-nvr", "storage", "outro"];

const RECURSOS = [
  {
    nome: "links",
    tabela: "links",
    singular: "link",
    permiteGlobal: true,
    ordem: "categoria COLLATE NOCASE, ordem, nome COLLATE NOCASE",
    campos: {
      nome: { tipo: "texto", obrig: true, max: 80, rotulo: "Nome" },
      url: { tipo: "url", obrig: true, rotulo: "Endereço" },
      categoria: { tipo: "texto", max: 40, padrao: "Geral", rotulo: "Categoria" },
      descricao: { tipo: "texto", max: 200, rotulo: "Descrição" },
      ordem: { tipo: "inteiro", min: 0, max: 9999, padrao: 0, rotulo: "Ordem" }
    }
  },
  {
    nome: "servidores",
    tabela: "servidores",
    singular: "servidor",
    permiteGlobal: false,
    ordem: "tipo, nome COLLATE NOCASE",
    campos: {
      nome: { tipo: "texto", obrig: true, max: 80, rotulo: "Nome" },
      tipo: { tipo: "enum", valores: TIPOS_EQUIPAMENTO, padrao: "servidor", rotulo: "Tipo" },
      ip: { tipo: "ip", rotulo: "IP" },
      hostname: { tipo: "texto", max: 120, rotulo: "Hostname" },
      sistema: { tipo: "texto", max: 80, rotulo: "Sistema" },
      funcao: { tipo: "texto", max: 200, rotulo: "Função" },
      porta_ssh: { tipo: "porta", rotulo: "Porta SSH" },
      usuario_ssh: { tipo: "texto", max: 40, rotulo: "Usuário SSH" },
      porta_rdp: { tipo: "porta", rotulo: "Porta RDP" },
      url_web: { tipo: "url", rotulo: "Acesso web" },
      observacao: { tipo: "texto", max: 1000, rotulo: "Observação" }
    }
  },
  {
    nome: "fornecedores",
    tabela: "fornecedores",
    singular: "fornecedor",
    permiteGlobal: true,
    ordem: "nome COLLATE NOCASE",
    campos: {
      nome: { tipo: "texto", obrig: true, max: 100, rotulo: "Empresa" },
      servico: { tipo: "texto", max: 150, rotulo: "Serviço / sistema" },
      contato: { tipo: "texto", max: 100, rotulo: "Contato" },
      telefone: { tipo: "texto", max: 30, rotulo: "Telefone" },
      whatsapp: { tipo: "texto", max: 30, rotulo: "WhatsApp" },
      email: { tipo: "email", rotulo: "E-mail" },
      site: { tipo: "url", rotulo: "Site / portal de suporte" },
      contrato: { tipo: "texto", max: 100, rotulo: "Contrato" },
      sla: { tipo: "texto", max: 100, rotulo: "SLA" },
      observacao: { tipo: "texto", max: 1000, rotulo: "Observação" }
    }
  }
];

function registrar(app, r) {
  const colunas = Object.keys(r.campos);
  const base = `/api/u/:unidade/${r.nome}`;
  const filtroUnidade = r.permiteGlobal ? "(unidade_id = ? OR unidade_id IS NULL)" : "unidade_id = ?";

  const formatar = (row) => ({ ...row, global: row.unidade_id === null });

  function buscar(req) {
    const id = idNumerico(req.params.id);
    const item = db.prepare(`SELECT * FROM ${r.tabela} WHERE id = ? AND ${filtroUnidade}`).get(id, req.unidadeId);
    if (!item) throw new ErroHttp(404, "Registro não encontrado.");
    if (item.unidade_id === null && req.usuario.perfil !== "admin") {
      throw new ErroHttp(403, "Somente administradores alteram itens compartilhados com todas as unidades.");
    }
    return item;
  }

  function destinoUnidade(req) {
    if (r.permiteGlobal && req.body?.global) {
      if (req.usuario.perfil !== "admin") throw new ErroHttp(403, "Somente administradores criam itens para todas as unidades.");
      return null;
    }
    return req.unidadeId;
  }

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    return db.prepare(`SELECT * FROM ${r.tabela} WHERE ${filtroUnidade} ORDER BY ${r.ordem}`).all(req.unidadeId).map(formatar);
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const dados = validar(req.body, r.campos);
    const unidade = destinoUnidade(req);
    const agora = Date.now();
    const sql = `INSERT INTO ${r.tabela} (unidade_id, ${colunas.join(", ")}, criado_por, criado_em, atualizado_em)
                 VALUES (?, ${colunas.map(() => "?").join(", ")}, ?, ?, ?)`;
    const res = db.prepare(sql).run(unidade, ...colunas.map((c) => dados[c]), req.usuario.id, agora, agora);
    auditar(req, `${r.singular}.criar`, { unidade: unidade ?? "todas", alvo: `#${res.lastInsertRowid} ${dados.nome}` });
    reply.code(201);
    return formatar(db.prepare(`SELECT * FROM ${r.tabela} WHERE id = ?`).get(res.lastInsertRowid));
  });

  app.put(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    const dados = validar(req.body, r.campos);
    let unidade = atual.unidade_id;
    if (r.permiteGlobal && req.body && "global" in req.body) unidade = destinoUnidade(req);
    db.prepare(`UPDATE ${r.tabela} SET unidade_id = ?, ${colunas.map((c) => `${c} = ?`).join(", ")}, atualizado_em = ? WHERE id = ?`)
      .run(unidade, ...colunas.map((c) => dados[c]), Date.now(), atual.id);
    auditar(req, `${r.singular}.editar`, { unidade: unidade ?? "todas", alvo: `#${atual.id} ${dados.nome}` });
    return formatar(db.prepare(`SELECT * FROM ${r.tabela} WHERE id = ?`).get(atual.id));
  });

  app.delete(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    db.prepare(`DELETE FROM ${r.tabela} WHERE id = ?`).run(atual.id);
    auditar(req, `${r.singular}.excluir`, { unidade: atual.unidade_id ?? "todas", alvo: `#${atual.id} ${atual.nome}` });
    return { ok: true };
  });
}

export default async function rotasConteudo(app) {
  RECURSOS.forEach((r) => registrar(app, r));
}
