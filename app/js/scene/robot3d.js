// A V5 robot built to the size, wheels, motors and team number you enter.
import * as T from '../../vendor/three.min.js';
import { clamp, DEG } from '../core/geometry.js';
import { wheelRpm } from '../core/model.js';
import { toWorld } from './stage.js';
import { plastic, metal, drilled, railGeo, clear, mesh, boxGeo, cyl, canvas } from './materials.js';

const CAP = { red: '#b3262e', green: '#2f8f46', blue: '#1f6fb5' };
const ease = (k) => k * k * (3 - 2 * k);

function plate(team, alliance) {
  const c = canvas(512, 160), g = c.getContext('2d');
  g.fillStyle = alliance === 'red' ? '#c8202f' : '#1279bd'; g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 128px Gabarito, sans-serif';
  const w = g.measureText(team || '').width;
  g.save(); g.translate(256, 88); if (w > 460) g.scale(460 / w, 1); g.fillText(team || '', 0, 0); g.restore();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return new T.MeshStandardMaterial({ map: t, roughness: 0.4 });
}

export class Robot3D {
  constructor(robot, alliance, { ghost = false } = {}) {
    this.group = new T.Group();
    this.ghost = ghost;
    this.roll = 0;
    this.build(robot, alliance);
  }

  build(r, alliance) {
    const key = JSON.stringify([r.team, r.width, r.length, r.height, r.wheel, r.wheelsPerSide, r.motors, r.cartridge, r.traction, alliance]);
    if (key === this.key) return;
    this.key = key;
    this.group.clear();
    this.robot = r;
    const g = this.body = new T.Group();
    this.group.add(g);
    const W = r.width, L = r.length, R = r.wheel / 2, H = Math.max(r.height, 7);
    const rail = R + 0.1, dark = plastic('#1d2023', 0.55), al = drilled();
    this.wheels = []; this.spinners = [];

    // Drive rails: a pair of C-channels each side with the wheels between.
    const xs = [W / 2 - 0.3, W / 2 - 2.6];
    for (const s of [-1, 1]) {
      for (const x of xs) {
        g.add(mesh(railGeo(0.14, 1, L - 0.4), al, s * x, rail, 0));
        for (const y of [-0.47, 0.47]) g.add(mesh(boxGeo(0.5, 0.07, L - 0.4), metal(), s * (x - 0.2), rail + y, 0));
      }
      const n = r.wheelsPerSide, span = L - r.wheel - 0.5;
      for (let i = 0; i < n; i++) {
        const w = this.wheel(R, r.traction && i > 0 && i < n - 1);
        w.position.set(s * (W / 2 - 1.45), R, -span / 2 + span * i / (n - 1));
        g.add(w); this.wheels.push(w);
        g.add(mesh(cyl(0.13, 0.13, 3, 8), metal('#9aa0a6'), w.position.x, R, w.position.z)).children.at(-1).rotation.z = Math.PI / 2;
      }
      // V5 motors with the cartridge color on the cap.
      const m = Math.round(r.motors / 2);
      for (let i = 0; i < m; i++) {
        const z = m === 1 ? 0 : -L / 2 + 3 + (L - 6) * i / (m - 1);
        const x = s * (W / 2 - 4.1);
        g.add(mesh(boxGeo(2.5, 1.9, 2.1, 0.22), dark, x, rail + 0.1, z), mesh(boxGeo(0.5, 1.5, 1.7, 0.15), plastic(CAP[r.cartridge], 0.4), x - s * 1.35, rail + 0.1, z));
      }
    }
    // Cross members and deck.
    const inner = W - 5.4;
    for (const z of [L / 2 - 1.2, -L / 2 + 3.4]) {
      const q = mesh(railGeo(1, 0.14, inner), al, 0, rail + 0.62, z); q.rotation.y = Math.PI / 2; g.add(q);
    }
    const deck = rail + 0.9;
    g.add(mesh(boxGeo(W - 5, 0.12, L * 0.42), clear('#cfd8de', 0.5), 0, deck, L * 0.18, { cast: false }));

    // Brain, battery, radio.
    const brain = new T.Group();
    brain.add(mesh(boxGeo(4.9, 1.3, 3.9, 0.22), plastic('#3a3f44', 0.5)));
    this.screen = canvas(480, 272);
    this.screenTex = new T.CanvasTexture(this.screen); this.screenTex.colorSpace = T.SRGBColorSpace; this.screenTex.anisotropy = 8;
    const face = new T.Mesh(new T.PlaneGeometry(3.9, 2.2), new T.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    face.rotation.x = -Math.PI / 2; face.position.y = 0.665; brain.add(face);
    brain.position.set(0, deck + 0.8, L * 0.17);
    if (W < 11) brain.scale.setScalar(Math.max(0.55, (W - 5.4) / 5.4));
    g.add(brain);
    this.drawScreen('ready', '');
    g.add(mesh(boxGeo(Math.min(5.6, W - 6), 1.3, 1.7, 0.2), plastic('#25282c'), 0, deck + 0.75, L / 2 - 2));

    // License plates.
    const pm = plate(r.team, alliance), pl = Math.min(8, L * 0.56);
    for (const s of [-1, 1]) {
      const p = mesh(new T.PlaneGeometry(pl, 2.5), pm, s * (W / 2 + 0.02), rail + 2, L * 0.12);
      p.rotation.y = s * Math.PI / 2; g.add(p);
      g.add(mesh(boxGeo(0.12, 2.5, pl), dark, s * (W / 2 - 0.06), rail + 2, L * 0.12));
    }

    // Towers and a pair of lift arms carrying the claw.
    const tz = -L * 0.02, top = H - 0.5;
    for (const s of [-1, 1]) {
      const x = s * (W / 2 - 3.2);
      const t = mesh(railGeo(1, H - rail - 0.6, 1), al, x, (top + rail) / 2, tz); g.add(t);
    }
    g.add(mesh(cyl(0.16, 0.16, W - 5.6, 8), metal('#9aa0a6'), 0, top - 0.6, tz)).children.at(-1).rotation.z = Math.PI / 2;
    const arm = this.arm = new T.Group();
    const reach = this.reach = Math.max(4.6, L / 2 - 1.4);
    arm.position.set(0, top - 0.6, tz);
    for (const s of [-1, 1]) arm.add(mesh(railGeo(0.2, 0.9, reach), al, s * (W / 2 - 3.9), 0, -reach / 2));
    const claw = this.claw = new T.Group(); claw.position.set(0, 0, -reach); arm.add(claw);
    claw.add(mesh(boxGeo(Math.max(2.4, W - 7.8), 0.8, 0.8, 0.12), dark));
    this.jaws = [-1, 1].map((s) => {
      const j = new T.Group();
      j.add(mesh(boxGeo(0.35, 1.5, 2.3, 0.1), plastic('#e07a1f', 0.5), 0, -0.3, -1.1));
      j.position.x = s * 1.5; claw.add(j); return j;
    });
    g.add(arm);

    // Front intake: two rollers of flex wheels.
    for (const [y, z, rad] of [[1.55, -L / 2 + 0.95, 0.95], [3.35, -L / 2 + 1.7, 0.8]]) {
      const a = new T.Group();
      const n = Math.max(2, Math.floor((W - 6) / 2));
      for (let i = 0; i < n; i++) {
        const f = mesh(new T.CylinderGeometry(rad, rad, 0.55, 14), plastic('#57a83c', 0.6), -((n - 1) * 1.9) / 2 + i * 1.9, 0, 0); f.rotation.z = Math.PI / 2; a.add(f);
        for (let k = 0; k < 6; k++) { const q = mesh(boxGeo(0.57, 0.16, rad * 0.5), plastic('#3d7d29', 0.6), f.position.x, Math.sin(k * 60 * DEG) * rad * 0.62, Math.cos(k * 60 * DEG) * rad * 0.62, { cast: false }); q.rotation.x = -k * 60 * DEG; a.add(q); }
      }
      const ax = mesh(cyl(0.12, 0.12, W - 5.4, 8), metal('#9aa0a6')); ax.rotation.z = Math.PI / 2; a.add(ax);
      a.position.set(0, y, z); g.add(a); this.spinners.push(a);
    }
    if (this.ghost) this.fade();
  }

  wheel(R, traction) {
    const w = new T.Group();
    const hub = mesh(cyl(R * 0.74, R * 0.74, 0.95, 22), plastic(traction ? '#33383d' : '#2a2e32', 0.6)); hub.rotation.z = Math.PI / 2; w.add(hub);
    const disc = mesh(cyl(R * 0.34, R * 0.34, 1.02, 6), metal('#aeb4b9')); disc.rotation.z = Math.PI / 2; w.add(disc);
    if (traction) { const t = mesh(cyl(R, R, 0.9, 30), plastic('#15171a', 0.9)); t.rotation.z = Math.PI / 2; w.add(t); return w; }
    const n = 9, geo = new T.CylinderGeometry(R * 0.17, R * 0.17, R * 0.52, 8), roll = new T.InstancedMesh(geo, plastic('#8b9197', 0.7), n * 2);
    const o = new T.Object3D();
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) {
      const a = (i + k / 2) / n * Math.PI * 2;
      o.position.set(k ? 0.27 : -0.27, Math.cos(a) * R * 0.84, Math.sin(a) * R * 0.84);
      o.rotation.set(a + Math.PI / 2, 0, 0); o.updateMatrix(); roll.setMatrixAt(k * n + i, o.matrix);
    }
    roll.castShadow = true; w.add(roll);
    return w;
  }

