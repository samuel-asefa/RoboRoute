// Starts RoboRoute and wires the shell together.
import { state, derived, current, field, load, flush, onChange, emit, undo, redo, canUndo, canRedo, storage, save } from './store.js';
import * as act from './actions.js';
import * as space from './ui/workspace.js';
import * as steps from './ui/steps.js';
import * as inspector from './ui/inspector.js';
import * as timeline from './ui/timeline.js';
import * as code from './ui/code.js';
import { openRoutes, openShortcuts, openPalette, openNotebook, openLog } from './ui/dialogs.js';
import { shareLink, openLink, exportFile, importFiles, pickFile, setFieldImage, restoreFieldImage } from './share.js';
import { h, $, button, iconButton, segmented, toggle, menu, popover, closeMenu, toast, download } from './ui/dom.js';
import { icon, LOGO } from './ui/icons.js';
import { TEMPLATES } from './core/templates.js';
import { VERSION } from './version.js';

const mac = /Mac|iPhone|iPad/.test(navigator.platform), MOD = mac ? '⌘' : 'Ctrl';
const small = () => matchMedia('(max-width: 900px)').matches;

// ---------------------------------------------------------------- commands
const setTool = (t) => { state.tool = state.tool === t && t !== 'select' ? 'select' : t; if (state.tool === 'draw') { state.show.sketches = true; state.tab = 'step'; } space.resetTool(); space.syncSketch(); emit({ tool: true, tab: true }); };
const setShow = (k) => { state.show[k] = !state.show[k]; save(); space.syncPath(); space.syncMarks(); space.syncSketch(); emit({ show: true }); };
const setTheme = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); save(); };
function applyTheme() { document.documentElement.dataset.theme = state.theme; space.stage?.setTheme(state.theme === 'dark'); $('meta[name=theme-color]').content = state.theme === 'dark' ? '#15181b' : '#eef0f2'; emit({ theme: true }); }
const nudge = (dx, dy) => { const i = state.selected, s = i === -1 ? current().start : current().steps[i]; if (s && 'x' in s) act.setPoint(i, act.snapPoint({ x: s.x + dx, y: s.y + dy }, true), `nudge${i}`); };
const turn = (d) => { const i = state.selected, v = i === null ? undefined : act.headingOf(i); if (v !== undefined) act.setHeading(i, v + d); };
const picture = () => { const keep = state.selected; state.selected = null; space.syncMarks(); download(`${current().name.replace(/[^\w]+/g, '-').toLowerCase()}.png`, space.stage.snapshot(2400, 1600, state.view === 'top' ? 'top' : 'orbit', state.theme === 'dark' ? '#15181b' : '#eef0f2')); state.selected = keep; space.syncMarks(); };
const has = () => state.selected !== null && state.selected >= 0;

