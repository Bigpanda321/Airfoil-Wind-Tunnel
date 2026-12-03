export interface Point2D {
  x: number;
  y: number;
}

export interface NacaParams {
  /** Max camber in percent chord (0 to 9) */
  m: number;
  /** Position of max camber in tenths of chord (1 to 9, ignored when m === 0) */
  p: number;
  /** Max thickness in percent chord (4 to 30) */
  t: number;
}

export interface NacaPreset {
  code: string;
  name: string;
  category: string;
  summary: string;
  params: NacaParams;
}

export interface NacaGeometry {
  code: string;
  /** Clockwise closed contour nodes from TE -> Lower -> LE -> Upper -> TE, chord normalized [0, 1] */
  contour: Point2D[];
  upperSurface: Point2D[];
  lowerSurface: Point2D[];
  camberLine: Point2D[];
  maxThickness: number;
  maxCamber: number;
  camberPosition: number;
  zeroLiftAngleDeg: number;
}

export const NACA_PRESETS: NacaPreset[] = [
  {
    code: '2412',
    name: 'NACA 2412',
    category: 'General Aviation',
    summary: 'Balanced 2% cambered wing found on Cessna 172 and trainer aircraft.',
    params: { m: 2, p: 4, t: 12 },
  },
  {
    code: '0012',
    name: 'NACA 0012',
    category: 'Symmetric',
    summary: 'Classic symmetric reference profile used in helicopter blades and tailplanes.',
    params: { m: 0, p: 0, t: 12 },
  },
  {
    code: '4412',
    name: 'NACA 4412',
    category: 'High Lift',
    summary: 'Higher 4% camber delivering strong lift at low angles of attack.',
    params: { m: 4, p: 4, t: 12 },
  },
  {
    code: '4415',
    name: 'NACA 4415',
    category: 'High Lift Thick',
    summary: 'Thicker 15% section offering gentle stall characteristics and high structural depth.',
    params: { m: 4, p: 4, t: 15 },
  },
  {
    code: '2415',
    name: 'NACA 2415',
    category: 'Utility Wing',
    summary: 'Sturdy 15% thickness with moderate camber for STOL and utility wings.',
    params: { m: 2, p: 4, t: 15 },
  },
  {
    code: '0006',
    name: 'NACA 0006',
    category: 'Thin Symmetric',
    summary: 'Low-drag thin symmetric fin section with sharper leading-edge stall.',
    params: { m: 0, p: 0, t: 6 },
  },
  {
    code: '6412',
    name: 'NACA 6412',
    category: 'Heavy Camber',
    summary: 'Aggressive 6% camber designed for maximum low-speed lift generation.',
    params: { m: 6, p: 4, t: 12 },
  },
  {
    code: '2318',
    name: 'NACA 2318',
    category: 'Thick Root',
    summary: 'Deep 18% root section built for high bending loads and delayed leading-edge stall.',
    params: { m: 2, p: 3, t: 18 },
  },
];

export function formatNacaCode(params: NacaParams): string {
  const m = Math.max(0, Math.min(9, Math.round(params.m)));
  const p = m === 0 ? 0 : Math.max(1, Math.min(9, Math.round(params.p)));
  const t = Math.max(4, Math.min(30, Math.round(params.t)));
  return `${m}${p}${t.toString().padStart(2, '0')}`;
}

/**
 * Generates exact NACA 4-digit airfoil coordinates using cosine spacing
 * and closed trailing edge coefficient (-0.1036).
 */
export function generateNacaAirfoil(params: NacaParams, halfPanels = 24): NacaGeometry {
  const mFrac = Math.max(0, Math.min(0.09, params.m / 100));
  const pRaw = Math.max(0.1, Math.min(0.9, params.p / 10));
  const pFrac = mFrac > 0 ? pRaw : 0.4;
  const tFrac = Math.max(0.04, Math.min(0.3, params.t / 100));

  const upperSurface: Point2D[] = [];
  const lowerSurface: Point2D[] = [];
  const camberLine: Point2D[] = [];

  for (let i = 0; i <= halfPanels; i++) {
    const beta = (Math.PI * i) / halfPanels;
    const x = 0.5 * (1 - Math.cos(beta));

    // NACA 4-digit thickness distribution (closed trailing edge)
    const yt =
      5 *
      tFrac *
      (0.2969 * Math.sqrt(Math.max(0, x)) -
        0.126 * x -
        0.3516 * x * x +
        0.2843 * x * x * x -
        0.1036 * x * x * x * x);

    let yc = 0;
    let dycDx = 0;
    if (mFrac > 0) {
      if (x < pFrac) {
        yc = (mFrac / (pFrac * pFrac)) * (2 * pFrac * x - x * x);
        dycDx = ((2 * mFrac) / (pFrac * pFrac)) * (pFrac - x);
      } else {
        const oneMinusP = 1 - pFrac;
        yc =
          (mFrac / (oneMinusP * oneMinusP)) *
          (1 - 2 * pFrac + 2 * pFrac * x - x * x);
        dycDx = ((2 * mFrac) / (oneMinusP * oneMinusP)) * (pFrac - x);
      }
    }

    const theta = Math.atan(dycDx);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    camberLine.push({ x, y: yc });
    upperSurface.push({
      x: x - yt * sinT,
      y: yc + yt * cosT,
    });
    lowerSurface.push({
      x: x + yt * sinT,
      y: yc - yt * cosT,
    });
  }

  // Force exact closure at trailing edge (1, 0)
  upperSurface[halfPanels] = { x: 1, y: 0 };
  lowerSurface[halfPanels] = { x: 1, y: 0 };
  upperSurface[0] = { x: 0, y: 0 };
  lowerSurface[0] = { x: 0, y: 0 };

  // Clockwise contour: TE -> Lower (reverse) -> LE -> Upper (forward) -> TE
  const contour: Point2D[] = [];
  for (let i = halfPanels; i >= 0; i--) {
    contour.push(lowerSurface[i]);
  }
  for (let i = 1; i <= halfPanels; i++) {
    contour.push(upperSurface[i]);
  }

  // Thin airfoil theory zero-lift angle of attack (radians -> degrees)
  let zeroLiftIntegral = 0;
  if (mFrac > 0) {
    const steps = 120;
    const dTheta = Math.PI / steps;
    for (let i = 0; i < steps; i++) {
      const th = (i + 0.5) * dTheta;
      const x = 0.5 * (1 - Math.cos(th));
      const dycDx =
        x < pFrac
          ? ((2 * mFrac) / (pFrac * pFrac)) * (pFrac - x)
          : ((2 * mFrac) / ((1 - pFrac) * (1 - pFrac))) * (pFrac - x);
      zeroLiftIntegral += dycDx * (Math.cos(th) - 1) * dTheta;
    }
  }
  const zeroLiftAngleDeg = (-zeroLiftIntegral / Math.PI) * (180 / Math.PI);

  return {
    code: formatNacaCode(params),
    contour,
    upperSurface,
    lowerSurface,
    camberLine,
    maxThickness: tFrac,
    maxCamber: mFrac,
    camberPosition: mFrac > 0 ? pFrac : 0,
    zeroLiftAngleDeg,
  };
}
