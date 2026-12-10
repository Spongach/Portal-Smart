// Ficha completa de um computador a partir do GLPI (o que o GLPI Agent inventariou):
// processador, memória, discos, rede, placa de vídeo, sistema operacional, compra/garantia e softwares.
// A API do GLPI devolve estruturas um pouco diferentes entre versões; o parser é tolerante a isso.
import { config } from "./config.js";
import { comSessao } from "./glpi.js";
import http from "node:http";
import https from "node:https";

function obter(caminho, token) {
  const url = new URL(config.glpi.url + caminho);
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      method: "GET",
      headers: { "Content-Type": "application/json", "App-Token": config.glpi.appToken, "Session-Token": token },
      timeout: 20_000,
      rejectUnauthorized: !config.glpi.ignorarTls
    }, (res) => {
      let corpo = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { corpo += c; if (corpo.length > 20_000_000) req.destroy(new Error("resposta grande demais")); });
      res.on("end", () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(corpo)); } catch { resolve(null); }
        } else reject(new Error(`GLPI respondeu ${res.statusCode}`));
      });
    });
    req.on("timeout", () => req.destroy(new Error("tempo esgotado ao falar com o GLPI")));
    req.on("error", reject);
    req.end();
  });
}

/** Transforma {id: {...}} / [{...}] / [{nome: {...}}] numa lista simples de objetos. */
function lista(x) {
  if (!x) return [];
  const valores = Array.isArray(x) ? x : typeof x === "object" ? Object.values(x) : [];
  return valores.flatMap((v) => {
    if (!v || typeof v !== "object") return [];
    if (Array.isArray(v)) return lista(v);
    const chaves = Object.keys(v);
    // wrapper do tipo { "name": { ...campos } }
    if (chaves.length === 1 && v[chaves[0]] && typeof v[chaves[0]] === "object" && !Array.isArray(v[chaves[0]])) return [v[chaves[0]]];
    return [v];
  });
}

const txt = (v) => (v === null || v === undefined ? "" : String(v).replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").trim());
const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
const primeiro = (o, ...chaves) => { for (const k of chaves) if (o?.[k] !== undefined && o[k] !== null && o[k] !== "" && o[k] !== 0) return o[k]; return null; };

function ipsDe(porta) {
  const achados = new Set();
  const varrer = (o) => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(v) && (k === "name" || k === "ip" || k === "address")) achados.add(v);
      else if (typeof v === "object") varrer(v);
    }
  };
  varrer(porta);
  return [...achados].filter((ip) => !ip.startsWith("127."));
}

