import { NacaGeometry, Point2D } from './naca';

export interface Panel {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  length: number;
  theta: number;
  cosT: number;
  sinT: number;
  /** Outward unit normal */
  nx: number;
  ny: number;
  gammaA: number;
  gammaB: number;
  cp: number;
  vt: number;
}

export interface AeroSolution {
  panels: Panel[];
  /** Airfoil contour points in local chord space [0, 1] */
  contour: Point2D[];
  angleOfAttackDeg: number;
  windSpeedMs: number;
  /** Lift coefficient (includes viscous/stall correction) */
  cl: number;
  /** Inviscid potential-flow lift coefficient */
  clInviscid: number;
  /** Drag coefficient */
  cd: number;
  /** Pitching moment coefficient about quarter chord */
  cm: number;
  /** Lift-to-drag ratio */
  ldRatio: number;
  /** Stall factor 0 (attached) to 1 (fully stalled) */
  stallFactor: number;
  /** Critical stall angle in degrees */
  stallAngleDeg: number;
  /** Reynolds number at 1.0m reference chord */
  reynolds: number;
  /** Dynamic pressure in Pascals (1/2 * rho * V^2) */
  dynamicPressurePa: number;
  /** Lift per unit span (N/m) for 1m chord */
  liftForceN: number;
  /** Drag per unit span (N/m) for 1m chord */
  dragForceN: number;
  /** Stagnation point normalized chord position [0..1] */
  stagnationX: number;
  /** Surface Cp along upper and lower surfaces */
  surfaceCp: { x: number; cpUpper: number; cpLower: number }[];
  /** Evaluate normalized velocity vector (vx/Vinf, vy/Vinf) in airfoil local coordinates */
  evaluateLocalVelocity: (lx: number, ly: number, timeSec?: number) => {
    vx: number;
    vy: number;
    speed: number;
    cp: number;
  };
}

export interface PolarPoint {
  alphaDeg: number;
  cl: number;
  cd: number;
  ld: number;
}

const AIR_DENSITY = 1.225; // kg/m^3 at sea level
const AIR_KINEMATIC_VISCOSITY = 1.48e-5; // m^2/s
const REF_CHORD_M = 1.0;

/**
 * Solves dense linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length;
  const M = A.map((row) => new Float64Array(row));
  const rhs = new Float64Array(b);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }

    if (maxRow !== col) {
      const tmpRow = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmpRow;
      const tmpB = rhs[col];
      rhs[col] = rhs[maxRow];
      rhs[maxRow] = tmpB;
    }

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) continue;

    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        M[row][k] -= factor * M[col][k];
      }
      rhs[row] -= factor * rhs[col];
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = rhs[i];
    for (let k = i + 1; k < n; k++) {
      sum -= M[i][k] * x[k];
    }
    x[i] = Math.abs(M[i][i]) > 1e-12 ? sum / M[i][i] : 0;
  }
  return x;
}

/**
 * Velocity induced at (px, py) by a linear-strength clockwise vortex panel
 * with unit gamma_a = 1, gamma_b = 0 (coeff A) and gamma_a = 0, gamma_b = 1 (coeff B).
 */
function panelLinearVortexInfluence(
  px: number,
  py: number,
  panel: Panel,
  isSelf = false
): { ua: number; va: number; ub: number; vb: number } {
  const dx = px - panel.x1;
  const dy = py - panel.y1;
  const X = dx * panel.cosT + dy * panel.sinT;
  const Z = -dx * panel.sinT + dy * panel.cosT;
  const l = panel.length;

  let uLocalA: number;
  let wLocalA: number;
  let uLocalB: number;
  let wLocalB: number;

  if (isSelf) {
    uLocalA = 0.25;
    uLocalB = 0.25;
    wLocalA = -1 / (2 * Math.PI);
    wLocalB = 1 / (2 * Math.PI);
  } else {
    const r1Sq = Math.max(1e-10, X * X + Z * Z);
    const r2Sq = Math.max(1e-10, (X - l) * (X - l) + Z * Z);
    const lnRatio = 0.5 * Math.log(r2Sq / r1Sq);
    const dTheta = Math.atan2(Z * l, X * (X - l) + Z * Z);

    const iu0 = dTheta;
    const iu1 = X * dTheta + Z * lnRatio;
    const iw0 = lnRatio;
    const iw1 = X * lnRatio + l - Z * dTheta;

    const inv2Pi = 1 / (2 * Math.PI);
    uLocalA = inv2Pi * (iu0 - iu1 / l);
    uLocalB = inv2Pi * (iu1 / l);
    wLocalA = inv2Pi * (iw0 - iw1 / l);
    wLocalB = inv2Pi * (iw1 / l);
  }

  return {
    ua: uLocalA * panel.cosT - wLocalA * panel.sinT,
    va: uLocalA * panel.sinT + wLocalA * panel.cosT,
    ub: uLocalB * panel.cosT - wLocalB * panel.sinT,
    vb: uLocalB * panel.sinT + wLocalB * panel.cosT,
  };
}

