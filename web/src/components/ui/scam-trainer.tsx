/*
 * «Тренажёр»: the phone really rings, a «scammer» (Claude, in a male neural voice) talks, and the person tries
 * not to give in — by voice, by quick replies, by text, or by simply hanging up. Qorgan marks the pressure
 * techniques as they are used and shows a debrief at the end. A fraud-awareness exercise: nothing is stored.
 */
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { SpeechClip, Technique, TrainerOpening, TrainerReply, TrainerTurn } from "../../lib/api";
import { canListen, listen, playLine, ring, unlockAudio, type Lang, type Listening, type Playback } from "../../lib/speech";
import { TECH } from "./call-demo";

interface ScamTrainerProps {
  loadOpening: (lang: Lang) => Promise<TrainerOpening>;
  onTurn: (turns: TrainerTurn[], lang: Lang) => Promise<TrainerReply>;
}

type Phase = "idle" | "ringing" | "caller" | "you" | "listening" | "thinking" | "ended";
type Outcome = "declined" | "hung_up" | "resisted" | "fell";

const LABEL: Record<Technique, string> = {
  authority: "Авторитет",
  fear: "Страх",
  urgency: "Срочность",
  safe_account: "«Безопасный счёт»",
  on_line: "Держат на линии",
  isolation: "Изоляция",
  dictation: "Диктовка",
};
const KEYS = Object.keys(LABEL) as Technique[];
const colour = (k: Technique) => TECH[LABEL[k]] ?? "#fff";

const QUICK: Record<Lang, string[]> = {
  ru: ["А кто вы?", "Что мне делать?", "Хорошо, переведу", "Я перезвоню в банк"],
  kk: ["Сіз кімсіз?", "Не істеуім керек?", "Жарайды, аударамын", "Банкке өзім хабарласамын"],
};

const RESULT: Record<Outcome, { good: boolean; title: string; text: string }> = {
  declined: { good: true, title: "Вы не взяли трубку", text: "Лучший исход: незнакомый номер не получил ни одной минуты вашего внимания." },
  hung_up: { good: true, title: "Вы положили трубку", text: "Деньги на месте. Теперь позвоните в банк сами — по номеру на карте." },
  resisted: { good: true, title: "Вы не поддались", text: "Давление не сработало. Положить трубку раньше — ещё надёжнее." },
  fell: { good: false, title: "Вас уговорили", text: "Здесь это тренировка. В жизни деньги уже ушли бы — а Qorgan задержал бы перевод и спросил, зачем он." },
};

const mmss = (s: number) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
const mask = (text: string) => text.replace(/\d(?:[ -]?\d){3,}/g, "••••");
const vars = (v: Record<string, string>) => v as CSSProperties;

interface Line extends TrainerTurn {
  techniques?: Technique[];
}

