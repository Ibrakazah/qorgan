import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/**
 * Glyph-mound voice input: a dark card where speech rises as a pile of shimmering monospace characters and the
 * heard words fly out of it into place. Two modes:
 * - scripted (default): plays `phrase` on a loop — a showcase;
 * - live: pass `live` with the real recognition phase, the transcript and a ref to the voice level (0–1); the
 *   mound follows the voice and every new word flies in as it is recognised. `onPress` handles the button.
 */
export type GlyphMoundVariant = "glyph" | "dots";
export type LivePhase = "idle" | "listening" | "speaking" | "thinking" | "done";

export interface LiveInput {
  phase: LivePhase;
  /** What has been heard so far (interim results included). */
  text: string;
  /** Voice loudness 0–1, read every frame. */
  levelRef?: { current: number };
}

export interface GlyphMoundVoiceInputProps {
  variant?: GlyphMoundVariant;
  /** Scripted mode: the words the input "hears". Split on ordinary spaces only. */
  phrase?: string;
  placeholder?: string;
  listeningLabel?: string;
  thinkingLabel?: string;
  /** Scripted mode: loop the whole take without interaction. */
  autoPlay?: boolean;
  /** Height of the stage the card is centred in. */
  height?: string | number;
  /** Card size. */
  cardHeight?: number;
  maxWidth?: number;
  /** Diameter of the round microphone button. */
  buttonSize?: number;
  /** Accessible names of the button: start, stop, busy. */
  labels?: { start: string; stop: string; busy: string };
  className?: string;
  live?: LiveInput;
  onPress?: () => void;
  disabled?: boolean;
  onTranscript?: (text: string) => void;
}

type Phase = "idle" | "listening" | "speaking" | "thinking" | "done" | "clearing";

// #region timeline (scripted mode). Seconds on the component's own clock (it pauses off-screen).
export const T = {
  firstWord: 1.4,
  perWord: 0.3,
  flight: 0.62,
  resolve: 0.5,
  thinkAfter: 0.3,
  think: 2.3,
  hold: 3.1,
  clearStagger: 0.02,
  clearDur: 0.4,
  emptyGap: 0.45,
  restBeforeTap: 1.0,
};

export interface Timeline {
  preClear: boolean;
  tap: number;
  spawns: number[];
  fall: number;
  think: number;
  done: number;
  clear: number;
  placeholder: number;
  next: number;
}

export function clearSpan(words: number) {
  return (words - 1) * T.clearStagger + T.clearDur;
}

export function makeTimeline(words: number, tap: number, preClear: boolean, loop: boolean): Timeline {
  const spawns = Array.from({ length: words }, (_, i) => tap + T.firstWord + i * T.perWord);
  const last = spawns[spawns.length - 1] ?? tap + T.firstWord;
  const think = last + T.thinkAfter;
  const done = think + T.think;
  const clear = loop ? done + T.hold : Infinity;
  const placeholder = clear + clearSpan(words) + T.emptyGap;
  return { preClear, tap, spawns, fall: think - 0.9, think, done, clear, placeholder, next: placeholder + T.restBeforeTap };
}

export function phaseAt(tl: Timeline, t: number): Phase {
  if (t < tl.tap) return tl.preClear ? "clearing" : "idle";
  if (t < tl.think) return "listening";
  if (t < tl.done) return "thinking";
  if (t < tl.clear) return "done";
  if (t < tl.placeholder) return "clearing";
  return "idle";
}

