import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, fieldById, overrideQuadrant } from '../app/js/core/fields.js';
import { defaultRobot, cleanRobot, makeRoutine, makeStep, parseRoutine, plannedPoses, topSpeed, transformRoutine } from '../app/js/core/model.js';
import { simulate, sampleAt } from '../app/js/core/sim.js';
import { runChecks, partnerConflict } from '../app/js/core/checks.js';
import { generate, pathFiles, parseLog, compareLog, trajectoryCsv } from '../app/js/core/codegen.js';
import { TEMPLATES } from '../app/js/core/templates.js';
import { measureSketch, moveSketch, readColor, setMeasure } from '../app/js/core/sketch.js';
import { bezier, dist, distToFootprint, distToSegment, headingTo, splitCurve, wrap180 } from '../app/js/core/geometry.js';

const robot = defaultRobot();
const run = (r) => simulate(r, robot, fieldById(r.fieldId));
const one = (start, ...steps) => makeRoutine('empty', { start, steps });
const O = { x: 0, y: 0, h: 0 };

test('Override field matches the object counts in the manual', () => {
  const f = fieldById('override-match');
  assert.equal(f.objects.filter((o) => o.kind === 'cup').length, 36);
  assert.equal(f.objects.filter((o) => o.kind === 'cup' && o.clearUp).length, 12);
  const pins = f.objects.filter((o) => o.kind === 'pin');
  const pair = (a, b) => pins.filter((p) => [p.top, p.bottom].sort().join() === [a, b].sort().join()).length;
  assert.equal(pins.length, 37);
  assert.equal(pair('yellow', 'yellow'), 17);
  assert.equal(pair('red', 'yellow'), 8);
  assert.equal(pair('blue', 'yellow'), 8);
  assert.equal(pair('red', 'blue'), 4);
  assert.equal(f.goals.length, 9);
});

test('each red Override quadrant holds one red goal and one neutral goal', () => {
  for (const q of ['left', 'bottom']) {
    const g = fieldById('override-match').goals.filter((x) => overrideQuadrant(x.x, x.y) === q);
    assert.deepEqual(g.map((x) => x.color).sort(), [null, 'red'].sort());
  }
});

test('headings are clockwise from +Y', () => {
  assert.equal(headingTo(O, { x: 10, y: 0 }), 90);
  assert.equal(headingTo(O, { x: -10, y: 0 }), 270);
});

test('a 48 inch drive lands on target at a believable speed', () => {
  const s = run(one({ x: 0, y: -48, h: 0 }, makeStep('move', { x: 0, y: 0 })));
  assert.ok(s.total > 0.8 && s.total < 1.6, `took ${s.total}`);
  assert.ok(s.segments[0].err.pos < 1.2);
  assert.ok(Math.max(...s.v) <= topSpeed(robot));
});

test('turns settle and respect a forced direction', () => {
  const cw = run(one(O, makeStep('turn', { h: 90 })));
  const ccw = run(one(O, makeStep('turn', { h: 90, dir: 'ccw' })));
  assert.ok(Math.abs(wrap180(cw.end.h - 90)) < 3);
  assert.ok(ccw.end.h < -260 && ccw.end.h > -280);
  assert.ok(ccw.total > cw.total);
});

test('boomerang, swing and pursuit all arrive', () => {
  const pose = run(one(O, makeStep('pose', { x: 24, y: 36, h: 90 })));
  assert.ok(pose.segments[0].err.pos < 1.5 && pose.segments[0].err.h < 4);
  const swing = one(O, makeStep('swing', { h: 90, lock: 'right' }));
  assert.ok(run(swing).segments[0].err.pos < 1.5);
  const curve = run(one(O, makeStep('curve', { x: 36, y: 36, c1: { x: 0, y: 20 }, c2: { x: 16, y: 36 } })));
  assert.ok(curve.segments[0].err.pos < 2.5);
});

test('reverse motions drive backwards', () => {
  const s = run(one(O, makeStep('move', { x: 0, y: -24, reverse: true })));
  assert.ok(Math.min(...s.v) < -10);
  assert.ok(Math.abs(wrap180(s.end.h)) < 3);
});

