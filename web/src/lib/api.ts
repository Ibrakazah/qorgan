// Typed client for the Qorgan REST API and its live event stream.
// Demo tokens per role; in the bank they come from the app session (client, trusted) and employee SSO (analyst).

export const TOKEN = {
  analyst: "demo-analyst",
  client: (id: string) => `demo-client-${id}`,
  trusted: (id: string) => `demo-trusted-${id}`,
} as const;

export type Level = "allow" | "warn" | "safety_check";
export type Status =
  | "executed"
  | "awaiting_confirmation"
  | "awaiting_answer"
  | "held"
  | "blocked"
  | "cancelled_by_client"
  | "rejected";

export interface Reason {
  code: string;
  group: "session" | "amount" | "recipient" | "history";
  points: number;
  text: string;
}

export interface Assessment {
  score: number;
  level: Level;
  reasons: Reason[];
  coerced: boolean;
  mule_pattern: boolean;
}

export interface Session {
  on_call: boolean;
  caller_unknown: boolean;
  call_minutes: number;
  remote_access_app: boolean;
  new_device_24h: boolean;
  telecom_fraud_flag: boolean;
  local_hour: number;
}

export interface TrustedContact {
  name: string;
  relation: string;
}

export interface Client {
  id: string;
  name: string;
  age: number;
  city: string;
  balance: number;
  avg_transfer_90d: number;
  max_transfer_90d: number;
  trusted_contact: TrustedContact | null;
}

export interface Recipient {
  id: string;
  display_name: string;
  account_masked: string;
  bank: string;
  account_age_days: number | null;
  unique_senders_24h: number | null;
  cash_out_ratio_24h: number | null;
  in_antifraud_db: boolean;
  in_afc_graylist: boolean;
}

export interface Scenario {
  id: string;
  title: string;
  story: string;
  client_id: string;
  recipient_id: string;
  amount: number;
  purpose: string;
  session: Session;
  suggested_answer: string | null;
}

export interface DemoState {
  clients: Client[];
  recipients: Recipient[];
  scenarios: Scenario[];
  ai_mode: "mock" | "llm";
  simulated: string[];
}

export interface Verdict {
  script: string;
  confidence: number;
  signals: string[];
  analyst_note: string;
}

export interface Check {
  answer: string;
  instructed: boolean;
  verdict: Verdict;
  script_title: string;
  advice: string;
  source: string;
  decision: "hold" | "proceed_with_confirmation";
  decision_reason: string;
}

export interface StoryCheck {
  script: string;
  title: string;
  verdict: "hold" | "attention" | "clear";
  confidence: number;
  signals: string[];
  advice: string;
  ai_mode: "rules" | "llm";
}

export interface TimelineEntry {
  at: string;
  actor: string;
  text: string;
}

export interface Transfer {
  id: string;
  created_at: string;
  client_id: string;
  client_name: string;
  recipient_id: string;
  recipient_name: string;
  recipient_bank: string;
  amount: number;
  purpose: string;
  session: Session;
  assessment: Assessment;
  status: Status;
  check: Check | null;
  alert_id: string | null;
  held_at: string | null;
  trusted_response: "scam" | "ok" | null;
  analyst: { decision: "release" | "reject" | "false_positive"; note: string; at: string } | null;
  timeline: TimelineEntry[];
}

export interface Case extends Transfer {
  priority: number;
  priority_reasons: string[];
  sla_due_at: string | null;
  overdue: boolean;
}

export interface Alert {
  id: string;
  created_at: string;
  transfer_id: string;
  client_id: string;
  client_name: string;
  contact: TrustedContact;
  script_title: string | null;
  on_call: boolean;
  delivery: "now" | "morning";
  status: "new" | "scam" | "ok" | "closed";
  closed_reason?: string;
}

export interface Metrics {
  transfers_total: number;
  synthetic_history: number;
  friction_rate: number;
  open_cases: number;
  overdue_cases: number;
  prevented_count: number;
  prevented_amount: number;
  false_positives: number;
}

export interface LiveEvent {
  seq: number;
  at: string;
  kind: string;
  data: Record<string, unknown>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, token: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) {
    let message = String(res.status);
    try {
      const j = (await res.json()) as { detail?: unknown };
      if (typeof j.detail === "string") message = j.detail;
      else if (Array.isArray(j.detail)) message = j.detail.map((d: { msg?: string }) => d.msg ?? "").join("; ");
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

export const getState = () => api<DemoState>("/api/demo/state", TOKEN.analyst);

/** The composer on the home page: which scam script a told story looks like. Nothing is stored. */
export const checkStory = (text: string, onCall: boolean) =>
  api<StoryCheck>("/api/scripts/check", TOKEN.client("saule"), { method: "POST", body: { text, on_call: onCall } });

export type Technique = "authority" | "fear" | "urgency" | "safe_account" | "on_line" | "isolation" | "dictation";

export interface DialogTurn {
  role: "qorgan" | "client";
  text: string;
}

export interface SpeechClip {
  url: string;
  words: { at: number; text: string }[];
  voice: string;
}

export interface AssistantReply {
  reply: string;
  stage: "ask" | "hold" | "clear";
  risk: number;
  script: string;
  title: string;
  techniques: Technique[];
  evidence: string[];
  analyst_note: string;
  advice: string;
  ai_mode: "llm" | "cache" | "mock" | "fallback";
  model: string;
  latency_ms: number;
  speech: SpeechClip | null;
}

/** The spoken safety check on the home page: Qorgan's next line, the risk and the decision. Nothing is stored. */
export const assistantTurn = (turns: DialogTurn[], lang: "ru" | "kk") =>
  api<AssistantReply>("/api/assistant/turn", TOKEN.client("saule"), { method: "POST", body: { turns, lang } });

/** Neural voice of Qorgan's first question (null: the server has no voice, the browser speaks). */
export const openingSpeech = (lang: "ru" | "kk") => api<SpeechClip | null>(`/api/tts/opening?lang=${lang}`, TOKEN.client("saule"));

export interface TrainerTurn {
  role: "caller" | "client";
  text: string;
}

export interface TrainerOpening {
  line: string;
  techniques: Technique[];
  speech: SpeechClip | null;
}

export interface TrainerReply {
  reply: string;
  techniques: Technique[];
  state: "continue" | "resisted" | "fell";
  coach: string;
  ai_mode: "llm" | "cache" | "mock" | "fallback";
  model: string;
  latency_ms: number;
  speech: SpeechClip | null;
}

/** The training call on the home page: the first line, then one exchange at a time. Nothing is stored. */
export const trainerOpening = (lang: "ru" | "kk") => api<TrainerOpening>(`/api/trainer/opening?lang=${lang}`, TOKEN.client("saule"));
export const trainerTurn = (turns: TrainerTurn[], lang: "ru" | "kk") =>
  api<TrainerReply>("/api/trainer/turn", TOKEN.client("saule"), { method: "POST", body: { turns, lang } });
