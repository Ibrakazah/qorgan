/*
 * «Радар дропов»: a blacklist learns about a drop account after a complaint, Qorgan sees how the account behaves.
 * A live money graph of the recipient chosen by the viewer: one node per unique sender of the last 24 h, the share
 * that already left the account, and the verdict of the same rule the server scores with. All data is synthetic
 * (BankSim) and comes from /api/demo/state; accounts in other banks have no behaviour statistics and say so.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DemoState, Recipient } from "../../lib/api";
import { money } from "../../lib/format";

// ---- the recipient rule, mirrored from app/qorgan/risk.py (assess): change both together --------------------------

const MULE_POINTS = 30;
const POINTS = { blacklisted: 40, graylisted: 25, young: 10, fanIn: 15, cashOut: 10 } as const;
const YOUNG_BELOW_DAYS = 30;
const FAN_IN_FROM = 10;
const CASH_OUT_FROM = 0.8;
const CASH_OUT_MIN_SENDERS = 3;
/** The most one recipient can score (a blacklisted account is not counted as graylisted too). */
const MAX_POINTS = POINTS.blacklisted + POINTS.young + POINTS.fanIn + POINTS.cashOut;

type Tone = "ok" | "warn" | "danger";

interface Marker {
  label: string;
  value: string;
  points: number;
  known: boolean;
}

interface Judgement {
  known: boolean;
  listed: boolean;
  young: boolean;
  fanIn: boolean;
  fastCashOut: boolean;
  markers: Marker[];
  points: number;
  mule: boolean;
  tone: Tone;
  title: string;
  lead: string;
  action: string;
  lists: string;
  behaviour: string;
}

const num = (n: number) => n.toLocaleString("ru-RU");

function judge(r: Recipient): Judgement {
  const { account_age_days: age, unique_senders_24h: senders, cash_out_ratio_24h: cash } = r;
  const known = senders !== null;
  const black = r.in_antifraud_db;
  const gray = r.in_afc_graylist && !black;
  const young = age !== null && age < YOUNG_BELOW_DAYS;
  const fanIn = senders !== null && senders >= FAN_IN_FROM;
  const fastCashOut = cash !== null && senders !== null && cash >= CASH_OUT_FROM && senders >= CASH_OUT_MIN_SENDERS;

  const markers: Marker[] = [
    {
      label: black ? "База мошеннических счетов АФЦ" : "«Серый» список АФЦ",
      value: black || gray ? "числится" : "нет",
      points: black ? POINTS.blacklisted : gray ? POINTS.graylisted : 0,
      known: true,
    },
    {
      label: `Счёт моложе ${YOUNG_BELOW_DAYS} дней`,
      value: age === null ? "не видно" : `${num(age)} дн.`,
      points: young ? POINTS.young : 0,
      known: age !== null,
    },
    {
      label: `От ${FAN_IN_FROM} отправителей за сутки`,
      value: senders === null ? "не видно" : num(senders),
      points: fanIn ? POINTS.fanIn : 0,
      known: senders !== null,
    },
    {
      label: `Вывод от ${CASH_OUT_FROM * 100}% (при ${CASH_OUT_MIN_SENDERS}+ отправителях)`,
      value: cash === null ? "не видно" : `${Math.round(cash * 100)}%`,
      points: fastCashOut ? POINTS.cashOut : 0,
      known: cash !== null,
    },
  ];

  const points = markers.reduce((sum, m) => sum + m.points, 0);
  const listed = black || gray;
  const mule = points >= MULE_POINTS || listed;
  const base = {
    known,
    listed,
    young,
    fanIn,
    fastCashOut,
    markers,
    points,
    mule,
    lists: black ? "в базе дропов" : gray ? "в сером списке" : "молчат",
    behaviour: !known ? "не видно" : points - (black ? POINTS.blacklisted : gray ? POINTS.graylisted : 0) >= MULE_POINTS ? "как у дропа" : "спокойное",
  };
  const held = "Перевод на такой счёт ждёт специалиста при любом ответе клиента: его могли научить, что сказать.";

  if (mule)
    return {
      ...base,
      tone: "danger",
      title: listed ? (black ? "Подтверждённый дроп" : "Подозрение на дроп") : "Похож на дроп",
      lead: !listed
        ? "Ни в одном списке АФЦ этого счёта нет. Его выдаёт поведение."
        : known
          ? "Счёт уже в списке Антифрод-центра."
          : "Счёт в другом банке: поведения не видно, но он уже в списке Антифрод-центра.",
      action: held,
    };
  if (!known)
    return {
      ...base,
      tone: "warn",
      title: "Поведения не видно",
      lead: "Другой банк: возраст счёта, отправителей и вывод денег Qorgan не знает. В списках АФЦ счёта нет.",
      action: "Здесь ловит проверка клиента: сумма, звонок и его ответ на вопрос «зачем вы переводите и кто попросил?».",
    };
  return {
    ...base,
    tone: points > 0 ? "warn" : "ok",
    title: points > 0 ? "Есть отдельные признаки" : "Обычный счёт",
    lead: points > 0 ? "Признаки есть, но до порога дропа не хватает." : "Признаков дропа нет.",
    action: "Сам получатель не повод для задержки. Сумму, звонок и поведение клиента Qorgan проверяет отдельно.",
  };
}