/** Squeeze the words still to come into a quick burst (the user pressed stop). */
export function stopEarly(tl: Timeline, t: number, loop: boolean): Timeline {
  if (t < tl.tap || t >= tl.think) return tl;
  const spawns = tl.spawns.map((s, i) => {
    if (s <= t) return s;
    const k = tl.spawns.slice(0, i).filter((x) => x > t).length;
    return t + 0.05 + k * 0.07;
  });
  const last = spawns[spawns.length - 1];
  const think = Math.max(t + 0.05, last + 0.15);
  const done = think + T.think;
  const clear = loop ? done + T.hold : Infinity;
  const placeholder = clear + clearSpan(spawns.length) + T.emptyGap;
  return { ...tl, spawns, fall: Math.min(tl.fall, t), think, done, clear, placeholder, next: placeholder + T.restBeforeTap };
}
// #endregion

const hn = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};

const TIER_FAINT = ".,:;~-=+'";
const TIER_LOW = "()/|1?ijltfrxvnuczj";
const TIER_MID = "JUYXCLQ0Zmwqpdbkhao";
const TIER_HIGH = "*#%&8$BMW@";

function pickChar(v: number) {
  const tier = v < 0.12 ? TIER_FAINT : v < 0.38 ? TIER_LOW : v < 0.62 ? TIER_MID : TIER_HIGH;
  return tier[(Math.random() * tier.length) | 0];
}

interface Particle {
  born: number;
  dur: number;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  size: number;
}

