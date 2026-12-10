// Equipamentos por unidade: computadores, equipamentos médicos, nobreaks e impressoras.
// Podem ser cadastrados à mão ou importados do inventário do GLPI (GLPI Agent).
// Na importação, o GLPI é dono só dos dados técnicos (nome, série, fabricante, modelo);
// os campos de gestão (setor, responsável, status, manutenção...) são do portal e não são sobrescritos.
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico, conferirPeriodo } from "../validacao.js";
import { glpiConfigurado, comSessao, buscarTodos, linkItem } from "../glpi.js";
import { ErroHttp, exigirUnidade, exigirEscrita, limitarPorIp } from "../sessao.js";
import { removerAnexosDe } from "./anexos.js";
import { buscarDetalheComputador, resumoParaCampos } from "../glpi-detalhe.js";
import { registrarLeitura, situacaoImpressoras } from "../impressoras.js";

/** Agrupa a versão do sistema operacional para o resumo do parque. */
export function familiaSO(so) {
  const t = String(so || "").toLowerCase();
  if (!t) return "Não informado";
  if (t.includes("server")) return "Windows Server";
  const w = /windows\s*(11|10|8\.1|8|7|xp)/.exec(t);
  if (w) return "Windows " + w[1];
  if (t.includes("windows")) return "Windows (outro)";
  if (/ubuntu|debian|linux|zorin|mint|fedora|centos|rocky/.test(t)) return "Linux";
  if (/mac ?os|os x/.test(t)) return "macOS";
  return "Outro";
}

export const CATEGORIAS = ["computador", "medico", "nobreak", "impressora"];

const CAMPOS = {
  categoria: { tipo: "enum", valores: CATEGORIAS, obrig: true, rotulo: "Categoria" },
  nome: { tipo: "texto", obrig: true, max: 120, rotulo: "Nome" },
  patrimonio: { tipo: "texto", max: 40, rotulo: "Patrimônio" },
  numero_serie: { tipo: "texto", max: 80, rotulo: "Número de série" },
  fabricante: { tipo: "texto", max: 80, rotulo: "Fabricante" },
  modelo: { tipo: "texto", max: 100, rotulo: "Modelo" },
  setor: { tipo: "texto", max: 100, rotulo: "Setor / local" },
  responsavel: { tipo: "texto", max: 100, rotulo: "Responsável" },
  ip: { tipo: "ip", rotulo: "IP" },
  status: { tipo: "enum", valores: ["ativo", "manutencao", "reserva", "baixado"], padrao: "ativo", rotulo: "Status" },
  data_aquisicao: { tipo: "data", rotulo: "Data de aquisição" },
  garantia_ate: { tipo: "data", rotulo: "Garantia até" },
  fornecedor_id: { tipo: "inteiro", min: 1, rotulo: "Fornecedor" },
  observacao: { tipo: "texto", max: 2000, rotulo: "Observação" }
};

