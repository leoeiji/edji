import { ACTION_CATALOG, TRIGGER_CATALOG } from '../catalog';
import { READY_CATEGORIES, READY_ROUTINES, readyMessage, readyPermissions, readyUsesNetwork } from '../ready';

describe('ready routines', () => {
  it('have unique ids and every category has at least one', () => {
    const ids = READY_ROUTINES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of READY_CATEGORIES) expect(READY_ROUTINES.some((r) => r.category === c.id)).toBe(true);
  });

  it('only use triggers and actions the engine has', () => {
    const triggers = new Set(TRIGGER_CATALOG.map((t) => t.kind));
    const actions = new Set(ACTION_CATALOG.map((a) => a.kind));
    for (const r of READY_ROUTINES) {
      expect(triggers.has(r.shape.trigger.kind)).toBe(true);
      for (const a of r.shape.actions) expect(actions.has(a.kind)).toBe(true);
      expect(r.does.length).toBeGreaterThan(0);
    }
  });

  it('sends the title and the request, asking the Edji to ask what is missing', () => {
    const r = READY_ROUTINES.find((x) => x.id === 'home_arrival')!;
    expect(readyMessage(r)).toBe(
      'Quero adicionar a rotina pronta “Cheguei em casa”: quando eu chegar em casa, volta o celular pro som normal e me mostra “Bem-vindo de volta”. Me pergunta o que faltar.',
    );
  });

  it('has card, Pix received and Pix sent for each bank, logging in the bank account', () => {
    const nubank = READY_ROUTINES.filter((r) => r.group === 'Nubank').map((r) => r.id);
    expect(nubank).toEqual(['nubank_card', 'nubank_pix_in', 'nubank_pix_out']);
    const btg = READY_ROUTINES.find((r) => r.id === 'btg_pactual_card')!;
    expect(readyMessage(btg)).toBe(
      'Quero adicionar a rotina pronta “Compras no cartão · BTG Pactual”: quando o app do BTG Pactual avisar uma compra no cartão, ' +
        'registra o gasto com o valor e a loja, na conta BTG Pactual. Me pergunta o que faltar.',
    );
    const caixa = READY_ROUTINES.find((r) => r.id === 'caixa_pix_in')!;
    expect(caixa.request).toContain('pelo app ou por SMS');
  });

  it('lists the permissions of its shape and flags the ones that use the model', () => {
    const home = READY_ROUTINES.find((x) => x.id === 'home_arrival')!;
    expect(readyPermissions(home)).toEqual(['fine_location', 'background_location', 'notifications']);
    expect(readyUsesNetwork(home)).toBe(false);
    const morning = READY_ROUTINES.find((x) => x.id === 'good_morning')!;
    expect(readyUsesNetwork(morning)).toBe(true);
  });
});
