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
