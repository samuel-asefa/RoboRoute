// Drives a virtual robot through a routine.
//
// Physics: a differential drive with V5 motor torque limits, tire grip, mass and
// yaw inertia, stepped every 5 ms. Control: LemLib's own motion algorithms, run
// every 10 ms on that robot, so overshoot, corner cutting and timeouts show up here
// before they show up on the field.
import { DEG, clamp, wrap180, wrap360, dist, sampleBezier, footprint, distToFootprint, headingVec } from './geometry.js';
import { plannedPoses, topSpeed, wheelRpm, STEP_TYPES } from './model.js';

const IN = 0.0254, DT = 0.01, SUB = 2, G = 9.81;
const FREE_TIMEOUT = 6000; // ms cap for motions whose timeout is automatic

class PID {
  constructor(g) { this.g = g; this.reset(); }
  reset() { this.i = 0; this.prev = 0; }
  update(e) {
    this.i += e;
    if (Math.abs(e) > this.g.windup && this.g.windup !== 0) this.i = 0;
    const d = e - this.prev; // LemLib starts from 0, so the first tick kicks
    this.prev = e;
    return this.g.kP * e + this.g.kI * this.i + this.g.kD * d;
  }
}
class Exit {
  constructor(range, ms) { this.range = range; this.ms = ms; this.t = null; this.done = false; }
  update(e) {
    if (Math.abs(e) > this.range) this.t = null;
    else if (this.t === null) this.t = 0;
    else { this.t += DT * 1000; if (this.t >= this.ms) this.done = true; }
    return this.done;
  }
}
const slew = (target, now, step) => (step === 0 ? target : now + clamp(target - now, -step, step));

class Drivetrain {
  constructor(robot, pose) {
    this.x = pose.x; this.y = pose.y; this.h = pose.h; this.v = 0; this.w = 0; // in, in/s, deg clockwise, rad/s
    const m = robot.weight * 0.4536;
    const r = robot.wheel / 2 * IN, rpm = wheelRpm(robot);
    this.free = topSpeed(robot);
    // An 11 W V5 motor holds about 2.1 Nm on a 100 rpm cartridge until its power limit.
    const perMotor = 2.1 * (100 / rpm) / r * 0.82;
    this.maxF = perMotor * robot.motors / 2;
    this.stallF = this.maxF * 1.57;
    this.grip = (robot.traction ? 1.05 : 0.9) * m * G / 2;
    this.m = m;
    this.half = robot.track / 2;
    this.I = m * ((robot.length * IN) ** 2 + (robot.width * IN) ** 2) / 12 * 1.15;
    this.scrub = (robot.traction ? 0.16 : 0.07) * m * G * robot.length * IN / 4;
  }
  side(u, v) {
    const f = clamp(this.stallF * (u - v / this.free), -this.maxF, this.maxF);
    return clamp(f, -this.grip, this.grip);
  }
  step(left, right) {
    const uL = clamp(left / 127, -1, 1), uR = clamp(right / 127, -1, 1), dt = DT / SUB;
    for (let i = 0; i < SUB; i++) {
      const vL = this.v + this.w * this.half, vR = this.v - this.w * this.half;
      const fL = this.side(uL, vL), fR = this.side(uR, vR);
      const a = (fL + fR) / this.m / IN;
      const al = ((fL - fR) * this.half * IN) / this.I;
      const drag = 5 * dt, sc = this.scrub / this.I * dt;
      this.v += a * dt; this.w += al * dt;
      this.v = Math.abs(this.v) < drag ? 0 : this.v - Math.sign(this.v) * drag;
      this.w = Math.abs(this.w) < sc ? 0 : this.w - Math.sign(this.w) * sc;
      const mid = (this.h + this.w * dt / 2 / DEG) * DEG;
      this.x += Math.sin(mid) * this.v * dt; this.y += Math.cos(mid) * this.v * dt;
      this.h += this.w * dt / DEG;
    }
  }
  pose() { return { x: this.x, y: this.y, h: this.h }; }
}

