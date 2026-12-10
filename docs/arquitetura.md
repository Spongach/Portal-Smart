# Arquitetura, roadmap e segurança

## Princípios

- **Centralizar o que já existe.** O portal é porta de entrada; o GLPI continua sendo a base de chamados, ativos e fornecedores.
- **Leve.** Tudo em Docker Compose, com poucos containers e limites de recurso.
- **Sem dados fixos no código.** Links, servidores e contatos são cadastrados pela interface, separados por unidade.
- **Segurança e LGPD desde o início**, não como remendo no fim.

## Roadmap

### Fase 1: interface (atual)
- [x] Tela de login (simulada)
- [x] Seleção de unidade obrigatória no primeiro acesso
- [x] Portal com troca de unidade no canto superior direito
- [x] Docker Compose com nginx sem root e cabeçalhos de segurança

### Fase 2: backend e login real
- [ ] API (Node.js + Fastify) com banco PostgreSQL ou SQLite
- [ ] Login via **Keycloak (OIDC)**, que já é o SSO do AD/UCS, sem guardar senha no portal
- [ ] Sessão validada no servidor (cookie `HttpOnly`, `Secure`, `SameSite=Strict`)
- [ ] Perfis: `admin` (cadastra), `tecnico` (usa), `leitura`
- [ ] Permissão por unidade (o usuário só vê as unidades liberadas pra ele)
- [ ] **Cadastro de links** por unidade (nome, URL, categoria, ícone, observação)

### Fase 3: módulos
- [ ] Chamados: leitura e abertura via API REST do GLPI
- [ ] Servidores: mapa de IPs com atalhos SSH / RDP / web
- [ ] Fornecedores: contatos de suporte (sincronizar com Fornecedores/Contatos do GLPI)
- [ ] Projetos: kanban por unidade

### Fase 4: produto
- [ ] Multiempresa (cada cliente com suas unidades)
- [ ] Personalização de marca por cliente

## Segurança

| Item | Como será tratado |
|---|---|
| Autenticação | Keycloak/OIDC. O portal nunca recebe nem guarda senha |
| Autorização | Checada no **backend** a cada requisição, por perfil e unidade |
| Senhas de equipamentos | **Não ficam no portal.** Usar cofre próprio (Vaultwarden/Passbolt); o portal guarda só o link |
| Transporte | HTTPS obrigatório via proxy reverso, HSTS ativo |
| XSS | Conteúdo cadastrado renderizado sempre como texto (`textContent`), CSP restritiva |
| Container | nginx sem root, sistema de arquivos somente leitura, `cap_drop: ALL`, `no-new-privileges` |
| Segredos | Somente em `.env` (fora do Git) |
| Auditoria | Log de login, troca de unidade, cadastro/edição/exclusão (quem, quando, o quê, IP) |

## LGPD

- **Dados pessoais tratados:** usuário de rede, nome e IP de acesso (colaboradores), além de nome/telefone/e-mail de contatos de fornecedores.
- **Base legal:** execução de contrato e legítimo interesse (operação de TI).
- **Minimização:** o portal **não** armazena dados de pacientes nem dados de saúde. Os sistemas clínicos (RIS, PACS etc.) só aparecem como link.
- **Retenção:** logs de auditoria por 6 meses (Marco Civil, art. 15), com expurgo automático depois disso.
- **Acesso:** restrito à rede interna/VPN.
- **Repositório:** IPs, nomes de servidores e contatos **nunca** entram no código. Ficam no banco, cadastrados pela interface.
