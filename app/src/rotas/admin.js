// Administração: usuários, unidades e auditoria. Somente perfil admin.
import { db, transacao } from "../db.js";
import { auditar } from "../auditoria.js";
import { validar, idNumerico } from "../validacao.js";
import { hashSenha, gerarSenhaTemporaria } from "../seguranca.js";
import { ErroHttp, exigirAdmin, encerrarSessoesDoUsuario } from "../sessao.js";
import { limparCacheChamados } from "./chamados.js";

const CAMPOS_USUARIO = {
  nome: { tipo: "texto", obrig: true, max: 100, rotulo: "Nome" },
  email: { tipo: "email", rotulo: "E-mail" },
  perfil: { tipo: "enum", valores: ["admin", "tecnico", "leitura"], obrig: true, rotulo: "Perfil" }
};

const CAMPOS_UNIDADE = {
  nome: { tipo: "texto", obrig: true, max: 80, rotulo: "Nome" },
  sigla: { tipo: "texto", obrig: true, max: 4, rotulo: "Sigla" },
  cidade: { tipo: "texto", max: 80, rotulo: "Cidade" },
  glpi_entidade_id: { tipo: "inteiro", min: 0, max: 999999, rotulo: "ID da entidade no GLPI" },
  ordem: { tipo: "inteiro", min: 0, max: 999, padrao: 0, rotulo: "Ordem" },
  ativa: { tipo: "bool", padrao: 1, rotulo: "Ativa" }
};

function listarUsuarios() {
  const vinc = db.prepare("SELECT usuario_id, unidade_id FROM usuario_unidades").all();
  const agora = Date.now();
  return db.prepare("SELECT * FROM usuarios ORDER BY ativo DESC, nome COLLATE NOCASE").all().map((u) => ({
    id: u.id,
    usuario: u.usuario,
    nome: u.nome,
    email: u.email,
    perfil: u.perfil,
    ativo: !!u.ativo,
    doisFatores: !!u.totp_ativo,
    trocarSenha: !!u.trocar_senha,
    bloqueado: !!(u.bloqueado_ate && u.bloqueado_ate > agora),
    ultimoLogin: u.ultimo_login,
    unidades: vinc.filter((v) => v.usuario_id === u.id).map((v) => v.unidade_id)
  }));
}

function validarUnidades(lista) {
  if (!Array.isArray(lista)) return [];
  const validas = new Set(db.prepare("SELECT id FROM unidades").all().map((x) => x.id));
  const r = [...new Set(lista.map(String))];
  if (r.some((x) => !validas.has(x))) throw new ErroHttp(400, "Unidade inválida na lista.");
  return r;
}

function gravarUnidades(usuarioId, unidades) {
  db.prepare("DELETE FROM usuario_unidades WHERE usuario_id = ?").run(usuarioId);
  const ins = db.prepare("INSERT INTO usuario_unidades (usuario_id, unidade_id) VALUES (?, ?)");
  unidades.forEach((un) => ins.run(usuarioId, un));
}

const qtdAdminsAtivos = () => db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'admin' AND ativo = 1").get().n;

function usuarioPorId(id) {
  const u = db.prepare("SELECT * FROM usuarios WHERE id = ?").get(idNumerico(id));
  if (!u) throw new ErroHttp(404, "Usuário não encontrado.");
  return u;
}

