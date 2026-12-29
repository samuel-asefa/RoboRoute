// Turns a routine into autonomous code. Signatures checked against LemLib stable,
// EZ-Template 3.2.2 and JAR-Template main.
import { round, wrap180, wrap360, headingTo, dist } from './geometry.js';
import { plannedPoses } from './model.js';
import { curveGroups, exportTimeout, sampleAt } from './sim.js';

export const TARGETS = [
  { id: 'lemlib', name: 'LemLib', sub: 'PROS', ext: 'cpp' },
  { id: 'ez', name: 'EZ-Template', sub: 'PROS', ext: 'cpp' },
  { id: 'jar', name: 'JAR-Template', sub: 'VEXcode', ext: 'cpp' },
];

const n = (v, p = 1) => String(round(v, p));
const ident = (s, d = 'route') => {
  const w = String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return !w ? d : /^\d/.test(w) ? `${d}_${w}` : w;
};
const comment = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/\\+$/, '');
const mechCode = (robot, id, key) => {
  const m = robot.mechanisms.find((q) => q.id === id);
  return m ? (m[key].trim() ? m[key].trim().split('\n') : [`// ${comment(m.name)}: add your code`]) : ['// Mechanism was removed'];
};

export function pathFiles(routine) {
  const base = ident(routine.name);
  return [...curveGroups(routine).values()].map((g, i) => ({
    name: `${base}_${i + 1}.txt`, asset: `${base}_${i + 1}_txt`, first: g.first, last: g.last, reverse: g.reverse, lookahead: g.lookahead, path: g.path,
    text: `${g.path.map((p) => `${n(p.x, 3)}, ${n(p.y, 3)}, ${n(p.v, 3)}`).join('\n')}\nendData\n`,
  }));
}

function resultNote(field, r) {
  if (!r) return null;
  if (r.type === 'toggle') return `sets the ${r.quadrant} toggle`;
  const g = field.goals.find((q) => q.id === r.goal);
  const bits = [r.own && `${r.own} alliance`, r.yellow && `${r.yellow} yellow`].filter(Boolean).join(' + ') || 'no';
  return `${bits} pin ${r.own + r.yellow === 1 ? 'half' : 'halves'} on ${g ? g.name.toLowerCase() : 'goal'}`;
}

export function generate(target, routine, robot, field, sim) {
  const seg = new Map(sim.segments.map((s) => [s.step, s]));
  const poses = plannedPoses(routine, robot);
  const ctx = { routine, robot, field, sim, seg, poses, files: pathFiles(routine) };
  const body = { lemlib, ez, jar }[target](ctx);
  const head = [
    `// ${comment(routine.name)}`,
    `// ${field.game} ${field.variant.toLowerCase()}, ${routine.alliance} alliance. Simulated time ${sim.total.toFixed(1)} s.`,
    '// Inches, origin at field center. 0 degrees is +Y, clockwise is positive.',
    '// Made with RoboRoute.',
  ];
  return [...head, ...body].join('\n') + '\n';
}

const opts = (pairs) => {
  const p = pairs.filter(([, v, d]) => v !== d).map(([k, v]) => `.${k} = ${v}`);
  return p.length ? `, {${p.join(', ')}}` : '';
};
const DIR = { cw: 'AngularDirection::CW_CLOCKWISE', ccw: 'AngularDirection::CCW_COUNTERCLOCKWISE' };

