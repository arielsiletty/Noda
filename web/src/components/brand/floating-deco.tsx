"use client";

import { useEffect, useRef } from "react";
import type { ComponentType } from "react";

type DecoProps = { uid: string };

const SHADOW = { x: "-40%", y: "-40%", width: "180%", height: "180%" };

function GoldLockCoin({ uid }: DecoProps) {
  const rim = `${uid}-rim`;
  const face = `${uid}-face`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={rim} cx="35%" cy="28%" r="80%">
          <stop offset="0%" stopColor="#ffe9b8" />
          <stop offset="55%" stopColor="#d9a441" />
          <stop offset="100%" stopColor="#a9761f" />
        </radialGradient>
        <linearGradient id={face} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#f3d27e" />
          <stop offset="100%" stopColor="#cf9832" />
        </linearGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#7a5410"
            floodOpacity="0.3"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        <circle cx="32" cy="32" r="27" fill={`url(#${rim})`} />
        <circle cx="32" cy="32" r="21" fill={`url(#${face})`} />
        <circle
          cx="32"
          cy="32"
          r="21"
          fill="none"
          stroke="#b07f22"
          strokeWidth="1.2"
          opacity="0.5"
        />
        <rect
          x="23"
          y="30"
          width="18"
          height="14"
          rx="3.5"
          fill="none"
          stroke="#765110"
          strokeWidth="3"
        />
        <path
          d="M27 30v-3a5 5 0 0 1 10 0v3"
          fill="none"
          stroke="#765110"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="32" cy="37" r="1.8" fill="#765110" />
        <ellipse
          cx="22"
          cy="16"
          rx="9"
          ry="4.2"
          fill="#fff"
          opacity="0.55"
          transform="rotate(-28 22 16)"
        />
      </g>
    </svg>
  );
}

function BlueCoin({ uid }: DecoProps) {
  const rim = `${uid}-rim`;
  const face = `${uid}-face`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={rim} cx="35%" cy="28%" r="80%">
          <stop offset="0%" stopColor="#bfecef" />
          <stop offset="55%" stopColor="#55b8c8" />
          <stop offset="100%" stopColor="#1f8499" />
        </radialGradient>
        <linearGradient id={face} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#7ad4df" />
          <stop offset="100%" stopColor="#2f9caf" />
        </linearGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#155b69"
            floodOpacity="0.3"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        <circle cx="32" cy="32" r="27" fill={`url(#${rim})`} />
        <circle cx="32" cy="32" r="21" fill={`url(#${face})`} />
        <circle
          cx="32"
          cy="32"
          r="21"
          fill="none"
          stroke="#1b7485"
          strokeWidth="1.2"
          opacity="0.5"
        />
        <text
          x="32"
          y="40"
          textAnchor="middle"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          fontSize="22"
          fontWeight="700"
          fill="#0f5361"
        >
          $
        </text>
        <ellipse
          cx="22"
          cy="16"
          rx="9"
          ry="4.2"
          fill="#fff"
          opacity="0.55"
          transform="rotate(-28 22 16)"
        />
      </g>
    </svg>
  );
}

function CoinStack({ uid }: DecoProps) {
  const side = `${uid}-side`;
  const top = `${uid}-top`;
  const sh = `${uid}-sh`;
  const coin = (cx: number, topY: number) => (
    <g key={topY}>
      <ellipse cx={cx} cy={topY + 5} rx="20" ry="7.5" fill={`url(#${side})`} />
      <rect x={cx - 20} y={topY} width="40" height="5" fill={`url(#${side})`} />
      <ellipse cx={cx} cy={topY} rx="20" ry="7.5" fill={`url(#${top})`} />
      <ellipse
        cx={cx}
        cy={topY}
        rx="14"
        ry="4.8"
        fill="none"
        stroke="#c9992e"
        strokeWidth="1"
        opacity="0.6"
      />
    </g>
  );
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={side} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b9861f" />
          <stop offset="100%" stopColor="#8f6414" />
        </linearGradient>
        <linearGradient id={top} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="#f7dc94" />
          <stop offset="100%" stopColor="#d9a441" />
        </linearGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#7a5410"
            floodOpacity="0.3"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        {coin(32, 42)}
        {coin(30, 33)}
        {coin(33, 24)}
        <ellipse
          cx="27"
          cy="21.5"
          rx="8"
          ry="2.8"
          fill="#fff"
          opacity="0.6"
          transform="rotate(-8 27 21.5)"
        />
      </g>
    </svg>
  );
}

function ShieldBlob({ uid }: DecoProps) {
  const body = `${uid}-body`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={body} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffe98a" />
          <stop offset="55%" stopColor="#f4c81c" />
          <stop offset="100%" stopColor="#c79400" />
        </linearGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#8a6c00"
            floodOpacity="0.32"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        <path
          d="M32 6 53 14v17c0 13-8.5 22-21 27-12.5-5-21-14-21-27V14L32 6Z"
          fill={`url(#${body})`}
        />
        <path
          d="m23 31 6 6 12-13"
          fill="none"
          stroke="#5f4700"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <ellipse
        cx="21"
        cy="15"
        rx="6.5"
        ry="3"
        fill="#fff"
        opacity="0.5"
        transform="rotate(-30 21 15)"
      />
    </svg>
  );
}

