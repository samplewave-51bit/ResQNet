import { Radio, Video } from 'lucide-react';

interface IsometricCityDispatchProps {
  activeStepIndex: number; // 0..3
  badge: string;
  eta: string;
}

interface IsoBuilding {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  windows?: boolean;
  isTower?: boolean;
  isHospital?: boolean;
}

/**
 * Projects isometric (x, y, z) grid coordinates into 2D SVG coordinates.
 */
function iso(x: number, y: number, z = 0): [number, number] {
  const originX = 230;
  const originY = 58;
  const px = originX + (x - y) * 1.15;
  const py = originY + (x + y) * 0.58 - z;
  return [px, py];
}

function pts(coords: Array<[number, number]>): string {
  return coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

const BUILDINGS: IsoBuilding[] = [
  // Back-left cluster
  { x: 14, y: 14, w: 22, d: 22, h: 16, windows: true },
  { x: 42, y: 14, w: 20, d: 20, h: 12 },
  { x: 14, y: 42, w: 22, d: 22, h: 14 },
  // Control room tall tower (back-right)
  { x: 108, y: 14, w: 26, d: 26, h: 56, windows: true, isTower: true },
  { x: 142, y: 16, w: 20, d: 20, h: 20, windows: true },
  // Mid-city blocks
  { x: 46, y: 46, w: 24, d: 24, h: 26, windows: true },
  { x: 78, y: 46, w: 24, d: 22, h: 32, windows: true },
  { x: 112, y: 50, w: 24, d: 24, h: 22, windows: true },
  { x: 144, y: 52, w: 22, d: 22, h: 28, windows: true },
  // Citizen SOS block (mid-left)
  { x: 14, y: 84, w: 24, d: 22, h: 14 },
  { x: 46, y: 84, w: 22, d: 22, h: 16 },
  // Mid-right & hospital bay
  { x: 112, y: 86, w: 24, d: 24, h: 18, windows: true },
  { x: 144, y: 88, w: 24, d: 24, h: 20, isHospital: true },
  // Front cluster
  { x: 16, y: 122, w: 22, d: 22, h: 13 },
  { x: 48, y: 122, w: 22, d: 22, h: 18, windows: true },
  { x: 82, y: 122, w: 22, d: 22, h: 14 },
  { x: 116, y: 124, w: 22, d: 22, h: 22, windows: true },
  { x: 146, y: 126, w: 22, d: 22, h: 14 },
];

const STREET_LAMPS: Array<[number, number]> = [
  [39, 39],
  [73, 39],
  [105, 42],
  [39, 77],
  [106, 79],
  [75, 114],
  [139, 116],
];

const RESPONDER_SHIELDS: Array<{ x: number; y: number; activeFromStep: number }> = [
  { x: 64, y: 38, activeFromStep: 1 },
  { x: 96, y: 74, activeFromStep: 1 },
  { x: 66, y: 112, activeFromStep: 1 },
  { x: 134, y: 78, activeFromStep: 1 },
];

export function IsometricCityDispatch({
  activeStepIndex,
  badge,
  eta,
}: IsometricCityDispatchProps) {
  const [sosX, sosY] = iso(28, 95, 16);
  const [towerX, towerY] = iso(121, 27, 74);

  // Ambulance animates along the street from Hospital (156, 112) -> Crash (36, 98)
  const ambGridPos: [number, number] =
    activeStepIndex < 2
      ? [140, 112]
      : activeStepIndex === 2
        ? [88, 108]
        : [52, 102];
  const [ambX, ambY] = iso(ambGridPos[0], ambGridPos[1], 4);

  // Doctor converges from (96, 74) -> (42, 92) on Step 4
  const docGridPos: [number, number] =
    activeStepIndex >= 3 ? [46, 86] : [96, 74];
  const [docX, docY] = iso(docGridPos[0], docGridPos[1], 4);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0f19] p-4 shadow-2xl text-white">
      {/* Top Status Bar */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/90 px-3 py-1 text-[11px] font-bold text-slate-200">
          <Radio className="h-3.5 w-3.5 text-rose-500 animate-pulse" />
          Live City Dispatch
        </span>
        <span className="rounded-full border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[10px] font-semibold text-sky-300">
          {eta}
        </span>
      </div>

      {/* Floating "Instant On Scene • LIVE" Card (Top-Right) */}
      <div className="relative z-10 ml-auto mt-2 w-52 rounded-xl border border-slate-700/80 bg-[#111827]/95 p-3 shadow-xl backdrop-blur-xs">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Video className="h-3.5 w-3.5 text-sky-400" />
          Instant On Scene
        </div>
        <div className="mt-2 relative flex h-12 items-end justify-between gap-1 rounded-lg bg-[#1e293b]/80 px-2.5 py-2 border border-slate-700/60 overflow-hidden">
          <span className="absolute top-1.5 left-2 inline-flex items-center gap-1 text-[9px] font-extrabold text-rose-400">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />
            LIVE
          </span>
          {/* Animated cityscape / telemetry bars */}
          {[38, 62, 48, 78, 54, 70, 42, 60].map((h, i) => (
            <span
              key={i}
              className="w-2 rounded-t bg-slate-600/70 transition-all duration-700"
              style={{
                height: `${Math.max(25, (h + activeStepIndex * 11) % 85)}%`,
              }}
            />
          ))}
          <span className="absolute inset-x-0 bottom-1.5 flex justify-center">
            <span className="h-4 w-2 rounded-full bg-sky-200/90 shadow-xs" />
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
          <span>No app • GPS ±6 m</span>
          <span className="font-semibold text-sky-300">{badge.split('•')[0]}</span>
        </div>
      </div>

      {/* Isometric 3D City SVG */}
      <div className="relative -mt-12">
        <svg
          viewBox="0 0 460 275"
          className="w-full h-auto select-none"
          role="img"
          aria-label="Animated isometric 3D city emergency dispatch map"
        >
          <defs>
            <radialGradient id="isoSosGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="isoTowerGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="lampHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fde68a" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#fde68a" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Isometric City Ground Plate */}
          <polygon
            points={pts([
              iso(0, 0, 0),
              iso(180, 0, 0),
              iso(180, 160, 0),
              iso(0, 160, 0),
            ])}
            fill="#111622"
            stroke="#1f2937"
            strokeWidth="1.5"
          />

          {/* Isometric Roads & Dashed Lane Lines */}
          <g stroke="#1e293b" strokeWidth="7" strokeLinecap="round">
            <line x1={iso(39, 0)[0]} y1={iso(39, 0)[1]} x2={iso(39, 160)[0]} y2={iso(39, 160)[1]} />
            <line x1={iso(74, 0)[0]} y1={iso(74, 0)[1]} x2={iso(74, 160)[0]} y2={iso(74, 160)[1]} />
            <line x1={iso(107, 0)[0]} y1={iso(107, 0)[1]} x2={iso(107, 160)[0]} y2={iso(107, 160)[1]} />
            <line x1={iso(139, 0)[0]} y1={iso(139, 0)[1]} x2={iso(139, 160)[0]} y2={iso(139, 160)[1]} />
            <line x1={iso(0, 39)[0]} y1={iso(0, 39)[1]} x2={iso(180, 39)[0]} y2={iso(180, 39)[1]} />
            <line x1={iso(0, 76)[0]} y1={iso(0, 76)[1]} x2={iso(180, 76)[0]} y2={iso(180, 76)[1]} />
            <line x1={iso(0, 114)[0]} y1={iso(0, 114)[1]} x2={iso(180, 114)[0]} y2={iso(180, 114)[1]} />
          </g>
          <g stroke="#334155" strokeWidth="0.8" strokeDasharray="4 4">
            <line x1={iso(39, 0)[0]} y1={iso(39, 0)[1]} x2={iso(39, 160)[0]} y2={iso(39, 160)[1]} />
            <line x1={iso(107, 0)[0]} y1={iso(107, 0)[1]} x2={iso(107, 160)[0]} y2={iso(107, 160)[1]} />
            <line x1={iso(0, 76)[0]} y1={iso(0, 76)[1]} x2={iso(180, 76)[0]} y2={iso(180, 76)[1]} />
            <line x1={iso(0, 114)[0]} y1={iso(0, 114)[1]} x2={iso(180, 114)[0]} y2={iso(180, 114)[1]} />
          </g>

          {/* Central Park Patch */}
          <polygon
            points={pts([
              iso(78, 80, 0.5),
              iso(103, 80, 0.5),
              iso(103, 108, 0.5),
              iso(78, 108, 0.5),
            ])}
            fill="#0f2922"
            stroke="#14532d"
            strokeWidth="0.8"
          />
          {[
            [86, 90],
            [95, 96],
            [88, 101],
          ].map(([tx, ty], i) => {
            const [cx, cy] = iso(tx!, ty!, 3);
            return <circle key={i} cx={cx} cy={cy} r="4.5" fill="#15803d" opacity="0.85" />;
          })}

          {/* 3D Isometric Buildings */}
          {BUILDINGS.map((b, idx) => {
            const top = pts([
              iso(b.x, b.y, b.h),
              iso(b.x + b.w, b.y, b.h),
              iso(b.x + b.w, b.y + b.d, b.h),
              iso(b.x, b.y + b.d, b.h),
            ]);
            const left = pts([
              iso(b.x, b.y + b.d, b.h),
              iso(b.x + b.w, b.y + b.d, b.h),
              iso(b.x + b.w, b.y + b.d, 0),
              iso(b.x, b.y + b.d, 0),
            ]);
            const right = pts([
              iso(b.x + b.w, b.y, b.h),
              iso(b.x + b.w, b.y + b.d, b.h),
              iso(b.x + b.w, b.y + b.d, 0),
              iso(b.x + b.w, b.y, 0),
            ]);

            const [wx1, wy1] = iso(b.x + b.w * 0.35, b.y + b.d, b.h * 0.65);
            const [wx2, wy2] = iso(b.x + b.w * 0.7, b.y + b.d, b.h * 0.45);
            const [wx3, wy3] = iso(b.x + b.w, b.y + b.d * 0.45, b.h * 0.6);

            return (
              <g key={idx}>
                <polygon
                  points={top}
                  fill={b.isTower ? '#334155' : b.isHospital ? '#283548' : '#263144'}
                  stroke="#334155"
                  strokeWidth="0.6"
                />
                <polygon
                  points={left}
                  fill={b.isTower ? '#172030' : '#141c2b'}
                  stroke="#1e293b"
                  strokeWidth="0.5"
                />
                <polygon
                  points={right}
                  fill={b.isTower ? '#1e293b' : '#1b2538'}
                  stroke="#1e293b"
                  strokeWidth="0.5"
                />
                {b.isHospital && (
                  <line
                    x1={iso(b.x, b.y + b.d, b.h * 0.78)[0]}
                    y1={iso(b.x, b.y + b.d, b.h * 0.78)[1]}
                    x2={iso(b.x + b.w, b.y + b.d, b.h * 0.78)[0]}
                    y2={iso(b.x + b.w, b.y + b.d, b.h * 0.78)[1]}
                    stroke="#ef4444"
                    strokeWidth="2"
                  />
                )}
                {b.windows && (
                  <g fill="#fbbf24" opacity="0.65">
                    <circle cx={wx1} cy={wy1} r="1" />
                    <circle cx={wx2} cy={wy2} r="1" />
                    <circle cx={wx3} cy={wy3} r="1" />
                  </g>
                )}
              </g>
            );
          })}

          {/* Streetlamps with Warm Halos */}
          {STREET_LAMPS.map(([lx, ly], idx) => {
            const [bx, by] = iso(lx, ly, 0);
            const [tx, ty] = iso(lx, ly, 12);
            return (
              <g key={idx}>
                <circle cx={bx} cy={by} r="10" fill="url(#lampHalo)" />
                <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#64748b" strokeWidth="1" />
                <circle cx={tx} cy={ty} r="1.8" fill="#cbd5e1" />
              </g>
            );
          })}

          {/* Control Room Pill + Pulsing Tower Beacon */}
          <g transform={`translate(${towerX - 88}, ${towerY - 12})`}>
            <rect
              x="0"
              y="0"
              width="70"
              height="17"
              rx="8.5"
              fill="#0f172a"
              stroke="#334155"
              strokeWidth="1"
            />
            <text
              x="35"
              y="11.5"
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="8"
              fontWeight="700"
            >
              Control room
            </text>
          </g>
          <line
            x1={iso(121, 27, 56)[0]}
            y1={iso(121, 27, 56)[1]}
            x2={towerX}
            y2={towerY}
            stroke="#94a3b8"
            strokeWidth="1.5"
          />
          <circle cx={towerX} cy={towerY} r="15" fill="url(#isoTowerGlow)" />
          <circle cx={towerX} cy={towerY} r="4.5" fill="#f43f5e" />

          {/* Citizen SOS Smartphone Node + Ripple */}
          <circle cx={sosX} cy={sosY} r="22" fill="url(#isoSosGlow)" />
          <circle
            cx={sosX}
            cy={sosY}
            r="14"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.2"
            opacity="0.7"
            className="animate-radar"
            style={{ transformOrigin: `${sosX}px ${sosY}px` }}
          />
          <circle cx={sosX} cy={sosY} r="9" fill="#0284c7" stroke="#e0f2fe" strokeWidth="1.5" />
          <rect x={sosX - 3} y={sosY - 5} width="6" height="10" rx="1.2" fill="#ffffff" />
          <circle cx={sosX} cy={sosY + 3} r="0.9" fill="#0284c7" />

          {/* Flowing Dashed Arc: Citizen Phone -> Control Room */}
          <path
            d={`M ${sosX} ${sosY - 8} Q ${(sosX + towerX) / 2 - 20} ${towerY - 18} ${towerX - 4} ${towerY}`}
            fill="none"
            stroke="#60a5fa"
            strokeWidth="1.8"
            strokeDasharray="5 5"
            className="animate-dash-flow"
          />

          {/* Responder Shield/Heart Pins */}
          {RESPONDER_SHIELDS.map((r, i) => {
            const [rx, ry] = iso(r.x, r.y, 10);
            const active = activeStepIndex >= r.activeFromStep;
            return (
              <g key={i} opacity={active ? 1 : 0.45}>
                <circle
                  cx={rx}
                  cy={ry}
                  r="6.5"
                  fill={active ? '#f59e0b' : '#475569'}
                  stroke="#fef3c7"
                  strokeWidth="1.2"
                />
                <circle cx={rx} cy={ry} r="2" fill="#ffffff" />
              </g>
            );
          })}

          {/* Step 3+: Moving Ambulance Unit Along Street */}
          {activeStepIndex >= 2 && (
            <g className="transition-all duration-1000">
              <path
                d={`M ${ambX} ${ambY} L ${sosX} ${sosY + 6}`}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
                strokeDasharray="4 4"
                className="animate-dash-flow"
              />
              <circle
                cx={ambX}
                cy={ambY}
                r="7.5"
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={ambX}
                y={ambY + 2.8}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="7"
                fontWeight="800"
              >
                +
              </text>
            </g>
          )}

          {/* Step 4: Converging Medical Practitioner */}
          {activeStepIndex >= 3 && (
            <g className="transition-all duration-1000">
              <path
                d={`M ${docX} ${docY} L ${sosX} ${sosY + 4}`}
                fill="none"
                stroke="#10b981"
                strokeWidth="1.8"
                strokeDasharray="4 4"
                className="animate-dash-flow"
              />
              <circle
                cx={docX}
                cy={docY}
                r="6.5"
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
