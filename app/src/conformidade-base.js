// Carga inicial da conformidade: requisitos (LGPD e Padi) e as referências na aba "Normas e leis".
// Roda uma única vez (migração 3). Depois, os administradores editam tudo pela tela.

// LGPD — artigos da Lei 13.709/2018 que mais pesam para a TI de uma clínica.
const LGPD = [
  ["LGPD-01", "Registro das operações de tratamento de dados (inventário / ROPA)", "Art. 37", "Mapear quais dados pessoais cada sistema e setor trata, para quê, com qual base legal, por quanto tempo e com quem compartilha."],
  ["LGPD-02", "Encarregado (DPO) nomeado e com contato divulgado", "Art. 41", "Identidade e contato do encarregado publicados de forma clara."],
  ["LGPD-03", "Política de segurança da informação", "Arts. 46 e 50", "Medidas técnicas e administrativas para proteger os dados contra acessos não autorizados, perda e vazamento."],
  ["LGPD-04", "Controle de acesso a sistemas e dados (perfis, criação e bloqueio de usuários)", "Art. 46", "Acesso por necessidade, revisão periódica e desligamento imediato de quem sai."],
  ["LGPD-05", "Plano de resposta a incidentes e comunicação à ANPD e aos titulares", "Art. 48 · Res. CD/ANPD nº 15/2024", "Como detectar, conter, registrar e comunicar incidentes de segurança com risco ou dano relevante."],
  ["LGPD-06", "Relatório de Impacto à Proteção de Dados (RIPD)", "Art. 38", "Recomendado para tratamento de dados sensíveis de saúde em larga escala."],
  ["LGPD-07", "Política de backup, retenção e descarte seguro", "Arts. 15, 16 e 46", "Quanto tempo cada dado fica guardado, como é feita a cópia de segurança e como é eliminado."],
  ["LGPD-08", "Contratos com fornecedores (operadores) com cláusulas de proteção de dados", "Art. 39", "Fornecedores que acessam dados (PACS, RIS, suporte remoto) seguem as instruções e a segurança exigidas."],
  ["LGPD-09", "Termo de confidencialidade dos colaboradores e prestadores", "Arts. 46 e 47", "Compromisso formal de sigilo de quem acessa dados."],
  ["LGPD-10", "Treinamento e conscientização em proteção de dados", "Art. 50", "Capacitação periódica da equipe, com registro de presença."],
  ["LGPD-11", "Procedimento de atendimento aos direitos do titular", "Art. 18", "Como responder pedidos de acesso, correção e eliminação de dados."]
];

// Padi (CBR) — itens de TI sugeridos. Ajuste os códigos e títulos aos requisitos da Norma Padi vigente.
const PADI = [
  ["PADI-TI-01", "Controle de documentos e registros", "Norma Padi — gestão da qualidade", "Documentos com versão, aprovação, revisão periódica e histórico."],
  ["PADI-TI-02", "Segurança da informação e controle de acesso aos sistemas (RIS / PACS)", "Norma Padi — gestão da informação", ""],
  ["PADI-TI-03", "Backup, recuperação e guarda de imagens e laudos", "Norma Padi — gestão da informação", ""],
  ["PADI-TI-04", "Plano de contingência (queda de sistemas, energia, internet)", "Norma Padi — continuidade", ""],
  ["PADI-TI-05", "Inventário de equipamentos e manutenção preventiva / calibração", "Norma Padi — gestão de equipamentos", "Evidência automática: aba Equipamentos."],
  ["PADI-TI-06", "Qualificação e contratos de fornecedores críticos", "Norma Padi — gestão de fornecedores", "Evidência automática: aba Fornecedores → Contratos."],
  ["PADI-TI-07", "Registro e tratamento de incidentes e não conformidades de TI", "Norma Padi — gestão de riscos", ""],
  ["PADI-TI-08", "Rastreabilidade e auditoria de acessos", "Norma Padi — gestão da informação", "Evidência automática: auditoria do portal."]
];