test('neighbouring curves run as one path without stopping', () => {
  const r = one({ x: -40, y: -40, h: 0 },
    makeStep('curve', { x: 0, y: 0, c1: { x: -40, y: -20 }, c2: { x: -20, y: 0 } }),
    makeStep('curve', { x: 40, y: 40, c1: { x: 20, y: 0 }, c2: { x: 40, y: 20 } }));
  const s = run(r);
  assert.equal(s.segments.length, 2);
  assert.ok(sampleAt(s, s.segments[0].t1).v > 20);
  assert.equal(pathFiles(r).length, 1);
});

test('path files use the format LemLib reads', () => {
  const [f] = pathFiles(one(O, makeStep('curve', { x: 30, y: 30, c1: { x: 0, y: 15 }, c2: { x: 15, y: 30 } })));
  const lines = f.text.trim().split('\n');
  assert.equal(lines.at(-1), 'endData');
  for (const l of lines.slice(0, -1)) assert.equal(l.split(', ').length, 3);
  assert.equal(lines.at(-2).split(', ')[2], '0');
  assert.ok(lines.slice(0, -2).every((l) => Number(l.split(', ')[2]) > 0));
});

test('markers fire during the motion, and late ones are reported', () => {
  const r = one(O, makeStep('move', { x: 0, y: 40, markers: [{ id: 'a', at: 10, mech: 'intake-in' }, { id: 'b', at: 90, mech: 'intake-off' }] }));
  const s = run(r);
  const a = s.events.find((e) => e.marker === 'a'), b = s.events.find((e) => e.marker === 'b');
  assert.ok(Math.abs(a.at.y - 10) < 1.5 && !a.late);
  assert.ok(b.late);
  assert.ok(runChecks(r, robot, fieldById('empty'), s).issues.some((i) => /fires late/.test(i.title)));
});

for (const t of TEMPLATES) {
  test(`example "${t.title}" runs clean`, () => {
    const r = t.make(), f = fieldById(r.fieldId), s = run(r);
    const bad = runChecks(r, robot, f, s).issues.filter((i) => i.level !== 'ok');
    assert.deepEqual(bad.map((i) => i.title), []);
  });
}

test('the win point example meets every criterion', () => {
  const r = TEMPLATES[0].make(), f = fieldById(r.fieldId);
  const { score } = runChecks(r, robot, f, run(r));
  assert.ok(score.awp.every((a) => a.ok));
  assert.equal(score.total, 3 * 5 + 3 * 10);
});

test('swapping alliance keeps the route legal and the score equal', () => {
  const r = TEMPLATES[0].make(), f = fieldById(r.fieldId);
  for (const [how, swap] of [['rotate', true], ['diagonal', false]]) {
    const m = transformRoutine(r, how, swap);
    const res = runChecks(m, robot, f, run(m));
    assert.deepEqual(res.issues.filter((i) => i.level === 'bad').map((i) => i.title), [], how);
    assert.equal(res.score.total, 45, how);
    assert.deepEqual(transformRoutine(m, how, swap).start, r.start);
  }
});

test('checks catch collisions, the autonomous line and bad starts', () => {
  const f = fieldById('override-match');
  const titles = (r) => runChecks(r, robot, f, run(r)).issues.map((i) => i.title).join('|');
  const hit = makeRoutine('override-match', { steps: [makeStep('move', { x: -47, y: -23.5 })] });
  assert.match(titles(hit), /Hits the left red goal/);
  const cross = makeRoutine('override-match', { start: { x: -62.75, y: 37, h: 90 }, steps: [makeStep('move', { x: 0, y: 40 })] });
  assert.match(titles(cross), /Crosses the autonomous line/);
  assert.match(titles(makeRoutine('override-match', { start: { x: -40, y: -37, h: 90 } })), /not against the wall/);
  assert.match(titles(makeRoutine('override-match', { start: { x: 62.75, y: 37, h: 270 } })), /wrong side/);
  assert.match(titles(makeRoutine('override-match', { start: { x: -62.75, y: -55, h: 90 } })), /load zone/);
});

