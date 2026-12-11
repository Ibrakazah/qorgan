import { AnimatePresence, motion } from "framer-motion";
import {
  BellRing,
  CircleCheck,
  CircleX,
  Loader2,
  Phone,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { EASE_OUT } from "../components/ui";
import type { Alert, Client, Recipient, Scenario, Session, Transfer } from "../lib/api";
import { QUICK, clock, money } from "../lib/format";

export function PhoneFrame({
  title,
  subtitle,
  session,
  children,
  label,
}: {
  title: string;
  subtitle: string;
  session?: Session;
  children: ReactNode;
  label: string;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <section aria-label={label} className="flex flex-col">
      <div className="mb-3 flex items-baseline justify-between px-1">
        <h2 className="text-sm font-bold">{title}</h2>
        <span className="truncate pl-2 text-xs text-muted">{subtitle}</span>
      </div>
      <div className="relative flex min-h-[640px] flex-1 flex-col overflow-hidden rounded-[2.25rem] border border-line-strong bg-surface p-1.5 shadow-[0_30px_80px_rgb(0_0_0/0.6)]">
        <div className="flex flex-1 flex-col overflow-hidden rounded-[1.9rem] bg-bg">
          <div className="flex items-center justify-between px-5 pt-3 pb-2 font-mono text-[11px] text-muted">
            <span>{now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span>
            <span className="h-5 w-20 rounded-full bg-surface-2" aria-hidden="true" />
            <span>5G</span>
          </div>
          {session?.on_call && (
            <div
              className={`mx-3 mb-2 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
                session.caller_unknown ? "bg-danger-bg text-danger" : "bg-ok-bg text-ok"
              }`}
            >
              <PhoneCall size={14} aria-hidden="true" className="animate-pulse" />
              {session.caller_unknown ? "Неизвестный номер" : "Звонок"} · {session.call_minutes}:00
            </div>
          )}
          <div className="flex flex-1 flex-col overflow-y-auto px-4 pb-5">{children}</div>
        </div>
      </div>
    </section>
  );
}

function Card({ tone, icon, title, children }: { tone?: "warn" | "info" | "danger"; icon?: ReactNode; title?: string; children: ReactNode }) {
  const cls =
    tone === "warn"
      ? "border-warn/25 bg-warn-bg"
      : tone === "info"
        ? "border-info/25 bg-info-bg"
        : tone === "danger"
          ? "border-danger/25 bg-danger-bg"
          : "border-line bg-white/[0.03]";
  return (
    <div className={`space-y-2 rounded-2xl border p-4 text-sm leading-relaxed ${cls}`}>
      {title && (
        <h3 className="flex items-center gap-2 text-base font-bold">
          {icon}
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

function Center({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center text-sm">{children}</div>;
}

const screen = {
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_OUT } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.16 } },
};

export interface ClientActions {
  send: (form: { recipient_id: string; amount: number; purpose: string }) => void;
  answer: (text: string, instructed: boolean) => void;
  confirm: () => void;
  cancel: () => void;
  reset: () => void;
}

export function ClientPhone({
  client,
  balance,
  recipients,
  scenario,
  transfer,
  busy,
  actions,
}: {
  client: Client;
  balance: number;
  recipients: Recipient[];
  scenario: Scenario | null;
  transfer: Transfer | null;
  busy: boolean;
  actions: ClientActions;
}) {
  const [recipientId, setRecipientId] = useState(scenario?.recipient_id ?? recipients[0]?.id ?? "");
  const [amount, setAmount] = useState(String(scenario?.amount ?? 10_000));
  const [purpose, setPurpose] = useState(scenario?.purpose ?? "");
  const [answer, setAnswer] = useState("");
  const [instructed, setInstructed] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setRecipientId(scenario?.recipient_id ?? recipients[0]?.id ?? "");
    setAmount(String(scenario?.amount ?? 10_000));
    setPurpose(scenario?.purpose ?? "");
    setAnswer("");
    setInstructed(null);
    setError("");
  }, [scenario, recipients]);

  const reasons = transfer?.assessment.reasons.filter((r) => r.points > 0).slice(0, 3) ?? [];
  const reasonList = reasons.length > 0 && (
    <ul className="list-disc space-y-1 pl-5">
      {reasons.map((r) => (
        <li key={r.code}>{r.text}</li>
      ))}
    </ul>
  );
  const view = busy ? "busy" : (transfer?.status ?? "form");

  const submit = () => {
    const value = Number(amount);
    if (!Number.isInteger(value) || value <= 0) return setError("Введите сумму больше нуля");
    if (value > balance) return setError(`Недостаточно средств: доступно ${money(balance)}`);
    setError("");
    actions.send({ recipient_id: recipientId, amount: value, purpose });
  };
  const submitAnswer = () => {
    if (answer.trim().replace(/[^\p{L}]/gu, "").length < 2) return setError("Напишите своими словами, зачем вы переводите");
    setError("");
    actions.answer(answer.trim(), instructed === true);
  };
  const newTransfer = (
    <button type="button" className="btn btn-ghost btn-sm" onClick={actions.reset}>
      Новый перевод
    </button>
  );

  return (
    <AnimatePresence mode="wait">
      <motion.div key={view} {...screen} className="flex flex-1 flex-col gap-3">
        {view === "busy" && (
          <Center>
            <Loader2 className="animate-spin text-accent-3" size={32} aria-hidden="true" />
            <span>Проверяем безопасность перевода…</span>
          </Center>
        )}

        {view === "form" && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <h3 className="mt-1 text-xl font-bold">Перевод</h3>
            <div className="rounded-2xl bg-gradient-to-br from-accent/30 to-accent-2/10 p-4">
              <div className="text-xs text-accent-ink">Счёт · {client.name.split(" ")[0]}</div>
              <div className="mt-1 font-mono text-2xl font-bold">{money(balance)}</div>
            </div>
            <label className="text-sm text-muted">
              Получатель
              <select className="field mt-1" value={recipientId} onChange={(e) => setRecipientId(e.target.value)}>
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.display_name} · {r.account_masked}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-muted">
              Сумма, ₸
              <input
                className="field mt-1 font-mono"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                aria-invalid={Boolean(error)}
                aria-describedby="amount-error"
              />
            </label>
            <label className="text-sm text-muted">
              Назначение
              <input className="field mt-1" maxLength={200} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
            </label>
            {error && (
              <p id="amount-error" className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary mt-1 w-full">
              Перевести
            </button>
          </form>
        )}

        {transfer && view === "executed" && (
          <Center>
            <CircleCheck className="text-ok" size={44} aria-hidden="true" />
            <h3 className="text-xl font-bold">Перевод выполнен</h3>
            <p>
              {money(transfer.amount)} → {transfer.recipient_name}
            </p>
            <p className="text-muted">
              {transfer.analyst
                ? "Специалист проверил и выпустил перевод."
                : transfer.assessment.level === "allow"
                  ? "Обычный перевод — без лишних вопросов."
                  : "Вы подтвердили перевод после предупреждения."}
            </p>
            {newTransfer}
          </Center>
        )}

        {transfer && view === "awaiting_confirmation" && (
          <>
            <Card tone="warn" icon={<TriangleAlert size={18} className="text-warn" aria-hidden="true" />} title="Проверьте перевод">
              <p>
                {money(transfer.amount)} → {transfer.recipient_name}
              </p>
              {reasonList}
              <p>{transfer.check?.advice ?? "Если вас кто-то торопит или диктует действия — остановитесь."}</p>
            </Card>
            <div className="mt-auto grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-ghost" onClick={actions.cancel}>
                Отменить
              </button>
              <button type="button" className="btn btn-primary" onClick={actions.confirm}>
                Перевести
              </button>
            </div>
          </>
        )}

        {transfer && view === "awaiting_answer" && (
          <>
            <Card tone="warn" icon={<TriangleAlert size={18} className="text-warn" aria-hidden="true" />} title="Одна минута перед переводом">
              <p>Мы проверяем переводы, похожие на обман. Вот что насторожило:</p>
              {reasonList}
              <p>Сотрудники банка и полиции никогда не просят переводить деньги.</p>
            </Card>
            <fieldset className="text-sm">
              <legend className="font-semibold">Вам сейчас кто-то говорит, что нажимать?</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {[
                  [true, "Да"],
                  [false, "Нет"],
                ].map(([v, t]) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={instructed === v}
                    onClick={() => setInstructed(v as boolean)}
                    className={`btn btn-sm ${instructed === v ? "btn-primary" : "btn-ghost"}`}
                  >
                    {t as string}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="text-sm font-semibold" htmlFor="answer">
              Зачем вы переводите и кто попросил?
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map(([chip, text]) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setAnswer(text)}
                  className="min-h-9 rounded-full border border-line px-3 text-xs text-muted transition-colors hover:border-accent hover:text-ink"
                >
                  {chip}
                </button>
              ))}
            </div>
            <textarea
              id="answer"
              className="field min-h-24 resize-none"
              maxLength={1500}
              placeholder="Например: маме на лекарства"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              aria-invalid={Boolean(error)}
            />
            {scenario?.suggested_answer && (
              <button
                type="button"
                className="flex min-h-9 items-center gap-1.5 self-start text-xs text-accent-ink hover:underline"
                onClick={() => setAnswer(scenario.suggested_answer ?? "")}
              >
                <Sparkles size={14} aria-hidden="true" /> вставить ответ из сценария
              </button>
            )}
            {error && (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <div className="mt-auto grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-ghost" onClick={actions.cancel}>
                Отменить
              </button>
              <button type="button" className="btn btn-primary" onClick={submitAnswer}>
                Отправить
              </button>
            </div>
          </>
        )}

        {transfer && view === "held" && (
          <>
            <Card tone="info" icon={<ShieldCheck size={18} className="text-info" aria-hidden="true" />} title="Перевод на проверке">
              <p>
                {money(transfer.amount)} → {transfer.recipient_name}
              </p>
              <p>
                <b>Ваши деньги в безопасности:</b> они остаются на вашем счёте.
              </p>
            </Card>
            <Card>
              <p>
                <b>Что дальше.</b> Специалист банка позвонит вам в течение 15 минут с номера, указанного на карте. Если мы
                ошиблись, перевод уйдёт сегодня же.
              </p>
            </Card>
            <Card tone="danger">
              <p>
                <b>Если вам сейчас звонят и торопят — положите трубку.</b> Настоящий банк не просит переводить деньги на
                «безопасный счёт».
              </p>
            </Card>
            <p className="text-xs text-muted">
              Почему проверяем:{" "}
              {transfer.check && transfer.check.verdict.script !== "none"
                ? `похоже на схему ${transfer.check.script_title}.`
                : transfer.assessment.mule_pattern
                  ? "на счёт получателя переводят деньги десятки незнакомых людей, и деньги сразу снимают."
                  : "несколько признаков сразу: сумма, получатель и обстоятельства."}
            </p>
            {client.trusted_contact && (
              <p className="text-xs text-muted">
                Мы сообщили вашему доверенному лицу ({client.trusted_contact.name}) только о факте проверки — без суммы и
                получателя.
              </p>
            )}
            <button type="button" className="btn btn-ghost mt-auto w-full" onClick={actions.cancel}>
              Отменить перевод
            </button>
          </>
        )}

        {transfer && view === "blocked" && (
          <Center>
            <CircleX className="text-danger" size={44} aria-hidden="true" />
            <h3 className="text-xl font-bold">Перевод заблокирован</h3>
            <p>На телефоне работает приложение удалённого доступа. Если его установили по просьбе «сотрудника банка» — это мошенники.</p>
            <p className="text-muted">Удалите приложение и позвоните в банк по номеру на карте.</p>
            {newTransfer}
          </Center>
        )}

        {transfer && view === "cancelled_by_client" && (
          <Center>
            <ShieldCheck className="text-ok" size={44} aria-hidden="true" />
            <h3 className="text-xl font-bold">Перевод отменён</h3>
            <p>{money(transfer.amount)} остались на вашем счёте.</p>
            {newTransfer}
          </Center>
        )}

        {transfer && view === "rejected" && (
          <Center>
            <ShieldCheck className="text-ok" size={44} aria-hidden="true" />
            <h3 className="text-xl font-bold">Деньги остались у вас</h3>
            <p>Банк отклонил перевод {money(transfer.amount)}: получатель — мошеннический счёт.</p>
            <p className="text-muted">Счёт получателя заблокирован.</p>
            {newTransfer}
          </Center>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

export function TrustedPhone({
  client,
  alerts,
  respond,
  notify,
}: {
  client: Client;
  alerts: Alert[];
  respond: (alert: Alert, response: "scam" | "ok") => void;
  notify: (text: string) => void;
}) {
  const tc = client.trusted_contact;
  if (!tc)
    return (
      <Center>
        <BellRing className="text-faint" size={32} aria-hidden="true" />
        <p className="text-muted">
          У клиента {client.name} нет доверенного лица. Банк предложит назначить его в настройках безопасности.
        </p>
      </Center>
    );
  const first = client.name.split(" ")[0];
  return (
    <div className="flex flex-col gap-3">
      <h3 className="mt-1 text-xl font-bold">Уведомления</h3>
      <details className="rounded-xl border border-line px-3 py-2 text-xs text-muted">
        <summary className="min-h-8 cursor-pointer py-1.5 text-ink">Правила для доверенного лица</summary>
        <ul className="mt-1 list-disc space-y-1 pb-1 pl-4">
          <li>Назначает сам клиент, с вашего согласия. Отказаться можно в любой момент.</li>
          <li>Вы видите только факт проверки. Сумму, получателя и счёт — нет: это банковская тайна.</li>
          <li>Тихие часы 23:00–08:00: деньги уже задержаны, уведомление придёт утром.</li>
          <li>Решение о переводе принимает банк. За перевод вы не отвечаете.</li>
        </ul>
      </details>
      <AnimatePresence initial={false}>
        {alerts.length === 0 && (
          <motion.div key="empty" {...screen}>
            <Center>
              <BellRing className="text-faint" size={32} aria-hidden="true" />
              <p className="text-muted">Уведомлений нет. Они появятся, если банк задержит подозрительный перевод {first}.</p>
            </Center>
          </motion.div>
        )}
        {alerts.map((a) => (
          <motion.article
            key={a.id}
            layout
            initial={{ opacity: 0, x: 60, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1, transition: { duration: 0.28, ease: EASE_OUT } }}
            exit={{ opacity: 0, x: 60, scale: 0.9, transition: { duration: 0.18 } }}
            className={`space-y-2 rounded-2xl border p-4 text-sm ${
              a.status === "new" ? "border-accent/40 bg-accent/10 shadow-[0_0_40px_rgb(99_102_241/0.2)]" : "border-line bg-white/[0.03]"
            }`}
          >
            <div className="flex justify-between text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <ShieldAlert size={14} className="text-accent-3" aria-hidden="true" /> Банк · Qorgan
              </span>
              <span>{clock(a.created_at)}</span>
            </div>
            <p className="font-bold">{first}, возможно, общается с мошенниками</p>
            <p>
              Банк задержал подозрительный перевод{a.on_call ? ", сделанный во время телефонного звонка" : ""}. Сумму и
              получателя мы не показываем.
            </p>
            {a.script_title && <p className="text-muted">Похоже на: {a.script_title}</p>}
            {a.delivery === "morning" && <p className="text-xs text-muted">Тихие часы: в банке это уведомление пришло бы в 08:00.</p>}
            {a.status === "new" ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm w-full"
                  onClick={() => notify("Симуляция: звоним клиенту на основной номер. Банк тоже перезвонит с официального номера.")}
                >
                  <Phone size={16} aria-hidden="true" /> Позвонить {first}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => respond(a, "scam")}>
                    Это мошенники
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => respond(a, "ok")}>
                    Всё нормально
                  </button>
                </div>
                <p className="text-xs text-muted">Ваш ответ увидит специалист банка. Решение принимает банк.</p>
              </>
            ) : (
              <p className="text-xs text-muted">
                {a.status === "closed"
                  ? `Вопрос решён: ${a.closed_reason ?? "перевод проверен"}`
                  : a.status === "scam"
                    ? "Ваш ответ: «это мошенники» — банк не выпустит перевод без проверки."
                    : "Ваш ответ: «всё нормально» — передано специалисту."}
              </p>
            )}
          </motion.article>
        ))}
      </AnimatePresence>
    </div>
  );
}
