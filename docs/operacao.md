# Operação do Portal Smart

## Primeiro acesso

```bash
cp .env.example .env
openssl rand -base64 48          # cole o resultado em APP_SECRET no .env
docker compose up -d --build
docker compose logs portal | grep -A4 "PRIMEIRO ACESSO"
```

Entre com `admin` e a senha temporária. Em seguida:

1. Troque a senha.
2. Cadastre o Google Authenticator.
3. Guarde os códigos de recuperação.
4. Em **Administração → Unidades**, preencha o ID da entidade no GLPI de cada unidade (se for usar a integração).
5. Em **Administração → Usuários**, crie os usuários da equipe. A senha temporária aparece **uma única vez**: passe pessoalmente ou por ligação, nunca por e-mail ou grupo.

## HTTPS (obrigatório antes de liberar pra equipe)

O portal escuta em HTTP na porta 8080. Coloque um proxy reverso com certificado na frente: Nginx Proxy Manager, Traefik, Caddy ou o Nginx do próprio servidor. Depois:

```env
CONFIAR_PROXY=true
```

Com isso o portal passa a enxergar o IP real do usuário (para auditoria e bloqueios) e ativa o cookie `Secure` e o HSTS.

Exemplo mínimo com Nginx:

```nginx
server {
    listen 443 ssl;
    server_name portal.smart.local;
    ssl_certificate     /etc/ssl/portal.crt;
    ssl_certificate_key /etc/ssl/portal.key;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

Nesse caso, publique a porta só para o localhost: `"127.0.0.1:8080:3000"` no `docker-compose.yml`.

## Backup

Tudo que importa fica no volume `portal-dados`: o banco `portal.db`, a pasta `anexos/` (contratos, notas fiscais, documentos), o `segredo.key` (se `APP_SECRET` não estiver no `.env`) e a pasta `backups/`.

> O `node src/backup.js` copia **só o banco**. Os anexos precisam ir junto: copie a pasta `anexos/` inteira (ex.: `docker cp portal-smart:/data/anexos ./anexos-portal`) ou faça o backup do volume todo.

```bash
# backup consistente com o portal rodando (mantém os últimos 14)
docker compose exec portal node src/backup.js

# copiar os backups pra fora do container
docker cp portal-smart:/data/backups ./backups-portal
```

Agende no cron do servidor, por exemplo todo dia às 2h:

```cron
0 2 * * * cd /opt/Portal-Smart && docker compose exec -T portal node src/backup.js >> /var/log/portal-backup.log 2>&1
```

> Guarde o `.env` (com o `APP_SECRET`) junto com os backups, mas em local protegido. **Sem o `APP_SECRET`, o banco restaurado funciona, mas todo mundo vai ter que recadastrar o 2FA.**

### Restaurar

```bash
docker compose down
docker run --rm -v portal-smart_portal-dados:/data -v "$PWD/backups-portal":/b alpine \
  sh -c "cp /b/portal-AAAA-MM-DD_HHMM.db /data/portal.db && rm -f /data/portal.db-wal /data/portal.db-shm && chown 1000:1000 /data/portal.db"