// Campos específicos de cada categoria (guardados em JSON na coluna "dados")
export const CAMPOS_CATEGORIA = {
  computador: {
    tipo_maquina: { tipo: "enum", valores: ["desktop", "notebook", "all-in-one", "mini-pc", "thin-client", "outro"], padrao: "desktop", rotulo: "Tipo" },
    hostname: { tipo: "texto", max: 120, rotulo: "Hostname" },
    sistema_operacional: { tipo: "texto", max: 120, rotulo: "Sistema operacional" },
    processador: { tipo: "texto", max: 120, rotulo: "Processador" },
    memoria: { tipo: "texto", max: 40, rotulo: "Memória" },
    armazenamento: { tipo: "texto", max: 80, rotulo: "Armazenamento" },
    usuario_principal: { tipo: "texto", max: 80, rotulo: "Usuário principal" }
  },
  medico: {
    tipo_equipamento: { tipo: "texto", max: 80, rotulo: "Tipo de equipamento" },
    registro_anvisa: { tipo: "texto", max: 40, rotulo: "Registro ANVISA" },
    classe_risco: { tipo: "enum", valores: ["I", "II", "III", "IV"], rotulo: "Classe de risco" },
    criticidade: { tipo: "enum", valores: ["baixa", "media", "alta"], padrao: "media", rotulo: "Criticidade" },
    periodicidade_preventiva_meses: { tipo: "inteiro", min: 1, max: 60, rotulo: "Periodicidade da preventiva (meses)" },
    ultima_preventiva: { tipo: "data", rotulo: "Última preventiva" },
    proxima_preventiva: { tipo: "data", rotulo: "Próxima preventiva" },
    ultima_calibracao: { tipo: "data", rotulo: "Última calibração" },
    proxima_calibracao: { tipo: "data", rotulo: "Próxima calibração" },
    ultimo_controle_qualidade: { tipo: "data", rotulo: "Último controle de qualidade" },
    proximo_controle_qualidade: { tipo: "data", rotulo: "Próximo controle de qualidade" }
  },
  nobreak: {
    potencia_va: { tipo: "inteiro", min: 0, max: 1000000, rotulo: "Potência (VA)" },
    autonomia_min: { tipo: "inteiro", min: 0, max: 10000, rotulo: "Autonomia (min)" },
    qtd_baterias: { tipo: "inteiro", min: 0, max: 500, rotulo: "Qtd. de baterias" },
    modelo_bateria: { tipo: "texto", max: 80, rotulo: "Modelo da bateria" },
    data_troca_baterias: { tipo: "data", rotulo: "Última troca de baterias" },
    proxima_troca_baterias: { tipo: "data", rotulo: "Próxima troca de baterias" },
    equipamentos_protegidos: { tipo: "texto", max: 300, rotulo: "Equipamentos protegidos" }
  },
  impressora: {
    tecnologia: { tipo: "enum", valores: ["laser", "jato", "termica", "matricial", "outro"], padrao: "laser", rotulo: "Tecnologia" },
    multifuncional: { tipo: "bool", padrao: 0, rotulo: "Multifuncional" },
    colorida: { tipo: "bool", padrao: 0, rotulo: "Colorida" },
    conexao: { tipo: "enum", valores: ["rede", "usb", "wifi"], padrao: "rede", rotulo: "Conexão" },
    suprimento: { tipo: "texto", max: 80, rotulo: "Toner / suprimento" },
    contador_paginas: { tipo: "inteiro", min: 0, max: 2000000000, rotulo: "Contador de páginas" },
    locada: { tipo: "bool", padrao: 0, rotulo: "Locada" },
    snmp_comunidade: { tipo: "texto", max: 60, rotulo: "Comunidade SNMP" }
  }
};

// Tipo de item no GLPI para cada categoria (nobreak e médico dependem de como vocês cadastram no GLPI)
const ITEMTYPE = {
  computador: process.env.GLPI_ITEMTYPE_COMPUTADOR ?? "Computer",
  impressora: process.env.GLPI_ITEMTYPE_IMPRESSORA ?? "Printer",
  nobreak: process.env.GLPI_ITEMTYPE_NOBREAK || "",
  medico: process.env.GLPI_ITEMTYPE_MEDICO || ""
};

// "search options" do GLPI (iguais para os tipos de ativo padrão)
const G = { nome: 1, id: 2, local: 3, tipo: 4, serie: 5, patrimonio: 6, fabricante: 23, estado: 31, modelo: 40, usuario: 70, atualizacao: 19, ip: 126, entidade: 80, so: 45, soVersao: 46 };

function formatar(row) {
  let dados = {};
  try { dados = JSON.parse(row.dados || "{}"); } catch { /* ignora */ }
  return {
    ...row,
    dados,
    glpi_dados: undefined,
    glpi_detalhe: undefined,
    glpi_link: row.glpi_id ? linkItem(row.glpi_itemtype, row.glpi_id) : null
  };
}

