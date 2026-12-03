import React from 'react';
import { AeroSolution, PolarPoint } from '../physics/aerodynamics';
import { NacaGeometry } from '../physics/naca';

export type AnalyticsTab = 'polar' | 'cp' | 'guide';

interface TelemetryDeckProps {
  geometry: NacaGeometry;
  solution: AeroSolution;
  polarData: PolarPoint[];
  activeTab: AnalyticsTab;
  onChangeTab: (tab: AnalyticsTab) => void;
}

export const TelemetryDeck: React.FC<TelemetryDeckProps> = ({
  geometry,
  solution,
  polarData,
  activeTab,
  onChangeTab,
}) => {
  const formatRe = (re: number) => {
    if (re >= 1e6) return `${(re / 1e6).toFixed(2)}M`;
    if (re >= 1e3) return `${(re / 1e3).toFixed(0)}k`;
    return `${Math.round(re)}`;
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 4-Column Aerodynamic Telemetry Readout */}
      <div
        className="grid grid-cols-2 md:grid-cols-4 gap-3"
        aria-label="Aerodynamic coefficients and forces"
      >
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">
            Lift Coefficient (C<sub>L</sub>)
          </div>
          <div
            data-testid="metric-cl"
            className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900"
          >
            {solution.cl.toFixed(3)}
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-sky-700">
            Lift {Math.round(solution.liftForceN)} N/m
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">
            Drag Coefficient (C<sub>D</sub>)
          </div>
          <div
            data-testid="metric-cd"
            className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900"
          >
            {solution.cd.toFixed(4)}
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-amber-700">
            Drag {Math.round(solution.dragForceN)} N/m
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">
            Efficiency (L / D)
          </div>
          <div
            data-testid="metric-ld"
            className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900"
          >
            {solution.ldRatio.toFixed(1)}
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500">
            C<sub>m,c/4</sub> {solution.cm.toFixed(3)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">
            Flow Regime &amp; Re
          </div>
          <div className="mt-1 text-2xl font-mono tabular-nums font-semibold text-slate-900">
            {formatRe(solution.reynolds)}
          </div>
          <div
            className={`mt-0.5 text-xs font-mono tabular-nums ${
              solution.stallFactor > 0.25 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {solution.stallFactor > 0.25
              ? `▲ Stalled (${Math.round(solution.stallFactor * 100)}%)`
              : `● Attached (q=${Math.round(solution.dynamicPressurePa)} Pa)`}
          </div>
        </div>
      </div>

      {/* Analytical Charts & Reference Panel */}
      <section
        id="polar"
        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Aerodynamic analysis views"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'polar'}
              onClick={() => onChangeTab('polar')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'polar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lift &amp; Drag Polar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cp'}
              onClick={() => onChangeTab('cp')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'cp'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Surface Pressure (Cp)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'guide'}
              onClick={() => onChangeTab('guide')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'guide'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              NACA Airfoil Guide
            </button>
          </div>

          <div className="text-xs font-mono tabular-nums text-slate-500">
            Zero-Lift &alpha;<sub>0</sub> = {geometry.zeroLiftAngleDeg.toFixed(1)}&deg; ·
            Stall &alpha;<sub>crit</sub> ≈ {solution.stallAngleDeg.toFixed(1)}&deg;
          </div>
        </div>

        {activeTab === 'polar' && (
          <PolarChart
            polarData={polarData}
            currentAlpha={solution.angleOfAttackDeg}
            currentCl={solution.cl}
            currentCd={solution.cd}
            stallAngleDeg={solution.stallAngleDeg}
          />
        )}

        {activeTab === 'cp' && <SurfaceCpChart solution={solution} />}

        {activeTab === 'guide' && (
          <div id="guide" className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-slate-700 leading-relaxed">
            <div>
              <h3 className="font-semibold text-slate-900 mb-1.5">
                NACA 4-Digit Nomenclature
              </h3>
              <p className="text-xs text-slate-600">
                Each digit defines the wing cross-section: the <strong>1st digit (M)</strong> sets maximum camber in percent chord, the <strong>2nd digit (P)</strong> places that camber peak in tenths of chord, and the <strong>last two digits (XX)</strong> control maximum thickness. Symmetric profiles begin with <span className="font-mono">00</span>.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-1.5">
                Angle of Attack &amp; Stall
              </h3>
              <p className="text-xs text-slate-600">
                Increasing angle of attack (&alpha;) accelerates air over the upper surface, dropping pressure (negative C<sub>p</sub>) and increasing lift until adverse pressure gradients trigger boundary-layer separation and turbulent wake shedding past the critical stall angle.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-1.5">
                Windspeed &amp; Tunnel Position
              </h3>
              <p className="text-xs text-slate-600">
                Raising windspeed (V<sub>&infin;</sub>) scales dynamic pressure quadratically (q = &frac12;&rho;V&sup2;), multiplying lift and drag forces while increasing Reynolds number. Moving the airfoil vertically or horizontally lets you test wake placement and tunnel wall proximity.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

const PolarChart: React.FC<{
  polarData: PolarPoint[];
  currentAlpha: number;
  currentCl: number;
  currentCd: number;
  stallAngleDeg: number;
}> = ({ polarData, currentAlpha, currentCl, currentCd, stallAngleDeg }) => {
  const width = 720;
  const height = 220;
  const pad = { left: 48, right: 48, top: 18, bottom: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const alphaMin = -22;
  const alphaMax = 22;
  const clMin = -1.6;
  const clMax = 2.2;
  const cdMax = 0.55;

  const xOf = (a: number) =>
    pad.left + ((a - alphaMin) / (alphaMax - alphaMin)) * plotW;
  const yCl = (cl: number) =>
    pad.top + (1 - (cl - clMin) / (clMax - clMin)) * plotH;
  const yCd = (cd: number) =>
    pad.top + (1 - Math.min(cdMax, cd) / cdMax) * plotH;

  const clPath = polarData
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.alphaDeg).toFixed(1)} ${yCl(pt.cl).toFixed(1)}`)
    .join(' ');
  const cdPath = polarData
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.alphaDeg).toFixed(1)} ${yCd(pt.cd).toFixed(1)}`)
    .join(' ');

  const stallX = xOf(Math.min(alphaMax, Math.max(alphaMin, stallAngleDeg)));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-600 inline-block" />
            Lift Coefficient (C<sub>L</sub>)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-500 inline-block" />
            Drag Coefficient (C<sub>D</sub>)
          </span>
        </div>
        <span className="font-mono tabular-nums text-slate-500">
          Operating Point: &alpha;={currentAlpha.toFixed(1)}&deg;
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[168px] overflow-visible"
        role="img"
        aria-label="Lift and drag coefficient polar curves versus angle of attack"
      >
        {/* Stall zone shading */}
        <rect
          x={stallX}
          y={pad.top}
          width={Math.max(0, pad.left + plotW - stallX)}
          height={plotH}
          fill="rgba(245, 158, 11, 0.08)"
        />
        <line
          x1={stallX}
          y1={pad.top}
          x2={stallX}
          y2={pad.top + plotH}
          stroke="#F59E0B"
          strokeDasharray="4 4"
          strokeWidth={1}
        />

        {/* Horizontal gridlines */}
        {[-1.0, 0, 1.0, 2.0].map((v) => {
          const y = yCl(v);
          return (
            <g key={v}>
              <line
                x1={pad.left}
                y1={y}
                x2={pad.left + plotW}
                y2={y}
                stroke={v === 0 ? '#94A3B8' : '#E2E8F0'}
                strokeWidth={v === 0 ? 1.2 : 1}
              />
              <text
                x={pad.left - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {v.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Alpha ticks */}
        {[-18, -12, -6, 0, 6, 12, 18].map((a) => {
          const x = xOf(a);
          return (
            <g key={a}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke="#F1F5F9"
                strokeWidth={1}
              />
              <text
                x={x}
                y={pad.top + plotH + 16}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {a}&deg;
              </text>
            </g>
          );
        })}

        {/* Right axis Cd ticks */}
        {[0, 0.25, 0.5].map((cd) => (
          <text
            key={cd}
            x={pad.left + plotW + 8}
            y={yCd(cd) + 3}
            textAnchor="start"
            className="fill-amber-600 text-[10px] font-mono"
          >
            {cd.toFixed(2)}
          </text>
        ))}

        {/* Curves */}
        <path d={cdPath} fill="none" stroke="#F59E0B" strokeWidth={2} strokeDasharray="5 3" />
        <path d={clPath} fill="none" stroke="#0284C7" strokeWidth={2.5} />

        {/* Current operating markers */}
        <line
          x1={xOf(currentAlpha)}
          y1={pad.top}
          x2={xOf(currentAlpha)}
          y2={pad.top + plotH}
          stroke="#0F172A"
          strokeOpacity={0.25}
          strokeDasharray="2 3"
        />
        <circle
          cx={xOf(currentAlpha)}
          cy={yCl(currentCl)}
          r={5}
          fill="#0284C7"
          stroke="#FFFFFF"
          strokeWidth={2}
        />
        <circle
          cx={xOf(currentAlpha)}
          cy={yCd(currentCd)}
          r={4.5}
          fill="#F59E0B"
          stroke="#FFFFFF"
          strokeWidth={2}
        />
      </svg>
    </div>
  );
};

const SurfaceCpChart: React.FC<{ solution: AeroSolution }> = ({ solution }) => {
  const width = 720;
  const height = 220;
  const pad = { left: 48, right: 24, top: 18, bottom: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  // Classic aerodynamic convention: negative Cp (suction) at TOP of chart
  const cpTop = -2.8;
  const cpBottom = 1.2;
  const xOf = (x: number) => pad.left + x * plotW;
  const yOf = (cp: number) => {
    const clamped = Math.max(cpTop, Math.min(cpBottom, cp));
    return pad.top + ((clamped - cpTop) / (cpBottom - cpTop)) * plotH;
  };

  const upperPath = solution.surfaceCp
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.x).toFixed(1)} ${yOf(pt.cpUpper).toFixed(1)}`)
    .join(' ');
  const lowerPath = solution.surfaceCp
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.x).toFixed(1)} ${yOf(pt.cpLower).toFixed(1)}`)
    .join(' ');

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-600 inline-block" />
            Upper Surface Suction (C<sub>p</sub>)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-500 inline-block" />
            Lower Surface Pressure (C<sub>p</sub>)
          </span>
        </div>
        <span className="font-mono tabular-nums text-slate-500">
          Inverted C<sub>p</sub> Axis (Suction Up)
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[168px] overflow-visible"
        role="img"
        aria-label="Upper and lower airfoil surface pressure coefficient versus chord position"
      >
        {[-2.0, -1.0, 0, 1.0].map((v) => {
          const y = yOf(v);
          return (
            <g key={v}>
              <line
                x1={pad.left}
                y1={y}
                x2={pad.left + plotW}
                y2={y}
                stroke={v === 0 ? '#94A3B8' : '#E2E8F0'}
                strokeWidth={v === 0 ? 1.2 : 1}
              />
              <text
                x={pad.left - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {v.toFixed(1)}
              </text>
            </g>
          );
        })}

        {[0, 0.25, 0.5, 0.75, 1.0].map((xc) => {
          const x = xOf(xc);
          return (
            <g key={xc}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke="#F1F5F9"
                strokeWidth={1}
              />
              <text
                x={x}
                y={pad.top + plotH + 16}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {xc.toFixed(2)} c
              </text>
            </g>
          );
        })}

        <path d={lowerPath} fill="none" stroke="#F59E0B" strokeWidth={2} />
        <path d={upperPath} fill="none" stroke="#0284C7" strokeWidth={2.5} />
      </svg>
    </div>
  );
};
