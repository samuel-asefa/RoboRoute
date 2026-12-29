// Routes, run logs, shortcuts, the command search and the notebook page.
import { state, derived, current, field, open, addRoutine, emit } from '../store.js';
import { TEMPLATES } from '../core/templates.js';
import { fieldById } from '../core/fields.js';
import { simulate } from '../core/sim.js';
import { parseLog } from '../core/codegen.js';
import { HALF } from '../core/geometry.js';
import * as act from '../actions.js';
import { h, button, iconButton, dialog, menu, toast } from './dom.js';
import { icon } from './icons.js';
import { exportFile, importFiles, pickFile } from '../share.js';
import { stage } from './workspace.js';

const THUMB = { 'override-match': 'override-matches', 'override-skills': 'override-skills', 'push-back-match': 'push-back-matches', 'push-back-skills': 'push-back-skills', 'high-stakes-match': 'high-stakes-matches', 'high-stakes-skills': 'high-stakes-skills', 'over-under-match': 'over-under-matches', 'over-under-skills': 'over-under-skills' };
const images = new Map();
const thumbImage = (id) => { const n = THUMB[id] || 'empty-field'; if (!images.has(n)) { const i = new Image(); i.src = `img/fields/${n}.jpg`; images.set(n, i.decode().then(() => i, () => null)); } return images.get(n); };
function thumb(r) {
  const c = h('canvas', { width: 420, height: 420, 'aria-hidden': 'true' }), f = fieldById(r.fieldId), sim = simulate(r, state.robot, f);
  thumbImage(r.fieldId).then((img) => {
    const g = c.getContext('2d'), k = 420 / (HALF * 2 + 3.5), X = (x) => 210 + x * k, Y = (y) => 210 - y * k;
    g.fillStyle = '#54595e'; g.fillRect(0, 0, 420, 420); if (img) g.drawImage(img, 0, 0, 420, 420);
    g.fillStyle = 'rgba(16,19,22,.12)'; g.fillRect(0, 0, 420, 420);
    g.lineJoin = g.lineCap = 'round';
    for (const [w, col] of [[9, 'rgba(10,26,18,.75)'], [5.5, '#5bf09a']]) { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); for (let i = 0; i < sim.t.length; i += 6) g.lineTo(X(sim.x[i]), Y(sim.y[i])); g.stroke(); }
    g.save(); g.translate(X(r.start.x), Y(r.start.y)); g.rotate(r.start.h * Math.PI / 180);
    g.fillStyle = r.alliance === 'blue' ? '#1279bd' : '#c8202f'; g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -26); g.lineTo(19, 20); g.lineTo(0, 11); g.lineTo(-19, 20); g.closePath(); g.stroke(); g.fill(); g.restore();
  });
  return { c, total: sim.total };
}

export function openRoutes() {
  let d; const grid = h('div.cards'), examples = h('div.cards');
  const draw = () => {
    grid.replaceChildren(...[...state.routines].sort((a, b) => b.updated - a.updated).map((r) => {
      const t = thumb(r), f = fieldById(r.fieldId), more = iconButton('more', `More for ${r.name}`, { 'data-tip': null, onclick: () => menu(more, [
        { label: 'Duplicate', icon: 'dup', run: () => { act.duplicateRoute(r.id); d.close(); } },
        { label: 'Export file', icon: 'download', run: () => exportFile(r) }, '-',
        { label: 'Delete', icon: 'trash', danger: true, run: () => { act.deleteRoute(r.id); draw(); } }], { align: 'end' }) });
      return h('article.card', { class: r.id === state.currentId ? 'on' : '' }, h('button.card-main', { type: 'button', onclick: () => { open(r.id); d.close(); } }, t.c, h('b', {}, r.name), h('small', {}, `${f.name}, ${r.steps.length ? `${t.total.toFixed(1)} s` : 'empty'}`)), more);
    }));
    examples.replaceChildren(...TEMPLATES.map((tp) => { const r = tp.make(), t = thumb(r); return h('article.card', {}, h('button.card-main', { type: 'button', onclick: () => { addRoutine(r); d.close(); } }, t.c, h('b', {}, tp.title), h('small', {}, tp.blurb))); }));
  };
  draw();
  d = dialog('Your routes', [grid, h('h3', {}, 'Start from an example'), examples], { cls: 'wide', head: h('div.sheet-tools', {}, button('Import', { onclick: () => pickFile('.json,application/json', (f) => { importFiles(f); d.close(); }, true) }, 'upload'), button('New route', { kind: 'primary', onclick: () => { act.newRoute(); d.close(); } }, 'plus')) });
}

export function openLog() {
  const area = h('textarea.log', { placeholder: 'time, x, y, heading\n0, -62.7, -37, 90\n20, -62.5, -37, 90', spellcheck: false, 'aria-label': 'Log text', rows: 9 }), err = h('p.error', { role: 'alert' });
  const load = (text) => { try { state.log = { rows: parseLog(text) }; state.tab = 'checks'; d.close(); emit({ log: true, route: true, tab: true }); toast('Log loaded. The orange line is where your robot really went.'); } catch (e) { err.textContent = e.message; } };
  const code = 'while (true) {\n  lemlib::Pose p = chassis.getPose();\n  printf("%d,%.2f,%.2f,%.2f\\n", pros::millis(), p.x, p.y, p.theta);\n  pros::delay(20);\n}';
  const d = dialog('Load a run log', [
    h('p', {}, 'Paste what your robot printed, or open a CSV. Columns can be time, x, y and heading in any order if the first line names them.'), area, err,
    h('details.fold', {}, h('summary', {}, 'How to record one with LemLib', icon('down', 16)), h('div.fold-body', {}, h('p.hint', {}, 'Run this in its own task during autonomous, then save the terminal output.'), h('pre.snippet', {}, code))),
    h('div.sheet-foot', {}, button('Open a file', { onclick: () => pickFile('.csv,.txt,.log,text/*', async ([f]) => load(await f.text())) }, 'upload'), button('Show it on the field', { kind: 'primary', onclick: () => load(area.value) }))]);
}

