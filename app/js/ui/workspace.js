// The 3D view: keeps the scene in step with the route and handles every pointer tool.
import { Stage } from '../scene/stage.js';
import { Field3D } from '../scene/field3d.js';
import { Robot3D } from '../scene/robot3d.js';
import { Route3D } from '../scene/route3d.js';
import { sampleAt } from '../core/sim.js';
import { uid } from '../core/model.js';
import { sketchBounds, corners, moveSketch, scaleSketch, measureSketch, newSketch, sketchLabel } from '../core/sketch.js';
import { dist, headingTo, headingVec, round, clamp, wrap180, wrap360, distToSegment, distToFootprint, HALF } from '../core/geometry.js';
import { state, derived, current, field, edit, endMerge, emit } from '../store.js';
import * as act from '../actions.js';
import { h, $, menu, closeMenu } from './dom.js';

export let stage = null;
let field3d, robot3d, route3d, ghost3d = null, fieldKey = '', travel = [], turned = [];
let tag, playheadPose = null, draft = null, measure = null, live = null;
export const image = { el: null, version: 0 };
const frameSubs = new Set();
export const onTick = (fn) => frameSubs.add(fn);

export function start(canvas) {
  stage = new Stage(canvas);
  route3d = new Route3D();
  robot3d = new Robot3D(state.robot, current().alliance);
  stage.scene.add(route3d.group, robot3d.group);
  tag = $('#tag');
  stage.setTheme(state.theme === 'dark');
  stage.onFrame(frame);
  stage.onRender = afterRender;
  bind(canvas);
  syncAll();
  // First sight of the field: come in low and settle.
  Object.assign(stage.view, { az: -26, pol: 70, span: 250, fov: 30, x: 0, y: 0, up: 0 });
  return stage;
}

// --------------------------------------------------------------- scene sync
export function syncAll() {
  const r = current(), f = field();
  const key = `${f.id}:${f.custom ? image.version : 0}`;
  if (key !== fieldKey) {
    if (field3d) { stage.scene.remove(field3d.group); field3d.dispose(); }
    field3d = new Field3D(f, f.custom ? image.el : null);
    stage.scene.add(field3d.group);
    fieldKey = key;
  }
  stage.driverSide = r.alliance;
  robot3d.build(state.robot, r.alliance);
  const s = derived.sim, n = s.t.length;
  travel = new Float32Array(n); turned = new Float32Array(n);
  for (let i = 1; i < n; i++) { travel[i] = travel[i - 1] + (s.v[i] + s.v[i - 1]) / 2 * s.dt; turned[i] = turned[i - 1] + wrap180(s.h[i] - s.h[i - 1]); }
  if (ghost3d) { stage.scene.remove(ghost3d.group); ghost3d = null; }
  if (derived.partner) { ghost3d = new Robot3D(state.robot, r.alliance, { ghost: true }); stage.scene.add(ghost3d.group); }
  syncPath(); syncMarks(); syncSketch();
  place();
}
export function syncPath() {
  route3d.setPath(derived.sim, derived.checks.zones, { speed: state.show.speed, dim: !!state.log });
  route3d.setSweep(derived.sim, state.robot, state.show.sweep);
  route3d.setExtras({ log: state.log?.rows, partner: derived.partner?.sim });
  stage.invalidate();
}
export function syncMarks() {
  route3d.setMarks(current(), derived.poses, state.robot, { selected: state.selected, hover: state.hover, ghosts: state.show.ghosts, events: derived.sim.events, alliance: current().alliance });
  route3d.group.visible = true;
  stage.invalidate();
}
export function syncSketch() { route3d.drawSketches(current().sketches, state.show.sketches, state.sketch.selected, draft); stage.invalidate(); }