function Sparkle({ uid }: DecoProps) {
  const body = `${uid}-body`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={body} cx="40%" cy="32%" r="80%">
          <stop offset="0%" stopColor="#e6f6fb" />
          <stop offset="55%" stopColor="#7fcbe3" />
          <stop offset="100%" stopColor="#38a3c8" />
        </radialGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="4"
            stdDeviation="4"
            floodColor="#1c688a"
            floodOpacity="0.3"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        <path
          d="M32 5C34.5 23 41 29.5 59 32 41 34.5 34.5 41 32 59 29.5 41 23 34.5 5 32 23 29.5 29.5 23 32 5Z"
          fill={`url(#${body})`}
        />
        <ellipse
          cx="27"
          cy="22"
          rx="4.5"
          ry="2.4"
          fill="#fff"
          opacity="0.7"
          transform="rotate(-35 27 22)"
        />
      </g>
    </svg>
  );
}

function SoftArrow({ uid }: DecoProps) {
  const body = `${uid}-body`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={body} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#a9def0" />
          <stop offset="55%" stopColor="#4fb0d3" />
          <stop offset="100%" stopColor="#1f7fa3" />
        </linearGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#175f7d"
            floodOpacity="0.32"
          />
        </filter>
      </defs>
      <g
        filter={`url(#${sh})`}
        fill="none"
        stroke={`url(#${body})`}
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M17 47 44 20" />
        <path d="M29 20h15v15" />
      </g>
      <ellipse
        cx="25"
        cy="37"
        rx="7"
        ry="2.2"
        fill="#fff"
        opacity="0.5"
        transform="rotate(-45 25 37)"
      />
    </svg>
  );
}

function LockOrb({ uid }: DecoProps) {
  const body = `${uid}-body`;
  const sh = `${uid}-sh`;
  return (
    <svg
      viewBox="0 0 64 64"
      width="100%"
      height="100%"
      overflow="visible"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={body} cx="35%" cy="28%" r="85%">
          <stop offset="0%" stopColor="#ffe6b0" />
          <stop offset="55%" stopColor="#f2b84b" />
          <stop offset="100%" stopColor="#c77d16" />
        </radialGradient>
        <filter id={sh} {...SHADOW}>
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="5"
            floodColor="#8c520d"
            floodOpacity="0.3"
          />
        </filter>
      </defs>
      <g filter={`url(#${sh})`}>
        <circle cx="32" cy="32" r="25" fill={`url(#${body})`} />
        <rect
          x="21"
          y="29"
          width="22"
          height="17"
          rx="4"
          fill="none"
          stroke="#6d4609"
          strokeWidth="3.4"
        />
        <path
          d="M26 29v-4a6 6 0 0 1 12 0v4"
          fill="none"
          stroke="#6d4609"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <circle cx="32" cy="37" r="2.2" fill="#6d4609" />
        <ellipse
          cx="23"
          cy="17"
          rx="7"
          ry="3.4"
          fill="#fff"
          opacity="0.55"
          transform="rotate(-30 23 17)"
        />
      </g>
    </svg>
  );
}

type Placement = {
  obj: ComponentType<DecoProps>;
  side: "left" | "right";
  top: string;
  left?: string;
  right?: string;
  size: number;
  rotate: number;
  depth: number;
  duration: number;
  delay: number;
};

const PLACEMENTS: Placement[] = [
  {
    obj: GoldLockCoin,
    side: "left",
    top: "12%",
    left: "6%",
    size: 96,
    rotate: -12,
    depth: 22,
    duration: 7,
    delay: 0,
  },
  {
    obj: Sparkle,
    side: "left",
    top: "34%",
    left: "14%",
    size: 44,
    rotate: 8,
    depth: 28,
    duration: 5.5,
    delay: 0.8,
  },
  {
    obj: ShieldBlob,
    side: "left",
    top: "52%",
    left: "4%",
    size: 110,
    rotate: 6,
    depth: 12,
    duration: 8,
    delay: 0.4,
  },
  {
    obj: CoinStack,
    side: "left",
    top: "76%",
    left: "12%",
    size: 76,
    rotate: -8,
    depth: 18,
    duration: 6.5,
    delay: 1.2,
  },
  {
    obj: BlueCoin,
    side: "left",
    top: "90%",
    left: "5%",
    size: 46,
    rotate: 10,
    depth: 24,
    duration: 6.2,
    delay: 0.7,
  },
  {
    obj: LockOrb,
    side: "right",
    top: "10%",
    right: "10%",
    size: 72,
    rotate: 10,
    depth: 20,
    duration: 7.5,
    delay: 0.6,
  },
  {
    obj: SoftArrow,
    side: "right",
    top: "36%",
    right: "4%",
    size: 88,
    rotate: 4,
    depth: 10,
    duration: 8.5,
    delay: 0.2,
  },
  {
    obj: BlueCoin,
    side: "right",
    top: "24%",
    right: "18%",
    size: 50,
    rotate: -8,
    depth: 16,
    duration: 7.2,
    delay: 0.9,
  },
  {
    obj: GoldLockCoin,
    side: "right",
    top: "60%",
    right: "14%",
    size: 52,
    rotate: 14,
    depth: 26,
    duration: 5,
    delay: 1,
  },
  {
    obj: Sparkle,
    side: "right",
    top: "80%",
    right: "7%",
    size: 40,
    rotate: -10,
    depth: 24,
    duration: 6,
    delay: 0.3,
  },
];

