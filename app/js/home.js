// Front page. The field, robot, simulation, checks and code shown here are the ones the app uses.
import { Stage } from './scene/stage.js';
import { Field3D } from './scene/field3d.js';
import { Robot3D } from './scene/robot3d.js';
import { Route3D } from './scene/route3d.js';
import { fieldById } from './core/fields.js';
import { defaultRobot, makeRoutine, makeStep, plannedPoses, topSpeed } from './core/model.js';
import { simulate, sampleAt } from './core/sim.js';
import { runChecks, scoreOverride } from './core/checks.js';
import { generate } from './core/codegen.js';
import { TEMPLATES } from './core/templates.js';
import { clamp, lerp, wrap180 } from './core/geometry.js';

const $ = (s) => document.querySelector(s);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => innerWidth <= 860;

// One good run and one with a point moved into a goal.
const robot = defaultRobot(), field = fieldById('override-match');
const prepare = (routine) => { const sim = simulate(routine, robot, field), checks = runChecks(routine, robot, field, sim); const travel = [0]; for (let i = 1; i < sim.t.length; i++) travel[i] = travel[i - 1] + sim.v[i] * sim.dt; return { routine, sim, checks, travel, poses: plannedPoses(routine, robot) }; };
const good = prepare(TEMPLATES[0].make());
const broken = TEMPLATES[0].make(); broken.steps[14].x += 6; broken.steps[18].x += 6;
const bad = prepare(broken);
const crash = bad.checks.issues.find((q) => q.level === 'bad') || bad.checks.issues[0];
$('#issue').innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M10 6v4.7M10 13.6v.1"/></svg><div><b></b><span></span></div>';
$('#issue b').textContent = crash.title; $('#issue span').textContent = crash.detail;

const lines = generate('lemlib', good.routine, robot, field, good.sim).trimEnd().split('\n').slice(4), stepLine = new Map();
{ const motions = good.routine.steps.map((s, i) => [s, i]).filter(([s]) => s.type !== 'action' && s.type !== 'wait'); let k = 0; lines.forEach((l, i) => { if (/chassis\.(moveTo|turnTo|swing|follow)/.test(l) && motions[k]) stepLine.set(motions[k++][1], i); }); }
$('#code').append(...lines.map((l) => Object.assign(document.createElement('div'), { textContent: l || ' ' })));

const awp = [['Six scored pin halves', 0], ['Two goals with two halves', 1], ['Clear of the wall at the end', 2]];
$('#score').innerHTML = `<strong>0</strong><ul>${awp.map(([t]) => `<li>${t}</li>`).join('')}</ul>`;
let shown = -1;
function score(t) {
  const cut = { ...good.sim, events: good.sim.events.filter((e) => e.t <= t) }, s = scoreOverride(good.routine, robot, field, cut), done = t >= good.sim.total - 0.2;
  const key = s.total + (done ? 0.5 : 0); if (key === shown) return; shown = key;
  $('#score strong').textContent = s.total;
  document.querySelectorAll('#score li').forEach((li, i) => li.classList.toggle('ok', s.awp[i].ok && (i < 2 || done)));
}

let stage = null, run = null, t = 0, field3d, robot3d, route3d, active = 'hero', bootTime = 0;
const SCENES = {
  hero: { view: { az: 40, pol: 55, span: 82, fov: 34, x: -43, y: -20, up: 2 }, inset: { l: 0.36, b: 0.16 }, inset2: { b: 0.36 } },
  draw: { view: { az: 0, pol: 0.01, span: 150, fov: 6, x: 0, y: 0, up: 0 }, inset: { l: 0.38 }, inset2: { b: 0.4 } },
  watch: { follow: true, view: { az: 0, pol: 66, span: 56, fov: 40, x: 0, y: 0, up: 4 }, inset: { l: 0.36 }, inset2: { b: 0.44 } },
  check: { bad: true, view: { az: 38, pol: 52, span: 66, fov: 32, x: -46, y: 4, up: 2 }, inset: { l: 0.38 }, inset2: { b: 0.42 } },
  score: { view: { az: 62, pol: 53, span: 104, fov: 34, x: -46, y: 2, up: 3 }, inset: { l: 0.4 }, inset2: { b: 0.42 } },
  code: { view: { az: 20, pol: 47, span: 178, fov: 26, x: 0, y: 0, up: 0 }, inset: { l: 0.48 }, inset2: { b: 0.52 } },
};
const panels = [...document.querySelectorAll('[data-scene]')];