test('two robots in the same place conflict', () => {
  const a = run(one({ x: -30, y: 0, h: 90 }, makeStep('move', { x: 30, y: 0 })));
  const b = run(one({ x: 30, y: 0, h: 270 }, makeStep('move', { x: -30, y: 0 })));
  const c = run(one({ x: 30, y: 60, h: 270 }));
  assert.ok(partnerConflict(a, robot, b, robot) > 0);
  assert.equal(partnerConflict(a, robot, c, robot), null);
});

test('generated code covers every step type in every target', () => {
  const r = one(O,
    makeStep('move', { x: 0, y: 20, minSpeed: 40, earlyExit: 3 }), makeStep('pose', { x: 20, y: 40, h: 90, lead: 0.4 }),
    makeStep('curve', { x: 40, y: 0, c1: { x: 35, y: 40 }, c2: { x: 40, y: 20 } }), makeStep('turn', { h: 270, dir: 'ccw' }),
    makeStep('face', { x: 0, y: 0, reverse: true }), makeStep('swing', { h: 45, lock: 'left' }),
    makeStep('action', { mech: 'intake-in', wait: 300 }), makeStep('wait', { ms: 400 }));
  const f = fieldById('empty'), s = run(r);
  const lem = generate('lemlib', r, robot, f, s);
  for (const call of ['setPose(0, 0, 0)', 'moveToPoint(0, 20,', 'minSpeed = 40', 'moveToPose(20, 40, 90,', '.lead = 0.4', 'follow(', 'turnToHeading(270', 'CCW_COUNTERCLOCKWISE', 'turnToPoint(0, 0,', 'swingToHeading(45, DriveSide::LEFT', 'intake.move(127);', 'pros::delay(400)']) assert.ok(lem.includes(call), call);
  const ez = generate('ez', r, robot, f, s);
  for (const call of ['odom_xyt_set(0_in, 0_in, 0_deg)', 'pid_odom_set({{0_in, 20_in}, fwd, 127})', 'pid_wait_quick_chain()', '{{20_in, 40_in, 90_deg}, fwd', 'pid_swing_set(ez::RIGHT_SWING, 45_deg']) assert.ok(ez.includes(call), call);
  const jar = generate('jar', r, robot, f, s);
  for (const call of ['set_coordinates(0, 0, 0)', 'drive_to_point(0, 20)', 'drive_to_pose(20, 40, 90)', 'right_swing_to_angle(45)', 'intake.spin(forward, 12, volt);', 'wait(400, msec)']) assert.ok(jar.includes(call), call);
  for (const code of [lem, ez, jar]) { assert.ok(!/undefined|NaN/.test(code)); assert.equal((code.match(/{/g) || []).length, (code.match(/}/g) || []).length); }
});

