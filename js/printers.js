// Build volumes (width x depth x height, mm) of common printers with a 0.4 mm nozzle.
// Build volumes are public manufacturer specifications. The last number is a rough average power draw in watts while
// printing PLA (not the power supply rating): an estimate to start from, editable in the cost calculator.
export const PRINTERS = [
  ['bambu-lab-a1-mini', 'Bambu Lab', 'A1 mini', 180, 180, 180, 75], ['bambu-lab-a1', 'Bambu Lab', 'A1', 256, 256, 256, 100],
  ['bambu-lab-p1s', 'Bambu Lab', 'P1S / P1P', 256, 256, 250, 110], ['bambu-lab-x1-carbon', 'Bambu Lab', 'X1 Carbon / X1E', 256, 256, 250, 110],
  ['bambu-lab-h2d', 'Bambu Lab', 'H2D', 350, 320, 325, 200], ['bambu-lab-h2s', 'Bambu Lab', 'H2S', 340, 320, 340, 190],
  ['prusa-mini', 'Prusa', 'MINI+', 180, 180, 180, 60], ['prusa-mk4s', 'Prusa', 'MK4S / MK4', 250, 210, 220, 80], ['prusa-mk3s', 'Prusa', 'MK3S+', 250, 210, 210, 80],
  ['prusa-core-one', 'Prusa', 'CORE One', 250, 220, 270, 90], ['prusa-xl', 'Prusa', 'XL', 360, 360, 360, 150],
  ['creality-ender-3-v3', 'Creality', 'Ender-3 V3 / V3 SE', 220, 220, 250, 110], ['creality-ender-3-s1', 'Creality', 'Ender-3 S1 / S1 Pro', 220, 220, 270, 120],
  ['creality-ender-3-v3-plus', 'Creality', 'Ender-3 V3 Plus', 300, 300, 330, 170], ['creality-k1', 'Creality', 'K1 / K1C / K1 SE', 220, 220, 250, 130],
  ['creality-k1-max', 'Creality', 'K1 Max', 300, 300, 300, 180], ['creality-k2-plus', 'Creality', 'K2 Plus', 350, 350, 350, 250],
  ['elegoo-neptune-4', 'Elegoo', 'Neptune 4 / 4 Pro', 225, 225, 265, 110], ['elegoo-neptune-4-max', 'Elegoo', 'Neptune 4 Max', 420, 420, 480, 250], ['elegoo-centauri-carbon', 'Elegoo', 'Centauri Carbon', 256, 256, 256, 120],
  ['anycubic-kobra-3', 'Anycubic', 'Kobra 3', 250, 250, 260, 110], ['anycubic-kobra-s1', 'Anycubic', 'Kobra S1', 250, 250, 250, 120],
  ['qidi-q1-pro', 'Qidi', 'Q1 Pro', 245, 245, 240, 130], ['qidi-plus4', 'Qidi', 'Plus4', 305, 305, 280, 200],
  ['voron-2.4-300', 'Voron', '2.4 (300)', 300, 300, 280, 200], ['voron-trident-250', 'Voron', 'Trident (250)', 250, 250, 250, 170],
  ['snapmaker-u1', 'Snapmaker', 'U1', 270, 270, 270, 140], ['flashforge-ad5m', 'Flashforge', 'Adventurer 5M', 220, 220, 220, 110],
  ['custom', 'Custom', 'Custom size', 200, 200, 200, 120],
].map(([id, vendor, model, w, d, h, watts]) => ({ id, vendor, model, w, d, h, watts }));
export const printerById = (id) => PRINTERS.find((p) => p.id === id) || PRINTERS[3];

// price: a starting value in rupees per kg; the cost calculator remembers your own prices.
export const MATERIALS = {
  pla: { label: 'PLA', density: 1.24, price: 1000, speed: 1 }, petg: { label: 'PETG', density: 1.27, price: 1000, speed: 0.85 },
  abs: { label: 'ABS', density: 1.04, price: 1100, speed: 0.9 }, asa: { label: 'ASA', density: 1.07, price: 1700, speed: 0.9 },
  tpu: { label: 'TPU', density: 1.21, price: 1800, speed: 0.4 }, pa: { label: 'PA / Nylon', density: 1.14, price: 3500, speed: 0.7 },
  pc: { label: 'PC', density: 1.2, price: 3000, speed: 0.7 },
};
