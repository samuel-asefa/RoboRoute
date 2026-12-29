import * as T from '../../vendor/three.min.js';

const cache = new Map();
const keep = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

export const plastic = (color, rough = 0.46) => keep(`p${color}${rough}`, () => new T.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }));
export const faceted = (color, rough = 0.5) => keep(`f${color}${rough}`, () => new T.MeshStandardMaterial({ color, roughness: rough, metalness: 0, flatShading: true }));
export const metal = (color = '#c9cdd1', rough = 0.36) => keep(`m${color}${rough}`, () => new T.MeshStandardMaterial({ color, roughness: rough, metalness: 0.88 }));
export const clear = (color = '#ffffff', opacity = 0.16) => keep(`c${color}${opacity}`, () => new T.MeshPhysicalMaterial({
  color, transparent: true, opacity, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, side: T.DoubleSide, depthWrite: false,
}));

/** Aluminum with the square VEX hole pattern, half an inch apart. Use with railGeo. */
export const drilled = () => keep('drilled', () => {
  const px = 32, c = canvas(px, px), g = c.getContext('2d');
  g.fillStyle = '#c6cacf'; g.fillRect(0, 0, px, px);
  g.fillStyle = '#3a3f45'; g.beginPath(); g.roundRect(9.2, 9.2, 13.6, 13.6, 3); g.fill();
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return new T.MeshStandardMaterial({ map: t, metalness: 0.75, roughness: 0.4 });
});
/** A box whose holes stay square on every face. Faces thinner than a hole are left solid. */
export const railGeo = (w, h, d) => keep(`rl${w}|${h}|${d}`, () => {
  const g = new T.BoxGeometry(w, h, d), uv = g.attributes.uv, faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  faces.forEach(([a, b], f) => { for (let i = f * 4; i < f * 4 + 4; i++) { if (Math.min(a, b) < 0.4) uv.setXY(i, 0.05, 0.05); else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(a / 0.5)), uv.getY(i) * Math.max(1, Math.round(b / 0.5))); } });
  return g;
});

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

export function mesh(geo, mat, x = 0, y = 0, z = 0, { cast = true, receive = true } = {}) {
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = receive;
  return m;
}
export const boxGeo = (w, h, d, r = 0) => keep(`bx${w}|${h}|${d}|${r}`, () => (r ? new T.RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d)));
export const cyl = (r1, r2, h, seg = 24, open = false) => keep(`cy${r1}|${r2}|${h}|${seg}|${open}`, () => new T.CylinderGeometry(r1, r2, h, seg, 1, open));

/** Paints a geometry one color, for merging into a single draw call. */
export function tint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const c = new T.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
export const painted = (rough = 0.45, flat = true) => keep(`pt${rough}${flat}`, () => new T.MeshStandardMaterial({ vertexColors: true, roughness: rough, flatShading: flat }));

/** A straight round bar between two points. */
export function bar(a, b, r, mat, seg = 14) {
  const d = new T.Vector3().subVectors(b, a), m = mesh(new T.CylinderGeometry(r, r, d.length(), seg), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  return m;
}
