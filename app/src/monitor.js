// Monitoramento de disponibilidade: ping (ICMP), porta TCP ou HTTP(S), a cada MONITOR_INTERVALO segundos.
// Regras:
//   - "offline" só depois de 2 falhas seguidas (evita alarme falso por um pacote perdido)
//   - cada mudança de status vira um evento (histórico de quedas)
//   - histórico de checagens guardado por 7 dias (para o % de disponibilidade)
import net from "node:net";
import http from "node:http";
import https from "node:https";
import { spawn } from "node:child_process";
import { db } from "./db.js";

const INTERVALO = Math.max(15, parseInt(process.env.MONITOR_INTERVALO, 10) || 60) * 1000;
const ATIVO = !/^(0|false|nao|não)$/i.test(process.env.MONITOR_ATIVO || "true");
const PARALELO = 16;
const FALHAS_PARA_OFFLINE = 2;
const RETENCAO_DIAS = 7;

// ---------------- checagens ----------------
function checarTcp(host, porta, timeout = 3000) {
  return new Promise((resolve) => {
    const inicio = performance.now();
    const s = net.connect({ host, port: porta });
    const fim = (ok, erro) => { s.destroy(); resolve({ ok, latencia: ok ? Math.round(performance.now() - inicio) : null, erro }); };
    s.setTimeout(timeout, () => fim(false, `sem resposta na porta ${porta}`));
    s.once("connect", () => fim(true));
    s.once("error", (e) => fim(false, e.code === "ECONNREFUSED" ? `porta ${porta} recusou conexão` : e.code || e.message));
  });
}

function checarHttp(url, timeout = 5000) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve({ ok: false, erro: "URL inválida" }); }
    const mod = u.protocol === "https:" ? https : http;
    const inicio = performance.now();
    // certificados internos costumam ser autoassinados: aqui só importa se o serviço responde
    const req = mod.request(u, { method: "GET", timeout, rejectUnauthorized: false, headers: { "User-Agent": "PortalSmart-Monitor/1.0" } }, (res) => {
      const latencia = Math.round(performance.now() - inicio);
      res.destroy();
      if (res.statusCode < 500) resolve({ ok: true, latencia, codigo: res.statusCode });
      else resolve({ ok: false, latencia, erro: `HTTP ${res.statusCode}` });
    });
    req.on("timeout", () => req.destroy(new Error("sem resposta")));
    req.on("error", (e) => resolve({ ok: false, erro: e.code || e.message }));
    req.end();
  });
}