const fwd = (h) => headingVec(h);
/** Signed curvature (clockwise positive) of the arc from a pose to a point. */
function curvatureTo(pose, p) {
  const f = fwd(pose.h);
  const dx = p.x - pose.x, dy = p.y - pose.y, d2 = dx * dx + dy * dy;
  return d2 < 1e-6 ? 0 : 2 * (dx * f.y - dy * f.x) / d2;
}
const bearing = (a, b) => Math.atan2(b.x - a.x, b.y - a.y) / DEG;

/** Turn error, honouring a forced direction until the target is first crossed. */
function turnError(err, settling, dir) {
  if (dir === 'auto' || settling) return wrap180(err);
  const w = wrap360(err);
  return dir === 'cw' ? w : w - 360;
}

// Each motion returns a tick function that gives [left, right] motor power, or null
// when it has finished. The logic follows LemLib's stable branch, motion by motion.
const MOTIONS = {
  turnLike(bot, s, robot, target) {
    const a = robot.angular, pid = new PID(a);
    const small = new Exit(a.smallErr, a.smallT), large = new Exit(a.largeErr, a.largeT);
    let settling = false, prevOut = 0, prevRaw = null, prevErr = null;
    return () => {
      if (small.done || large.done) return null;
      const diff = target(bot) - bot.h;
      const raw = wrap180(diff);
      if (prevRaw !== null && Math.sign(raw) !== Math.sign(prevRaw)) settling = true;
      prevRaw = raw;
      const err = turnError(diff, settling, s.dir);
      if (prevErr === null) prevErr = err;
      if (s.minSpeed && (Math.abs(err) < s.earlyExit || Math.sign(err) !== Math.sign(prevErr))) return null;
      let out = pid.update(err);
      small.update(err); large.update(err);
      out = clamp(out, -s.maxSpeed, s.maxSpeed);
      if (Math.abs(err) > 20) out = slew(out, prevOut, a.slew);
      if (s.minSpeed && Math.abs(out) < s.minSpeed && out !== 0) out = Math.sign(out) * s.minSpeed;
      prevOut = out;
      if (s.type === 'swing') return s.lock === 'left' ? [0, -out] : [out, 0];
      return [out, -out];
    };
  },
  turn: (bot, s, robot) => MOTIONS.turnLike(bot, s, robot, () => s.h),
  swing: (bot, s, robot) => MOTIONS.turnLike(bot, s, robot, () => s.h),
  face: (bot, s, robot) => MOTIONS.turnLike(bot, s, robot, (b) => bearing(b, s) + (s.reverse ? 180 : 0)),

  move(bot, s, robot) {
    const lat = new PID(robot.lateral), ang = new PID(robot.angular), L = robot.lateral;
    const ex = [new Exit(L.smallErr, L.smallT), new Exit(L.largeErr, L.largeT)];
    const line = fwd(bearing(bot, s));
    let close = false, prevLat = 0, prevAng = 0, max = s.maxSpeed, wasShort = null;
    return () => {
      if (close && (ex[0].done || ex[1].done)) return null;
      const d = dist(bot, s);
      if (d < 7.5 && !close) { close = true; max = Math.max(Math.abs(prevLat), 60); }
      const short = (s.x - bot.x) * line.x + (s.y - bot.y) * line.y > s.earlyExit;
      if (wasShort !== null && short !== wasShort && s.minSpeed) return null;
      wasShort = short;
      const face = s.reverse ? bot.h + 180 : bot.h;
      const angErr = wrap180(bearing(bot, s) - face);
      const latErr = d * Math.cos(wrap180(bearing(bot, s) - bot.h) * DEG);
      ex[0].update(latErr); ex[1].update(latErr);
      let o = lat.update(latErr), a = ang.update(angErr);
      if (close) a = 0;
      a = slew(clamp(a, -max, max), prevAng, robot.angular.slew);
      o = clamp(o, -max, max);
      if (!close) { o = slew(o, prevLat, L.slew); o = s.reverse ? Math.min(o, 0) : Math.max(o, 0); }
      if (!s.reverse && o > 0 && o < s.minSpeed) o = s.minSpeed;
      if (s.reverse && o < 0 && -o < s.minSpeed) o = -s.minSpeed;
      prevLat = o; prevAng = a;
      return ratio(o + a, o - a, max);
    };
  },

  pose(bot, s, robot) {
    const lat = new PID(robot.lateral), ang = new PID(robot.angular), L = robot.lateral, A = robot.angular;
    const lx = [new Exit(L.smallErr, L.smallT), new Exit(L.largeErr, L.largeT)];
    const ax = [new Exit(A.smallErr, A.smallT), new Exit(A.largeErr, A.largeT)];
    const goalH = s.reverse ? s.h + 180 : s.h;
    const gv = fwd(goalH);
    const drift = s.drift || (robot.traction ? 8 : 2);
    let close = false, settled = false, prevLat = 0, max = s.maxSpeed, prevSame = false;
    return () => {
      if (close && settled && (ax[0].done || ax[1].done)) return null;
      const me = { x: bot.x, y: bot.y, h: s.reverse ? bot.h + 180 : bot.h };
      const d = dist(me, s);
      if (d < 7.5 && !close) { close = true; max = Math.max(Math.abs(prevLat), 60); }
      if (lx[0].done && lx[1].done) settled = true;
      const carrot = close ? s : { x: s.x - gv.x * s.lead * d, y: s.y - gv.y * s.lead * d };
      const ahead = (p) => (s.x - p.x) * gv.x + (s.y - p.y) * gv.y > s.earlyExit;
      const same = ahead(me) === ahead(carrot);
      if (!same && prevSame && close && s.minSpeed) return null;
      prevSame = same;
      const toCarrot = wrap180(bearing(me, carrot) - me.h);
      const angErr = close ? wrap180(goalH - me.h) : toCarrot;
      const c = Math.cos(toCarrot * DEG);
      let latErr = dist(me, carrot) * (close ? c : Math.sign(c));
      lx[0].update(latErr); lx[1].update(latErr); ax[0].update(angErr); ax[1].update(angErr);
      if (s.reverse) latErr = -latErr;
      let o = clamp(lat.update(latErr), -max, max);
      const a = clamp(ang.update(angErr), -max, max);
      if (!close) o = slew(o, prevLat, L.slew);
      const k = Math.abs(curvatureTo(me, carrot));
      const slip = k < 1e-6 ? 1e9 : Math.sqrt(drift * (1 / k) * 9.8);
      o = clamp(o, -slip, slip);
      const over = Math.abs(a) + Math.abs(o) - max;
      if (over > 0) o -= o > 0 ? over : -over;
      if (!close) o = s.reverse ? Math.min(o, 0) : Math.max(o, 0);
      if (!s.reverse && o > 0 && o < s.minSpeed) o = s.minSpeed;
      if (s.reverse && o < 0 && -o < s.minSpeed) o = -s.minSpeed;
      prevLat = o;
      return ratio(o + a, o - a, max);
    };
  },

  follow(bot, g, robot) {
    const { path } = g;
    let prevV = 0, look = { ...path[0], i: 0 };
    g.closest = 0;
    return () => {
      const me = { x: bot.x, y: bot.y, h: g.reverse ? bot.h + 180 : bot.h };
      let best = Infinity, ci = g.closest;
      for (let i = 0; i < path.length; i++) { // LemLib searches the whole path every tick
        const q = dist(me, path[i]);
        if (q < best) { best = q; ci = i; }
      }
      g.closest = ci;
      if (path[ci].v === 0) return null;
      for (let i = Math.max(look.i, ci); i < path.length - 1; i++) {
        const t = circleHit(me, path[i], path[i + 1], g.lookahead);
        if (t === null) continue;
        look = { x: path[i].x + (path[i + 1].x - path[i].x) * t, y: path[i].y + (path[i + 1].y - path[i].y) * t, i };
        break;
      }
      const k = curvatureTo(me, look);
      const v = slew(path[ci].v, prevV, robot.lateral.slew);
      prevV = v;
      const l = v * (2 + k * robot.track) / 2, r = v * (2 - k * robot.track) / 2;
      return g.reverse ? ratio(-r, -l, 127) : ratio(l, r, 127);
    };
  },
};
function circleHit(c, a, b, r) {
  const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - c.x, fy = a.y - c.y;
  const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - r * r;
  const D = B * B - 4 * A * C;
  if (D < 0 || A === 0) return null;
  const q = Math.sqrt(D), far = (-B + q) / (2 * A), near = (-B - q) / (2 * A);
  if (far >= 0 && far <= 1) return far;
  return near >= 0 && near <= 1 ? near : null;
}
function ratio(l, r, max) {
  const k = Math.max(Math.abs(l), Math.abs(r)) / max;
  return k > 1 ? [l / k, r / k] : [l, r];
}

