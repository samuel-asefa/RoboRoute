// Drawings on the field, described by the numbers a person would type.
import { HALF, clamp, dist, headingTo, headingVec, round, wrap360, DEG } from './geometry.js';

export const SKETCH_TYPES = { pen: 'drawing', arrow: 'arrow', box: 'box', text: 'label' };
export const SKETCH_SIZE = { line: [0.1, 18], text: [1.5, 24] }; // line thickness and letter height, inches
export const LABEL_MAX = 60;

/** How wide a label is. The scene swaps in a real text measurement when there is a canvas. */
export const ruler = { width: (text, size) => text.length * size * 0.55 };

export function sketchBounds(s) {
  if (s.type === 'text') {
    const a = (s.rot || 0) * DEG, w = ruler.width(s.text, s.size), h = s.size, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a));
    const W = (w * c + h * n) / 2, H = (w * n + h * c) / 2, { x, y } = s.pts[0];
    return { x0: x - W, x1: x + W, y0: y - H, y1: y + H };
  }
  const xs = s.pts.map((p) => p.x), ys = s.pts.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
export const corners = (b) => [[b.x0, b.y1], [b.x1, b.y1], [b.x1, b.y0], [b.x0, b.y0]];

const onField = (p) => ({ x: clamp(p.x, -HALF, HALF), y: clamp(p.y, -HALF, HALF) });
/** The longest arrow that still ends inside the walls. */
function reach(from, v) {
  const to = (p, d) => (Math.abs(d) < 1e-9 ? Infinity : ((d > 0 ? HALF : -HALF) - p) / d);
  return Math.max(0, Math.min(to(from.x, v.x), to(from.y, v.y)));
}

/** The numbers shown for a drawing. */
export function measureSketch(s) {
  const [a, b] = s.pts;
  if (s.type === 'arrow') return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, length: dist(a, b), angle: wrap360(headingTo(a, b)) };
  if (s.type === 'text') return { x: a.x, y: a.y, size: s.size, rot: s.rot || 0 };
  const q = sketchBounds(s);
  return { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2, w: q.x1 - q.x0, d: q.y1 - q.y0 };
}

/** Moves a drawing without letting it cross the wall. */
export function moveSketch(s, dx, dy) {
  if (s.type === 'text') return { ...s, pts: [onField({ x: s.pts[0].x + dx, y: s.pts[0].y + dy })] };
  const b = sketchBounds(s), mx = clamp(dx, -HALF - b.x0, HALF - b.x1), my = clamp(dy, -HALF - b.y0, HALF - b.y1);
  return { ...s, pts: s.pts.map((p) => ({ x: p.x + mx, y: p.y + my })) };
}

/** Stretches a drawing away from a fixed corner. */
export function scaleSketch(s, from, kx, ky) {
  if (s.type === 'text') {
    const k = clamp(s.size * Math.max(kx, ky), ...SKETCH_SIZE.text) / s.size, p = s.pts[0];
    return { ...s, size: s.size * k, pts: [onField({ x: from.x + (p.x - from.x) * k, y: from.y + (p.y - from.y) * k })] };
  }
  return { ...s, pts: s.pts.map((p) => onField({ x: from.x + (p.x - from.x) * kx, y: from.y + (p.y - from.y) * ky })) };
}

/** Returns the drawing with one of its numbers changed. The rest stay as they were where they can. */
export function setMeasure(s, key, value) {
  const m = measureSketch(s);
  if (!Number.isFinite(value) || !(key in m)) return s;
  if (s.type === 'arrow') {
    const [a, b] = s.pts;
    if (key === 'length' || key === 'angle') {
      const v = headingVec(key === 'angle' ? value : m.angle), l = Math.min(key === 'length' ? Math.max(1, value) : m.length, reach(a, v));
      return { ...s, pts: [a, { x: a.x + v.x * l, y: a.y + v.y * l }] };
    }
    const axis = key[0], i = Number(key[1]) - 1, pts = [{ ...a }, { ...b }];
    pts[i][axis] = clamp(value, -HALF, HALF);
    return dist(...pts) < 1 ? s : { ...s, pts };
  }
  if (s.type === 'text') {
    if (key === 'size') return { ...s, size: clamp(value, ...SKETCH_SIZE.text) };
    if (key === 'rot') return { ...s, rot: wrap360(value) };
  }
  if (key === 'x') return moveSketch(s, value - m.x, 0);
  if (key === 'y') return moveSketch(s, 0, value - m.y);
  if (m[key] < 0.01) return s; // a straight line has no width to stretch
  const k = clamp(value, 1, 2 * HALF) / m[key], cx = m.x, cy = m.y;
  const wide = { ...s, pts: s.pts.map((p) => (key === 'w' ? { x: cx + (p.x - cx) * k, y: p.y } : { x: p.x, y: cy + (p.y - cy) * k })) };
  return moveSketch(wide, 0, 0);
}

/** A new shape to start from when someone wants to type instead of draw. */
export function newSketch(type, taken, style) {
  let at = 0; const used = (n) => taken.some((s) => s.type === type && Math.abs(measureSketch(s)[type === 'arrow' ? 'y1' : 'y'] + n) < 0.01);
  while (used(at) && at < 60) at += 6;
  const p = (x, y) => ({ x, y: y - at });
  const pts = { arrow: [p(-12, 0), p(12, 0)], box: [p(-12, 12), p(12, -12)], text: [p(0, 0)] }[type];
  return { type, ...style, pts };
}

/** Reads a typed color such as #F2C230, f2c230 or #fc3. Returns null if it is not one. */
export function readColor(text) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text).trim()); if (!m) return null;
  const v = m[1].toLowerCase();
  return `#${v.length === 3 ? [...v].map((c) => c + c).join('') : v}`;
}

/** What to show beside the pointer while a shape is being drawn. */
export function sketchLabel(s) {
  const m = measureSketch(s), n = (v) => round(v, 1);
  if (s.type === 'arrow') return `${n(m.length)} in at ${Math.round(m.angle) % 360}°`;
  if (s.type === 'text') return `${n(m.size)} in tall`;
  return `${n(m.w)} × ${n(m.d)} in`;
}
