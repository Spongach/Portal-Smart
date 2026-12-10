// Cliente da API REST v1 do GLPI (apirest.php — disponível no GLPI 10 e 11).
// Usado pelos chamados e pela importação de equipamentos inventariados pelo GLPI Agent.
import http from "node:http";
import https from "node:https";
import { config, glpiConfigurado } from "./config.js";

export { glpiConfigurado };

function requisitar(caminho, headers) {
  const url = new URL(config.glpi.url + caminho);
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      method: "GET",
      headers: { "Content-Type": "application/json", "App-Token": config.glpi.appToken, ...headers },
      timeout: 15_000,
      rejectUnauthorized: !config.glpi.ignorarTls
    }, (res) => {
      let corpo = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { corpo += c; if (corpo.length > 20_000_000) req.destroy(new Error("resposta grande demais")); });
      res.on("end", () => {
        let json = null;
        try { json = corpo ? JSON.parse(corpo) : null; } catch { /* corpo não-JSON */ }
        // 206 = resposta parcial (paginação) — também é sucesso
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
        else reject(new Error(`GLPI respondeu ${res.statusCode}`));
      });
    });
    req.on("timeout", () => req.destroy(new Error("tempo esgotado ao falar com o GLPI")));
    req.on("error", reject);
    req.end();
  });
}

/** Abre sessão, executa fn(token) e encerra a sessão. */
export async function comSessao(fn) {
  const sessao = await requisitar("/apirest.php/initSession", { Authorization: `user_token ${config.glpi.userToken}` });
  const token = sessao?.session_token;
  if (!token) throw new Error("GLPI não retornou sessão");
  try {
    return await fn(token);
  } finally {
    requisitar("/apirest.php/killSession", { "Session-Token": token }).catch(() => {});
  }
}

/**
 * Busca no motor de pesquisa do GLPI.
 * criterios: [{ field, searchtype, value, link }]
 * campos: ids das "search options" a exibir
 */
export async function buscar(token, itemtype, { criterios = [], campos = [], ordenarPor, ordem = "DESC", inicio = 0, fim = 99 }) {
  const p = new URLSearchParams();
  criterios.forEach((c, i) => {
    if (i > 0) p.set(`criteria[${i}][link]`, c.link || "AND");
    p.set(`criteria[${i}][field]`, c.field);
    p.set(`criteria[${i}][searchtype]`, c.searchtype || "equals");
    p.set(`criteria[${i}][value]`, c.value);
  });
  campos.forEach((f, k) => p.set(`forcedisplay[${k}]`, f));
  if (ordenarPor) { p.set("sort", ordenarPor); p.set("order", ordem); }
  p.set("range", `${inicio}-${fim}`);
  const r = await requisitar(`/apirest.php/search/${encodeURIComponent(itemtype)}?${p.toString()}`, { "Session-Token": token });
  return { linhas: r?.data || [], total: Number(r?.totalcount ?? (r?.data || []).length) };
}

/** Busca paginada de todos os itens (limite de segurança). */
export async function buscarTodos(token, itemtype, opcoes, limite = 5000) {
  const lote = 200;
  const todos = [];
  for (let inicio = 0; inicio < limite; inicio += lote) {
    const { linhas, total } = await buscar(token, itemtype, { ...opcoes, inicio, fim: inicio + lote - 1 });
    todos.push(...linhas);
    if (todos.length >= total || linhas.length < lote) break;
  }
  return todos;
}

export const linkItem = (itemtype, id) => {
  const pagina = { Computer: "computer", Printer: "printer", Peripheral: "peripheral", Monitor: "monitor", NetworkEquipment: "networkequipment", Ticket: "ticket" }[itemtype];
  return pagina ? `${config.glpi.url}/front/${pagina}.form.php?id=${encodeURIComponent(id)}` : null;
};
