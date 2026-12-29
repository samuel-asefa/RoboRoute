// Renderer, lighting and camera. World units are inches.
// Field (x, y, up) maps to three.js (x, up, -y).
import * as T from '../../vendor/three.min.js';
import { clamp, lerp, DEG } from '../core/geometry.js';

export const toWorld = (x, y, up = 0) => new T.Vector3(x, up, -y);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Soft boxes around the field, baked once into reflections. */
function studioEnvironment(renderer) {
  const s = new T.Scene();
  s.background = new T.Color(0x8b9197);
  const panel = (w, h, x, y, z, v, c = 0xffffff) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(v), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(9, 5, 0, 8, -3, 7);
  panel(4, 7, -9, 4, 3, 3.2, 0xf3f7ff);
  panel(4, 7, 9, 3, 1, 2.4, 0xfff6ea);
  panel(12, 2, 0, 1.5, 10, 1.4);
  const floor = new T.Mesh(new T.PlaneGeometry(40, 40), new T.MeshBasicMaterial({ color: 0x6b7177 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -2; s.add(floor);
  const pm = new T.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.035);
  pm.dispose();
  return rt.texture;
}

export const VIEWS = {
  orbit: { az: 20, pol: 47, span: 184, fov: 26, x: 0, y: -1, up: 0 },
  top: { az: 0, pol: 0.01, span: 150, fov: 5, x: 0, y: 0, up: 0 },
  follow: { az: 0, pol: 63, span: 58, fov: 42, x: 0, y: 0, up: 4 },
  driver: { az: 90, pol: 64, span: 150, fov: 44, x: 0, y: 0, up: 0 },
};

export class Stage {
  constructor(canvas, { quality = 'auto', shadows = true } = {}) {
    this.canvas = canvas;
    const r = this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.NeutralToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = shadows;
    r.shadowMap.type = T.PCFShadowMap;
    this.maxRatio = quality === 'low' ? 1 : Math.min(devicePixelRatio || 1, 2);
    this.ratio = this.maxRatio;
    this.scene = new T.Scene();
    this.scene.environment = studioEnvironment(r);
    this.camera = new T.PerspectiveCamera(30, 1, 1, 4000);
    this.insets = { l: 0, t: 0, r: 0, b: 0 };
    this.view = { ...VIEWS.orbit };
    this.goal = { ...VIEWS.orbit };
    this.mode = 'orbit';
    this.updaters = new Set();
    this.dirty = true;
    this.running = true;
    this.slow = 0;
    this.lights();
    this.resize();
    this.observer = new ResizeObserver(() => { this.resize(); this.invalidate(); });
    this.observer.observe(canvas.parentElement);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  lights() {
    const key = this.key = new T.DirectionalLight(0xffffff, 2.5);
    key.position.set(-46, 162, -38);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -108, right: 108, top: 108, bottom: -108, near: 20, far: 330 });
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.06; key.shadow.radius = 5;
    const fill = this.fill = new T.DirectionalLight(0xdfe9ff, 0.55);
    fill.position.set(90, 70, 90);
    this.hemi = new T.HemisphereLight(0xffffff, 0x6d7278, 0.55);
    this.scene.add(key, fill, this.hemi);
  }

  setTheme(dark) {
    this.scene.environmentIntensity = dark ? 0.42 : 0.66;
    this.key.intensity = dark ? 2.1 : 2.45;
    this.hemi.intensity = dark ? 0.28 : 0.55;
    this.fill.intensity = dark ? 0.4 : 0.55;
    this.invalidate();
  }

  setInsets(i) { Object.assign(this.insets, i); this.resize(); this.invalidate(); }

  resize() {
    const el = this.canvas.parentElement;
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
  }

  free() {
    const { l, t, r, b } = this.insets;
    return { w: Math.max(120, this.w - l - r), h: Math.max(120, this.h - t - b), cx: l + (this.w - l - r) / 2, cy: t + (this.h - t - b) / 2 };
  }

  setMode(mode, instant = false) {
    this.mode = mode;
    const v = { ...VIEWS[mode] };
    if (mode === 'driver') v.az = this.driverSide === 'blue' ? -90 : 90;
    if (mode === 'follow') v.az = this.followAz ?? 0;
    // Take the short way round.
    v.az = this.view.az + ((v.az - this.view.az + 540) % 360) - 180;
    Object.assign(this.goal, v);
    if (instant || reduced()) Object.assign(this.view, this.goal);
    this.invalidate();
  }

  orbit(dx, dy) {
    if (this.mode === 'top') { this.goal.az = (this.goal.az - dx * 0.25); } else {
      this.goal.az -= dx * 0.32;
      this.goal.pol = clamp(this.goal.pol - dy * 0.28, 2, 86);
    }
    if (this.mode === 'follow') this.followOffset = (this.followOffset || 0) - dx * 0.32;
    if (this.mode === 'top' && Math.abs(dy) > 7) this.mode = 'orbit';
    this.invalidate();
  }

  /** Drag the ground by a number of pixels. */
  pan(dx, dy) {
    const k = this.goal.span / Math.min(this.free().w, this.free().h);
    const a = this.goal.az * DEG;
    const rx = dx * k, ry = dy * k / Math.max(0.35, Math.cos(this.goal.pol * DEG));
    this.goal.x = clamp(this.goal.x - rx * Math.cos(a) + ry * Math.sin(a), -90, 90);
    this.goal.y = clamp(this.goal.y + rx * Math.sin(a) + ry * Math.cos(a), -90, 90);
    this.invalidate();
  }

  zoom(factor, at = null) {
    const before = this.goal.span;
    this.goal.span = clamp(before * factor, 14, 260);
    if (at && this.mode !== 'follow') {
      const k = 1 - this.goal.span / before;
      this.goal.x = clamp(this.goal.x + (at.x - this.goal.x) * k, -90, 90);
      this.goal.y = clamp(this.goal.y + (at.y - this.goal.y) * k, -90, 90);
    }
    this.invalidate();
  }

  place() {
    const v = this.view, f = this.free();
    const cam = this.camera;
    const vertical = v.span * this.h / Math.min(f.h, f.w);
    cam.fov = v.fov;
    const d = vertical / (2 * Math.tan(v.fov * DEG / 2));
    const a = v.az * DEG, p = Math.max(0.01, v.pol) * DEG;
    // Azimuth 0 looks from the audience side toward +y.
    const cx = v.x - Math.sin(a) * Math.sin(p) * d, cy = v.y - Math.cos(a) * Math.sin(p) * d;
    cam.position.copy(toWorld(cx, cy, v.up + Math.cos(p) * d));
    cam.up.copy(v.pol < 3 ? toWorld(Math.sin(a), Math.cos(a)) : new T.Vector3(0, 1, 0));
    cam.lookAt(toWorld(v.x, v.y, v.up));
    cam.near = Math.max(0.5, d - 320); cam.far = d + 700;
    cam.setViewOffset(this.w, this.h, this.w / 2 - f.cx, this.h / 2 - f.cy, this.w, this.h);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Eases the camera. Returns true while it is still moving. */
  ease(dt) {
    const v = this.view, g = this.goal, k = reduced() ? 1 : 1 - Math.exp(-dt * (this.mode === 'follow' ? 6 : 8.5));
    let moving = false;
    for (const key of ['az', 'pol', 'x', 'y', 'up']) {
      const d = g[key] - v[key];
      if (Math.abs(d) > 0.004) { v[key] += d * k; moving = true; } else v[key] = g[key];
    }
    for (const key of ['span', 'fov']) { // zoom feels even in log space
      const d = Math.log(g[key] / v[key]);
      if (Math.abs(d) > 0.0004) { v[key] *= Math.exp(d * k); moving = true; } else v[key] = g[key];
    }
    return moving;
  }

  onFrame(fn) { this.updaters.add(fn); return () => this.updaters.delete(fn); }
  invalidate() { this.dirty = true; }

  loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    let busy = false;
    for (const fn of this.updaters) busy = fn(dt, now) || busy;
    const moving = this.ease(dt);
    if (!(busy || moving || this.dirty)) return;
    this.dirty = false;
    this.render();
    if (busy || moving) this.adapt(dt);
    this.onRender?.();
  }

  render() { this.place(); this.renderer.render(this.scene, this.camera); }

  /** Drops resolution on machines that cannot keep up, such as school laptops. */
  adapt(dt) {
    if (document.hidden || dt >= 0.1) return;
    this.slow = this.slow * 0.96 + (dt > 0.03 ? 1 : 0) * 0.04;
    if (this.slow > 0.7 && this.ratio > 0.8) {
      this.ratio = Math.max(0.8, this.ratio * 0.8);
      this.slow = 0;
      this.resize();
    }
  }

  /** Where a screen point hits the floor, in field inches. */
  pick(clientX, clientY, up = 0) {
    const b = this.canvas.getBoundingClientRect();
    const ndc = new T.Vector2(((clientX - b.left) / b.width) * 2 - 1, -((clientY - b.top) / b.height) * 2 + 1);
    this.place();
    const ray = new T.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -up), new T.Vector3());
    return hit ? { x: hit.x, y: -hit.z } : null;
  }

  /** Screen position of a field point, in CSS pixels from the canvas corner. */
  project(x, y, up = 0) {
    const v = toWorld(x, y, up).project(this.camera);
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, visible: v.z < 1 && v.z > -1 };
  }

  snapshot(width = 1600, height = 1000, view = 'orbit', background = '#eef0f1') {
    const keep = { ratio: this.ratio, view: { ...this.view }, insets: { ...this.insets }, w: this.w, h: this.h, bg: this.scene.background };
    this.insets = { l: 0, t: 0, r: 0, b: 0 };
    Object.assign(this.view, VIEWS[view]);
    this.w = width; this.h = height;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.scene.background = new T.Color(background);
    this.render();
    const url = this.canvas.toDataURL('image/png');
    this.scene.background = keep.bg;
    this.insets = keep.insets; this.view = keep.view; this.ratio = keep.ratio;
    this.resize(); this.invalidate(); this.render();
    return url;
  }

  dispose() { this.running = false; this.observer.disconnect(); this.renderer.dispose(); }
}
export { lerp };
