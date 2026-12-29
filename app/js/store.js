// Application state, undo history, autosave.
import { readColor, SKETCH_SIZE } from './core/sketch.js';
import { fieldById } from './core/fields.js';
import { cleanRobot, defaultRobot, makeRoutine, parseRoutine, plannedPoses } from './core/model.js';
import { simulate } from './core/sim.js';
import { runChecks, partnerConflict } from './core/checks.js';
import { TEMPLATES } from './core/templates.js';

const KEY = 'roboroute.v4';
const listeners = new Set();
export const state = {
  routines: [], currentId: null, robot: defaultRobot(),
  selected: null, hover: null, tool: 'select', tab: 'step', time: 0, playing: false, rate: 1,
  view: 'orbit', theme: 'light', partnerId: null, log: null, codeTarget: 'lemlib',
  show: { speed: true, sweep: false, ghosts: false, sketches: true }, snap: 0.5, customImage: null, seenIntro: false,
  sketch: { mode: 'pen', color: '#ffffff', size: 0.8, textSize: 5, selected: null, last: null },
};
export const derived = {};

export const current = () => state.routines.find((r) => r.id === state.currentId);
export const field = () => fieldById(current().fieldId);
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function emit(what = {}) { for (const fn of listeners) fn(what); }

export function recompute() {
  const r = current(), f = field();
  derived.poses = plannedPoses(r, state.robot);
  derived.sim = simulate(r, state.robot, f);
  derived.checks = runChecks(r, state.robot, f, derived.sim);
  const p = state.routines.find((q) => q.id === state.partnerId && q.id !== r.id && q.fieldId === r.fieldId);
  derived.partner = p ? { routine: p, sim: simulate(p, state.robot, f) } : null;
  derived.conflict = p ? partnerConflict(derived.sim, state.robot, derived.partner.sim, state.robot) : null;
  derived.span = Math.max(f.limit, derived.sim.total);
  state.time = Math.min(state.time, derived.sim.total);
}

// ------------------------------------------------------------------ history
const past = [], future = [];
let mergeKey = null, mergeAt = 0;
const snap = () => JSON.stringify({ r: current(), robot: state.robot });
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

/**
 * Changes the current route or robot. Edits sharing a `merge` key within a
 * second collapse into one undo step, so dragging does not flood the history.
 */
export function edit(fn, { merge = null } = {}) {
  const now = performance.now();
  if (!(merge && merge === mergeKey && now - mergeAt < 1000)) {
    past.push(snap());
    if (past.length > 200) past.shift();
  }
  mergeKey = merge; mergeAt = now;
  future.length = 0;
  fn(current(), state.robot);
  current().updated = Date.now();
  recompute(); save(); emit({ route: true });
}
export const endMerge = () => { mergeKey = null; };

function restore(from, to) {
  if (!from.length) return false;
  to.push(snap());
  const s = JSON.parse(from.pop());
  const i = state.routines.findIndex((r) => r.id === s.r.id);
  if (i >= 0) { state.routines[i] = s.r; state.currentId = s.r.id; } else { state.routines.push(s.r); state.currentId = s.r.id; }
  state.robot = s.robot;
  if (state.selected !== null && state.selected >= s.r.steps.length) state.selected = null;
  if (!s.r.sketches.some((k) => k.id === state.sketch.selected)) state.sketch.selected = null;
  mergeKey = null;
  recompute(); save(); emit({ route: true, field: true });
  return true;
}
export const undo = () => restore(past, future);
export const redo = () => restore(future, past);

// ------------------------------------------------------------------ routes
export function open(id) {
  state.currentId = id; state.selected = null; state.hover = null; state.time = 0; state.playing = false; state.log = null;
  past.length = future.length = 0; mergeKey = null;
  if (state.partnerId === id) state.partnerId = null;
  recompute(); save(); emit({ route: true, field: true, opened: true });
}
export function addRoutine(r) {
  const names = new Set(state.routines.map((q) => q.name));
  let name = r.name, i = 2;
  while (names.has(name)) name = `${r.name} ${i++}`;
  r.name = name;
  state.routines.unshift(r);
  open(r.id);
  return r;
}
export function removeRoutine(id) {
  const i = state.routines.findIndex((r) => r.id === id);
  if (i < 0) return null;
  const [gone] = state.routines.splice(i, 1);
  if (state.partnerId === id) state.partnerId = null;
  if (!state.routines.length) state.routines.push(makeRoutine('override-match'));
  if (state.currentId === id) open(state.routines[0].id); else { recompute(); save(); emit({ route: true }); }
  return { gone, i };
}

// ------------------------------------------------------------------ storage
let timer = null, warned = false;
export const storage = { onError: null };
export function save() { clearTimeout(timer); timer = setTimeout(flush, 250); }
export function flush() {
  clearTimeout(timer);
  const { routines, currentId, robot, theme, show, snap: grid, codeTarget, seenIntro, partnerId } = state, { color, size, textSize } = state.sketch;
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 4, routines, currentId, robot, theme, show, snap: grid, codeTarget, seenIntro, partnerId, pen: { color, size, textSize } }));
    warned = false;
  } catch { if (!warned) { warned = true; storage.onError?.(); } }
}

export function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* unreadable: start fresh */ }
  if (saved?.routines?.length) {
    for (const src of saved.routines) {
      try { const r = parseRoutine(src); r.id = String(src.id || r.id); r.updated = Number(src.updated) || Date.now(); state.routines.push(r); } catch { /* skip a damaged route */ }
    }
    state.robot = cleanRobot(saved.robot);
    if (['light', 'dark'].includes(saved.theme)) state.theme = saved.theme;
    Object.assign(state.show, saved.show); if ([0, 0.5, 1].includes(saved.snap)) state.snap = saved.snap;
    if (['lemlib', 'ez', 'jar'].includes(saved.codeTarget)) state.codeTarget = saved.codeTarget;
    const pen = saved.pen || {}; // the last color and sizes used for drawing
    if (readColor(pen.color)) state.sketch.color = readColor(pen.color);
    if (pen.size >= SKETCH_SIZE.line[0] && pen.size <= SKETCH_SIZE.line[1]) state.sketch.size = pen.size;
    if (pen.textSize >= SKETCH_SIZE.text[0] && pen.textSize <= SKETCH_SIZE.text[1]) state.sketch.textSize = pen.textSize;
    state.seenIntro = !!saved.seenIntro; state.partnerId = saved.partnerId || null;
    state.currentId = saved.currentId;
  }
  if (!state.routines.length) {
    // First visit. Bring over a route saved by v3, if there is one.
    try {
      const pts = JSON.parse(localStorage.getItem('rr_path') || 'null'), art = JSON.parse(localStorage.getItem('rr_drawings') || 'null');
      if (pts?.length || art?.length) state.routines.push(Object.assign(parseRoutine({ points: pts || [], drawings: art || [] }), { name: 'My v3 route' }));
    } catch { /* nothing usable */ }
    state.routines.push(TEMPLATES[0].make());
  }
  if (!current()) state.currentId = state.routines[0].id;
  recompute();
}
