/** Spacing scale. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 } as const;
export type Space = keyof typeof space;

export const radius = { chip: 8, corner: 6, tile: 11, control: 24, card: 28, sheet: 36 } as const;

/** Smallest touch target. */
export const TOUCH = 48;

/** Who a shape speaks for: the Edji's has its straight corner on the left, the person's on the right. */
export type Speaker = 'edji' | 'you';

/** Rounded corners with the speaker's corner straight. A button is the person talking to the Edji, so it uses `you`. */
export function speakerCorners(speaker: Speaker, r: number, corner: number = Math.min(radius.corner, r)) {
  return {
    borderTopLeftRadius: r,
    borderTopRightRadius: r,
    borderBottomLeftRadius: speaker === 'edji' ? corner : r,
    borderBottomRightRadius: speaker === 'you' ? corner : r,
  };
}
