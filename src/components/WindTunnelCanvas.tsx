import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { AeroSolution } from '../physics/aerodynamics';
import { NacaGeometry } from '../physics/naca';
import {
  PitotManometerReading,
  TapStationReading,
} from '../physics/manometer';
import {
  computePitchFromPointer,
  FlowGrid,
  localToWorldAirfoil,
  localVelocityToWorld,
  sampleFlowGrid,
  worldToLocalAirfoil,
} from '../physics/tunnelGrid';

export interface VisualizationLayers {
  particles: boolean;
  streamlines: boolean;
  pressure: boolean;
  vectors: boolean;
  instrumentation: boolean;
}

type DragMode = 'auto' | 'tilt' | 'move';
type ActiveDragKind = 'move' | 'head' | 'tail' | null;

interface WindTunnelCanvasProps {
  geometry: NacaGeometry;
  solution: AeroSolution;
  flowGrid: FlowGrid;
  manometerReading: PitotManometerReading;
  selectedStationId: string;
  posX: number; // -100 to 100
  posY: number; // -100 to 100
  layers: VisualizationLayers;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onToggleLayer: (layer: keyof VisualizationLayers) => void;
  onDragPosition: (nextX: number, nextY: number) => void;
  onChangeAngleOfAttack: (deg: number) => void;
  onResetAll: () => void;
}

interface Particle {
  wx: number;
  wy: number;
  prevWx: number;
  prevWy: number;
  age: number;
  maxAge: number;
}

interface ProbeInfo {
  lx: number;
  ly: number;
  speedMs: number;
  speedRatio: number;
  cp: number;
}

const CHORD_WORLD = 1.68;

