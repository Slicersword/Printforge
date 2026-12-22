// Enclosure Pro: a printable electronics enclosure with a screwed or snap-fit lid, a waterproof seal channel, PCB standoffs,
// wall-mount ears, a DIN rail clip, cable clamps, inner walls and openings on every face.
//
// This is a port to PrintForge (Manifold) of the enclosure geometry in Easy Enclosure by Bruce Borrett,
// version 1.6.5: https://github.com/bruceborrett/easy-enclosure  (MIT licence, Copyright (c) 2023 Bruce Borrett).
// The licence text is in THIRD-PARTY-NOTICES.md. The original is TypeScript on JSCAD; this is JavaScript on Manifold,
// with additions: screw sizes from the library's metric table, board templates, connector presets and an editor.
import { registerKind } from './kernel.js';
import { GENERATORS } from './generators.js';
import { poly, METRIC } from './shapes.js';
import { h, numField } from './ui.js';
import { uid } from './scene.js';

const n = (key, label, def, min, max, step = 1, unit = 'mm') => ({ key, label, type: 'num', def, min, max, step, unit });
const sel = (key, label, def, options) => ({ key, label, type: 'select', def, options });
const bool = (key, label, def) => ({ key, label, type: 'bool', def });
const SEG = 40, TOL = 0.2, OVERCUT = 1, ENGAGE = 0.6, SC = 2, RW = 2, FL = 2;
const clone = (v) => JSON.parse(JSON.stringify(v));
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const SELF_TAP = { M2: 1.7, 'M2.5': 2.1, M3: 2.6, M4: 3.4, M5: 4.3, M6: 5.1, M8: 6.9 };

// ---------------------------------------------------------------- default lists (edited in the editor)
const hole = (o) => ({ shape: 'circle', surface: 'front', diameter: 8, width: 10, length: 10, flatWidth: 7, rotation: 0, x: 0, y: 0, ...o });
const mount = (o) => ({ surface: 'bottom', x: 0, y: 0, height: 5, outerDiameter: 6, screwDiameter: 2.2, chamfer: true, ...o });
const DEF_HOLES = [hole({ surface: 'front', diameter: 12.5 }), hole({ shape: 'rectangle', surface: 'back', width: 40, length: 6 }), hole({ shape: 'square', surface: 'top', width: 30 })];
const DEF_MOUNTS = [[30, 24], [-30, 24], [-30, -24], [30, -24]].map(([x, y]) => mount({ x, y }));
const NEW_WALL = { x: 0, y: 0, height: 10, length: 25, thickness: 2, rotation: 0 };
const NEW_CLAMP = { surface: 'bottom', x: 0, y: 0, length: 15, wallHeight: 5, wallThickness: 5, mountScrewDiameter: 2, mountOuterDiameter: 6, mountHeight: 8, rotation: 0, topHeight: 2.5, topScrewDiameter: 2.6, ridges: true, ridgeCount: 2 };

// ---------------------------------------------------------------- parameters
const hasScrews = (q) => q.lidMode === 'screws' || q.lidMode === 'both';
const hasSnap = (q) => q.lidMode === 'snap' || q.lidMode === 'both';
const PARAMS = [
  n('width', 'Width (X)', 100, 20, 400), n('length', 'Length (Y)', 80, 20, 400), n('height', 'Base height', 30, 8, 300),
  n('wall', 'Wall', 1.6, 0.8, 8, 0.1), n('floor', 'Floor', 2, 0.8, 10, 0.2), n('roof', 'Lid thickness', 2.4, 0.8, 10, 0.2), n('cornerRadius', 'Corner radius', 4, 0.6, 30, 0.5),
  sel('lidMode', 'Lid fastening', 'screws', [['screws', 'Corner screws'], ['snap', 'Snap-fit clips (no screws)'], ['both', 'Screws and snap-fit clips'], ['push', 'Push-fit lip only']]),
  n('insertThickness', 'Lid lip thickness', 2, 1, 6, 0.2), n('insertHeight', 'Lid lip height', 4, 2, 15, 0.5), n('insertClearance', 'Lid fit clearance', 0.1, 0, 0.6, 0.02),
  { ...sel('screw', 'Lid screw', 'M3', Object.keys(METRIC)), when: hasScrews },
  { ...sel('holeType', 'Screw hole in the base', 'blind', [['blind', 'Self-tapping (blind)'], ['insert', 'Heat-set insert (blind)'], ['nut-pocket', 'Hex nut pocket'], ['through', 'Through hole']]), when: hasScrews },
  { ...n('holeDepth', 'Blind hole depth', 10, 3, 40, 0.5), when: (q) => hasScrews(q) && (q.holeType === 'blind' || q.holeType === 'insert') },
  { ...sel('recess', 'Screw head in the lid', 'none', [['none', 'Plain hole'], ['counterbore', 'Counterbore (socket head)'], ['countersunk', 'Countersunk']]), when: hasScrews },
  { ...sel('snapPreset', 'Snap-fit clips', '4', [['4', '4 (two on each long side)'], ['6', '6 (adds one on each short side)'], ['8', '8 (two on every side)']]), when: hasSnap },
  { ...n('snapEnd', 'Clip position from the corner', 20, 5, 45, 1, '%'), when: hasSnap }, { ...n('snapWidth', 'Clip width', 8, 3, 30, 0.5), when: hasSnap },
  { ...n('snapDepth', 'Clip bump depth', 0.8, 0.3, 2, 0.1), when: hasSnap }, { ...n('snapHeight', 'Clip bump height', 1.2, 0.6, 3, 0.1), when: hasSnap }, { ...n('snapClr', 'Clip pocket clearance', 0.15, 0, 0.5, 0.05), when: hasSnap },
  bool('waterProof', 'Waterproof seal channel (print the seal in TPU)', false), { ...n('sealThickness', 'Seal thickness', 2, 1, 5, 0.5), when: (q) => q.waterProof },
  bool('wallMounts', 'Wall-mount ears', false), { ...sel('wallMountCount', 'Ears', '4', [['2', '2 (one on each side)'], ['4', '4 (corners)']]), when: (q) => q.wallMounts },
  { ...sel('wallScrew', 'Wall screw', 'M4', ['M3', 'M4', 'M5', 'M6']), when: (q) => q.wallMounts || q.dinRail },
  bool('dinRail', 'DIN rail clips (35 mm rail)', false), { ...sel('dinOrientation', 'Rail runs', 'horizontal', [['horizontal', 'Along the length'], ['vertical', 'Across the width']]), when: (q) => q.dinRail },
  { ...n('dinWidth', 'Clip width', 15, 10, 40, 1), when: (q) => q.dinRail }, { ...sel('dinScrew', 'Clip screw', 'M4', ['M3', 'M4', 'M5']), when: (q) => q.dinRail },
  n('baseBedChamfer', 'Base bed chamfer (against elephant foot)', 0.6, 0, 2, 0.1), n('lidBedChamfer', 'Lid bed chamfer', 0.6, 0, 2, 0.1), n('lidTopChamfer', 'Lid lip top chamfer', 0.4, 0, 1.5, 0.1),
  sel('layout', 'Show', 'assembled', [['assembled', 'Assembled'], ['separate', 'Separate parts (to print)']]),
  sel('part', 'This object is the', 'base', [['base', 'Base'], ['lid', 'Lid'], ['extras', 'Extras (seal, DIN clips, clamp straps)']]),
];

