// Field geometry. Units are inches and degrees.
// Convention (LemLib, EZ-Template and JAR odometry): origin at field center,
// +x right, +y away from the audience, heading 0 along +y, clockwise positive.

export const DEG = Math.PI / 180;
export const HALF = 70.25; // half of the 140.5 in inside wall-to-wall width

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, p = 1) => {
  const k = 10 ** p;
  const r = Math.round(v * k) / k;
  return Object.is(r, -0) ? 0 : r;
};
export const wrap360 = (a) => ((a % 360) + 360) % 360;
export const wrap180 = (a) => {
  const w = wrap360(a);
  return w > 180 ? w - 360 : w;
};
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const headingVec = (h) => ({ x: Math.sin(h * DEG), y: Math.cos(h * DEG) });
export const headingTo = (a, b) => wrap360(Math.atan2(b.x - a.x, b.y - a.y) / DEG);
export const lerpAngle = (a, b, t) => wrap360(a + wrap180(b - a) * t);

export function bezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** Evenly spaced points along a cubic. */
export function sampleBezier(p0, p1, p2, p3, spacing = 2) {
  const raw = [];
  const n = 120;
  for (let i = 0; i <= n; i++) raw.push(bezier(p0, p1, p2, p3, i / n));
  return resample(raw, spacing);
}

export function resample(raw, spacing) {
  const len = polylineLength(raw);
  if (len < 1e-6) return [raw[0], raw[raw.length - 1]];
  const n = Math.max(1, Math.round(len / spacing));
  const out = [{ ...raw[0] }];
  let target = len / n, acc = 0;
  for (let i = 1; i < raw.length && out.length < n; i++) {
    const seg = dist(raw[i - 1], raw[i]);
    while (acc + seg >= target && out.length < n) {
      const t = seg === 0 ? 0 : (target - acc) / seg;
      out.push({ x: lerp(raw[i - 1].x, raw[i].x, t), y: lerp(raw[i - 1].y, raw[i].y, t) });
      target += len / n;
    }
    acc += seg;
  }
  out.push({ ...raw[raw.length - 1] });
  return out;
}

export function polylineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

/** Corners of a robot centered on `pose`, clockwise from front-left. */
export function footprint(pose, w, l) {
  const f = headingVec(pose.h);
  const r = { x: f.y, y: -f.x };
  const at = (a, b) => ({ x: pose.x + f.x * a + r.x * b, y: pose.y + f.y * a + r.y * b });
  return [at(l / 2, -w / 2), at(l / 2, w / 2), at(-l / 2, w / 2), at(-l / 2, -w / 2)];
}

export function rectPoly(cx, cy, w, h, angle = 0) {
  const c = Math.cos(angle * DEG), s = Math.sin(angle * DEG);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c }));
}

/** Point in robot space: `f` inches ahead of center, `r` inches to its right. */
export function toRobot(pose, p) {
  const f = headingVec(pose.h);
  const dx = p.x - pose.x, dy = p.y - pose.y;
  return { f: dx * f.x + dy * f.y, r: dx * f.y - dy * f.x };
}

/** Distance from a robot's footprint to a point. Zero when the point is inside. */
export function distToFootprint(pose, w, l, p) {
  const q = toRobot(pose, p);
  return Math.hypot(Math.max(0, Math.abs(q.r) - w / 2), Math.max(0, Math.abs(q.f) - l / 2));
}

/** Convex polygon overlap by separating axes. */
export function polysOverlap(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = q.y - p.y, ny = p.x - q.x;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of a) { const d = v.x * nx + v.y * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const v of b) { const d = v.x * nx + v.y * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}

export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Cuts a cubic at the point nearest to `p`. The two halves trace the same line. `length` is along the first half. */
export function splitCurve(p0, c1, c2, p3, p) {
  let u = 0.5, bd = Infinity;
  for (let i = 1; i < 100; i++) { const d = dist(bezier(p0, c1, c2, p3, i / 100), p); if (d < bd) { bd = d; u = i / 100; } }
  const mix = (a, b) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  const a1 = mix(p0, c1), m = mix(c1, c2), b2 = mix(c2, p3), a2 = mix(a1, m), b1 = mix(m, b2), end = mix(a2, b1);
  let length = 0, last = p0;
  for (let i = 1; i <= 60; i++) { const q = bezier(p0, c1, c2, p3, u * i / 60); length += dist(last, q); last = q; }
  return { first: { ...end, c1: a1, c2: a2 }, second: { x: p3.x, y: p3.y, c1: b1, c2: b2 }, length };
}
