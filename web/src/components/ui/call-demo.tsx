/*
 * «Звонок»: a recorded scam call that plays on the page. The waveform follows the loudness of the recording,
 * the transcript lights up word by word, and each pressure technique is marked when it is spoken. When the call
 * ends, what the victim writes in the bank app is sent to the real classifier (`onCheck`).
 * Starts silently when scrolled into view; the play button restarts it with sound.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { CallData, CallLine } from "./call-types";

export interface CallVerdict {
  verdict: "hold" | "attention" | "clear";
  title: string;
  signals: string[];
}

interface CallDemoProps {
  data: CallData;
  audioSrc: string;
  /** What the victim writes in the bank app a minute after the call. */
  retold: string;
  amount: string;
  onCheck: (text: string) => Promise<CallVerdict>;
  demoHref: string;
}

/** Pressure techniques in the order they appear, with their colour (shared with the spoken check). */
export const TECH: Record<string, string> = {
  Авторитет: "#8fb4ff",
  Страх: "#ff8f7d",
  Срочность: "#ffc463",
  "«Безопасный счёт»": "#ff6f91",
  "Держат на линии": "#c3a0ff",
  Изоляция: "#7ad9c4",
  Диктовка: "#eadb7d",
};

const WHO = { caller: "Звонящий", saule: "Сауле" } as const;

interface Word {
  text: string;
  at: number;
  mark: number;
}
interface Prepared {
  line: CallLine;
  words: Word[];
  marks: { tag: string; at: number }[];
}

/** Word timings: the line's duration shared by word length, with a pause after punctuation. */
function prepare(line: CallLine): Prepared {
  let pos = 0;
  const raw = line.text.split(" ").map((text) => {
    const from = pos;
    pos += text.length + 1;
    return { text, from, to: from + text.length };
  });
  const weight = (w: string) => w.length + 1.5 + (/[.,!?…]$/.test(w) ? 4 : 0);
  const total = raw.reduce((sum, r) => sum + weight(r.text), 0);
  const ranges = line.marks.map(([phrase, tag]) => {
    const from = line.text.indexOf(phrase);
    return { tag, from, to: from + phrase.length };
  });
  let acc = 0;
  const words = raw.map((r) => {
    const at = line.start + ((line.end - line.start) * acc) / total;
    acc += weight(r.text);
    const mark = ranges.findIndex((m) => m.from >= 0 && r.from < m.to && r.to > m.from);
    return { text: r.text, at, mark };
  });
  const marks = ranges.map((m, i) => ({ tag: m.tag, at: words.find((w) => w.mark === i)?.at ?? line.start }));
  return { line, words, marks };
}

const mmss = (s: number) => {
  const v = Math.max(0, Math.floor(s));
  return String(Math.floor(v / 60)).padStart(2, "0") + ":" + String(v % 60).padStart(2, "0");
};

const vars = (v: Record<string, string>) => v as CSSProperties;

