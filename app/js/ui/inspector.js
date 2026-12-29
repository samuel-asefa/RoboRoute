// Right panel: the selected step, the robot, and the checks.
import { state, derived, current, field, edit, emit, undo, onChange, save } from '../store.js';
import { STEP_TYPES, CARTRIDGES, wheelRpm, topSpeed, uid, autoControls, defaultRobot } from '../core/model.js';
import { POINTS } from '../core/checks.js';
import { compareLog } from '../core/codegen.js';
import { wrap360, round, HALF } from '../core/geometry.js';
import { SKETCH_TYPES, SKETCH_SIZE, LABEL_MAX, measureSketch, setMeasure, readColor } from '../core/sketch.js';
import * as act from '../actions.js';
import { h, number, slider, toggle, segmented, select, text, button, iconButton, toast } from './dom.js';
import { icon } from './icons.js';
import { openLog } from './dialogs.js';
import { syncSketch, targetSketch, swapSketch, addByNumbers, duplicateSketch, deleteSketch } from './workspace.js';

let body, tabs, live = [], key = '', open = new Set();
const use = (el) => { live.push(el); return el; };

export function mount(root) {
  tabs = segmented({ label: 'Panel', options: [{ id: 'step', label: 'Edit' }, { id: 'robot', label: 'Robot' }, { id: 'checks', label: 'Checks' }], get: () => state.tab, set: (v) => { state.tab = v; emit({ tab: true }); } });
  tabs.classList.add('tabs');
  body = h('div.panel-body');
  root.append(tabs, body);
  onChange((w) => { if (w.route || w.select || w.tab || w.field || w.log || w.sketch) render(); });
  render();
}

function render() {
  tabs.sync();
  const bads = derived.checks.issues.filter((i) => i.level === 'bad').length + (derived.conflict !== null ? 1 : 0), warns = derived.checks.issues.filter((i) => i.level === 'warn').length;
  const tab = tabs.querySelector('[data-id=checks]');
  tab.classList.toggle('has-bad', bads > 0); tab.classList.toggle('has-warn', !bads && warns > 0);
  tab.setAttribute('aria-label', bads ? `Checks, ${bads} to fix` : warns ? `Checks, ${warns} to look at` : 'Checks, all clear');
  const s = state.selected >= 0 && state.selected !== null ? current().steps[state.selected] : null;
  const next = state.tab === 'checks' ? `checks${Math.random()}` : [state.tab, current().id, current().fieldId,
    state.tab === 'step' ? [state.tool === 'draw' && [state.sketch.mode, targetSketch()?.id, targetSketch()?.type], state.selected, s?.id, s?.type, s?.result?.type, s?.markers?.map((m) => m.id).join(), current().alliance, state.partnerId, state.routines.length].join()
      : state.robot.mechanisms.map((m) => m.id).join()].join('|');
  if (next === key) { live.forEach((c) => c.sync?.()); return; }
  const nameOf = (b) => b?.getAttribute('aria-label') || b?.textContent, focused = [...body.querySelectorAll('button')].indexOf(document.activeElement), was = focused >= 0 && nameOf(document.activeElement);
  const top = key.split('|')[0] === next.split('|')[0] || (state.tab === 'checks' && key.startsWith('checks')) ? body.scrollTop : 0;
  key = next; live = [];
  body.replaceChildren(...[state.tab === 'robot' ? robotPanel() : state.tab === 'checks' ? checksPanel() : state.tool === 'draw' ? drawPanel() : state.selected === -1 ? startPanel() : s ? stepPanel(state.selected) : routePanel()].flat(9).filter(Boolean));
  body.scrollTop = top;
  if (focused >= 0) { // stay on the same button, never on a different one that took its place
    const all = [...body.querySelectorAll('button')], same = nameOf(all[focused]) === was ? all[focused] : all.find((b) => nameOf(b) === was);
    (same || (state.tool === 'draw' ? body.querySelector('[role=radio][aria-checked=true]') : all[focused]))?.focus({ preventScroll: true });
  }
}

const section = (title, ...kids) => h('section.group', {}, title && h('h3', {}, title), kids);
const readout = (rows) => { const el = h('dl.readout'); el.sync = () => el.replaceChildren(...rows().filter(Boolean).map(([k, v, tone]) => h('div', {}, h('dt', {}, k), h(`dd${tone ? `.${tone}` : ''}`, {}, v)))); el.sync(); return use(el); };
const fold = (id, title, ...kids) => { const d = h('details.fold', { open: open.has(id), ontoggle: () => (d.open ? open.add(id) : open.delete(id)) }, h('summary', {}, title, icon('down', 16)), h('div.fold-body', {}, kids)); return d; };

