import type { PluginSkill } from '@/core/skills/types';

/**
 * How to write a post (ADR 0030, 0031, 0032): short for simple news, long and
 * explanatory like a blog post for a hard subject. Tool names are as the
 * model sees them (`feed__publish`).
 */
export const FEED_SKILLS: PluginSkill[] = [
  {
    id: 'write_post',
    name: 'Escrever um post',
    when: 'Antes de publicar com feed__publish: quando a pessoa pedir um post, um artigo, ou para pôr um assunto no Feed.',
    instructions: [
      'Escolha o formato pelo assunto, não pela pressa:',
      '1. Curto (1 a 2 min, 3 a 8 blocos): notícia simples, um número do dia, um aviso. O que aconteceu, por que importa, o que vem depois.',
      '2. Longo (5 a 7 min, 1.200 a 1.600 palavras, 15 a 40 blocos; cerca de 1.000 se tiver 2 diagramas ou mais): assunto difícil, "explica", "a fundo", ou post completo. É um post de blog para quem nunca ouviu falar do assunto.',
      '',
      'Regras de todo post longo:',
      '3. Gancho: as duas primeiras linhas trazem um fato, uma cena ou uma pergunta concreta. Nunca "neste artigo", nunca definição de dicionário.',
      '4. Uma analogia-guia, retomada até o fim; diga onde ela falha. Exemplo com conta feita à mão antes de qualquer definição formal.',
      '5. Headings em forma de pergunta do leitor ou de afirmação concreta (4 a 6). Parágrafos de 3 a 4 frases, uma ideia cada, sem jargão sem definir, nível de 9º ano. Um diagram por conceito-chave, com a conclusão na legenda; se o gráfico não carrega informação, corte.',
      '6. Corte muito: fica só o que ajuda a entender. Marque o grau de certeza de cada afirmação ("consenso", "provável", "em aberto") e cite a fonte no bloco (cite).',
      '7. Feche o laço do gancho (volte à analogia) e aponte o que acompanhar; não repita o resumo.',
      '',
      'Escolha um esqueleto, um heading por etapa:',
      '8. Conceito difícil: gancho; o que é em uma frase + analogia; exemplo pequeno com números; por que importa; por que é difícil (onde a intuição quebra); o que se sabe e o que está em aberto; fecho.',
      '9. Notícia explicada: o fato novo em 2 linhas; antes e depois; contexto mínimo; por que importa e para quem; o que é incerto ou contestado, com fontes divergentes; o que vem a seguir, com datas.',
      '10. Análise de mercado: um número que surpreende; a pergunta "por que isso aconteceu?" pelos incentivos; o mecanismo com exemplo numérico; gráfico ou table com a conclusão no título; cenários e riscos; o que significa para quem investe, sem recomendar.',
      '11. Como funciona: algo do dia a dia que a pessoa usa sem entender; diagram com 3 a 5 peças; uma seção por peça; onde quebra e os trade-offs; fecho.',
      '12. Blocos: callout para a ideia central em uma frase, table para comparar, numbers para os números-chave, quote para uma fala que explica. A linha do tempo é apoio, nunca o centro.',
      '',
      'Antes de escrever:',
      '13. Se research__deep estiver entre as ferramentas: depth standard no curto; no longo, deep, com uma pergunta que peça explicação ("o que é X, por que importa e como funciona"), não só a notícia.',
      '14. Só o que as fontes trouxeram; o que não foi encontrado, diga que não foi. Afirmação de notícia sem fonte primária não entra como fato.',
      '',
      'Ao publicar:',
      '15. Título com a novidade; resumo em duas frases que façam sentido sozinhas.',
      '16. Cada campo tem limite de tamanho (está no schema). Texto que não cabe num value vai em detail ou num text. Se feed__publish recusar, ele lista todos os problemas: corrija todos e publique de novo, sem trocar o tipo do bloco.',
    ].join('\n'),
  },
];
