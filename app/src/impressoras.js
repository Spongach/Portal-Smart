// Leitura de toner e contador das impressoras de rede via SNMP (Printer-MIB, RFC 3805).
// Funciona com praticamente todas as impressoras de rede (Brother, HP, Samsung, Ricoh, Kyocera...).
import snmp from "net-snmp";
import { db } from "./db.js";

const OID = {
  contador: "1.3.6.1.2.1.43.10.2.1.4",      // prtMarkerLifeCount
  descricao: "1.3.6.1.2.1.43.11.1.1.6",     // prtMarkerSuppliesDescription
  tipo: "1.3.6.1.2.1.43.11.1.1.5",          // prtMarkerSuppliesType
  maximo: "1.3.6.1.2.1.43.11.1.1.8",        // prtMarkerSuppliesMaxCapacity
  nivel: "1.3.6.1.2.1.43.11.1.1.9"          // prtMarkerSuppliesLevel
};
const TIPOS = { 3: "toner", 4: "resíduo de toner", 5: "tinta", 6: "cartucho", 7: "tinta", 9: "cilindro", 10: "revelador", 15: "fusor", 20: "cartucho", 21: "kit de manutenção" };

const PORTA = parseInt(process.env.SNMP_PORTA, 10) || 161;
const COMUNIDADE = process.env.SNMP_COMUNIDADE || "public";
const INTERVALO_MIN = Math.max(5, parseInt(process.env.IMPRESSORA_INTERVALO_MIN, 10) || 30);

function caminhar(sessao, oid) {
  return new Promise((resolve, reject) => {
    const linhas = [];
    sessao.subtree(oid, 20, (vbs) => {
      for (const vb of vbs) {
        if (snmp.isVarbindError(vb)) continue;
        linhas.push({ indice: vb.oid.slice(oid.length + 1), valor: vb.value });
      }
    }, (erro) => (erro ? reject(erro) : resolve(linhas)));
  });
}

const texto = (v) => (Buffer.isBuffer(v) ? v.toString("latin1") : String(v ?? "")).replace(/\0/g, "").trim();

/** Monta a lista de suprimentos a partir das colunas da tabela prtMarkerSupplies. */
export function montarSuprimentos(colunas) {
  const porIndice = new Map();
  for (const [campo, linhas] of Object.entries(colunas)) {
    for (const l of linhas) {
      if (!porIndice.has(l.indice)) porIndice.set(l.indice, {});
      porIndice.get(l.indice)[campo] = l.valor;
    }
  }
  return [...porIndice.values()].map((s) => {
    const nivel = Number(s.nivel);
    const maximo = Number(s.maximo);
    const tipoCod = Number(s.tipo);
    const residuo = tipoCod === 4;
    let percentual = null;
    if (maximo > 0 && nivel >= 0) percentual = Math.max(0, Math.min(100, Math.round((nivel / maximo) * 100)));
    else if (maximo === 100 && nivel >= 0) percentual = nivel;
    return {
      descricao: texto(s.descricao) || TIPOS[tipoCod] || "Suprimento",
      tipo: TIPOS[tipoCod] || "outro",
      nivel: Number.isFinite(nivel) ? nivel : null,
      maximo: Number.isFinite(maximo) ? maximo : null,
      percentual,
      // -3 = "tem suprimento, quantidade desconhecida"; -2 = desconhecido
      situacao: residuo ? "residuo" : percentual === null ? (nivel === -3 ? "ok" : "desconhecido") : percentual <= 5 ? "acabando" : percentual <= 15 ? "baixo" : "ok"
    };
  }).filter((s) => s.descricao);
}

export async function lerImpressora(ip, comunidade = COMUNIDADE, porta = PORTA) {
  const tentar = (versao) => new Promise((resolve, reject) => {
    const sessao = snmp.createSession(ip, comunidade, { port: porta, version: versao, timeout: 2500, retries: 1 });
    sessao.on("error", () => {});
    (async () => {
      try {
        const colunas = {};
        for (const campo of ["descricao", "tipo", "maximo", "nivel"]) colunas[campo] = await caminhar(sessao, OID[campo]);
        const contadores = await caminhar(sessao, OID.contador);
        resolve({ contador: contadores.length ? Number(contadores[0].valor) : null, suprimentos: montarSuprimentos(colunas) });
      } catch (e) {
        reject(e);
      } finally {
        sessao.close();
      }
    })();
  });
  try {
    return await tentar(snmp.Version2c);
  } catch (e) {
    if (/timed out|timeout/i.test(e.message)) return tentar(snmp.Version1); // impressoras antigas só falam v1
    throw e;
  }
}

