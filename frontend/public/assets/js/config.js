/* ==========================================================
   Configuração das unidades
   Cada unidade tem um "id" único. Tudo que for cadastrado no
   portal (links, servidores, fornecedores...) será separado por
   esse id — por isso cada unidade é um ambiente próprio.
   Para adicionar uma unidade nova, basta incluir um item aqui.
   (Na fase 2 isso sai daqui e passa a vir do banco/API.)
   ========================================================== */
window.SMART_CONFIG = {
  empresa: "Smart Tecnologia",
  versao: "0.1.0",

  // Tempo de sessão em minutos (logout automático por inatividade)
  sessaoMinutos: 480,

  unidades: [
    { id: "cra-centro",   nome: "CRA Centro",         sigla: "CEN", cidade: "Anápolis - GO" },
    { id: "cra-jundiai",  nome: "CRA Jundiaí",        sigla: "JUN", cidade: "Anápolis - GO" },
    { id: "poli-jaiara",  nome: "Poli Saúde Jaiara",  sigla: "JAI", cidade: "Anápolis - GO" },
    { id: "goiania",      nome: "Goiânia",            sigla: "GYN", cidade: "Goiânia - GO" }
  ]
};
