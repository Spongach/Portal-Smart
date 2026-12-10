# Arquitetura, segurança e LGPD

## Princípios

- **Centralizar o que já existe.** O portal é a porta de entrada. O GLPI continua sendo a base de chamados e ativos, e o portal só lê e aponta pra ele.
- **Leve.** Um container, sem banco externo, com limite de recursos.
- **Nada fixo no código.** Links, servidores, fornecedores e projetos são cadastrados pela interface, separados por unidade.
- **Segurança e LGPD desde a primeira versão.**

## Visão geral

```
Navegador ──HTTPS──▶ [proxy reverso (opcional)] ──▶ container portal-smart
                                                     ├─ Fastify (API /api/*)
                                                     ├─ arquivos estáticos (public/)
                                                     └─ SQLite em /data (volume)
                                                            │
                                             (leitura) ─────┴──▶ GLPI API REST
```

- **Backend:** Node.js 22 + Fastify. São 4 dependências diretas: fastify, @fastify/static, @fastify/cookie e qrcode.
- **Banco:** SQLite nativo do Node (`node:sqlite`) em modo WAL, com migrações versionadas em `db.js`.
- **Frontend:** HTML/CSS/JS puro, sem etapa de build e sem bibliotecas externas.
- **Isolamento por unidade:** toda rota de conteúdo é `/api/u/:unidade/...`, e o servidor confere em cada requisição se o usuário tem acesso àquela unidade.

## Autenticação

1. **Usuário e senha.** A senha é guardada com hash **scrypt** (N=2¹⁵, sal aleatório) e comparada em tempo constante. Quando o usuário não existe, o servidor gasta o mesmo tempo de verificação, pra não dar pra descobrir logins válidos pelo tempo de resposta.
2. **2FA obrigatório (TOTP, RFC 6238).** É compatível com Google Authenticator, Microsoft Authenticator e outros. O segredo de cada usuário fica **criptografado com AES-256-GCM** no banco, com chave derivada de `APP_SECRET`. Aceita ±30 s de diferença de relógio e **bloqueia a reutilização** do mesmo código.
3. **Códigos de recuperação:** 8 por usuário, guardados só como hash e válidos uma única vez.
4. **Sessão:**
   - Token aleatório de 256 bits num cookie `HttpOnly`, `SameSite=Strict` e `Secure` (quando em HTTPS). No banco fica só o hash SHA-256 do token.
   - Depois da senha, a sessão é "parcial" e vale 10 min. Só depois do 2FA ela vira "completa", e o token é **trocado** nessa hora (evita fixação de sessão).
   - Expira em 8 h, ou em 60 min sem uso. Os dois valores são configuráveis.
   - Trocar a senha derruba as outras sessões do usuário. Resetar senha ou 2FA, ou desativar o usuário, derruba todas.
5. **Força bruta:**
   - Depois de 5 senhas erradas, a conta fica bloqueada por 15 min.
   - Depois de 5 códigos 2FA errados, a sessão parcial é encerrada.
   - O número de tentativas por IP é limitado. O limite é alto de propósito, porque atrás de NAT a unidade inteira sai pelo mesmo IP.

### Por que não usar o Keycloak/AD agora?

A Smart atende várias unidades e clientes, e o objetivo futuro é vender o portal como produto. Com login próprio e 2FA, o portal não depende do AD de um cliente específico. A integração com OIDC (Keycloak) ou LDAP pode entrar depois como **opção** de login, mantendo o 2FA.

## Proteções da aplicação

| Ameaça | Proteção |
|---|---|
| XSS | Dado do banco sempre renderizado como texto (`textContent`). CSP `script-src 'self'`, sem script inline. URLs só `http`/`https` (bloqueia `javascript:`) |
| CSRF | Cookie `SameSite=Strict`. Toda requisição que altera dado exige o cabeçalho `X-Portal: 1` e tem a `Origin` conferida |
| Clickjacking | `X-Frame-Options: DENY` + `frame-ancestors 'none'` |
| Injeção SQL | 100% consultas parametrizadas |
| Escalada de privilégio | Perfil e unidade checados **no servidor** em toda rota. Não é possível remover o último admin |
| Vazamento por erro | Erros 500 retornam mensagem genérica. Logs ocultam cookies |
| Container | Usuário sem root, sistema de arquivos somente leitura (exceto `/data`), `cap_drop: ALL`, `no-new-privileges` |
| Senhas de equipamentos | **O portal não guarda.** Use um cofre (Vaultwarden/Passbolt). O portal guarda só IP e forma de acesso |
| Upload de arquivos | Só PDF, XML, PNG/JPG, DOCX/XLSX/ODT/ODS, até 20 MB, com o **conteúdo conferido** (não só a extensão). Arquivo salvo com nome aleatório fora da pasta pública, `chmod 600`, SHA-256 registrado. Download só por quem tem acesso ao registro, sempre auditado |
| Monitoramento | Checagens saem do servidor do portal para a rede interna. Só técnicos/admins configuram alvos; o teste HTTP não guarda nem mostra o conteúdo da resposta. ICMP sem root (sem capabilities extras no container) |
| SNMP | Somente leitura (GET/WALK) da Printer-MIB; comunidade guardada no cadastro da impressora. Recomenda-se comunidade diferente de `public` e ACL na impressora limitando ao IP do portal |
| Documentos | Classificação **interno / restrito / confidencial** filtrada no servidor. Leitura de restrito/confidencial fica na auditoria. Documento vigente só muda com motivo, e a versão anterior vai para o histórico |

