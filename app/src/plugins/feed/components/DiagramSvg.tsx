import Svg, { Circle, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { diagramColors, diagramTextProps, diagramType, useTheme, type DiagramColors } from '@/theme';
import { roundedPath, type Scene, type SceneBox, type SceneEdge } from '../scene';

type Props = { scene: Scene; width: number; label: string };

const DASH = '4 3';

function boxPaint(b: SceneBox, c: DiagramColors): { fill: string; stroke: string; dashed: boolean } {
  if (b.kind === 'hero') return { fill: c.hero, stroke: c.hero, dashed: false };
  const fill = b.focus ? c.focusFill : b.kind === 'start' || b.kind === 'store' ? c.soft : c.paper;
  const stroke = b.danger ? c.danger : b.focus ? c.focus : b.kind === 'optional' ? c.muted : c.ink;
  return { fill, stroke, dashed: b.kind === 'external' || b.kind === 'optional' };
}

function edgeColor(e: SceneEdge, c: DiagramColors): string {
  return e.style === 'net' ? c.net : e.style === 'bad' ? c.danger : e.focus ? c.focus : c.muted;
}

const arcPath = (e: SceneEdge) => `M${e.points.map((p) => `${p.x} ${p.y}`).join(' L')}`;

/**
 * Draws a laid-out diagram (ADR 0032) with react-native-svg: paper and ink
 * from the theme, 1-unit hairlines, the accent only on what is in focus. The
 * scene has every position already; this only paints, scaled to [width].
 */
export function DiagramSvg({ scene, width, label }: Props) {
  const c = diagramColors(useTheme());
  const height = (width * scene.height) / scene.width;
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${scene.width} ${scene.height}`} accessible accessibilityRole="image" accessibilityLabel={label}>
      {scene.zones.map((z, i) => (
        <Rect key={`z${i}`} x={z.x} y={z.y} width={z.w} height={z.h} rx={8} fill={c.zone} stroke={c.rule} strokeWidth={1} strokeDasharray={DASH} />
      ))}
      {scene.shapes.map((s, i) => {
        if (s.kind === 'rect') {
          return <Rect key={`s${i}`} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} fill={s.fill ? c[s.fill] : 'none'} stroke={s.stroke ? c[s.stroke] : 'none'} strokeWidth={1} />;
        }
        if (s.kind === 'dot') return <Circle key={`s${i}`} cx={s.x} cy={s.y} r={s.r} fill={c[s.fill]} stroke={s.stroke ? c[s.stroke] : 'none'} strokeWidth={1} />;
        return <Path key={`s${i}`} d={roundedPath(s.points)} fill="none" stroke={c[s.stroke]} strokeWidth={s.width ?? 1} strokeDasharray={s.dashed ? '3 3' : undefined} />;
      })}
      {scene.edges.map((e, i) => {
        const color = edgeColor(e, c);
        return [
          <Path key={`e${i}`} d={e.arc ? arcPath(e) : roundedPath(e.points)} fill="none" stroke={color} strokeWidth={1} strokeDasharray={e.style === 'async' ? DASH : undefined} />,
          <Polygon key={`h${i}`} points={e.head.map((p) => `${p.x},${p.y}`).join(' ')} fill={color} />,
        ];
      })}
      {scene.boxes.map((b) => {
        const p = boxPaint(b, c);
        return <Rect key={b.id} x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill={p.fill} stroke={p.stroke} strokeWidth={1} strokeDasharray={p.dashed ? DASH : undefined} />;
      })}
      {scene.labels.map((l, i) => [
        l.mask ? <Rect key={`m${i}`} x={l.x} y={l.y} width={l.w} height={l.h} fill={c.paper} /> : null,
        <SvgText key={`l${i}`} x={l.x + (l.mask ? 3 : 2)} y={l.y + l.h / 2 + diagramType[l.style].fontSize * 0.35} fill={c[l.color]} {...diagramTextProps(l.style)}>
          {l.text}
        </SvgText>,
      ])}
      {scene.texts.map((t, i) => (
        <SvgText key={`t${i}`} x={t.x} y={t.y} textAnchor={t.anchor} fill={c[t.color]} {...diagramTextProps(t.style)}>
          {t.text}
        </SvgText>
      ))}
    </Svg>
  );
}
