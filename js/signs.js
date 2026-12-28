// Multi-colour personalised models: a Love Banner LED sign and a spinning gimbal letter keychain.
// Each colour is its own linked part that shares one origin, so the colours stay registered in the 3MF.
// All geometry written for PrintForge (MIT).
import { registerKind, K } from './kernel.js';
import { textLoops } from './textshape.js';
import { addModel } from './models.js';

const n = (key, label, def, min, max, step = 0.5, unit = 'mm') => ({ key, label, type: 'num', def, min, max, step, unit });
const sel = (key, label, def, options) => ({ key, label, type: 'select', def, options });
const text = (key, label, def) => ({ key, label, type: 'text', def });

export const SIGN_FONTS = [['Dangrek, sans-serif', 'Dangrek Regular'], ['Patua One, serif', 'Patua One'], ['Pacifico, cursive', 'Pacifico (script)'], ['Lobster, cursive', 'Lobster'], ['Great Vibes, cursive', 'Great Vibes (script)'],
  ['Anton, sans-serif', 'Anton'], ['Bebas Neue, sans-serif', 'Bebas Neue'], ['Righteous, sans-serif', 'Righteous'], ['Arial Black, Arial, sans-serif', 'Arial Black']];

// ---------------------------------------------------------------- 2D helpers
const CS = () => K.CrossSection;
const circle = (r, x = 0, y = 0, seg = 128) => CS().circle(r, seg).translate([x, y]);
const poly = (pts) => CS().ofPolygons([pts], 'Positive');
const grow = (s, d) => s.offset(d, 'Round', 2, 32);
const slab = (s, z0, z1) => s.extrude(z1 - z0).translate([0, 0, z0]);

/** Outlines of one line of text, scaled so a capital H is `cap` mm tall, centred on the origin (baseline-stable). */
function lettering(str, font, cap, spacing = 0) {
  const trace = (t, sp) => textLoops({ text: t, font, size: 20, bold: false, italic: false, spacing: sp, lineGap: 1.15, align: 'left' });
  const yRange = (loops) => { let lo = Infinity, hi = -Infinity; for (const l of loops) for (const [, y] of l) { lo = Math.min(lo, y); hi = Math.max(hi, y); } return [lo, hi]; };
  const [hLo, hHi] = yRange(trace('H', 0)); const k = cap / (hHi - hLo);
  const loops = trace(str, spacing / k);
  if (!loops.length) throw new Error('Enter at least one printable character.');
  let x0 = Infinity, x1 = -Infinity; for (const l of loops) for (const [x] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const mx = (x0 + x1) / 2, my = (hLo + hHi) / 2;
  return { loops: loops.map((l) => l.map(([x, y]) => [(x - mx) * k, (y - my) * k])), width: (x1 - x0) * k };
}
const fromLoops = (loops) => CS().ofPolygons(loops, 'EvenOdd');
/** Bend outlines around a circle. `map(x, y)` places each point; edges are split first so they curve smoothly. */
function bend(loops, map) {
  return fromLoops(loops.map((l) => {
    const out = [];
    l.forEach((a, i) => {
      const b = l[(i + 1) % l.length]; const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8));
      for (let s = 0; s < steps; s++) out.push(map(a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps));
    });
    return out;
  }));
}

// ================================================================ Love Banner LED sign
// Front view lies in XY and the light box is Z deep, so every piece prints flat with no supports.
function heart(width, x, y, deg) {
  const pts = [];
  for (let i = 0; i < 160; i++) {
    const t = i / 160 * Math.PI * 2;
    pts.push([16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]);
  }
  pts.reverse(); // counter-clockwise
  const s = width / 32;
  return poly(pts.map(([a, b]) => [a * s, (b + 2.5) * s])).rotate(deg).translate([x, y]);
}

