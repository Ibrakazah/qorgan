/*
 * The first screen of "Mosaic Prompt" by Kedhareswer Naidu (MIT, https://kedhar.pages.dev): WebGL mosaic sky,
 * pixel headline and composer, taken from the template source. Qorgan changes: Cyrillic pixel glyphs, Russian
 * texts, and the composer sends the story to `onCheck` instead of faking a build.
 */
import * as React from "react";
import GlyphMoundVoiceInput from "./glyph-mound-voice-input";
import { canListen, listen, type Listening } from "../../lib/speech";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export type MosaicIcon = "spark" | "eye" | "code" | "chat" | "phone" | "rocket" | "window" | "bars" | "game" | "bolt";

export interface MosaicChannel {
  label: string;
  icon: MosaicIcon;
  /** Passed to the check: a call in progress weighs more than a message. */
  onCall: boolean;
}

export interface MosaicVerdict {
  verdict: "hold" | "attention" | "clear";
  title: string;
  advice: string;
  ai_mode: "rules" | "llm";
  /** What in the story gave the scheme away, in plain words. */
  signals?: string[];
  /** 0–1: how sure the model is. */
  confidence?: number;
}

export interface MosaicHeroProps {
  headline: string[];
  /** Example stories the placeholder types out, one after another. */
  prompts: string[];
  channels: MosaicChannel[];
  onCheck: (text: string, onCall: boolean) => Promise<MosaicVerdict>;
  demoHref: string;
  /** The arrow at the bottom of the screen. */
  onMore: () => void;
  note: string;
  /** Height of the screen. Must be a definite length. */
  height?: string;
}

// #region pixel-font
/** Rows top to bottom, `#` lit. Capitals are 7 rows; lowercase descends into row 8. */
const GLYPHS: { [ch: string]: string } = {
  A: ".###./#...#/#...#/#####/#...#/#...#/#...#",
  B: "####./#...#/#...#/####./#...#/#...#/####.",
  C: ".###./#...#/#..../#..../#..../#...#/.###.",
  D: "####./#...#/#...#/#...#/#...#/#...#/####.",
  E: "#####/#..../#..../####./#..../#..../#####",
  F: "#####/#..../#..../####./#..../#..../#....",
  G: ".###./#...#/#..../#.###/#...#/#...#/.####",
  H: "#...#/#...#/#...#/#####/#...#/#...#/#...#",
  I: "###/.#./.#./.#./.#./.#./###",
  J: "..###/...#./...#./...#./...#./#..#./.##..",
  K: "#...#/#..#./#.#../##.../#.#../#..#./#...#",
  L: "#..../#..../#..../#..../#..../#..../#####",
  M: "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#",
  N: "#...#/##..#/#.#.#/#..##/#...#/#...#/#...#",
  O: ".###./#...#/#...#/#...#/#...#/#...#/.###.",
  P: "####./#...#/#...#/####./#..../#..../#....",
  Q: ".###./#...#/#...#/#...#/#.#.#/#..#./.##.#",
  R: "####./#...#/#...#/####./#.#../#..#./#...#",
  S: ".####/#..../#..../.###./....#/....#/####.",
  T: "#####/..#../..#../..#../..#../..#../..#..",
  U: "#...#/#...#/#...#/#...#/#...#/#...#/.###.",
  V: "#...#/#...#/#...#/#...#/#...#/.#.#./..#..",
  W: "#...#/#...#/#...#/#.#.#/#.#.#/#.#.#/.#.#.",
  X: "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
  Y: "#...#/#...#/.#.#./..#../..#../..#../..#..",
  Z: "#####/....#/...#./..#../.#.../#..../#####",
  a: "...../...../.###./....#/.####/#...#/.####",
  b: "#..../#..../####./#...#/#...#/#...#/####.",
  c: "..../..../.###/#.../#.../#.../.###",
  d: "....#/....#/.####/#...#/#...#/#...#/.####",
  e: "...../...../.###./#...#/#####/#..../.###.",
  f: ".##/#../###/#../#../#../#..",
  g: "...../...../.####/#...#/#...#/.####/....#/.###.",
  h: "#..../#..../####./#...#/#...#/#...#/#...#",
  i: "#/./#/#/#/#/#",
  j: "..#/.../..#/..#/..#/..#/..#/##.",
  k: "#.../#.../#..#/#.#./##../#.#./#..#",
  l: "#./#./#./#./#./#./.#",
  m: "...../...../##.#./#.#.#/#.#.#/#...#/#...#",
  n: "...../...../####./#...#/#...#/#...#/#...#",
  o: "...../...../.###./#...#/#...#/#...#/.###.",
  p: "...../...../####./#...#/#...#/####./#..../#....",
  q: "...../...../.####/#...#/#...#/.####/....#/....#",
  r: "..../..../#.##/##../#.../#.../#...",
  s: "...../...../.####/#..../.###./....#/####.",
  t: ".#../.#../####/.#../.#../.#../..##",
  u: "...../...../#...#/#...#/#...#/#...#/.####",
  v: "...../...../#...#/#...#/#...#/.#.#./..#..",
  w: "...../...../#...#/#...#/#.#.#/#.#.#/.#.#.",
  x: "...../...../#...#/.#.#./..#../.#.#./#...#",
  y: "...../...../#...#/#...#/#...#/.####/....#/.###.",
  z: "...../...../#####/...#./..#../.#.../#####",
  "0": ".###./#...#/#..##/#.#.#/##..#/#...#/.###.",
  "1": "..#../.##../..#../..#../..#../..#../.###.",
  "2": ".###./#...#/....#/...#./..#../.#.../#####",
  "3": "####./....#/....#/.###./....#/....#/####.",
  "4": "...#./..##./.#.#./#..#./#####/...#./...#.",
  "5": "#####/#..../####./....#/....#/#...#/.###.",
  "6": ".###./#..../#..../####./#...#/#...#/.###.",
  "7": "#####/....#/...#./..#../.#.../.#.../.#...",
  "8": ".###./#...#/#...#/.###./#...#/#...#/.###.",
  "9": ".###./#...#/#...#/.####/....#/....#/.###.",
  ".": "././././././#",
  ",": "././././././#/#",
  "'": "#/#/././././.",
  "!": "#/#/#/#/#/./#",
  "?": ".###./#...#/....#/...#./..#../...../..#..",
  "-": ".../.../.../###/.../.../...",
  ":": "././#/././././#",
  "/": "....#/...#./...#./..#../.#.../.#.../#....",
  "&": ".##../#..#./#.#../.#.../#.#.#/#..#./.##.#",
  "$": "..#../.####/#.#../.###./..#.#/####./..#..",
  "+": "...../..#../..#../#####/..#../..#../.....",
  "%": "##..#/##.#./...#./..#../.#.../.#.##/#..##",
  // Cyrillic, added for Russian headlines
  "А": ".###./#...#/#...#/#####/#...#/#...#/#...#",
  "Б": "#####/#..../#..../####./#...#/#...#/####.",
  "В": "####./#...#/#...#/####./#...#/#...#/####.",
  "Г": "#####/#..../#..../#..../#..../#..../#....",
  "Д": "..##./.#.#./.#.#./.#.#./.#.#./#####/#...#",
  "Е": "#####/#..../#..../####./#..../#..../#####",
  "Ё": ".#.#./#####/#..../####./#..../#..../#####",
  "Ж": "#.#.#/#.#.#/.###./..#../.###./#.#.#/#.#.#",
  "З": ".###./#...#/....#/..##./....#/#...#/.###.",
  "И": "#...#/#...#/#..##/#.#.#/##..#/#...#/#...#",
  "Й": ".#.#./..#../#...#/#..##/#.#.#/##..#/#...#",
  "К": "#...#/#..#./#.#../##.../#.#../#..#./#...#",
  "Л": "..###/.#..#/.#..#/.#..#/.#..#/.#..#/#...#",
  "М": "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#",
  "Н": "#...#/#...#/#...#/#####/#...#/#...#/#...#",
  "О": ".###./#...#/#...#/#...#/#...#/#...#/.###.",
  "П": "#####/#...#/#...#/#...#/#...#/#...#/#...#",
  "Р": "####./#...#/#...#/####./#..../#..../#....",
  "С": ".###./#...#/#..../#..../#..../#...#/.###.",
  "Т": "#####/..#../..#../..#../..#../..#../..#..",
  "У": "#...#/#...#/#...#/.####/....#/#...#/.###.",
  "Ф": "..#../.###./#.#.#/#.#.#/#.#.#/.###./..#..",
  "Х": "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
  "Ц": "#..#./#..#./#..#./#..#./#..#./#####/....#",
  "Ч": "#...#/#...#/#...#/.####/....#/....#/....#",
  "Ш": "#.#.#/#.#.#/#.#.#/#.#.#/#.#.#/#.#.#/#####",
  "Щ": "#.#.#./#.#.#./#.#.#./#.#.#./#.#.#./######/.....#",
  "Ъ": "##.../.#.../.#.../.###./.#..#/.#..#/.###.",
  "Ы": "#....#/#....#/#....#/###..#/#..#.#/#..#.#/###..#",
  "Ь": "#..../#..../#..../####./#...#/#...#/####.",
  "Э": ".###./#...#/....#/.####/....#/#...#/.###.",
  "Ю": "#..##./#.#..#/#.#..#/###..#/#.#..#/#.#..#/#..##.",
  "Я": ".####/#...#/#...#/.####/..#.#/.#..#/#...#",
  "а": "...../...../.###./....#/.####/#...#/.####",
  "б": "..##./.#.../####./#...#/#...#/#...#/.###.",
  "в": "...../...../####./#...#/####./#...#/####.",
  "г": "..../..../####/#.../#.../#.../#...",
  "д": "...../...../..##./.#.#./.#.#./#####/#...#",
  "е": "...../...../.###./#...#/#####/#..../.###.",
  "ё": ".#.#./...../.###./#...#/#####/#..../.###.",
  "ж": "...../...../#.#.#/.###./..#../.###./#.#.#",
  "з": "..../..../###./...#/.##./...#/###.",
  "и": "...../...../#...#/#..##/#.#.#/##..#/#...#",
  "й": ".#.#./..#../#...#/#..##/#.#.#/##..#/#...#",
  "к": "..../..../#..#/#.#./##../#.#./#..#",
  "л": "...../...../..###/.#..#/.#..#/.#..#/#...#",
  "м": "...../...../#...#/##.##/#.#.#/#...#/#...#",
  "н": "..../..../#..#/#..#/####/#..#/#..#",
  "о": "...../...../.###./#...#/#...#/#...#/.###.",
  "п": "..../..../####/#..#/#..#/#..#/#..#",
  "р": "...../...../####./#...#/#...#/####./#..../#....",
  "с": "..../..../.###/#.../#.../#.../.###",
  "т": "...../...../#####/..#../..#../..#../..#..",
  "у": "...../...../#...#/#...#/#...#/.####/....#/.###.",
  "ф": "..#../..#../.###./#.#.#/#.#.#/#.#.#/.###./..#..",
  "х": "...../...../#...#/.#.#./..#../.#.#./#...#",
  "ц": "...../...../#..#./#..#./#..#./#..#./#####/....#",
  "ч": "..../..../#..#/#..#/.###/...#/...#",
  "ш": "...../...../#.#.#/#.#.#/#.#.#/#.#.#/#####",
  "щ": "....../....../#.#.#./#.#.#./#.#.#./#.#.#./######/.....#",
  "ъ": "...../...../##.../.#.../.###./.#..#/.###.",
  "ы": "....../....../#....#/#....#/###..#/#..#.#/###..#",
  "ь": "..../..../#.../#.../###./#..#/###.",
  "э": "..../..../###./...#/.###/...#/###.",
  "ю": "...../...../#..#./#.#.#/###.#/#.#.#/#..#.",
  "я": "..../..../.###/#..#/.###/.#.#/#..#",
}

