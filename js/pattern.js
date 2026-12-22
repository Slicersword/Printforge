// Pattern tool (P): repeat the selected parts or holes in a grid or around a circle.
import { h, row, numField } from './ui.js';
import { cloneObj } from './scene.js';
import { eulerMatrix, eulerFromMatrix, mul, transformPoint, fmt } from './math.js';

const MAX = 400;
const ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1" stroke-dasharray="2 1.6"/></svg>';

function openPattern(app) {
  const s = app.scene; const sel = s.selected(); const box = sel.length ? s.selectionBox(sel) : null;
  if (!box) { app.toast('Pattern: select the part or hole to repeat first.'); return; }
  const size = box.max.map((v, i) => v - box.min[i]); const mid = box.min.map((v, i) => (v + box.max[i]) / 2);
  const o = { type: 'grid', nx: 3, ny: 1, nz: 1, dx: Math.ceil(size[0]) + 5, dy: Math.ceil(size[1]) + 5, dz: Math.ceil(size[2]) + 5, count: 6, angle: 360, cx: 0, cy: 0, turn: true };
  const form = h('div', { class: 'mold-form' }), info = h('p', { class: 'note' });
  const num = (label, key, opts, unit) => row(label, numField(o[key], (v) => { o[key] = v; tell(); }, opts), unit);
  const count = () => (o.type === 'grid' ? o.nx * o.ny * o.nz : o.count);
  const radius = () => Math.hypot(mid[0] - o.cx, mid[1] - o.cy);
  const problem = () => (count() < 2 ? 'Set at least 2 copies.' : count() * sel.length > MAX ? `That makes ${count() * sel.length} objects. The limit is ${MAX}.`
    : o.type === 'ring' && radius() < 0.5 ? 'The selection sits on the centre of the circle. Move it away first, or change the centre.' : '');
  const tell = () => { info.textContent = problem() || (o.type === 'ring' ? `${o.count} in total, on a circle of radius ${fmt(radius(), 1)} mm.` : `${count()} in total, including the original.`); };
  const pos = { min: 1, max: 100, int: true };
  const render = () => {
    form.replaceChildren(...(o.type === 'grid'
      ? [num('Across (X)', 'nx', pos), num('Spacing X', 'dx', {}, 'mm'), num('Deep (Y)', 'ny', pos), num('Spacing Y', 'dy', {}, 'mm'), num('High (Z)', 'nz', pos), num('Spacing Z', 'dz', {}, 'mm'), h('p', { class: 'note' }, 'Spacing is measured from centre to centre. Use a minus value to go the other way.')]
      : [num('How many', 'count', { min: 2, max: 200, int: true }), num('Angle to fill', 'angle', { min: -360, max: 360, step: 15 }, '°'), num('Centre X', 'cx', {}, 'mm'), num('Centre Y', 'cy', {}, 'mm'),
        row('Turn each copy', h('input', { type: 'checkbox', checked: o.turn, style: { justifySelf: 'end' }, onchange: (e) => { o.turn = e.target.checked; } })), h('p', { class: 'note' }, 'The middle of the plate is 0, 0.')]));
    tell();
  };
  const kinds = h('div', { class: 'seg' }, ...[['grid', 'Grid'], ['ring', 'Circle']].map(([v, l]) => h('button', { 'aria-pressed': String(o.type === v), onclick: (e) => { o.type = v; [...e.target.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.target))); render(); } }, l)));

  const make = () => {
    if (problem()) { tell(); return; }
    const copies = [];
    s.edit('pattern', () => {
      if (o.type === 'grid') {
        for (let k = 0; k < o.nz; k++) for (let j = 0; j < o.ny; j++) for (let i = 0; i < o.nx; i++) {
          if (!i && !j && !k) continue;
          for (const x of sel) { const c = cloneObj(x); c.pos = [x.pos[0] + i * o.dx, x.pos[1] + j * o.dy, x.pos[2] + k * o.dz]; copies.push(c); }
        }
      } else {
        const step = Math.abs(o.angle) >= 360 ? o.angle / o.count : o.angle / (o.count - 1); // a full circle doesn't repeat the first one
        for (let i = 1; i < o.count; i++) {
          const R = eulerMatrix([0, 0, step * i]); const m = transformPoint(R, [mid[0] - o.cx, mid[1] - o.cy, 0]);
          for (const x of sel) {
            const c = cloneObj(x);
            if (o.turn) { const q = transformPoint(R, [x.pos[0] - o.cx, x.pos[1] - o.cy, 0]); c.pos = [o.cx + q[0], o.cy + q[1], x.pos[2]]; c.rot = eulerFromMatrix(mul(R, eulerMatrix(x.rot))); }
            else c.pos = [x.pos[0] + o.cx + m[0] - mid[0], x.pos[1] + o.cy + m[1] - mid[1], x.pos[2]];
            copies.push(c);
          }
        }
      }
      s.objects.push(...copies); s.selection = new Set([...sel, ...copies].map((x) => x.id));
    });
    s.emit('select'); d.close(); app.view.fit(); app.toast(`Pattern made: ${count()} in total. Undo (Ctrl+Z) removes the copies.`, 3500);
  };
  const d = app.modal(`Pattern: ${sel.length === 1 ? sel[0].name : `${sel.length} objects`}`, h('div', { class: 'maker-side' }, kinds, form, info),
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: make }, 'Make pattern')));
  d.classList.add('small-modal'); d.addEventListener('close', () => d.classList.remove('small-modal'), { once: true });
  render();
}

export function install(app) {
  app.openPattern = () => openPattern(app);
  app.addAction({ label: 'Pattern: repeat in a grid or circle', group: 'Edit', keys: 'P', run: app.openPattern });
  document.getElementById('gizmobar')?.append(h('button', { title: 'Repeat the selection in a grid or around a circle (P)', 'aria-label': 'Pattern (P)', html: `${ICON}<span>Pattern</span><kbd>P</kbd>`, onclick: app.openPattern }));
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'p' || e.ctrlKey || e.metaKey || e.altKey || app.mode !== 'design') return;
    if (e.target.matches?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    e.preventDefault(); openPattern(app);
  });
}
