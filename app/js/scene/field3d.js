// Builds the field: foam tiles, tape, perimeter, goals and loose objects.
import * as T from '../../vendor/three.min.js';
import { HALF, clamp, DEG } from '../core/geometry.js';
import { COLORS } from '../core/fields.js';
import { toWorld } from './stage.js';
import { plastic, faceted, metal, clear, mesh, boxGeo, cyl, tint, painted, bar, canvas } from './materials.js';

const SIZE = HALF * 2, UP = new T.Vector3(0, 1, 0);
// Spins an eight-sided goal tube about its own length, so a flat side faces up. With the 'ZYX' order the spin comes before the tube is laid down.
const FLAT = 22.5 * DEG;

// ------------------------------------------------------------------ floor
export function floorCanvas(field, image, px = 2816) {
  const c = canvas(px, px), g = c.getContext('2d'), k = px / SIZE;
  const X = (x) => (x + HALF) * k, Y = (y) => (HALF - y) * k;
  if (image) { g.fillStyle = '#4b4f53'; g.fillRect(0, 0, px, px); g.drawImage(image, 0, 0, px, px); return c; }
  const tile = px / 6;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) {
    const v = ((r + q) % 2 ? 80 : 86) + rnd() * 3;
    g.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
    g.fillRect(q * tile, r * tile, tile + 1, tile + 1);
  }
  // Foam grain.
  for (let i = 0; i < 26000; i++) {
    const s = 1 + rnd() * 2.2;
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)';
    g.fillRect(rnd() * px, rnd() * px, s, s);
  }
  // Interlocking edges.
  const tooth = tile / 12, dep = tooth * 0.52;
  const seam = (vert, at) => {
    g.beginPath();
    for (let i = 0; i < 72; i++) {
      const s = i * tooth, e = s + tooth, d = i % 2 ? dep : -dep, w = tooth * 0.14;
      const pts = [[s + w, at + d], [e - w, at + d], [e + w, at - d]];
      for (const [a, b] of (i ? pts.slice(0, 2) : [[0, at + d], ...pts.slice(0, 2)])) (vert ? g.lineTo(b, a) : g.lineTo(a, b));
    }
    g.stroke();
  };
  g.lineJoin = 'round';
  for (const [w, col, off] of [[3.4, 'rgba(0,0,0,.2)', 0], [1.2, 'rgba(255,255,255,.07)', 2.2]]) {
    g.lineWidth = w; g.strokeStyle = col;
    for (let i = 1; i < 6; i++) { seam(true, i * tile + off); seam(false, i * tile + off); }
  }
  for (const t of field.tape) {
    g.strokeStyle = t.color; g.lineWidth = Math.max(t.w * k, 2); g.lineCap = 'butt';
    g.beginPath(); g.moveTo(X(t.a[0]), Y(t.a[1])); g.lineTo(X(t.b[0]), Y(t.b[1])); g.stroke();
  }
  // Contact shading under fixed pieces and along the walls.
  const blob = (x, y, r, a) => {
    const q = g.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r * k);
    q.addColorStop(0, `rgba(0,0,0,${a})`); q.addColorStop(0.55, `rgba(0,0,0,${a * 0.6})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(X(x) - r * k, Y(y) - r * k, 2 * r * k, 2 * r * k);
  };
  for (const e of field.elements) if (['goal', 'mobileGoal', 'tubeLoader'].includes(e.kind)) blob(e.x, e.y, 6, 0.5);
  const edge = 9 * k;
  for (const [x0, y0, x1, y1] of [[0, 0, edge, 0], [px, 0, px - edge, 0], [0, 0, 0, edge], [0, px, 0, px - edge]]) {
    const q = g.createLinearGradient(x0, y0, x1, y1);
    q.addColorStop(0, 'rgba(0,0,0,.26)'); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(0, 0, px, px);
  }
  return c;
}

function perimeter() {
  const g = new T.Group(), H = 11.5, th = 1.27, L = SIZE + th * 2;
  const alu = metal('#d3d6d9', 0.32), dark = plastic('#24272a', 0.5), pane = clear('#dfe9ee', 0.1);
  for (let s = 0; s < 4; s++) {
    const w = new T.Group();
    w.add(mesh(boxGeo(L, 1.6, th), alu, 0, 0.8, 0), mesh(boxGeo(L, 1, th), alu, 0, H - 0.5, 0));
    const p = mesh(boxGeo(L, H - 2.6, 0.12), pane, 0, H / 2 + 0.3, 0, { cast: false, receive: false });
    p.renderOrder = 6; w.add(p);
    for (let i = 1; i < 6; i++) w.add(mesh(boxGeo(1, H - 2, th * 0.8), alu, -HALF + i * SIZE / 6, H / 2, 0));
    const a = s * Math.PI / 2;
    w.position.set(Math.sin(a) * (HALF + th / 2), 0, Math.cos(a) * (HALF + th / 2));
    w.rotation.y = a;
    g.add(w);
    const c = mesh(boxGeo(2.6, H + 0.5, 2.6, 0.25), dark, (s % 3 ? 1 : -1) * (HALF + 0.75), H / 2, (s < 2 ? 1 : -1) * (HALF + 0.75));
    g.add(c);
  }
  return g;
}

// ---------------------------------------------------------- fixed elements
function loft(rings) { // rings: [{ y, half, cut }] chamfered squares, bottom to top
  const pts = [], idx = [];
  const ring = ({ y, half: h, cut: c }) => [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]].map(([x, z]) => [x, y, z]);
  const all = rings.map(ring);
  for (let i = 0; i < all.length - 1; i++) for (let k = 0; k < 8; k++) {
    const a = all[i][k], b = all[i][(k + 1) % 8], c = all[i + 1][(k + 1) % 8], d = all[i + 1][k];
    pts.push(...a, ...d, ...b, ...b, ...d, ...c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}

const BUILD = {
  goal(e) {
    const g = new T.Group(), mat = plastic(e.color ? COLORS[e.color] : '#1c1f22', 0.5), h = e.h;
    g.add(mesh(loft([{ y: 0, half: 2.8, cut: 0.95 }, { y: 0.35, half: 2.8, cut: 0.95 }, { y: Math.min(2.2, h * 0.55), half: 1.95, cut: 0.62 }, { y: h - 0.7, half: 1.72, cut: 0.6 }, { y: h - 0.7, half: 1.2, cut: 0.4 }]), mat));
    g.add(mesh(cyl(1.42, 1.5, 0.9, 32, true), mat, 0, h - 0.45, 0));
    const lip = mesh(new T.RingGeometry(1.02, 1.42, 40), mat, 0, h, 0); lip.rotation.x = -Math.PI / 2; g.add(lip);
    const well = mesh(new T.CylinderGeometry(1.02, 0.86, 3, 32, 1, true), new T.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.9, side: T.BackSide }), 0, h - 1.5, 0, { cast: false });
    g.add(well);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.add(mesh(cyl(0.16, 0.16, 0.14, 10), metal('#8d9298', 0.4), Math.sin(a) * 2.35, Math.min(2.2, h * 0.55) * 0.58, Math.cos(a) * 2.35, { cast: false })); }
    return g;
  },
  toggle(e) {
    // Three-sided bar: yellow shows at rest, alliance colors after a turn.
    const g = new T.Group(), prism = new T.Group(), R = 1.35, L = 24;
    const faces = [COLORS.yellow, COLORS.red, COLORS.blue];
    faces.forEach((c, i) => {
      const a = i * 120 * DEG, d = R * 0.5;
      const f = mesh(boxGeo(L, 0.16, R * 1.72), plastic(c, 0.42), 0, Math.cos(a) * d, Math.sin(a) * d);
      f.rotation.x = a; prism.add(f);
    });
    prism.position.set(0, 12.5, -0.3);
    g.add(prism);
    for (const s of [-1, 1]) g.add(mesh(boxGeo(0.7, 3, 2.6, 0.2), plastic('#1b1e21'), s * (L / 2 + 0.5), 12.2, -0.3));
    g.userData.prism = prism;
    g.rotation.y = e.rot * DEG;
    return g;
  },
  overrideLoader(e) {
    const g = new T.Group(), c = COLORS[e.color], s = Math.sign(e.x);
    const pane = clear(e.color === 'red' ? '#ff8d92' : '#8fcff5', 0.2);
    const chute = new T.Group();
    const side = new T.Shape([new T.Vector2(1.4, 14.2), new T.Vector2(-1.6, 14.2), new T.Vector2(-4, 6), new T.Vector2(-4, 3.2), new T.Vector2(-0.4, 3.2), new T.Vector2(0.6, 10)]);
    for (const z of [-1.75, 1.75]) {
      const p = mesh(new T.ShapeGeometry(side), pane, 0, 0, z, { cast: false }); p.renderOrder = 5; chute.add(p);
      const rim = side.getPoints();
      rim.push(rim[0]);
      for (let i = 0; i < rim.length - 1; i++) chute.add(bar(new T.Vector3(rim[i].x, rim[i].y, z), new T.Vector3(rim[i + 1].x, rim[i + 1].y, z), 0.12, plastic(c), 6));
    }
    chute.add(bar(new T.Vector3(-4, 3.2, -1.75), new T.Vector3(-4, 3.2, 1.75), 0.14, plastic(c), 8), bar(new T.Vector3(-4, 6, -1.75), new T.Vector3(-4, 6, 1.75), 0.14, plastic(c), 8));
    chute.add(mesh(boxGeo(0.6, 3.2, 4.2, 0.1), plastic('#1b1e21'), 0.4, 12.4, 0));
    chute.scale.x = s;
    g.add(chute);
    return g;
  },
  longGoal() {
    const g = new T.Group(), o = COLORS.orange, y = 14.6, L = 40;
    const tube = mesh(new T.CylinderGeometry(2.05, 2.05, L, 8, 1, true), clear('#f4fbff', 0.2), 0, y, 0); tube.rotation.set(0, FLAT, Math.PI / 2, 'ZYX'); tube.renderOrder = 5; g.add(tube);
    g.add(mesh(boxGeo(L, 0.35, 2.6), plastic(o), 0, y - 1.95, 0));
    for (const s of [-1, 1]) {
      const f = mesh(new T.CylinderGeometry(3.3, 2.1, 4.2, 8, 1, true), new T.MeshStandardMaterial({ color: o, roughness: 0.45, side: T.DoubleSide, flatShading: true }), s * 21.6, y, 0);
      f.rotation.set(0, FLAT, -s * Math.PI / 2, 'ZYX'); g.add(f);
      for (const z of [-1.6, 1.6]) g.add(bar(new T.Vector3(s * 6.2, 0, z * 1.4), new T.Vector3(s * 6.2, y - 2, z * 0.7), 0.42, plastic('#dcdfe2')));
      g.add(mesh(boxGeo(0.9, 4.6, 5), plastic('#e8eaec'), s * 6.2, y, 0));
    }
    return g;
  },
  centerGoals() {
    const g = new T.Group(), o = COLORS.orange;
    for (const [rot, y] of [[45, 12.4], [-45, 4.6]]) {
      const q = new T.Group();
      const tube = mesh(new T.CylinderGeometry(2.05, 2.05, 20, 8, 1, true), clear('#f4fbff', 0.2)); tube.rotation.set(0, FLAT, Math.PI / 2, 'ZYX'); tube.renderOrder = 5; q.add(tube);
      q.add(mesh(boxGeo(20, 0.35, 2.6), plastic('#2a2d31'), 0, -1.95, 0));
      for (const s of [-1, 1]) q.add(mesh(new T.TorusGeometry(2.4, 0.32, 6, 8), plastic(o), s * 10, 0, 0));
      q.children.slice(-2).forEach((m) => { m.rotation.set(0, Math.PI / 2, FLAT); });
      q.position.y = y; q.rotation.y = rot * DEG; g.add(q);
    }
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.add(mesh(boxGeo(1.1, 15.4, 1.1, 0.12), plastic(o), Math.sin(a) * 4.4, 7.7, Math.cos(a) * 4.4)); }
    return g;
  },
  tubeLoader(e) {
    const g = new T.Group(), o = plastic(COLORS.orange);
    g.add(mesh(cyl(2.7, 2.9, 3, 32), o, 0, 1.5, 0), mesh(boxGeo(2.6, 3, 3.6), o, e.side * 1.6, 1.5, 0));
    const t = mesh(cyl(1.82, 1.82, 19, 28, true), clear('#f4fbff', 0.18), 0, 12, 0); t.renderOrder = 5; g.add(t);
    for (let i = 0; i < 6; i++) g.add(mesh(blockGeo(), faceted(i < 3 ? COLORS.red : COLORS.blue), 0, 4.8 + i * 3.2, 0));
    return g;
  },
  park(e) {
    const g = new T.Group(), s = Math.sign(e.x), m = plastic(COLORS[e.color]);
    for (const y of [-9.3, 9.3]) g.add(mesh(boxGeo(15.8, 1.1, 1.8, 0.15), m, -s * 8.2, 0.55, y));
    g.add(mesh(boxGeo(1.8, 1.1, 20.4, 0.15), m, -s * 16.6, 0.55, 0));
    return g;
  },
  mobileGoal() {
    const g = new T.Group(), lime = plastic(COLORS.lime, 0.42);
    const hex = (r) => Array.from({ length: 6 }, (_, i) => new T.Vector2(Math.cos(i * 60 * DEG) * r, Math.sin(i * 60 * DEG) * r));
    const s = new T.Shape(hex(5.6)); s.holes.push(new T.Path(hex(4.1).reverse()));
    const base = mesh(new T.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 2 }), lime, 0, 0.3, 0);
    base.rotation.x = -Math.PI / 2; g.add(base);
    g.add(mesh(cyl(4.3, 4.3, 0.5, 6), plastic('#2a2d31'), 0, 0.6, 0), mesh(cyl(1.7, 2.3, 2.6, 6), lime, 0, 2, 0), mesh(cyl(0.95, 0.95, 12, 8), lime, 0, 8.6, 0));
    return g;
  },
  ladder(e) {
    const g = new T.Group(), P = e.posts.map(([x, y]) => toWorld(x, y));
    P.forEach((p) => { g.add(mesh(cyl(3.8, 4, 0.4, 32), plastic('#191b1e'), p.x, 0.2, p.z), mesh(cyl(1, 1, 46, 18), plastic('#191b1e', 0.4), p.x, 23, p.z)); });
    for (const h of [18, 32, 46]) P.forEach((p, i) => { const q = P[(i + 1) % 4]; g.add(bar(new T.Vector3(p.x, h, p.z), new T.Vector3(q.x, h, q.z), 0.85, plastic(COLORS.lime, 0.4))); });
    return g;
  },
  wallStake(e) {
    const g = new T.Group(), neutral = e.color === COLORS.lime, h = neutral ? 13.5 : 3;
    g.add(mesh(cyl(0.85, 0.85, 4.2, 6), plastic(e.color), 0, h + 1.6, 0));
    const n = toWorld(-Math.sign(e.x) || 0, -Math.sign(e.y) || 0);
    g.add(bar(new T.Vector3(0, h, 0), new T.Vector3(-n.x * 1.6, h, -n.z * 1.6), 0.5, plastic('#25282b')));
    return g;
  },
  net(e) {
    const g = new T.Group(), W = 23.4, L = 43.6, H = 5.8, m = plastic('#1c1f22'), top = 5.8;
    const s = Math.sign(e.x), front = -s * W / 2;
    for (const z of [-L / 2, L / 2]) {
      g.add(bar(new T.Vector3(-W / 2, top, z), new T.Vector3(W / 2, top, z), 0.6, m), mesh(cyl(0.7, 0.7, H, 14), m, front, H / 2, z));
      g.add(mesh(cyl(3.6, 3.8, 0.5, 28), plastic(e.color), front, 0.25, z + Math.sign(z) * 1.6));
      g.add(bar(new T.Vector3(-W / 2, 1.2, z + Math.sign(z) * 1.6), new T.Vector3(W / 2, 1.2, z + Math.sign(z) * 1.6), 0.4, plastic(e.color)));
    }
    g.add(bar(new T.Vector3(front, top, -L / 2), new T.Vector3(front, top, L / 2), 0.6, m));
    const pts = [];
    for (let x = -W / 2; x <= W / 2 + 0.1; x += 1.95) pts.push(x, top, -L / 2, x, top, L / 2);
    for (let z = -L / 2; z <= L / 2 + 0.1; z += 1.98) pts.push(-W / 2, top, z, W / 2, top, z);
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
    g.add(new T.LineSegments(geo, new T.LineBasicMaterial({ color: e.color, transparent: true, opacity: 0.75 })));
    return g;
  },
  pipe(e) {
    const g = new T.Group();
    g.add(bar(toWorld(...e.a, e.z), toWorld(...e.b, e.z), 1.19, plastic(e.color, 0.38), 20));
    return g;
  },
  elevation(e) {
    const g = new T.Group(), m = plastic(e.color, 0.4), z = -e.dir;
    g.add(mesh(cyl(1.19, 1.19, 11, 20), plastic('#1c1f22'), 0, 5.5, 0), mesh(cyl(1.4, 1.4, 1.4, 20), plastic(COLORS.yellow), 0, 11.4, 0));
    g.add(bar(new T.Vector3(0, 11.4, 0), new T.Vector3(0, 11.4, z * 22.6), 1.19, m, 20));
    return g;
  },
};

// ---------------------------------------------------------- loose objects
let _block, _tri;
const blockGeo = () => (_block ||= new T.IcosahedronGeometry(1.72, 0).scale(0.97, 0.94, 0.97));
function triballGeo() {
  if (_tri) return _tri;
  // Rounded tetrahedron: the intersection of four spheres, sampled radially.
  const g = new T.IcosahedronGeometry(1, 14), p = g.attributes.position, v = new T.Vector3();
  const c = [[0, 1, 0], [0.943, -0.333, 0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]].map((q) => new T.Vector3(...q));
  const R = 1.633;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 10;
    for (const q of c) { const b = v.dot(q), d = Math.sqrt(b * b - 1 + R * R); r = Math.min(r, b + d); }
    v.multiplyScalar(r); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.scale(3.9, 3.9, 3.9); g.computeVertexNormals();
  return (_tri = g);
}
function pinGeo(top, bottom) {
  const half = (color, flip) => {
    const g = new T.LatheGeometry([[0, 0], [0.46, 0], [0.55, 0.25], [0.6, 2.45], [0.78, 2.75], [0.8, 3.25], [0, 3.25]].map(([r, y]) => new T.Vector2(r, y)), 6);
    if (flip) { g.rotateX(Math.PI); g.translate(0, 6.5, 0); }
    return tint(g, color);
  };
  const g = T.mergeGeometries([half(COLORS[bottom], false), half(COLORS[top], true)]);
  g.computeVertexNormals();
  return g;
}
const cupProfile = [[1.2, 0.0], [1.3, 0.4], [1.42, 1.6], [1.575, 3.25], [1.5, 3.25], [1.34, 1.6], [1.15, 0.35], [0, 0.3]].map(([r, y]) => new T.Vector2(r, y));

/** Loose objects grouped so each kind is one draw call. */
class Objects {
  constructor(field) {
    this.group = new T.Group();
    this.field = field;
    this.sets = [];
    this.slots = new Map(); // object id -> [{ inst, index }]
    const by = (key, list, geo, mat, extra = {}) => {
      if (!list.length) return;
      const inst = new T.InstancedMesh(geo, mat, list.length);
      inst.castShadow = extra.cast !== false; inst.receiveShadow = true; inst.frustumCulled = false;
      if (extra.order) inst.renderOrder = extra.order;
      list.forEach((o, i) => { if (!this.slots.has(o.id)) this.slots.set(o.id, []); this.slots.get(o.id).push({ inst, i, local: extra.local }); });
      this.group.add(inst); this.sets.push(inst);
    };
    const O = field.objects, of = (k) => O.filter((o) => o.kind === k);
    const variants = new Map();
    for (const o of of('pin')) { const k = `${o.top}|${o.bottom}`; variants.set(k, [...(variants.get(k) || []), o]); }
    for (const [k, list] of variants) by(k, list, pinGeo(...k.split('|')), painted(0.42));
    const cups = of('cup');
    if (cups.length) {
      const shell = new T.LatheGeometry(cupProfile, 28);
      const up = new T.Matrix4().makeTranslation(0, 3.25, 0), down = new T.Matrix4().makeRotationX(Math.PI).setPosition(0, 3.25, 0);
      const grey = new T.MeshStandardMaterial({ color: '#6b7076', roughness: 0.55, side: T.DoubleSide });
      const pane = new T.MeshPhysicalMaterial({ color: '#f2f7fa', transparent: true, opacity: 0.42, roughness: 0.15, clearcoat: 1, side: T.DoubleSide, depthWrite: false });
      by('cg', cups, shell, grey, { local: (o) => (o.clearUp ? down : up) });
      by('cc', cups, shell, pane, { local: (o) => (o.clearUp ? up : down), cast: false, order: 4 });
    }
    for (const c of ['red', 'blue']) {
      by(`b${c}`, of('block').filter((o) => o.color === c), blockGeo(), faceted(COLORS[c]));
      by(`r${c}`, of('ring').filter((o) => o.color === c), new T.TorusGeometry(2.52, 1, 14, 36).rotateX(Math.PI / 2), plastic(COLORS[c], 0.4));
    }
    by('t', of('triball'), triballGeo(), plastic(COLORS.green, 0.42));
    this.home = new Map(O.map((o) => [o.id, this.rest(o)]));
    this.write(this.home);
  }
  rest(o) {
    const q = new T.Quaternion();
    let up = o.z || 0;
    if (o.kind === 'pin' && o.lie !== null) {
      // Lying down with the colored end pointing along `lie`.
      const d = toWorld(Math.sin(o.lie * DEG), Math.cos(o.lie * DEG));
      q.setFromUnitVectors(UP, d);
      const p = toWorld(o.x, o.y, 0.8).addScaledVector(d, -3.25);
      return { p, q, s: 1 };
    }
    if (o.kind === 'block') up += 1.6;
    if (o.kind === 'ring') up += 1;
    if (o.kind === 'triball') { up += 2.9; q.setFromAxisAngle(UP, (o.rot || 0) * DEG); }
    return { p: toWorld(o.x, o.y, up), q, s: 1 };
  }
  write(poses) {
    const m = new T.Matrix4(), l = new T.Matrix4(), s = new T.Vector3();
    for (const o of this.field.objects) {
      const pose = poses.get(o.id);
      m.compose(pose.p, pose.q, s.setScalar(Math.max(0.0001, pose.s)));
      for (const { inst, i, local } of this.slots.get(o.id) || []) {
        inst.setMatrixAt(i, local ? l.multiplyMatrices(m, local(o)) : m);
        inst.instanceMatrix.needsUpdate = true;
      }
    }
  }
  /** Poses at time `t`, from the simulated list of pushes and pickups. */
  update(world, t, robotPose) {
    const now = new Map(this.home);
    const at = new Map();
    for (const mv of world.moves) {
      if (mv.t > t) break;
      if (mv.type === 'push') at.set(mv.id, mv); else if (mv.type === 'take') at.set(mv.id, mv);
    }
    for (const [id, mv] of at) {
      const home = this.home.get(id);
      const o = this.field.objects[id];
      if (mv.type === 'push') {
        const k = clamp((t - mv.t) / 0.08, 0, 1), f = this.rest({ ...o, ...mv.from }).p, g = this.rest({ ...o, ...mv.to }).p;
        now.set(id, { ...home, p: f.lerp(g, k) });
      } else {
        const k = clamp((t - mv.t) / 0.22, 0, 1);
        const p = home.p.clone().lerp(toWorld(robotPose.x, robotPose.y, 6), k);
        now.set(id, { p, q: home.q, s: 1 - k * k });
      }
    }
    this.write(now);
  }
}

export class Field3D {
  constructor(field, image = null) {
    this.field = field;
    this.group = new T.Group();
    const tex = new T.CanvasTexture(floorCanvas(field, image));
    tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    const floor = new T.Mesh(new T.PlaneGeometry(SIZE, SIZE), new T.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0, envMapIntensity: 0.7 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    this.group.add(floor, mesh(boxGeo(SIZE + 2.4, 0.6, SIZE + 2.4), plastic('#33373b', 0.9), 0, -0.32, 0, { cast: false }));
    this.group.add(perimeter(), this.ground());
    this.toggles = {};
    for (const e of field.elements) {
      const m = BUILD[e.kind](e);
      if ('x' in e) { const p = toWorld(e.x, e.y ?? 0); m.position.x += p.x; m.position.z += p.z; }
      if (e.kind === 'toggle') this.toggles[e.id] = m.userData.prism;
      this.group.add(m);
    }
    this.objects = new Objects(field);
    this.group.add(this.objects.group);
    this.stacks = new T.Group();
    this.group.add(this.stacks);
    this.stackPool = [];
  }
  /** Soft shadow the whole field casts on the table it stands on. */
  ground() {
    const c = canvas(512, 512), g = c.getContext('2d');
    g.filter = 'blur(26px)'; g.fillStyle = 'rgba(10,14,18,.62)'; g.fillRect(86, 86, 340, 340);
    const m = new T.Mesh(new T.PlaneGeometry(SIZE * 1.5, SIZE * 1.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(3, -0.7, 4); m.renderOrder = -1;
    return m;
  }
  /** Shows the field at time `t`. */
  update(sim, t, pose, alliance) {
    this.objects.update(sim.world, t, pose);
    for (const [id, prism] of Object.entries(this.toggles)) {
      const e = sim.events.find((q) => q.kind === 'toggle' && q.quadrant === id && q.t <= t);
      const k = e ? clamp((t - e.t) / 0.3, 0, 1) : 0;
      const side = this.field.mode === 'skills' ? { left: 'red', bottom: 'red', right: 'blue', top: 'blue' }[id] : alliance;
      prism.rotation.x = (side === 'red' ? -1 : 1) * 120 * DEG * (k * k * (3 - 2 * k));
    }
    this.stack(sim, t, alliance);
  }
  /** Pins and cups the route has placed on goals. */
  stack(sim, t, alliance) {
    const want = [];
    const height = {};
    for (const mv of sim.world.moves) {
      if (mv.type !== 'place' || mv.t > t) continue;
      const g = this.field.goals.find((q) => q.id === mv.goal);
      if (!g) continue;
      const start = this.field.objects.some((o) => o.fixed === g.id) ? 1 : 0;
      const color = this.field.mode === 'skills' ? (g.color || 'red') : alliance;
      // Each alliance pin has one alliance half and one yellow half.
      const pins = Array.from({ length: mv.own }, () => [color, 'yellow']);
      for (let y = mv.own; y < mv.yellow; y += 2) pins.push(['yellow', 'yellow']);
      for (const [top, bottom] of pins) {
        const n = (height[g.id] ??= start);
        const drop = 1 - clamp((t - mv.t) / 0.25, 0, 1);
        const y = g.h - 3.25 + n * 6.5 + drop * drop * 7;
        if (n > 0) want.push({ kind: 'cup', x: g.x, y: g.y, up: y - 3.25 });
        want.push({ kind: `${top}|${bottom}`, x: g.x, y: g.y, up: y });
        height[g.id]++;
      }
    }
    while (this.stackPool.length < want.length) { const q = new T.Group(); this.stackPool.push(q); this.stacks.add(q); }
    this.stackPool.forEach((q, i) => {
      const w = want[i];
      q.visible = !!w;
      if (!w) return;
      if (q.userData.kind !== w.kind) {
        q.clear(); q.userData.kind = w.kind;
        if (w.kind === 'cup') {
          const shell = new T.LatheGeometry(cupProfile, 28);
          const a = mesh(shell, clear('#f2f7fa', 0.34), 0, 3.25, 0, { cast: false }); a.rotation.x = Math.PI;
          q.add(a, mesh(shell, clear('#f2f7fa', 0.34), 0, 3.25, 0, { cast: false }));
        } else q.add(mesh(pinGeo(...w.kind.split('|')), painted(0.42)));
      }
      q.position.copy(toWorld(w.x, w.y, w.up));
    });
  }
  dispose() {
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.material?.map && o.geometry?.type === 'PlaneGeometry') { o.material.map.dispose(); o.material.dispose(); } });
  }
}