function use(r) { if (run === r) return; run = r; route3d.setPath(r.sim, r.checks.zones, {}); route3d.setMarks(r.routine, r.poses, robot, { selected: null, hover: null, alliance: 'red' }); }
function place() {
  const p = sampleAt(run.sim, t), i = Math.min(run.sim.t.length - 1, Math.round(t / run.sim.dt));
  robot3d.update(p, Robot3D.mechanisms(run.sim.events, t), run.travel[i], 0);
  field3d.update(run.sim, t, p, 'red');
  const seg = run.sim.segments.find((s) => t < s.t1);
  robot3d.drawScreen(`${t.toFixed(1)} s`, seg ? `Step ${seg.step + 1} of ${run.routine.steps.length}` : 'Done');
  if (active === 'score') score(t);
  if (active === 'code') {
    const at = stepLine.get(seg?.step), box = $('#code');
    if (at !== undefined && box.dataset.at !== String(at)) { box.dataset.at = at; box.querySelector('.on')?.classList.remove('on'); const el = box.children[at]; el.classList.add('on'); box.scrollTo({ top: el.offsetTop - box.clientHeight / 2, behavior: calm ? 'auto' : 'smooth' }); }
  }
  return p;
}
/** Shows the route only up to a moment, for the drawing scene. */
function reveal(until) {
  const pts = route3d.pathPoints; let n = pts.findIndex((p) => p.t > until); if (n < 0) n = pts.length;
  for (const m of route3d.path.children) m.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  let k = 0; const ends = run.routine.steps.map((s, i) => ['move', 'pose', 'curve'].includes(s.type) && run.sim.segments.find((q) => q.step === i)?.t1).filter((v) => v !== false);
  route3d.discs.forEach((d) => { d.visible = k === 0 || ends[k - 1] <= until + 0.05; k++; });
}