function loveLayout(p) {
  const R = p.arcR; const name = lettering(p.name.trim() || ' ', p.font, p.textH, p.spacing);
  const bandH = p.textH + 2 * (p.wall + 3.5);
  const textHalf = name.width / 2 / R;
  const half = textHalf + p.endAngle * Math.PI / 180;
  if (half > 1.3) throw new Error('The name is too long for this arc. Increase the arc radius or reduce the text height.');
  const at = (x, y) => { const a = x / R, r = R + y; return [r * Math.sin(a), r * Math.cos(a) - R]; };
  const arc = []; const N = 90;
  for (let i = 0; i <= N; i++) arc.push(at((-half + 2 * half * i / N) * R, -bandH / 2));
  for (let i = N; i >= 0; i--) arc.push(at((-half + 2 * half * i / N) * R, bandH / 2));
  const cap = (a) => { const [x, y] = at(a * R, 0); return circle(bandH / 2, x, y); };
  const banner = CS().union([poly(arc), cap(-half), cap(half)]);
  const s = p.heartW; // width of the middle heart
  const mid = heart(s, 0, bandH / 2 + s * 0.36, 0);
  const sides = CS().union([heart(s * 0.82, -s * 0.66, bandH / 2 + s * 0.2, 24), heart(s * 0.82, s * 0.66, bandH / 2 + s * 0.2, -24)]);
  const outline = CS().union([banner, mid, sides]);
  // Front cells: the banner is on top, then the middle heart, then the side hearts behind it.
  const cells = { banner, heart: mid.subtract(banner), sides: sides.subtract(mid).subtract(banner) };
  return { R, name, outline, cells, at, s, mid };
}

/** Drop slivers too small to print as a window. */
function printable(section) {
  const keep = section.decompose().filter((c) => c.area() > 60);
  return keep.length ? CS().union(keep) : CS().square([0.001, 0.001]);
}

function loveParts(p) {
  const L = loveLayout(p); const { wall, depth: D, faceT, clr } = p;
  const rim = 1.6, backT = 2, ledge = 1.2, faceZ = D - rim - faceT;
  if (faceZ < backT + 8) throw new Error('The box is too shallow for an LED strip. Increase the depth.');
  const win = {}; const seat = {};
  for (const [k, cell] of Object.entries(L.cells)) {
    seat[k] = printable(grow(cell, -(wall - ledge / 2)));
    win[k] = printable(grow(cell, -(wall + ledge / 2)));
  }
  const M = K.Manifold;
  const part = p.part;
  let body;
  if (part === 'shell') {
    body = slab(L.outline, 0, D);
    // Fluted outer wall: half-round ribs walked evenly around the outline.
    if (p.ribs > 0) {
      const ribs = [];
      for (const loop of L.outline.toPolygons()) {
        let carry = 0;
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i], b = loop[(i + 1) % loop.length]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); let d = carry;
          while (d < len) { ribs.push(circle(p.ribs, a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len, 20)); d += p.ribs * 3; }
          carry = d - len;
        }
      }
      body = body.add(slab(CS().union(ribs).subtract(grow(L.outline, -0.4)), 0, D));
    }
    const cuts = [];
    cuts.push(slab(grow(L.outline, -wall), -1, backT)); // back cover recess
    for (const k of Object.keys(win)) {
      cuts.push(slab(win[k], backT - 0.01, D + 1)); // LED cavity and window
      cuts.push(slab(seat[k], faceZ, D + 1)); // the face drops onto this ledge
    }
    body = body.subtract(M.union(cuts));
    // Wire pass-throughs in the dividers, open towards the back so they bridge cleanly.
    const hx = L.s * 0.3, by = p.textH / 2 + p.wall + 3.5;
    for (const x of [-hx, hx]) body = body.subtract(slab(CS().square([8, 16], true).translate([x, by]), backT - 0.01, backT + 5));
    body = body.subtract(slab(CS().square([8, 6], true).translate([0, by]), backT - 0.01, backT + 5));
  } else if (part === 'back') {
    const plate = grow(L.outline, -(wall + clr));
    body = slab(plate, 0, backT);
    body = body.subtract(slab(circle(p.cableD / 2, 0, 0, 48), -1, backT + 1));
  } else {
    const faces = (keys) => M.union(keys.map((k) => slab(grow(seat[k], -clr), faceZ, faceZ + faceT)));
    // Raised lettering, clipped to the window so it never fouls the rim.
    const nameCS = bend(L.name.loops, L.at).intersect(grow(seat.banner, -clr - 0.2));
    const hb = L.mid.bounds(); const love = lettering(p.top.trim() || ' ', p.topFont, 20);
    let loveCS = fromLoops(love.loops); const lb = loveCS.bounds();
    const k = Math.min(L.s * 0.76 / (lb.max[0] - lb.min[0]), L.s * 0.48 / (lb.max[1] - lb.min[1]));
    loveCS = loveCS.translate([-(lb.min[0] + lb.max[0]) / 2, -(lb.min[1] + lb.max[1]) / 2]).scale([k, k])
      .translate([0, hb.min[1] + (hb.max[1] - hb.min[1]) * 0.6]);
    loveCS = grow(loveCS, p.topBold).intersect(grow(seat.heart, -clr - 0.2));
    const raised = (s) => slab(s, faceZ + faceT - 0.01, faceZ + faceT + p.relief);
    if (part === 'white') body = faces(['banner', 'sides']);
    else if (part === 'heart') body = faces(['heart']);
    else if (part === 'name') body = raised(nameCS);
    else body = raised(loveCS);
    // Keep touching colours from occupying the same space.
    if (part === 'name' || part === 'love') body = body.subtract(faces(part === 'name' ? ['banner'] : ['heart']));
    if (p.layout === 'separate') body = body.translate([0, 0, -faceZ]);
  }
  if (p.layout === 'separate') {
    const b = L.outline.bounds(); const hgt = b.max[1] - b.min[1] + 12;
    const row = { shell: 0, back: 1, white: 2, name: 2, heart: 3, love: 3 }[part];
    body = body.translate([0, -row * hgt, 0]);
  } else if (part === 'back') body = body.translate([0, 0, 0]);
  return body;
}