/** Groups neighbouring curve steps into one path, the way they are exported. */
export function curveGroups(routine) {
  const poses = plannedPoses(routine);
  const groups = new Map(); // first step index -> group
  let g = null;
  routine.steps.forEach((s, i) => {
    if (s.type !== 'curve') { g = null; return; }
    if (g && g.reverse === s.reverse) { g.last = i; } else { g = { first: i, last: i, reverse: s.reverse }; groups.set(i, g); }
  });
  for (const q of groups.values()) q.path = profile(routine, poses, q);
  return groups;
}

function profile(routine, poses, g) {
  const path = [];
  g.ends = [];
  g.lookahead = routine.steps[g.first].lookahead; // one follow() call takes one lookahead
  for (let i = g.first; i <= g.last; i++) {
    const s = routine.steps[i];
    const pts = sampleBezier(poses[i].from, s.c1, s.c2, s, 2);
    pts.forEach((p, k) => { if (k > 0 || i === g.first) path.push({ ...p, cap: s.maxSpeed, min: s.minSpeed, step: i }); });
    g.ends.push(path.length - 1);
  }
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 2)], b = path[i], c = path[Math.min(path.length - 1, i + 2)];
    const ab = dist(a, b), bc = dist(b, c), ca = dist(c, a);
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    const k = ab * bc * ca < 1e-6 ? 0 : 2 * area / (ab * bc * ca);
    path[i].v = Math.min(path[i].cap, k > 1e-4 ? Math.max(35, Math.sqrt(520 / k)) : 127);
  }
  path[path.length - 1].v = 0;
  for (let i = path.length - 2; i >= 0; i--) {
    const v2 = Math.sqrt(path[i + 1].v ** 2 + 2 * 420 * dist(path[i], path[i + 1]));
    path[i].v = Math.max(Math.min(path[i].v, v2), Math.max(22, path[i].min));
  }
  return path;
}

