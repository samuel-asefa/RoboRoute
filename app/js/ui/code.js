// Live code beside the field. Changed lines light up as you edit.
import { state, derived, current, field, onChange, emit, save } from '../store.js';
import { TARGETS, generate, pathFiles, trajectoryCsv } from '../core/codegen.js';
import { h, segmented, button, iconButton, copy, toast, download, menu } from './dom.js';
import { icon } from './icons.js';

let root, pre, files, seg, note, copyBtn, last = [], isOpen = false;
const NOTE = {
  lemlib: 'For PROS with LemLib. Call it from autonomous(). Your chassis object must be named chassis.',
  ez: 'For PROS with EZ-Template and odometry turned on. Your chassis object must be named chassis.',
  jar: 'For VEXcode with JAR-Template and odometry set up. Your chassis object must be named chassis.',
};
export const codeOpen = () => isOpen;
export function mount(el) {
  root = el;
  seg = segmented({ label: 'Library', options: TARGETS.map((t) => ({ id: t.id, label: t.name })), get: () => state.codeTarget, set: (v) => { state.codeTarget = v; last = []; save(); render(); } });
  pre = h('pre', { tabIndex: 0, 'aria-label': 'Generated code' }); files = h('div.code-files'); note = h('p.hint');
  copyBtn = button('Copy code', { kind: 'primary', onclick: async () => { if (await copy(source())) { copyBtn.replaceChildren(icon('check', 18), h('span', {}, 'Copied')); setTimeout(() => copyBtn.replaceChildren(icon('copy', 18), h('span', {}, 'Copy code')), 1600); } else toast('Copying is blocked here. Select the code and copy it by hand.'); } }, 'copy');
  const more = iconButton('download', 'Download', { onclick: () => menu(more, [
    { label: 'Code file', sub: '.cpp', icon: 'code', run: () => download(`${slug()}.cpp`, source()) },
    { label: 'Simulated path', sub: '.csv with time, x, y, heading, speed', icon: 'download', run: () => download(`${slug()}.csv`, trajectoryCsv(derived.sim), 'text/csv') }], { align: 'end' }) });
  root.append(h('header', {}, h('h2', {}, 'Code'), iconButton('x', 'Close', { onclick: () => show(false) })), seg, note, files, h('div.code-box', {}, pre), h('footer', {}, copyBtn, more));
  onChange((w) => { if (isOpen && (w.route || w.field)) render(); });
}
const slug = () => current().name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route';
const source = () => generate(state.codeTarget, current(), state.robot, field(), derived.sim);
export function show(on = !isOpen) { isOpen = on; document.body.classList.toggle('code-open', on); root.inert = !on; if (on) { last = []; render(); } emit({ layout: true }); }

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function paint(line) {
  const cut = line.search(/\/\//), code = cut < 0 ? line : line.slice(0, cut), rest = cut < 0 ? '' : line.slice(cut);
  const out = esc(code).replace(/("(?:[^"\\]|\\.)*")|\b(void|true|false|int|auto|return|const)\b|\b([A-Za-z_]\w*)(?=\()|(?<![\w.])(-?\d+(?:\.\d+)?)/g, (m, str, kw, fn, num) => (str ? `<s>${m}</s>` : kw ? `<b>${m}</b>` : fn ? `<u>${m}</u>` : num ? `<var>${m}</var>` : m));
  return out + (rest ? `<q>${esc(rest)}</q>` : '');
}
function render() {
  seg.sync(); note.textContent = NOTE[state.codeTarget];
  const lines = source().trimEnd().split('\n'), old = new Set(last);
  pre.replaceChildren(...lines.map((l) => { const d = h('div', { class: last.length && !old.has(l) ? 'new' : '' }); d.innerHTML = paint(l) || ' '; return d; }));
  if (last.length) { const f = pre.querySelector('.new'); if (f) { const box = pre.parentElement, y = f.offsetTop; if (y < box.scrollTop || y > box.scrollTop + box.clientHeight - 40) box.scrollTo({ top: y - 80 }); } }
  last = lines;
  const list = state.codeTarget === 'lemlib' ? pathFiles(current()) : [];
  files.hidden = !list.length;
  files.replaceChildren(h('span', {}, list.length > 1 ? 'Path files for static/' : 'Path file for static/'), ...list.map((f) => button(f.name, { onclick: () => download(f.name, f.text) }, 'download')));
}