registerKind('lovebanner', {
  label: 'Love banner LED sign', keepOrigin: true,
  piece: (p) => (p.layout === 'separate' ? { shell: 'shell', back: 'back', white: 'front', name: 'front', heart: 'heart', love: 'heart' }[p.part] : 'sign'),
  params: [text('name', 'Name', 'KATE&JACK'), sel('font', 'Font', 'Dangrek, sans-serif', SIGN_FONTS), n('spacing', 'Letter spacing', 0, -3, 6, 0.1),
    n('endAngle', 'Text end spacing angle', 5.6, 0, 20, 0.1, '°'), n('textH', 'Text height', 23.8, 10, 45, 0.1), n('arcR', 'Arc radius', 200, 100, 600, 5),
    text('top', 'Heart word', 'Love'), sel('topFont', 'Heart word font', 'Pacifico, cursive', SIGN_FONTS), n('topBold', 'Heart word extra weight', 0.6, 0, 2, 0.1),
    n('heartW', 'Heart width', 92, 50, 160, 1), n('depth', 'Box depth', 28, 16, 60, 1), n('wall', 'Wall', 2.4, 1.6, 4, 0.2), n('ribs', 'Side rib size (0 = smooth)', 1.2, 0, 2.5, 0.1),
    n('faceT', 'Lit face thickness', 1, 0.6, 2.4, 0.2), n('relief', 'Raised letter height', 3, 1, 8, 0.2), n('clr', 'Fit clearance', 0.2, 0.05, 0.6, 0.05), n('cableD', 'Cable hole', 8, 3, 14, 0.5),
    sel('layout', 'Show', 'assembled', [['assembled', 'Assembled'], ['separate', 'Separate parts (to print)']]),
    sel('part', 'This object is the', 'shell', [['shell', 'Ribbed shell'], ['back', 'Back cover'], ['white', 'White faces'], ['heart', 'Heart face'], ['love', 'Heart word'], ['name', 'Name letters']])],
  build: (p) => loveParts(p),
  note: 'Choose “Separate parts (to print)” before exporting. Everything prints flat without supports. Stick a USB LED strip to the inside walls and lead the cable out of the back.',
});

