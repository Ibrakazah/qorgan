import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, RotateCcw, SlidersHorizontal, WifiOff } from "lucide-react";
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

      <main className="mx-auto grid max-w-[1680px] gap-5 px-4 py-6 sm:px-6 md:grid-cols-2 2xl:grid-cols-[350px_320px_minmax(0,1fr)]">
        {state && client ? (
          <>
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
            <PhoneFrame
              label="Телефон доверенного лица"
              title="Доверенное лицо"
              subtitle={client.trusted_contact ? `${client.trusted_contact.name}, ${client.trusted_contact.relation}` : "не назначено"}
            >
              <TrustedPhone client={client} alerts={alerts} respond={respond} notify={notify} />
            </PhoneFrame>
          </>
        ) : (
          <>
            <div className="h-[640px] animate-pulse rounded-[2.25rem] bg-white/5" />
            <div className="h-[640px] animate-pulse rounded-[2.25rem] bg-white/5" />
          </>
        )}

        <section aria-label="Консоль аналитика" className="flex min-w-0 flex-col md:col-span-2 2xl:col-span-1">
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
