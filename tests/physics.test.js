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
  near(byTag['M-101'].iOp, 115.2, 0.1, 'M-101');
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

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
