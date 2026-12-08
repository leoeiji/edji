import type { SQLiteDatabase } from 'expo-sqlite';
import { openTestDb } from '@/testing/nodeSqlite';
import { commandTools } from '../commandTools';
import { COMMANDS, commandToolLabel, MAX_USER_COMMANDS } from '../commands';
import { applyMigrations } from '../db';
import { onChanged } from '../events';
import type { Plugin, PluginContext } from '../plugin';
import { validatePlugins } from '../registry';
import { actionText } from '../a2ui/text';
import { COMMANDS_MIGRATIONS, COMMANDS_SCHEMA_ID, COMMANDS_TOPIC, createUserCommand, deleteUserCommand, listCommands, listUserCommands, updateUserCommand } from '../userCommands';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const feed: Plugin = {
  id: 'feed',
  name: 'Feed',
  version: '1',
  enabledByDefault: true,
  commands: [{ name: 'post', description: 'Escreve um post', arg: 'assunto', prompt: 'Escreva um post sobre: $ARGUMENTS.' }],
};

const input = { name: '/Resumo', description: 'Resume um tema', prompt: 'Resuma $ARGUMENTS em 5 tópicos.' };

let db: SQLiteDatabase;
let ctx: PluginContext;
beforeEach(async () => {
  db = openTestDb();
  await db.execAsync(
    'CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL); CREATE TABLE plugin_state (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL)',
  );
  await applyMigrations(db, COMMANDS_SCHEMA_ID, COMMANDS_MIGRATIONS);
  ctx = { db, notifyChanged: () => {}, enabledTools: async () => [] };
});

describe('user commands store', () => {
  it('creates a command with a cleaned name and tells subscribers', async () => {
    const seen = jest.fn();
    const off = onChanged(COMMANDS_TOPIC, seen);
    const r = await createUserCommand(db, [feed], input, 'user');
    off();
    expect(r).toMatchObject({ ok: true, command: { name: 'resumo', createdBy: 'user' } });
    expect(seen).toHaveBeenCalled();
  });

  it('refuses names of actions, of enabled plugins and of other commands', async () => {
    expect(await createUserCommand(db, [feed], { ...input, name: 'novo' }, 'user')).toMatchObject({ ok: false });
    expect(await createUserCommand(db, [feed], { ...input, name: 'post' }, 'user')).toMatchObject({ ok: false });
    await createUserCommand(db, [feed], input, 'user');
    expect(await createUserCommand(db, [feed], input, 'user')).toMatchObject({ ok: false });
    // A plugin that is off frees its names.
    await db.runAsync('INSERT INTO plugin_state (id, enabled) VALUES (?, 0)', 'feed');
    expect(await createUserCommand(db, [feed], { ...input, name: 'post' }, 'user')).toMatchObject({ ok: true });
  });

  it('rejects bad names, empty fields and oversized text with a reason', async () => {
    for (const bad of [{ name: 'Olá mundo' }, { name: '9x' }, { description: '' }, { prompt: '' }, { prompt: 'x'.repeat(2001) }]) {
      const r = await createUserCommand(db, [], { ...input, ...bad }, 'user');
      expect(r.ok).toBe(false);
    }
    expect(await listUserCommands(db)).toEqual([]);
  });

  it('stops at the limit', async () => {
    for (let i = 0; i < MAX_USER_COMMANDS; i++) await createUserCommand(db, [], { ...input, name: `c${i}` }, 'user');
    expect(await createUserCommand(db, [], { ...input, name: 'extra' }, 'user')).toMatchObject({ ok: false });
  });

  it('updates the text but never the name, and deletes', async () => {
    await createUserCommand(db, [], input, 'user');
    const r = await updateUserCommand(db, '/resumo', { prompt: 'Resuma $ARGUMENTS em 3 tópicos.' });
    expect(r).toMatchObject({ ok: true, command: { name: 'resumo', prompt: 'Resuma $ARGUMENTS em 3 tópicos.', description: 'Resume um tema' } });
    expect(await updateUserCommand(db, 'nada', {})).toMatchObject({ ok: false });
    expect(await deleteUserCommand(db, '/resumo')).toBe(true);
    expect(await deleteUserCommand(db, 'resumo')).toBe(false);
  });
});