export default function GlyphMoundVoiceInput({
  variant = "glyph",
  phrase = "Мне позвонили из банка и сказали срочно перевести деньги на безопасный счёт.",
  placeholder = "Нажмите на микрофон и говорите",
  listeningLabel = "Слушаю…",
  thinkingLabel = "думает",
  autoPlay = true,
  height = "100svh",
  cardHeight = 136,
  maxWidth = 440,
  buttonSize = 41,
  labels = { start: "Начать диктовку", stop: "Остановить диктовку", busy: "Распознаю" },
  className = "",
  live,
  onPress: onPressProp,
  disabled = false,
  onTranscript,
}: GlyphMoundVoiceInputProps) {
  const text = live ? live.text : phrase;
  const words = useMemo(() => text.trim().split(/[ \t\r\n]+/).filter(Boolean), [text]);

  const cardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const idlePhRef = useRef<HTMLSpanElement>(null);
  const listenPhRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);

  const eng = useRef({
    clock: 0,
    tl: null as Timeline | null,
    t0: 0,
    spawned: 0,
    particles: [] as Particle[],
    chars: [] as string[],
    phase: "idle" as Phase,
    seconds: -1,
    reported: false,
    reduced: false,
    // live mode
    env: 0,
    born: [] as number[],
    listenStart: 0,
    tap: -1,
  });

  const propsRef = useRef({ autoPlay, onTranscript, words, variant, live });
  propsRef.current = { autoPlay, onTranscript, words, variant, live };

  const begin = useCallback((preClear: boolean, tap: number) => {
    const e = eng.current;
    e.t0 = e.clock;
    e.tl = makeTimeline(propsRef.current.words.length, tap, preClear, propsRef.current.autoPlay);
    e.spawned = 0;
    e.particles = [];
    e.reported = false;
  }, []);

  useEffect(() => {
    if (live) return;
    if (autoPlay) begin(false, 0.55);
    else eng.current.tl = null;
  }, [autoPlay, words, begin, live]);

  const onPress = () => {
    const e = eng.current;
    e.tap = e.clock;
    if (onPressProp) return onPressProp();
    const t = e.clock - e.t0;
    const p = e.tl ? phaseAt(e.tl, t) : "idle";
    if (p === "listening" && e.tl) {
      e.tl = stopEarly(e.tl, t, propsRef.current.autoPlay);
      return;
    }
    if (p === "thinking") return;
    const hasText = p === "done" || p === "clearing";
    begin(hasText, hasText ? clearSpan(propsRef.current.words.length) + 0.25 : 0.12);
  };

  useEffect(() => {
    const card = cardRef.current;
    const canvas = canvasRef.current;
    if (!card || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const e = eng.current;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    e.reduced = mq.matches;
    const onMq = () => (e.reduced = mq.matches);
    mq.addEventListener?.("change", onMq);

    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      const r = card.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(card);

    // The card is always black, so the grains are always white and glow additively.
    const col = "244,244,244";

    let visible = true;
    const io = new IntersectionObserver(([en]) => (visible = en.isIntersecting));
    io.observe(card);

    let raf = 0;
    let last = performance.now();

    const moundCentre = (t: number) => w * (0.42 + 0.035 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1));

    const shape = (x: number, t: number, still: boolean) => {
      const c = still ? w * 0.42 : moundCentre(t);
      const dx = Math.abs(x - c) / (w * 0.33);
      const tri = dx < 1 ? (1 - dx) ** 1.15 : 0;
      const gau = Math.exp(-(((x - c) / (w * 0.15)) ** 2));
      const so = still ? w * 0.08 : w * 0.1 * Math.sin(t * 1.3 + 1);
      const sec = 0.3 * Math.exp(-(((x - c - so) / (w * 0.06)) ** 2));
      const so2 = still ? -w * 0.12 : -w * 0.14 * Math.sin(t * 0.7 + 2);
      const third = still ? 0 : 0.22 * Math.max(0, Math.sin(t * 1.9)) * Math.exp(-(((x - c - so2) / (w * 0.05)) ** 2));
      const loud = still
        ? 1
        : 0.7 + 0.22 * (0.5 + 0.5 * Math.sin(t * 8.3)) * (0.5 + 0.5 * Math.sin(t * 2.9 + 1)) + 0.08 * Math.sin(t * 11.3 + x * 0.035);
      return ((0.6 * tri + 0.4 * gau + sec + third) / 1.05) * loud;
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || document.hidden) return;
      e.clock += dt;

      const { autoPlay: loop, words: ws, variant: v, onTranscript: report, live: lv } = propsRef.current;
      const reduced = e.reduced;
      const still = reduced;
      let t: number;
      let ph: Phase;
      let env = 0;
      let tl = e.tl;
      let spawnAt: (i: number) => number;
      let idleOp: number;
      let listenOp: number;

      if (lv) {
        // ---- live: driven by real recognition ----
        t = e.clock;
        ph = lv.phase;
        // Safari gives no microphone meter: a speech-like pulse stands in so the mound still breathes.
        const level = Math.max(clamp01(lv.levelRef?.current ?? 0), 0.45 + 0.25 * Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1));
        // At rest a low shimmer stays on, so the effect is visible before the first tap.
        const target = ph === "listening" || ph === "speaking" ? 0.35 + 0.65 * level : ph === "thinking" ? 0.4 : 0.5;
        e.env += (target - e.env) * (target > e.env ? 0.2 : 0.07);
        env = e.env;
        if (ws.length < e.born.length) {
          e.born = [];
          e.spawned = 0;
          e.particles = [];
        }
        while (e.born.length < ws.length) e.born.push(t + 0.02 * (e.born.length - e.spawned));
        if (ph === "listening" && e.phase !== "listening") e.listenStart = t;
        spawnAt = (i) => e.born[i];
        const empty = ws.length === 0;
        idleOp = empty && ph !== "listening" && ph !== "thinking" ? 1 : 0;
        listenOp = empty && ph === "listening" ? 1 : 0;
      } else {
        // ---- scripted timeline ----
        t = e.clock - e.t0;
        if (tl && loop && t >= tl.next) {
          begin(false, 0);
          tl = e.tl;
          t = 0;
        }
        ph = tl ? phaseAt(tl, t) : "idle";
        if (tl) {
          if (t >= tl.tap && t < tl.done) env = smooth((t - tl.tap - 0.05) / 1.0) * (1 - 0.76 * smooth((t - tl.fall) / 1.1));
          else if (t >= tl.done) env = 0.24 * (1 - smooth((t - tl.done) / 0.6));
        }
        const tlc = tl;
        spawnAt = (i) => (tlc ? tlc.spawns[i] : Infinity);
        idleOp = !tl
          ? 1
          : t < tl.tap
            ? tl.preClear
              ? 0
              : 1 - smooth((t - (tl.tap - 0.12)) / 0.12)
            : smooth((t - tl.placeholder) / 0.4);
        const firstSpawn = tl ? (tl.spawns[0] ?? tl.think) : 0;
        listenOp =
          tl && t >= tl.tap && t < tl.think + 0.3 ? smooth((t - tl.tap - 0.12) / 0.15) * (1 - smooth((t - firstSpawn - 0.05) / 0.3)) : 0;
      }

      if (ph !== e.phase) {
        e.phase = ph;
        setPhase(ph);
        if (ph === "done" && !e.reported) {
          e.reported = true;
          report?.(ws.join(" "));
        }
        if (ph !== "done") e.reported = false;
      }
      const secs =
        ph === "listening" ? Math.floor(Math.max(0, lv ? t - e.listenStart : tl ? t - tl.tap : 0)) : 0;
      if (secs !== e.seconds) {
        e.seconds = secs;
        setSeconds(secs);
      }

      // ---- DOM: placeholders, words, button press ----
      if (idlePhRef.current) idlePhRef.current.style.opacity = String(idleOp);
      if (listenPhRef.current) listenPhRef.current.style.opacity = String(listenOp);

      for (let i = 0; i < ws.length; i++) {
        const el = wordRefs.current[i];
        if (!el) continue;
        let op = 0;
        let blur = 0;
        let lift = 0;
        if (lv) {
          const land = e.born[i] + (reduced ? 0 : T.flight * 0.7);
          const p = clamp01((t - land + 0.1) / T.resolve);
          op = reduced ? 1 : p <= 0 ? 0 : 0.3 + 0.7 * smooth(p);
          blur = reduced ? 0 : 7 * (1 - smooth(p));
        } else if (tl) {
          if (t < tl.tap) {
            if (tl.preClear) {
              const c = clamp01((t - i * T.clearStagger) / T.clearDur);
              op = 1 - c;
              blur = 6 * c;
            }
          } else if (t >= tl.clear) {
            const c = clamp01((t - tl.clear - i * T.clearStagger) / T.clearDur);
            op = 1 - smooth(c);
            blur = 6 * c;
            lift = -3 * smooth(c);
          } else {
            const land = tl.spawns[i] + (reduced ? 0 : T.flight);
            const p = clamp01((t - land + 0.1) / T.resolve);
            op = reduced ? smooth(p * 2) : p <= 0 ? 0 : 0.3 + 0.7 * smooth(p);
            blur = reduced ? 0 : 7 * (1 - smooth(p));
          }
        }
        el.style.opacity = op.toFixed(3);
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
        el.style.transform = lift < -0.05 ? `translateY(${lift.toFixed(2)}px)` : "";
      }

      if (buttonRef.current && !reduced) {
        const tapAt = lv ? e.tap : tl ? tl.tap + e.t0 : -1;
        const k = tapAt >= 0 ? Math.exp(-(((e.clock - tapAt) / 0.07) ** 2)) : 0;
        buttonRef.current.style.transform = k > 0.01 ? `scale(${(1 - 0.08 * k).toFixed(3)})` : "";
      }

      // ---- Canvas ----
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if ((!tl && !lv) || w === 0) return;

      const base = h - 6;
      const peak = h * 0.46;

      if (env > 0.005) {
        if (v === "glyph") {
          const cw = 5.0;
          const rh = 7.6;
          const cols = Math.floor((w - 8) / cw);
          const x0 = (w - cols * cw) / 2;
          const rows = Math.ceil(peak / rh) + 4;
          if (e.chars.length !== cols * rows) e.chars = new Array(cols * rows).fill("");
          ctx.font = `500 7.8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const c = still ? w * 0.42 : moundCentre(t);
          for (let ci = 0; ci < cols; ci++) {
            const x = x0 + (ci + 0.5) * cw;
            const hp = env * peak * shape(x, t, still);
            const floor = env * Math.exp(-(((x - c) / (w * 0.33)) ** 8));
            for (let r = 0; r < rows; r++) {
              const yc = r * rh + rh / 2;
              const d = hp - yc;
              let lvl = d > 0 ? clamp01(d / (30 * Math.max(0.45, env)) + 0.3) : -1;
              if (r === 0 && floor > 0.2) lvl = Math.max(lvl, 0.18 + 0.3 * floor);
              let alpha: number;
              if (lvl < 0) {
                if (d < -14 || still || Math.abs(x - c) > w * 0.34) continue;
                const idx = ci * rows + r;
                const seed = Math.sin(idx * 12.9898 + Math.floor(t * 9) * 78.233) * 43758.5453;
                if (seed - Math.floor(seed) > 0.1 * env) continue;
                lvl = 0.05;
                alpha = 0.32 * env;
              } else {
                const n = still ? 0.7 : hn(ci, r, Math.floor(t * 12));
                if (r > 0 && n < 0.1 * (1 - lvl)) continue;
                lvl = clamp01(lvl * (0.75 + 0.4 * n));
                alpha = (0.22 + 0.78 * lvl) * Math.min(1, env * 3);
              }
              const idx = ci * rows + r;
              if (!e.chars[idx] || (!still && Math.random() < 0.32)) e.chars[idx] = pickChar(lvl);
              ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`;
              ctx.fillText(e.chars[idx], x, base - yc + 2);
            }
          }
        } else {
          const pitch = 4.8;
          const cols = Math.floor((w - 8) / pitch);
          const x0 = (w - cols * pitch) / 2;
          const rows = Math.ceil(peak / pitch) + 4;
          const c = still ? w * 0.42 : moundCentre(t);
          for (let ci = 0; ci < cols; ci++) {
            const x = x0 + (ci + 0.5) * pitch;
            const hp = env * peak * shape(x, t, still);
            const floor = env * Math.exp(-(((x - c) / (w * 0.33)) ** 8));
            for (let r = 0; r < rows; r++) {
              const yc = r * pitch + pitch / 2;
              const d = hp - yc;
              let lvl = d > 0 ? clamp01(d / (30 * Math.max(0.45, env)) + 0.12) : -1;
              if (r === 0 && floor > 0.2) lvl = Math.max(lvl, 0.1 + 0.35 * floor * (0.6 + 0.4 * Math.sin(ci * 1.7 + t * 6)));
              let rad: number;
              let alpha: number;
              if (lvl < 0) {
                if (d < -10 || still || Math.abs(x - c) > w * 0.34) continue;
                const seed = Math.sin((ci * rows + r) * 12.9898 + Math.floor(t * 9) * 78.233) * 43758.5453;
                if (seed - Math.floor(seed) > 0.12 * env) continue;
                rad = 0.5;
                alpha = 0.35 * env;
              } else {
                const n = still ? 0.7 : hn(ci, r, Math.floor(t * 12));
                if (r > 0 && n < 0.34 * (1 - lvl)) continue;
                const q = clamp01(lvl * (0.3 + 0.95 * n));
                rad = 0.45 + 1.75 * q ** 1.25;
                alpha = (0.3 + 0.7 * q) * Math.min(1, env * 3);
              }
              ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(x, base - yc + 2, rad, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // ---- Particles: peel off the mound and stream to the word ----
      if (!reduced) {
        while (e.spawned < ws.length && t >= spawnAt(e.spawned)) {
          const i = e.spawned++;
          const el = wordRefs.current[i];
          if (!el) continue;
          const cr = card.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          const tx = r.left - cr.left;
          const ty = r.top - cr.top + r.height / 2;
          const n = Math.min(30, 14 + Math.round(ws[i].length * 2));
          const c = moundCentre(t);
          for (let k = 0; k < n; k++) {
            const sx = c + (Math.random() - 0.5) * w * 0.13;
            const sy = base - env * peak * shape(sx, t, false) + 4;
            const x1 = tx + Math.random() * r.width;
            const y1 = ty + (Math.random() - 0.5) * r.height * 0.7;
            e.particles.push({
              born: spawnAt(i) + Math.random() * 0.3,
              dur: 0.42 + Math.random() * 0.22,
              x0: sx,
              y0: sy,
              cx: (sx + x1) / 2 + (Math.random() - 0.3) * 50,
              cy: Math.min(sy, y1) - 6 - Math.random() * 26,
              x1,
              y1,
              size: v === "glyph" ? 1.5 + Math.random() * 1.1 : 0.9 + Math.random() * 0.8,
            });
          }
        }

        const at = (p: Particle, u: number) => {
          const q = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
          const a = 1 - q;
          return [a * a * p.x0 + 2 * a * q * p.cx + q * q * p.x1, a * a * p.y0 + 2 * a * q * p.cy + q * q * p.y1];
        };
        const keep: Particle[] = [];
        for (const p of e.particles) {
          const age = t - p.born;
          if (age < 0) {
            keep.push(p);
            continue;
          }
          const u = age / p.dur;
          if (u > 1.45) continue;
          keep.push(p);
          const fade = u <= 1 ? 1 : 1 - (u - 1) / 0.45;
          const [x, y] = at(p, Math.min(1, u));
          const jx = u > 1 ? (Math.random() - 0.5) * 1.6 : 0;
          const jy = u > 1 ? (Math.random() - 0.5) * 1.6 : 0;
          if (u > 0.04 && u < 1) {
            const [bx, by] = at(p, Math.max(0, u - 0.07));
            const g = ctx.createLinearGradient(bx, by, x, y);
            g.addColorStop(0, `rgba(${col},0)`);
            g.addColorStop(1, `rgba(${col},${(0.4 * fade).toFixed(3)})`);
            ctx.strokeStyle = g;
            ctx.lineWidth = p.size * 0.7;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          ctx.fillStyle = `rgba(${col},${(0.95 * fade).toFixed(3)})`;
          if (v === "glyph") ctx.fillRect(x + jx - p.size / 2, y + jy - p.size / 2, p.size, p.size);
          else {
            ctx.beginPath();
            ctx.arc(x + jx, y + jy, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        e.particles = keep;
      }

      // ---- Glow: one blurred copy of the frame on top ----
      if ("filter" in ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.7;
        ctx.filter = `blur(${(3 * dpr).toFixed(1)}px)`;
        ctx.drawImage(canvas, 0, 0);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mq.removeEventListener?.("change", onMq);
    };
  }, [begin]);

  const liveNow = phase === "listening" || phase === "thinking";
  const statusRef = useRef("0:00");
  if (phase === "thinking") statusRef.current = thinkingLabel;
  else if (phase === "listening") statusRef.current = `0:${String(Math.min(59, seconds)).padStart(2, "0")}`;
  const status = statusRef.current;
  const label = phase === "listening" ? labels.stop : phase === "thinking" ? labels.busy : labels.start;
  const icon = (on: boolean) =>
    `absolute inset-0 grid place-items-center transition-[opacity,transform] motion-reduce:transition-none ${
      on ? "opacity-100 scale-100 duration-200 delay-[120ms]" : "opacity-0 scale-75 duration-[140ms] delay-0"
    }`;
  const iconSize = Math.round(buttonSize * 0.4);
  const textRight = buttonSize + 40;

  return (
    <div
      className={`relative flex w-full items-center justify-center ${className}`}
      style={{ width: "100%", height, colorScheme: "dark" } as CSSProperties}
    >
      <div
        ref={cardRef}
        className="relative w-full overflow-hidden"
        style={{
          maxWidth,
          height: cardHeight,
          color: "#f4f4f4",
          borderRadius: 22,
          background: "#161616",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.06), 0 0 0 1px rgba(255,255,255,.06), 0 24px 48px -16px rgba(0,0,0,.6)",
        }}
      >
        <div
          className="absolute flex select-none flex-col justify-end"
          style={{ left: 18, top: 15, right: textRight, fontSize: 15, lineHeight: "20px", minHeight: 40, maxHeight: cardHeight * 0.55, overflow: "hidden" }}
          aria-live="polite"
        >
          <span ref={idlePhRef} aria-hidden={phase !== "idle"} className="pointer-events-none absolute left-0 top-0" style={{ opacity: 1, color: "#9a9a9a" }}>
            {placeholder}
          </span>
          <span ref={listenPhRef} aria-hidden className="pointer-events-none absolute left-0 top-0" style={{ opacity: 0, color: "#9a9a9a" }}>
            {listeningLabel}
          </span>
          <p className="relative m-0" style={{ color: "rgba(244,244,244,.94)" }}>
            {words.map((wd, i) => (
              <Fragment key={i}>
                <span
                  ref={(el) => {
                    wordRefs.current[i] = el;
                  }}
                  className="inline-block"
                  style={{ opacity: 0 }}
                >
                  {wd}
                </span>
                {i < words.length - 1 ? " " : null}
              </Fragment>
            ))}
          </p>
        </div>

        <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute left-0 top-0" />

        <div
          className={`absolute flex items-center gap-[5px] transition-opacity duration-300 motion-reduce:transition-none ${liveNow ? "opacity-100" : "opacity-0"}`}
          style={{ right: 19, top: 15, height: 20, fontSize: 12, color: "#9a9a9a", fontVariantNumeric: "tabular-nums" }}
          aria-hidden={!liveNow}
        >
          <span
            className={`block rounded-full ${phase === "thinking" ? "gmv-pulse" : ""}`}
            style={{ background: phase === "listening" ? "#ff6f91" : "#f4f4f4", width: 6, height: 6 }}
          />
          <span>{status}</span>
        </div>

        <button
          ref={buttonRef}
          type="button"
          onClick={onPress}
          disabled={disabled}
          aria-label={label}
          className="absolute grid place-items-center rounded-full outline-none transition-[background-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-white/50 disabled:opacity-40 motion-reduce:transition-none"
          style={{
            right: 16,
            bottom: 16,
            width: buttonSize,
            height: buttonSize,
            background: phase === "listening" ? "linear-gradient(200deg,#ffd0da 10%,#ff6f91 100%)" : "linear-gradient(200deg,#fff 15%,#9a9a9a 100%)",
            color: "#101010",
            boxShadow: phase === "listening" ? "0 0 0 6px rgba(255,111,145,.16), 0 10px 30px rgba(255,111,145,.3)" : "0 10px 30px rgba(0,0,0,.45)",
          }}
        >
          <span className={icon(!liveNow)}>
            <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <path d="M12 18v3.5" />
            </svg>
          </span>
          <span className={icon(phase === "listening")}>
            <span className="block" style={{ background: "currentColor", width: iconSize * 0.7, height: iconSize * 0.7, borderRadius: 4 }} />
          </span>
          <span className={icon(phase === "thinking")}>
            <span className="flex gap-[4px]">
              {[0, 1, 2].map((d) => (
                <span key={d} className="block rounded-full" style={{ background: "currentColor", width: 5, height: 5 }} />
              ))}
            </span>
          </span>
        </button>

        <style>{`
          @keyframes gmv-pulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.3 } }
          .gmv-pulse { animation: gmv-pulse 1.1s ease-in-out infinite; }
          @media (prefers-reduced-motion: reduce) { .gmv-pulse { animation: none; } }
        `}</style>
      </div>
    </div>
  );
}
