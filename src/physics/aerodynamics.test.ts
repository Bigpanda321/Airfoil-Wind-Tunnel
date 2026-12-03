import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNacaCode, generateNacaAirfoil } from './naca';
import {
  computePolarCurve,
  isPointInsideContour,
  solveAirfoilFlow,
} from './aerodynamics';
import {
  buildFlowGrid,
  computePitchFromPointer,
  localToWorldAirfoil,
  localVelocityToWorld,
  sampleFlowGrid,
  worldToLocalAirfoil,
} from './tunnelGrid';
import { computePitotAndManometer } from './manometer';

test('NACA 4-digit code formatting and contour closure', () => {
  assert.equal(formatNacaCode({ m: 0, p: 4, t: 12 }), '0012');
  assert.equal(formatNacaCode({ m: 2, p: 4, t: 12 }), '2412');
  assert.equal(formatNacaCode({ m: 4, p: 4, t: 8 }), '4408');

  const naca2412 = generateNacaAirfoil({ m: 2, p: 4, t: 12 }, 24);
  assert.equal(naca2412.code, '2412');
  assert.equal(naca2412.contour.length, 49);
  assert.deepEqual(naca2412.contour[0], { x: 1, y: 0 });
  assert.deepEqual(naca2412.contour[naca2412.contour.length - 1], { x: 1, y: 0 });
  assert.ok(Math.abs(naca2412.zeroLiftAngleDeg - -2.08) < 0.35);
});

test('Symmetric NACA 0012 produces zero lift at 0 deg and linear lift slope at 5 deg', () => {
  const naca0012 = generateNacaAirfoil({ m: 0, p: 0, t: 12 }, 24);
  const solZero = solveAirfoilFlow(naca0012, 0, 45);
  assert.ok(Math.abs(solZero.cl) < 0.02, `Expected ~0 lift, got ${solZero.cl}`);
  assert.equal(solZero.stallFactor, 0);

  const solFive = solveAirfoilFlow(naca0012, 5, 45);
  assert.ok(
    solFive.cl > 0.5 && solFive.cl < 0.72,
    `Expected Cl around 0.55-0.65 at 5 deg, got ${solFive.cl}`
  );
  assert.ok(solFive.cd > 0.005 && solFive.cd < 0.04);
  assert.ok(solFive.liftForceN > 500);
});

test('Cambered NACA 2412 produces positive lift at 0 deg AoA', () => {
  const naca2412 = generateNacaAirfoil({ m: 2, p: 4, t: 12 }, 24);
  const sol = solveAirfoilFlow(naca2412, 0, 50);
  assert.ok(
    sol.cl > 0.18 && sol.cl < 0.35,
    `Expected positive cambered Cl around 0.25, got ${sol.cl}`
  );
  assert.ok(sol.cm < 0, 'Cambered airfoil should have negative pitching moment');
});

test('Velocity field obeys boundary containment and Bernoulli acceleration over upper surface', () => {
  const naca2412 = generateNacaAirfoil({ m: 2, p: 4, t: 12 }, 24);
  const sol = solveAirfoilFlow(naca2412, 6, 45);

  assert.equal(isPointInsideContour(0.35, 0.0, naca2412.contour), true);
  assert.equal(isPointInsideContour(0.35, 0.25, naca2412.contour), false);

  const upperFlow = sol.evaluateLocalVelocity(0.3, 0.14);
  const lowerFlow = sol.evaluateLocalVelocity(0.3, -0.14);
  assert.ok(
    upperFlow.speed > lowerFlow.speed,
    `Upper flow (${upperFlow.speed}) should exceed lower flow (${lowerFlow.speed})`
  );
  assert.ok(upperFlow.cp < lowerFlow.cp, 'Upper surface should have lower pressure Cp');
});

test('High angle of attack triggers stall separation and drag rise', () => {
  const naca0012 = generateNacaAirfoil({ m: 0, p: 0, t: 12 }, 24);
  const peak = solveAirfoilFlow(naca0012, 14, 45);
  const stalled = solveAirfoilFlow(naca0012, 21, 45);

  assert.equal(peak.stallFactor, 0);
  assert.ok(stalled.stallFactor > 0.7, `Expected stallFactor > 0.7, got ${stalled.stallFactor}`);
  assert.ok(stalled.cd > peak.cd * 3, 'Drag must surge dramatically in stall');
  assert.ok(stalled.cl < peak.cl, `Expected post-stall Cl (${stalled.cl}) < peak Cl (${peak.cl})`);
  assert.ok(stalled.cl < stalled.clInviscid * 0.65);

  const polar = computePolarCurve(naca0012, 45);
  assert.ok(polar.length >= 15);
});

