// Routine and robot data, plus the edits that transform them.
import { fieldById, transformPoint } from './fields.js';
import { SKETCH_TYPES, SKETCH_SIZE, LABEL_MAX } from './sketch.js';
import { wrap360, wrap180, headingTo, headingVec, dist, lerp, round, clamp, HALF } from './geometry.js';

let seq = 0;
export const uid = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const CARTRIDGES = { red: 100, green: 200, blue: 600 };

export function defaultRobot() {
  return {
    team: '1234A', width: 14, length: 15, height: 13, weight: 14,
    motors: 6, cartridge: 'blue', motorGear: 36, wheelGear: 48, wheel: 3.25, wheelsPerSide: 3, track: 12.5,
    traction: false,
    lateral: { kP: 10, kI: 0, kD: 55, windup: 3, slew: 20, smallErr: 1, smallT: 100, largeErr: 3, largeT: 500 },
    angular: { kP: 2, kI: 0, kD: 16, windup: 3, slew: 0, smallErr: 1, smallT: 100, largeErr: 3, largeT: 500 },
    mechanisms: [
      { id: 'intake-in', name: 'Intake in', anim: 'intake-on', pros: 'intake.move(127);', vex: 'intake.spin(forward, 12, volt);' },
      { id: 'intake-off', name: 'Intake stop', anim: 'intake-off', pros: 'intake.move(0);', vex: 'intake.stop();' },
      { id: 'lift-up', name: 'Lift up', anim: 'lift-up', pros: 'lift.move_absolute(700, 100);', vex: 'lift.spinToPosition(700, degrees, false);' },
      { id: 'lift-down', name: 'Lift down', anim: 'lift-down', pros: 'lift.move_absolute(0, 100);', vex: 'lift.spinToPosition(0, degrees, false);' },
      { id: 'claw-open', name: 'Claw open', anim: 'claw-open', pros: 'claw.set_value(true);', vex: 'claw.set(true);' },
      { id: 'claw-close', name: 'Claw close', anim: 'claw-close', pros: 'claw.set_value(false);', vex: 'claw.set(false);' },
    ],
  };
}

export const wheelRpm = (r) => CARTRIDGES[r.cartridge] * r.motorGear / r.wheelGear;
export const topSpeed = (r) => wheelRpm(r) * Math.PI * r.wheel / 60;

export const STEP_TYPES = {
  move: { label: 'Drive to point', short: 'Drive', moves: true },
  pose: { label: 'Drive to pose', short: 'Pose', moves: true },
  curve: { label: 'Follow curve', short: 'Curve', moves: true },
  turn: { label: 'Turn to heading', short: 'Turn' },
  face: { label: 'Face a point', short: 'Face' },
  swing: { label: 'Swing to heading', short: 'Swing' },
  action: { label: 'Run a mechanism', short: 'Action' },
  wait: { label: 'Wait', short: 'Wait' },
};

const MOTION = { maxSpeed: 127, minSpeed: 0, earlyExit: 0, timeout: null, reverse: false, markers: [] };
export function makeStep(type, props = {}) {
  const base = { id: uid(), type, note: '' };
  const kind = {
    move: { ...MOTION, x: 0, y: 0 },
    pose: { ...MOTION, x: 0, y: 0, h: 0, lead: 0.6, drift: 0 },
    curve: { ...MOTION, x: 0, y: 0, c1: { x: 0, y: 0 }, c2: { x: 0, y: 0 }, lookahead: 12 },
    turn: { ...MOTION, h: 0, dir: 'auto' },
    face: { ...MOTION, x: 0, y: 0, dir: 'auto' },
    swing: { ...MOTION, h: 0, lock: 'left', dir: 'auto' },
    action: { mech: 'intake-in', wait: 0, result: null },
    wait: { ms: 250 },
  }[type];
  return { ...base, ...structuredClone(kind), ...props, id: props.id || base.id };
}

export function makeRoutine(fieldId = 'override-match', props = {}) {
  const field = fieldById(fieldId);
  const alliance = props.alliance || 'red';
  return {
    id: uid(), name: 'New route', fieldId, alliance, start: { ...field.starts[alliance] },
    steps: [], sketches: [], notes: '', updated: Date.now(), ...props,
  };
}

/**
 * Where the robot should be after each step if every motion lands exactly.
 * Returns one entry per step: { from, to } poses.
 */
