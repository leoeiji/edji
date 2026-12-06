import { useEffect, useState } from 'react';
import { listModels, signIn, type ChatGptAuth, type ChatGptModelInfo } from '@/agent/chatgpt';
import { chatGptDeps, loadChatGptModel, saveChatGptModel } from '@/agent/chatgptDeps';
import { probeChatGpt } from '@/agent/chatgptProbe';
import { Actions, Button, KeyValue, ListItem, Mark, Section, Text } from '@/ui';

/**
 * Spike: Sign in with ChatGPT on the phone. Signs in with the person's plan,
 * lists the plan's models and runs one test turn with a tool. The agent still
 * runs on OpenRouter; this only proves the path before the providers rework.
 */
export function ChatGptSettings() {
  const [auth, setAuth] = useState<ChatGptAuth | null>(null);
  const [busy, setBusy] = useState<'signin' | 'models' | 'probe' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [models, setModels] = useState<ChatGptModelInfo[] | null>(null);
  const [model, setModel] = useState<string | null>(null);

  useEffect(() => {
    chatGptDeps.load().then(setAuth);
    loadChatGptModel().then(setModel);
  }, []);

  const run = async (kind: 'signin' | 'models' | 'probe', work: () => Promise<string>) => {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setAuth(await chatGptDeps.load());
    }
  };

  const enter = () =>
    run('signin', async () => {
      const r = await signIn(chatGptDeps);
      return r.status === 'ok' ? 'Conectado.' : r.message;
    });

  const fetchModels = () =>
    run('models', async () => {
      const list = await listModels(chatGptDeps);
      setModels(list);
      return list.length ? `${list.length} modelos no plano.` : 'Nenhum modelo listado.';
    });

  const pick = async (id: string) => {
    await saveChatGptModel(id);
    setModel(id);
  };

  const probe = () =>
    run('probe', async () => {
      if (!model) return 'Escolha um modelo primeiro.';
      const r = await probeChatGpt(chatGptDeps, model);
      const tool = r.toolCalled ? 'chamou o tool' : 'não chamou o tool';
      return r.ok ? `${r.text} (${tool}, ${r.ms} ms)` : `Falhou: ${r.text}`;
    });

  const leave = async () => {
    // Spike: drops the tokens here only; disconnecting in ChatGPT's settings revokes them there.
    await chatGptDeps.save(null);
    setAuth(null);
    setModels(null);
    setMessage('Desconectado neste celular. Para revogar, use as configurações do ChatGPT.');
  };

  return (
    <Section title="ChatGPT (teste)">
      {auth ? (
        <>
          <KeyValue label="Conta" value={auth.email ?? 'sem e-mail'} />
          <KeyValue label="Plano" value={auth.plan ?? 'não informado'} />
          <KeyValue label="Uso do plano" value={auth.scopes.includes('chatgpt.tokens.use.direct') ? 'liberado' : 'não liberado'} />
          <KeyValue label="Modelo do teste" value={model ?? 'nenhum'} mono />
          <Actions>
            <Button label="Sair" role="text" onPress={leave} />
            <Button label="Ver modelos" role="secondary" onCard loading={busy === 'models'} onPress={fetchModels} />
            <Button label="Testar" loading={busy === 'probe'} disabled={!model} onPress={probe} />
          </Actions>
          {models?.map((m) => (
            <ListItem key={m.id} title={m.name} detail={m.id} onPress={() => pick(m.id)} trailing={m.id === model ? <Mark state="done" /> : undefined} />
          ))}
        </>
      ) : (
        <Actions>
          <Button label="Entrar com ChatGPT" loading={busy === 'signin'} onPress={enter} />
        </Actions>
      )}
      {message && (
        <Text variant="body" accessibilityLiveRegion="polite">
          {message}
        </Text>
      )}
      <Text variant="caption" color="muted">
        Teste do login com a sua assinatura. O login abre no navegador e volta ao Edji. A conversa continua no OpenRouter até a troca de
        provedores. O teste manda só uma pergunta fixa.
      </Text>
    </Section>
  );
}
