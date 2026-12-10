// Testes da v0.4: monitoramento, impressoras via SNMP, ficha do PC (GLPI), parque, indicadores e conformidade.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import snmp from "net-snmp";

const PORTA = 5100 + Math.floor(Math.random() * 300);
const PORTA_GLPI = PORTA + 400;
const PORTA_SNMP = 16100 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORTA}`;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "portal-v04-"));
process.env.DATA_DIR = DIR;
const { gerarCodigoTotp } = await import("../src/seguranca.js");

let srv, glpi, agente, tcpAberto;
let portaAberta;

const hoje = new Date();
const dt = (diasAtras, horas = 0) => {
  const d = new Date(hoje.getTime() - diasAtras * 86400_000 + horas * 3600_000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`;
};

function iniciarGlpi() {
  glpi = http.createServer((req, res) => {
    const json = (b) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(b)); };
    const u = new URL(req.url, "http://x");
    if (u.pathname.endsWith("/initSession")) return json({ session_token: "S" });
    if (u.pathname.endsWith("/killSession")) return json({});
    if (u.pathname === "/apirest.php/search/Computer") {
      return json({ totalcount: 1, data: [{ 2: 501, 1: "CEN-LAUDO-01", 5: "SN1", 6: "PAT-1", 23: "Lenovo", 40: "M70q", 45: "Windows 10 Pro", 46: "22H2", 126: "10.0.20.31" }] });
    }
    if (u.pathname === "/apirest.php/Computer/501") {
      assert.equal(u.searchParams.get("with_devices"), "true");
      return json({
        id: 501, name: "CEN-LAUDO-01", serial: "SN1", uuid: "UUID-1", contact: "dr.carlos", last_inventory_update: "2026-12-09 22:10:00",
        manufacturers_id: "Lenovo", computermodels_id: "ThinkCentre M70q",
        _devices: {
          Item_DeviceProcessor: { 11: { deviceprocessors_id: "Intel Core i5-10400T", frequency: 2000, nbcores: 6, nbthreads: 12 } },
          Item_DeviceMemory: { 21: { devicememories_id: "DDR4", size: 8192 }, 22: { devicememories_id: "DDR4", size: 8192 } },
          Item_DeviceHardDrive: { 31: { deviceharddrives_id: "Samsung SSD 256GB", capacity: 256060 } },
          Item_DeviceGraphicCard: { 41: { devicegraphiccards_id: "Intel UHD 630" } }
        },
        _disks: [{ name: { name: "C:", mountpoint: "C:", totalsize: 243000, freesize: 61000 } }],
        _networkports: { NetworkPortEthernet: [{ name: "Ethernet", mac: "aa:bb:cc:dd:ee:ff", NetworkName: { IPAddress: [{ name: "10.0.20.31" }, { name: "fe80::1" }] } }] },
        _infocoms: { buy_date: "2021-03-10", warranty_date: "2021-03-10", warranty_duration: 36, value: "4200.00", suppliers_id: "Lenovo Brasil" },
        _softwares: [{ softwares_id: "Google Chrome", softwareversions_id: "131.0" }, { softwares_id: "Microsoft 365", softwareversions_id: "16.0" }]
      });
    }
    if (u.pathname === "/apirest.php/Computer/501/Item_OperatingSystem") {
      return json([{ operatingsystems_id: "Windows 10 Pro", operatingsystemversions_id: "22H2", operatingsystemarchitectures_id: "64-bit" }]);
    }
    if (u.pathname === "/apirest.php/search/Ticket") {

      return json({
        totalcount: 4, data: [
          { 2: 1, 7: "Impressoras", 12: 6, 15: dt(10), 17: dt(10, 2) },
          { 2: 2, 7: "Impressoras", 12: 5, 15: dt(8), 17: dt(8, 4) },
          { 2: 3, 7: "Sistemas > PACS", 12: 2, 15: dt(1), 17: null },
          { 2: 4, 7: "", 12: 6, 15: dt(5), 17: dt(5, 6) }
        ]
      });
    }
    res.writeHead(404); res.end("[]");
  }).listen(PORTA_GLPI, "127.0.0.1");
}

