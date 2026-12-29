// Field pages: read a position off the map, and link each numbered part to its row in the table.
const fmt = (v) => (Math.round(v * 10) / 10 || 0).toFixed(1).replace('-', '−');

for (const spot of document.querySelectorAll('.spot')) {
  const box = spot.querySelector('.map-box'), out = spot.querySelector('output');
  const mark = (i) => spot.querySelectorAll('[data-i]').forEach((el) => el.classList.toggle('on', el.dataset.i === i));
  const at = (e) => { const r = box.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width - 0.5) * 144, y: (0.5 - (e.clientY - r.top) / r.height) * 144 }; };
  let hold = 0;
  box.classList.add('live');
  out.setAttribute('aria-live', 'off');
  box.addEventListener('pointermove', (e) => { if (Date.now() > hold) { const p = at(e); out.textContent = `x ${fmt(p.x)}, y ${fmt(p.y)}`; } });
  box.addEventListener('pointerleave', () => { if (Date.now() > hold) out.textContent = ''; });
  box.addEventListener('click', async (e) => {
    const p = at(e), text = `${(Math.round(p.x * 10) / 10 || 0)}, ${(Math.round(p.y * 10) / 10 || 0)}`;
    hold = Date.now() + 1500;
    out.setAttribute('aria-live', 'polite');
    try { await navigator.clipboard.writeText(text); out.textContent = `Copied ${text}`; } catch { out.textContent = text; }
  });
  spot.querySelectorAll('tr[data-i]').forEach((row) => {
    row.addEventListener('pointerenter', () => mark(row.dataset.i));
    row.addEventListener('pointerleave', () => mark(''));
  });
}