export function plannedPoses(routine, robot = { track: 12.5 }) {
  let pose = { ...routine.start };
  return routine.steps.map((s) => {
    const from = pose;
    let to = { ...pose };
    if (s.type === 'move') {
      const d = dist(from, s);
      to = { x: s.x, y: s.y, h: d < 0.5 ? from.h : wrap360(headingTo(from, s) + (s.reverse ? 180 : 0)) };
    } else if (s.type === 'pose') {
      to = { x: s.x, y: s.y, h: wrap360(s.h) };
    } else if (s.type === 'curve') {
      const tail = dist(s.c2, s) > 0.2 ? s.c2 : from;
      to = { x: s.x, y: s.y, h: wrap360(headingTo(tail, s) + (s.reverse ? 180 : 0)) };
    } else if (s.type === 'turn') {
      to.h = wrap360(s.h);
    } else if (s.type === 'face') {
      to.h = wrap360(headingTo(from, s) + (s.reverse ? 180 : 0));
    } else if (s.type === 'swing') {
      const side = s.lock === 'left' ? -1 : 1;
      const f0 = headingVec(from.h), f1 = headingVec(s.h);
      const k = side * robot.track / 2;
      const pivot = { x: from.x + f0.y * k, y: from.y - f0.x * k };
      to = { x: pivot.x - f1.y * k, y: pivot.y + f1.x * k, h: wrap360(s.h) };
    }
    pose = to;
    return { from, to };
  });
}

/** Handles that leave `from` along its heading and arrive smoothly at `end`. */
export function autoControls(from, end, reverse = false) {
  const d = dist(from, end) * 0.38;
  const v = headingVec(from.h + (reverse ? 180 : 0));
  const c1 = { x: from.x + v.x * d, y: from.y + v.y * d };
  const c2 = { x: lerp(end.x, c1.x, 0.45), y: lerp(end.y, c1.y, 0.45) };
  return { c1, c2 };
}

const swapLock = (l) => (l === 'left' ? 'right' : 'left');
const swapDir = (d) => ({ cw: 'ccw', ccw: 'cw' }[d] || d);

/** Applies a field symmetry to a whole routine. `alliance` flips when asked. */
export function transformRoutine(routine, how, changeAlliance) {
  const pt = (p) => { const q = transformPoint({ h: 0, ...p }, how); return { x: round(q.x, 3), y: round(q.y, 3) }; };
  const hd = (h) => round(wrap360(transformPoint({ x: 0, y: 0, h }, how).h), 3);
  const { flips } = transformPoint({ x: 0, y: 0, h: 0 }, how);
  const field = fieldById(routine.fieldId);
  const r = structuredClone(routine);
  r.start = { ...pt(r.start), h: hd(r.start.h) };
  if (changeAlliance) r.alliance = r.alliance === 'red' ? 'blue' : 'red';
  for (const s of r.steps) {
    if ('x' in s) Object.assign(s, pt(s));
    if (s.c1) { s.c1 = pt(s.c1); s.c2 = pt(s.c2); }
    if ('h' in s) s.h = hd(s.h);
    if (flips && s.lock) s.lock = swapLock(s.lock);
    if (flips && s.dir) s.dir = swapDir(s.dir);
    if (s.result?.goal) {
      const g = field.goals.find((q) => q.id === s.result.goal);
      if (g) {
        const p = pt(g);
        const match = field.goals.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 2);
        if (match) s.result.goal = match.id;
      }
    }
    if (s.result?.type === 'toggle') s.result.quadrant = mapQuadrant(s.result.quadrant, how);
  }
  r.sketches = r.sketches.map((k) => ({ ...k, pts: k.pts.map(pt) }));
  return r;
}
function mapQuadrant(q, how) {
  const maps = {
    rotate: { left: 'right', right: 'left', top: 'bottom', bottom: 'top' },
    diagonal: { left: 'bottom', bottom: 'left', top: 'right', right: 'top' },
    flip: { left: 'right', right: 'left' }, horizontal: { top: 'bottom', bottom: 'top' },
  };
  return maps[how]?.[q] || q;
}

const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const pointIn = (p, d = { x: 0, y: 0 }) => ({ x: clamp(num(p?.x, d.x), -HALF, HALF), y: clamp(num(p?.y, d.y), -HALF, HALF) });

/** Reads anything a person might load: v4 files, v3 `{points, drawings}` files, or a bare v3 point list. */
export function parseRoutine(data) {
  if (Array.isArray(data)) return fromV3({ points: data });
  if (!data || typeof data !== 'object') throw new Error('That file is not a RoboRoute route.');
  if (data.points || data.drawings) return fromV3(data);
  const src = data.routine || data;
  if (!src.start || !Array.isArray(src.steps)) throw new Error('That file is not a RoboRoute route.');
  const r = makeRoutine(fieldById(src.fieldId).id, { alliance: src.alliance === 'blue' ? 'blue' : 'red' });
  r.name = String(src.name || 'Imported route').slice(0, 80);
  r.notes = String(src.notes || '').slice(0, 4000);
  r.start = { ...pointIn(src.start), h: wrap360(num(src.start.h, 0)) };
  r.steps = src.steps.filter((s) => s && Object.hasOwn(STEP_TYPES, s.type)).slice(0, 200).map(cleanStep);
  r.sketches = (Array.isArray(src.sketches) ? src.sketches : []).map(cleanSketch).filter(Boolean);
  return r;
}

