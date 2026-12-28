export const VERSION = '12';
import { saveCurrent, loadCurrent, snapshot, listVersions, loadVersion } from './storage.js';
import { initKernel, K, worldManifold, localGeometry, free, kindDef, setRepairHandler } from './kernel.js';
import { Scene, makeShape, uid, nextColor, cloneObj } from './scene.js';
import { SHAPES, defaults } from './shapes.js';
import { Viewport } from './viewport.js';
import { Library, shapesTab, renderOutline, renderInspector, renderSelbar, h, axisMap, numField, row, IS_MAC, keyName } from './ui.js';
import { PRINTERS, printerById } from './printers.js';
import { installMotion, printProgress, setMotion } from './motion.js';
import { makeShareLink, hasSharedDesign, readSharedDesign, clearSharedHash } from './share.js';
const UNLIMITED = 20000; // mm: the work area with no plate (20 m each way, past the far edge of the view)
import { toSTL, toOBJ, to3MF, zip, importFile, download } from './io.js';
import { eulerMatrix, transformDir, fmt, eulerFromMatrix, mul, transformPoint } from './math.js';
import { hex, PLATES } from './renderer.js';

const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

class App {
  constructor() { this.listeners = {}; this.mode = 'design'; this.lockRatio = false; this.plugins = []; this.actions = []; }
  addAction(a) { this.actions.push(a); }
  on(e, f) { (this.listeners[e] ||= []).push(f); }
  off(e, f) { const l = this.listeners[e]; if (l) this.listeners[e] = l.filter((x) => x !== f); }
  emit(e, ...a) { (this.listeners[e] || []).forEach((f) => f(...a)); }

  async start() {
    const bar = document.getElementById('loadBar'), msg = document.getElementById('loadMsg');
    const step = (t, f) => { if (msg) msg.textContent = t; if (bar && f != null) bar.style.width = `${Math.round(f * 100)}%`; if (f != null) printProgress(f); };
    installMotion(); printProgress(0.04);
    await initKernel((f) => step(`Loading the geometry engine… ${Math.round(f * 85)}%`, f * 0.85));
    step('Starting the tools…', 0.9);
    this.scene = new Scene();
    setRepairHandler((o) => setTimeout(() => this.toast(`“${o.name}” had holes or loose faces, so it was rebuilt as a solid. Check small details.`, 5000), 50));
    this.view = new Viewport(this, document.getElementById('view'));
    this.addAction({ label: 'Animations on or off', group: 'View', run: () => { const on = document.documentElement.dataset.motion === 'off'; setMotion(on); this.toast(on ? 'Animations on.' : 'Animations off: parts, menus and the camera change instantly.'); } });
    this.library = new Library(this);
    this.library.addTab('shapes', 'Shapes', shapesTab(this));
    for (const p of this.plugins) p(this);
    this._bindChrome();
    this.scene.on('change', () => this._changed());
    // undo, redo, open and restore can change the plate: keep the view's plate in step with the settings
    this.scene.on('change', () => { const b = this.view.r.bed, none = this.noPlate(), pb = this.printerBed(); if (!!b.none !== none || (!none && (b.w !== pb.w || b.d !== pb.d || b.h !== pb.h))) this.applyPrinter(); });
    this.scene.on('select', () => this._selChanged());
    this.scene.on('toast', (m) => this.toast(m));
    this.on('measure', (on) => { document.getElementById('measureBtn').classList.toggle('on', on); if (on) this.toast('Click two points to measure. Esc to stop.'); });
    this.scene.on('select', () => { if (this._cut && !this.scene.selection.has(this._cut.id)) { this._cut = null; this.view.extraLines = null; } });
    this._initAppearance();
    this.applyPrinter();
    // restore the last workspace (IndexedDB, or the older localStorage copy)
    const saved = await loadCurrent();
    if (saved) { try { this.scene.load(saved); this.applyPrinter(); if (this.scene.objects.length) this.toast('Restored your last design'); } catch { this.toast('Your last design couldn’t be restored. Earlier versions are in Help → Recover.', 5000); } }
    if (hasSharedDesign()) await this.openSharedLink();
    window.addEventListener('hashchange', () => { if (hasSharedDesign()) this.openSharedLink(); });
    this._saveState('saved');
    this._changed(); this._selChanged();
    this.view.fit();
    const ld = document.getElementById('loading'); ld.classList.add('done');
    setTimeout(() => { ld.hidden = true; ld.querySelector('#printMark')?.remove(); }, 450); // gone for good: nothing keeps animating behind the app
    if (window.__pfInstall) this.installPrompt = window.__pfInstall;
    // on a Mac, show ⌘ instead of Ctrl in the visible shortcut hints
    if (IS_MAC) document.querySelectorAll('kbd').forEach((k) => { k.textContent = keyName(k.textContent); });
    this.ready = true; this.emit('ready');
  }

