import { parseDeepLink } from '../deepLink';

describe('parseDeepLink', () => {
  it('reads screens, conversations and voice sessions', () => {
    expect(parseDeepLink('edji://settings')).toEqual({ kind: 'screen', screen: 'settings' });
    expect(parseDeepLink('edji://chat/12')).toEqual({ kind: 'conversation', id: 12 });
    expect(parseDeepLink('edji://chat/voice/3f2a-9c')).toEqual({ kind: 'voiceConversation', sessionId: '3f2a-9c' });
  });

  it('reads a skill by id', () => {
    expect(parseDeepLink('edji://skills/user.resumo_da_semana')).toEqual({ kind: 'skill', id: 'user.resumo_da_semana' });
    expect(parseDeepLink('edji://skills')).toEqual({ kind: 'screen', screen: 'skills' });
    expect(parseDeepLink('edji://skills/sem_ponto')).toBeNull();
  });

  it('reads a post of the Feed (ADR 0030)', () => {
    expect(parseDeepLink('edji://feed/42')).toEqual({ kind: 'post', id: 42 });
    expect(parseDeepLink('edji://feed')).toEqual({ kind: 'screen', screen: 'feed' });
    expect(parseDeepLink('edji://feed/abc')).toBeNull();
  });

  it('reads a routine and its test (ADR 0044)', () => {
    expect(parseDeepLink('edji://routines/abc-1')).toEqual({ kind: 'routine', id: 'abc-1', test: false });
    expect(parseDeepLink('edji://routines/abc-1/test')).toEqual({ kind: 'routine', id: 'abc-1', test: true });
    expect(parseDeepLink('edji://routines')).toEqual({ kind: 'screen', screen: 'routines' });
  });

  it('ignores other links', () => {
    expect(parseDeepLink('https://exemplo.com')).toBeNull();
    expect(parseDeepLink('edji://chat/abc/def')).toBeNull();
    expect(parseDeepLink(null)).toBeNull();
  });
});
