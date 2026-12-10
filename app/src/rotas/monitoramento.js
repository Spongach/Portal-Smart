// Disponibilidade dos servidores e links monitorados.
import { db } from "../db.js";
import { idNumerico } from "../validacao.js";
import { ErroHttp, exigirUnidade, exigirEscrita, limitarPorIp } from "../sessao.js";
import { monitoresDaUnidade, checarMonitor } from "../monitor.js";

function monitorDaUnidade(req) {
  const m = db.prepare("SELECT * FROM monitores WHERE id = ? AND (unidade_id = ? OR unidade_id IS NULL)").get(idNumerico(req.params.id), req.unidadeId);
  if (!m) throw new ErroHttp(404, "Monitor não encontrado.");
  return m;
}

export default async function rotasMonitoramento(app) {
  const base = "/api/u/:unidade/monitoramento";

  app.get(base, { preHandler: exigirUnidade }, async (req) => {
    const itens = monitoresDaUnidade(req.unidadeId);
    const resumo = { total: itens.length, online: 0, offline: 0, erro: 0, pendente: 0 };
    itens.forEach((m) => { resumo[m.status] = (resumo[m.status] || 0) + 1; });
    return { resumo, itens };
  });

  app.get(`${base}/:id/eventos`, { preHandler: exigirUnidade }, async (req) => {
    const m = monitorDaUnidade(req);
    return db.prepare("SELECT quando, status, detalhe FROM monitor_eventos WHERE monitor_id = ? ORDER BY quando DESC LIMIT 50").all(m.id);
  });

  app.post(`${base}/:id/testar`, { preHandler: exigirUnidade }, async (req) => {
    exigirEscrita(req);
    limitarPorIp(req, "monitor-testar", 60, 60_000);
    const m = monitorDaUnidade(req);
    return checarMonitor(m.id);
  });
}
