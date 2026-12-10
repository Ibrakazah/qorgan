/*
 * «Голос»: the spoken safety check. A risky transfer is paused; Qorgan asks out loud why the client is sending
 * the money (speech synthesis), hears the answer (speech recognition, or typed text) and Claude on the server
 * writes the next line, the risk and the pressure techniques it heard. Rules on the server bound the decision.
 * Two scripted runs play the whole dialogue without a microphone (a noisy hall, a browser without speech input).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { AssistantReply, DialogTurn, SpeechClip, Technique } from "../../lib/api";
import { TECH } from "./call-demo";
import SCRIPT from "./voice-runs.json";

type Lang = "ru" | "kk";
type Phase = "idle" | "speaking" | "listening" | "await" | "thinking" | "done";
type Run = "scam" | "mom";

interface VoiceAssistantProps {
  onTurn: (turns: DialogTurn[], lang: Lang) => Promise<AssistantReply>;
  /** Neural voice of the opening question, loaded ahead; null when the server has no voice. */
  loadOpening: (lang: Lang) => Promise<SpeechClip | null>;
  amount: string;
  recipient: string;
}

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

// The opening question and the scripted answers, shared with scripts/prerender_voice.py (same text = cached
// Claude reply and voice) and checked against app/tasks/safety_dialog.py by the tests.
const OPENING: Record<Lang, string> = SCRIPT.opening;
const RUNS: Record<Run, { button: string; who: string; answers: Record<Lang, string[]> }> = SCRIPT.runs;

const STATUS: Record<Phase, string> = {
  idle: "Нажмите и ответьте вслух",
  speaking: "Говорит Qorgan · нажмите, чтобы перебить",
  listening: "Слушаю · говорите, пауза — отправка",
  await: "Ваша очередь: нажмите на микрофон и говорите — или напишите",
  thinking: "Qorgan готовит ответ…",
  done: "Разговор окончен",
};

// --- Web Speech API, which TypeScript's DOM lib does not describe (Chrome and Safari ship it prefixed)
interface SRResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
}
interface SREvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: SRResult };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

const recognitionCtor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** Safari runs speech recognition only from a tap and not alongside another microphone capture. */
const SAFARI = typeof navigator !== "undefined" && /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);

/** Recognition errors in words a presenter can act on. "" for the ones that need no message. */
function speechError(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed")
    return SAFARI
      ? "Нет доступа к распознаванию речи. Разрешите микрофон для сайта и включите Диктовку в настройках macOS (Клавиатура → Диктовка)."
      : "Нет доступа к микрофону. Разрешите его в адресной строке браузера (значок камеры/микрофона).";
  if (code === "audio-capture") return "Микрофон не найден или занят другой программой (Zoom, Meet). Закройте её и попробуйте снова.";
  if (code === "network") return "Распознаванию речи нужен интернет. Напишите ответ или включите сценарий ниже.";
  if (code === "language-not-supported") return "Браузер не распознаёт этот язык. Переключите на RU или напишите ответ.";
  if (code === "no-speech") return "Не услышали голос. Говорите ближе к микрофону.";
  return "";
}

const synth = (): SpeechSynthesis | null => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

/** The most natural installed voice for the language: enhanced/premium first, then known good ones, local over network. */
function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  const s = synth();
  if (!s) return null;
  const want = lang === "kk" ? "kk" : "ru";
  const score = (v: SpeechSynthesisVoice) =>
    (/premium|enhanced|улучш|siri/i.test(v.name) ? 8 : 0) + (/milena|aru|google/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
  const list = s.getVoices().filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith(want));
  return list.sort((a, b) => score(b) - score(a))[0] ?? null;
}

const modelName = (m: string) => {
  const [vendor = "", family = "", ...ver] = m.split("-");
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return [cap(vendor), cap(family), ver.join(".")].filter(Boolean).join(" ");
};

function source(r: AssistantReply | null): string {
  if (!r) return "Claude ждёт ответа клиента";
  if (r.ai_mode === "llm") return `${modelName(r.model)} · ${(r.latency_ms / 1000).toFixed(1).replace(".", ",")} с`;
  if (r.ai_mode === "cache") return `${modelName(r.model)} · из кэша`;
  if (r.ai_mode === "mock") return "Офлайн-режим · ключ API не задан";
  return "Офлайн-режим · LLM не ответила";
}

const vars = (v: Record<string, string>) => v as CSSProperties;

/** Where each spoken word ends in the line, from the voice's own word timings. */
function wordEnds(line: string, words: SpeechClip["words"]): { at: number; end: number }[] {
  const out: { at: number; end: number }[] = [];
  let cur = 0;
  for (const w of words) {
    const i = line.indexOf(w.text, cur);
    if (i < 0) continue;
    cur = i + w.text.length;
    out.push({ at: w.at, end: cur });
  }
  return out;
}

