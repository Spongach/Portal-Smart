// Teste de ponta a ponta da API: sobe o servidor num diretório temporário e percorre o fluxo completo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const PORTA = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORTA}`;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "portal-api-"));
process.env.DATA_DIR = DIR; // para importar seguranca.js com o mesmo diretório
const { gerarCodigoTotp, passoAtual } = await import("../src/seguranca.js");

let srv;

function cliente() {
  let cookie = "";
  return async (metodo, rota, corpo, extraHeaders = {}) => {
    const headers = { ...(cookie ? { cookie } : {}), ...extraHeaders };
    if (metodo !== "GET") headers["x-portal"] = headers["x-portal"] ?? "1";
    if (corpo !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(BASE + rota, { method: metodo, headers, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    const txt = await r.text();
    let json = null;
    try { json = JSON.parse(txt); } catch { /* não-json */ }
    return { status: r.status, json };
  };
}

// próximo código TOTP ainda não usado (evita a proteção anti-replay entre etapas)
const totpProximo = (segredo, desloc = 1) => gerarCodigoTotp(segredo, passoAtual() + desloc);

before(async () => {
  srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server.js"], {
    env: { ...process.env, DATA_DIR: DIR, PORTA: String(PORTA), HOST: "127.0.0.1", ADMIN_SENHA_INICIAL: "Inicial12345", LOG_NIVEL: "warn" },
    stdio: "ignore"
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/saude")).ok) return; } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("servidor não subiu");
});

after(() => { srv?.kill(); fs.rmSync(DIR, { recursive: true, force: true }); });

test("fluxo completo: login, troca de senha, 2FA, unidades e cadastros", async () => {
  const api = cliente();

  // CSRF: sem o cabeçalho, POST é bloqueado
  assert.equal((await api("POST", "/api/auth/login", { usuario: "admin", senha: "x" }, { "x-portal": "0" })).status, 403);

  // senha errada
  assert.equal((await api("POST", "/api/auth/login", { usuario: "admin", senha: "errada" })).status, 401);

  // login ok → trocar senha
  let r = await api("POST", "/api/auth/login", { usuario: "admin", senha: "Inicial12345" });
  assert.equal(r.status, 200);
  assert.equal(r.json.proximo, "trocar_senha");

  // sem 2FA, área interna bloqueada
  assert.equal((await api("GET", "/api/me")).status, 401);

  assert.equal((await api("POST", "/api/auth/trocar-senha", { novaSenha: "fraca" })).status, 400);
  r = await api("POST", "/api/auth/trocar-senha", { novaSenha: "NovaSenha2026x" });
  assert.equal(r.json.proximo, "cadastrar_2fa");

  // cadastro 2FA
  r = await api("GET", "/api/auth/2fa/configurar");
  assert.ok(r.json.qr.startsWith("data:image/png;base64,"));
  const segredo = r.json.segredo.replace(/\s/g, "");
  assert.equal((await api("POST", "/api/auth/2fa/ativar", { codigo: "000000" })).status, 400);
  r = await api("POST", "/api/auth/2fa/ativar", { codigo: gerarCodigoTotp(segredo) });
  assert.equal(r.status, 200);
  assert.equal(r.json.proximo, "concluido");
  assert.equal(r.json.codigosRecuperacao.length, 8);
  const recuperacao = r.json.codigosRecuperacao;

  // área interna liberada; primeira vez sem unidade
  r = await api("GET", "/api/me");
  assert.equal(r.status, 200);
  assert.equal(r.json.unidades.length, 4);
  assert.equal(r.json.unidadeAtual, null);
  assert.equal((await api("PUT", "/api/me/unidade", { unidade: "nao-existe" })).status, 403);
  assert.equal((await api("PUT", "/api/me/unidade", { unidade: "cra-centro" })).status, 200);

  // links: validação de URL (bloqueia javascript:)
  assert.equal((await api("POST", "/api/u/cra-centro/links", { nome: "X", url: "javascript:alert(1)" })).status, 400);
  r = await api("POST", "/api/u/cra-centro/links", { nome: "GLPI", url: "https://glpi.exemplo.local", categoria: "Suporte" });
  assert.equal(r.status, 201);
  r = await api("POST", "/api/u/cra-centro/links", { nome: "Webmail", url: "https://mail.exemplo.local", global: true });
  assert.equal(r.json.global, true);
  // link local aparece só na unidade dele; global aparece em todas
  assert.equal((await api("GET", "/api/u/cra-centro/links")).json.length, 2);
  assert.equal((await api("GET", "/api/u/goiania/links")).json.length, 1);

  // servidores
  assert.equal((await api("POST", "/api/u/cra-centro/servidores", { nome: "srv", ip: "999.1.1.1" })).status, 400);
  r = await api("POST", "/api/u/cra-centro/servidores", { nome: "fs-01", ip: "10.0.10.17", tipo: "servidor", porta_ssh: 22 });
  assert.equal(r.status, 201);

  // fornecedores
  r = await api("POST", "/api/u/cra-centro/fornecedores", { nome: "Fornecedor X", email: "suporte@x.com.br", telefone: "(62) 0000-0000" });
  assert.equal(r.status, 201);

  // projetos + kanban
  r = await api("POST", "/api/u/cra-centro/projetos", { nome: "Migração GLPI 11", status: "andamento" });
  const pid = r.json.id;
  const t1 = (await api("POST", `/api/u/cra-centro/projetos/${pid}/tarefas`, { titulo: "Backup" })).json;
  const t2 = (await api("POST", `/api/u/cra-centro/projetos/${pid}/tarefas`, { titulo: "Atualizar" })).json;
  r = await api("PUT", `/api/u/cra-centro/projetos/${pid}/tarefas/${t2.id}/mover`, { coluna: "a_fazer", antesDe: t1.id });
  assert.deepEqual(r.json.filter((t) => t.coluna === "a_fazer").map((t) => t.id), [t2.id, t1.id]);
  r = await api("PUT", `/api/u/cra-centro/projetos/${pid}/tarefas/${t1.id}/mover`, { coluna: "concluido" });
  r = await api("GET", "/api/u/cra-centro/projetos");
  assert.equal(r.json[0].tarefas_concluidas, 1);
  // projeto de outra unidade não é acessível por esta rota
  assert.equal((await api("GET", `/api/u/goiania/projetos/${pid}`)).status, 404);

  // chamados sem GLPI configurado
  r = await api("GET", "/api/u/cra-centro/chamados");
  assert.equal(r.json.configurado, false);

  // admin cria técnico com acesso só a Jundiaí
  r = await api("POST", "/api/admin/usuarios", { usuario: "tecnico.um", nome: "Técnico Um", perfil: "tecnico", unidades: ["cra-jundiai"] });
  assert.equal(r.status, 201);
  const senhaTec = r.json.senhaTemporaria;

  // auditoria registrou
  r = await api("GET", "/api/admin/auditoria");
  assert.ok(r.json.itens.some((i) => i.acao === "2fa.ativado"));
  assert.ok(r.json.itens.some((i) => i.acao === "link.criar"));

  // logout
  await api("POST", "/api/auth/sair");
  assert.equal((await api("GET", "/api/me")).status, 401);

  // novo login do admin pede 2FA; código de recuperação funciona uma vez só
  r = await api("POST", "/api/auth/login", { usuario: "admin", senha: "NovaSenha2026x" });
  assert.equal(r.json.proximo, "validar_2fa");
  r = await api("POST", "/api/auth/2fa/validar", { recuperacao: recuperacao[0] });
  assert.equal(r.json.proximo, "concluido");
  assert.equal(r.json.unidadeAtual, "cra-centro");
  await api("POST", "/api/auth/sair");
  await api("POST", "/api/auth/login", { usuario: "admin", senha: "NovaSenha2026x" });
  assert.equal((await api("POST", "/api/auth/2fa/validar", { recuperacao: recuperacao[0] })).status, 400);
  r = await api("POST", "/api/auth/2fa/validar", { codigo: totpProximo(segredo) });
  assert.equal(r.json.proximo, "concluido");

  // técnico: permissões restritas
  const tec = cliente();
  r = await tec("POST", "/api/auth/login", { usuario: "tecnico.um", senha: senhaTec });
  assert.equal(r.json.proximo, "trocar_senha");
  await tec("POST", "/api/auth/trocar-senha", { novaSenha: "TecnicoSenha99" });
  const segTec = (await tec("GET", "/api/auth/2fa/configurar")).json.segredo.replace(/\s/g, "");
  await tec("POST", "/api/auth/2fa/ativar", { codigo: gerarCodigoTotp(segTec) });
  r = await tec("GET", "/api/me");
  assert.deepEqual(r.json.unidades.map((u) => u.id), ["cra-jundiai"]);
  assert.equal((await tec("GET", "/api/u/cra-centro/links")).status, 403);
  assert.equal((await tec("GET", "/api/admin/usuarios")).status, 403);
  assert.equal((await tec("POST", "/api/u/cra-jundiai/links", { nome: "Y", url: "https://y.local", global: true })).status, 403);
  assert.equal((await tec("POST", "/api/u/cra-jundiai/links", { nome: "Y", url: "https://y.local" })).status, 201);
});

test("bloqueio de conta após tentativas erradas", async () => {
  const api = cliente();
  for (let i = 0; i < 5; i++) await api("POST", "/api/auth/login", { usuario: "tecnico.um", senha: "errada" + i });
  const r = await api("POST", "/api/auth/login", { usuario: "tecnico.um", senha: "TecnicoSenha99" });
  assert.equal(r.status, 423);
});

test("cabeçalhos de segurança presentes", async () => {
  const r = await fetch(BASE + "/index.html");
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.ok(crypto); // noop
});
