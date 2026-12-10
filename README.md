# Portal Smart

Portal interno da **Smart Tecnologia** que junta num lugar só, separados por unidade, os sistemas, servidores, fornecedores, projetos e chamados do GLPI. A ideia é parar de depender de favoritos do navegador.

**Versão 0.4.0**: monitoramento de disponibilidade (ping/TCP/HTTP), toner e contador das impressoras (SNMP), ficha completa dos PCs vinda do GLPI, indicadores de chamados, conformidade LGPD/Padi e biblioteca de normas — além de login com 2FA (Google Authenticator), painel com alertas, equipamentos (com importação do inventário do GLPI), fornecedores com contratos e serviços realizados (notas fiscais anexadas), documentação controlada (Padi/LGPD), racks, kanban de projetos, administração e auditoria.

## O que tem

| Módulo | O que faz |
|---|---|
| **Login + 2FA** | Usuário/senha + código do Google Authenticator (TOTP). Troca de senha e cadastro do 2FA obrigatórios no 1º acesso. 8 códigos de recuperação de uso único. |
| **Unidades** | CRA Centro, CRA Jundiaí, Poli Saúde Jaiara e Goiânia. Escolha obrigatória no 1º acesso; troca pelo canto superior direito. Cada usuário só vê as unidades liberadas pra ele. |
| **Início** | Painel da unidade (chamados, **disponibilidade**, equipamentos, gastos, a pagar, projetos, **% de conformidade**), lista de **alertas** (inclui o que está fora do ar e toner baixo), **chamados por categoria e tempo médio**, **gasto por fornecedor no ano**, **parque de PCs** (idade e sistema operacional) (contrato vencendo, preventiva/calibração/controle de qualidade, troca de baterias, garantia, revisão de documento, pagamento, tarefa atrasada), gráfico de gastos e os links dos sistemas. |
| **Chamados** | Chamados em aberto no GLPI, filtrados pela entidade da unidade, com atalho pra abrir chamado. |
| **Equipamentos** | Abas **Computadores, Equipamentos médicos, Nobreaks e Impressoras**, cada uma com campos próprios (ANVISA, classe de risco, preventiva, calibração, autonomia, baterias, toner…). Importação do inventário do **GLPI Agent** sem sobrescrever o que foi cadastrado no portal. Cada equipamento tem **ficha própria**: no PC, hardware, discos, rede, compra/garantia e softwares vindos do GLPI; na impressora, **toner e contador lidos por SNMP** e páginas por mês. Anexos e histórico de serviços. |
| **Servidores** | Mapa de equipamentos com IP e atalhos SSH/RDP/web (**sem senhas**) e **monitoramento a cada minuto** por ping, porta TCP ou HTTP: online/fora do ar, latência, disponibilidade 24h e histórico de quedas. Links do Início também podem ser monitorados. |
| **Racks** | Cadastro dos racks e montagem visual por posição (U), sem sobreposição, com vínculo aos servidores. |
| **Fornecedores** | Abas **Fornecedores** (representante, suporte, site do suporte, vigência do contrato, SLA), **Contratos** (vigência, valor, aviso prévio, renovação, PDF anexado) e **Serviços realizados** (manutenção e financeiro, com NF em PDF/XML anexada, filtro por mês e totais). |
| **Documentação** | Documentos controlados (políticas, POPs, SLAs internos, requisitos da Norma Padi/CBR, LGPD): código, versão, status, aprovação, próxima revisão, **histórico de versões com motivo**, classificação de acesso e anexos. Modelos prontos. Aba **Conformidade** (requisitos LGPD e Padi × documentos vigentes + evidências automáticas) e aba **Normas e leis** (LGPD e Norma Padi com link oficial e PDF anexado). |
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
    │   ├── glpi.js              # cliente da API REST do GLPI
    │   ├── permissoes.js        # classificação da informação
    │   ├── monitor.js           # checagens ping/TCP/HTTP em segundo plano
    │   ├── impressoras.js       # leitura SNMP (Printer-MIB)
    │   ├── glpi-detalhe.js      # ficha completa do PC no GLPI
    │   ├── conformidade-base.js # requisitos e normas iniciais
    │   └── rotas/
    │       ├── auth.js          # login em etapas + 2FA
    │       ├── conta.js         # /api/me, unidade ativa, troca de senha
    │       ├── conteudo.js      # links, servidores, fornecedores
    │       ├── projetos.js      # projetos + kanban
    │       ├── chamados.js      # chamados do GLPI
    │       ├── equipamentos.js  # equipamentos + importação do GLPI
    │       ├── documentos.js    # documentação controlada + histórico
    │       ├── racks.js         # racks e montagem por U
    │       ├── anexos.js        # upload/download seguro de arquivos
    │       ├── painel.js        # números e alertas do Início
    │       ├── monitoramento.js # disponibilidade dos servidores/links
    │       └── conformidade.js  # requisitos LGPD/Padi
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
