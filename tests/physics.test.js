/**
 * Regression tests for the physics engine and project presets.
 * Run with:  node tests/physics.test.js
 */
'use strict';
const assert = require('assert');
const path = require('path');

global.window = global;
require(path.join(__dirname, '../js/catalog.js'));
require(path.join(__dirname, '../js/physics.js'));
require(path.join(__dirname, '../js/state.js'));
require(path.join(__dirname, '../js/calc-statement.js'));
require(path.join(__dirname, '../js/cooling-estimate.js'));
global.TextEncoder = global.TextEncoder || require('util').TextEncoder;
require(path.join(__dirname, '../js/xlsx-template-data.js'));
require(path.join(__dirname, '../js/xlsx-export.js'));
const P = window.SGPhysics;
const S = window.SGState;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

console.log('Physics engine');
test('2×75×6 Cu busbar DC resistance @20/70 °C', () => {
  const r = P.calcBusbarResistance({ material: 'cu_100', barsPerPhase: 2, widthMm: 75, thicknessMm: 6, operatingTempC: 70, acFactorMode: 'manual', manualSFactor: 1.2 }, 50);
  near(r.rDc20_uOhmPerM, 19.157, 0.01);
  near(r.rDcT_uOhmPerM, 22.921, 0.02);
  near(3 * 1600 * 1600 * r.rAcT, 211.24, 0.5, '3-ph W/m @1600 A');
});

test('feeder current: kW mode (3P motor)', () => {
  const i = P.calcFeederCurrent({ loadInputMode: 'kw', loadKw: 75, powerFactor: 0.85, efficiency: 0.94, loadFactor: 0.85 }, 400);
  near(i, 115.2, 0.1);
});
test('feeder current: legacy motor_kw alias uses motorKW × loadPercent', () => {
  const i = P.calcFeederCurrent({ loadInputMode: 'motor_kw', motorKW: 75, loadPercent: 85, powerFactor: 0.85, efficiency: 0.94, loadFactor: 1 }, 400);
  near(i, 115.2, 0.1);
});
test('feeder current: legacy load_pct alias = rating × %', () => {
  near(P.calcFeederCurrent({ loadInputMode: 'load_pct', loadPercent: 60, ratedCurrentA: 160 }, 400), 96, 1e-9);
});
test('feeder current: legacy current_a alias = entered amps', () => {
  near(P.calcFeederCurrent({ loadInputMode: 'current_a', operatingCurrentA: 42 }, 400), 42, 1e-9);
});

test('device loss: IEC TR 60890 quadratic scaling', () => {
  const d = P.calcDeviceLoss({ ratedCurrentA: 100, ratedLossW: 55, fixedLossW: 18, phases: '3P', role: 'feeder' }, 56.76, 400, true);
  near(d.pTotalW, 18 + 55 * 0.5676 * 0.5676, 1e-6);
});

