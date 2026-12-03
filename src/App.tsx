import { useMemo, useState } from 'react';
import { ControlPanel } from './components/ControlPanel';
import { ManometerRack } from './components/ManometerRack';
import { AnalyticsTab, TelemetryDeck } from './components/TelemetryDeck';
import { ActiveSection, TopBar } from './components/TopBar';
import { VisualizationLayers, WindTunnelCanvas } from './components/WindTunnelCanvas';
import { computePolarCurve, solveAirfoilFlow } from './physics/aerodynamics';
import { computePitotAndManometer } from './physics/manometer';
import { generateNacaAirfoil, NacaParams, NacaPreset } from './physics/naca';
import { buildFlowGrid } from './physics/tunnelGrid';

const DEFAULT_NACA: NacaParams = { m: 2, p: 4, t: 12 };
const DEFAULT_AOA = 5.0;
const DEFAULT_WINDSPEED = 45;
const DEFAULT_TAP_CHORD = 0.25;

export default function App() {
  const [nacaParams, setNacaParams] = useState<NacaParams>(DEFAULT_NACA);
  const [angleOfAttackDeg, setAngleOfAttackDeg] = useState<number>(DEFAULT_AOA);
  const [windSpeedMs, setWindSpeedMs] = useState<number>(DEFAULT_WINDSPEED);
  const [posX, setPosX] = useState<number>(0);
  const [posY, setPosY] = useState<number>(0);
  const [customTapChord, setCustomTapChord] = useState<number>(DEFAULT_TAP_CHORD);
  const [selectedStationId, setSelectedStationId] = useState<string>('tap-custom');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [activeSection, setActiveSection] = useState<ActiveSection>('chamber');
  const [analyticsTab, setAnalyticsTab] = useState<AnalyticsTab>('polar');
  const [layers, setLayers] = useState<VisualizationLayers>({
    particles: true,
    streamlines: true,
    pressure: true,
    vectors: true,
    instrumentation: true,
  });

  const geometry = useMemo(() => generateNacaAirfoil(nacaParams, 24), [nacaParams]);

  const solution = useMemo(
    () => solveAirfoilFlow(geometry, angleOfAttackDeg, windSpeedMs, posY / 100),
    [geometry, angleOfAttackDeg, windSpeedMs, posY]
  );

  const flowGrid = useMemo(
    () => buildFlowGrid(solution, 108, 68),
    [solution]
  );

  const manometerReading = useMemo(
    () => computePitotAndManometer(geometry, solution, customTapChord),
    [geometry, solution, customTapChord]
  );

  const polarData = useMemo(
    () => computePolarCurve(geometry, windSpeedMs),
    [geometry, windSpeedMs]
  );

  const handleSelectPreset = (preset: NacaPreset) => {
    setNacaParams({ ...preset.params });
  };

  const handleResetTunnel = () => {
    setNacaParams(DEFAULT_NACA);
    setAngleOfAttackDeg(DEFAULT_AOA);
    setWindSpeedMs(DEFAULT_WINDSPEED);
    setPosX(0);
    setPosY(0);
    setCustomTapChord(DEFAULT_TAP_CHORD);
    setSelectedStationId('tap-custom');
    setIsPlaying(true);
  };

  const handleToggleLayer = (layer: keyof VisualizationLayers) => {
    setLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const handleNavigate = (section: ActiveSection) => {
    setActiveSection(section);
    if (section === 'polar') {
      setAnalyticsTab('polar');
      document.getElementById('polar')?.scrollIntoView({ behavior: 'smooth' });
    } else if (section === 'guide') {
      setAnalyticsTab('guide');
      document.getElementById('polar')?.scrollIntoView({ behavior: 'smooth' });
    } else {
      document.getElementById('chamber')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        activeSection={activeSection}
        onNavigate={handleNavigate}
        onResetTunnel={handleResetTunnel}
      />

      <main
        id="chamber"
        className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col gap-4"
      >
        <div className="flex flex-col lg:flex-row items-start gap-5">
          <div className="w-full lg:w-[360px] shrink-0 order-2 lg:order-1">
            <ControlPanel
              nacaParams={nacaParams}
              geometry={geometry}
              angleOfAttackDeg={angleOfAttackDeg}
              windSpeedMs={windSpeedMs}
              posX={posX}
              posY={posY}
              stallAngleDeg={solution.stallAngleDeg}
              onChangeNacaParams={setNacaParams}
              onSelectPreset={handleSelectPreset}
              onChangeAngleOfAttack={setAngleOfAttackDeg}
              onChangeWindSpeed={setWindSpeedMs}
              onChangePosX={setPosX}
              onChangePosY={setPosY}
              onCenterPosition={() => {
                setPosX(0);
                setPosY(0);
              }}
            />
          </div>

          <div className="flex-1 w-full min-w-0 flex flex-col gap-4 order-1 lg:order-2">
            <WindTunnelCanvas
              geometry={geometry}
              solution={solution}
              flowGrid={flowGrid}
              manometerReading={manometerReading}
              selectedStationId={selectedStationId}
              posX={posX}
              posY={posY}
              layers={layers}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onToggleLayer={handleToggleLayer}
              onDragPosition={(nx, ny) => {
                setPosX(nx);
                setPosY(ny);
              }}
              onChangeAngleOfAttack={setAngleOfAttackDeg}
              onResetAll={handleResetTunnel}
            />

            <ManometerRack
              reading={manometerReading}
              customTapChord={customTapChord}
              selectedStationId={selectedStationId}
              onChangeCustomTapChord={setCustomTapChord}
              onSelectStation={(stationId, chordFrac) => {
                setSelectedStationId(stationId);
                if (stationId === 'tap-custom') {
                  setCustomTapChord(chordFrac);
                }
              }}
              panelCl={solution.cl}
            />

            <TelemetryDeck
              geometry={geometry}
              solution={solution}
              polarData={polarData}
              activeTab={analyticsTab}
              onChangeTab={setAnalyticsTab}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
