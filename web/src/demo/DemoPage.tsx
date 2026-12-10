import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Play, RotateCcw, SlidersHorizontal, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Logo, Toggle } from "../components/ui";
import {
  type Alert,
  type Case,
  type DemoState,
  type LiveEvent,
  type Metrics,
  type Session,
  type Transfer,
  TOKEN,
  api,
  getState,
} from "../lib/api";
import { type StreamState, useEvents } from "../lib/useEvents";
import { CaseDetail, EventLog, Kpis, Queue } from "./Console";
import { Finale, type Focus, ShowBar, type ShowFinale, type ShowStep } from "./Director";
import { ClientPhone, PhoneFrame, TrustedPhone } from "./Phones";

const LOG_SIZE = 14;

function StreamDot({ label, state }: { label: string; state: StreamState }) {
  const color = state === "live" ? "bg-ok" : state === "connecting" ? "bg-warn" : "bg-danger";
  return (
    <span className="chip flex items-center gap-1.5 text-muted" title={`Поток событий: ${state}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export default function DemoPage() {
  const [state, setState] = useState<DemoState | null>(null);
  const [fatal, setFatal] = useState("");
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [transfer, setTransfer] = useState<Transfer | null>(null);
  const [busy, setBusy] = useState(false);
  const [cases, setCases] = useState<Case[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [stoplist, setStoplist] = useState<string[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [log, setLog] = useState<LiveEvent[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [showSignals, setShowSignals] = useState(false);
  const [show, setShow] = useState<ShowStep | null>(null);
  const [finale, setFinale] = useState<ShowFinale | null>(null);

  const scenario = useMemo(() => state?.scenarios.find((s) => s.id === scenarioId) ?? null, [state, scenarioId]);
  const client = useMemo(
    () => state?.clients.find((c) => c.id === (scenario?.client_id ?? "saule")) ?? null,
    [state, scenario],
  );
  const clientId = client?.id ?? "saule";

  const notify = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout((notify as unknown as { t?: number }).t);
    (notify as unknown as { t?: number }).t = window.setTimeout(() => setToast(""), 4200);
  }, []);

  const loadConsole = useCallback(async () => {
    const [c, m, s, b] = await Promise.all([
      api<Case[]>("/api/cases", TOKEN.analyst),
      api<Metrics>("/api/metrics", TOKEN.analyst),
      api<string[]>("/api/stoplist", TOKEN.analyst),
      api<Record<string, number>>("/api/balances", TOKEN.analyst),
    ]);
    setCases(c);
    setMetrics(m);
    setStoplist(s);
    setBalances(b);
    setSelected((cur) => (cur && c.some((x) => x.id === cur) ? cur : (c[0]?.id ?? null)));
  }, []);

  const loadAlerts = useCallback(async (id: string) => {
    setAlerts(await api<Alert[]>("/api/alerts", TOKEN.trusted(id)));
  }, []);

  const pick = useCallback((s: DemoState, id: string) => {
    const sc = s.scenarios.find((x) => x.id === id);
    setScenarioId(id);
    setSession(sc ? { ...sc.session, local_hour: new Date().getHours() } : null);
    setTransfer(null);
  }, []);

  useEffect(() => {
    getState()
      .then((s) => {
        setState(s);
        pick(s, s.scenarios[0].id);
        return loadConsole();
      })
      .catch((e: Error) => setFatal(e.message));
  }, [loadConsole, pick]);

  useEffect(() => {
    if (state) loadAlerts(clientId).catch(() => undefined);
  }, [state, clientId, loadAlerts]);

  // --- live streams: one per role, each with its own token and its own view of the journal ---------------
  const refetch = useRef<number | undefined>(undefined);
  const analystStream = useEvents(state ? TOKEN.analyst : null, (e) => {
    setLog((l) => [e, ...l].slice(0, LOG_SIZE));
    window.clearTimeout(refetch.current);
    refetch.current = window.setTimeout(() => loadConsole().catch(() => undefined), 120);
    if (e.kind === "demo.reset") {
      setTransfer(null);
      setAlerts([]);
    }
  });
  const clientStream = useEvents(state ? TOKEN.client(clientId) : null, (e) => {
    const doc = e.data as unknown as Transfer;
    if (e.kind.startsWith("transfer.")) setTransfer((t) => (t && t.id === doc.id ? doc : t));
  });
  const trustedStream = useEvents(state ? TOKEN.trusted(clientId) : null, (e) => {
    if (!e.kind.startsWith("alert.")) return;
    const alert = e.data as unknown as Alert;
    setAlerts((list) => [alert, ...list.filter((a) => a.id !== alert.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)));
  });

  // --- actions -----------------------------------------------------------------------------------------------
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      notify(`Ошибка: ${(e as Error).message}`);
    }
  };
  const clientToken = TOKEN.client(clientId);
  const actions = {
    send: (form: { recipient_id: string; amount: number; purpose: string }) =>
      run(async () => {
        setBusy(true);
        try {
          setTransfer(
            await api<Transfer>("/api/transfers", clientToken, {
              method: "POST",
              body: { client_id: clientId, ...form, session },
            }),
          );
        } finally {
          setBusy(false);
        }
      }),
    answer: (text: string, instructed: boolean) =>
      run(async () => {
        if (!transfer) return;
        setBusy(true);
        try {
          setTransfer(
            await api<Transfer>(`/api/transfers/${transfer.id}/answer`, clientToken, {
              method: "POST",
              body: { answer: text, someone_instructing: instructed },
            }),
          );
        } finally {
          setBusy(false);
        }
      }),
    confirm: () =>
      run(async () => {
        if (transfer) setTransfer(await api<Transfer>(`/api/transfers/${transfer.id}/confirm`, clientToken, { method: "POST" }));
      }),
    cancel: () =>
      run(async () => {
        if (transfer) setTransfer(await api<Transfer>(`/api/transfers/${transfer.id}/cancel`, clientToken, { method: "POST" }));
      }),
    reset: () => setTransfer(null),
  };
  const respond = (a: Alert, response: "scam" | "ok") =>
    run(async () => {
      await api(`/api/alerts/${a.id}/respond`, TOKEN.trusted(a.client_id), { method: "POST", body: { response } });
    });
  const decide = (decision: "reject" | "release" | "false_positive") =>
    run(async () => {
      if (selected) await api(`/api/cases/${selected}/decision`, TOKEN.analyst, { method: "POST", body: { decision } });
    });
  const resetDemo = () =>
    run(async () => {
      if (!window.confirm("Сбросить демо? Переводы, кейсы и уведомления удалятся, история пересоздастся.")) return;
      await api("/api/demo/reset", TOKEN.analyst, { method: "POST" });
      if (state) pick(state, state.scenarios[0].id);
      setSelected(null);
      await loadConsole();
    });

  // --- «Сыграть всё»: scenario 2 end to end through the real API, with captions for the stage -------------
  const live = useRef({ transfer, alerts, cases });
  live.current = { transfer, alerts, cases };
  const showGen = useRef(0);
  const paused = useRef(false);
  const skip = useRef<(() => void) | null>(null);

  const stopped = (g: number) => g !== showGen.current;
  const wait = (ms: number, g: number) =>
    new Promise<void>((resolve, reject) => {
      let left = ms;
      let last = performance.now();
      skip.current = () => (left = 0);
      const tick = () => {
        if (stopped(g)) return reject(new Error("stopped"));
        const now = performance.now();
        if (!paused.current) left -= now - last;
        last = now;
        if (left <= 0) return resolve();
        window.setTimeout(tick, 50);
      };
      window.setTimeout(tick, 50);
    });
  const until = async (ready: () => boolean, g: number, what: string) => {
    const t0 = performance.now();
    while (!ready()) {
      if (stopped(g)) throw new Error("stopped");
      if (performance.now() - t0 > 20000) throw new Error(`не дождались: ${what}`);
      await new Promise((r) => window.setTimeout(r, 100));
    }
  };

  const stopShow = () => {
    showGen.current++;
    paused.current = false;
    setShow(null);
  };

  const playAll = async () => {
    const sc = state?.scenarios.find((x) => x.id === "fake_security");
    if (!state || !sc) return;
    const g = ++showGen.current;
    paused.current = false;
    setFinale(null);
    const total = 7;
    const step = (n: number, focus: Focus, caption: string, sub?: string, quote?: string) =>
      setShow({ step: n, total, focus, caption, sub, quote, paused: false });
    const who = state.clients.find((c) => c.id === sc.client_id);
    const first = who?.name.split(" ")[0] ?? "Клиент";
    const daughter = who?.trusted_contact ? `${who.trusted_contact.relation === "дочь" ? "Дочь" : who.trusted_contact.relation} ${who.trusted_contact.name}` : "Близкий";
    const token = TOKEN.client(sc.client_id);
    try {
      step(1, null, "Готовим чистое демо", "Сброс переводов и кейсов");
      await api("/api/demo/reset", TOKEN.analyst, { method: "POST" });
      pick(state, sc.id);
      setSelected(null);
      setAlerts([]);
      await loadConsole();

      step(1, "client", `${first} звонит «служба безопасности банка»`, "Звонок идёт на второй телефон — приложение банка его не видит. «На вас оформляют кредит, переведите деньги на защищённый счёт».");
      await wait(5500, g);

      step(2, "client", `${first} сама переводит ${(sc.amount / 1000).toLocaleString("ru-RU")} тысяч тенге`, "Свой телефон, свой пароль, свой код. Для банка это обычный перевод.");
      await wait(2500, g);
      const sent = await api<Transfer>("/api/transfers", token, {
        method: "POST",
        body: {
          client_id: sc.client_id,
          recipient_id: sc.recipient_id,
          amount: sc.amount,
          purpose: sc.purpose,
          session: { ...sc.session, local_hour: new Date().getHours() },
        },
      });
      if (stopped(g)) return;
      setTransfer(sent);
      await wait(1500, g);

      const why = sent.assessment.reasons
        .filter((r) => r.points > 0)
        .slice(0, 2)
        .map((r) => r.text)
        .join(" · ");
      step(3, "client", `Балл риска ${sent.assessment.score} из 100 — Qorgan спрашивает: «Зачем вы переводите?»`, why);
      await wait(5000, g);

      let held = sent;
      if (sent.status === "awaiting_answer" && sc.suggested_answer) {
        step(4, "client", `${first} отвечает так, как ей продиктовали`, "И на вопрос «вам кто-то подсказывает?» говорит «нет».", sc.suggested_answer);
        await wait(Math.min(7000, 1800 + sc.suggested_answer.length * 18), g);
        held = await api<Transfer>(`/api/transfers/${sent.id}/answer`, token, {
          method: "POST",
          body: { answer: sc.suggested_answer, someone_instructing: false },
        });
        if (stopped(g)) return;
        setTransfer(held);
      }

      step(5, "client", "ИИ узнал схему по её же словам — перевод задержан", "Деньги остаются на счёте. Специалист банка перезвонит в течение 15 минут.");
      await wait(5000, g);

      step(6, "trusted", `${daughter} получает сигнал`, "Без суммы и получателя: только что маме, возможно, звонят мошенники.");
      await until(() => live.current.alerts.some((a) => a.transfer_id === held.id), g, "сигнал близкому");
      await wait(4000, g);
      const alert = live.current.alerts.find((a) => a.transfer_id === held.id);
      if (alert && alert.status === "new") {
        await api(`/api/alerts/${alert.id}/respond`, TOKEN.trusted(alert.client_id), { method: "POST", body: { response: "scam" } });
        step(6, "trusted", `${daughter} отвечает: «Это мошенники»`, "Её ответ сразу попадает в кейс аналитика.");
        await wait(3500, g);
      }

      step(7, "analyst", "Аналитик видит кейс целиком", "Балл и причины, ответ клиента, схема, сигнал близкого — и срок 15 минут.");
      await until(() => live.current.cases.some((c) => c.id === held.id), g, "кейс у аналитика");
      setSelected(held.id);
      await wait(6000, g);
      await api(`/api/cases/${held.id}/decision`, TOKEN.analyst, { method: "POST", body: { decision: "reject" } });
      step(7, "analyst", "Перевод отклонён, счёт получателя — в стоп-листе", "Следующей жертве на этот счёт перевести уже не дадут.");
      await loadConsole();
      await wait(3500, g);
      setShow(null);
      setFinale({ amount: sc.amount, score: held.assessment.score, client: first });
    } catch (e) {
      if ((e as Error).message === "stopped" || stopped(g)) return;
      setShow(null);
      notify(`Сценарий остановлен: ${(e as Error).message}`);
    }
  };

  // keyboard for the stage: space pauses, → skips the wait, Esc stops
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.key === " ") {
        e.preventDefault();
        paused.current = !paused.current;
        setShow((s) => (s ? { ...s, paused: paused.current } : s));
      } else if (e.key === "ArrowRight") skip.current?.();
      else if (e.key === "Escape") stopShow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  // the panel in focus comes into view on narrow screens
  useEffect(() => {
    const focus = show?.focus;
    if (!focus) return;
    document.querySelector(`[data-panel="${focus}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [show?.focus]);

  if (fatal)
    return (
      <main className="grid min-h-svh place-items-center p-6 text-center">
        <div className="glass max-w-md p-8">
          <WifiOff className="mx-auto text-danger" size={32} aria-hidden="true" />
          <h1 className="mt-4 text-xl font-bold">Нет связи с сервером Qorgan</h1>
          <p className="mt-2 text-sm text-muted">
            {fatal}. Запустите <code className="font-mono text-accent-ink">make demo</code> и откройте демо с него.
          </p>
          <button type="button" className="btn btn-primary mt-6" onClick={() => window.location.reload()}>
            Повторить
          </button>
        </div>
      </main>
    );

  const selectedCase = cases.find((c) => c.id === selected) ?? null;

  return (
    <div className="min-h-svh">
      <header className="z-40 border-b border-line bg-bg/80 backdrop-blur-xl md:sticky md:top-0">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <a href="#/" className="btn btn-ghost btn-sm" aria-label="Вернуться на сайт">
            <ArrowLeft size={16} aria-hidden="true" />
          </a>
          <div className="flex items-center gap-2 font-extrabold">
            <Logo size={24} /> Qorgan <span className="font-mono text-xs font-normal text-muted">live demo</span>
          </div>
          {state && (
            <span
              className={`chip ${state.ai_mode === "llm" ? "border-ok/30 text-ok" : "border-accent/30 text-accent-ink"}`}
              title={state.ai_mode === "llm" ? "Ответы анализирует языковая модель" : "Без ключа LLM: офлайн-классификатор, без интернета"}
            >
              ИИ: {state.ai_mode === "llm" ? "LLM" : "офлайн-классификатор"}
            </span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button type="button" className="btn btn-primary btn-sm min-h-10" onClick={() => void playAll()} disabled={!state || Boolean(show)}>
              <Play size={16} aria-hidden="true" /> Сыграть всё
            </button>
            <StreamDot label="клиент" state={clientStream} />
            <StreamDot label="близкий" state={trustedStream} />
            <StreamDot label="аналитик" state={analystStream} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetDemo}>
              <RotateCcw size={16} aria-hidden="true" /> Сбросить
            </button>
          </div>
        </div>
        <div className="mx-auto max-w-[1680px] px-4 pb-3 sm:px-6">
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Сценарии демо">
            {state?.scenarios.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={s.id === scenarioId}
                onClick={() => state && pick(state, s.id)}
                className={`min-h-10 shrink-0 rounded-full border px-3.5 text-sm transition-colors ${
                  s.id === scenarioId ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                {s.title}
              </button>
            ))}
          </div>
          {scenario && (
            <div className="mt-2 flex flex-wrap items-start gap-3">
              <p className="max-w-4xl flex-1 text-sm text-muted">{scenario.story}</p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={showSignals}
                onClick={() => setShowSignals((v) => !v)}
              >
                <SlidersHorizontal size={16} aria-hidden="true" /> Сигналы телефона
              </button>
            </div>
          )}
          <AnimatePresence>
            {showSignals && session && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.2 } }}
                exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
                className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6"
              >
                <Toggle label="Идёт звонок" checked={session.on_call} onChange={(v) => setSession({ ...session, on_call: v })} />
                <Toggle
                  label="Номер не из контактов"
                  checked={session.caller_unknown}
                  onChange={(v) => setSession({ ...session, caller_unknown: v })}
                />
                <label className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-line px-3 text-sm">
                  Минут звонка
                  <input
                    type="number"
                    min={0}
                    max={600}
                    className="field w-20 font-mono"
                    value={session.call_minutes}
                    onChange={(e) => setSession({ ...session, call_minutes: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>
                <Toggle
                  label="Удалённый доступ"
                  checked={session.remote_access_app}
                  onChange={(v) => setSession({ ...session, remote_access_app: v })}
                />
                <Toggle
                  label="Новое устройство"
                  checked={session.new_device_24h}
                  onChange={(v) => setSession({ ...session, new_device_24h: v })}
                />
                <Toggle
                  label="«Телеком Антифрод»"
                  checked={session.telecom_fraud_flag}
                  onChange={(v) => setSession({ ...session, telecom_fraud_flag: v })}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <main
        data-focus={show?.focus ?? "none"}
        className={`demo-stage mx-auto grid max-w-[1680px] gap-5 px-4 py-6 sm:px-6 md:grid-cols-2 2xl:grid-cols-[350px_320px_minmax(0,1fr)] ${show ? "pb-64" : ""}`}
      >
        {state && client ? (
          <>
            <div data-panel="client" className="demo-panel min-w-0">
            <PhoneFrame
              label="Телефон клиента"
              title="Клиент"
              subtitle={`${client.name}, ${client.age}, ${client.city}`}
              session={session ?? undefined}
            >
              <ClientPhone
                client={client}
                balance={balances[client.id] ?? client.balance}
                recipients={state.recipients}
                scenario={scenario}
                transfer={transfer}
                busy={busy}
                actions={actions}
              />
            </PhoneFrame>
            </div>
            <div data-panel="trusted" className="demo-panel min-w-0">
            <PhoneFrame
              label="Телефон доверенного лица"
              title="Доверенное лицо"
              subtitle={client.trusted_contact ? `${client.trusted_contact.name}, ${client.trusted_contact.relation}` : "не назначено"}
            >
              <TrustedPhone client={client} alerts={alerts} respond={respond} notify={notify} />
            </PhoneFrame>
            </div>
          </>
        ) : (
          <>
            <div className="h-[640px] animate-pulse rounded-[2.25rem] bg-white/5" />
            <div className="h-[640px] animate-pulse rounded-[2.25rem] bg-white/5" />
          </>
        )}

        <section data-panel="analyst" aria-label="Консоль аналитика" className="demo-panel flex min-w-0 flex-col md:col-span-2 2xl:col-span-1">
          <div className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="text-sm font-bold">Консоль аналитика антифрода</h2>
            <span className="text-xs text-muted">обновляется по событиям, без опроса</span>
          </div>
          <div className="glass @container flex flex-1 flex-col gap-4 p-4">
            <Kpis metrics={metrics} />
            <div className="grid min-h-0 flex-1 gap-4 @3xl:grid-cols-[300px_minmax(0,1fr)]">
              <div className="flex min-h-0 flex-col gap-4">
                <div className="max-h-[440px] overflow-y-auto pr-1 @3xl:max-h-[520px]">
                  <Queue cases={cases} selected={selected} onSelect={setSelected} />
                </div>
                <div className="rounded-2xl border border-line p-3">
                  <h3 className="mb-2 font-mono text-xs tracking-widest text-muted uppercase">Поток событий · SSE</h3>
                  <EventLog events={log} />
                </div>
              </div>
              <div className="min-w-0">
                <CaseDetail
                  c={selectedCase}
                  recipient={state?.recipients.find((r) => r.id === selectedCase?.recipient_id)}
                  stoplisted={Boolean(selectedCase && stoplist.includes(selectedCase.recipient_id))}
                  decide={decide}
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      <style>{STAGE_CSS}</style>
      <AnimatePresence>
        {show && (
          <ShowBar
            show={show}
            onPause={() => {
              paused.current = !paused.current;
              setShow((s) => (s ? { ...s, paused: paused.current } : s));
            }}
            onNext={() => skip.current?.()}
            onStop={stopShow}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {finale && <Finale finale={finale} onAgain={() => void playAll()} onClose={() => setFinale(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            initial={{ opacity: 0, x: 60, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, x: 60, scale: 0.9, transition: { duration: 0.18 } }}
            className="glass fixed right-5 bottom-5 z-50 max-w-sm p-4 text-sm"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** While the scripted run plays, the panel in focus glows and the others step back. */
const STAGE_CSS = `
.demo-panel{transition:opacity .35s ease,transform .35s cubic-bezier(.22,1,.36,1),filter .35s ease}
.demo-stage:not([data-focus="none"]) .demo-panel{opacity:.38;filter:saturate(.6)}
.demo-stage[data-focus="client"] [data-panel="client"],
.demo-stage[data-focus="trusted"] [data-panel="trusted"],
.demo-stage[data-focus="analyst"] [data-panel="analyst"]{opacity:1;filter:none;transform:translateY(-4px)}
.demo-stage[data-focus="client"] [data-panel="client"] > *,
.demo-stage[data-focus="trusted"] [data-panel="trusted"] > *{box-shadow:0 0 0 2px rgba(169,220,255,.55),0 0 60px -10px rgba(169,220,255,.45);border-radius:2.25rem}
.demo-stage[data-focus="analyst"] [data-panel="analyst"] .glass{box-shadow:0 0 0 2px rgba(169,220,255,.55),0 0 60px -10px rgba(169,220,255,.45)}
@media (prefers-reduced-motion:reduce){.demo-panel{transition:none;transform:none!important}}
`;