function checarPing(host, timeout = 2) {
  return new Promise((resolve) => {
    let saida = "";
    let p;
    try {
      p = spawn("ping", ["-c", "1", "-W", String(timeout), "-n", host], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return resolve({ ok: false, erro: "ping indisponível no servidor", config: true });
    }
    p.stdout.on("data", (d) => { saida += d; });
    p.stderr.on("data", (d) => { saida += d; });
    p.on("error", () => resolve({ ok: false, erro: "ping indisponível no servidor", config: true }));
    p.on("close", (codigo) => {
      if (codigo === 0) {
        const m = /time[=<]([\d.]+)\s*ms/.exec(saida);
        return resolve({ ok: true, latencia: m ? Math.max(1, Math.round(Number(m[1]))) : null });
      }
      if (/not permitted|permission denied|socket/i.test(saida)) return resolve({ ok: false, erro: "sem permissão para ping (ICMP) no container", config: true });
      resolve({ ok: false, erro: "sem resposta ao ping" });
    });
  });
}

export async function executarChecagem(m) {
  if (m.tipo === "tcp") return checarTcp(m.alvo, m.porta);
  if (m.tipo === "http") return checarHttp(m.alvo);
  return checarPing(m.alvo);
}

// ---------------- registro do resultado ----------------
function registrar(m, r) {
  const agora = Date.now();
  db.prepare("INSERT INTO monitor_checagens (monitor_id, quando, ok, latencia_ms) VALUES (?, ?, ?, ?)").run(m.id, agora, r.ok ? 1 : 0, r.latencia ?? null);
  const falhas = r.ok ? 0 : m.falhas_seguidas + 1;
  let status = m.status;
  if (r.config) status = "erro";
  else if (r.ok) status = "online";
  else if (falhas >= FALHAS_PARA_OFFLINE || m.status === "pendente") status = "offline";
  const mudou = status !== m.status;
  db.prepare(
    `UPDATE monitores SET status = ?, latencia_ms = ?, ultimo_erro = ?, falhas_seguidas = ?, ultima_checagem = ?, mudou_em = CASE WHEN ? THEN ? ELSE mudou_em END WHERE id = ?`
  ).run(status, r.ok ? r.latencia ?? null : null, r.ok ? null : r.erro || "falha", falhas, agora, mudou ? 1 : 0, agora, m.id);
  if (mudou && (m.status !== "pendente" || status === "offline")) {
    db.prepare("INSERT INTO monitor_eventos (monitor_id, quando, status, detalhe) VALUES (?, ?, ?, ?)").run(m.id, agora, status, r.ok ? null : r.erro || null);
  }
  return status;
}

export async function checarMonitor(id) {
  const m = db.prepare("SELECT * FROM monitores WHERE id = ?").get(id);
  if (!m) return null;
  const r = await executarChecagem(m);
  registrar(m, r);
  return db.prepare("SELECT * FROM monitores WHERE id = ?").get(id);
}

let rodando = false;
export async function ciclo() {
  if (rodando) return;
  rodando = true;
  try {
    const fila = db.prepare("SELECT * FROM monitores WHERE ativo = 1").all();
    const trabalhadores = Array.from({ length: Math.min(PARALELO, fila.length) }, async () => {
      while (fila.length) {
        const m = fila.shift();
        try { registrar(m, await executarChecagem(m)); } catch (e) { console.error("[monitor]", m.alvo, e.message); }
      }
    });
    await Promise.all(trabalhadores);
  } finally {
    rodando = false;
  }
}

export function expurgarChecagens() {
  const limite = Date.now() - RETENCAO_DIAS * 86400_000;
  db.prepare("DELETE FROM monitor_checagens WHERE quando < ?").run(limite);
  db.prepare("DELETE FROM monitor_eventos WHERE quando < ?").run(Date.now() - 90 * 86400_000);
}

export function iniciarMonitoramento() {
  if (!ATIVO) { console.log("[monitor] desativado (MONITOR_ATIVO=false)"); return; }
  setTimeout(ciclo, 3000).unref();
  setInterval(ciclo, INTERVALO).unref();
  setInterval(expurgarChecagens, 6 * 3600_000).unref();
  console.log(`[monitor] ativo — checagem a cada ${INTERVALO / 1000}s`);
}

// ---------------- vínculo com servidores e links ----------------
/**
 * Cria/atualiza/remove o monitor de um servidor ou link conforme o cadastro.
 * cfg: { monitorar, tipo, porta }  — alvo é derivado do IP/hostname/URL do item.
 */
export function sincronizarMonitor(origem, item, cfg) {
  const existente = db.prepare("SELECT * FROM monitores WHERE origem = ? AND origem_id = ?").get(origem, item.id);
  if (!cfg?.monitorar) {
    if (existente) db.prepare("DELETE FROM monitores WHERE id = ?").run(existente.id);
    return null;
  }
  let tipo, alvo, porta = null;
  if (origem === "link") {
    tipo = "http"; alvo = item.url;
  } else {
    tipo = cfg.tipo || "ping";
    const host = item.ip || item.hostname;
    if (tipo === "http") alvo = item.url_web;
    else alvo = host;
    if (tipo === "tcp") porta = cfg.porta || item.porta_ssh || item.porta_rdp || null;
  }
  if (!alvo) throw Object.assign(new Error(tipo === "http" ? "Para monitorar por HTTP, preencha o acesso web (URL)." : "Para monitorar, preencha o IP ou hostname."), { statusCode: 400 });
  if (tipo === "tcp" && !porta) throw Object.assign(new Error("Informe a porta TCP a monitorar."), { statusCode: 400 });
  if (existente) {
    const mudouAlvo = existente.tipo !== tipo || existente.alvo !== alvo || existente.porta !== porta;
    db.prepare(`UPDATE monitores SET unidade_id = ?, tipo = ?, alvo = ?, porta = ?, ativo = 1 ${mudouAlvo ? ", status = 'pendente', falhas_seguidas = 0" : ""} WHERE id = ?`)
      .run(item.unidade_id, tipo, alvo, porta, existente.id);
    if (mudouAlvo) setImmediate(() => checarMonitor(existente.id).catch(() => {}));
    return existente.id;
  }
  const r = db.prepare("INSERT INTO monitores (unidade_id, origem, origem_id, tipo, alvo, porta) VALUES (?, ?, ?, ?, ?, ?)")
    .run(item.unidade_id, origem, item.id, tipo, alvo, porta);
  if (ATIVO) setImmediate(() => checarMonitor(Number(r.lastInsertRowid)).catch(() => {}));
  return r.lastInsertRowid;
}

export function removerMonitor(origem, id) {
  db.prepare("DELETE FROM monitores WHERE origem = ? AND origem_id = ?").run(origem, id);
}

/** Monitores visíveis numa unidade (servidores da unidade + links da unidade e globais). */
export function monitoresDaUnidade(unidadeId) {
  const desde = Date.now() - 86400_000;
  return db.prepare(
    `SELECT m.*,
       COALESCE(s.nome, l.nome) AS nome,
       COALESCE(s.tipo, 'link') AS tipo_item,
       (SELECT ROUND(AVG(c.ok) * 100, 1) FROM monitor_checagens c WHERE c.monitor_id = m.id AND c.quando > ?) AS disponibilidade_24h,
       (SELECT COUNT(*) FROM monitor_eventos e WHERE e.monitor_id = m.id AND e.status = 'offline' AND e.quando > ?) AS quedas_24h
     FROM monitores m
     LEFT JOIN servidores s ON m.origem = 'servidor' AND s.id = m.origem_id
     LEFT JOIN links l ON m.origem = 'link' AND l.id = m.origem_id
     WHERE (m.unidade_id = ? OR m.unidade_id IS NULL) AND (s.id IS NOT NULL OR l.id IS NOT NULL)
     ORDER BY CASE m.status WHEN 'offline' THEN 0 WHEN 'erro' THEN 1 WHEN 'pendente' THEN 2 ELSE 3 END, nome COLLATE NOCASE`
  ).all(desde, desde, unidadeId);
}
