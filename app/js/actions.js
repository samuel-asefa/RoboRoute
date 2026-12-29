// Everything a person can do to a route, shared by the canvas, panels, menus and shortcuts.
import { state, derived, current, field, edit, emit, undo, addRoutine, removeRoutine, open, recompute, save } from './store.js';
import { makeStep, makeRoutine, plannedPoses, autoControls, transformRoutine, uid, STEP_TYPES } from './core/model.js';
import { clamp, round, wrap360, dist, headingTo, splitCurve, HALF } from './core/geometry.js';
import { QUADRANT_SIDE, overrideQuadrant } from './core/fields.js';
import { toast } from './ui/dom.js';

export const snapTo = (v, fine) => { const g = fine ? 0 : state.snap; return g ? Math.round(v / g) * g : round(v, 2); };
export const snapPoint = (p, fine) => ({ x: clamp(snapTo(p.x, fine), -HALF, HALF), y: clamp(snapTo(p.y, fine), -HALF, HALF) });

export function select(i, { seek = false, tab = true } = {}) {
  const n = current().steps.length;
  state.selected = i === null || i >= n ? null : i;
  if (tab && state.selected !== null) state.tab = 'step';
  if (seek && state.selected !== null) seekStep(state.selected);
  emit({ select: true });
}
export function seekStep(i) {
  const seg = derived.sim.segments.filter((s) => s.step === i).at(-1);
  seek(i === -1 ? 0 : seg ? seg.t1 : state.time);
}
export function seek(t) { state.playing = false; state.time = clamp(t, 0, derived.sim.total); emit({ time: true }); }
export function togglePlay() {
  if (!current().steps.length) return toast('Add a step first, then press play.');
  if (!state.playing && state.time >= derived.sim.total - 0.01) state.time = 0;
  state.playing = !state.playing;
  emit({ time: true });
}

/** New steps go after the selected one, or at the end. */
export const insertAt = () => (state.selected === null ? current().steps.length : state.selected + 1);
export function poseBefore(i) { return i <= 0 ? current().start : plannedPoses(current(), state.robot)[i - 1].to; }

export function insertStep(step, at = insertAt()) {
  edit((r) => { r.steps.splice(at, 0, step); state.selected = at; state.tab = 'step'; });
  emit({ select: true });
  seekStep(at);
  return at;
}
export function addStep(type) {
  const at = insertAt(), from = poseBefore(at), f = field();
  const ahead = (d) => { const a = from.h * Math.PI / 180; return snapPoint({ x: from.x + Math.sin(a) * d, y: from.y + Math.cos(a) * d }); };
  if (type === 'move') return insertStep(makeStep('move', ahead(24)), at);
  if (type === 'pose') return insertStep(makeStep('pose', { ...ahead(24), h: round(from.h) }), at);
  if (type === 'curve') { const p = ahead(30); return insertStep(makeStep('curve', { ...p, ...autoControls(from, p) }), at); }
  if (type === 'turn' || type === 'swing') return insertStep(makeStep(type, { h: round(wrap360(from.h + 90)) }), at);
  if (type === 'face') {
    const g = nearestGoal(from) || ahead(24);
    return insertStep(makeStep('face', { x: g.x, y: g.y }), at);
  }
  if (type === 'action') return insertStep(makeStep('action', { mech: state.robot.mechanisms[0]?.id || '' }), at);
  return insertStep(makeStep(type), at);
}
export function addAt(type, p, extra = {}) {
  const at = insertAt(), from = poseBefore(at);
  if (type === 'curve') {
    const c = autoControls(from, p);
    if (extra.h !== undefined) { const a = extra.h * Math.PI / 180, d = dist(from, p) * 0.38; c.c2 = { x: p.x - Math.sin(a) * d, y: p.y - Math.cos(a) * d }; }
    return insertStep(makeStep('curve', { ...p, ...c }), at);
  }
  return insertStep(makeStep(type, { ...p, ...extra }), at);
}

/** Splits the route where someone clicked on the path. A curve keeps its shape. */
export function insertOnPath(t, p) {
  const seg = derived.sim.segments.find((q) => t >= q.t0 && t <= q.t1 + 1e-6); if (!seg) return;
  const i = seg.step, s = current().steps[i];
  if (s.type !== 'curve') return insertStep(makeStep('move', { ...snapPoint(p), reverse: !!s.reverse }), i);
  const { first, second, length } = splitCurve(derived.poses[i].from, s.c1, s.c2, s, p);
  edit((r) => {
    const rest = r.steps[i], { id, note, markers, ...same } = rest;
    r.steps.splice(i, 0, makeStep('curve', { ...structuredClone(same), ...first, markers: markers.filter((k) => k.at <= length) }));
    Object.assign(rest, second, { markers: markers.filter((k) => k.at > length).map((k) => ({ ...k, at: round(k.at - length) })) });
    state.selected = i; state.tab = 'step';
  });
  emit({ select: true }); seekStep(i);
}

