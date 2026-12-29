// Example routes. Each one is simulated in the test suite, so they always run clean.
import { makeRoutine, makeStep } from './model.js';

const place = (goal, own, yellow) => ({ type: 'place', goal, own, yellow });

export const TEMPLATES = [
  {
    id: 'win-point', title: 'Win point route', blurb: 'Six pin halves on two goals, inside 15 seconds.',
    make: () => makeRoutine('override-match', {
      name: 'Win point route',
      steps: [
        makeStep('move', { x: -55, y: -37, note: 'Clear the wall before turning' }),
        makeStep('face', { x: -47, y: -23.5 }),
        makeStep('move', { x: -52.4, y: -32.6 }),
        makeStep('action', { mech: 'claw-open', wait: 200, result: place('r2', 1, 0), note: 'Preload on the red goal' }),
        makeStep('move', { x: -56.5, y: -39.5, reverse: true }),
        makeStep('action', { mech: 'intake-in' }),
        makeStep('face', { x: -47, y: -47, note: 'Yellow pin in the clear cup' }),
        makeStep('move', { x: -52.5, y: -42.7 }),
        makeStep('face', { x: -47, y: -23.5 }),
        makeStep('move', { x: -50, y: -33.9 }),
        makeStep('action', { mech: 'claw-open', wait: 200, result: place('r2', 0, 2), note: 'Stack the yellow pin' }),
        makeStep('move', { x: -53.2, y: -44.5, reverse: true }),
        makeStep('face', { x: -59.2, y: -28 }),
        makeStep('move', { x: -59.2, y: -28, minSpeed: 60, earlyExit: 4 }),
        makeStep('move', { x: -59.2, y: 0 }),
        makeStep('turn', { h: 270 }),
        makeStep('action', { mech: 'lift-up', wait: 250, result: { type: 'toggle', quadrant: 'left' }, note: 'Turn the left toggle red' }),
        makeStep('turn', { h: 0 }),
        makeStep('move', { x: -59.2, y: 31 }),
        makeStep('face', { x: -51.7, y: 47, note: 'Red pin beside the cup' }),
        makeStep('move', { x: -54.7, y: 40.6 }),
        makeStep('move', { x: -57.2, y: 35, reverse: true }),
        makeStep('face', { x: -47, y: 23.5 }),
        makeStep('move', { x: -54.1, y: 31.6 }),
        makeStep('action', { mech: 'claw-open', wait: 200, result: place('n1l', 2, 0), note: 'Red pins on the neutral goal' }),
      ],
    }),
  },
  {
    id: 'first-route', title: 'First route', blurb: 'Drive out, score the preload, back away. Good for a first test on the field.',
    make: () => makeRoutine('override-match', {
      name: 'First route',
      steps: [
        makeStep('move', { x: -55, y: -37 }),
        makeStep('face', { x: -47, y: -23.5 }),
        makeStep('move', { x: -52.4, y: -32.6 }),
        makeStep('action', { mech: 'claw-open', wait: 250, result: place('r2', 1, 0) }),
        makeStep('move', { x: -56.5, y: -39.5, reverse: true }),
      ],
    }),
  },
  {
    id: 'push-back-start', title: 'Push Back starter', blurb: 'Curve to the center blocks, then line up on a loader.',
    make: () => makeRoutine('push-back-match', {
      name: 'Push Back starter',
      steps: [
        makeStep('action', { mech: 'intake-in' }),
        makeStep('curve', { x: -27, y: 27, c1: { x: -48, y: 17 }, c2: { x: -36, y: 27 }, maxSpeed: 90 }),
        makeStep('move', { x: -47, y: 45.5, reverse: true }),
        makeStep('turn', { h: 270 }),
        makeStep('move', { x: -56, y: 46.5, maxSpeed: 60 }),
      ],
    }),
  },
];
