/*
 * «Что уже работает»: the numbers and the build, for the jury. Every figure comes from the repository:
 * detection from `make eval` on evals/datasets/scam_script_test.jsonl (112 synthetic answers; offline and
 * Claude runs in evals/reports and docs/AI_EVAL.md), tests from pytest, methods from the OpenAPI schema.
 * Update them together with README «Качество».
 */
import { useEffect, useRef, useState } from "react";

const DETECT = [
  { name: "Только правила", value: 61, tone: "dim" },
  { name: "Своя офлайн-модель", value: 87, tone: "mid" },
  { name: "Claude", value: 100, tone: "top" },
] as const;

const STATS = [
  { value: 1.6, digits: 1, suffix: " с", label: "ответ ИИ на проверке" },
  { value: 179, suffix: "", label: "автотестов проходят" },
  { value: 2, suffix: " из 28", label: "ложных тревог у Claude" },
] as const;

const ruNumber = (v: number, digits: number) => v.toFixed(digits).replace(".", ",");

export default function ProgressBoard() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [k, setK] = useState(0); // 0..1: how far the numbers have counted up

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setK(1);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (now: number) => {
          const p = Math.min(1, (now - t0) / 1400);
          setK(1 - Math.pow(1 - p, 3));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className="pg">
      <style>{CSS}</style>

      <div className="pg-detect">
        <div className="pg-h">Ловим мошеннические ответы</div>
        {DETECT.map((d, i) => (
          <div key={d.name} className={"pg-row pg-" + d.tone}>
            <span>{d.name}</span>
            <b>{Math.round(d.value * k)}%</b>
            <div className="pg-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${(d.value / 100) * k})`, transitionDelay: i * 90 + "ms" }} />
            </div>
          </div>
        ))}
        <p className="pg-note">
          112 тестовых ответов на русском и казахском. Данные синтетические.
        </p>
      </div>

      <ul className="pg-stats">
        {STATS.map((s) => (
          <li key={s.label}>
            <b>
              {ruNumber(s.value * k, "digits" in s ? s.digits : 0)}
              <i>{s.suffix}</i>
            </b>
            <span>{s.label}</span>
          </li>
        ))}
      </ul>

    </div>
  );
}

const CSS = `
.pg{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;margin-top:38px;text-align:left}
.pg-detect,.pg-stats li,.pg-built li{background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.pg-detect{display:flex;flex-direction:column;justify-content:center;gap:18px;padding:26px 28px;border-radius:22px}
.pg-h{font-size:22px;font-weight:600;color:#f2f2f2}
.pg-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px 12px}
.pg-row span{font-size:18px;color:#d0d0d0}
.pg-row b{font-size:34px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#9a9a9a;font-variant-numeric:tabular-nums}
.pg-top span{color:#f2f2f2;font-weight:600}
.pg-top b{font-size:54px;color:#a9dcff}
.pg-bar{grid-column:1/-1;height:8px;border-radius:8px;overflow:hidden;background:rgba(255,255,255,.06)}
.pg-bar i{display:block;height:100%;border-radius:8px;background:#555;transform-origin:0 50%}
.pg-mid .pg-bar i{background:#8a8a8a}
.pg-top .pg-bar i{background:linear-gradient(90deg,#5f9fc9,#a9dcff)}
.pg-note{margin:0;font-size:15px;line-height:1.5;color:#a8a8a8}
.pg-stats{display:grid;grid-template-columns:1fr;gap:14px;margin:0;padding:0;list-style:none}
.pg-stats li{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:22px 22px;border-radius:22px}
.pg-stats b{font-size:44px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#f2f2f2;font-variant-numeric:tabular-nums}
.pg-stats b i{font-style:normal;font-size:22px;font-weight:500;letter-spacing:-.02em;color:#a8a8a8}
.pg-stats span{font-size:17px;line-height:1.4;color:#c4c4c4}
@media (max-width:860px){
.pg{grid-template-columns:minmax(0,1fr)}
.pg-detect{padding:20px 18px}
.pg-stats li{padding:18px 16px}
.pg-stats b{font-size:34px}
}
`;