export function removeStep(i = state.selected) {
  if (i === null || i < 0) return;
  const label = describe(current().steps[i], i).title;
  edit((r) => {
    r.steps.splice(i, 1);
    state.selected = r.steps.length ? Math.min(i, r.steps.length - 1) : null;
  });
  emit({ select: true });
  return label;
}
export function duplicateStep(i = state.selected) {
  if (i === null || i < 0) return;
  const s = structuredClone(current().steps[i]); s.id = uid(); (s.markers || []).forEach((m) => { m.id = uid(); });
  insertStep(s, i + 1);
}
export function trimAfter(i = state.selected) {
  if (i === null) return;
  const n = current().steps.length - i - 1;
  if (n < 1) return;
  edit((r) => { r.steps.length = i + 1; });
  toast(`Removed ${n} step${n > 1 ? 's' : ''} after this one.`);
}
export function moveStep(from, to) {
  if (from === to || to < 0 || to >= current().steps.length) return;
  edit((r) => { const [s] = r.steps.splice(from, 1); r.steps.splice(to, 0, s); });
  const sel = state.selected;
  if (sel === from) state.selected = to; else if (sel !== null && sel >= 0) { if (from < sel && to >= sel) state.selected--; else if (from > sel && to <= sel) state.selected++; }
  emit({ select: true });
}
export function clearSteps() {
  if (!current().steps.length) return;
  edit((r) => { r.steps = []; }); state.selected = null; emit({ select: true });
  toast('Route cleared.', { action: 'Undo', run: undo });
}

/** Turns one drive step into another kind, keeping its target. */
export function changeType(i, type) {
  const s = current().steps[i];
  if (!s || s.type === type) return;
  const poses = derived.poses[i];
  edit((r) => {
    const keep = {};
    for (const k of ['id', 'note', 'maxSpeed', 'minSpeed', 'earlyExit', 'timeout', 'reverse', 'markers']) if (k in s) keep[k] = s[k];
    const p = 'x' in s ? { x: s.x, y: s.y } : { x: poses.to.x, y: poses.to.y };
    if (type === 'pose') Object.assign(keep, p, { h: round(poses.to.h) });
    else if (type === 'curve') Object.assign(keep, p, autoControls(poses.from, p, s.reverse));
    else if (type === 'move' || type === 'face') Object.assign(keep, p);
    else if (type === 'turn' || type === 'swing') Object.assign(keep, { h: round(poses.to.h) });
    r.steps[i] = makeStep(type, keep);
  });
  emit({ select: true });
}

/** Moves a point and carries the curve handles that belong to it. */
export function setPoint(i, p, merge = `pt${i}`) {
  edit((r) => {
    const s = i === -1 ? r.start : r.steps[i];
    const dx = p.x - s.x, dy = p.y - s.y;
    s.x = p.x; s.y = p.y;
    if (s.c2) { s.c2.x += dx; s.c2.y += dy; }
    if (i === -1 || STEP_TYPES[s.type].moves) {
      for (let k = i + 1; k < r.steps.length; k++) {
        const q = r.steps[k];
        if (q.c1) { q.c1.x += dx; q.c1.y += dy; }
        if (STEP_TYPES[q.type].moves) break;
      }
    }
  }, { merge });
}
export function setHeading(i, h, merge = `h${i}`) { edit((r) => { (i === -1 ? r.start : r.steps[i]).h = round(wrap360(h), 1); }, { merge }); }
export const headingOf = (i) => (i === -1 ? current().start.h : current().steps[i]?.h);
export const update = (i, props, merge) => edit((r) => Object.assign(r.steps[i], props), { merge });

/** Slides the start pose so the robot's nearest side touches the wall. */
export function snapStartToWall() {
  const { start } = current(), { width: w, length: l } = state.robot, a = start.h * Math.PI / 180;
  const ex = (Math.abs(Math.sin(a)) * l + Math.abs(Math.cos(a)) * w) / 2, ey = (Math.abs(Math.cos(a)) * l + Math.abs(Math.sin(a)) * w) / 2;
  const gapX = HALF - Math.abs(start.x) - ex, gapY = HALF - Math.abs(start.y) - ey;
  const p = { x: start.x, y: start.y };
  if (gapX <= gapY) p.x = Math.sign(start.x || -1) * round(HALF - ex, 2); else p.y = Math.sign(start.y || -1) * round(HALF - ey, 2);
  setPoint(-1, p, null);
}