/**
 * Runs a routine. Returns sampled poses every 10 ms plus what happened and when.
 */
export function simulate(routine, robot, field, { limit = 90 } = {}) {
  const bot = new Drivetrain(robot, routine.start);
  const T = [], X = [], Y = [], H = [], V = [], W = [];
  const segments = [], events = [];
  const poses = plannedPoses(routine, robot);
  const groups = curveGroups(routine);
  let t = 0;
  const log = () => { T.push(t); X.push(bot.x); Y.push(bot.y); H.push(bot.h); V.push(bot.v); W.push(bot.w); };
  const tick = (l, r) => { bot.step(l, r); t += DT; log(); };
  const mech = (id) => robot.mechanisms.find((m) => m.id === id);
  log();

  for (let i = 0; i < routine.steps.length && t < limit; i++) {
    const s = routine.steps[i], t0 = t, i0 = T.length - 1;
    const seg = { step: i, id: s.id, type: s.type, t0, i0, status: 'done', travel: 0 };
    if (s.type === 'wait') {
      const end = t + s.ms / 1000;
      while (t < end - 1e-9) tick(0, 0);
    } else if (s.type === 'action') {
      events.push({ t, kind: 'action', step: i, mech: s.mech, anim: mech(s.mech)?.anim || 'none' });
      const end = t + s.wait / 1000;
      while (t < end - 1e-9) tick(0, 0);
      if (s.result) events.push({ t, kind: s.result.type, step: i, ...s.result });
    } else {
      const g = s.type === 'curve' ? groups.get(i) : null;
      const motion = g ? MOTIONS.follow(bot, g, robot) : MOTIONS[s.type](bot, s, robot);
      const last = g ? g.last : i;
      const steps = routine.steps.slice(i, last + 1);
      const auto = steps.some((q) => q.timeout == null);
      const cap = auto ? FREE_TIMEOUT * steps.length : steps.reduce((n, q) => n + q.timeout, 0);
      const angular = !STEP_TYPES[s.type].moves;
      const h0 = bot.h;
      let travelled = 0, offset = 0, cur = i, curSeg = seg;
      let pending = steps.flatMap((q, k) => q.markers.map((m) => ({ ...m, step: i + k })));
      seg.status = 'timeout';
      while ((t - t0) * 1000 < cap && t < limit) {
        const out = motion();
        if (!out) { curSeg.status = s.minSpeed ? 'chained' : 'done'; break; }
        const bx = bot.x, by = bot.y;
        tick(out[0], out[1]);
        if (angular) travelled = Math.abs(bot.h - h0); // LemLib counts degrees from the start
        else travelled += Math.hypot(bot.x - bx, bot.y - by);
        curSeg.travel = travelled - offset;
        if (g && cur < last && g.closest >= g.ends[cur - i]) {
          Object.assign(curSeg, { t1: t, i1: T.length - 1, status: 'done' });
          segments.push(curSeg);
          cur++; offset = travelled;
          curSeg = { step: cur, id: routine.steps[cur].id, type: 'curve', t0: t, i0: T.length - 1, status: 'timeout', travel: 0 };
        }
        pending = pending.filter((m) => {
          if (m.step > cur || (m.step === cur && travelled - offset < m.at)) return true;
          events.push({ t, kind: 'action', step: m.step, marker: m.id, mech: m.mech, anim: mech(m.mech)?.anim || 'none', at: bot.pose() });
          return false;
        });
      }
      for (const m of pending) events.push({ t, kind: 'action', step: m.step, marker: m.id, mech: m.mech, anim: mech(m.mech)?.anim || 'none', at: bot.pose(), late: true });
      // Steps of a merged curve that never got their own segment.
      while (cur < last) { Object.assign(curSeg, { t1: t, i1: T.length - 1 }); segments.push(curSeg); cur++; curSeg = { step: cur, id: routine.steps[cur].id, type: 'curve', t0: t, i0: T.length - 1, status: 'timeout', travel: 0 }; }
      const want = poses[last].to;
      curSeg.err = { pos: angular && s.type !== 'swing' ? 0 : dist(bot, want), h: s.type === 'move' || s.type === 'curve' ? 0 : Math.abs(wrap180(want.h - bot.h)) };
      Object.assign(curSeg, { t1: t, i1: T.length - 1 });
      segments.push(curSeg);
      i = last;
      continue;
    }
    Object.assign(seg, { t1: t, i1: T.length - 1 });
    segments.push(seg);
  }
  // Let the robot roll to rest so the final pose is honest.
  const total = t;
  for (let k = 0; k < 60 && (Math.abs(bot.v) > 0.2 || Math.abs(bot.w) > 0.02); k++) tick(0, 0);
  events.sort((a, b) => a.t - b.t);
  const sim = { t: T, x: X, y: Y, h: H, v: V, w: W, segments, events, total, end: bot.pose(), top: topSpeed(robot), dt: DT };
  sim.world = playObjects(field, robot, sim, routine);
  return sim;
}

