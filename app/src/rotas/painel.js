// Painel do Início: números e alertas da unidade (o que vence, o que está atrasado, quanto se gastou).
import { db } from "../db.js";
import { glpiConfigurado } from "../glpi.js";
import { chamadosDaUnidade } from "./chamados.js";
import { classificacoesVisiveis } from "../permissoes.js";
import { exigirUnidade } from "../sessao.js";
import { monitoresDaUnidade } from "../monitor.js";
import { situacaoImpressoras } from "../impressoras.js";
import { calcularConformidade } from "./conformidade.js";

const dia = (offset = 0) => new Date(Date.now() + offset * 86400_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export default async function rotasPainel(app) {
  app.get("/api/u/:unidade/painel", { preHandler: exigirUnidade }, async (req) => {
    const u = req.unidadeId;
    const hoje = dia(0);
    const em30 = dia(30);
    const em60 = dia(60);
    const mes = hoje.slice(0, 7);
    const alertas = [];
    const add = (nivel, grupo, titulo, data, rota) => alertas.push({ nivel, grupo, titulo, data, rota });
    const nivelData = (d) => (d < hoje ? "vencido" : "proximo");

    // Contratos (aba de contratos + datas do cadastro de fornecedores)
    db.prepare(
      `SELECT c.id, c.objeto, c.numero, c.fim, c.renovacao_automatica, f.nome AS fornecedor FROM contratos c
       LEFT JOIN fornecedores f ON f.id = c.fornecedor_id
       WHERE (c.unidade_id = ? OR c.unidade_id IS NULL) AND c.fim IS NOT NULL AND c.fim <= ?
         AND NOT (c.renovacao_automatica = 1 AND c.fim < ?)`
    ).all(u, em60, hoje).forEach((c) => add(nivelData(c.fim), "Contrato", `${c.fornecedor || "Fornecedor"} — ${c.numero || c.objeto}`, c.fim, "#/fornecedores/contratos"));
    db.prepare(
      `SELECT id, nome, contrato_fim FROM fornecedores f WHERE (unidade_id = ? OR unidade_id IS NULL)
       AND contrato_fim IS NOT NULL AND contrato_fim <= ?
       AND NOT EXISTS (SELECT 1 FROM contratos c WHERE c.fornecedor_id = f.id)`
    ).all(u, em60).forEach((f) => add(nivelData(f.contrato_fim), "Contrato", `${f.nome} — contrato do cadastro`, f.contrato_fim, "#/fornecedores"));

    // Equipamentos: manutenção, calibração, controle de qualidade, baterias, garantia
    const datasEquip = [
      ["medico", "proxima_preventiva", "Preventiva"],
      ["medico", "proxima_calibracao", "Calibração"],
      ["medico", "proximo_controle_qualidade", "Controle de qualidade"],
      ["nobreak", "proxima_troca_baterias", "Troca de baterias"]
    ];
    for (const [cat, campo, rotulo] of datasEquip) {
      db.prepare(
        `SELECT id, nome, json_extract(dados, '$.${campo}') AS d FROM equipamentos
         WHERE unidade_id = ? AND categoria = ? AND status != 'baixado'
           AND json_extract(dados, '$.${campo}') IS NOT NULL AND json_extract(dados, '$.${campo}') != '' AND json_extract(dados, '$.${campo}') <= ?`
      ).all(u, cat, em30).forEach((e) => add(nivelData(e.d), rotulo, e.nome, e.d, `#/equipamentos/${cat}`));
    }
    db.prepare(
      `SELECT nome, categoria, garantia_ate FROM equipamentos WHERE unidade_id = ? AND status != 'baixado'
       AND garantia_ate IS NOT NULL AND garantia_ate BETWEEN ? AND ?`
    ).all(u, hoje, em30).forEach((e) => add("proximo", "Garantia", e.nome, e.garantia_ate, `#/equipamentos/${e.categoria}`));

    // Documentos com revisão vencida
    const cls = classificacoesVisiveis(req.usuario);
    db.prepare(
      `SELECT titulo, codigo, proxima_revisao FROM documentos WHERE (unidade_id = ? OR unidade_id IS NULL)
       AND status = 'vigente' AND proxima_revisao IS NOT NULL AND proxima_revisao <= ?
       AND classificacao IN (${cls.map(() => "?").join(",")})`
    ).all(u, em30, ...cls).forEach((d) => add(nivelData(d.proxima_revisao), "Revisão de documento", `${d.codigo ? d.codigo + " — " : ""}${d.titulo}`, d.proxima_revisao, "#/documentacao"));

    // Pagamentos de serviços
    db.prepare(
      `SELECT s.descricao, s.vencimento, s.valor, f.nome AS fornecedor FROM servicos s LEFT JOIN fornecedores f ON f.id = s.fornecedor_id
       WHERE s.unidade_id = ? AND s.pagamento = 'pendente' AND s.vencimento IS NOT NULL AND s.vencimento <= ?`
    ).all(u, dia(7)).forEach((s) => add(nivelData(s.vencimento), "Pagamento", `${s.fornecedor || "Serviço"} — ${s.descricao.slice(0, 50)}`, s.vencimento, "#/fornecedores/servicos"));

    // Tarefas atrasadas
    db.prepare(
      `SELECT t.titulo, t.prazo, p.id AS projeto_id, p.nome AS projeto FROM tarefas t JOIN projetos p ON p.id = t.projeto_id
       WHERE p.unidade_id = ? AND t.coluna != 'concluido' AND t.prazo IS NOT NULL AND t.prazo < ?`
    ).all(u, hoje).forEach((t) => add("vencido", "Tarefa atrasada", `${t.projeto} — ${t.titulo}`, t.prazo, `#/projetos/${t.projeto_id}`));

    // Disponibilidade: o que está fora do ar agora
    const monitores = monitoresDaUnidade(u);
    monitores.filter((m) => m.status === "offline").forEach((m) =>
      add("vencido", "Fora do ar", `${m.nome} (${m.tipo === "tcp" ? `${m.alvo}:${m.porta}` : m.alvo})`, new Date(m.mudou_em || Date.now()).toISOString().slice(0, 10), m.origem === "link" ? "#/inicio" : "#/servidores"));

    // Toner / suprimentos baixos
    situacaoImpressoras(u).forEach((imp) => imp.suprimentos
      .filter((s) => s.situacao === "baixo" || s.situacao === "acabando")
      .forEach((s) => add(s.situacao === "acabando" ? "vencido" : "proximo", "Suprimento baixo", `${imp.nome} — ${s.descricao} (${s.percentual}%)`, hoje, "#/equipamentos/impressora")));

    alertas.sort((a, b) => (a.nivel === b.nivel ? a.data.localeCompare(b.data) : a.nivel === "vencido" ? -1 : 1));

    // Números
    const equipamentos = Object.fromEntries(["computador", "medico", "nobreak", "impressora"].map((c) => [c, 0]));
    db.prepare("SELECT categoria, COUNT(*) AS n FROM equipamentos WHERE unidade_id = ? AND status != 'baixado' GROUP BY categoria").all(u)
      .forEach((x) => { equipamentos[x.categoria] = x.n; });
    const emManutencao = db.prepare("SELECT COUNT(*) AS n FROM equipamentos WHERE unidade_id = ? AND status = 'manutencao'").get(u).n;
    const gastoMes = db.prepare("SELECT COALESCE(SUM(valor), 0) AS v, COUNT(*) AS n FROM servicos WHERE unidade_id = ? AND substr(data, 1, 7) = ?").get(u, mes);
    const pendente = db.prepare("SELECT COALESCE(SUM(valor), 0) AS v, COUNT(*) AS n FROM servicos WHERE unidade_id = ? AND pagamento = 'pendente'").get(u);
    const projetos = db.prepare(
      `SELECT COUNT(*) AS ativos,
         SUM(CASE WHEN prazo IS NOT NULL AND prazo < ? THEN 1 ELSE 0 END) AS atrasados
       FROM projetos WHERE unidade_id = ? AND status IN ('planejado','andamento')`
    ).get(hoje, u);
    const contratosVigentes = db.prepare(
      "SELECT COUNT(*) AS n FROM contratos WHERE (unidade_id = ? OR unidade_id IS NULL) AND (fim IS NULL OR fim >= ? OR renovacao_automatica = 1)"
    ).get(u, hoje).n;
    const gastos6m = db.prepare(
      `SELECT substr(data, 1, 7) AS mes, COALESCE(SUM(valor), 0) AS total FROM servicos
       WHERE unidade_id = ? AND data >= ? GROUP BY substr(data, 1, 7) ORDER BY mes`
    ).all(u, dia(-185).slice(0, 7) + "-01");

    // Gasto por fornecedor no ano
    const ano = hoje.slice(0, 4);
    const gastoFornecedores = db.prepare(
      `SELECT COALESCE(f.nome, 'Sem fornecedor') AS fornecedor, SUM(s.valor) AS total, COUNT(*) AS n
       FROM servicos s LEFT JOIN fornecedores f ON f.id = s.fornecedor_id
       WHERE s.unidade_id = ? AND substr(s.data, 1, 4) = ? AND s.valor > 0
       GROUP BY COALESCE(f.nome, 'Sem fornecedor') ORDER BY total DESC`
    ).all(u, ano);

    const conf = calcularConformidade(u, req.usuario);
    const disponibilidade = { total: monitores.length, online: monitores.filter((m) => m.status === "online").length, offline: monitores.filter((m) => m.status === "offline").length };

    let chamados = null;
    if (glpiConfigurado()) {
      try {
        const r = await chamadosDaUnidade(u);
        const porStatus = {};
        r.chamados.forEach((c) => { porStatus[c.status] = (porStatus[c.status] || 0) + 1; });
        chamados = { abertos: r.chamados.length, porStatus, altaPrioridade: r.chamados.filter((c) => (c.prioridadeCodigo || 0) >= 4).length };
      } catch {
        chamados = { erro: true };
      }
    }

    return {
      alertas: alertas.slice(0, 40),
      totalAlertas: alertas.length,
      numeros: {
        equipamentos, emManutencao,
        gastoMes: gastoMes.v, servicosMes: gastoMes.n,
        pagamentosPendentes: pendente.v, qtdPagamentosPendentes: pendente.n,
        projetosAtivos: projetos.ativos || 0, projetosAtrasados: projetos.atrasados || 0,
        contratosVigentes
      },
      gastos6m,
      gastoFornecedores: { ano, itens: gastoFornecedores },
      disponibilidade,
      conformidade: { geral: conf.geral, resumo: conf.resumo },
      chamados
    };
  });
}