function lemlib({ routine, robot, field, seg, files }) {
  const out = [];
  if (files.length) out.push('', '// Save each path file in the static/ folder of your PROS project.', ...files.map((f) => `ASSET(${f.asset});`));
  out.push('', `void ${ident(routine.name)}() {`);
  const add = (l) => out.push(`  ${l}`);
  add(`chassis.setPose(${n(routine.start.x)}, ${n(routine.start.y)}, ${n(routine.start.h)});`);
  let moving = false;
  const settle = () => { if (moving) { add('chassis.waitUntilDone();'); moving = false; } };
  const marks = (list) => list.slice().sort((a, b) => a.at - b.at).forEach((m) => { add(`chassis.waitUntil(${n(m.at)});`); mechCode(robot, m.mech, 'pros').forEach(add); });
  const speed = (s, extra = []) => opts([...extra, ['maxSpeed', s.maxSpeed, 127], ['minSpeed', s.minSpeed, 0], ['earlyExitRange', s.earlyExit, 0]]);
  for (let i = 0; i < routine.steps.length; i++) {
    const s = routine.steps[i], t = exportTimeout(s, seg.get(i));
    if (s.note) add(`// ${comment(s.note)}`);
    const dir = s.dir && s.dir !== 'auto' ? [['direction', DIR[s.dir], null]] : [];
    if (s.type === 'move') add(`chassis.moveToPoint(${n(s.x)}, ${n(s.y)}, ${t}${speed(s, [['forwards', !s.reverse, true]])});`);
    else if (s.type === 'pose') {
      add(`chassis.moveToPose(${n(s.x)}, ${n(s.y)}, ${n(s.h)}, ${t}${speed(s, [['forwards', !s.reverse, true], ['horizontalDrift', s.drift, 0], ['lead', s.lead, 0.6]])});`);
    } else if (s.type === 'curve') {
      const f = files.find((q) => q.first === i);
      if (!f) continue;
      const steps = routine.steps.slice(f.first, f.last + 1);
      const total = steps.reduce((a, q, k) => a + exportTimeout(q, seg.get(f.first + k)), 0);
      add(`chassis.follow(${f.asset}, ${n(f.lookahead)}, ${total}${f.reverse ? ', false' : ''});`);
      let off = 0;
      marks(steps.flatMap((q, k) => { const m = q.markers.map((x) => ({ ...x, at: x.at + off })); off += seg.get(f.first + k)?.travel || 0; return m; }));
      moving = true;
      continue;
    } else if (s.type === 'turn') add(`chassis.turnToHeading(${n(s.h)}, ${t}${speed(s, dir)});`);
    else if (s.type === 'face') add(`chassis.turnToPoint(${n(s.x)}, ${n(s.y)}, ${t}${speed(s, [['forwards', !s.reverse, true], ...dir])});`);
    else if (s.type === 'swing') add(`chassis.swingToHeading(${n(s.h)}, DriveSide::${s.lock.toUpperCase()}, ${t}${speed(s, dir)});`);
    else if (s.type === 'wait') { settle(); add(`pros::delay(${Math.round(s.ms)});`); continue; }
    else if (s.type === 'action') {
      settle();
      const note = resultNote(field, s.result);
      if (note) add(`// Scores: ${note}`);
      mechCode(robot, s.mech, 'pros').forEach(add);
      if (s.wait) add(`pros::delay(${Math.round(s.wait)});`);
      continue;
    }
    moving = true;
    marks(s.markers);
  }
  settle();
  out.push('}');
  return out;
}