// ---- geometry: fractions of the stage, shared by the canvas and the HTML labels ------------------------------------

/** Stage width (px) under which money flows top to bottom instead of left to right. */
const TALL_BELOW = 560;

type Pt = readonly [number, number];

const WIDE = { acc: [0.62, 0.5] as Pt, cash: [0.89, 0.5] as Pt, you: [0.09, 0.855] as Pt, bend: [0.4, 0.86] as Pt, rx: 0.55, ry: 0.41, span: [-0.8, 1.3] as Pt };
const TALL = { acc: [0.5, 0.6] as Pt, cash: [0.5, 0.89] as Pt, you: [0.1, 0.76] as Pt, bend: [0.18, 0.58] as Pt, rx: 0.44, ry: 0.5, span: [-1.36, 1.36] as Pt };

/** Where on the client's line Qorgan stops the money. */
const GATE = 0.55;

const bez = (a: Pt, c: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
};

/** Deterministic noise: the same account always draws the same picture. */
const noise = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Sender {
  /** Angle on the radar (0 = straight upstream) and ring radius, 0..1. */
  a: number;
  s: number;
  appear: number;
  next: number;
  period: number;
}

function layoutSenders(n: number, [from, to]: Pt): Sender[] {
  const rings = n <= 8 ? [0.82] : [0.56, 0.78, 1];
  const weight = rings.reduce((x, y) => x + y, 0);
  const spots: { a: number; s: number }[] = [];
  rings.forEach((s, k) => {
    const count = k === rings.length - 1 ? n - spots.length : Math.round((n * s) / weight);
    for (let j = 0; j < count; j++) {
      const i = spots.length;
      if (n <= 8) {
        const spread = Math.min(-from, to, 0.4 * (n - 1));
        spots.push({ a: n === 1 ? 0 : -spread + (2 * spread * j) / (n - 1), s });
      } else {
        const slot = (to - from) / count;
        spots.push({ a: from + slot * (j + 0.5) + (noise(i, 1) - 0.5) * slot * 0.5, s: s + (noise(i, 2) - 0.5) * 0.09 });
      }
    }
  });
  // senders arrive in a shuffled order, all of them within about a second and a half
  const order = spots.map((_, i) => i).sort((a, b) => noise(a, 3) - noise(b, 3));
  const rank = new Map(order.map((i, k) => [i, k]));
  return spots.map((p, i) => {
    const appear = 0.15 + ((rank.get(i) ?? 0) / Math.max(1, n)) * 1.5;
    const period = 2.6 + noise(i, 4) * 1.8;
    return { ...p, appear, period, next: appear + noise(i, 5) * (n <= 8 ? 0.4 : period) };
  });
}

// ---- icons ---------------------------------------------------------------------------------------------------------

const ICON = {
  card: "M3 7.5A2.5 2.5 0 0 1 5.500 5h13A2.5 2.5 0 0 1 21 7.500v9a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 16.500zM3 10h18M7 15h3",
  cash: "M3 7h18v10H3zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM6.500 10v.01M17.500 14v.01",
  shield: "M12 3l7 3v5.500c0 4.500-3 7.700-7 9.500-4-1.800-7-5-7-9.500V6zM9.500 9.500v5M14.500 9.500v5",
  alert: "M12 8v5M12 16.500v.01M10.300 4.200 2.800 17.500A2 2 0 0 0 4.500 20.500h15a2 2 0 0 0 1.700-3L13.700 4.200a2 2 0 0 0-3.400 0z",
  check: "M5 12.500l4.500 4.500L19 7.500",
  unknown: "M9.200 9a3 3 0 1 1 4.300 2.700c-.9.5-1.5 1.200-1.5 2.300v.500M12 18v.01",
} as const;