function cleanStep(s) {
  const base = makeStep(s.type);
  const out = { ...base };
  for (const [k, v] of Object.entries(base)) {
    if (k === 'id' || k === 'type' || !(k in s)) continue;
    if (typeof v === 'number') out[k] = num(s[k], v);
    else if (typeof v === 'boolean') out[k] = !!s[k];
    else if (typeof v === 'string') out[k] = String(s[k]).slice(0, 200);
  }
  if ('timeout' in base) out.timeout = s.timeout == null ? null : clamp(num(s.timeout, 2000), 50, 60000);
  if ('x' in base) Object.assign(out, pointIn(s));
  if (base.c1) { out.c1 = pointIn(s.c1); out.c2 = pointIn(s.c2); }
  if (base.markers) {
    out.markers = (Array.isArray(s.markers) ? s.markers : []).slice(0, 12)
      .map((m) => ({ id: uid(), at: Math.max(0, num(m.at, 0)), mech: String(m.mech || '').slice(0, 60) }));
  }
  if (s.type === 'action') {
    const q = s.result;
    if (q?.type === 'place') out.result = { type: 'place', goal: String(q.goal).slice(0, 20), own: clamp(num(q.own, 1), 0, 9), yellow: clamp(num(q.yellow, 0), 0, 9) };
    else if (q?.type === 'toggle') out.result = { type: 'toggle', quadrant: String(q.quadrant).slice(0, 10) };
  }
  return out;
}

const HEX = /^#[0-9a-f]{6}$/i;
function cleanSketch(k) {
  if (!k || !Array.isArray(k.pts) || !k.pts.length) return null;
  const type = k.type in SKETCH_TYPES && (k.pts.length > 1 || k.type === 'text') ? k.type : 'pen', words = String(k.text ?? '').trim().slice(0, LABEL_MAX);
  if (type === 'text' && !words) return null;
  return {
    id: uid(), type, color: HEX.test(k.color) ? k.color : '#ffffff',
    size: type === 'text' ? clamp(num(k.size, 5), ...SKETCH_SIZE.text) : clamp(num(k.size, 0.7), ...SKETCH_SIZE.line),
    pts: k.pts.slice(0, type === 'pen' ? 4000 : type === 'text' ? 1 : 2).map((p) => pointIn(p)),
    ...(type === 'text' ? { text: words, rot: wrap360(num(k.rot, 0)) } : {}),
  };
}

function fromV3(data) {
  const pts = (Array.isArray(data.points) ? data.points : []).map((p) => ({ ...pointIn(p), h: wrap360(num(p.heading, 0)) }));
  const r = makeRoutine('override-match', { name: 'Imported v3 route' });
  if (pts.length) {
    r.start = pts[0];
    r.steps = pts.slice(1).map((p) => makeStep('pose', p));
  }
  const toIn = (p) => pointIn({ x: -72 + p.x * 0.18, y: 72 - p.y * 0.18 }); // v3 drew on an 800 px, 144 in canvas
  r.sketches = (Array.isArray(data.drawings) ? data.drawings : []).map((d) => cleanSketch({
    type: { normal: 'pen', square: 'box', arrow: 'arrow' }[d.type], color: d.color, size: num(d.size, 4) * 0.18,
    pts: d.type === 'normal' ? (d.points || []).map(toIn) : [toIn({ x: d.x1, y: d.y1 }), toIn({ x: d.x2, y: d.y2 })],
  })).filter(Boolean);
  return r;
}

export function cleanRobot(src) {
  const d = defaultRobot();
  if (!src || typeof src !== 'object') return d;
  const lim = { width: [4, 24], length: [4, 24], height: [4, 50], weight: [2, 40], motors: [2, 8], motorGear: [6, 120], wheelGear: [6, 120], wheel: [1.5, 6], wheelsPerSide: [2, 5], track: [4, 22] };
  for (const [k, [lo, hi]] of Object.entries(lim)) d[k] = clamp(num(src[k], d[k]), lo, hi);
  d.team = String(src.team ?? d.team).slice(0, 8).toUpperCase();
  d.cartridge = CARTRIDGES[src.cartridge] ? src.cartridge : d.cartridge;
  d.traction = !!src.traction;
  for (const g of ['lateral', 'angular']) for (const k of Object.keys(d[g])) d[g][k] = Math.max(0, num(src[g]?.[k], d[g][k]));
  if (Array.isArray(src.mechanisms)) {
    d.mechanisms = src.mechanisms.slice(0, 30).map((m) => ({
      id: String(m.id || uid()).slice(0, 40), name: String(m.name || 'Mechanism').slice(0, 40), anim: String(m.anim || 'none').slice(0, 20),
      pros: String(m.pros || '').slice(0, 600), vex: String(m.vex || '').slice(0, 600),
    }));
  }
  return d;
}

export { wrap180 };
