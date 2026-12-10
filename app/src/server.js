// Portal Smart — servidor (API + arquivos estáticos)
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";

import { config } from "./config.js";
import { iniciarBanco, db } from "./db.js";
import { carregarSessao, limparSessoesExpiradas, ErroHttp } from "./sessao.js";
import { expurgarAuditoria } from "./auditoria.js";
import rotasAuth from "./rotas/auth.js";
import rotasConta from "./rotas/conta.js";
import rotasConteudo from "./rotas/conteudo.js";
import rotasProjetos from "./rotas/projetos.js";
import rotasChamados from "./rotas/chamados.js";
import rotasAdmin from "./rotas/admin.js";
import rotasAnexos, { limparAnexosOrfaos, TAMANHO_MAXIMO } from "./rotas/anexos.js";
import rotasEquipamentos from "./rotas/equipamentos.js";
import rotasDocumentos from "./rotas/documentos.js";
import rotasRacks from "./rotas/racks.js";
import rotasPainel from "./rotas/painel.js";
import rotasMonitoramento from "./rotas/monitoramento.js";
import rotasConformidade from "./rotas/conformidade.js";
import { iniciarMonitoramento } from "./monitor.js";
import { iniciarLeituraImpressoras } from "./impressoras.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));

iniciarBanco();

const app = Fastify({
  logger: {
    level: process.env.LOG_NIVEL || "info",
    // nunca logar cookies, senhas ou códigos
    redact: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"]
  },
  trustProxy: config.confiarProxy,
  bodyLimit: 64 * 1024
});

await app.register(fastifyCookie);
await app.register(fastifyMultipart, { limits: { fileSize: TAMANHO_MAXIMO, files: 1, fields: 5, parts: 6 } });

// ---------- Cabeçalhos de segurança ----------
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join("; ");

app.addHook("onSend", async (req, reply) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (!reply.semCsp) reply.header("Content-Security-Policy", CSP);
  reply.header("Cross-Origin-Opener-Policy", "same-origin");
  if (req.protocol === "https") reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  const tipo = String(reply.getHeader("content-type") || "");
  if (req.url.startsWith("/api/") || tipo.startsWith("text/html")) reply.header("Cache-Control", "no-store");
  else if (!reply.hasHeader("cache-control")) reply.header("Cache-Control", "public, max-age=3600");
});

// ---------- Proteção CSRF + carga da sessão ----------
app.addHook("onRequest", async (req) => {
  if (req.url.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    if (req.headers["x-portal"] !== "1") throw new ErroHttp(403, "Requisição bloqueada (CSRF).");
    const origem = req.headers.origin;
    if (origem) {
      let hostOrigem = "";
      try { hostOrigem = new URL(origem).host; } catch { /* inválida */ }
      if (hostOrigem !== req.host) throw new ErroHttp(403, "Origem não permitida.");
    }
  }
  carregarSessao(req);
});

// ---------- Erros: mensagem amigável, sem vazar detalhes ----------
app.setErrorHandler((err, req, reply) => {
  const status = err.statusCode || 500;
  if (status >= 500) req.log.error(err);
  const mensagem = status >= 500 && !(err instanceof ErroHttp) ? "Erro interno. Tente novamente." : err.message;
  reply.code(status).send({ erro: mensagem });
});

app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith("/api/")) return reply.code(404).send({ erro: "Rota não encontrada." });
  return reply.code(404).type("text/html").send("<h1>404</h1><p><a href='/'>Voltar ao portal</a></p>");
});

// ---------- Rotas ----------
app.get("/api/saude", async () => {
  db.prepare("SELECT 1").get();
  return { ok: true };
});

await app.register(rotasAuth);
await app.register(rotasConta);
await app.register(rotasConteudo);
await app.register(rotasProjetos);
await app.register(rotasChamados);
await app.register(rotasAdmin);
await app.register(rotasAnexos);
await app.register(rotasEquipamentos);
await app.register(rotasDocumentos);
await app.register(rotasRacks);
await app.register(rotasPainel);
await app.register(rotasMonitoramento);
await app.register(rotasConformidade);

await app.register(fastifyStatic, {
  root: path.join(DIR, "..", "public"),
  prefix: "/",
  index: ["index.html"],
  dotfiles: "deny",
  cacheControl: false
});

// ---------- Rotinas periódicas ----------
limparSessoesExpiradas();
expurgarAuditoria();
limparAnexosOrfaos();
iniciarMonitoramento();
iniciarLeituraImpressoras();
setInterval(limparSessoesExpiradas, 15 * 60_000).unref();
setInterval(() => { expurgarAuditoria(); limparAnexosOrfaos(); }, 24 * 3600_000).unref();

// ---------- Encerramento limpo ----------
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, async () => {
    app.log.info(`recebido ${sinal}, encerrando…`);
    await app.close();
    db.close();
    process.exit(0);
  });
}

await app.listen({ port: config.porta, host: config.host });