export type PixelGlyph = { x: number; w: number; cells: number[][] }

/** Lays a line of text out on the pixel grid: one cell per lit pixel, one blank column between glyphs, 3 columns for a space. Characters without a glyph fall back to their capital, then to a space. */
export function layoutPixels(text: string) {
  const glyphs: PixelGlyph[] = []
  let x = 0
  for (const ch of text) {
    const g = GLYPHS[ch] || GLYPHS[ch.toUpperCase()]
    if (!g) {
      x += 3
      continue
    }
    const rows = g.split("/")
    const w = Math.max(...rows.map((r) => r.length))
    const cells: number[][] = []
    rows.forEach((r, y) => {
      for (let i = 0; i < r.length; i++) if (r[i] === "#") cells.push([x + i, y])
    })
    glyphs.push({ x, w, cells })
    x += w + 1
  }
  return { width: Math.max(1, x - 1), height: 8, glyphs }
}
// #endregion pixel-font

const ICONS: { [k: string]: string } = {
  spark: "...#.../...#.../..###../#######/..###../...#.../...#...",
  eye: "......./..###../.#...#./#..#..#/.#...#./..###../.......",
  code: ".##.##./.#...#./#.....#/#.....#/#.....#/.#...#./.##.##.",
  chat: "#######/#.....#/#.#.#.#/#.....#/#######/.##..../.#.....",
  phone: ".#####./.#...#./.#...#./.#...#./.#####./.##.##./.#####.",
  rocket: "...#.../..###../..#.#../..###../.#####./#.###.#/..#.#..",
  window: "#######/#.#.#.#/#######/#.....#/#.....#/#.....#/#######",
  bars: "......#/....#.#/....#.#/..#.#.#/..#.#.#/#.#.#.#/#######",
  game: "...#.../...#.../..###../.#####./#######/#.#.#.#/#######",
  bolt: "....##./...##../..##.../.######/...##../..##.../.##....",
  check: "......./......#/.....#./#...#../.#.#.../..#..../.......",
  arrow: "...#.../..###../.#.#.#./#..#..#/...#.../...#.../...#...",
  down: "...#.../...#.../...#.../#..#..#/.#.#.#./..###../...#...",
  clip: "..###../.#...#./.#.#.#./.#.#.#./.#.#.#./.#...#./..###..",
}

// #region app-name
const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

