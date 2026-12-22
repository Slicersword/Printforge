// Joints and mechanical parts for designing: dovetails, a print-in-place hinge, brackets, hooks, a gear rack, threaded
// holes and keyhole slots. The ideas come from open CAD projects (BOSL2, Genstrio, Extrudo); the code is new (MIT).
// Each one is a normal library shape, so its sizes stay editable and holes cut when you merge them with a solid.
import { defineShape, poly, METRIC, ICONS } from './shapes.js';
import { threadRod } from './generators.js';

const n = (key, label, def, min, max, step = 1, unit = 'mm') => ({ key, label, type: 'num', def, min, max, step, unit });
const int = (key, label, def, min, max) => ({ key, label, type: 'int', def, min, max, step: 1, unit: '' });
const sel = (key, label, def, options) => ({ key, label, type: 'select', def, options });
const bool = (key, label, def) => ({ key, label, type: 'bool', def });
const CATEGORY = 'Joints & mechanical';
const SCREWS = ['M3', 'M4', 'M5', 'M6'];

Object.assign(ICONS, {
  dovetail: '<path d="M3 19h18v-6h-6l3-8H6l3 8H3z"/>',
  dovesocket: '<path d="M3 4h18v16h-6l3-9H6l3 9H3z"/>',
  hinge: '<rect x="3" y="5" width="7" height="14" rx="1"/><rect x="14" y="5" width="7" height="14" rx="1"/><path d="M12 3v18M10 8h4M10 12h4M10 16h4"/>',
  bracket: '<path d="M4 3h4v13h13v4H4z"/><path d="M8 7l9 9"/>',
  hook: '<path d="M5 3v18M5 14h8a4 4 0 0 0 4-4V8"/>',
  rack: '<path d="M2 19h20v-6l-2-5h-2l-2 5h-2l-2-5h-2l-2 5H8L6 8H4l-2 5z"/>',
  taphole: '<circle cx="12" cy="12" r="8.5"/><path d="M12 6a6 6 0 1 1-6 6"/><circle cx="12" cy="12" r="3"/>',
  keyhole: '<circle cx="12" cy="16" r="4.5"/><path d="M10 12V5a2 2 0 0 1 4 0v7"/>',
});

/** A screw hole along +z through a plate of thickness t, countersunk at the top face. */
function screw(K, size, t) {
  const m = METRIC[size]; const r = m.clear / 2; const ch = Math.max(0, Math.min(m.csk / 2 - r, t - 0.6));
  const hole = K.Manifold.cylinder(t + 2, r, r, 32).translate([0, 0, -1]);
  return ch > 0 ? hole.add(K.Manifold.cylinder(ch + 0.01, r, r + ch, 32).translate([0, 0, t - ch])) : hole;
}

// ---------------------------------------------------------------- dovetail
function dovetail(K, p, root) {
  const a = p.w / 2, b = a + p.depth * Math.tan(p.angle * Math.PI / 180);
  return poly(K, [[-a, -root], [a, -root], [a, 0], [b, p.depth], [-b, p.depth], [-a, 0]]);
}
const DOVE = [n('w', 'Neck width', 10, 2, 200, 0.5), n('depth', 'Depth', 5, 1, 100, 0.5), n('angle', 'Side angle', 15, 5, 30, 1, '°'), n('len', 'Length (slide direction)', 20, 2, 500)];
defineShape('dovetail', {
  label: 'Dovetail', category: CATEGORY, icon: 'dovetail',
  note: 'The sliding half of a dovetail joint. Sink the 1 mm root into your part and merge. Cut the other part with a Dovetail socket of the same sizes. Prints upright without supports.',
  params: DOVE, build: (p, K) => dovetail(K, p, 1).extrude(p.len),
});
defineShape('dovesocket', {
  label: 'Dovetail socket', category: CATEGORY, icon: 'dovesocket', hole: true,
  note: 'The slot for a Dovetail of the same sizes, with clearance. Let the narrow end stick out of the part’s face, then select both and merge to cut.',
  params: [...DOVE, n('fit', 'Clearance (each side)', 0.2, 0, 1, 0.05)],
  build: (p, K) => { const s = dovetail(K, p, 2); return (p.fit > 0 ? s.offset(p.fit, 'Miter', 4) : s).extrude(p.len); },
});

