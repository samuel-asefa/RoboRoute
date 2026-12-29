// Looks at a simulated run and says what would go wrong, and what it would score.
// Override rules follow the v2.2 game manual (rule numbers in `rule`).
import { footprint, distToFootprint, polysOverlap, HALF, clamp } from './geometry.js';
import { overrideQuadrant, QUADRANT_SIDE } from './fields.js';

export const POINTS = { half: 5, yellow: 10, midfield: 8, bonus: 12 };
export const AWP = { halves: 6, goals: 2, perGoal: 2 };

const hits = (o, pose, robot) => (o.shape === 'circle'
  ? distToFootprint(pose, robot.width, robot.length, o) < o.r - 0.15
  : polysOverlap(footprint(pose, robot.width - 0.3, robot.length - 0.3), o.pts));

const wallGap = (corners) => Math.min(...corners.map((c) => HALF - Math.max(Math.abs(c.x), Math.abs(c.y))));
const stepName = (i) => (i < 0 ? 'the start' : `step ${i + 1}`);

export function runChecks(routine, robot, field, sim) {
  const issues = [];
  const add = (level, title, detail, extra = {}) => issues.push({ level, title, detail, ...extra });
  const n = sim.t.length;
  const stepAt = (i) => (sim.segments.find((s) => i <= s.i1) || sim.segments.at(-1))?.step ?? -1;
  const zones = []; // collision intervals for the timeline

  // Obstacles and walls, every 30 ms.
  const open = new Map();
  const walls = [];
  let wall = null;
  for (let i = 0; i < n; i += 3) {
    const pose = { x: sim.x[i], y: sim.y[i], h: sim.h[i] };
    for (const o of field.obstacles) {
      if (Math.hypot(o.x - pose.x, o.y - pose.y) > 75 || !hits(o, pose, robot)) {
        if (open.has(o.id)) { zones.push({ ...open.get(o.id), t1: sim.t[i] }); open.delete(o.id); }
        continue;
      }
      if (!open.has(o.id)) open.set(o.id, { o, t0: sim.t[i], step: stepAt(i) });
    }
    const gap = wallGap(footprint(pose, robot.width, robot.length));
    const step = stepAt(i);
    if (gap < -0.4) {
      if (!wall || wall.step !== step) { wall = { t0: sim.t[i], step, depth: 0 }; walls.push(wall); }
      wall.depth = Math.max(wall.depth, -gap); wall.t1 = sim.t[i];
    } else wall = null;
  }
  for (const z of open.values()) zones.push({ ...z, t1: sim.t[n - 1] });
  const seen = new Set();
  for (const z of zones.sort((a, b) => a.t0 - b.t0)) {
    const key = `${z.o.label}:${z.step}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (z.o.soft) add('warn', `Crosses the ${z.o.label.toLowerCase()}`, `During ${stepName(z.step)}. Fine if your robot can climb it; the simulation does not slow down for it.`, { t: z.t0, step: z.step });
    else add('bad', `Hits the ${z.o.label.charAt(0).toLowerCase() + z.o.label.slice(1)}`, `At ${z.t0.toFixed(1)} s, during ${stepName(z.step)}. The real robot would stop or be knocked off course here.`, { t: z.t0, step: z.step });
  }
  const wallSteps = new Set();
  for (const w of walls) {
    zones.push({ o: { id: 'wall', label: 'Wall' }, t0: w.t0, t1: w.t1, step: w.step });
    if (wallSteps.has(w.step)) continue;
    wallSteps.add(w.step);
    const turning = ['turn', 'face', 'swing', 'pose'].includes(routine.steps[w.step]?.type);
    add('bad', 'Pushes into the wall', `At ${w.t0.toFixed(1)} s, ${w.depth.toFixed(1)} in too far, during ${stepName(w.step)}.${turning ? ' Drive clear of the wall before turning.' : ''}`, { t: w.t0, step: w.step });
  }

  // Time and motions that did not land.
  if (routine.steps.length && sim.total > field.limit) {
    add('bad', `${(sim.total - field.limit).toFixed(1)} s over the ${field.limit} s limit`, 'Anything after the buzzer will not run. Raise speeds, chain motions, or drop a step.', { t: field.limit });
  }
  for (const s of sim.segments) {
    if (s.status === 'timeout') add('warn', `Step ${s.step + 1} times out`, s.err ? `It stops ${s.err.pos.toFixed(1)} in and ${s.err.h.toFixed(0)}° from the target. Check the timeout and your PID gains.` : 'It never settles.', { t: s.t1, step: s.step });
    else if (s.err && s.status === 'done' && s.err.pos > 2.5) add('warn', `Step ${s.step + 1} lands ${s.err.pos.toFixed(1)} in off`, 'Turning first, or a longer approach, usually fixes it.', { t: s.t1, step: s.step });
    else if (s.err && s.status === 'done' && s.err.h > 8) add('warn', `Step ${s.step + 1} ends ${s.err.h.toFixed(0)}° off`, 'The robot is still rolling when it turns. Let the move before it settle, or raise the angular kD.', { t: s.t1, step: s.step });
  }
  for (const e of sim.events) if (e.late) add('warn', `A marker on step ${e.step + 1} fires late`, 'Its distance is longer than the motion, so it runs when the motion ends.', { t: e.t, step: e.step });

  const start = routine.start;
  const corners = footprint(start, robot.width, robot.length);
  const override = field.rules === 'override';
  if (override) {
    const big = Math.max(robot.width, robot.length, robot.height);
    if (big > 18) add('bad', 'Too big to start', `${big} in is over the 18 in starting cube.`, { step: -1, rule: 'SG1' });
  }
  if (field.autonLine) {
    const sgn = routine.alliance === 'red' ? 1 : -1;
    const over = (p) => sgn * field.autonLine(p.x, p.y);
    if (corners.some((c) => over(c) > 0.5)) add('bad', 'Starts on the wrong side', `The ${routine.alliance} alliance starts on its own side of the autonomous line.`, { step: -1, rule: override ? 'SG1' : null });
    else {
      for (let i = 0; i < n; i += 5) {
        const c = footprint({ x: sim.x[i], y: sim.y[i], h: sim.h[i] }, robot.width, robot.length).find((q) => over(q) > 1.25 && !field.exempt(q.x, q.y));
        if (c) { add('bad', 'Crosses the autonomous line', `At ${sim.t[i].toFixed(1)} s, during ${stepName(stepAt(i))}. ${override ? 'This hands the other alliance the bonus and the win point.' : 'This costs you the autonomous bonus.'}`, { t: sim.t[i], step: stepAt(i), rule: override ? 'SG7' : null }); break; }
      }
    }
  }
  if (override) {
    const gap = wallGap(corners);
    if (gap > 0.75) add('warn', 'Start is not against the wall', `The robot must touch the perimeter at the start. It is ${gap.toFixed(1)} in away.`, { step: -1, rule: 'SG1' });
    if (gap < -0.3) add('bad', 'Start is through the wall', `Move the robot ${(-gap).toFixed(1)} in inward.`, { step: -1 });
    if (field.loadZones.some((z) => polysOverlap(corners, z.pts))) add('bad', 'Starts in a load zone', 'Slide the robot out of the taped corner.', { step: -1, rule: 'SG1' });
    if (corners.some((c) => Math.min(Math.abs(c.x), Math.abs(c.y)) < 13 && Math.max(Math.abs(c.x), Math.abs(c.y)) > HALF - 1.2)) add('bad', 'Starts touching a toggle', 'Slide the robot along the wall, away from the yellow bar.', { step: -1, rule: 'SG1' });
    const touching = field.objects.filter((o) => !o.fixed && distToFootprint(start, robot.width, robot.length, o) < 1.4).length;
    if (touching) add('warn', `Starts touching ${touching} scoring object${touching > 1 ? 's' : ''}`, 'Only your preload may touch the robot at the start.', { step: -1, rule: 'SG1' });
  }
  if (override && !issues.some((i) => i.step === -1)) add('ok', 'Start position is legal', 'On your side, against the wall, clear of load zones.');
  if (routine.steps.length && sim.total <= field.limit) add('ok', 'Finishes in time', `${(field.limit - sim.total).toFixed(1)} s to spare.`);
  if (routine.steps.length && !issues.some((i) => /^Hits|^Pushes/.test(i.title))) add('ok', 'No collisions', 'The robot clears every wall and goal.');

  return { issues, zones, score: override ? scoreOverride(routine, robot, field, sim) : null };
}

/** Override score for the actions that finish before the buzzer. */
export function scoreOverride(routine, robot, field, sim) {
  const skills = field.mode === 'skills';
  const goals = Object.fromEntries(field.goals.map((g) => [g.id, { ...g, own: 0, yellow: skills || g.color ? 0 : 1 }]));
  const toggles = {};
  const log = [];
  for (const e of sim.events) {
    if (e.t > field.limit) break;
    if (e.kind === 'toggle') toggles[e.quadrant] = skills ? QUADRANT_SIDE[e.quadrant] : routine.alliance;
    if (e.kind === 'place' && goals[e.goal]) { goals[e.goal].own += e.own; goals[e.goal].yellow += e.yellow; }
    if (e.kind === 'toggle' || e.kind === 'place') log.push({ t: e.t, step: e.step });
  }
  const endI = Math.min(sim.t.length - 1, Math.round(field.limit / sim.dt));
  const end = { x: sim.x[endI], y: sim.y[endI], h: sim.h[endI] };
  const probe = footprint(end, robot.width, robot.length);
  const inMid = [end, ...probe].some((p) => overrideQuadrant(p.x, p.y) === 'midfield')
    || distToFootprint(end, robot.width, robot.length, { x: 0, y: 0 }) === 0
    || [[23.5, 0], [-23.5, 0], [0, 23.5], [0, -23.5]].some(([x, y]) => distToFootprint(end, robot.width, robot.length, { x, y }) === 0);

  let own = 0, yellow = 0, strongGoals = 0, awpHalves = 0;
  const perGoal = [];
  for (const g of Object.values(goals)) {
    const q = g.quadrant;
    const owned = q === 'midfield' ? (skills && inMid) : (skills ? !!toggles[q] : toggles[q] === routine.alliance);
    const y = owned ? g.yellow : 0;
    own += g.own; yellow += y;
    const mySide = q === 'midfield' || QUADRANT_SIDE[q] === routine.alliance;
    if (mySide) { awpHalves += g.own + y; if (g.own + y >= AWP.perGoal) strongGoals++; }
    if (g.own || y || g.yellow) perGoal.push({ id: g.id, name: g.name, own: g.own, yellow: g.yellow, owned, points: g.own * POINTS.half + y * POINTS.yellow });
  }
  const mid = skills && inMid && routine.steps.length ? 1 : 0;
  const total = own * POINTS.half + yellow * POINTS.yellow + mid * POINTS.midfield;
  const clear = wallGap(probe) > 0.25;
  return {
    total, own, yellow, mid, perGoal, toggles, log,
    awp: skills ? null : [
      { label: `${AWP.halves} scored pin halves`, value: `${Math.min(99, awpHalves)} of ${AWP.halves}`, ok: awpHalves >= AWP.halves, part: clamp(awpHalves / AWP.halves, 0, 1) },
      { label: `${AWP.goals} goals with ${AWP.perGoal} halves each`, value: `${strongGoals} of ${AWP.goals}`, ok: strongGoals >= AWP.goals, part: clamp(strongGoals / AWP.goals, 0, 1) },
      { label: 'Ends clear of the wall', value: clear ? 'Clear' : 'Touching', ok: clear && routine.steps.length > 0, part: clear ? 1 : 0 },
    ],
  };
}

/** First moment two robots would touch, or null. */
export function partnerConflict(a, robotA, b, robotB) {
  const n = Math.max(a.t.length, b.t.length);
  for (let i = 0; i < n; i += 5) {
    const p = Math.min(i, a.t.length - 1), q = Math.min(i, b.t.length - 1);
    const A = { x: a.x[p], y: a.y[p], h: a.h[p] }, B = { x: b.x[q], y: b.y[q], h: b.h[q] };
    if (Math.hypot(A.x - B.x, A.y - B.y) > 34) continue;
    if (polysOverlap(footprint(A, robotA.width, robotA.length), footprint(B, robotB.width, robotB.length))) return i * a.dt;
  }
  return null;
}