/** A compass you can turn with the mouse or arrow keys. */
function dial(get, set) {
  const hand = h('i'), el = h('button.dial', { type: 'button', role: 'slider', 'aria-label': 'Heading', 'aria-valuemin': 0, 'aria-valuemax': 359 }, hand);
  const from = (e) => { const b = el.getBoundingClientRect(); const a = Math.atan2(e.clientX - b.left - b.width / 2, -(e.clientY - b.top - b.height / 2)) * 180 / Math.PI; const g = e.altKey ? 1 : e.shiftKey ? 45 : 5; set(wrap360(Math.round(a / g) * g)); };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); from(e); el.onpointermove = from; });
  el.addEventListener('pointerup', () => { el.onpointermove = null; });
  el.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(wrap360(get() + d * (e.shiftKey ? 15 : 1))); } });
  el.sync = () => { hand.style.transform = `rotate(${get()}deg)`; el.setAttribute('aria-valuenow', Math.round(get())); };
  el.sync(); return el;
}
const headingRow = (i, label = 'Heading') => h('div.heading-row', {}, use(dial(() => act.headingOf(i) ?? 0, (v) => act.setHeading(i, v))),
  h('div', {}, use(number({ label, unit: '°', get: () => act.headingOf(i) ?? 0, set: (v) => act.setHeading(i, v), step: 1 })),
    h('div.quick', { role: 'group', 'aria-label': 'Quick headings' }, [0, 90, 180, 270].map((a) => h('button', { type: 'button', onclick: () => act.setHeading(i, a) }, `${a}°`)))));
const xy = (i, get, lx = 'X', ly = 'Y') => h('div.pair', {},
  use(number({ label: lx, unit: 'in', step: 0.5, places: 2, min: -70.25, max: 70.25, get: () => get()?.x ?? 0, set: (v) => act.setPoint(i, { x: v, y: get().y }) })),
  use(number({ label: ly, unit: 'in', step: 0.5, places: 2, min: -70.25, max: 70.25, get: () => get()?.y ?? 0, set: (v) => act.setPoint(i, { x: get().x, y: v }) })));

// ------------------------------------------------------------------- route
function routePanel() {
  const r = current(), f = field();
  const same = state.routines.filter((q) => q.id !== r.id && q.fieldId === r.fieldId);
  return [
    section('This route',
      readout(() => { const s = derived.sim, dst = s.segments.reduce((a, q) => a + (STEP_TYPES[q.type].moves ? q.travel : 0), 0); return [
        ['Time', `${s.total.toFixed(1)} s of ${f.limit} s`, s.total > f.limit ? 'bad' : ''], ['Distance', `${(dst / 12).toFixed(1)} ft`],
        ['Top speed', `${Math.max(0, ...s.v.map(Math.abs)).toFixed(0)} in/s`], derived.checks.score && ['Points', String(derived.checks.score.total)]]; })),
    f.custom && section('Field picture', h('p.hint', {}, 'Use a square picture taken from straight above. It stays in this browser.'), button('Choose picture', { onclick: () => dispatchEvent(new Event('roboroute:image')) }, 'upload')),
    section('Use it elsewhere', h('div.stack', {},
      button(`Move to the ${r.alliance === 'red' ? 'blue' : 'red'} alliance`, { onclick: act.swapAlliance }, 'rotate'),
      f.mirror && f.mirror !== 'none' && button('Mirror to the other start side', { onclick: act.mirrorRoute }, 'mirror'))),
    section('Alliance partner',
      same.length ? use(select({ label: 'Show another route', options: () => [{ id: '', label: 'None' }, ...same.map((q) => ({ id: q.id, label: q.name }))], get: () => state.partnerId || '', set: act.setPartner }))
        : h('p.hint', {}, 'Save a second route on this field to play both robots at once and see if they collide.')),
    section('Notes', use(text({ area: true, max: 4000, placeholder: 'What this route needs, what to try next', get: () => r.notes, set: (v) => edit((q) => { q.notes = v; }, { merge: 'notes' }), label: '' }))),
  ];
}
function startPanel() {
  return [
    title('flag', 'Start position'),
    section(null, xy(-1, () => current().start), headingRow(-1), h('div.stack', {}, button('Touch the nearest wall', { onclick: act.snapStartToWall }, 'wall'))),
    section(null, readout(() => derived.checks.issues.filter((q) => q.step === -1).map((q) => [q.title, q.rule || '', q.level])),
      field().rules === 'override' && h('p.hint', {}, 'Override robots start on their own side, touching the wall, outside the load zones and clear of the toggles.')),
  ];
}
function title(ic, label, extra) { return h('header.panel-title', {}, h('span.step-ico', {}, icon(ic, 18)), h('h2', {}, label), extra); }