console.log('Motor starters & VSDs');
const motor = (o) => Object.assign({ role: 'feeder', phases: '3P', loadInputMode: 'kw', loadKw: 37, powerFactor: 0.86, efficiency: 0.93, loadFactor: 1, ratedCurrentA: 100 }, o);
test('DOL part load keeps magnetising current: 50% load → 58.5% of FLC', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'DOL Starter', loadFactor: 0.5 }), 400);
  near(d.iRunA / d.iFlcA, Math.sqrt(0.35 ** 2 + (1 - 0.35 ** 2) * 0.25), 1e-9);
});
test('plain kW feeder (non-motor) still scales linearly', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'MCCB', loadFactor: 0.5 }), 400);
  near(d.iRunA / d.iFlcA, 0.5, 1e-12);
});
test('VSD input current includes harmonic RMS uplift √(1+THDi²)', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'VSD / Inverter', vsdThdiPct: 40, loadFactor: 0.8 }), 400);
  near(d.iRunA, d.iFlcA * 0.8 * Math.sqrt(1.16), 1e-9);
});
test('DOL starting I²t: 10 starts/h × 5 s at 7×FLC', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'DOL Starter', startsPerHour: 10, startCurrentMultiple: 7, startTimeS: 5 }), 400);
  near(d.iEqA, d.iFlcA * Math.sqrt(1 + (50 / 3600) * 49), 1e-9);
});
test('run-time fraction gives RMS equivalent: 50% running → I·√0.5', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'DOL Starter', runTimePct: 50 }), 400);
  near(d.iEqA, d.iRunA * Math.SQRT1_2, 1e-9);
});
test('defaults (no starts, 100% run) leave current unchanged', () => {
  const d = P.calcFeederCurrentDetail(motor({ category: 'Star-Delta Starter' }), 400);
  near(d.iEqA, d.iRunA, 1e-12);
});
test('soft starter: SCR start conduction allowance = 3·V_T·I_start·(n·t/3600)', () => {
  const lib = window.SGCatalog.DEFAULT_DEVICE_TEMPLATES;
  const t = S.makeTierFromTemplate('ss-37kw', { startsPerHour: 6, startTimeS: 12, startCurrentMultiple: 3.5 }, lib);
  const det = P.calcFeederCurrentDetail(t, 400);
  const dl = P.calcDeviceLoss(t, det.iEqA, 400, true);
  near(dl.scrStartW, 3 * 1.5 * 3.5 * det.iFlcA * (72 / 3600), 0.006);
});
test('VSD accessories become I²R sub-components and add loss', () => {
  const lib = window.SGCatalog.DEFAULT_DEVICE_TEMPLATES;
  const t = S.makeTierFromTemplate('vsd-37kw', {}, lib);
  const before = P.calcDeviceLoss(t, 60, 400, true).pTotalW;
  t.vsdInputReactor = 'ac_reactor_3'; t.vsdOutputFilter = 'sine'; t.vsdEmcFilter = true;
  P.syncVsdAccessories(t);
  assert.strictEqual(t.subComponents.filter((s) => s.accessory).length, 3);
  const after = P.calcDeviceLoss(t, 60, 400, true).pTotalW;
  near(after - before, (148 + 444 + 55.5) * (60 / 80) ** 2, 0.5);
  t.vsdOutputFilter = 'none'; t.vsdInputReactor = 'none'; t.vsdEmcFilter = false;
  P.syncVsdAccessories(t);
  assert.strictEqual(t.subComponents.filter((s) => s.accessory).length, 0);
});

console.log('Presets');
const presets = ['createDefaultProject', 'createLevel2EssentialProject', 'createDualIncomerProject', 'createBlankProject'];
presets.forEach((k) => {
  test(`${k}: all scenarios finite`, () => {
    const pr = S[k]();
    P.evaluateAllScenarios(pr).forEach((sc) => {
      Object.entries(sc.result.totals).forEach(([key, v]) => assert.ok(Number.isFinite(v), `${sc.id}.${key} = ${v}`));
    });
  });
});

test('Level 2 preset: motor/fuse loads honour kW & load-% inputs, spare carries no load', () => {
  const pr = S.createLevel2EssentialProject();
  const rows = P.evaluateSwitchgear(pr, 'normal').deviceRows;
  const byTag = Object.fromEntries(rows.map((r) => [r.tag, r]));
  // 75 kW DOL @85%: FLC 135.5 A × √(0.35² + (1−0.35²)·0.85²) = 117.8 A (magnetising floor)
  near(byTag['M-101'].iOp, 117.84, 0.05, 'M-101');
  near(byTag['F-201'].iOp, 96, 0.01, 'F-201 (160 A × 60%)');
  near(byTag['F-301'].iOp, 75, 0.01, 'F-301 (125 A × 60%)');
  assert.strictEqual(byTag['SPARE-1'].role, 'spacer');
  assert.strictEqual(byTag['SPARE-1'].iOp, 0);
  assert.strictEqual(pr.config.jointResistanceUOhm, 15, 'joint resistance key normalised');
  assert.strictEqual(pr.config.hbbChamberHeightMm, 400, 'HBB chamber key normalised');
});

test('Simple mode: interconnector cable loss is a number', () => {
  const sm = P.evaluateSimpleMode(S.createDefaultProject());
  Object.values(sm.scenarios).forEach((s) => assert.ok(Number.isFinite(s.icCableW)));
});