  // ------------------------------------------------------------ change plumbing
  _changed() {
    const s = this.scene;
    document.getElementById('docName').value = s.name;
    this.updateHints();
    renderOutline(this); renderInspector(this); renderSelbar(this); this.renderStatus();
    this.view.redraw(); this.emit('change');
    if (this.ready) { this._saveState('saving'); clearTimeout(this._save); this._save = setTimeout(() => this._autosave(), 600); }
  }
  /** Autosave the design; keep a recovery version every few minutes. Failures stay visible until a save works. */
  async _autosave() {
    const doc = this.scene.toJSON();
    try {
      const where = await saveCurrent(doc); this._saveState(where === 'idb' ? 'saved' : 'saved-small');
      if (where === 'idb' && Date.now() - (this._lastSnap || 0) > 4 * 60e3 && doc.objects.length) { this._lastSnap = Date.now(); snapshot(doc).catch(() => {}); }
    } catch (e) { this._saveState('failed', e.message); }
  }
  _saveState(state, msg = '') {
    this.saveState = state; const el = document.getElementById('saveState'); if (!el) return;
    const t = { saving: 'Saving…', saved: 'Saved in this browser', 'saved-small': 'Saved (small storage)', failed: 'Save failed' }[state];
    el.className = `save-state ${state}`; el.replaceChildren(document.createTextNode(t));
    el.title = state === 'failed' ? `${msg} Download a backup so you don’t lose work.` : state === 'saving' ? 'Saving your changes in this browser' : 'Your design is kept in this browser. Use Save to keep a file.';
    if (state === 'failed') { el.append(h('button', { class: 'btn', onclick: () => this.cmd('save') }, 'Download backup')); if (!this._failToast) { this._failToast = true; this.toast(`Your changes couldn’t be saved in this browser. ${msg} Download a backup.`, 7000); } }
    else this._failToast = false;
  }
  async openRecovery() {
    let list = [];
    try { list = await listVersions(); } catch (e) { this.toast(`Recovery versions aren’t available: ${e.message}`); return; }
    const when = (t) => new Date(t).toLocaleString();
    const d = this.modal('Recover an earlier version', h('p', { class: 'note' }, 'PrintForge keeps a few versions of your design in this browser, a few minutes apart. Opening one keeps your current design as a version too.'),
      list.length ? h('ul', { class: 'recover-list' }, ...list.map((v) => h('li', {}, h('span', {}, h('b', {}, v.name || 'Untitled design'), h('small', {}, `${when(v.time)} · ${v.objects} object${v.objects === 1 ? '' : 's'}`)),
        h('button', { class: 'btn', onclick: async () => { try { const doc = await loadVersion(v.id); if (!doc) throw new Error('This version is empty.'); await snapshot(this.scene.toJSON(), 'before recovery').catch(() => {}); this.scene.load(doc); d.close(); this.view.fit(); this.toast(`Opened the version from ${when(v.time)}`); } catch (e) { this.toast(e.message, 5000); } } }, 'Open')))) : h('p', {}, 'No earlier versions yet. They appear after a few minutes of work.'),
      h('div', { class: 'modal-foot' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Close')));
  }
  _selChanged() { renderOutline(this); renderInspector(this); renderSelbar(this); this.renderStatus(); this._updateToolbar(); this.view.redraw(); }
  _updateToolbar() { const tb = document.getElementById('toolbar'); if (tb) tb.hidden = this.mode !== 'design' || !this.scene.selection.size; }
  refresh() { renderInspector(this); renderSelbar(this); renderOutline(this); this.updateHints(); this.renderStatus(); }
  updateHints() {
    document.getElementById('emptyHint').hidden = this.scene.objects.length > 0 || this.mode !== 'design';
    document.getElementById('previewHint').hidden = this.mode !== 'preview' || !!this.gcode?.data;
  }
  onLiveChange() { clearTimeout(this._live); this._live = setTimeout(() => { renderInspector(this); this.renderStatus(); }, 60); }

  renderStatus() {
    const s = this.scene; const el = document.getElementById('status'); const sel = s.selected();
    const box = sel.length ? s.selectionBox(sel) : null; const p = printerById(s.settings.printer);
    const pb = this.printerBed();
    const items = [this.noPlate() ? h('span', {}, h('b', {}, 'No plate'), ` unlimited work area · prints on ${p.vendor} ${p.model}`) : h('span', {}, h('b', {}, `${p.vendor} ${p.model}`), ` ${pb.w}×${pb.d}×${pb.h} mm`)];
    if (this.mode === 'preview') { items.push(h('span', {}, this.gcode?.data ? `G-code: ${this.gcode.name}` : 'No G-code open')); el.replaceChildren(...items); return; }
    if (box) items.push(h('span', {}, 'Selection ', h('b', {}, `${fmt(box.max[0] - box.min[0], 1)} × ${fmt(box.max[1] - box.min[1], 1)} × ${fmt(box.max[2] - box.min[2], 1)} mm`)));
    const errs = s.objects.filter((o) => o._error).length; if (errs) items.push(h('span', { class: 'warn' }, `${errs} shape(s) need attention`));
    const looseHoles = s.objects.filter((o) => o.hole && o.visible !== false).length;
    if (looseHoles && this.mode === 'design') items.push(h('span', {}, `${looseHoles} loose hole(s), group to cut`));
    items.push(h('span', { style: { marginLeft: 'auto' } }, `Snap ${s.settings.snap || 'off'}${s.settings.snap ? ' mm' : ''}`));
    el.replaceChildren(...items);
  }
  toast(msg, ms = 2200) {
    const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._toast); this._toast = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ------------------------------------------------------------ objects
  spawnPoint(size = 20, sizeY = size) {
    // Place new things near the view centre, on the plate, avoiding overlap with the selection.
    const t = this.view.r.cam.target; const b = this.view.r.bed;
    const boxes = this.scene.objects.filter((o) => o.visible !== false).map((o) => this.scene.worldBox(o)).filter(Boolean);
    const hx = size / 2 + 3, hy = sizeY / 2 + 3; const step = Math.max(10, Math.min(size, sizeY) / 2 + 6);
    const free = (x, y) => Math.abs(x) + hx <= b.w / 2 && Math.abs(y) + hy <= b.d / 2 && boxes.every((bb) => x + hx < bb.min[0] || x - hx > bb.max[0] || y + hy < bb.min[1] || y - hy > bb.max[1]);
    const cx = Math.round(t[0] / 5) * 5, cy = Math.round(t[1] / 5) * 5;
    for (let ring = 0; ring < 30; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
      const x = cx + i * step, y = cy + j * step; if (free(x, y)) return [x, y, 0];
    }
    // The plate is full: put it to the right of everything so nothing overlaps (the print check will flag it).
    const right = boxes.length ? Math.max(...boxes.map((bb) => bb.max[0])) : 0;
    return [Math.round(right + hx + 6), 0, 0];
  }
  addShape(kind, params, extra = {}) {
    const def = kindDef(kind) || { label: kind, params: [] };
    if (!params) { params = {}; for (const f of def.params || []) params[f.key] = f.def; }
    const o = makeShape(kind, params, { name: extra.name || def.label, hole: extra.hole ?? def.hole, color: extra.color });
    if (extra.pos) o.pos = extra.pos;
    else { const e = this.scene.geometry(o); const bb = e?.render.bbox; o.pos = bb ? this.spawnPoint(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) : this.spawnPoint(); }
    this.scene.add(o, { label: `add ${o.name.toLowerCase()}` });
    if (o._error) this.toast(o._error, 4000);
    this.closeDrawers();
    return o;
  }
  addMesh(name, v, t, color, pos) {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[i + k]); hi[k] = Math.max(hi[k], v[i + k]); }
    const c = lo.map((x, i) => (x + hi[i]) / 2); const vv = new Float32Array(v.length);
    for (let i = 0; i < v.length; i += 3) { vv[i] = v[i] - c[0]; vv[i + 1] = v[i + 1] - c[1]; vv[i + 2] = v[i + 2] - c[2]; }
    const meshId = 'm' + uid(); this.scene.meshes.set(meshId, { v: vv, t: new Uint32Array(t) });
    return { id: uid(), type: 'mesh', meshId, name, color: color || nextColor(), hole: false, visible: true, pos: pos || c, rot: [0, 0, 0], scale: [1, 1, 1] };
  }
  resize(o, axis, val, uniform) {
    const box = this.scene.worldBox(o); const cur = box.max[axis] - box.min[axis]; if (cur <= 1e-9) return;
    const f = val / cur; const map = axisMap(o);
    this.scene.edit('resize', () => {
      const wasOnPlate = Math.abs(box.min[2]) < 0.01;
      if (uniform) o.scale = o.scale.map((s) => s * f); else o.scale = o.scale.map((s, i) => (i === map[axis] ? s * f : s));
      const nb = this.scene.worldBox(o);
      // keep the bottom where it was
      o.pos = [o.pos[0], o.pos[1], o.pos[2] + (wasOnPlate ? -nb.min[2] : box.min[2] - nb.min[2])];
    });
  }
  /** Set the scale along one world axis to factor f (1 = 100 %), or every axis by the same ratio when uniform. */
  scaleTo(o, axis, f, uniform) {
    const map = axisMap(o); const k = map[axis]; const cur = Math.abs(o.scale[k]); if (cur < 1e-9) return;
    const r = f / cur; this._scaleAbout([o], uniform ? [r, r, r] : [0, 1, 2].map((w) => (w === axis ? r : 1)), 'scale');
  }
  scaleBy(o, f) { this._scaleAbout([o], [f, f, f], 'scale'); }
  scaleGroupBy(list, f) { this._scaleAbout(list, [f, f, f], 'scale'); }
  /** Scale objects by world-axis factors about the centre of their combined box, keeping the bottom on the plate. */
  _scaleAbout(list, fx, label) {
    const s = this.scene; const box = s.selectionBox(list); if (!box) return;
    const pivot = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.min[2]];
    s.edit(label, () => list.forEach((o) => {
      const ob = s.worldBox(o); const map = axisMap(o);
      o.scale = o.scale.map((v, k) => { const w = map.indexOf(k); return v * (w >= 0 ? fx[w] : 1); });
      const nb = s.worldBox(o); o.pos = o.pos.map((p, k) => p + (pivot[k] + (ob.min[k] - pivot[k]) * fx[k]) - nb.min[k]);
    }));
  }
  /** Turn several objects together about their combined centre. */
  rotateGroupBy(list, axis, d) {
    const s = this.scene; const box = s.selectionBox(list); if (!box) return;
    const c = box.min.map((v, i) => (v + box.max[i]) / 2); const axisVec = [0, 0, 0]; axisVec[axis] = 1; const Rw = eulerMatrix(axisVec.map((a) => a * d));
    s.edit('rotate', () => {
      list.forEach((o) => { o.rot = eulerFromMatrix(mul(Rw, eulerMatrix(o.rot))); const r = [o.pos[0] - c[0], o.pos[1] - c[1], o.pos[2] - c[2]]; const p = transformPoint(Rw, r); o.pos = [c[0] + p[0], c[1] + p[1], c[2] + p[2]]; });
      const nb = s.selectionBox(list); const dz = box.min[2] - nb.min[2]; list.forEach((o) => { o.pos = [o.pos[0], o.pos[1], o.pos[2] + dz]; });
    });
  }
  cmdAction(label) { const a = this.actions.find((x) => x.label === label); if (a) a.run(); }
  /** Change shape parameters, keeping the part's bottom where it was. */
  setParams(o, params, label = 'change shape') {
    const s = this.scene; const before = s.worldBox(o);
    // Linked parts (Layer Studio layers, LED channel pieces…) share their settings; each keeps its own `local` keys.
    const sibs = o.link ? s.objects.filter((x) => x !== o && x.link === o.link && x.type === 'shape') : [];
    s.edit(label, () => {
      const z0 = o.pos[2]; o.params = params; if (before) this._keepFloor(o, before); const dz = o.pos[2] - z0;
      for (const x of sibs) { const keep = {}; for (const k of x.local || []) keep[k] = x.params[k]; x.params = { ...params, ...keep }; x.pos = [x.pos[0], x.pos[1], x.pos[2] + dz]; }
    });
    if (o._error) this.toast(o._error, 4000);
  }
  rotateTo(o, axis, deg) { this.scene.edit('rotate', () => { const box = this.scene.worldBox(o); o.rot = o.rot.map((r, i) => (i === axis ? deg : r)); this._keepFloor(o, box); }); }
  rotateBy(list, axis, d) {
    this.scene.edit('rotate', () => {
      for (const o of list) {
        const box = this.scene.worldBox(o);
        // Compose in world space: R' = Rw * R, then convert back to Euler.
        const axisVec = [0, 0, 0]; axisVec[axis] = 1;
        const Rw = eulerMatrix(axisVec.map((a) => a * d)); const R = eulerMatrix(o.rot);
        const m = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += Rw[k * 4 + r] * R[c * 4 + k]; m[c * 4 + r] = s; }
        o.rot = eulerFromMatrix(m);
        this._keepFloor(o, box);
      }
    });
  }
  _keepFloor(o, oldBox) { const nb = this.scene.worldBox(o); if (!nb || !oldBox) return; o.pos = [o.pos[0], o.pos[1], o.pos[2] + oldBox.min[2] - nb.min[2]]; }
  mirror(axis) {
    const sel = this.scene.selected(); if (!sel.length) return;
    this.scene.edit('mirror', () => sel.forEach((o) => { const map = axisMap(o); o.scale = o.scale.map((s, i) => (i === map[axis] ? -s : s)); }));
  }
  align(axis, where) {
    const s = this.scene; const sel = s.selected(); const all = s.selectionBox(sel);
    const target = where < 0 ? all.min[axis] : where > 0 ? all.max[axis] : (all.min[axis] + all.max[axis]) / 2;
    s.edit('align', () => sel.forEach((o) => { const b = s.worldBox(o); const cur = where < 0 ? b.min[axis] : where > 0 ? b.max[axis] : (b.min[axis] + b.max[axis]) / 2; o.pos[axis] += target - cur; o.pos = [...o.pos]; }));
  }
  distribute(axis) {
    const s = this.scene; const sel = s.selected(); if (sel.length < 3) { this.toast('Select three or more objects to space them evenly.'); return; }
    const boxes = sel.map((o) => ({ o, b: s.worldBox(o) })).sort((a, b) => a.b.min[axis] - b.b.min[axis]);
    const total = boxes.reduce((t, x) => t + x.b.max[axis] - x.b.min[axis], 0);
    const span = boxes[boxes.length - 1].b.max[axis] - boxes[0].b.min[axis]; const gap = (span - total) / (boxes.length - 1);
    s.edit('space evenly', () => { let cur = boxes[0].b.min[axis]; for (const { o, b } of boxes) { o.pos[axis] += cur - b.min[axis]; o.pos = [...o.pos]; cur += b.max[axis] - b.min[axis] + gap; } });
  }
  openEditor(o) {
    const def = o.type === 'shape' && this.editors?.[o.kind];
    if (def) def(o); else if (o.type === 'group') this.toast('Unmerge (Ctrl+Shift+G) to edit the parts inside.');
  }

  // ------------------------------------------------------------ commands
  cmd(name) {
    const s = this.scene; const ids = [...s.selection];
    const need = () => { if (!ids.length) { this.toast('Select something first.'); return false; } return true; };
    switch (name) {
      case 'share': this.shareLink(); break;
      case 'undo': s.undo(); break;
      case 'redo': s.redo(); break;
      case 'delete': if (need()) s.remove(ids); break;
      case 'duplicate': if (need()) s.duplicate(ids); break;
      case 'group': if (ids.length < 2) this.toast('Select two or more objects to group (Shift+click).'); else s.group(ids); break;
      case 'ungroup': s.ungroup(ids); break;
      // Merge / Unmerge, as in Bambu Studio: merge = group; unmerge = ungroup a merged object, or split a single
      // mesh that holds several separate pieces into one object per piece
      case 'merge': if (ids.length < 2) this.toast('Select two or more parts to merge (Shift+click them in the view or the Objects list).'); else { s.group(ids); this.toast(`Merged ${ids.length} parts into one object. Unmerge (Ctrl+Shift+G) splits it again.`); } break;
      case 'unmerge': {
        if (!need()) break; const sel = s.selected(); const groups = sel.filter((o) => o.type === 'group'), rest = sel.filter((o) => o.type !== 'group');
        if (groups.length) { const n = groups.reduce((t, g) => t + g.children.length, 0); s.ungroup(groups.map((g) => g.id)); this.toast(`Unmerged into ${n} parts.`); }
        if (rest.length) this.split(rest.map((o) => o.id), !groups.length);
        break;
      }
      case 'toggleHole': if (need()) { const all = s.selected().every((o) => o.hole); s.edit(all ? 'make solid' : 'make hole', () => s.selected().forEach((o) => { o.hole = !all; })); } break;
      case 'rotZ': if (need()) this.rotateBy(s.selected(), 2, 90); break;
      case 'drop': if (need()) s.dropToPlate(); break;
      case 'selectAll': s.select(s.objects.map((o) => o.id)); break;
      case 'split': if (need()) this.split(ids); break;
      case 'bake': if (need()) this.bake(ids); break;
      case 'boolean': this.openBoolean?.(); break;
      case 'bool:union': if (need()) this.boolean('union'); break;
      case 'bool:subtract': if (need()) this.boolean('subtract'); break;
      case 'bool:intersect': if (need()) this.boolean('intersect'); break;
      case 'new': if (!s.objects.length || confirmLoss('Start a new design?')) { if (s.objects.length) snapshot(s.toJSON(), 'before new').catch(() => {}); s.reset(); this.applyPrinter(); this.view.fit(false); } break;
      case 'recover': this.openRecovery(); break;
      case 'open': document.getElementById('fileOpen').click(); break;
      case 'save': this.saveProject(); break;
      case 'import': document.getElementById('fileImport').click(); break;
      case 'exportMenu': case 'appearanceMenu': { const m = document.getElementById(name); const open = m.hidden; this.closeMenus(); m.hidden = !open; break; }
      case 'palette': this.openPalette?.(); break;
      case 'gcode': this.openGcode?.(); break;
      case 'help': this.showHelp(); break;
      case 'frame': this.view.fit(); break;
      default:
        if (name.startsWith('export:')) { this.closeMenus(); this.export(name.slice(7)); }
        else if (name.startsWith('quick:')) { const k = name.slice(6); const a = this.actions.find((x) => x.label === k); if (a) a.run(); else this.addShape(k); }
    }
  }
  split(ids, say = true) {
    const s = this.scene; let made = 0;
    s.edit('split into parts', () => {
      for (const id of ids) {
        const o = s.get(id); if (!o) continue; const w = worldManifold(o); const parts = w.decompose();
        if (parts.length < 2) { free(w); continue; }
        const idx = s.objects.indexOf(o); const objs = parts.map((p, i) => { const m = p.getMesh(); const r = this.addMesh(`${o.name} ${i + 1}`, xyzOnly(m), m.triVerts, o.color); free(p); return r; });
        s.objects.splice(idx, 1, ...objs); made += objs.length; free(w);
      }
      s.selection.clear();
    });
    if (made) this.toast(`Split into ${made} parts`); else if (say) this.toast('This is already one solid piece, so there’s nothing to unmerge. Use Cut in two (C) to split it with a plane.');
    s.emit('select');
  }
  /** Cut an object in two with a plane across one world axis. */
  cut(o, axis, at) {
    const s = this.scene; const n = [0, 0, 0]; n[axis] = 1; let w;
    try { w = worldManifold(o); } catch (e) { this.toast(e.message); return; }
    const [hi, lo] = w.splitByPlane(n, at); free(w);
    if (hi.isEmpty() || lo.isEmpty()) { free(hi); free(lo); this.toast('The cut plane misses this object. Move it inside the part.'); return; }
    s.edit('cut in two', () => {
      const mk = (m, suffix) => { const mesh = m.getMesh(); const r = this.addMesh(`${o.name} ${suffix}`, xyzOnly(mesh), mesh.triVerts, o.color); free(m); return r; };
      const a = mk(lo, axis === 2 ? 'bottom' : 'A'), b = mk(hi, axis === 2 ? 'top' : 'B');
      s.objects.splice(s.objects.indexOf(o), 1, a, b);
      if (axis === 2) { const ba = s.worldBox(a), bb = s.worldBox(b); b.pos = [b.pos[0] + (ba.max[0] - bb.min[0]) + 8, b.pos[1], b.pos[2] - bb.min[2]]; }
      else { b.pos = b.pos.map((v, i) => (i === axis ? v + 5 : v)); }
      s.selection = new Set([a.id, b.id]);
    });
    this.view.extraLines = null; s.emit('select');
    this.toast(axis === 2 ? 'Cut in two. The top half now stands on its cut face.' : 'Cut in two. The halves are 5 mm apart.');
  }
  bake(ids) {
    const s = this.scene;
    s.edit('freeze as mesh', () => ids.forEach((id) => { const o = s.get(id); if (!o) return; const w = worldManifold(o); const m = w.getMesh(); const r = this.addMesh(o.name, xyzOnly(m), m.triVerts, o.color); r.hole = o.hole; s.objects.splice(s.objects.indexOf(o), 1, r); s.selection.delete(id); s.selection.add(r.id); free(w); }));
  }
  /**
   * Boolean of the whole selection, baked into one mesh.
   * op: 'union' (merge), 'subtract' (first minus the rest), 'intersect' (shared volume).
   * The first object in stacking order is the base; everything selected joins the result.
   */
  boolean(op) {
    const s = this.scene;
    const list = s.objects.filter((o) => s.selection.has(o.id) && o.visible !== false);
    if (list.length < 2) { this.toast('Select two or more objects first (Shift+click).'); return; }
    const LABEL = { union: 'union', subtract: 'subtract', intersect: 'intersect' }[op];
    // Build every selected object's world solid up front, so a failure leaves the scene untouched.
    const solids = [];
    for (const o of list) {
      try { solids.push(worldManifold(o)); }
      catch (e) { solids.forEach(free); this.toast(`${o.name}: ${e.message}`); return; }
    }
    let result;
    try {
      if (op === 'union') result = K.Manifold.union(solids);
      else if (op === 'intersect') result = K.Manifold.intersection(solids);
      else { result = solids[0]; for (let i = 1; i < solids.length; i++) { const r = result.subtract(solids[i]); if (i > 1) free(result); result = r; } }
    } catch (e) { solids.forEach(free); this.toast(`Boolean ${LABEL} failed: ${e.message}`); return; }
    if (!result || result.isEmpty()) {
      solids.forEach(free); if (op !== 'subtract') free(result);
      // Bambu Studio's own message for this case.
      this.toast(op === 'intersect'
        ? 'No overlapping region found — the parts don’t intersect. Move them so they overlap and try again.'
        : op === 'subtract'
          ? 'Nothing left after subtracting — the cutter removed the whole part.'
          : 'The boolean came out empty.');
      return;
    }
    const mesh = result.getMesh();
    const name = op === 'union' ? `${list[0].name} + ${list.length - 1} more` : op === 'subtract' ? `${list[0].name} cut` : `${list[0].name} ∩`;
    s.edit(`boolean ${LABEL}`, () => {
      const r = this.addMesh(name, xyzOnly(mesh), mesh.triVerts, list[0].color);
      const idx = Math.min(...list.map((o) => s.objects.indexOf(o)));
      s.objects = s.objects.filter((o) => !s.selection.has(o.id));
      s.objects.splice(Math.min(idx, s.objects.length), 0, r);
      s.selection = new Set([r.id]);
    });
    solids.forEach(free); free(result);
    s.emit('select');
    const verb = { union: 'Merged', subtract: 'Subtracted', intersect: 'Intersected' }[op];
    this.toast(`${verb} ${list.length} parts into one mesh.`);
  }
  /** World meshes of everything printable. */
  printableParts(onlySel = false) {
    const s = this.scene; const parts = [];
    for (const o of s.objects) {
      if (o.visible === false || o.hole) continue; if (onlySel && !s.selection.has(o.id)) continue;
      try { const w = worldManifold(o); const m = w.getMesh(); const piece = o.type === 'shape' && o.link ? kindDef(o.kind)?.piece?.(o.params) : null;
        parts.push({ group: piece ? `${o.link}:${piece}` : null, groupName: piece ? o.name.split('·')[0].trim() + (['shell', 'back', 'front', 'heart'].includes(piece) ? ` · ${piece}` : '') : null, name: o.name, color: o.color, v: xyzOnly(m), t: new Uint32Array(m.triVerts), man: w }); }
      catch (e) { this.toast(`${o.name}: ${e.message}`); }
    }
    return parts;
  }
  async export(kind) {
    const s = this.scene; const parts = this.printableParts(kind === 'sel-stl');
    if (!parts.length) { this.toast(kind === 'sel-stl' ? 'Select a solid to export.' : 'There is nothing solid to export yet.'); return; }
    const base = (s.name || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
    try {
      if (kind === 'stl' || kind === 'sel-stl') download(toSTL(parts, base), `${base}.stl`);
      else if (kind === '3mf') download(await to3MF(parts, { title: s.name }), `${base}.3mf`);
      else if (kind === 'obj') { const { obj, mtl } = toOBJ(parts, base); download(await zip([{ name: `${base}.obj`, data: new Uint8Array(await obj.arrayBuffer()) }, { name: `${base}.mtl`, data: new Uint8Array(await mtl.arrayBuffer()) }]), `${base}-obj.zip`); }
      else if (kind === 'parts') { const files = []; const used = {}; for (const p of parts) { let n = p.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'part'; used[n] = (used[n] || 0) + 1; if (used[n] > 1) n += `-${used[n]}`; files.push({ name: `${n}.stl`, data: new Uint8Array(await toSTL([p], n).arrayBuffer()) }); } download(await zip(files), `${base}-parts.zip`); }
      this.toast(`Exported ${parts.length} part${parts.length > 1 ? 's' : ''}`);
    } finally { parts.forEach((p) => free(p.man)); }
  }
  /** Open the design carried in the address (#d=…); keep what was on screen as a Recover version. */
  async openSharedLink() {
    try {
      const doc = await readSharedDesign(); const prev = this.scene.objects.length ? this.scene.toJSON() : null;
      this.scene.load(doc); if (prev) snapshot(prev, 'before shared link').catch(() => {});
      this.applyPrinter(); this.view.fit(false); clearSharedHash();
      this.toast(`Opened the shared design “${this.scene.name || 'Untitled'}”.${prev ? ' Your previous design is in Help → Recover.' : ''}`, 4500);
    } catch (e) { clearSharedHash(); this.toast(`This share link is damaged or cut short, so it couldn’t be opened (${e.message}).`, 6000); }
  }
  async shareLink() {
    const s = this.scene; if (!s.objects.length) { this.toast('Add something to the plate first, then share it.'); return; }
    let url; try { url = await makeShareLink(s.toJSON()); } catch (e) { this.toast(`Couldn’t make a link: ${e.message}`, 5000); return; }
    const kb = url.length / 1024; const hasMesh = s.objects.some(function m(o) { return o.type === 'mesh' || (o.children || []).some(m); });
    let copied = false; try { await navigator.clipboard.writeText(url); copied = true; } catch { /* not allowed: the dialog has the link */ }
    const input = h('input', { type: 'text', value: url, readonly: true, 'aria-label': 'Share link', onfocus: (e) => e.target.select(), style: { fontFamily: 'var(--font-num)' } });
    const warn = kb > 64 ? h('p', { class: 'note', style: { color: 'var(--warn)' } }, `This link is long (${Math.round(kb)} KB)${hasMesh ? ' because it carries imported or applied meshes' : ''}. Some chat apps and email cut long links; if it doesn’t open for them, send the project file (Save) instead.`) : null;
    this.modal('Share link',
      h('p', {}, copied ? 'Copied. Anyone who opens this link gets the design, ready to edit. Nothing is uploaded: the whole design is inside the link.' : 'Anyone who opens this link gets the design, ready to edit. Nothing is uploaded: the whole design is inside the link.'),
      input, warn,
      h('p', { class: 'note' }, `${s.objects.length} object${s.objects.length === 1 ? '' : 's'}, ${kb < 1 ? '<1' : Math.round(kb)} KB. Shapes and generator parts stay editable; the link is a snapshot, so later changes need a new link.`),
      h('div', { class: 'modal-foot' }, h('button', { class: 'btn primary', onclick: async () => { try { await navigator.clipboard.writeText(url); this.toast('Link copied'); } catch { input.focus(); input.select(); document.execCommand?.('copy'); this.toast('Link copied'); } } }, 'Copy link')));
  }
  saveProject() {
    const s = this.scene; const data = JSON.stringify(s.toJSON());
    const base = (s.name || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
    download(new Blob([data], { type: 'application/json' }), `${base}.pforge`); s.dirty = false; this.toast('Saved project file');
  }
  async openProject(file) {
    try { const data = JSON.parse(await file.text()); const prev = this.scene.objects.length ? this.scene.toJSON() : null; this.scene.load(data); if (prev) snapshot(prev, 'before open').catch(() => {}); this.applyPrinter(); this.view.fit(false); this.toast(`Opened ${file.name}`); }
    catch (e) { this.toast(e.message || 'This file could not be opened.', 4000); }
  }
  async importFiles(files) {
    const all = [];
    for (const f of files) {
      try { all.push(...(await importFile(f))); } catch (e) { this.toast(`${f.name}: ${e.message}`, 5000); }
    }
    return this.addParts(all, 'import');
  }
  /** Add triangle meshes [{name, v, t, color}] to the plate, repairing leaky ones. Returns the new objects. */
  addParts(parts, label = 'import') {
    const s = this.scene; const added = [];
    for (const p of parts) {
      if (!p.t.length) continue; const o = this.addMesh(p.name, p.v, p.t, p.color);
      try { localGeometry(o); added.push(o); } catch (e) { this.scene.meshes.delete(o.meshId); this.toast(`${p.name}: ${e.message}`, 5000); }
    }
    if (!added.length) return [];
    s.edit(label, () => { for (const o of added) { s.objects.push(o); } s.dropToPlate(added, true); s.selection = new Set(added.map((o) => o.id)); });
    // Centre the new parts on the plate if they came in far away.
    const box = s.selectionBox(added); const b = this.printerBed();
    if (box && (Math.abs(box.min[0]) > b.w / 2 || Math.abs(box.min[1]) > b.d / 2)) { const c = box.min.map((v, i) => (v + box.max[i]) / 2); added.forEach((o) => { o.pos = [o.pos[0] - c[0], o.pos[1] - c[1], o.pos[2]]; }); }
    s.emit('select'); this._changed(); this.view.fit(); if (label === 'import') this.toast(`Imported ${added.length} object${added.length > 1 ? 's' : ''}`);
    return added;
  }

  // ------------------------------------------------------------ settings, theme, help
  /** The chosen printer's build volume, whatever the Design page shows. */
  printerBed() {
    const s = this.scene.settings; const p = printerById(s.printer);
    return { w: s.printer === 'custom' ? (s.customW || 200) : p.w, d: s.printer === 'custom' ? (s.customD || 200) : p.d, h: s.printer === 'custom' ? (s.customH || 200) : p.h };
  }
  /** Design with no plate: the work area has no edges. Prepare to print and the G-code view always use the printer. */
  noPlate() { return this.mode === 'design' && this.scene.settings.designPlate === 'none'; }
  applyPrinter() {
    const b = this.printerBed(); const none = this.noPlate();
    Object.assign(this.view.r.bed, none ? { w: UNLIMITED, d: UNLIMITED, h: UNLIMITED, round: false, none: true } : { ...b, round: false, none: false });
    this.view.r._bedKey = null; this.view.redraw(); this.renderStatus?.();
  }
  _initAppearance() {
    let a = {}; try { a = JSON.parse(store.get('printforge.appearance') || '{}') || {}; } catch { a = {}; }
    const old = store.get('printforge.theme'); if (!a.theme && (old === 'light' || old === 'dark')) a.theme = old;
    if (a.v !== 3) { a.plate = 'studio'; a.v = 3; } // v3: new default plate in the Bambu Studio style
    this.appearance = { theme: 'system', accent: 'teal', plate: 'studio', ...a };
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (this.appearance.theme === 'system') this.setAppearance({}); });
    const menu = document.getElementById('appearanceMenu');
    const themes = [['system', 'System', '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>'], ['light', 'Light', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'], ['dark', 'Dark', '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>']];
    menu.replaceChildren(
      h('p', { class: 'dm-label' }, 'Theme'),
      h('div', { class: 'seg theme-seg', role: 'group', 'aria-label': 'Theme' }, ...themes.map(([v, l, ic]) => h('button', { 'data-theme-set': v, onclick: () => this.setAppearance({ theme: v }) }, h('span', { html: ic }), l))),
      h('p', { class: 'dm-label' }, 'Accent colour'),
      h('div', { class: 'accent-row', role: 'group', 'aria-label': 'Accent colour' }, ...ACCENTS.map(([v, l]) => h('button', { 'data-accent-set': v, title: l, 'aria-label': l, onclick: () => this.setAppearance({ accent: v }) }, h('span', { class: `acc acc-${v}` })))),
      h('p', { class: 'dm-label' }, 'Build plate'),
      h('div', { class: 'seg plate-grid', role: 'group', 'aria-label': 'Build plate' }, ...Object.entries(PLATES).map(([v, p]) => h('button', { 'data-plate-set': v, onclick: () => this.setAppearance({ plate: v }) }, p.label))));
    this.setAppearance({}, false);
  }
  setAppearance(patch, persist = true) {
    const a = this.appearance = { ...this.appearance, ...patch }; if (persist) store.set('printforge.appearance', JSON.stringify(a));
    const root = document.documentElement; const dark = a.theme === 'dark' || (a.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.dataset.theme = dark ? 'dark' : 'light'; root.dataset.accent = a.accent;
    const cs = getComputedStyle(root); const th = this.view.r.theme;
    th.dark = dark; th.plate = a.plate; th.bg = hex(cs.getPropertyValue('--stage').trim() || cs.getPropertyValue('--bg').trim() || '#E6EBEF'); th.accent = hex(cs.getPropertyValue('--accent').trim() || '#13858C');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', cs.getPropertyValue('--panel').trim());
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === a.theme)));
    document.querySelectorAll('[data-accent-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.accentSet === a.accent)));
    document.querySelectorAll('[data-plate-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.plateSet === a.plate)));
    this.view.r._bedKey = null; this.emit('theme'); this.view.redraw();
  }
  applyTheme(t) { this.setAppearance({ theme: t || 'system' }); }
  closeMenus() { document.querySelectorAll('.dropdown-menu').forEach((m) => { m.hidden = true; }); }
  platePanel() {
    const s = this.scene; const st = s.settings;
    const none = st.designPlate === 'none';
    const printerOpts = (selected) => [...new Set(PRINTERS.map((p) => p.vendor))].map((v) => h('optgroup', { label: v }, ...PRINTERS.filter((p) => p.vendor === v).map((p) => h('option', { value: p.id, selected: selected && p.id === st.printer }, `${p.model}${p.id === 'custom' ? '' : `  (${p.w}×${p.d}×${p.h})`}`))));
    const plateSel = h('select', { 'aria-label': 'Print plate', onchange: (e) => {
      const v = e.target.value;
      s.edit('plate', () => { if (v === 'none') st.designPlate = 'none'; else { st.designPlate = 'printer'; st.printer = v; } });
      this.applyPrinter(); this.view.fit(); this.refresh();
    } }, h('option', { value: 'none', selected: none }, 'None (no limit)'), ...printerOpts(!none));
    const out = [h('h3', {}, 'Plate'), h('fieldset', {}, h('legend', {}, 'Print plate'), plateSel,
      none ? h('p', { class: 'note' }, 'No plate: the design area has no limit, so you can lay out whole walls, rooms or big assemblies at full size. Pick a plate again to see what fits on one print.') : null)];
    if (none) {
      const prepSel = h('select', { 'aria-label': 'Printer for Prepare to print', onchange: (e) => { s.edit('printer', () => { st.printer = e.target.value; }); this.applyPrinter(); this.refresh(); } }, ...printerOpts(true));
      out.push(h('fieldset', {}, h('legend', {}, 'Printer for Prepare to print'), prepSel, h('p', { class: 'note' }, 'Prepare to print, the G-code view and “Fit my build plate” in generators use this printer.')));
    }
    if (st.printer === 'custom') out.push(h('fieldset', {}, h('legend', {}, 'Build volume (mm)'),
      ...['W', 'D', 'H'].map((l, i) => row(['Width', 'Depth', 'Height'][i], numField(st[`custom${l}`] || 200, (v) => { s.edit('build volume', () => { st[`custom${l}`] = v; }); this.applyPrinter(); }, { min: 20, max: 2000 })))));
    out.push(h('fieldset', {}, h('legend', {}, 'Snap when dragging'),
      h('div', { class: 'seg' }, ...[0, 0.1, 0.5, 1, 5, 10].map((v) => h('button', { 'aria-pressed': String(st.snap === v), onclick: () => { st.snap = v; this.view.r.gridStep = v >= 5 ? v : 10; this._changed(); } }, v ? String(v) : 'Off'))),
      h('p', { class: 'note' }, 'Hold Ctrl while dragging to move freely, Shift to keep to one axis.')));
    out.push(h('fieldset', {}, h('legend', {}, 'How it works'),
      h('p', { class: 'note' }, 'Add shapes from the library and drag them around the plate. Use the tools on the left of the view to move (M), rotate (R), scale (S) or lay a face flat (F). Mark shapes as holes, select a hole and a solid together and Group to cut. Switch to Prepare to print for checks, orientation and estimates.')));
    return out;
  }
  showHelp() {
    const keys = [['Orbit', 'Left-drag empty space / right-drag'], ['Pan', 'Middle-drag / Shift+right-drag'], ['Zoom', 'Scroll / pinch'], ['Select more', 'Shift+click'], ['Duplicate while dragging', 'Alt+drag'], ['Free move (no snap)', 'Ctrl+drag'],
      ['Move tool', 'M'], ['Rotate tool', 'R'], ['Scale tool', 'S'], ['Lay on face', 'F'], ['Cut in two', 'C'], ['Mesh boolean', 'B'], ['Measure', 'U'], ['Fit view', 'Z'],
      ['Undo / redo', 'Ctrl+Z / Ctrl+Shift+Z'], ['Duplicate', 'Ctrl+D'], ['Merge / unmerge (group, split)', 'Ctrl+G / Ctrl+Shift+G'], ['Hole ↔ solid', 'H'], ['Turn 90° on the plate', 'Shift+R'], ['Drop to plate', 'D'],
      ['Nudge', 'Arrows (Shift ×10)'], ['Raise / lower', 'Page Up / Page Down'], ['Delete', 'Delete / Backspace'], ['Select all', 'Ctrl+A'], ['Views', '1 front · 2 back · 3 right · 4 left · 5 top · 6 bottom · 7 iso · 9 persp'],
      ['Search every tool', 'Ctrl+K'], ['Save / open', 'Ctrl+S / Ctrl+O'], ['Export STL', 'Ctrl+E'],
      ['Fillet or chamfer edges', 'E'], ['Section view', 'X'], ['Focus on the model', '\\'], ['Hide library / properties', '[ / ]'], ['Actions menu', 'Right-click · Shift+F10']];
    const d = this.modal('Shortcuts', h('div', { class: 'help-grid' }, ...keys.map(([a, b]) => h('div', {}, h('span', {}, a), h('kbd', {}, keyName(b))))),
      h('p', { class: 'note', style: { marginTop: '14px' } }, h('b', {}, 'Move (M): '), 'drag a coloured arrow to move along that axis, or drag the part to slide it on the plate. Snaps to the grid; Shift snaps to 10 mm; Ctrl moves freely.'),
      h('p', { class: 'note', style: { marginTop: '8px' } }, h('b', {}, 'Rotate (R): '), 'drag a coloured ring to turn around X, Y or Z. Turns in whole degrees; Shift snaps to 15°.'),
      h('p', { class: 'note', style: { marginTop: '8px' } }, h('b', {}, 'Scale (S): '), 'drag a coloured cube to stretch that direction, or the white corner cube to scale evenly. Ctrl stretches one side only; Shift snaps to whole millimetres. Exact numbers go in the panel on the right.'),
      h('p', { class: 'note', style: { marginTop: '8px' } }, h('b', {}, 'Lay on face (F): '), 'click any flat face to put it down on the plate.'),
      h('p', { class: 'note', style: { marginTop: '8px' } }, h('b', {}, 'Mesh boolean (B): '), 'select parts, pick Union, Subtract or Intersect, choose which parts to keep and which cut away, check the preview, then Apply. Grouping holes instead keeps the shapes editable.'),
      h('p', { class: 'note', style: { marginTop: '8px' } }, 'Number fields accept sums like 40/2+3 and inches like 2*inch. Arrow keys step values; Shift steps by ten.'),
      h('div', { class: 'help-foot' }, h('span', { class: 'note' }, `PrintForge ${VERSION} · works offline once loaded`),
        h('button', { class: 'btn', onclick: () => { d.close(); this.openRecovery(); } }, 'Recover an earlier version…'),
        this.installPrompt ? h('button', { class: 'btn primary', onclick: async () => { const p = this.installPrompt; this.installPrompt = null; p.prompt(); d.close(); } }, 'Install as an app') : null));
  }
  modal(title, ...body) {
    const d = document.getElementById('modal'); let foot = null;
    if (body.length && body[body.length - 1]?.classList?.contains('modal-foot')) foot = body.pop();
    d.replaceChildren(h('div', { class: 'modal-head' }, h('h3', {}, title), h('button', { class: 'btn', onclick: () => d.close(), 'aria-label': 'Close' }, 'Close')), h('div', { class: 'modal-body' }, ...body), foot);
    d.showModal(); return d;
  }
  closeDrawers() { document.getElementById('app').classList.remove('show-left', 'show-right'); }
  setMode(m) {
    this.mode = m; this.view.mode = m; if (this.view?.r) this.applyPrinter();
    document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
    document.getElementById('layerbar').hidden = m !== 'prepare' || !this.prepPanel;
    this._updateToolbar();
    this.emit('mode', m); this._changed();
  }

  // ------------------------------------------------------------ chrome & keyboard
  _bindChrome() {
    document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); this.cmd(b.dataset.cmd); }));
    document.addEventListener('click', (e) => { if (!e.target.closest('.dropdown')) this.closeMenus(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeMenus(); });
    document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { const r = this.view.setView(b.dataset.view); if (b.dataset.view === 'proj') b.querySelector('span').textContent = r ? 'Persp' : 'Ortho'; }));
    document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => this.setMode(b.dataset.mode)));
    document.querySelectorAll('[data-drawer]').forEach((b) => b.addEventListener('click', () => { const app = document.getElementById('app'); const c = `show-${b.dataset.drawer}`; const on = !app.classList.contains(c); app.classList.remove('show-left', 'show-right'); if (on) app.classList.add(c); }));
    const dn = document.getElementById('docName');
    dn.addEventListener('change', () => this.scene.edit('rename design', () => { this.scene.name = dn.value.trim() || 'Untitled design'; }));
    dn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') dn.blur(); });
    document.getElementById('fileOpen').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.openProject(f); e.target.value = ''; });
    document.getElementById('fileImport').addEventListener('change', (e) => {
      const files = [...e.target.files]; e.target.value = '';
      const gc = files.filter((f) => /\.(gcode|gco|g)$|\.gcode\.3mf$/i.test(f.name)); if (gc.length) this.loadGcode?.(gc[0]);
      const rest = files.filter((f) => !gc.includes(f)); if (rest.length) this.importFiles(rest);
    });
    const stage = document.getElementById('stage');
    // Drop files anywhere in the window: a full-window drop zone shows what will happen.
    const zone = h('div', { class: 'drop-zone', hidden: true, 'aria-hidden': 'true' }, h('div', {}, h('b', {}, 'Drop to open'), h('span', {}, 'STL, OBJ, 3MF, GLB, a PrintForge project or sliced G-code')));
    document.body.appendChild(zone); let depth = 0;
    const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    window.addEventListener('dragenter', (e) => { if (!isFiles(e)) return; e.preventDefault(); depth++; zone.hidden = false; });
    window.addEventListener('dragleave', (e) => { if (!isFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) zone.hidden = true; });
    window.addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!isFiles(e)) return; depth = 0; zone.hidden = true;
      if (e.target.closest?.('dialog[open], input[type=file]')) return; // a dialog's own file field handles it
      e.preventDefault(); const files = [...e.dataTransfer.files]; if (!files.length) return;
      if (document.getElementById('modal').open) return;
      const gc = files.find((f) => /\.(gcode|gco|g)$|\.gcode\.3mf$/i.test(f.name)); if (gc) { this.loadGcode?.(gc); return; }
      const proj = files.find((f) => /\.(pforge|json)$/i.test(f.name)); if (proj) this.openProject(proj); else this.importFiles(files);
    });
    // warn before leaving only when the latest changes are not safely stored
    window.addEventListener('beforeunload', (e) => { if (this.scene.objects.length && (this.saveState === 'failed' || this.saveState === 'saving')) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('keydown', (e) => this._key(e));
  }
  _key(e) {
    const t = e.target; if (t.matches?.('input, textarea, select, [contenteditable]') || document.getElementById('modal').open) return;
    const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase(); const s = this.scene;
    const go = (fn) => { e.preventDefault(); fn(); };
    if (mod && k === 'z') return go(() => (e.shiftKey ? s.redo() : s.undo()));
    if (mod && k === 'y') return go(() => s.redo());
    if (mod && k === 'd') return go(() => this.cmd('duplicate'));
    if (mod && k === 'g') return go(() => this.cmd(e.shiftKey ? 'unmerge' : 'merge'));
    if (mod && k === 'a') return go(() => this.cmd('selectAll'));
    if (mod && k === 's') return go(() => this.cmd('save'));
    if (mod && k === 'o') return go(() => this.cmd('open'));
    if (mod && k === 'e') return go(() => this.export('stl'));
    if (mod && k === 'c') { this._clip = s.selected().map(cloneObj); return; }
    if (mod && k === 'v') return go(() => { if (!this._clip?.length) return; const copies = this._clip.map(cloneObj); copies.forEach((c) => { c.pos = [c.pos[0] + 10, c.pos[1] + 10, c.pos[2]]; }); s.edit('paste', () => { s.objects.push(...copies); s.selection = new Set(copies.map((c) => c.id)); }); s.emit('select'); });
    if (mod) return;
    const sel = s.selected();
    if (k === 'delete' || k === 'backspace') return go(() => this.cmd('delete'));
    if (k === 'escape') return go(() => { if (this.view.measure) this.view.setMeasure(false); else if (this.filletTool) this.closeFillet(); else if (this.boolTool) this.closeBoolean(); else if (this.view.tool === 'flatten') this.setTool('move'); else s.clearSelection(); });
    // Tool keys follow Bambu Studio: M move, R rotate, S scale, F lay on face, C cut, B boolean; U measure, Z fit.
    if (k === 'm') return go(() => this.setTool('move'));
    if (k === 'r' && e.shiftKey) return go(() => this.cmd('rotZ'));
    if (k === 'r') return go(() => this.setTool('rotate'));
    if (k === 's') return go(() => this.setTool('scale'));
    if (k === 'f') return go(() => this.setTool('flatten'));
    if (k === 'b') return go(() => this.openBoolean());
    if (k === 'e') return go(() => this.openFillet?.());
    if (k === 'c') return go(() => this.openCut());
    if (k === 'u') return go(() => this.view.setMeasure(!this.view.measure));
    if (k === 'z') return go(() => this.view.fit());
    if (k === 'x') return go(() => this.toggleSection?.());
    if (e.key === '\\') return go(() => this.toggleFocus?.());
    if (e.key === '[') return go(() => this.togglePanel?.('left'));
    if (e.key === ']') return go(() => this.togglePanel?.('right'));
    if (k === 'h') return go(() => this.cmd('toggleHole'));
    if (k === 'g') return go(() => { const order = ['move', 'rotate', 'scale']; this.view.setTool(order[(order.indexOf(this.view.tool) + 1) % 3]); this.toast(`${this.view.tool[0].toUpperCase()}${this.view.tool.slice(1)} tool`); });
    if (k === 'd') return go(() => this.cmd('drop'));
    if (k === '?') return go(() => this.showHelp());
    const views = { 1: 'front', 2: 'back', 3: 'right', 4: 'left', 5: 'top', 6: 'bottom', 7: 'iso', 0: 'iso' }; if (views[k]) return go(() => this.view.setView(views[k]));
    if (k === '9') return go(() => { const r = this.view.setView('proj'); document.getElementById('projBtn').querySelector('span').textContent = r ? 'Persp' : 'Ortho'; });
    const step = (e.shiftKey ? 10 : 1) * (s.settings.snap || 1);
    const nud = { arrowleft: [-step, 0, 0], arrowright: [step, 0, 0], arrowup: [0, step, 0], arrowdown: [0, -step, 0], pageup: [0, 0, step], pagedown: [0, 0, -step] }[k];
    if (nud && sel.length) return go(() => {
      // Arrow keys move relative to the camera so "up" is away from the viewer.
      let d = nud; if (k.startsWith('arrow')) { const yaw = this.view.r.cam.yaw * Math.PI / 180; const fx = -Math.cos(yaw), fy = -Math.sin(yaw); const ax = Math.abs(fx) > Math.abs(fy) ? [Math.sign(fx), 0] : [0, Math.sign(fy)]; const right = [ax[1], -ax[0]]; d = [right[0] * nud[0] + ax[0] * nud[1], right[1] * nud[0] + ax[1] * nud[1], 0]; }
      s.edit('nudge', () => sel.forEach((o) => { o.pos = [o.pos[0] + d[0], o.pos[1] + d[1], o.pos[2] + d[2]]; }), { structure: false });
    });
  }
}

