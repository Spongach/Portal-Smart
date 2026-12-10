// Backup consistente do banco (funciona com o portal rodando).
// Uso: docker compose exec portal npm run backup
// Gera DATA_DIR/backups/portal-AAAA-MM-DD_HHMM.db e mantém os últimos BACKUP_MANTER (padrão 14).
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

const destinoDir = path.join(config.dataDir, "backups");
fs.mkdirSync(destinoDir, { recursive: true, mode: 0o700 });

const d = new Date();
const p2 = (n) => String(n).padStart(2, "0");
const nome = `portal-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.db`;
const destino = path.join(destinoDir, nome);

const db = new DatabaseSync(config.bancoArquivo, { readOnly: true });
db.prepare("VACUUM INTO ?").run(destino);
db.close();
fs.chmodSync(destino, 0o600);
console.log(`[backup] criado ${destino}`);

const manter = parseInt(process.env.BACKUP_MANTER, 10) || 14;
const antigos = fs.readdirSync(destinoDir).filter((f) => /^portal-.*\.db$/.test(f)).sort().reverse().slice(manter);
antigos.forEach((f) => { fs.unlinkSync(path.join(destinoDir, f)); console.log(`[backup] removido ${f}`); });
console.log("[backup] lembre de copiar também o arquivo segredo.key (se APP_SECRET não estiver no .env).");