test('IEC TR 60890: wall-backed enclosure counts covered rear at 0.5', () => {
  const pr = S.createDefaultProject();
  pr.config.installationType = 'freestanding';
  const free = P.evaluateSwitchgear(pr, 'normal').totals.effectiveAreaM2;
  pr.config.installationType = 'wall_backed';
  const wall = P.evaluateSwitchgear(pr, 'normal').totals.effectiveAreaM2;
  const r = P.evaluateSwitchgear(pr, 'normal');
  const faceArea = (r.totalWidthMm / 1000) * (r.panelHeightMm / 1000);
  near(free - wall, 0.4 * faceArea, 1e-9);
});

test('Calc statement: every preset/scenario renders, no NaN, section 6 sums to grand total', () => {
  for (const mk of ['createDefaultProject', 'createDualIncomerProject', 'createLevel2EssentialProject', 'createBlankProject']) {
    const pr = S[mk]();
    S.ensureExtras(pr);
    for (const sc of ['normal', 'n1_transfer', 'normal_future', 'worst_case']) {
      const e = P.evaluateSwitchgear(pr, sc);
      const b = window.SGCalcStatement.buildBody(pr, e);
      assert.ok(!/NaN|undefined|Infinity|\[object/.test(b), `${mk}/${sc} has bad value`);
      const s6 = b.split('<h2>6.')[1].split('</tbody>')[0];
      const sum = [...s6.matchAll(/<td class="num">([\d,.-]+)<\/td><td class="num">[\d,.]+ %/g)].reduce((a, m) => a + Number(m[1].replace(/,/g, '')), 0);
      near(sum, e.totals.grandTotalW, 1);
      for (const id of Object.keys(window.SGCalcStatement.REFS)) assert.ok(b.includes(`id="ref-${id}"`));
    }
  }
});


test('ABB datasheet templates: MCCB, DOL and star-delta values', () => {
  const C = window.SGCatalog;
  const T = (id) => C.DEFAULT_DEVICE_TEMPLATES.find((t) => t.id === id);
  near(T('mccb-630').ratedLossW, 135, 0.01, 'XT5 630 TMA: 3 × 45 W');
  const dol = T('dol-37kw');
  const ms = dol.subComponents.find((s) => /MS165-73/.test(s.name));
  const af = dol.subComponents.find((s) => /AF80/.test(s.name));
  assert.strictEqual(ms.ratedCurrentA, 73); near(ms.ratedLossW, 28.77, 0.01);
  assert.strictEqual(af.ratedCurrentA, 80); near(af.ratedLossW, 9, 0.01); near(af.fixedLossW, 2.1, 0.01);
  assert.strictEqual(ms.src.grade, 'A'); assert.strictEqual(af.src.grade, 'A');
  const sd = C.DEFAULT_DEVICE_TEMPLATES.filter((t) => /^sd-|star/i.test(t.id) && Array.isArray(t.subComponents));
  assert.ok(sd.length > 0, 'star-delta templates exist');
  sd.forEach((t) => {
    const km = t.subComponents.filter((s) => /KM1|KM3/.test(s.name));
    assert.strictEqual(km.length, 2, t.id);
    km.forEach((s) => near(s.ratedCurrentA, Number(/Ie AC-3 (\d+) A/.exec(s.name)[1]) * Math.sqrt(3), 0.01, `${t.id} ${s.name} rated at Ie·√3`));
    const km2 = t.subComponents.find((s) => /KM2/.test(s.name));
    assert.strictEqual(Number(km2.ratedLossW) + Number(km2.fixedLossW || 0), 0, 'star contactor open in run');
  });
});

test('Calc statement: grade A shown, edited datasheet value downgraded to C', () => {
  const pr = S.createDefaultProject();
  S.ensureExtras(pr);
  const tier = pr.columns.flatMap((c) => c.tiers).find((t) => (t.subComponents || []).some((s) => s.src));
  assert.ok(tier, 'a tier with datasheet sub-components');
  let b = window.SGCalcStatement.buildBody(pr, P.evaluateSwitchgear(pr, 'normal'));
  assert.ok(/>A<\/|grade-A|Grade A/.test(b), 'grade A appears');
  const sc = tier.subComponents.find((s) => s.src);
  sc.ratedLossW = Number(sc.ratedLossW) + 5;
  b = window.SGCalcStatement.buildBody(pr, P.evaluateSwitchgear(pr, 'normal'));
  assert.ok(b.includes('User-edited value (datasheet'), 'edited value flagged');
});


test('Cooling estimate: groups add up to the app total; Excel export builds', () => {
  for (const mk of ['createDefaultProject', 'createDualIncomerProject', 'createLevel2EssentialProject', 'createBlankProject']) {
    const pr = S[mk]();
    S.ensureExtras(pr);
    for (const sc of ['normal', 'n1_transfer', 'normal_future', 'worst_case']) {
      const m = window.SGCoolingEstimate.buildModel(pr, sc);
      near(m.totalW, m.grandTotalW, 0.5, `${mk}/${sc}`);
      assert.ok(['natural', 'mechanical', 'active_ac'].includes(m.room.verdictCode));
      const html = window.SGCoolingEstimate.buildBody(m);
      assert.ok(!/NaN|undefined|Infinity/.test(html), `${mk}/${sc} bad value`);
      m.refIds.forEach((id) => assert.ok(window.SGCalcStatement.REFS[id], `ref ${id} exists`));
    }
  }
  const pr = S.createDefaultProject();
  S.ensureExtras(pr);
  const m = window.SGCoolingEstimate.buildModel(pr, 'normal');
  assert.ok(m.lines.some((l) => /DOL starters \(4×\)/.test(l.name)), 'DOL starters not mistaken for star-delta');
  assert.strictEqual(m.room.verdictCode, 'natural');
  assert.strictEqual(window.SGCoolingEstimate.buildModel(pr, 'worst_case').room.verdictCode, 'mechanical');
  const bytes = window.SGXlsxExport.buildCoolingEstimateXlsxBytes(pr, 'normal');
  assert.ok(bytes.length > 2000);
});


test('Cooling estimate register: every figure has an entry and rows reproduce their result', () => {
  const pr = S.createDefaultProject();
  S.ensureExtras(pr);
  const m = window.SGCoolingEstimate.buildModel(pr, 'normal');
  const ids = new Set(m.calcs.map((c) => c.id));
  m.lines.forEach((l) => assert.ok(ids.has(l.calc), `${l.name} has a calc entry`));
  ['total', 'ev', 'Q', 'dT', 'rho', 'V', 'ach', 'nat', 'area', 'tNat', 'verdict'].forEach((k) => assert.ok(ids.has(m.ids[k]), k));
  m.calcs.forEach((c) => { assert.ok(c.eq && c.subst && c.result != null, `${c.id} complete`); });
  const W = m.work;
  W.hbbSegs.forEach((s) => near((s.n * s.I * s.I * s.rAc + s.neutralWPerM) * s.L + 3 * s.I * s.I * s.jointR, s.W, 1e-6));
  W.vbbSecs.forEach((v) => near((v.n * v.I * v.I * v.rAc + v.neutralWPerM) * v.L, v.W, 1e-6));
  W.links.filter((l) => !l.cable).forEach((l) => near(l.wPerM * l.L + l.jointN * l.I * l.I * l.jointR, l.W, 1e-6));
  W.deviceGroups.forEach((g) => g.devices.forEach((d) => {
    d.comps.forEach((c) => {
      const r = c.In > 0 ? d.iOp / c.In : 0;
      const fac = c.model === 'vsd' ? 0.25 + 0.75 * r : c.model === 'quad' ? r * r * c.poleScale : 0;
      near(c.Pfix + c.Pn * fac, c.W, 1e-6, `${d.tag} ${c.name}`);
    });
  }));
  const html = window.SGCoolingEstimate.buildBody(m);
  m.calcs.forEach((c) => assert.ok(html.includes(`id="calc-${c.id}"`), `${c.id} printed`));
  (html.match(/href="#calc-(C\d+)"/g) || []).forEach((h) => assert.ok(ids.has(h.slice(12, -1)), `link ${h} resolves`));
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
