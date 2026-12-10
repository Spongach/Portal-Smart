import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DATA_DIR = "/tmp/portal-teste-unit";
const s = await import("../src/seguranca.js");

test("TOTP bate com o vetor de teste da RFC 6238 (SHA1, T=59s)", () => {
  const segredo = s.base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(s.gerarCodigoTotp(segredo, Math.floor(59 / 30)), "287082");
  assert.equal(s.gerarCodigoTotp(segredo, Math.floor(1111111109 / 30)), "081804");
});

test("TOTP rejeita reutilização do mesmo passo", () => {
  const seg = s.gerarSegredoTotp();
  const cod = s.gerarCodigoTotp(seg);
  const passo = s.verificarTotp(seg, cod);
  assert.notEqual(passo, null);
  assert.equal(s.verificarTotp(seg, cod, passo), null);
});

test("hash de senha confere e rejeita senha errada", () => {
  const h = s.hashSenha("SenhaForte123");
  assert.ok(s.conferirSenha("SenhaForte123", h));
  assert.ok(!s.conferirSenha("senhaforte123", h));
});

test("cifra e decifra segredo", () => {
  assert.equal(s.decifrar(s.cifrar("ABC")), "ABC");
});

test("política de senha", () => {
  assert.ok(s.validarPoliticaSenha("curta1"));
  assert.ok(s.validarPoliticaSenha("semnumeroaqui"));
  assert.equal(s.validarPoliticaSenha("Valida12345"), null);
});