// ----------------------------------------------------------------- drawing
const COLORS = [['#ffffff', 'White'], ['#f2c230', 'Yellow'], ['#ff8a3d', 'Orange'], ['#ff5a4f', 'Red'], ['#4aa8ff', 'Blue'], ['#5bf09a', 'Green'], ['#14171a', 'Black']];
const HELP = {
  pen: 'Draw on the field with the mouse, a finger or a stylus.', arrow: 'Drag to draw an arrow. Hold Shift for 45° steps, or Alt to turn off the grid.',
  box: 'Drag to mark an area. Hold Shift for a square, or Alt to turn off the grid.', text: 'Click the field to place a label, then type the words.',
  select: 'Click a drawing to move it. Drag a corner to resize it, or type exact numbers here.', erase: 'Click or drag over a drawing to remove it.',
};
const ADD = { arrow: 'Add an arrow by numbers', box: 'Add a box by numbers', text: 'Add a label by numbers' };
function drawPanel() {
  const k = state.sketch, mode = k.mode, t = targetSketch(), picking = mode === 'select', kind = picking ? t?.type : mode;
  const wipe = button('Clear all drawings', { onclick: () => { edit((r) => { r.sketches = []; }); toast('Drawings cleared.', { action: 'Undo', run: undo }); } }, 'trash'); wipe.sync = () => { wipe.disabled = !current().sketches.length; }; wipe.sync();
  const name = kind && SKETCH_TYPES[kind];
  return [title('draw', 'Draw'),
    use(segmented({ label: 'Drawing tool', options: [['pen', 'Pen'], ['arrow', 'Arrow'], ['box', 'Box'], ['text', 'Label'], ['select', 'Move, resize and edit'], ['erase', 'Eraser']].map(([id, tip]) => ({ id, icon: id === 'erase' ? 'eraser' : id, aria: tip, tip })), get: () => k.mode, set: (v) => { k.mode = v; k.selected = null; syncSketch(); emit({ sketch: true }); } })),
    h('p.hint', {}, HELP[mode]),
    mode !== 'erase' && (!picking || t) && drawStyle(k, kind, picking ? `This ${name}` : ADD[mode] && `Next ${name}`, picking && t && sketchTools()),
    t && mode !== 'pen' && drawNumbers(t.type, !picking && `Last ${name}`),
    ADD[mode] && section(null, button(ADD[mode], { onclick: addByNumbers }, 'plus')),
    section(null, use(wipe))];
}
const sketchTools = () => h('span.title-tools', {}, iconButton('dup', 'Duplicate', { onclick: duplicateSketch }), iconButton('trash', 'Delete', { onclick: deleteSketch }));
const headed = (name, tools) => name && h('header.head-row', {}, h('h3', {}, name), tools);

/** Color and thickness, by picking or by typing. */
function drawStyle(k, kind, name, tools) {
  const isText = kind === 'text', sizeKey = isText ? 'textSize' : 'size', [min, max] = SKETCH_SIZE[isText ? 'text' : 'line'];
  const apply = (key, v, merge) => {
    k[key] = v; save();
    const s = k.mode === 'select' && targetSketch();
    if (s) swapSketch(s.id, { ...s, [key === 'color' ? 'color' : 'size']: v }, merge); else emit({ sketch: true });
  };
  const wheel = h('input', { type: 'color', 'aria-label': 'Pick any color', oninput: () => apply('color', wheel.value, 'skc') });
  const any = h('label.chip.any', { 'data-tip': 'Pick any color' }, wheel);
  any.sync = () => { wheel.value = k.color; const mine = !COLORS.some(([c]) => c === k.color); any.classList.toggle('on', mine); any.style.setProperty('--c', k.color); }; any.sync();
  const chips = COLORS.map(([c, n]) => { const b = h('button.chip', { type: 'button', 'aria-label': n, 'data-tip': n, style: { '--c': c }, onclick: () => apply('color', c) }); b.sync = () => b.setAttribute('aria-pressed', k.color === c); b.sync(); return use(b); });
  const code = use(text({ label: 'Color code', max: 7, get: () => k.color.toUpperCase(), set: (v) => { const c = readColor(v); box.setAttribute('aria-invalid', !c); if (c && c !== k.color) apply('color', c, 'skc'); } })), box = code.querySelector('input');
  code.classList.add('hex');
  box.addEventListener('focus', () => box.select());
  box.addEventListener('blur', () => { box.removeAttribute('aria-invalid'); box.value = k.color.toUpperCase(); });
  const size = { label: isText ? 'Letter height' : 'Thickness', step: isText ? 0.5 : 0.1, get: () => k[sizeKey], set: (v) => apply(sizeKey, v, 'sks') };
  return h('section.group', { 'aria-label': name }, headed(name, tools),
    h('div.lbl', {}, 'Color', h('div.chips', {}, chips, use(any))),
    h('div.pair', {}, code, use(number({ ...size, unit: 'in', places: 2, min, max }))),
    use(slider({ ...size, bare: true, max: isText ? 18 : 6, min: isText ? 2 : 0.3 })));
}

