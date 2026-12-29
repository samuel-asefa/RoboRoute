// Left panel: the route as a list you can read, reorder and scrub.
import { state, derived, current, edit, onChange } from '../store.js';
import { FIELDS } from '../core/fields.js';
import * as act from '../actions.js';
import { h, $, iconButton, menu, select, segmented } from './dom.js';
import { icon } from './icons.js';
import { onTick, syncMarks } from './workspace.js';

let list, rows = [], controls = [], active = -2;

export function mount(root) {
  const name = h('input.route-name', { 'aria-label': 'Route name', maxLength: 80, autocomplete: 'off', spellcheck: false });
  name.addEventListener('input', () => edit((r) => { r.name = name.value || 'Untitled route'; }, { merge: 'name' }));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { name.blur(); e.stopPropagation(); } });
  name.sync = () => { if (document.activeElement !== name) name.value = current().name; };
  const fieldPick = select({ label: 'Field', hideLabel: true, options: () => FIELDS.map((f) => ({ id: f.id, label: f.name })), get: () => current().fieldId, set: act.setField });
  const side = segmented({ label: 'Alliance', small: true, options: [{ id: 'red', label: 'Red', swatch: 'var(--red)' }, { id: 'blue', label: 'Blue', swatch: 'var(--blue)' }], get: () => current().alliance, set: (v) => { if (v !== current().alliance) act.swapAlliance(); } });
  controls = [name, fieldPick, side];
  list = h('ol.steps', { 'aria-label': 'Steps' });
  const add = h('button.add-step', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => addMenu(e.currentTarget) }, icon('plus', 18), h('span', {}, 'Add step'));
  root.append(h('div.route-head', {}, name, h('div.route-meta', {}, fieldPick, side)), list, h('div.steps-foot', {}, add));
  onChange((w) => { if (w.route || w.opened) render(); if (w.select || w.hover) mark(); if (w.time) tick(); });
  onTick(tick);
  render();
}
export function addMenu(anchor) {
  menu(anchor, [
    { label: 'Drive', sub: 'Straight to a point', icon: 'move', key: 'A', run: () => act.addStep('move') },
    { label: 'Drive to pose', sub: 'Arrive facing a heading', icon: 'pose', run: () => act.addStep('pose') },
    { label: 'Curve', sub: 'Follow a drawn path', icon: 'curve', key: 'C', run: () => act.addStep('curve') }, '-',
    { label: 'Turn', sub: 'To a heading', icon: 'turn', run: () => act.addStep('turn') },
    { label: 'Face a point', sub: 'Aim at a goal or object', icon: 'face', key: 'T', run: () => act.addStep('face') },
    { label: 'Swing', sub: 'Turn on one side of the drive', icon: 'swing', run: () => act.addStep('swing') }, '-',
    { label: 'Mechanism', sub: 'Intake, lift, claw, scoring', icon: 'action', run: () => act.addStep('action') },
    { label: 'Wait', icon: 'wait', run: () => act.addStep('wait') },
  ], { cls: 'wide' });
}