function useReducedMotion() {
  const [reduced, setReduced] = React.useState(false)
  useIsoLayoutEffect(() => {
    if (typeof matchMedia !== "function") return
    const mq = matchMedia("(prefers-reduced-motion: reduce)")
    const on = () => setReduced(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  return reduced
}

function findScroller(el: HTMLElement): HTMLElement | Window {
  let p = el.parentElement
  while (p && p !== document.body && p !== document.documentElement) {
    const s = getComputedStyle(p)
    if (/(auto|scroll|overlay)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1) return p
    p = p.parentElement
  }
  return window
}

const VERT = "attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}"

const FRAG = `precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uMix;
uniform vec2 uPtr;
uniform float uPtrOn;
uniform vec3 uAccent;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
vec3 spectrum(float x){ return 0.5 + 0.5 * cos(6.28318 * (x + vec3(0.0, 0.33, 0.67))); }

/* Home: a mosaic of soft light, quantised into rounded tiles. */
vec3 mosaic(vec2 frag){
  float cell = max(uRes.y / 30.0, 9.0);
  vec2 id = floor(frag / cell);
  vec2 f = fract(frag / cell);
  vec2 p = (id + 0.5) * cell / uRes.y;
  float ax = uRes.x / uRes.y;
  float t = uTime * 0.07;
  vec2 l1 = vec2(ax * 0.5 + 0.38 * sin(t * 2.1), 0.56 + 0.14 * cos(t * 1.7));
  vec2 l2 = vec2(ax * 0.5 - 0.55 * cos(t * 1.3), 0.2 + 0.1 * sin(t * 2.3));
  vec2 l3 = vec2(ax * 0.5 + 0.62 * cos(t * 0.9 + 2.0), 0.86 + 0.08 * sin(t * 1.1));
  float L = 0.62 * exp(-2.6 * dot(p - l1, p - l1)) + 0.42 * exp(-3.8 * dot(p - l2, p - l2)) + 0.3 * exp(-5.0 * dot(p - l3, p - l3));
  L += uPtrOn * 0.5 * exp(-14.0 * dot(p - uPtr, p - uPtr));
  float n = fbm(p * 3.0 + vec2(t * 1.6, -t * 1.1));
  L *= 0.45 + n;
  float h = hash(id);
  L *= 0.8 + 0.28 * sin(uTime * (0.5 + h * 1.4) + h * 40.0);
  L = clamp(L, 0.0, 1.0);
  L = floor(L * 8.0 + h * 0.6) / 8.0;
  vec2 q = abs(f - 0.5);
  float tile = smoothstep(0.47, 0.41, max(q.x, q.y));
  vec3 cool = vec3(0.60, 0.70, 0.86);
  vec3 warm = vec3(0.96, 0.88, 0.78);
  vec3 col = mix(cool, warm, smoothstep(0.25, 0.75, n)) * L * 0.6;
  col = mix(col, uAccent * L * 0.75, 0.2 * L);
  col *= tile * (0.82 + 0.36 * f.y);
  return col + vec3(0.010, 0.010, 0.014);
}

/* Features: diagonal prismatic facets on slate blue. */
vec3 prism(vec2 frag){
  vec2 p = frag / uRes.y;
  float t = uTime * 0.05;
  vec3 col = mix(vec3(0.06, 0.08, 0.13), vec3(0.17, 0.22, 0.31), smoothstep(-0.2, 1.3, p.y + p.x * 0.15));
  float d = dot(p, normalize(vec2(1.0, -0.58)));
  float warp = fbm(vec2(d * 1.2 - t, p.y * 0.8 + t)) * 0.7;
  float bands = d * 2.6 + warp - t * 1.6;
  float s = fract(bands);
  float facet = smoothstep(0.0, 0.03, s) * (1.0 - smoothstep(0.03, 0.6, s));
  vec3 spec = spectrum(bands * 0.31 + p.y * 0.25 + t * 0.5);
  float beam = exp(-pow((d - (0.55 + 0.35 * sin(t * 2.0))) * 2.4, 2.0));
  col += spec * facet * (0.09 + 0.3 * beam);
  col += spec * beam * 0.06;
  float glint = pow(max(0.0, 1.0 - abs(s - 0.02) * 30.0), 3.0) * beam;
  col += vec3(0.9, 0.95, 1.0) * glint * 0.22;
  col += uAccent * 0.03;
  return col;
}

/* Pricing: flowing spectral silk on muted plum. */
vec3 waves(vec2 frag){
  vec2 p = frag / uRes.y;
  float t = uTime * 0.11;
  vec3 col = mix(vec3(0.07, 0.04, 0.08), vec3(0.20, 0.11, 0.19), smoothstep(0.0, 1.1, p.y));
  for (int i = 0; i < 5; i++){
    float fi = float(i);
    float y = 0.52 + (fi - 2.0) * 0.055
      + 0.16 * sin(p.x * (1.5 + fi * 0.3) + t * (1.0 + fi * 0.22) + fi * 1.7)
      + 0.05 * sin(p.x * 3.7 - t * 1.4 + fi * 2.3);
    float dist = abs(p.y - y);
    vec3 c = spectrum(fi * 0.16 + p.x * 0.12 - t * 0.25);
    col += c * (exp(-dist * 42.0) * 0.28 + exp(-dist * 7.0) * 0.05);
  }
  col *= 0.88 + 0.24 * fbm(p * 2.2 + t);
  return col;
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  float m = clamp(uMix, 0.0, 2.0);
  vec3 a; vec3 b = vec3(0.0); float k;
  if (m < 1.0) { k = m; a = mosaic(frag); if (k > 0.001) b = prism(frag); }
  else { k = m - 1.0; a = prism(frag); if (k > 0.001) b = waves(frag); }
  float cell = max(uRes.y / 30.0, 9.0);
  float thr = hash(floor(frag / cell) + 7.0) * 0.65 + (frag.y / uRes.y) * 0.35;
  float w = smoothstep(thr - 0.06, thr + 0.06, k * 1.12 - 0.06);
  vec3 col = mix(a, b, w);
  vec2 uv = frag / uRes;
  float vig = smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(1.0, 1.15)));
  col *= 0.55 + 0.45 * vig;
  col += (hash(frag + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function PixelText({ text, className, maxWidth }: { text: string; className?: string; maxWidth?: number }) {
  const lay = React.useMemo(() => layoutPixels(text), [text])
  const vw = lay.width + 1
  const vh = lay.height + 1
  return (
    <svg
      className={"mpt-ptext" + (className ? " " + className : "")}
      viewBox={"-0.5 -0.5 " + vw + " " + vh}
      aria-hidden="true"
      focusable="false"
      style={{ ["--w" as string]: vw, ["--wmax" as string]: maxWidth || vw, aspectRatio: vw + " / " + vh } as React.CSSProperties}
    >
      {lay.glyphs.map((g, gi) => (
        <g key={gi} className="mpt-glyph">
          {g.cells.map(([x, y], i) => (
            <rect key={i} className="mpt-px" x={x + 0.06} y={y + 0.06} width={0.88} height={0.88} rx={0.16} data-x={x + 0.06} data-y={y + 0.06} />
          ))}
        </g>
      ))}
    </svg>
  )
}

function PixelIcon({ name, className }: { name: string; className?: string }) {
  const rows = (ICONS[name] || ICONS.spark).split("/")
  const cells: number[][] = []
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] === "#") cells.push([x, y])
  })
  return (
    <svg className={"mpt-picon" + (className ? " " + className : "")} viewBox="0 0 7 7" aria-hidden="true" focusable="false">
      {cells.map(([x, y], i) => (
        <rect key={i} x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} rx={0.12} />
      ))}
    </svg>
  )
}

const BUILD_STEPS = ["Читаю рассказ", "Ищу признаки давления", "Сравниваю с известными схемами", "Готовлю совет"];

/** What to do now, by verdict: the feedback is a plan, not just a label. */
const NEXT_STEPS = {
  hold: ["Положите трубку и ничего не переводите.", "Позвоните в банк сами — по номеру на обороте карты.", "Никому не называйте коды из СМС."],
  attention: ["Не спешите: настоящий банк не торопит.", "Перезвоните человеку или в организацию по известному вам номеру.", "Расскажите близкому, прежде чем переводить."],
  clear: ["Если вас торопят или просят код — остановитесь.", "Если просят перевести на «безопасный счёт» — это мошенники."],
} as const;

/** The schemes the model checks a story against, for the «nothing found» answer. */
const SCHEMES = ["служба безопасности", "полиция / КНБ", "родственник в беде", "«инвестиции»", "предоплата продавцу", "выигрыш или работа", "чужие инструкции"];

const LABELS = {
  hold: { kicker: "Похоже на мошенничество", device: "Перевод задержан" },
  attention: { kicker: "Есть признаки давления", device: "Нужна проверка" },
  clear: { kicker: "Признаков схемы не нашёл", device: "Без вопросов" },
};

const TONE = { a1: "#e8f6ff", a2: "#a9dcff", a3: "#5fb2f2", glow: "rgba(95,178,242,.42)", ink: "#06233a", gl: [0.55, 0.78, 1.0] };

export default function MosaicHero({ headline, prompts, channels, onCheck, demoHref, onMore, note, height = "100svh" }: MosaicHeroProps) {
  const reduced = useReducedMotion();
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tone = TONE;

  const rootRef = React.useRef(null as HTMLDivElement | null);
  const skyRef = React.useRef(null as HTMLDivElement | null);
  const heroRef = React.useRef(null as HTMLElement | null);
  const cardRef = React.useRef(null as HTMLFormElement | null);
  const inputRef = React.useRef(null as HTMLTextAreaElement | null);
  const mixRef = React.useRef({ a: 0, b: 0, ptr: [0.5, 0.5], ptrOn: 0, dirty: true });
  const prevHeight = React.useRef(0);
  const buildTl = React.useRef(null as gsap.core.Timeline | null);
  const request = React.useRef(null as Promise<MosaicVerdict> | null);

  const [prompt, setPrompt] = React.useState("");
  const [channel, setChannel] = React.useState(0);
  const [phase, setPhase] = React.useState("idle" as "idle" | "building" | "done");
  const [step, setStep] = React.useState(0);
  const [result, setResult] = React.useState(null as MosaicVerdict | null);
  const [typed, setTyped] = React.useState("");
  const [focused, setFocused] = React.useState(false);
  const [nudge, setNudge] = React.useState(false);
  // speaking the story instead of typing it
  const [voice, setVoice] = React.useState("idle" as "idle" | "listening");
  const [heard, setHeard] = React.useState("");
  const [voiceErr, setVoiceErr] = React.useState("");
  const mic = React.useRef(null as Listening | null);
  React.useEffect(() => () => mic.current?.abort(), []);

  const headWidth = React.useMemo(() => Math.max(...headline.map((l) => layoutPixels(l).width + 1)), [headline]);

  /* ---------- composer ---------- */

  const submit = (e?: { preventDefault: () => void }, said?: string) => {
    if (e) e.preventDefault();
    const text = (said ?? prompt).trim();
    if ((text.match(/\p{L}/gu) ?? []).length < 2) {
      setNudge(true);
      window.setTimeout(() => setNudge(false), 500);
      inputRef.current?.focus();
      return;
    }
    request.current = onCheck(text, channels[channel]?.onCall ?? false);
    request.current.catch(() => undefined); // read again when the log finishes
    if (cardRef.current) prevHeight.current = cardRef.current.offsetHeight;
    setStep(0);
    setPhase("building");
  };

  // The microphone: words land in the glyph card and in the field; a pause sends the story for a check.
  const onMic = () => {
    setVoiceErr("");
    if (voice === "listening") {
      mic.current?.stop();
      return;
    }
    if (!canListen()) {
      setVoiceErr("Этот браузер не распознаёт речь. Напишите своими словами ниже или откройте сайт в Chrome.");
      inputRef.current?.focus();
      return;
    }
    if (phase !== "idle") reset(false);
    setHeard("");
    setPrompt("");
    let finished = false; // a recogniser may report its end twice: check the story once
    const run = listen(
      "ru",
      (t) => {
        setHeard(t);
        setPrompt(t);
      },
      (t, err) => {
        if (finished) return;
        finished = true;
        mic.current = null;
        setVoice("idle");
        if (t) submit(undefined, t);
        else if (err) setVoiceErr(err);
      },
    );
    if (!run) {
      setVoiceErr("Не удалось включить микрофон. Разрешите его в адресной строке браузера.");
      return;
    }
    mic.current = run;
    setVoice("listening");
  };

  const reset = (keep: boolean) => {
    buildTl.current?.kill();
    request.current = null;
    if (cardRef.current) prevHeight.current = cardRef.current.offsetHeight;
    if (!keep) setPrompt("");
    setPhase("idle");
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
  };

  // the check log: one step at a time, then the verdict (whenever the server has answered)
  React.useEffect(() => {
    if (phase !== "building") return;
    const asked = request.current;
    const show = (verdict: MosaicVerdict | null) => {
      if (request.current !== asked) return; // stopped or asked again meanwhile
      if (cardRef.current) prevHeight.current = cardRef.current.offsetHeight;
      setResult(verdict);
      setPhase("done");
    };
    const tl = gsap.timeline();
    BUILD_STEPS.forEach((_, i) => tl.call(() => setStep(i + 1), undefined, (i + 1) * (reduced ? 0.2 : 0.5)));
    tl.call(() => void asked?.then(show, () => show(null)), undefined, "+=0.35");
    buildTl.current = tl;
    return () => {
      tl.kill();
    };
  }, [phase, reduced]);

  // the card morphs between its three bodies instead of jumping
  useIsoLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !prevHeight.current) return
    const from = prevHeight.current
    prevHeight.current = 0
    if (reduced) return
    const kids = card.querySelectorAll(".mpt-enter")
    const tw = gsap.fromTo(card, { height: from }, { height: card.offsetHeight, duration: 0.6, ease: "expo.out", clearProps: "height" })
    const tk = gsap.fromTo(kids, { opacity: 0, y: 12, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.55, stagger: 0.05, ease: "power3.out", clearProps: "filter,transform" })
    return () => {
      tw.kill()
      tk.kill()
    }
  }, [phase, reduced])

  // the placeholder types the example prompts out
  React.useEffect(() => {
    if (!prompts.length) return
    if (reduced) {
      setTyped(prompts[0])
      return
    }
    let i = 0
    let n = 0
    let back = false
    let id = 0
    const tick = () => {
      const full = prompts[i % prompts.length]
      if (!back) {
        n++
        setTyped(full.slice(0, n))
        if (n >= full.length) {
          back = true
          id = window.setTimeout(tick, 2200)
          return
        }
        id = window.setTimeout(tick, 26 + Math.random() * 40)
      } else {
        n = Math.max(0, n - 3)
        setTyped(full.slice(0, n))
        if (n === 0) {
          back = false
          i++
          id = window.setTimeout(tick, 380)
          return
        }
        id = window.setTimeout(tick, 14)
      }
    }
    id = window.setTimeout(tick, 900)
    return () => window.clearTimeout(id)
  }, [prompts, reduced])

  // the glass sheen follows the pointer
  const sheen = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    el.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%")
    el.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%")
  }

  /* ---------- the sky ---------- */

  React.useEffect(() => {
    const sky = skyRef.current
    const root = rootRef.current
    if (!sky || !root) return
    // a fresh canvas per mount: a context lost on unmount is never handed back
    const canvas = document.createElement("canvas")
    canvas.className = "mpt-canvas"
    sky.prepend(canvas)
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" })
    if (!gl) {
      root.dataset.sky = "fallback"
      canvas.remove()
      return
    }
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)
      if (!sh) return null
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh)
        return null
      }
      return sh
    }
    const vs = compile(gl.VERTEX_SHADER, VERT)
    const fs = compile(gl.FRAGMENT_SHADER, FRAG)
    const prog = gl.createProgram()
    if (!vs || !fs || !prog) {
      root.dataset.sky = "fallback"
      canvas.remove()
      return
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      root.dataset.sky = "fallback"
      canvas.remove()
      return
    }
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, "aPos")
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const U = {
      res: gl.getUniformLocation(prog, "uRes"),
      time: gl.getUniformLocation(prog, "uTime"),
      mix: gl.getUniformLocation(prog, "uMix"),
      ptr: gl.getUniformLocation(prog, "uPtr"),
      ptrOn: gl.getUniformLocation(prog, "uPtrOn"),
      accent: gl.getUniformLocation(prog, "uAccent"),
    }
    gl.uniform3f(U.accent, tone.gl[0], tone.gl[1], tone.gl[2])
    root.dataset.sky = "webgl"

    const state = mixRef.current
    let w = 0
    let h = 0
    const size = () => {
      const r = sky.getBoundingClientRect()
      const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.75
      w = Math.max(1, Math.round(r.width * scale))
      h = Math.max(1, Math.round(r.height * scale))
      canvas.width = w
      canvas.height = h
      gl.viewport(0, 0, w, h)
      state.dirty = true
    }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(sky)

    let visible = true
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
    })
    io.observe(root)

    const t0 = performance.now()
    let raf = 0
    let ptrOn = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (!visible) return
      if (reduced && !state.dirty) return
      state.dirty = false
      ptrOn += (state.ptrOn - ptrOn) * 0.08
      gl.uniform2f(U.res, w, h)
      gl.uniform1f(U.time, reduced ? 12.0 : (now - t0) / 1000)
      gl.uniform1f(U.mix, state.a + state.b)
      gl.uniform2f(U.ptr, state.ptr[0], state.ptr[1])
      gl.uniform1f(U.ptrOn, reduced ? 0 : ptrOn)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    raf = requestAnimationFrame(frame)

    const move = (e: PointerEvent) => {
      const r = sky.getBoundingClientRect()
      state.ptr = [(e.clientX - r.left) / r.height, (r.bottom - e.clientY) / r.height]
      state.ptrOn = 1
    }
    const leave = () => {
      state.ptrOn = 0
    }
    root.addEventListener("pointermove", move)
    root.addEventListener("pointerleave", leave)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      root.removeEventListener("pointermove", move)
      root.removeEventListener("pointerleave", leave)
      gl.deleteBuffer(buf)
      gl.deleteProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      gl.getExtension("WEBGL_lose_context")?.loseContext()
      canvas.remove()
    }
  }, [reduced, tone])


  /* ---------- choreography ---------- */

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    const hero = heroRef.current;
    if (!root || !hero) return;
    gsap.registerPlugin(ScrollTrigger);
    const scroller = findScroller(root);
    const R = reduced;

    const ctx = gsap.context((self) => {
      const q = gsap.utils.selector(root);

      const heroPx = q(".mpt-hero .mpt-px") as Element[]
      const heroGlyphs = q(".mpt-hero .mpt-glyph") as Element[]

      if (!R) {
        // intro: the pixels fly in from everywhere and assemble the headline
        const intro = gsap.timeline({ defaults: { ease: "expo.out" } })
        intro
          .fromTo(
            heroPx,
            {
              x: () => gsap.utils.random(-40, 40),
              y: () => gsap.utils.random(-26, 26),
              scale: () => gsap.utils.random(0, 2.4),
              opacity: 0,
              transformOrigin: "50% 50%",
            },
            { x: 0, y: 0, scale: 1, opacity: 1, duration: 1.5, stagger: { amount: 0.75, from: "random" } },
          )
          .fromTo(
            q(".mpt-composer"),
            { y: 40, opacity: 0, scale: 0.96, filter: "blur(10px)" },
            { y: 0, opacity: 1, scale: 1, filter: "blur(0px)", duration: 1.1, clearProps: "filter,transform" },
            0.55,
          )
          .fromTo(q(".mpt-hint, .mpt-cue .mpt-picon"), { opacity: 0 }, { opacity: 1, duration: 0.9, stagger: 0.12 }, 1.0);

        // leaving the hero: glyphs scatter upward one by one, the composer sinks back
        const out = gsap.timeline({
          scrollTrigger: { trigger: hero, scroller, start: "top top", end: "bottom top", scrub: 0.8 },
        })
        out
          .to(heroGlyphs, {
            y: () => gsap.utils.random(-14, -4),
            x: () => gsap.utils.random(-3, 3),
            rotation: () => gsap.utils.random(-30, 30),
            opacity: 0,
            transformOrigin: "50% 50%",
            stagger: { amount: 0.5, from: "random" },
            ease: "power2.in",
          })
          .to(q(".mpt-composer-wrap"), { y: -80, scale: 0.92, opacity: 0, ease: "power2.in" }, 0.15)
          .to(q(".mpt-cue"), { opacity: 0, y: 20 }, 0)

        // a few pixels catch the accent now and then
        const shimmer = () => {
          const lit = gsap.utils.shuffle(heroPx.slice()).slice(0, 7)
          lit.forEach((el, i) => {
            gsap.delayedCall(i * 0.09, () => el.classList.add("is-lit"))
            gsap.delayedCall(0.9 + i * 0.09, () => el.classList.remove("is-lit"))
          })
          gsap.delayedCall(gsap.utils.random(1.8, 3.2), shimmer)
        }
        gsap.delayedCall(2.4, shimmer)

        // the headline's pixels step aside from the pointer
        const svgs = q(".mpt-h1 .mpt-ptext") as unknown as SVGSVGElement[]
        const pts = svgs.map((svg) =>
          (Array.from(svg.querySelectorAll(".mpt-px")) as SVGRectElement[]).map((el) => ({ el, x: +(el.dataset.x || 0), y: +(el.dataset.y || 0), off: false })),
        )
        let pending = 0
        let last = { x: -1e4, y: -1e4 }
        const RADIUS = 3.4
        const repel = () => {
          pending = 0
          svgs.forEach((svg, si) => {
            const r = svg.getBoundingClientRect()
            const unit = r.width / (svg.viewBox.baseVal.width || 1)
            const ux = (last.x - r.left) / unit - 0.5
            const uy = (last.y - r.top) / unit - 0.5
            pts[si].forEach((p) => {
              const dx = p.x + 0.44 - ux
              const dy = p.y + 0.44 - uy
              const d = Math.hypot(dx, dy)
              if (d < RADIUS) {
                const push = (1 - d / RADIUS) * 1.5
                const nx = d ? dx / d : 0
                const ny = d ? dy / d : -1
                p.off = true
                gsap.to(p.el, { attr: { x: p.x + nx * push, y: p.y + ny * push }, duration: 0.35, ease: "power3.out", overwrite: "auto" })
              } else if (p.off) {
                p.off = false
                gsap.to(p.el, { attr: { x: p.x, y: p.y }, duration: 0.9, ease: "elastic.out(1,0.45)", overwrite: "auto" })
              }
            })
          })
        }
        const onMove = (e: PointerEvent) => {
          if (e.pointerType !== "mouse") return
          last = { x: e.clientX, y: e.clientY }
          if (!pending) pending = requestAnimationFrame(repel)
        }
        const onLeave = () => {
          last = { x: -1e4, y: -1e4 }
          if (!pending) pending = requestAnimationFrame(repel)
        }
        const h1 = q(".mpt-h1")[0] as HTMLElement | undefined
        h1?.addEventListener("pointermove", onMove)
        h1?.addEventListener("pointerleave", onLeave)
        self.add(() => () => {
          cancelAnimationFrame(pending)
          h1?.removeEventListener("pointermove", onMove)
          h1?.removeEventListener("pointerleave", onLeave)
        })
      }
    }, root);

    // late layout (fonts, images) re-measures the triggers
    let t = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => ScrollTrigger.refresh(), 120);
    });
    ro.observe(root);

    return () => {
      window.clearTimeout(t);
      ro.disconnect();
      ctx.revert();
    };
  }, [reduced, headline.join("|")]);

  /* ---------- render ---------- */

  const rootStyle = {
    "--mpt-h": height,
    "--mpt-a1": tone.a1,
    "--mpt-a2": tone.a2,
    "--mpt-a3": tone.a3,
    "--mpt-glow": tone.glow,
    "--mpt-ink": tone.ink,
  } as React.CSSProperties;

  const empty = !prompt;
  const ids = { h1: uid + "-h1", input: uid + "-input" };
  const verdict = result ? LABELS[result.verdict] : null;

  return (
    <div ref={rootRef} className="mpt-root" style={rootStyle} data-motion={reduced ? "reduced" : "full"}>
      <style>{MPT_CSS}</style>

      <div ref={skyRef} className="mpt-sky" aria-hidden="true">
        <div className="mpt-grain" />
      </div>

      <section ref={heroRef} className="mpt-hero" aria-labelledby={ids.h1}>
        <h1 id={ids.h1} className="mpt-h1">
          <span className="mpt-sr">{headline.join(" ")}</span>
          {headline.map((line, i) => (
            <PixelText key={i} text={line} maxWidth={headWidth} />
          ))}
        </h1>

        <div className="mpt-composer-wrap">
          <GlyphMoundVoiceInput
            className="mpt-voice"
            height="auto"
            cardHeight={150}
            maxWidth={9999}
            buttonSize={72}
            live={{
              phase: voice === "listening" ? "listening" : phase === "building" ? "thinking" : phase === "done" && heard ? "done" : "idle",
              text: voice === "listening" || phase !== "idle" ? heard : "",
            }}
            onPress={onMic}
            disabled={phase === "building"}
            placeholder="Нажмите на микрофон и расскажите, что вам говорят"
            listeningLabel="Слушаю. Сделайте паузу — и я проверю"
            thinkingLabel="Проверяю"
            labels={{ start: "Рассказать голосом", stop: "Закончить и проверить", busy: "Проверяю" }}
          />
          {voiceErr && (
            <p className="mpt-voice-err" role="alert">
              {voiceErr}
            </p>
          )}
          <form
            ref={cardRef}
            className="mpt-composer"
            data-phase={phase}
            data-nudge={nudge ? "true" : "false"}
            onSubmit={submit}
            onPointerMove={sheen}
            aria-label="Проверить разговор"
          >
            <span className="mpt-sheen" aria-hidden="true" />
            {phase === "idle" && (
              <>
                <div className="mpt-field mpt-enter">
                  <label htmlFor={ids.input} className="mpt-sr">
                    Расскажите, что вам говорят
                  </label>
                  <textarea
                    ref={inputRef}
                    id={ids.input}
                    className="mpt-input"
                    rows={2}
                    maxLength={1500}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
                    }}
                  />
                  {empty && (
                    <span className="mpt-ph" aria-hidden="true">
                      {focused ? "Расскажите своими словами, что просят сделать..." : typed}
                      {!focused && <i className="mpt-caret" />}
                    </span>
                  )}
                </div>
                <div className="mpt-tools mpt-enter">
                  <div className="mpt-chips" role="radiogroup" aria-label="Как с вами связались?">
                    {channels.map((c, i) => (
                      <button key={c.label} type="button" role="radio" aria-checked={channel === i} className="mpt-chip" onClick={() => setChannel(i)}>
                        <PixelIcon name={c.icon} />
                        <span>{c.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mpt-right">
                    <button type="submit" className="mpt-send" aria-label="Проверить" data-ready={empty ? "false" : "true"}>
                      <PixelIcon name="arrow" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {phase === "building" && (
              <div className="mpt-build" role="status" aria-live="polite">
                <div className="mpt-build-head mpt-enter">
                  <span className="mpt-build-title">Проверяю</span>
                  <span className="mpt-build-pct">{Math.round((step / BUILD_STEPS.length) * 100)}%</span>
                </div>
                <div className="mpt-progress mpt-enter" aria-hidden="true">
                  <span style={{ transform: "scaleX(" + step / BUILD_STEPS.length + ")" }} />
                </div>
                <ol className="mpt-steps">
                  {BUILD_STEPS.map((s, i) => (
                    <li key={s} className="mpt-step mpt-enter" data-state={i < step ? "done" : i === step ? "active" : "todo"}>
                      <span className="mpt-step-mark" aria-hidden="true">
                        {i < step ? <PixelIcon name="check" /> : <i />}
                      </span>
                      <span>{s}</span>
                    </li>
                  ))}
                </ol>
                <div className="mpt-build-foot mpt-enter">
                  <button type="button" className="mpt-ghost" onClick={() => reset(true)}>
                    Отменить
                  </button>
                </div>
              </div>
            )}

            {phase === "done" && (
              <div className="mpt-done" data-verdict={result?.verdict} role="status" aria-live="polite">
                <div className="mpt-done-copy">
                  <span className="mpt-done-kicker mpt-enter">
                    <PixelIcon name={result?.verdict === "clear" ? "check" : "bolt"} /> {verdict ? verdict.kicker : "Не удалось проверить"}
                  </span>
                  <p className="mpt-done-title mpt-enter">{result ? (result.verdict === "clear" ? "Обычный перевод" : result.title) : "Сервер не отвечает"}</p>
                  <p className="mpt-done-prompt mpt-enter">{result ? result.advice : "Попробуйте ещё раз через минуту."}</p>
                  {result && result.signals && result.signals.length > 0 && (
                    <div className="mpt-why mpt-enter">
                      <span className="mpt-why-h">Что насторожило</span>
                      <ul>
                        {result.signals.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {result && result.verdict === "clear" && (
                    <p className="mpt-why-none mpt-enter">Проверил 7 схем мошенников: {SCHEMES.join(", ")}. Совпадений нет.</p>
                  )}
                  {result && (
                    <div className="mpt-next mpt-enter">
                      <span className="mpt-why-h">{result.verdict === "clear" ? "На всякий случай" : "Что делать сейчас"}</span>
                      <ol>
                        {NEXT_STEPS[result.verdict].map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {result && (
                    <p className="mpt-done-mode mpt-enter">
                      {result.ai_mode === "llm" ? "Разбор: ИИ-модель" : "Разбор: офлайн-модель Qorgan"}
                      {typeof result.confidence === "number" ? ` · уверенность ${Math.round(result.confidence * 100)}%` : ""}
                    </p>
                  )}
                  <div className="mpt-done-actions mpt-enter">
                    <button type="button" className="mpt-ghost" onClick={() => reset(result !== null)}>
                      {result ? "Уточнить" : "Ещё раз"}
                    </button>
                    <a className="mpt-solid" href={demoHref}>
                      Открыть живое демо
                    </a>
                  </div>
                </div>
              </div>
            )}
          </form>
          <p className="mpt-hint">
            <span>{note}</span>
            <span className="mpt-keys">
              <kbd>Enter</kbd> проверить <span aria-hidden="true">/</span> <kbd>Shift</kbd> + <kbd>Enter</kbd> новая строка
            </span>
          </p>
        </div>

        <button type="button" className="mpt-cue" onClick={onMore} aria-label="Дальше: звонок">
          <PixelIcon name="down" />
        </button>
      </section>
    </div>
  );
}

const MPT_CSS = `
.mpt-root{--mpt-bg:#050506;--mpt-fg:#f5f5f6;--mpt-mute:#a3a3ab;--mpt-dim:#77777f;--mpt-line:rgba(214,228,255,.13);--mpt-glass:rgba(32,32,36,.62);--mpt-pxs:clamp(3.4px,min(.62vw + 1.6px,1.05svh + .9px),8.2px);position:relative;isolation:isolate;min-height:var(--mpt-h);background:var(--mpt-bg);color:var(--mpt-fg);overflow-x:clip;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-align:left;line-height:1.5}
.mpt-root :where(svg,canvas,img){display:block;max-width:none}
.mpt-root :where(button){font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
.mpt-root :where(h1,h2,h3,p,ul,ol,li,figure){margin:0;padding:0}
.mpt-root :where(ul,ol){list-style:none}
.mpt-root :where(button,textarea,a):focus-visible{outline:2px solid var(--mpt-a2);outline-offset:3px;border-radius:8px}
.mpt-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

.mpt-sky{position:sticky;top:0;height:var(--mpt-h);margin-bottom:calc(var(--mpt-h) * -1);z-index:0;overflow:hidden;background:radial-gradient(60% 50% at 50% 55%,#2a2b33,transparent 70%),radial-gradient(80% 60% at 80% 120%,#2b1b2b,transparent 70%),#050506}
.mpt-canvas{position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity 1.2s ease}
.mpt-root[data-sky="webgl"] .mpt-canvas{opacity:1}
.mpt-grain{position:absolute;inset:0;width:100%;height:100%;background:linear-gradient(180deg,rgba(5,5,6,.55),transparent 18%,transparent 70%,rgba(5,5,6,.6));pointer-events:none}


.mpt-hero{position:relative;z-index:1;container-type:inline-size;min-height:max(var(--mpt-h),600px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(30px,6.2svh,56px);padding:96px clamp(16px,4vw,40px) 88px}
.mpt-h1{display:flex;flex-direction:column;align-items:center;gap:calc(var(--mpt-pxs) * 2.1);color:#fff;filter:drop-shadow(0 4px 22px rgba(0,0,0,.55));cursor:default}
.mpt-ptext{height:auto;overflow:visible;fill:currentColor}
.mpt-h1 .mpt-ptext{width:min(calc(var(--mpt-pxs) * var(--w)),calc(min(100cqi - 32px,1100px) * var(--w) / var(--wmax)))}
.mpt-px{transition:fill .7s ease}
.mpt-px.is-lit{fill:var(--mpt-a2);transition:fill .25s ease}

.mpt-composer-wrap{width:min(720px,100%);display:flex;flex-direction:column;align-items:center;gap:14px}
.mpt-composer{--mx:50%;--my:0%;position:relative;width:100%;border-radius:26px;padding:22px 18px 16px 24px;background:var(--mpt-glass);backdrop-filter:blur(26px) saturate(150%);-webkit-backdrop-filter:blur(26px) saturate(150%);box-shadow:inset 0 0 0 1px var(--mpt-line),inset 0 1px 0 rgba(255,255,255,.08),0 24px 70px rgba(0,0,0,.5);transition:box-shadow .35s ease}
.mpt-composer:focus-within{box-shadow:inset 0 0 0 1px rgba(214,228,255,.24),inset 0 1px 0 rgba(255,255,255,.1),0 0 0 6px rgba(255,255,255,.035),0 24px 70px rgba(0,0,0,.55)}
.mpt-composer[data-nudge="true"]{animation:mpt-nudge .45s cubic-bezier(.36,.07,.19,.97)}
@keyframes mpt-nudge{20%{transform:translateX(-7px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(2px)}}
.mpt-sheen{position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;pointer-events:none;background:radial-gradient(420px circle at var(--mx) var(--my),rgba(255,255,255,.075),transparent 55%);opacity:.9}
.mpt-field{position:relative}
.mpt-input{display:block;width:100%;min-height:52px;max-height:180px;resize:none;border:0;outline:0;background:transparent;color:var(--mpt-fg);font:inherit;font-size:16px;line-height:1.55;letter-spacing:.005em;padding:0;field-sizing:content}
.mpt-root .mpt-input:focus-visible{outline:none}
.mpt-ph{position:absolute;left:0;top:0;right:0;font-size:16px;line-height:1.55;color:#85868b;pointer-events:none;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.mpt-caret{display:inline-block;width:2px;height:1.05em;margin-left:2px;vertical-align:-2px;background:var(--mpt-a2);animation:mpt-blink 1s steps(1) infinite}
@keyframes mpt-blink{50%{opacity:0}}
.mpt-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:22px}
.mpt-chips{display:flex;flex-wrap:wrap;gap:6px}
.mpt-chip{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 11px 0 9px;border-radius:10px;font-size:12.5px;font-weight:500;color:#9d9da4;background:linear-gradient(180deg,rgba(255,255,255,.085),rgba(255,255,255,.04));box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);transition:color .2s,background .2s,box-shadow .2s,transform .2s}
.mpt-chip .mpt-picon{width:12px;height:12px;fill:currentColor}
.mpt-chip:hover{color:#d4d4d8;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,.07))}
.mpt-chip[aria-checked="true"]{color:#fff;background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.08));box-shadow:inset 0 0 0 1px rgba(255,255,255,.2)}
.mpt-chip[aria-checked="true"] .mpt-picon{fill:var(--mpt-a2)}
.mpt-chip:active{transform:scale(.96)}
.mpt-right{display:flex;align-items:center;gap:6px;flex:none}
.mpt-send{position:relative;width:38px;height:38px;margin-left:4px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(160deg,var(--mpt-a1),var(--mpt-a2) 48%,var(--mpt-a3));box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 4px 16px var(--mpt-glow);transition:transform .3s cubic-bezier(.16,1,.3,1),filter .2s,opacity .3s}
.mpt-send .mpt-picon{width:14px;height:14px;fill:var(--mpt-ink)}
.mpt-send[data-ready="false"]{filter:saturate(.35) brightness(.8)}
.mpt-send[data-ready="true"]{animation:mpt-ready 2.4s ease-in-out infinite}
@keyframes mpt-ready{50%{box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 4px 26px var(--mpt-glow),0 0 0 6px rgba(255,255,255,.04)}}
.mpt-send:hover{transform:scale(1.07)}
.mpt-send:active{transform:scale(.94)}
.mpt-hint{font-size:12px;color:var(--mpt-mute);letter-spacing:.01em;text-shadow:0 1px 8px rgba(0,0,0,.8)}
.mpt-hint kbd{font:inherit;font-size:11px;padding:1px 6px;border-radius:5px;background:rgba(20,20,24,.7);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);color:#e2e2e7}

.mpt-build{display:flex;flex-direction:column;gap:14px;padding:2px 6px 0 0}
.mpt-build-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.mpt-build-title{font-size:16px;font-weight:600;letter-spacing:-.01em}
.mpt-build-pct{font-size:13px;color:var(--mpt-a2);font-variant-numeric:tabular-nums}
.mpt-progress{height:4px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden}
.mpt-progress span{display:block;width:100%;height:4px;border-radius:4px;background:linear-gradient(90deg,var(--mpt-a3),var(--mpt-a1));transform-origin:0 50%;transition:transform .6s cubic-bezier(.16,1,.3,1)}
.mpt-steps{display:grid;gap:8px}
.mpt-step{display:flex;align-items:center;gap:10px;font-size:14px;color:#6f6f77;transition:color .4s}
.mpt-step[data-state="active"]{color:#fff}
.mpt-step[data-state="done"]{color:#b4b4bb}
.mpt-step-mark{width:16px;height:16px;display:grid;place-items:center;flex:none}
.mpt-step-mark .mpt-picon{width:13px;height:13px;fill:var(--mpt-a2)}
.mpt-step-mark i{width:6px;height:6px;border-radius:1.5px;background:currentColor;opacity:.5}
.mpt-step[data-state="active"] .mpt-step-mark i{opacity:1;background:var(--mpt-a2);box-shadow:8px 0 0 -1px var(--mpt-a2),-8px 0 0 -1px var(--mpt-a2);animation:mpt-spin 1s steps(4) infinite}
@keyframes mpt-spin{to{transform:rotate(360deg)}}
.mpt-build-foot{display:flex;justify-content:flex-end}
.mpt-ghost,.mpt-solid{display:inline-grid;place-items:center;height:38px;padding:0 16px;border-radius:11px;font-size:14px;font-weight:550;letter-spacing:-.005em;transition:background .2s,filter .2s,transform .2s}
.mpt-ghost{background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1)}
.mpt-ghost:hover{background:rgba(255,255,255,.13)}
.mpt-solid{color:var(--mpt-ink);background:linear-gradient(160deg,var(--mpt-a1),var(--mpt-a2) 55%,var(--mpt-a3));box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 6px 20px var(--mpt-glow)}
.mpt-solid:hover{filter:brightness(1.06)}
.mpt-ghost:active,.mpt-solid:active{transform:translateY(1px)}

.mpt-done{display:grid;grid-template-columns:1fr;gap:22px;align-items:center;text-align:left}
.mpt-voice{width:100%}
.mpt-voice-err{margin:0;font-size:14px;line-height:1.45;color:#ffd37a;text-align:center}
.mpt-why,.mpt-next{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.mpt-why-h{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--mpt-dim)}
.mpt-why ul{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.mpt-why li{padding:7px 12px;border-radius:999px;font-size:14px;background:rgba(255,154,168,.12);color:#ffc7cf;box-shadow:inset 0 0 0 1px rgba(255,154,168,.28)}
.mpt-done[data-verdict="attention"] .mpt-why li{background:rgba(255,211,122,.1);color:#ffe2a6;box-shadow:inset 0 0 0 1px rgba(255,211,122,.28)}
.mpt-why-none{margin:4px 0 0;font-size:14.5px;line-height:1.5;color:var(--mpt-mute)}
.mpt-next ol{display:flex;flex-direction:column;gap:6px;margin:0;padding-left:20px;font-size:15.5px;line-height:1.45;color:#ececec}
.mpt-done-copy{display:flex;flex-direction:column;gap:8px;min-width:0}
.mpt-done-kicker{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--mpt-a2)}
.mpt-done-kicker .mpt-picon{width:12px;height:12px;fill:currentColor}
.mpt-done-title{font-size:26px;font-weight:650;letter-spacing:-.025em;line-height:1.1}
.mpt-done-prompt{font-size:16px;line-height:1.5;color:#e2e2e2}
.mpt-done-actions{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
.mpt-device{width:150px;padding:10px;border-radius:20px;background:linear-gradient(180deg,#17171b,#0f0f12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.1),0 16px 40px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:7px;transform:rotate(3deg)}
.mpt-device[data-kind="screen"]{width:210px;border-radius:14px;transform:rotate(-2deg)}
.mpt-device-top{display:flex;align-items:center;gap:6px;font-size:10px;font-weight:600;color:#ececef;white-space:nowrap;overflow:hidden}
.mpt-device-top i{width:12px;height:12px;border-radius:4px;flex:none;background:linear-gradient(160deg,var(--mpt-a1),var(--mpt-a3))}
.mpt-device-hero{height:46px;border-radius:9px;background:linear-gradient(120deg,var(--mpt-a3),var(--mpt-a1) 60%,rgba(255,255,255,.8));opacity:.85}
.mpt-device-row{display:flex;align-items:center;gap:6px}
.mpt-device-row i{width:16px;height:16px;border-radius:5px;background:rgba(255,255,255,.12);flex:none}
.mpt-device-row span{height:6px;flex:1;border-radius:3px;background:linear-gradient(90deg,rgba(255,255,255,.08),rgba(255,255,255,.2),rgba(255,255,255,.08));background-size:200% 100%;animation:mpt-shim 1.8s linear infinite}
.mpt-device-row:nth-child(4) span{width:70%;flex:none}
@keyframes mpt-shim{to{background-position:-200% 0}}
.mpt-device-tabs{display:flex;justify-content:space-around;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
.mpt-device-tabs i{width:10px;height:10px;border-radius:3px;background:rgba(255,255,255,.18)}
.mpt-device-tabs i:first-child{background:var(--mpt-a2)}

.mpt-cue{position:absolute;left:50%;bottom:26px;width:40px;height:40px;margin-left:-20px;border-radius:12px;display:grid;place-items:center;color:rgba(255,255,255,.7);transition:color .2s,background .2s}
.mpt-cue .mpt-picon{width:14px;height:14px;fill:currentColor;animation:mpt-bob 2s cubic-bezier(.45,0,.55,1) infinite}
.mpt-cue:hover{color:#fff;background:rgba(255,255,255,.06)}
@keyframes mpt-bob{50%{transform:translateY(5px)}}





@media (max-width:980px){
}
@media (max-width:760px){
.mpt-hero{padding-top:84px;gap:30px;--mpt-pxs:6px}
.mpt-composer{padding:18px 14px 14px 18px;border-radius:22px}
.mpt-tools{flex-direction:column;align-items:stretch;gap:14px;margin-top:16px}
.mpt-right{justify-content:flex-end}
.mpt-done{grid-template-columns:1fr}
.mpt-device{justify-self:center}
.mpt-keys{display:none}
}
@media (max-width:420px){
.mpt-chip{height:30px;padding:0 9px 0 8px;font-size:12px}
.mpt-input,.mpt-ph{font-size:15px}
}

.mpt-root[data-motion="reduced"] *{animation:none;transition-duration:.01ms}
@media (prefers-reduced-motion:reduce){
.mpt-root *{animation:none;transition-duration:.01ms}
}
.mpt-done-prompt{display:block;overflow:visible;line-height:1.55}
.mpt-done-mode{font-size:11.5px;color:var(--mpt-dim)}
.mpt-hint{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 14px;text-align:center}
.mpt-root a.mpt-solid{text-decoration:none;color:var(--mpt-ink)}
.mpt-done[data-verdict="hold"] .mpt-done-kicker{color:#ff9aa8}
.mpt-done[data-verdict="attention"] .mpt-done-kicker{color:#ffd37a}
.mpt-done[data-verdict="clear"] .mpt-done-kicker{color:#8ff0c0}
.mpt-done[data-verdict="hold"] .mpt-device-hero{background:linear-gradient(120deg,#b4233c,#ff9aa8)}
.mpt-done[data-verdict="attention"] .mpt-device-hero{background:linear-gradient(120deg,#a86400,#ffd37a)}
.mpt-done[data-verdict="clear"] .mpt-device-hero{background:linear-gradient(120deg,#0f7a4f,#8ff0c0)}
.mpt-root{overflow:clip}
.mpt-sky{position:absolute;inset:0;height:auto;margin:0}
@media (max-width:760px){
.mpt-chip{height:44px}
.mpt-send{width:44px;height:44px}
.mpt-cue{width:44px;height:44px;margin-left:-22px}
.mpt-ghost,.mpt-solid{height:44px}
}
`;
