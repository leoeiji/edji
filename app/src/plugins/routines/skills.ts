import type { PluginSkill } from '@/core/skills/types';

/**
 * How-tos the agent loads on demand (ADR 0010). The step-by-step lives here,
 * not in the tool descriptions, so it costs tokens only when a routine is
 * being made or fixed. Tool names are as the model sees them (`routines__create`).
 */
export const ROUTINE_SKILLS: PluginSkill[] = [
  {
    id: 'create_routine',
    name: 'Criar uma rotina',
    when: 'Quando a pessoa pedir para o celular fazer algo sozinho quando algo acontecer ("quando eu...", "toda vez que...", "às 8h...").',
    instructions: [
      'Como criar uma rotina (gatilho, etapas opcionais, ações):',
      '1. Entenda o gatilho e as ações. Se faltar um dos dois, pergunte uma coisa só.',
      '- Pedido de rotina pronta ("Quero adicionar a rotina pronta ...", vindo da tela Rotinas → Prontas): o pedido já diz gatilho e ações; ache sozinho o que der (routines__find_target, routines__find_app) e pergunte só o que só a pessoa sabe, uma coisa por vez.',
      '2. Gatilho, sem inventar ids nem formatos:',
      '- Bluetooth, Wi-Fi ou lugar: routines__find_target. Lugar ainda não salvo: peça que a pessoa esteja lá e use routines__save_place.',
      '- Horário: hora HH:MM e dias da semana (vazio = todo dia).',
      '- Vários horários no dia ("às 8h, 12h e 18h") ou agendas mais ricas ("dias úteis às 9h30", "dia 1 de cada mês"): uma rotina só, com gatilho time e cron de 5 campos (minuto hora dia-do-mês mês dia-da-semana, hora local, até 24 disparos por dia), ex.: "0 8,12,18 * * *". Rode routines__cron antes para conferir a descrição e as próximas execuções; nunca crie uma rotina por horário.',
      '- Notificação: ache o app com routines__find_app e leia um exemplo real com routines__sample_notifications. Sem exemplo na tela, peça que a pessoa cole um ou espere chegar o próximo.',
      '- Só de algumas pessoas ("as da minha namorada", "do meu chefe"): ponha os nomes em senders, copiando notification_sender de routines__sample_notifications (ou pergunte como o contato está salvo). Um app por rotina; dois apps, duas rotinas.',
      '- Antes de um evento da agenda: gatilho calendar com minutesBefore; o título, a hora e o local chegam como input.event_title, input.event_start e input.event_location.',
      '3. Ações, na ordem pedida: abrir app (pacote de routines__find_app), abrir link, mostrar aviso, falar em voz alta, modo de som.',
      '- "Me fala", "lê em voz alta": speak, com o texto montado por referências, ex.: "{input.notification_sender} disse: {input.notification_message}". route headset (padrão) só fala no fone ou no carro; any só se a pessoa pedir no alto-falante.',
      '- "Quando eu estiver no carro, me fala as mensagens da Ana": gatilho de notificação com senders ["Ana"], etapa when com a condição bluetooth do carro (routines__find_target) e a ação speak.',
      '- Para registrar dados, prefira run_tool com um tool disponível (ex.: finance.add) a ask_agent.',
      '- ask_agent só quando a ação precisa de julgamento; ele depende de um opt-in desligado por padrão.',
      '- Para a resposta do agente ficar guardada, use reply conversation: vai para a conversa Edji, com uma notificação.',
      '- Resumos e monitores ("todo dia às 9h me diz como está PETR4", "artigos novos de agentes no Medium"): ask_agent com reply feed; o pedido diz o assunto e as fontes (feed__quote, feed__news, feed__rss, feed__weather), e o agente publica um post no Feed. Precisa do plugin Feed ligado.',
      '4. Etapas só quando a ação usa algo do gatilho: match para filtrar, extract para tirar um valor com regex, number para converter. Passe valores com {"ref": "<etapa>.output.<nome>"}.',
      '- Condições ("só em dia útil", "depois das 18h", "se eu estiver em casa", "conectado no carro") são uma etapa when com todas as condições. "Depois de sair do trabalho" é uma etapa after, que precisa do plugin Contexto ligado. O teste não avalia condições: elas aparecem como não avaliadas.',
      '- Em notificação, toda ação run_tool cujo tool aceita dedupKey leva dedupKey {"ref": "input.notification_id"} (é o padrão; se você não passar, routines__create põe), para a mesma notificação nunca registrar duas vezes. Passe também input.posted_at como data quando o tool aceitar (em finance.add, occurredAt).',
      '5. Com etapas, guarde 2 ou 3 exemplos em examples, incluindo um que deve ser ignorado (skip). Rode routines__test até todos passarem; não salve antes.',
      '6. Crie com routines__create. Se a resposta citar permissão ou opt-in faltando, repita isso para a pessoa: resolve-se na aba Permissões.',
      '7. Confirme em uma frase: "Quando <gatilho>, <ações>."',
    ].join('\n'),
  },
  {
    id: 'fix_failure',
    name: 'Consertar uma rotina que falhou',
    when: 'Quando a pessoa disser que uma rotina falhou, não funcionou ou deixou de registrar algo.',
    instructions: [
      'Como consertar uma rotina:',
      '1. routines__list_failures (com routineId, se souber qual): onde e por que falhou, e a entrada guardada.',
      '2. Se o motivo for permissão, opt-in ou plugin desligado, não mexa na rotina: diga o que falta e onde resolver.',
      '3. Reproduza com routines__test, passando a rotina atual e os failureIds.',
      '4. Corrija só o que falhou, em geral o regex de uma etapa. A entrada guardada é o formato real; não invente outro.',
      '5. Acrescente a entrada que falhou em examples, com a saída esperada, ou skip se era para ignorar.',
      '6. Rode routines__test de novo, com os exemplos e os failureIds, até tudo passar.',
      '7. Salve com routines__update mandando a rotina completa, depois reprocesse cada falha com routines__retry_failure.',
      '8. Diga em uma ou duas frases o que estava errado e quantas falhas foram reprocessadas.',
      'Descartar uma falha (routines__discard_failure) só quando a pessoa pedir.',
    ].join('\n'),
  },
];
