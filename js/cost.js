// Cost calculator in Indian rupees: filament and waste, electricity for the chosen printer, printer wear, your time,
// extras, failed prints and a profit markup slider. Your rates are remembered in this browser.
import { h } from './ui.js';
import { PRINTERS, MATERIALS, printerById } from './printers.js';

const KEY = 'printforge.cost.inr'; // a new key: rates saved by the older dollar version don't carry over
const DEFAULTS = { grams: 50, hours: 3, mins: 0, qty: 1, waste: 10, tariff: 10, printerPrice: 40000, printerLife: 5000, upkeep: 0, labourMin: 10, rate: 100, extras: 0, fail: 0, markup: 40 };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const rupees = (v) => INR.format(isFinite(v) ? v : 0);

/** Price per kg for a material: yours if you set one in the calculator, otherwise the starting value. */
export function filamentPrice(material) { const p = load().prices?.[material]; return typeof p === 'number' ? p : (MATERIALS[material] || MATERIALS.pla).price; }

export function costOf(c) {
  const time = c.hours + c.mins / 60;
  const filament = c.grams / 1000 * c.spool, waste = filament * c.waste / 100;
  const units = time * c.watts / 1000, power = units * c.tariff;
  const wear = time * (c.printerPrice / Math.max(1, c.printerLife) + c.upkeep);
  const labour = c.labourMin / 60 * c.rate;
  const base = filament + waste + power + wear + labour + c.extras;
  const cost = base / Math.max(0.01, 1 - c.fail / 100);
  const profit = cost * c.markup / 100, price = cost + profit;
  return { filament, waste, units, power, wear, labour, extras: c.extras, failures: cost - base, cost, profit, price, perPiece: price / Math.max(1, c.qty) };
}

/** Weight and time: from the open G-code in G-code preview, otherwise from the parts on the plate. */
function currentPrint(app) {
  if (app.mode === 'preview' && app.gcode?.data) {
    const i = app.gcode.data.info; const mm = i.filamentMm || i.eTotal;
    return { grams: i.filamentG || mm * Math.PI * 0.875 ** 2 / 1000 * 1.24, seconds: i.time || i.timeEst * 1.15, from: `Weight and time come from ${app.gcode.name}.` };
  }
  if (app.scene.objects.length && app.prepAnalyse) {
    try { const e = app.prepAnalyse().est; if (e.grams > 0) return { ...e, from: 'Weight and time are estimated from the parts on the plate. Use your slicer’s numbers for a final quote.' }; } catch { /* fall back to typed values */ }
  }
  return null;
}