## Auditoria

Ficam registrados login (sucesso, falha e bloqueio), logout, ativação e falhas do 2FA, uso de código de recuperação, troca de senha, troca de unidade, criação, edição e exclusão de qualquer cadastro, e todas as ações administrativas. Cada registro guarda **quem, quando, IP, ação, unidade e alvo**. Senhas e códigos nunca entram no log.

## LGPD

| Item | Como está |
|---|---|
| **Dados pessoais tratados** | Colaboradores: login, nome, e-mail, IP e horários de acesso. Fornecedores: nome, telefone, WhatsApp e e-mail de contato |
| **Dados de pacientes** | **Nenhum.** RIS, PACS e outros sistemas clínicos aparecem só como link. Atenção: notas fiscais, laudos e documentos anexados **não devem** conter dados de pacientes. Se um laudo de equipamento citar paciente, anonimize antes de anexar |
| **Inventário de PCs (GLPI)** | Inclui o login do usuário logado e a lista de softwares — dado pessoal de colaborador, base legal: legítimo interesse (gestão e segurança de TI). Visível só para usuários do portal com acesso à unidade |
| **Monitoramento e impressoras** | Não tratam dados pessoais |
| **Notas fiscais e contratos** | Contêm dados de pessoas jurídicas e, às vezes, de representantes (nome, CPF em NF de autônomo). Base legal: execução de contrato e obrigação legal/fiscal (art. 7º, II e V). Retenção sugerida: 5 anos (prazo fiscal) |
| **Base legal** | Execução de contrato e legítimo interesse (operação e segurança de TI), art. 7º, V e IX |
| **Finalidade** | Controle de acesso, rastreabilidade e organização do suporte de TI |
| **Minimização** | Só o necessário. Sem foto, documento ou dado sensível |
| **Retenção** | Auditoria por 180 dias (Marco Civil, art. 15), com expurgo automático diário. Sessões expiradas são apagadas a cada 15 min |
| **Segurança (art. 46)** | 2FA obrigatório, criptografia dos segredos, controle de acesso por perfil e unidade, auditoria |
| **Direitos do titular** | O admin consegue localizar, corrigir e desativar o cadastro de um colaborador |
| **Repositório** | IPs, nomes de servidores e contatos **nunca** entram no código, só no banco |

> Recomendação: deixar o repositório GitHub **privado**. O código não tem dados sensíveis, mas a arquitetura da infraestrutura também é informação a proteger.

## Roadmap

- [x] **0.1:** telas de login, seleção de unidade e portal
- [x] **0.2:** backend, login com 2FA, links, servidores, fornecedores, projetos/kanban, GLPI (leitura), administração, auditoria
- [x] **0.3:** painel com alertas, equipamentos (+ importação GLPI), contratos, serviços realizados com NF, documentação controlada, racks
- [x] **0.4:** monitoramento, SNMP das impressoras, ficha do PC (GLPI), indicadores de chamados, gasto por fornecedor, parque, conformidade LGPD/Padi, normas e leis
- [ ] **0.5 (a definir juntos):**
  - [ ] Racks: portas, patch e cabeamento
  - [ ] Planta da clínica e da sala de servidores
  - [ ] Chat interno
  - [ ] Abrir chamado no GLPI direto do portal
  - [ ] Exportar cadastros para CSV/Excel
- [ ] **0.6:**
  - [ ] Login opcional via OIDC (Keycloak) ou LDAP (AD/UCS), mantendo o 2FA
  - [ ] Status online/offline dos equipamentos (ping/HTTP)
- [ ] **0.7:**
  - [ ] Notificações (e-mail/Telegram quando algo cair ou vencer) de prazos de projetos
  - [ ] Comentários nas tarefas
  - [ ] Anexos
- [ ] **1.0 produto:**
  - [ ] Multiempresa (cada cliente com suas unidades)
  - [ ] Marca personalizável por cliente
