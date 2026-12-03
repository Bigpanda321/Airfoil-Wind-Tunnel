import React from 'react';
import {
  PitotManometerReading,
  TapStationReading,
} from '../physics/manometer';

interface ManometerRackProps {
  reading: PitotManometerReading;
  customTapChord: number;
  selectedStationId: string;
  onChangeCustomTapChord: (chordFrac: number) => void;
  onSelectStation: (stationId: string, chordFrac: number) => void;
  panelCl: number;
}

export const ManometerRack: React.FC<ManometerRackProps> = ({
  reading,
  customTapChord,
  selectedStationId,
  onChangeCustomTapChord,
  onSelectStation,
  panelCl,
}) => {
  const allStations: TapStationReading[] = [
    ...reading.stations,
    reading.customTap,
  ];

  // Auto-scale tube range based on Pitot head and peak suction so columns remain legible across 5..120 m/s
  const maxAbsHead = Math.max(
    reading.pitotHeadMmH2O * 1.15,
    ...allStations.flatMap((s) => [
      Math.abs(s.headUpperMmH2O),
      Math.abs(s.headLowerMmH2O),
    ]),
    25
  );
  const tubeScaleMm = maxAbsHead * 1.12;

  const formatHead = (mm: number) => {
    if (Math.abs(mm) >= 100) return `${Math.round(mm)}`;
    return mm.toFixed(1);
  };

  return (
    <section
      aria-labelledby="manometer-heading"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col gap-4"
    >
      {/* Header & Integrated CL Comparison */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="manometer-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Pitot-Static Tube &amp; Multi-Tube Manometer Bank
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Suction pulls upper fluid (blue) above P&infin;; pressure pushes lower fluid (amber) down. Integrating &Delta;C<sub>p</sub> across taps yields C<sub>L</sub>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-slate-600">
            Manometer &int;&Delta;C<sub>p</sub> &rarr;{' '}
            <strong className="text-sky-700 font-semibold" data-testid="manometer-cl">
              C<sub>L</sub> {reading.manometerEstimatedCl.toFixed(3)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="text-slate-600">
            Solver C<sub>L</sub>{' '}
            <strong className="text-slate-900 font-semibold">
              {panelCl.toFixed(3)}
            </strong>
          </span>
        </div>
      </div>

      {/* Movable Probe Tap Slider */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
        <div className="flex items-center justify-between sm:justify-start gap-3 shrink-0">
          <label
            htmlFor="slider-tap-probe"
            className="text-xs font-medium text-slate-700 whitespace-nowrap"
          >
            Movable Manometer Probe (x/c)
          </label>
          <span className="font-mono tabular-nums text-xs font-semibold text-sky-700">
            {Math.round(customTapChord * 100)}% chord
          </span>
        </div>

        <div className="flex-1 flex items-center gap-3 min-w-0">
          <input
            id="slider-tap-probe"
            type="range"
            min={5}
            max={90}
            step={1}
            value={Math.round(customTapChord * 100)}
            onChange={(e) => {
              const frac = Number(e.target.value) / 100;
              onChangeCustomTapChord(frac);
              onSelectStation('tap-custom', frac);
            }}
            className="aero-slider w-full"
          />
          <span className="hidden md:inline font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
            &Delta;C<sub>p</sub> = {reading.customTap.deltaCp.toFixed(2)} (
            {Math.round(reading.customTap.deltaPNetPa)} Pa)
          </span>
        </div>
      </div>

      {/* Manometer Column Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {/* Column 0: Pitot-Static Reference */}
        <div
          className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex flex-col justify-between gap-2"
          data-testid="pitot-column"
        >
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="font-semibold text-slate-800">Pitot Tube</span>
            <span className="text-slate-500">P₀-P&infin;</span>
          </div>

          <div className="relative h-28 bg-white border border-slate-200 rounded-md px-2 py-1.5 flex items-center justify-center">
            {/* Static datum P_inf line */}
            <div
              className="absolute left-1 right-1 top-1/2 border-t border-dashed border-slate-300"
              aria-hidden="true"
            />
            <span
              className="absolute right-1.5 top-1/2 -translate-y-full text-[9px] font-mono text-slate-400"
              aria-hidden="true"
            >
              P&infin;
            </span>

            {/* Single Pitot dynamic pressure glass tube */}
            <div className="relative h-full w-6 rounded-full bg-slate-100 border border-slate-300 overflow-hidden">
              {(() => {
                const frac = Math.min(0.48, (reading.pitotHeadMmH2O / tubeScaleMm) * 0.48);
                return (
                  <div
                    className="absolute left-0 right-0 bg-emerald-500/85 transition-all duration-150"
                    style={{
                      bottom: '50%',
                      height: `${(frac * 100).toFixed(1)}%`,
                    }}
                  />
                );
              })()}
            </div>
          </div>

          <div className="flex flex-col gap-0.5 text-[11px] font-mono tabular-nums">
            <div className="flex justify-between text-slate-700">
              <span>q&infin;</span>
              <span className="font-semibold">
                {Math.round(reading.dynamicPressurePa)} Pa
              </span>
            </div>
            <div className="flex justify-between text-emerald-700">
              <span>V&infin;</span>
              <span className="font-semibold">
                {reading.derivedSpeedMs.toFixed(1)} m/s
              </span>
            </div>
            <div className="flex justify-between text-slate-500 text-[10px]">
              <span>Head</span>
              <span>+{formatHead(reading.pitotHeadMmH2O)} mm</span>
            </div>
          </div>
        </div>

        {/* Columns 1..5: Fixed Tap Stations + Movable Probe */}
        {allStations.map((station) => {
          const isSelected = selectedStationId === station.id;
          const isCustom = station.id === 'tap-custom';
          const upFrac = Math.min(
            0.48,
            Math.max(-0.48, (station.headUpperMmH2O / tubeScaleMm) * 0.48)
          );
          const lowFrac = Math.min(
            0.48,
            Math.max(-0.48, (station.headLowerMmH2O / tubeScaleMm) * 0.48)
          );

          return (
            <button
              key={station.id}
              type="button"
              onClick={() => onSelectStation(station.id, station.xChord)}
              aria-pressed={isSelected}
              className={`text-left rounded-lg p-2.5 border transition-colors flex flex-col justify-between gap-2 cursor-pointer ${
                isSelected
                  ? 'bg-sky-50/70 border-sky-400 ring-1 ring-sky-400/40'
                  : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10.5px] font-mono w-full whitespace-nowrap">
                <span className="font-semibold text-slate-900">
                  {isCustom ? `Probe ${Math.round(station.xChord * 100)}%` : station.label}
                </span>
                <span
                  className={`font-semibold ${
                    station.deltaCp >= 0 ? 'text-sky-700' : 'text-amber-700'
                  }`}
                >
                  &Delta;C<sub>p</sub> {station.deltaCp >= 0 ? '+' : ''}
                  {station.deltaCp.toFixed(2)}
                </span>
              </div>

              {/* Dual Upper/Lower Glass Manometer Tubes */}
              <div className="relative h-28 w-full bg-white border border-slate-200 rounded-md px-3 py-1.5 flex items-center justify-center gap-3">
                <div
                  className="absolute left-1 right-1 top-1/2 border-t border-dashed border-slate-300"
                  aria-hidden="true"
                />

                {/* Upper Surface Tube */}
                <div className="flex flex-col items-center h-full justify-between">
                  <div className="relative flex-1 w-4 rounded-full bg-slate-100 border border-slate-300 overflow-hidden">
                    <div
                      className="absolute left-0 right-0 bg-sky-500 transition-all duration-150"
                      style={
                        upFrac >= 0
                          ? { bottom: '50%', height: `${(upFrac * 100).toFixed(1)}%` }
                          : { top: '50%', height: `${(-upFrac * 100).toFixed(1)}%` }
                      }
                    />
                  </div>
                  <span className="text-[9px] font-mono text-sky-700 mt-0.5">
                    Up
                  </span>
                </div>

                {/* Lower Surface Tube */}
                <div className="flex flex-col items-center h-full justify-between">
                  <div className="relative flex-1 w-4 rounded-full bg-slate-100 border border-slate-300 overflow-hidden">
                    <div
                      className="absolute left-0 right-0 bg-amber-500 transition-all duration-150"
                      style={
                        lowFrac >= 0
                          ? { bottom: '50%', height: `${(lowFrac * 100).toFixed(1)}%` }
                          : { top: '50%', height: `${(-lowFrac * 100).toFixed(1)}%` }
                      }
                    />
                  </div>
                  <span className="text-[9px] font-mono text-amber-700 mt-0.5">
                    Low
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-0.5 text-[10px] font-mono tabular-nums w-full">
                <div className="flex justify-between text-sky-800">
                  <span>Cₚ,up {station.cpUpper.toFixed(2)}</span>
                  <span>{formatHead(station.headUpperMmH2O)}mm</span>
                </div>
                <div className="flex justify-between text-amber-800">
                  <span>Cₚ,low {station.cpLower.toFixed(2)}</span>
                  <span>{formatHead(station.headLowerMmH2O)}mm</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