function start() {
  stage = new Stage($('#field')); stage.setTheme(false); stage.mode = 'orbit';
  field3d = new Field3D(field); robot3d = new Robot3D(robot, 'red'); route3d = new Route3D();
  stage.scene.add(field3d.group, robot3d.group, route3d.group);
  use(good);
  Object.assign(stage.view, SCENES.hero.view, { span: 130, az: 20 });
  stage.onRender = () => route3d.setScale(stage.view.span, stage.view.az);
  t = calm ? 7 : 0;
  let last = -1, still = 0;
  stage.onFrame((dt) => {
    const mid = innerHeight / 2, r = panels.map((p) => p.getBoundingClientRect());
    if (r.at(-1).bottom < 0) return false;
    bootTime += dt;
    // Which two panels are we between, and how far along?
    const c = r.map((b) => b.top + b.height / 2); let i = c.findIndex((y) => y > mid); i = i < 0 ? panels.length - 1 : Math.max(0, i - 1);
    const j = Math.min(panels.length - 1, i + 1), raw = i === j ? 0 : clamp((mid - c[i]) / (c[j] - c[i]), 0, 1), k = clamp((raw - 0.3) / 0.4, 0, 1), e = k * k * (3 - 2 * k);
    const A = SCENES[panels[i].dataset.scene], B = SCENES[panels[j].dataset.scene], now = panels[e < 0.5 ? i : j].dataset.scene;
    if (now !== active) { active = now; if (now === 'watch') t = 5.9; if (now === 'check') t = Math.max(0, (crash.t || 6) - 1.8); if (now === 'score' || now === 'code') t = 0; }
    use(SCENES[active].bad ? bad : good);
    const total = run.sim.total;
    if (active === 'draw') { const b = r[1]; t = clamp((innerHeight * 0.72 - b.top) / (b.height * 0.72), 0, 1) * total; } else if (!calm) {
      t += dt; const end = active === 'check' ? (crash.t || total) + 0.5 : total + 1.6;
      if (t > end) t = active === 'check' ? Math.max(0, (crash.t || 6) - 1.8) : 0;
    } else t = active === 'check' ? crash.t : active === 'score' ? total : 7;
    t = Math.max(0, t);
    const p = place(); reveal(active === 'draw' ? t : 1e9);
    const v = (s) => (s.follow ? { ...s.view, x: p.x, y: p.y, az: p.h } : s.view), a = v(A), b = v(B), g = stage.goal;
    for (const key of ['pol', 'x', 'y', 'up']) g[key] = lerp(a[key], b[key], e);
    for (const key of ['span', 'fov']) g[key] = Math.exp(lerp(Math.log(a[key]), Math.log(b[key]), e));
    const az = a.az + wrap180(b.az - a.az) * e; g.az = stage.view.az + wrap180(az - stage.view.az);
    if (phone()) g.span *= A.follow && B.follow ? 1 : 1.12;
    const W = innerWidth, H = stage.h, ins = phone() ? { l: 0, r: 0, t: 76, b: lerp(A.inset2.b, B.inset2.b, e) * H } : { l: lerp(A.inset.l, B.inset.l, e) * W, r: W * 0.03, t: 80, b: lerp(A.inset.b || 0.02, B.inset.b || 0.02, e) * H };
    Object.assign(stage.insets, ins);
    still = Math.abs(scrollY - last) < 1 ? still + 1 : 0; last = scrollY;
    if (calm && still > 3 && bootTime > 1) return false; // a few extra frames let marks take their final size
    return true;
  });
}