/** Working values from the parameters and the lists (the lists fall back to the defaults when never edited). */
function norm(p) {
  const q = { ...p }; const s = METRIC[p.screw] || METRIC.M3;
  q.holes = p.holes ?? clone(DEF_HOLES); q.pcbMounts = p.pcbMounts ?? clone(DEF_MOUNTS); q.internalWalls = p.internalWalls ?? []; q.cableClamps = p.cableClamps ?? [];
  q.lidScrews = hasScrews(p); q.snapOn = hasSnap(p);
  q.cornerRadius = clampN(p.cornerRadius, 0.6, Math.max(0.6, Math.min(p.width, p.length) / 2 - 1));
  q.lidScrewDiameter = s.clear;
  q.baseLidScrewDiameter = p.holeType === 'blind' ? (SELF_TAP[p.screw] ?? s.clear * 0.85) : p.holeType === 'insert' ? s.insert : s.clear;
  q.blind = p.holeType === 'blind' || p.holeType === 'insert';
  q.nutW = s.af + 0.3; q.nutD = s.nutH + 0.4;
  q.recessOn = q.lidScrews && !!p.recess && p.recess !== 'none'; q.recessDia = p.recess === 'countersunk' ? s.csk : s.head + 0.4; q.recessDepth = s.headH;
  q.wallMountD = (METRIC[p.wallScrew] || METRIC.M4).clear; q.dinScrewD = (METRIC[p.dinScrew] || METRIC.M4).clear;
  q.wallMountCount = +p.wallMountCount || 4; q.snapPreset = +p.snapPreset || 4;
  q.innerWall = p.waterProof ? p.wall * 2 + p.insertClearance * 2 + p.insertThickness : p.wall;
  q.baseFloor = q.lidScrews ? p.floor : q.innerWall;
  return q;
}
function screwOffset(q) {
  const nut = q.lidScrews && q.holeType === 'nut-pocket' ? (q.nutW / Math.sqrt(3)) * 2 : 0; const rec = q.recessOn ? q.recessDia : 0;
  return Math.max(q.baseLidScrewDiameter, q.lidScrewDiameter, nut, rec) / 2 + q.cornerRadius / 4 + q.wall / 2;
}
function validate(q) {
  const iw = q.innerWall; const room = Math.min(q.width - 2 * iw, q.length - 2 * iw);
  if (room < 12) throw new Error('The walls leave almost no room inside. Make the box bigger or the walls thinner.');
  if (q.height <= q.baseFloor + q.insertHeight + 4) throw new Error('The box is too low for the lid lip. Raise the base height or lower the lip.');
  if (2 * screwOffset(q) + 2 > room) throw new Error('The corner screws do not fit this box. Make it bigger, or use a smaller screw.');
  if (q.recessOn && q.recess === 'counterbore' && q.roof < Math.min(q.recessDepth, 99) + 0.8) throw new Error(`The lid is too thin for the screw head recess. Make the lid at least ${(q.recessDepth + 0.8).toFixed(1)} mm thick, or use a countersunk or plain hole.`);
}

// ---------------------------------------------------------------- 2D and basic solids (corner of the box at 0, 0)
const circ = (K, r, s = SEG) => K.CrossSection.circle(r, s);
function rcRaw(K, l, w, r, s = SEG) { const c = circ(K, r, s); return K.CrossSection.hull([c.translate([r, r]), c.translate([l - r, r]), c.translate([r, w - r]), c.translate([l - r, w - r])]); }
const rc2 = (K, l, w, r, s = SEG) => rcRaw(K, l, w, Math.max(0.05, Math.min(r, l / 2, w / 2)), s);
const rcube = (K, l, w, hh, r) => rc2(K, l, w, r).extrude(hh);
const rframe = (K, l, w, t, r) => rc2(K, l, w, r).subtract(rc2(K, l - 2 * t, w - 2 * t, r).translate([t, t]));
function hollow(K, l, w, hh, t, r) { return rcube(K, l, w, hh, r).subtract(rcube(K, l - 2 * t, w - 2 * t, hh, r).translate([t, t, t])); }
// the cavity outline with a round post at every corner for the lid screws
function clover2(K, l, w, r, s = SEG) {
  if (2 * r + 0.5 > Math.min(l, w)) throw new Error('The box is too small for the corner screws.');
  const CS = K.CrossSection; const sq = rcRaw(K, r, r, r, s); let a = rcRaw(K, l, w, r, s);
  for (const [x, y] of [[0, 0], [l - r, 0], [0, w - r], [l - r, w - r]]) a = a.subtract(sq.translate([x, y]));
  const rcn = CS.square([2 * r, 2 * r], true).subtract(sq.translate([r, r])).subtract(CS.square([2 * r, 2 * r], true).translate([2 * r, 0]));
  for (const [x, y, ang] of [[0, 2 * r, 0], [2 * r, 0, 0], [l, 2 * r, 90], [l - 2 * r, 0, 90], [l, w - 2 * r, 180], [l - 2 * r, w, 180], [0, w - 2 * r, 270], [2 * r, w, 270]]) a = a.subtract(rcn.rotate(ang).translate([x, y]));
  return a;
}
const cloverFrame = (K, l, w, t, r) => clover2(K, l, w, r).subtract(clover2(K, l - 2 * t, w - 2 * t, r).translate([t, t]));
const cyl = (K, r, z0, z1, x = 0, y = 0, seg = SEG) => K.Manifold.cylinder(z1 - z0, r, r, seg).translate([x, y, z0]);
const cub = (K, sx, sy, sz, cx, cy, cz) => K.Manifold.cube([sx, sy, sz], true).translate([cx, cy, cz]);
const uni = (K, list) => (list.length === 1 ? list[0] : K.Manifold.union(list));
const cornersAt = (o, W, L) => [[o, o], [W - o, o], [o, L - o], [W - o, L - o]];

