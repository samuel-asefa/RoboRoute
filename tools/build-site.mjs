// Writes the guide pages, the search tags on every page and the sitemap.
// Run `npm run build` after changing fields, code output or the version, then commit the result.
// Coordinates and code samples come from app/js/core, the same files the app uses.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VERSION, RELEASED } from '../app/js/version.js';
import { fieldById } from '../app/js/core/fields.js';
import { defaultRobot, makeRoutine, makeStep } from '../app/js/core/model.js';
import { simulate } from '../app/js/core/sim.js';
import { generate } from '../app/js/core/codegen.js';
import { POINTS } from '../app/js/core/checks.js';
import { TEMPLATES } from '../app/js/core/templates.js';

export const ORIGIN = 'https://roboroute.vercel.app';
const REPO = 'https://github.com/samuel-asefa/RoboRoute';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => { const n = (Math.round(Math.abs(v) * 10) / 10).toFixed(1).replace(/\.0$/, ''); return v < 0 && n !== '0' ? `−${n}` : n; };
const LOGO = '<svg viewBox="0 0 137 173" aria-hidden="true"><path fill="currentColor" d="M0 0H75A62 62 0 0 1 89.5 122.3L137 173H90L22 104L0 123V55H67L43 79L59 89.7A32 32 0 1 0 75 30H0Z"/></svg>';

// ------------------------------------------------------------ shared parts
const person = { '@type': 'Person', '@id': `${ORIGIN}/#author`, name: 'Samuel Asefa', url: 'https://github.com/samuel-asefa' };
const app = {
  '@type': 'WebApplication', '@id': `${ORIGIN}/#app`, name: 'RoboRoute', url: `${ORIGIN}/app/`, softwareVersion: VERSION, dateModified: RELEASED,
  description: 'Autonomous route planner for the VEX V5 Robotics Competition with a 3D field, drivetrain simulation and code export.',
  applicationCategory: 'EducationalApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript and WebGL', isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, author: { '@id': person['@id'] }, image: `${ORIGIN}/app/img/og/home.jpg`, screenshot: `${ORIGIN}/app/img/og/app.jpg`, sameAs: REPO,
  featureList: ['3D VEX V5 field', 'Drivetrain simulation', 'Collision and time checks', 'Override score and autonomous win point tracker', 'LemLib code export', 'EZ-Template code export', 'JAR-Template code export', 'Odometry log comparison', 'Share links', 'Offline use'],
};
const site = { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, name: 'RoboRoute', url: `${ORIGIN}/`, inLanguage: 'en', publisher: { '@id': person['@id'] } };
const crumbs = (p) => ({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'RoboRoute', item: `${ORIGIN}/` }, { '@type': 'ListItem', position: 2, name: p.crumb, item: ORIGIN + p.path }] });

/** Every tag a search engine or a link preview reads. */
function head(p, up) {
  const url = ORIGIN + p.path, img = `${ORIGIN}/app/img/og/${p.og}.jpg`;
  return `<title>${esc(p.title)}</title>
  <meta name="description" content="${esc(p.description)}">
  <link rel="canonical" href="${url}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="author" content="Samuel Asefa">
  <meta name="theme-color" content="#eef0f2">
  <meta property="og:type" content="${p.type || 'website'}">
  <meta property="og:site_name" content="RoboRoute">
  <meta property="og:title" content="${esc(p.title)}">
  <meta property="og:description" content="${esc(p.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${img}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(p.ogAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="${up}favicon.ico" sizes="48x48">
  <link rel="icon" href="${up}app/img/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${up}app/img/icon-192.png">
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': p.graph }).replace(/</g, '\\u003c')}</script>`;
}

const FOOT = [
  ['RoboRoute', [['Open the planner', 'app/'], ['How to plan an auton', 'guide/'], ['Questions', '#questions'], ['What’s new', `${REPO}/releases`]]],
  ['Code for', [['LemLib', 'lemlib/'], ['EZ-Template', 'ez-template/'], ['JAR-Template', 'jar-template/']]],
  ['Fields', [['Override', 'override/'], ['Push Back', 'push-back/'], ['High Stakes', 'high-stakes/'], ['Over Under', 'over-under/']]],
];
const link = (href, up) => (href.startsWith('http') ? href : (up + href) || './');
const footer = (up) => `<div class="foot-links">${FOOT.map(([t, ls]) => `<nav aria-label="${t}"><h2>${t}</h2><ul>${ls.map(([l, h]) => `<li><a href="${link(h, up)}">${l}</a></li>`).join('')}</ul></nav>`).join('')}</div>
    <p>RoboRoute ${VERSION} by <a href="https://github.com/samuel-asefa">Samuel Asefa</a>. <a href="${REPO}">Source on GitHub</a>. Not affiliated with VEX Robotics or the REC Foundation.</p>`;