function ez({ routine, robot, field, sim, seg, files }) {
  const out = ['', `void ${ident(routine.name)}() {`];
  const add = (l) => out.push(`  ${l}`);
  add(`chassis.odom_xyt_set(${n(routine.start.x)}_in, ${n(routine.start.y)}_in, ${n(routine.start.h)}_deg);`);
  const dirOf = (s) => (s.reverse ? 'rev' : 'fwd');
  const turnDir = { cw: ', ez::cw', ccw: ', ez::ccw' };
  // EZ-Template waits on a position for odometry motions, so use where the simulated robot is at that distance.
  const eventOf = (m) => sim.events.find((q) => q.marker === m.id);
  const marks = (i, list, angular) => list.slice().sort((a, b) => (eventOf(a)?.t ?? a.at) - (eventOf(b)?.t ?? b.at)).forEach((m) => { // joined curves share one list, so go by time
    const e = eventOf(m);
    if (e && !e.late) {
      if (angular) add(`chassis.pid_wait_until(${n(wrap180(e.at.h))}_deg);`);
      else add(`chassis.pid_wait_until({${n(e.at.x)}_in, ${n(e.at.y)}_in});`);
    }
    mechCode(robot, m.mech, 'pros').forEach(add);
  });
  for (let i = 0; i < routine.steps.length; i++) {
    const s = routine.steps[i];
    if (s.note) add(`// ${comment(s.note)}`);
    const moves = (list, angular) => { marks(i, list, angular); add(s.minSpeed ? 'chassis.pid_wait_quick_chain();' : 'chassis.pid_wait();'); };
    if (s.type === 'move') { add(`chassis.pid_odom_set({{${n(s.x)}_in, ${n(s.y)}_in}, ${dirOf(s)}, ${s.maxSpeed}});`); moves(s.markers); }
    else if (s.type === 'pose') { add(`chassis.pid_odom_set({{${n(s.x)}_in, ${n(s.y)}_in, ${n(s.h)}_deg}, ${dirOf(s)}, ${s.maxSpeed}});`); moves(s.markers); }
    else if (s.type === 'curve') {
      const f = files.find((q) => q.first === i);
      if (!f) continue;
      const every = Math.max(1, Math.round(6 / 2));
      const pts = f.path.filter((_, k) => (k % every === 0 && k > 0 && k < f.path.length - 2) || k === f.path.length - 1);
      add('chassis.pid_odom_set({');
      pts.forEach((p, k) => add(`    {{${n(p.x)}_in, ${n(p.y)}_in}, ${f.reverse ? 'rev' : 'fwd'}, ${Math.round(Math.max(p.v, k === pts.length - 1 ? pts[Math.max(0, k - 1)].v : p.v))}}${k < pts.length - 1 ? ',' : ''}`));
      add('});');
      moves(routine.steps.slice(f.first, f.last + 1).flatMap((q) => q.markers));
    } else if (s.type === 'turn') { add(`chassis.pid_turn_set(${n(wrap180(s.h))}_deg, ${s.maxSpeed}${turnDir[s.dir] || ''});`); moves(s.markers, true); }
    else if (s.type === 'face') { add(`chassis.pid_turn_set({${n(s.x)}_in, ${n(s.y)}_in}, ${dirOf(s)}, ${s.maxSpeed}${turnDir[s.dir] || ''});`); moves(s.markers, true); }
    // EZ names a swing after the side that drives, LemLib after the side that is locked.
    else if (s.type === 'swing') { add(`chassis.pid_swing_set(ez::${s.lock === 'left' ? 'RIGHT' : 'LEFT'}_SWING, ${n(wrap180(s.h))}_deg, ${s.maxSpeed}${turnDir[s.dir] || ''});`); moves(s.markers, true); }
    else if (s.type === 'wait') add(`pros::delay(${Math.round(s.ms)});`);
    else if (s.type === 'action') {
      const note = resultNote(field, s.result);
      if (note) add(`// Scores: ${note}`);
      mechCode(robot, s.mech, 'pros').forEach(add);
      if (s.wait) add(`pros::delay(${Math.round(s.wait)});`);
    }
  }
  out.push('}');
  return out;
}

function jar({ routine, robot, field, poses, files }) {
  const out = ['', `void ${ident(routine.name)}() {`];
  const add = (l) => out.push(`  ${l}`);
  add(`chassis.set_coordinates(${n(routine.start.x)}, ${n(routine.start.y)}, ${n(routine.start.h)});`);
  const marks = (list) => { if (list.length) { add('// JAR motions block, so these run before the motion instead of during it.'); list.forEach((m) => mechCode(robot, m.mech, 'vex').forEach(add)); } };
  for (let i = 0; i < routine.steps.length; i++) {
    const s = routine.steps[i];
    if (s.note) add(`// ${comment(s.note)}`);
    if (s.markers && s.type !== 'curve') marks(s.markers);
    if (s.type === 'move') {
      if (s.reverse) add('// Drives backwards: turn the back of the robot to the target first.');
      if (s.reverse) add(`chassis.turn_to_angle(${n(poses[i].to.h)});`);
      add(`chassis.drive_to_point(${n(s.x)}, ${n(s.y)});`);
    } else if (s.type === 'pose') add(`chassis.drive_to_pose(${n(s.x)}, ${n(s.y)}, ${n(s.h)});`);
    else if (s.type === 'curve') {
      const f = files.find((q) => q.first === i);
      if (!f) continue;
      marks(routine.steps.slice(f.first, f.last + 1).flatMap((q) => q.markers));
      add('// JAR has no path follower, so the curve becomes short drives.');
      const pts = f.path.filter((_, k) => (k % 6 === 0 && k > 0 && f.path.length - k > 4) || k === f.path.length - 1);
      pts.forEach((p) => add(`chassis.drive_to_point(${n(p.x)}, ${n(p.y)});`));
    } else if (s.type === 'turn') add(`chassis.turn_to_angle(${n(s.h)});`);
    else if (s.type === 'face') add(s.reverse ? `chassis.turn_to_angle(${n(poses[i].to.h)});` : `chassis.turn_to_point(${n(s.x)}, ${n(s.y)});`);
    else if (s.type === 'swing') add(`chassis.${s.lock === 'left' ? 'right' : 'left'}_swing_to_angle(${n(s.h)});`);
    else if (s.type === 'wait') add(`wait(${Math.round(s.ms)}, msec);`);
    else if (s.type === 'action') {
      const note = resultNote(field, s.result);
      if (note) add(`// Scores: ${note}`);
      mechCode(robot, s.mech, 'vex').forEach(add);
      if (s.wait) add(`wait(${Math.round(s.wait)}, msec);`);
    }
  }
  out.push('}');
  return out;
}

