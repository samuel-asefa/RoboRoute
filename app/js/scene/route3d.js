// The route on the field: driven path, planned path, waypoints, handles, sketches.
import * as T from '../../vendor/three.min.js';
import { HALF, headingVec, footprint, sampleBezier, DEG } from '../core/geometry.js';
import { sketchBounds, corners, ruler } from '../core/sketch.js';
import { toWorld } from './stage.js';
import { canvas } from './materials.js';

export const PATH = { slow: '#1c7a4a', fast: '#5bf09a', flat: '#3ddc84', hit: '#ff5a4f', plan: '#ffffff', log: '#ff9d2e', partner: '#c9d2d9' };
const basic = (color, opacity = 1, over = false) => new T.MeshBasicMaterial({ color, transparent: opacity < 1 || over, opacity, toneMapped: false, depthWrite: false, depthTest: !over, side: T.DoubleSide });

function ribbon(points, width, colorAt) {
  const n = points.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 6), col = new Float32Array(n * 6), idx = [];
  const c = new T.Color();
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const w = width / 2;
    pos.set([points[i].x - dy * w, 0, -(points[i].y + dx * w), points[i].x + dy * w, 0, -(points[i].y - dx * w)], i * 6);
    c.set(colorAt(points[i], i)); c.toArray(col, i * 6); c.toArray(col, i * 6 + 3);
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}

const discGeo = new T.PlaneGeometry(6, 6).rotateX(-Math.PI / 2);
const dotGeo = new T.CircleGeometry(1.5, 32).rotateX(-Math.PI / 2);
const diamondGeo = new T.CircleGeometry(1.15, 4).rotateX(-Math.PI / 2);
const knobGeo = new T.CircleGeometry(1.15, 28).rotateX(-Math.PI / 2);
const knobRim = new T.RingGeometry(1.15, 1.5, 28).rotateX(-Math.PI / 2);

export class Route3D {
  constructor() {
    this.group = new T.Group();
    this.path = new T.Group(); this.marks = new T.Group(); this.handles = new T.Group(); this.extra = new T.Group(); this.live = new T.Group();
    this.group.add(this.path, this.extra, this.marks, this.handles, this.live);
    this.floorLayers();
    this.materials = {};
  }
  mat(key, make) { return (this.materials[key] ||= make()); }

  floorLayers() {
    const layer = (px, up, opacity) => {
      const c = canvas(px, px), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
      const m = new T.Mesh(new T.PlaneGeometry(HALF * 2, HALF * 2), new T.MeshBasicMaterial({ map: t, transparent: true, opacity, depthWrite: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = up; m.renderOrder = 1; m.visible = false;
      this.group.add(m);
      return { c, t, m, k: px / (HALF * 2) };
    };
    this.sweep = layer(1024, 0.05, 0.2);
    this.sketch = layer(2048, 0.09, 1);
    this.sketch.m.renderOrder = 2;
  }

  clear(g) { for (const o of [...g.children]) { g.remove(o); if (o.userData.own) o.geometry.dispose(); } }
  add(g, geo, mat, up = 0.2, order = 3, own = true) {
    if (!geo) return null;
    const m = new T.Mesh(geo, mat); m.position.y = up; m.renderOrder = order; m.userData.own = own; m.frustumCulled = false;
    g.add(m); return m;
  }

  /** The path the robot will actually take. */
  setPath(sim, zones, { speed = true, dim = false } = {}) {
    this.clear(this.path);
    const pts = [], n = sim.t.length;
    let last = null;
    for (let i = 0; i < n; i++) {
      const p = { x: sim.x[i], y: sim.y[i], v: Math.abs(sim.v[i]), t: sim.t[i] };
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.35) continue;
      pts.push(p); last = p;
    }
    this.pathPoints = pts;
    const a = new T.Color(PATH.slow), b = new T.Color(PATH.fast), hit = new T.Color(PATH.hit), flat = new T.Color(PATH.flat), tmp = new T.Color();
    const bad = (t) => zones.some((z) => !z.o.soft && t >= z.t0 - 0.03 && t <= z.t1 + 0.03);
    const color = (p) => (bad(p.t) ? hit : speed ? tmp.copy(a).lerp(b, Math.min(1, p.v / sim.top) ** 0.8) : flat);
    const geo = ribbon(pts, 1.15, color);
    if (!geo) return;
    const mk = (key, o) => this.mat(key, () => new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, depthWrite: false, side: T.DoubleSide, ...o }));
    this.add(this.path, ribbon(pts, 1.75, () => '#0d2016'), this.mat('edge', () => basic('#0a1a12', 0.5)), 0.14, 3);
    this.add(this.path, geo, mk('path', { opacity: 1 }), 0.17, 4).material.opacity = dim ? 0.45 : 1;
    this.add(this.path, geo, mk('pathOver', { opacity: 0.32, depthTest: false }), 0.17, 9, false);
  }

