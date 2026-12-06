import { dropIndex } from '../DragList';

describe('dropIndex', () => {
  it('lands on the row the drag ends over, rounding to the nearest', () => {
    expect(dropIndex(0, 0, 56, 4)).toBe(0);
    expect(dropIndex(0, 30, 56, 4)).toBe(1);
    expect(dropIndex(3, -120, 56, 4)).toBe(1);
  });

  it('stays inside the list', () => {
    expect(dropIndex(1, -500, 56, 4)).toBe(0);
    expect(dropIndex(1, 500, 56, 4)).toBe(3);
  });
});