export default function CallDemo({ data, audioSrc, retold, amount, onCheck, demoHref }: CallDemoProps) {
  const prepared = useMemo(() => data.lines.map(prepare), [data]);
  const wordTimes = useMemo(() => prepared.flatMap((p) => p.words.map((w) => w.at)), [prepared]);
  const marks = useMemo(() => prepared.flatMap((p) => p.marks), [prepared]);

  const phoneRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [phase, setPhase] = useState<"idle" | "run" | "pause" | "end">("idle");
  const [sound, setSound] = useState(false);
  const [t, setT] = useState(0);
  const [verdict, setVerdict] = useState<CallVerdict | "error" | null>(null);

  // the clock lives in refs: the animation frame reads it without re-rendering
  const phaseRef = useRef(phase);
  const soundRef = useRef(false);
  const baseRef = useRef(0);
  const heldRef = useRef(0);
  const started = useRef(false);
  const visible = useRef(false);
  const asked = useRef(false);
  const last = useRef({ q: -1, s: -1 });

  const reduced = useMemo(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const setPhaseBoth = (p: typeof phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const clock = useCallback(() => {
    const a = audioRef.current;
    if (soundRef.current && a && !a.paused) return a.currentTime;
    if (phaseRef.current === "run") return (performance.now() - baseRef.current) / 1000;
    return heldRef.current;
  }, []);

  const finish = useCallback(() => {
    audioRef.current?.pause();
    heldRef.current = data.duration;
    phaseRef.current = "end";
    setPhase("end");
    setT(data.duration);
  }, [data.duration]);

  const withSound = (from: number) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = from;
    a.play().then(
      () => {
        soundRef.current = true;
        setSound(true);
      },
      () => undefined, // autoplay refused: the call goes on silently
    );
  };

  const start = (audible: boolean) => {
    audioRef.current?.pause();
    soundRef.current = false;
    setSound(false);
    heldRef.current = 0;
    baseRef.current = performance.now();
    last.current = { q: -1, s: -1 };
    setT(0);
    setPhaseBoth("run");
    if (audible) withSound(0);
  };

  const pause = () => {
    heldRef.current = clock();
    audioRef.current?.pause();
    setPhaseBoth("pause");
  };

  const resume = () => {
    baseRef.current = performance.now() - heldRef.current * 1000;
    setPhaseBoth("run");
    if (soundRef.current) withSound(heldRef.current);
  };

  const main = () => {
    if (phase === "run") pause();
    else if (phase === "pause") resume();
    else start(true);
  };

  // the recording
  useEffect(() => {
    const a = new Audio(audioSrc);
    a.preload = "auto";
    const ended = () => finish();
    a.addEventListener("ended", ended);
    audioRef.current = a;
    return () => {
      a.pause();
      a.removeEventListener("ended", ended);
      audioRef.current = null;
    };
  }, [audioSrc, finish]);

  // starts silently the first time it is seen
  useEffect(() => {
    const el = phoneRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        visible.current = e.isIntersecting;
        if (e.isIntersecting && e.intersectionRatio >= 0.6 && !started.current && !reduced) {
          started.current = true;
          start(false);
        }
      },
      { threshold: [0, 0.6] },
    );
    io.observe(el);
    return () => io.disconnect();
    // `start` only touches refs and state setters, so the first one is enough
  }, [reduced]);

  // one frame: advance the transcript, draw the waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const size = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, Math.round(r.width * dpr));
      h = Math.max(1, Math.round(r.height * dpr));
      canvas.width = w;
      canvas.height = h;
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(canvas);

    const env = data.envelope;
    const level = (s: number) => {
      const x = s / data.frame;
      const i = Math.floor(x);
      if (i < 0 || i >= env.length - 1) return 0;
      return env[i] + (env[i + 1] - env[i]) * (x - i);
    };
    let bars: number[] = [];
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const cur = clock();
      if (phaseRef.current === "run") {
        if (cur >= data.duration) finish();
        let s = 0;
        while (s < wordTimes.length && wordTimes[s] <= cur) s++;
        const q = Math.floor(cur * 4);
        if (q !== last.current.q || s !== last.current.s) {
          last.current = { q, s };
          setT(cur);
        }
        if (soundRef.current && audioRef.current && !audioRef.current.paused) baseRef.current = now - cur * 1000;
      }
      if (!visible.current) return;
      const n = Math.max(16, Math.floor(w / (7 * dpr)));
      if (bars.length !== n) bars = new Array(n).fill(0);
      const lvl = phaseRef.current === "run" ? level(cur) : 0;
      const saule = data.lines.some((l) => l.who === "saule" && cur >= l.start && cur <= l.end);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = saule ? "#8fb4ff" : "#ececec";
      const gap = 3 * dpr;
      const bw = (w - gap * (n - 1)) / n;
      if (bw <= 0) return; // hidden or not measured yet: nothing to draw
      const tt = now / 1000;
      for (let i = 0; i < n; i++) {
        const c = (i - (n - 1) / 2) / (n * 0.3);
        const shape = 0.22 + 0.78 * Math.exp(-c * c);
        const wobble = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(tt * 7.3 + i * 1.31) * Math.cos(tt * 4.1 + i * 0.57);
        const target = lvl * shape * wobble;
        bars[i] += (target - bars[i]) * (target > bars[i] ? 0.5 : 0.16);
        const bh = Math.max(2 * dpr, bars[i] * h * 0.94);
        const x = i * (bw + gap);
        const y = (h - bh) / 2;
        ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, bars[i] * 2.4);
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, bw, bh, Math.max(0, Math.min(bw, bh) / 2));
        else ctx.rect(x, y, bw, bh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [clock, data, finish, reduced, wordTimes]);

  // when the call ends, the victim's own words go to the classifier
  useEffect(() => {
    if (phase !== "end" || asked.current) return;
    asked.current = true;
    onCheck(retold).then(setVerdict, () => setVerdict("error"));
  }, [phase, onCheck, retold]);

  const hit = marks.filter((m) => m.at <= t);
  const hitTags = new Set(hit.map((m) => m.tag));
  const ended = phase === "end";

  const words = (p: Prepared) => {
    const out: ReactNode[] = [];
    let i = 0;
    while (i < p.words.length) {
      const w = p.words[i];
      if (w.mark < 0) {
        out.push(
          <span key={i} className={"cl-w" + (w.at <= t ? " on" : "")}>
            {w.text}
          </span>,
          " ",
        );
        i++;
        continue;
      }
      const m = w.mark;
      const k0 = i;
      const group: Word[] = [];
      while (i < p.words.length && p.words[i].mark === m) group.push(p.words[i++]);
      out.push(
        <span key={"m" + k0} className={"cl-mark" + (group[0].at <= t ? " on" : "")} style={vars({ "--c": TECH[p.marks[m].tag] || "#fff" })}>
          {group.map((g, j) => (
            <Fragment key={j}>
              <span className={"cl-w" + (g.at <= t ? " on" : "")}>{g.text}</span>
              {j < group.length - 1 ? " " : ""}
            </Fragment>
          ))}
        </span>,
        " ",
      );
    }
    return out;
  };

  return (
    <div className="cl" data-phase={phase}>
      <style>{CSS}</style>

      <div ref={phoneRef} className="cl-phone">
        <div className="cl-status">
          <i className="cl-live" aria-hidden="true" />
          {phase === "idle" ? "Входящий вызов" : ended ? "Вызов завершён" : "Идёт разговор"}
        </div>
        <div className="cl-avatar" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30">
            <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.3-8 5.2V21h16v-1.8c0-2.9-3.6-5.2-8-5.2Z" fill="currentColor" />
          </svg>
        </div>
        <div className="cl-name">«Служба безопасности»</div>
        <div className="cl-num">+7 7•• ••• •• 41 · не из контактов</div>
        <div className="cl-timer" aria-hidden="true">{mmss(t)}</div>
        <canvas ref={canvasRef} className="cl-wave" aria-hidden="true" />
        <div className="cl-ctrl">
          <button type="button" className="cl-restart" onClick={() => start(true)} aria-label="Сначала со звуком">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" className="cl-play" onClick={main} aria-label={phase === "run" ? "Пауза" : phase === "pause" ? "Продолжить" : "Послушать звонок"}>
            {phase === "run" ? (
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <path d="M8 5.5v13l10.5-6.5Z" fill="currentColor" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={"cl-sound" + (sound ? " on" : "")}
            onClick={() => {
              if (phase !== "run") start(true);
              else if (!sound) withSound(clock());
            }}
            aria-label={sound ? "Звук включён" : "Включить звук"}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
              {sound ? (
                <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              ) : (
                <path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
        <p className="cl-note">Звонок идёт на второй телефон. Приложение банка его не видит.</p>
      </div>

      <div className="cl-script">
        <div className="cl-legend">
          <div className="cl-legend-h">
            <span>Приёмы давления</span>
            <b>
              {hitTags.size} / {Object.keys(TECH).length}
            </b>
          </div>
          <ul className="cl-chips" aria-label="Приёмы давления">
            {Object.entries(TECH).map(([tag, c]) => (
              <li key={tag} className={"cl-chip" + (hitTags.has(tag) ? " on" : "")} style={vars({ "--c": c })}>
                <i aria-hidden="true" />
                {tag}
              </li>
            ))}
          </ul>
        </div>

        <ol className="cl-lines">
          {prepared.map((p, i) => (
            <li key={i} className={"cl-line cl-" + p.line.who + (p.line.start <= t || ended ? " on" : "")}>
              <span className="cl-who">{WHO[p.line.who]}</span>
              <div className="cl-say">
                <p lang={p.line.who === "saule" ? "kk" : "ru"}>{words(p)}</p>
                {p.line.ru ? <p className="cl-ru">{p.line.ru}</p> : null}
                {p.marks.length ? (
                  <div className="cl-tags">
                    {p.marks.map((m) => (
                      <span key={m.tag} className={"cl-tag" + (m.at <= t ? " on" : "")} style={vars({ "--c": TECH[m.tag] || "#fff" })}>
                        {m.tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        {phase === "idle" ? <p className="cl-hint">Типичный звонок «службы безопасности». Голоса синтезированы, имена вымышлены.</p> : null}

        <div className={"cl-after" + (ended ? " on" : "")} aria-hidden={!ended}>
          <div className="cl-after-h">Через минуту · приложение банка</div>
          <div className="cl-bubble cl-q">
            <b>Qorgan</b>
            Вы переводите {amount} новому получателю. Зачем? Напишите своими словами.
          </div>
          <div className="cl-bubble cl-a">
            <b>Сауле</b>
            {retold}
          </div>
          <div className={"cl-verdict" + (verdict && verdict !== "error" ? " v-" + verdict.verdict : "")} role="status" aria-live="polite">
            {verdict === null ? (
              <span className="cl-wait">Qorgan разбирает ответ…</span>
            ) : verdict === "error" ? (
              <span className="cl-wait">Сервер не ответил. Запустите проект локально: make demo.</span>
            ) : (
              <>
                <span className="cl-v-k">{verdict.verdict === "hold" ? "Узнал схему · перевод задержан" : verdict.verdict === "attention" ? "Есть признаки давления" : "Схема не найдена"}</span>
                <span className="cl-v-t">{verdict.title}</span>
                {verdict.signals.length ? (
                  <span className="cl-v-s">
                    {verdict.signals.map((s) => (
                      <em key={s}>{s}</em>
                    ))}
                  </span>
                ) : null}
                <span className="cl-v-n">
                  Деньги ждут звонка специалиста. Дочь получает сигнал — без суммы и получателя.{" "}
                  <a href={demoHref}>Как это выглядит в демо →</a>
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.cl{display:grid;grid-template-columns:minmax(0,340px) minmax(0,1fr);gap:20px;margin-top:38px;text-align:left}
.cl-phone{position:sticky;top:92px;align-self:start;display:flex;flex-direction:column;align-items:center;padding:26px 22px 22px;border-radius:30px;background:linear-gradient(180deg,#161616,#0c0c0c);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),inset 0 1px 0 rgba(255,255,255,.06),0 30px 80px rgba(0,0,0,.45)}
.cl-status{display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 12px;border-radius:999px;font-size:13px;color:#cfcfcf;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.cl-live{width:7px;height:7px;border-radius:50%;background:#5fd38d;box-shadow:0 0 10px #5fd38d}
.cl[data-phase="idle"] .cl-live{background:#d9c545;box-shadow:0 0 10px #d9c545}
.cl[data-phase="end"] .cl-live{background:#777;box-shadow:none}
.cl[data-phase="run"] .cl-live{animation:cl-blink 1.6s ease-in-out infinite}
@keyframes cl-blink{50%{opacity:.35}}
.cl-avatar{display:grid;place-items:center;width:76px;height:76px;margin-top:22px;border-radius:50%;color:#9a9a9a;background:radial-gradient(circle at 35% 30%,#3a3a3a,#1a1a1a);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.cl-name{margin-top:14px;font-size:20px;font-weight:600;color:#f2f2f2;letter-spacing:-.02em}
.cl-num{margin-top:4px;font-size:13px;color:#8a8a8a}
.cl-timer{margin-top:16px;font-size:30px;font-weight:300;color:#e6e6e6;font-variant-numeric:tabular-nums;letter-spacing:.02em}
.cl-wave{display:block;width:100%;height:96px;margin-top:10px}
.cl-ctrl{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:12px}
.cl-ctrl button{display:grid;place-items:center;border-radius:50%;color:#d8d8d8;transition:transform .2s cubic-bezier(.22,1,.36,1),background-color .2s ease}
.cl-restart,.cl-sound{width:48px;height:48px;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.cl-restart:hover,.cl-sound:hover{background:rgba(255,255,255,.12)}
.cl-sound.on{color:#5fd38d}
.cl-play{width:66px;height:66px;color:#101010!important;background:linear-gradient(200deg,#fff 15%,#8a8a8a 100%);box-shadow:inset -4px 4px 10px rgba(255,255,255,.55),0 10px 30px rgba(0,0,0,.45)}
.cl-ctrl button:active{transform:scale(.94)}
.cl-note{margin-top:16px;font-size:13px;line-height:1.45;color:#8d8d8d;text-align:center;max-width:250px}

.cl-script{position:relative;display:flex;flex-direction:column;gap:18px;padding:24px 26px 26px;border-radius:22px;background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.cl-legend-h{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:#8d8d8d}
.cl-legend-h b{font-weight:600;color:#e6e6e6;font-variant-numeric:tabular-nums}
.cl-chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0;list-style:none}
.cl-chip{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 11px 0 9px;border-radius:8px;font-size:12.5px;color:#8a8a8a;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);transition:color .3s ease,background-color .3s ease,box-shadow .3s ease}
.cl-chip i{width:7px;height:7px;border-radius:2px;background:var(--c);opacity:.35;transition:opacity .3s ease}
.cl-chip.on{color:#f2f2f2;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.cl-chip.on i{opacity:1;box-shadow:0 0 10px var(--c)}

.cl-lines{display:grid;gap:14px;margin:0;padding:0;list-style:none}
.cl-line{display:grid;grid-template-columns:86px minmax(0,1fr);gap:12px;opacity:.12;transform:translateY(8px);transition:opacity .45s cubic-bezier(.22,1,.36,1),transform .45s cubic-bezier(.22,1,.36,1)}
.cl-line.on{opacity:1;transform:none}
.cl-who{padding-top:3px;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7d7d7d}
.cl-saule .cl-who{color:#8fb4ff}
.cl-say p{margin:0;font-size:17px;line-height:1.5;color:#e9e9e9}
.cl-w{color:rgba(255,255,255,.26);transition:color .18s ease}
.cl-w.on{color:#f3f3f3}
.cl-saule .cl-w.on{color:#cfe0ff}
.cl-mark{position:relative;white-space:nowrap}
.cl-mark::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:2px;background:var(--c);transform:scaleX(0);transform-origin:0 50%;transition:transform .5s cubic-bezier(.22,1,.36,1)}
.cl-mark.on::after{transform:scaleX(1)}
.cl-mark.on .cl-w.on{color:var(--c)}
.cl-say .cl-ru{margin-top:2px;font-size:13px;color:#7a7a7a}
.cl-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
.cl-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;font-size:11.5px;color:#101010;background:var(--c);opacity:0;transform:translateY(4px) scale(.96);transition:opacity .3s ease-out,transform .3s cubic-bezier(.22,1,.36,1)}
.cl-tag.on{opacity:1;transform:none}
.cl-hint{position:absolute;left:26px;right:26px;bottom:24px;margin:0;font-size:13px;color:#8d8d8d}

.cl-after{display:grid;gap:10px;padding-top:16px;border-top:1px solid rgba(255,255,255,.07);opacity:0;transform:translateY(12px);transition:opacity .5s ease-out,transform .5s cubic-bezier(.22,1,.36,1);pointer-events:none}
.cl-after.on{opacity:1;transform:none;pointer-events:auto}
.cl-after-h{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7d7d7d}
.cl-bubble{max-width:560px;padding:11px 14px;border-radius:14px;font-size:14.5px;line-height:1.5;color:#dcdcdc;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.cl-bubble b{display:block;margin-bottom:2px;font-size:12px;font-weight:600;color:#8d8d8d}
.cl-a{justify-self:end;background:rgba(143,180,255,.09);box-shadow:inset 0 0 0 1px rgba(143,180,255,.2)}
.cl-a b{color:#8fb4ff}
.cl-verdict{display:grid;gap:6px;padding:14px 16px;border-radius:14px;background:#151515;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.cl-verdict.v-hold{box-shadow:inset 0 0 0 1px rgba(255,111,145,.35),0 0 40px -14px rgba(255,111,145,.45)}
.cl-wait{font-size:14px;color:#8d8d8d}
.cl-v-k{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#ff8fa8}
.v-attention .cl-v-k{color:#ffc463}
.v-clear .cl-v-k{color:#7ad9a4}
.cl-v-t{font-size:19px;font-weight:600;color:#f2f2f2;letter-spacing:-.02em}
.cl-v-s{display:flex;flex-wrap:wrap;gap:6px}
.cl-v-s em{font-style:normal;font-size:12px;padding:3px 8px;border-radius:6px;color:#e0e0e0;background:rgba(255,255,255,.07)}
.cl-v-n{font-size:13.5px;line-height:1.5;color:#a9a9a9}
.cl-v-n a{color:#e9e9e9;text-decoration:underline;text-underline-offset:3px}

@media (max-width:860px){
.cl{grid-template-columns:minmax(0,1fr)}
.cl-phone{position:relative;top:0;padding:20px 18px 18px}
.cl-avatar{width:56px;height:56px;margin-top:16px}
.cl-timer{margin-top:10px;font-size:24px}
.cl-wave{height:72px}
.cl-script{padding:20px 18px 22px}
.cl-line{grid-template-columns:minmax(0,1fr);gap:4px}
.cl-say p{font-size:16px}
.cl-hint{position:static}
}
@media (prefers-reduced-motion:reduce){
.cl *{transition:none!important;animation:none!important}
.cl-line,.cl-tag,.cl-after{transform:none}
}
`;