/** Lê uma impressora cadastrada e grava a leitura. */
export async function registrarLeitura(equip) {
  let dados = {};
  try { dados = JSON.parse(equip.dados || "{}"); } catch { /* ignora */ }
  const agora = Date.now();
  try {
    const r = await lerImpressora(equip.ip, dados.snmp_comunidade || COMUNIDADE);
    if (r.contador == null && !r.suprimentos.length) throw new Error("a impressora respondeu, mas sem dados da Printer-MIB");
    db.prepare("INSERT INTO impressora_leituras (equipamento_id, quando, contador, suprimentos) VALUES (?, ?, ?, ?)")
      .run(equip.id, agora, r.contador, JSON.stringify(r.suprimentos));
    if (r.contador != null) {
      dados.contador_paginas = r.contador;
      db.prepare("UPDATE equipamentos SET dados = ? WHERE id = ?").run(JSON.stringify(dados), equip.id);
    }
    return { ok: true, ...r, quando: agora };
  } catch (e) {
    const erro = /timed out|timeout/i.test(e.message) ? "sem resposta SNMP (confira IP, comunidade e se o SNMP está ativo na impressora)" : e.message;
    db.prepare("INSERT INTO impressora_leituras (equipamento_id, quando, erro) VALUES (?, ?, ?)").run(equip.id, agora, erro);
    return { ok: false, erro, quando: agora };
  }
}

function impressorasLeitura() {
  return db.prepare(
    `SELECT * FROM equipamentos WHERE categoria = 'impressora' AND status != 'baixado' AND ip != ''
     AND COALESCE(json_extract(dados, '$.conexao'), 'rede') != 'usb'`
  ).all();
}

let lendo = false;
export async function cicloImpressoras() {
  if (lendo) return;
  lendo = true;
  try {
    const fila = impressorasLeitura();
    await Promise.all(Array.from({ length: Math.min(8, fila.length) }, async () => {
      while (fila.length) await registrarLeitura(fila.shift()).catch(() => {});
    }));
    // guarda 13 meses de histórico (para páginas por mês)
    db.prepare("DELETE FROM impressora_leituras WHERE quando < ?").run(Date.now() - 400 * 86400_000);
  } finally {
    lendo = false;
  }
}

export function iniciarLeituraImpressoras() {
  if (/^(0|false)$/i.test(process.env.IMPRESSORA_LEITURA_ATIVA || "true")) return;
  setTimeout(cicloImpressoras, 20_000).unref();
  setInterval(cicloImpressoras, INTERVALO_MIN * 60_000).unref();
}

/** Última leitura válida + páginas impressas em 30 dias, por impressora da unidade. */
export function situacaoImpressoras(unidadeId) {
  const lista = db.prepare("SELECT id, nome, ip, setor, dados FROM equipamentos WHERE unidade_id = ? AND categoria = 'impressora' AND status != 'baixado'").all(unidadeId);
  const desde = Date.now() - 30 * 86400_000;
  return lista.map((e) => {
    const ultima = db.prepare("SELECT * FROM impressora_leituras WHERE equipamento_id = ? AND erro IS NULL ORDER BY quando DESC LIMIT 1").get(e.id);
    const ultimaTentativa = db.prepare("SELECT quando, erro FROM impressora_leituras WHERE equipamento_id = ? ORDER BY quando DESC LIMIT 1").get(e.id);
    const antiga = ultima ? db.prepare("SELECT contador FROM impressora_leituras WHERE equipamento_id = ? AND erro IS NULL AND contador IS NOT NULL AND quando >= ? AND quando < ? ORDER BY quando ASC LIMIT 1").get(e.id, desde, ultima.quando) : null;
    return {
      id: e.id, nome: e.nome, ip: e.ip, setor: e.setor,
      contador: ultima?.contador ?? null,
      paginas30d: ultima?.contador != null && antiga?.contador != null ? Math.max(0, ultima.contador - antiga.contador) : null,
      suprimentos: ultima ? JSON.parse(ultima.suprimentos) : [],
      lidoEm: ultima?.quando ?? null,
      erro: ultimaTentativa?.erro ?? null,
      tentativaEm: ultimaTentativa?.quando ?? null
    };
  });
}
