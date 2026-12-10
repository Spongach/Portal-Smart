// Testes da v0.3: fornecedores ampliados, contratos, serviços + anexos, equipamentos (com GLPI simulado),
// documentação controlada, racks e painel.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORTA = 4100 + Math.floor(Math.random() * 400);
const PORTA_GLPI = PORTA + 500;
const BASE = `http://127.0.0.1:${PORTA}`;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "portal-v03-"));
process.env.DATA_DIR = DIR;
const { gerarCodigoTotp, passoAtual } = await import("../src/seguranca.js");

let srv, glpi;
const chamadasGlpi = [];

// ---------- GLPI simulado ----------
function iniciarGlpiFalso() {
  glpi = http.createServer((req, res) => {
    chamadasGlpi.push(req.url);
    const json = (st, b) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
    if (req.headers["app-token"] !== "APP") return json(401, ["ERROR_APP_TOKEN_PARAMETERS_MISSING"]);
    if (req.url.startsWith("/apirest.php/initSession")) {
      return req.headers.authorization === "user_token USR" ? json(200, { session_token: "S1" }) : json(401, ["ERROR"]);
    }
    if (req.headers["session-token"] !== "S1") return json(401, ["ERROR_SESSION_TOKEN_INVALID"]);
    if (req.url.startsWith("/apirest.php/killSession")) return json(200, {});
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/apirest.php/search/Computer") {
      assert.equal(u.searchParams.get("criteria[0][field]"), "80");
      assert.equal(u.searchParams.get("criteria[0][value]"), "7");
      return json(200, {
        totalcount: 2,
        data: [
          { 2: 101, 1: "CEN-RECEP-01", 5: "SN-AAA", 6: "PAT-0001", 23: "Dell", 40: "OptiPlex 3080", 3: "Recepção", 70: "maria", 126: "fe80::1$$##$$10.0.20.15", 45: "Windows 11 Pro", 46: "23H2" },
          { 2: 102, 1: "CEN-LAUDO-02", 5: "SN-BBB", 6: "", 23: "Lenovo", 40: "ThinkCentre", 3: "Laudos", 70: null, 126: null, 45: "Windows 10", 46: "" }
        ]
      });
    }
    if (u.pathname === "/apirest.php/search/Ticket") {
      return json(200, { totalcount: 1, data: [{ 2: 55, 1: "Impressora travando", 12: 2, 3: 4, 7: "Impressoras", 5: "tecnico1", 15: "2026-12-01 10:00:00", 19: "2026-12-02 09:00:00" }] });
    }
    json(404, ["ERROR_RESOURCE_NOT_FOUND"]);
  }).listen(PORTA_GLPI, "127.0.0.1");
}

function cliente() {
  let cookie = "";
  const f = async (metodo, rota, corpo, extra = {}) => {
    const headers = { ...(cookie ? { cookie } : {}), ...extra };
    if (metodo !== "GET") headers["x-portal"] = "1";
    let body;
    if (corpo instanceof FormData) body = corpo;
    else if (corpo !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(corpo); }
    const r = await fetch(BASE + rota, { method: metodo, headers, body });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    const buf = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString()); } catch { /* binário */ }
    return { status: r.status, json, buf, headers: r.headers };
  };
  return f;
}

async function entrarComoAdmin() {
  const api = cliente();
  const l = await api("POST", "/api/auth/login", { usuario: "admin", senha: "Inicial12345" });
  const t = await api("POST", "/api/auth/trocar-senha", { novaSenha: "SenhaForte2026x" });
  if (t.status !== 200) throw new Error("login: " + JSON.stringify([l.status, l.json, t.status, t.json]));
  const seg = (await api("GET", "/api/auth/2fa/configurar")).json.segredo.replace(/\s/g, "");
  await api("POST", "/api/auth/2fa/ativar", { codigo: gerarCodigoTotp(seg) });
  return { api, seg };
}

async function criarUsuarioEEntrar(admin, usuario, perfil, unidades) {
  const r = await admin("POST", "/api/admin/usuarios", { usuario, nome: usuario, perfil, unidades });
  const api = cliente();
  await api("POST", "/api/auth/login", { usuario, senha: r.json.senhaTemporaria });
  await api("POST", "/api/auth/trocar-senha", { novaSenha: "SenhaDoUsuario9" });
  const seg = (await api("GET", "/api/auth/2fa/configurar")).json.segredo.replace(/\s/g, "");
  await api("POST", "/api/auth/2fa/ativar", { codigo: gerarCodigoTotp(seg, passoAtual()) });
  return api;
}

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const arquivo = (conteudo, nome, tipo = "application/pdf") => { const fd = new FormData(); fd.append("arquivo", new Blob([conteudo], { type: tipo }), nome); return fd; };