describe('listCommands', () => {
  it('lists actions, then enabled plugins, then the person, each with its kind and argument hint', async () => {
    await createUserCommand(db, [feed], input, 'user', 1);
    await createUserCommand(db, [feed], { name: 'relatorio', description: 'Gera o relatório', prompt: 'Gere o relatório.' }, 'user', 2);
    const all = await listCommands(db, [feed]);
    expect(all.map((c) => c.name)).toEqual([...COMMANDS.map((c) => c.name), 'post', 'resumo', 'relatorio']);
    expect(all.find((c) => c.name === 'post')).toMatchObject({ kind: 'prompt', arg: 'assunto', origin: { kind: 'plugin', pluginName: 'Feed' } });
    expect(all.find((c) => c.name === 'resumo')).toMatchObject({ arg: 'texto', origin: { kind: 'user' } });
    expect(all.find((c) => c.name === 'relatorio')?.arg).toBeUndefined();
  });

  it('drops the commands of a plugin that is off', async () => {
    await db.runAsync('INSERT INTO plugin_state (id, enabled) VALUES (?, 0)', 'feed');
    expect((await listCommands(db, [feed])).some((c) => c.name === 'post')).toBe(false);
  });
});

describe('command tools (the agent)', () => {
  const tool = (name: string) => commandTools([feed]).find((t) => t.name === name)!;

  it('creates, lists, updates and deletes the person\'s commands as the agent', async () => {
    expect(await tool('commands.create').run(input, ctx, {} as never)).toMatchObject({ ok: true });
    expect((await listUserCommands(db))[0].createdBy).toBe('agent');
    expect((await tool('commands.list').run({}, ctx, {} as never)).reply).toContain('/resumo');
    expect(await tool('commands.update').run({ name: 'resumo', description: 'Novo' }, ctx, {} as never)).toMatchObject({ ok: true });
    expect(await tool('commands.delete').run({ name: 'resumo' }, ctx, {} as never)).toMatchObject({ ok: true });
    expect(await tool('commands.delete').run({ name: 'resumo' }, ctx, {} as never)).toMatchObject({ ok: false });
  });

  it('cannot create an app action, and has no tool that runs a command', async () => {
    expect(await tool('commands.create').run({ ...input, name: 'novo' }, ctx, {} as never)).toMatchObject({ ok: false });
    expect(commandTools([]).map((t) => t.name).sort()).toEqual(['commands.create', 'commands.delete', 'commands.list', 'commands.update']);
  });

  it('is never offered to routines and has a card label', () => {
    expect(commandTools([]).some((t) => t.routineAction)).toBe(false);
    expect(commandToolLabel('commands.create')).toBe('Comandos · Criar comando');
    expect(commandToolLabel('feed.add')).toBeNull();
  });
});

describe('plugin commands', () => {
  it('validates names, text and repeated commands', () => {
    expect(() => validatePlugins([feed])).not.toThrow();
    const bad = (commands: Plugin['commands']) => () => validatePlugins([{ ...feed, commands }]);
    expect(bad([{ name: 'Post', description: 'x', prompt: 'x' }])).toThrow(/Invalid command/);
    expect(bad([{ name: 'novo', description: 'x', prompt: 'x' }])).toThrow(/Duplicate command/);
    expect(bad([{ name: 'a', description: '', prompt: 'x' }])).toThrow(/needs/);
    expect(bad([{ name: 'a', description: 'x', prompt: 'x' }, { name: 'a', description: 'x', prompt: 'x' }])).toThrow(/Duplicate command/);
    expect(() => validatePlugins([feed, { ...feed, id: 'other' }])).toThrow(/Duplicate command/);
  });
});

describe('what the model reads', () => {
  it('reads the expanded text of a command, while the chat shows what was typed', () => {
    const part = { type: 'action' as const, surfaceId: 'command', name: 'resumo', label: '/resumo semana', context: { prompt: 'Resuma semana em 5 tópicos.' } };
    expect(actionText(part)).toBe('Resuma semana em 5 tópicos.');
    expect(actionText({ ...part, surfaceId: 'tela1' })).toContain('tocou no botão');
  });
});