export default function VoiceAssistant({ onTurn, loadOpening, amount, recipient }: VoiceAssistantProps) {
  const [lang, setLang] = useState<Lang>("ru");
  const [phase, setPhase] = useState<Phase>("idle");
  const [turns, setTurns] = useState<DialogTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [spoken, setSpoken] = useState(Number.POSITIVE_INFINITY);
  const [reply, setReply] = useState<AssistantReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [run, setRun] = useState<Run | null>(null);
  const [typed, setTyped] = useState("");
  const [shownRisk, setShownRisk] = useState(0);
  const [noVoice, setNoVoice] = useState(false);

  const gen = useRef(0); // bumped on every reset: stale async steps see a new number and stop
  const phaseRef = useRef<Phase>("idle");
  const turnsRef = useRef<DialogTurn[]>([]);
  const langRef = useRef<Lang>("ru");
  const runRef = useRef<Run | null>(null);
  const voiceRef = useRef(true);
  const liveRef = useRef(false); // started from the microphone: keep listening after each question
  const pending = useRef<string | null>(null);
  const tapping = useRef(false); // inside a click on the microphone // typed before the conversation: sent after the first question
  const timers = useRef(new Set<number>());
  const recRef = useRef<Recognition | null>(null);
  const mic = useRef<{ stream: MediaStream; ctx: AudioContext; an: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null>(null);
  const finishSpeech = useRef<(() => void) | null>(null);
  const speech = useRef({ start: 0, len: 0, rate: 14, chars: 0, boundaries: false, audio: false, ends: [] as { at: number; end: number }[] });
  // the neural voice plays through one <audio>; an analyser on it drives the waveform
  const player = useRef<{ el: HTMLAudioElement; an: AnalyserNode | null; buf: Float32Array<ArrayBuffer> } | null>(null);
  const playerCtx = useRef<AudioContext | null>(null);
  const openings = useRef<Partial<Record<Lang, Promise<SpeechClip | null>>>>({});
  const pulse = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logRef = useRef<HTMLOListElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const reduced = useMemo(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const setPhaseBoth = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };
  const push = (t: DialogTurn) => {
    turnsRef.current = [...turnsRef.current, t];
    setTurns(turnsRef.current);
  };

  // --- microphone level (for the waveform) and speech recognition

  const openMic = async () => {
    if (mic.current || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      mic.current = { stream, ctx, an, buf: new Float32Array(an.fftSize) };
    } catch {
      /* no meter: the wave follows recognition results instead */
    }
  };
  const closeMic = () => {
    const m = mic.current;
    mic.current = null;
    if (!m) return;
    m.stream.getTracks().forEach((t) => t.stop());
    void m.ctx.close();
  };
  const stopListening = () => {
    const r = recRef.current;
    recRef.current = null;
    if (!r) return;
    r.onend = r.onresult = r.onerror = null;
    try {
      r.abort();
    } catch {
      /* already stopped */
    }
  };

  // --- the dialogue

  const ensurePlayer = () => {
    if (player.current) {
      void playerCtx.current?.resume();
      return player.current;
    }
    const el = new Audio();
    el.preload = "auto";
    let an: AnalyserNode | null = null;
    try {
      const ctx = new AudioContext();
      an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaElementSource(el).connect(an);
      an.connect(ctx.destination);
      void ctx.resume();
      playerCtx.current = ctx;
    } catch {
      an = null; // plays without a meter
    }
    player.current = { el, an, buf: new Float32Array(1024) };
    return player.current;
  };

  /**
   * Says one of Qorgan's lines. The neural clip streams from the server; the line appears and the phase turns
   * to "speaking" when its first sound plays (`onStart`). No sound in 6 s, or an error: the browser voice speaks.
   */
  const speak = (line: string, g: number, then: () => void, clip?: SpeechClip | null, onStart?: () => void) => {
    let started = false;
    let finished = false;
    const begin = () => {
      if (started) return;
      started = true;
      onStart?.();
      setPhaseBoth("speaking");
      setSpoken(0);
    };
    const finish = () => {
      if (finished || g !== gen.current) return;
      begin();
      finished = true;
      finishSpeech.current = null;
      player.current?.el.pause();
      setSpoken(Number.POSITIVE_INFINITY);
      then();
    };
    finishSpeech.current = () => {
      synth()?.cancel();
      finish();
    };

    const browserVoice = () => {
      if (finished || started || g !== gen.current) return;
      const pl = player.current;
      if (pl) {
        pl.el.onplaying = pl.el.onended = pl.el.onerror = null;
        pl.el.pause();
      }
      begin();
      const s = synth();
      const voice = s && voiceRef.current ? pickVoice(langRef.current) : null;
      setNoVoice(Boolean(voiceRef.current && !voice));
      if (!s || !voice) {
        speech.current = { start: performance.now(), len: line.length, rate: 30, chars: 0, boundaries: false, audio: false, ends: [] };
        later(finish, 500 + (line.length * 1000) / 30);
        return;
      }
      speech.current = { start: performance.now(), len: line.length, rate: 14, chars: 0, boundaries: false, audio: false, ends: [] };
      const u = new SpeechSynthesisUtterance(line);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 1.04;
      u.onboundary = (e) => {
        speech.current.boundaries = true;
        speech.current.chars = Math.max(speech.current.chars, e.charIndex + (e.charLength || 1));
        pulse.current = 1;
      };
      u.onend = finish;
      u.onerror = finish;
      s.cancel();
      s.speak(u);
      later(finish, 2500 + line.length * 95); // some voices never fire onend
    };

    if (!clip || !voiceRef.current) return browserVoice();

    // the neural voice: words lit by its own timings when known, else by the clock of the clip
    setNoVoice(false);
    const pl = ensurePlayer();
    const rate = langRef.current === "kk" ? 13 : 14.5; // characters per second of these voices
    speech.current = { start: performance.now(), len: line.length, rate, chars: 0, boundaries: false, audio: true, ends: wordEnds(line, clip.words) };
    const failed = () => (started ? finish() : browserVoice());
    pl.el.onplaying = () => {
      if (finished || started || g !== gen.current) return;
      begin();
      later(finish, 3000 + line.length * 100); // a stream that stalls must not hang the dialogue
    };
    pl.el.onended = finish;
    pl.el.onerror = failed;
    pl.el.src = clip.url;
    pl.el.play().catch(failed);
    later(() => !started && browserVoice(), 6000); // the voice service is slow right now
  };

  const ask = async (g: number) => {
    setPhaseBoth("thinking");
    setError(null);
    let r: AssistantReply;
    try {
      r = await onTurn(turnsRef.current, langRef.current);
    } catch (e) {
      if (g !== gen.current) return;
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Сервер не ответил. Запустите проект локально: make demo.");
      // the unanswered answer goes back to the input, so it can be sent again
      const last = turnsRef.current[turnsRef.current.length - 1];
      turnsRef.current = turnsRef.current.slice(0, -1);
      setTurns(turnsRef.current);
      setTyped(last?.text ?? "");
      setPhaseBoth("await");
      return;
    }
    if (g !== gen.current) return;
    setReply(r); // the bank's screen updates at once; the client hears the line a moment later
    speak(
      r.reply,
      g,
      () => {
        if (r.stage === "ask") clientTurn(g);
        else {
          closeMic();
          setPhaseBoth("done");
        }
      },
      r.speech,
      () => push({ role: "qorgan", text: r.reply }),
    );
  };

  const submit = (answer: string, g: number) => {
    if (g !== gen.current) return;
    const clean = answer.trim().replace(/\s+/g, " ");
    stopListening();
    setDraft("");
    setTyped("");
    if (clean.length < 2) {
      setPhaseBoth("await");
      return;
    }
    push({ role: "client", text: clean.slice(0, 600) });
    void ask(g);
  };

  const typeOut = (answer: string, g: number) => {
    setPhaseBoth("listening");
    setDraft("");
    let i = 0;
    const step = () => {
      if (g !== gen.current) return;
      i = Math.min(answer.length, i + 2);
      setDraft(answer.slice(0, i));
      pulse.current = 0.9;
      if (i < answer.length) later(step, 28);
      else later(() => submit(answer, g), 380);
    };
    later(step, 450);
  };

  /**
   * Starts speech recognition. It must start synchronously inside the click: Safari refuses a start that
   * comes after an await or with no tap at all, and it cannot run recognition and a second microphone
   * capture (the waveform meter) at once. So in Safari: no meter, one phrase per tap, no auto-listening.
   */
  const listen = (g: number) => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setError("Этот браузер не распознаёт речь — откройте сайт в Chrome или напишите ответ.");
      setPhaseBoth("await");
      inputRef.current?.focus();
      return;
    }
    if (SAFARI && !tapping.current) {
      setPhaseBoth("await"); // Safari: the next tap on the microphone starts listening
      return;
    }
    setDraft("");
    setError(null);
    const rec = new Ctor();
    rec.lang = langRef.current === "kk" ? "kk-KZ" : "ru-RU";
    rec.continuous = !SAFARI;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let final = "";
    let interim = "";
    let problem = "";
    let silence = 0;
    const arm = (ms: number) => {
      window.clearTimeout(silence);
      silence = window.setTimeout(() => recRef.current === rec && rec.stop(), ms);
    };
    rec.onresult = (e) => {
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final += res[0].transcript + " ";
        else interim += res[0].transcript;
      }
      setDraft((final + interim).trim());
      pulse.current = 1;
      arm(1700); // a pause after speech sends the answer
    };
    rec.onerror = (e) => {
      problem = speechError(e.error);
    };
    rec.onend = () => {
      window.clearTimeout(silence);
      if (recRef.current !== rec) return;
      recRef.current = null;
      closeMic();
      if (g !== gen.current) return;
      const said = (final + interim).trim();
      if (said) submit(said, g);
      else {
        setDraft("");
        setPhaseBoth("await");
        setError(problem || "Не расслышали. Нажмите на микрофон и скажите ещё раз — или напишите ответ.");
      }
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch (e) {
      recRef.current = null;
      setPhaseBoth("await");
      setError(`Микрофон не включился: ${(e as Error).message}`);
      return;
    }
    setPhaseBoth("listening");
    arm(9000); // nobody spoke: hand the turn back
    later(() => recRef.current === rec && rec.stop(), 30000);
    if (!SAFARI) void openMic(); // the waveform meter, after recognition has started
  };

  const clientTurn = (g: number) => {
    if (pending.current) {
      const answer = pending.current;
      pending.current = null;
      return submit(answer, g);
    }
    const r = runRef.current;
    if (r) {
      const answers = RUNS[r].answers[langRef.current];
      const i = turnsRef.current.filter((t) => t.role === "client").length;
      if (i < answers.length) return typeOut(answers[i], g);
    }
    if (liveRef.current) listen(g);
    else {
      setPhaseBoth("await");
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  const reset = () => {
    gen.current++;
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current.clear();
    stopListening();
    closeMic();
    synth()?.cancel();
    player.current?.el.pause();
    finishSpeech.current = null;
    pending.current = null;
    turnsRef.current = [];
    setTurns([]);
    setDraft("");
    setTyped("");
    setReply(null);
    setError(null);
    setSpoken(Number.POSITIVE_INFINITY);
    runRef.current = null;
    setRun(null);
    setPhaseBoth("idle");
  };

  const start = (mode: Run | "live" | "text") => {
    reset();
    const g = gen.current;
    runRef.current = mode === "live" || mode === "text" ? null : mode;
    setRun(runRef.current);
    liveRef.current = mode === "live" && recognitionCtor() !== null;
    if (liveRef.current && !SAFARI) void openMic(); // the permission prompt shows while Qorgan speaks
    ensurePlayer(); // inside the click: browsers unlock audio only on a gesture
    const lang = langRef.current;
    const first = OPENING[lang];
    setPhaseBoth("thinking");
    // the opening clip is usually loaded already; a slow server gets 1.5 s, then the browser voice speaks
    const clip = Promise.race([opening(lang), new Promise<null>((r) => window.setTimeout(() => r(null), 1500))]);
    void clip.then((c) => {
      if (g !== gen.current) return;
      speak(first, g, () => clientTurn(g), c, () => push({ role: "qorgan", text: first }));
    });
  };

  const opening = (lang: Lang) => {
    const cached = openings.current[lang];
    if (cached) return cached;
    const p = loadOpening(lang).catch(() => null);
    openings.current[lang] = p;
    void p.then((c) => {
      if (!c) delete openings.current[lang]; // try again next time
    });
    return p;
  };

  const onMic = () => {
    const g = gen.current;
    tapping.current = true; // everything below runs inside this tap, so Safari lets recognition start
    try {
      if (phase === "idle" || phase === "done") start("live");
      else if (phase === "speaking") finishSpeech.current?.();
      else if (phase === "listening" && !runRef.current) recRef.current?.stop();
      else if (phase === "await") {
        liveRef.current = true;
        listen(g);
      }
    } finally {
      tapping.current = false;
    }
  };

  const onSend = (e: FormEvent) => {
    e.preventDefault();
    if (phase === "idle" || phase === "done") {
      if (typed.trim().length >= 2) {
        const answer = typed;
        start("text");
        pending.current = answer; // the opening question plays first, then this answer goes as the reply
        setTyped(answer);
      }
      return;
    }
    if (phase !== "await" && !(phase === "listening" && !runRef.current)) return;
    submit(typed, gen.current);
  };

  const chooseLang = (l: Lang) => {
    if (l === langRef.current) return;
    reset();
    langRef.current = l;
    setLang(l);
  };

  // cleanup on unmount
  useEffect(
    () => () => {
      gen.current++;
      timers.current.forEach((id) => window.clearTimeout(id));
      stopListening();
      closeMic();
      synth()?.cancel();
      player.current?.el.pause();
      void playerCtx.current?.close();
    },
    [],
  );

  // load the opening question's voice ahead, so the first words come at once
  useEffect(() => {
    void opening(lang);
    // `opening` only reads refs and the loader
  }, [lang]);

  // voices load asynchronously in Chrome
  useEffect(() => {
    const s = synth();
    if (!s) return;
    s.getVoices();
    const prime = () => s.getVoices();
    s.addEventListener?.("voiceschanged", prime);
    return () => s.removeEventListener?.("voiceschanged", prime);
  }, []);

  // risk counts up to the new value
  useEffect(() => {
    const target = reply?.risk ?? 0;
    if (reduced) {
      setShownRisk(target);
      return;
    }
    let raf = 0;
    const from = shownRisk;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 650);
      const eased = 1 - Math.pow(1 - k, 3);
      setShownRisk(Math.round(from + (target - from) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // shownRisk is the animation's own output: only a new reply starts it
  }, [reply, reduced]);

  // keep the newest line in view inside the log (the page itself does not move)
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, draft, phase]);

  // waveform + spoken-word highlight, one animation frame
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
    let bars: number[] = [];
    let raf = 0;
    let lastChars = -1;
    let meter = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const p = phaseRef.current;
      const tt = now / 1000;

      const pl = player.current;
      const playing = Boolean(pl && !pl.el.paused && speech.current.audio);
      if (p === "speaking") {
        const sp = speech.current;
        let chars: number;
        if (playing && pl) {
          const t = pl.el.currentTime + 0.04;
          chars = 0;
          if (sp.ends.length) {
            for (const e of sp.ends) if (e.at <= t) chars = e.end;
          } else chars = Math.min(sp.len, t * sp.rate);
        } else chars = Math.min(sp.len, sp.boundaries ? sp.chars : ((now - sp.start) / 1000) * sp.rate);
        const q = Math.floor(chars / 3);
        if (q !== lastChars) {
          lastChars = q;
          setSpoken(chars);
        }
      } else lastChars = -1;

      let level = 0;
      if (p === "listening") {
        const m = mic.current;
        if (m) {
          m.an.getFloatTimeDomainData(m.buf);
          let sum = 0;
          for (let i = 0; i < m.buf.length; i++) sum += m.buf[i] * m.buf[i];
          meter += (Math.min(1, Math.sqrt(sum / m.buf.length) * 7) - meter) * 0.35;
          level = Math.max(meter, pulse.current * 0.55);
        } else level = 0.15 + pulse.current * 0.6;
      } else if (p === "speaking") {
        if (playing && pl?.an) {
          pl.an.getFloatTimeDomainData(pl.buf);
          let sum = 0;
          for (let i = 0; i < pl.buf.length; i++) sum += pl.buf[i] * pl.buf[i];
          meter += (Math.min(1, Math.sqrt(sum / pl.buf.length) * 5) - meter) * 0.4;
          level = meter;
        } else level = speech.current.boundaries ? 0.3 + pulse.current * 0.6 : 0.45 + 0.3 * Math.abs(Math.sin(tt * 7.1) * Math.sin(tt * 2.3));
      }
      pulse.current *= 0.9;

      const n = Math.max(18, Math.floor(w / (7 * dpr)));
      if (bars.length !== n) bars = new Array(n).fill(0);
      ctx.clearRect(0, 0, w, h);
      const stage = reply?.stage;
      ctx.fillStyle =
        p === "listening" ? "#f2f2f2" : p === "speaking" ? "#a9dcff" : p === "done" && stage === "hold" ? "#ff6f91" : p === "done" && stage === "clear" ? "#7ad9a4" : "#8a8a8a";
      const gap = 3 * dpr;
      const bw = (w - gap * (n - 1)) / n;
      if (bw <= 0) return; // hidden or not measured yet: nothing to draw
      for (let i = 0; i < n; i++) {
        let target: number;
        if (p === "thinking") target = reduced ? 0.12 : 0.06 + 0.22 * Math.max(0, Math.sin(i * 0.32 - tt * 5.5)) ** 3;
        else {
          const c = (i - (n - 1) / 2) / (n * 0.3);
          const shape = 0.22 + 0.78 * Math.exp(-c * c);
          const wobble = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(tt * 7.3 + i * 1.31) * Math.cos(tt * 4.1 + i * 0.57);
          target = level * shape * wobble;
        }
        bars[i] += (target - bars[i]) * (target > bars[i] ? 0.5 : 0.16);
        const bh = Math.max(2 * dpr, bars[i] * h * 0.94);
        const x = i * (bw + gap);
        ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, bars[i] * 2.4);
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, (h - bh) / 2, bw, bh, Math.max(0, Math.min(bw, bh) / 2));
        else ctx.rect(x, (h - bh) / 2, bw, bh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [reduced, reply]);

  const lastQorgan = turns.reduce((acc, t, i) => (t.role === "qorgan" ? i : acc), -1);
  const who = run ? RUNS[run].who : "Вы";
  const stage = reply?.stage;
  const decided = phase === "done" && stage && stage !== "ask";
  const heard = new Set(reply?.techniques ?? []);
  const level = shownRisk >= 70 ? "high" : shownRisk >= 40 ? "mid" : "low";
  const clientTurnOpen = phase === "await" || (phase === "listening" && !run);
  const busy = phase === "thinking";

  const words = (text: string, upTo: number) => {
    let pos = 0;
    return text.split(" ").map((wd, i) => {
      const on = pos < upTo;
      pos += wd.length + 1;
      return (
        <span key={i} className={"va-w" + (on ? " on" : "")}>
          {wd}{" "}
        </span>
      );
    });
  };

  const pill =
    decided && stage === "hold" ? "Задержан до звонка специалиста" : decided && stage === "clear" ? "Перевод отправлен" : "Перевод на паузе";

  return (
    <div className="va" data-phase={phase} data-stage={decided ? stage : "open"}>
      <style>{CSS}</style>

      <div className="va-phone">
        <div className="va-top">
          <span className="va-pill">
            <i aria-hidden="true" />
            {pill}
          </span>
          <span className="va-call">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1Z" fill="currentColor" />
            </svg>
            Идёт звонок
          </span>
        </div>
        <div className="va-sum">{amount}</div>
        <div className="va-to">{recipient}</div>

        <ol ref={logRef} className="va-log" aria-live="polite" aria-label="Разговор с Qorgan">
          {turns.length === 0 ? (
            <li className="va-empty">Qorgan задаст вопрос голосом. Отвечайте вслух, как ответили бы в приложении банка.</li>
          ) : null}
          {turns.map((t, i) => (
            <li key={i} className={"va-b va-" + t.role}>
              <b>{t.role === "qorgan" ? "Qorgan" : who}</b>
              <span lang={lang}>{t.role === "qorgan" && i === lastQorgan && phase === "speaking" ? words(t.text, spoken) : t.text}</span>
            </li>
          ))}
          {draft ? (
            <li className="va-b va-client va-live">
              <b>{who}</b>
              <span lang={lang}>
                {draft}
                <i className="va-caret" aria-hidden="true" />
              </span>
            </li>
          ) : null}
          {busy ? (
            <li className="va-b va-qorgan va-dots" aria-label="Qorgan думает">
              <b>Qorgan</b>
              <span>
                <i />
                <i />
                <i />
              </span>
            </li>
          ) : null}
        </ol>

        {decided ? (
          <div className={"va-decision va-d-" + stage} role="status">
            <b>{stage === "hold" ? "Перевод задержан" : "Перевод отправлен"}</b>
            <span>
              {stage === "hold"
                ? "Деньги на вашем счёте. Специалист банка перезвонит с официального номера в течение 15 минут."
                : `${amount} · ${recipient}`}
            </span>
          </div>
        ) : null}

        <canvas ref={canvasRef} className="va-wave" aria-hidden="true" />

        <div className="va-ctrl">
          <div className="va-lang" role="group" aria-label="Язык разговора">
            {(["ru", "kk"] as const).map((l) => (
              <button key={l} type="button" className={lang === l ? "on" : ""} aria-pressed={lang === l} onClick={() => chooseLang(l)}>
                {l === "ru" ? "RU" : "KZ"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={"va-mic" + (phase === "listening" && !run ? " rec" : "")}
            onClick={onMic}
            disabled={busy || (phase === "listening" && Boolean(run))}
            aria-label={
              phase === "idle" || phase === "done"
                ? "Начать разговор"
                : phase === "speaking"
                  ? "Перебить и ответить"
                  : phase === "listening"
                    ? "Закончить ответ"
                    : "Ответить голосом"
            }
          >
            {phase === "listening" && !run ? (
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
              </svg>
            ) : phase === "done" ? (
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={"va-voice" + (voiceOn ? " on" : "")}
            onClick={() => {
              voiceRef.current = !voiceOn;
              setVoiceOn(!voiceOn);
              if (voiceOn && phaseRef.current === "speaking") finishSpeech.current?.();
            }}
            aria-pressed={voiceOn}
            aria-label={voiceOn ? "Выключить голос Qorgan" : "Включить голос Qorgan"}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
              {voiceOn ? (
                <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              ) : (
                <path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
        <p className={"va-status" + (error ? " err" : "")} role="status">
          {error ??
            (noVoice && phase === "speaking"
              ? "Голос для этого языка не установлен — ответ на экране"
              : phase === "listening" && run
                ? `${RUNS[run].who} отвечает…`
                : STATUS[phase])}
        </p>

        <form className="va-form" onSubmit={onSend}>
          <label className="va-sr" htmlFor="va-input">
            Ответ текстом
          </label>
          <input
            id="va-input"
            ref={inputRef}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              if (phase === "listening" && !run) {
                // typing takes the turn from the microphone
                stopListening();
                setDraft("");
                setPhaseBoth("await");
              }
            }}
            placeholder={clientTurnOpen || phase === "idle" || phase === "done" ? "Или напишите ответ" : "Отвечает Qorgan…"}
            disabled={!(clientTurnOpen || phase === "idle" || phase === "done")}
            maxLength={600}
            autoComplete="off"
            lang={lang}
          />
          <button type="submit" aria-label="Отправить ответ" disabled={typed.trim().length < 2 || !(clientTurnOpen || phase === "idle" || phase === "done")}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
      </div>

      <div className="va-side">
        <div className="va-runs">
          <span>Без микрофона — сыграть разговор целиком:</span>
          <div>
            {(Object.keys(RUNS) as Run[]).map((r) => (
              <button key={r} type="button" className={"va-run" + (run === r && phase !== "done" && phase !== "idle" ? " on" : "")} onClick={() => start(r)}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path d="M8 5.5v13l10.5-6.5Z" fill="currentColor" />
                </svg>
                {RUNS[r].button}
              </button>
            ))}
          </div>
        </div>

        <div className={"va-panel" + (busy ? " busy" : "")} data-level={reply ? level : "none"}>
          <div className="va-ph">
            <span>Экран аналитика банка</span>
            <em data-mode={reply?.ai_mode ?? "none"}>{source(reply)}</em>
          </div>

          <div className="va-risk">
            <div className="va-risk-n">
              <b>{shownRisk}</b>
              <span>/100</span>
            </div>
            <div className="va-risk-k">
              <span>риск перевода под диктовку</span>
              <strong>{!reply ? "ждём ответ клиента" : stage === "hold" ? "задержать" : stage === "clear" ? "отправить" : "уточнить"}</strong>
            </div>
            <div className="va-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${(reply?.risk ?? 0) / 100})` }} />
            </div>
          </div>

          <div className="va-title">{reply ? reply.title : "Схема пока не видна"}</div>

          <div className="va-legend-h">
            <span>Приёмы давления в словах клиента</span>
            <b>
              {heard.size} / {KEYS.length}
            </b>
          </div>
          <ul className="va-chips" aria-label="Приёмы давления">
            {KEYS.map((k) => (
              <li key={k} className={"va-chip" + (heard.has(k) ? " on" : "")} style={vars({ "--c": TECH[LABEL[k]] ?? "#fff" })}>
                <i aria-hidden="true" />
                {LABEL[k]}
              </li>
            ))}
          </ul>

          <ul className="va-ev" aria-label="Слова клиента, по которым видна схема">
            {reply && reply.evidence.length ? (
              reply.evidence.map((e) => <li key={e}>«{e}»</li>)
            ) : (
              <li className="va-ev-empty">Здесь появятся слова клиента, по которым Claude узнаёт схему.</li>
            )}
          </ul>

          {reply ? <p className="va-note">{reply.analyst_note}</p> : null}

          <p className="va-rule">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M12 3 5 6v5.5c0 4.2 3 8 7 9.5 4-1.5 7-5.3 7-9.5V6Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
            Разговор ведёт Claude, но отпустить деньги он не может, если клиент сказал «безопасный счёт» или «никому не говорить»: тогда перевод задерживают правила банка.
          </p>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.va{display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:20px;margin-top:38px;text-align:left}
.va-phone{display:flex;flex-direction:column;padding:20px 20px 18px;border-radius:30px;background:linear-gradient(180deg,#161616,#0c0c0c);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),inset 0 1px 0 rgba(255,255,255,.06),0 30px 80px rgba(0,0,0,.45)}
.va-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.va-pill{display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 12px;border-radius:999px;font-size:12.5px;color:#d6d6d6;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.va-pill i{width:7px;height:7px;border-radius:50%;background:#ffc463;box-shadow:0 0 10px #ffc463}
.va[data-stage="hold"] .va-pill i{background:#ff6f91;box-shadow:0 0 10px #ff6f91}
.va[data-stage="clear"] .va-pill i{background:#7ad9a4;box-shadow:0 0 10px #7ad9a4}
.va-call{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#8d8d8d}
.va-sum{margin-top:18px;font-size:34px;font-weight:600;letter-spacing:-.03em;color:#f2f2f2;font-variant-numeric:tabular-nums}
.va-to{margin-top:2px;font-size:13px;color:#8d8d8d}

.va-log{display:flex;flex-direction:column;gap:8px;height:280px;margin:16px 0 0;padding:2px 2px 6px;list-style:none;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.15) transparent}
.va-empty{margin:auto 8px;font-size:14px;line-height:1.5;color:#8d8d8d;text-align:center}
.va-b{max-width:88%;padding:9px 12px;border-radius:14px;font-size:14.5px;line-height:1.45;color:#e2e2e2;animation:va-in .35s cubic-bezier(.22,1,.36,1)}
.va-b b{display:block;margin-bottom:2px;font-size:11.5px;font-weight:600;letter-spacing:.04em;color:#8d8d8d}
.va-qorgan{align-self:flex-start;background:rgba(169,220,255,.07);box-shadow:inset 0 0 0 1px rgba(169,220,255,.16)}
.va-qorgan b{color:#a9dcff}
.va-client{align-self:flex-end;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.09)}
.va-live{opacity:.92}
.va-w{color:rgba(255,255,255,.3);transition:color .15s ease}
.va-w.on{color:#f0f8ff}
.va-caret{display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;background:#f2f2f2;animation:va-blink 1s steps(2) infinite}
.va-dots span{display:inline-flex;gap:4px;padding:4px 0}
.va-dots span i{width:6px;height:6px;border-radius:50%;background:#a9dcff;animation:va-dot 1.1s ease-in-out infinite}
.va-dots span i:nth-child(2){animation-delay:.15s}
.va-dots span i:nth-child(3){animation-delay:.3s}
@keyframes va-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes va-blink{50%{opacity:0}}
@keyframes va-dot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-3px)}}

.va-decision{display:grid;gap:3px;margin-top:10px;padding:11px 13px;border-radius:14px;font-size:13.5px;line-height:1.45;color:#cfcfcf;animation:va-in .4s cubic-bezier(.22,1,.36,1)}
.va-decision b{font-size:15px;color:#f4f4f4}
.va-d-hold{background:rgba(255,111,145,.08);box-shadow:inset 0 0 0 1px rgba(255,111,145,.35)}
.va-d-clear{background:rgba(122,217,164,.07);box-shadow:inset 0 0 0 1px rgba(122,217,164,.3)}

.va-wave{display:block;width:100%;height:64px;margin-top:10px}
.va-ctrl{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:6px}
.va-ctrl button{display:grid;place-items:center;color:#d8d8d8;transition:transform .2s cubic-bezier(.22,1,.36,1),background-color .2s ease,color .2s ease}
.va-ctrl button:active:not(:disabled){transform:scale(.94)}
.va-ctrl button:disabled{opacity:.4;cursor:default}
.va-lang{display:flex;padding:3px;border-radius:12px;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.va-lang button{width:44px;height:44px;border-radius:9px;font-size:13px;font-weight:600;letter-spacing:.04em;color:#8d8d8d}
.va-lang button.on{color:#101010;background:#e9e9e9}
.va-mic{width:66px;height:66px;border-radius:50%;color:#101010!important;background:linear-gradient(200deg,#fff 15%,#8a8a8a 100%);box-shadow:inset -4px 4px 10px rgba(255,255,255,.55),0 10px 30px rgba(0,0,0,.45)}
.va-mic.rec{background:linear-gradient(200deg,#ffd0da 10%,#ff6f91 100%);box-shadow:0 0 0 6px rgba(255,111,145,.15),0 10px 30px rgba(255,111,145,.25);animation:va-ring 1.6s ease-out infinite}
.va[data-phase="await"] .va-mic{animation:va-wait 1.8s ease-out infinite}
@keyframes va-wait{0%{box-shadow:0 0 0 0 rgba(169,220,255,.45),0 10px 30px rgba(0,0,0,.45)}100%{box-shadow:0 0 0 16px rgba(169,220,255,0),0 10px 30px rgba(0,0,0,.45)}}
@keyframes va-ring{0%{box-shadow:0 0 0 0 rgba(255,111,145,.35),0 10px 30px rgba(255,111,145,.25)}100%{box-shadow:0 0 0 14px rgba(255,111,145,0),0 10px 30px rgba(255,111,145,.25)}}
.va-voice{width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.va-voice.on{color:#a9dcff}
.va-voice:hover,.va-lang button:not(.on):hover{background:rgba(255,255,255,.1)}
.va-status{min-height:20px;margin:10px 0 0;font-size:13px;line-height:1.45;color:#8d8d8d;text-align:center}
.va-status.err{color:#ffc463}
.va-form{display:flex;gap:8px;margin-top:10px}
.va-form input{flex:1;min-width:0;height:44px;padding:0 14px;border-radius:12px;font-size:15px;color:#f2f2f2;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1);border:0;outline:none}
.va-form input::placeholder{color:#7a7a7a}
.va-form input:focus-visible{box-shadow:inset 0 0 0 1px rgba(169,220,255,.6)}
.va-form input:disabled{opacity:.55}
.va-form button{display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:#101010;background:#e9e9e9;transition:opacity .2s ease}
.va-form button:disabled{opacity:.3}
.va-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.va button:focus-visible{outline:2px solid #a9dcff;outline-offset:3px}

.va-side{display:flex;flex-direction:column;gap:14px;min-width:0}
.va-runs{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-radius:16px;background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.va-runs>span{font-size:13px;color:#8d8d8d}
.va-runs>div{display:flex;flex-wrap:wrap;gap:8px}
.va-run{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 16px 0 13px;border-radius:12px;font-size:14px;font-weight:500;color:#e6e6e6;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1);transition:background-color .2s ease,transform .2s cubic-bezier(.22,1,.36,1)}
.va-run:hover{background:rgba(255,255,255,.11)}
.va-run:active{transform:scale(.97)}
.va-run.on{color:#101010;background:#a9dcff}

.va-panel{position:relative;display:flex;flex-direction:column;gap:14px;padding:22px 24px 22px;border-radius:22px;background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);overflow:hidden}
.va-panel.busy::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#a9dcff,transparent);transform:translateX(-100%);animation:va-scan 1.1s ease-in-out infinite}
@keyframes va-scan{to{transform:translateX(100%)}}
.va-ph{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7d7d7d}
.va-ph em{font-style:normal;font-size:12px;font-weight:500;letter-spacing:0;text-transform:none;padding:4px 9px;border-radius:7px;color:#cfe9ff;background:rgba(169,220,255,.08);box-shadow:inset 0 0 0 1px rgba(169,220,255,.2)}
.va-ph em[data-mode="mock"],.va-ph em[data-mode="fallback"]{color:#ffd896;background:rgba(255,196,99,.08);box-shadow:inset 0 0 0 1px rgba(255,196,99,.25)}
.va-ph em[data-mode="none"]{color:#8d8d8d;background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.va-risk{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:end;gap:6px 16px}
.va-risk-n{display:flex;align-items:baseline;gap:4px}
.va-risk-n b{font-size:56px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#f2f2f2;font-variant-numeric:tabular-nums}
.va-risk-n span{font-size:15px;color:#7d7d7d}
.va-panel[data-level="high"] .va-risk-n b{color:#ff8fa8}
.va-panel[data-level="mid"] .va-risk-n b{color:#ffd896}
.va-panel[data-level="low"] .va-risk-n b{color:#9be5bc}
.va-risk-k{display:grid;gap:2px;padding-bottom:6px;font-size:13px;color:#8d8d8d}
.va-risk-k strong{font-size:15px;font-weight:600;color:#e9e9e9}
.va-bar{grid-column:1/-1;height:6px;border-radius:6px;background:rgba(255,255,255,.07);overflow:hidden}
.va-bar i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#7ad9a4,#ffc463 55%,#ff6f91);transform-origin:0 50%;transition:transform .65s cubic-bezier(.22,1,.36,1)}
.va-title{font-size:19px;font-weight:600;line-height:1.3;letter-spacing:-.02em;color:#f2f2f2}
.va-legend-h{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:#8d8d8d}
.va-legend-h b{font-weight:600;color:#e6e6e6;font-variant-numeric:tabular-nums}
.va-chips{display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 0;padding:0;list-style:none}
.va-chip{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 11px 0 9px;border-radius:8px;font-size:12.5px;color:#8a8a8a;background:rgba(255,255,255,.035);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);transition:color .3s ease,background-color .3s ease,box-shadow .3s ease}
.va-chip i{width:7px;height:7px;border-radius:2px;background:var(--c);opacity:.35;transition:opacity .3s ease}
.va-chip.on{color:#f2f2f2;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.va-chip.on i{opacity:1;box-shadow:0 0 10px var(--c)}
.va-ev{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.va-ev li{padding:8px 12px;border-left:2px solid rgba(169,220,255,.45);border-radius:0 10px 10px 0;font-size:14.5px;line-height:1.45;color:#e2e2e2;background:rgba(255,255,255,.03);animation:va-in .35s cubic-bezier(.22,1,.36,1)}
.va-ev li.va-ev-empty{border-left-color:rgba(255,255,255,.12);color:#7d7d7d}
.va-note{margin:0;font-size:13.5px;line-height:1.55;color:#a9a9a9}
.va-rule{display:flex;gap:8px;margin:2px 0 0;padding-top:14px;border-top:1px solid rgba(255,255,255,.07);font-size:13px;line-height:1.5;color:#8d8d8d}
.va-rule svg{flex:none;margin-top:2px;color:#a9dcff}

@media (max-width:860px){
.va{grid-template-columns:minmax(0,1fr)}
.va-phone{padding:18px 16px 16px;border-radius:26px}
.va-sum{font-size:28px}
.va-log{height:250px}
.va-panel{padding:18px 16px}
.va-risk-n b{font-size:46px}
.va-runs{flex-direction:column;align-items:stretch}
.va-runs>div{display:grid;grid-template-columns:1fr 1fr}
.va-run{justify-content:center;padding:0 10px}
}
@media (prefers-reduced-motion:reduce){
.va *{animation:none!important;transition:none!important}
}
`;