const commands = [
  { group: 'Playback', label: 'Play or pause', key: 'Space', icon: 'play', run: act.togglePlay },
  { group: 'Playback', label: 'Back to the start', key: 'Home', icon: 'restart', run: () => act.seek(0) },
  { group: 'Playback', label: 'Previous step', key: '[', icon: 'undo', run: () => act.select(Math.max(-1, (state.selected ?? 0) - 1), { seek: true }) },
  { group: 'Playback', label: 'Next step', key: ']', icon: 'redo', run: () => act.select(Math.min(current().steps.length - 1, (state.selected ?? -2) + 1), { seek: true }) },
  { group: 'Tools', label: 'Select', key: 'V', icon: 'select', run: () => setTool('select') },
  { group: 'Tools', label: 'Drive', key: 'A', icon: 'move', run: () => setTool('move') },
  { group: 'Tools', label: 'Curve', key: 'C', icon: 'curve', run: () => setTool('curve') },
  { group: 'Tools', label: 'Face a point', key: 'T', icon: 'face', run: () => setTool('face') },
  { group: 'Tools', label: 'Measure', key: 'M', icon: 'measure', run: () => setTool('measure') },
  { group: 'Tools', label: 'Draw', key: 'D', icon: 'draw', run: () => setTool('draw') },
  { group: 'Edit', label: 'Undo', key: `${MOD} Z`, icon: 'undo', run: () => undo() || toast('Nothing to undo.') },
  { group: 'Edit', label: 'Redo', key: `⇧ ${MOD} Z`, icon: 'redo', run: () => redo() || toast('Nothing to redo.') },
  { group: 'Edit', label: 'Duplicate step', key: `${MOD} D`, icon: 'dup', run: () => act.duplicateStep(), when: has },
  { group: 'Edit', label: 'Delete step', key: mac ? '⌫' : 'Del', icon: 'trash', run: () => act.removeStep(), when: has },
  { group: 'Edit', label: 'Remove every step after this one', icon: 'x', run: () => act.trimAfter(), when: has },
  { group: 'Edit', label: 'Nudge a point or drawing', key: '← ↑ ↓ →' },
  { group: 'Edit', label: 'Turn the heading', key: 'R', icon: 'rotate', run: () => turn(15) },
  { group: 'Edit', label: 'Clear all steps', icon: 'trash', run: act.clearSteps },
  { group: 'View', label: '3D view', key: '1', icon: 'layers', run: () => space.setView('orbit') },
  { group: 'View', label: 'Top view', key: '2', icon: 'grid', run: () => space.setView('top') },
  { group: 'View', label: 'Follow the robot', key: '3', icon: 'robot', run: () => space.setView('follow') },
  { group: 'View', label: 'Driver view', key: '4', icon: 'eye', run: () => space.setView('driver') },
  { group: 'View', label: 'Show the area the robot covers', key: 'S', icon: 'box', run: () => setShow('sweep') },
  { group: 'View', label: 'Show the robot at every point', key: 'G', icon: 'robot', run: () => setShow('ghosts') },
  { group: 'View', label: 'Show drawings', key: 'H', icon: 'draw', run: () => setShow('sketches') },
  { group: 'View', label: 'Light or dark', icon: 'moon', run: setTheme, words: 'theme mode' },
  { group: 'Route', label: 'Get code', key: 'E', icon: 'code', run: () => code.show(), words: 'export lemlib ez jar' },
  { group: 'Route', label: 'Your routes', key: 'L', icon: 'grid', run: openRoutes, words: 'library open' },
  { group: 'Route', label: 'New route', key: 'N', icon: 'plus', run: () => act.newRoute() },
  { group: 'Route', label: 'Duplicate route', icon: 'dup', run: () => act.duplicateRoute() },
  { group: 'Route', label: 'Swap alliance', key: 'F', icon: 'rotate', run: act.swapAlliance, words: 'flip red blue' },
  { group: 'Route', label: 'Mirror to the other start side', icon: 'mirror', run: act.mirrorRoute, when: () => field().mirror && field().mirror !== 'none' },
  { group: 'Route', label: 'Copy a share link', icon: 'share', run: shareLink },
  { group: 'Route', label: 'Export a file', key: `${MOD} S`, icon: 'download', run: () => exportFile(), words: 'save json' },
  { group: 'Route', label: 'Import a file', key: `${MOD} O`, icon: 'upload', run: () => pickFile('.json,application/json', importFiles, true), words: 'open load json' },
  { group: 'Route', label: 'Notebook page', icon: 'book', run: openNotebook, words: 'print pdf engineering' },
  { group: 'Route', label: 'Save a picture', icon: 'camera', run: picture, words: 'png image' },
  { group: 'Route', label: 'Load a run log', icon: 'upload', run: openLog, words: 'odometry csv compare' },
  { group: 'Help', label: 'Search commands', key: `${MOD} K`, icon: 'search', run: () => openPalette(commands) },
  { group: 'Help', label: 'Keyboard and mouse', key: '?', icon: 'help', run: () => openShortcuts(commands) },
];
const run = (label) => commands.find((c) => c.label === label).run();

addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.closest?.('input:not([type=checkbox]):not([type=range]), textarea, select');
  const mod = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
  if (mod && k === 'k') { e.preventDefault(); return openPalette(commands); }
  if (mod && k === 's') { e.preventDefault(); return exportFile(); }
  if (mod && k === 'o') { e.preventDefault(); return run('Import a file'); }
  if (typing) return;
  if (mod && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
  if (mod && k === 'y') { e.preventDefault(); return redo(); }
  if (mod && k === 'd') { e.preventDefault(); if (state.tool === 'draw' && space.duplicateSketch()) return; return act.duplicateStep(); }
  if (mod || e.altKey) return;
  if (k === ' ') { if (e.target.closest?.('button, summary, [role=menu]') && !e.target.closest('.play')) return; e.preventDefault(); if (!e.repeat) act.togglePlay(); return; }
  if (k === 'escape') { if (closeMenu()) return; if (state.tool !== 'select') return setTool('select'); if (code.codeOpen()) return code.show(false); if (state.selected !== null) act.select(null); return; }
  if (k === 'backspace' || k === 'delete') { e.preventDefault(); if (state.tool === 'draw' && space.deleteSketch()) return; if (has()) act.removeStep(); return; }
  const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] }[k];
  if (arrow && state.tool === 'draw') { const d = e.shiftKey ? 6 : 0.5; if (space.nudgeSketch(arrow[0] * d, arrow[1] * d)) return e.preventDefault(); }
  if (arrow) { if (state.selected === null) { if (arrow[0]) act.seek(state.time + arrow[0] * (e.shiftKey ? 1 : 0.1)); return; } e.preventDefault(); const d = e.shiftKey ? 6 : 0.5; return nudge(arrow[0] * d, arrow[1] * d); }
  if (k === 'r') return turn(e.shiftKey ? -15 : 15);
  const c = commands.find((q) => q.key && q.key.toLowerCase() === k);
  if (c?.run && (!c.when || c.when())) { e.preventDefault(); c.run(); }
});

// ------------------------------------------------------------------- shell
function topbar() {
  const brand = h('button.brand', { type: 'button', 'aria-haspopup': 'menu', 'aria-label': 'RoboRoute menu', onclick: () => menu(brand, [
    { label: 'Your routes', icon: 'grid', key: 'L', run: openRoutes }, { label: 'New route', icon: 'plus', key: 'N', run: () => act.newRoute() }, '-',
    { label: 'Import a file', icon: 'upload', run: () => run('Import a file') }, { label: 'Export a file', icon: 'download', run: () => exportFile() },
    { label: 'Notebook page', icon: 'book', run: openNotebook }, { label: 'Save a picture', icon: 'camera', run: picture }, '-',
    { label: 'Search commands', icon: 'search', key: `${MOD}K`, run: () => openPalette(commands) }, { label: 'Keyboard and mouse', icon: 'help', key: '?', run: () => openShortcuts(commands) },
    { label: 'What’s new', sub: `Version ${VERSION}`, icon: 'flag', run: () => window.open('https://github.com/samuel-asefa/RoboRoute/releases', '_blank', 'noopener') },
    { label: state.theme === 'dark' ? 'Light mode' : 'Dark mode', icon: state.theme === 'dark' ? 'sun' : 'moon', run: setTheme }]) });
  brand.innerHTML = LOGO; brand.append(h('span', {}, 'RoboRoute'), icon('down', 16));
  const views = segmented({ label: 'View', options: [{ id: 'orbit', label: '3D' }, { id: 'top', label: 'Top' }, { id: 'follow', label: 'Follow' }, { id: 'driver', label: 'Driver' }], get: () => state.view, set: space.setView });
  const show = iconButton('layers', 'What to show', { 'aria-haspopup': 'true', onclick: () => popover(show, h('div.opts', {},
    toggle({ label: 'Color the path by speed', get: () => state.show.speed, set: () => setShow('speed') }), toggle({ label: 'Area the robot covers', get: () => state.show.sweep, set: () => setShow('sweep') }),
    toggle({ label: 'Robot at every point', get: () => state.show.ghosts, set: () => setShow('ghosts') }), toggle({ label: 'Drawings', get: () => state.show.sketches, set: () => setShow('sketches') }),
    h('div.lbl', {}, 'Snap points to', segmented({ label: 'Snap', small: true, options: [{ id: 0, label: 'Off' }, { id: 0.5, label: '½ in' }, { id: 1, label: '1 in' }], get: () => state.snap, set: (v) => { state.snap = Number(v); save(); } }))), { align: 'center' }) });
  const u = iconButton('undo', 'Undo', { onclick: undo }), r = iconButton('redo', 'Redo', { onclick: redo });
  const get = button('Get code', { 'aria-label': 'Get code', kind: 'primary', onclick: () => code.show() }, 'code');
  $('#top').append(h('div.bar', {}, brand), h('div.bar.views', {}, views, show),
    h('div.bar', {}, u, r, iconButton('grid', 'Your routes', { onclick: openRoutes }), iconButton('share', 'Copy a share link', { onclick: shareLink }), get));
  const sync = () => { u.disabled = !canUndo(); r.disabled = !canRedo(); views.sync(); get.setAttribute('aria-pressed', code.codeOpen()); };
  onChange((w) => { if (w.route || w.view || w.layout) sync(); }); sync();
}