// ---------------------------------------------------------------- chamfers
function bottomChamfer(K, l, w, c, r) {
  const eps = 0.01; const cc = Math.max(Math.min(c, r * 0.9, l / 2 - 0.5, w / 2 - 0.5), 0); if (cc <= 0) return null;
  const bot = rc2(K, l - cc * 2, w - cc * 2, Math.max(r - cc, 0.1)).extrude(eps).translate([cc, cc, 0]); const top = rcube(K, l, w, eps, r).translate([0, 0, cc - eps]);
  return rcube(K, l, w, cc, r).subtract(K.Manifold.hull([bot, top]));
}
// shear every direction and intersect: keeps concave scallops that a hull would bridge over
function topChamfer(K, l, w, c, topZ, outline) {
  const cc = Math.max(Math.min(c, topZ * 0.9, l / 2 - 0.5, w / 2 - 0.5), 0); if (cc <= 0) return null;
  const slab = outline(l, w, cc); const dirs = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const ux = Math.cos(a), uy = Math.sin(a); dirs.push(slab.transform([1, 0, 0, 0, 0, 1, 0, 0, -ux, -uy, 1, 0, 0, 0, 0, 1])); }
  return slab.subtract(K.Manifold.intersection(dirs)).translate([0, 0, topZ - cc]);
}
function chamferSolidBottom(K, solid, c) {
  if (c <= 0) return solid; const M = K.Manifold; const eps = 0.01; const b = solid.boundingBox(); const l = b.max[0] - b.min[0], w = b.max[1] - b.min[1];
  const cc = Math.max(Math.min(c, l / 2 - 0.5, w / 2 - 0.5), 0); if (cc <= 0) return solid;
  const slab = cub(K, l, w, cc, l / 2, w / 2, cc / 2); const bi = cub(K, Math.max(l - cc * 2, eps), Math.max(w - cc * 2, eps), eps, l / 2, w / 2, eps / 2); const tf = cub(K, l, w, eps, l / 2, w / 2, cc - eps / 2);
  return solid.subtract(slab.subtract(M.hull([bi, tf])).translate([b.min[0], b.min[1], b.min[2]]));
}

// ---------------------------------------------------------------- lid screws
function screwCuts(K, L, W, height, off, dia, depth) {
  const blind = depth !== undefined && depth > 0; const eff = blind ? Math.min(depth, height) : 0;
  const z0 = blind ? height - eff : -TOL, z1 = height + TOL;
  return uni(K, cornersAt(off, W, L).map(([x, y]) => cyl(K, dia / 2, z0, z1, x, y)));
}
function nutPockets(K, L, W, off, nutW, nutD) {
  const r = nutW / Math.sqrt(3); return uni(K, cornersAt(off, W, L).map(([x, y]) => cyl(K, r, -TOL, nutD, x, y, 6)));
}
function recesses(K, q, off) {
  const M = K.Manifold; const list = [];
  for (const [x, y] of cornersAt(off, q.width, q.length)) {
    if (q.recess === 'counterbore') { const d = Math.max(0.2, Math.min(q.recessDepth, q.roof - 0.4)); list.push(cyl(K, q.recessDia / 2, -TOL, d, x, y)); }
    else { const cone = (q.recessDia - q.lidScrewDiameter) / 2; list.push(M.cylinder(cone + TOL, q.recessDia / 2 + TOL, q.lidScrewDiameter / 2, SEG).translate([x, y, -TOL])); }
  }
  return uni(K, list);
}

// ---------------------------------------------------------------- openings
function holesCut(K, q, surfaces) {
  const M = K.Manifold; const out = []; const tw = q.insertThickness + q.insertClearance * 2 + q.wall * 2;
  for (const hl of q.holes) {
    const sf = hl.surface; if (!surfaces.includes(sf)) continue;
    const hx = hl.x || 0, hy = hl.y || 0; const circle = hl.shape === 'circle'; let x, y, z, rot, dep = tw + OVERCUT * 2;
    if (sf === 'front') { y = q.length - tw / 2; x = q.width / 2 - hy; z = q.height / 2 + hx; rot = [90, 0, 0]; }
    else if (sf === 'back') { y = tw / 2; x = q.width / 2 - hy; z = q.height / 2 + hx; rot = [90, 0, 0]; }
    else if (sf === 'right') { x = tw / 2; y = q.length / 2 - hy; z = q.height / 2 + hx; rot = circle ? [0, 90, 0] : [90, 0, 90]; }
    else if (sf === 'left') { x = q.width - tw / 2; y = q.length / 2 - hy; z = q.height / 2 + hx; rot = circle ? [0, 90, 0] : [90, 0, 90]; }
    else { y = q.length / 2 - hx; x = q.width / 2 - hy; rot = [0, 0, 0]; if (sf === 'top') { dep = q.roof + q.insertHeight + 0.2; z = dep / 2; } else { dep = q.baseFloor + OVERCUT * 2; z = q.baseFloor / 2; } }
    const box = (a, b) => M.cube([Math.max(0.2, a ?? 10), Math.max(0.2, b ?? 10), dep], true); const rod = (r) => M.cylinder(dep, r, r, SEG).translate([0, 0, -dep / 2]);
    let c;
    if (hl.shape === 'square') c = box(hl.width, hl.width);
    else if (hl.shape === 'rectangle') c = box(hl.width, hl.length);
    else if (circle) c = rod(Math.max(0.1, hl.diameter ?? 8) / 2);
    else { // double-D: a round hole with two flats
      const d = Math.max(0.1, hl.diameter ?? 8); const flat = hl.flatWidth > 0 ? Math.min(hl.flatWidth, d) : d * 0.9; c = rod(d / 2);
      if (flat < d) c = c.intersect(M.cube([d * 2, flat, dep + 2], true)); if (hl.rotation) c = c.rotate([0, 0, hl.rotation]);
    }
    out.push(c.rotate(rot).translate([x, y, z]));
  }
  return out.length ? uni(K, out) : null;
}