// ------------------------------------------------------------- your robot
function rig() {
  const mine = defaultRobot(), box = $('.robot'), number = $('#number'); let side = 'red', stage2 = null, bot = null, spin = 0, drag = null;
  const fit = () => { number.textContent = mine.team || ' '; number.style.fontSize = ''; const r = document.createRange(); r.selectNodeContents(number); const k = number.clientWidth * 0.92 / Math.max(1, r.getBoundingClientRect().width); if (k < 1) number.style.fontSize = `${parseFloat(getComputedStyle(number).fontSize) * k}px`; };
  const show = () => {
    mine.track = mine.width - 1.5; fit(); box.dataset.side = side;
    $('#speed').textContent = `${(topSpeed(mine) / 12).toFixed(1)} ft/s`;
    const s = simulate(makeRoutine('empty', { start: { x: 0, y: -40, h: 0 }, steps: [makeStep('move', { x: 0, y: 7 })] }), mine, fieldById('empty')); $('#tile').textContent = `${s.total.toFixed(1)} s`;
    $('#lenOut').textContent = `${mine.length} in`;
    document.querySelectorAll('.seg').forEach((g) => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(g.dataset.key === 'side' ? side : mine[g.dataset.key]) === b.dataset.v)));
    if (bot) { bot.build(mine, side); bot.drawScreen(mine.team || 'Ready', 'RoboRoute'); stage2.invalidate(); }
    $('#take').href = `app/#robot=${encodeURIComponent(JSON.stringify({ team: mine.team, motors: mine.motors, wheel: mine.wheel, length: mine.length }))}`;
  };
  $('#team').addEventListener('input', (e) => { mine.team = e.target.value.toUpperCase(); show(); });
  $('#len').addEventListener('input', (e) => { mine.length = Number(e.target.value); show(); });
  document.querySelectorAll('.seg').forEach((g) => g.addEventListener('click', (e) => { const v = e.target.dataset?.v; if (!v) return; if (g.dataset.key === 'side') side = v; else mine[g.dataset.key] = Number(v); show(); }));
  show(); document.fonts.ready.then(fit); addEventListener('resize', fit);
  const c = $('#bot');
  c.addEventListener('pointerdown', (e) => { drag = e.clientX; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', (e) => { if (drag !== null) { spin += (e.clientX - drag) * 0.5; drag = e.clientX; stage2?.invalidate(); } });
  for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { drag = null; });
  const seen = new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !stage2) {
      const host = document.createElement('div'); host.style.cssText = 'position:absolute;inset:0;pointer-events:none'; // Stage sizes itself from its parent
      c.before(host); host.style.width = getComputedStyle(c).width; host.style.height = `${c.offsetHeight}px`; host.append(c); c.style.cssText = 'width:100%;height:100%;position:absolute;inset:0;pointer-events:auto';
      if (phone()) { host.style.position = 'relative'; }
      stage2 = new Stage(c); stage2.setTheme(false);
      bot = new Robot3D(mine, side); stage2.scene.add(bot.group);
      Object.assign(stage2.goal, { az: 200, pol: 66, span: phone() ? 27 : 30, fov: 26, x: 0, y: 0, up: 5 }); Object.assign(stage2.view, stage2.goal, { az: 120, span: 60 });
      stage2.onFrame((dt) => { if (!stage2.visible) return false; if (drag === null && !calm) spin += dt * 9; const w = performance.now() / 1000; stage2.goal.az = 200 - spin; bot.update({ x: 0, y: 0, h: 0 }, { lift: calm ? 0.2 : 0.5 - 0.5 * Math.cos(w * 0.9), jaw: calm ? 0 : 0.5 - 0.5 * Math.cos(w * 1.8), spin: calm ? 0 : w * 0.4 }, calm ? 0 : w * 9, 0); return !calm || drag !== null; });
      show();
      addEventListener('resize', () => { host.style.width = phone() ? '100%' : '70%'; host.style.height = phone() ? '430px' : '100%'; });
    }
    if (stage2) stage2.visible = e.isIntersecting;
  }, { rootMargin: '200px' });
  seen.observe(box);
}

// --------------------------------------------------------- plan against log
function drift() {
  const c = $('#drift'), g = c.getContext('2d'), img = new Image(); img.src = 'app/img/fields/override-matches.jpg';
  const big = new Image(); big.src = 'app/img/maps/vex-override-field-match-large.webp';
  const draw = (pic) => {
    const k = 1200 / 88, X = (x) => (x + 73) * k, Y = (y) => 900 - (y + 58) * k, size = 144 * k; // left half of the field
    g.drawImage(pic, X(-72), Y(72), size, size); g.fillStyle = 'rgba(16,19,22,.2)'; g.fillRect(0, 0, 1200, 900);
    g.lineCap = g.lineJoin = 'round';
    const s = good.sim, line = (w, col, off) => { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); for (let i = 0; i < s.t.length; i += 5) { const d = off ? s.t[i] * 0.3 : 0; g.lineTo(X(s.x[i] + d + (off ? Math.sin(s.t[i] * 2.1) * 0.3 : 0)), Y(s.y[i] - d * 0.45)); } g.stroke(); };
    line(20, 'rgba(8,24,16,.7)'); line(13, '#5bf09a'); line(9, '#ff9d2e', true);
  };
  img.decode().then(() => draw(img)).catch(() => {});
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); big.decode().then(() => draw(big)).catch(() => {}); } }, { rootMargin: '400px' }).observe(c);
}

await Promise.all([document.fonts.load('700 20px Gabarito'), document.fonts.load('500 20px Figtree')]).catch(() => {});
drift();
try { start(); } catch (e) { console.error(e); document.body.classList.add('flat'); }
rig();