function dock() {
  const tools = [['select', 'Select', 'V'], ['move', 'Drive', 'A'], ['curve', 'Curve', 'C'], ['face', 'Face a point', 'T'], ['measure', 'Measure', 'M'], ['draw', 'Draw', 'D']];
  const btns = tools.map(([id, label, key]) => h('button', { type: 'button', 'data-id': id, 'aria-label': label, 'data-tip': label, 'data-key': key, onclick: () => setTool(id) }, icon(id, 22)));
  $('#dock').append(...btns);
  const sync = () => btns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === state.tool));
  onChange((w) => { if (w.tool || w.route) sync(); }); sync();
}

/** Phones get one sheet at a time under the field. */
function sheetNav() {
  const nav = $('#sheets'), set = (id) => { document.body.dataset.sheet = document.body.dataset.sheet === id ? '' : id; if (id !== 'steps' && id) { state.tab = id; emit({ tab: true }); } sync(); layout(); };
  const btns = [['steps', 'Steps', 'layers'], ['step', 'Edit', 'draw'], ['robot', 'Robot', 'robot'], ['checks', 'Checks', 'check']].map(([id, label, ic]) => h('button', { type: 'button', 'data-id': id, onclick: () => set(id) }, icon(ic, 20), h('span', {}, label)));
  nav.append(...btns);
  const sync = () => btns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === document.body.dataset.sheet));
  onChange((w) => { if (w.tab && small() && document.body.dataset.sheet && document.body.dataset.sheet !== 'steps') { document.body.dataset.sheet = state.tab; sync(); } });
  document.body.dataset.sheet = 'steps'; sync();
  addEventListener('roboroute:typed', () => { // a new drawing is ready for its words or numbers
    if (small()) { document.body.dataset.sheet = 'step'; sync(); layout(); }
    const group = $('#right .numbers'), box = group?.querySelector('input'); group?.scrollIntoView({ block: 'nearest' }); box?.focus({ preventScroll: true }); box?.select();
  });
}

/** Tells the camera which part of the window is free, so the field stays centered in it. */
function layout() {
  if (!space.stage) return;
  const top = $('#top').getBoundingClientRect().bottom, base = innerHeight - $('#time').getBoundingClientRect().top;
  if (small()) return space.stage.setInsets({ l: 56, r: 6, t: top + 4, b: base + 6 });
  const right = $(code.codeOpen() ? '#code' : '#right').offsetWidth + 36;
  space.stage.setInsets({ l: $('#left').offsetWidth + 86, r: right, t: top + 2, b: base + 8 });
}

