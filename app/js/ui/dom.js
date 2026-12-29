// Small DOM helpers and form controls.
import { icon } from './icons.js';
import { round, clamp } from '../core/geometry.js';

export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = `${el.className} ${v}`.trim();
    else if (k === 'style' && typeof v === 'object') Object.entries(v).forEach(([a, b]) => el.style.setProperty(a, b));
    else if (k in el && !k.includes('-') && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

export const button = (label, props = {}, ic) => h(`button.btn${props.kind ? `.${props.kind}` : ''}`, { type: 'button', ...props, kind: undefined }, ic && icon(ic, 18), label && h('span', {}, label));
export const iconButton = (ic, label, props = {}) => h('button.icon-btn', { type: 'button', 'aria-label': label, 'data-tip': label, ...props }, icon(ic));

/** Number field. Drag the label sideways to change it, or type. */
export function number({ label, get, set, unit = '', step = 1, min = -Infinity, max = Infinity, places = 1, placeholder, hint }) {
  const input = h('input', { type: 'text', inputMode: min < 0 ? 'text' : 'decimal', autocomplete: 'off', spellcheck: false, 'aria-label': label, placeholder });
  const show = () => { const v = get(); if (document.activeElement !== input) input.value = v === null || v === undefined ? '' : round(v, places); };
  const commit = () => {
    const raw = input.value.trim();
    if (raw === '' && placeholder) { if (get() !== null) set(null); return show(); }
    const v = evaluate(raw);
    if (Number.isFinite(v)) { const c = clamp(v, min, max); if (c !== get()) set(c); }
    input.value = get() === null ? '' : round(get(), places);
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { commit(); input.select(); }
    if (e.key === 'Escape') { input.value = get() === null ? '' : round(get(), places); input.blur(); e.stopPropagation(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      const v = clamp((evaluate(input.value) || 0) + d, min, max);
      set(v, true); input.value = round(get(), places);
    }
  });
  const tag = h('span.num-label', { title: 'Drag to change' }, label);
  tag.addEventListener('pointerdown', (e) => {
    const x0 = e.clientX, v0 = get() ?? 0; let moved = false;
    tag.setPointerCapture(e.pointerId);
    const move = (m) => { const d = m.clientX - x0; if (Math.abs(d) > 2) moved = true; if (moved) { set(clamp(round(v0 + Math.round(d / 3) * step, 3), min, max), true); show(); } };
    const up = () => { tag.removeEventListener('pointermove', move); tag.removeEventListener('pointerup', up); if (!moved) input.focus(); };
    tag.addEventListener('pointermove', move); tag.addEventListener('pointerup', up);
  });
  const el = h('label.num', { title: hint }, tag, h('span.num-box', {}, input, unit && h('span.unit', {}, unit)));
  el.sync = show; show();
  return el;
}
/** Accepts plain numbers and simple sums such as 23.5*2-7. */
export function evaluate(s) {
  const src = String(s).replace(/−/g, '-').replace(/\s/g, '');
  if (!/^[\d.+\-*/()]+$/.test(src)) return NaN;
  let i = 0;
  const atom = () => {
    if (src[i] === '-') { i++; return -atom(); }
    if (src[i] === '+') { i++; return atom(); }
    if (src[i] === '(') { i++; const v = sum(); if (src[i++] !== ')') return NaN; return v; }
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i)); if (!m) return NaN; i += m[0].length; return Number(m[0]);
  };
  const product = () => { let v = atom(); while (src[i] === '*' || src[i] === '/') { const op = src[i++], b = atom(); v = op === '*' ? v * b : v / b; } return v; };
  const sum = () => { let v = product(); while (src[i] === '+' || src[i] === '-') { const op = src[i++], b = product(); v = op === '+' ? v + b : v - b; } return v; };
  const v = sum();
  return i === src.length ? v : NaN;
}