function iniciarImpressoraFalsa() {
  agente = snmp.createAgent({ port: PORTA_SNMP, address: "127.0.0.1", disableAuthorization: true }, () => {});
  const mib = agente.getMib();
  mib.registerProvider({
    name: "prtMarkerSuppliesTable", type: snmp.MibProviderType.Table, oid: "1.3.6.1.2.1.43.11.1.1", maxAccess: snmp.MaxAccess["not-accessible"],
    tableColumns: [
      { number: 1, name: "idx", type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess["read-only"] },
      { number: 5, name: "tipo", type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess["read-only"] },
      { number: 6, name: "descricao", type: snmp.ObjectType.OctetString, maxAccess: snmp.MaxAccess["read-only"] },
      { number: 8, name: "maximo", type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess["read-only"] },
      { number: 9, name: "nivel", type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess["read-only"] }
    ],
    tableIndex: [{ columnName: "idx" }]
  });
  mib.addTableRow("prtMarkerSuppliesTable", [1, 3, "Black Toner TN-3442", 8000, 800]);
  mib.addTableRow("prtMarkerSuppliesTable", [2, 9, "Drum Unit DR-3440", 30000, 24000]);
  mib.registerProvider({
    name: "prtMarkerTable", type: snmp.MibProviderType.Table, oid: "1.3.6.1.2.1.43.10.2.1", maxAccess: snmp.MaxAccess["not-accessible"],
    tableColumns: [
      { number: 1, name: "idx", type: snmp.ObjectType.Integer, maxAccess: snmp.MaxAccess["read-only"] },
      { number: 4, name: "contador", type: snmp.ObjectType.Counter, maxAccess: snmp.MaxAccess["read-only"] }
    ],
    tableIndex: [{ columnName: "idx" }]
  });
  mib.addTableRow("prtMarkerTable", [1, 48213]);
}

