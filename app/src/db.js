// Banco de dados SQLite (módulo nativo node:sqlite — sem dependência externa).
// Migrações versionadas: cada item de MIGRACOES roda uma única vez, em ordem.
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";
import { hashSenha, gerarSenhaTemporaria } from "./seguranca.js";

export const db = new DatabaseSync(config.bancoArquivo);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

const MIGRACOES = [
  // 1 — estrutura inicial
  `
  CREATE TABLE unidades (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    sigla TEXT NOT NULL,
    cidade TEXT NOT NULL DEFAULT '',
    glpi_entidade_id INTEGER,
    ordem INTEGER NOT NULL DEFAULT 0,
    ativa INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
    nome TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    senha_hash TEXT NOT NULL,
    perfil TEXT NOT NULL CHECK (perfil IN ('admin','tecnico','leitura')),
    ativo INTEGER NOT NULL DEFAULT 1,
    trocar_senha INTEGER NOT NULL DEFAULT 1,
    totp_segredo_cif TEXT,
    totp_ativo INTEGER NOT NULL DEFAULT 0,
    totp_ultimo_passo INTEGER NOT NULL DEFAULT -1,
    falhas_login INTEGER NOT NULL DEFAULT 0,
    bloqueado_ate INTEGER,
    ultima_unidade TEXT REFERENCES unidades(id) ON DELETE SET NULL,
    ultimo_login INTEGER,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );

  CREATE TABLE usuario_unidades (
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    unidade_id TEXT NOT NULL REFERENCES unidades(id) ON DELETE CASCADE,
    PRIMARY KEY (usuario_id, unidade_id)
  );

  CREATE TABLE codigos_recuperacao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    hash TEXT NOT NULL,
    usado_em INTEGER
  );

  CREATE TABLE sessoes (
    id_hash TEXT PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    estagio TEXT NOT NULL CHECK (estagio IN ('parcial','completa')),
    totp_pendente_cif TEXT,
    fator2_ok INTEGER NOT NULL DEFAULT 0,
    falhas_2fa INTEGER NOT NULL DEFAULT 0,
    criada_em INTEGER NOT NULL,
    expira_em INTEGER NOT NULL,
    ultimo_uso INTEGER NOT NULL,
    ip TEXT,
    agente TEXT
  );
  CREATE INDEX idx_sessoes_usuario ON sessoes(usuario_id);

  CREATE TABLE links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT REFERENCES unidades(id) ON DELETE CASCADE,  -- NULL = todas as unidades
    nome TEXT NOT NULL,
    url TEXT NOT NULL,
    categoria TEXT NOT NULL DEFAULT 'Geral',
    descricao TEXT NOT NULL DEFAULT '',
    ordem INTEGER NOT NULL DEFAULT 0,
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_links_unidade ON links(unidade_id);

  CREATE TABLE servidores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT REFERENCES unidades(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'servidor',
    ip TEXT NOT NULL DEFAULT '',
    hostname TEXT NOT NULL DEFAULT '',
    sistema TEXT NOT NULL DEFAULT '',
    funcao TEXT NOT NULL DEFAULT '',
    porta_ssh INTEGER,
    usuario_ssh TEXT NOT NULL DEFAULT '',
    porta_rdp INTEGER,
    url_web TEXT NOT NULL DEFAULT '',
    observacao TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_servidores_unidade ON servidores(unidade_id);

  CREATE TABLE fornecedores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT REFERENCES unidades(id) ON DELETE CASCADE,  -- NULL = todas as unidades
    nome TEXT NOT NULL,
    servico TEXT NOT NULL DEFAULT '',
    contato TEXT NOT NULL DEFAULT '',
    telefone TEXT NOT NULL DEFAULT '',
    whatsapp TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    site TEXT NOT NULL DEFAULT '',
    contrato TEXT NOT NULL DEFAULT '',
    sla TEXT NOT NULL DEFAULT '',
    observacao TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_fornecedores_unidade ON fornecedores(unidade_id);

  CREATE TABLE projetos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT NOT NULL REFERENCES unidades(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    descricao TEXT NOT NULL DEFAULT '',
    responsavel TEXT NOT NULL DEFAULT '',
    prazo TEXT,
    status TEXT NOT NULL DEFAULT 'planejado' CHECK (status IN ('planejado','andamento','pausado','concluido')),
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_projetos_unidade ON projetos(unidade_id);

  CREATE TABLE tarefas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    descricao TEXT NOT NULL DEFAULT '',
    coluna TEXT NOT NULL DEFAULT 'a_fazer' CHECK (coluna IN ('a_fazer','fazendo','revisao','concluido')),
    responsavel TEXT NOT NULL DEFAULT '',
    prazo TEXT,
    prioridade TEXT NOT NULL DEFAULT 'media' CHECK (prioridade IN ('baixa','media','alta')),
    ordem INTEGER NOT NULL DEFAULT 0,
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_tarefas_projeto ON tarefas(projeto_id, coluna, ordem);

  CREATE TABLE auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quando INTEGER NOT NULL,
    usuario_id INTEGER,
    usuario TEXT,
    ip TEXT,
    acao TEXT NOT NULL,
    unidade_id TEXT,
    alvo TEXT,
    detalhe TEXT
  );
  CREATE INDEX idx_auditoria_quando ON auditoria(quando);
  `,

  // 2 — v0.3: fornecedores ampliados, equipamentos, contratos, serviços, documentação, racks, anexos
  `
  ALTER TABLE fornecedores ADD COLUMN site_suporte TEXT NOT NULL DEFAULT '';
  ALTER TABLE fornecedores ADD COLUMN representante TEXT NOT NULL DEFAULT '';
  ALTER TABLE fornecedores ADD COLUMN representante_contato TEXT NOT NULL DEFAULT '';
  ALTER TABLE fornecedores ADD COLUMN contrato_inicio TEXT;
  ALTER TABLE fornecedores ADD COLUMN contrato_fim TEXT;

  CREATE TABLE equipamentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT NOT NULL REFERENCES unidades(id) ON DELETE CASCADE,
    categoria TEXT NOT NULL CHECK (categoria IN ('computador','medico','nobreak','impressora')),
    nome TEXT NOT NULL,
    patrimonio TEXT NOT NULL DEFAULT '',
    numero_serie TEXT NOT NULL DEFAULT '',
    fabricante TEXT NOT NULL DEFAULT '',
    modelo TEXT NOT NULL DEFAULT '',
    setor TEXT NOT NULL DEFAULT '',
    responsavel TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','manutencao','reserva','baixado')),
    data_aquisicao TEXT,
    garantia_ate TEXT,
    fornecedor_id INTEGER REFERENCES fornecedores(id) ON DELETE SET NULL,
    observacao TEXT NOT NULL DEFAULT '',
    dados TEXT NOT NULL DEFAULT '{}',           -- campos específicos da categoria (JSON)
    origem TEXT NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual','glpi')),
    glpi_itemtype TEXT,
    glpi_id INTEGER,
    glpi_dados TEXT,                            -- último retrato vindo do GLPI (JSON)
    glpi_sincronizado_em INTEGER,
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_equip_unidade ON equipamentos(unidade_id, categoria);
  CREATE UNIQUE INDEX idx_equip_glpi ON equipamentos(glpi_itemtype, glpi_id) WHERE glpi_id IS NOT NULL;

  CREATE TABLE contratos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT REFERENCES unidades(id) ON DELETE CASCADE,   -- NULL = todas as unidades
    fornecedor_id INTEGER NOT NULL REFERENCES fornecedores(id) ON DELETE CASCADE,
    numero TEXT NOT NULL DEFAULT '',
    objeto TEXT NOT NULL,
    inicio TEXT,
    fim TEXT,
    valor_mensal REAL,
    valor_total REAL,
    renovacao_automatica INTEGER NOT NULL DEFAULT 0,
    aviso_previo_dias INTEGER,
    responsavel_interno TEXT NOT NULL DEFAULT '',
    observacao TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_contratos_unidade ON contratos(unidade_id);

  CREATE TABLE servicos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT NOT NULL REFERENCES unidades(id) ON DELETE CASCADE,
    fornecedor_id INTEGER REFERENCES fornecedores(id) ON DELETE SET NULL,
    contrato_id INTEGER REFERENCES contratos(id) ON DELETE SET NULL,
    equipamento_id INTEGER REFERENCES equipamentos(id) ON DELETE SET NULL,
    data TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'corretiva' CHECK (tipo IN ('preventiva','corretiva','calibracao','instalacao','consultoria','outro')),
    descricao TEXT NOT NULL,
    tecnico_fornecedor TEXT NOT NULL DEFAULT '',
    chamado_glpi INTEGER,
    valor REAL,
    nf_numero TEXT NOT NULL DEFAULT '',
    nf_emissao TEXT,
    vencimento TEXT,
    pagamento TEXT NOT NULL DEFAULT 'pendente' CHECK (pagamento IN ('pendente','pago','sem_custo','garantia')),
    observacao TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_servicos_unidade ON servicos(unidade_id, data);

  CREATE TABLE documentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT REFERENCES unidades(id) ON DELETE CASCADE,   -- NULL = todas as unidades
    codigo TEXT NOT NULL DEFAULT '',            -- ex.: POP-TI-001
    titulo TEXT NOT NULL,
    categoria TEXT NOT NULL,
    referencia TEXT NOT NULL DEFAULT '',        -- requisito Padi, artigo LGPD, norma...
    versao TEXT NOT NULL DEFAULT '1.0',
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','vigente','revisao','obsoleto')),
    classificacao TEXT NOT NULL DEFAULT 'interno' CHECK (classificacao IN ('interno','restrito','confidencial')),
    elaborado_por TEXT NOT NULL DEFAULT '',
    aprovado_por TEXT NOT NULL DEFAULT '',
    publicado_em TEXT,
    proxima_revisao TEXT,
    conteudo TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_documentos_unidade ON documentos(unidade_id);

  CREATE TABLE documento_historico (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    documento_id INTEGER NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
    versao TEXT NOT NULL,
    status TEXT NOT NULL,
    titulo TEXT NOT NULL,
    conteudo TEXT NOT NULL,
    alterado_por TEXT,
    alterado_em INTEGER NOT NULL,
    motivo TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_dochist_doc ON documento_historico(documento_id);

  CREATE TABLE racks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unidade_id TEXT NOT NULL REFERENCES unidades(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    local TEXT NOT NULL DEFAULT '',
    altura_u INTEGER NOT NULL DEFAULT 12 CHECK (altura_u BETWEEN 1 AND 60),
    tipo TEXT NOT NULL DEFAULT 'parede' CHECK (tipo IN ('parede','piso','aberto')),
    observacao TEXT NOT NULL DEFAULT '',
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_racks_unidade ON racks(unidade_id);

  CREATE TABLE rack_itens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rack_id INTEGER NOT NULL REFERENCES racks(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'outro',
    u_inicio INTEGER NOT NULL,                  -- U mais baixa ocupada (1 = base)
    altura_u INTEGER NOT NULL DEFAULT 1,
    servidor_id INTEGER REFERENCES servidores(id) ON DELETE SET NULL,
    portas INTEGER,
    observacao TEXT NOT NULL DEFAULT '',
    criado_em INTEGER NOT NULL,
    atualizado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_rackitens_rack ON rack_itens(rack_id);

  CREATE TABLE anexos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entidade TEXT NOT NULL CHECK (entidade IN ('contrato','servico','documento','equipamento')),
    entidade_id INTEGER NOT NULL,
    nome_original TEXT NOT NULL,
    arquivo TEXT NOT NULL UNIQUE,               -- nome aleatório no disco
    tipo_mime TEXT NOT NULL,
    tamanho INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    enviado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    enviado_em INTEGER NOT NULL
  );
  CREATE INDEX idx_anexos_entidade ON anexos(entidade, entidade_id);
  `
];