// ---------------------------------------------------------------- snap-fit clips
function snapPlacements(q) {
  const W = q.width, L = q.length; const p = q.snapEnd / 100; const a = q.wall + q.insertClearance; const margin = a + q.cornerRadius + q.snapWidth / 2 + 1;
  const wx = [{ wall: 'front', along: 'x', D: W }, { wall: 'back', along: 'x', D: W }]; const wy = [{ wall: 'left', along: 'y', D: L }, { wall: 'right', along: 'y', D: L }];
  const [longW, shortW] = W >= L ? [wx, wy] : [wy, wx]; const out = [];
  const add = (w, mode) => { const u0 = margin, u1 = w.D - margin, mid = (u0 + u1) / 2; out.push({ wall: w.wall, along: w.along, positions: mode === 'middle' || u1 <= u0 ? [mid] : [clampN(p * w.D, u0, u1), clampN(w.D - p * w.D, u0, u1)] }); };
  longW.forEach((w) => add(w, 'ends'));
  if (q.snapPreset === 6) shortW.forEach((w) => add(w, 'middle')); else if (q.snapPreset === 8) shortW.forEach((w) => add(w, 'ends'));
  return out;
}
function bead(K, depth, height, bw, along) {
  const b = K.Manifold.cylinder(bw, depth, depth, 24).translate([0, 0, -bw / 2]);
  return (along === 'x' ? b.rotate([0, 90, 0]) : b.rotate([90, 0, 0])).scale([1, 1, height / (2 * depth)]);
}
const snapDepthOf = (q) => Math.min(q.snapDepth, Math.max(0.2, q.wall * 0.8));
function lidBumps(K, q) {
  if (!q.snapOn) return null; const a = q.wall + q.insertClearance; const z = q.roof + q.insertHeight * ENGAGE; const eff = snapDepthOf(q); const parts = [];
  for (const { wall, along, positions } of snapPlacements(q)) for (const pos of positions) {
    const c = wall === 'front' ? [pos, q.length - a, z] : wall === 'back' ? [pos, a, z] : wall === 'left' ? [q.width - a, pos, z] : [a, pos, z];
    parts.push(bead(K, eff, q.snapHeight, q.snapWidth, along).translate(c));
  }
  return parts.length ? uni(K, parts) : null;
}
function basePockets(K, q) {
  if (!q.snapOn) return null; const iw = q.innerWall; const z = q.height - q.insertHeight * ENGAGE; const eff = snapDepthOf(q);
  const clr = q.snapClr; const along = q.snapWidth + clr * 2, sz = q.snapHeight + clr * 2, groove = eff + clr, thru = groove + 0.5; const parts = [];
  for (const { wall, positions } of snapPlacements(q)) for (const pos of positions) {
    if (wall === 'front') parts.push(cub(K, along, thru, sz, pos, q.length - iw + groove / 2, z));
    else if (wall === 'back') parts.push(cub(K, along, thru, sz, pos, iw - groove / 2, z));
    else if (wall === 'left') parts.push(cub(K, thru, along, sz, q.width - iw + groove / 2, pos, z));
    else parts.push(cub(K, thru, along, sz, iw - groove / 2, pos, z));
  }
  return parts.length ? uni(K, parts) : null;
}

// ---------------------------------------------------------------- waterproof seal
const sealRelief = (q) => Math.min(screwOffset(q), q.insertThickness + q.insertClearance * 2 + q.wall);
function sealCutout(K, q) {
  return cloverFrame(K, q.width - q.wall * 2, q.length - q.wall * 2, q.insertThickness + q.insertClearance * 2, sealRelief(q))
    .extrude(q.insertHeight + q.sealThickness + q.insertClearance).translate([q.wall, q.wall, q.height - (q.insertHeight + q.sealThickness)]);
}
const sealPart = (K, q) => cloverFrame(K, q.width - q.wall * 2 - q.insertClearance * 2, q.length - q.wall * 2 - q.insertClearance * 2, q.insertThickness, sealRelief(q)).extrude(q.sealThickness);

// ---------------------------------------------------------------- wall-mount ears
function flange(K, d) {
  const M = K.Manifold; const ow = d + SC * 2 + RW * 2, iw = d + SC * 2;
  const outer = M.hull([M.cube([ow / 2, ow, ow], true), M.cylinder(ow, ow / 2, ow / 2, SEG).translate([-ow / 2, 0, -ow / 2])]);
  const inner = M.hull([M.cube([iw / 2, iw, iw], true), M.cylinder(iw, iw / 2, iw / 2, SEG).translate([-(iw / 2) - SC * 2, 0, -iw / 2])]);
  return outer.subtract(inner.translate([RW, 0, FL])).subtract(M.cube([ow * 2, ow * 2, ow * 2], true).rotate([0, 45, 0]).translate([-ow, 0, ow])).subtract(M.cylinder(ow, d / 2, d / 2, 32).translate([-ow / 2, 0, -ow / 2]));
}
function flanges(K, q) {
  const ow = q.wallMountD + SC * 2 + RW * 2; const cs = q.cornerRadius + ow / 2; const ys = q.wallMountCount === 2 ? [q.length / 2] : [cs, q.length - cs];
  let ear = flange(K, q.wallMountD); if (q.baseBedChamfer > 0) ear = chamferSolidBottom(K, ear, q.baseBedChamfer);
  const list = []; for (const y of ys) { list.push(ear.translate([-RW, y, ow / 2])); list.push(ear.mirror([1, 0, 0]).translate([q.width + RW, y, ow / 2])); }
  return uni(K, list);
}

// ---------------------------------------------------------------- DIN rail clip (35 mm rail)
function dinHoles(q) {
  const ow = q.wallMountD + SC * 2 + RW * 2; const cs = q.cornerRadius + ow / 2;
  if (q.dinOrientation === 'vertical') { const sp = q.width + 2 * RW + ow; return { positions: [-sp / 2, sp / 2], total: Math.max(50, sp + ow * 2) }; }
  if (q.wallMountCount === 2 || !q.wallMounts) return { positions: [0], total: Math.max(50, 40 + ow * 2) };
  const sp = Math.max(0, q.length - cs * 2); return { positions: [-sp / 2, 0, sp / 2], total: Math.max(50, sp + ow * 2) };
}
function dinClip(K, q) {
  const M = K.Manifold; const { positions, total } = dinHoles(q); const sd = q.dinScrewD;
  const mw = Math.max(10, q.dinWidth), cl = Math.max(total, 52), th = 16, tp = 4, depth = 7.8, half = 17.7;
  const cuts = [cub(K, mw + 4, half * 2, depth, 0, 0, depth / 2)];
  const fh = th - tp + 1; cuts.push(cub(K, mw + 4, 1.8, fh, 0, half + 3.2, fh / 2), cub(K, mw - 4, 3, 4, 0, half + 4.5, 2));
  cuts.push(M.cube([mw + 4, 3, 3], true).rotate([45, 0, 0]).translate([0, half, 0]));
  const span = (cl - 35) / 2;
  if (span > 12) { const pl = span - 8, ph = th - tp - 2; cuts.push(cub(K, mw - 4, pl, ph, 0, -half - 4 - pl / 2, ph / 2 + 1), cub(K, mw - 4, pl, ph, 0, half + 6 + pl / 2, ph / 2 + 1)); }
  for (const y of positions) { cuts.push(M.cylinder(th + 4, sd / 2, sd / 2, 32).translate([0, y, -2])); cuts.push(M.cylinder(th - tp, sd * 0.9, sd * 0.9, 6).translate([0, y, 0])); }
  const solid = M.union([cub(K, mw, cl, th, 0, 0, th / 2), cub(K, mw, 2.4, 2, 0, -half + 1.2, depth - 1), cub(K, mw, 1.8, 1.8, 0, half - 0.9, depth - 0.9)]);
  return solid.subtract(M.union(cuts));
}
function dinPair(K, q) {
  const mw = Math.max(10, q.dinWidth); const one = dinClip(K, q); const gap = 8;
  if (q.dinOrientation === 'vertical') { const s = one.rotate([0, 0, 90]); const o = (mw + gap) / 2; return K.Manifold.union([s.translate([0, o, 0]), s.translate([0, -o, 0])]); }
  const o = (mw + gap) / 2; return K.Manifold.union([one.translate([-o, 0, 0]), one.translate([o, 0, 0])]);
}