docker compose up -d
```

## Atualizar a versão

```bash
git pull
docker compose up -d --build
```

As migrações de banco rodam sozinhas na inicialização. Faça um backup antes.

## Integração com o GLPI

1. No GLPI, vá em **Configurar → Geral → API**:
   - Ative a **API REST**.
   - Crie um **cliente da API** restrito ao IP do servidor do portal e copie o **App-Token**.
2. Crie um usuário de serviço (ex.: `svc-portal`) com um perfil **somente leitura de chamados** nas entidades das unidades.
3. No cadastro desse usuário, gere o **Token de API** (aba "Chaves de acesso remoto"), que é o `user_token`.
4. Preencha no `.env`:
   ```env
   GLPI_URL=https://glpi.suaempresa.local
   GLPI_APP_TOKEN=...
   GLPI_USER_TOKEN=...
   ```
5. Rode `docker compose up -d` para aplicar.
6. Em **Administração → Unidades**, coloque o **ID da entidade** de cada unidade. O ID aparece na URL do GLPI ao abrir a entidade.

O portal busca os chamados não solucionados e guarda o resultado em cache por 60 s para não sobrecarregar o GLPI.

### Importar equipamentos do inventário (GLPI Agent)

O mesmo usuário de serviço precisa de **leitura em Computadores e Impressoras** (e no tipo usado para nobreaks/equipamentos médicos, se houver). Em **Equipamentos**, cada aba tem o botão **Importar do GLPI**:

- Itens novos são criados com a origem "GLPI".
- Nos itens que já existem, o GLPI atualiza **só nome, série, fabricante e modelo**. Patrimônio, setor e IP são preenchidos apenas se estiverem vazios no portal.
- Status, responsável, datas de manutenção, observações e anexos são **do portal** e nunca são sobrescritos.
- Nada é apagado: se algo sumir do GLPI, continua no portal até alguém excluir.

Nobreaks e equipamentos médicos normalmente não são inventariados pelo agente. Se vocês cadastram esses itens no GLPI (como Dispositivo ou ativo personalizado do GLPI 11), informe o tipo em `GLPI_ITEMTYPE_NOBREAK` / `GLPI_ITEMTYPE_MEDICO`.

## Monitoramento de disponibilidade

Em **Servidores**, edite o equipamento e marque **Monitorar**. Escolha como checar:

| Tipo | Quando usar | Observação |
|---|---|---|
| **Ping** | Qualquer equipamento com IP | Exige ICMP liberado no firewall do equipamento. A imagem já traz o `ping` e o Docker permite ICMP sem root. Se aparecer "sem permissão para ping", use a checagem por porta |
| **Porta TCP** | Servidores (22 SSH, 3389 RDP, 445 SMB, 5432 banco…) | Mais fiel: confirma que o **serviço** está de pé, não só a placa de rede |
| **HTTP(S)** | Sistemas web (GLPI, RIS, PACS web) | Online se responder com código < 500. Certificado autoassinado é aceito (só testa disponibilidade) |

- "Fora do ar" só depois de **2 falhas seguidas** (evita alarme por um pacote perdido).
- Histórico de checagens: 7 dias (para o % de 24h). Eventos de queda/retorno: 90 dias.
- O servidor do portal precisa alcançar os IPs monitorados (mesma rede ou rota/VPN).

## Toner e contador das impressoras (SNMP)

1. Na impressora, ative o **SNMP v1/v2c** (menu de rede ou página web). A comunidade padrão é `public`.
2. Libere **UDP 161** do servidor do portal até as impressoras.
3. Em **Equipamentos → Impressoras**, confira o **IP** e a conexão "Rede". Se a comunidade não for `public`, informe no cadastro.
4. A leitura roda a cada 30 min. Na ficha da impressora há o botão **Ler agora**.

Toner abaixo de 15% aparece em **Atenção** no Início. Os contadores ficam guardados por 13 meses (páginas por mês).

## Ficha completa dos PCs (GLPI)

Ao abrir um computador importado do GLPI, o portal busca processador, memória, discos (com espaço livre), rede, placa de vídeo, sistema operacional, dados de compra/garantia e softwares instalados. A leitura fica guardada; o botão **Atualizar do GLPI** busca de novo. Campos vazios do portal (processador, memória, armazenamento, SO, data de compra e garantia) são preenchidos automaticamente — o que já foi digitado não é sobrescrito.

O usuário de serviço do GLPI precisa de leitura em **Computadores**, incluindo componentes, volumes, portas de rede, informações financeiras e softwares.

## Conformidade LGPD e Padi

Em **Documentação → Conformidade**:

- Cada requisito fica **Atendido** quando há pelo menos um documento **vigente** e com **revisão em dia** vinculado a ele.
- A lista da LGPD vem pronta com os artigos. A lista da **Padi é uma sugestão de itens de TI**: um administrador deve ajustar códigos e títulos ao texto da Norma Padi vigente.
- "Evidências automáticas" saem dos cadastros: preventiva/calibração/controle de qualidade em dia, contratos com documento anexado, serviços com NF, documentos com revisão em dia e auditoria ativa.

Em **Normas e leis**, anexe o PDF oficial da LGPD (site do Planalto) e o PDF da Norma Padi fornecido pelo CBR.

## Recuperação de acesso

| Situação | O que fazer |
|---|---|
| Usuário perdeu/trocou o celular | Ele entra com um **código de recuperação**. Ou o admin usa **Redefinir 2FA**, e o usuário recadastra no próximo login |
| Usuário esqueceu a senha | Admin → **Redefinir senha** gera uma senha temporária |
| Conta bloqueada por tentativas | Espera 15 min, ou o admin clica em **Desbloquear** |
| O único admin perdeu o 2FA e os códigos | Ver abaixo |

Para reabilitar o 2FA do admin pelo servidor (é preciso ter acesso SSH):

```bash
docker compose exec portal node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('/data/portal.db');
db.prepare(\"UPDATE usuarios SET totp_ativo=0, totp_segredo_cif=NULL, falhas_login=0, bloqueado_ate=NULL WHERE usuario='admin'\").run();
db.prepare(\"DELETE FROM sessoes WHERE usuario_id=(SELECT id FROM usuarios WHERE usuario='admin')\").run();
console.log('2FA do admin redefinido');"
```

## Logs

```bash
docker compose logs -f portal
```

A auditoria de quem fez o quê fica na tela **Administração → Auditoria**.
