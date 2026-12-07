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
      '2. Longo (5 a 10 min, 15 a 40 blocos): assunto difícil, ciência, tecnologia, economia, "explica", "a fundo", ou quando a pessoa pedir um post completo. É um post de blog: escreva para quem nunca ouviu falar.',
      '',
      'O post longo, nesta ordem, com um heading por seção:',
      '3. O problema do zero: o que é, em palavras simples, com um exemplo concreto antes da definição formal. Defina cada termo na primeira vez que aparece.',
      '4. Por que importa: o que depende disso, quem se importa e por quê.',
      '5. A ideia da solução ou da novidade: a intuição primeiro, depois o mecanismo passo a passo. Um diagram quando houver mecanismo, etapas, estrutura ou comparação.',
      '6. O que mudou agora e o que ainda falta (o que não foi provado, as críticas, os limites). A linha do tempo é apoio, nunca o centro.',
      '7. Feche com o que acompanhar daqui para frente, num callout ou num parágrafo.',
      '8. Parágrafos de 3 a 6 frases, cada um num bloco text com cite. Varie: callout para a ideia central em uma frase, table para comparar, numbers para os números-chave, quote para uma fala que explica.',
      '',
      'Antes de escrever:',
      '9. Se research__deep estiver entre as ferramentas: depth standard no curto; no longo, deep, com uma pergunta que peça explicação ("o que é X, por que importa e como funciona a solução"), não só a notícia.',
      '10. Só o que as fontes trouxeram; o que não foi encontrado, diga que não foi.',
      '',
      'Ao publicar:',
      '11. Título com a novidade; resumo em duas frases que façam sentido sozinhas.',
      '12. Cada campo tem limite de tamanho (está no schema). Texto que não cabe num value vai em detail ou num text. Se feed__publish recusar, ele lista todos os problemas: corrija todos e publique de novo, sem trocar o tipo do bloco.',
    ].join('\n'),
  },
];