const PLACEMENTS_ALT: Placement[] = [
  {
    obj: CoinStack,
    side: "left",
    top: "6%",
    left: "17%",
    size: 60,
    rotate: 7,
    depth: 14,
    duration: 7.6,
    delay: 0.3,
  },
  {
    obj: ShieldBlob,
    side: "left",
    top: "18%",
    left: "8%",
    size: 84,
    rotate: 15,
    depth: 18,
    duration: 6.8,
    delay: 0.1,
  },
  {
    obj: GoldLockCoin,
    side: "left",
    top: "42%",
    left: "4%",
    size: 58,
    rotate: -10,
    depth: 26,
    duration: 5.8,
    delay: 0.9,
  },
  {
    obj: Sparkle,
    side: "left",
    top: "66%",
    left: "15%",
    size: 40,
    rotate: -6,
    depth: 22,
    duration: 5,
    delay: 0.5,
  },
  {
    obj: BlueCoin,
    side: "left",
    top: "88%",
    left: "9%",
    size: 52,
    rotate: 12,
    depth: 16,
    duration: 7.4,
    delay: 1.1,
  },
  {
    obj: LockOrb,
    side: "right",
    top: "14%",
    right: "8%",
    size: 88,
    rotate: -14,
    depth: 20,
    duration: 7,
    delay: 0.4,
  },
  {
    obj: SoftArrow,
    side: "right",
    top: "38%",
    right: "17%",
    size: 72,
    rotate: -6,
    depth: 12,
    duration: 8,
    delay: 0,
  },
  {
    obj: GoldLockCoin,
    side: "right",
    top: "58%",
    right: "5%",
    size: 64,
    rotate: 8,
    depth: 24,
    duration: 6.3,
    delay: 1,
  },
  {
    obj: BlueCoin,
    side: "right",
    top: "80%",
    right: "15%",
    size: 46,
    rotate: 10,
    depth: 28,
    duration: 6.6,
    delay: 0.6,
  },
  {
    obj: Sparkle,
    side: "right",
    top: "93%",
    right: "22%",
    size: 36,
    rotate: -12,
    depth: 30,
    duration: 5.4,
    delay: 0.7,
  },
];

const LERP = 0.08;

export function FloatingDeco({
  side,
  variant = "default",
  className = "",
}: {
  side: "both" | "left" | "right";
  variant?: "default" | "alt";
  className?: string;
}) {
  const placements = variant === "alt" ? PLACEMENTS_ALT : PLACEMENTS;
  const items =
    side === "both" ? placements : placements.filter((p) => p.side === side);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const depths = (
      side === "both" ? placements : placements.filter((p) => p.side === side)
    ).map((p) => p.depth);
    let raf = 0;
    let running = false;
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    const tick = () => {
      curX += (targetX - curX) * LERP;
      curY += (targetY - curY) * LERP;
      for (let i = 0; i < depths.length; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;
        el.style.transform = `translate3d(${(curX * depths[i]).toFixed(2)}px, ${(curY * depths[i]).toFixed(2)}px, 0)`;
      }
      if (Math.abs(targetX - curX) + Math.abs(targetY - curY) > 0.002) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };
    const onMove = (e: MouseEvent) => {
      targetX = (e.clientX / window.innerWidth) * 2 - 1;
      targetY = (e.clientY / window.innerHeight) * 2 - 1;
      if (!running) {
        running = true;
        raf = requestAnimationFrame(tick);
      }
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [side, placements]);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 hidden overflow-hidden select-none md:block ${className}`.trim()}
    >
      <style>{`
        @keyframes noda-deco-drift {
          from { transform: translateY(-7px); }
          to { transform: translateY(7px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .noda-deco-drift { animation: none !important; }
        }
      `}</style>
      {items.map((item, i) => {
        const Obj = item.obj;
        return (
          <div
            key={`${item.side}-${i}`}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            className="absolute will-change-transform"
            style={{
              top: item.top,
              left: item.left,
              right: item.right,
              width: item.size,
              height: item.size,
            }}
          >
            <div
              className="noda-deco-drift h-full w-full"
              style={{
                animation: `noda-deco-drift ${item.duration}s ease-in-out ${item.delay}s infinite alternate`,
              }}
            >
              <div
                className="h-full w-full"
                style={{ transform: `rotate(${item.rotate}deg)` }}
              >
                <div className="pointer-events-none h-full w-full">
                  <Obj uid={`noda-${item.side}-${i}`} />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