// ================================================================ Gimbal letter keychain
// Outer ring (with name and eyelet) → middle ring turning on one axis → letter disc turning on the other.
// Prints flat in one go: conical pins sit in matching sockets with a clearance gap.
function gimbalParts(p) {
  const M = K.Manifold; const T = p.thick; const R0 = p.ringD / 2; const outerW = 5, midW = 3.5, clr = p.clr;
  // The flat rim of a turning ring needs this much radial room to get past.
  const gap = Math.max(p.gap, Math.sqrt((R0 - outerW) ** 2 + (T / 2) ** 2) - (R0 - outerW) + 0.2);
  const midR = R0 - outerW - gap, midIn = midR - midW, discR = midIn - gap;
  if (discR < 8) throw new Error('The ring is too small. Increase the outer diameter.');
  const pinR = Math.min(1.6, T / 2 - 0.7), engage = 1.3;
  /** Pin (or, grown by `c`, its socket) along +X from a body of radius r. */
  const pin = (r, c) => M.union([
    M.cylinder(0.8, pinR + c, pinR + c, 32).translate([0, 0, r - 0.8]),
    M.cylinder(gap + engage + c, pinR + c, 0.3 + c, 32).translate([0, 0, r - 0.01]),
  ]).rotate([0, 90, 0]).translate([0, 0, T / 2]);
  const pins = (r, c, axis) => M.union([0, 180].map((a) => pin(r, c).rotate([0, 0, a + (axis === 'y' ? 90 : 0)])));
  const outerRing = circle(R0).subtract(circle(R0 - outerW));
  const midRing = circle(midR).subtract(circle(midIn));
  const sockMid = pins(midR, clr, 'x'), sockDisc = pins(discR, clr, 'y');

  // Name: bent around the lower left of the ring (flex) or set straight under it (rigid).
  const word = (p.name.trim() || ' ').slice(0, 20);
  let name = lettering(word, p.nameFont, p.nameSize);
  // A long name shrinks until it fits three quarters of the way round the ring.
  const room = (R0 + p.nameSize * 0.2) * Math.PI * 1.5;
  if (p.style === 'flex' && name.width > room) name = lettering(word, p.nameFont, p.nameSize * room / name.width);
  let letters;
  if (p.style === 'flex') {
    const rr = R0 + p.nameSize * 0.2; const mid = p.nameAngle * Math.PI / 180;
    letters = bend(name.loops, (x, y) => { const a = mid + x / rr, r = rr - y; return [r * Math.cos(a), r * Math.sin(a)]; });
  } else letters = fromLoops(name.loops).translate([0, -R0 - p.nameSize * 0.15]);
  letters = grow(letters, 0.15);
  const keepOut = circle(R0 - outerW + 0.4); // nothing on the fixed ring may reach into the moving gap
  const halo1 = grow(letters, 1.1).subtract(keepOut);
  const halo2 = grow(letters, 2.2).subtract(keepOut);
  letters = letters.subtract(keepOut);

  const ea = p.eyeAngle * Math.PI / 180, er = R0 + p.holeD / 2 + 0.8;
  const eyeC = [er * Math.cos(ea), er * Math.sin(ea)];
  const hole = circle(p.holeD / 2, eyeC[0], eyeC[1], 48);
  const eye = circle(p.holeD / 2 + 2.4, eyeC[0], eyeC[1], 48).subtract(hole).subtract(circle(R0));

  const eyeSolid = slab(eye, 0, T);
  const outerBase = slab(outerRing.add(halo2).subtract(hole), 0, T - 1).subtract(sockMid);
  const outerTop = slab(outerRing.add(halo2).subtract(hole), T - 1, T).subtract(sockMid);
  const nameWhite = slab(halo1, T, T + 0.8);
  const nameTop = slab(letters, T + 0.8, T + 1.6);

  const middle = slab(midRing, 0, T).add(pins(midR, 0, 'x')).subtract(sockDisc);

  // Honeycomb inlay flush with the top of the letter disc.
  const hexR = p.hex, stepX = hexR * Math.sqrt(3), stepY = hexR * 1.5; const cells = [];
  const span = Math.ceil(discR / Math.min(stepX, stepY)) + 1;
  for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) cells.push(CS().circle(hexR - 0.45, 6).rotate(30).translate([i * stepX + (j & 1 ? stepX / 2 : 0), j * stepY]));
  const comb = circle(discR - 1.2).subtract(CS().union(cells));
  const big = lettering((p.letter.trim() || p.name.trim() || 'A').slice(0, 1).toUpperCase(), p.letterFont, 20);
  let bigCS = fromLoops(big.loops); const bb = bigCS.bounds();
  const k = Math.min(discR * 1.1 / (bb.max[0] - bb.min[0]), discR * 1.15 / (bb.max[1] - bb.min[1]));
  bigCS = bigCS.translate([-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2]).scale([k, k]);
  const disc = slab(circle(discR), 0, T).add(pins(discR, 0, 'y'));
  const inlay = slab(comb, T - 0.8, T);
  const bigTop = slab(bigCS, T, T + 1.2);

  let body;
  if (p.part === 'navy') body = M.union([outerBase.subtract(eyeSolid), disc.subtract(inlay), nameTop]);
  else if (p.part === 'yellow') body = M.union([outerTop.subtract(eyeSolid), inlay]);
  else body = M.union([middle, eyeSolid, bigTop, nameWhite]);
  return body;
}