const SELECT = `SELECT t.*, f.nome AS fornecedor_nome,
  (SELECT COUNT(*) FROM anexos a WHERE a.entidade = 'equipamento' AND a.entidade_id = t.id) AS qtd_anexos,
  (SELECT COUNT(*) FROM servicos s WHERE s.equipamento_id = t.id) AS qtd_servicos
  FROM equipamentos t LEFT JOIN fornecedores f ON f.id = t.fornecedor_id`;

function validarEquipamento(req) {
  const d = validar(req.body, CAMPOS);
  const extra = validar(req.body?.dados || {}, CAMPOS_CATEGORIA[d.categoria]);
  conferirPeriodo(d.data_aquisicao, d.garantia_ate, "O fim da garantia");
  if (d.fornecedor_id != null) {
    const ok = db.prepare("SELECT 1 FROM fornecedores WHERE id = ? AND (unidade_id = ? OR unidade_id IS NULL)").get(d.fornecedor_id, req.unidadeId);
    if (!ok) throw new ErroHttp(400, "Fornecedor inválido para esta unidade.");
  }
  return { d, extra };
}

// ---------- normalização dos valores vindos do GLPI ----------
const SEP = /\$\$##\$\$|\$#\$|\n/;
function texto(v) {
  if (v == null) return "";
  if (Array.isArray(v)) v = v.filter(Boolean).join(", ");
  return String(v).split(SEP).map((x) => x.trim()).filter(Boolean).join(", ").slice(0, 200);
}
function primeiroIp(v) {
  const lista = (Array.isArray(v) ? v.join("$$##$$") : String(v ?? "")).split(SEP).map((x) => x.trim());
  return lista.find((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x) && !x.startsWith("127.")) || "";
}

