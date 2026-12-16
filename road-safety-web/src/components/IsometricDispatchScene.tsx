import { Radio, Video } from 'lucide-react';

interface IsometricDispatchSceneProps {
  activeStepIndex: number; // 0..3
  badge: string;
  eta: string;
}

export function IsometricDispatchScene({
  activeStepIndex,
  badge,
  eta,
}: IsometricDispatchSceneProps) {
  const showWaveAlert = activeStepIndex >= 1;
  const showAmbulanceLock = activeStepIndex >= 2;
  const showDoctorJoin = activeStepIndex >= 3;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0b101b] p-4 shadow-xl text-white">
      {/* Top Status Bar */}
      <div className="relative z-10 flex items-center justify-between gap-2 pb-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
          <Radio className="h-3.5 w-3.5 text-rose-500 animate-pulse" />
          Live Dispatch Grid
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-900/90 px-2.5 py-0.5 text-[10px] font-semibold text-sky-300">
          {eta}
        </span>
      </div>

      {/* Floating "Instant On Scene" Card (Top-Right) */}
      <div className="relative z-10 ml-auto mb-1 w-48 rounded-xl border border-slate-700/80 bg-slate-900/95 p-2.5 shadow-lg backdrop-blur-xs">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-white">
          <Video className="h-3.5 w-3.5 text-sky-400" />
          Instant On Scene
        </div>
        <div className="mt-1.5 flex h-11 items-center justify-between rounded-lg bg-slate-800/90 px-2.5 border border-slate-700/60">
          <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-rose-400">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />
            LIVE
          </span>
          <span className="text-[10px] font-semibold text-slate-300">
            {badge}
          </span>
        </div>
        <p className="mt-1 text-[10px] text-slate-400">
          No app • GPS ±6 m
        </p>
      </div>

      {/* Isometric City Grid SVG */}
      <div className="relative -mt-6">
        <svg
          viewBox="0 0 420 250"
          className="w-full h-auto select-none"
          role="img"
          aria-label="Animated isometric emergency dispatch city grid"
        >
          <defs>
            <radialGradient id="sosGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="towerGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Isometric Base Diamond */}
          <polygon
            points="210,20 400,125 210,235 20,125"
            fill="#111827"
            stroke="#1e293b"
            strokeWidth="1.5"
          />

          {/* Isometric Street Grid Lines */}
          <g stroke="#1e293b" strokeWidth="1" opacity="0.9">
            <line x1="67" y1="98" x2="257" y2="208" />
            <line x1="115" y1="71" x2="305" y2="181" />
            <line x1="163" y1="44" x2="353" y2="154" />
            <line x1="67" y1="152" x2="257" y2="42" />
            <line x1="115" y1="179" x2="305" y2="69" />
            <line x1="163" y1="206" x2="353" y2="96" />
          </g>

          {/* Isometric City Blocks */}
          <g>
            {/* Left / Citizen Block */}
            <polygon points="105,130 130,116 155,130 130,144" fill="#1e293b" />
            <polygon points="105,130 130,144 130,158 105,144" fill="#0f172a" />
            <polygon points="155,130 130,144 130,158 155,144" fill="#162032" />

            {/* Mid-City Blocks */}
            <polygon points="165,98 190,84 215,98 190,112" fill="#263349" />
            <polygon points="165,98 190,112 190,132 165,118" fill="#131c2e" />
            <polygon points="215,98 190,112 190,132 215,118" fill="#1c283f" />

            <polygon points="165,156 190,142 215,156 190,170" fill="#1e293b" />
            <polygon points="165,156 190,170 190,185 165,171" fill="#0f172a" />
            <polygon points="215,156 190,170 190,185 215,171" fill="#162032" />

            <polygon points="255,146 285,129 315,146 285,163" fill="#263349" />
            <polygon points="255,146 285,163 285,186 255,169" fill="#131c2e" />
            <polygon points="315,146 285,163 285,186 315,169" fill="#1c283f" />

            {/* Control Room Tall Tower */}
            <polygon points="245,56 268,43 291,56 268,69" fill="#334155" />
            <polygon points="245,56 268,69 268,118 245,105" fill="#162032" />
            <polygon points="291,56 268,69 268,118 291,105" fill="#1e293b" />
            {/* Tower Windows */}
            <g fill="#fbbf24" opacity="0.65">
              <circle cx="254" cy="74" r="1.2" />
              <circle cx="261" cy="78" r="1.2" />
              <circle cx="254" cy="85" r="1.2" />
              <circle cx="261" cy="89" r="1.2" />
              <circle cx="275" cy="76" r="1.2" />
              <circle cx="282" cy="72" r="1.2" />
            </g>
          </g>

          {/* Control Room Label */}
          <g transform="translate(155, 16)">
            <rect
              x="0"
              y="0"
              width="76"
              height="18"
              rx="9"
              fill="#0f172a"
              stroke="#334155"
              strokeWidth="1"
            />
            <text
              x="38"
              y="12"
              textAnchor="middle"
              fill="#cbd5e1"
              fontSize="8.5"
              fontWeight="700"
            >
              Control room
            </text>
          </g>

          {/* Citizen SOS Node (Left) */}
          <circle cx="130" cy="126" r="24" fill="url(#sosGlow)" />
          <circle
            cx="130"
            cy="126"
            r="10"
            fill="#0284c7"
            stroke="#e0f2fe"
            strokeWidth="1.5"
          />
          <rect x="126.5" y="120.5" width="7" height="11" rx="1.5" fill="#ffffff" />
          <circle cx="130" cy="129" r="1" fill="#0284c7" />

          {/* Control Tower Beacon (Top-Right) */}
          <line
            x1="268"
            y1="56"
            x2="268"
            y2="34"
            stroke="#94a3b8"
            strokeWidth="1.5"
          />
          <circle cx="268" cy="34" r="14" fill="url(#towerGlow)" />
          <circle cx="268" cy="34" r="4.5" fill="#f43f5e" />

          {/* Animated Dashed Telemetry Arc: Citizen -> Control Room */}
          <path
            d="M 130 116 Q 190 36 264 34"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.8"
            strokeDasharray="5 5"
            className="animate-dash-flow"
          />

          {/* Wave 0 Responder Nodes Lighting Up */}
          {showWaveAlert && (
            <>
              <path
                d="M 264 38 Q 250 90 212 106"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.4"
                strokeDasharray="4 4"
                className="animate-dash-flow"
              />
              <circle
                cx="212"
                cy="106"
                r="7"
                fill="#f59e0b"
                stroke="#fef3c7"
                strokeWidth="1.5"
              />
              <circle
                cx="188"
                cy="154"
                r="6"
                fill="#f59e0b"
                stroke="#fef3c7"
                strokeWidth="1.2"
              />
            </>
          )}

          {/* Ambulance Claimed Route */}
          {showAmbulanceLock && (
            <>
              <path
                d="M 282 146 Q 210 155 138 128"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.2"
                strokeDasharray="5 4"
                className="animate-dash-flow"
              />
              <circle
                cx="282"
                cy="146"
                r="8"
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </>
          )}

          {/* Medical Practitioner Joined */}
          {showDoctorJoin && (
            <>
              <path
                d="M 188 154 Q 160 144 138 128"
                fill="none"
                stroke="#10b981"
                strokeWidth="2"
                strokeDasharray="4 4"
                className="animate-dash-flow"
              />
              <circle
                cx="188"
                cy="154"
                r="7.5"
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
