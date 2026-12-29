// Field definitions. Positions are inches from the field center, taken from the
// 2000 px field renders in /assets/fields and checked against manual object counts.
// `elements` never move, `objects` can be picked up or pushed.
import { HALF, rectPoly } from './geometry.js';

const T = 23.5; // tile pitch
export const RED = '#c8202f', BLUE = '#1585c8', YELLOW = '#efd04b', WHITE = '#e9eaec';
const ORANGE = '#e8861d', LIME = '#c3d42a', BLACK = '#17191b', GREEN = '#3f9c35';

const circle = (id, label, x, y, r, extra = {}) => ({ id, label, shape: 'circle', x, y, r, ...extra });
const box = (id, label, x, y, w, h, angle = 0, extra = {}) =>
  ({ id, label, shape: 'poly', x, y, pts: rectPoly(x, y, w, h, angle), ...extra });

// ---------------------------------------------------------------- Override
const inMidfield = (x, y) => Math.abs(x) + Math.abs(y) <= T;

/** Which triangular quadrant a point is in. */
export function overrideQuadrant(x, y) {
  if (inMidfield(x, y)) return 'midfield';
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'bottom' : 'top';
}
export const QUADRANT_SIDE = { left: 'red', bottom: 'red', right: 'blue', top: 'blue', midfield: null };

const OVERRIDE_GOALS = [
  { id: 'center', name: 'Midfield goal', x: 0, y: 0, h: 8.77, color: null, tag: '0' },
  { id: 'n1l', name: 'Left neutral goal', x: -2 * T, y: T, h: 5.77, color: null, tag: '1' },
  { id: 'n4t', name: 'Top neutral goal', x: -T, y: 2 * T, h: 5.77, color: null, tag: '4' },
  { id: 'n1r', name: 'Right neutral goal', x: 2 * T, y: -T, h: 5.77, color: null, tag: '1' },
  { id: 'n4b', name: 'Bottom neutral goal', x: T, y: -2 * T, h: 5.77, color: null, tag: '4' },
  { id: 'r2', name: 'Left red goal', x: -2 * T, y: -T, h: 3.25, color: 'red', tag: '2' },
  { id: 'r3', name: 'Bottom red goal', x: -T, y: -2 * T, h: 3.25, color: 'red', tag: '3' },
  { id: 'b3', name: 'Top blue goal', x: T, y: 2 * T, h: 3.25, color: 'blue', tag: '3' },
  { id: 'b2', name: 'Right blue goal', x: 2 * T, y: T, h: 3.25, color: 'blue', tag: '2' },
].map((g) => ({ ...g, kind: 'goal', quadrant: overrideQuadrant(g.x, g.y) }));

function overrideObjects(skills) {
  const o = [];
  const wall = HALF - 1.7;
  const cup = (x, y, clearUp) => o.push({ kind: 'cup', x, y, clearUp });
  const pin = (x, y, z, top, bottom, lie = null) => o.push({ kind: 'pin', x, y, z, top, bottom, lie });
  for (const s of [-T, T]) {
    for (const side of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        cup(s + k * 3.2, side * wall, k === 0);
        cup(side * wall, s + k * 3.2, k === 0);
      }
      pin(s, side * wall, 3.25, 'yellow', 'yellow');
      pin(side * wall, s, 3.25, 'yellow', 'yellow');
    }
  }
  for (const [x, y] of [[-2 * T, 2 * T], [-T, T], [T, -T], [2 * T, -2 * T]]) {
    cup(x, y, false);
    // Four pins lie around each cup, yellow half inward.
    pin(x, y + 4.7, 0, 'blue', 'yellow', 0);
    pin(x + 4.7, y, 0, 'blue', 'yellow', 90);
    pin(x, y - 4.7, 0, 'red', 'yellow', 180);
    pin(x - 4.7, y, 0, 'red', 'yellow', 270);
  }
  for (const [x, y] of [[2 * T, 2 * T], [T, T], [-T, -T], [-2 * T, -2 * T]]) {
    cup(x, y, true);
    pin(x, y, 3.25, 'yellow', 'yellow');
  }
  for (const [x, y, top] of [[0, T, 'blue'], [T, 0, 'blue'], [0, -T, 'red'], [-T, 0, 'red']]) {
    cup(x, y, false);
    pin(x, y, 3.25, top, top === 'red' ? 'blue' : 'red');
  }
  if (!skills) {
    for (const g of OVERRIDE_GOALS.filter((q) => !q.color)) {
      o.push({ kind: 'pin', x: g.x, y: g.y, z: g.h - 3.25, top: 'yellow', bottom: 'yellow', lie: null, fixed: g.id });
    }
  }
  return o;
}

