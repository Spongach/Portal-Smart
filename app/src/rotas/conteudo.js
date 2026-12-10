// Cadastros por unidade: links, servidores, fornecedores, contratos e serviços realizados.
// Um mesmo "motor" de CRUD atende todos; cada recurso define campos, referências e regras extras.
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico, conferirPeriodo } from "../validacao.js";
import { ErroHttp, exigirUnidade, exigirEscrita } from "../sessao.js";
import { removerAnexosDe, limparAnexosOrfaos } from "./anexos.js";
import { sincronizarMonitor, removerMonitor } from "../monitor.js";

// Status do monitor de disponibilidade junto com o item (JSON montado pelo SQLite)
const colunaMonitor = (origem) => `(SELECT json_object('id', m.id, 'status', m.status, 'tipo', m.tipo, 'porta', m.porta, 'latencia', m.latencia_ms,
  'erro', m.ultimo_erro, 'checagem', m.ultima_checagem, 'mudou', m.mudou_em,
  'disponibilidade', (SELECT ROUND(AVG(c.ok) * 100, 1) FROM monitor_checagens c WHERE c.monitor_id = m.id AND c.quando > (CAST(strftime('%s','now') AS INTEGER) - 86400) * 1000))
  FROM monitores m WHERE m.origem = '${origem}' AND m.origem_id = t.id) AS monitor`;

function cfgMonitor(body) {
  const tipo = ["ping", "tcp", "http"].includes(body?.monitor_tipo) ? body.monitor_tipo : "ping";
  const porta = Number(body?.monitor_porta) || null;
  if (porta !== null && (!Number.isInteger(porta) || porta < 1 || porta > 65535)) throw new ErroHttp(400, "Porta de monitoramento inválida.");
  return { monitorar: body?.monitorar === true || body?.monitorar === 1 || body?.monitorar === "1", tipo, porta };
}

const TIPOS_EQUIPAMENTO = ["servidor", "vm", "firewall", "switch", "roteador", "access-point", "nobreak", "impressora", "camera", "dvr-nvr", "storage", "outro"];
const qtdAnexos = (entidade) => `(SELECT COUNT(*) FROM anexos a WHERE a.entidade = '${entidade}' AND a.entidade_id = t.id) AS qtd_anexos`;

