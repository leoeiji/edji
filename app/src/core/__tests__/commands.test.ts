import { COMMANDS, commandQuery, expandPrompt, matchCommands, mergeCommands, nextTheme, originLabel, parseCommand, resolveCommand, themeArgument, validateCommandName, type PromptCommand } from '../commands';

describe('commandQuery', () => {
  it('reads a lone slash and a name being typed', () => {
    expect(commandQuery('/')).toBe('');
    expect(commandQuery('/Mo')).toBe('mo');
  });
  it('is null once there is a space, another slash or other text', () => {
    expect(commandQuery('/modelo ')).toBeNull();
    expect(commandQuery('oi /modelo')).toBeNull();
    expect(commandQuery('/a/b')).toBeNull();
    expect(commandQuery('')).toBeNull();
  });
});

describe('matchCommands', () => {
  it('lists everything for an empty query', () => {
    expect(matchCommands('')).toHaveLength(COMMANDS.length);
  });
  it('puts names that start with the query before names that contain it', () => {
    expect(matchCommands('mo').map((c) => c.name)).toEqual(['modelo']);
    expect(matchCommands('a')[0].name.startsWith('a')).toBe(true);
  });
  it('finds nothing for an unknown name', () => {
    expect(matchCommands('zzz')).toEqual([]);
  });
});

describe('parseCommand', () => {
  it('splits the name from its argument', () => {
    expect(parseCommand('/tema escuro')).toMatchObject({ command: { action: 'theme' }, args: 'escuro' });
    expect(parseCommand('  /NOVO  ')).toMatchObject({ command: { action: 'new' }, args: '' });
  });
  it('treats an unknown name or plain text as a normal message', () => {
    expect(parseCommand('/post gastos')).toBeNull();
    expect(parseCommand('oi')).toBeNull();
    expect(parseCommand('/')).toBeNull();
  });
});

describe('resolveCommand', () => {
  it('runs the first suggestion for a name still being typed', () => {
    expect(resolveCommand('/mo')?.command.name).toBe('modelo');
    expect(resolveCommand('/modelo')?.command.name).toBe('modelo');
  });
  it('does nothing for a lone slash or unknown names', () => {
    expect(resolveCommand('/zzz')).toBeNull();
    expect(resolveCommand('/')).toBeNull();
  });
});

describe('theme', () => {
  it('reads the word in both languages', () => {
    expect(themeArgument('Escuro')).toBe('dark');
    expect(themeArgument('light')).toBe('light');
    expect(themeArgument('')).toBeNull();
    expect(themeArgument('roxo')).toBeNull();
  });
  it('cycles', () => {
    expect(nextTheme('system')).toBe('light');
    expect(nextTheme('dark')).toBe('system');
  });
});

describe('prompt commands', () => {
  it('replaces $ARGUMENTS, or adds what was typed at the end', () => {
    expect(expandPrompt('Resuma $ARGUMENTS em 5 tópicos.', 'a semana')).toBe('Resuma a semana em 5 tópicos.');
    expect(expandPrompt('Escreva um post.', 'sobre gastos')).toBe('Escreva um post.\n\nsobre gastos');
    expect(expandPrompt('Escreva um post.', '')).toBe('Escreva um post.');
    expect(expandPrompt('Resuma $ARGUMENTS.', '')).toContain('pergunte o que falta');
  });
  it('keeps an action ahead of a repeated name', () => {
    const own: PromptCommand = { kind: 'prompt', name: 'novo', description: 'x', prompt: 'x', origin: { kind: 'user' } };
    const merged = mergeCommands(COMMANDS, [own]);
    expect(merged.filter((c) => c.name === 'novo')).toEqual([COMMANDS[0]]);
  });
  it('names the tag of each kind', () => {
    const plugin: PromptCommand = { kind: 'prompt', name: 'post', description: 'x', prompt: 'x', origin: { kind: 'plugin', pluginName: 'Feed' } };
    expect(originLabel(COMMANDS[0])).toBe('Ação');
    expect(originLabel(plugin)).toBe('Feed');
    expect(originLabel({ ...plugin, origin: { kind: 'user' } })).toBe('Seu');
  });
  it('resolves prompt commands too, with the list it is given', () => {
    const own: PromptCommand = { kind: 'prompt', name: 'resumo', description: 'x', prompt: 'x', origin: { kind: 'user' } };
    const list = [...COMMANDS, own];
    expect(resolveCommand('/resumo semana', list)).toMatchObject({ command: { name: 'resumo' }, args: 'semana' });
    expect(resolveCommand('/res', list)?.command.name).toBe('resumo');
    expect(resolveCommand('/resumo', COMMANDS)).toBeNull();
  });
  it('checks names', () => {
    expect(validateCommandName('resumo', ['novo'])).toBeNull();
    expect(validateCommandName('Resumo', [])).not.toBeNull();
    expect(validateCommandName('1a', [])).not.toBeNull();
    expect(validateCommandName('novo', ['novo'])).toContain('/novo');
  });
});