export function place() {
  const s = derived.sim, p = playheadPose = sampleAt(s, state.time);
  const i = Math.min(s.t.length - 1, Math.round(state.time / s.dt));
  robot3d.update(p, Robot3D.mechanisms(s.events, state.time), travel[i], turned[i]);
  field3d.update(s, state.time, p, current().alliance);
  const seg = s.segments.find((q) => state.time < q.t1);
  robot3d.drawScreen(`${state.time.toFixed(1)} s`, seg && state.time > 0 ? `Step ${seg.step + 1} of ${current().steps.length}` : state.time > 0 ? 'Done' : 'Ready');
  if (ghost3d) ghost3d.update(sampleAt(derived.partner.sim, state.time), Robot3D.mechanisms(derived.partner.sim.events, state.time));
  if (stage.mode === 'follow') {
    stage.goal.x = p.x; stage.goal.y = p.y;
    stage.followAz = p.h + (stage.followOffset || 0);
    stage.goal.az = stage.view.az + ((stage.followAz - stage.view.az + 540) % 360 + 360) % 360 - 180;
  }
  stage.invalidate();
}
function frame(dt) {
  if (pending) { const f = pending; pending = null; f(); }
  if (!state.playing) return false;
  state.time += dt * state.rate;
  if (state.time >= derived.sim.total) { state.time = derived.sim.total; state.playing = false; emit({ time: true }); }
  place();
  for (const fn of frameSubs) fn();
  return state.playing;
}
function afterRender() {
  route3d.setScale(stage.view.span, stage.view.az);
  if (live?.at) { const q = stage.project(live.at.x, live.at.y); tag.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`; }
}
export function setView(v) { state.view = v; stage.followOffset = 0; stage.setMode(v); if (v === 'follow') { stage.followAz = playheadPose.h; place(); } emit({ view: true }); }
export const pose = () => playheadPose;

// ----------------------------------------------------------------- labels
function label(at, text) {
  live = at ? { at } : null;
  tag.hidden = !at;
  if (at && tag.textContent !== text) tag.textContent = text;
  if (at) afterRender();
}

// ---------------------------------------------------------------- hit tests
const px = () => stage.view.span / Math.min(stage.free().w, stage.free().h); // inches per CSS pixel, roughly
function hit(p, touch = false) {
  const r = current(), reach = (touch ? 22 : 13) * px();
  const sel = state.selected;
  if (sel !== null) {
    const s = sel === -1 ? null : r.steps[sel], at = sel === -1 ? r.start : derived.poses[sel]?.to;
    if (sel === -1 || ['pose', 'turn', 'swing'].includes(s?.type)) {
      const v = headingVec(at.h), d = route3d.headingReach(state.robot);
      if (dist(p, { x: at.x + v.x * d, y: at.y + v.y * d }) < reach) return { kind: 'heading', i: sel };
    }
    if (s?.type === 'curve') for (const k of ['c1', 'c2']) if (dist(p, s[k]) < reach) return { kind: k, i: sel };
    if (s?.type === 'face' && dist(p, s) < reach) return { kind: 'aim', i: sel };
  }
  let best = null, bd = reach;
  r.steps.forEach((s, i) => { if (['move', 'pose', 'curve'].includes(s.type)) { const d = dist(p, s) - (i === sel ? 0.6 : 0); if (d < bd) { bd = d; best = { kind: 'point', i }; } } });
  if (dist(p, r.start) < bd) best = { kind: 'point', i: -1 };
  return best || pathHit(p, reach * 0.7);
}
function pathHit(p, reach) {
  const P = route3d.pathPoints || []; let best = null, bd = reach;
  for (let i = 1; i < P.length; i++) { const d = distToSegment(p, P[i - 1], P[i]); if (d < bd) { bd = d; best = { kind: 'path', t: P[i].t, v: P[i].v, x: P[i].x, y: P[i].y }; } }
  return best;
}

// ---------------------------------------------------------------- pointers
let drag = null, pending = null, space = false;
const later = (fn) => { pending = fn; stage.invalidate(); };
const fingers = new Map();
let pinch = null;

function bind(c) {
  c.addEventListener('pointerdown', down);
  c.addEventListener('mousedown', (e) => e.preventDefault()); // a tap must not take the cursor out of a new label's text box
  c.addEventListener('pointermove', moveEvt);
  c.addEventListener('pointerup', up);
  c.addEventListener('pointercancel', up);
  c.addEventListener('pointerleave', () => { if (!drag) { label(null); route3d.setLive(); setHover(null); stage.invalidate(); } });
  c.addEventListener('dblclick', (e) => {
    if (state.tool !== 'select') return;
    const p = stage.pick(e.clientX, e.clientY), q = p && pathHit(p, 10 * px());
    if (q && hit(p)?.kind === 'path') act.insertOnPath(q.t, q);
  });
  c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!panned) context(e); });
  c.addEventListener('wheel', wheel, { passive: false });
  addEventListener('keydown', (e) => { if (e.code === 'Space') space = true; });
  addEventListener('keyup', (e) => { if (e.code === 'Space') space = false; });
}
let panned = false;

function down(e) {
  closeMenu();
  document.activeElement?.blur?.();
  stage.canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) { cancelDrag(); const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; return; }
  if (pinch) return;
  panned = false;
  const p = stage.pick(e.clientX, e.clientY);
  const base = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, p, moved: false };
  if (e.button !== 0 || (space && !state.playing) || !p) { drag = { ...base, kind: e.button === 0 && !space ? 'camera' : 'pan' }; return; }
  const inside = Math.abs(p.x) <= HALF + 4 && Math.abs(p.y) <= HALF + 4;
  const fine = e.altKey;
  if (state.tool === 'measure' && inside) { drag = { ...base, kind: 'measure', from: act.snapPoint(p, fine) }; measure = [drag.from, drag.from]; return; }
  if (state.tool === 'draw' && inside && state.show.sketches) { drag = { ...base, ...sketchDown(p, e) }; return; }
  const target = hit(p, e.pointerType === 'touch');
  if (target && target.kind !== 'path') {
    if (state.playing) act.seek(state.time);
    if (target.kind === 'point') {
      const at = target.i === -1 ? current().start : current().steps[target.i];
      drag = { ...base, kind: 'point', i: target.i, off: { x: at.x - p.x, y: at.y - p.y } };
      if (state.selected !== target.i) act.select(target.i);
    } else drag = { ...base, kind: target.kind, i: target.i };
    return;
  }
  if (['move', 'curve', 'face'].includes(state.tool) && inside) { drag = { ...base, kind: 'add', at: act.snapPoint(p, fine) }; return; }
  drag = { ...base, kind: 'camera', click: target };
}

function moveEvt(e) {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && fingers.size === 2) {
    const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    stage.zoom(pinch.d / d, stage.pick(x, y)); stage.pan(x - pinch.x, y - pinch.y);
    pinch = { d, x, y }; return;
  }
  const ev = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey, pointerType: e.pointerType };
  if (!drag) return e.pointerType === 'mouse' ? later(() => hover(ev)) : undefined;
  if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > (e.pointerType === 'touch' ? 9 : 4)) drag.moved = true;
  if (drag.kind === 'camera' || drag.kind === 'pan') {
    if (!drag.moved) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; panned = true;
    if (drag.kind === 'pan' || (stage.mode === 'top' && !e.shiftKey)) stage.pan(dx, dy);
    else { stage.orbit(dx, dy); if (state.view === 'top' || state.view === 'driver') { state.view = 'orbit'; stage.mode = 'orbit'; stage.goal.fov = 30; emit({ view: true }); } }
    stage.canvas.style.cursor = 'grabbing';
    return;
  }
  if (drag.moved) later(() => dragTo(ev));
}

function dragTo(e) {
  if (!drag) return;
  const raw = stage.pick(e.clientX, e.clientY); if (!raw) return;
  const p = act.snapPoint(raw, e.altKey), r = current();
  switch (drag.kind) {
    case 'point': {
      const q = act.snapPoint({ x: raw.x + drag.off.x, y: raw.y + drag.off.y }, e.altKey);
      if (e.shiftKey) { // keep to a straight line from the previous point
        const from = drag.i === -1 ? drag.p : derived.poses[drag.i].from;
        if (Math.abs(q.x - from.x) < Math.abs(q.y - from.y)) q.x = from.x; else q.y = from.y;
      }
      act.setPoint(drag.i, q); act.seekStep(drag.i);
      const from = drag.i === -1 ? null : derived.poses[drag.i].from;
      label(q, `${act.fmt(q.x)}, ${act.fmt(q.y)}${from ? `   ${act.fmt(dist(from, q))} in` : ''}`);
      break;
    }
    case 'heading': {
      const at = drag.i === -1 ? r.start : derived.poses[drag.i].to;
      const a = headingTo(at, raw), hh = e.altKey ? round(a, 1) : Math.round(a / (e.shiftKey ? 45 : 5)) * (e.shiftKey ? 45 : 5);
      act.setHeading(drag.i, hh); act.seekStep(drag.i); label(raw, `${act.fmt(wrap360(hh), 1)}°`);
      break;
    }
    case 'c1': case 'c2':
      edit((q) => { q.steps[drag.i][drag.kind] = p; if (e.shiftKey) smooth(q, drag.i, drag.kind); }, { merge: `${drag.kind}${drag.i}` });
      label(p, e.shiftKey ? 'Smooth join' : 'Shift: smooth join');
      break;
    case 'aim': act.setPoint(drag.i, p); label(p, `Aim at ${act.fmt(p.x)}, ${act.fmt(p.y)}`); break;
    case 'add': {
      if (state.tool === 'face') { drag.at = p; ghostAt(p); break; }
      const a = headingTo(drag.at, raw), hh = wrap360(e.altKey ? round(a, 1) : Math.round(a / (e.shiftKey ? 45 : 5)) * (e.shiftKey ? 45 : 5));
      if (dist(drag.at, raw) > 3) { drag.h = hh; ghostAt({ ...drag.at, h: hh }); label(drag.at, `Arrive at ${act.fmt(hh, 0)}°`); } else { delete drag.h; ghostAt(drag.at); }
      break;
    }
    case 'measure': measure = [drag.from, p]; route3d.setLive({ measure }); label(p, `${act.fmt(dist(drag.from, p))} in at ${act.fmt(headingTo(drag.from, p), 0)}°`); stage.invalidate(); break;
    default: if (drag.kind.startsWith('sk-')) sketchMove(raw, e);
  }
}
/** Lines a curve handle up with the segment before or after it. */
function smooth(r, i, which) {
  const s = r.steps[i], from = derived.poses[i].from;
  if (which === 'c1') { const d = dist(from, s.c1), v = headingVec(from.h + (s.reverse ? 180 : 0)); s.c1 = { x: from.x + v.x * d, y: from.y + v.y * d }; return; }
  const next = r.steps[i + 1]; if (!next?.c1) return;
  const d = dist(s, next.c1) || 8, a = headingTo(s.c2, s), v = headingVec(a);
  next.c1 = { x: s.x + v.x * d, y: s.y + v.y * d };
}

function up(e) {
  fingers.delete(e.pointerId);
  if (pinch) { if (!fingers.size) pinch = null; return; }
  if (!drag) return;
  const d = drag;
  if (pending && d.moved) { const f = pending; pending = null; f(); }
  drag = null; stage.canvas.style.cursor = '';
  endMerge();
  if (d.kind === 'add' && e.type === 'pointerup') {
    route3d.setLive();
    const type = state.tool === 'move' && d.h !== undefined ? 'pose' : state.tool;
    act.addAt(type, d.at, d.h !== undefined && state.tool !== 'face' ? { h: d.h } : {});
  } else if (d.kind === 'point' && !d.moved) act.seekStep(d.i);
  else if (d.kind === 'camera' && !d.moved && e.type === 'pointerup') {
    if (d.click?.kind === 'path') act.seek(d.click.t); else if (state.tool === 'select') { act.select(null); if (robotHit(d.p)) { state.tab = 'robot'; emit({ tab: true }); } }
  } else if (d.kind === 'measure' && !d.moved) { measure = null; route3d.setLive(); } else if (d.kind.startsWith('sk-')) sketchUp(d);
  if (d.kind !== 'measure' || !d.moved) label(null);
  stage.invalidate();
}
function cancelDrag() { drag = null; pending = null; draft = null; label(null); route3d.setLive(); }
const robotHit = (p) => p && distToFootprint(playheadPose, state.robot.width, state.robot.length, p) === 0;

function setHover(i) { if (state.hover !== i) { state.hover = i; syncMarks(); emit({ hover: true }); } }
function ghostAt(p) {
  const at = act.insertAt(), from = act.poseBefore(at);
  route3d.setLive({ ghost: { ...p, from }, robot: state.robot });
  if (p.h === undefined) label(p, `${act.fmt(p.x)}, ${act.fmt(p.y)}   ${act.fmt(dist(from, p))} in`);
  stage.invalidate();
}
function hover(e) {
  const p = stage.pick(e.clientX, e.clientY), c = stage.canvas;
  if (!p) return;
  const inside = Math.abs(p.x) <= HALF + 2 && Math.abs(p.y) <= HALF + 2;
  if (state.tool === 'measure') { c.style.cursor = inside ? 'crosshair' : ''; if (!measure) label(null); return; }
  if (state.tool === 'draw') { c.style.cursor = inside ? (state.sketch.mode === 'select' ? sketchCursor(p) : 'crosshair') : ''; label(null); return; }
  const t = hit(p);
  setHover(t?.kind === 'point' ? t.i : null);
  if (t && t.kind !== 'path') { route3d.setLive(); label(null); c.style.cursor = t.kind === 'point' ? 'grab' : 'pointer'; stage.invalidate(); return; }
  if (state.tool !== 'select') { if (inside) { ghostAt(act.snapPoint(p, e.altKey)); c.style.cursor = 'crosshair'; } else { route3d.setLive(); label(null); c.style.cursor = ''; stage.invalidate(); } return; }
  if (t) { c.style.cursor = 'pointer'; label(t, `${t.t.toFixed(1)} s   ${Math.round(t.v)} in/s`); return; }
  c.style.cursor = ''; if (live) label(null);
}
export function resetTool() { cancelDrag(); measure = null; if (stage) { stage.canvas.style.cursor = ''; setHover(null); stage.invalidate(); } }

function wheel(e) {
  e.preventDefault();
  const p = stage.pick(e.clientX, e.clientY);
  if (!e.ctrlKey && p && state.tool !== 'draw') { // scroll over a point to turn it, as in v3
    const i = state.selected, hs = i !== null ? act.headingOf(i) : undefined;
    const at = i === -1 ? current().start : derived.poses[i]?.to;
    if (hs !== undefined && at && dist(p, at) < 11 * px()) {
      const step = e.altKey ? 1 : e.shiftKey ? 15 : 5, dd = Math.sign(e.deltaY || e.deltaX);
      wheelSum += e.deltaY || e.deltaX;
      if (Math.abs(wheelSum) > 24) { wheelSum = 0; const n = wrap360(hs + dd * step); act.setHeading(i, n); label(at, `${act.fmt(n, 0)}°`); }
      return;
    }
  }
  const k = e.ctrlKey ? 0.012 : e.deltaMode ? 0.05 : 0.0016;
  stage.zoom(Math.exp(e.deltaY * k), p && Math.abs(p.x) < 90 && Math.abs(p.y) < 90 ? p : null);
}
let wheelSum = 0;

function context(e) {
  const p = stage.pick(e.clientX, e.clientY); if (!p) return;
  const t = hit(p), anchor = h('i', { style: { position: 'fixed', left: `${e.clientX}px`, top: `${e.clientY}px`, width: 0, height: 0 } });
  document.body.append(anchor); setTimeout(() => anchor.remove(), 0);
  const items = [];
  if (t?.kind === 'point' && t.i >= 0) {
    act.select(t.i);
    items.push({ label: 'Duplicate step', icon: 'dup', key: '⌘D', run: () => act.duplicateStep(t.i) },
      { label: 'Remove everything after', icon: 'x', disabled: t.i === current().steps.length - 1, run: () => act.trimAfter(t.i) }, '-',
      { label: 'Delete step', icon: 'trash', danger: true, key: '⌫', run: () => act.removeStep(t.i) });
  } else if (t?.kind === 'point') {
    act.select(-1);
    items.push({ label: 'Touch the nearest wall', icon: 'wall', run: act.snapStartToWall }, { label: 'Move to the other alliance', icon: 'rotate', run: act.swapAlliance });
  } else {
    const q = act.snapPoint(p);
    if (t?.kind === 'path') items.push({ label: 'Add a point here', icon: 'plus', run: () => act.insertOnPath(t.t, t) }, { label: 'Move the playhead here', icon: 'play', run: () => act.seek(t.t) }, '-');
    items.push({ label: 'Drive here', icon: 'move', run: () => act.addAt('move', q) }, { label: 'Curve here', icon: 'curve', run: () => act.addAt('curve', q) }, { label: 'Face this point', icon: 'face', run: () => act.addAt('face', q) }, '-',
      { label: 'Start the robot here', icon: 'flag', run: () => act.setPoint(-1, q, null) });
  }
  menu(anchor, items);
}

// ------------------------------------------------------------------ sketch
const sketches = () => current().sketches;
const inBox = (b, p, pad) => p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad;
function sketchAt(p) {
  const pad = 9 * px();
  return [...sketches()].reverse().find((s) => {
    const reach = pad + s.size / 2, P = s.pts;
    if (s.type === 'text') return inBox(sketchBounds(s), p, pad / 2);
    if (s.type === 'box') { const b = sketchBounds(s), c = corners(b); return c.some((a, i) => distToSegment(p, { x: a[0], y: a[1] }, { x: c[(i + 1) % 4][0], y: c[(i + 1) % 4][1] }) < reach); }
    return P.length === 1 ? dist(P[0], p) < reach : P.some((q, i) => i && distToSegment(p, P[i - 1], q) < reach);
  });
}
function cornerAt(p) {
  const s = sketches().find((q) => q.id === state.sketch.selected); if (!s) return -1;
  return corners(sketchBounds(s)).findIndex(([x, y]) => dist(p, { x, y }) < 12 * px());
}
function sketchCursor(p) { return cornerAt(p) >= 0 ? 'nwse-resize' : sketchAt(p) ? 'move' : ''; }
/** Keeps shapes on the field and on the grid. Alt turns the grid off. */
const onGrid = (p, e, free) => { const k = free || e.altKey || !state.snap ? 0.01 : state.snap, g = (v) => clamp(round(Math.round(v / k) * k, 2), -HALF, HALF); return { x: g(p.x), y: g(p.y) }; };
function sketchDown(p, e) {
  const k = state.sketch;
  if (k.mode === 'erase') { eraseAt(p, true); return { kind: 'sk-erase' }; }
  if (k.mode === 'select') {
    const c = cornerAt(p), cur = sketches().find((s) => s.id === k.selected);
    if (c >= 0) return { kind: 'sk-size', corner: c, box: sketchBounds(cur), orig: structuredClone(cur) };
    const s = sketchAt(p) || (cur && inBox(sketchBounds(cur), p, 0) ? cur : null);
    k.selected = s?.id || null; if (s) { k.color = s.color; if (s.type === 'text') k.textSize = s.size; else k.size = s.size; }
    syncSketch(); emit({ sketch: true });
    return s ? { kind: 'sk-move', orig: structuredClone(s) } : { kind: 'camera' };
  }
  const at = onGrid(p, e, k.mode === 'pen');
  draft = k.mode === 'text' ? { id: 'draft', type: 'text', text: 'Label', rot: 0, color: k.color, size: k.textSize, pts: [at] }
    : { id: 'draft', type: k.mode, color: k.color, size: k.size, pts: k.mode === 'pen' ? [at] : [at, at] };
  k.selected = null; syncSketch();
  return { kind: 'sk-draw' };
}
function sketchMove(p, e) {
  const k = state.sketch;
  if (drag.kind === 'sk-draw' && draft) {
    if (draft.type === 'pen') { const q = onGrid(p, e, true); if (dist(draft.pts.at(-1), q) > 0.3) draft.pts.push(q); } else if (draft.type === 'text') { draft.pts[0] = onGrid(p, e); } else {
      const a = draft.pts[0]; let q = p;
      if (e.shiftKey) { const dx = p.x - a.x, dy = p.y - a.y; if (draft.type === 'box') { const m = Math.max(Math.abs(dx), Math.abs(dy)); q = { x: a.x + Math.sign(dx) * m, y: a.y + Math.sign(dy) * m }; } else { const an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, m = Math.hypot(dx, dy); q = { x: a.x + Math.cos(an) * m, y: a.y + Math.sin(an) * m }; } }
      draft.pts[1] = onGrid(q, e);
      label(draft.pts[1], sketchLabel(draft));
    }
    syncSketch(); return;
  }
  if (drag.kind === 'sk-erase') return eraseAt(p, false);
  const put = (next, merge) => { swapSketch(k.selected, next, merge); label(p, drag.kind === 'sk-size' ? sketchLabel(next) : whereIs(next)); };
  if (drag.kind === 'sk-move') {
    let dx = p.x - drag.p.x, dy = p.y - drag.p.y;
    if (!e.altKey && state.snap && drag.orig.type !== 'pen') { const a = drag.orig.pts[0], q = onGrid({ x: a.x + dx, y: a.y + dy }, e); dx = q.x - a.x; dy = q.y - a.y; }
    put(moveSketch(drag.orig, dx, dy), `sk${k.selected}`);
  }
  if (drag.kind === 'sk-size') {
    const b = drag.box, left = drag.corner === 0 || drag.corner === 3, topSide = drag.corner < 2, q = onGrid(p, e, drag.orig.type === 'pen' || drag.orig.type === 'text');
    const ax = left ? b.x1 : b.x0, ay = topSide ? b.y0 : b.y1, w = (left ? b.x0 : b.x1) - ax, hh = (topSide ? b.y1 : b.y0) - ay;
    let kx = Math.abs(w) < 0.5 ? 1 : (q.x - ax) / w, ky = Math.abs(hh) < 0.5 ? 1 : (q.y - ay) / hh;
    if (e.shiftKey) kx = ky = Math.max(kx, ky);
    put(scaleSketch(drag.orig, { x: ax, y: ay }, kx, ky), `sz${k.selected}`);
  }
}
const whereIs = (s) => { const m = measureSketch(s); return `${act.fmt(m.x1 ?? m.x)}, ${act.fmt(m.y1 ?? m.y)}`; };
function sketchUp(d) {
  if (d.kind !== 'sk-draw' || !draft) return;
  const s = { ...draft }; draft = null;
  if ((s.type === 'arrow' || s.type === 'box') && dist(s.pts[0], s.pts[1]) < 1) return syncSketch();
  addSketch(s);
}
function addSketch(s, typed = s.type === 'text') {
  const id = uid(); state.sketch.last = id;
  edit((r) => { r.sketches.push({ ...s, id }); });
  emit({ sketch: true });
  if (typed) dispatchEvent(new Event('roboroute:typed')); // the panel puts the cursor in its first box
}
/** The drawing the number fields describe: the selected one, or the last one drawn with this tool. */
export function targetSketch() {
  const k = state.sketch, s = sketches().find((q) => q.id === (k.mode === 'select' ? k.selected : k.last));
  return s && (k.mode === 'select' || k.mode === s.type) ? s : null;
}
export function swapSketch(id, next, merge) { edit((r) => { r.sketches = r.sketches.map((q) => (q.id === id ? { ...next, id } : q)); }, { merge }); }
/** Adds a shape without drawing it, ready for numbers. */
export function addByNumbers() {
  const k = state.sketch, text = k.mode === 'text';
  addSketch(newSketch(k.mode, sketches(), { color: k.color, size: text ? k.textSize : k.size, ...(text ? { text: 'Label', rot: 0 } : {}) }), true);
}
export function nudgeSketch(dx, dy) {
  const s = state.sketch.mode === 'select' && targetSketch(); if (!s) return false;
  swapSketch(s.id, moveSketch(s, dx, dy), `nk${s.id}`); return true;
}
export function duplicateSketch() {
  const s = targetSketch(); if (!s) return false;
  const copy = moveSketch(structuredClone(s), 4, -4); addSketch(copy, false);
  if (state.sketch.mode === 'select') { state.sketch.selected = state.sketch.last; syncSketch(); emit({ sketch: true }); }
  return true;
}
function eraseAt(p) { const s = sketchAt(p); if (s) edit((r) => { r.sketches = r.sketches.filter((q) => q !== s); }, { merge: 'erase' }); }
export function deleteSketch() {
  const id = targetSketch()?.id; if (!id) return false;
  state.sketch.selected = null;
  edit((r) => { r.sketches = r.sketches.filter((s) => s.id !== id); });
  emit({ sketch: true });
  return true;
}