function tooltips() {
  const el = $('#tooltip'); let timer = null, shown = 0;
  const hide = () => { clearTimeout(timer); if (!el.hidden) shown = performance.now(); el.hidden = true; };
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.('[data-tip]'); if (!t || e.pointerType !== 'mouse') return hide();
    clearTimeout(timer);
    timer = setTimeout(() => {
      (t.closest('dialog') || document.body).append(el);
      el.replaceChildren(t.dataset.tip, ...(t.dataset.key ? [h('kbd', {}, t.dataset.key)] : [])); el.hidden = false;
      const a = t.getBoundingClientRect(), b = el.getBoundingClientRect(), side = !!t.closest('#dock');
      const x = side ? a.right + 10 : a.left + a.width / 2 - b.width / 2, y = side ? a.top + a.height / 2 - b.height / 2 : a.bottom + b.height + 10 > innerHeight ? a.top - b.height - 8 : a.bottom + 8;
      el.style.left = `${Math.max(6, Math.min(innerWidth - b.width - 6, x))}px`; el.style.top = `${y}px`;
    }, performance.now() - shown < 300 ? 0 : 450);
  });
  document.addEventListener('pointerdown', hide, true); addEventListener('keydown', hide);
}

function intro() {
  const r = current(), sample = TEMPLATES[0].make();
  if (state.seenIntro || r.name !== sample.name || r.steps.length !== sample.steps.length) return; // only describes the example
  const card = $('#intro'), score = derived.checks.score;
  const done = () => { off(); state.seenIntro = true; save(); card.classList.add('out'); setTimeout(() => card.remove(), 300); };
  card.append(h('h2', {}, `This route scores ${score?.total ?? 0} points in ${derived.sim.total.toFixed(1)} seconds`), h('p', {}, 'It is an example for Override. Watch it run, move a point, and the time, score and code update as you go.'),
    h('div', {}, button('Watch it run', { kind: 'primary', onclick: () => { done(); act.seek(0); act.togglePlay(); } }, 'play'), button('Start my own', { onclick: () => { done(); act.newRoute(); toast('Click the field to drive there. Drag as you click to set the heading.'); } })), iconButton('x', 'Close', { onclick: done, 'data-tip': null }));
  card.hidden = false;
  const off = onChange((w) => { if (w.tool || w.route) done(); }); // out of the way once someone starts working
}

async function main() {
  storage.onError = () => toast('This browser is not saving your work. Export a file to keep it.', { tone: 'bad' });
  load();
  await Promise.all([...['700 20px Gabarito', '500 20px Figtree'].map((f) => document.fonts.load(f).catch(() => {})), restoreFieldImage(space.image)]);
  applyTheme();
  try { space.start($('#view')); } catch (e) { console.error(e); document.body.classList.add('no-gl'); $('#nogl').hidden = false; }
  if (!space.stage) return;
  onChange((w) => {
    if (w.route || w.field || w.log) space.syncAll();
    else if (w.select || w.tool) space.syncMarks();
    if (w.time) space.place();
    if (w.layout) layout();
    if (w.field && field().custom && !space.image.el) toast('Add a picture of your field, seen from straight above.', { action: 'Choose picture', run: chooseImage });
  });
  topbar(); steps.mount($('#left')); inspector.mount($('#right')); timeline.mount($('#time')); code.mount($('#code')); dock(); sheetNav(); tooltips();
  $('#code').inert = true;
  layout(); new ResizeObserver(layout).observe(document.body); addEventListener('resize', () => { layout(); emit({ resize: true }); });
  space.stage.setMode('orbit');
  document.body.classList.add('ready');
  if (!(await openLink())) intro();
  addEventListener('hashchange', openLink);
  addEventListener('pagehide', flush);
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return; e.preventDefault();
    const files = [...e.dataTransfer.files], pic = files.find((f) => f.type.startsWith('image/'));
    if (pic) { setFieldImage(pic, space.image).then((ok) => ok && act.setField('custom')); return; }
    importFiles(files);
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
const chooseImage = () => pickFile('image/*', async ([f]) => { if (await setFieldImage(f, space.image)) act.setField('custom'); });
addEventListener('roboroute:image', chooseImage);
main();
