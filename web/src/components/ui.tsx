import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { TONE_HEX, TONE_PILL, scoreTone } from "../lib/format";

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const SPRING = { type: "spring", stiffness: 280, damping: 22 } as const;

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="qg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="0.55" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#06b6d4" />
        </linearGradient>
      </defs>
      <path d="M16 2.5l11.5 4.2v8.4c0 7.3-4.9 12.9-11.5 14.4C9.4 28 4.5 22.4 4.5 15.1V6.7z" fill="url(#qg)" />
      <path d="M10.8 15.9l3.6 3.6 7-7.2" stroke="white" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Pill({ tone, children }: { tone: keyof typeof TONE_PILL; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_PILL[tone]}`}>
      {children}
    </span>
  );
}

/** Circular 0–100 gauge, animated with a spring. */
export function ScoreRing({ score, size = 132, label }: { score: number; size?: number; label?: string }) {
  const r = size / 2 - 10;
  const circ = 2 * Math.PI * r;
  const tone = scoreTone(score);
  const reduce = useReducedMotion();
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgb(255 255 255 / 0.08)" strokeWidth="9" fill="none" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={TONE_HEX[tone]}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circ}
          animate={{ strokeDashoffset: circ * (1 - score / 100) }}
          initial={false}
          transition={reduce ? { duration: 0 } : SPRING}
          style={{ filter: `drop-shadow(0 0 10px ${TONE_HEX[tone]}66)` }}
        />
      </svg>
      <div className="absolute text-center">
        <div className="font-mono text-4xl font-bold" style={{ color: TONE_HEX[tone] }}>
          {score}
        </div>
        <div className="font-mono text-[11px] tracking-widest text-muted uppercase">{label ?? "из 100"}</div>
      </div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.02] px-3 py-2 transition-colors hover:border-line-strong">
      <span className="text-sm">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className="relative h-6 w-11 shrink-0 rounded-full bg-white/10 transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent-3 after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5"
      />
    </label>
  );
}
