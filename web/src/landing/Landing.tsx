import TealTreasuryLanding, { type TtlPaletteInput, type TtlTransfer } from "../components/ui/teal-treasury-landing";
import { Logo } from "../components/ui";
import { type Assessment, TOKEN, api } from "../lib/api";

// The landing is the Teal Treasury template from the desktop (MIT, Kedhareswer Naidu), filled with Qorgan's
// content and wired to the real backend: a transfer in the hero dashboard goes through the risk engine.

const REPO = "https://github.com/Ibrakazah/qorgan/blob/main";

// sNiba dark system on the template's palette slots.
const PALETTE: TtlPaletteInput = {
  page: "#0a0a0a",
  paper: "#131316",
  ink: "#f1f5f9",
  muted: "#9aa4b4",
  rule: "#26262d",
  deep: "#14132b",
  deepInk: "#eef0ff",
  deepMuted: "#a9b0d6",
  gold: "#8b93ff",
  lilac: "#2a2752",
  lilacInk: "#e0e3ff",
  accent: "#6366f1",
  accentInk: "#ffffff",
  good: "#34d399",
  chart: ["#6366f1", "#22d3ee", "#fb7185"],
  glow: ["#4338ca", "#0e7490", "#7c3aed"],
};

async function checkWithQorgan(t: TtlTransfer): Promise<true> {
  if (t.from !== "saule") throw new Error("В демо переводит Сауле: выберите её счёт в поле «Откуда».");
  let risk: Assessment;
  try {
    risk = await api<Assessment>("/api/risk/preview", TOKEN.client("saule"), {
      method: "POST",
      body: { client_id: "saule", recipient_id: t.to, amount: Math.round(t.amount), purpose: t.memo },
    });
  } catch {
    throw new Error("Нет связи с сервером Qorgan. Запустите make demo и откройте сайт с него.");
  }
  if (risk.level === "safety_check") {
    const top = risk.reasons.find((r) => r.points > 0)?.text.toLowerCase() ?? "несколько признаков сразу";
    throw new Error(
      `Qorgan задержал перевод: балл ${risk.score}/100, ${top}${risk.mule_pattern ? "; получатель похож на дроп" : ""}. ` +
        "Деньги остались на счёте. Весь сценарий — в живом демо.",
    );
  }
  return true; // allow — or warn: in the bank app the client confirms a warned transfer themself
}

async function requestPilot(email: string): Promise<boolean> {
  await api("/api/pilot-requests", TOKEN.analyst, { method: "POST", body: { email } });
  return true;
}

