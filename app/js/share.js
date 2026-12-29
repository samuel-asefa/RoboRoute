// Files and links. A shared link carries the whole route after the #, so nothing is uploaded.
import { state, derived, current, addRoutine, edit, emit } from './store.js';
import { snapStartToWall } from './actions.js';
import { parseRoutine, cleanRobot, makeRoutine } from './core/model.js';
import { FIELDS } from './core/fields.js';
import { toast, download, copy } from './ui/dom.js';

const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const trim = (r) => { const q = structuredClone(r); delete q.id; delete q.updated; for (const s of q.steps) { delete s.id; if (!s.note) delete s.note; (s.markers || []).forEach((m) => delete m.id); if (!s.markers?.length) delete s.markers; } q.sketches.forEach((s) => { delete s.id; s.pts = s.pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })); }); return q; };
export async function shareLink() {
  const data = new TextEncoder().encode(JSON.stringify({ routine: trim(current()), robot: state.robot }));
  const url = `${location.origin}${location.pathname}#r=${b64(await pipe(data, new CompressionStream('deflate-raw')))}`;
  if (await copy(url)) toast(url.length > 8000 ? 'Link copied. It is long because of the drawings, so some chat apps may cut it.' : 'Link copied. Anyone who opens it gets their own copy.');
  else toast('Copying is blocked here. Export the route as a file instead.');
}
export async function openLink() {
  // Links from the front page: a field to start on, or a robot to use.
  const pick = /^#(field|robot)=(.+)$/.exec(location.hash);
  if (pick) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      if (pick[1] === 'field' && FIELDS.some((f) => f.id === pick[2])) { addRoutine(makeRoutine(pick[2])); state.tool = 'move'; emit({ tool: true }); toast('Click the field to drive there. Drag as you click to set the heading.'); return true; }
      if (pick[1] === 'robot') { const r = cleanRobot({ ...state.robot, ...JSON.parse(decodeURIComponent(pick[2])) }); edit((_, b) => Object.assign(b, r)); if (derived.checks.issues.some((q) => q.level === 'bad' && q.step === -1)) snapStartToWall(); state.tab = 'robot'; emit({ tab: true }); toast('Your robot is ready. Copy your PID gains here too.'); return true; }
    } catch { /* fall through to the normal start */ }
    return false;
  }
  const m = /^#r=([\w-]+)$/.exec(location.hash); if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const raw = await pipe(unb64(m[1]), new DecompressionStream('deflate-raw'));
    take(JSON.parse(new TextDecoder().decode(raw)), 'Shared route opened. This is your own copy.');
    return true;
  } catch { toast('That link is incomplete. Ask for it again, or for the route file.', { tone: 'bad' }); return false; }
}
function take(data, message) {
  const r = addRoutine(parseRoutine(data));
  const robot = data.robot ? cleanRobot(data.robot) : null;
  if (robot && JSON.stringify(robot) !== JSON.stringify(state.robot)) toast(message, { action: 'Use its robot too', run: () => edit((_, b) => Object.assign(b, robot)) }); else toast(message);
  return r;
}
export function exportFile(r = current()) {
  const name = r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route';
  download(`${name}.roboroute.json`, JSON.stringify({ app: 'RoboRoute', version: 4, routine: r, robot: state.robot }, null, 2), 'application/json');
}
export async function importFiles(files) {
  for (const f of files) {
    try { if (f.size > 8e6) throw new Error('That file is too large to be a route.'); take(JSON.parse(await f.text()), `Opened ${f.name}.`); } catch (e) { toast(e instanceof SyntaxError ? `${f.name} is not a RoboRoute file.` : e.message, { tone: 'bad' }); }
  }
}
export function pickFile(accept, onpick, multiple = false) {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
  i.addEventListener('change', () => i.files.length && onpick([...i.files]));
  i.click();
}

/** Your own field picture, scaled down and kept in this browser. */
export async function setFieldImage(file, target) {
  try {
    const bmp = await createImageBitmap(file), n = 1536, c = document.createElement('canvas'); c.width = c.height = n;
    const k = Math.min(bmp.width, bmp.height); // fill the square from the middle
    c.getContext('2d').drawImage(bmp, (bmp.width - k) / 2, (bmp.height - k) / 2, k, k, 0, 0, n, n);
    target.el = c; target.version++;
    try { localStorage.setItem('roboroute.field', c.toDataURL('image/jpeg', 0.82)); } catch { toast('This picture is too large to keep. It will be gone after you close the tab.'); }
    return true;
  } catch { toast('That picture could not be opened. Try a PNG or JPG.', { tone: 'bad' }); return false; }
}
export async function restoreFieldImage(target) {
  const src = localStorage.getItem('roboroute.field'); if (!src?.startsWith('data:image/')) return;
  const i = new Image(); i.src = src; try { await i.decode(); target.el = i; target.version++; } catch { /* drop it */ }
}
