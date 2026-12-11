// Voice plumbing for the training call: play a neural clip from the server (browser voice as fallback),
// listen with the Web Speech API, and a phone ring made with WebAudio.
import type { SpeechClip } from "./api";

export type Lang = "ru" | "kk";

export interface Playback {
  /** Stops the sound and calls `onEnd` (once). */
  skip(): void;
  /** Stops the sound without calling anything. */
  cancel(): void;
  /** Loudness 0..1 for a waveform. */
  level(): number;
}

const synth = (): SpeechSynthesis | null => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

let ctx: AudioContext | null = null;
let el: HTMLAudioElement | null = null;
let analyser: AnalyserNode | null = null;
const buf = new Float32Array(1024);

/** Must be called inside a click: browsers unlock audio only on a gesture. */
export function unlockAudio(): void {
  if (!el) {
    el = new Audio();
    el.preload = "auto";
    try {
      ctx = new AudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaElementSource(el).connect(analyser);
      analyser.connect(ctx.destination);
    } catch {
      analyser = null;
    }
  }
  void ctx?.resume();
}

/** Says `line`: the server's clip when it starts within 6 s, else the browser's own voice, else silence timed to read. */
export function playLine(line: string, clip: SpeechClip | null, lang: Lang, voiceOn: boolean, onStart: () => void, onEnd: () => void): Playback {
  let started = false;
  let done = false;
  let browser = false;
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
  const begin = () => {
    if (started || done) return;
    started = true;
    onStart();
  };
  const stop = () => {
    timers.forEach((t) => window.clearTimeout(t));
    if (el) {
      el.onplaying = el.onended = el.onerror = null;
      el.pause();
    }
    if (browser) synth()?.cancel();
  };
  const end = () => {
    if (done) return;
    begin();
    done = true;
    stop();
    onEnd();
  };
  const own = () => {
    if (done || started) return;
    if (el) {
      el.onplaying = el.onended = el.onerror = null;
      el.pause();
    }
    const s = voiceOn ? synth() : null;
    const voice = s?.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang === "kk" ? "kk" : "ru"));
    begin();
    if (!s || !voice) {
      later(end, 600 + line.length * 45);
      return;
    }
    browser = true;
    const u = new SpeechSynthesisUtterance(line);
    u.voice = voice;
    u.lang = voice.lang;
    u.pitch = 0.8;
    u.onend = end;
    u.onerror = end;
    s.cancel();
    s.speak(u);
    later(end, 2500 + line.length * 95);
  };

  if (!voiceOn || !clip || !el) own();
  else {
    el.onplaying = () => {
      begin();
      later(end, 3000 + line.length * 100); // a stalled stream must not hang the call
    };
    el.onended = end;
    el.onerror = () => (started ? end() : own());
    el.src = clip.url;
    el.play().catch(() => own());
    later(() => !started && own(), 6000);
  }

  return {
    skip: end,
    cancel: () => {
      done = true;
      stop();
    },
    level: () => {
      if (done || !started) return 0;
      if (analyser && el && !el.paused) {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        return Math.min(1, Math.sqrt(sum / buf.length) * 5);
      }
      const t = performance.now() / 1000;
      return 0.4 + 0.3 * Math.abs(Math.sin(t * 7.1) * Math.sin(t * 2.3));
    },
  };
}

// --- speech recognition (not in TypeScript's DOM lib; Chrome and Safari ship it prefixed)
interface SRResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { readonly resultIndex: number; readonly results: { readonly length: number; readonly [i: number]: SRResult } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const ctor = (): (new () => Recognition) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const canListen = (): boolean => ctor() !== null;

/** Safari runs speech recognition only from a tap and gives one phrase per start. */
const SAFARI = typeof navigator !== "undefined" && /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);

export interface Listening {
  /** Finish now and deliver what was heard. */
  stop(): void;
  abort(): void;
}

/** One spoken answer: a 1.6 s pause ends it. `onDone` gets "" when nothing was heard. */
export function listen(lang: Lang, onText: (text: string) => void, onDone: (text: string, error: string | null) => void): Listening | null {
  const Ctor = ctor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = lang === "kk" ? "kk-KZ" : "ru-RU";
  rec.continuous = !SAFARI; // Safari: one phrase per tap
  rec.interimResults = true;
  let final = "";
  let interim = "";
  let error: string | null = null;
  let silence = 0;
  const arm = (ms: number) => {
    window.clearTimeout(silence);
    silence = window.setTimeout(() => rec.stop(), ms);
  };
  rec.onresult = (e) => {
    interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) final += r[0].transcript + " ";
      else interim += r[0].transcript;
    }
    onText((final + interim).trim());
    arm(1600);
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed")
      error = SAFARI
        ? "Нет доступа к распознаванию речи: разрешите микрофон для сайта и включите Диктовку в macOS (Клавиатура → Диктовка)."
        : "Нет доступа к микрофону: разрешите его в адресной строке браузера.";
    else if (e.error === "audio-capture") error = "Микрофон не найден или занят другой программой.";
    else if (e.error === "network") error = "Распознаванию речи нужен интернет. Нажмите готовый ответ.";
    else if (e.error === "language-not-supported") error = "Браузер не распознаёт этот язык. Нажмите готовый ответ.";
    else if (e.error === "no-speech") error = "Не услышали голос. Говорите ближе к микрофону.";
  };
  rec.onend = () => {
    window.clearTimeout(silence);
    const said = (final + interim).trim();
    onDone(said, said ? null : error ?? "Не расслышали. Нажмите на микрофон и скажите ещё раз.");
  };
  try {
    rec.start();
    arm(8000);
  } catch {
    return null;
  }
  return {
    stop: () => rec.stop(),
    abort: () => {
      window.clearTimeout(silence);
      rec.onend = rec.onresult = rec.onerror = null;
      rec.abort();
    },
  };
}

/** A phone ringing: returns the function that stops it. Call inside a click. */
export function ring(): () => void {
  let audio: AudioContext | null = null;
  let timer = 0;
  try {
    audio = new AudioContext();
    const burst = () => {
      if (!audio) return;
      const t = audio.currentTime;
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0, t);
      for (const at of [0, 0.45]) {
        gain.gain.setTargetAtTime(0.12, t + at, 0.02);
        gain.gain.setTargetAtTime(0, t + at + 0.34, 0.03);
      }
      gain.connect(audio.destination);
      for (const f of [440, 480]) {
        const o = audio.createOscillator();
        o.frequency.value = f;
        o.connect(gain);
        o.start(t);
        o.stop(t + 1);
      }
      navigator.vibrate?.([350, 120, 350]);
    };
    burst();
    timer = window.setInterval(burst, 2200);
  } catch {
    /* no sound: the screen still rings */
  }
  return () => {
    window.clearInterval(timer);
    navigator.vibrate?.(0);
    void audio?.close();
    audio = null;
  };
}