/** Position and size of one drawing. */
function drawNumbers(type, name) {
  const field = (label, key, o = {}) => use(number({ label, unit: 'in', step: 0.5, places: 2, ...o, get: () => { const s = targetSketch(); return s ? round(measureSketch(s)[key], o.places ?? 2) : null; }, set: (v) => { const s = targetSketch(); if (s) swapSketch(s.id, setMeasure(s, key, v), `sn${s.id}${key}`); } }));
  const at = { min: -HALF, max: HALF }, long = { min: 1, max: 2 * HALF }, turn = { unit: '°', step: 5, places: 1, min: -360, max: 360 };
  const pair = (...kids) => h('div.pair', {}, kids);
  const rows = {
    arrow: () => [pair(field('Start X', 'x1', at), field('Start Y', 'y1', at)), pair(field('End X', 'x2', at), field('End Y', 'y2', at)), pair(field('Length', 'length', { min: 1, max: 200 }), field('Direction', 'angle', turn))],
    text: () => [labelWords(), pair(field('X', 'x', at), field('Y', 'y', at)), name ? pair(field('Letter height', 'size', { min: SKETCH_SIZE.text[0], max: SKETCH_SIZE.text[1] }), field('Angle', 'rot', turn)) : field('Angle', 'rot', turn)],
  }[type] || (() => [pair(field('Center X', 'x', at), field('Center Y', 'y', at)), pair(field('Width', 'w', long), field('Depth', 'd', long))]);
  return h('section.group.numbers', { 'aria-label': name || 'Position and size' }, headed(name, name && sketchTools()), rows());
}
function labelWords() {
  const el = use(text({ label: 'Words', max: LABEL_MAX, get: () => targetSketch()?.text, set: (v) => { const s = targetSketch(); if (s && v.trim()) swapSketch(s.id, { ...s, text: v }, `sw${s.id}`); } }));
  el.classList.add('words');
  el.querySelector('input').addEventListener('blur', () => setTimeout(() => el.sync())); // an empty box goes back to the last words
  return el;
}

