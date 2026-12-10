// Chamados em aberto no GLPI, filtrados pela entidade da unidade.
import { config } from "../config.js";
import { db } from "../db.js";
import { glpiConfigurado, comSessao, buscar, buscarTodos, linkItem } from "../glpi.js";
import { ErroHttp, exigirUnidade } from "../sessao.js";

const STATUS = { 1: "Novo", 2: "Em atendimento", 3: "Planejado", 4: "Pendente", 5: "Solucionado", 6: "Fechado" };
const PRIORIDADE = { 1: "Muito baixa", 2: "Baixa", 3: "Média", 4: "Alta", 5: "Muito alta", 6: "Crítica" };

// Campos da busca do Ticket (search options)
const F = { id: 2, titulo: 1, status: 12, abertura: 15, atualizacao: 19, prioridade: 3, categoria: 7, tecnico: 5, entidade: 80 };

const cache = new Map(); // unidade -> { quando, dados }
const cacheInd = new Map();

/** Chamado quando a entidade do GLPI de uma unidade muda. */
export function limparCacheChamados(unidadeId) {
  cache.delete(unidadeId);
  for (const k of cacheInd.keys()) if (k.startsWith(unidadeId + ":")) cacheInd.delete(k);
}

export async function chamadosAbertos(entidadeId) {
  return comSessao(async (token) => {
    const criterios = [{ field: F.status, searchtype: "equals", value: "notold" }];
    if (entidadeId != null) criterios.push({ field: F.entidade, searchtype: "equals", value: entidadeId });
    const { linhas } = await buscar(token, "Ticket", {
      criterios,
      campos: [F.id, F.titulo, F.status, F.abertura, F.atualizacao, F.prioridade, F.categoria, F.tecnico],
      ordenarPor: F.atualizacao,
      fim: 99
    });
    return linhas.map((l) => ({
      id: Number(l[F.id]),
      titulo: String(l[F.titulo] ?? ""),
      status: STATUS[l[F.status]] || String(l[F.status] ?? ""),
      statusCodigo: Number(l[F.status]) || null,
      prioridade: PRIORIDADE[l[F.prioridade]] || "",
      prioridadeCodigo: Number(l[F.prioridade]) || null,
      categoria: String(l[F.categoria] ?? ""),
      tecnico: Array.isArray(l[F.tecnico]) ? l[F.tecnico].join(", ") : String(l[F.tecnico] ?? ""),
      abertura: l[F.abertura] || null,
      atualizacao: l[F.atualizacao] || null,
      link: linkItem("Ticket", l[F.id])
    }));
  });
}

/** Usado também pelo painel do Início. */
export async function chamadosDaUnidade(unidadeId, forcar = false) {
  const un = db.prepare("SELECT glpi_entidade_id FROM unidades WHERE id = ?").get(unidadeId);
  const c = cache.get(unidadeId);
  if (!forcar && c && Date.now() - c.quando < config.glpi.cacheSegundos * 1000) return { ...c.dados, emCache: true };
  const chamados = await chamadosAbertos(un?.glpi_entidade_id ?? null);
  const dados = {
    chamados,
    filtradoPorEntidade: un?.glpi_entidade_id != null,
    urlNovo: `${config.glpi.url}/front/ticket.form.php`,
    atualizadoEm: Date.now()
  };
  cache.set(unidadeId, { quando: Date.now(), dados });
  return dados;
}

// ---------- indicadores: chamados por categoria e tempo médio de solução ----------
const F_SOLUCAO = 17; // data de solução (solvedate)

function dataGlpi(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 00:00:00`;
}
const ms = (s) => (s ? Date.parse(String(s).replace(" ", "T")) : NaN);

export async function indicadoresChamados(unidadeId, dias = 90, forcar = false) {
  const chave = `${unidadeId}:${dias}`;
  const c = cacheInd.get(chave);
  if (!forcar && c && Date.now() - c.quando < 5 * 60_000) return c.dados;
  const un = db.prepare("SELECT glpi_entidade_id FROM unidades WHERE id = ?").get(unidadeId);
  const inicio = new Date(Date.now() - dias * 86400_000);
  const linhas = await comSessao((token) => {
    const criterios = [{ field: F.abertura, searchtype: "morethan", value: dataGlpi(inicio) }];
    if (un?.glpi_entidade_id != null) criterios.push({ field: F.entidade, searchtype: "equals", value: un.glpi_entidade_id });
    return buscarTodos(token, "Ticket", { criterios, campos: [F.id, F.categoria, F.status, F.abertura, F_SOLUCAO], ordenarPor: F.abertura }, 5000);
  });
  const cats = new Map();
  let somaHoras = 0, resolvidos = 0, abertos = 0;
  for (const l of linhas) {
    const categoria = String(l[F.categoria] || "").trim() || "Sem categoria";
    const st = Number(l[F.status]);
    const aberto = st >= 1 && st <= 4;
    const horas = (ms(l[F_SOLUCAO]) - ms(l[F.abertura])) / 3600_000;
    if (!cats.has(categoria)) cats.set(categoria, { categoria, total: 0, abertos: 0, somaHoras: 0, resolvidos: 0 });
    const k = cats.get(categoria);
    k.total++;
    if (aberto) { k.abertos++; abertos++; }
    if (Number.isFinite(horas) && horas >= 0) { k.somaHoras += horas; k.resolvidos++; somaHoras += horas; resolvidos++; }
  }
  const porCategoria = [...cats.values()]
    .map((k) => ({ categoria: k.categoria, total: k.total, abertos: k.abertos, tempoMedioHoras: k.resolvidos ? Math.round((k.somaHoras / k.resolvidos) * 10) / 10 : null }))
    .sort((a, b) => b.total - a.total);
  const dados = {
    dias,
    total: linhas.length,
    abertos,
    resolvidos,
    tempoMedioHoras: resolvidos ? Math.round((somaHoras / resolvidos) * 10) / 10 : null,
    porCategoria,
    filtradoPorEntidade: un?.glpi_entidade_id != null,
    atualizadoEm: Date.now()
  };
  cacheInd.set(chave, { quando: Date.now(), dados });
  return dados;
}

export default async function rotasChamados(app) {
  app.get("/api/u/:unidade/chamados/indicadores", { preHandler: exigirUnidade }, async (req) => {
    if (!glpiConfigurado()) return { configurado: false };
    const dias = [30, 90, 180, 365].includes(Number(req.query?.dias)) ? Number(req.query.dias) : 90;
    try {
      return { configurado: true, ...(await indicadoresChamados(req.unidadeId, dias, req.query?.atualizar === "1")) };
    } catch (e) {
      req.log.warn({ err: e.message }, "falha nos indicadores do GLPI");
      throw new ErroHttp(502, "Não foi possível consultar o GLPI agora.");
    }
  });

  app.get("/api/u/:unidade/chamados", { preHandler: exigirUnidade }, async (req) => {
    if (!glpiConfigurado()) return { configurado: false, chamados: [] };
    try {
      return { configurado: true, ...(await chamadosDaUnidade(req.unidadeId, req.query?.atualizar === "1")) };
    } catch (e) {
      req.log.warn({ err: e.message }, "falha ao consultar GLPI");
      throw new ErroHttp(502, "Não foi possível consultar o GLPI agora. Tente novamente em instantes.");
    }
  });
}