function Icon({ name, size = 20 }: { name: keyof typeof ICON; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={ICON[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const HEX: Record<Tone, string> = { ok: "#7ad9a4", warn: "#ffc463", danger: "#ff6f91" };
const ACCENT = "#a9dcff";

const at = ([x, y]: Pt, extra?: CSSProperties): CSSProperties => ({ left: `${x * 100}%`, top: `${y * 100}%`, ...extra });

const plural = (n: number, one: string, few: string, many: string) =>
  n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;

function useReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [reduced, setReduced] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const change = () => setReduced(m.matches);
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, []);
  return reduced;
}

// ---- the live graph ------------------------------------------------------------------------------------------------

interface StageProps {
  recipient: Recipient;
  judgement: Judgement;
  /** The transfer from the demo scenario that is about to go to this account. */
  pending: { who: string; amount: number } | null;
}

function Stage({ recipient, judgement, pending }: StageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tall, setTall] = useState(false);
  const [arrived, setArrived] = useState({ id: "", n: 0 });
  const reduced = useReducedMotion();

  const total = recipient.unique_senders_24h;
  const cash = recipient.cash_out_ratio_24h;
  const age = recipient.account_age_days;
  const { mule, known } = judgement;
  const hasPending = pending !== null;

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!stage || !canvas || !ctx) return;

    const n = total ?? 0;
    const flow = cash ?? 0;
    const hot = mule ? HEX.danger : ACCENT;
    let W = 1;
    let H = 1;
    let L = WIDE;
    let senders: Sender[] = [];
    let time = 0;
    let last = 0;
    let raf = 0;
    let count = -1;
    let pulse = 0;
    let cashPulse = 0;
    let gatePulse = 0;
    let owed = 0;
    let nextYou = 1.8;
    const parts: { kind: "in" | "out" | "you"; i: number; t: number; wait: number }[] = [];

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, stage.clientWidth);
      H = Math.max(1, stage.clientHeight);
      const isTall = W < TALL_BELOW;
      setTall(isTall);
      const next = isTall ? TALL : WIDE;
      if (next !== L || (!senders.length && n)) {
        L = next;
        senders = layoutSenders(n, L.span);
        for (const q of senders) q.next += time; // a re-layout must not fire every sender at once
        parts.length = 0;
      }
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const px = (p: Pt): Pt => [p[0] * W, p[1] * H];
    const spot = (a: number, s: number): Pt => {
      const c = Math.cos(a) * s;
      const d = Math.sin(a) * s;
      return L === TALL ? [L.acc[0] + L.rx * d, L.acc[1] - L.ry * c] : [L.acc[0] - L.rx * c, L.acc[1] - L.ry * d];
    };
    /** The path of one sender's money: a gentle curve into the account. */
    const lane = (i: number, t: number): Pt => {
      const a = px(spot(senders[i].a, senders[i].s));
      const b = px(L.acc);
      const bow = (noise(i, 6) - 0.5) * 34;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const c: Pt = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / len) * bow, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / len) * bow];
      return bez(a, c, b, t);
    };
    const yours = (t: number) => px(bez(L.you, L.bend, L.acc, t));

    const dot = (p: Pt, r: number, color: string, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fill();
    };
    const comet = (path: (t: number) => Pt, t: number, color: string, r: number) => {
      const alpha = Math.min(1, t * 6, (1 - t) * 8 + 0.2);
      const tail = path(Math.max(0, t - 0.1));
      const head = path(t);
      ctx.globalAlpha = alpha * 0.35;
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tail[0], tail[1]);
      ctx.lineTo(head[0], head[1]);
      ctx.stroke();
      dot(head, r, color, alpha);
    };
    const glow = (p: Pt, r: number, color: string, alpha: number) => {
      const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
      g.addColorStop(0, color);
      g.addColorStop(1, "transparent");
      dot(p, r, color, 0);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = g;
      ctx.fill();
    };

    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      const acc = px(L.acc);
      const out = px(L.cash);
      const grow = reduced ? 1 : Math.min(1, Math.max(0, (time - 0.15) / 1.6));

      // radar rings and the slow sweep
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#fff";
      ctx.setLineDash(known ? [] : [3, 7]);
      for (const s of [0.56, 0.78, 1]) {
        ctx.globalAlpha = known ? 0.055 : 0.13;
        ctx.beginPath();
        ctx.ellipse(acc[0], acc[1], L.rx * W * s, L.ry * H * s, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const sweep = (time * 0.9) % (Math.PI * 2);
      if (!reduced && typeof ctx.createConicGradient === "function") {
        ctx.save();
        ctx.translate(acc[0], acc[1]);
        ctx.scale(L.rx * W, L.ry * H);
        const g = ctx.createConicGradient(sweep - Math.PI * 2, 0, 0);
        g.addColorStop(0, "transparent");
        g.addColorStop(0.82, "transparent");
        g.addColorStop(1, hot);
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // who sent money in the last 24 h
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      senders.forEach((s, i) => {
        if (!reduced && time < s.appear) return;
        ctx.globalAlpha = n <= 8 ? 0.32 : 0.1;
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const p = lane(i, k / 12);
          if (k) ctx.lineTo(p[0], p[1]);
          else ctx.moveTo(p[0], p[1]);
        }
        ctx.stroke();
      });

      // money leaving: the thicker the line, the larger the share
      ctx.strokeStyle = known ? hot : "#8d8d8d";
      ctx.lineWidth = 1 + flow * 9 * grow;
      ctx.setLineDash(flow > 0 ? [] : [3, 6]);
      ctx.globalAlpha = flow > 0 ? 0.16 + flow * 0.14 : 0.35;
      ctx.beginPath();
      ctx.moveTo(acc[0], acc[1]);
      ctx.lineTo(out[0], out[1]);
      ctx.stroke();
      ctx.setLineDash([]);

      // the client's transfer
      if (hasPending) {
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        const end = mule ? GATE : 1;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        for (let k = 0; k <= 20; k++) {
          const p = yours((k / 20) * end);
          if (k) ctx.lineTo(p[0], p[1]);
          else ctx.moveTo(p[0], p[1]);
        }
        ctx.stroke();
        if (mule) {
          ctx.globalAlpha = 0.16;
          ctx.beginPath();
          for (let k = 0; k <= 16; k++) {
            const p = yours(GATE + (k / 16) * (1 - GATE));
            if (k) ctx.lineTo(p[0], p[1]);
            else ctx.moveTo(p[0], p[1]);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
        if (gatePulse > 0.02) glow(yours(GATE), 34, HEX.danger, gatePulse * 0.55);
        const you = px(L.you);
        const breathe = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 2.2);
        glow(you, 26 + breathe * 6, ACCENT, 0.4);
        dot(you, 7.5, ACCENT);
        ctx.globalAlpha = 0.55 - breathe * 0.3;
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(you[0], you[1], 13 + breathe * 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // sender nodes light up as the sweep passes over them
      const r = n <= 8 ? 6.5 : L === TALL ? 3.4 : 4.2;
      senders.forEach((s) => {
        const born = reduced ? 1 : Math.min(1, (time - s.appear) / 0.35);
        if (born <= 0) return;
        const p = px(spot(s.a, s.s));
        const [x, y] = spot(s.a, s.s);
        const angle = Math.atan2((y - L.acc[1]) / L.ry, (x - L.acc[0]) / L.rx);
        const since = (((sweep - angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const ping = reduced ? 0 : Math.max(0, 1 - since / 1.3);
        if (ping > 0 || born < 1) glow(p, r * 4, hot, ping * 0.5 + (1 - born) * 0.8);
        dot(p, r * (1 - Math.pow(1 - born, 3)), "#dfe9f3", 0.72 + ping * 0.28);
      });

      // money in flight
      for (const q of parts) {
        if (q.wait > 0) continue;
        if (q.kind === "in") comet((t) => lane(q.i, t), q.t, ACCENT, n <= 8 ? 3 : 2);
        else if (q.kind === "you") comet(yours, q.t, ACCENT, 3.6);
        else {
          const side = (noise(q.i, 7) - 0.5) * (2 + flow * 7);
          comet(
            (t) => {
              const x = acc[0] + (out[0] - acc[0]) * t;
              const y = acc[1] + (out[1] - acc[1]) * t;
              return L === TALL ? [x + side, y] : [x, y + side];
            },
            q.t,
            hot,
            2.6,
          );
        }
      }

      // the account: the ring shows how much of what came in has already left
      const ring = L === TALL ? 38 : 44;
      glow(acc, 90 + pulse * 18, hot, (mule ? 0.26 : 0.12) + pulse * 0.14);
      ctx.lineCap = "butt";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fff";
      ctx.globalAlpha = 0.1;
      ctx.setLineDash(known ? [] : [4, 5]);
      ctx.beginPath();
      ctx.arc(acc[0], acc[1], ring, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (flow > 0) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = hot;
        ctx.beginPath();
        ctx.arc(acc[0], acc[1], ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * flow * grow);
        ctx.stroke();
      }
      if (cashPulse > 0.02) glow(out, 54, hot, cashPulse * 0.35);
      ctx.globalAlpha = 1;
    };

    const step = (dt: number) => {
      time += dt;
      pulse *= Math.exp(-dt * 4);
      cashPulse *= Math.exp(-dt * 4);
      gatePulse *= Math.exp(-dt * 2.6);
      let born = 0;
      senders.forEach((s, i) => {
        if (time >= s.appear) born++;
        if (time >= s.next) {
          s.next = time + s.period;
          parts.push({ kind: "in", i, t: 0, wait: 0 });
        }
      });
      if (born !== count) {
        count = born;
        setArrived({ id: recipient.id, n: born });
      }
      if (hasPending && time >= nextYou) {
        nextYou = time + 3.2;
        parts.push({ kind: "you", i: 0, t: 0, wait: 0 });
      }
      for (let k = parts.length - 1; k >= 0; k--) {
        const q = parts[k];
        if (q.wait > 0) {
          q.wait -= dt;
          continue;
        }
        q.t += dt / (q.kind === "out" ? 1.1 : 1.8);
        const end = q.kind === "you" && mule ? GATE : 1;
        if (q.t < end) continue;
        parts.splice(k, 1);
        if (q.kind === "out") cashPulse = 1;
        else if (end === GATE) gatePulse = 1;
        else {
          pulse = Math.min(1, pulse + 0.5);
          if (q.kind === "in") {
            // of every arrival exactly the cashed-out share moves on
            owed += flow;
            if (owed >= 1) {
              owed -= 1;
              parts.push({ kind: "out", i: q.i + k, t: 0, wait: 0.25 });
            }
          }
        }
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      step(Math.min(0.05, Math.max(0, (now - last) / 1000)));
      last = now;
      draw();
    };
    const play = () => {
      if (raf || reduced) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    size();
    draw();
    if (reduced) setArrived({ id: recipient.id, n });
    const ro = new ResizeObserver(() => {
      size();
      draw();
    });
    ro.observe(stage);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "undefined") play();
    else {
      io = new IntersectionObserver(([e]) => (e.isIntersecting ? play() : stop()), { threshold: 0.05 });
      io.observe(stage);
    }
    return () => {
      stop();
      ro.disconnect();
      io?.disconnect();
    };
  }, [recipient.id, total, cash, mule, known, hasPending, reduced]);

  const L = tall ? TALL : WIDE;
  const shown = arrived.id === recipient.id ? arrived.n : 0;
  const part = total ? shown / total : 1;
  const status = judgement.mule ? "Qorgan задержит" : known ? "без признаков дропа" : "поведение не видно";
  const summary = known
    ? `Получатель ${recipient.display_name}: отправителей за сутки ${total}, выведено ${Math.round((cash ?? 0) * 100)}%.`
    : `Получатель ${recipient.display_name}: счёт в другом банке, поведение не видно.`;

  return (
    <>
      <dl className="mr-stats">
        <div className={"mr-stat" + (judgement.fanIn ? " hot" : "")}>
          <dd>{total === null ? <span className="mr-na">—</span> : num(shown)}</dd>
          <dt>{total === null ? "отправители не видны" : `${plural(total, "отправитель", "отправителя", "отправителей")} за 24 ч`}</dt>
        </div>
        <div className={"mr-stat" + (judgement.fastCashOut ? " hot" : "")}>
          <dd>
            {cash === null ? (
              <span className="mr-na">—</span>
            ) : (
              <>
                {Math.round(cash * 100 * part)}
                <small>%</small>
              </>
            )}
          </dd>
          <dt>{cash === null ? "вывод не виден" : "денег уже ушло"}</dt>
        </div>
        <div className={"mr-stat" + (judgement.young ? " hot" : "")}>
          <dd>
            {age === null ? (
              <span className="mr-na">—</span>
            ) : (
              <>
                {num(age)}
                <small> дн.</small>
              </>
            )}
          </dd>
          <dt>{age === null ? "возраст не виден" : "возраст счёта"}</dt>
        </div>
      </dl>

      <div ref={stageRef} className={"mr-stage" + (tall ? " tall" : "")} role="img" aria-label={summary}>
        <canvas ref={canvasRef} aria-hidden="true" />
        <span className="mr-cap">{known ? "кто переводил за 24 часа" : "что видит банк"}</span>
        {known ? null : (
          <span className="mr-fog" style={at(tall ? [0.5, 0.26] : [0.28, 0.36])}>
            Другой банк
            <em>кто ещё переводил на этот счёт, неизвестно</em>
          </span>
        )}
        <span className="mr-node mr-acc" style={at(L.acc)}>
          <Icon name="card" size={26} />
        </span>
        <span className="mr-lbl mr-lbl-acc" style={at(L.acc)}>
          <b>{recipient.display_name}</b>
          <em>{recipient.account_masked}</em>
        </span>
        <span className="mr-node mr-cash" style={at(L.cash)}>
          <Icon name={cash === null ? "unknown" : "cash"} size={24} />
        </span>
        <span className="mr-lbl mr-lbl-cash" style={at(L.cash)}>
          <b>Вывод</b>
          <em>{cash === null ? "не виден" : `${Math.round(cash * 100)}% поступлений`}</em>
        </span>
        {pending ? (
          <>
            {judgement.mule ? (
              <span className="mr-gate" style={at(bez(L.you, L.bend, L.acc, GATE))}>
                <Icon name="shield" size={22} />
              </span>
            ) : null}
            <span className="mr-lbl mr-lbl-you" style={at(L.you)}>
              <b>
                {pending.who} · {money(pending.amount)}
              </b>
              <em>{status}</em>
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}

// ---- the component -------------------------------------------------------------------------------------------------

export default function MuleRadar({ load }: { load: () => Promise<DemoState> }) {
  const [state, setState] = useState<DemoState | "error" | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const loader = useRef(load);

  useEffect(() => {
    let alive = true;
    loader.current().then(
      (s) => alive && setState(s.recipients.length ? s : "error"),
      () => alive && setState("error"),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (state === null || state === "error")
    return (
      <div className="mr">
        <style>{CSS}</style>
        {state === "error" ? (
          <p className="mr-card mr-error" role="status">
            Запустите проект локально: make demo
          </p>
        ) : (
          <div className="mr-card mr-skeleton" role="status" aria-label="Загрузка радара дропов" />
        )}
      </div>
    );

  const all = state.recipients;
  const recipient =
    all.find((r) => r.id === picked) ?? all.find((r) => r.unique_senders_24h !== null && judge(r).mule) ?? all[0];
  const judgement = judge(recipient);
  const groups = [
    { label: "Наш банк", hint: "поведение видно", items: all.filter((r) => r.unique_senders_24h !== null) },
    { label: "Другие банки", hint: "поведения не видно", items: all.filter((r) => r.unique_senders_24h === null) },
  ].filter((g) => g.items.length);
  const group = groups.find((g) => g.items.includes(recipient)) ?? groups[0];

  const scenario =
    state.scenarios.find((s) => s.recipient_id === recipient.id && s.client_id === "saule") ??
    state.scenarios.find((s) => s.recipient_id === recipient.id);
  const client = state.clients.find((c) => c.id === scenario?.client_id);
  const pending = scenario && client ? { who: client.name.split(" ")[0], amount: scenario.amount } : null;

  return (
    <div className="mr" style={{ "--tone": HEX[judgement.tone] } as CSSProperties}>
      <style>{CSS}</style>

      <div className="mr-card mr-top">
        <div className="mr-head">
          <div>
            <b>Радар дропов</b>
            <p>Чёрный список узнаёт о дропе после жалобы. Qorgan видит, как ведёт себя счёт.</p>
          </div>
          <div className="mr-seg" role="group" aria-label="Где открыт счёт получателя">
            {groups.map((g) => (
              <button key={g.label} type="button" aria-pressed={g === group} onClick={() => setPicked(g.items[0].id)}>
                {g.label}
                <small>{g.hint}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="mr-chips" role="group" aria-label="Получатель перевода">
          {group.items.map((r) => (
            <button key={r.id} type="button" className="mr-chip" aria-pressed={r.id === recipient.id} onClick={() => setPicked(r.id)}>
              <i aria-hidden="true" style={{ background: HEX[judge(r).tone] }} />
              {r.display_name}
            </button>
          ))}
        </div>
      </div>

      <div className="mr-grid">
        <div className="mr-card mr-graph">
          <Stage recipient={recipient} judgement={judgement} pending={pending} />
          <p className="mr-synth">
            Синтетические данные (BankSim).{" "}
            {judgement.known
              ? "Точек столько, сколько отправителей в данных; их расположение и движение денег показаны условно."
              : "Статистики поведения по счетам других банков нет, поэтому отправителей на графе нет."}
            {pending ? " Выделен перевод из демо-сценария: он ещё не выполнен." : ""}
          </p>
        </div>

        <div className="mr-card mr-verdict" role="status" aria-live="polite">
          <div key={recipient.id} className="mr-v">
            <div className="mr-v-head">
              <span className="mr-badge" aria-hidden="true">
                <Icon name={judgement.tone === "ok" ? "check" : judgement.known || judgement.listed ? "alert" : "unknown"} size={26} />
              </span>
              <h3>{judgement.title}</h3>
            </div>
            <p className="mr-lead">{judgement.lead}</p>

            <dl className="mr-duel">
              <div className={judgement.listed ? "on" : ""}>
                <dt>Списки АФЦ</dt>
                <dd>{judgement.lists}</dd>
              </div>
              <div className={judgement.behaviour === "как у дропа" ? "on" : ""}>
                <dt>Поведение счёта</dt>
                <dd>{judgement.behaviour}</dd>
              </div>
            </dl>

            <ul className="mr-markers">
              {judgement.markers.map((m) => (
                <li key={m.label} className={m.points ? "on" : m.known ? "" : "na"}>
                  <Icon name={m.points ? "alert" : m.known ? "check" : "unknown"} size={16} />
                  <span>
                    {m.label}
                    <em>{m.value}</em>
                  </span>
                  <b>{m.points ? `+${m.points}` : m.known ? "0" : "?"}</b>
                </li>
              ))}
            </ul>

            <div className="mr-meter">
              <div>
                <span>Признаки дропа</span>
                <b>
                  {judgement.points} <small>порог {MULE_POINTS}</small>
                </b>
              </div>
              <div className="mr-bar" aria-hidden="true">
                <i style={{ transform: `scaleX(${judgement.points / MAX_POINTS})` }} />
                <s style={{ left: `${(MULE_POINTS / MAX_POINTS) * 100}%` }} />
              </div>
              {judgement.listed && judgement.points < MULE_POINTS ? <p>Счёт из списка АФЦ считается дропом и без порога.</p> : null}
            </div>

            <p className="mr-action">{judgement.action}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.mr{display:grid;gap:14px;width:100%;min-width:0;margin-top:38px;text-align:left;color:#f2f2f2}
.mr *{box-sizing:border-box}
.mr :where(p,h3,dl,dd,dt,ul){margin:0;padding:0}
.mr :where(ul){list-style:none}
.mr :where(button){border:0;font:inherit;cursor:pointer;color:inherit}
.mr-card{min-width:0;border-radius:22px;background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.mr .mr-error{padding:28px 24px;font-size:15px;color:#8d8d8d;text-align:center}
.mr-skeleton{height:560px;animation:mr-wait 1.4s ease-in-out infinite}
@keyframes mr-wait{50%{opacity:.5}}

.mr-top{display:grid;gap:16px;padding:20px 22px}
.mr-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px 24px}
.mr-head b{display:block;font-size:20px;font-weight:600;letter-spacing:-.02em}
.mr-head p{margin-top:4px;font-size:14.5px;line-height:1.45;color:#8d8d8d}
.mr-seg{display:flex;gap:4px;padding:4px;border-radius:16px;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.mr-seg button{min-height:48px;padding:5px 16px;border-radius:12px;font-size:14px;font-weight:600;line-height:1.25;text-align:left;background:transparent;color:#8d8d8d;transition:background-color .2s ease,color .2s ease}
.mr-seg small{display:block;font-size:11.5px;font-weight:400;color:#8d8d8d}
.mr-seg button[aria-pressed="true"]{color:#f2f2f2;background:rgba(255,255,255,.09)}
.mr-chips{display:flex;flex-wrap:wrap;gap:8px}
.mr .mr-chip{display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:0 15px 0 13px;border-radius:12px;font-size:14px;text-align:left;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);transition:background-color .2s ease,box-shadow .2s ease,transform .2s cubic-bezier(.22,1,.36,1)}
.mr-chip i{flex:none;width:8px;height:8px;border-radius:3px}
.mr .mr-chip:hover{background:rgba(255,255,255,.08)}
.mr-chip:active{transform:scale(.97)}
.mr .mr-chip[aria-pressed="true"]{background:rgba(169,220,255,.12);box-shadow:inset 0 0 0 1px rgba(169,220,255,.55)}
.mr button:focus-visible{outline:2px solid #a9dcff;outline-offset:2px}

.mr-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,340px);gap:14px}
.mr-graph{display:flex;flex-direction:column;padding:22px 22px 16px;overflow:hidden}
.mr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.mr-stat{display:flex;flex-direction:column;gap:6px}
.mr-stat dd{font-size:58px;font-weight:600;line-height:1;letter-spacing:-.045em;font-variant-numeric:tabular-nums;white-space:nowrap;transition:color .3s ease}
.mr-stat dd small{font-size:.42em;font-weight:500;letter-spacing:-.01em;color:#8d8d8d}
.mr-stat.hot dd{color:#ff6f91}
.mr-stat dt{font-size:13px;line-height:1.35;color:#8d8d8d}
.mr-na{color:#8d8d8d;font-weight:300}

.mr-stage{position:relative;flex:1;min-height:440px;margin-top:14px}
.mr-stage.tall{min-height:500px}
.mr-stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%}
.mr-cap{position:absolute;left:0;top:4px;font-size:11.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:#8d8d8d}
.mr-node,.mr-gate{position:absolute;display:grid;place-items:center;border-radius:50%;transform:translate(-50%,-50%)}
.mr-acc{width:68px;height:68px;color:var(--tone);background:#141414;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
.mr-cash{width:52px;height:52px;color:#cfcfcf;background:#141414;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.mr-gate{width:40px;height:40px;color:#ff6f91;background:#1a1114;box-shadow:inset 0 0 0 1px rgba(255,111,145,.55),0 0 24px -6px rgba(255,111,145,.6)}
.mr-lbl{position:absolute;display:grid;gap:1px;width:max-content;max-width:190px;pointer-events:none}
.mr-lbl b{font-size:13.5px;font-weight:600;line-height:1.3}
.mr-lbl em,.mr-fog em{font-style:normal;font-size:12px;line-height:1.35;color:#8d8d8d}
.mr-lbl-acc{transform:translate(-50%,52px);justify-items:center;text-align:center}
.mr-lbl-cash{transform:translate(-50%,34px);justify-items:center;text-align:center}
.mr-lbl-you{transform:translate(-24px,18px)}
.mr-lbl-you b{color:#a9dcff;white-space:nowrap}
.mr-lbl-you em{color:var(--tone)}
.mr-stage.tall .mr-acc{width:58px;height:58px}
.mr-stage.tall .mr-lbl-acc,.mr-stage.tall .mr-lbl-cash{justify-items:start;text-align:left;max-width:calc(50% - 48px)}
.mr-stage.tall .mr-lbl-acc{transform:translate(48px,-4px)}
.mr-stage.tall .mr-lbl-cash{transform:translate(36px,-50%)}
.mr-stage.tall .mr-lbl-you{max-width:130px}
.mr-fog{position:absolute;display:grid;justify-items:center;gap:3px;width:210px;text-align:center;font-size:15px;font-weight:600;transform:translate(-50%,-50%)}
.mr .mr-synth{margin-top:12px;font-size:12px;line-height:1.45;color:#8d8d8d}

.mr-verdict{padding:24px 22px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tone) 32%,transparent),0 0 60px -26px var(--tone);transition:box-shadow .3s ease}
.mr-v{display:flex;flex-direction:column;gap:12px;animation:mr-in .35s cubic-bezier(.22,1,.36,1) both}
@keyframes mr-in{from{opacity:0;transform:translateY(10px)}}
.mr-v-head{display:flex;align-items:center;gap:12px}
.mr-badge{flex:none;display:grid;place-items:center;width:48px;height:48px;border-radius:14px;color:var(--tone);background:color-mix(in srgb,var(--tone) 13%,transparent)}
.mr-v h3{font-size:26px;font-weight:700;line-height:1.1;letter-spacing:-.03em;color:var(--tone)}
.mr .mr-lead{font-size:14.5px;line-height:1.5;color:#dcdcdc}
.mr-duel{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.mr-duel div{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.mr-duel dt{font-size:12px;color:#8d8d8d}
.mr-duel dd{margin-top:3px;font-size:15px;font-weight:600;line-height:1.3}
.mr-duel .on{background:rgba(255,111,145,.09);box-shadow:inset 0 0 0 1px rgba(255,111,145,.35)}
.mr-duel .on dd{color:#ff6f91}
.mr-markers li{display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:center;gap:10px;padding:8px 0;border-top:1px solid rgba(255,255,255,.07);color:#8d8d8d}
.mr-markers li>span{font-size:13px;line-height:1.35}
.mr-markers em{display:block;font-style:normal;color:#f2f2f2;font-weight:600}
.mr-markers li>b{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}
.mr-markers li>svg{color:#7ad9a4}
.mr-markers li.on>svg,.mr-markers li.on>b{color:#ff6f91}
.mr-markers li.na>svg{color:#ffc463}
.mr-markers li.na em{color:#ffc463}
.mr-meter>div:first-child{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:#8d8d8d}
.mr-meter b{font-size:22px;font-weight:600;color:#f2f2f2;font-variant-numeric:tabular-nums}
.mr-meter small{font-size:12px;font-weight:400;color:#8d8d8d}
.mr-bar{position:relative;height:8px;margin-top:8px;border-radius:999px;background:rgba(255,255,255,.07)}
.mr-bar i{position:absolute;inset:0;border-radius:999px;background:var(--tone);transform-origin:0 50%;animation:mr-fill .5s cubic-bezier(.22,1,.36,1) both}
@keyframes mr-fill{from{transform:scaleX(0)}}
.mr-bar s{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;border-radius:2px;background:#f2f2f2}
.mr-meter p{margin-top:8px;font-size:12px;color:#8d8d8d}
.mr .mr-action{padding:12px 14px;border-radius:14px;font-size:13.5px;line-height:1.5;color:#dcdcdc;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}

@media (max-width:980px){
.mr-grid{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:620px){
.mr-top{padding:18px 16px}
.mr-seg{width:100%}
.mr-seg button{flex:1;min-width:0;padding:5px 10px}
.mr-graph{padding:18px 14px 14px}
.mr-stats{gap:8px}
.mr-stat dd{font-size:34px}
.mr-stat dt{font-size:12px}
.mr-verdict{padding:20px 16px}
.mr-skeleton{height:680px}
}
@media (prefers-reduced-motion:reduce){
.mr *{transition:none!important;animation:none!important}
}
`;