function cliente() {
  let cookie = "";
  return async (metodo, rota, corpo) => {
    const headers = cookie ? { cookie } : {};
    if (metodo !== "GET") headers["x-portal"] = "1";
    if (corpo !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(BASE + rota, { method: metodo, headers, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    let json = null;
    try { json = await r.json(); } catch { /* vazio */ }
    return { status: r.status, json };
  };
}

before(async () => {
  iniciarGlpi();
  iniciarImpressoraFalsa();
  tcpAberto = net.createServer((s) => s.end()).listen(0, "127.0.0.1");
  await new Promise((r) => tcpAberto.once("listening", r));
  portaAberta = tcpAberto.address().port;
  srv = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "src/server.js"], {
    env: {
      ...process.env, DATA_DIR: DIR, PORTA: String(PORTA), HOST: "127.0.0.1", ADMIN_SENHA_INICIAL: "Inicial12345", LOG_NIVEL: "warn",
      GLPI_URL: `http://127.0.0.1:${PORTA_GLPI}`, GLPI_APP_TOKEN: "A", GLPI_USER_TOKEN: "U", TZ: "America/Sao_Paulo",
      SNMP_PORTA: String(PORTA_SNMP), IMPRESSORA_LEITURA_ATIVA: "false", MONITOR_INTERVALO: "3600"
    },
    stdio: "ignore"
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/saude")).ok) return; } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("servidor não subiu");
});

after(() => { srv?.kill(); glpi?.close(); agente?.close(); tcpAberto?.close(); fs.rmSync(DIR, { recursive: true, force: true }); });

let api;
const U = "/api/u/cra-centro";
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test("login do admin", async () => {
  api = cliente();
  await api("POST", "/api/auth/login", { usuario: "admin", senha: "Inicial12345" });
  await api("POST", "/api/auth/trocar-senha", { novaSenha: "SenhaForte2026x" });
  const seg = (await api("GET", "/api/auth/2fa/configurar")).json.segredo.replace(/\s/g, "");
  const r = await api("POST", "/api/auth/2fa/ativar", { codigo: gerarCodigoTotp(seg) });
  assert.equal(r.json.proximo, "concluido");
  await api("PUT", "/api/admin/unidades/cra-centro", { nome: "CRA Centro", sigla: "CEN", cidade: "Anápolis - GO", glpi_entidade_id: 3, ordem: 0, ativa: true });
});

test("monitoramento: TCP aberto fica online, porta fechada fica offline, HTTP online", async () => {
  let r = await api("POST", `${U}/servidores`, { nome: "srv-ok", ip: "127.0.0.1", monitorar: true, monitor_tipo: "tcp", monitor_porta: portaAberta });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.ok(r.json.monitor, "monitor criado");
  const idOk = r.json.monitor.id;
  r = await api("POST", `${U}/servidores`, { nome: "srv-fora", ip: "127.0.0.1", monitorar: true, monitor_tipo: "tcp", monitor_porta: 1 });
  const idFora = r.json.monitor.id;
  // sem IP não dá pra monitorar → erro e nada é gravado
  r = await api("POST", `${U}/servidores`, { nome: "sem-ip", monitorar: true, monitor_tipo: "ping" });
  assert.equal(r.status, 400);
  assert.ok(!(await api("GET", `${U}/servidores`)).json.some((s) => s.nome === "sem-ip"), "rollback do cadastro");
  r = await api("POST", `${U}/links`, { nome: "Portal", url: `${BASE}/index.html`, monitorar: true });
  const idLink = r.json.monitor.id;

  await esperar(300);
  assert.equal((await api("POST", `${U}/monitoramento/${idOk}/testar`)).json.status, "online");
  await api("POST", `${U}/monitoramento/${idFora}/testar`);
  assert.equal((await api("POST", `${U}/monitoramento/${idFora}/testar`)).json.status, "offline");
  assert.equal((await api("POST", `${U}/monitoramento/${idLink}/testar`)).json.status, "online");

  const lista = (await api("GET", `${U}/monitoramento`)).json;
  assert.equal(lista.resumo.online, 2);
  assert.equal(lista.resumo.offline, 1);
  assert.equal(lista.itens[0].nome, "srv-fora", "fora do ar aparece primeiro");
  const eventos = (await api("GET", `${U}/monitoramento/${idFora}/eventos`)).json;
  assert.equal(eventos[0].status, "offline");

  // desmarcar "monitorar" remove o monitor
  const srvOk = (await api("GET", `${U}/servidores`)).json.find((s) => s.nome === "srv-ok");
  await api("PUT", `${U}/servidores/${srvOk.id}`, { ...srvOk, monitorar: false });
  assert.equal((await api("GET", `${U}/monitoramento`)).json.resumo.total, 2);
});

test("impressora: toner e contador via SNMP", async () => {
  let r = await api("POST", `${U}/equipamentos`, { categoria: "impressora", nome: "IMP-RECEPCAO", ip: "127.0.0.1", dados: { conexao: "rede" } });
  const id = r.json.id;
  r = await api("POST", `${U}/equipamentos/${id}/ler-snmp`);
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.contador, 48213);
  const toner = r.json.suprimentos.find((s) => /toner/i.test(s.descricao));
  assert.equal(toner.percentual, 10);
  assert.equal(toner.situacao, "baixo");
  const sit = (await api("GET", `${U}/impressoras/situacao`)).json;
  assert.equal(sit[0].contador, 48213);
  assert.equal((await api("GET", `${U}/equipamentos/${id}`)).json.dados.contador_paginas, 48213);
  // impressora sem IP
  const semIp = (await api("POST", `${U}/equipamentos`, { categoria: "impressora", nome: "USB" })).json;
  assert.equal((await api("POST", `${U}/equipamentos/${semIp.id}/ler-snmp`)).status, 400);
});

test("ficha completa do PC vinda do GLPI e resumo do parque", async () => {
  await api("POST", `${U}/equipamentos/importar-glpi`, { categoria: "computador" });
  const pc = (await api("GET", `${U}/equipamentos?categoria=computador`)).json.itens[0];
  let r = await api("GET", `${U}/equipamentos/${pc.id}/glpi-detalhe?atualizar=1`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.detalhe;
  assert.equal(d.processadores[0].nome, "Intel Core i5-10400T");
  assert.equal(d.memoria.total_mb, 16384);
  assert.equal(d.discos[0].livre_mb, 61000);
  assert.deepEqual(d.rede[0].ips, ["10.0.20.31"]);
  assert.equal(d.sistema.versao, "22H2");
  assert.equal(d.compra.garantia_ate, "2024-03-10");
  assert.equal(d.softwares.length, 2);
  // campos vazios do portal preenchidos com o GLPI
  const depois = (await api("GET", `${U}/equipamentos/${pc.id}`)).json;
  assert.equal(depois.dados.processador, "Intel Core i5-10400T");
  assert.equal(depois.dados.memoria, "16 GB");
  assert.equal(depois.data_aquisicao, "2021-03-10");
  // segunda chamada sem atualizar usa o cache
  assert.ok((await api("GET", `${U}/equipamentos/${pc.id}/glpi-detalhe`)).json.em);

  const parque = (await api("GET", `${U}/equipamentos/resumo-parque`)).json;
  assert.equal(parque.total, 1);
  assert.equal(parque.idade.find((x) => x.faixa === "Mais de 5 anos").n, 1);
  assert.equal(parque.sistemas[0].nome, "Windows 10");
});

test("indicadores de chamados do GLPI", async () => {
  const r = (await api("GET", `${U}/chamados/indicadores?dias=90`)).json;
  assert.equal(r.total, 4);
  assert.equal(r.abertos, 1);
  assert.equal(r.tempoMedioHoras, 4);
  assert.equal(r.porCategoria[0].categoria, "Impressoras");
  assert.equal(r.porCategoria[0].tempoMedioHoras, 3);
  assert.ok(r.porCategoria.some((c) => c.categoria === "Sem categoria"));
});

test("conformidade LGPD/Padi, normas e leis e painel", async () => {
  let c = (await api("GET", `${U}/conformidade`)).json;
  assert.equal(c.resumo.lgpd.total, 11);
  assert.equal(c.resumo.padi.total, 8);
  assert.equal(c.resumo.lgpd.atendidos, 0);
  const reqs = (await api("GET", "/api/requisitos")).json;
  const seg = reqs.find((r) => r.codigo === "LGPD-03");
  const backup = reqs.find((r) => r.codigo === "PADI-TI-03");
  let r = await api("POST", `${U}/documentos`, { titulo: "Política de Segurança da Informação", categoria: "politica", status: "vigente", requisitos: [seg.id, backup.id] });
  assert.deepEqual(r.json.requisitos.sort(), [seg.id, backup.id].sort());
  await api("POST", `${U}/documentos`, { titulo: "Plano de incidentes", categoria: "plano", status: "rascunho", requisitos: [reqs.find((x) => x.codigo === "LGPD-05").id] });
  await api("POST", `${U}/documentos`, { titulo: "Controle de acesso", categoria: "pop", status: "vigente", proxima_revisao: "2020-01-01", requisitos: [reqs.find((x) => x.codigo === "LGPD-04").id] });
  c = (await api("GET", `${U}/conformidade`)).json;
  const st = (cod) => c.requisitos.find((x) => x.codigo === cod).status;
  assert.equal(st("LGPD-03"), "atendido");
  assert.equal(st("PADI-TI-03"), "atendido");
  assert.equal(st("LGPD-05"), "em_andamento");
  assert.equal(st("LGPD-04"), "revisao_vencida");
  assert.equal(st("LGPD-01"), "pendente");
  assert.equal(c.resumo.lgpd.percentual, 9);
  assert.ok(c.evidencias.some((e) => /auditoria/i.test(e.rotulo)));

  // referências pré-carregadas na aba Normas e leis
  const docs = (await api("GET", `${U}/documentos`)).json;
  const lgpd = docs.find((d) => d.codigo === "LEI-13709");
  assert.equal(lgpd.categoria, "norma");
  assert.match(lgpd.url_referencia, /planalto\.gov\.br/);
  assert.ok(docs.some((d) => d.codigo === "NORMA-PADI"));

  // admin ajusta requisito ao texto da norma
  r = await api("PUT", `/api/admin/requisitos/${backup.id}`, { norma: "padi", codigo: "PADI-6.3.2", titulo: "Backup e guarda de imagens", ordem: 2 });
  assert.equal(r.json.codigo, "PADI-6.3.2");

  // painel
  const p = (await api("GET", `${U}/painel`)).json;
  assert.equal(p.disponibilidade.offline, 1);
  assert.ok(p.alertas.some((a) => a.grupo === "Fora do ar"));
  assert.ok(p.alertas.some((a) => a.grupo === "Suprimento baixo"));
  assert.equal(p.conformidade.geral.total, 19);
  assert.ok(Array.isArray(p.gastoFornecedores.itens));
});
