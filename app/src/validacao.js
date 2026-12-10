// Validação de entrada baseada em esquemas simples.
import net from "node:net";
import { ErroHttp } from "./sessao.js";

const ESQUEMAS_URL = new Set(["http:", "https:"]);

function urlValida(v) {
  try {
    const u = new URL(v);
    return ESQUEMAS_URL.has(u.protocol);
  } catch {
    return false;
  }
}

/**
 * Valida e normaliza `dados` conforme `campos`.
 * campos: { nome: { tipo, obrig, max, valores, min, padrao } }
 * tipos: texto | url | ip | email | inteiro | porta | data | enum | bool
 * parcial=true → ignora campos ausentes (para PATCH).
 */
export function validar(dados, campos, parcial = false) {
  if (!dados || typeof dados !== "object") throw new ErroHttp(400, "Dados inválidos.");
  const saida = {};
  for (const [nome, regra] of Object.entries(campos)) {
    let v = dados[nome];
    const ausente = v === undefined;
    if (ausente && parcial) continue;
    if (typeof v === "string") v = v.trim();
    const vazio = v === undefined || v === null || v === "";
    const rotulo = regra.rotulo || nome;

    if (vazio) {
      if (regra.obrig) throw new ErroHttp(400, `O campo "${rotulo}" é obrigatório.`);
      saida[nome] = regra.padrao !== undefined ? regra.padrao : (["inteiro", "porta", "data", "decimal"].includes(regra.tipo) ? null : "");
      continue;
    }

    switch (regra.tipo) {
      case "texto":
      case undefined:
        if (typeof v !== "string") throw new ErroHttp(400, `"${rotulo}" inválido.`);
        if (v.length > (regra.max || 500)) throw new ErroHttp(400, `"${rotulo}" pode ter no máximo ${regra.max || 500} caracteres.`);
        if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v)) throw new ErroHttp(400, `"${rotulo}" contém caracteres inválidos.`);
        break;
      case "url":
        if (typeof v !== "string" || v.length > 2000 || !urlValida(v)) throw new ErroHttp(400, `"${rotulo}" precisa ser um endereço http:// ou https:// válido.`);
        break;
      case "ip":
        if (typeof v !== "string" || !net.isIP(v)) throw new ErroHttp(400, `"${rotulo}" não é um IP válido.`);
        break;
      case "email":
        if (typeof v !== "string" || v.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ErroHttp(400, `"${rotulo}" não é um e-mail válido.`);
        break;
      case "inteiro":
      case "porta": {
        const n = Number(v);
        const [min, max] = regra.tipo === "porta" ? [1, 65535] : [regra.min ?? -2147483648, regra.max ?? 2147483647];
        if (!Number.isInteger(n) || n < min || n > max) throw new ErroHttp(400, `"${rotulo}" precisa ser um número entre ${min} e ${max}.`);
        v = n;
        break;
      }
      case "decimal": {
        const n = typeof v === "string" && v.includes(",") ? Number(v.replace(/\./g, "").replace(",", ".")) : Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 1e10) throw new ErroHttp(400, `"${rotulo}" precisa ser um valor válido.`);
        v = Math.round(n * 100) / 100;
        break;
      }
      case "data":
        if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw new ErroHttp(400, `"${rotulo}" precisa ser uma data válida.`);
        break;
      case "enum":
        if (!regra.valores.includes(v)) throw new ErroHttp(400, `"${rotulo}" inválido.`);
        break;
      case "bool":
        v = v === true || v === 1 || v === "1" || v === "true" ? 1 : 0;
        break;
      default:
        throw new Error("tipo de validação desconhecido: " + regra.tipo);
    }
    saida[nome] = v;
  }
  return saida;
}

export const idNumerico = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErroHttp(400, "Identificador inválido.");
  return n;
};

/** Garante que a data final não é anterior à inicial. */
export function conferirPeriodo(inicio, fim, rotulo = "A data final") {
  if (inicio && fim && fim < inicio) throw new ErroHttp(400, `${rotulo} não pode ser anterior à data inicial.`);
}