// ---------------------------------------------------------------- PCB standoffs, inner walls, cable clamps
function mountFillet(od, hh) { if (od <= 0 || hh <= 0) return 0; const prop = od / 3, mx = hh * 0.45; return mx < 0.2 || prop < 0.2 ? 0 : Math.min(prop, mx); }
function mountBody(K, m) {
  const hh = Math.max(0.5, m.height), ro = Math.max(m.outerDiameter / 2, 0.5), ri = Math.min(Math.max(0, m.screwDiameter / 2), ro - 0.2);
  const f = m.chamfer !== false ? mountFillet(m.outerDiameter, hh) : 0; const pts = [[ri, 0]];
  if (f > 0) { pts.push([ro + f, 0]); const cx = ro + f, cy = f; for (let i = 1; i < 8; i++) { const th = (3 * Math.PI) / 2 - (Math.PI / 2) * (i / 8); pts.push([cx + f * Math.cos(th), cy + f * Math.sin(th)]); } pts.push([ro, f]); } else pts.push([ro, 0]);
  pts.push([ro, hh], [ri, hh]);
  return poly(K, pts).revolve(32).translate([0, 0, -hh / 2]);
}
function placeMount(K, q, m, onLid) {
  const W = q.width, L = q.length; const body = mountBody(K, m); const hh = Math.max(0.5, m.height); const sf = m.surface ?? 'bottom';
  if (onLid) return body.translate([W / 2 - m.x, L / 2 - m.y, q.roof + hh / 2 - 0.01]);
  const iw = q.innerWall; const wx = W / 2 - m.x, wy = L / 2 - m.x, wz = q.height / 2 + m.y;
  if (sf === 'bottom') return body.translate([W / 2 - m.x, L / 2 - m.y, q.baseFloor + hh / 2 - 0.01]);
  if (sf === 'front') return body.rotate([-90, 0, 0]).translate([wx, L - iw - hh / 2 + 0.01, wz]);
  if (sf === 'back') return body.rotate([90, 0, 0]).translate([wx, iw + hh / 2 - 0.01, wz]);
  if (sf === 'right') return body.rotate([0, -90, 0]).translate([iw + hh / 2 - 0.01, wy, wz]);
  return body.rotate([0, 90, 0]).translate([W - iw - hh / 2 + 0.01, wy, wz]);
}
function clipTo(K, q, m, zTop) {
  const b = m.boundingBox(); const r = q.cornerRadius;
  if (b.min[0] >= r && b.max[0] <= q.width - r && b.min[1] >= r && b.max[1] <= q.length - r) return m;
  const res = rcube(K, q.width, q.length, zTop, q.cornerRadius).intersect(m); return res.isEmpty() ? null : res;
}
const mountsOn = (K, q, lid) => {
  const list = q.pcbMounts.filter((m) => ((m.surface ?? 'bottom') === 'top') === lid).map((m) => placeMount(K, q, m, lid)); if (!list.length) return null;
  return clipTo(K, q, uni(K, list), lid ? q.roof + 25 : q.height);
};
function innerWalls(K, q) {
  const list = q.internalWalls.map((w) => K.Manifold.cube([Math.max(0.4, w.thickness), Math.max(1, w.length), w.height + 0.01], true).rotate([0, 0, w.rotation || 0]).translate([q.width / 2 - w.x, q.length / 2 - w.y, q.baseFloor + w.height / 2 - 0.005]));
  return list.length ? uni(K, list) : null;
}
function clampBase(K, c) {
  const M = K.Manifold; const span = Math.max(c.length, c.mountOuterDiameter), ro = Math.max(c.mountOuterDiameter / 2, 1), rs = Math.min(Math.max(c.mountScrewDiameter / 2, 0.4), ro - 0.4);
  const ph = Math.max(c.mountHeight, 1), sh = Math.min(Math.max(c.wallHeight, 0.5), ph), t = Math.max(c.wallThickness, 1);
  const bodies = [cyl(K, ro, 0, ph, 0, -span / 2, 32), cyl(K, ro, 0, ph, 0, span / 2, 32), cub(K, t, span, sh, 0, 0, sh / 2)];
  if (c.ridges !== false && ph > sh) {
    const nr = clampN(c.ridgeCount ?? 2, 1, 4), inner = Math.max(1, span - ro * 2), rh = Math.min(0.6, (ph - sh) * 0.4), rw = Math.min(0.8, t / (nr * 2));
    for (let i = 0; i < nr; i++) bodies.push(cub(K, rw, inner, rh, nr === 1 ? 0 : -t / 2 + (t * (i + 0.5)) / nr, 0, sh + rh / 2));
  }
  return M.union(bodies).subtract(M.union([cyl(K, rs, -0.1, ph + 0.1, 0, -span / 2, 24), cyl(K, rs, -0.1, ph + 0.1, 0, span / 2, 24)]));
}
function clampTop(K, c) {
  const M = K.Manifold; const span = Math.max(c.length, c.mountOuterDiameter), ro = Math.max(c.mountOuterDiameter / 2, 1), rc = Math.min(Math.max(c.topScrewDiameter / 2, 0.5), ro - 0.4);
  const th = Math.max(c.topHeight, 0.8), t = Math.max(c.wallThickness, 1);
  const bodies = [cyl(K, ro, 0, th, 0, -span / 2, 32), cyl(K, ro, 0, th, 0, span / 2, 32), cub(K, t, span, th, 0, 0, th / 2)];
  if (c.ridges !== false) { const nr = clampN(c.ridgeCount ?? 2, 1, 4), inner = Math.max(1, span - ro * 2), rw = Math.min(0.8, t / (nr * 2)); for (let i = 0; i < nr; i++) bodies.push(cub(K, rw, inner, 0.5, nr === 1 ? 0 : -t / 2 + (t * (i + 0.5)) / nr, 0, th + 0.25)); }
  return M.union(bodies).subtract(M.union([cyl(K, rc, -1, th + 2, 0, -span / 2, 24), cyl(K, rc, -1, th + 2, 0, span / 2, 24)]));
}
function clampsOn(K, q, lid) {
  const list = q.cableClamps.filter((c) => (c.surface === 'top') === lid).map((c) => {
    const b = clampBase(K, c); const r = c.rotation ? b.rotate([0, 0, c.rotation]) : b;
    return r.translate([q.width / 2 - c.x, q.length / 2 - c.y, (lid ? q.roof : q.baseFloor) - 0.01]);
  });
  return list.length ? uni(K, list) : null;
}
function clampStraps(K, q) {
  const cs = q.cableClamps; const step = Math.max(12, Math.max(...cs.map((c) => Math.max(c.wallThickness, c.mountOuterDiameter))) + 6);
  return uni(K, cs.map((c, i) => clampTop(K, c).translate([(i - (cs.length - 1) / 2) * step, 0, 0])));
}