interface TunnelBounds {
  pxPerUnit: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

function getTunnelBounds(w: number, h: number): TunnelBounds {
  const safeW = Math.max(300, w);
  const safeH = Math.max(220, h);
  // 1:1 isotropic world-to-pixel scale zoomed in around the airfoil
  const pxPerUnit = Math.min(safeH / 1.76, safeW / 2.75);
  const worldW = safeW / pxPerUnit;
  const worldH = safeH / pxPerUnit;
  const centerX = 0.28;
  return {
    pxPerUnit,
    xMin: centerX - worldW / 2,
    xMax: centerX + worldW / 2,
    yMin: -worldH / 2,
    yMax: worldH / 2,
  };
}

function speedRatioToColor(ratio: number, alpha = 1): string {
  const t = Math.max(0, Math.min(1, (ratio - 0.35) / 1.45));
  let r: number;
  let g: number;
  let b: number;
  if (t < 0.45) {
    const u = t / 0.45;
    r = Math.round(59 + u * (148 - 59));
    g = Math.round(130 + u * (226 - 130));
    b = Math.round(246 + u * (255 - 246));
  } else if (t < 0.78) {
    const u = (t - 0.45) / 0.33;
    r = Math.round(148 + u * (56 - 148));
    g = Math.round(226 + u * (248 - 226));
    b = Math.round(255 + u * (224 - 255));
  } else {
    const u = (t - 0.78) / 0.22;
    r = Math.round(56 + u * (251 - 56));
    g = Math.round(248 + u * (191 - 248));
    b = Math.round(224 + u * (36 - 224));
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function cpToRgba(cp: number): [number, number, number, number] {
  if (cp >= 0) {
    const t = Math.min(1, cp);
    return [
      Math.round(245 * t + 14 * (1 - t)),
      Math.round(148 * t + 26 * (1 - t)),
      Math.round(45 * t + 44 * (1 - t)),
      Math.round(135 * t + 18),
    ];
  } else {
    const t = Math.min(1, -cp / 1.8);
    return [
      Math.round(14 * (1 - t) + 14 * t),
      Math.round(26 * (1 - t) + 175 * t),
      Math.round(44 * (1 - t) + 238 * t),
      Math.round(18 + 150 * t),
    ];
  }
}

function getPivotWorld(px: number, py: number) {
  return {
    pivotX: (px / 100) * 0.65 - 0.05,
    pivotY: (py / 100) * 0.36,
  };
}

export const WindTunnelCanvas: React.FC<WindTunnelCanvasProps> = ({
  geometry,
  solution,
  flowGrid,
  manometerReading,
  selectedStationId,
  posX,
  posY,
  layers,
  isPlaying,
  onTogglePlay,
  onToggleLayer,
  onDragPosition,
  onChangeAngleOfAttack,
  onResetAll,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pressureOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const staticBgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const simTimeRef = useRef(0);
  const dragStateRef = useRef<{ active: boolean; kind: ActiveDragKind }>({
    active: false,
    kind: null,
  });
  const renderOnceRef = useRef<(() => void) | null>(null);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [dragMode, setDragMode] = useState<DragMode>('auto');
  const [hoverHandle, setHoverHandle] = useState<'head' | 'tail' | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: 960,
    h: 400,
  });

  const stateRef = useRef({
    geometry,
    solution,
    flowGrid,
    posX,
    posY,
    layers,
    isPlaying,
  });
  stateRef.current = {
    geometry,
    solution,
    flowGrid,
    posX,
    posY,
    layers,
    isPlaying,
  };

  // Track canvas CSS size via ResizeObserver
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.round(entry.contentRect.width));
        const h = Math.max(220, Math.round(entry.contentRect.height));
        setCanvasSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // Initialize deterministic particle field once
  useEffect(() => {
    const count = 190;
    const arr: Particle[] = [];
    const initBounds = getTunnelBounds(960, 440);
    for (let i = 0; i < count; i++) {
      const wx =
        initBounds.xMin +
        ((i * 0.61803398875) % 1) * (initBounds.xMax - initBounds.xMin);
      const lane = (i % 19) / 18;
      const wy =
        initBounds.yMin * 0.9 + lane * (initBounds.yMax - initBounds.yMin) * 0.9;
      arr.push({
        wx,
        wy,
        prevWx: wx,
        prevWy: wy,
        age: (i * 0.03) % 3,
        maxAge: 2.5 + (i % 5) * 0.35,
      });
    }
    particlesRef.current = arr;
  }, []);

  // Rebuild offscreen Cp heatmap whenever flowGrid updates
  useEffect(() => {
    let offscreen = pressureOffscreenRef.current;
    if (!offscreen) {
      offscreen = document.createElement('canvas');
      pressureOffscreenRef.current = offscreen;
    }
    offscreen.width = flowGrid.cols;
    offscreen.height = flowGrid.rows;
    const octx = offscreen.getContext('2d');
    if (!octx) return;

    const img = octx.createImageData(flowGrid.cols, flowGrid.rows);
    for (let r = 0; r < flowGrid.rows; r++) {
      const gridRow = flowGrid.rows - 1 - r;
      for (let c = 0; c < flowGrid.cols; c++) {
        const gIdx = gridRow * flowGrid.cols + c;
        const pIdx = (r * flowGrid.cols + c) * 4;
        if (flowGrid.inside[gIdx]) {
          img.data[pIdx] = 15;
          img.data[pIdx + 1] = 23;
          img.data[pIdx + 2] = 42;
          img.data[pIdx + 3] = 0;
        } else {
          const [cr, cg, cb, ca] = cpToRgba(flowGrid.cp[gIdx]);
          img.data[pIdx] = cr;
          img.data[pIdx + 1] = cg;
          img.data[pIdx + 2] = cb;
          img.data[pIdx + 3] = ca;
        }
      }
    }
    octx.putImageData(img, 0, 0);
  }, [flowGrid]);

  // Pre-render static wind tunnel background, pressure field, streamlines, and vector field
  // onto an offscreen canvas only when parameters or dimensions change.
  useEffect(() => {
    let bg = staticBgCanvasRef.current;
    if (!bg) {
      bg = document.createElement('canvas');
      staticBgCanvasRef.current = bg;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvasSize.w;
    const h = canvasSize.h;
    bg.width = Math.round(w * dpr);
    bg.height = Math.round(h * dpr);

    const ctx = bg.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const bounds = getTunnelBounds(w, h);
    const toPxX = (wx: number) =>
      ((wx - bounds.xMin) / (bounds.xMax - bounds.xMin)) * w;
    const toPxY = (wy: number) =>
      h - ((wy - bounds.yMin) / (bounds.yMax - bounds.yMin)) * h;
    const { pivotX, pivotY } = getPivotWorld(posX, posY);

    // 1. Deep tunnel chamber & calibrated grid
    ctx.fillStyle = '#0A101A';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const gridXStart = Math.ceil(bounds.xMin * 2) / 2;
    for (let gx = gridXStart; gx <= bounds.xMax; gx += 0.5) {
      const sx = toPxX(gx);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    const gridYStart = Math.ceil(bounds.yMin * 2) / 2;
    for (let gy = gridYStart; gy <= bounds.yMax; gy += 0.5) {
      const sy = toPxY(gy);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }

    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, toPxY(0));
    ctx.lineTo(w, toPxY(0));
    ctx.stroke();
    ctx.restore();

    // 2. Pressure Heatmap Layer
    if (layers.pressure && pressureOffscreenRef.current) {
      ctx.save();
      ctx.translate(toPxX(pivotX), toPxY(pivotY));
      ctx.rotate((solution.angleOfAttackDeg * Math.PI) / 180);

      const scaleX = CHORD_WORLD * bounds.pxPerUnit;
      const scaleY = CHORD_WORLD * bounds.pxPerUnit;
      const dx = (flowGrid.xMin - 0.25) * scaleX;
      const dw = (flowGrid.xMax - flowGrid.xMin) * scaleX;
      const dy = -flowGrid.yMax * scaleY;
      const dh = (flowGrid.yMax - flowGrid.yMin) * scaleY;

      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(pressureOffscreenRef.current, dx, dy, dw, dh);
      ctx.restore();
    }

    // 3. Streamlines Layer (pre-integrated RK2)
    if (layers.streamlines) {
      const numStreams = 17;
      const stepWorld = 0.06;
      const maxSteps = 92;

      for (let s = 0; s < numStreams; s++) {
        const sy =
          bounds.yMin * 0.88 +
          (s / (numStreams - 1)) * (bounds.yMax - bounds.yMin) * 0.88;
        let wx = bounds.xMin;
        let wy = sy;

        ctx.beginPath();
        ctx.moveTo(toPxX(wx), toPxY(wy));
        let avgSpeed = 1;

        for (let k = 0; k < maxSteps; k++) {
          const loc1 = worldToLocalAirfoil(
            wx,
            wy,
            pivotX,
            pivotY,
            CHORD_WORLD,
            solution.angleOfAttackDeg
          );
          const f1 = sampleFlowGrid(flowGrid, solution, loc1.lx, loc1.ly, 0);
          if (f1.inside) break;
          const wv1 = localVelocityToWorld(
            f1.vx,
            f1.vy,
            solution.angleOfAttackDeg
          );
          const mag1 = Math.max(0.15, Math.hypot(wv1.vx, wv1.vy));
          const midWx = wx + 0.5 * stepWorld * (wv1.vx / mag1);
          const midWy = wy + 0.5 * stepWorld * (wv1.vy / mag1);

          const loc2 = worldToLocalAirfoil(
            midWx,
            midWy,
            pivotX,
            pivotY,
            CHORD_WORLD,
            solution.angleOfAttackDeg
          );
          const f2 = sampleFlowGrid(flowGrid, solution, loc2.lx, loc2.ly, 0);
          if (f2.inside) break;
          const wv2 = localVelocityToWorld(
            f2.vx,
            f2.vy,
            solution.angleOfAttackDeg
          );
          const mag2 = Math.max(0.15, Math.hypot(wv2.vx, wv2.vy));

          wx += stepWorld * (wv2.vx / mag2);
          wy += stepWorld * (wv2.vy / mag2);
          avgSpeed = 0.85 * avgSpeed + 0.15 * f2.speed;

          ctx.lineTo(toPxX(wx), toPxY(wy));
          if (
            wx > bounds.xMax ||
            wy < bounds.yMin ||
            wy > bounds.yMax
          ) {
            break;
          }
        }

        ctx.strokeStyle = speedRatioToColor(avgSpeed, 0.34);
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }

    // 4. Velocity Vector Grid
    if (layers.vectors) {
      const cols = 15;
      const rows = 9;
      for (let r = 0; r < rows; r++) {
        const wy =
          bounds.yMin * 0.84 +
          (r / (rows - 1)) * (bounds.yMax - bounds.yMin) * 0.84;
        for (let c = 0; c < cols; c++) {
          const wx =
            bounds.xMin * 0.86 +
            (c / (cols - 1)) * (bounds.xMax - bounds.xMin * 0.86) * 0.92;
          const loc = worldToLocalAirfoil(
            wx,
            wy,
            pivotX,
            pivotY,
            CHORD_WORLD,
            solution.angleOfAttackDeg
          );
          const f = sampleFlowGrid(flowGrid, solution, loc.lx, loc.ly, 0);
          if (f.inside) continue;
          const wv = localVelocityToWorld(
            f.vx,
            f.vy,
            solution.angleOfAttackDeg
          );
          const sx = toPxX(wx);
          const sy = toPxY(wy);
          const len = Math.min(24, Math.max(8, f.speed * 12));
          const mag = Math.max(0.05, Math.hypot(wv.vx, wv.vy));
          const ux = wv.vx / mag;
          const uy = -wv.vy / mag;

          const ex = sx + ux * len;
          const ey = sy + uy * len;
          ctx.strokeStyle = speedRatioToColor(f.speed, 0.42);
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          const head = 3.8;
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(
            ex - ux * head + uy * head * 0.55,
            ey - uy * head - ux * head * 0.55
          );
          ctx.lineTo(
            ex - ux * head - uy * head * 0.55,
            ey - uy * head + ux * head * 0.55
          );
          ctx.closePath();
          ctx.fillStyle = speedRatioToColor(f.speed, 0.56);
          ctx.fill();
        }
      }
    }

    // Incoming Smoke Rake Nozzles
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    for (let s = 0; s < 17; s++) {
      const sy =
        bounds.yMin * 0.88 +
        (s / 16) * (bounds.yMax - bounds.yMin) * 0.88;
      ctx.fillRect(0, toPxY(sy) - 1.5, 8, 3);
    }

    // Separated Wake Plume when stalled
    if (solution.stallFactor > 0.12) {
      const leW = localToWorldAirfoil(
        0.15,
        0.04,
        pivotX,
        pivotY,
        CHORD_WORLD,
        solution.angleOfAttackDeg
      );
      const teW = localToWorldAirfoil(
        1.0,
        0,
        pivotX,
        pivotY,
        CHORD_WORLD,
        solution.angleOfAttackDeg
      );
      const wakeGrad = ctx.createLinearGradient(
        toPxX(leW.wx),
        toPxY(leW.wy),
        toPxX(teW.wx + 1.4),
        toPxY(teW.wy)
      );
      wakeGrad.addColorStop(
        0,
        `rgba(245, 158, 11, ${(0.24 * solution.stallFactor).toFixed(3)})`
      );
      wakeGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = wakeGrad;
      ctx.beginPath();
      ctx.moveTo(toPxX(leW.wx), toPxY(leW.wy));
      ctx.lineTo(toPxX(teW.wx + 1.45), toPxY(leW.wy + 0.24));
      ctx.lineTo(toPxX(teW.wx + 1.45), toPxY(teW.wy - 0.16));
      ctx.lineTo(toPxX(teW.wx), toPxY(teW.wy));
      ctx.closePath();
      ctx.fill();
    }

    // Airfoil Body & Camber/Chord Geometry
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < geometry.contour.length; i++) {
      const pt = geometry.contour[i];
      const worldPt = localToWorldAirfoil(
        pt.x,
        pt.y,
        pivotX,
        pivotY,
        CHORD_WORLD,
        solution.angleOfAttackDeg
      );
      const sx = toPxX(worldPt.wx);
      const sy = toPxY(worldPt.wy);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();

    const bodyGrad = ctx.createLinearGradient(
      toPxX(pivotX - 0.35),
      toPxY(pivotY + 0.35),
      toPxX(pivotX + 1.15),
      toPxY(pivotY - 0.35)
    );
    bodyGrad.addColorStop(0, '#64748B');
    bodyGrad.addColorStop(0.45, '#334155');
    bodyGrad.addColorStop(1, '#1E293B');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = solution.stallFactor > 0.35 ? '#F59E0B' : '#38BDF8';
    ctx.stroke();

    if (layers.vectors) {
      const leW = localToWorldAirfoil(
        0,
        0,
        pivotX,
        pivotY,
        CHORD_WORLD,
        solution.angleOfAttackDeg
      );
      const teW = localToWorldAirfoil(
        1,
        0,
        pivotX,
        pivotY,
        CHORD_WORLD,
        solution.angleOfAttackDeg
      );
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(toPxX(leW.wx), toPxY(leW.wy));
      ctx.lineTo(toPxX(teW.wx), toPxY(teW.wy));
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.beginPath();
      for (let i = 0; i < geometry.camberLine.length; i++) {
        const cp = geometry.camberLine[i];
        const cw = localToWorldAirfoil(
          cp.x,
          cp.y,
          pivotX,
          pivotY,
          CHORD_WORLD,
          solution.angleOfAttackDeg
        );
        if (i === 0) ctx.moveTo(toPxX(cw.wx), toPxY(cw.wy));
        else ctx.lineTo(toPxX(cw.wx), toPxY(cw.wy));
      }
      ctx.stroke();
      ctx.restore();
    }

    const pivPxX = toPxX(pivotX);
    const pivPxY = toPxY(pivotY);
    ctx.beginPath();
    ctx.arc(pivPxX, pivPxY, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#0284C7';
    ctx.stroke();

    // Interactive Head (Leading Edge) & Tail (Trailing Edge) Pitch Handles
    const headWorld = localToWorldAirfoil(
      0,
      0,
      pivotX,
      pivotY,
      CHORD_WORLD,
      solution.angleOfAttackDeg
    );
    const tailWorld = localToWorldAirfoil(
      1,
      0,
      pivotX,
      pivotY,
      CHORD_WORLD,
      solution.angleOfAttackDeg
    );

    const drawPitchHandle = (
      wx: number,
      wy: number,
      label: string,
      isHighlighted: boolean
    ) => {
      const hx = toPxX(wx);
      const hy = toPxY(wy);
      ctx.save();
      ctx.beginPath();
      ctx.arc(hx, hy, isHighlighted ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = isHighlighted
        ? 'rgba(56, 189, 248, 0.32)'
        : 'rgba(56, 189, 248, 0.16)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isHighlighted ? '#F8FAFC' : '#38BDF8';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();

      ctx.font = '500 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = isHighlighted ? '#F8FAFC' : 'rgba(148, 163, 184, 0.85)';
      ctx.fillText(label, hx + (label === 'Head' ? -32 : 10), hy + 3);
      ctx.restore();
    };

    drawPitchHandle(
      headWorld.wx,
      headWorld.wy,
      'Head',
      hoverHandle === 'head' || dragMode === 'tilt'
    );
    drawPitchHandle(
      tailWorld.wx,
      tailWorld.wy,
      'Tail',
      hoverHandle === 'tail' || dragMode === 'tilt'
    );
    ctx.restore();

    // Lift & Drag Force Vectors
    if (layers.vectors) {
      const dynScale = Math.min(1.5, Math.max(0.35, solution.windSpeedMs / 55));
      const liftLen = Math.max(-105, Math.min(105, solution.cl * 64 * dynScale));
      const dragLen = Math.max(16, Math.min(95, solution.cd * 240 * dynScale));

      const drawForceArrow = (
        dx: number,
        dy: number,
        color: string,
        label: string,
        labelDx: number,
        labelDy: number
      ) => {
        if (Math.hypot(dx, dy) < 6) return;
        const ex = pivPxX + dx;
        const ey = pivPxY + dy;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pivPxX, pivPxY);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        const angle = Math.atan2(dy, dx);
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(
          ex - 9 * Math.cos(angle - 0.4),
          ey - 9 * Math.sin(angle - 0.4)
        );
        ctx.lineTo(
          ex - 9 * Math.cos(angle + 0.4),
          ey - 9 * Math.sin(angle + 0.4)
        );
        ctx.closePath();
        ctx.fill();

        ctx.font = '600 11px "IBM Plex Mono", monospace';
        const metrics = ctx.measureText(label);
        ctx.fillStyle = 'rgba(10, 16, 26, 0.78)';
        ctx.fillRect(ex + labelDx - 3, ey + labelDy - 11, metrics.width + 6, 15);
        ctx.fillStyle = color;
        ctx.fillText(label, ex + labelDx, ey + labelDy);
        ctx.restore();
      };

      drawForceArrow(
        0,
        -liftLen,
        '#38BDF8',
        `L (${solution.cl.toFixed(2)})`,
        8,
        liftLen >= 0 ? -4 : 14
      );
      drawForceArrow(
        dragLen,
        0,
        '#F59E0B',
        `D (${solution.cd.toFixed(3)})`,
        8,
        -8
      );
    }

    // 5. Pitot-Static Tube & Airfoil Surface Pressure Tap Tubes
    if (layers.instrumentation) {
      // 5a. Upstream Pitot-Static Tube (anchored in upper-left inlet, clear of airfoil & HUD)
      const isCompactCanvas = w < 560;
      const pitotTipPxX = toPxX(bounds.xMin + (isCompactCanvas ? 0.14 : 0.22));
      const pitotElbowPxX = toPxX(bounds.xMin + (isCompactCanvas ? 0.38 : 0.58));
      const pitotY = toPxY(isCompactCanvas ? bounds.yMax - 0.52 : bounds.yMax - 0.34);
      const pitotTopY = 2;

      ctx.save();
      // Pitot manifold leads rising to ceiling port
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pitotElbowPxX - 3, pitotY - 3);
      ctx.lineTo(pitotElbowPxX - 3, pitotTopY);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pitotElbowPxX + 3, pitotY - 2);
      ctx.lineTo(pitotElbowPxX + 3, pitotTopY);
      ctx.stroke();

      // Vertical support strut & L-shaped stainless barrel
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pitotElbowPxX, pitotTopY + 2);
      ctx.lineTo(pitotElbowPxX, pitotY);
      ctx.lineTo(pitotTipPxX, pitotY);
      ctx.stroke();

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(pitotElbowPxX, pitotTopY + 2);
      ctx.lineTo(pitotElbowPxX, pitotY);
      ctx.lineTo(pitotTipPxX, pitotY);
      ctx.stroke();

      // Total stagnation port (P0) at nose tip
      ctx.beginPath();
      ctx.arc(pitotTipPxX, pitotY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#10B981';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#ECFDF5';
      ctx.stroke();

      // Static pressure slits (P_inf) on barrel side
      const staticPxX = (pitotTipPxX + pitotElbowPxX) * 0.52;
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(staticPxX - 3, pitotY - 2.5, 2, 1.5);
      ctx.fillRect(staticPxX + 1, pitotY - 2.5, 2, 1.5);

      const pitotLabel = isCompactCanvas
        ? 'Pitot P₀/P∞'
        : `Pitot P₀/P∞ · q∞=${Math.round(manometerReading.dynamicPressurePa)} Pa`;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const pitotMetrics = ctx.measureText(pitotLabel);
      ctx.fillStyle = 'rgba(10, 16, 26, 0.84)';
      ctx.fillRect(pitotElbowPxX + 8, pitotY - 10, pitotMetrics.width + 10, 17);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pitotElbowPxX + 8, pitotY - 10, pitotMetrics.width + 10, 17);
      ctx.fillStyle = '#A7F3D0';
      ctx.fillText(pitotLabel, pitotElbowPxX + 13, pitotY + 2);
      ctx.restore();

      // 5b. Surface Pressure Tap Ports & Manometer Tubing
      const manifoldY = h - 4;
      const customOverlapsFixed = manometerReading.stations.some(
        (s) => Math.abs(s.xChord - manometerReading.customTap.xChord) < 0.015
      );
      const visibleTaps: TapStationReading[] = customOverlapsFixed
        ? manometerReading.stations
        : [...manometerReading.stations, manometerReading.customTap];

      const drawTapStation = (station: TapStationReading, isSelected: boolean) => {
        const upWorld = localToWorldAirfoil(
          station.upperPoint.x,
          station.upperPoint.y,
          pivotX,
          pivotY,
          CHORD_WORLD,
          solution.angleOfAttackDeg
        );
        const lowWorld = localToWorldAirfoil(
          station.lowerPoint.x,
          station.lowerPoint.y,
          pivotX,
          pivotY,
          CHORD_WORLD,
          solution.angleOfAttackDeg
        );

        const ux = toPxX(upWorld.wx);
        const uy = toPxY(upWorld.wy);
        const lx = toPxX(lowWorld.wx);
        const ly = toPxY(lowWorld.wy);

        const tubeSpread = 4;
        const upEndX = ux - tubeSpread;
        const lowEndX = lx + tubeSpread;

        // Pneumatic silicone tube from upper tap routed cleanly to floor manifold
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ux, uy);
        ctx.bezierCurveTo(
          ux - 6,
          uy + (manifoldY - uy) * 0.35,
          upEndX,
          manifoldY - 40,
          upEndX,
          manifoldY
        );
        ctx.strokeStyle = isSelected
          ? 'rgba(56, 189, 248, 0.92)'
          : 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = isSelected ? 2 : 1.25;
        ctx.stroke();

        // Pneumatic silicone tube from lower tap routed cleanly to floor manifold
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.bezierCurveTo(
          lx + 6,
          ly + (manifoldY - ly) * 0.35,
          lowEndX,
          manifoldY - 40,
          lowEndX,
          manifoldY
        );
        ctx.strokeStyle = isSelected
          ? 'rgba(245, 158, 11, 0.92)'
          : 'rgba(245, 158, 11, 0.42)';
        ctx.lineWidth = isSelected ? 2 : 1.25;
        ctx.stroke();

        // Floor manifold ferrules
        ctx.fillStyle = isSelected ? '#38BDF8' : 'rgba(56, 189, 248, 0.65)';
        ctx.fillRect(upEndX - 2, manifoldY - 4, 4, 4);
        ctx.fillStyle = isSelected ? '#F59E0B' : 'rgba(245, 158, 11, 0.65)';
        ctx.fillRect(lowEndX - 2, manifoldY - 4, 4, 4);

        // Upper & lower skin tap ports
        const portR = isSelected ? 4.2 : 3;
        ctx.beginPath();
        ctx.arc(ux, uy, portR, 0, Math.PI * 2);
        ctx.fillStyle = '#38BDF8';
        ctx.fill();
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.strokeStyle = '#F8FAFC';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(lx, ly, portR, 0, Math.PI * 2);
        ctx.fillStyle = '#F59E0B';
        ctx.fill();
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.strokeStyle = '#F8FAFC';
        ctx.stroke();

        if (isSelected) {
          const sign = station.deltaCp >= 0 ? '+' : '';
          const callout = `${station.label} · ΔCp ${sign}${station.deltaCp.toFixed(2)}`;
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          const tw = ctx.measureText(callout).width;
          const placeBelow = uy < 58;
          // Shift horizontally away from the vertical quarter-chord Lift arrow when near x/c = 0.25
          const nearLiftArrow = layers.vectors && Math.abs(ux - pivPxX) < 55;
          const preferredX = nearLiftArrow
            ? ux - tw - 18
            : ux - tw / 2 - 5;
          const boxX = Math.max(8, Math.min(w - tw - 16, preferredX));
          const boxY = placeBelow ? ly + 14 : uy - 30;

          ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(ux, placeBelow ? ly + 4 : uy - 4);
          ctx.lineTo(
            Math.max(boxX + 4, Math.min(boxX + tw + 6, ux)),
            placeBelow ? boxY : boxY + 17
          );
          ctx.stroke();

          ctx.fillStyle = 'rgba(10, 16, 26, 0.9)';
          ctx.fillRect(boxX, boxY, tw + 10, 17);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
          ctx.strokeRect(boxX, boxY, tw + 10, 17);
          ctx.fillStyle = '#F8FAFC';
          ctx.fillText(callout, boxX + 5, boxY + 12);
        }
        ctx.restore();
      };

      // Draw unselected stations first, then selected station on top
      for (const st of visibleTaps) {
        const isMatchedCustom =
          selectedStationId === 'tap-custom' &&
          customOverlapsFixed &&
          Math.abs(st.xChord - manometerReading.customTap.xChord) < 0.015;
        const isSel = selectedStationId === st.id || isMatchedCustom;
        if (!isSel) drawTapStation(st, false);
      }
      for (const st of visibleTaps) {
        const isMatchedCustom =
          selectedStationId === 'tap-custom' &&
          customOverlapsFixed &&
          Math.abs(st.xChord - manometerReading.customTap.xChord) < 0.015;
        const isSel = selectedStationId === st.id || isMatchedCustom;
        if (isSel) drawTapStation(st, true);
      }
    }

    // Tunnel floor & ceiling rails
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(w, 2);
    ctx.moveTo(0, h - 2);
    ctx.lineTo(w, h - 2);
    ctx.stroke();

    // Immediately paint one frame when parameters update (even while paused)
    renderOnceRef.current?.();
  }, [
    geometry,
    solution,
    flowGrid,
    manometerReading,
    selectedStationId,
    posX,
    posY,
    layers,
    canvasSize,
    hoverHandle,
    dragMode,
  ]);