export function openShortcuts(commands) {
  const rows = commands.filter((c) => c.key), groups = [...new Set(rows.map((c) => c.group))];
  dialog('Keyboard and mouse', [
    h('div.keys', {}, groups.map((g) => h('section', {}, h('h3', {}, g), h('dl', {}, rows.filter((c) => c.group === g).map((c) => h('div', {}, h('dt', {}, c.label), h('dd', {}, c.key.split(' ').map((k) => h('kbd', {}, k)))))))),
      h('section', {}, h('h3', {}, 'On the field'), h('dl', {}, [['Orbit', 'Drag empty space'], ['Pan', 'Right-drag, or Space and drag'], ['Zoom', 'Scroll or pinch'], ['Turn the robot', 'Scroll over the selected point'], ['Add a point on the path', 'Double-click the line'], ['No snapping', 'Hold Alt'], ['Straight line, 45° steps', 'Hold Shift']].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))))))], { cls: 'wide' });
}

export function openPalette(commands) {
  let at = 0, list = [];
  const input = h('input', { type: 'text', placeholder: 'Search commands and routes', 'aria-label': 'Search commands', autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list' }), box = h('div.pal-list', { role: 'listbox', id: 'palette-list' });
  const all = [...commands.filter((c) => c.run && (!c.when || c.when())), ...state.routines.filter((r) => r.id !== state.currentId).map((r) => ({ label: `Open “${r.name}”`, icon: 'file', group: 'Routes', run: () => open(r.id) }))];
  const go = (c) => { d.close(); c.run(); };
  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    list = all.filter((c) => words.every((w) => `${c.label} ${c.group} ${c.words || ''}`.toLowerCase().includes(w)));
    at = Math.min(at, Math.max(0, list.length - 1));
    box.replaceChildren(...(list.length ? list.map((c, i) => h('button', { type: 'button', role: 'option', 'aria-selected': i === at, tabIndex: -1, onclick: () => go(c), onpointermove: () => { if (at !== i) { at = i; [...box.children].forEach((b, k) => b.setAttribute('aria-selected', k === at)); } } }, icon(c.icon || 'right', 18), h('span', {}, c.label), c.key && c.key.split(' ').map((k) => h('kbd', {}, k)))) : [h('p.hint', {}, 'Nothing matches that.')]));
    box.children[at]?.scrollIntoView?.({ block: 'nearest' });
  };
  input.addEventListener('input', () => { at = 0; draw(); });
  input.addEventListener('keydown', (e) => { const n = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (n && list.length) { e.preventDefault(); at = (at + n + list.length) % list.length; draw(); } if (e.key === 'Enter' && list[at]) { e.preventDefault(); go(list[at]); } });
  const d = dialog('Commands', [input, box], { cls: 'palette' }); draw(); input.focus();
}

/** One printable page for an engineering notebook. */
export function openNotebook() {
  const r = current(), f = field(), s = derived.sim, sc = derived.checks.score, seg = new Map(s.segments.map((q) => [q.step, q]));
  const keep = state.selected, time = state.time; state.selected = null; act.seek(0); emit({ select: true });
  const img = stage.snapshot(1500, 1500, 'top', '#ffffff'); state.selected = keep; act.seek(time); emit({ select: true });
  const bad = derived.checks.issues.filter((q) => q.level !== 'ok');
  const page = h('div.notebook', {}, h('header', {}, h('h1', {}, r.name), h('p', {}, `Team ${state.robot.team}. ${f.name}, ${r.alliance} alliance. ${new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}. Simulated in RoboRoute.`)),
    h('div.nb-top', {}, h('img', { src: img, alt: 'Route from above' }), h('dl', {}, [['Time', `${s.total.toFixed(1)} s of ${f.limit} s`], sc && ['Points', String(sc.total)], sc?.awp && ['Win point tasks', `${sc.awp.filter((a) => a.ok).length} of 3`], ['Start', `${act.fmt(r.start.x)}, ${act.fmt(r.start.y)}, ${act.fmt(r.start.h, 0)}°`], ['Robot', `${state.robot.width} × ${state.robot.length} in, ${state.robot.weight} lb`], ['Drive', `${state.robot.motors} motors, ${Math.round(s.top)} in/s`]].filter(Boolean).map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))))),
    h('table', {}, h('thead', {}, h('tr', {}, ['#', 'Step', 'Note', 'Ends at'].map((t) => h('th', {}, t)))), h('tbody', {}, r.steps.map((q, i) => { const e = act.describe(q, i); return h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, e.title), h('td', {}, q.note || e.sub || ''), h('td', {}, seg.get(i) ? `${seg.get(i).t1.toFixed(1)} s` : '')); }))),
    r.notes && [h('h2', {}, 'Notes'), h('p.nb-notes', {}, r.notes)], bad.length > 0 && [h('h2', {}, 'To look at'), h('ul', {}, bad.map((q) => h('li', {}, `${q.title}. ${q.detail}`)))]);
  dialog('Notebook page', page, { cls: 'wide paper', head: h('div.sheet-tools', {}, button('Print or save as PDF', { kind: 'primary', onclick: () => print() }, 'file')) });
}