function migrar() {
  db.exec("CREATE TABLE IF NOT EXISTS _migracoes (versao INTEGER PRIMARY KEY, aplicada_em INTEGER NOT NULL)");
  const atual = db.prepare("SELECT COALESCE(MAX(versao), 0) AS v FROM _migracoes").get().v;
  MIGRACOES.forEach((sql, i) => {
    const versao = i + 1;
    if (versao <= atual) return;
    transacao(() => {
      db.exec(sql);
      db.prepare("INSERT INTO _migracoes (versao, aplicada_em) VALUES (?, ?)").run(versao, Date.now());
    });
    console.log(`[db] migração ${versao} aplicada`);
  });
}

function semear() {
  const qtdUnidades = db.prepare("SELECT COUNT(*) AS n FROM unidades").get().n;
  if (qtdUnidades === 0) {
    const ins = db.prepare("INSERT INTO unidades (id, nome, sigla, cidade, ordem) VALUES (?, ?, ?, ?, ?)");
    [
      ["cra-centro", "CRA Centro", "CEN", "Anápolis - GO"],
      ["cra-jundiai", "CRA Jundiaí", "JUN", "Anápolis - GO"],
      ["poli-jaiara", "Poli Saúde Jaiara", "JAI", "Anápolis - GO"],
      ["goiania", "Goiânia", "GYN", "Goiânia - GO"]
    ].forEach((u, i) => ins.run(...u, i));
    console.log("[db] unidades iniciais criadas");
  }

  const qtdUsuarios = db.prepare("SELECT COUNT(*) AS n FROM usuarios").get().n;
  if (qtdUsuarios === 0) {
    const senha = config.adminSenhaInicial || gerarSenhaTemporaria();
    const agora = Date.now();
    db.prepare(
      `INSERT INTO usuarios (usuario, nome, senha_hash, perfil, trocar_senha, criado_em, atualizado_em)
       VALUES (?, 'Administrador', ?, 'admin', 1, ?, ?)`
    ).run(config.adminUsuario, hashSenha(senha), agora, agora);
    console.log("==============================================================");
    console.log(" PRIMEIRO ACESSO — usuário administrador criado");
    console.log(`   usuário: ${config.adminUsuario}`);
    if (!config.adminSenhaInicial) console.log(`   senha temporária: ${senha}`);
    else console.log("   senha: a definida em ADMIN_SENHA_INICIAL");
    console.log(" No primeiro login será exigido trocar a senha e cadastrar o 2FA.");
    console.log("==============================================================");
  }
}

export function transacao(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function iniciarBanco() {
  migrar();
  semear();
}