  // Lightweight particle advection + composite loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const spawnUpstream = (p: Particle, index: number) => {
      const b = getTunnelBounds(canvasSize.w, canvasSize.h);
      const rakeCount = 19;
      const lane = (index % rakeCount) / (rakeCount - 1);
      const jitter =
        ((Math.sin(index * 12.9898 + simTimeRef.current * 7) + 1) * 0.5 - 0.5) *
        0.03;
      p.wx = b.xMin + 0.02;
      p.wy = b.yMin * 0.88 + lane * (b.yMax - b.yMin) * 0.88 + jitter;
      p.prevWx = p.wx;
      p.prevWy = p.wy;
      p.age = 0;
    };

    const drawComposite = (dt: number) => {
      const canvas = canvasRef.current;
      const bg = staticBgCanvasRef.current;
      if (!canvas || !bg) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvasSize.w;
      const h = canvasSize.h;
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        solution: sol,
        flowGrid: grid,
        posX: pxVal,
        posY: pyVal,
        layers: activeLayers,
      } = stateRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.drawImage(bg, 0, 0, w, h);

      if (!activeLayers.particles) return;

      const b = getTunnelBounds(w, h);
      const toPxX = (wx: number) =>
        ((wx - b.xMin) / (b.xMax - b.xMin)) * w;
      const toPxY = (wy: number) =>
        h - ((wy - b.yMin) / (b.yMax - b.yMin)) * h;
      const { pivotX, pivotY } = getPivotWorld(pxVal, pyVal);

      if (dt > 0) {
        simTimeRef.current += dt;
      }
      const visualSpeedScale = 0.45 + (sol.windSpeedMs / 120) * 3.1;
      const particles = particlesRef.current;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.prevWx = p.wx;
        p.prevWy = p.wy;

        const loc1 = worldToLocalAirfoil(
          p.wx,
          p.wy,
          pivotX,
          pivotY,
          CHORD_WORLD,
          sol.angleOfAttackDeg
        );
        const f1 = sampleFlowGrid(
          grid,
          sol,
          loc1.lx,
          loc1.ly,
          simTimeRef.current
        );

        if (dt > 0) {
          if (f1.inside) {
            spawnUpstream(p, i);
          } else {
            const wv1 = localVelocityToWorld(
              f1.vx,
              f1.vy,
              sol.angleOfAttackDeg
            );
            const halfDt = 0.5 * dt * visualSpeedScale;
            const midWx = p.wx + wv1.vx * halfDt;
            const midWy = p.wy + wv1.vy * halfDt;

            const loc2 = worldToLocalAirfoil(
              midWx,
              midWy,
              pivotX,
              pivotY,
              CHORD_WORLD,
              sol.angleOfAttackDeg
            );
            const f2 = sampleFlowGrid(
              grid,
              sol,
              loc2.lx,
              loc2.ly,
              simTimeRef.current
            );
            const wv2 = localVelocityToWorld(
              f2.vx,
              f2.vy,
              sol.angleOfAttackDeg
            );

            p.wx += wv2.vx * dt * visualSpeedScale;
            p.wy += wv2.vy * dt * visualSpeedScale;
            p.age += dt;

            const locAfter = worldToLocalAirfoil(
              p.wx,
              p.wy,
              pivotX,
              pivotY,
              CHORD_WORLD,
              sol.angleOfAttackDeg
            );
            const afterSample = sampleFlowGrid(
              grid,
              sol,
              locAfter.lx,
              locAfter.ly,
              simTimeRef.current
            );

            if (
              afterSample.inside ||
              p.wx > b.xMax ||
              p.wx < b.xMin - 0.1 ||
              p.wy > b.yMax ||
              p.wy < b.yMin ||
              p.age > p.maxAge
            ) {
              spawnUpstream(p, i);
            }
          }
        }

        const x1 = toPxX(p.prevWx);
        const y1 = toPxY(p.prevWy);
        const x2 = toPxX(p.wx);
        const y2 = toPxY(p.wy);

        if (Math.hypot(x2 - x1, y2 - y1) < 65) {
          ctx.beginPath();
          if (dt === 0) {
            const wv = localVelocityToWorld(
              f1.vx,
              f1.vy,
              sol.angleOfAttackDeg
            );
            ctx.moveTo(x2 - wv.vx * 9, y2 + wv.vy * 9);
            ctx.lineTo(x2, y2);
          } else {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
          ctx.strokeStyle = speedRatioToColor(f1.speed, 0.92);
          ctx.lineWidth = 2.0;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      }
    };

    renderOnceRef.current = () => drawComposite(0);
    drawComposite(0);

    if (!isPlaying) {
      return;
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      drawComposite(dt);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, canvasSize]);

  const handleStep = () => {
    // Advance one deterministic 33ms step when paused
    const canvas = canvasRef.current;
    const bg = staticBgCanvasRef.current;
    if (!canvas || !bg) return;
    simTimeRef.current += 0.033;
    const {
      solution: sol,
      flowGrid: grid,
      posX: pxVal,
      posY: pyVal,
    } = stateRef.current;
    const { pivotX, pivotY } = getPivotWorld(pxVal, pyVal);
    const visualSpeedScale = 0.45 + (sol.windSpeedMs / 120) * 3.1;
    const particles = particlesRef.current;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.prevWx = p.wx;
      p.prevWy = p.wy;
      const loc = worldToLocalAirfoil(
        p.wx,
        p.wy,
        pivotX,
        pivotY,
        CHORD_WORLD,
        sol.angleOfAttackDeg
      );
      const f = sampleFlowGrid(grid, sol, loc.lx, loc.ly, simTimeRef.current);
      if (!f.inside) {
        const wv = localVelocityToWorld(f.vx, f.vy, sol.angleOfAttackDeg);
        p.wx += wv.vx * 0.033 * visualSpeedScale;
        p.wy += wv.vy * 0.033 * visualSpeedScale;
      }
      const b = getTunnelBounds(canvasSize.w, canvasSize.h);
      if (p.wx > b.xMax || f.inside) {
        p.wx = b.xMin + 0.02;
        p.prevWx = p.wx;
      }
    }
    renderOnceRef.current?.();
  };

  const getWorldCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const b = getTunnelBounds(rect.width, rect.height);
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      wx: b.xMin + rx * (b.xMax - b.xMin),
      wy: b.yMax - ry * (b.yMax - b.yMin),
    };
  };

  const detectHandleNear = (wx: number, wy: number): 'head' | 'tail' | null => {
    const { pivotX, pivotY } = getPivotWorld(posX, posY);
    const head = localToWorldAirfoil(
      0,
      0,
      pivotX,
      pivotY,
      CHORD_WORLD,
      solution.angleOfAttackDeg
    );
    const tail = localToWorldAirfoil(
      1,
      0,
      pivotX,
      pivotY,
      CHORD_WORLD,
      solution.angleOfAttackDeg
    );
    const distHead = Math.hypot(wx - head.wx, wy - head.wy);
    const distTail = Math.hypot(wx - tail.wx, wy - tail.wy);
    if (distTail <= 0.32 && distTail <= distHead) return 'tail';
    if (distHead <= 0.30) return 'head';
    return null;
  };

  const updatePointerInteraction = (
    clientX: number,
    clientY: number,
    isDragging: boolean
  ) => {
    const coords = getWorldCoords(clientX, clientY);
    if (!coords) return;
    const { wx, wy } = coords;
    const { pivotX, pivotY } = getPivotWorld(posX, posY);

    if (!isDragging) {
      setHoverHandle(detectHandleNear(wx, wy));
    } else {
      const kind = dragStateRef.current.kind;
      if (kind === 'tail' || kind === 'head') {
        const nextAoA = computePitchFromPointer(wx, wy, pivotX, pivotY, kind);
        onChangeAngleOfAttack(nextAoA);
      } else if (kind === 'move') {
        const nextPosX = Math.round(
          Math.max(-100, Math.min(100, ((wx + 0.05) / 0.65) * 100))
        );
        const nextPosY = Math.round(
          Math.max(-100, Math.min(100, (wy / 0.36) * 100))
        );
        onDragPosition(nextPosX, nextPosY);
      }
    }

    const loc = worldToLocalAirfoil(
      wx,
      wy,
      pivotX,
      pivotY,
      CHORD_WORLD,
      solution.angleOfAttackDeg
    );
    const sample = sampleFlowGrid(
      flowGrid,
      solution,
      loc.lx,
      loc.ly,
      simTimeRef.current
    );
    if (!sample.inside) {
      setProbe({
        lx: loc.lx,
        ly: loc.ly,
        speedRatio: sample.speed,
        speedMs: sample.speed * solution.windSpeedMs,
        cp: sample.cp,
      });
    } else {
      setProbe(null);
    }
  };

  const isStalled = solution.stallFactor > 0.25;
  const canvasCursorClass =
    dragMode === 'tilt' || hoverHandle !== null
      ? 'cursor-ns-resize'
      : dragMode === 'move'
        ? 'cursor-grab active:cursor-grabbing'
        : 'cursor-crosshair';

  return (
    <div className="flex flex-col gap-3">
      {/* Stage Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Flow visualization layers"
        >
          {(
            [
              ['particles', 'Smoke Particles'],
              ['streamlines', 'Streamlines'],
              ['pressure', 'Pressure Field'],
              ['vectors', 'Vectors & Forces'],
              ['instrumentation', 'Pitot & Tubes'],
            ] as [keyof VisualizationLayers, string][]
          ).map(([key, label]) => {
            const active = layers[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleLayer(key)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-sky-50 text-sky-800 border-sky-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full xl:w-auto justify-between xl:justify-end">
          {/* Canvas Drag Mode Switch */}
          <div
            className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200"
            role="group"
            aria-label="Canvas drag behavior"
          >
            {(
              [
                ['auto', 'Auto'],
                ['tilt', 'Tilt Tail/Head'],
                ['move', 'Move Wing'],
              ] as [DragMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={dragMode === mode}
                onClick={() => setDragMode(mode)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  dragMode === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`text-xs font-mono font-medium whitespace-nowrap ${
                isStalled ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {isStalled ? '▲ Stall' : '● Attached'}
            </span>

            <div className="h-4 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            {!isPlaying && (
              <button
                type="button"
                onClick={handleStep}
                aria-label="Step simulation forward"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <StepForward className="w-3.5 h-3.5" />
                <span>Step</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResetAll}
              aria-label="Reset tunnel parameters"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Wind Tunnel Optical Stage */}
      <div className="relative w-full h-[340px] sm:h-[400px] lg:h-[440px] rounded-xl overflow-hidden border border-slate-300 bg-[#0A101A]">
        <canvas
          ref={canvasRef}
          data-testid="wind-tunnel-canvas"
          aria-label={`Interactive wind tunnel airflow visualization for NACA ${geometry.code} at ${solution.angleOfAttackDeg} degrees angle of attack and ${solution.windSpeedMs} meters per second`}
          className={`w-full h-full block touch-none ${canvasCursorClass}`}
          onPointerDown={(e) => {
            const coords = getWorldCoords(e.clientX, e.clientY);
            if (!coords) return;
            const { pivotX } = getPivotWorld(posX, posY);
            let kind: ActiveDragKind = 'move';
            if (dragMode === 'tilt') {
              kind = coords.wx >= pivotX ? 'tail' : 'head';
            } else if (dragMode === 'auto') {
              kind = detectHandleNear(coords.wx, coords.wy) ?? 'move';
            }
            dragStateRef.current = { active: true, kind };
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePointerInteraction(e.clientX, e.clientY, true);
          }}
          onPointerMove={(e) => {
            updatePointerInteraction(
              e.clientX,
              e.clientY,
              dragStateRef.current.active
            );
          }}
          onPointerUp={(e) => {
            dragStateRef.current = { active: false, kind: null };
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          }}
          onPointerLeave={() => {
            dragStateRef.current = { active: false, kind: null };
            setHoverHandle(null);
            setProbe(null);
          }}
        />

        {/* Top-left tunnel readout */}
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-200 bg-slate-950/75 border border-slate-800/80 rounded-md px-2.5 py-1">
          <span className="font-semibold text-white">NACA {geometry.code}</span>
          <span aria-hidden="true" className="text-slate-500">
            ·
          </span>
          <span>AoA {solution.angleOfAttackDeg.toFixed(1)}&deg;</span>
          <span aria-hidden="true" className="text-slate-500">
            ·
          </span>
          <span>V&infin; {solution.windSpeedMs} m/s</span>
        </div>

        {/* Bottom-left live probe / drag hint */}
        <div className="pointer-events-none absolute bottom-3 left-4 right-4 flex items-center justify-between gap-4 text-[11px] font-mono tabular-nums text-slate-300">
          <div>
            {probe ? (
              <span className="inline-block bg-slate-950/85 border border-slate-700/80 rounded px-2 py-1 text-slate-100">
                x/c {probe.lx.toFixed(2)} · y/c {probe.ly.toFixed(2)} · V{' '}
                {probe.speedMs.toFixed(1)} m/s ({probe.speedRatio.toFixed(2)}x) · Cp{' '}
                {probe.cp.toFixed(2)}
              </span>
            ) : (
              <span className="inline-block bg-slate-950/75 border border-slate-800/80 rounded px-2 py-0.5 text-slate-300">
                Drag Tail/Head to tilt · Drag wing to move
              </span>
            )}
          </div>

          {layers.pressure && (
            <div className="hidden sm:flex items-center gap-2 bg-slate-950/80 border border-slate-700/80 rounded px-2.5 py-1 text-[11px]">
              <span className="text-sky-400">Low Cp (-1.8)</span>
              <div
                className="w-20 h-2 rounded-sm"
                style={{
                  background:
                    'linear-gradient(90deg, rgb(14,175,238), rgb(14,26,44), rgb(245,148,45))',
                }}
              />
              <span className="text-amber-400">High Cp (+1.0)</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
