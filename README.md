# Portal Smart

Portal interno da **Smart Tecnologia** que junta num lugar só, separados por unidade, os sistemas, servidores, fornecedores, projetos e chamados do GLPI. A ideia é parar de depender de favoritos do navegador.

**Versão 0.2.0**: login com 2FA (Google Authenticator), cadastros por unidade, kanban de projetos, integração de leitura com o GLPI, administração de usuários e auditoria.

## O que tem

| Módulo | O que faz |
|---|---|
| **Login + 2FA** | Usuário/senha + código do Google Authenticator (TOTP). Troca de senha e cadastro do 2FA obrigatórios no 1º acesso. 8 códigos de recuperação de uso único. |
| **Unidades** | CRA Centro, CRA Jundiaí, Poli Saúde Jaiara e Goiânia. Escolha obrigatória no 1º acesso; troca pelo canto superior direito. Cada usuário só vê as unidades liberadas pra ele. |
| **Início (links)** | Sistemas da unidade agrupados por categoria, com busca. O admin pode marcar um link como "todas as unidades". |
| **Chamados** | Chamados em aberto no GLPI, filtrados pela entidade da unidade, com atalho pra abrir chamado. |
| **Servidores** | Mapa de equipamentos com IP e atalhos: SSH (copia o comando), RDP (baixa o `.rdp`) e acesso web. **Sem senhas.** |
| **Fornecedores** | Contatos de suporte com telefone, WhatsApp, e-mail, site, contrato e SLA. |
| **Projetos** | Projetos por unidade com quadro kanban (arrastar e soltar), prioridade, prazo e progresso. |
| **Administração** | Usuários (perfis, unidades, reset de senha e de 2FA, desbloqueio), unidades (inclusive o ID da entidade no GLPI) e auditoria. |

### Perfis

| Perfil | Pode |
|---|---|
| `admin` | Tudo, em todas as unidades. Gerencia usuários, unidades e auditoria. |
| `tecnico` | Consulta e cadastra/edita nas unidades liberadas pra ele. |
| `leitura` | Só consulta, nas unidades liberadas pra ele. |

## Instalação (Docker Compose)

Pré-requisitos: Docker + Docker Compose num servidor Linux da rede interna.

```bash
git clone https://github.com/Spongach/Portal-Smart.git
cd Portal-Smart
cp .env.example .env
nano .env                              # ajuste APP_SECRET (openssl rand -base64 48) e, se quiser, o GLPI
docker compose up -d --build
docker compose logs portal | grep -A4 "PRIMEIRO ACESSO"   # mostra a senha temporária do admin
```

Acesse `http://IP-DO-SERVIDOR:8080` e entre com `admin` e a senha temporária. O portal vai pedir:

1. Uma senha nova (mínimo 10 caracteres, com letras e números).
2. A leitura do QR code no **Google Authenticator**.
3. A confirmação de que os **códigos de recuperação** foram guardados.
4. A escolha da unidade.

Consumo: **1 container** (Node.js + SQLite embutido), limitado a 256 MB de RAM e 0,5 CPU. Não depende de banco externo.

Operação do dia a dia (backup, HTTPS, atualização, GLPI, recuperação de acesso): ver [`docs/operacao.md`](docs/operacao.md).
Arquitetura, segurança e LGPD: ver [`docs/arquitetura.md`](docs/arquitetura.md).

## Desenvolvimento

```bash
cd app
npm install
npm run dev        # http://localhost:3000 (dados em app/data/)
npm test           # testes de segurança + teste de ponta a ponta da API
```

Requer Node.js 22.13 ou superior (usa o SQLite nativo do Node).

## Estrutura

```
Portal-Smart/
├── docker-compose.yml
├── .env.example                 # todas as configurações comentadas
├── docs/
│   ├── arquitetura.md           # arquitetura, segurança, LGPD, roadmap
│   └── operacao.md              # instalação, backup, HTTPS, GLPI, recuperação
└── app/
    ├── Dockerfile
    ├── package.json
    ├── src/
    │   ├── server.js            # Fastify: cabeçalhos de segurança, CSRF, rotas, estáticos
    │   ├── config.js            # variáveis de ambiente
    │   ├── db.js                # SQLite + migrações + carga inicial
    │   ├── seguranca.js         # scrypt, TOTP (RFC 6238), AES-256-GCM, códigos de recuperação
    │   ├── sessao.js            # sessões no servidor, guardas de perfil/unidade, limite por IP
    │   ├── auditoria.js         # trilha de auditoria + expurgo por prazo
    │   ├── validacao.js         # validação de entrada
    │   ├── backup.js            # backup consistente do banco
    │   └── rotas/
    │       ├── auth.js          # login em etapas + 2FA
    │       ├── conta.js         # /api/me, unidade ativa, troca de senha
    │       ├── conteudo.js      # links, servidores, fornecedores
    │       ├── projetos.js      # projetos + kanban
    │       ├── chamados.js      # integração GLPI
    │       └── admin.js         # usuários, unidades, auditoria
    ├── public/                  # frontend (HTML/CSS/JS puro, sem build)
    │   ├── index.html           # login, 2FA, troca de senha, códigos
    │   ├── unidade.html         # seleção de unidade
    │   ├── portal.html          # área interna
    │   └── assets/{css,img,js,js/views}
    └── test/
```

## Logo

`app/public/assets/img/logo-smart.svg` é provisória. Troque pela logo oficial (versão **branca**, SVG ou PNG transparente) mantendo o mesmo nome de arquivo.
