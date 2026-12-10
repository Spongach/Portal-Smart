// Dados do usuário logado, unidade ativa e "minha conta".
import { db, transacao } from "../db.js";
import { config, glpiConfigurado } from "../config.js";
import { auditar } from "../auditoria.js";
import {
  conferirSenha, hashSenha, validarPoliticaSenha, verificarTotp, decifrar,
  gerarCodigosRecuperacao, normalizarCodigoRecuperacao, sha256
} from "../seguranca.js";
import { ErroHttp, exigirLogin, unidadesDoUsuario, podeAcessarUnidade, encerrarSessoesDoUsuario, limitarPorIp } from "../sessao.js";

const publicoUsuario = (u) => ({
  id: u.id, usuario: u.usuario, nome: u.nome, email: u.email, perfil: u.perfil, ultimoLogin: u.ultimo_login
});

export default async function rotasConta(app) {
  app.get("/api/me", { preHandler: exigirLogin }, async (req) => {
    const u = req.usuario;
    const unidades = unidadesDoUsuario(u).map(({ id, nome, sigla, cidade }) => ({ id, nome, sigla, cidade }));
    const restantes = db.prepare("SELECT COUNT(*) AS n FROM codigos_recuperacao WHERE usuario_id = ? AND usado_em IS NULL").get(u.id).n;
    return {
      usuario: publicoUsuario(u),
      unidades,
      unidadeAtual: unidades.some((x) => x.id === u.ultima_unidade) ? u.ultima_unidade : null,
      codigosRecuperacaoRestantes: restantes,
      empresa: config.empresa,
      glpi: { configurado: glpiConfigurado(), url: config.glpi.url || null }
    };
  });

  app.put("/api/me/unidade", { preHandler: exigirLogin }, async (req) => {
    const id = String(req.body?.unidade || "");
    if (!podeAcessarUnidade(req.usuario, id)) throw new ErroHttp(403, "Você não tem acesso a esta unidade.");
    db.prepare("UPDATE usuarios SET ultima_unidade = ? WHERE id = ?").run(id, req.usuario.id);
    auditar(req, "unidade.selecionar", { unidade: id });
    return { ok: true, unidadeAtual: id };
  });

  app.post("/api/me/senha", { preHandler: exigirLogin }, async (req) => {
    limitarPorIp(req, "trocar-senha", 10);
    const u = req.usuario;
    const atual = String(req.body?.senhaAtual || "");
    const nova = String(req.body?.novaSenha || "");
    if (!conferirSenha(atual, u.senha_hash)) {
      auditar(req, "senha.troca_falha");
      throw new ErroHttp(400, "Senha atual incorreta.");
    }
    const erro = validarPoliticaSenha(nova, u.usuario);
    if (erro) throw new ErroHttp(400, erro);
    if (atual === nova) throw new ErroHttp(400, "A nova senha precisa ser diferente da atual.");
    db.prepare("UPDATE usuarios SET senha_hash = ?, atualizado_em = ? WHERE id = ?").run(hashSenha(nova), Date.now(), u.id);
    encerrarSessoesDoUsuario(u.id, req.sessao.hash); // derruba as outras sessões
    auditar(req, "senha.trocada");
    return { ok: true };
  });

  // Gera novos códigos de recuperação (exige código do autenticador)
  app.post("/api/me/2fa/novos-codigos", { preHandler: exigirLogin }, async (req) => {
    limitarPorIp(req, "2fa", 20);
    const u = req.usuario;
    const passo = verificarTotp(decifrar(u.totp_segredo_cif), req.body?.codigo, u.totp_ultimo_passo);
    if (passo === null) throw new ErroHttp(400, "Código do autenticador inválido.");
    const codigos = gerarCodigosRecuperacao();
    transacao(() => {
      db.prepare("UPDATE usuarios SET totp_ultimo_passo = ? WHERE id = ?").run(passo, u.id);
      db.prepare("DELETE FROM codigos_recuperacao WHERE usuario_id = ?").run(u.id);
      const ins = db.prepare("INSERT INTO codigos_recuperacao (usuario_id, hash) VALUES (?, ?)");
      codigos.forEach((c) => ins.run(u.id, sha256(normalizarCodigoRecuperacao(c))));
    });
    auditar(req, "2fa.novos_codigos");
    return { codigosRecuperacao: codigos };
  });
}