// -------------------------------------------------------------------- step
function stepPanel(i) {
  const s0 = current().steps[i], id = s0.id;
  const s = () => current().steps[i]?.id === id ? current().steps[i] : s0;
  const set = (k) => (v) => act.update(i, { [k]: v }, `${k}${i}`);
  const moves = STEP_TYPES[s0.type].moves, turns = ['turn', 'face', 'swing'].includes(s0.type), motion = moves || turns;
  const out = [title(act.describe(s0, i).icon, `Step ${i + 1}`, h('span.title-tools', {},
    iconButton('dup', 'Duplicate', { onclick: () => act.duplicateStep(i) }), iconButton('trash', 'Delete', { onclick: () => act.removeStep(i) })))];

  if (moves) out.push(use(segmented({ label: 'How to get there', options: [{ id: 'move', label: 'Drive', icon: 'move' }, { id: 'pose', label: 'Pose', icon: 'pose' }, { id: 'curve', label: 'Curve', icon: 'curve' }], get: () => s().type, set: (v) => act.changeType(i, v) })));
  if (turns) out.push(use(segmented({ label: 'How to turn', options: [{ id: 'turn', label: 'Turn', icon: 'turn' }, { id: 'face', label: 'Face', icon: 'face' }, { id: 'swing', label: 'Swing', icon: 'swing' }], get: () => s().type, set: (v) => act.changeType(i, v) })));

  const basic = [];
  if ('x' in s0) basic.push(xy(i, s));
  if ('h' in s0) basic.push(headingRow(i, s0.type === 'pose' ? 'Arrive at' : 'Turn to'));
  if (s0.type === 'face' && field().goals.length) basic.push(use(select({ label: 'Aim at a goal', options: () => [{ id: '', label: 'A point on the field' }, ...field().goals.map((g) => ({ id: g.id, label: g.name }))],
    get: () => act.nearestGoal(s(), 1)?.id || '', set: (v) => { const g = field().goals.find((q) => q.id === v); if (g) act.setPoint(i, { x: g.x, y: g.y }); } })));
  if (turns) basic.push(h('div.lbl', {}, 'Direction', use(segmented({ label: 'Direction', small: true, options: [{ id: 'auto', label: 'Shortest' }, { id: 'cw', label: 'Right' }, { id: 'ccw', label: 'Left' }], get: () => s().dir, set: set('dir') }))));
  if (s0.type === 'swing') basic.push(h('div.lbl', {}, 'Hold still', use(segmented({ label: 'Locked side', small: true, options: [{ id: 'left', label: 'Left side' }, { id: 'right', label: 'Right side' }], get: () => s().lock, set: set('lock') }))));
  if (moves || s0.type === 'face') basic.push(use(toggle({ label: moves ? 'Drive backwards' : 'Use the back of the robot', get: () => s().reverse, set: (v) => act.update(i, { reverse: v }) })));
  if (s0.type === 'curve') basic.push(button('Reset the curve handles', { onclick: () => act.update(i, autoControls(act.poseBefore(i), s(), s().reverse)) }, 'curve'));
  if (s0.type === 'wait') basic.push(use(number({ label: 'Wait', unit: 'ms', step: 50, min: 0, max: 60000, places: 0, get: () => s().ms, set: set('ms') })));
  if (s0.type === 'action') basic.push(actionFields(i, s));
  if (basic.length) out.push(section(null, basic));

  if (motion) {
    out.push(section(null,
      use(slider({ label: 'Speed limit', min: 20, max: 127, get: () => s().maxSpeed, set: set('maxSpeed'), format: (v) => (v >= 127 ? 'Full' : `${Math.round(v / 1.27)}%`) })),
      use(toggle({ label: 'Roll into the next step', hint: 'Skip the stop at the end', get: () => s().minSpeed > 0, set: (v) => act.update(i, v ? { minSpeed: 60, earlyExit: turns ? 5 : 4 } : { minSpeed: 0, earlyExit: 0 }) })),
      markers(i, s, turns)));
    out.push(section(null, fold('fine', 'Fine tuning',
      h('div.pair', {}, use(number({ label: 'Min speed', step: 1, min: 0, max: 127, places: 0, get: () => s().minSpeed, set: set('minSpeed') })), use(number({ label: 'Exit early', unit: turns ? '°' : 'in', step: 0.5, min: 0, max: 60, get: () => s().earlyExit, set: set('earlyExit') }))),
      use(number({ label: 'Timeout', unit: 'ms', step: 50, min: 50, max: 60000, places: 0, placeholder: 'Auto', get: () => s().timeout, set: set('timeout'), hint: 'Leave empty to use the simulated time plus a margin.' })),
      s0.type === 'pose' && h('div.pair', {}, use(number({ label: 'Lead', step: 0.05, min: 0, max: 1, places: 2, get: () => s().lead, set: set('lead'), hint: 'How far the boomerang target leads the robot. Higher makes a wider curve.' })), use(number({ label: 'Drift', step: 0.5, min: 0, max: 60, get: () => s().drift, set: set('drift'), hint: '0 uses the drift in your chassis settings.' }))),
      s0.type === 'curve' && use(number({ label: 'Lookahead', unit: 'in', step: 0.5, min: 3, max: 40, get: () => s().lookahead, set: set('lookahead') })))));
  }
  out.push(section(null, use(text({ label: 'Note', max: 200, placeholder: 'Shows in the list and in your code', get: () => s().note, set: set('note') }))));
  if (motion) out.push(section('In simulation', readout(() => {
    const seg = derived.sim.segments.filter((q) => q.step === i).at(-1); if (!seg) return [];
    let top = 0; for (let k = seg.i0; k <= seg.i1; k++) top = Math.max(top, Math.abs(derived.sim.v[k]));
    return [['Takes', `${(seg.t1 - seg.t0).toFixed(2)} s`], moves && ['Travels', `${seg.travel.toFixed(1)} in`], moves && ['Peak speed', `${top.toFixed(0)} in/s`],
      seg.err && seg.status === 'done' && moves && ['Lands within', `${seg.err.pos.toFixed(1)} in`, seg.err.pos > 2.5 ? 'warn' : ''],
      seg.err && seg.status === 'done' && turns && ['Lands within', `${seg.err.h.toFixed(1)}°`, seg.err.h > 8 ? 'warn' : ''],
      seg.status === 'timeout' && ['Ends', 'Timed out', 'warn'], seg.status === 'chained' && ['Ends', 'Still rolling']];
  })));
  return out;
}
const mechOptions = () => state.robot.mechanisms.map((m) => ({ id: m.id, label: m.name }));
function actionFields(i, s) {
  const s0 = s(), r0 = s0.result, override = field().rules === 'override';
  const res = (p) => act.update(i, { result: { ...s().result, ...p } }, `res${i}`);
  return [
    use(select({ label: 'Mechanism', options: () => [...mechOptions(), ...(state.robot.mechanisms.some((m) => m.id === s0.mech) ? [] : [{ id: s0.mech, label: 'Missing mechanism' }])], get: () => s().mech, set: (v) => act.update(i, { mech: v }) })),
    use(number({ label: 'Then wait', unit: 'ms', step: 50, min: 0, max: 20000, places: 0, get: () => s().wait, set: (v) => act.update(i, { wait: v }, `wait${i}`) })),
    override && h('div.lbl', {}, 'What it scores', use(segmented({ label: 'What it scores', small: true, options: [{ id: 'none', label: 'Nothing' }, { id: 'place', label: 'Pins' }, { id: 'toggle', label: 'Toggle' }], get: () => s().result?.type || 'none', set: (v) => act.update(i, { result: act.defaultResult(v, i) }) }))),
    r0?.type === 'place' && [
      use(select({ label: 'Goal', options: () => field().goals.map((g) => ({ id: g.id, label: g.name })), get: () => s().result?.goal, set: (v) => res({ goal: v }) })),
      h('div.pair', {}, stepper(`${current().alliance === 'red' ? 'Red' : 'Blue'} halves`, () => s().result?.own ?? 0, (v) => res({ own: v })), stepper('Yellow halves', () => s().result?.yellow ?? 0, (v) => res({ yellow: v }))),
      h('p.hint', {}, `Alliance halves are ${POINTS.half} points. Yellow halves are ${POINTS.yellow} once the toggle in that quadrant shows your color.`)],
    r0?.type === 'toggle' && use(select({ label: 'Quadrant', options: () => [['left', 'Left'], ['bottom', 'Bottom'], ['right', 'Right'], ['top', 'Top']].map(([a, b]) => ({ id: a, label: b })), get: () => s().result?.quadrant, set: (v) => res({ quadrant: v }) })),
  ];
}
function stepper(label, get, set) {
  const out = h('output'), el = h('div.stepper', { role: 'group', 'aria-label': label }, h('span', {}, label), h('div', {}, h('button', { type: 'button', 'aria-label': `Fewer ${label}`, onclick: () => set(Math.max(0, get() - 1)) }, icon('minus', 16)), out, h('button', { type: 'button', 'aria-label': `More ${label}`, onclick: () => set(Math.min(9, get() + 1)) }, icon('plus', 16))));
  el.sync = () => { out.textContent = get(); }; el.sync(); return use(el);
}
function markers(i, s, turns) {
  const setM = (id, p, merge) => edit((r) => { Object.assign(r.steps[i].markers.find((m) => m.id === id), p); }, { merge });
  return h('div.markers', {}, s().markers.length > 0 && h('span.lbl-text', {}, 'While moving'),
    s().markers.map((m) => h('div.marker', {},
      use(number({ label: 'After', unit: turns ? '°' : 'in', step: 1, min: 0, max: 400, get: () => s().markers.find((q) => q.id === m.id)?.at ?? 0, set: (v) => setM(m.id, { at: v }, `mk${m.id}`) })),
      use(select({ label: 'Mechanism', hideLabel: true, options: mechOptions, get: () => s().markers.find((q) => q.id === m.id)?.mech, set: (v) => setM(m.id, { mech: v }) })),
      iconButton('x', 'Remove', { onclick: () => edit((r) => { r.steps[i].markers = r.steps[i].markers.filter((q) => q.id !== m.id); }) }))),
    button('Run a mechanism while moving', { kind: 'quiet', disabled: !state.robot.mechanisms.length, onclick: () => edit((r) => { const seg = derived.sim.segments.find((q) => q.step === i); r.steps[i].markers.push({ id: uid(), at: Math.round((seg?.travel || 12) / 2), mech: state.robot.mechanisms[0].id }); }) }, 'plus'));
}

