// Configuração via variáveis de ambiente (ver .env.example na raiz do projeto)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const env = process.env;
const bool = (v, padrao) => (v === undefined || v === "" ? padrao : /^(1|true|sim|yes)$/i.test(v));
const int = (v, padrao) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : padrao);

const DATA_DIR = path.resolve(env.DATA_DIR || "./data");
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

/**
 * Segredo da aplicação: usado para criptografar os segredos do 2FA no banco.
 * Se APP_SECRET não vier do ambiente, é gerado uma vez e salvo em DATA_DIR/segredo.key (chmod 600).
 * IMPORTANTE: se esse segredo for perdido, todos os usuários terão que recadastrar o 2FA.
 */
function carregarSegredo() {
  if (env.APP_SECRET) {
    if (env.APP_SECRET.length < 32) throw new Error("APP_SECRET precisa ter pelo menos 32 caracteres.");
    return env.APP_SECRET;
  }
  const arq = path.join(DATA_DIR, "segredo.key");
  if (fs.existsSync(arq)) return fs.readFileSync(arq, "utf8").trim();
  const novo = crypto.randomBytes(48).toString("base64url");
  fs.writeFileSync(arq, novo, { mode: 0o600 });
  console.warn(`[config] APP_SECRET não definido — segredo gerado em ${arq}. Inclua esse arquivo no backup.`);
  return novo;
}

export const config = {
  porta: int(env.PORTA, 3000),
  host: env.HOST || "0.0.0.0",
  dataDir: DATA_DIR,
  bancoArquivo: path.join(DATA_DIR, "portal.db"),
  segredo: carregarSegredo(),

  // Quantos proxies reversos confiáveis existem na frente do portal (para IP real e HTTPS)
  confiarProxy: bool(env.CONFIAR_PROXY, false),

  empresa: env.EMPRESA_NOME || "Smart Tecnologia",
  totpEmissor: env.TOTP_EMISSOR || "Portal Smart",

  sessaoHoras: int(env.SESSAO_HORAS, 8),
  inatividadeMinutos: int(env.INATIVIDADE_MINUTOS, 60),
  sessaoParcialMinutos: 10,

  // Tentativas de login por IP a cada 5 min. Atenção: atrás de NAT, toda a unidade sai pelo mesmo IP.
  limiteLoginIp: int(env.LIMITE_LOGIN_IP, 30),
  maxFalhasLogin: int(env.MAX_FALHAS_LOGIN, 5),
  bloqueioMinutos: int(env.BLOQUEIO_MINUTOS, 15),

  auditoriaDias: int(env.AUDITORIA_DIAS, 180),

  adminUsuario: (env.ADMIN_USUARIO || "admin").toLowerCase(),
  adminSenhaInicial: env.ADMIN_SENHA_INICIAL || "",

  glpi: {
    url: (env.GLPI_URL || "").replace(/\/+$/, ""),
    appToken: env.GLPI_APP_TOKEN || "",
    userToken: env.GLPI_USER_TOKEN || "",
    ignorarTls: bool(env.GLPI_IGNORAR_TLS, false),
    cacheSegundos: int(env.GLPI_CACHE_SEGUNDOS, 60)
  }
};

export const glpiConfigurado = () => Boolean(config.glpi.url && config.glpi.appToken && config.glpi.userToken);