// ---------------------------------------------------------------- print-in-place hinge
// The barrel runs along X. Knuckles alternate between the two leaves; cones on one leaf sit in sockets in the other,
// with 45° sides so they print without supports. The leaves are separate solids that can't slide apart.
defineShape('hinge', {
  label: 'Hinge', category: CATEGORY, icon: 'hinge',
  note: 'Prints flat, already assembled: no pin and no supports. Free it by bending gently after it cools. If it sticks, raise the clearance. Print a short test first, as the right clearance depends on your printer.',
  params: [n('len', 'Length', 50, 15, 300), n('leaf', 'Leaf width', 20, 8, 150), n('t', 'Leaf thickness', 3, 1.2, 12, 0.2), n('dia', 'Barrel diameter', 8, 6, 30, 0.5), sel('knuckles', 'Knuckles', '5', ['3', '5', '7', '9']),
    n('gap', 'Clearance', 0.35, 0.15, 1, 0.05), bool('holes', 'Screw holes', true), sel('size', 'Screw', 'M3', SCREWS)],
  build: (p, K) => {
    const M = K.Manifold; const N = +p.knuckles, g = p.gap, R = p.dia / 2, t = Math.min(p.t, R), L = p.len;
    const kl = (L - (N - 1) * g) / N; const rc = R - 1.2; const hc = Math.min(rc - 0.4, (kl - 1.2) / 2);
    if (hc < 1.2) throw new Error('The knuckles are too short for this hinge. Make it longer, or use fewer knuckles.');
    const alongX = (len, r1, r2, x) => M.cylinder(len, r1, r2, 48).rotate([0, 90, 0]).translate([x, 0, R]);
    const c = g * Math.SQRT2; // widens the socket so the gap measured square to the cone is g
    const leaves = [-1, 1].map((side) => {
      const y0 = side < 0 ? -(R + g + p.leaf) : R + g; const parts = [M.cube([L, p.leaf, t]).translate([-L / 2, y0, 0])]; const cuts = [];
      for (let i = side < 0 ? 0 : 1; i < N; i += 2) {
        const x0 = -L / 2 + i * (kl + g), x1 = x0 + kl; const web = R + g + 0.5;
        parts.push(alongX(kl, R, R, x0), M.cube([kl, web, t]).translate([x0, side < 0 ? -web : 0, 0]));
        if (side < 0) { // cones, only where there is a neighbour
          if (i + 1 < N) parts.push(alongX(hc + 0.01, rc + 0.01, rc - hc, x1 - 0.01));
          if (i > 0) parts.push(alongX(hc + 0.01, rc - hc, rc + 0.01, x0 - hc));
        } else { // sockets: the same cone, moved out by the clearance
          const big = rc - g + c, small = big - hc;
          cuts.push(alongX(hc, big, small, x0), alongX(hc, small, big, x1 - hc), alongX(0.02, big, big, x0 - 0.01), alongX(0.02, big, big, x1 - 0.01));
        }
      }
      if (p.holes) for (const x of [-L / 4, L / 4]) cuts.push(screw(K, p.size, t).translate([x, y0 + p.leaf / 2, 0]));
      const leaf = M.union(parts); return cuts.length ? leaf.subtract(M.union(cuts)) : leaf;
    });
    return M.union(leaves);
  },
});