const RESUMO_LGPD = `> Resumo de apoio para a equipe de TI. **Não substitui o texto oficial**: anexe aqui o PDF da lei ou use o link oficial.

# O que é dado pessoal sensível (art. 5º, II)

Dado referente à **saúde**, vida sexual, dado genético ou biométrico, origem racial ou étnica, convicção religiosa, opinião política, filiação sindical ou a organização religiosa, filosófica ou política. Em clínica de imagem, **exames e laudos são dados sensíveis**.

# Princípios (art. 6º)

Finalidade, adequação, necessidade, livre acesso, qualidade dos dados, transparência, **segurança**, **prevenção**, não discriminação e **responsabilização e prestação de contas**.

# Bases legais

- **Dados pessoais comuns (art. 7º):** consentimento, obrigação legal, execução de contrato, exercício regular de direitos, tutela da saúde, legítimo interesse, entre outras.
- **Dados sensíveis (art. 11):** consentimento específico ou, sem consentimento, hipóteses como obrigação legal e **tutela da saúde** por profissionais de saúde ou serviços de saúde.

# Término e eliminação (arts. 15 e 16)

Ao fim da finalidade, os dados devem ser eliminados, salvo conservação para obrigação legal, estudo ou uso exclusivo do controlador com dados anonimizados.

# Direitos do titular (art. 18)

Confirmação e acesso, correção, anonimização ou eliminação do desnecessário, portabilidade, informação sobre compartilhamento e revogação do consentimento.

# Obrigações que tocam a TI

| Artigo | Obrigação |
|---|---|
| Art. 37 | Manter registro das operações de tratamento |
| Art. 38 | Relatório de Impacto à Proteção de Dados quando solicitado pela ANPD |
| Art. 39 | Operador (fornecedor) trata dados segundo as instruções do controlador |
| Art. 41 | Indicar encarregado (DPO) e divulgar seu contato |
| Art. 46 | Adotar medidas de segurança técnicas e administrativas |
| Art. 47 | Todos que intervêm no tratamento garantem a segurança, mesmo após o término |
| Art. 48 | Comunicar à ANPD e ao titular incidente que possa causar risco ou dano relevante |
| Art. 50 | Boas práticas e programa de governança em privacidade |

# Comunicação de incidente

A Resolução CD/ANPD nº 15/2024 regulamenta a comunicação: em regra, **3 dias úteis** a partir do conhecimento de que o incidente afetou dados pessoais. Registre todo incidente, mesmo os não comunicados.

# Sanções (art. 52)

Advertência, multa simples de até **2% do faturamento**, limitada a **R$ 50 milhões por infração**, multa diária, publicização da infração, bloqueio e eliminação dos dados, suspensão do tratamento, entre outras.`;

const RESUMO_PADI = `> Guarde aqui a **versão vigente da Norma Padi** (anexe o PDF fornecido pelo CBR) e os materiais de apoio da acreditação.

# Sobre

O Programa de Acreditação em Diagnóstico por Imagem (Padi) é mantido pelo **Colégio Brasileiro de Radiologia e Diagnóstico por Imagem (CBR)**. A norma passa por revisão periódica; a **versão 6** entra em vigor em 2026.

# Como usar no portal

1. Anexe o PDF da norma vigente neste documento.
2. Em **Documentação → Conformidade**, ajuste a lista de requisitos de TI (códigos e títulos) aos itens da norma.
3. Vincule cada política, POP ou plano ao requisito que ele atende. O percentual de conformidade é calculado automaticamente.

# Evidências que o portal já gera

- Inventário de equipamentos com manutenção preventiva, calibração e controle de qualidade.
- Contratos de fornecedores com vigência e PDF anexado.
- Serviços realizados com nota fiscal.
- Trilha de auditoria de acessos e alterações.`;

export function semearConformidade(db) {
  const ins = db.prepare("INSERT OR IGNORE INTO requisitos (norma, codigo, titulo, referencia, descricao, ordem) VALUES (?, ?, ?, ?, ?, ?)");
  LGPD.forEach(([c, t, r, d], i) => ins.run("lgpd", c, t, r, d, i));
  PADI.forEach(([c, t, r, d], i) => ins.run("padi", c, t, r, d, i));

  const agora = Date.now();
  const doc = db.prepare(
    `INSERT INTO documentos (unidade_id, codigo, titulo, categoria, referencia, versao, status, classificacao, conteudo, url_referencia, criado_em, atualizado_em)
     VALUES (NULL, ?, ?, 'norma', ?, ?, 'vigente', 'interno', ?, ?, ?, ?)`
  );
  if (!db.prepare("SELECT 1 FROM documentos WHERE codigo = 'LEI-13709'").get()) {
    doc.run("LEI-13709", "LGPD — Lei Geral de Proteção de Dados (Lei nº 13.709/2018)", "Texto oficial: Planalto", "2018",
      RESUMO_LGPD, "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm", agora, agora);
  }
  if (!db.prepare("SELECT 1 FROM documentos WHERE codigo = 'NORMA-PADI'").get()) {
    doc.run("NORMA-PADI", "Norma Padi — Programa de Acreditação em Diagnóstico por Imagem (CBR)", "CBR / Padi", "v6",
      RESUMO_PADI, "https://padi.org.br/normas-e-diretrizes/", agora, agora);
  }
}