// ------------------------------------------------------------------- robot
function robotPanel() {
  const r = state.robot, set = (k, merge = k) => (v) => edit((_, b) => { b[k] = v; }, { merge });
  const num = (label, k, o = {}) => use(number({ label, unit: 'in', step: 0.25, places: 2, get: () => state.robot[k], set: set(k), ...o }));
  const gain = (g, k, label, o = {}) => use(number({ label, step: 0.5, min: 0, places: 2, get: () => state.robot[g][k], set: (v) => edit((_, b) => { b[g][k] = v; }, { merge: g + k }), ...o }));
  return [
    h('div.plate', { 'data-side': current().alliance }, use(text({ label: 'Team number', max: 8, upper: true, get: () => state.robot.team, set: set('team') }))),
    readout(() => [['Top speed', `${(topSpeed(state.robot) / 12).toFixed(1)} ft/s`], ['Wheel speed', `${wheelRpm(state.robot).toFixed(0)} rpm`]]),
    section('Size', h('div.pair', {}, num('Width', 'width', { min: 4, max: 24 }), num('Length', 'length', { min: 4, max: 24 })), h('div.pair', {}, num('Height', 'height', { min: 4, max: 50 }), num('Weight', 'weight', { unit: 'lb', min: 2, max: 40 }))),
    section('Drivetrain',
      h('div.lbl', {}, 'Motors', use(segmented({ label: 'Motors', small: true, options: [2, 4, 6, 8].map((n) => ({ id: n, label: String(n) })), get: () => state.robot.motors, set: (v) => set('motors', null)(Number(v)) }))),
      h('div.lbl', {}, 'Cartridge', use(segmented({ label: 'Cartridge', small: true, options: Object.entries(CARTRIDGES).map(([id, rpm]) => ({ id, label: String(rpm), swatch: { red: '#c8202f', green: '#2f9a4b', blue: '#1f78c1' }[id], aria: `${id}, ${rpm} rpm` })), get: () => state.robot.cartridge, set: set('cartridge', null) }))),
      h('div.pair', {}, num('Motor gear', 'motorGear', { unit: 'T', step: 12, min: 6, max: 120, places: 0 }), num('Wheel gear', 'wheelGear', { unit: 'T', step: 12, min: 6, max: 120, places: 0 })),
      use(select({ label: 'Wheels', options: () => { const o = [2, 2.75, 3.25, 4]; if (!o.includes(state.robot.wheel)) o.push(state.robot.wheel); return o.map((v) => ({ id: String(v), label: `${v} in` })); }, get: () => String(state.robot.wheel), set: (v) => set('wheel', null)(Number(v)) })),
      h('div.pair', {}, num('Track width', 'track', { min: 4, max: 22, hint: 'Center of the left wheels to center of the right wheels' }), num('Per side', 'wheelsPerSide', { unit: '', step: 1, min: 2, max: 5, places: 0 })),
      use(toggle({ label: 'Traction wheels in the middle', hint: 'Harder to push sideways', get: () => state.robot.traction, set: set('traction', null) }))),
    section('Mechanisms', h('p.hint', {}, 'These become choices in your route. The code you write here goes straight into the export.'), r.mechanisms.map(mechanism),
      button('Add a mechanism', { onclick: () => edit((_, b) => { const id = uid(); open.add(id); b.mechanisms.push({ id, name: 'New mechanism', anim: 'none', pros: '', vex: '' }); }) }, 'plus')),
    section('Controller gains', h('p.hint', {}, 'Copy these from your chassis setup so the simulation drives like your robot.'),
      fold('lat', 'Driving', h('div.trio', {}, gain('lateral', 'kP', 'kP'), gain('lateral', 'kI', 'kI', { step: 0.1 }), gain('lateral', 'kD', 'kD')), h('div.pair', {}, gain('lateral', 'slew', 'Slew'), gain('lateral', 'windup', 'Windup')),
        h('div.pair', {}, gain('lateral', 'smallErr', 'Small error', { unit: 'in' }), gain('lateral', 'smallT', 'for', { unit: 'ms', step: 10, places: 0 })), h('div.pair', {}, gain('lateral', 'largeErr', 'Large error', { unit: 'in' }), gain('lateral', 'largeT', 'for', { unit: 'ms', step: 10, places: 0 }))),
      fold('ang', 'Turning', h('div.trio', {}, gain('angular', 'kP', 'kP', { step: 0.1 }), gain('angular', 'kI', 'kI', { step: 0.1 }), gain('angular', 'kD', 'kD')), h('div.pair', {}, gain('angular', 'slew', 'Slew'), gain('angular', 'windup', 'Windup')),
        h('div.pair', {}, gain('angular', 'smallErr', 'Small error', { unit: '°' }), gain('angular', 'smallT', 'for', { unit: 'ms', step: 10, places: 0 })), h('div.pair', {}, gain('angular', 'largeErr', 'Large error', { unit: '°' }), gain('angular', 'largeT', 'for', { unit: 'ms', step: 10, places: 0 }))),
      button('Reset to the defaults', { kind: 'quiet', onclick: () => edit((_, b) => { const d = defaultRobot(); b.lateral = d.lateral; b.angular = d.angular; }) }, 'undo')),
  ];
}
const ANIMS = [['none', 'Nothing'], ['intake-on', 'Intake spins'], ['intake-off', 'Intake stops'], ['lift-up', 'Lift goes up'], ['lift-down', 'Lift comes down'], ['claw-open', 'Claw opens'], ['claw-close', 'Claw closes']];
function mechanism(m) {
  const get = () => state.robot.mechanisms.find((q) => q.id === m.id) || m;
  const set = (k) => (v) => edit((_, b) => { b.mechanisms.find((q) => q.id === m.id)[k] = v; }, { merge: `me${m.id}${k}` });
  const name = h('span', {}, m.name); name.sync = () => { name.textContent = get().name; }; use(name);
  const code = (label, k) => { const t = use(text({ label, area: true, max: 600, get: () => get()[k], set: set(k) })); t.classList.add('codebox'); t.querySelector('textarea').spellcheck = false; return t; };
  return fold(m.id, name, use(text({ label: 'Name', max: 40, get: () => get().name, set: set('name') })),
    use(select({ label: 'Shown as', options: () => ANIMS.map(([id, label]) => ({ id, label })), get: () => get().anim, set: set('anim') })),
    code('PROS code', 'pros'), code('VEXcode code', 'vex'),
    button('Delete mechanism', { kind: 'quiet', onclick: () => edit((_, b) => { b.mechanisms = b.mechanisms.filter((q) => q.id !== m.id); }) }, 'trash'));
}