test('names and notes cannot break out of comments', () => {
  const r = one(O, makeStep('turn', { h: 90, note: 'line\nsystem("x");' }));
  r.name = '9 lives!\n#include "x"';
  const code = generate('lemlib', r, robot, fieldById('empty'), run(r));
  assert.ok(code.includes('void route_9_lives_include_x()'));
  assert.ok(!/^\s*(system|#include)/m.test(code));
});

test('v3 files, bare v3 lists and v4 files all load', () => {
  const v3 = parseRoutine({ version: '3.0', points: [{ x: -60, y: -36, heading: 90 }, { x: -24, y: -36, heading: 45 }], drawings: [{ type: 'normal', color: '#ff0000', size: 4, points: [{ x: 400, y: 400 }, { x: 500, y: 400 }] }, { type: 'square', color: '#00ff00', size: 2, x1: 0, y1: 0, x2: 800, y2: 800 }] });
  assert.deepEqual([v3.start.x, v3.start.y, v3.start.h], [-60, -36, 90]);
  assert.equal(v3.steps.length, 1);
  assert.deepEqual(v3.sketches[0].pts[0], { x: 0, y: 0 });
  assert.equal(v3.sketches[1].type, 'box');
  assert.equal(parseRoutine([{ x: 1, y: 2, heading: 3 }]).start.h, 3);
  const src = TEMPLATES[0].make(), back = parseRoutine(JSON.parse(JSON.stringify({ app: 'RoboRoute', routine: src })));
  assert.equal(back.steps.length, src.steps.length);
  assert.equal(run(back).total, run(src).total);
  assert.throws(() => parseRoutine({ hello: 1 }), /not a RoboRoute route/);
});

test('hostile or broken input is cleaned', () => {
  const r = parseRoutine({ start: { x: 1e9, y: 'x', h: -90 }, steps: [{ type: 'constructor' }, { type: 'move', x: 'a', y: null, maxSpeed: 'fast', evil: 1 }], sketches: [{ pts: 'no' }, { color: 'red;}', pts: [{ x: 1, y: 1 }] }] });
  assert.equal(r.start.x, 70.25);
  assert.equal(r.start.h, 270);
  assert.equal(r.steps.length, 1);
  assert.equal(r.steps[0].maxSpeed, 127);
  assert.ok(!('evil' in r.steps[0]));
  assert.equal(r.sketches[0].color, '#ffffff');
  assert.equal(cleanRobot({ width: -4, cartridge: 'x', team: 'abcdefghijkl' }).width, 4);
});

test('odometry logs parse with or without headers, in ms or seconds', () => {
  const s = run(TEMPLATES[1].make());
  const own = parseLog(trajectoryCsv(s));
  assert.ok(compareLog(own, s).mean < 0.05);
  const ms = parseLog('ms,x,y,theta\n0,0,0,0\n500,1,2,3\n1000,2,4,6');
  assert.equal(ms[2].t, 1);
  assert.equal(parseLog('0 1 2 3\n0.1 2 3 4')[1].x, 2);
  assert.throws(() => parseLog('hello world'), /No positions/);
});

test('every field has unique object ids and legal positions', () => {
  for (const f of FIELDS) {
    assert.equal(new Set(f.objects.map((o) => o.id)).size, f.objects.length);
    for (const o of f.objects) assert.ok(Math.abs(o.x) <= 70.25 && Math.abs(o.y) <= 70.25, `${f.id} ${o.kind}`);
  }
});

test('footprint distance and planned poses agree with hand checks', () => {
  assert.equal(distToFootprint(O, 10, 20, { x: 0, y: 15 }), 5);
  assert.equal(distToFootprint({ ...O, h: 90 }, 10, 20, { x: 0, y: 15 }), 10);
  const p = plannedPoses(one(O, makeStep('move', { x: 10, y: 0, reverse: true })));
  assert.equal(p[0].to.h, 270);
});

test('distance to a segment is a plain number', () => {
  const a = { x: 0, y: 0 }, b = { x: 10, y: 0 };
  assert.equal(distToSegment({ x: 5, y: 3 }, a, b), 3);
  assert.equal(distToSegment({ x: 13, y: 4 }, a, b), 5);
  assert.equal(distToSegment({ x: 3, y: 4 }, a, a), 5);
});

test('splitting a curve keeps its shape', () => {
  const p0 = { x: -40, y: -40 }, c1 = { x: -40, y: 10 }, c2 = { x: 10, y: 40 }, p3 = { x: 40, y: 0 };
  const { first, second, length } = splitCurve(p0, c1, c2, p3, bezier(p0, c1, c2, p3, 0.4));
  assert.ok(length > 20 && length < 80);
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(dist(bezier(p0, first.c1, first.c2, first, k), bezier(p0, c1, c2, p3, 0.4 * k)) < 1e-9);
    assert.ok(dist(bezier(first, second.c1, second.c2, second, k), bezier(p0, c1, c2, p3, 0.4 + 0.6 * k)) < 1e-9);
  }
});

test('EZ-Template runs mechanisms on joined curves in driving order', () => {
  const mark = (id, at, mech) => ({ id, at, mech });
  const r = makeRoutine('empty', { start: { x: -40, y: -40, h: 0 }, steps: [
    makeStep('curve', { x: -20, y: 0, c1: { x: -40, y: -20 }, c2: { x: -30, y: 0 }, markers: [mark('a', 20, 'intake-in')] }),
    makeStep('curve', { x: 20, y: 0, c1: { x: -10, y: 0 }, c2: { x: 10, y: 0 }, markers: [mark('b', 5, 'intake-off')] }),
  ] });
  const bot = defaultRobot(), f = fieldById('empty'), code = generate('ez', r, bot, f, simulate(r, bot, f));
  const waits = [...code.matchAll(/pid_wait_until\(\{(-?[\d.]+)_in/g)].map((m) => Number(m[1]));
  assert.equal(waits.length, 2); assert.ok(waits[0] < waits[1], `${waits}`);
});

// ---------------------------------------------------------------- drawings
const arrow = { type: 'arrow', color: '#ffffff', size: 1, pts: [{ x: 0, y: 0 }, { x: 0, y: 20 }] };
const boxed = { type: 'box', color: '#ffffff', size: 1, pts: [{ x: -10, y: 5 }, { x: 10, y: -5 }] };
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} is not ${b}`);

test('Typed numbers land exactly on a drawing', () => {
  let s = setMeasure(setMeasure(arrow, 'length', 30), 'angle', 90);
  near(s.pts[1].x, 30); near(s.pts[1].y, 0); assert.deepEqual(s.pts[0], { x: 0, y: 0 });
  s = setMeasure(s, 'y1', -12); near(measureSketch(s).y1, -12); near(measureSketch(s).x2, 30);
  s = setMeasure(setMeasure(setMeasure(boxed, 'w', 47), 'd', 23.5), 'x', -30);
  const m = measureSketch(s); near(m.w, 47); near(m.d, 23.5); near(m.x, -30); near(m.y, 0);
  const label = { type: 'text', text: 'Wait here', size: 5, rot: 0, color: '#ffffff', pts: [{ x: 1, y: 2 }] };
  assert.equal(setMeasure(label, 'rot', -90).rot, 270); assert.equal(setMeasure(label, 'size', 99).size, 24);
  assert.equal(setMeasure(arrow, 'length', NaN), arrow); assert.equal(setMeasure(arrow, 'w', 5), arrow);
});

test('Drawings stay inside the walls and keep their shape', () => {
  const far = setMeasure(arrow, 'length', 500), m = measureSketch(far);
  near(m.y2, 70.25); near(m.angle, 0);
  const moved = moveSketch(boxed, 500, -500), b = measureSketch(moved);
  near(b.w, 20); near(b.d, 10); near(b.x, 60.25); near(b.y, -65.25);
  const saved = parseRoutine({ ...makeRoutine('empty', {}), sketches: [moved, far] });
  near(measureSketch(saved.sketches[0]).w, 20, 'after a reload'); near(measureSketch(saved.sketches[1]).length, m.length);
  for (const a of [0, 45, 133, 271]) { const p = setMeasure({ ...arrow, pts: [{ x: 60, y: 60 }, { x: 50, y: 50 }] }, 'angle', a).pts[1]; assert.ok(Math.abs(p.x) <= 70.26 && Math.abs(p.y) <= 70.26); }
});

test('Labels survive saving, and bad ones are dropped', () => {
  const r = parseRoutine({ ...makeRoutine('empty', {}), sketches: [
    { type: 'text', text: '  Partner starts here ', rot: 450, size: 6, color: '#F2C230', pts: [{ x: 5, y: 6 }] },
    { type: 'text', text: '   ', pts: [{ x: 0, y: 0 }] }, { type: 'arrow', pts: [{ x: 0, y: 0 }] }, { type: 'text', text: 'x'.repeat(500), pts: [{ x: 0, y: 0 }] }] });
  assert.equal(r.sketches.length, 3);
  assert.equal(r.sketches[0].text, 'Partner starts here'); assert.equal(r.sketches[0].rot, 90); assert.equal(r.sketches[0].size, 6);
  assert.equal(r.sketches[1].type, 'pen'); assert.equal(r.sketches[2].text.length, 60);
  const flipped = transformRoutine(r, 'rotate').sketches[0];
  assert.deepEqual(flipped.pts, [{ x: -5, y: -6 }]); assert.equal(flipped.rot, 90, 'labels stay readable');
});

test('Color codes can be typed in the usual ways', () => {
  assert.equal(readColor('#F2C230'), '#f2c230'); assert.equal(readColor(' f2c230 '), '#f2c230'); assert.equal(readColor('#fc3'), '#ffcc33');
  for (const bad of ['', '#', '#ff', 'red', '#12345', '#gggggg', 'url(x)']) assert.equal(readColor(bad), null, bad);
});
