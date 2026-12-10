/*
 * «Сыграть всё»: the on-stage view of the scripted run — captions at the bottom, the voice of each step,
 * pause / next / stop, and the closing screen with the money that stayed with the client.
 * The run itself lives in DemoPage (it calls the real API); this file only shows it.
 */
import { AnimatePresence, motion } from "framer-motion";
import { Pause, Play, RotateCcw, SkipForward, Square, X } from "lucide-react";
import { useEffect, useState } from "react";

export type Focus = "client" | "trusted" | "analyst" | null;

export interface ShowStep {
  step: number;
  total: number;
  focus: Focus;
  caption: string;
  sub?: string;
  /** Words the client says, typed out on screen. */
  quote?: string;
  paused: boolean;
}

export interface ShowFinale {
  amount: number;
  score: number;
  client: string;
}

const money = (n: number) => n.toLocaleString("ru-RU").replace(/,/g, " ") + " ₸";

function Typed({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return setN(text.length);
    const id = window.setInterval(() => setN((v) => (v >= text.length ? (window.clearInterval(id), v) : v + 2)), 32);
    return () => window.clearInterval(id);
  }, [text]);
  return (
    <>
      {text.slice(0, n)}
      {n < text.length ? <span className="ml-0.5 inline-block h-[1em] w-0.5 translate-y-0.5 animate-pulse bg-ink" aria-hidden="true" /> : null}
    </>
  );
}

export function ShowBar({ show, onPause, onNext, onStop }: { show: ShowStep; onPause: () => void; onNext: () => void; onStop: () => void }) {
  return (
    <motion.div
      role="region"
      aria-label="Сценарий демо"
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
      exit={{ opacity: 0, y: 40, transition: { duration: 0.2 } }}
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-4xl rounded-3xl border border-line bg-bg/85 p-4 shadow-2xl backdrop-blur-xl sm:p-5"
    >
      <div className="flex items-center gap-3">
        <ol className="flex gap-1.5" aria-label={`Шаг ${show.step} из ${show.total}`}>
          {Array.from({ length: show.total }, (_, i) => (
            <li
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${i + 1 < show.step ? "w-4 bg-accent/60" : i + 1 === show.step ? "w-8 bg-accent" : "w-4 bg-white/15"}`}
            />
          ))}
        </ol>
        <span className="font-mono text-xs text-muted">
          {show.step}/{show.total}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" className="btn btn-ghost btn-sm min-h-11 min-w-11" onClick={onPause} aria-label={show.paused ? "Продолжить (пробел)" : "Пауза (пробел)"}>
            {show.paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
          </button>
          <button type="button" className="btn btn-ghost btn-sm min-h-11 min-w-11" onClick={onNext} aria-label="Следующий шаг (стрелка вправо)">
            <SkipForward size={18} aria-hidden="true" />
          </button>
          <button type="button" className="btn btn-ghost btn-sm min-h-11 min-w-11" onClick={onStop} aria-label="Остановить (Esc)">
            <Square size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={show.step + show.caption}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
          exit={{ opacity: 0, y: -6, transition: { duration: 0.16 } }}
          className="mt-3"
          aria-live="polite"
        >
          <p className="text-xl font-bold leading-snug text-ink sm:text-2xl">{show.caption}</p>
          {show.quote ? (
            <p className="mt-2 rounded-2xl border border-accent/25 bg-accent/10 px-4 py-3 text-base leading-relaxed text-ink">
              «<Typed text={show.quote} />»
            </p>
          ) : null}
          {show.sub ? <p className="mt-1.5 text-sm leading-relaxed text-muted sm:text-base">{show.sub}</p> : null}
        </motion.div>
      </AnimatePresence>
      {show.paused ? <p className="mt-2 font-mono text-xs text-warn">Пауза · пробел — продолжить</p> : null}
    </motion.div>
  );
}

export function Finale({ finale, onAgain, onClose }: { finale: ShowFinale; onAgain: () => void; onClose: () => void }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return setShown(finale.amount);
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 1400);
      setShown(Math.round(finale.amount * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [finale.amount]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Итог демо"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.3 } }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
      className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-6 backdrop-blur-md"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } }}
        className="glass relative w-full max-w-2xl p-8 text-center sm:p-12"
      >
        <button type="button" className="btn btn-ghost btn-sm absolute top-3 right-3 min-h-11 min-w-11" onClick={onClose} aria-label="Закрыть">
          <X size={18} aria-hidden="true" />
        </button>
        <p className="font-mono text-xs tracking-widest text-ok uppercase">Перевод отклонён · деньги на счёте</p>
        <p className="mt-5 font-mono text-5xl font-bold tracking-tight text-ink tabular-nums sm:text-7xl">{money(shown)}</p>
        <p className="mt-3 text-lg text-muted sm:text-xl">остались у {finale.client}</p>
        <div className="mx-auto mt-8 grid max-w-md grid-cols-2 gap-3">
          <div className="rounded-2xl border border-line p-4">
            <div className="font-mono text-3xl font-bold tabular-nums text-ink">{finale.score}/100</div>
            <div className="mt-1 text-xs text-muted">балл риска перевода</div>
          </div>
          <div className="rounded-2xl border border-line p-4">
            <div className="font-mono text-3xl font-bold tabular-nums text-ok">0 ₸</div>
            <div className="mt-1 text-xs text-muted">ушло на счёт мошенника</div>
          </div>
        </div>
        <p className="mx-auto mt-6 max-w-md text-sm leading-relaxed text-muted">
          Мошенник спрятал звонок, но не свои слова. Данные демо синтетические; решения и события — настоящие, через API.
        </p>
        <button type="button" className="btn btn-ghost mt-6 min-h-11" onClick={onAgain}>
          <RotateCcw size={16} aria-hidden="true" /> Сыграть ещё раз
        </button>
      </motion.div>
    </motion.div>
  );
}