before(async () => {
  iniciarGlpiFalso();
  srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server.js"], {
    env: {
      ...process.env, DATA_DIR: DIR, PORTA: String(PORTA), HOST: "127.0.0.1", ADMIN_SENHA_INICIAL: "Inicial12345", LOG_NIVEL: "warn",
      GLPI_URL: `http://127.0.0.1:${PORTA_GLPI}`, GLPI_APP_TOKEN: "APP", GLPI_USER_TOKEN: "USR", TZ: "America/Sao_Paulo"
    },
    stdio: "ignore"
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/saude")).ok) return; } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("servidor não subiu");
});

after(() => { srv?.kill(); glpi?.close(); fs.rmSync(DIR, { recursive: true, force: true }); });

let admin;
const U = "/api/u/cra-centro";

test("fornecedor com representante, site de suporte e vigência", async () => {
  ({ api: admin } = await entrarComoAdmin());
  let r = await admin("POST", `${U}/fornecedores`, { nome: "X", contrato_inicio: "2026-05-01", contrato_fim: "2026-01-01" });
  assert.equal(r.status, 400, "fim antes do início");
  r = await admin("POST", `${U}/fornecedores`, {
    nome: "Fornecedor PACS", representante: "Carlos (comercial)", representante_contato: "(62) 98888-0000",
    site_suporte: "https://suporte.pacs.com.br", contrato_inicio: "2026-01-01", contrato_fim: "2026-12-31"
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.representante, "Carlos (comercial)");
  assert.equal(r.json.site_suporte, "https://suporte.pacs.com.br");
});

test("contratos, serviços realizados e anexos (NF)", async () => {
  const forn = (await admin("GET", `${U}/fornecedores`)).json[0];
  const fornGlobal = (await admin("POST", `${U}/fornecedores`, { nome: "Link Internet", global: true })).json;

  // contrato global não pode apontar para fornecedor exclusivo da unidade
  let r = await admin("POST", `${U}/contratos`, { fornecedor_id: forn.id, objeto: "Suporte", global: true });
  assert.equal(r.status, 400);
  r = await admin("POST", `${U}/contratos`, { fornecedor_id: fornGlobal.id, objeto: "Link 500 Mb", global: true, fim: "2027-06-30", valor_mensal: "1.299,90" });
  assert.equal(r.status, 201);
  assert.equal(r.json.valor_mensal, 1299.9);
  r = await admin("POST", `${U}/contratos`, { fornecedor_id: forn.id, numero: "CT-12/2026", objeto: "Suporte PACS", inicio: "2026-01-01", fim: "2026-12-20" });
  const contrato = r.json;
  assert.equal(contrato.fornecedor_nome, "Fornecedor PACS");
  // fornecedor de outra unidade não é aceito
  const outro = (await admin("POST", "/api/u/goiania/fornecedores", { nome: "Só Goiânia" })).json;
  assert.equal((await admin("POST", `${U}/contratos`, { fornecedor_id: outro.id, objeto: "x" })).status, 400);

  // anexo: PDF válido
  r = await admin("POST", `${U}/anexos/contrato/${contrato.id}`, arquivo(PDF, "Contrato PACS 2026.pdf"));
  assert.equal(r.status, 201);
  const anexoId = r.json.id;
  // extensão PDF com conteúdo falso é recusada
  r = await admin("POST", `${U}/anexos/contrato/${contrato.id}`, arquivo(Buffer.from("<html>x</html>"), "falso.pdf"));
  assert.equal(r.status, 400);
  // executável recusado
  r = await admin("POST", `${U}/anexos/contrato/${contrato.id}`, arquivo(Buffer.from("MZ..."), "virus.exe", "application/octet-stream"));
  assert.equal(r.status, 400);
  // download
  r = await admin("GET", `${U}/anexos/arquivo/${anexoId}`);
  assert.equal(r.status, 200);
  assert.ok(r.buf.equals(PDF));
  assert.match(r.headers.get("content-disposition"), /inline/);
  // outra unidade não enxerga o anexo
  assert.equal((await admin("GET", `/api/u/goiania/anexos/arquivo/${anexoId}`)).status, 404);

  // serviço realizado com NF em XML
  r = await admin("POST", `${U}/servicos`, {
    data: "2026-12-05", tipo: "corretiva", descricao: "Troca de fonte do servidor PACS", fornecedor_id: forn.id, contrato_id: contrato.id,
    valor: 850.5, nf_numero: "4521", nf_emissao: "2026-12-05", vencimento: "2026-12-12", pagamento: "pendente"
  });
  assert.equal(r.status, 201);
  const servico = r.json;
  r = await admin("POST", `${U}/anexos/servico/${servico.id}`, arquivo(Buffer.from('<?xml version="1.0"?><nfse/>'), "NF-4521.xml", "application/xml"));
  assert.equal(r.status, 201);
  assert.equal((await admin("GET", `${U}/servicos`)).json[0].qtd_anexos, 1);

  // excluir o fornecedor apaga contratos em cascata e limpa os anexos órfãos
  await admin("DELETE", `${U}/fornecedores/${forn.id}`);
  assert.equal((await admin("GET", `${U}/anexos/arquivo/${anexoId}`)).status, 404);
  const restantes = fs.readdirSync(path.join(DIR, "anexos"), { recursive: true }).filter((f) => /^[0-9a-f]{32}$/.test(path.basename(String(f))));
  assert.equal(restantes.length, 1, "só sobra o XML do serviço");
});

test("equipamentos: cadastro manual com campos da categoria e importação do GLPI", async () => {
  let r = await admin("POST", `${U}/equipamentos`, {
    categoria: "medico", nome: "Ultrassom Sala 2", fabricante: "GE", modelo: "Logiq", setor: "Ultrassonografia",
    dados: { tipo_equipamento: "Ultrassom", registro_anvisa: "80071260", classe_risco: "II", proxima_preventiva: "2026-01-10", proxima_calibracao: "2099-01-01" }
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.dados.classe_risco, "II");
  assert.equal((await admin("POST", `${U}/equipamentos`, { categoria: "medico", nome: "X", dados: { classe_risco: "V" } })).status, 400);
  r = await admin("POST", `${U}/equipamentos`, {
    categoria: "nobreak", nome: "Nobreak Rack", dados: { potencia_va: 3000, autonomia_min: 25, proxima_troca_baterias: "2026-12-15" }
  });
  assert.equal(r.status, 201);

  // importação exige entidade vinculada
  assert.equal((await admin("POST", `${U}/equipamentos/importar-glpi`, { categoria: "computador" })).status, 400);
  await admin("PUT", "/api/admin/unidades/cra-centro", { nome: "CRA Centro", sigla: "CEN", cidade: "Anápolis - GO", glpi_entidade_id: 7, ordem: 0, ativa: true });
  r = await admin("POST", `${U}/equipamentos/importar-glpi`, { categoria: "computador" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.novos, r.json.atualizados], [2, 0]);

  let lista = (await admin("GET", `${U}/equipamentos?categoria=computador`)).json;
  const pc = lista.itens.find((e) => e.nome === "CEN-RECEP-01");
  assert.equal(pc.ip, "10.0.20.15");
  assert.equal(pc.patrimonio, "PAT-0001");
  assert.equal(pc.dados.sistema_operacional, "Windows 11 Pro 23H2");
  assert.equal(pc.origem, "glpi");
  assert.match(pc.glpi_link, /computer\.form\.php\?id=101/);
  assert.equal(lista.contagem.computador, 2);
  assert.equal(lista.importavel.nobreak, false);

  // edição local é preservada na próxima sincronização
  await admin("PUT", `${U}/equipamentos/${pc.id}`, { ...pc, setor: "Recepção principal", responsavel: "Ana", status: "manutencao", fornecedor_id: null, dados: { ...pc.dados, memoria: "16 GB" } });
  r = await admin("POST", `${U}/equipamentos/importar-glpi`, { categoria: "computador" });
  assert.deepEqual([r.json.novos, r.json.atualizados], [0, 2]);
  const depois = (await admin("GET", `${U}/equipamentos/${pc.id}`)).json;
  assert.equal(depois.setor, "Recepção principal");
  assert.equal(depois.status, "manutencao");
  assert.equal(depois.dados.memoria, "16 GB");
  assert.equal(depois.glpi.serie, "SN-AAA");
  assert.ok(chamadasGlpi.some((c) => c.startsWith("/apirest.php/killSession")), "sessão do GLPI encerrada");
});

test("documentação controlada: classificação, histórico de versões e motivo", async () => {
  let r = await admin("POST", `${U}/documentos`, {
    codigo: "POL-TI-001", titulo: "Política de Backup", categoria: "politica", referencia: "Norma Padi — gestão da informação",
    status: "vigente", classificacao: "interno", conteudo: "# Backup\n\nDiário às 2h.", global: true, proxima_revisao: "2026-01-01"
  });
  assert.equal(r.status, 201);
  const pol = r.json;
  // vigente: alteração sem motivo é recusada
  assert.equal((await admin("PUT", `${U}/documentos/${pol.id}`, { ...pol, conteudo: "mudou", versao: "1.1" })).status, 400);
  r = await admin("PUT", `${U}/documentos/${pol.id}`, { ...pol, conteudo: "# Backup\n\nDiário às 2h e semanal externo.", versao: "1.1", motivo: "Inclusão do backup externo" });
  assert.equal(r.status, 200);
  const hist = (await admin("GET", `${U}/documentos/${pol.id}/historico`)).json;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].versao, "1.0");
  assert.equal((await admin("GET", `${U}/documentos/${pol.id}/historico/${hist[0].id}`)).json.conteudo, "# Backup\n\nDiário às 2h.");

  await admin("POST", `${U}/documentos`, { titulo: "Senhas de contingência — procedimento", categoria: "pop", classificacao: "confidencial" });
  await admin("POST", `${U}/documentos`, { titulo: "Topologia de rede", categoria: "manual", classificacao: "restrito" });

  const tec = await criarUsuarioEEntrar(admin, "tec.doc", "tecnico", ["cra-centro"]);
  const leit = await criarUsuarioEEntrar(admin, "leitura.doc", "leitura", ["cra-centro"]);
  const titulos = async (api) => (await api("GET", `${U}/documentos`)).json.filter((d) => d.categoria !== "norma").map((d) => d.titulo).sort();
  assert.deepEqual(await titulos(tec), ["Política de Backup", "Topologia de rede"]);
  assert.deepEqual(await titulos(leit), ["Política de Backup"]);
  assert.equal((await tec("POST", `${U}/documentos`, { titulo: "x", categoria: "outro", classificacao: "confidencial" })).status, 403);
  assert.equal((await leit("POST", `${U}/documentos`, { titulo: "x", categoria: "outro" })).status, 403);
  // técnico não altera documento global
  assert.equal((await tec("PUT", `${U}/documentos/${pol.id}`, { ...pol, motivo: "x" })).status, 403);
});