// ---------------------------------------------------------------- the parts
function buildBase(K, q) {
  const W = q.width, L = q.length, H = q.height, iw = q.innerWall; const body = [], cuts = [];
  if (q.lidScrews) {
    const off = screwOffset(q);
    body.push(rcube(K, W, L, H, q.cornerRadius).subtract(clover2(K, W - 2 * iw, L - 2 * iw, off).extrude(H).translate([iw, iw, q.floor])));
    cuts.push(screwCuts(K, L, W, H, off, q.baseLidScrewDiameter, q.blind ? Math.min(q.holeDepth, Math.max(0.5, H - q.floor)) : undefined));
    if (q.holeType === 'nut-pocket') cuts.push(nutPockets(K, L, W, off, q.nutW, q.nutD));
  } else body.push(hollow(K, W, L, H, iw, q.cornerRadius));
  if (q.wallMounts) body.push(flanges(K, q));
  if (q.waterProof) cuts.push(sealCutout(K, q));
  const hc = holesCut(K, q, ['front', 'back', 'left', 'right', 'bottom']); if (hc) cuts.push(hc);
  const sp = basePockets(K, q); if (sp) cuts.push(sp);
  let res = uni(K, body); if (cuts.length) res = res.subtract(uni(K, cuts));
  if (q.baseBedChamfer > 0) { const t = bottomChamfer(K, W, L, q.baseBedChamfer, q.cornerRadius); if (t) res = res.subtract(t); }
  for (const extra of [mountsOn(K, q, false), innerWalls(K, q), clampsOn(K, q, false)]) if (extra) res = res.add(extra);
  return res;
}
function buildLid(K, q) {
  const W = q.width, L = q.length; const inset = q.wall + q.insertClearance; const ents = [rcube(K, W, L, q.roof, q.cornerRadius)], cuts = [];
  const iw2 = W - 2 * inset, il2 = L - 2 * inset; const top = q.roof + q.insertHeight; let outline;
  if (q.lidScrews) {
    const off = screwOffset(q);
    ents.push(cloverFrame(K, iw2, il2, q.insertThickness, off).extrude(q.insertHeight).translate([inset, inset, q.roof]));
    cuts.push(screwCuts(K, L, W, top, off, q.lidScrewDiameter));
    if (q.recessOn) { const r = recesses(K, q, off); if (r) cuts.push(r); }
    outline = (l, w, hh) => clover2(K, l, w, off).extrude(hh);
  } else {
    ents.push(rframe(K, iw2, il2, q.insertThickness, q.cornerRadius).extrude(q.insertHeight).translate([inset, inset, q.roof]));
    outline = (l, w, hh) => rcube(K, l, w, hh, q.cornerRadius);
  }
  const hc = holesCut(K, q, ['top']); if (hc) cuts.push(hc);
  const bumps = lidBumps(K, q); if (bumps) ents.push(bumps);
  let res = uni(K, ents); if (cuts.length) res = res.subtract(uni(K, cuts));
  if (q.lidBedChamfer > 0) { const t = bottomChamfer(K, W, L, q.lidBedChamfer, q.cornerRadius); if (t) res = res.subtract(t); }
  const rim = q.lidTopChamfer <= 0 ? 0 : Math.min(q.lidTopChamfer, Math.max(Math.min(q.insertHeight * 0.9, q.insertThickness * 0.8), 0));
  if (rim > 0) { const t = topChamfer(K, iw2, il2, rim, top, outline); if (t) res = res.subtract(t.translate([inset, inset, 0])); }
  for (const extra of [mountsOn(K, q, true), clampsOn(K, q, true)]) if (extra) res = res.add(extra);
  return res;
}
function buildExtras(K, q) {
  const items = [];
  if (q.waterProof) items.push(sealPart(K, q)); if (q.dinRail) items.push(dinPair(K, q)); if (q.cableClamps.length) items.push(clampStraps(K, q));
  if (!items.length) throw new Error('Nothing to print here yet. Turn on Waterproof, DIN rail clips, or add cable clamps in the editor.');
  let x = q.layout === 'separate' ? 2 * q.width + 30 : q.width + 15; const out = [];
  for (const m of items) { const b = m.boundingBox(); out.push(m.translate([x - b.min[0], q.length / 2 - (b.min[1] + b.max[1]) / 2, -b.min[2]])); x += b.max[0] - b.min[0] + 10; }
  return uni(K, out);
}
function build(p, K) {
  const q = norm(p); validate(q); const sep = q.layout === 'separate'; const centre = (m) => m.translate([-q.width / 2, -q.length / 2, 0]);
  if (q.part === 'extras') return centre(buildExtras(K, q));
  if (q.part === 'lid') { const lid = buildLid(K, q); return centre(sep ? lid.translate([q.width + 15, 0, 0]) : lid.mirror([0, 0, 1]).translate([0, 0, q.height + q.roof])); }
  return centre(buildBase(K, q));
}

const ICON = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><rect x="4" y="12" width="24" height="15" rx="3"/><path d="M4 16h24"/><path d="M9 12V7h14v5"/><circle cx="9" cy="22" r="1.4"/><circle cx="23" cy="22" r="1.4"/><path d="M14 22h4"/></svg>';
const DEF = {
  label: 'Enclosure Pro', blurb: 'Box and lid for electronics: screws, snap-fit or push-fit lid, openings on every face, PCB standoffs, waterproof seal, wall ears, DIN rail and cable clamps.',
  icon: ICON, keepOrigin: true, editor: true, editorLabel: 'Openings, circuit board, walls and clamps...',
  multi: [['base', 'Base', '#16D8AA'], ['lid', 'Lid', '#F3F3F0']], params: PARAMS, build,
  note: (p) => {
    const q = norm(p); const iw = q.innerWall; const bits = [`Inside about ${Math.round(q.width - 2 * iw)} x ${Math.round(q.length - 2 * iw)} mm, ${Math.round(q.height - q.baseFloor - q.insertHeight)} mm clear under the lid lip.`];
    bits.push('Print the base upright and the lid roof-down, as shown under Separate parts. Add the seal, DIN clips and clamp straps as one more part with Edit.');
    if (q.wall < 1.2) bits.push('Thin walls: use at least two nozzle widths (about 0.9 mm) for strength.');
    if (q.waterProof) bits.push('Waterproof: print the seal in TPU, and the box in PETG for outdoor use. Supports are needed for the openings.');
    if (q.snapOn) bits.push('Snap-fit: the bump depth is limited to 80% of the wall. Test the fit on a small print first.');
    return bits.join(' ');
  },
};
registerKind('enclosurepro', DEF);
GENERATORS.push({ kind: 'enclosurepro', ...DEF });