// ---------------------------------------------------------------- brackets and hooks
defineShape('bracket', {
  label: 'Corner bracket', category: CATEGORY, icon: 'bracket',
  note: 'A 90° bracket with screw holes and side ribs. Lay it on its side to print, so the layers run around the corner and it is much stronger.',
  params: [n('a', 'Base length', 40, 10, 300), n('b', 'Upright length', 40, 10, 300), n('w', 'Width', 24, 8, 200), n('t', 'Thickness', 4, 1.6, 20, 0.2), n('rib', 'Rib thickness (0 = none)', 3, 0, 20, 0.5), int('holes', 'Holes per side', 2, 0, 6), sel('size', 'Screw', 'M4', SCREWS)],
  build: (p, K) => {
    const M = K.Manifold; const { a, b, w, t } = p; const across = (cs, width) => cs.extrude(width).rotate([90, 0, 90]);
    if (t >= Math.min(a, b) - 4) throw new Error('The bracket is too thick for these lengths.');
    const parts = [across(poly(K, [[0, 0], [a, 0], [a, t], [t, t], [t, b], [0, b]]), w)];
    if (p.rib > 0) {
      const need = METRIC[p.size].csk + 2 * p.rib; if (p.holes > 0 && need > w) throw new Error(`The ribs cover the screw holes. Make the bracket at least ${Math.ceil(need)} mm wide, or the ribs thinner.`);
      const rib = across(poly(K, [[t - 0.1, t - 0.1], [a * 0.9, t - 0.1], [t - 0.1, b * 0.9]]), Math.min(p.rib, w / 2)); parts.push(rib, rib.translate([w - Math.min(p.rib, w / 2), 0, 0]));
    }
    const cuts = []; const hole = screw(K, p.size, t);
    for (let i = 0; i < p.holes; i++) { const f = (i + 0.5) / p.holes; cuts.push(hole.translate([w / 2, t + (a - t) * f, 0]), hole.rotate([-90, 0, 0]).translate([w / 2, 0, t + (b - t) * f])); }
    const body = M.union(parts); return cuts.length ? body.subtract(M.union(cuts)) : body;
  },
});
defineShape('wallhook', {
  label: 'Wall hook', category: CATEGORY, icon: 'hook',
  note: 'Lies on its side to print, so the layers run along the arm and it does not snap off. The back plate grows if the screws need more room above the tip.',
  params: [n('reach', 'Reach', 35, 10, 200), n('tip', 'Tip height', 8, 0, 100), n('bend', 'Bend radius', 10, 2, 80), n('th', 'Arm thickness', 7, 3, 30, 0.5), n('w', 'Width', 16, 6, 100), n('h', 'Back plate height', 65, 15, 300), n('t', 'Back plate thickness', 5, 2, 20, 0.5), int('holes', 'Screw holes', 2, 0, 3), sel('size', 'Screw', 'M4', SCREWS)],
  build: (p, K) => {
    const M = K.Manifold, CS = K.CrossSection; const r = p.th / 2, m = METRIC[p.size];
    if (p.holes > 0 && p.w < m.csk + 2) throw new Error(`Make the hook at least ${Math.ceil(m.csk + 2)} mm wide for ${p.size} screws.`);
    const bend = Math.min(p.bend, p.reach - p.t - 1); if (bend < 1) throw new Error('The reach is too short. Make it longer, or the back plate thinner.');
    const pts = [[p.t / 2, r], [p.reach - bend, r]];
    for (let i = 1; i <= 12; i++) { const q = -Math.PI / 2 + (i / 12) * Math.PI / 2; pts.push([p.reach - bend + Math.cos(q) * bend, r + bend + Math.sin(q) * bend]); }
    if (p.tip > 0) pts.push([p.reach, r + bend + p.tip]);
    const dot = (q) => CS.circle(r, 32).translate(q); const arm = []; for (let i = 0; i + 1 < pts.length; i++) arm.push(CS.hull([dot(pts[i]), dot(pts[i + 1])]));
    const lo = 2 * r + bend + p.tip + m.csk / 2 + 1, pitch = m.csk + 5; const H = p.holes > 0 ? Math.max(p.h, lo + (p.holes - 1) * pitch + m.csk / 2 + 2) : p.h;
    let body = CS.union([CS.square([p.t, H]), ...arm]).extrude(p.w); const hi = H - m.csk / 2 - 2;
    const hole = screw(K, p.size, p.t).rotate([0, 90, 0]); const cuts = [];
    for (let i = 0; i < p.holes; i++) cuts.push(hole.translate([0, p.holes === 1 ? (lo + hi) / 2 : lo + (hi - lo) * i / (p.holes - 1), p.w / 2]));
    if (cuts.length) body = body.subtract(M.union(cuts));
    return body;
  },
});

