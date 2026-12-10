// Regras de visibilidade compartilhadas.

// Classificação da informação dos documentos (LGPD / segurança da informação):
//   interno      → todos os perfis
//   restrito     → técnico e admin
//   confidencial → somente admin
const NIVEL_CLASSIFICACAO = { interno: 0, restrito: 1, confidencial: 2 };
const NIVEL_PERFIL = { leitura: 0, tecnico: 1, admin: 2 };

export const nivelDoUsuario = (u) => NIVEL_PERFIL[u.perfil] ?? 0;
export const podeVerClassificacao = (u, classificacao) => (NIVEL_CLASSIFICACAO[classificacao] ?? 2) <= nivelDoUsuario(u);
export const classificacoesVisiveis = (u) => Object.keys(NIVEL_CLASSIFICACAO).filter((c) => podeVerClassificacao(u, c));