async function importar(req, categoria) {
  const itemtype = ITEMTYPE[categoria];
  if (!itemtype) throw new ErroHttp(400, "Importação desta categoria não configurada. Defina GLPI_ITEMTYPE_" + categoria.toUpperCase() + " no .env.");
  const un = db.prepare("SELECT glpi_entidade_id FROM unidades WHERE id = ?").get(req.unidadeId);
  if (un?.glpi_entidade_id == null) throw new ErroHttp(400, "Vincule o ID da entidade do GLPI a esta unidade (Administração → Unidades) antes de importar.");

  const campos = [G.id, G.nome, G.local, G.tipo, G.serie, G.patrimonio, G.fabricante, G.modelo, G.usuario, G.atualizacao, G.ip];
  if (itemtype === "Computer") campos.push(G.so, G.soVersao);

  const linhas = await comSessao((token) => buscarTodos(token, itemtype, {
    criterios: [{ field: G.entidade, searchtype: "equals", value: un.glpi_entidade_id }],
    campos,
    ordenarPor: G.nome,
    ordem: "ASC"
  }));

  const r = { total: linhas.length, novos: 0, atualizados: 0, ignorados: 0 };
  const agora = Date.now();
  transacao(() => {
    for (const l of linhas) {
      const glpiId = Number(l[G.id]);
      if (!glpiId) continue;
      const g = {
        nome: texto(l[G.nome]) || `${itemtype} #${glpiId}`,
        serie: texto(l[G.serie]),
        patrimonio: texto(l[G.patrimonio]),
        fabricante: texto(l[G.fabricante]),
        modelo: texto(l[G.modelo]),
        local: texto(l[G.local]),
        usuario: texto(l[G.usuario]),
        ip: primeiroIp(l[G.ip]),
        so: [texto(l[G.so]), texto(l[G.soVersao])].filter(Boolean).join(" "),
        atualizacaoGlpi: l[G.atualizacao] || null
      };
      const existente = db.prepare("SELECT * FROM equipamentos WHERE glpi_itemtype = ? AND glpi_id = ?").get(itemtype, glpiId);
      if (existente && existente.unidade_id !== req.unidadeId) { r.ignorados++; continue; }

      if (existente) {
        const dados = JSON.parse(existente.dados || "{}");
        if (categoria === "computador") {
          dados.hostname = g.nome;
          if (g.so) dados.sistema_operacional = g.so;
          if (!dados.usuario_principal && g.usuario) dados.usuario_principal = g.usuario;
        }
        db.prepare(
          `UPDATE equipamentos SET nome = ?, numero_serie = ?, fabricante = ?, modelo = ?,
             patrimonio = CASE WHEN patrimonio = '' THEN ? ELSE patrimonio END,
             setor = CASE WHEN setor = '' THEN ? ELSE setor END,
             ip = CASE WHEN ip = '' THEN ? ELSE ip END,
             dados = ?, glpi_dados = ?, glpi_sincronizado_em = ?, atualizado_em = ?
           WHERE id = ?`
        ).run(g.nome, g.serie, g.fabricante, g.modelo, g.patrimonio, g.local, g.ip, JSON.stringify(dados), JSON.stringify(g), agora, agora, existente.id);
        r.atualizados++;
      } else {
        const dados = categoria === "computador"
          ? { tipo_maquina: "desktop", hostname: g.nome, sistema_operacional: g.so, usuario_principal: g.usuario }
          : {};
        db.prepare(
          `INSERT INTO equipamentos (unidade_id, categoria, nome, patrimonio, numero_serie, fabricante, modelo, setor, ip, dados,
             origem, glpi_itemtype, glpi_id, glpi_dados, glpi_sincronizado_em, criado_por, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'glpi', ?, ?, ?, ?, ?, ?, ?)`
        ).run(req.unidadeId, categoria, g.nome, g.patrimonio, g.serie, g.fabricante, g.modelo, g.local, g.ip, JSON.stringify(dados),
          itemtype, glpiId, JSON.stringify(g), agora, req.usuario.id, agora, agora);
        r.novos++;
      }
    }
  });
  auditar(req, "equipamento.importar_glpi", { unidade: req.unidadeId, alvo: categoria, detalhe: `${r.total} no GLPI; ${r.novos} novos; ${r.atualizados} atualizados; ${r.ignorados} ignorados` });
  return r;
}

