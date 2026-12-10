// Integração com o GLPI (API REST v1 — apirest.php, disponível no GLPI 10 e 11).
// O portal usa um token de usuário de serviço (somente leitura) e filtra pela entidade da unidade.
import http from "node:http";
import https from "node:https";
import { config, glpiConfigurado } from "../config.js";
import { db } from "../db.js";
import { ErroHttp, exigirUnidade } from "../sessao.js";

const STATUS = { 1: "Novo", 2: "Em atendimento", 3: "Planejado", 4: "Pendente", 5: "Solucionado", 6: "Fechado" };
const PRIORIDADE = { 1: "Muito baixa", 2: "Baixa", 3: "Média", 4: "Alta", 5: "Muito alta", 6: "Crítica" };

// Campos da busca do GLPI (search options do Ticket)
const F = { id: 2, titulo: 1, status: 12, abertura: 15, atualizacao: 19, prioridade: 3, categoria: 7, tecnico: 5, entidade: 80 };

const cache = new Map(); // unidade -> { quando, dados }

function requisitar(caminho, headers) {
  const url = new URL(config.glpi.url + caminho);
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      method: "GET",
      headers: { "Content-Type": "application/json", "App-Token": config.glpi.appToken, ...headers },
      timeout: 10_000,
      rejectUnauthorized: !config.glpi.ignorarTls
    }, (res) => {
      let corpo = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { corpo += c; if (corpo.length > 5_000_000) req.destroy(new Error("resposta grande demais")); });
      res.on("end", () => {
        let json = null;
        try { json = corpo ? JSON.parse(corpo) : null; } catch { /* corpo não-JSON */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
        else reject(new Error(`GLPI respondeu ${res.statusCode}`));
      });
    });
    req.on("timeout", () => req.destroy(new Error("tempo esgotado ao falar com o GLPI")));
    req.on("error", reject);
    req.end();
  });
}

async function buscarChamados(entidadeId) {
  const sessao = await requisitar("/apirest.php/initSession", { Authorization: `user_token ${config.glpi.userToken}` });
  const token = sessao?.session_token;
  if (!token) throw new Error("GLPI não retornou sessão");
  try {
    const p = new URLSearchParams();
    let i = 0;
    p.set(`criteria[${i}][field]`, F.status);
    p.set(`criteria[${i}][searchtype]`, "equals");
    p.set(`criteria[${i}][value]`, "notold"); // não solucionados/fechados
    if (entidadeId != null) {
      i++;
      p.set(`criteria[${i}][link]`, "AND");
      p.set(`criteria[${i}][field]`, F.entidade);
      p.set(`criteria[${i}][searchtype]`, "equals");
      p.set(`criteria[${i}][value]`, entidadeId);
    }
    [F.id, F.titulo, F.status, F.abertura, F.atualizacao, F.prioridade, F.categoria, F.tecnico]
      .forEach((f, k) => p.set(`forcedisplay[${k}]`, f));
    p.set("sort", F.atualizacao);
    p.set("order", "DESC");
    p.set("range", "0-99");
    const r = await requisitar(`/apirest.php/search/Ticket?${p.toString()}`, { "Session-Token": token });
    return (r?.data || []).map((l) => ({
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
      link: `${config.glpi.url}/front/ticket.form.php?id=${encodeURIComponent(l[F.id])}`
    }));
  } finally {
    requisitar("/apirest.php/killSession", { "Session-Token": token }).catch(() => {});
  }
}

export default async function rotasChamados(app) {
  app.get("/api/u/:unidade/chamados", { preHandler: exigirUnidade }, async (req) => {
    if (!glpiConfigurado()) return { configurado: false, chamados: [] };
    const un = db.prepare("SELECT glpi_entidade_id FROM unidades WHERE id = ?").get(req.unidadeId);
    const chave = req.unidadeId;
    const c = cache.get(chave);
    const forcar = req.query?.atualizar === "1";
    if (!forcar && c && Date.now() - c.quando < config.glpi.cacheSegundos * 1000) {
      return { configurado: true, ...c.dados, emCache: true };
    }
    try {
      const chamados = await buscarChamados(un?.glpi_entidade_id ?? null);
      const dados = {
        chamados,
        filtradoPorEntidade: un?.glpi_entidade_id != null,
        urlNovo: `${config.glpi.url}/front/ticket.form.php`,
        atualizadoEm: Date.now()
      };
      cache.set(chave, { quando: Date.now(), dados });
      return { configurado: true, ...dados };
    } catch (e) {
      req.log.warn({ err: e.message }, "falha ao consultar GLPI");
      throw new ErroHttp(502, "Não foi possível consultar o GLPI agora. Tente novamente em instantes.");
    }
  });
}