// ---------------------------------------------------------------- the editor
const SURFACES = [['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Lid (top)'], ['bottom', 'Bottom']];
const SHAPES = [['circle', 'Round'], ['square', 'Square'], ['rectangle', 'Rectangle'], ['double-d', 'Double-D (two flats)']];
// starting sizes with some play, in mm: round ones are [name, 'circle', diameter], the rest [name, 'rectangle', width, height]
const PRESETS = [['USB-C', 'rectangle', 9.6, 3.8], ['Micro-USB', 'rectangle', 8.4, 3.4], ['USB-A', 'rectangle', 14, 6.6], ['USB-B', 'rectangle', 13.5, 12], ['HDMI', 'rectangle', 15, 5.6], ['Micro-HDMI', 'rectangle', 7.2, 3.6], ['RJ45 (Ethernet)', 'rectangle', 16.6, 14.2], ['SD card slot', 'rectangle', 25, 3], ['microSD slot', 'rectangle', 12, 2], ['Vent slot', 'rectangle', 30, 2],
  ['DC jack (8 mm)', 'circle', 8.2], ['LED 3 mm', 'circle', 3.2], ['LED 5 mm', 'circle', 5.2], ['Push button 6 mm', 'circle', 6.5], ['Antenna (SMA)', 'circle', 6.6], ['Cable gland M12', 'circle', 12.5], ['Cable gland M16', 'circle', 16.5], ['Cable gland M20', 'circle', 20.5]];
// board size (along X, along Y) and hole positions from the board centre; the board is turned half a turn in the box
const BOARDS = [
  { name: 'Raspberry Pi 3 / 4 / 5', w: 85, l: 56, od: 6, sd: 2.2, holes: [[-39, -24.5], [19, -24.5], [-39, 24.5], [19, 24.5]] },
  { name: 'Raspberry Pi Zero', w: 65, l: 30, od: 6, sd: 2.2, holes: [[-29, -11.5], [29, -11.5], [-29, 11.5], [29, 11.5]] },
  { name: 'Arduino Uno', w: 68.6, l: 53.3, od: 7, sd: 2.6, holes: [[-20.33, -24.11], [-19.06, 24.15], [31.74, -19.03], [31.74, 8.91]] },
];

