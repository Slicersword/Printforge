// Personalised, fully parametric keychain generators.
import { registerKind } from './kernel.js';
import { h, row, numField } from './ui.js';
import { textLoops, FONTS } from './textshape.js';
import { addSign } from './signs.js';

const num = (key, label, def, min, max, step = 0.2) => ({ key, label, type: 'num', def, min, max, step, unit: 'mm' });
// CrossSection boolean operations are exposed as static collection operations in Manifold.
const unionSections = (K, sections) => K.CrossSection.union(sections);
const rounded = (K, w, h, r) => {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  return r < 0.05 ? K.CrossSection.square([w, h], true) : K.CrossSection.square([w - 2 * r, h - 2 * r], true).offset(r, 'Round', 2, 32);
};
const centredText = (p, K) => {
  const loops = textLoops({ text: p.text || 'NAME', font: p.font, size: p.size, bold: p.bold, italic: p.italic, spacing: p.spacing, lineGap: 1.15, align: 'center' });
  if (!loops.length) throw new Error('Enter at least one printable character.');
  const cs = K.CrossSection.ofPolygons(loops, 'EvenOdd');
  const b = cs.bounds(), w = b.max[0] - b.min[0], h = b.max[1] - b.min[1];
  if (!(w > 0 && h > 0)) throw new Error('The selected text could not be converted to printable outlines.');
  const scale = Math.min(p.width / w, p.maxTextHeight / h);
  return cs.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2]).scale([scale, scale]);
};
const common = [
  { key: 'text', label: 'Name / letter', type: 'text', def: 'ALEX' },
  { key: 'font', label: 'Font', type: 'select', def: 'Arial Black, Arial, sans-serif', options: FONTS },
  num('size', 'Text size', 14, 5, 60, 0.5),
  { key: 'bold', label: 'Bold', type: 'bool', def: true },
  { key: 'italic', label: 'Italic', type: 'bool', def: false },
  num('spacing', 'Letter spacing', 0, -2, 8, 0.1),
  num('width', 'Maximum text width', 42, 12, 90, 1),
  num('maxTextHeight', 'Maximum text height', 18, 6, 45, 1),
  num('baseH', 'Base thickness', 3, 1.2, 8, 0.2),
  num('relief', 'Raised text height', 1, 0.4, 4, 0.2),
  num('holeD', 'Keyring hole diameter', 4.5, 2, 8, 0.5),
];

registerKind('slidingkey', {
  label: 'Sliding name slot keychain',
  params: [
    ...common,
    num('bodyH', 'Body height', 27, 18, 44, 1),
    num('railH', 'Guide rail height', 1.4, 0.6, 3, 0.2),
    num('railW', 'Guide rail width', 2, 1, 4, 0.2),
    num('endGap', 'End clearance', 2, 1, 5, 0.2),
  ],
  build: (p, K) => {
    const text = centredText(p, K);
    const tb = text.bounds(), tw = tb.max[0] - tb.min[0], th = tb.max[1] - tb.min[1];
    const H = Math.max(p.bodyH, th + 2 * p.railW + 6);
    const W = Math.max(p.width + 14, tw + 2 * p.endGap + 12);
    const loopX = W / 2 + 6;
    const body = rounded(K, W, H, Math.min(6, H / 3));
    const eye = K.CrossSection.circle(6.2, 64).translate([loopX, 0]);
    const hole = K.CrossSection.circle(p.holeD / 2, 48).translate([loopX, 0]);
    let base = unionSections(K, [body, eye]).subtract(hole).extrude(p.baseH);
    // Two raised rails form a real channel. The name sits on the floor, not as a floating insert.
    const railLen = W - 2 * p.endGap;
    const railY = H / 2 - p.railW / 2 - 1.5;
    for (const sy of [-1, 1]) {
      const rail = K.CrossSection.square([railLen, p.railW], true)
        .translate([0, sy * railY]).extrude(p.railH).translate([0, 0, p.baseH - 0.01]);
      base = base.add(rail);
    }
    const name = text.extrude(p.relief).translate([0, 0, p.baseH - 0.005]);
    return base.add(name);
  },
});

// Older flat version, kept so projects saved with it still open.
registerKind('gimbalkey', {
  label: 'Gimbal letter keychain',
  params: [
    ...common,
    num('ringD', 'Outer gimbal diameter', 44, 30, 70, 1),
    num('ringW', 'Gimbal ring width', 3.2, 1.5, 6, 0.2),
    num('bridgeW', 'Pivot bridge width', 3, 1.5, 6, 0.2),
  ],
  build: (p, K) => {
    const text = centredText(p, K);
    const R = p.ringD / 2, innerR = R - p.ringW;
    const inner = K.CrossSection.circle(innerR, 96);
    const outer = K.CrossSection.circle(R, 96);
    const frame = outer.subtract(inner);
    // A pair of opposing pivot bridges supports the centre medallion inside the outer ring.
    const bridge = K.CrossSection.square([2 * R, p.bridgeW], true);
    const centre = K.CrossSection.circle(Math.max(9, innerR - 1), 96);
    const topY = R + 5.2;
    const eye = K.CrossSection.circle(6.2, 64).translate([0, topY]);
    const eyeHole = K.CrossSection.circle(p.holeD / 2, 48).translate([0, topY]);
    const frameWithEye = unionSections(K, [frame, eye]).subtract(eyeHole);
    const support = bridge.intersect(outer);
    const base = unionSections(K, [frameWithEye, support, centre]).extrude(p.baseH);
    return base.add(text.extrude(p.relief).translate([0, 0, p.baseH - 0.005]));
  },
});