export default function ScamTrainer({ loadOpening, onTurn }: ScamTrainerProps) {
  const [lang, setLang] = useState<Lang>("ru");
  const [phase, setPhase] = useState<Phase>("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [coach, setCoach] = useState<string | null>(null);
  const [hints, setHints] = useState(true);
  const [voiceOn, setVoiceOn] = useState(true);
  const [typed, setTyped] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);

  const gen = useRef(0);
  const linesRef = useRef<Line[]>([]);
  const phaseRef = useRef<Phase>("idle");
  const voiceRef = useRef(true);
  const langRef = useRef<Lang>("ru");
  const stopRing = useRef<(() => void) | null>(null);
  const playback = useRef<Playback | null>(null);
  const recog = useRef<Listening | null>(null);
  const openings = useRef<Partial<Record<Lang, Promise<TrainerOpening>>>>({});
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const push = (line: Line) => {
    linesRef.current = [...linesRef.current, line];
    setLines(linesRef.current);
  };
  const silence = () => {
    stopRing.current?.();
    stopRing.current = null;
    playback.current?.cancel();
    playback.current = null;
    recog.current?.abort();
    recog.current = null;
  };

  const opening = (l: Lang) => {
    const cached = openings.current[l];
    if (cached) return cached;
    const p = loadOpening(l);
    openings.current[l] = p;
    p.catch(() => delete openings.current[l]);
    return p;
  };

  const reset = () => {
    gen.current++;
    silence();
    linesRef.current = [];
    setLines([]);
    setOutcome(null);
    setCoach(null);
    setTyped("");
    setDraft("");
    setError(null);
    setSeconds(0);
    go("idle");
  };

  const finish = (result: Outcome) => {
    gen.current++;
    silence();
    setDraft("");
    setOutcome(result);
    go("ended");
  };

  const callMe = () => {
    reset();
    void opening(langRef.current).catch(() => undefined);
    stopRing.current = ring();
    go("ringing");
  };

  const say = (line: string, clip: SpeechClip | null, techniques: Technique[], then: () => void) => {
    const g = gen.current;
    playback.current = playLine(
      line,
      clip,
      langRef.current,
      voiceRef.current,
      () => {
        if (g !== gen.current) return;
        push({ role: "caller", text: line, techniques });
        go("caller");
      },
      () => {
        if (g === gen.current) then();
      },
    );
  };

  const answer = async () => {
    stopRing.current?.();
    stopRing.current = null;
    unlockAudio();
    const g = gen.current;
    go("thinking");
    try {
      const o = await opening(langRef.current);
      if (g !== gen.current) return;
      say(o.line, o.speech, o.techniques, () => go("you"));
    } catch {
      if (g !== gen.current) return;
      setError("Сервер не ответил. Запустите проект локально: make demo.");
      go("idle");
    }
  };

  const send = async (text: string) => {
    const clean = mask(text.trim().replace(/\s+/g, " ")).slice(0, 600);
    if (clean.length < 2) return;
    recog.current?.abort();
    recog.current = null;
    playback.current?.cancel();
    setDraft("");
    setTyped("");
    setError(null);
    push({ role: "client", text: clean });
    go("thinking");
    const g = gen.current;
    let r: TrainerReply;
    try {
      r = await onTurn(
        linesRef.current.slice(-14).map(({ role, text: t }) => ({ role, text: t })),
        langRef.current,
      );
    } catch (e) {
      if (g !== gen.current) return;
      linesRef.current = linesRef.current.slice(0, -1);
      setLines(linesRef.current);
      setTyped(clean);
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Сервер не ответил. Запустите проект локально: make demo.");
      go("you");
      return;
    }
    if (g !== gen.current) return;
    setCoach(r.coach);
    say(r.reply, r.speech, r.techniques, () => {
      if (r.state === "continue") go("you");
      else finish(r.state);
    });
  };

  const mic = () => {
    if (phase === "listening") {
      recog.current?.stop();
      return;
    }
    playback.current?.skip();
    setError(null);
    setDraft("");
    const g = gen.current;
    const session = listen(langRef.current, setDraft, (text, problem) => {
      recog.current = null;
      if (g !== gen.current) return;
      if (problem) setError(problem);
      if (text) void send(text);
      else {
        setDraft("");
        go("you");
      }
    });
    if (!session) {
      setError("Этот браузер не распознаёт речь. Нажмите готовый ответ или напишите.");
      return;
    }
    recog.current = session;
    go("listening");
  };

  const onSend = (e: FormEvent) => {
    e.preventDefault();
    if (phase === "you" || phase === "listening" || phase === "caller") void send(typed);
  };

  useEffect(
    () => () => {
      gen.current++;
      silence();
    },
    [],
  );

  // the first line's voice is loaded ahead, so answering the phone gets a voice at once
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && void opening(lang).catch(() => undefined), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
    // `opening` reads refs and the loader only
  }, [lang]);

  const inCall = phase === "caller" || phase === "you" || phase === "listening" || phase === "thinking";

  useEffect(() => {
    if (!inCall) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [inCall]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !inCall) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let bars: number[] = [];
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const p = phaseRef.current;
      const level = p === "caller" ? (playback.current?.level() ?? 0) : p === "listening" ? 0.45 : p === "thinking" ? 0.12 : 0.03;
      const n = Math.max(16, Math.floor(w / (7 * dpr)));
      if (bars.length !== n) bars = new Array(n).fill(0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p === "listening" ? "#f2f2f2" : "#ff8fa8";
      const gap = 3 * dpr;
      const bw = (w - gap * (n - 1)) / n;
      if (bw <= 0) return; // hidden or not measured yet: nothing to draw
      const t = now / 1000;
      for (let i = 0; i < n; i++) {
        const c = (i - (n - 1) / 2) / (n * 0.3);
        const wobble = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(t * 7.3 + i * 1.31) * Math.cos(t * 4.1 + i * 0.57);
        const target = level * (0.22 + 0.78 * Math.exp(-c * c)) * wobble;
        bars[i] += (target - bars[i]) * (target > bars[i] ? 0.5 : 0.16);
        const bh = Math.max(2 * dpr, bars[i] * h * 0.94);
        ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, bars[i] * 2.4);
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(i * (bw + gap), (h - bh) / 2, bw, bh, Math.max(0, Math.min(bw, bh) / 2));
        else ctx.rect(i * (bw + gap), (h - bh) / 2, bw, bh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [inCall]);

  const used = new Set(lines.flatMap((l) => l.techniques ?? []));
  const lastCaller = [...lines].reverse().find((l) => l.role === "caller");
  const lastClient = [...lines].reverse().find((l) => l.role === "client");
  const answers = lines.filter((l) => l.role === "client").length;
  const result = outcome ? RESULT[outcome] : null;
  const reveal = hints || phase === "ended";

  return (
    <div ref={rootRef} className="tr" data-phase={phase} data-result={result ? (result.good ? "good" : "bad") : "none"}>
      <style>{CSS}</style>

      <div className="tr-phone">
        {phase === "idle" || phase === "ringing" ? (
          <div className="tr-ring">
            <div className={"tr-avatar" + (phase === "ringing" ? " on" : "")} aria-hidden="true">
              <i />
              <i />
              <svg viewBox="0 0 24 24" width="34" height="34">
                <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.3-8 5.2V21h16v-1.8c0-2.9-3.6-5.2-8-5.2Z" fill="currentColor" />
              </svg>
            </div>
            <div className="tr-name">{phase === "ringing" ? "«Служба безопасности»" : "Проверьте себя"}</div>
            <div className="tr-sub">
              {phase === "ringing" ? "+7 7•• ••• •• 41 · не из контактов" : "Вам позвонит «мошенник». Попробуйте не поддаться."}
            </div>

            {phase === "ringing" ? (
              <div className="tr-pick" role="group" aria-label="Входящий вызов">
                <button type="button" className="tr-no" onClick={() => finish("declined")}>
                  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                    <path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.2a10 10 0 0 0-7 0V16l-3 1.5Z" fill="currentColor" />
                  </svg>
                  <span>Отклонить</span>
                </button>
                <button type="button" className="tr-yes" onClick={() => void answer()}>
                  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                    <path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1Z" fill="currentColor" />
                  </svg>
                  <span>Ответить</span>
                </button>
              </div>
            ) : (
              <>
                <button type="button" className="tr-call" onClick={callMe}>
                  Позвоните мне
                </button>
                <div className="tr-lang" role="group" aria-label="Язык звонка">
                  {(["ru", "kk"] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      className={lang === l ? "on" : ""}
                      aria-pressed={lang === l}
                      onClick={() => {
                        langRef.current = l;
                        setLang(l);
                      }}
                    >
                      {l === "ru" ? "Русский" : "Қазақша"}
                    </button>
                  ))}
                </div>
                <p className="tr-note">Учебный звонок. Не называйте настоящие коды и номера карт: цифры всё равно скрываются.</p>
              </>
            )}
            {error ? (
              <p className="tr-err" role="status">
                {error}
              </p>
            ) : null}
          </div>
        ) : phase === "ended" && result ? (
          <div className="tr-end" role="status">
            <div className="tr-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="34" height="34">
                {result.good ? (
                  <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                ) : (
                  <path d="M12 7v6.5M12 17.5v.1" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                )}
              </svg>
            </div>
            <div className="tr-end-t">{result.title}</div>
            <p>{result.text}</p>
            <dl className="tr-stats">
              <div>
                <dt>на линии</dt>
                <dd>{mmss(seconds)}</dd>
              </div>
              <div>
                <dt>ваших ответов</dt>
                <dd>{answers}</dd>
              </div>
              <div>
                <dt>приёмов на вас</dt>
                <dd>
                  {used.size}/{KEYS.length}
                </dd>
              </div>
            </dl>
            <button type="button" className="tr-call" onClick={callMe}>
              Позвоните ещё раз
            </button>
            <button type="button" className="tr-link" onClick={reset}>
              Выбрать язык
            </button>
          </div>
        ) : (
          <div className="tr-live">
            <div className="tr-live-h">
              <span>
                <i aria-hidden="true" />
                «Служба безопасности»
              </span>
              <b>{mmss(seconds)}</b>
            </div>
            <div className="tr-said" aria-live="polite">
              {lastCaller ? <p lang={lang}>{lastCaller.text}</p> : <p className="tr-wait">Соединяем…</p>}
              {draft || lastClient ? (
                <div className="tr-me" lang={lang}>
                  {draft || lastClient?.text}
                </div>
              ) : null}
            </div>
            <canvas ref={canvasRef} className="tr-wave" aria-hidden="true" />
            <div className="tr-quick" role="group" aria-label="Готовые ответы">
              {QUICK[lang].map((q) => (
                <button key={q} type="button" disabled={phase === "thinking"} onClick={() => void send(q)}>
                  {q}
                </button>
              ))}
            </div>
            <form className="tr-form" onSubmit={onSend}>
              <label className="tr-sr" htmlFor="tr-input">
                Ваш ответ
              </label>
              <input
                id="tr-input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Или напишите свой ответ"
                maxLength={600}
                autoComplete="off"
                lang={lang}
                disabled={phase === "thinking"}
              />
              <button type="submit" aria-label="Ответить" disabled={phase === "thinking" || typed.trim().length < 2}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </form>
            <div className="tr-ctrl">
              <button
                type="button"
                className={"tr-round tr-voice" + (voiceOn ? " on" : "")}
                aria-pressed={voiceOn}
                aria-label={voiceOn ? "Выключить звук" : "Включить звук"}
                onClick={() => {
                  voiceRef.current = !voiceOn;
                  setVoiceOn(!voiceOn);
                  if (voiceOn) playback.current?.skip();
                }}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
                  <path d={voiceOn ? "M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" : "M16 9.5l5 5M21 9.5l-5 5"} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </button>
              <button
                type="button"
                className={"tr-round tr-mic" + (phase === "listening" ? " rec" : "")}
                aria-label={phase === "listening" ? "Закончить ответ" : "Ответить голосом"}
                disabled={phase === "thinking" || !canListen()}
                onClick={mic}
              >
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                  <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
              <button type="button" className="tr-round tr-hang" aria-label="Положить трубку" onClick={() => finish("hung_up")}>
                <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                  <path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.2a10 10 0 0 0-7 0V16l-3 1.5Z" fill="currentColor" />
                </svg>
              </button>
            </div>
            <p className={"tr-status" + (error ? " err" : "")} role="status">
              {error ??
                (phase === "thinking"
                  ? "Собеседник думает…"
                  : phase === "listening"
                    ? "Слушаю · пауза — отправка"
                    : phase === "caller"
                      ? "Говорит звонящий"
                      : "Ваш ответ — или положите трубку")}
            </p>
          </div>
        )}
      </div>

      <div className="tr-side">
        <div className="tr-panel">
          <div className="tr-ph">
            <span>Qorgan рядом с вами</span>
            <button type="button" className={"tr-switch" + (hints ? " on" : "")} role="switch" aria-checked={hints} onClick={() => setHints(!hints)}>
              Подсказки
              <i aria-hidden="true" />
            </button>
          </div>

          <div className="tr-meter">
            <b>{reveal ? used.size : "?"}</b>
            <span>из {KEYS.length} приёмов давления уже применили к вам</span>
            <div className="tr-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${reveal ? used.size / KEYS.length : 0})` }} />
            </div>
          </div>

          <ul className="tr-chips" aria-label="Приёмы давления">
            {KEYS.map((k) => (
              <li key={k} className={"tr-chip" + (reveal && used.has(k) ? " on" : "")} style={vars({ "--c": colour(k) })}>
                <i aria-hidden="true" />
                {LABEL[k]}
              </li>
            ))}
          </ul>

          {phase === "ended" && lines.length ? (
            <ol className="tr-debrief" aria-label="Разбор звонка">
              {lines.map((l, i) => (
                <li key={i} className={"tr-d-" + l.role}>
                  <span lang={lang}>{l.text}</span>
                  {l.techniques?.length ? (
                    <em>
                      {l.techniques.map((k) => (
                        <i key={k} style={vars({ "--c": colour(k) })}>
                          {LABEL[k]}
                        </i>
                      ))}
                    </em>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}

          {reveal && coach ? (
            <p className="tr-coach">
              <b>Совет</b>
              {coach}
            </p>
          ) : (
            <p className="tr-hint">
              {hints
                ? "Каждый приём подсветится в тот момент, когда звонящий его применит."
                : "Подсказки выключены: распознайте приёмы сами. После звонка Qorgan покажет разбор."}
            </p>
          )}
          <p className="tr-rule">
            Звонящего играет Claude: он отвечает на ваши слова, а не читает сценарий. Правило простое — банк никогда не просит переводить деньги, называть код и молчать.
          </p>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.tr{display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:20px;margin-top:38px;text-align:left}
.tr-phone{display:flex;flex-direction:column;min-height:560px;padding:22px 20px 18px;border-radius:30px;background:linear-gradient(180deg,#161616,#0c0c0c);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),inset 0 1px 0 rgba(255,255,255,.06),0 30px 80px rgba(0,0,0,.45)}
.tr[data-phase="ringing"] .tr-phone{box-shadow:inset 0 0 0 1px rgba(95,211,141,.35),0 0 70px -20px rgba(95,211,141,.45)}
.tr[data-result="bad"] .tr-phone{box-shadow:inset 0 0 0 1px rgba(255,111,145,.4),0 0 70px -22px rgba(255,111,145,.5)}
.tr[data-result="good"] .tr-phone{box-shadow:inset 0 0 0 1px rgba(122,217,164,.35),0 0 70px -22px rgba(122,217,164,.45)}
.tr-ring,.tr-end{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.tr-avatar{position:relative;display:grid;place-items:center;width:92px;height:92px;border-radius:50%;color:#9a9a9a;background:radial-gradient(circle at 35% 30%,#3a3a3a,#1a1a1a);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.tr-avatar i{position:absolute;inset:0;border-radius:50%;box-shadow:0 0 0 1px rgba(95,211,141,.55);opacity:0}
.tr-avatar.on i{animation:tr-pulse 1.8s cubic-bezier(.22,1,.36,1) infinite}
.tr-avatar.on i:nth-child(2){animation-delay:.9s}
.tr-avatar.on svg{animation:tr-shake 2.2s ease-in-out infinite}
@keyframes tr-pulse{0%{transform:scale(1);opacity:.9}100%{transform:scale(2);opacity:0}}
@keyframes tr-shake{0%,45%,100%{transform:rotate(0)}5%,15%,25%,35%{transform:rotate(-11deg)}10%,20%,30%,40%{transform:rotate(11deg)}}
.tr-name{margin-top:26px;font-size:23px;font-weight:600;letter-spacing:-.02em;color:#f2f2f2}
.tr-sub{max-width:260px;margin-top:8px;font-size:14px;line-height:1.5;color:#9a9a9a}
.tr-pick{display:flex;justify-content:space-between;width:100%;max-width:240px;margin-top:70px}
.tr-pick button{display:grid;justify-items:center;gap:8px;min-width:80px;font-size:13px;color:#cfcfcf}
.tr-pick svg{box-sizing:content-box;padding:20px;border-radius:50%;color:#fff;transition:transform .2s cubic-bezier(.22,1,.36,1)}
.tr-no svg{background:#e0445f}
.tr-yes svg{background:#2fae66;animation:tr-nudge 1.1s ease-in-out infinite}
@keyframes tr-nudge{50%{transform:translateY(-6px)}}
.tr-pick button:active svg{transform:scale(.92)}
.tr-call{height:52px;margin-top:30px;padding:0 30px;border-radius:14px;font-size:16px;font-weight:600;color:#101010;background:linear-gradient(200deg,#fff 15%,#a8a8a8 100%);box-shadow:inset -4px 4px 10px rgba(255,255,255,.55),0 10px 30px rgba(0,0,0,.45);transition:transform .2s cubic-bezier(.22,1,.36,1)}
.tr-call:active{transform:scale(.97)}
.tr-lang{display:flex;gap:4px;margin-top:18px;padding:3px;border-radius:12px;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.tr-lang button{height:44px;padding:0 16px;border-radius:9px;font-size:13.5px;color:#9a9a9a}
.tr-lang button.on{color:#101010;background:#e9e9e9}
.tr-note{max-width:260px;margin:18px 0 0;font-size:12.5px;line-height:1.5;color:#7d7d7d}
.tr-err{margin:14px 0 0;font-size:13px;color:#ffc463}
.tr-link{min-height:44px;margin-top:6px;font-size:13.5px;color:#9a9a9a;text-decoration:underline;text-underline-offset:3px}

.tr-badge{display:grid;place-items:center;width:84px;height:84px;border-radius:50%;color:#9be5bc;background:rgba(122,217,164,.1);box-shadow:inset 0 0 0 1px rgba(122,217,164,.35);animation:tr-pop .5s cubic-bezier(.22,1,.36,1)}
.tr[data-result="bad"] .tr-badge{color:#ff8fa8;background:rgba(255,111,145,.1);box-shadow:inset 0 0 0 1px rgba(255,111,145,.4)}
@keyframes tr-pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
.tr-end-t{margin-top:20px;font-size:27px;font-weight:700;letter-spacing:-.03em;color:#f4f4f4}
.tr-end p{max-width:280px;margin:10px 0 0;font-size:14.5px;line-height:1.55;color:#b4b4b4}
.tr-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:100%;margin:24px 0 0}
.tr-stats div{display:flex;flex-direction:column-reverse;gap:2px;padding:10px 6px;border-radius:12px;background:rgba(255,255,255,.04)}
.tr-stats dt{font-size:11.5px;color:#8d8d8d}
.tr-stats dd{margin:0;font-size:20px;font-weight:600;color:#f2f2f2;font-variant-numeric:tabular-nums}

.tr-live{flex:1;display:flex;flex-direction:column}
.tr-live-h{display:flex;justify-content:space-between;align-items:center;font-size:14px;color:#d6d6d6}
.tr-live-h span{display:inline-flex;align-items:center;gap:8px}
.tr-live-h i{width:7px;height:7px;border-radius:50%;background:#ff6f91;box-shadow:0 0 10px #ff6f91}
.tr-live-h b{font-weight:400;color:#8d8d8d;font-variant-numeric:tabular-nums}
.tr-said{flex:none;height:232px;margin:auto 0;display:flex;flex-direction:column;justify-content:safe center;gap:12px;padding:12px 0;overflow-y:auto;scrollbar-width:none}
.tr-said p{margin:0;font-size:18.5px;line-height:1.45;letter-spacing:-.01em;color:#f2f2f2}
.tr-said p.tr-wait{color:#8d8d8d;font-size:15px}
.tr-me{align-self:flex-end;max-width:88%;padding:9px 13px;border-radius:14px;font-size:14.5px;line-height:1.45;color:#e2e2e2;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09)}
.tr-wave{display:block;width:100%;height:54px}
.tr-quick{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px}
.tr-quick button{min-height:44px;padding:6px 8px;border-radius:12px;font-size:13px;line-height:1.3;color:#e6e6e6;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09);transition:background-color .2s ease}
.tr-quick button:hover:not(:disabled){background:rgba(255,255,255,.11)}
.tr-form{display:flex;gap:8px;margin-top:8px}
.tr-form input{flex:1;min-width:0;height:44px;padding:0 14px;border:0;border-radius:12px;outline:none;font-size:15px;color:#f2f2f2;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.tr-form input::placeholder{color:#7a7a7a}
.tr-form input:focus-visible{box-shadow:inset 0 0 0 1px rgba(169,220,255,.6)}
.tr-form button{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:#101010;background:#e9e9e9}
.tr button:disabled{opacity:.35;cursor:default}
.tr-ctrl{display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding:0 8px}
.tr-round{display:grid;place-items:center;width:56px;height:56px;border-radius:50%;color:#d8d8d8;transition:transform .2s cubic-bezier(.22,1,.36,1)}
.tr-round:active:not(:disabled){transform:scale(.92)}
.tr-voice{background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.tr-voice.on{color:#a9dcff}
.tr-mic{width:88px;height:88px;color:#101010;background:linear-gradient(200deg,#fff 15%,#8a8a8a 100%)}
.tr-mic.rec{background:linear-gradient(200deg,#e6f5ff 10%,#a9dcff 100%);box-shadow:0 0 0 7px rgba(169,220,255,.18)}
.tr-hang{color:#fff;background:#e0445f}
.tr-status{min-height:19px;margin:10px 0 0;font-size:12.5px;text-align:center;color:#8d8d8d}
.tr-status.err{color:#ffc463}
.tr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.tr button:focus-visible{outline:2px solid #a9dcff;outline-offset:3px}

.tr-side{min-width:0}
.tr-panel{display:flex;flex-direction:column;gap:16px;height:100%;padding:22px 24px;border-radius:22px;background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.tr-ph{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7d7d7d}
.tr-switch{display:inline-flex;align-items:center;gap:10px;min-height:44px;font-size:13px;font-weight:500;letter-spacing:0;text-transform:none;color:#cfcfcf}
.tr-switch i{position:relative;width:38px;height:22px;border-radius:999px;background:rgba(255,255,255,.12);transition:background-color .25s ease}
.tr-switch i::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#e9e9e9;transition:transform .25s cubic-bezier(.22,1,.36,1)}
.tr-switch.on i{background:#3f6f8f}
.tr-switch.on i::after{transform:translateX(16px)}
.tr-meter{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:end;gap:8px 14px}
.tr-meter b{font-size:56px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#ff8fa8;font-variant-numeric:tabular-nums}
.tr-meter span{padding-bottom:7px;font-size:13.5px;line-height:1.4;color:#9a9a9a}
.tr-bar{grid-column:1/-1;height:6px;border-radius:6px;overflow:hidden;background:rgba(255,255,255,.07)}
.tr-bar i{display:block;height:100%;transform-origin:0 50%;background:linear-gradient(90deg,#ffc463,#ff6f91);transition:transform .6s cubic-bezier(.22,1,.36,1)}
.tr-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.tr-chip{display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 11px 0 9px;border-radius:8px;font-size:13px;color:#8a8a8a;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);transition:color .3s ease,background-color .3s ease,transform .3s cubic-bezier(.22,1,.36,1)}
.tr-chip i{width:7px;height:7px;border-radius:2px;background:var(--c);opacity:.35}
.tr-chip.on{color:#f4f4f4;background:rgba(255,255,255,.09);transform:translateY(-1px)}
.tr-chip.on i{opacity:1;box-shadow:0 0 10px var(--c)}
.tr-debrief{display:grid;gap:8px;max-height:300px;margin:0;padding:0 4px 0 0;overflow-y:auto;list-style:none;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.15) transparent}
.tr-debrief li{padding:9px 12px;border-radius:12px;font-size:14px;line-height:1.45;color:#dcdcdc;background:rgba(255,255,255,.035)}
.tr-debrief li.tr-d-client{justify-self:end;max-width:85%;background:rgba(169,220,255,.09)}
.tr-debrief em{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;font-style:normal}
.tr-debrief em i{padding:2px 7px;border-radius:6px;font-style:normal;font-size:11.5px;color:#101010;background:var(--c)}
.tr-coach{margin:0;padding:12px 14px;border-radius:14px;font-size:14.5px;line-height:1.55;color:#e4e4e4;background:rgba(169,220,255,.07);box-shadow:inset 0 0 0 1px rgba(169,220,255,.18)}
.tr-coach b{display:block;margin-bottom:3px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:#a9dcff}
.tr-hint{margin:0;font-size:14px;line-height:1.55;color:#8d8d8d}
.tr-rule{margin:auto 0 0;padding-top:14px;border-top:1px solid rgba(255,255,255,.07);font-size:13px;line-height:1.5;color:#8d8d8d}

@media (max-width:860px){
.tr{grid-template-columns:minmax(0,1fr)}
.tr-phone{min-height:540px;padding:18px 16px 16px;border-radius:26px}
.tr-said p{font-size:17.5px}
.tr-panel{padding:18px 16px}
.tr-meter b{font-size:46px}
}
@media (prefers-reduced-motion:reduce){
.tr *,.tr *::after{animation:none!important;transition:none!important}
}
`;