export default function Landing() {
  return (
    <TealTreasuryLanding
      brand="Qorgan"
      logo={<Logo size={22} />}
      fund="Сауле Ахметова · 67 лет · Тараз"
      palette={PALETTE}
      nav={{
        products: [
          { label: "Балл риска", text: "Объяснимая оценка каждого перевода: каждый балл — названная причина.", href: "#features" },
          { label: "Проверочный вопрос", text: "ИИ узнаёт схему обмана по ответу клиента, по-русски и по-казахски.", href: "#features" },
          { label: "Консоль аналитика", text: "Очередь с приоритетом, SLA 15 минут и живые события.", href: "#/demo" },
        ],
        links: [
          { label: "Вопросы", href: "#faq" },
          { label: "Материалы", href: "#resources" },
        ],
        login: { label: "API", href: "/docs" },
        cta: { label: "Живое демо", href: "#/demo" },
      }}
      hero={{
        title: "Перевод под диктовку\n*мошенника* — остановлен",
        text: "Qorgan замечает, когда человек переводит деньги по чужой указке: считает объяснимый балл риска, спрашивает «зачем?», узнаёт схему обмана и задерживает перевод до звонка специалиста. Попробуйте ниже: переведите 850 000 ₸ Арману К.",
        primary: { label: "Открыть живое демо", href: "#/demo" },
        secondary: { label: "Как это работает", href: "#features" },
      }}
      accounts={[
        { id: "saule", name: "Сауле", kind: "Счёт в BCC · пенсия и накопления", balance: 1_240_000 },
        { id: "grandson", name: "Нурлан, внук", kind: "Знакомый · 14 переводов за год", balance: 0 },
        { id: "mule", name: "Арман К.", kind: "Новый · 43 отправителя за сутки", balance: 0 },
      ]}
      activity={[
        { id: "a1", date: "8 дек.", text: "Пенсия", account: "Сауле", amount: 186_000, status: "Settled" },
        { id: "a2", date: "6 дек.", text: "Внуку на обед → Нурлан", account: "Сауле", amount: -15_000, status: "Settled" },
        { id: "a3", date: "5 дек.", text: "«Безопасный счёт» → Арман К.", account: "Сауле", amount: -850_000, status: "Pending" },
        { id: "a4", date: "1 дек.", text: "Коммунальные услуги", account: "Сауле", amount: -38_400, status: "Settled" },
        { id: "a5", date: "1 янв.", text: "Аренда гаража", account: "Сауле", amount: -25_000, status: "Scheduled" },
      ]}
      benefits={{
        label: "Проблема",
        text: "Человек сам нажимает «перевести»: пароль верный, телефон свой. *Банк видит обычную операцию.* Qorgan видит, что деньги уходят по чужой указке.",
        stats: [
          { value: 28.9, decimals: 1, suffix: " тыс.", label: "дел интернет-мошенничества в 2025 году — рекорд (Kapital.kz)" },
          { value: 45, suffix: " млрд ₸", label: "люди «добровольно» отдали мошенникам за 2024 год (МВД)" },
          { value: 98, suffix: "%", label: "жертв сами передали данные преступникам (МВД, 2024)" },
        ],
      }}
      features={{
        label: "Как работает",
        items: [
          {
            title: "Сигналы риска за миллисекунды",
            text: "Звонок с незнакомого номера, удалённый доступ, сумма против привычек клиента, доля остатка, возраст счёта получателя и число отправителей за сутки. Балл 0–100 складывается из названных причин — аналитику и регулятору видно, откуда каждый балл.",
          },
          {
            title: "Один вопрос: «Зачем?»",
            text: "При высоком риске клиент объясняет перевод своими словами. ИИ узнаёт одну из семи схем — от «службы безопасности» до «родственника в беде». Модель может только ужесточить решение: деньги выпускает человек.",
          },
          {
            title: "Задержка, близкий и аналитик",
            text: "Деньги остаются на счёте. Доверенное лицо получает сигнал без суммы и получателя. Кейс встаёт в очередь аналитика по приоритету, с SLA перезвона 15 минут и живым потоком событий.",
          },
        ],
      }}
      coverage={null}
      pricing={{
        label: "Экономика",
        price: "≈ 43 тыс. ₸",
        unit: "в месяц на ИИ при 30 млн переводов",
        intro: "Оценка риска — быстрая функция без состояния, ИИ вызывается только в проверочном диалоге (около 1% переводов). Что входит:",
        items: [
          "Объяснимый балл риска для каждого перевода до исполнения",
          "Проверочный диалог с ИИ на русском и казахском, офлайн-режим без LLM",
          "Консоль аналитика, доверенное лицо, REST API и поток событий",
        ],
        addon: {
          title: "Пилот в три шага",
          text: "Офлайн-прогон на обезличенной истории инцидентов, затем теневой режим без вмешательства, затем 5–10% клиентов с контрольной группой.",
        },
        note: "Расчёт с формулами и допущениями — в ECONOMICS.md.",
        annual: null,
      }}
      faq={{
        label: "Вопросы",
        title: "Что спрашивало\n*жюри*",
        items: [
          {
            q: "Блокировка при звонке уже обязательна. Зачем Qorgan?",
            a: "Её обходят звонком на второй телефон: на телефоне с банком звонка нет. Qorgan смотрит на то, что мошенник не спрячет: куда уходят деньги, сумму против привычек клиента и ответ на вопрос «зачем». Во втором сценарии демо звонка нет, а перевод всё равно задержан.",
          },
          {
            q: "Что, если ИИ ошибётся или его обманут текстом?",
            a: "ИИ не решает судьбу денег — решает код политики. Модель может только добавить риск, снять задержку может только аналитик. Если модель «оправдала» текст с явной схемой, правила перекрывают её. Это покрыто тестом на prompt injection.",
          },
          {
            q: "Пожилой человек под давлением соврёт в ответе. Что тогда?",
            a: "Если получатель похож на дроп или идёт звонок с незнакомого номера, перевод ждёт специалиста при любом ответе. Гладкий ответ без других сигналов пропускает перевод после подтверждения — сознательный компромисс против ложных тревог.",
          },
          {
            q: "Насколько точен ИИ?",
            a: "На независимом наборе из 112 ответов офлайн-классификатор ловит 87% мошеннических ответов (правила — 61%), ложных тревог 4 из 28. Данные синтетические, поэтому первый шаг пилота — разметить реальные обезличенные ответы.",
          },
          {
            q: "Откуда данные о получателе в другом банке?",
            a: "По своим счетам — из core banking. По чужим — через Антифрод-центр НБРК, где есть серые и чёрные списки и больше 270 участников. В MVP этот контракт выделен в отдельный класс, чтобы подменить симулятор реальным источником.",
          },
          {
            q: "Задерживать перевод законно?",
            a: "Да: с 1 января 2026 года банки вправе задерживать подозрительные переводы до 5 рабочих дней. В демо перевод ждёт решения специалиста, срок настраивается.",
          },
          {
            q: "Можно ли показывать дочери сумму и получателя?",
            a: "Нет, это банковская тайна. Доверенное лицо видит только факт задержки и тип схемы и может позвонить на основной номер. Назначается заранее, с отдельного согласия клиента.",
          },
          {
            q: "Сколько аналитиков понадобится?",
            a: "От 7 до 30 при ~1 000 задержек в день: 3 минуты на кейс — 7 ставок, звонок по 15 минут — около 30. Поэтому порог подбирается в теневом режиме на данных банка, а пилот начинается мягко.",
          },
        ],
        contact: "Все 25 вопросов и ответов — в JURY_QA.md в репозитории.",
      }}
      cta={{
        title: "Подключите Qorgan\nк *пилоту*",
        text: "Оставьте рабочий email: покажем интеграцию через REST API и теневой режим на ваших данных.",
        button: "Оставить заявку",
        secondary: { label: "Открыть живое демо", href: "#/demo" },
      }}
      operating={{
        title: "Для команды банка —\n*REST API* и поток событий",
        text: "Оценка до исполнения, проверочный диалог, решения аналитика и SSE-поток /api/events/stream. Роли и токены, идемпотентность, транзакции без овердрафта даже на нескольких воркерах.",
        link: { label: "Открыть описание API", href: "/docs" },
      }}
      resources={{
        title: "Материалы *проекта*",
        items: [
          { title: "Живое демо: клиент, дочь и аналитик на одном экране", tag: "Демо", art: "dashboard", href: "#/demo" },
          { title: "Мошенничество в Казахстане: цифры, схемы, регулирование", tag: "Исследование", art: "report", href: `${REPO}/docs/research/RESEARCH.md` },
          { title: "Качество ИИ: как мерили и что получилось", tag: "Оценка", art: "line", href: `${REPO}/docs/AI_EVAL.md` },
          { title: "Экономика пилота и нагрузка на аналитиков", tag: "Расчёт", art: "multi", href: `${REPO}/docs/submission/ECONOMICS.md` },
        ],
      }}
      footer={{
        columns: [
          {
            title: "Продукт",
            links: [
              { label: "Живое демо", href: "#/demo" },
              { label: "Как работает", href: "#features" },
              { label: "Вопросы", href: "#faq" },
            ],
          },
          {
            title: "Для банка",
            links: [
              { label: "API", href: "/docs" },
              { label: "Интеграция", href: `${REPO}/docs/submission/INTEGRATION.md` },
              { label: "Модель риска", href: `${REPO}/docs/RISK_MODEL.md` },
            ],
          },
          {
            title: "Проект",
            links: [
              { label: "GitHub", href: "https://github.com/Ibrakazah/qorgan" },
              { label: "Исследование", href: `${REPO}/docs/research/RESEARCH.md` },
              { label: "Классическое демо", href: "/classic" },
            ],
          },
        ],
        legal:
          "Qorgan — учебный MVP для ITU Hackathon 2026 (FINTECH CASE Банка ЦентрКредит), не продукт банка. Клиенты, счета и переводы синтетические; цифры о мошенничестве — из открытых источников (МВД, НБРК, Kapital.kz). Шаблон страницы — Teal Treasury (MIT).",
      }}
      onTransfer={checkWithQorgan}
      onGetStarted={requestPilot}
    />
  );
}