function document(p) {
  const up = '../';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  ${head(p, up)}
  <link rel="preload" href="${up}app/fonts/gabarito.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="${up}app/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${up}app/css/home.css">
  <link rel="stylesheet" href="${up}app/css/page.css">${p.script ? `\n  <script type="module" src="${up}app/js/${p.script}"></script>` : ''}
</head>
<body class="doc">
  <a class="skip" href="#main">Skip to the page</a>
  <header class="nav">
    <a class="logo" href="${up}" aria-label="RoboRoute home">${LOGO}RoboRoute</a>
    <nav aria-label="Main">${[['Guide', 'guide/'], ['Override', 'override/'], ['LemLib', 'lemlib/'], ['EZ-Template', 'ez-template/'], ['JAR-Template', 'jar-template/']].map(([l, h]) => `<a href="${up}${h}"${`/${h}` === p.path ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    <a class="btn" href="${up}app/">Open RoboRoute</a>
  </header>
  <main id="main">
    <div class="lead">
      <div>
        <h1>${p.h1}</h1>
        <p>${p.lede}</p>
        <a class="btn big" href="${up}app/${p.open || ''}">${p.cta || 'Open RoboRoute'}</a>
      </div>
      <img src="${up}app/img/lead/${p.og}.webp" width="1200" height="860" alt="${esc(p.leadAlt)}" fetchpriority="high">
    </div>
${p.body}
  </main>
  <footer>
    ${footer(up)}
  </footer>
</body>
</html>
`;
}
const table = (heads, rows, cls = '') => `<div class="scroll"><table${cls ? ` class="${cls}"` : ''}><thead><tr>${heads.map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.i ? ` data-i="${r.i}"` : ''}>${(r.cells || r).map((c, i) => (i === (r.i ? 1 : 0) ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
const paint = (src) => src.split('\n').map((l) => { const cut = l.indexOf('//'), code = cut < 0 ? l : l.slice(0, cut); return esc(code).replace(/\b(void|true|false|int|while)\b/g, '<b>$1</b>') + (cut < 0 ? '' : `<i>${esc(l.slice(cut))}</i>`); }).join('\n');
const pre = (src, label) => `<pre tabindex="0" aria-label="${label}"><code>${paint(src.trim())}</code></pre>`;

// ------------------------------------------------------------- field pages
const SIDE = (x, y) => (Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'Left' : 'Right') : (y < 0 ? 'Bottom' : 'Top'));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const corner = (o) => `${o.y > 0 ? 'top' : 'bottom'} ${o.x < 0 ? 'left' : 'right'}`;
/** The things on a field worth driving to: [name, x, y, note, colour]. */
function places(f) {
  const of = (k) => f.elements.filter((e) => e.kind === k);
  if (f.game === 'Override') return [
    ...f.goals.map((g) => [g.name, g.x, g.y, `${g.h} in tall`, g.color || 'dark']),
    ...of('toggle').map((t) => [`${cap(t.id)} toggle`, t.x, t.y, 'On the wall', 'yellow']),
    ...of('overrideLoader').map((l) => [`${cap(l.color)} loader, ${l.y > 0 ? 'top' : 'bottom'}`, l.x, l.y, 'On the wall', l.color]),
  ];
  if (f.game === 'Push Back') return [
    ...of('longGoal').map((g) => [`${g.y > 0 ? 'Top' : 'Bottom'} long goal`, g.x, g.y, 'Center of the goal', 'orange']),
    ['Center goals', 0, 0, 'Two goals that cross', 'orange'],
    ...of('tubeLoader').map((l) => [`${l.side < 0 ? 'Red' : 'Blue'} loader, ${l.y > 0 ? 'top' : 'bottom'}`, l.x, l.y, '', l.side < 0 ? 'red' : 'blue']),
    ...of('park').map((z) => [`${cap(z.color)} park zone`, z.x, 0, 'Middle of the wall edge', z.color]),
  ];
  if (f.game === 'High Stakes') return [
    ...of('mobileGoal').map((g) => ['Mobile goal', g.x, g.y, 'Starting position', 'yellow']),
    ...of('wallStake').map((w) => [w.x === 0 ? `Neutral wall stake, ${w.y > 0 ? 'top' : 'bottom'}` : `${w.x < 0 ? 'Red' : 'Blue'} alliance stake`, w.x, w.y, 'On the wall', w.x === 0 ? 'dark' : w.x < 0 ? 'red' : 'blue']),
    ...of('ladder')[0].posts.map(([x, y]) => [`Ladder post, ${SIDE(x, y).toLowerCase()}`, x, y, '', 'orange']),
  ];
  return [
    ...of('net').map((n) => [`${n.x < 0 ? 'Blue' : 'Red'} goal`, n.x, n.y, 'Center of the goal', n.x < 0 ? 'blue' : 'red']),
    ['Long barrier', 0, 0, 'Runs from y −47 to 47', 'dark'],
    ...of('elevation').map((e) => [`${e.y > 0 ? 'Blue' : 'Red'} elevation bar`, e.x, e.y, 'Where it meets the short barrier', e.y > 0 ? 'blue' : 'red']),
    ...of('pipe').filter((q) => q.a[0] !== 0 && q.a[1] !== q.b[1]).map((q) => { const o = { x: (q.a[0] + q.b[0]) / 2, y: (q.a[1] + q.b[1]) / 2 }; return [`Corner bar, ${corner(o)}`, o.x, o.y, 'Middle of the bar', o.x < 0 ? 'red' : 'blue']; }),
  ];
}
function objects(f) {
  const at = new Map();
  for (const o of f.objects) {
    if (o.fixed) continue;
    const what = { cup: () => 'cup', pin: () => (o.top === o.bottom ? `${o.top} pin` : `${o.top}/${o.bottom} pin`), block: () => `${o.color} block`, ring: () => `${o.color} ring`, triball: () => 'triball' }[o.kind]();
    const key = `${num(o.x)}|${num(o.y)}`; at.set(key, [...(at.get(key) || []), what]);
  }
  return [...at].map(([k, w]) => [cap(w.join(', ')), ...k.split('|')]);
}
const mapOf = (f, pts) => `<figure class="map" data-map>
          <div class="map-box"><img src="../app/img/maps/vex-${f.id.replace(/-(match|skills)$/, '-field-$1')}.webp" width="1200" height="1200" alt="VEX ${f.game} ${f.variant.toLowerCase()} field from above, with numbered goals and field parts" loading="lazy" decoding="async">
          <svg viewBox="-72 -72 144 144" aria-hidden="true">${pts.map(([, x, y, , c], i) => { const k = (v) => Math.max(-68, Math.min(68, v)); return `<g data-i="${i + 1}" class="${c}" transform="translate(${k(x).toFixed(1)} ${(-k(y)).toFixed(1)})"><circle r="3.5"/><text y="1.4">${i + 1}</text></g>`; }).join('')}</svg></div>
          <figcaption><span>Move over the field to read a position. Click to copy it.</span><output></output></figcaption>
        </figure>`;
function layout(id) {
  const f = fieldById(id), pts = places(f), obj = objects(f), v = f.variant.toLowerCase();
  const same = v === 'skills' && JSON.stringify(pts) === JSON.stringify(places(fieldById(id.replace('skills', 'match'))));
  return `    <section class="spot" id="${v}">
      <div class="spot-map">
        ${mapOf(f, pts)}
      </div>
      <div class="spot-data">
        <h2>${f.variant === 'Match' ? 'Match field' : 'Skills field'} positions</h2>
        ${same ? `<p>The numbered parts are in the same places as on the <a href="#match">match field</a>. Only the starting objects change:</p>
        <div class="tall">${table(['Objects', 'X', 'Y'], obj, 'coords')}</div>` : `${table(['No.', 'Part', 'X', 'Y', 'Note'], pts.map(([n, x, y, note], i) => ({ i: i + 1, cells: [`<span class="dot">${i + 1}</span>`, n, num(x), num(y), note] })), 'coords')}
        <details><summary>Where the ${v} objects start</summary>${table(['Objects', 'X', 'Y'], obj, 'coords')}</details>`}
        <p><a href="../app/#field=${id}">Plan a ${v} route on this field</a></p>
      </div>
    </section>`;
}
const AXES = `    <section class="text">
      <h2>How to read these numbers</h2>
      <p>Positions are in inches from the center of the field. X grows to the right and Y grows away from the audience, with the red alliance on the left. A heading of 0° points along positive Y, and clockwise is positive. LemLib, EZ-Template and JAR-Template odometry can all use this setup.</p>
      <p>The wall-to-wall width is 140.5 inches, so the walls are 70.25 inches from the center. The numbers were read from RoboRoute’s field drawings and rounded to a tenth of an inch. Real fields are never that exact, so measure the parts your route touches when you get to an event.</p>
    </section>`;
const more = (skip) => `    <section class="text next">
      <h2>${skip ? 'Other fields' : 'Field positions'}</h2>
      <ul class="cards">${[['override', 'Override', '2026–27'], ['push-back', 'Push Back', '2025–26'], ['high-stakes', 'High Stakes', '2024–25'], ['over-under', 'Over Under', '2023–24']].filter(([k]) => k !== skip).map(([k, n, y]) => `<li><a href="../${k}/"><img src="../app/img/fields/${k}-matches.jpg" width="420" height="420" alt="" loading="lazy"><b>${n}</b><span>${y}</span></a></li>`).join('')}</ul>
    </section>`;

const bot = defaultRobot();
const win = (() => { const r = TEMPLATES[0].make(), f = fieldById(r.fieldId), s = simulate(r, bot, f); return { total: s.total.toFixed(1), steps: r.steps.length }; })();

const FIELD_PAGES = [
  {
    path: '/override/', crumb: 'Override', og: 'override', leadAlt: '3D model of the Override match field', ogAlt: 'VEX Override field seen from above',
    title: 'VEX Override Field Coordinates & Auton Planner', script: 'map.js', open: '#field=override-match', cta: 'Plan an Override auton',
    description: 'Goal, toggle and loader coordinates for VEX V5 Override 2026–27, the autonomous win point rules, scoring, and a free 3D planner that exports your auton code.',
    h1: 'VEX Override field coordinates', lede: 'Every goal, toggle and loader on the <span class="nb">2026–27</span> field in inches, with the scoring rules that matter for autonomous. Copy a position, or plan the whole route in 3D.',
    body: `${layout('override-match')}
    <section class="text">
      <h2>How to get the autonomous win point</h2>
      <p>Rule SC8 in game manual v2.2 asks an alliance to finish three tasks in the 15 second autonomous period, with no violations:</p>
      <ol>
        <li>Score at least six pin halves for your alliance.</li>
        <li>Have at least two goals with at least two of those halves each.</li>
        <li>End with neither robot touching the field wall.</li>
      </ol>
      <p>Pin halves and goals on the other side of the autonomous line do not count. Events that qualify directly for the VEX Robotics World Championship ask for more: <strong>seven halves and three goals</strong>. RoboRoute tracks the standard version for one robot.</p>
      <p>The example route in the app finishes all three tasks with one robot in ${win.total} simulated seconds. Open it, change the robot to match yours, and see if it still fits in 15.</p>
    </section>
    <section class="text">
      <h2>What everything is worth</h2>
      ${table(['Scored at the end', 'Points'], [['Each pin half in your alliance color', POINTS.half], ['Each yellow pin half you own', POINTS.yellow], ['Each robot that ends in the midfield', POINTS.midfield], ['Autonomous bonus', POINTS.bonus]])}
      <p>A yellow half belongs to the alliance whose color is on the toggle in that quadrant. A toggle showing yellow means nobody owns it, so stacking yellow pins without turning the toggle scores nothing. Once your color shows, every yellow half in that quadrant counts for you at the same time.</p>
      <p>For the midfield goal, yellow halves go to the alliance with more robots in the midfield when the match ends. That is not counted for the autonomous bonus. If autonomous ends in a tie, each alliance gets six points.</p>
    </section>
    <section class="text">
      <h2>Where a robot can start</h2>
      <p>Rule SG1 says the robot must fit in an 18 inch cube, touch the tiles and the field wall on its own side of the autonomous line, and stay clear of goals, loaders, load zones, toggles and every scoring object except its preload. Two partners cannot share a quadrant. RoboRoute checks each of these except the shared quadrant.</p>
      <p>If your robot starts with its back to the wall, drive forward a few inches before the first turn. The corners swing wider than the sides, and one that catches the wall throws off every step after it.</p>
    </section>
${layout('override-skills')}
    <section class="text">
      <h2>What changes in Robot Skills</h2>
      <p>A skills run lasts 60 seconds. The robot starts in the quadrant next to the red alliance station with one red/yellow pin, and all goals start empty. You score pin halves of both colors: red in the red quadrants, blue in the blue quadrants, and either in the midfield.</p>
      <p>Always check the <a href="https://manuals.vex.com/v5/override/">current game manual</a> before an event. This page follows version 2.2.</p>
    </section>
${AXES}
${more('override')}`,
  },
  {
    path: '/push-back/', crumb: 'Push Back', og: 'push-back', leadAlt: '3D model of the Push Back match field', ogAlt: 'VEX Push Back field seen from above',
    title: 'VEX Push Back Field Coordinates & Auton Planner', script: 'map.js', open: '#field=push-back-match', cta: 'Plan a Push Back route',
    description: 'Long goal, center goal, loader and block coordinates for VEX V5 Push Back 2025–26, for match and skills fields, with a free 3D route planner and code export.',
    h1: 'VEX Push Back field coordinates', lede: 'Goals, loaders, park zones and every starting block on the <span class="nb">2025–26</span> field, in inches. Useful for practice, for old code, and for learning odometry on a field you may still have.',
    body: `${layout('push-back-match')}
    <section class="text">
      <h2>Lining up with a loader or a long goal</h2>
      <p>The loaders and the long goals sit on almost the same line, at y 46.8 and y 47.2. A robot that stops at y 47 facing the wall can empty the loader, then back straight up into the long goal without turning. The goal is 47 inches long, so its ends are at about x −23.5 and x 23.5.</p>
      <p>The center goals cross at the middle of the field at 45°. Approach them along a diagonal, so the robot is square to the goal when it arrives.</p>
      <p>RoboRoute has a short Push Back example that curves to the center blocks and lines up on a loader. It checks time, walls and goals on this field, but does not count points.</p>
    </section>
${layout('push-back-skills')}
${AXES}
${more('push-back')}`,
  },
  {
    path: '/high-stakes/', crumb: 'High Stakes', og: 'high-stakes', leadAlt: '3D model of the High Stakes match field', ogAlt: 'VEX High Stakes field seen from above',
    title: 'VEX High Stakes Field Coordinates & Auton Planner', script: 'map.js', open: '#field=high-stakes-match', cta: 'Plan a High Stakes route',
    description: 'Mobile goal, wall stake, ladder and ring coordinates for VEX V5 High Stakes 2024–25, for match and skills fields, with a free 3D route planner and code export.',
    h1: 'VEX High Stakes field coordinates', lede: 'Mobile goals, stakes, ladder posts and rings on the <span class="nb">2024–25</span> field, in inches, for the match and skills layouts.',
    body: `${layout('high-stakes-match')}
    <section class="text">
      <h2>Driving around the ladder</h2>
      <p>The four ladder posts stand one tile from the center, at (0, 23.5), (23.5, 0), (0, −23.5) and (−23.5, 0). RoboRoute treats each post as something your robot can hit, so a route that passes too close is marked in red before you find out on the field.</p>
      <p>Most robots pick up a mobile goal with the back. Set the drive to go backwards, stop a few inches early, and close the clamp while the robot is still moving slowly. In RoboRoute that is one drive step with a mechanism that runs after a set distance.</p>
      <p>RoboRoute checks time, walls and collisions on this field, but does not count points.</p>
    </section>
${layout('high-stakes-skills')}
${AXES}
${more('high-stakes')}`,
  },
  {
    path: '/over-under/', crumb: 'Over Under', og: 'over-under', leadAlt: '3D model of the Over Under match field', ogAlt: 'VEX Over Under field seen from above',
    title: 'VEX Over Under Field Coordinates & Auton Planner', script: 'map.js', open: '#field=over-under-match', cta: 'Plan an Over Under route',
    description: 'Goal, barrier, elevation bar and triball coordinates for VEX V5 Over Under 2023–24, for match and skills fields, with a free 3D route planner and code export.',
    h1: 'VEX Over Under field coordinates', lede: 'Goals, barriers, elevation bars and triballs on the <span class="nb">2023–24</span> field, in inches, for the match and skills layouts.',
    body: `${layout('over-under-match')}
    <section class="text">
      <h2>Crossing the barrier</h2>
      <p>The long barrier runs down the middle at x 0, from y −47 to y 47, with a shorter one across each end. Some robots can drive over it and some cannot. RoboRoute warns you when a route crosses it, but does not stop the robot or slow it down, so add a pause if your robot needs one.</p>
      <p>To go around, use the gap between the barrier and the wall. From y 47 to the wall at 70 there are about 23 inches, and the elevation bar takes part of that.</p>
      <p>RoboRoute checks time, walls and goals on this field, but does not count points.</p>
    </section>
${layout('over-under-skills')}
${AXES}
${more('over-under')}`,
  },
];

// ----------------------------------------------------------- library pages
const demo = makeRoutine('override-match', {
  name: 'Left side',
  steps: [
    makeStep('move', { id: 'a', x: -55, y: -37, note: 'Clear the wall' }),
    makeStep('face', { id: 'b', x: -47, y: -23.5 }),
    makeStep('move', { id: 'c', x: -52.4, y: -32.6, maxSpeed: 90 }),
    makeStep('action', { id: 'd', mech: 'claw-open', wait: 200 }),
    makeStep('move', { id: 'e', x: -56.5, y: -39.5, reverse: true }),
    makeStep('curve', { id: 'f', x: -59, y: 4, c1: { x: -59, y: -28 }, c2: { x: -59, y: -10 }, markers: [{ id: 'm', at: 12, mech: 'intake-in' }] }),
    makeStep('turn', { id: 'g', h: 0 }),
    makeStep('pose', { id: 'h', x: -58, y: 30, h: 10 }),
  ],
});
const sample = (target) => { const f = fieldById(demo.fieldId); return generate(target, demo, bot, f, simulate(demo, bot, f)); };
const c = (s) => `<code>${esc(s)}</code>`;
const LIBS = [['lemlib', 'LemLib', 'PROS'], ['ez-template', 'EZ-Template', 'PROS'], ['jar-template', 'JAR-Template', 'VEXcode']];
const others = (skip) => `    <section class="text">
      <h2>Using something else?</h2>
      <p>RoboRoute writes the same route for ${LIBS.filter(([k]) => k !== skip).map(([k, n, w]) => `<a href="../${k}/">${n}</a> on ${w}`).join(' and ')}. Switching takes one click, so a team can try two libraries without planning again. New to this? Start with <a href="../guide/">how to plan an auton</a>, or look up positions on the <a href="../override/">Override field</a>.</p>
    </section>`;
const gains = `<p>In the Robot tab, enter your motors, cartridge, gear teeth, wheel size, track width and weight, then your PID gains. The simulation is only as good as these numbers.</p>`;

const LIB_PAGES = [
  {
    path: '/lemlib/', crumb: 'LemLib', og: 'lemlib', leadAlt: 'A robot curving around the Override field along its planned route', ogAlt: 'LemLib code written by RoboRoute',
    title: 'LemLib Path Planner and Auton Generator | RoboRoute', cta: 'Plan a LemLib auton',
    description: 'Plan a VEX auton on a 3D field and copy LemLib code: moveToPoint, moveToPose, turnToHeading, swings, pure pursuit path files and callbacks. Free, no install.',
    h1: 'LemLib path planner', lede: 'Draw your autonomous on a 3D field, watch it run with LemLib’s own motion math, and copy the finished function into PROS.',
    body: `    <section class="text">
      <h2>The code you get</h2>
      <p>This is real output for a short Override route: two drives, a turn, a claw, a curve that starts the intake after 12 inches, and a drive to a pose.</p>
      ${pre(sample('lemlib'), 'Example LemLib autonomous code')}
      <p>The number after each target is the timeout in milliseconds. RoboRoute sets it from the simulated time plus a margin, and you can type your own.</p>
    </section>
    <section class="text">
      <h2>Which step makes which LemLib call</h2>
      ${table(['In RoboRoute', 'In your code'], [
        ['Drive', c('chassis.moveToPoint(x, y, timeout)')], ['Pose', c('chassis.moveToPose(x, y, heading, timeout)')], ['Curve', `${c('chassis.follow(path_txt, lookahead, timeout)')} and a path file`],
        ['Turn', c('chassis.turnToHeading(heading, timeout)')], ['Face a point', c('chassis.turnToPoint(x, y, timeout)')], ['Swing', c('chassis.swingToHeading(heading, DriveSide::LEFT, timeout)')],
        ['Drive backwards', c('{.forwards = false}')], ['Speed limit', c('{.maxSpeed = 90}')], ['Roll into the next step', c('{.minSpeed = 60, .earlyExitRange = 4}')], ['Mechanism while moving', c('chassis.waitUntil(inches)')],
      ])}
    </section>
    <section class="text">
      <h2>Add it to your PROS project</h2>
      <ol>
        <li>Set up LemLib and tune your chassis first. The object must be named ${c('chassis')}.</li>
        <li>Copy the function into your source file and call it from ${c('autonomous()')}.</li>
        <li>If the route has curves, download each path file and put it in the ${c('static/')} folder. The ${c('ASSET')} line at the top must match its name.</li>
        <li>Replace the mechanism lines with your own. You can also write them once in the Robot tab and RoboRoute will use them every time.</li>
      </ol>
    </section>
    <section class="text">
      <h2>Match the simulation to your chassis</h2>
      ${gains}
      ${table(['LemLib setting', 'In the Robot tab'], [['Track width', 'Track width'], ['Wheel diameter', 'Wheels'], ['RPM', 'Cartridge, motor gear and wheel gear'], ['kP, kI, kD', 'kP, kI, kD under Driving and Turning'], ['Anti windup', 'Windup'], ['Small error and timeout', 'Small error, for'], ['Large error and timeout', 'Large error, for'], ['Maximum acceleration', 'Slew']])}
    </section>
    <section class="text">
      <h2>If the robot does not follow the plan</h2>
      <ul>
        <li><strong>It drives the wrong way from the start.</strong> Check that ${c('setPose')} matches where the robot really sits, and that 0° points away from the audience.</li>
        <li><strong>The claw or intake runs too early.</strong> LemLib motions run in the background, so your code moves on while the robot is still driving. RoboRoute adds ${c('waitUntilDone()')} before a mechanism or a delay, so keep those lines when you edit.</li>
        <li><strong>It drifts a little more on every step.</strong> That is odometry, not the route. Print the position during a run and <a href="../guide/#log">load the log over the plan</a> to see where it starts.</li>
      </ul>
      <p>For everything else, the <a href="https://lemlib.readthedocs.io/">LemLib documentation</a> is the place to look.</p>
    </section>
${others('lemlib')}`,
  },
  {
    path: '/ez-template/', crumb: 'EZ-Template', og: 'ez-template', leadAlt: 'A robot backing away from a goal on the Override field', ogAlt: 'EZ-Template code written by RoboRoute',
    title: 'EZ-Template Auton Planner with Odometry | RoboRoute', cta: 'Plan an EZ-Template auton',
    description: 'Plan a VEX auton on a 3D field and copy EZ-Template code: pid_odom_set, pid_turn_set, pid_swing_set and pid_wait_until with real coordinates. Free, no install.',
    h1: 'EZ-Template auton planner', lede: 'Place your robot, click where it should go, and copy EZ-Template odometry code with the coordinates already filled in.',
    body: `    <section class="text">
      <h2>The code you get</h2>
      <p>This is real output for a short Override route. The curve becomes a list of points, and the intake starts at the position where the simulated robot has driven 12 inches.</p>
      ${pre(sample('ez'), 'Example EZ-Template autonomous code')}
    </section>
    <section class="text">
      <h2>Which step makes which EZ-Template call</h2>
      ${table(['In RoboRoute', 'In your code'], [
        ['Drive and Pose', c('chassis.pid_odom_set({{x, y}, fwd, speed})')], ['Curve', `${c('chassis.pid_odom_set({...})')} with a list of points`], ['Turn', c('chassis.pid_turn_set(heading, speed)')], ['Face a point', c('chassis.pid_turn_set({x, y}, fwd, speed)')],
        ['Swing', c('chassis.pid_swing_set(ez::LEFT_SWING, heading, speed)')], ['Roll into the next step', c('chassis.pid_wait_quick_chain()')], ['Mechanism while moving', c('chassis.pid_wait_until({x, y})')],
      ])}
      <p>EZ-Template names a swing after the side that drives. LemLib names it after the side that stays still. RoboRoute handles the difference, so a swing looks the same on the field in both.</p>
    </section>
    <section class="text">
      <h2>Before you run it</h2>
      <ol>
        <li>Turn on odometry in EZ-Template and check it by pushing the robot by hand. These motions use field positions, so they need it.</li>
        <li>Copy the function next to your other autons and add it to the auton selector.</li>
        <li>Keep the ${c('odom_xyt_set')} line first. It tells the robot where it starts.</li>
        <li>Swap in your own mechanism code, or save it once in the Robot tab.</li>
      </ol>
      ${gains}
      <p>RoboRoute simulates with LemLib’s motion algorithms, because their source is easy to check. EZ-Template settles a little differently, so expect small time differences and leave a second to spare.</p>
      <p>The <a href="https://ez-robotics.github.io/EZ-Template/">EZ-Template documentation</a> covers setup and tuning.</p>
    </section>
${others('ez-template')}`,
  },
  {
    path: '/jar-template/', crumb: 'JAR-Template', og: 'jar-template', leadAlt: 'A robot beside the field wall with its route ahead', ogAlt: 'JAR-Template code written by RoboRoute',
    title: 'JAR-Template Auton Planner for VEXcode | RoboRoute', cta: 'Plan a JAR-Template auton',
    description: 'Plan a VEX auton on a 3D field and copy JAR-Template code for VEXcode: drive_to_point, drive_to_pose, turn_to_angle and swings with real coordinates. Free.',
    h1: 'JAR-Template auton planner', lede: 'A way to plan odometry autons in VEXcode. Draw the route on a 3D field and copy JAR-Template functions with real field coordinates.',
    body: `    <section class="text">
      <h2>The code you get</h2>
      <p>This is real output for a short Override route, ready for a VEXcode project that uses JAR-Template.</p>
      ${pre(sample('jar'), 'Example JAR-Template autonomous code')}
    </section>
    <section class="text">
      <h2>Which step makes which JAR-Template call</h2>
      ${table(['In RoboRoute', 'In your code'], [
        ['Drive', c('chassis.drive_to_point(x, y)')], ['Pose', c('chassis.drive_to_pose(x, y, angle)')], ['Curve', `Several ${c('drive_to_point')} calls along the line`], ['Turn', c('chassis.turn_to_angle(angle)')],
        ['Face a point', c('chassis.turn_to_point(x, y)')], ['Swing', c('chassis.left_swing_to_angle(angle)')], ['Wait', c('wait(250, msec)')],
      ])}
    </section>
    <section class="text">
      <h2>Two things that work differently</h2>
      <p><strong>Motions finish before the next line runs.</strong> JAR-Template has no way to start a mechanism halfway through a drive. RoboRoute puts that code just before the motion and leaves a comment, so you can decide if that is early enough.</p>
      <p><strong>There is no path follower.</strong> A curve becomes a row of short drives. The robot may slow down at each one. If that costs too much time, use one drive to a pose instead.</p>
      ${gains}
      <p>RoboRoute simulates with LemLib’s motion algorithms, so the times are an estimate for JAR-Template. Leave a second to spare. See the <a href="https://jacksonarearobotics.github.io/JAR-Template/">JAR-Template documentation</a> for odometry setup.</p>
    </section>
${others('jar-template')}`,
  },
];

const LOG = `while (true) {
  lemlib::Pose p = chassis.getPose();
  printf("%d,%.2f,%.2f,%.2f\\n", pros::millis(), p.x, p.y, p.theta);
  pros::delay(20);
}`;
const GUIDE = {
  path: '/guide/', crumb: 'How to plan an auton', og: 'guide', leadAlt: 'A robot at the start of a planned route on the Override field', ogAlt: 'A route drawn on a 3D VEX field',
  title: 'How to Plan a VEX Autonomous, Step by Step', cta: 'Open the planner',
  description: 'Plan a VEX V5 autonomous that works at an event: choose the goal, set your robot, draw the route, check time and collisions, export the code and tune with a log.',
  h1: 'How to plan a VEX autonomous', lede: 'A route that works on Saturday morning is short, leaves time to spare, and has been tested one step at a time. Here is one way to get there.',
  body: `    <section class="text">
      <h2>1. Decide what the auton is for</h2>
      <p>Pick one job before you draw anything. For a qualification match that is usually the autonomous win point, because it counts even if you lose the match. For elimination matches it is the most points you can score without help. For skills it is one minute of steady scoring.</p>
      <p>Write the job down as a list of tasks. For Override, the <a href="../override/">win point rules and field positions</a> are on one page. Talk to your alliance partner too: two safe autons that share the work beat one that tries to do everything.</p>
    </section>
    <section class="text">
      <h2>2. Tell the planner about your robot</h2>
      <p>Open the Robot tab and enter the size, weight, motors, gears, wheels and track width. Measure track width from the center of the left wheels to the center of the right wheels. Then copy your PID gains from your code.</p>
      <p>This takes five minutes and decides if the time you see means anything. A robot that is one inch longer than you typed will hit things the plan says it misses.</p>
    </section>
    <section class="text">
      <h2>3. Choose a start you can repeat</h2>
      <p>Your code is only as good as the way the robot is placed. Put a flat side against the wall, and line the other side up with a tile seam or a field part. If you need a ruler to place it, someone will place it wrong in a hurry.</p>
    </section>
    <section class="text">
      <h2>4. Draw the route</h2>
      <p>Click the field to add a drive, and drag as you click if the robot must arrive at a certain heading. Some habits save a lot of tuning later:</p>
      <ul>
        <li><strong>Face the target, then drive.</strong> A turn and a straight drive is easier to tune than a curve.</li>
        <li><strong>Drive clear of the wall before you turn.</strong> The corners of a robot swing wider than its sides.</li>
        <li><strong>Back away along the line you came in on.</strong> You already know that space is empty.</li>
        <li><strong>Use curves and rolling steps last.</strong> Get it working, then make it fast.</li>
      </ul>
    </section>
    <section class="text">
      <h2>5. Fix what the checks find</h2>
      <p>Play the route and open the Checks tab. Red means the robot would hit something, start in an illegal place, or run out of time. For a 15 second auton, aim to finish by about 13. Real fields, low batteries and other robots will use the rest.</p>
      <p>If you know what your partner is doing, load their route as well. RoboRoute plays both and tells you the moment the robots would touch.</p>
    </section>
    <section class="text">
      <h2>6. Test one step at a time</h2>
      <p>Copy the code for <a href="../lemlib/">LemLib</a>, <a href="../ez-template/">EZ-Template</a> or <a href="../jar-template/">JAR-Template</a>. Run only the first two steps, then add more. If step three is wrong, everything after it will be wrong too, and you will tune the wrong thing.</p>
      <p>Keep a hand on the controller, and make sure someone can turn the robot off.</p>
    </section>
    <section class="text" id="log">
      <h2>7. Compare the real run with the plan</h2>
      <p>Print the robot’s position while it drives. With LemLib, run this in its own task:</p>
      ${pre(LOG, 'LemLib code that prints the robot position')}
      <p>Save the output and choose “Load a run log” in RoboRoute. The orange line is where the robot thinks it went. If it leaves the plan at one step, tune that motion. If it leaves slowly all the way, check your tracking wheels and the track width.</p>
      <p>Logs from other libraries work too. Use columns for time, x, y and heading, and name them in the first line.</p>
    </section>
    <section class="text">
      <h2>8. Leave yourself a way out</h2>
      <p>Save the version that works before you try to make it faster. Keep a simple auton that only scores the preload, for the match where something is broken. Print the notebook page so the drive team knows what the robot will do.</p>
      <p>Then run it ten times. If it works nine times, you have an auton. If it works five times, make it slower.</p>
    </section>
${more('')}`,
};

// -------------------------------------------------------- front page and app
const HOME = {
  path: '/', title: 'RoboRoute: VEX Auton Planner with 3D Simulation', og: 'home', ogAlt: 'A robot driving its route on a 3D VEX Override field',
  description: 'Free VEX V5 autonomous planner. Draw a route on a 3D field, simulate your robot, check time and collisions, and export LemLib, EZ-Template or JAR-Template code.',
};
const APP = {
  path: '/app/', title: 'VEX Autonomous Route Planner App | RoboRoute', og: 'app', ogAlt: 'The RoboRoute planner with a route on the Override field', graph: [site, app, person],
  description: 'Plan a VEX V5 autonomous or skills route on a 3D field, watch your robot drive it, count points, fix collisions and copy the code. Runs in your browser, free.',
};
const swap = (s, name, inner) => { const re = new RegExp(`(<!-- ${name} -->)[\\s\\S]*?(<!-- /${name} -->)`); if (!re.test(s)) throw new Error(`Missing ${name} marker`); return s.replace(re, (_, a, b) => `${a}\n  ${inner}\n  ${b}`); };
const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

export const PAGES = [HOME, APP, GUIDE, ...LIB_PAGES, ...FIELD_PAGES];

/** Every generated file as [path, text]. */
export function build() {
  const read = (f) => readFileSync(ROOT + f, 'utf8'), out = [];
  let home = read('index.html');
  // Questions in the search data are read from the page, so the two always match.
  const faq = [...home.matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(([, q, a]) => ({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } }));
  HOME.graph = [site, app, person, { '@type': 'FAQPage', '@id': `${ORIGIN}/#questions`, mainEntity: faq }];
  home = swap(swap(home, 'seo', head(HOME, '')), 'foot', footer(''));
  out.push(['index.html', home], ['app/index.html', swap(read('app/index.html'), 'seo', head(APP, '../'))]);
  for (const p of [GUIDE, ...LIB_PAGES, ...FIELD_PAGES]) {
    p.type = 'article';
    p.graph = [{ '@type': 'TechArticle', headline: plain(p.h1), description: p.description, url: ORIGIN + p.path, mainEntityOfPage: ORIGIN + p.path, image: `${ORIGIN}/app/img/og/${p.og}.jpg`, datePublished: '2026-12-29', dateModified: RELEASED, inLanguage: 'en', author: { '@id': person['@id'] }, publisher: { '@id': person['@id'] }, isPartOf: { '@id': site['@id'] }, about: { '@id': app['@id'] } }, crumbs(p), person, site, app];
    out.push([`${p.path.slice(1)}index.html`, document(p)]);
  }
  out.push(['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.map((p) => `  <url><loc>${ORIGIN}${p.path}</loc><lastmod>${RELEASED}</lastmod></url>`).join('\n')}\n</urlset>\n`]);
  out.push(['robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`]);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [f, text] of build()) { mkdirSync(ROOT + f.replace(/[^/]*$/, ''), { recursive: true }); writeFileSync(ROOT + f, text); console.log(f.padEnd(28), `${(text.length / 1024).toFixed(1)} KB`); }
}