export const RECURSOS = [
  {
    nome: "links",
    tabela: "links",
    singular: "link",
    permiteGlobal: true,
    ordem: "t.categoria COLLATE NOCASE, t.ordem, t.nome COLLATE NOCASE",
    select: `t.*, ${colunaMonitor("link")}`,
    aposSalvar: (req, item) => sincronizarMonitor("link", item, cfgMonitor(req.body)),
    aoExcluir: (item) => removerMonitor("link", item.id),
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
    ordem: "t.tipo, t.nome COLLATE NOCASE",
    select: `t.*, ${colunaMonitor("servidor")}`,
    aposSalvar: (req, item) => sincronizarMonitor("servidor", item, cfgMonitor(req.body)),
    aoExcluir: (item) => removerMonitor("servidor", item.id),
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
    ordem: "t.nome COLLATE NOCASE",
    select: `t.*,
      (SELECT COUNT(*) FROM contratos c WHERE c.fornecedor_id = t.id) AS qtd_contratos,
      (SELECT COUNT(*) FROM servicos s WHERE s.fornecedor_id = t.id) AS qtd_servicos`,
    campos: {
      nome: { tipo: "texto", obrig: true, max: 100, rotulo: "Empresa" },
      servico: { tipo: "texto", max: 150, rotulo: "Serviço / sistema" },
      representante: { tipo: "texto", max: 100, rotulo: "Representante (nossa ponte)" },
      representante_contato: { tipo: "texto", max: 120, rotulo: "Contato do representante" },
      contato: { tipo: "texto", max: 100, rotulo: "Contato do suporte" },
      telefone: { tipo: "texto", max: 30, rotulo: "Telefone" },
      whatsapp: { tipo: "texto", max: 30, rotulo: "WhatsApp" },
      email: { tipo: "email", rotulo: "E-mail" },
      site: { tipo: "url", rotulo: "Site da empresa" },
      site_suporte: { tipo: "url", rotulo: "Site do suporte" },
      contrato: { tipo: "texto", max: 100, rotulo: "Contrato" },
      contrato_inicio: { tipo: "data", rotulo: "Início do contrato" },
      contrato_fim: { tipo: "data", rotulo: "Fim do contrato" },
      sla: { tipo: "texto", max: 100, rotulo: "SLA" },
      observacao: { tipo: "texto", max: 1000, rotulo: "Observação" }
    },
    validarExtra: (d) => conferirPeriodo(d.contrato_inicio, d.contrato_fim, "O fim do contrato"),
    aposExcluir: () => limparAnexosOrfaos() // contratos do fornecedor são apagados em cascata
  },
  {
    nome: "contratos",
    tabela: "contratos",
    singular: "contrato",
    permiteGlobal: true,
    anexos: "contrato",
    ordem: "t.fim IS NULL, t.fim, f.nome COLLATE NOCASE",
    select: `t.*, f.nome AS fornecedor_nome, ${qtdAnexos("contrato")}`,
    juncao: "LEFT JOIN fornecedores f ON f.id = t.fornecedor_id",
    rotuloAlvo: (d) => `${d.numero ? d.numero + " — " : ""}${d.objeto}`,
    refs: { fornecedor_id: { tabela: "fornecedores", global: true, rotulo: "Fornecedor" } },
    campos: {
      fornecedor_id: { tipo: "inteiro", obrig: true, min: 1, rotulo: "Fornecedor" },
      numero: { tipo: "texto", max: 60, rotulo: "Número" },
      objeto: { tipo: "texto", obrig: true, max: 300, rotulo: "Objeto" },
      inicio: { tipo: "data", rotulo: "Início" },
      fim: { tipo: "data", rotulo: "Fim" },
      valor_mensal: { tipo: "decimal", rotulo: "Valor mensal" },
      valor_total: { tipo: "decimal", rotulo: "Valor total" },
      renovacao_automatica: { tipo: "bool", padrao: 0, rotulo: "Renovação automática" },
      aviso_previo_dias: { tipo: "inteiro", min: 0, max: 365, rotulo: "Aviso prévio (dias)" },
      responsavel_interno: { tipo: "texto", max: 80, rotulo: "Responsável interno" },
      observacao: { tipo: "texto", max: 2000, rotulo: "Observação" }
    },
    validarExtra: (d) => conferirPeriodo(d.inicio, d.fim, "O fim do contrato")
  },
  {
    nome: "servicos",
    tabela: "servicos",
    singular: "servico",
    anexos: "servico",
    ordem: "t.data DESC, t.id DESC",
    select: `t.*, f.nome AS fornecedor_nome, e.nome AS equipamento_nome, c.numero AS contrato_numero, c.objeto AS contrato_objeto, ${qtdAnexos("servico")}`,
    juncao: `LEFT JOIN fornecedores f ON f.id = t.fornecedor_id
             LEFT JOIN equipamentos e ON e.id = t.equipamento_id
             LEFT JOIN contratos c ON c.id = t.contrato_id`,
    rotuloAlvo: (d) => `${d.data} — ${d.descricao.slice(0, 60)}`,
    refs: {
      fornecedor_id: { tabela: "fornecedores", global: true, rotulo: "Fornecedor" },
      contrato_id: { tabela: "contratos", global: true, rotulo: "Contrato" },
      equipamento_id: { tabela: "equipamentos", global: false, rotulo: "Equipamento" }
    },
    campos: {
      data: { tipo: "data", obrig: true, rotulo: "Data do serviço" },
      tipo: { tipo: "enum", valores: ["preventiva", "corretiva", "calibracao", "instalacao", "consultoria", "outro"], padrao: "corretiva", rotulo: "Tipo" },
      descricao: { tipo: "texto", obrig: true, max: 2000, rotulo: "Descrição" },
      fornecedor_id: { tipo: "inteiro", min: 1, rotulo: "Fornecedor" },
      contrato_id: { tipo: "inteiro", min: 1, rotulo: "Contrato" },
      equipamento_id: { tipo: "inteiro", min: 1, rotulo: "Equipamento" },
      tecnico_fornecedor: { tipo: "texto", max: 100, rotulo: "Técnico do fornecedor" },
      chamado_glpi: { tipo: "inteiro", min: 1, rotulo: "Chamado GLPI" },
      valor: { tipo: "decimal", rotulo: "Valor" },
      nf_numero: { tipo: "texto", max: 40, rotulo: "Nº da nota fiscal" },
      nf_emissao: { tipo: "data", rotulo: "Emissão da NF" },
      vencimento: { tipo: "data", rotulo: "Vencimento" },
      pagamento: { tipo: "enum", valores: ["pendente", "pago", "sem_custo", "garantia"], padrao: "pendente", rotulo: "Pagamento" },
      observacao: { tipo: "texto", max: 2000, rotulo: "Observação" }
    }
  }
];

