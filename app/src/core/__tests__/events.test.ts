import { ASK_EDJI, askEdji, onChanged, takeAsk } from '../events';

describe('askEdji', () => {
  it('leaves the request for the shell once and tells it', () => {
    const heard = jest.fn();
    const off = onChanged(ASK_EDJI, heard);
    askEdji('  Quero adicionar a rotina pronta “Bom dia”.  ');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(takeAsk()).toBe('Quero adicionar a rotina pronta “Bom dia”.');
    expect(takeAsk()).toBeNull();
    off();
  });

  it('ignores an empty request', () => {
    const heard = jest.fn();
    const off = onChanged(ASK_EDJI, heard);
    askEdji('   ');
    expect(heard).not.toHaveBeenCalled();
    expect(takeAsk()).toBeNull();
    off();
  });
});
