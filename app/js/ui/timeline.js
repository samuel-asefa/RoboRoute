// Bottom bar: play, scrub, and see speed, steps and trouble along one time axis.
import { state, derived, current, field, onChange, emit } from '../store.js';
import * as act from '../actions.js';
import { h, menu } from './dom.js';
import { icon } from './icons.js';
import { onTick, pose } from './workspace.js';

let root, playBtn, clock, info, track, head, blocks, speed, zones, limit, ticks, tip, rateBtn, points;
const X = (t) => `${(t / derived.span) * 100}%`;

export function mount(el) {
  root = el;
  playBtn = h('button.play', { type: 'button', onclick: act.togglePlay });
  clock = h('div.clock', {}, h('b', {}, '0.0'), h('span', {}));
  rateBtn = h('button.rate', { type: 'button', 'aria-label': 'Playback speed', onclick: () => menu(rateBtn, [0.25, 0.5, 1, 2].map((r) => ({ label: `${r}×`, icon: state.rate === r ? 'check' : null, run: () => { state.rate = r; rateBtn.textContent = `${r}×`; } })), { side: 'up' }) }, '1×');
  speed = h('div.tl-speed'); zones = h('div.tl-zones'); blocks = h('div.tl-blocks'); ticks = h('div.tl-ticks'); limit = h('div.tl-limit');
  head = h('div.tl-head', {}, h('i')); tip = h('div.tl-tip', { hidden: true });
  track = h('div.track', { role: 'slider', tabIndex: 0, 'aria-label': 'Time', 'aria-valuemin': 0 }, ticks, speed, zones, blocks, limit, head, tip);
  info = h('div.tl-info'); points = h('button.tl-points', { type: 'button', onclick: () => { state.tab = 'checks'; emit({ tab: true }); } });
  root.append(h('div.transport', {}, playBtn, clock, rateBtn), track, h('div.tl-end', {}, points, info));

  const at = (e) => { const b = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * derived.span; };
  let down = false;
  track.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tl-block') && e.pointerType === 'mouse') { const i = Number(e.target.closest('.tl-block').dataset.i); act.select(i); }
    down = true; track.setPointerCapture(e.pointerId); act.seek(at(e)); tip.hidden = true;
  });
  track.addEventListener('pointermove', (e) => {
    const t = at(e);
    if (down) return act.seek(t);
    if (e.pointerType !== 'mouse') return;
    const seg = derived.sim.segments.find((s) => t >= s.t0 && t < s.t1);
    tip.hidden = false; tip.style.left = X(t);
    tip.textContent = `${t.toFixed(1)} s${seg ? `   ${act.describe(current().steps[seg.step], seg.step).title}` : ''}`;
  });
  const up = () => { down = false; };
  track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up); track.addEventListener('pointerleave', () => { tip.hidden = true; });
  track.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 0.1, ArrowLeft: -0.1, PageUp: 1, PageDown: -1 }[e.key];
    if (d) act.seek(state.time + d * (e.shiftKey ? 10 : 1)); else if (e.key === 'Home') act.seek(0); else if (e.key === 'End') act.seek(derived.sim.total); else return;
    e.preventDefault(); e.stopPropagation();
  });
  onChange((w) => { if (w.route || w.field || w.resize) render(); if (w.select) mark(); if (w.time || w.route) tick(); });
  onTick(tick);
  render(); tick();
}

function render() {
  const s = derived.sim, span = derived.span, lim = field().limit;
  const kind = (t) => (['move', 'pose', 'curve'].includes(t) ? 'drive' : ['turn', 'face', 'swing'].includes(t) ? 'turn' : t);
  blocks.replaceChildren(...s.segments.map((g) => {
    const w = (g.t1 - g.t0) / span * 100;
    return h(`i.tl-block.${kind(g.type)}`, { 'data-i': g.step, style: { left: X(g.t0), width: `max(3px, calc(${w}% - 1.5px))` } }, w / 100 * track.clientWidth > (g.step > 8 ? 19 : 13) && String(g.step + 1));
  }));
  // Speed as a filled curve; forward and backward both count as speed.
  const n = s.t.length, step = Math.max(1, Math.floor(n / 500)), pts = [];
  for (let i = 0; i < n; i += step) pts.push(`${(s.t[i] / span * 1000).toFixed(1)} ${(40 - Math.abs(s.v[i]) / s.top * 37).toFixed(1)}`);
  speed.innerHTML = n > 1 ? `<svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="M0 40L${pts.join('L')}L${(s.t[n - 1] / span * 1000).toFixed(1)} 40Z"/><path class="line" d="M${pts.join('L')}" vector-effect="non-scaling-stroke"/></svg>` : '';
  zones.replaceChildren(...derived.checks.zones.filter((z) => !z.o.soft).map((z) => h('i', { style: { left: X(z.t0), width: `max(3px, ${(z.t1 - z.t0) / span * 100}%)` }, title: z.o.label })));
  if (derived.conflict !== null) zones.append(h('i', { style: { left: X(derived.conflict), width: '4px' }, title: 'Partner collision' }));
  const every = span <= 20 ? 1 : span <= 45 ? 5 : 10, marks = [];
  for (let t = 0; t <= span + 1e-6; t += every) marks.push(h('i', { style: { left: X(t) } }, (every > 1 || t % 5 === 0) && h('span', {}, `${t}`)));
  ticks.replaceChildren(...marks);
  limit.style.left = X(lim); limit.hidden = span <= lim + 0.01;
  clock.lastChild.textContent = `/ ${lim} s`;
  root.classList.toggle('over', s.total > lim);
  track.setAttribute('aria-valuemax', s.total.toFixed(1));
  const sc = derived.checks.score;
  points.hidden = !sc;
  if (sc) { const ready = sc.awp?.every((a) => a.ok); points.replaceChildren(h('b', {}, String(sc.total)), h('span', {}, 'points', h('small', { class: ready ? 'good' : '' }, sc.awp ? (ready ? 'Win point ready' : `${sc.awp.filter((a) => a.ok).length} of 3 for the win point`) : 'Skills score'))); }
  mark();
}
function mark() { for (const b of blocks.children) b.classList.toggle('on', Number(b.dataset.i) === state.selected); }
let lastPlay = null;
function tick() {
  const t = state.time;
  if (lastPlay !== state.playing) { lastPlay = state.playing; playBtn.replaceChildren(icon(state.playing ? 'pause' : 'play', 24)); playBtn.setAttribute('aria-label', state.playing ? 'Pause' : 'Play'); }
  head.style.left = X(t);
  clock.firstChild.textContent = t.toFixed(1);
  track.setAttribute('aria-valuenow', t.toFixed(1)); track.setAttribute('aria-valuetext', `${t.toFixed(1)} seconds`);
  const p = pose();
  if (p) info.textContent = `x ${act.fmt(p.x, 1)}   y ${act.fmt(p.y, 1)}   ${((Math.round(p.h) % 360) + 360) % 360}°   ${Math.abs(p.v).toFixed(0)} in/s`;
}
