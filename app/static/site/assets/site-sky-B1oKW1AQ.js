import{a as e,i as t,o as n}from"./index-wlr2iqFy.js";var r=n(e(),1),i=t(),a=`attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`,o=`precision mediump float;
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
  vec3 col = mix(cool, warm, smoothstep(0.25, 0.75, n)) * L * 0.36;
  col = mix(col, vec3(0.55, 0.78, 1.0) * L * 0.5, 0.25 * L);
  col *= tile * (0.82 + 0.36 * f.y);
  col += vec3(0.016, 0.016, 0.02);
  vec2 uv = frag / uRes;
  col *= 0.6 + 0.4 * smoothstep(1.25, 0.25, length((uv - 0.5) * vec2(1.0, 1.15)));
  col += (hash(frag + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;function s({scroller:e,className:t=`sh-sky`}){let n=(0,r.useRef)(null);return(0,r.useEffect)(()=>{let t=n.current,r=t?.getContext(`webgl`,{antialias:!1,powerPreference:`low-power`});if(!t||!r)return;let i=(e,t)=>{let n=r.createShader(e);return r.shaderSource(n,t),r.compileShader(n),n},s=r.createProgram();if(r.attachShader(s,i(r.VERTEX_SHADER,a)),r.attachShader(s,i(r.FRAGMENT_SHADER,o)),r.linkProgram(s),!r.getProgramParameter(s,r.LINK_STATUS))return;r.useProgram(s);let c=r.createBuffer();r.bindBuffer(r.ARRAY_BUFFER,c),r.bufferData(r.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),r.STATIC_DRAW);let l=r.getAttribLocation(s,`p`);r.enableVertexAttribArray(l),r.vertexAttribPointer(l,2,r.FLOAT,!1,0,0);let u=e=>r.getUniformLocation(s,e),d=u(`uRes`),f=u(`uTime`),p=u(`uScroll`),m=u(`uPtr`),h=u(`uPtrOn`),g=window.matchMedia?.(`(prefers-reduced-motion: reduce)`).matches??!1,_={x:0,y:0,on:0,target:0},v=0,y=0,b=0,x=0,S=0,C=()=>{let e=Math.min(window.devicePixelRatio||1,1.5);x=Math.max(1,Math.round(t.clientWidth*e)),S=Math.max(1,Math.round(t.clientHeight*e)),t.width=x,t.height=S,r.viewport(0,0,x,S)},w=e=>{v+=(y-v)*.06,_.on+=(_.target-_.on)*.08,r.uniform2f(d,x,S),r.uniform1f(f,g?12:e/1e3),r.uniform1f(p,v),r.uniform2f(m,_.x,_.y),r.uniform1f(h,_.on),r.drawArrays(r.TRIANGLES,0,3)},T=e=>{w(e),b=document.hidden?0:requestAnimationFrame(T)},E=()=>{let t=e.current;t&&(y=t.scrollTop/Math.max(1,t.scrollHeight-t.clientHeight),g&&w(0))},D=e=>{let n=t.getBoundingClientRect();_.x=(e.clientX-n.left)/n.height,_.y=(n.bottom-e.clientY)/n.height,_.target=1},O=()=>_.target=0,k=()=>{document.hidden||b||g||(b=requestAnimationFrame(T))};C(),t.dataset.on=`1`;let A=new ResizeObserver(()=>{C(),g&&w(0)});A.observe(t);let j=e.current;return j?.addEventListener(`scroll`,E,{passive:!0}),window.addEventListener(`pointermove`,D,{passive:!0}),document.addEventListener(`pointerleave`,O),document.addEventListener(`visibilitychange`,k),g?w(0):b=requestAnimationFrame(T),()=>{cancelAnimationFrame(b),A.disconnect(),j?.removeEventListener(`scroll`,E),window.removeEventListener(`pointermove`,D),document.removeEventListener(`pointerleave`,O),document.removeEventListener(`visibilitychange`,k),r.getExtension(`WEBGL_lose_context`)?.loseContext()}},[e]),(0,i.jsx)(`canvas`,{ref:n,className:t,"aria-hidden":`true`})}export{s as t};