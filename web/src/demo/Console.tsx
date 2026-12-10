import { AnimatePresence, motion } from "framer-motion";
import { Activity, Ban, CircleCheck, Clock3, Flag, Inbox, Radio, ShieldX, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { EASE_OUT, Pill, ScoreRing } from "../components/ui";
import type { Case, LiveEvent, Metrics, Recipient } from "../lib/api";
import { GROUP, STATUS, STATUS_TONE, clock, money, sourceLabel } from "../lib/format";

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

function Sla({ due }: { due: string }) {
  const now = useNow();
  const left = Math.round((new Date(due).getTime() - now) / 1000);
  const late = left < 0;
  const abs = Math.abs(left);
  const text = `${late ? "−" : ""}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
  return (
    <span className={`inline-flex items-center gap-1 font-mono text-xs ${late ? "text-danger" : "text-muted"}`} title="SLA перезвона клиенту">
      <Timer size={12} aria-hidden="true" /> {text}
    </span>
  );
}

export function Kpis({ metrics }: { metrics: Metrics | null }) {
  const items = metrics
    ? [
        [money(metrics.prevented_amount), "предотвращено", "text-ok"],
        [String(metrics.open_cases), "ждут решения", metrics.open_cases ? "text-warn" : ""],
        [String(metrics.overdue_cases), "просрочен SLA", metrics.overdue_cases ? "text-danger" : ""],
        [`${(metrics.friction_rate * 100).toFixed(1).replace(".", ",")}%`, `с вмешательством из ${metrics.transfers_total}`, ""],
        [String(metrics.false_positives), "ложных срабатываний", ""],
      ]
    : [];
  return (
    <div className="grid grid-cols-2 gap-2 @lg:grid-cols-3 @3xl:grid-cols-5">
      {metrics
        ? items.map(([v, l, c]) => (
            <div key={l} className="rounded-xl border border-line bg-white/[0.03] px-3 py-2.5">
              <div className={`font-mono text-lg font-bold ${c}`}>{v}</div>
              <div className="text-[11px] leading-tight text-muted">{l}</div>
            </div>
          ))
        : Array.from({ length: 5 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />)}
    </div>
  );
}

export function Queue({ cases, selected, onSelect }: { cases: Case[]; selected: string | null; onSelect: (id: string) => void }) {
  if (!cases.length)
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted">
        <Inbox size={28} className="text-faint" aria-hidden="true" />
        Очередь пуста. Сюда попадают переводы, где Qorgan вмешался.
      </div>
    );
  return (
    <ul className="space-y-1.5" aria-label="Очередь кейсов">
      <AnimatePresence initial={false}>
        {cases.map((c) => (
          <motion.li
            key={c.id}
            layout
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.25, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
          >
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={selected === c.id}
              className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                selected === c.id ? "border-accent/60 bg-accent/10" : "border-transparent bg-white/[0.03] hover:border-line-strong"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold">{money(c.amount)}</span>
                <Pill tone={STATUS_TONE[c.status]}>{STATUS[c.status]}</Pill>
              </div>
              <div className="mt-1 truncate text-xs text-muted">
                {c.client_name} → {c.recipient_name}
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                <span className="text-faint">
                  риск {c.assessment.score} · {clock(c.created_at)}
                </span>
                {c.status === "held" && (
                  <span className="flex items-center gap-2">
                    {c.sla_due_at && <Sla due={c.sla_due_at} />}
                    <span className="rounded-md bg-danger-bg px-1.5 font-mono font-bold text-danger" title="Приоритет">
                      P{c.priority}
                    </span>
                  </span>
                )}
              </div>
            </button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function Kv({ k, v, flag }: { k: string; v: string; flag?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5 text-sm last:border-0">
      <span className="text-muted">{k}</span>
      <b className={flag ? "text-danger" : ""}>{v}</b>
    </div>
  );
}

export function CaseDetail({
  c,
  recipient,
  stoplisted,
  decide,
}: {
  c: Case | null;
  recipient: Recipient | undefined;
  stoplisted: boolean;
  decide: (decision: "reject" | "release" | "false_positive") => void;
}) {
  if (!c) return <div className="grid h-full place-items-center py-16 text-sm text-muted">Выберите кейс в очереди.</div>;
  const a = c.assessment;
  const ch = c.check;
  const maxPts = Math.max(...a.reasons.map((r) => Math.abs(r.points)), 1);
  return (
    <motion.div key={c.id} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.2 } }} className="space-y-4">
      <div className="flex flex-wrap items-center gap-5">
        <ScoreRing score={a.score} size={104} label="риск" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-2xl font-bold">{money(c.amount)}</span>
            <Pill tone={STATUS_TONE[c.status]}>{STATUS[c.status]}</Pill>
            {c.status === "held" && <Pill tone="danger">приоритет {c.priority}</Pill>}
          </div>
          <p className="mt-1 text-sm text-muted">
            {c.client_name} → {c.recipient_name} ({c.recipient_bank}) · <span className="font-mono">{c.id}</span>
          </p>
          <p className="text-sm text-muted">Назначение: «{c.purpose || "—"}»</p>
          {c.status === "held" && c.priority_reasons.length > 0 && (
            <p className="mt-1 text-xs text-faint">Приоритет: {c.priority_reasons.join(" · ")}</p>
          )}
        </div>
      </div>

      <section className="rounded-2xl border border-line p-4">
        <h3 className="mb-3 font-mono text-xs tracking-widest text-muted uppercase">Почему {a.score}/100</h3>
        <ul className="space-y-2">
          {a.reasons.map((r) => (
            <li key={r.code} className="text-sm">
              <div className="flex justify-between gap-3">
                <span>
                  {r.text} <span className="text-xs text-faint">· {GROUP[r.group]}</span>
                </span>
                <span className={`font-mono font-bold ${r.points < 0 ? "text-ok" : ""}`}>
                  {r.points > 0 ? "+" : ""}
                  {r.points}
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/5">
                <motion.div
                  className={`h-full rounded-full ${r.points < 0 ? "bg-ok" : "bg-gradient-to-r from-accent to-accent-3"}`}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.abs(r.points) / maxPts }}
                  style={{ originX: 0 }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 @4xl:grid-cols-2">
        <section className="rounded-2xl border border-line p-4">
          <h3 className="mb-3 font-mono text-xs tracking-widest text-muted uppercase">Ответ клиента и ИИ</h3>
          {ch ? (
            <div className="space-y-2 text-sm">
              <blockquote className="rounded-xl border-l-2 border-accent bg-white/[0.03] px-3 py-2 italic">{ch.answer}</blockquote>
              <Kv k="Схема" v={ch.script_title} flag={ch.verdict.script !== "none"} />
              <Kv k="Уверенность" v={`${Math.round(ch.verdict.confidence * 100)}%`} />
              {ch.verdict.signals.length > 0 && <p className="text-muted">Признаки: {ch.verdict.signals.join("; ")}</p>}
              {ch.instructed && <p className="text-danger">Клиент ответил: «да, мне сейчас говорят, что нажимать»</p>}
              <p className="text-xs text-faint">
                {sourceLabel(ch.source)} · {ch.decision_reason}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">Проверочный диалог не проводился.</p>
          )}
        </section>
        <section className="rounded-2xl border border-line p-4">
          <h3 className="mb-3 font-mono text-xs tracking-widest text-muted uppercase">Получатель</h3>
          {recipient && (
            <div>
              {recipient.account_age_days === null ? (
                <Kv k="Поведение счёта" v="нет данных — другой банк" />
              ) : (
                <>
                  <Kv k="Возраст счёта" v={`${recipient.account_age_days} дн.`} flag={recipient.account_age_days < 30} />
                  <Kv
                    k="Отправителей за 24 ч"
                    v={String(recipient.unique_senders_24h)}
                    flag={(recipient.unique_senders_24h ?? 0) >= 10}
                  />
                  <Kv
                    k="Вывод за 24 ч"
                    v={`${Math.round((recipient.cash_out_ratio_24h ?? 0) * 100)}%`}
                    flag={(recipient.cash_out_ratio_24h ?? 0) >= 0.8}
                  />
                </>
              )}
              <Kv k="«Серый» список АФЦ" v={recipient.in_afc_graylist ? "да" : "нет"} flag={recipient.in_afc_graylist} />
              <Kv
                k="Стоп-лист / «чёрный» список"
                v={stoplisted ? "стоп-лист банка" : recipient.in_antifraud_db ? "да" : "нет"}
                flag={stoplisted || recipient.in_antifraud_db}
              />
              <Kv
                k="Доверенное лицо"
                v={
                  c.trusted_response === "scam"
                    ? "«это мошенники»"
                    : c.trusted_response === "ok"
                      ? "подтверждает"
                      : c.alert_id
                        ? "ещё не ответило"
                        : "нет"
                }
                flag={c.trusted_response === "scam"}
              />
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-line p-4">
        <h3 className="mb-3 font-mono text-xs tracking-widest text-muted uppercase">Хронология</h3>
        <ol className="space-y-1.5 text-sm">
          {c.timeline.map((e, i) => (
            <li key={i} className="grid grid-cols-[44px_96px_1fr] gap-2">
              <span className="font-mono text-xs text-faint">{clock(e.at)}</span>
              <b className="truncate">{e.actor}</b>
              <span className="text-muted">{e.text}</span>
            </li>
          ))}
        </ol>
      </section>

      {c.status === "held" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-danger" onClick={() => decide("reject")}>
            <Ban size={16} aria-hidden="true" /> Отклонить и заблокировать получателя
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => decide("release")}>
            <CircleCheck size={16} aria-hidden="true" /> Выпустить
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => decide("false_positive")}>
            <Flag size={16} aria-hidden="true" /> Ложное срабатывание
          </button>
        </div>
      ) : (
        c.analyst && (
          <p className="text-sm text-muted">
            Решение аналитика:{" "}
            {{ reject: "отклонён", release: "выпущен", false_positive: "ложное срабатывание" }[c.analyst.decision]} в{" "}
            {clock(c.analyst.at)}
          </p>
        )
      )}
    </motion.div>
  );
}

const KIND: Record<string, [string, typeof Activity]> = {
  "transfer.created": ["новый перевод", Activity],
  "transfer.updated": ["перевод изменён", Clock3],
  "alert.created": ["уведомление близкому", Radio],
  "alert.updated": ["ответ близкого", Radio],
  "stoplist.added": ["получатель в стоп-листе", ShieldX],
  "demo.reset": ["демо сброшено", Activity],
};

export function EventLog({ events }: { events: LiveEvent[] }) {
  return (
    <ol className="space-y-1 font-mono text-xs" aria-label="Поток событий аналитика" aria-live="polite">
      <AnimatePresence initial={false}>
        {events.map((e) => {
          const [label, Icon] = KIND[e.kind] ?? [e.kind, Activity];
          const data = e.data as { id?: string; status?: string };
          return (
            <motion.li
              key={e.seq}
              layout
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0, transition: { duration: 0.22 } }}
              className="flex items-center gap-2 text-muted"
            >
              <span className="text-faint">#{e.seq}</span>
              <Icon size={12} className="text-accent-3" aria-hidden="true" />
              <span className="truncate">
                {label}
                {data.id ? ` · ${data.id}` : ""}
                {data.status && e.kind.startsWith("transfer.") ? ` → ${STATUS[data.status as keyof typeof STATUS] ?? data.status}` : ""}
              </span>
            </motion.li>
          );
        })}
      </AnimatePresence>
      {events.length === 0 && <li className="text-faint">Ждём событий…</li>}
    </ol>
  );
}
