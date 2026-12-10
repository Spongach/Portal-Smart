# Portal Smart

Portal interno da **Smart Tecnologia** que reúne num lugar só os sistemas, links, contatos de fornecedores, chamados e projetos de cada unidade, pra ninguém depender de favoritos do navegador.

> **Status:** fase 1, protótipo de interface (login → seleção de unidade → portal).
> O login ainda é **simulado** no navegador e não tem segurança real. Não exponha o portal fora da rede interna antes da fase 2.

## Unidades

| ID | Unidade | Cidade |
|---|---|---|
| `cra-centro` | CRA Centro | Anápolis - GO |
| `cra-jundiai` | CRA Jundiaí | Anápolis - GO |
| `poli-jaiara` | Poli Saúde Jaiara | Anápolis - GO |
| `goiania` | Goiânia | Goiânia - GO |

Cada unidade funciona como um ambiente separado, com links, servidores, fornecedores e projetos próprios. A lista fica em `frontend/public/assets/js/config.js`.

## Fluxo de telas

1. **Login** (`index.html`): usuário e senha.
2. **Seleção de unidade** (`unidade.html`): obrigatória no primeiro acesso. A escolha fica salva por usuário.
3. **Portal** (`portal.html`): conteúdo da unidade, com o seletor no canto superior direito pra trocar entre as 4 unidades a qualquer momento.

## Como rodar

Pré-requisitos: Docker e Docker Compose.

```bash
git clone https://github.com/Spongach/Portal-Smart.git
cd Portal-Smart
cp .env.example .env        # opcional: muda a porta
docker compose up -d
```

Acesse `http://IP-DO-SERVIDOR:8080`.

Consumo: um container nginx sem root, limitado a 64 MB de RAM e 0,25 de CPU.

Pra testar sem Docker: `cd frontend/public && python3 -m http.server 8080`.

## Estrutura

```
Portal-Smart/
├── docker-compose.yml          # sobe o portal
├── .env.example                # variáveis (copiar para .env)
├── docs/
│   └── arquitetura.md          # roadmap, segurança e LGPD
└── frontend/
    ├── nginx.conf              # servidor web + cabeçalhos de segurança
    └── public/
        ├── index.html          # login
        ├── unidade.html        # seleção de unidade
        ├── portal.html         # área interna
        └── assets/
            ├── css/style.css   # identidade visual (tons de azul/preto)
            ├── img/logo-smart.svg   # logo provisória → trocar pela oficial
            └── js/
                ├── config.js   # unidades e parâmetros
                ├── core.js     # sessão, unidade ativa, utilitários
                ├── login.js
                ├── unidade.js
                └── portal.js
```

## Logo

`assets/img/logo-smart.svg` é provisória. Troque pela logo oficial (versão **branca**, SVG ou PNG transparente) mantendo o mesmo nome de arquivo.

## Roadmap

Ver [`docs/arquitetura.md`](docs/arquitetura.md).