// ------------------------------------------------------------------- routes
export function swapAlliance() {
  const f = field();
  edit((r) => Object.assign(r, transformRoutine(r, f.swap || 'rotate', true)));
  emit({ select: true });
  toast(`Moved to the ${current().alliance} side.`);
}
export function mirrorRoute() {
  const how = field().mirror; if (!how || how === 'none') return;
  edit((r) => Object.assign(r, transformRoutine(r, how, false)));
  emit({ select: true });
  toast('Mirrored to the other starting side.');
}
export function setField(id) {
  edit((r) => {
    const empty = !r.steps.length; r.fieldId = id;
    if (empty) r.start = { ...field().starts[r.alliance] };
    for (const s of r.steps) if (s.result && !(s.result.type === 'place' ? field().goals.some((g) => g.id === s.result.goal) : field().rules === 'override')) s.result = null;
  });
  emit({ field: true, route: true });
}
export function newRoute(fieldId = current().fieldId) { addRoutine(makeRoutine(fieldId, { alliance: current().alliance })); state.tool = 'move'; state.tab = 'step'; emit({ tool: true, select: true }); }
export function duplicateRoute(id = state.currentId) {
  const src = state.routines.find((r) => r.id === id), r = structuredClone(src);
  r.id = uid(); r.updated = Date.now(); r.name = `${src.name} copy`;
  addRoutine(r);
  toast('Copy opened.');
}
export function deleteRoute(id = state.currentId) {
  const { gone, i } = removeRoutine(id);
  toast(`Deleted “${gone.name}”.`, { action: 'Undo', run: () => { state.routines.splice(i, 0, gone); open(gone.id); } });
}
export function setPartner(id) { state.partnerId = id || null; recompute(); save(); emit({ route: true }); }

// ----------------------------------------------------------------- wording
export const fmt = (v, p = 1) => String(round(v, p)).replace('-', '−');
export function nearestGoal(p, within = Infinity) {
  let best = null, bd = within;
  for (const g of field().goals) { const d = dist(p, g); if (d < bd) { bd = d; best = g; } }
  return best;
}
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const QUAD = { left: 'left', bottom: 'bottom', right: 'right', top: 'top' };

/** One plain line for a step, as shown in lists. */
export function describe(s, i) {
  if (i === -1) { const st = current().start; return { title: 'Start', sub: `${fmt(st.x)}, ${fmt(st.y)} facing ${fmt(st.h, 0)}°`, icon: 'flag' }; }
  const at = `${fmt(s.x)}, ${fmt(s.y)}`, back = s.reverse ? 'Back up' : 'Drive';
  const mech = (id) => state.robot.mechanisms.find((m) => m.id === id)?.name || 'Missing mechanism';
  switch (s.type) {
    case 'move': return { title: `${back} to ${at}`, icon: 'move' };
    case 'pose': return { title: `${back} to ${at}`, sub: `Arrive at ${fmt(s.h, 0)}°`, icon: 'pose' };
    case 'curve': return { title: `Curve to ${at}`, sub: s.reverse ? 'Backwards' : '', icon: 'curve' };
    case 'turn': return { title: `Turn to ${fmt(s.h, 0)}°`, icon: 'turn' };
    case 'face': { const g = nearestGoal(s, 3); return { title: g ? `Face ${lower(g.name)}` : `Face ${at}`, sub: s.reverse ? 'With the back' : '', icon: 'face' }; }
    case 'swing': return { title: `Swing to ${fmt(s.h, 0)}°`, sub: `${s.lock === 'left' ? 'Left' : 'Right'} side locked`, icon: 'swing' };
    case 'action': {
      const r = s.result;
      if (r?.type === 'place') { const g = field().goals.find((q) => q.id === r.goal), n = r.own + r.yellow; return { title: `Score ${n}, ${lower(g?.name || 'goal')}`, sub: mech(s.mech), icon: 'action', points: true }; }
      if (r?.type === 'toggle') return { title: `Set ${QUAD[r.quadrant]} toggle`, sub: mech(s.mech), icon: 'action', points: true };
      return { title: mech(s.mech), sub: s.wait ? `Then wait ${s.wait} ms` : '', icon: 'action' };
    }
    default: return { title: `Wait ${s.ms} ms`, icon: 'wait' };
  }
}
export function defaultResult(type, i) {
  const pose = derived.poses[i]?.to || current().start;
  if (type === 'place') return { type, goal: (nearestGoal(pose) || field().goals[0]).id, own: 1, yellow: 0 };
  if (type === 'toggle') {
    const q = overrideQuadrant(pose.x, pose.y);
    return { type, quadrant: q === 'midfield' ? Object.keys(QUADRANT_SIDE)[0] : q };
  }
  return null;
}
export { headingTo };
