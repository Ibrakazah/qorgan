/*
 * The first screen's mosaic of soft light (shader adapted from "Mosaic Prompt" by Kedhareswer Naidu, MIT),
 * stretched behind the whole site: dimmer, the lights drift as the page scrolls and gather under the cursor.
 * One frame only under prefers-reduced-motion; paused while the tab is hidden; a plain gradient without WebGL.
 */
import { useEffect, useRef } from "react";

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const FRAG = `precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform float uScroll;
uniform vec2 uPtr;
uniform float uPtrOn;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
void main(){
  vec2 frag = gl_FragCoord.xy;
  float cell = max(uRes.y / 34.0, 9.0);
  vec2 id = floor(frag / cell);
  vec2 f = fract(frag / cell);
  vec2 p = (id + 0.5) * cell / uRes.y;
  float ax = uRes.x / uRes.y;
  float t = uTime * 0.07 + uScroll * 1.6;
  vec2 l1 = vec2(ax * (0.18 + 0.64 * fract(uScroll * 0.9)) + 0.25 * sin(t * 2.1), 0.5 + 0.22 * cos(t * 1.7));
  vec2 l2 = vec2(ax * 0.5 - 0.6 * cos(t * 1.3), 0.15 + 0.12 * sin(t * 2.3));
  vec2 l3 = vec2(ax * 0.5 + 0.7 * cos(t * 0.9 + 2.0), 0.9 + 0.08 * sin(t * 1.1));
  float L = 0.5 * exp(-3.0 * dot(p - l1, p - l1)) + 0.34 * exp(-4.2 * dot(p - l2, p - l2)) + 0.26 * exp(-5.0 * dot(p - l3, p - l3));
  L += uPtrOn * 0.42 * exp(-16.0 * dot(p - uPtr, p - uPtr));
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
  vec3 col = mix(cool, warm, smoothstep(0.25, 0.75, n)) * L * 0.2;
  col = mix(col, vec3(0.55, 0.78, 1.0) * L * 0.28, 0.25 * L);
  col *= tile * (0.82 + 0.36 * f.y);
  col += vec3(0.016, 0.016, 0.02);
  vec2 uv = frag / uRes;
  col *= 0.6 + 0.4 * smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(1.0, 1.15)));
  col += (hash(frag + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export default function SiteSky({ scroller, className = "sh-sky" }: { scroller: React.RefObject<HTMLElement | null>; className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = u("uRes"), uTime = u("uTime"), uScroll = u("uScroll"), uPtr = u("uPtr"), uPtrOn = u("uPtrOn");

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const ptr = { x: 0, y: 0, on: 0, target: 0 };
    let scroll = 0;
    let scrollTarget = 0;
    let raf = 0;
    let w = 0;
    let h = 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    };
    const draw = (now: number) => {
      scroll += (scrollTarget - scroll) * 0.06;
      ptr.on += (ptr.target - ptr.on) * 0.08;
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uTime, reduced ? 12 : now / 1000);
      gl.uniform1f(uScroll, scroll);
      gl.uniform2f(uPtr, ptr.x, ptr.y);
      gl.uniform1f(uPtrOn, ptr.on);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const frame = (now: number) => {
      draw(now);
      raf = document.hidden ? 0 : requestAnimationFrame(frame);
    };
    const onScroll = () => {
      const el = scroller.current;
      if (!el) return;
      scrollTarget = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
      if (reduced) draw(0);
    };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ptr.x = (e.clientX - r.left) / r.height;
      ptr.y = (r.bottom - e.clientY) / r.height;
      ptr.target = 1;
    };
    const onLeave = () => (ptr.target = 0);
    const onVisible = () => {
      if (!document.hidden && !raf && !reduced) raf = requestAnimationFrame(frame);
    };

    size();
    canvas.dataset.on = "1";
    const ro = new ResizeObserver(() => {
      size();
      if (reduced) draw(0);
    });
    ro.observe(canvas);
    const el = scroller.current;
    el?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisible);
    if (reduced) draw(0);
    else raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el?.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisible);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [scroller]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