/** The simulated run as CSV, for plotting against a real log. */
export function trajectoryCsv(sim, step = 0.05) {
  const rows = ['time_s,x_in,y_in,heading_deg,velocity_in_s'];
  for (let t = 0; t <= sim.total + 1e-6; t += step) {
    const p = sampleAt(sim, t);
    rows.push([n(t, 2), n(p.x, 3), n(p.y, 3), n(wrap360(p.h), 2), n(p.v, 2)].join(','));
  }
  return `${rows.join('\n')}\n`;
}

/** Reads an odometry log. Columns are found by name, or taken as time, x, y, heading. */
export function parseLog(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cells = lines.map((l) => l.split(/[,\t;]+|\s{2,}|\s+/).map((c) => c.trim()).filter(Boolean));
  if (!cells.length) throw new Error('The log is empty.');
  let ix = { t: 0, x: 1, y: 2, h: 3 }, first = 0;
  if (cells[0].some((c) => Number.isNaN(Number(c)))) {
    first = 1;
    const head = cells[0].map((c) => c.toLowerCase());
    const find = (re) => head.findIndex((c) => re.test(c));
    const named = { t: find(/^(t|time|ms|millis)/), x: find(/^x/), y: find(/^y/), h: find(/^(h|head|theta|angle|deg|imu)/) };
    if (named.x >= 0 && named.y >= 0) ix = named;
    if (/ms|milli/.test(head[ix.t] || '')) ix.ms = true;
  }
  const rows = cells.slice(first).map((c) => ({ t: ix.t >= 0 ? Number(c[ix.t]) : NaN, x: Number(c[ix.x]), y: Number(c[ix.y]), h: ix.h >= 0 ? Number(c[ix.h]) : NaN }))
    .filter((r) => Number.isFinite(r.x) && Number.isFinite(r.y) && Math.abs(r.x) < 200 && Math.abs(r.y) < 200);
  if (rows.length < 2) throw new Error('No positions found. Use columns for time, x, y and heading.');
  if (!Number.isFinite(rows[0].t)) rows.forEach((r, i) => { r.t = i * 0.01; });
  const t0 = rows[0].t, span = rows.at(-1).t - t0;
  const k = ix.ms || span > 300 ? 0.001 : 1; // logs longer than five minutes are milliseconds
  rows.forEach((r) => { r.t = (r.t - t0) * k; if (!Number.isFinite(r.h)) r.h = null; });
  return rows;
}

/** How far a real run strayed from the plan, compared at the same moments. */
export function compareLog(rows, sim) {
  let worst = { d: 0, t: 0 }, sum = 0, count = 0;
  for (const r of rows) {
    if (r.t > sim.total + 0.5) break;
    const p = sampleAt(sim, r.t), d = dist(p, r);
    sum += d; count++;
    if (d > worst.d) worst = { d, t: r.t };
  }
  const last = rows.at(-1), end = sim.end;
  return { mean: count ? sum / count : 0, worst, end: dist(last, end) };
}
export { headingTo };
