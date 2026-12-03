import { AeroSolution } from './aerodynamics';
import { NacaGeometry, Point2D } from './naca';

export interface TapStationReading {
  id: string;
  label: string;
  xChord: number;
  upperPoint: Point2D;
  lowerPoint: Point2D;
  cpUpper: number;
  cpLower: number;
  deltaCp: number;
  localLiftContribution: number;
  deltaPUpperPa: number;
  deltaPLowerPa: number;
  deltaPNetPa: number;
  /** Positive values mean liquid column rises ABOVE the static P_inf datum (suction) */
  headUpperMmH2O: number;
  /** Positive values mean liquid column rises ABOVE static datum; negative = pushed below datum */
  headLowerMmH2O: number;
}

export interface PitotManometerReading {
  dynamicPressurePa: number;
  pitotHeadMmH2O: number;
  derivedSpeedMs: number;
  stagnationPressureDeltaPa: number;
  stations: TapStationReading[];
  customTap: TapStationReading;
  /** Lift coefficient estimated by integrating manometer tap delta-Cp across the airfoil */
  manometerEstimatedCl: number;
}

const AIR_DENSITY = 1.225; // kg/m^3
const WATER_DENSITY = 1000; // kg/m^3
const GRAVITY = 9.80665; // m/s^2

export const DEFAULT_TAP_POSITIONS = [
  { id: 'tap-10', label: '10% c', xChord: 0.1 },
  { id: 'tap-25', label: '25% c', xChord: 0.25 },
  { id: 'tap-45', label: '45% c', xChord: 0.45 },
  { id: 'tap-70', label: '70% c', xChord: 0.7 },
] as const;

function interpolatePolylineY(points: Point2D[], xTarget: number): Point2D {
  const clampedX = Math.max(0.01, Math.min(0.98, xTarget));
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    if (clampedX >= minX && clampedX <= maxX) {
      const span = p2.x - p1.x;
      const t = Math.abs(span) > 1e-8 ? (clampedX - p1.x) / span : 0;
      return {
        x: p1.x + t * (p2.x - p1.x),
        y: p1.y + t * (p2.y - p1.y),
      };
    }
  }
  return points[Math.floor(points.length / 2)] ?? { x: clampedX, y: 0 };
}

function interpolateSurfaceCp(
  solution: AeroSolution,
  xChord: number
): { cpUpper: number; cpLower: number } {
  const arr = solution.surfaceCp;
  if (arr.length === 0) return { cpUpper: 0, cpLower: 0 };

  const clampedX = Math.max(0.01, Math.min(0.98, xChord));
  if (clampedX <= arr[0].x) {
    return { cpUpper: arr[0].cpUpper, cpLower: arr[0].cpLower };
  }
  if (clampedX >= arr[arr.length - 1].x) {
    const last = arr[arr.length - 1];
    return { cpUpper: last.cpUpper, cpLower: last.cpLower };
  }

  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (clampedX >= a.x && clampedX <= b.x) {
      const t = Math.abs(b.x - a.x) > 1e-8 ? (clampedX - a.x) / (b.x - a.x) : 0;
      let cpUpper = a.cpUpper + t * (b.cpUpper - a.cpUpper);
      let cpLower = a.cpLower + t * (b.cpLower - a.cpLower);

      // Account for viscous upper-surface suction collapse during stall
      if (solution.stallFactor > 0.01) {
        const separatedCp = -0.42;
        const sepWeight =
          solution.stallFactor * Math.min(1, 0.55 + 0.5 * clampedX);
        cpUpper = cpUpper * (1 - 0.78 * sepWeight) + separatedCp * (0.78 * sepWeight);
      }
      return { cpUpper, cpLower };
    }
  }
  return { cpUpper: 0, cpLower: 0 };
}

export function evaluateTapStation(
  id: string,
  label: string,
  xChord: number,
  geometry: NacaGeometry,
  solution: AeroSolution,
  pitotHeadMmH2O: number
): TapStationReading {
  const clampedX = Math.max(0.03, Math.min(0.94, xChord));
  const upperPoint = interpolatePolylineY(geometry.upperSurface, clampedX);
  const lowerPoint = interpolatePolylineY(geometry.lowerSurface, clampedX);
  const { cpUpper, cpLower } = interpolateSurfaceCp(solution, clampedX);

  const deltaCp = cpLower - cpUpper;
  const alphaRad = (solution.angleOfAttackDeg * Math.PI) / 180;
  const localLiftContribution = deltaCp * Math.cos(alphaRad);
  const q = solution.dynamicPressurePa;

  return {
    id,
    label,
    xChord: clampedX,
    upperPoint,
    lowerPoint,
    cpUpper,
    cpLower,
    deltaCp,
    localLiftContribution,
    deltaPUpperPa: cpUpper * q,
    deltaPLowerPa: cpLower * q,
    deltaPNetPa: deltaCp * q,
    headUpperMmH2O: -cpUpper * pitotHeadMmH2O,
    headLowerMmH2O: -cpLower * pitotHeadMmH2O,
  };
}

/**
 * Computes Pitot-static tube differential pressure and multi-tube manometer
 * readings at fixed reference chord stations plus a user-positioned tap probe.
 */
export function computePitotAndManometer(
  geometry: NacaGeometry,
  solution: AeroSolution,
  customTapChord = 0.25
): PitotManometerReading {
  const q = solution.dynamicPressurePa;
  const pitotHeadMmH2O = (q / (WATER_DENSITY * GRAVITY)) * 1000;
  const derivedSpeedMs = Math.sqrt((2 * Math.max(0, q)) / AIR_DENSITY);

  const stations = DEFAULT_TAP_POSITIONS.map((cfg) =>
    evaluateTapStation(
      cfg.id,
      cfg.label,
      cfg.xChord,
      geometry,
      solution,
      pitotHeadMmH2O
    )
  );

  const customTap = evaluateTapStation(
    'tap-custom',
    `${Math.round(customTapChord * 100)}% c`,
    customTapChord,
    geometry,
    solution,
    pitotHeadMmH2O
  );

  // Estimate sectional CL by integrating deltaCp across a 16-point chord quadrature
  // so it reflects the actual manometer tube integration principle
  const alphaRad = (solution.angleOfAttackDeg * Math.PI) / 180;
  const steps = 16;
  let integral = 0;
  for (let i = 0; i < steps; i++) {
    const xMid = (i + 0.5) / steps;
    const { cpUpper, cpLower } = interpolateSurfaceCp(solution, xMid);
    integral += (cpLower - cpUpper) * (1 / steps);
  }
  const manometerEstimatedCl = integral * Math.cos(alphaRad);

  return {
    dynamicPressurePa: q,
    pitotHeadMmH2O,
    derivedSpeedMs,
    stagnationPressureDeltaPa: q,
    stations,
    customTap,
    manometerEstimatedCl,
  };
}
