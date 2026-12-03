import React from 'react';
import {
  formatNacaCode,
  NACA_PRESETS,
  NacaGeometry,
  NacaParams,
  NacaPreset,
} from '../physics/naca';

interface ControlPanelProps {
  nacaParams: NacaParams;
  geometry: NacaGeometry;
  angleOfAttackDeg: number;
  windSpeedMs: number;
  posX: number;
  posY: number;
  stallAngleDeg: number;
  onChangeNacaParams: (next: NacaParams) => void;
  onSelectPreset: (preset: NacaPreset) => void;
  onChangeAngleOfAttack: (deg: number) => void;
  onChangeWindSpeed: (ms: number) => void;
  onChangePosX: (val: number) => void;
  onChangePosY: (val: number) => void;
  onCenterPosition: () => void;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  nacaParams,
  geometry,
  angleOfAttackDeg,
  windSpeedMs,
  posX,
  posY,
  stallAngleDeg,
  onChangeNacaParams,
  onSelectPreset,
  onChangeAngleOfAttack,
  onChangeWindSpeed,
  onChangePosX,
  onChangePosY,
  onCenterPosition,
}) => {
  const activeCode = formatNacaCode(nacaParams);
  const matchedPreset = NACA_PRESETS.find((p) => p.code === activeCode);
  const windKmh = Math.round(windSpeedMs * 3.6);
  const windKts = Math.round(windSpeedMs * 1.94384);

  return (
    <aside
      aria-label="Wind tunnel controls"
      className="w-full lg:w-[360px] shrink-0 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-6"
    >
      {/* Section 1: Airfoil Selection */}
      <section aria-labelledby="airfoil-heading" className="flex flex-col gap-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2
            id="airfoil-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Airfoil Profile
          </h2>
          <span className="font-mono tabular-nums text-sm font-semibold text-sky-700">
            NACA {geometry.code}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="preset-select"
            className="text-xs font-medium text-slate-600"
          >
            Preset Airfoil
          </label>
          <select
            id="preset-select"
            value={matchedPreset ? matchedPreset.code : 'custom'}
            onChange={(e) => {
              const found = NACA_PRESETS.find((p) => p.code === e.target.value);
              if (found) onSelectPreset(found);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
          >
            {NACA_PRESETS.map((preset) => (
              <option key={preset.code} value={preset.code}>
                {preset.name} — {preset.category}
              </option>
            ))}
            {!matchedPreset && (
              <option value="custom">NACA {geometry.code} — Custom Shape</option>
            )}
          </select>
        </div>

        {/* Quick Preset Grid */}
        <div
          className="grid grid-cols-4 gap-1.5"
          role="group"
          aria-label="Quick NACA presets"
        >
          {NACA_PRESETS.map((preset) => {
            const isActive = preset.code === activeCode;
            return (
              <button
                key={preset.code}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`px-2 py-1.5 text-xs font-mono tabular-nums font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {preset.code}
              </button>
            );
          })}
        </div>

        <p className="text-xs leading-relaxed text-slate-600">
          {matchedPreset
            ? matchedPreset.summary
            : `Custom 4-digit profile with ${nacaParams.m}% camber at ${
                nacaParams.m === 0 ? 0 : nacaParams.p * 10
              }% chord and ${nacaParams.t}% thickness.`}
        </p>

        {/* Custom NACA 4-Digit Sliders */}
        <div className="pt-2 border-t border-slate-100 flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="slider-camber" className="font-medium text-slate-700">
                Max Camber (M)
              </label>
              <span className="font-mono tabular-nums text-slate-900 font-medium">
                {nacaParams.m}% chord
              </span>
            </div>
            <input
              id="slider-camber"
              type="range"
              min={0}
              max={9}
              step={1}
              value={nacaParams.m}
              onChange={(e) => {
                const m = Number(e.target.value);
                onChangeNacaParams({
                  ...nacaParams,
                  m,
                  p: m > 0 && nacaParams.p === 0 ? 4 : nacaParams.p,
                });
              }}
              className="aero-slider w-full"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="slider-camber-pos"
                className={`font-medium ${
                  nacaParams.m === 0 ? 'text-slate-400' : 'text-slate-700'
                }`}
              >
                Camber Position (P)
              </label>
              <span
                className={`font-mono tabular-nums font-medium ${
                  nacaParams.m === 0 ? 'text-slate-400' : 'text-slate-900'
                }`}
              >
                {nacaParams.m === 0 ? 'Symmetric' : `${nacaParams.p * 10}% chord`}
              </span>
            </div>
            <input
              id="slider-camber-pos"
              type="range"
              min={1}
              max={9}
              step={1}
              disabled={nacaParams.m === 0}
              value={nacaParams.m === 0 ? 4 : nacaParams.p}
              onChange={(e) =>
                onChangeNacaParams({
                  ...nacaParams,
                  p: Number(e.target.value),
                })
              }
              className={`aero-slider w-full ${
                nacaParams.m === 0 ? 'opacity-45 cursor-not-allowed' : ''
              }`}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="slider-thickness" className="font-medium text-slate-700">
                Thickness (XX)
              </label>
              <span className="font-mono tabular-nums text-slate-900 font-medium">
                {nacaParams.t}% chord
              </span>
            </div>
            <input
              id="slider-thickness"
              type="range"
              min={4}
              max={30}
              step={1}
              value={nacaParams.t}
              onChange={(e) =>
                onChangeNacaParams({
                  ...nacaParams,
                  t: Number(e.target.value),
                })
              }
              className="aero-slider w-full"
            />
          </div>
        </div>
      </section>

      {/* Section 2: Tunnel Position (Up/Down & Left/Right) */}
      <section
        aria-labelledby="position-heading"
        className="pt-5 border-t border-slate-200 flex flex-col gap-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="position-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Tunnel Position
          </h2>
          <button
            type="button"
            onClick={onCenterPosition}
            className="text-xs font-medium text-sky-700 hover:text-sky-800 hover:underline cursor-pointer"
          >
            Center Wing
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-pos-y" className="font-medium text-slate-700">
              Vertical (Up / Down)
            </label>
            <span className="font-mono tabular-nums text-slate-900 font-medium">
              {posY > 0 ? `+${posY}` : posY}%
            </span>
          </div>
          <input
            id="slider-pos-y"
            type="range"
            min={-100}
            max={100}
            step={1}
            value={posY}
            onChange={(e) => onChangePosY(Number(e.target.value))}
            className="aero-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>Down</span>
            <span>Center</span>
            <span>Up</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-pos-x" className="font-medium text-slate-700">
              Horizontal (Left / Right)
            </label>
            <span className="font-mono tabular-nums text-slate-900 font-medium">
              {posX > 0 ? `+${posX}` : posX}%
            </span>
          </div>
          <input
            id="slider-pos-x"
            type="range"
            min={-100}
            max={100}
            step={1}
            value={posX}
            onChange={(e) => onChangePosX(Number(e.target.value))}
            className="aero-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>Left (Upstream)</span>
            <span>Center</span>
            <span>Right (Downstream)</span>
          </div>
        </div>
      </section>

      {/* Section 3: Angle of Attack & Windspeed */}
      <section
        aria-labelledby="airflow-heading"
        className="pt-5 border-t border-slate-200 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="airflow-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Airflow &amp; Attitude
          </h2>
          <button
            type="button"
            onClick={() => onChangeAngleOfAttack(0)}
            className="text-xs font-medium text-sky-700 hover:text-sky-800 hover:underline cursor-pointer"
          >
            Level (0&deg;)
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-aoa" className="font-medium text-slate-700">
              Pitch / Angle of Attack (&alpha;)
            </label>
            <span className="font-mono tabular-nums text-slate-900 font-semibold">
              {angleOfAttackDeg > 0 ? `+${angleOfAttackDeg.toFixed(1)}` : angleOfAttackDeg.toFixed(1)}&deg;
            </span>
          </div>
          <input
            id="slider-aoa"
            type="range"
            min={-22}
            max={22}
            step={0.5}
            value={angleOfAttackDeg}
            onChange={(e) => onChangeAngleOfAttack(Number(e.target.value))}
            className="aero-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>Tail Up / Head Down</span>
            <span className="font-mono tabular-nums">Stall ~{stallAngleDeg.toFixed(1)}&deg;</span>
            <span>Head Up</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-windspeed" className="font-medium text-slate-700">
              Windspeed (V&infin;)
            </label>
            <span className="font-mono tabular-nums text-slate-900 font-semibold">
              {windSpeedMs} m/s
            </span>
          </div>
          <input
            id="slider-windspeed"
            type="range"
            min={5}
            max={120}
            step={1}
            value={windSpeedMs}
            onChange={(e) => onChangeWindSpeed(Number(e.target.value))}
            className="aero-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500 font-mono tabular-nums">
            <span>5 m/s</span>
            <span>
              {windKmh} km/h · {windKts} kts
            </span>
            <span>120 m/s</span>
          </div>
        </div>
      </section>
    </aside>
  );
};