test("racks: montagem por U sem sobreposição", async () => {
  let r = await admin("POST", `${U}/racks`, { nome: "Rack CPD", local: "Sala de servidores", altura_u: 12 });
  const rack = r.json;
  const item = (d) => admin("POST", `${U}/racks/${rack.id}/itens`, d);
  assert.equal((await item({ nome: "Switch 24p", tipo: "switch", u_inicio: 10, altura_u: 1, portas: 24 })).status, 201);
  assert.equal((await item({ nome: "Patch panel", tipo: "patch-panel", u_inicio: 11, altura_u: 1 })).status, 201);
  assert.equal((await item({ nome: "Servidor 2U", tipo: "servidor", u_inicio: 10, altura_u: 2 })).status, 409);
  assert.equal((await item({ nome: "Alto demais", tipo: "outro", u_inicio: 12, altura_u: 2 })).status, 400);
  assert.equal((await item({ nome: "Nobreak 2U", tipo: "nobreak", u_inicio: 1, altura_u: 2 })).status, 201);
  r = await admin("GET", `${U}/racks/${rack.id}`);
  assert.equal(r.json.itens.length, 3);
  assert.equal((await admin("PUT", `${U}/racks/${rack.id}`, { nome: "Rack CPD", altura_u: 8 })).status, 400, "não reduz abaixo dos itens");
  assert.equal((await admin("GET", `${U}/racks`)).json[0].u_ocupadas, 4);
});

test("painel do início reúne alertas e números", async () => {
  const r = await admin("GET", `${U}/painel`);
  assert.equal(r.status, 200);
  const grupos = r.json.alertas.map((a) => a.grupo);
  assert.ok(grupos.includes("Preventiva"), "preventiva vencida do ultrassom");
  assert.ok(grupos.includes("Revisão de documento"));
  assert.ok(!grupos.includes("Calibração"), "calibração distante não alerta");
  assert.equal(r.json.numeros.equipamentos.computador, 2);
  assert.equal(r.json.numeros.emManutencao, 1);
  assert.equal(r.json.chamados.abertos, 1);
  assert.equal(r.json.chamados.altaPrioridade, 1);
});
