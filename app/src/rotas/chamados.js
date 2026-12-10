// Chamados em aberto no GLPI, filtrados pela entidade da unidade.
import { config } from "../config.js";
import { db } from "../db.js";
import { glpiConfigurado, comSessao, buscar, linkItem } from "../glpi.js";
import { ErroHttp, exigirUnidade } from "../sessao.js";

const STATUS = { 1: "Novo", 2: "Em atendimento", 3: "Planejado", 4: "Pendente", 5: "Solucionado", 6: "Fechado" };
const PRIORIDADE = { 1: "Muito baixa", 2: "Baixa", 3: "Média", 4: "Alta", 5: "Muito alta", 6: "Crítica" };

// Campos da busca do Ticket (search options)
const F = { id: 2, titulo: 1, status: 12, abertura: 15, atualizacao: 19, prioridade: 3, categoria: 7, tecnico: 5, entidade: 80 };

const cache = new Map(); // unidade -> { quando, dados }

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

export default async function rotasChamados(app) {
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
