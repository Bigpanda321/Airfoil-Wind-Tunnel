import { AeroSolution, isPointInsideContour } from './aerodynamics';

export interface FlowGrid {
  cols: number;
  rows: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  vx: Float32Array;
  vy: Float32Array;
  cp: Float32Array;
  inside: Uint8Array;
}

/**
 * Precomputes a bilinearly-interpolated local velocity & pressure grid around the airfoil
 * in chord-normalized coordinates so 60fps particle advection and pressure heatmaps
 * run smoothly with minimal per-frame CPU overhead.
 */
export function buildFlowGrid(
  solution: AeroSolution,
  cols = 112,
  rows = 72,
  xMin = -1.6,
  xMax = 2.6,
  yMin = -1.35,
  yMax = 1.35
): FlowGrid {
  const count = cols * rows;
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const cp = new Float32Array(count);
  const inside = new Uint8Array(count);

  const dx = (xMax - xMin) / (cols - 1);
  const dy = (yMax - yMin) / (rows - 1);

  for (let r = 0; r < rows; r++) {
    const ly = yMin + r * dy;
    const rowOffset = r * cols;
    for (let c = 0; c < cols; c++) {
      const lx = xMin + c * dx;
      const idx = rowOffset + c;
      if (isPointInsideContour(lx, ly, solution.contour)) {
        inside[idx] = 1;
        vx[idx] = 0;
        vy[idx] = 0;
        cp[idx] = 1;
      } else {
        const sample = solution.evaluateLocalVelocity(lx, ly, 0);
        vx[idx] = sample.vx;
        vy[idx] = sample.vy;
        cp[idx] = sample.cp;
      }
    }
  }

  return { cols, rows, xMin, xMax, yMin, yMax, vx, vy, cp, inside };
}

/**
 * Samples the precomputed flow grid in airfoil-local coordinates and adds
 * time-varying Karman vortex wake oscillations when stalled.
 */
export function sampleFlowGrid(
  grid: FlowGrid,
  solution: AeroSolution,
  lx: number,
  ly: number,
  timeSec: number
): { vx: number; vy: number; speed: number; cp: number; inside: boolean } {
  if (isPointInsideContour(lx, ly, solution.contour)) {
    return { vx: 0, vy: 0, speed: 0, cp: 1, inside: true };
  }

  const alphaRad = (solution.angleOfAttackDeg * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);

  let vx: number;
  let vy: number;
  let cp: number;

  if (lx <= grid.xMin || lx >= grid.xMax || ly <= grid.yMin || ly >= grid.yMax) {
    // Far-field freestream plus point-vortex bound circulation approximation
    const rSq = Math.max(0.15, (lx - 0.25) * (lx - 0.25) + ly * ly);
    const gamma = solution.clInviscid * 0.5;
    const factor = gamma / (2 * Math.PI * rSq);
    vx = cosA + factor * ly;
    vy = sinA - factor * (lx - 0.25);
    const speedSq = vx * vx + vy * vy;
    cp = Math.max(-3.0, Math.min(1.0, 1 - speedSq));
  } else {
    const fx = ((lx - grid.xMin) / (grid.xMax - grid.xMin)) * (grid.cols - 1);
    const fy = ((ly - grid.yMin) / (grid.yMax - grid.yMin)) * (grid.rows - 1);

    const c0 = Math.min(grid.cols - 2, Math.max(0, Math.floor(fx)));
    const r0 = Math.min(grid.rows - 2, Math.max(0, Math.floor(fy)));
    const tx = fx - c0;
    const ty = fy - r0;

    const i00 = r0 * grid.cols + c0;
    const i10 = i00 + 1;
    const i01 = i00 + grid.cols;
    const i11 = i01 + 1;

    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;

    vx =
      grid.vx[i00] * w00 +
      grid.vx[i10] * w10 +
      grid.vx[i01] * w01 +
      grid.vx[i11] * w11;
    vy =
      grid.vy[i00] * w00 +
      grid.vy[i10] * w10 +
      grid.vy[i01] * w01 +
      grid.vy[i11] * w11;
    cp =
      grid.cp[i00] * w00 +
      grid.cp[i10] * w10 +
      grid.cp[i01] * w01 +
      grid.cp[i11] * w11;
  }

  // Add unsteady vortex-shedding modulation in the wake when stalled
  if (solution.stallFactor > 0.03) {
    const dxTe = lx - 0.6;
    const dyTe = ly;
    const along = dxTe * cosA + dyTe * sinA;
    const cross = -dxTe * sinA + dyTe * cosA;
    if (along > 0) {
      const wakeWidth = 0.16 + 0.2 * along + 0.12 * solution.stallFactor;
      const env =
        Math.exp(-along * 0.38) *
        Math.exp(-(cross * cross) / (2 * wakeWidth * wakeWidth));
      if (env > 0.02) {
        const phase =
          along * 6.5 - timeSec * 4.2 * Math.max(0.5, solution.windSpeedMs / 35);
        const amp = solution.stallFactor * env;
        const swirlX = -0.25 * amp * Math.cos(phase);
        const swirlY = 0.42 * amp * Math.sin(phase);
        vx += swirlX * cosA - swirlY * sinA;
        vy += swirlX * sinA + swirlY * cosA;
      }
    }
  }

  const speed = Math.min(3.2, Math.hypot(vx, vy));
  return { vx, vy, speed, cp, inside: false };
}