export default async function rotasEquipamentos(app) {
  const base = "/api/u/:unidade/equipamentos";

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    const cat = req.query?.categoria;
    const filtro = CATEGORIAS.includes(cat) ? " AND t.categoria = ?" : "";
    const params = filtro ? [req.unidadeId, cat] : [req.unidadeId];
    const itens = db.prepare(`${SELECT} WHERE t.unidade_id = ?${filtro} ORDER BY t.status = 'baixado', t.nome COLLATE NOCASE`).all(...params).map(formatar);
    const contagem = Object.fromEntries(CATEGORIAS.map((c) => [c, 0]));
    db.prepare("SELECT categoria, COUNT(*) AS n FROM equipamentos WHERE unidade_id = ? GROUP BY categoria").all(req.unidadeId)
      .forEach((x) => { contagem[x.categoria] = x.n; });
    const importavel = Object.fromEntries(CATEGORIAS.map((c) => [c, glpiConfigurado() && !!ITEMTYPE[c]]));
    return { itens, contagem, importavel };
  });

  app.post(base, { preHandler: exigirUnidade }, async (req, reply) => {
    exigirEscrita(req);
    const { d, extra } = validarEquipamento(req);
    const agora = Date.now();
    const cols = Object.keys(CAMPOS);
    const r = db.prepare(
      `INSERT INTO equipamentos (unidade_id, ${cols.join(", ")}, dados, criado_por, criado_em, atualizado_em)
       VALUES (?, ${cols.map(() => "?").join(", ")}, ?, ?, ?, ?)`
    ).run(req.unidadeId, ...cols.map((c) => d[c]), JSON.stringify(extra), req.usuario.id, agora, agora);
    auditar(req, "equipamento.criar", { unidade: req.unidadeId, alvo: `#${r.lastInsertRowid} ${d.nome}`, detalhe: d.categoria });
    reply.code(201);
    return formatar(db.prepare(`${SELECT} WHERE t.id = ?`).get(r.lastInsertRowid));
  });

  function buscar(req) {
    const e = db.prepare("SELECT * FROM equipamentos WHERE id = ? AND unidade_id = ?").get(idNumerico(req.params.id), req.unidadeId);
    if (!e) throw new ErroHttp(404, "Equipamento não encontrado.");
    return e;
  }

  app.get(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    const e = buscar(req);
    const servicos = db.prepare(
      `SELECT s.id, s.data, s.tipo, s.descricao, s.valor, s.pagamento, f.nome AS fornecedor_nome
       FROM servicos s LEFT JOIN fornecedores f ON f.id = s.fornecedor_id WHERE s.equipamento_id = ? ORDER BY s.data DESC`
    ).all(e.id);
    let glpi = null;
    try { glpi = e.glpi_dados ? JSON.parse(e.glpi_dados) : null; } catch { /* ignora */ }
    let impressao = null;
    if (e.categoria === "impressora") {
      const meses = db.prepare(
        `SELECT strftime('%Y-%m', quando / 1000, 'unixepoch', 'localtime') AS mes, MIN(contador) AS inicio, MAX(contador) AS fim, COUNT(*) AS n
         FROM impressora_leituras WHERE equipamento_id = ? AND contador IS NOT NULL GROUP BY mes ORDER BY mes DESC LIMIT 12`
      ).all(e.id).filter((m) => m.n > 1).map((m) => ({ mes: m.mes, paginas: m.fim - m.inicio }));
      impressao = { situacao: situacaoImpressoras(e.unidade_id).find((x) => x.id === e.id) || null, meses };
    }
    return { ...formatar(db.prepare(`${SELECT} WHERE t.id = ?`).get(e.id)), glpi, servicos, impressao };
  });

  app.put(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    const { d, extra } = validarEquipamento(req);
    const cols = Object.keys(CAMPOS);
    db.prepare(`UPDATE equipamentos SET ${cols.map((c) => `${c} = ?`).join(", ")}, dados = ?, atualizado_em = ? WHERE id = ?`)
      .run(...cols.map((c) => d[c]), JSON.stringify(extra), Date.now(), atual.id);
    auditar(req, "equipamento.editar", { unidade: req.unidadeId, alvo: `#${atual.id} ${d.nome}`, detalhe: atual.status !== d.status ? `status ${atual.status} → ${d.status}` : null });
    return formatar(db.prepare(`${SELECT} WHERE t.id = ?`).get(atual.id));
  });

  app.delete(`${base}/:id`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    const atual = buscar(req);
    db.prepare("DELETE FROM equipamentos WHERE id = ?").run(atual.id);
    removerAnexosDe("equipamento", atual.id);
    auditar(req, "equipamento.excluir", { unidade: req.unidadeId, alvo: `#${atual.id} ${atual.nome}` });
    return { ok: true };
  });


  // ---------- resumo do parque de computadores ----------
  app.get(`${base}/resumo-parque`, { preHandler: exigirUnidade }, async (req) => {
    const pcs = db.prepare("SELECT data_aquisicao, dados FROM equipamentos WHERE unidade_id = ? AND categoria = 'computador' AND status != 'baixado'").all(req.unidadeId);
    const hoje = Date.now();
    const idade = { "Até 3 anos": 0, "3 a 5 anos": 0, "Mais de 5 anos": 0, "Sem data de compra": 0 };
    const so = {};
    for (const pc of pcs) {
      let d = {};
      try { d = JSON.parse(pc.dados || "{}"); } catch { /* ignora */ }
      if (!pc.data_aquisicao) idade["Sem data de compra"]++;
      else {
        const anos = (hoje - Date.parse(pc.data_aquisicao)) / (365.25 * 86400_000);
        idade[anos < 3 ? "Até 3 anos" : anos <= 5 ? "3 a 5 anos" : "Mais de 5 anos"]++;
      }
      const f = familiaSO(d.sistema_operacional);
      so[f] = (so[f] || 0) + 1;
    }
    return {
      total: pcs.length,
      idade: Object.entries(idade).map(([faixa, n]) => ({ faixa, n })),
      sistemas: Object.entries(so).map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n)
    };
  });

  // ---------- ficha completa do computador vinda do GLPI ----------
  app.get(`${base}/:id/glpi-detalhe`, { preHandler: exigirUnidade }, async (req) => {
    const e = buscar(req);
    if (e.glpi_itemtype !== "Computer" || !e.glpi_id) return { disponivel: false, motivo: "Este equipamento não veio do inventário do GLPI." };
    const atualizar = req.query?.atualizar === "1";
    if (!atualizar && e.glpi_detalhe) return { disponivel: true, detalhe: JSON.parse(e.glpi_detalhe), em: e.glpi_detalhe_em };
    if (!glpiConfigurado()) return { disponivel: false, motivo: "Integração com o GLPI não configurada." };
    if (atualizar) exigirEscrita(req);
    let detalhe;
    try {
      detalhe = await buscarDetalheComputador(e.glpi_id);
    } catch (ex) {
      req.log.warn({ err: ex.message }, "falha ao buscar detalhe no GLPI");
      if (e.glpi_detalhe) return { disponivel: true, detalhe: JSON.parse(e.glpi_detalhe), em: e.glpi_detalhe_em, aviso: "GLPI indisponível agora — mostrando a última leitura." };
      throw new ErroHttp(502, "Não foi possível consultar o GLPI: " + ex.message);
    }
    // preenche só o que estiver vazio no portal
    const dados = JSON.parse(e.dados || "{}");
    for (const [k, v] of Object.entries(resumoParaCampos(detalhe))) if (!dados[k]) dados[k] = v;
    const agora = Date.now();
    db.prepare(
      `UPDATE equipamentos SET glpi_detalhe = ?, glpi_detalhe_em = ?, dados = ?,
         data_aquisicao = COALESCE(data_aquisicao, ?), garantia_ate = COALESCE(garantia_ate, ?) WHERE id = ?`
    ).run(JSON.stringify(detalhe), agora, JSON.stringify(dados), detalhe.compra?.data || null, detalhe.compra?.garantia_ate || null, e.id);
    return { disponivel: true, detalhe, em: agora };
  });

  // ---------- impressoras: toner e contador via SNMP ----------
  app.post(`${base}/:id/ler-snmp`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    limitarPorIp(req, "snmp", 30, 60_000);
    const e = buscar(req);
    if (e.categoria !== "impressora") throw new ErroHttp(400, "Leitura SNMP é só para impressoras.");
    if (!e.ip) throw new ErroHttp(400, "Cadastre o IP da impressora para ler toner e contador.");
    return registrarLeitura(e);
  });

  app.get("/api/u/:unidade/impressoras/situacao", { preHandler: exigirUnidade }, async (req) => situacaoImpressoras(req.unidadeId));

  app.post(`${base}/importar-glpi`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    if (!glpiConfigurado()) throw new ErroHttp(400, "Integração com o GLPI não configurada no servidor.");
    const categoria = String(req.body?.categoria || "");
    if (!CATEGORIAS.includes(categoria)) throw new ErroHttp(400, "Categoria inválida.");
    try {
      return await importar(req, categoria);
    } catch (e) {
      if (e instanceof ErroHttp) throw e;
      req.log.warn({ err: e.message }, "falha na importação do GLPI");
      throw new ErroHttp(502, "Não foi possível importar do GLPI: " + e.message);
    }
  });
}