  fade() {
    this.group.traverse((o) => {
      if (!o.isMesh && !o.isInstancedMesh) return;
      o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.34; o.material.depthWrite = false; o.castShadow = false; o.renderOrder = 3;
    });
  }

  drawScreen(title, line, color = '#35c46a') {
    const id = `${title}|${line}`;
    if (id === this.screenId) return;
    this.screenId = id;
    const g = this.screen.getContext('2d');
    g.fillStyle = '#0c0e10'; g.fillRect(0, 0, 480, 272);
    g.fillStyle = color; g.fillRect(0, 0, 480, 46);
    g.fillStyle = '#0c0e10'; g.font = '700 30px Gabarito, sans-serif'; g.textBaseline = 'middle'; g.fillText(this.robot?.team || '', 18, 25);
    g.fillStyle = '#fff'; g.font = '700 62px Gabarito, sans-serif'; g.fillText(title, 18, 122, 444);
    g.fillStyle = '#9fa7ae'; g.font = '500 38px Figtree, sans-serif'; g.fillText(line, 18, 200, 444);
    this.screenTex.needsUpdate = true;
  }

  /** Mechanism positions at a moment, worked out from the action history. */
  static mechanisms(events, t) {
    let lift = 0, liftT = -9, jaw = 0, jawT = -9, spin = 0, onSince = null;
    let liftFrom = 0, jawFrom = 0;
    const at = (from, to, t0, d) => from + (to - from) * ease(clamp((t - t0) / d, 0, 1));
    for (const e of events) {
      if (e.t > t) break;
      const move = (from, to, t0, d) => from + (to - from) * ease(clamp((e.t - t0) / d, 0, 1));
      if (e.anim === 'lift-up' || e.anim === 'lift-down') { liftFrom = move(liftFrom, lift, liftT, 0.35); lift = e.anim === 'lift-up' ? 1 : 0; liftT = e.t; }
      if (e.anim === 'claw-open' || e.anim === 'claw-close') { jawFrom = move(jawFrom, jaw, jawT, 0.12); jaw = e.anim === 'claw-open' ? 1 : 0; jawT = e.t; }
      if (e.anim === 'intake-on' && onSince === null) onSince = e.t;
      if (e.anim === 'intake-off' && onSince !== null) { spin += e.t - onSince; onSince = null; }
    }
    if (onSince !== null) spin += t - onSince;
    return { lift: at(liftFrom, lift, liftT, 0.35), jaw: at(jawFrom, jaw, jawT, 0.12), spin };
  }

  /** Puts the robot at a pose. `travel` and `turned` roll the wheels. */
  update(pose, mech = { lift: 0, jaw: 0, spin: 0 }, travel = 0, turned = 0) {
    this.group.position.copy(toWorld(pose.x, pose.y));
    this.group.rotation.y = -pose.h * DEG;
    const R = this.robot.wheel / 2, half = this.wheels.length / 2, arc = turned * DEG * this.robot.track / 2;
    this.wheels.forEach((w, i) => { w.rotation.x = -(travel + (i < half ? arc : -arc)) / R; });
    this.arm.rotation.x = -0.62 + mech.lift * 1.3;
    this.claw.rotation.x = -this.arm.rotation.x;
    this.jaws.forEach((j, i) => { j.position.x = (i ? 1 : -1) * (0.95 + mech.jaw * 0.9); });
    this.spinners.forEach((s, i) => { s.rotation.x = mech.spin * (i ? 16 : -16); });
  }
}
export { wheelRpm };