function openEditor(app, o) {
  const q0 = norm(o.params);
  const w = { holes: clone(q0.holes), pcbMounts: clone(q0.pcbMounts), internalWalls: clone(q0.internalWalls), cableClamps: clone(q0.cableClamps) };
  let tab = 'holes', fit = null; const box = h('div', { class: 'ep-list' }); const tabs = h('div', { class: 'seg ep-tabs', role: 'group' });
  const TABS = [['holes', 'Openings'], ['pcbMounts', 'Circuit board'], ['internalWalls', 'Inner walls'], ['cableClamps', 'Cable clamps']];
  const fnum = (obj, key, label, opts = {}) => h('label', { class: 'ep-f' }, h('span', {}, label), numField(obj[key] ?? 0, (v) => { obj[key] = v; }, { step: 0.5, digits: 2, ...opts }));
  const fsel = (obj, key, label, options, redraw) => h('label', { class: 'ep-f' }, h('span', {}, label), h('select', { onchange: (e) => { obj[key] = e.target.value; if (redraw) render(); } }, ...options.map(([v, l]) => h('option', { value: v, selected: (obj[key] ?? options[0][0]) === v }, l))));
  const fchk = (obj, key, label) => h('label', { class: 'ep-f ep-chk' }, h('input', { type: 'checkbox', checked: obj[key] !== false && !!obj[key], onchange: (e) => { obj[key] = e.target.checked; } }), h('span', {}, label));
  const del = (list, i) => h('button', { class: 'btn danger ep-del', onclick: () => { list.splice(i, 1); render(); } }, 'Remove');
  const empty = (t) => h('p', { class: 'note' }, t);
  const bar = (...kids) => h('div', { class: 'ep-bar' }, ...kids);
  const addBtn = (label, fn) => h('button', { class: 'btn primary', onclick: () => { fn(); render(); } }, label);

  const holesTab = () => {
    const out = [bar(addBtn('+ Add an opening', () => w.holes.push(hole({}))), h('select', { 'aria-label': 'Add a connector', onchange: (e) => {
      const pr = PRESETS.find((x) => x[0] === e.target.value); if (!pr) return; w.holes.push(pr[1] === 'circle' ? hole({ diameter: pr[2] }) : hole({ shape: 'rectangle', width: pr[2], length: pr[3] })); render();
    } }, h('option', { value: '' }, '+ Add a connector...'), ...PRESETS.map((x) => h('option', { value: x[0] }, x[0]))))];
    out.push(h('p', { class: 'note' }, 'Position 0, 0 is the middle of the face. On the front, back, left and right faces the first number moves up (+) or down (-); on the lid and bottom it moves along the length. Sizes are starting values with a little play: check them against your part.'));
    if (!w.holes.length) out.push(empty('No openings yet.'));
    w.holes.forEach((x, i) => {
      const wall = !['top', 'bottom'].includes(x.surface);
      out.push(h('div', { class: 'ep-card' }, fsel(x, 'surface', 'Face', SURFACES, true), fsel(x, 'shape', 'Shape', SHAPES, true),
        ...(x.shape === 'circle' ? [fnum(x, 'diameter', 'Diameter')] : x.shape === 'square' ? [fnum(x, 'width', 'Size')] : x.shape === 'rectangle' ? [fnum(x, 'width', 'Width'), fnum(x, 'length', 'Height')] : [fnum(x, 'diameter', 'Diameter'), fnum(x, 'flatWidth', 'Width across flats'), fnum(x, 'rotation', 'Turn (deg)', { step: 15 })]),
        fnum(x, 'x', wall ? 'Up (+) / down (-)' : 'Along length'), fnum(x, 'y', wall ? 'Sideways' : 'Along width'), del(w.holes, i)));
    });
    return out;
  };
  const pcbTab = () => {
    const out = [bar(addBtn('+ Add a standoff', () => w.pcbMounts.push(mount({}))), h('select', { 'aria-label': 'Board pattern', onchange: (e) => {
      const b = BOARDS.find((x) => x.name === e.target.value); if (!b) return;
      w.pcbMounts = b.holes.map(([u, v]) => mount({ x: -u, y: -v, outerDiameter: b.od, screwDiameter: b.sd }));
      const off = screwOffset(q0); const pad = q0.lidScrews ? 4 * off : 4; fit = { w: Math.ceil(b.w + 2 * q0.innerWall + pad), l: Math.ceil(b.l + 2 * q0.innerWall + pad), name: b.name }; render();
    } }, h('option', { value: '' }, 'Use a board pattern...'), ...BOARDS.map((b) => h('option', { value: b.name }, b.name))))];
    if (fit) out.push(h('p', { class: 'note result' }, `${fit.name}: the standoffs follow its mounting holes. Applying also makes the box at least ${fit.w} x ${fit.l} mm, a starting size that leaves room for the corner posts. Check connector positions against your board.`));
    out.push(h('p', { class: 'note' }, 'Standoffs have a rounded root so they do not shear off at the first layer. Position 0, 0 is the middle of the face; on the walls the first number is the height above the middle.'));
    if (!w.pcbMounts.length) out.push(empty('No standoffs yet.'));
    w.pcbMounts.forEach((x, i) => out.push(h('div', { class: 'ep-card' }, fsel(x, 'surface', 'Face', [['bottom', 'Bottom'], ['top', 'Lid'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']]), fnum(x, 'x', 'Position X'), fnum(x, 'y', 'Position Y'),
      fnum(x, 'height', 'Height'), fnum(x, 'outerDiameter', 'Outer diameter'), fnum(x, 'screwDiameter', 'Hole diameter', { step: 0.1 }), fchk(x, 'chamfer', 'Rounded root'), del(w.pcbMounts, i))));
    return out;
  };
  const wallsTab = () => {
    const out = [bar(addBtn('+ Add an inner wall', () => w.internalWalls.push(clone(NEW_WALL))))];
    if (!w.internalWalls.length) out.push(empty('Inner walls split the box into compartments or hold parts in place.'));
    w.internalWalls.forEach((x, i) => out.push(h('div', { class: 'ep-card' }, fnum(x, 'x', 'Position X'), fnum(x, 'y', 'Position Y'), fnum(x, 'length', 'Length'), fnum(x, 'height', 'Height'), fnum(x, 'thickness', 'Thickness', { step: 0.2 }), fnum(x, 'rotation', 'Turn (deg)', { step: 15 }), del(w.internalWalls, i))));
    return out;
  };
  const clampsTab = () => {
    const out = [bar(addBtn('+ Add a cable clamp', () => w.cableClamps.push(clone(NEW_CLAMP))))];
    out.push(h('p', { class: 'note' }, 'A clamp is two posts with a ribbed saddle between them. A strap screws on top to hold the cable. The straps are printed as the Extras part.'));
    if (!w.cableClamps.length) out.push(empty('No cable clamps yet.'));
    w.cableClamps.forEach((x, i) => out.push(h('div', { class: 'ep-card' }, fsel(x, 'surface', 'On', [['bottom', 'Floor'], ['top', 'Lid']]), fnum(x, 'x', 'Position X'), fnum(x, 'y', 'Position Y'), fnum(x, 'rotation', 'Turn (deg)', { step: 15 }), fnum(x, 'length', 'Post spacing'),
      fnum(x, 'wallThickness', 'Saddle width'), fnum(x, 'wallHeight', 'Saddle height'), fnum(x, 'mountHeight', 'Post height'), fnum(x, 'mountOuterDiameter', 'Post diameter'), fnum(x, 'mountScrewDiameter', 'Post hole', { step: 0.1 }), fnum(x, 'topHeight', 'Strap thickness'), fnum(x, 'topScrewDiameter', 'Strap hole', { step: 0.1 }), fnum(x, 'ridgeCount', 'Grip ribs', { step: 1, min: 1, max: 4, int: true }), del(w.cableClamps, i))));
    return out;
  };
  const render = () => {
    tabs.replaceChildren(...TABS.map(([id, label]) => h('button', { 'aria-pressed': String(tab === id), onclick: () => { tab = id; render(); } }, `${label} (${w[id].length})`)));
    box.replaceChildren(...({ holes: holesTab, pcbMounts: pcbTab, internalWalls: wallsTab, cableClamps: clampsTab })[tab]());
  };
  const apply = (extras) => {
    const patch = { holes: w.holes, pcbMounts: w.pcbMounts, internalWalls: w.internalWalls, cableClamps: w.cableClamps };
    if (fit) { patch.width = Math.max(o.params.width, fit.w); patch.length = Math.max(o.params.length, fit.l); }
    app.setParams(o, { ...o.params, ...patch }, 'edit enclosure'); d.close(); if (extras) addExtras(app, o);
  };
  const d = app.modal('Enclosure Pro: openings, board, walls and clamps', h('div', {}, tabs, box),
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn', title: 'Also add the seal, DIN clips and clamp straps as one more part', onclick: () => apply(true) }, 'Apply and add the extras part'), h('button', { class: 'btn primary', onclick: () => apply(false) }, 'Apply')));
  d.classList.add('ep-modal'); d.addEventListener('close', () => d.classList.remove('ep-modal'), { once: true });
  render();
}

/** Another linked object for the seal, DIN clips and clamp straps. */
function addExtras(app, o) {
  const s = app.scene;
  if (o.link && s.objects.some((x) => x.link === o.link && x.params.part === 'extras')) { app.toast('The extras part is already on the plate.'); return; }
  s.edit('add enclosure extras', () => {
    o.link ||= `L${uid()}`; o.local = ['part']; const { _error, ...rest } = o;
    s.objects.push({ ...clone(rest), id: uid(), name: 'Enclosure Pro · Extras', color: '#E8B15A', params: { ...clone(o.params), part: 'extras' } });
  });
  s.emit('select'); app.toast('Added the extras part. It shows an error until the seal, a DIN rail mount or a cable clamp is turned on.', 4500);
}

export function install(app) {
  app.editors ||= {}; app.editors.enclosurepro = (o) => openEditor(app, o);
  app.addAction({ label: 'Enclosure Pro: openings, board and clamps', group: 'Generator', run: () => { const o = app.scene.selected().find((x) => x.kind === 'enclosurepro'); if (o) openEditor(app, o); else app.toast('Select an Enclosure Pro part first (Parts tab).'); } });
}