/**
 * Ray-casting point-in-polygon check in normalized airfoil coordinates.
 */
export function isPointInsideContour(
  x: number,
  y: number,
  contour: Point2D[]
): boolean {
  if (x < -0.02 || x > 1.02 || y < -0.35 || y > 0.35) return false;
  let inside = false;
  for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
    const xi = contour[i].x;
    const yi = contour[i].y;
    const xj = contour[j].x;
    const yj = contour[j].y;

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Estimates critical stall angle based on thickness and camber.
 */
export function estimateStallAngleDeg(geometry: NacaGeometry): number {
  const t = geometry.maxThickness;
  const m = geometry.maxCamber;
  // Thicker sections (around 12-18%) delay leading-edge separation; very thin sections stall earlier
  const thicknessBonus = Math.min(4.5, Math.max(-4.5, (t - 0.12) * 38));
  const camberShift = m * 22;
  return 14.5 + thicknessBonus + camberShift;
}

/**
 * Solves 2D potential flow + viscous/stall model for the given NACA airfoil,
 * angle of attack (degrees), and wind speed (m/s).
 */
export function solveAirfoilFlow(
  geometry: NacaGeometry,
  angleOfAttackDeg: number,
  windSpeedMs: number,
  verticalBias = 0
): AeroSolution {
  const contour = geometry.contour;
  const numNodes = contour.length;
  const numPanels = numNodes - 1;
  const alphaRad = (angleOfAttackDeg * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);

  const panels: Panel[] = [];
  for (let i = 0; i < numPanels; i++) {
    const p1 = contour[i];
    const p2 = contour[i + 1];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const length = Math.hypot(dx, dy);
    const theta = Math.atan2(dy, dx);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    panels.push({
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      cx: 0.5 * (p1.x + p2.x),
      cy: 0.5 * (p1.y + p2.y),
      length,
      theta,
      cosT,
      sinT,
      // Outward normal for clockwise contour
      nx: -sinT,
      ny: cosT,
      gammaA: 0,
      gammaB: 0,
      cp: 0,
      vt: 0,
    });
  }

  // Build (numNodes x numNodes) linear system for nodal vortex strengths gamma_0 .. gamma_{numNodes-1}
  const A: Float64Array[] = Array.from(
    { length: numNodes },
    () => new Float64Array(numNodes)
  );
  const b = new Float64Array(numNodes);

  for (let i = 0; i < numPanels; i++) {
    const pi = panels[i];
    // Slightly offset collocation point outward along normal for crisp boundary evaluation
    const cx = pi.cx + pi.nx * 1e-6;
    const cy = pi.cy + pi.ny * 1e-6;

    for (let j = 0; j < numPanels; j++) {
      const pj = panels[j];
      const inf = panelLinearVortexInfluence(cx, cy, pj, i === j);
      const vnA = inf.ua * pi.nx + inf.va * pi.ny;
      const vnB = inf.ub * pi.nx + inf.vb * pi.ny;
      A[i][j] += vnA;
      A[i][j + 1] += vnB;
    }

    // V_inf . n_i + V_vortex . n_i = 0 => V_vortex . n_i = -(cosA * nx + sinA * ny)
    b[i] = -(cosA * pi.nx + sinA * pi.ny);
  }

  // Kutta condition at trailing edge: gamma_0 + gamma_{N} = 0
  A[numPanels][0] = 1;
  A[numPanels][numNodes - 1] = 1;
  b[numPanels] = 0;

  const gamma = solveLinearSystem(A, b);

  let totalCirculation = 0;
  let momentQuarterChord = 0;

  for (let i = 0; i < numPanels; i++) {
    const p = panels[i];
    p.gammaA = gamma[i];
    p.gammaB = gamma[i + 1];
    const panelGamma = 0.5 * (p.gammaA + p.gammaB) * p.length;
    totalCirculation += panelGamma;
  }

  for (let i = 0; i < numPanels; i++) {
    const p = panels[i];
    // Evaluate exact velocity just outside the surface (+1e-4 along normal) for smooth Cp.
    const eps = 1e-4;
    const px = p.cx + p.nx * eps;
    const py = p.cy + p.ny * eps;
    let vx = cosA;
    let vy = sinA;
    for (let j = 0; j < numPanels; j++) {
      const pj = panels[j];
      const inf = panelLinearVortexInfluence(px, py, pj, false);
      vx += inf.ua * pj.gammaA + inf.ub * pj.gammaB;
      vy += inf.va * pj.gammaA + inf.vb * pj.gammaB;
    }
    const vt = vx * p.cosT + vy * p.sinT;
    p.vt = vt;
    p.cp = 1 - (vx * vx + vy * vy);

    // Pressure force contribution to pitching moment around quarter-chord (0.25, 0)
    const rx = p.cx - 0.25;
    const ry = p.cy;
    // Pressure acts inward: -Cp * (nx, ny) * length
    const fx = -p.cp * p.nx * p.length;
    const fy = -p.cp * p.ny * p.length;
    // Aerodynamic nose-up positive pitching moment about quarter-chord (0.25, 0)
    momentQuarterChord -= rx * fy - ry * fx;
  }

  // Inviscid lift coefficient: CL = 2 * Gamma / (Vinf * c), here Vinf = 1, c = 1
  const clInviscid = 2 * totalCirculation;

  // Reynolds number & aerodynamic viscous/stall corrections
  const speed = Math.max(1, windSpeedMs);
  const reynolds = (speed * REF_CHORD_M) / AIR_KINEMATIC_VISCOSITY;
  const stallAngleDeg = estimateStallAngleDeg(geometry);
  const negativeStallDeg = -(stallAngleDeg - geometry.maxCamber * 35);

  let stallFactor = 0;
  if (angleOfAttackDeg > stallAngleDeg) {
    stallFactor = Math.min(1, (angleOfAttackDeg - stallAngleDeg) / 4.5);
  } else if (angleOfAttackDeg < negativeStallDeg) {
    stallFactor = Math.min(1, (negativeStallDeg - angleOfAttackDeg) / 4.5);
  }
  // Smooth S-curve stall onset
  const smoothStall = stallFactor * stallFactor * (3 - 2 * stallFactor);

  // Subtle ground/ceiling proximity effect when placed near tunnel walls
  const wallFactor = 1 + 0.08 * Math.pow(verticalBias, 2);

  // Post-stall lift blends from attached potential flow toward flat-plate separated lift
  const flatPlateCl = 0.92 * Math.sin(2 * alphaRad);
  const cl =
    ((1 - 0.82 * smoothStall) * clInviscid + 0.82 * smoothStall * flatPlateCl) *
    wallFactor;

  // Viscous skin friction + form drag + induced/pressure stall drag
  const cfTurbulent = 0.074 / Math.pow(Math.max(5e4, reynolds), 0.2);
  const formFactor = 1 + 2.0 * geometry.maxThickness + 60 * Math.pow(geometry.maxThickness, 4);
  const cd0 = 2 * cfTurbulent * formFactor;
  const cdAlpha = 0.008 * Math.pow(Math.sin(alphaRad), 2) + 0.012 * cl * cl;
  const cdStall = 1.18 * smoothStall * Math.pow(Math.sin(alphaRad), 2) + 0.28 * smoothStall;
  const cd = Math.max(0.004, cd0 + cdAlpha + cdStall);

  const ldRatio = cd > 1e-6 ? cl / cd : 0;
  const dynamicPressurePa = 0.5 * AIR_DENSITY * speed * speed;
  const liftForceN = cl * dynamicPressurePa * REF_CHORD_M;
  const dragForceN = cd * dynamicPressurePa * REF_CHORD_M;

  // Stagnation point estimation near leading edge (minimum speed panel on front half)
  let stagnationX = 0;
  let minSpeedSq = Infinity;
  for (let i = 0; i < numPanels; i++) {
    const p = panels[i];
    if (p.cx < 0.25) {
      const spSq = 1 - p.cp;
      if (spSq < minSpeedSq) {
        minSpeedSq = spSq;
        stagnationX = p.cx;
      }
    }
  }

  // Pair upper & lower Cp values along chord
  const half = numPanels / 2;
  const surfaceCp: { x: number; cpUpper: number; cpLower: number }[] = [];
  for (let i = 0; i < half; i++) {
    const lowerPanel = panels[half - 1 - i];
    const upperPanel = panels[half + i];
    surfaceCp.push({
      x: 0.5 * (lowerPanel.cx + upperPanel.cx),
      cpUpper: upperPanel.cp,
      cpLower: lowerPanel.cp,
    });
  }

  // Velocity evaluator in airfoil local coordinates (chord along [0,1])
  const evaluateLocalVelocity = (lx: number, ly: number, timeSec = 0) => {
    if (isPointInsideContour(lx, ly, contour)) {
      return { vx: 0, vy: 0, speed: 0, cp: 1 };
    }

    let vx = cosA;
    let vy = sinA;

    for (let j = 0; j < numPanels; j++) {
      const pj = panels[j];
      const inf = panelLinearVortexInfluence(lx, ly, pj, false);
      vx += inf.ua * pj.gammaA + inf.ub * pj.gammaB;
      vy += inf.va * pj.gammaA + inf.vb * pj.gammaB;
    }

    // When stalled, inject separated wake deficit & vortex shedding downstream of upper surface
    if (smoothStall > 0.02) {
      // Transform to wind-aligned trailing-edge wake coordinates
      const dxTe = lx - 0.55;
      const dyTe = ly;
      const along = dxTe * cosA + dyTe * sinA;
      const cross = -dxTe * sinA + dyTe * cosA;
      if (along > -0.1) {
        const wakeWidth = 0.14 + 0.22 * Math.max(0, along) + 0.12 * smoothStall;
        const envX = Math.exp(-Math.max(0, along) * 0.45) * (1 / (1 + Math.exp(-along * 8)));
        const envY = Math.exp(-(cross * cross) / (2 * wakeWidth * wakeWidth));
        const wakeMask = smoothStall * envX * envY;

        if (wakeMask > 0.01) {
          // Slow down separated wake & add alternating Karman vortex street wave
          const strouhal = 3.2;
          const phase = along * 6.5 - timeSec * strouhal * Math.max(0.5, speed / 35);
          const swirlY = 0.34 * wakeMask * Math.sin(phase);
          const swirlX = -0.58 * wakeMask * (0.7 + 0.3 * Math.cos(phase));

          vx += swirlX * cosA - swirlY * sinA;
          vy += swirlX * sinA + swirlY * cosA;
        }
      }
    }

    const speedSq = vx * vx + vy * vy;
    const clampedSpeed = Math.min(3.2, Math.sqrt(speedSq));
    return {
      vx,
      vy,
      speed: clampedSpeed,
      cp: Math.max(-3.5, Math.min(1.0, 1 - speedSq)),
    };
  };

  return {
    panels,
    contour,
    angleOfAttackDeg,
    windSpeedMs,
    cl,
    clInviscid,
    cd,
    cm: momentQuarterChord,
    ldRatio,
    stallFactor: smoothStall,
    stallAngleDeg,
    reynolds,
    dynamicPressurePa,
    liftForceN,
    dragForceN,
    stagnationX,
    surfaceCp,
    evaluateLocalVelocity,
  };
}

/**
 * Generates an aerodynamic polar sweep from -22° to +22° for the given airfoil.
 */
export function computePolarCurve(
  geometry: NacaGeometry,
  windSpeedMs: number
): PolarPoint[] {
  const points: PolarPoint[] = [];
  for (let alpha = -22; alpha <= 22; alpha += 2) {
    const sol = solveAirfoilFlow(geometry, alpha, windSpeedMs);
    points.push({
      alphaDeg: alpha,
      cl: sol.cl,
      cd: sol.cd,
      ld: sol.ldRatio,
    });
  }
  return points;
}