export function slider({ label, get, set, min, max, step = 1, format = (v) => v, bare }) {
  const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
  const out = h('output', {});
  const show = () => { input.value = get(); out.textContent = format(get()); input.style.setProperty('--p', `${Math.min(1, Math.max(0, (get() - min) / (max - min))) * 100}%`); };
  input.addEventListener('input', () => { set(Number(input.value), true); show(); });
  const el = h('label.slide', {}, !bare && h('span.row', {}, h('span', {}, label), out), input);
  el.sync = show; show();
  return el;
}
export function toggle({ label, hint, get, set }) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.addEventListener('change', () => set(input.checked));
  const el = h('label.switch', {}, h('span.switch-text', {}, h('span', {}, label), hint && h('small', {}, hint)), input, h('i', {}));
  el.sync = () => { input.checked = !!get(); }; el.sync();
  return el;
}
export function segmented({ label, options, get, set, small }) {
  const btns = options.map((o) => h('button', { type: 'button', role: 'radio', onclick: () => { set(o.id); el.sync(); }, 'data-id': o.id, 'aria-label': o.aria, 'data-tip': o.tip }, o.swatch && h('i.swatch', { style: { background: o.swatch } }), o.icon && icon(o.icon, 18), o.label && h('span', {}, o.label)));
  const el = h(`div.seg${small ? '.small' : ''}`, { role: 'radiogroup', 'aria-label': label }, btns);
  el.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const i = options.findIndex((o) => o.id === get()), n = options[(i + d + options.length) % options.length];
    set(n.id); el.sync(); btns.find((b) => b.dataset.id === String(n.id)).focus();
  });
  el.sync = () => btns.forEach((b) => { const on = b.dataset.id === String(get()); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  el.sync();
  return el;
}
export function select({ label, options, get, set, hideLabel }) {
  const s = h('select', { 'aria-label': label }, options().map((o) => h('option', { value: o.id }, o.label)));
  s.addEventListener('change', () => set(s.value));
  const el = h('label.pick', {}, !hideLabel && h('span', {}, label), h('span.pick-box', {}, s, icon('down', 16)));
  el.sync = () => { s.value = String(get() ?? ''); }; el.sync();
  return el;
}
export function text({ label, get, set, max = 80, area, placeholder, upper }) {
  const input = h(area ? 'textarea' : 'input', { maxLength: max, placeholder, 'aria-label': label, spellcheck: !!area, autocomplete: 'off', rows: area ? 3 : undefined });
  input.addEventListener('input', () => { if (upper) { const p = input.selectionStart; input.value = input.value.toUpperCase(); input.setSelectionRange(p, p); } set(input.value, true); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !area)) { input.blur(); e.stopPropagation(); } });
  const el = h('label.text', {}, label && h('span', {}, label), input);
  el.sync = () => { if (document.activeElement !== input) input.value = get() ?? ''; }; el.sync();
  return el;
}

// --------------------------------------------------------------- floating UI
let menuEl = null, menuOwner = null;
export function closeMenu() { if (!menuEl) return false; const o = menuOwner; menuEl.remove(); menuEl = null; menuOwner = null; o?.setAttribute('aria-expanded', 'false'); return true; }
export function popover(anchor, content, { align = 'start', side = 'auto', cls = '' } = {}) {
  if (menuOwner === anchor) return closeMenu();
  closeMenu();
  const el = menuEl = h(`div.pop${cls ? `.${cls}` : ''}`, {}, content);
  menuOwner = anchor; anchor.setAttribute('aria-expanded', 'true');
  (anchor.closest('dialog') || document.body).append(el);
  const a = anchor.getBoundingClientRect(), b = el.getBoundingClientRect(), pad = 10;
  let x = align === 'end' ? a.right - b.width : align === 'center' ? a.left + a.width / 2 - b.width / 2 : a.left;
  let y = a.bottom + 8;
  if (side === 'up' || (side === 'auto' && y + b.height > innerHeight - pad && a.top - b.height - 8 > pad)) { y = a.top - b.height - 8; el.classList.add('up'); }
  el.style.left = `${clamp(x, pad, Math.max(pad, innerWidth - b.width - pad))}px`;
  el.style.top = `${clamp(y, pad, Math.max(pad, innerHeight - b.height - pad))}px`;
  return el;
}
export function menu(anchor, items, opts) {
  const list = h('div.menu', { role: 'menu' }, items.filter(Boolean).map((it) => (it === '-' ? h('hr') : h(`button${it.danger ? '.danger' : ''}`, {
    type: 'button', role: 'menuitem', disabled: it.disabled,
    onclick: () => { closeMenu(); anchor.focus?.(); it.run(); },
  }, it.icon && icon(it.icon, 18), h('span', {}, it.label, it.sub && h('small', {}, it.sub)), it.key && h('kbd', {}, it.key)))));
  list.addEventListener('keydown', (e) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const b = [...list.querySelectorAll('button:not(:disabled)')], i = b.indexOf(document.activeElement);
    b[(i + d + b.length) % b.length].focus();
  });
  if (popover(anchor, list, opts) instanceof Element) list.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target) && !menuOwner?.contains(e.target)) closeMenu(); }, true);
addEventListener('resize', closeMenu);

export function toast(message, { action, run, tone = '' } = {}) {
  const host = $('#toasts');
  const el = h(`div.toast${tone ? `.${tone}` : ''}`, { role: 'status' }, h('span', {}, message), action && h('button', { type: 'button', onclick: () => { run(); el.remove(); } }, action));
  host.append(el);
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, action ? 7000 : 3200);
}

export function dialog(title, body, { cls = '', onclose, head } = {}) {
  const opener = document.activeElement;
  const d = h(`dialog.sheet${cls ? `.${cls}` : ''}`, { 'aria-label': title, tabIndex: -1 },
    h('header', {}, h('h2', {}, title), head, iconButton('x', 'Close', { onclick: () => d.close(), 'data-tip': null })), h('div.sheet-body', {}, body));
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { closeMenu(); d.remove(); onclose?.(); if (opener?.isConnected) opener.focus({ preventScroll: true }); });
  document.body.append(d);
  d.showModal(); d.focus();
  return d;
}
export function download(name, content, type = 'text/plain') {
  const url = content.startsWith?.('data:') ? content : URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  if (!url.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copy(textValue) {
  try { await navigator.clipboard.writeText(textValue); return true; } catch {
    const t = h('textarea', { value: textValue, style: { position: 'fixed', opacity: 0 } });
    (document.querySelector('dialog[open]') || document.body).append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}
