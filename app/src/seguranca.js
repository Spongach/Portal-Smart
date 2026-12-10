// Primitivas de segurança: hash de senha, TOTP (RFC 6238), criptografia de segredos e tokens.
// Usa somente o módulo crypto nativo do Node — sem dependências externas.
import crypto from "node:crypto";
import { config } from "./config.js";

// ======================= Senhas (scrypt) =======================
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, tamanho: 64, maxmem: 64 * 1024 * 1024 };

export function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const h = crypto.scryptSync(senha, sal, SCRYPT.tamanho, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${sal.toString("base64")}$${h.toString("base64")}`;
}

export function conferirSenha(senha, armazenado) {
  try {
    const [alg, N, r, p, salB64, hB64] = String(armazenado).split("$");
    if (alg !== "scrypt") return false;
    const esperado = Buffer.from(hB64, "base64");
    const h = crypto.scryptSync(senha, Buffer.from(salB64, "base64"), esperado.length, {
      N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem
    });
    return crypto.timingSafeEqual(h, esperado);
  } catch {
    return false;
  }
}

// Hash "falso" para gastar o mesmo tempo quando o usuário não existe (evita enumeração por tempo).
const HASH_FICTICIO = hashSenha(crypto.randomBytes(16).toString("hex"));
export const gastarTempoSenha = (senha) => conferirSenha(senha, HASH_FICTICIO);

/** Política de senha. Retorna mensagem de erro ou null. */
export function validarPoliticaSenha(senha, usuario = "") {
  if (typeof senha !== "string" || senha.length < 10) return "A senha precisa ter pelo menos 10 caracteres.";
  if (senha.length > 128) return "A senha pode ter no máximo 128 caracteres.";
  if (!/[a-zA-Z]/.test(senha) || !/[0-9]/.test(senha)) return "A senha precisa ter letras e números.";
  if (usuario && senha.toLowerCase().includes(usuario.toLowerCase())) return "A senha não pode conter o nome de usuário.";
  return null;
}

export function gerarSenhaTemporaria() {
  // 14 caracteres sem ambíguos (0/O, 1/l/I), sempre com letra e número
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let s = "";
  do {
    s = Array.from(crypto.randomBytes(14), (b) => alfabeto[b % alfabeto.length]).join("");
  } while (!/[a-zA-Z]/.test(s) || !/[0-9]/.test(s));
  return s;
}

// ======================= Tokens =======================
export const tokenAleatorio = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const sha256 = (txt) => crypto.createHash("sha256").update(String(txt)).digest("hex");

// ======================= Criptografia de segredos (AES-256-GCM) =======================
const CHAVE = crypto.createHash("sha256").update("portal-smart:totp:" + config.segredo).digest();

export function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", CHAVE, iv);
  const ct = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function decifrar(b64) {
  const buf = Buffer.from(b64, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", CHAVE, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

// ======================= TOTP (Google Authenticator) =======================
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf) {
  let bits = 0, valor = 0, saida = "";
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += B32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += B32[(valor << (5 - bits)) & 31];
  return saida;
}

export function base32Decode(txt) {
  const limpo = String(txt).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, valor = 0;
  const out = [];
  for (const ch of limpo) {
    valor = (valor << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const gerarSegredoTotp = () => base32Encode(crypto.randomBytes(20)); // 160 bits

function hotp(segredoB32, contador) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(contador));
  const h = crypto.createHmac("sha1", base32Decode(segredoB32)).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

export const passoAtual = (agora = Date.now()) => Math.floor(agora / 1000 / 30);
export const gerarCodigoTotp = (segredo, passo = passoAtual()) => hotp(segredo, passo);

/**
 * Confere um código TOTP com tolerância de ±1 passo (30 s) para diferença de relógio.
 * Retorna o passo aceito (para bloquear reutilização do mesmo código) ou null.
 */
export function verificarTotp(segredo, codigo, ultimoPassoUsado = -1) {
  const c = String(codigo || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const agora = passoAtual();
  for (const d of [0, -1, 1]) {
    const passo = agora + d;
    if (passo <= ultimoPassoUsado) continue; // anti-replay
    const esperado = hotp(segredo, passo);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(c))) return passo;
  }
  return null;
}

export function uriOtpAuth(segredo, usuario) {
  const emissor = config.totpEmissor;
  const rotulo = encodeURIComponent(`${emissor}:${usuario}`);
  const p = new URLSearchParams({ secret: segredo, issuer: emissor, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${rotulo}?${p.toString()}`;
}

// ======================= Códigos de recuperação =======================
export function gerarCodigosRecuperacao(qtd = 8) {
  return Array.from({ length: qtd }, () => {
    const h = crypto.randomBytes(5).toString("hex").toUpperCase(); // 10 hex
    return `${h.slice(0, 5)}-${h.slice(5)}`;
  });
}
export const normalizarCodigoRecuperacao = (c) => String(c || "").toUpperCase().replace(/[^0-9A-F]/g, "");
