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
  { value: 84, suffix: " из 84", label: "мошеннических ответов поймал Claude" },
  { value: 1.6, digits: 1, suffix: " с", label: "медианный ответ ИИ на проверке" },
  { value: 179, suffix: "", label: "автотестов проходят" },
  { value: 25, suffix: "", label: "методов API у продукта" },
] as const;

const BUILT = [
  { title: "Ядро защиты", text: "Балл риска, вопрос «зачем», доверенный человек, очередь аналитика.", href: "" },
  { title: "Живые события", text: "Три роли обновляются мгновенно, у кейса есть приоритет и срок 15 минут.", href: "" },
  { title: "Разбор звонка", text: "Запись звонка с приёмами давления по ходу речи.", href: "sh-call" },
  { title: "Голосовая проверка", text: "Qorgan спрашивает вслух на русском и казахском.", href: "sh-voice" },
  { title: "Тренажёр", text: "Учебный звонок: «мошенника» играет ИИ.", href: "sh-train" },
  { title: "Радар дропов", text: "Счёт-прокладку видно по поведению, а не по жалобе.", href: "sh-radar" },
] as const;

const ruNumber = (v: number, digits: number) => v.toFixed(digits).replace(".", ",");

export default function ProgressBoard({ onGo }: { onGo: (id: string) => void }) {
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
        <div className="pg-h">Сколько мошеннических ответов ловим</div>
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
          Один и тот же тест: 112 ответов на русском, казахском и транслите. Claude дал 2 ложные тревоги на 28 честных ответов. Данные синтетические: на живых клиентах точность будет другой.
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

      <ol className="pg-built">
        {BUILT.map((b) => (
          <li key={b.title}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div>
              <b>{b.title}</b>
              <span>{b.text}</span>
              {b.href ? (
                <button type="button" onClick={() => onGo(b.href)}>
                  Посмотреть
                </button>
              ) : null}
            </div>
          </li>
        ))}
        <li className="pg-next">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <b>Дальше: пилот с банком</b>
            <span>Проверить на обезличенной истории инцидентов и измерить ложные задержки.</span>
          </div>
        </li>
      </ol>
    </div>
  );
}

const CSS = `
.pg{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;margin-top:38px;text-align:left}
.pg-detect,.pg-stats li,.pg-built li{background:#111;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.pg-detect{display:flex;flex-direction:column;justify-content:center;gap:18px;padding:26px 28px;border-radius:22px}
.pg-h{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7d7d7d}
.pg-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px 12px}
.pg-row span{font-size:15px;color:#bdbdbd}
.pg-row b{font-size:34px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#9a9a9a;font-variant-numeric:tabular-nums}
.pg-top span{color:#f2f2f2;font-weight:600}
.pg-top b{font-size:54px;color:#a9dcff}
.pg-bar{grid-column:1/-1;height:8px;border-radius:8px;overflow:hidden;background:rgba(255,255,255,.06)}
.pg-bar i{display:block;height:100%;border-radius:8px;background:#555;transform-origin:0 50%}
.pg-mid .pg-bar i{background:#8a8a8a}
.pg-top .pg-bar i{background:linear-gradient(90deg,#5f9fc9,#a9dcff)}
.pg-note{margin:0;font-size:13px;line-height:1.55;color:#8d8d8d}
.pg-stats{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:0;padding:0;list-style:none}
.pg-stats li{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:22px 22px;border-radius:22px}
.pg-stats b{font-size:44px;line-height:1;font-weight:600;letter-spacing:-.04em;color:#f2f2f2;font-variant-numeric:tabular-nums}
.pg-stats b i{font-style:normal;font-size:20px;font-weight:500;letter-spacing:-.02em;color:#8d8d8d}
.pg-stats span{font-size:13.5px;line-height:1.45;color:#9a9a9a}
.pg-built{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:0;padding:0;list-style:none}
.pg-built li{display:flex;gap:12px;padding:18px 18px 16px;border-radius:18px}
.pg-built svg{flex:none;margin-top:2px;color:#7ad9a4}
.pg-built li div{display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0}
.pg-built b{font-size:16px;font-weight:600;color:#f2f2f2}
.pg-built span{font-size:13.5px;line-height:1.5;color:#9a9a9a}
.pg-built button{min-height:44px;margin:auto 0 -10px;font-size:13.5px;color:#a9dcff;text-decoration:underline;text-underline-offset:3px}
.pg-built button:focus-visible{outline:2px solid #a9dcff;outline-offset:3px}
.pg-built li.pg-next{background:rgba(169,220,255,.06);box-shadow:inset 0 0 0 1px rgba(169,220,255,.25)}
.pg-next svg{color:#a9dcff}
@media (max-width:860px){
.pg{grid-template-columns:minmax(0,1fr)}
.pg-detect{padding:20px 18px}
.pg-stats li{padding:18px 16px}
.pg-stats b{font-size:34px}
.pg-built{grid-template-columns:minmax(0,1fr)}
}
`;