// ---------------------------------------------------------------- gear rack, threaded hole, keyhole
defineShape('rack', {
  label: 'Gear rack', category: CATEGORY, icon: 'rack',
  note: 'Straight teeth that mesh with a straight Spur gear of the same module and pressure angle. One full gear turn moves the rack by π × module × gear teeth.',
  params: [n('module', 'Module (tooth size)', 2, 0.5, 10, 0.1, ''), int('teeth', 'Teeth', 15, 2, 150), n('h', 'Thickness', 8, 0.5, 200), n('base', 'Height below the teeth', 5, 1, 100, 0.5), n('pa', 'Pressure angle', 20, 14.5, 30, 0.5, '°'), n('backlash', 'Backlash', 0.1, 0, 1, 0.02)],
  build: (p, K) => {
    const m = p.module, pitch = Math.PI * m, k = Math.tan(p.pa * Math.PI / 180); const half = pitch / 4 - p.backlash / 2;
    const top = Math.max(0.05, half - m * k), foot = half + 1.25 * m * k; const L = p.teeth * pitch, y1 = p.base + 2.25 * m;
    const pts = [[0, 0], [L, 0], [L, p.base]];
    for (let i = p.teeth - 1; i >= 0; i--) { const x = (i + 0.5) * pitch; pts.push([x + foot, p.base], [x + top, y1], [x - top, y1], [x - foot, p.base]); }
    pts.push([0, p.base]); return poly(K, pts).extrude(p.h);
  },
});
const PITCH = { M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M16: 2, M20: 2.5, M24: 3 };
defineShape('taphole', {
  label: 'Threaded hole', category: CATEGORY, icon: 'taphole', hole: true,
  note: 'Cuts a real thread into your part. Fits the Bolt from the Parts tab in the same size. The widened end is the way in, so keep it at the surface. Print it upright.',
  params: [sel('size', 'Thread', 'M10', Object.keys(PITCH)), n('len', 'Depth', 15, 2, 200), n('fit', 'Thread clearance', 0.2, 0, 1, 0.05), bool('lead', 'Lead-in chamfer', true)],
  build: (p, K) => {
    const d = parseFloat(p.size.slice(1)), pitch = PITCH[p.size]; const rod = threadRod(K, d, pitch, p.len, true, p.fit); if (!p.lead) return rod;
    const c = Math.min(0.6 * pitch + 0.3, p.len / 2), r = d / 2 + p.fit + 0.3; return rod.add(K.Manifold.cylinder(c, r - c, r, 64).translate([0, 0, p.len - c]));
  },
});
defineShape('keyhole', {
  label: 'Keyhole slot', category: CATEGORY, icon: 'keyhole', hole: true,
  note: 'Hangs a part on a screw in the wall. Put the top of this shape level with the back face of your part. The round end goes at the bottom, so the part drops down onto the screw.',
  params: [n('head', 'Screw head diameter', 8, 3, 30, 0.5), n('shank', 'Screw shank diameter', 4, 1.5, 15, 0.5), n('slide', 'Slide length', 10, 3, 60), n('lip', 'Lip thickness', 2, 0.8, 10, 0.2), n('room', 'Room for the head', 3.5, 1, 20, 0.5), n('fit', 'Clearance', 0.5, 0, 2, 0.1)],
  build: (p, K) => {
    if (p.shank >= p.head) throw new Error('The screw head must be wider than the shank.');
    const CS = K.CrossSection; const R = (p.head + p.fit) / 2, r = (p.shank + p.fit) / 2; const run = (q) => CS.hull([CS.circle(q, 40), CS.circle(q, 40).translate([0, p.slide])]);
    return run(R).extrude(p.room).add(CS.circle(R, 40).add(run(r)).extrude(p.lip + 0.01).translate([0, 0, p.room - 0.01]));
  },
});