/** Pose at any time, interpolated. */
export function sampleAt(sim, time) {
  const n = sim.t.length;
  if (!n) return { x: 0, y: 0, h: 0, v: 0, w: 0 };
  const f = clamp(time / sim.dt, 0, n - 1), i = Math.floor(f), j = Math.min(n - 1, i + 1), k = f - i;
  const mix = (a) => a[i] + (a[j] - a[i]) * k;
  return { x: mix(sim.x), y: mix(sim.y), h: mix(sim.h), v: mix(sim.v), w: mix(sim.w) };
}

/**
 * What happens to loose game objects. Each entry is a move with a start time, so
 * playback can jump to any moment without replaying.
 */
function playObjects(field, robot, sim, routine) {
  const moves = [];
  const live = field.objects.filter((o) => !o.fixed).map((o) => ({ id: o.id, x: o.x, y: o.y, kind: o.kind }));
  const held = [];
  let intake = false, ei = 0;
  const placed = {};
  const stepMs = 3; // every 30 ms
  for (let i = 0; i < sim.t.length; i += stepMs) {
    const t = sim.t[i], pose = { x: sim.x[i], y: sim.y[i], h: sim.h[i] };
    while (ei < sim.events.length && sim.events[ei].t <= t) {
      const e = sim.events[ei++];
      if (e.anim === 'intake-on') intake = true;
      if (e.anim === 'intake-off') intake = false;
      if (e.kind === 'place') {
        const n = (placed[e.goal] = (placed[e.goal] || 0));
        const use = [];
        const pinAt = held.findIndex((id) => field.objects[id]?.kind === 'pin');
        if (pinAt >= 0) use.push(held.splice(pinAt, 1)[0]);
        placed[e.goal] = n + 1;
        moves.push({ t, type: 'place', goal: e.goal, level: n, used: use, own: e.own, yellow: e.yellow });
      }
    }
    if (Math.abs(sim.v[i]) < 0.5 && Math.abs(sim.w[i]) < 0.05) continue;
    for (const o of live) {
      if (o.gone) continue;
      const near = Math.hypot(o.x - pose.x, o.y - pose.y);
      if (near > 20) continue;
      const rad = o.kind === 'ring' ? 3.2 : o.kind === 'triball' ? 2.8 : 1.5;
      if (distToFootprint(pose, robot.width, robot.length, o) >= rad) continue;
      const f = headingVec(pose.h);
      const ahead = (o.x - pose.x) * f.x + (o.y - pose.y) * f.y;
      const side = (o.x - pose.x) * f.y - (o.y - pose.y) * f.x;
      if (intake && ahead > robot.length / 2 - 2.5 && Math.abs(side) < robot.width / 2 - 1) {
        o.gone = true; held.push(o.id);
        moves.push({ t, type: 'take', id: o.id });
        continue;
      }
      // Push it out of the nearest edge.
      const px = robot.width / 2 + rad - Math.abs(side), py = robot.length / 2 + rad - Math.abs(ahead);
      const from = { x: o.x, y: o.y };
      if (px < py) { const s = Math.sign(side || 1); o.x += f.y * px * s; o.y -= f.x * px * s; } else { const s = Math.sign(ahead || 1); o.x += f.x * py * s; o.y += f.y * py * s; }
      o.x = clamp(o.x, -69, 69); o.y = clamp(o.y, -69, 69);
      moves.push({ t, type: 'push', id: o.id, from, to: { x: o.x, y: o.y } });
    }
  }
  return { moves, held: held.length, pushed: new Set(moves.filter((m) => m.type === 'push').map((m) => m.id)).size, taken: moves.filter((m) => m.type === 'take').length };
}

/** Timeout to write into code: what the motion needs, plus a margin. */
export function exportTimeout(step, seg) {
  if (step.timeout != null) return step.timeout;
  if (!seg) return 2000;
  return Math.max(500, Math.ceil((seg.t1 - seg.t0) * 1000 * 1.25 / 100) * 100 + 100);
}
export { footprint };
