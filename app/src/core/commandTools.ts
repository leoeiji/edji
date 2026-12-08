import type { Plugin, Tool, ToolResult } from './plugin';
import { COMMAND_TOOL_LABELS } from './commands';
import { createUserCommand, deleteUserCommand, listUserCommands, updateUserCommand } from './userCommands';

const fail = (reply: string): ToolResult => ({ ok: false, reply });

/**
 * The core's tools for the person's own commands (ADR 0036). They only
 * write pedidos with `$ARGUMENTS`: an app action can't be created, and no
 * tool here runs a command. Not plugin tools and never `routineAction`.
 */
export function commandTools(plugins: Plugin[]): Tool<any>[] {
  const nameParam = { type: 'string', description: 'Nome sem a barra: letras minúsculas, números e _ (ex.: resumo).' } as const;

  const list: Tool<Record<string, never>> = {
    name: 'commands.list',
    label: COMMAND_TOOL_LABELS['commands.list'],
    description: 'Lista os comandos da pessoa (os que ela ou você criaram), com o texto de cada um.',
    parameters: { type: 'object', properties: {} },
    readOnly: true,
    async run(_p, ctx) {
      const all = await listUserCommands(ctx.db);
      return { ok: true, reply: all.length ? all.map((c) => `/${c.name}: ${c.description}\n  ${c.prompt}`).join('\n') : 'A pessoa ainda não tem comandos.' };
    },
  };

  const create: Tool<{ name: string; description: string; prompt: string }> = {
    name: 'commands.create',
    label: COMMAND_TOOL_LABELS['commands.create'],
    description: 'Cria um comando da pessoa: um pedido salvo que ela chama digitando /nome. Só faça isso quando ela pedir. Antes, leia a skill system.write_command.',
    parameters: {
      type: 'object',
      properties: {
        name: nameParam,
        description: { type: 'string', description: 'Uma frase curta do que o comando faz, como aparece na lista.' },
        prompt: { type: 'string', description: 'O pedido que você vai receber. Use $ARGUMENTS onde entra o que a pessoa digitar depois do nome.' },
      },
      required: ['name', 'description', 'prompt'],
    },
    async run(params, ctx) {
      const r = await createUserCommand(ctx.db, plugins, params, 'agent');
      return r.ok ? { ok: true, reply: `Comando criado: /${r.command.name}.` } : fail(r.reason);
    },
  };

  const update: Tool<{ name: string; description?: string; prompt?: string }> = {
    name: 'commands.update',
    label: COMMAND_TOOL_LABELS['commands.update'],
    description: 'Altera a descrição ou o texto de um comando da pessoa. O nome não muda: para trocar, apague e crie outro. Só faça isso quando ela pedir.',
    parameters: { type: 'object', properties: { name: nameParam, description: { type: 'string' }, prompt: { type: 'string' } }, required: ['name'] },
    async run({ name, ...patch }, ctx) {
      const r = await updateUserCommand(ctx.db, name, patch);
      return r.ok ? { ok: true, reply: `Comando alterado: /${r.command.name}.` } : fail(r.reason);
    },
  };

  const remove: Tool<{ name: string }> = {
    name: 'commands.delete',
    label: COMMAND_TOOL_LABELS['commands.delete'],
    description: 'Apaga um comando da pessoa. Só faça isso quando ela pedir.',
    parameters: { type: 'object', properties: { name: nameParam }, required: ['name'] },
    async run({ name }, ctx) {
      return (await deleteUserCommand(ctx.db, name)) ? { ok: true, reply: `Comando apagado: /${String(name).replace(/^\//, '')}.` } : fail(`Não achei o comando ${String(name)}.`);
    },
  };

  return [list, create, update, remove];
}