function openMaker(app) {
  const label = 'Sliding name slot keychain';
  const state = {
    text: 'ALEX', font: 'Arial Black, Arial, sans-serif', size: 14, bold: true, italic: false, spacing: 0,
    width: 42, maxTextHeight: 18, baseH: 3, relief: 1, holeD: 4.5, bodyH: 27, railH: 1.4, railW: 2, endGap: 2,
  };
  const name = h('input', { value: state.text, maxlength: 24, spellcheck: 'false', 'aria-label': 'Name or letter', oninput: e => { state.text = e.target.value; } });
  const font = h('select', { onchange: e => { state.font = e.target.value; } }, ...FONTS.map(([value, label]) => h('option', { value, selected: value === state.font }, label)));
  const fields = [
    row('Name / letter', name), row('Font', font),
    row('Text width (mm)', numField(state.width, v => state.width = v, { min: 12, max: 90, step: 1 })),
    row('Text height (mm)', numField(state.maxTextHeight, v => state.maxTextHeight = v, { min: 6, max: 45, step: 1 })),
    row('Base thickness (mm)', numField(state.baseH, v => state.baseH = v, { min: 1.2, max: 8, step: 0.2 })),
    row('Raised text (mm)', numField(state.relief, v => state.relief = v, { min: 0.4, max: 4, step: 0.2 })),
    row('Keyring hole (mm)', numField(state.holeD, v => state.holeD = v, { min: 2, max: 8, step: 0.5 })),
    row('Body height (mm)', numField(state.bodyH, v => state.bodyH = v, { min: 18, max: 44, step: 1 })),
    row('Guide rail height (mm)', numField(state.railH, v => state.railH = v, { min: 0.6, max: 3, step: 0.2 })),
  ];
  const foot = h('div', { class: 'modal-foot' },
    h('button', { class: 'btn', onclick: () => document.getElementById('modal').close() }, 'Cancel'),
    h('button', { class: 'btn primary', onclick: () => {
      if (!state.text.trim()) { app.toast('Enter a name or letter first.'); name.focus(); return; }
      document.getElementById('modal').close();
      app.setMode('design');
      app.addShape('slidingkey', { ...state }, { name: label + ': ' + state.text.trim() });
    } }, 'Add to plate'));
  app.modal(label, h('div', { class: 'maker' },
    h('div', { class: 'maker-side' },
      h('p', { class: 'note' }, 'A solid name tag with a recessed centre floor and raised guide rails. The lettering is part of the printable model.'),
      ...fields)), foot);
}

export function install(app) {
  app.library.addTab('keychains', 'Keychains', el => {
    el.append(
      h('p', { class: 'note' }, 'Create editable, personalised keychains. Add a model to the plate, adjust its parameters in Properties, then export as 3MF or STL.'),
      h('div', { class: 'gen-list' },
        h('button', { class: 'gen-btn', onclick: () => openMaker(app) },
          h('span', { html: '<svg viewBox="0 0 32 32"><rect x="4" y="10" width="24" height="12" rx="4"/><path d="M8 13h16M8 19h16"/></svg>' }), h('b', {}, 'Sliding name slot keychain'), h('span', {}, 'Raised guide rails around a name on a solid recessed floor.')),
        h('button', { class: 'gen-btn', onclick: () => addSign(app, 'spingimbal') },
          h('span', { html: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="7"/><path d="M4 16h5M23 16h5"/></svg>' }), h('b', {}, 'Gimbal letter keychain'), h('span', {}, 'A print-in-place spinning letter disc with a curved name, in three colours.')),
        h('button', { class: 'gen-btn', onclick: () => addSign(app, 'lovebanner') },
          h('span', { html: '<svg viewBox="0 0 32 32"><path d="M16 19C9 15 8 8 12 7c2 0 3 1 4 3 1-2 2-3 4-3 4 1 3 8-4 12z"/><path d="M4 27q12-7 24 0"/></svg>' }), h('b', {}, 'Love banner LED sign'), h('span', {}, 'Three hearts and a curved name banner as a light box.'))
      )
    );
  });
  app.addAction({ label: 'Sliding name slot keychain', group: 'Personalised keychains', run: () => openMaker(app) });
  app.addAction({ label: 'Gimbal letter keychain', group: 'Personalised keychains', run: () => addSign(app, 'spingimbal') });
}