  /** Where the robot sweeps, drawn flat so overlaps do not darken. */
  setSweep(sim, robot, show) {
    const { c, t, m, k } = this.sweep, g = c.getContext('2d');
    m.visible = show;
    if (!show) return;
    g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#5bf09a';
    for (let i = 0; i < sim.t.length; i += 4) {
      const f = footprint({ x: sim.x[i], y: sim.y[i], h: sim.h[i] }, robot.width, robot.length);
      g.beginPath(); f.forEach((p, j) => (j ? g.lineTo((p.x + HALF) * k, (HALF - p.y) * k) : g.moveTo((p.x + HALF) * k, (HALF - p.y) * k))); g.fill();
    }
    t.needsUpdate = true;
  }

  dashed(points, color, opacity, width = 0.32, dash = 2.1, gap = 1.7) {
    const geos = [];
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-6) continue;
      let s = 0;
      while (s < l) {
        const ph = acc % (dash + gap), on = ph < dash, rest = Math.min(l - s, (on ? dash : dash + gap) - ph);
        if (on) { const p = (q) => ({ x: a.x + (b.x - a.x) * q / l, y: a.y + (b.y - a.y) * q / l }); geos.push(ribbon([p(s), p(s + rest)], width, () => color)); }
        s += Math.max(rest, 1e-3); acc += Math.max(rest, 1e-3);
      }
    }
    return geos.length ? this.add(this.marks, T.mergeGeometries(geos), basic(color, opacity), 0.12, 2) : null;
  }

  outline(pose, w, l, color, opacity, group = this.marks, thick = 0.35) {
    const f = footprint(pose, w, l); f.push(f[0]);
    const geos = [];
    for (let i = 1; i < f.length; i++) geos.push(ribbon([f[i - 1], f[i]], thick, () => color));
    return this.add(group, T.mergeGeometries(geos), basic(color, opacity, false), 0.2, 4);
  }

  /** Waypoints, the plan, and the edit handles for the selected step. */
  setMarks(routine, poses, robot, { selected, hover, ghosts, events, alliance }) {
    this.clear(this.marks); this.clear(this.handles);
    const accent = '#3ddc84';
    routine.steps.forEach((s, i) => {
      const { from, to } = poses[i];
      if (s.type === 'move' || s.type === 'pose') this.dashed([from, to], '#ffffff', 0.4);
      if (s.type === 'curve') this.dashed(sampleBezier(from, s.c1, s.c2, s, 3), '#ffffff', 0.4);
      if (s.type === 'face') { this.dashed([from, s], '#ffffff', selected === i ? 0.7 : 0.2, 0.22, 1, 1.4); if (selected === i) this.knob(s, 'aim', accent); }
      if (ghosts && (s.type === 'move' || s.type === 'pose' || s.type === 'curve')) this.outline(to, robot.width, robot.length, '#ffffff', 0.32, this.marks, 0.24);
    });
    this.pucks = []; this.discs = [];
    // Numbered discs lie on the field, so the robot and goals can cover them.
    const puck = (pose, text, on, hot, color) => {
      const p = toWorld(pose.x, pose.y);
      const m = this.add(this.marks, discGeo, this.discMat(text, on ? 'on' : hot ? 'hot' : 'off', color), 0, on || hot ? 10 : 6, false);
      m.position.set(p.x, 0.27, p.z); this.pucks.push(m); this.discs.push(m);
    };
    puck(routine.start, 'start', selected === -1, hover === -1, alliance === 'blue' ? '#1279bd' : '#c8202f');
    routine.steps.forEach((s, i) => {
      if (s.type === 'move' || s.type === 'pose' || s.type === 'curve') puck(poses[i].to, String(i + 1), selected === i, hover === i);
    });
    for (const e of events || []) if (e.marker && e.at) {
      const p = toWorld(e.at.x, e.at.y), m = this.add(this.marks, diamondGeo, this.mat('diamond', () => basic('#f2c230')), 0, 6, false);
      m.position.set(p.x, 0.25, p.z); this.pucks.push(m);
    }
    if (selected === null || selected === undefined) return;
    const s = selected === -1 ? null : routine.steps[selected];
    if (selected !== -1 && !s) return;
    const pose = selected === -1 ? routine.start : poses[selected].to;
    if (selected === -1 || ['move', 'pose', 'curve', 'turn', 'swing'].includes(s.type)) this.outline(pose, robot.width, robot.length, accent, 0.95, this.handles, 0.4);
    if (selected === -1 || ['pose', 'turn', 'swing'].includes(s.type)) {
      const d = this.headingReach(robot), v = headingVec(pose.h);
      const tip = { x: pose.x + v.x * d, y: pose.y + v.y * d };
      this.add(this.handles, ribbon([pose, tip], 0.35, () => accent), basic(accent, 1, true), 0.24, 9);
      this.knob(tip, 'heading', accent);
    }
    if (s?.type === 'curve') {
      const { from } = poses[selected];
      for (const [a, b] of [[from, s.c1], [s, s.c2]]) this.add(this.handles, ribbon([a, b], 0.28, () => '#ffffff'), basic('#ffffff', 0.85, true), 0.24, 9);
      this.knob(s.c1, 'c1', accent); this.knob(s.c2, 'c2', accent);
    }
  }
  /** One texture per number and state, kept for the life of the page. */
  discMat(text, mode, color = '#ffffff') {
    return this.mat(`d${text}${mode}${color}`, () => {
      const c = canvas(192, 192), g = c.getContext('2d'), on = mode === 'on', start = text === 'start';
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 3;
      g.fillStyle = on ? '#12a150' : start ? color : '#ffffff';
      g.beginPath(); g.arc(96, 96, mode === 'off' ? 62 : 72, 0, 7); g.fill();
      g.shadowColor = 'transparent';
      if (on || start || mode === 'hot') { g.lineWidth = 11; g.strokeStyle = mode === 'hot' && !start ? '#12a150' : '#ffffff'; g.stroke(); }
      g.fillStyle = on || start ? '#ffffff' : '#14171a';
      if (start) { g.beginPath(); g.roundRect(72, 72, 48, 48, 8); g.fill(); } else {
        g.font = `700 ${text.length > 1 ? 76 : 88}px Gabarito, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 96, 102);
      }
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
      return new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, depthTest: !on, toneMapped: false });
    });
  }
  /** Keeps points and knobs a steady size as you zoom, with numbers upright. */
  setScale(span, az = 0) {
    const k = Math.min(1.25, Math.max(0.3, span / 150));
    for (const m of this.pucks || []) m.scale.setScalar(k);
    for (const m of this.discs || []) m.rotation.y = -az * DEG;
    for (const m of [...this.handles.children, ...this.live.children]) if (m.userData.name) m.scale.setScalar(k);
  }
  headingReach(robot) { return robot.length / 2 + 5; }
  knob(p, name, color) {
    const w = toWorld(p.x, p.y);
    for (const [g, c] of [[knobRim, '#ffffff'], [knobGeo, color]]) { const m = this.add(this.handles, g, this.mat(`k${c}`, () => basic(c, 1, true)), 0, 12, false); m.position.set(w.x, 0.3, w.z); m.userData.name = name; }
  }

  /** A real odometry log and a partner's route, when loaded. */
  setExtras({ log, partner }) {
    this.clear(this.extra);
    if (log?.length > 1) this.add(this.extra, ribbon(thin(log), 0.85, () => PATH.log), basic(PATH.log, 1), 0.19, 5);
    if (partner) this.add(this.extra, ribbon(thin(partner.x.map((x, i) => ({ x, y: partner.y[i] }))), 0.7, () => PATH.partner), basic(PATH.partner, 0.75), 0.13, 3);
  }

  /** Short-lived feedback under the pointer: ghost point, measuring line. */
  setLive({ ghost, measure, robot } = {}) {
    this.clear(this.live);
    if (ghost) {
      if (ghost.from) this.add(this.live, ribbon([ghost.from, ghost], 0.45, () => '#5bf09a'), basic('#5bf09a', 0.8, true), 0.22, 9);
      if (ghost.h !== undefined && robot) this.outline(ghost, robot.width, robot.length, '#5bf09a', 0.9, this.live);
      const p = toWorld(ghost.x, ghost.y), d = this.add(this.live, dotGeo, this.mat('puckOn', () => basic('#3ddc84', 1, true)), 0, 11, false); d.position.set(p.x, 0.27, p.z); d.userData.name = 'ghost';
    }
    if (measure?.length === 2) {
      this.add(this.live, ribbon(measure, 0.5, () => '#ffffff'), basic('#ffffff', 1, true), 0.25, 11);
      for (const q of measure) { const p = toWorld(q.x, q.y), d = this.add(this.live, knobRim, this.mat('k#ffffff', () => basic('#ffffff', 1, true)), 0, 12, false); d.position.set(p.x, 0.28, p.z); }
    }
  }

  drawSketches(list, visible, selectedId, draft) {
    const { c, t, m, k } = this.sketch, g = c.getContext('2d');
    const all = draft ? [...list, draft] : list;
    m.visible = visible && all.length > 0;
    if (!m.visible) return;
    g.clearRect(0, 0, c.width, c.height);
    const X = (p) => (p.x + HALF) * k, Y = (p) => (HALF - p.y) * k;
    for (const s of all) paintSketch(g, s, X, Y, k);
    const sel = all.find((s) => s.id === selectedId);
    if (sel) {
      const b = sketchBounds(sel);
      g.save(); g.strokeStyle = '#5bf09a'; g.lineWidth = 0.35 * k; g.setLineDash([k, k * 0.8]);
      g.strokeRect(X({ x: b.x0 }), Y({ y: b.y1 }), (b.x1 - b.x0) * k, (b.y1 - b.y0) * k); g.setLineDash([]);
      g.fillStyle = '#fff';
      for (const [x, y] of corners(b)) { g.beginPath(); g.arc(X({ x }), Y({ y }), 0.95 * k, 0, 7); g.fill(); g.stroke(); }
      g.restore();
    }
    t.needsUpdate = true;
  }
}
const thin = (pts) => pts.filter((p, i, a) => { if (!i) { thin.last = p; return true; } if (Math.hypot(p.x - thin.last.x, p.y - thin.last.y) < 0.4) return false; thin.last = p; return true; });

const FACE = '700 100px Gabarito, "Avenir Next", system-ui, sans-serif';
const probe = document.createElement('canvas').getContext('2d');
ruler.width = (text, size) => { probe.font = FACE; return probe.measureText(text).width / 100 * size; };
const light = (hex) => { const n = parseInt(hex.slice(1), 16); return (n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11 > 90; };

export function paintSketch(g, s, X, Y, k) {
  g.save();
  g.strokeStyle = g.fillStyle = s.color; g.lineWidth = s.size * k; g.lineCap = g.lineJoin = 'round';
  const P = s.pts;
  if (s.type === 'text') {
    const q = s.size * k / 100; // drawn at one size and scaled, so the measured width always matches
    g.translate(X(P[0]), Y(P[0])); g.rotate((s.rot || 0) * DEG); g.scale(q, q);
    g.font = FACE; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 14; g.strokeStyle = light(s.color) ? 'rgba(20, 23, 26, .55)' : 'rgba(255, 255, 255, .7)';
    g.strokeText(s.text, 0, 6); g.fillText(s.text, 0, 6);
  } else if (s.type === 'box' && P.length > 1) {
    g.strokeRect(Math.min(X(P[0]), X(P[1])), Math.min(Y(P[0]), Y(P[1])), Math.abs(X(P[1]) - X(P[0])), Math.abs(Y(P[1]) - Y(P[0])));
  } else if (s.type === 'arrow' && P.length > 1) {
    const [a, b] = [P[0], P[1]], an = Math.atan2(Y(b) - Y(a), X(b) - X(a)), h = Math.max(2.4, s.size * 3.4) * k;
    g.beginPath(); g.moveTo(X(a), Y(a)); g.lineTo(X(b), Y(b));
    for (const d of [-1, 1]) { g.moveTo(X(b), Y(b)); g.lineTo(X(b) - h * Math.cos(an + d * 0.5), Y(b) - h * Math.sin(an + d * 0.5)); }
    g.stroke();
  } else if (P.length === 1) { g.beginPath(); g.arc(X(P[0]), Y(P[0]), s.size * k / 2, 0, 7); g.fill(); } else {
    g.beginPath(); g.moveTo(X(P[0]), Y(P[0]));
    for (let i = 1; i < P.length - 1; i++) g.quadraticCurveTo(X(P[i]), Y(P[i]), (X(P[i]) + X(P[i + 1])) / 2, (Y(P[i]) + Y(P[i + 1])) / 2);
    g.lineTo(X(P.at(-1)), Y(P.at(-1))); g.stroke();
  }
  g.restore();
}