registerKind('spingimbal', {
  label: 'Gimbal letter keychain', keepOrigin: true,
  piece: () => 'keychain',
  params: [text('name', 'Name (up to 20)', 'Vaibhav'), text('letter', 'Centre letter (blank = first)', ''), sel('letterFont', 'Letter font', 'Patua One, serif', SIGN_FONTS), sel('nameFont', 'Name font', 'Patua One, serif', SIGN_FONTS),
    n('nameSize', 'Name size', 12, 6, 20, 0.5), sel('style', 'Text style', 'flex', [['rigid', 'Rigid'], ['flex', 'Flex']]), n('nameAngle', 'Name position (flex)', 225, 0, 360, 1, '°'),
    n('ringD', 'Outer diameter', 52, 42, 80, 1), n('thick', 'Thickness', 5, 4, 7, 0.2), n('gap', 'Gap between rings', 0.5, 0.35, 1, 0.05), n('clr', 'Pivot clearance', 0.3, 0.15, 0.6, 0.05),
    n('hex', 'Honeycomb size', 3.2, 2, 6, 0.2), n('holeD', 'Keyring hole', 4.5, 2, 7, 0.5), n('eyeAngle', 'Keyring position', 65, 0, 360, 1, '°'),
    sel('part', 'This object is the', 'navy', [['navy', 'Base colour'], ['yellow', 'Accent colour'], ['white', 'Light colour']])],
  build: (p) => gimbalParts(p),
  note: 'Print flat as it is, no supports. Once cool, twist the rings gently to free the pivots. If they stay fused, raise the pivot clearance.',
});

export const SIGN_MODELS = [
  { kind: 'lovebanner', label: 'Love banner LED sign', blurb: 'Three hearts and a curved name banner as an LED light box, in separate colours.',
    parts: [['shell', 'Shell', '#D7191C'], ['back', 'Back', '#8E1013'], ['white', 'White faces', '#F4F2EE'], ['heart', 'Heart', '#E11D24'], ['love', 'Heart word', '#1B1B1B'], ['name', 'Name', '#F2B632']] },
  { kind: 'spingimbal', label: 'Gimbal letter keychain', blurb: 'A print-in-place spinning letter disc with a curved, outlined name.',
    parts: [['navy', 'Base colour', '#2F4660'], ['yellow', 'Accent colour', '#F5B942'], ['white', 'Light colour', '#F4F2EE']] },
];
/** Add every colour, then leave just the first selected so the settings sliders show (the others follow it). */
export function addSign(app, kind) {
  app.needFonts?.();
  const first = addModel(app, SIGN_MODELS.find((m) => m.kind === kind));
  app.scene.selection = new Set([first.id]); app.scene.emit('select');
  return first;
}

export function install(app) {
  for (const m of SIGN_MODELS) app.addAction({ label: m.label, group: 'Personalised signs', run: () => addSign(app, m.kind) });
}