/**
 * Converts wind-tunnel normalized coordinates (wx, wy) to airfoil local chord coordinates (lx, ly).
 * Airfoil rotates around its quarter-chord pivot (0.25, 0) at world position (pivotX, pivotY).
 * Positive alpha tilts nose UP (leading edge moves up, trailing edge moves down in +Y-up coordinates).
 */
export function worldToLocalAirfoil(
  wx: number,
  wy: number,
  pivotX: number,
  pivotY: number,
  chordWorld: number,
  angleOfAttackDeg: number
): { lx: number; ly: number } {
  const dx = (wx - pivotX) / chordWorld;
  const dy = (wy - pivotY) / chordWorld;
  // Clockwise nose-up rotation by -alpha in standard +Y-up world coords
  const alphaRad = (angleOfAttackDeg * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);
  // World vector rotated by -alpha gives local coords where nose-up airfoil has chord along +X
  // Wait: if airfoil is pitched nose-UP by +alpha, its chord vector points (cos(alpha), -sin(alpha))!
  // So rotating local (lx-0.25, ly) by -alpha puts LE (-0.25) at (-0.25*cosA, +0.25*sinA) -> UP!
  // Inverse rotation is +alpha:
  const rx = dx * cosA - dy * sinA;
  const ry = dx * sinA + dy * cosA;
  return { lx: rx + 0.25, ly: ry };
}

/**
 * Converts a velocity vector from airfoil-local coordinates back to +Y-up wind-tunnel world coordinates.
 * Remember in airfoil local coords, freestream enters at (+cos(alpha), +sin(alpha)) so that
 * relative to a horizontal airfoil, the wind comes from below-left by +alpha!
 * Therefore, rotating local velocity by -alpha brings freestream back to horizontal (+1, 0)!
 */
export function localVelocityToWorld(
  lvx: number,
  lvy: number,
  angleOfAttackDeg: number
): { vx: number; vy: number } {
  const alphaRad = (angleOfAttackDeg * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);
  return {
    vx: lvx * cosA + lvy * sinA,
    vy: -lvx * sinA + lvy * cosA,
  };
}

/**
 * Converts airfoil local point (lx, ly) to +Y-up wind-tunnel world coordinates (wx, wy).
 */
export function localToWorldAirfoil(
  lx: number,
  ly: number,
  pivotX: number,
  pivotY: number,
  chordWorld: number,
  angleOfAttackDeg: number
): { wx: number; wy: number } {
  const rx = lx - 0.25;
  const ry = ly;
  const alphaRad = (angleOfAttackDeg * Math.PI) / 180;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);
  // Rotate by -alpha so nose (lx=0, rx=-0.25) goes UP (+wy) for +alpha
  const wx = pivotX + (rx * cosA + ry * sinA) * chordWorld;
  const wy = pivotY + (-rx * sinA + ry * cosA) * chordWorld;
  return { wx, wy };
}

/**
 * Computes airfoil angle of attack (degrees, clamped to [-22, 22] in 0.5 deg steps)
 * when dragging either the tail (trailing edge) or head (leading edge) around the pivot.
 * Moving the tail UP (+wy > pivotY) yields negative AoA (head leans down).
 * Moving the head UP (+wy > pivotY) yields positive AoA (tail moves down).
 */
export function computePitchFromPointer(
  wx: number,
  wy: number,
  pivotX: number,
  pivotY: number,
  target: 'head' | 'tail'
): number {
  const dx = wx - pivotX;
  const dy = wy - pivotY;
  let alphaRad: number;
  if (target === 'tail') {
    alphaRad = -Math.atan2(dy, Math.max(0.12, dx));
  } else {
    alphaRad = Math.atan2(dy, Math.max(0.12, -dx));
  }
  const deg = (alphaRad * 180) / Math.PI;
  const clamped = Math.max(-22, Math.min(22, deg));
  return Math.round(clamped * 2) / 2;
}
