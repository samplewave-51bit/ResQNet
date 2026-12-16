import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  getGridBoundary,
  getGridCenter,
  getGridId,
  getGridRing,
} from '@samplewave-51bit/dispatch-core';
import { Radio, Video } from 'lucide-react';
import { useTheme } from '../lib/theme-context';

interface HeroDispatchMapProps {
  activeStepIndex: number; // 0..3
  badge: string;
  eta: string;
}

const CRASH_LOC: [number, number] = [12.9176, 77.6238]; // Silk Board Junction
const AMB1_START: [number, number] = [12.9265, 77.6345];
const AMB2_LOC: [number, number] = [12.9095, 77.6145];
const DOC_START: [number, number] = [12.9145, 77.6295];

function lerpCoords(
  from: [number, number],
  to: [number, number],
  t: number,
): [number, number] {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}

export function HeroDispatchMap({
  activeStepIndex,
  badge,
  eta,
}: HeroDispatchMapProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
    }).setView(CRASH_LOC, 14);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const tilePane = container.querySelector('.leaflet-tile-pane') as HTMLElement | null;
    if (tilePane) {
      tilePane.style.filter =
        theme === 'dark'
          ? 'invert(100%) hue-rotate(180deg) brightness(90%) contrast(92%)'
          : 'none';
    }
  }, [theme]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const originGrid = getGridId({ latitude: CRASH_LOC[0], longitude: CRASH_LOC[1] });
    const ring1 = getGridRing(originGrid, 1);

    // Draw H3 Hexagons: Origin + Wave 0 ring
    for (const cell of ring1) {
      const isOrigin = cell === originGrid;
      const boundary = getGridBoundary(cell);
      if (isOrigin || activeStepIndex >= 1) {
        L.polygon(boundary, {
          color: isOrigin ? '#e11d48' : '#0284c7',
          fillColor: isOrigin ? '#e11d48' : '#38bdf8',
          fillOpacity: isOrigin ? 0.24 : 0.1,
          weight: isOrigin ? 2 : 1,
          dashArray: isOrigin ? undefined : '4 4',
        }).addTo(group);
      }
    }

    // Expanding radius ring on Wave 0+
    if (activeStepIndex >= 1) {
      L.circle(CRASH_LOC, {
        radius: activeStepIndex === 1 ? 950 : 650,
        color: '#f59e0b',
        fillColor: '#f59e0b',
        fillOpacity: 0.06,
        weight: 1.5,
        dashArray: '5 5',
      }).addTo(group);
    }

    // Nearby competing ambulance (dims after Step 2 claim)
    L.circleMarker(AMB2_LOC, {
      radius: 6,
      color: '#ffffff',
      fillColor: activeStepIndex >= 2 ? '#94a3b8' : '#f59e0b',
      fillOpacity: activeStepIndex >= 2 ? 0.55 : 0.9,
      weight: 2,
    })
      .bindTooltip(activeStepIndex >= 2 ? 'Amb 2 (409 Claimed)' : 'Amb 2 (Alerted)')
      .addTo(group);

    // Primary Ambulance (moves closer on Step 2 -> Step 3)
    const ambProgress =
      activeStepIndex < 2 ? 0 : activeStepIndex === 2 ? 0.45 : 0.72;
    const ambCurrent = lerpCoords(AMB1_START, CRASH_LOC, ambProgress);

    if (activeStepIndex >= 1) {
      L.polyline([ambCurrent, CRASH_LOC], {
        color: '#0284c7',
        weight: activeStepIndex >= 2 ? 3 : 1.5,
        dashArray: '6 6',
        opacity: 0.85,
      }).addTo(group);
    }

    L.circleMarker(ambCurrent, {
      radius: 8,
      color: '#ffffff',
      fillColor: '#0284c7',
      fillOpacity: 1,
      weight: 2,
    })
      .bindTooltip('KA-01-EM-1081')
      .addTo(group);

    // Medical Practitioner (converges on Step 3)
    const docProgress = activeStepIndex >= 3 ? 0.65 : 0;
    const docCurrent = lerpCoords(DOC_START, CRASH_LOC, docProgress);

    if (activeStepIndex >= 3) {
      L.polyline([docCurrent, CRASH_LOC], {
        color: '#10b981',
        weight: 2.5,
        dashArray: '4 5',
        opacity: 0.9,
      }).addTo(group);
    }

    L.circleMarker(docCurrent, {
      radius: 7.5,
      color: '#ffffff',
      fillColor: '#10b981',
      fillOpacity: 1,
      weight: 2,
    })
      .bindTooltip('Dr. Ananya Rao')
      .addTo(group);

    // Crash Incident Center Pin
    L.circleMarker(CRASH_LOC, {
      radius: 10,
      color: '#ffffff',
      fillColor: '#e11d48',
      fillOpacity: 1,
      weight: 2.5,
    })
      .bindTooltip('Crash SOS (Silk Board)')
      .addTo(group);

    // Subtle hospital marker in neighboring cell
    if (ring1[2]) {
      const hosp = getGridCenter(ring1[2]);
      L.circleMarker([hosp.latitude, hosp.longitude], {
        radius: 5.5,
        color: '#ffffff',
        fillColor: '#6366f1',
        fillOpacity: 0.85,
        weight: 1.5,
      })
        .bindTooltip('Trauma Hospital')
        .addTo(group);
    }
  }, [activeStepIndex]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 shadow-lg">
      {/* Real Leaflet Map */}
      <div
        ref={containerRef}
        className="relative z-0 isolate h-72 sm:h-80 w-full"
        aria-label="Live H3 emergency dispatch map simulation"
      />

      {/* Top-Left Live Status Pill */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-full border border-slate-200/90 bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-900 shadow-sm backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-white">
        <Radio className="h-3.5 w-3.5 text-rose-500 animate-pulse" />
        Live H3 Grid • {eta}
      </div>

      {/* Top-Right Floating "Instant On Scene" Overlay */}
      <div className="pointer-events-none absolute top-3 right-3 z-10 w-44 rounded-xl border border-slate-200/90 bg-white/95 p-2.5 shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900 dark:text-white">
          <Video className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          Instant On Scene
        </div>
        <div className="mt-1.5 flex items-center justify-between rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[10px]">
          <span className="inline-flex items-center gap-1 font-extrabold text-rose-600 dark:text-rose-400">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />
            LIVE
          </span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {badge}
          </span>
        </div>
        <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
          No app • GPS ±6 m
        </p>
      </div>

      {/* Bottom Legend */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 flex flex-wrap gap-2 rounded-xl border border-slate-200/90 bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-slate-700 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rose-600" /> Crash
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-sky-600" /> Ambulance
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Doctor
        </span>
      </div>
    </div>
  );
}