// ------------------------------------------------------------------ checks
function checksPanel() {
  const { issues, score } = derived.checks, out = [];
  if (score) {
    out.push(h('div.score', {}, h('strong', {}, String(score.total)), h('span', {}, 'points', h('small', {}, field().mode === 'skills' ? 'in a 60 second run' : 'on the field at the buzzer'))));
    if (score.perGoal.some((g) => g.points) || score.mid) out.push(h('ul.tally', {}, score.perGoal.filter((g) => g.points).map((g) => h('li', {}, h('span', {}, g.name), h('span.pins', { 'aria-label': `${g.own} alliance halves, ${g.owned ? g.yellow : 0} yellow halves` },
      Array.from({ length: g.own }, () => h(`i.${current().alliance}`)), g.owned && Array.from({ length: g.yellow }, () => h('i.yellow'))), h('b', {}, String(g.points)))),
      score.mid > 0 && h('li', {}, h('span', {}, 'Ends in the midfield'), h('span'), h('b', {}, String(POINTS.midfield)))));
    if (score.awp) { const all = score.awp.every((a) => a.ok);
      out.push(section(all ? 'Win point: ready' : 'Win point', h('ul.awp', {}, score.awp.map((a) => h('li', { class: a.ok ? 'ok' : '' }, h('span', {}, a.label), h('b', {}, a.value), h('i', { style: { '--p': a.part } })))),
        h('p.hint', {}, 'Standard events. Your partner’s pins count too, and neither robot may touch the wall at the end.'))); }
  }
  if (derived.partner) out.push(section('With your partner', issue(derived.conflict === null ? { level: 'ok', title: 'The robots stay apart', detail: `Checked against “${derived.partner.routine.name}”.` } : { level: 'bad', title: 'The robots collide', detail: `At ${derived.conflict.toFixed(1)} s with “${derived.partner.routine.name}”.`, t: derived.conflict })));
  const order = { bad: 0, warn: 1, ok: 2 };
  out.push(section(score ? 'Route checks' : null, h('div.issues', {}, [...issues].sort((a, b) => order[a.level] - order[b.level]).map(issue)),
    !current().steps.length && h('p.hint', {}, 'Add steps to check them for collisions, time and rule problems.')));
  out.push(section('Compare with your robot', state.log ? logStats() : h('p.hint', {}, 'Record odometry on the real robot and lay it over the plan.'),
    h('div.stack', {}, button(state.log ? 'Load another log' : 'Load a run log', { onclick: openLog }, 'upload'), state.log && button('Remove the log', { kind: 'quiet', onclick: () => { state.log = null; emit({ log: true, route: true }); } }, 'x'))));
  return out;
}
function logStats() {
  const c = compareLog(state.log.rows, derived.sim);
  return h('dl.readout', {}, [['Average error', `${c.mean.toFixed(1)} in`], ['Worst', `${c.worst.d.toFixed(1)} in at ${c.worst.t.toFixed(1)} s`], ['Error at the end', `${c.end.toFixed(1)} in`]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))));
}
function issue(q) {
  const inner = [h('span.issue-ico', {}, icon({ ok: 'check', warn: 'warn', bad: 'stop' }[q.level], 18)), h('span', {}, h('b', {}, q.title, q.rule && h('em', { title: `Game manual rule ${q.rule}` }, q.rule)), h('small', {}, q.detail))];
  if (q.t === undefined && q.step === undefined) return h(`div.issue.${q.level}`, {}, inner);
  return h(`button.issue.${q.level}`, { type: 'button', onclick: () => { if (q.step !== undefined) act.select(q.step, { tab: false }); act.seek(q.t ?? 0); } }, inner);
}