test('World-to-local transforms and flow grid preserve horizontal freestream and nose-up pitch', () => {
  const naca2412 = generateNacaAirfoil({ m: 2, p: 4, t: 12 }, 24);
  const sol = solveAirfoilFlow(naca2412, 10, 50);
  const grid = buildFlowGrid(sol, 48, 32);

  // Leading edge (0, 0) at +10 deg AoA should sit above pivot (pivotY = 0)
  const leWorld = localToWorldAirfoil(0, 0, 0, 0, 1, 10);
  const teWorld = localToWorldAirfoil(1, 0, 0, 0, 1, 10);
  assert.ok(leWorld.wy > 0, `Leading edge should pitch up, got wy=${leWorld.wy}`);
  assert.ok(teWorld.wy < 0, `Trailing edge should pitch down, got wy=${teWorld.wy}`);

  // Round-trip check
  const back = worldToLocalAirfoil(leWorld.wx, leWorld.wy, 0, 0, 1, 10);
  assert.ok(Math.abs(back.lx) < 1e-9 && Math.abs(back.ly) < 1e-9);

  // Far upstream wind should be horizontal (+1, 0)
  const loc = worldToLocalAirfoil(-6, 0, 0, 0, 1, 10);
  const s = sampleFlowGrid(grid, sol, loc.lx, loc.ly, 0);
  const worldV = localVelocityToWorld(s.vx, s.vy, 10);
  assert.ok(Math.abs(worldV.vx - 1) < 0.05, `Expected horizontal vx~1, got ${worldV.vx}`);
  assert.ok(Math.abs(worldV.vy) < 0.08, `Expected horizontal vy~0, got ${worldV.vy}`);
});

test('Dragging tail up leans head down (negative AoA) and dragging head up raises nose (positive AoA)', () => {
  // Tail moved UP (+0.2) to the right of pivot (+0.85) => negative AoA
  const tailUpAoA = computePitchFromPointer(0.85, 0.2, 0, 0, 'tail');
  assert.ok(tailUpAoA < -10, `Expected negative AoA when tail moves up, got ${tailUpAoA}`);
  const leWhenTailUp = localToWorldAirfoil(0, 0, 0, 0, 1, tailUpAoA);
  assert.ok(leWhenTailUp.wy < 0, 'Head must lean down when tail moves up');

  // Head moved UP (+0.15) to the left of pivot (-0.3) => positive AoA
  const headUpAoA = computePitchFromPointer(-0.3, 0.15, 0, 0, 'head');
  assert.ok(headUpAoA > 15, `Expected positive AoA when head moves up, got ${headUpAoA}`);
});

test('Pitot-static tube recovers freestream speed and manometer tubes show higher suction near leading edge', () => {
  const naca2412 = generateNacaAirfoil({ m: 2, p: 4, t: 12 }, 24);
  const sol = solveAirfoilFlow(naca2412, 6, 45);
  const pm = computePitotAndManometer(naca2412, sol, 0.25);

  assert.ok(Math.abs(pm.derivedSpeedMs - 45) < 0.01);
  assert.ok(pm.pitotHeadMmH2O > 120 && pm.pitotHeadMmH2O < 135);
  assert.equal(pm.stations.length, 4);

  // At +6 deg AoA, 10% chord should have higher suction (lower Cp, higher deltaCp) than 70% chord
  const tap10 = pm.stations[0];
  const tap70 = pm.stations[3];
  assert.ok(tap10.cpUpper < tap70.cpUpper, 'Leading suction peak must exceed aft tap');
  assert.ok(tap10.deltaCp > tap70.deltaCp, 'Forward station contributes more local lift');
  assert.ok(tap10.headUpperMmH2O > 0, 'Upper suction pulls manometer column upward');

  // Integrated manometer CL should match panel CL closely in attached flow
  assert.ok(
    Math.abs(pm.manometerEstimatedCl - sol.cl) < 0.15,
    `Expected manometer CL (${pm.manometerEstimatedCl}) close to panel CL (${sol.cl})`
  );
});