export function normalizarDetalhe(pc, so) {
  const dev = pc?._devices || {};
  const cpu = lista(dev.Item_DeviceProcessor).map((d) => ({
    nome: txt(primeiro(d, "deviceprocessors_id", "designation", "name")),
    nucleos: num(primeiro(d, "nbcores")),
    threads: num(primeiro(d, "nbthreads")),
    frequencia_mhz: num(primeiro(d, "frequency", "frequence"))
  }));
  const memorias = lista(dev.Item_DeviceMemory).map((d) => ({
    nome: txt(primeiro(d, "devicememories_id", "designation")),
    tamanho_mb: num(primeiro(d, "size")),
    slot: txt(primeiro(d, "busID"))
  }));
  const armazenamento = lista(dev.Item_DeviceHardDrive).map((d) => ({
    nome: txt(primeiro(d, "deviceharddrives_id", "designation")),
    capacidade_mb: num(primeiro(d, "capacity")),
    serie: txt(primeiro(d, "serial"))
  }));
  const video = lista(dev.Item_DeviceGraphicCard).map((d) => txt(primeiro(d, "devicegraphiccards_id", "designation"))).filter(Boolean);
  const discos = lista(pc?._disks).map((d) => ({
    nome: txt(primeiro(d, "name", "device")),
    ponto: txt(primeiro(d, "mountpoint")),
    total_mb: num(primeiro(d, "totalsize")),
    livre_mb: num(primeiro(d, "freesize")),
    sistema_arquivos: txt(primeiro(d, "filesystems_id"))
  })).filter((d) => d.total_mb);
  const rede = Object.values(pc?._networkports || {}).flatMap(lista).map((p) => ({
    nome: txt(primeiro(p, "name", "logical_number")),
    mac: txt(primeiro(p, "mac")),
    ips: ipsDe(p)
  })).filter((p) => p.mac || p.ips.length);
  const info = lista(pc?._infocoms)[0] || (pc?._infocoms && !Array.isArray(pc._infocoms) && pc._infocoms.buy_date !== undefined ? pc._infocoms : null);
  let garantiaAte = null;
  if (info?.warranty_date && Number(info?.warranty_duration) > 0) {
    const d = new Date(info.warranty_date + "T00:00:00");
    d.setMonth(d.getMonth() + Number(info.warranty_duration));
    garantiaAte = d.toISOString().slice(0, 10);
  }
  const soItem = lista(so)[0] || null;
  const softwares = lista(pc?._softwares).map((s) => ({
    nome: txt(primeiro(s, "softwares_id", "name")),
    versao: txt(primeiro(s, "softwareversions_id", "version"))
  })).filter((s) => s.nome && !/^\d+$/.test(s.nome)).sort((a, b) => a.nome.localeCompare(b.nome));

  const memoriaTotal = memorias.reduce((t, m) => t + (m.tamanho_mb || 0), 0) || null;
  return {
    sistema: soItem ? {
      nome: txt(primeiro(soItem, "operatingsystems_id")),
      versao: txt(primeiro(soItem, "operatingsystemversions_id")),
      edicao: txt(primeiro(soItem, "operatingsystemeditions_id")),
      arquitetura: txt(primeiro(soItem, "operatingsystemarchitectures_id")),
      kernel: txt(primeiro(soItem, "operatingsystemkernelversions_id")),
      licenca: txt(primeiro(soItem, "licenseid"))
    } : null,
    processadores: cpu,
    memoria: { total_mb: memoriaTotal, modulos: memorias },
    armazenamento,
    discos,
    rede,
    video,
    compra: info ? {
      data: txt(info.buy_date) || null,
      valor: num(info.value),
      fornecedor: txt(primeiro(info, "suppliers_id")),
      nota_fiscal: txt(primeiro(info, "bill")),
      garantia_ate: garantiaAte
    } : null,
    softwares,
    geral: {
      fabricante: txt(primeiro(pc, "manufacturers_id")),
      modelo: txt(primeiro(pc, "computermodels_id")),
      tipo: txt(primeiro(pc, "computertypes_id")),
      serie: txt(primeiro(pc, "serial")),
      uuid: txt(primeiro(pc, "uuid")),
      usuario_logado: txt(primeiro(pc, "contact")),
      ultimo_inventario: txt(primeiro(pc, "last_inventory_update")) || null,
      ultimo_boot: txt(primeiro(pc, "last_boot")) || null,
      local: txt(primeiro(pc, "locations_id"))
    }
  };
}

export async function buscarDetalheComputador(glpiId) {
  return comSessao(async (token) => {
    const id = encodeURIComponent(glpiId);
    const pc = await obter(`/apirest.php/Computer/${id}?expand_dropdowns=true&with_devices=true&with_disks=true&with_networkports=true&with_infocoms=true&with_softwares=true`, token);
    let so = null;
    try { so = await obter(`/apirest.php/Computer/${id}/Item_OperatingSystem?expand_dropdowns=true`, token); } catch { /* opcional */ }
    return normalizarDetalhe(pc, so);
  });
}

/** Resumo legível para preencher os campos locais vazios. */
export function resumoParaCampos(d) {
  const r = {};
  if (d.processadores[0]?.nome) r.processador = d.processadores[0].nome;
  if (d.memoria.total_mb) r.memoria = `${Math.round(d.memoria.total_mb / 1024)} GB`;
  const totalDisco = d.armazenamento.reduce((t, a) => t + (a.capacidade_mb || 0), 0);
  if (totalDisco) r.armazenamento = totalDisco >= 1_000_000 ? `${(totalDisco / 1_000_000).toFixed(1)} TB` : `${Math.round(totalDisco / 1000)} GB`;
  if (d.sistema?.nome) r.sistema_operacional = [d.sistema.nome, d.sistema.versao].filter(Boolean).join(" ");
  return r;
}