export function openCost(app) {
  const saved = load(); const est = currentPrint(app); const set = app.scene.settings;
  const c = { ...DEFAULTS, ...saved, prices: { ...saved.prices }, power: { ...saved.power } };
  c.material = MATERIALS[set.material] ? set.material : 'pla';
  if (!PRINTERS.some((p) => p.id === c.printer)) c.printer = printerById(set.printer).id;
  c.spool = c.prices[c.material] ?? MATERIALS[c.material].price;
  c.watts = c.power[c.printer] ?? printerById(c.printer).watts;
  if (est) { const m = Math.max(1, Math.round(est.seconds / 60)); c.grams = +est.grams.toFixed(1); c.hours = Math.floor(m / 60); c.mins = m % 60; }
  const save = () => { try { const { spool, watts, material, ...rest } = c; localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* private mode */ } };

  const inputs = {};
  const show = (key) => { if (inputs[key]) inputs[key].value = String(+(+c[key]).toFixed(2)); };
  const num = (label, key, unit, { min = 0, max = Infinity, step = 1, onset } = {}) => {
    const clamp = (v) => Math.min(max, Math.max(min, isFinite(v) ? v : min));
    const inp = inputs[key] = h('input', { type: 'number', inputmode: 'decimal', min: String(min), step: String(step), value: String(+(+c[key]).toFixed(2)), 'aria-label': label,
      oninput: (e) => { c[key] = clamp(parseFloat(e.target.value)); onset?.(c[key]); calc(); },
      onchange: () => { if (key === 'mins' && c.mins >= 60) { c.hours += Math.floor(c.mins / 60); c.mins %= 60; show('hours'); calc(); } show(key); } });
    return h('label', { class: 'cq-field' }, h('span', {}, label), h('span', { class: 'cq-input' }, inp, h('small', {}, unit)));
  };
  const pick = (label, options, onchange) => h('label', { class: 'cq-field cq-wide' }, h('span', {}, label), h('select', { onchange: (e) => { onchange(e.target.value); calc(); } }, ...options));
  const card = (title, ...kids) => h('section', { class: 'cq-card' }, h('h4', {}, title), h('div', { class: 'cq-grid' }, ...kids));

  const material = pick('Material', Object.entries(MATERIALS).map(([k, m]) => h('option', { value: k, selected: k === c.material }, m.label)),
    (v) => { c.material = v; c.spool = c.prices[v] ?? MATERIALS[v].price; show('spool'); });
  const vendors = [...new Set(PRINTERS.map((p) => p.vendor))];
  const printer = pick('Printer model', vendors.map((v) => h('optgroup', { label: v }, ...PRINTERS.filter((p) => p.vendor === v).map((p) =>
    h('option', { value: p.id, selected: p.id === c.printer }, `${p.id === 'custom' ? 'Other printer' : `${p.vendor} ${p.model}`} (~${p.watts} W)`)))),
    (v) => { c.printer = v; c.watts = c.power[v] ?? printerById(v).watts; show('watts'); });

  const powerCost = h('b'), powerUnits = h('span'); const pct = h('output', { class: 'cq-pct' }); const out = h('div', { class: 'cq-lines' });
  const total = h('div', { class: 'cq-total' });
  const slider = h('input', { type: 'range', min: '0', max: '200', step: '1', value: String(c.markup), 'aria-label': 'Profit markup, percent of cost', oninput: (e) => { c.markup = +e.target.value; calc(); } });
  const line = (label, v, cls = '') => h('div', { class: `cq-line ${cls}` }, h('span', {}, label), h('b', {}, rupees(v)));
  function calc() {
    const r = costOf(c); save();
    powerCost.textContent = rupees(r.power); powerUnits.textContent = `${r.units.toFixed(2)} units (kWh)`; pct.textContent = `${c.markup}%`;
    out.replaceChildren(line(`Filament + ${c.waste}% waste`, r.filament + r.waste), line('Electricity', r.power), line('Printer wear and upkeep', r.wear), line('Your time', r.labour),
      ...(r.extras ? [line('Extras', r.extras)] : []), ...(r.failures ? [line(`Failed prints (${c.fail}%)`, r.failures)] : []),
      line('Cost to make', r.cost, 'sum'), line(`Profit (+${c.markup}%)`, r.profit, 'profit'));
    total.replaceChildren(h('span', {}, 'Selling price'), h('strong', {}, rupees(r.price)), c.qty > 1 ? h('small', {}, `${rupees(r.perPiece)} each for ${c.qty} pieces`) : h('small', {}, 'Before any tax'));
  }

  const d = app.modal('Cost calculator (₹)', h('div', { class: 'cq' },
    h('div', { class: 'cq-in' },
      h('p', { class: 'note' }, est ? est.from : 'Enter the weight and time from your slicer.'),
      card('Print and material', num('Print time', 'hours', 'hr'), num('Minutes', 'mins', 'min'), num('Filament used', 'grams', 'g', { step: 0.1 }), num('Pieces in this print', 'qty', 'pcs', { min: 1 }),
        material, num('Filament price', 'spool', '₹/kg', { onset: (v) => { c.prices[c.material] = v; } }), num('Material waste', 'waste', '%', { max: 200 })),
      card('Electricity', printer, num('Average power', 'watts', 'W', { onset: (v) => { c.power[c.printer] = v; } }), num('Electricity rate', 'tariff', '₹/unit', { step: 0.1 }),
        h('div', { class: 'cq-result' }, h('span', {}, 'Electricity cost'), powerCost, powerUnits)),
      card('Labour', num('Your time', 'labourMin', 'min'), num('Hourly rate', 'rate', '₹/hr')),
      h('details', { class: 'cq-card cq-more' }, h('summary', {}, 'Printer wear, extras and failed prints'), h('div', { class: 'cq-grid' },
        num('Printer price', 'printerPrice', '₹'), num('Printer lifetime', 'printerLife', 'hr', { min: 1 }), num('Upkeep', 'upkeep', '₹/hr', { step: 0.5 }), num('Extras (packaging, inserts)', 'extras', '₹'), num('Failure rate', 'fail', '%', { max: 90 })))),
    h('aside', { class: 'cq-out' },
      h('div', { class: 'cq-slider' }, h('div', {}, h('span', {}, 'Profit markup'), pct), slider, h('div', { class: 'cq-scale' }, h('span', {}, '0%'), h('span', {}, '100%'), h('span', {}, '200%'))),
      out, total)),
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn primary', onclick: () => d.close() }, 'Done')));
  d.classList.add('cost-modal');
  d.addEventListener('close', () => { d.classList.remove('cost-modal'); if (app.mode === 'prepare') app.refresh(); }, { once: true });
  calc();
}