const ACCENTS = [['teal', 'Teal'], ['blue', 'Blue'], ['violet', 'Violet'], ['magenta', 'Magenta'], ['orange', 'Orange'], ['green', 'Green']];
function xyzOnly(m) { const np = m.numProp, vp = m.vertProperties; if (np === 3) return new Float32Array(vp); const n = vp.length / np, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { out[i * 3] = vp[i * np]; out[i * 3 + 1] = vp[i * np + 1]; out[i * 3 + 2] = vp[i * np + 2]; } return out; }
function confirmLoss(msg) { return window.confirm(`${msg} The current design is kept as a recovery version (Help → Recover).`); }
export { xyzOnly, eulerFromMatrix };
void transformDir; void K;

export const app = new App();
window.printforge = app;
// Feature modules register themselves before start().
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); if (window.printforge) window.printforge.installPrompt = e; else window.__pfInstall = e; });
// The AI feature was removed: clear any API keys an earlier version saved in this browser.
try { for (const k of Object.keys(localStorage)) if (k.startsWith('printforge.ai')) localStorage.removeItem(k); } catch { /* storage unavailable */ }
const mods = await Promise.allSettled([import('./generators.js'), import('./sketch.js'), import('./script.js'), import('./printprep.js'), import('./textshape.js'), import('./gcode.js'), import('./palette.js'), import('./makers.js'), import('./keychains.js'), import('./signs.js'), import('./tools.js'), import('./studio.js'), import('./mold.js'), import('./models.js'), import('./texture.js'), import('./templates.js'), import('./printlink.js')]);
for (const m of mods) if (m.status === 'fulfilled' && m.value.install) app.plugins.push(m.value.install);
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});
app.start().catch((e) => { document.getElementById('loading').innerHTML = `<p style="max-width:420px;text-align:center">PrintForge could not start: ${e.message}. Use a current Chrome, Edge, Firefox or Safari, and open the page through a web server (GitHub Pages works).</p>`; console.error(e); });