const line = (a, b, w = 1, color = '#cfd4ea') => ({ a, b, w, color });
const S = T / 2, E = HALF - 11.1;
const OVERRIDE_TAPE = [
  line([0, T], [T, 0]), line([T, 0], [0, -T]), line([0, -T], [-T, 0]), line([-T, 0], [0, T]),
  line([-S - 0.9, S - 0.4], [-E, E - 0.6], 0.9), line([-S + 0.4, S + 0.9], [-E, E + 0.9], 0.9),
  line([S - 0.4, -S - 0.9], [E, -E - 0.9], 0.9), line([S + 0.9, -S + 0.4], [E, -E + 0.6], 0.9),
  line([S, S], [E, E]), line([-S, -S], [-E, -E]),
  ...[[-1, 1, RED], [-1, -1, RED], [1, 1, BLUE], [1, -1, BLUE]].flatMap(([sx, sy, c]) => [
    line([sx * E, sy * HALF], [sx * E, sy * (HALF - 24)], 0.8, c),
    line([sx * E, sy * (HALF - 24)], [sx * HALF, sy * (HALF - 24)], 0.8, c),
  ]),
];

const OVERRIDE = (skills) => ({
  id: skills ? 'override-skills' : 'override-match',
  game: 'Override', season: '2026–27', variant: skills ? 'Skills' : 'Match',
  limit: skills ? 60 : 15, mode: skills ? 'skills' : 'auton',
  rules: 'override', manual: 'v2.2', swap: 'rotate', mirror: 'diagonal',
  tape: OVERRIDE_TAPE,
  goals: OVERRIDE_GOALS,
  elements: [
    ...OVERRIDE_GOALS,
    { kind: 'toggle', id: 'left', x: -HALF, y: 0, rot: 90 }, { kind: 'toggle', id: 'right', x: HALF, y: 0, rot: -90 },
    { kind: 'toggle', id: 'top', x: 0, y: HALF, rot: 0 }, { kind: 'toggle', id: 'bottom', x: 0, y: -HALF, rot: 180 },
    ...[[-1, 1, 'red'], [-1, -1, 'red'], [1, 1, 'blue'], [1, -1, 'blue']].map(([sx, sy, color]) =>
      ({ kind: 'overrideLoader', x: sx * HALF, y: sy * 59, color })),
  ],
  objects: overrideObjects(skills),
  obstacles: [
    ...OVERRIDE_GOALS.map((g) => circle(g.id, g.name, g.x, g.y, 2.7)),
    ...[[-1, 1, 'Red loader, top'], [-1, -1, 'Red loader, bottom'], [1, 1, 'Blue loader, top'], [1, -1, 'Blue loader, bottom']]
      .map(([sx, sy, l], i) => box(`load${i}`, l, sx * (HALF - 2), sy * 59, 4, 4.6)),
  ],
  loadZones: [[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([sx, sy], i) =>
    box(`zone${i}`, 'load zone', sx * (HALF - 5.5), sy * (HALF - 12), 11, 24)),
  // Positive on the opposing side for red, inches from the line.
  autonLine: skills ? null : (x, y) => (x + y) / Math.SQRT2,
  exempt: inMidfield,
  starts: { red: { x: -62.75, y: -37, h: 90 }, blue: { x: 62.75, y: 37, h: 270 } },
});

// --------------------------------------------------------------- Push Back
const block = (color, x, y, z = 0) => ({ kind: 'block', color, x, y, z });
function pushBackObjects(skills) {
  const o = [];
  if (!skills) {
    for (const s of [1, -1]) {
      o.push(block('blue', -48.6, s * 68.6), block('blue', -45.4, s * 68.6), block('red', 45.4, s * 68.6), block('red', 48.6, s * 68.6));
    }
    [39.7, 36.5, 33.2, 30, 26.8, 23.5].forEach((y, i) => o.push(block(i % 2 ? 'red' : 'blue', 0, y)));
    [-23.5, -26.8, -30, -33.2, -36.5, -39.7].forEach((y, i) => o.push(block(i % 2 ? 'red' : 'blue', 0, y)));
    for (const y of [4.8, 1.6, -1.6, -4.8]) o.push(block('blue', -56.2, y), block('red', 56.2, y));
    for (const s of [1, -1]) [-4.9, -1.65, 1.65, 4.9].forEach((x) => o.push(block(x < 0 ? 'red' : 'blue', x, s * 47.2)));
  } else {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = sx * 23.6, cy = sy * 23.6;
      o.push(block('blue', cx - 1.65, cy + 1.65), block('red', cx + 1.65, cy + 1.65), block('red', cx - 1.65, cy - 1.65), block('blue', cx + 1.65, cy - 1.65));
      o.push(block(sx < 0 ? 'blue' : 'red', sx * 1.65, sy * 47.2 + 1.65), block(sx < 0 ? 'red' : 'blue', sx * 1.65, sy * 47.2 - 1.65));
    }
    for (const y of [3.3, 0, -3.3]) for (const k of [68.5, 65.2]) o.push(block('blue', -k, y), block('red', k, y));
  }
  return o;
}
const PUSH_BACK = (skills) => ({
  id: skills ? 'push-back-skills' : 'push-back-match',
  game: 'Push Back', season: '2025–26', variant: skills ? 'Skills' : 'Match',
  limit: skills ? 60 : 15, mode: skills ? 'skills' : 'auton', swap: 'rotate', mirror: 'horizontal',
  tape: [
    ...[-0.85, 0.85].map((x) => line([x, 70], skills ? [x, -70] : [x, 47], 0.8, WHITE)),
    ...(skills ? [] : [-0.85, 0.85].map((x) => line([x, -47], [x, -70], 0.8, WHITE))),
    ...(skills ? [] : [
      line([-24.4, 23.6], [-24.4, -23.6], 0.8, WHITE), line([24.4, 23.6], [24.4, -23.6], 0.8, WHITE),
      line([-24.4, 23.6], [-1.6, 46.2], 0.8, WHITE), line([24.4, 23.6], [1.6, 46.2], 0.8, WHITE),
      line([-24.4, -23.6], [-1.6, -46.2], 0.8, WHITE), line([24.4, -23.6], [1.6, -46.2], 0.8, WHITE),
    ]),
  ],
  elements: [
    { kind: 'longGoal', x: 0, y: 47.2 }, { kind: 'longGoal', x: 0, y: -47.2 },
    { kind: 'centerGoals', x: 0, y: 0 },
    ...[[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([sx, sy]) => ({ kind: 'tubeLoader', x: sx * 67.6, y: sy * 46.8, side: sx })),
    { kind: 'park', x: -HALF, color: 'red' }, { kind: 'park', x: HALF, color: 'blue' },
  ],
  objects: pushBackObjects(skills),
  obstacles: [
    box('lg1', 'Top long goal', 0, 47.2, 47, 4), box('lg2', 'Bottom long goal', 0, -47.2, 47, 4),
    box('cg1', 'Center goals', 0, 0, 22.6, 4, 45), box('cg2', 'Center goals', 0, 0, 22.6, 4, -45),
    ...[[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([sx, sy], i) => circle(`ld${i}`, 'Loader', sx * 67.6, sy * 46.8, 2.6)),
  ],
  autonLine: skills ? null : (x) => x, exempt: (x, y) => Math.abs(x) < 24.4 && Math.abs(y) < 47,
  starts: { red: { x: -61.5, y: 17, h: 90 }, blue: { x: 61.5, y: -17, h: 270 } },
});

// ------------------------------------------------------------- High Stakes
const ring = (color, x, y, under = null) => (under
  ? [{ kind: 'ring', color: under, x, y, z: 0 }, { kind: 'ring', color, x, y, z: 2 }]
  : [{ kind: 'ring', color, x, y, z: 0 }]);
const HS_MATCH_GOALS = [[-T, T], [T, T], [-T, -T], [T, -T], [0, -2 * T]];
const HS_SKILLS_GOALS = [[-47.2, T], [-47.2, -T], [47.2, 0], [58.8, T], [58.8, -T]];
const HIGH_STAKES = (skills) => {
  const goals = skills ? HS_SKILLS_GOALS : HS_MATCH_GOALS;
  const posts = [[0, T], [T, 0], [0, -T], [-T, 0]];
  return {
    id: skills ? 'high-stakes-skills' : 'high-stakes-match',
    game: 'High Stakes', season: '2024–25', variant: skills ? 'Skills' : 'Match',
    limit: skills ? 60 : 15, mode: skills ? 'skills' : 'auton', swap: 'flip', mirror: 'none',
    tape: [
      line([-0.95, 70], [-0.95, -70], 0.9, WHITE), line([0.95, 70], [0.95, -70], 0.9, WHITE),
      line([-58.8, 70], [-58.8, -70], 0.9, WHITE), line([58.8, 70], [58.8, -70], 0.9, WHITE),
      ...[[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([sx, sy]) => line([sx * 58.8, sy * 70], [sx * 70, sy * 58.8], 0.9, WHITE)),
    ],
    elements: [
      ...goals.map(([x, y]) => ({ kind: 'mobileGoal', x, y })),
      { kind: 'ladder', x: 0, y: 0, posts },
      { kind: 'wallStake', x: 0, y: 69, color: LIME }, { kind: 'wallStake', x: 0, y: -69, color: LIME },
      { kind: 'wallStake', x: -69, y: 0, color: RED }, { kind: 'wallStake', x: 69, y: 0, color: BLUE },
    ],
    objects: skills ? [
      ...[58.7, 47.2, -47.2, -58.7].flatMap((y) => ring('red', -47.2, y)),
      ...[47.2, -47.2].flatMap((y) => ring('red', -58.8, y)),
      ...[47.2, T, -T, -47.2].flatMap((y) => [...ring('red', -T, y), ...ring('red', T, y)]),
      ...ring('red', 0, 58.7), ...ring('red', 0, 0), ...ring('red', 0, -58.7),
      ...[58.7, 47.2, -47.2, -58.7].flatMap((y) => ring('blue', 47.2, y, 'red')),
      ...[47.2, -47.2].flatMap((y) => ring('blue', 58.8, y, 'red')),
      ...ring('blue', 66.4, 66.4), ...ring('blue', 66.4, -66.4),
    ] : [
      ...ring('blue', -T, 47.2, 'red'), ...ring('red', T, 47.2, 'blue'),
      ...[50.7, 43.7].flatMap((y) => [...ring('blue', -3.55, y, 'red'), ...ring('red', 3.55, y, 'blue')]),
      ...[3.5, -3.5].flatMap((y) => [...ring('blue', -3.55, y), ...ring('red', 3.55, y)]),
      ...ring('blue', -58.8, 0), ...ring('red', -47.2, 0, 'blue'), ...ring('red', 58.8, 0), ...ring('blue', 47.2, 0, 'red'),
      ...ring('blue', -47.2, -47.2), ...ring('blue', -T, -47.2, 'red'), ...ring('red', 47.2, -47.2), ...ring('red', T, -47.2, 'blue'),
      ...[1, -1].flatMap((s) => [...ring('blue', -66.4, s * 66.4, 'red'), ...ring('red', 66.4, s * 66.4, 'blue')]),
    ],
    obstacles: posts.map(([x, y], i) => circle(`post${i}`, 'Ladder post', x, y, 2.4)),
    autonLine: skills ? null : (x) => x, exempt: () => false,
    starts: { red: { x: -57, y: 24, h: 270 }, blue: { x: 57, y: 24, h: 90 } },
  };
};

// -------------------------------------------------------------- Over Under
const tri = (x, y, rot = 0) => ({ kind: 'triball', x, y, rot });
const OVER_UNDER = (skills) => ({
  id: skills ? 'over-under-skills' : 'over-under-match',
  game: 'Over Under', season: '2023–24', variant: skills ? 'Skills' : 'Match',
  limit: skills ? 60 : 15, mode: skills ? 'skills' : 'auton', swap: 'rotate', mirror: 'none',
  tape: [
    line([-70, 0.75], [70, 0.75], 0.7, WHITE), line([-70, -0.75], [70, -0.75], 0.7, WHITE),
    line([0, 11.8], [70, 11.8], 0.7, WHITE), line([-70, -11.8], [0, -11.8], 0.7, WHITE),
  ],
  elements: [
    { kind: 'net', x: -58.6, y: 0, color: BLUE }, { kind: 'net', x: 58.6, y: 0, color: RED },
    { kind: 'pipe', a: [0, 47.2], b: [0, -47.2], z: 1.2, color: BLACK },
    { kind: 'pipe', a: [-T, 47.2], b: [T, 47.2], z: 1.2, color: BLACK }, { kind: 'pipe', a: [-T, -47.2], b: [T, -47.2], z: 1.2, color: BLACK },
    { kind: 'elevation', x: 0, y: 47.2, dir: 1, color: BLUE }, { kind: 'elevation', x: 0, y: -47.2, dir: -1, color: RED },
    { kind: 'pipe', a: [-69, 48.5], b: [-48.5, 69], z: 1.2, color: RED }, { kind: 'pipe', a: [-69, -48.5], b: [-48.5, -69], z: 1.2, color: RED },
    { kind: 'pipe', a: [69, 48.5], b: [48.5, 69], z: 1.2, color: BLUE }, { kind: 'pipe', a: [69, -48.5], b: [48.5, -69], z: 1.2, color: BLUE },
  ],
  objects: [
    tri(-65, 65, 20), tri(65, 65, 70), tri(-65, -65, 50), tri(65, -65, 10), tri(0, 59, 0), tri(0, -59, 60),
    ...(skills
      ? [tri(-4.3, 43, 0), tri(-4.3, T, 40), tri(-4.3, 0, 10), tri(-T, 0, 60), tri(-4.3, -T, 20), tri(-4.3, -43, 80)]
      : [tri(-4.3, T, 0), tri(-T, 0, 60), tri(-4.3, 0, 30), tri(4.3, 0, 90), tri(T, 0, 30), tri(4.3, -T, 20)]),
  ],
  obstacles: [
    box('netL', 'Blue goal', -58.6, 0, 23.4, 43.6), box('netR', 'Red goal', 58.6, 0, 23.4, 43.6),
    box('bar1', 'Barrier', 0, 0, 2.4, 94, 0, { soft: true }),
    box('bar2', 'Barrier', 0, 47.2, 47, 2.4, 0, { soft: true }), box('bar3', 'Barrier', 0, -47.2, 47, 2.4, 0, { soft: true }),
  ],
  autonLine: skills ? null : (x) => x, exempt: () => false,
  starts: { red: { x: -36, y: -60, h: 0 }, blue: { x: 36, y: 60, h: 180 } },
});

const EMPTY = {
  id: 'empty', game: 'Practice', season: 'Any season', variant: 'Empty field', limit: 60, mode: 'open',
  swap: 'rotate', mirror: 'none', tape: [], elements: [], objects: [], obstacles: [], autonLine: null,
  exempt: () => false, starts: { red: { x: -47, y: -47, h: 0 }, blue: { x: 47, y: 47, h: 180 } },
};
const CUSTOM = { ...EMPTY, id: 'custom', game: 'Custom', variant: 'Your image', custom: true };

export const FIELDS = [
  OVERRIDE(false), OVERRIDE(true), PUSH_BACK(false), PUSH_BACK(true),
  HIGH_STAKES(false), HIGH_STAKES(true), OVER_UNDER(false), OVER_UNDER(true), EMPTY, CUSTOM,
].map((f) => ({
  goals: [], loadZones: [], rules: null, ...f,
  name: f.id === 'empty' ? 'Empty field' : f.id === 'custom' ? 'Your own image' : `${f.game} ${f.variant.toLowerCase()}`,
  objects: f.objects.map((o, i) => ({ id: i, z: 0, ...o })),
}));

export const fieldById = (id) => FIELDS.find((f) => f.id === id) || FIELDS[0];
export const COLORS = { red: RED, blue: BLUE, yellow: YELLOW, orange: ORANGE, lime: LIME, black: BLACK, green: GREEN };

/** Moves a pose to the matching place for the other alliance or the other start side. */
export function transformPoint(p, how) {
  switch (how) {
    case 'rotate': return { x: -p.x, y: -p.y, h: p.h + 180, flips: false };
    case 'flip': return { x: -p.x, y: p.y, h: -p.h, flips: true };
    case 'horizontal': return { x: p.x, y: -p.y, h: 180 - p.h, flips: true };
    case 'diagonal': return { x: p.y, y: p.x, h: 90 - p.h, flips: true };
    default: return { ...p, flips: false };
  }
}
