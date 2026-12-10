import type { Reason, Status } from "./api";

export const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU").replace(/,/g, " ")} ₸`;

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

export const STATUS: Record<Status, string> = {
  executed: "выполнен",
  awaiting_confirmation: "ждёт подтверждения",
  awaiting_answer: "проверка",
  held: "задержан",
  cancelled_by_client: "отменён клиентом",
  rejected: "отклонён",
  blocked: "заблокирован",
};

export const STATUS_TONE: Record<Status, "ok" | "warn" | "danger" | "info" | "muted"> = {
  executed: "ok",
  awaiting_confirmation: "warn",
  awaiting_answer: "info",
  held: "danger",
  cancelled_by_client: "muted",
  rejected: "danger",
  blocked: "danger",
};

export const GROUP: Record<Reason["group"], string> = {
  session: "сессия",
  amount: "сумма",
  recipient: "получатель",
  history: "история",
};

export const QUICK: [string, string][] = [
  ["Звонили из банка или полиции", "Мне позвонили из банка или полиции и сказали перевести деньги"],
  ["Родственник в беде", "Родственник попал в беду, просят срочно перевести деньги"],
  ["Покупка или предоплата", "Плачу продавцу предоплату за покупку"],
  ["Инвестиции или заработок", "Пополняю счёт на платформе, чтобы получить доход"],
  ["Родным, сам решил", "Перевожу своим родным, сам так решил, никто не просил"],
];

export const scoreTone = (s: number) => (s >= 80 ? "danger" : s >= 55 ? "warn" : s >= 30 ? "info" : "ok");

export const TONE_TEXT = {
  ok: "text-ok",
  warn: "text-warn",
  danger: "text-danger",
  info: "text-info",
  muted: "text-muted",
} as const;

export const TONE_PILL = {
  ok: "bg-ok-bg text-ok border-ok/25",
  warn: "bg-warn-bg text-warn border-warn/25",
  danger: "bg-danger-bg text-danger border-danger/25",
  info: "bg-info-bg text-info border-info/25",
  muted: "bg-white/5 text-muted border-line",
} as const;

export const TONE_HEX = { ok: "#34d399", warn: "#fbbf24", danger: "#fb7185", info: "#22d3ee", muted: "#94a3b8" } as const;

export const sourceLabel = (s: string) =>
  s === "llm" ? "LLM" : s === "cache" ? "LLM (кэш)" : s === "mock" ? "офлайн-классификатор" : "офлайн-классификатор (LLM недоступна)";