export default async function rotasAdmin(app) {
  // ======================= Usuários =======================
  app.get("/api/admin/usuarios", { preHandler: exigirAdmin }, async () => listarUsuarios());

  app.post("/api/admin/usuarios", { preHandler: exigirAdmin }, async (req, reply) => {
    const usuario = String(req.body?.usuario || "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) throw new ErroHttp(400, "Usuário inválido: use 3 a 40 caracteres (letras, números, ponto, hífen ou _).");
    if (db.prepare("SELECT 1 FROM usuarios WHERE usuario = ?").get(usuario)) throw new ErroHttp(409, "Já existe um usuário com esse login.");
    const d = validar(req.body, CAMPOS_USUARIO);
    const unidades = validarUnidades(req.body?.unidades);
    const senha = gerarSenhaTemporaria();
    const agora = Date.now();
    const id = transacao(() => {
      const r = db.prepare(
        `INSERT INTO usuarios (usuario, nome, email, senha_hash, perfil, trocar_senha, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(usuario, d.nome, d.email, hashSenha(senha), d.perfil, agora, agora);
      gravarUnidades(r.lastInsertRowid, unidades);
      return r.lastInsertRowid;
    });
    auditar(req, "usuario.criar", { alvo: `#${id} ${usuario}`, detalhe: `perfil ${d.perfil}; unidades: ${unidades.join(", ") || "nenhuma"}` });
    reply.code(201);
    return { usuario: listarUsuarios().find((x) => x.id === Number(id)), senhaTemporaria: senha };
  });

  app.put("/api/admin/usuarios/:id", { preHandler: exigirAdmin }, async (req) => {
    const u = usuarioPorId(req.params.id);
    const d = validar(req.body, CAMPOS_USUARIO);
    const ativo = req.body?.ativo === false ? 0 : 1;
    const unidades = validarUnidades(req.body?.unidades);
    const deixaDeSerAdmin = u.perfil === "admin" && (d.perfil !== "admin" || !ativo);
    if (deixaDeSerAdmin && u.id === req.usuario.id) throw new ErroHttp(400, "Você não pode remover o seu próprio acesso de administrador.");
    if (deixaDeSerAdmin && u.ativo && qtdAdminsAtivos() <= 1) throw new ErroHttp(400, "É preciso manter pelo menos um administrador ativo.");
    transacao(() => {
      db.prepare("UPDATE usuarios SET nome = ?, email = ?, perfil = ?, ativo = ?, atualizado_em = ? WHERE id = ?")
        .run(d.nome, d.email, d.perfil, ativo, Date.now(), u.id);
      gravarUnidades(u.id, unidades);
    });
    if (!ativo || d.perfil !== u.perfil) encerrarSessoesDoUsuario(u.id);
    auditar(req, "usuario.editar", {
      alvo: `#${u.id} ${u.usuario}`,
      detalhe: `perfil ${d.perfil}; ativo ${ativo ? "sim" : "não"}; unidades: ${unidades.join(", ") || "nenhuma"}`
    });
    return listarUsuarios().find((x) => x.id === u.id);
  });

  app.post("/api/admin/usuarios/:id/resetar-senha", { preHandler: exigirAdmin }, async (req) => {
    const u = usuarioPorId(req.params.id);
    const senha = gerarSenhaTemporaria();
    db.prepare("UPDATE usuarios SET senha_hash = ?, trocar_senha = 1, falhas_login = 0, bloqueado_ate = NULL, atualizado_em = ? WHERE id = ?")
      .run(hashSenha(senha), Date.now(), u.id);
    encerrarSessoesDoUsuario(u.id);
    auditar(req, "usuario.resetar_senha", { alvo: `#${u.id} ${u.usuario}` });
    return { senhaTemporaria: senha };
  });

  app.post("/api/admin/usuarios/:id/resetar-2fa", { preHandler: exigirAdmin }, async (req) => {
    const u = usuarioPorId(req.params.id);
    transacao(() => {
      db.prepare("UPDATE usuarios SET totp_segredo_cif = NULL, totp_ativo = 0, totp_ultimo_passo = -1, atualizado_em = ? WHERE id = ?")
        .run(Date.now(), u.id);
      db.prepare("DELETE FROM codigos_recuperacao WHERE usuario_id = ?").run(u.id);
    });
    encerrarSessoesDoUsuario(u.id);
    auditar(req, "usuario.resetar_2fa", { alvo: `#${u.id} ${u.usuario}` });
    return { ok: true };
  });

  app.post("/api/admin/usuarios/:id/desbloquear", { preHandler: exigirAdmin }, async (req) => {
    const u = usuarioPorId(req.params.id);
    db.prepare("UPDATE usuarios SET falhas_login = 0, bloqueado_ate = NULL WHERE id = ?").run(u.id);
    auditar(req, "usuario.desbloquear", { alvo: `#${u.id} ${u.usuario}` });
    return { ok: true };
  });

  // ======================= Unidades =======================
  app.get("/api/admin/unidades", { preHandler: exigirAdmin }, async () =>
    db.prepare("SELECT * FROM unidades ORDER BY ordem, nome").all()
  );

  app.post("/api/admin/unidades", { preHandler: exigirAdmin }, async (req, reply) => {
    const id = String(req.body?.id || "").trim().toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new ErroHttp(400, "Identificador inválido: use letras minúsculas, números e hífen.");
    if (db.prepare("SELECT 1 FROM unidades WHERE id = ?").get(id)) throw new ErroHttp(409, "Já existe uma unidade com esse identificador.");
    const d = validar(req.body, CAMPOS_UNIDADE);
    db.prepare("INSERT INTO unidades (id, nome, sigla, cidade, glpi_entidade_id, ordem, ativa) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, d.nome, d.sigla.toUpperCase(), d.cidade, d.glpi_entidade_id, d.ordem, d.ativa);
    auditar(req, "unidade.criar", { unidade: id, alvo: d.nome });
    reply.code(201);
    return db.prepare("SELECT * FROM unidades WHERE id = ?").get(id);
  });

  app.put("/api/admin/unidades/:id", { preHandler: exigirAdmin }, async (req) => {
    const un = db.prepare("SELECT * FROM unidades WHERE id = ?").get(String(req.params.id));
    if (!un) throw new ErroHttp(404, "Unidade não encontrada.");
    const d = validar(req.body, CAMPOS_UNIDADE);
    db.prepare("UPDATE unidades SET nome = ?, sigla = ?, cidade = ?, glpi_entidade_id = ?, ordem = ?, ativa = ? WHERE id = ?")
      .run(d.nome, d.sigla.toUpperCase(), d.cidade, d.glpi_entidade_id, d.ordem, d.ativa, un.id);
    if (un.glpi_entidade_id !== d.glpi_entidade_id) limparCacheChamados(un.id);
    auditar(req, "unidade.editar", { unidade: un.id, alvo: d.nome });
    return db.prepare("SELECT * FROM unidades WHERE id = ?").get(un.id);
  });

  // ======================= Auditoria =======================
  app.get("/api/admin/auditoria", { preHandler: exigirAdmin }, async (req) => {
    const q = req.query || {};
    const pagina = Math.max(1, parseInt(q.pagina, 10) || 1);
    const porPagina = 50;
    const filtros = [];
    const params = [];
    if (q.usuario) { filtros.push("usuario LIKE ?"); params.push(`%${String(q.usuario).slice(0, 60)}%`); }
    if (q.acao) { filtros.push("acao LIKE ?"); params.push(`${String(q.acao).slice(0, 60)}%`); }
    if (q.unidade) { filtros.push("unidade_id = ?"); params.push(String(q.unidade).slice(0, 40)); }
    const where = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";
    const total = db.prepare(`SELECT COUNT(*) AS n FROM auditoria ${where}`).get(...params).n;
    const itens = db.prepare(`SELECT * FROM auditoria ${where} ORDER BY quando DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, porPagina, (pagina - 1) * porPagina);
    return { itens, total, pagina, paginas: Math.max(1, Math.ceil(total / porPagina)) };
  });
}