function registrar(app, r) {
  const colunas = Object.keys(r.campos);
  const base = `/api/u/:unidade/${r.nome}`;
  const filtroUnidade = r.permiteGlobal ? "(t.unidade_id = ? OR t.unidade_id IS NULL)" : "t.unidade_id = ?";
  const select = `SELECT ${r.select || "t.*"} FROM ${r.tabela} t ${r.juncao || ""}`;
  const alvo = (d) => (r.rotuloAlvo ? r.rotuloAlvo(d) : d.nome);

  const formatar = (row) => {
    const f = { ...row, global: row.unidade_id === null };
    if ("monitor" in f) { try { f.monitor = f.monitor ? JSON.parse(f.monitor) : null; } catch { f.monitor = null; } }
    return f;
  };
  const porId = (id) => formatar(db.prepare(`${select} WHERE t.id = ?`).get(id));

  function buscar(req) {
    const id = idNumerico(req.params.id);
    const item = db.prepare(`SELECT * FROM ${r.tabela} t WHERE t.id = ? AND ${filtroUnidade}`).get(id, req.unidadeId);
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

  /** Referências (ex.: fornecedor do contrato) precisam ser visíveis na mesma unidade. */
  function conferirRefs(req, d, unidade) {
    for (const [campo, ref] of Object.entries(r.refs || {})) {
      if (d[campo] == null) continue;
      const filtro = ref.global ? "(unidade_id = ? OR unidade_id IS NULL)" : "unidade_id = ?";
      const alvoRef = db.prepare(`SELECT unidade_id FROM ${ref.tabela} WHERE id = ? AND ${filtro}`).get(d[campo], req.unidadeId);
      if (!alvoRef) throw new ErroHttp(400, `${ref.rotulo} inválido para esta unidade.`);
      // item compartilhado com todas as unidades não pode apontar para algo exclusivo de uma unidade
      if (unidade === null && alvoRef.unidade_id !== null) {
        throw new ErroHttp(400, `Para valer em todas as unidades, o ${ref.rotulo.toLowerCase()} também precisa estar em todas as unidades.`);
      }
    }
  }

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    return db.prepare(`${select} WHERE ${filtroUnidade} ORDER BY ${r.ordem}`).all(req.unidadeId).map(formatar);
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const dados = validar(req.body, r.campos);
    r.validarExtra?.(dados);
    const unidade = destinoUnidade(req);
    conferirRefs(req, dados, unidade);
    const agora = Date.now();
    const sql = `INSERT INTO ${r.tabela} (unidade_id, ${colunas.join(", ")}, criado_por, criado_em, atualizado_em)
                 VALUES (?, ${colunas.map(() => "?").join(", ")}, ?, ?, ?)`;
    const res = transacao(() => {
      const r2 = db.prepare(sql).run(unidade, ...colunas.map((c) => dados[c]), req.usuario.id, agora, agora);
      r.aposSalvar?.(req, db.prepare(`SELECT * FROM ${r.tabela} WHERE id = ?`).get(r2.lastInsertRowid));
      return r2;
    });
    auditar(req, `${r.singular}.criar`, { unidade: unidade ?? "todas", alvo: `#${res.lastInsertRowid} ${alvo(dados)}` });
    reply.code(201);
    return porId(res.lastInsertRowid);
  });

  app.put(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    const dados = validar(req.body, r.campos);
    r.validarExtra?.(dados);
    let unidade = atual.unidade_id;
    if (r.permiteGlobal && req.body && "global" in req.body) unidade = destinoUnidade(req);
    conferirRefs(req, dados, unidade);
    transacao(() => {
      db.prepare(`UPDATE ${r.tabela} SET unidade_id = ?, ${colunas.map((c) => `${c} = ?`).join(", ")}, atualizado_em = ? WHERE id = ?`)
        .run(unidade, ...colunas.map((c) => dados[c]), Date.now(), atual.id);
      r.aposSalvar?.(req, db.prepare(`SELECT * FROM ${r.tabela} WHERE id = ?`).get(atual.id));
    });
    auditar(req, `${r.singular}.editar`, { unidade: unidade ?? "todas", alvo: `#${atual.id} ${alvo(dados)}` });
    return porId(atual.id);
  });

  app.delete(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    db.prepare(`DELETE FROM ${r.tabela} WHERE id = ?`).run(atual.id);
    if (r.anexos) removerAnexosDe(r.anexos, atual.id);
    r.aoExcluir?.(atual);
    r.aposExcluir?.();
    auditar(req, `${r.singular}.excluir`, { unidade: atual.unidade_id ?? "todas", alvo: `#${atual.id} ${alvo(atual)}` });
    return { ok: true };
  });
}

export default async function rotasConteudo(app) {
  RECURSOS.forEach((r) => registrar(app, r));
}