function render() {
  controls.forEach((c) => c.sync());
  const r = current(), segs = new Map(derived.sim.segments.map((s) => [s.step, s]));
  const bad = new Map();
  for (const q of derived.checks.issues) if (q.level !== 'ok' && q.step !== undefined && (!bad.has(q.step) || q.level === 'bad')) bad.set(q.step, q);
  const focus = list.contains(document.activeElement) ? document.activeElement.closest('li')?.dataset.i : null;
  const items = [-1, ...r.steps.keys()].map((i) => {
    const s = r.steps[i], d = act.describe(s, i), seg = segs.get(i), issue = bad.get(i);
    const time = seg ? seg.t1 - seg.t0 : 0;
    const li = h('li.step', { 'data-i': i, 'data-kind': s?.type || 'start', class: d.points ? 'points' : '' },
      h('button.step-main', { type: 'button', onclick: () => act.select(i, { seek: true }) },
        h('span.step-ico', {}, icon(d.icon, 18)),
        h('span.step-text', {}, h('b', {}, i >= 0 && h('span.n', {}, String(i + 1)), h('span', {}, d.title)), (s?.note || d.sub) && h('small', {}, s?.note || d.sub)),
        issue && h(`span.flag.${issue.level}`, { title: issue.title }, icon(issue.level === 'bad' ? 'stop' : 'warn', 16)),
        i >= 0 && h('span.step-time', {}, time >= 0.05 ? time.toFixed(1) : '')),
      i >= 0 && h('span.grip', { title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip', 16)),
      h('span.step-progress', {}));
    li.addEventListener('pointerenter', () => { if (state.hover !== i) { state.hover = i; syncMarks(); } });
    li.addEventListener('pointerleave', () => { state.hover = null; syncMarks(); });
    li.addEventListener('contextmenu', (e) => { if (i < 0) return; e.preventDefault(); act.select(i); rowMenu(li.querySelector('.step-main'), i); });
    li.addEventListener('keydown', (e) => {
      if (e.altKey && i >= 0 && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); const to = i + (e.key === 'ArrowUp' ? -1 : 1); act.moveStep(i, to); focusRow(to); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); focusRow(i + (e.key === 'ArrowUp' ? -1 : 1)); }
    });
    li.querySelector('.grip')?.addEventListener('pointerdown', (e) => reorder(e, li, i));
    return li;
  });
  if (!r.steps.length) items.push(h('li.empty', {}, h('p', {}, 'Nothing here yet.'), h('p', {}, 'Pick the Drive tool and click the field. Drag as you click to set the heading.')));
  const top = list.scrollTop;
  list.replaceChildren(...items); list.scrollTop = top;
  rows = items.filter((e) => e.dataset.i !== undefined);
  if (focus !== null && focus !== undefined) focusRow(Number(focus));
  active = -2; mark(); tick();
}
function rowMenu(anchor, i) {
  menu(anchor, [
    { label: 'Duplicate', icon: 'dup', run: () => act.duplicateStep(i) },
    { label: 'Move up', icon: 'undo', disabled: i === 0, run: () => act.moveStep(i, i - 1) },
    { label: 'Move down', icon: 'redo', disabled: i === current().steps.length - 1, run: () => act.moveStep(i, i + 1) },
    { label: 'Remove everything after', icon: 'x', disabled: i === current().steps.length - 1, run: () => act.trimAfter(i) }, '-',
    { label: 'Delete', icon: 'trash', danger: true, run: () => act.removeStep(i) },
  ]);
}
const focusRow = (i) => rows.find((r) => Number(r.dataset.i) === i)?.querySelector('.step-main').focus();
function mark() {
  for (const r of rows) {
    const i = Number(r.dataset.i), on = state.selected === i;
    r.classList.toggle('on', on); r.classList.toggle('hot', state.hover === i);
    r.querySelector('.step-main').setAttribute('aria-current', on ? 'step' : 'false');
    if (on && !state.playing) r.scrollIntoView({ block: 'nearest' });
  }
}
function tick() {
  const t = state.time, seg = t > 0 ? derived.sim.segments.find((s) => t < s.t1 && t >= s.t0) : null;
  const now = seg ? seg.step : -2;
  if (now !== active) {
    rows.forEach((r) => r.classList.toggle('now', Number(r.dataset.i) === now));
    if (state.playing && now >= 0) rows[now + 1]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    active = now;
  }
  if (seg) { const k = (t - seg.t0) / Math.max(0.01, seg.t1 - seg.t0); rows[now + 1]?.style.setProperty('--p', k < 0.03 ? 0 : k.toFixed(3)); }
}

function reorder(e, li, from) {
  e.preventDefault();
  const grip = e.currentTarget; grip.setPointerCapture(e.pointerId);
  const y0 = e.clientY, all = rows.slice(1), size = li.getBoundingClientRect().height + 2, tops = all.map((r) => r.offsetTop), s0 = list.scrollTop;
  let to = from; li.classList.add('dragging');
  const move = (m) => {
    const box = list.getBoundingClientRect();
    if (m.clientY > box.bottom - 30) list.scrollTop += 8; else if (m.clientY < box.top + 30) list.scrollTop -= 8;
    const dy = m.clientY - y0 + list.scrollTop - s0;
    li.style.transform = `translateY(${dy}px)`;
    const mid = tops[from] + dy + size / 2;
    to = tops.reduce((best, top, k) => (mid > top ? k : best), 0);
    all.forEach((r, k) => { if (r !== li) r.style.transform = k > from && k <= to ? `translateY(${-size}px)` : k < from && k >= to ? `translateY(${size}px)` : ''; });
  };
  const end = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end);
    li.classList.remove('dragging'); all.forEach((r) => { r.style.transform = ''; });
    act.moveStep(from, to);
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
}
