import SummitTeamsTemplate, {
  DEFAULT_CTA,
  DEFAULT_FEATURES,
  DEFAULT_FOOTER,
  DEFAULT_HERO,
  DEFAULT_HOW,
  DEFAULT_PRICING,
  type SttTodo,
  type SttUser,
} from "../components/ui/summit-teams-template";
import { TOKEN, api } from "../lib/api";

// The landing is the Summit Teams template from the desktop (MIT, Kedhareswer Naidu), set up for Qorgan.
// The four live panels are an interactive mock-up of the analyst console on synthetic data (the real one is
// the live demo); the roles-and-access matrix mirrors the real API roles; the request dialog files a real
// pilot request with the backend.

const REPO = "https://github.com/Ibrakazah/qorgan/blob/main";

const checklist = (seed: number): SttTodo[] => [
  { id: "t1", title: "Перезвонить клиенту с официального номера", tag: "Shared", date: "сегодня, 14:13", done: true },
  { id: "t2", title: "Проверить получателя в «сером» списке АФЦ", tag: "Shared", date: "сегодня, 14:14", done: seed % 2 === 0 },
  { id: "t3", title: "Связаться с доверенным лицом", tag: "Private", date: "сегодня, 14:15", done: seed % 3 === 0 },
  { id: "t4", title: "Отправить инцидент в Антифрод-центр", tag: "Shared", date: "сегодня, 14:20", done: false },
];

const TEAM: SttUser[] = [
  { id: "a1", name: "Айжан Серикова", email: "aizhan@qorgan.demo", role: "Manager", status: "Active", lastLogin: "сегодня, 14:12", deals: 12, projects: 3, todos: checklist(1) },
  { id: "a2", name: "Данияр Оспанов", email: "daniyar@qorgan.demo", role: "Admin", status: "Active", lastLogin: "сегодня, 09:05", deals: 4, projects: 1, todos: checklist(2) },
  { id: "a3", name: "Мадина Ахметжан", email: "madina@qorgan.demo", role: "Member", status: "Active", lastLogin: "сегодня, 13:47", deals: 9, projects: 4, todos: checklist(3) },
  { id: "a4", name: "Ержан Тулегенов", email: "yerzhan@qorgan.demo", role: "Member", status: "Active", lastLogin: "сегодня, 11:30", deals: 7, projects: 2, todos: checklist(4) },
  { id: "a5", name: "Асель Нурланова", email: "assel@qorgan.demo", role: "Manager", status: "Active", lastLogin: "вчера, 18:20", deals: 15, projects: 0, todos: checklist(6) },
  { id: "a6", name: "Тимур Бекжанов", email: "timur@qorgan.demo", role: "Member", status: "Suspended", lastLogin: "3 дек., 10:02", deals: 0, projects: 0, todos: [] },
];

async function requestPilot(email: string): Promise<void> {
  await api("/api/pilot-requests", TOKEN.analyst, { method: "POST", body: { email, role: "Банк" } });
}

const toDemo = () => {
  window.location.hash = "#/demo";
};

export default function SummitLanding() {
  return (
    <SummitTeamsTemplate
      brand={{ name: "Qorgan", tagline: "Останавливает перевод, который человек делает под диктовку мошенника. Честные переводы проходят без вопросов." }}
      nav={[
        { label: "Как работает", to: "how" },
        { label: "Консоль", to: "features" },
        { label: "Пилот", to: "pricing" },
        { label: "Сценарий", to: "testimonials" },
        { label: "Контакты", to: "footer" },
      ]}
      login="Демо"
      loginHref="#/demo"
      navCta="Заявка на пилот"
      onHero={toDemo}
      hero={{
        ...DEFAULT_HERO,
        eyebrow: "Антифрод для банков Казахстана",
        eyebrowTag: "ITU Hackathon 2026",
        eyebrowFaces: [],
        title: ["Перевод под диктовку", "мошенника — остановлен."],
        text: "Qorgan замечает, когда человек переводит деньги по чужой указке: считает объяснимый балл риска, спрашивает «зачем?» и задерживает перевод до звонка специалиста.",
        cta: "Открыть живое демо",
      }}
      logos={[
        { name: "FastAPI", glyph: "bolt", style: "bold" },
        { name: "SQLite WAL", glyph: "drop", style: "mono" },
        { name: "Server-Sent Events", glyph: "wave", style: "light" },
        { name: "scikit-learn", glyph: "ring", style: "bold" },
        { name: "React 19", glyph: "burst", style: "bold" },
        { name: "Pydantic", glyph: "s", style: "italic" },
        { name: "GSAP", glyph: "none", style: "caps" },
        { name: "Claude", glyph: "none", style: "light" },
      ]}
      how={{
        ...DEFAULT_HOW,
        label: "Как это работает",
        title: "Четыре шага между «перевести» и «деньги ушли»",
        text: "Обычный перевод внуку проходит мгновенно. Вмешательство растёт вместе с риском: предупреждение, вопрос, задержка, решение человека.",
        cta: "Открыть консоль ниже",
      }}
      steps={[
        { title: "Оценка каждого перевода", text: "Звонок, удалённый доступ, сумма против привычек клиента, возраст счёта получателя. Балл 0–100 из названных причин — за миллисекунды.", card: "invite" },
        { title: "Вопрос «зачем?»", text: "При высоком риске клиент объясняет перевод своими словами. ИИ узнаёт одну из семи схем обмана и может только ужесточить решение.", card: "metrics" },
        { title: "Задержка и близкий", text: "Деньги остаются на счёте. Доверенное лицо получает сигнал без суммы и получателя, а в тихие часы — утром.", card: "access" },
        { title: "Решение человека", text: "Кейс встаёт в очередь аналитика по приоритету. Выпустить задержанный перевод может только специалист банка.", card: "roles" },
      ]}
      features={{
        ...DEFAULT_FEATURES,
        label: "Консоль",
        title: "Всё, что нужно команде антифрода",
        text: "Нажимайте: каждая панель ниже живая. Это интерактивный макет на синтетических данных — настоящая консоль работает в живом демо.",
      }}
      tabs={[
        { label: "Команда и кейсы", view: "users" },
        { label: "Мониторинг", view: "activity" },
        { label: "Кейсы по этапам", view: "pipeline" },
        { label: "Роли и доступ", view: "access" },
      ]}
      users={TEAM}
      activity={{
        ranges: [
          { label: "7Д", values: [2, 3, 2, 4, 3, 5, 4, 6, 5, 4, 6, 7] },
          { label: "30Д", values: [9, 12, 10, 14, 13, 17, 15, 19, 18, 22, 21, 24] },
          { label: "90Д", values: [31, 28, 34, 37, 33, 40, 44, 42, 47, 51, 49, 55] },
        ],
        kpis: [
          { label: "Задержано сегодня", value: "3", delta: "+1" },
          { label: "Предотвращено", value: "850 тыс. ₸", delta: "+1 кейс" },
          { label: "Переводов с вопросом", value: "2,4%", delta: "из 41" },
        ],
        feed: [
          { who: "Qorgan", what: "задержал 850 000 ₸ → Арман К.: балл 75", when: "1 мин" },
          { who: "Айгерим", what: "ответила на уведомление: «это мошенники»", when: "2 мин" },
          { who: "Айжан Серикова", what: "перезвонила Сауле с официального номера", when: "4 мин" },
          { who: "Qorgan", what: "пропустил 15 000 ₸ внуку без вопросов", when: "9 мин" },
          { who: "Ерлан Сапаров", what: "подтвердил покупку машины после вопроса", when: "14 мин" },
          { who: "Qorgan", what: "заблокировал перевод: удалённый доступ на телефоне", when: "21 мин" },
          { who: "Данияр Оспанов", what: "добавил получателя в стоп-лист банка", when: "25 мин" },
          { who: "Qorgan", what: "спросил «зачем?»: предоплата на OLX", when: "32 мин" },
        ],
      }}
      stages={["Проверка", "Задержан", "Звонок клиенту", "Решение"]}
      deals={[
        { id: "c1", name: "«Служба безопасности»", company: "Сауле А. → Арман К.", value: 850000, stage: 2, owner: "АС" },
        { id: "c2", name: "Предоплата на OLX", company: "Ерлан С. → продавец", value: 250000, stage: 0, owner: "МА" },
        { id: "c3", name: "«Сын попал в ДТП»", company: "Сауле А. → новый счёт", value: 300000, stage: 1, owner: "ЕТ" },
        { id: "c4", name: "«Следователь»", company: "Сауле А. → счёт-дроп", value: 400000, stage: 3, owner: "АН" },
        { id: "c5", name: "«Личный менеджер»", company: "Ерлан С. → инвестплатформа", value: 500000, stage: 1, owner: "ДО" },
      ]}
      access={{
        roles: ["Клиент", "Близкий", "Аналитик"],
        permissions: [
          { label: "Создавать свои переводы", grants: [true, false, false] },
          { label: "Видеть переводы", grants: [true, false, true] },
          { label: "Видеть уведомления о близком", grants: [false, true, true] },
          { label: "Отвечать на уведомление", grants: [false, true, false] },
          { label: "Выпускать и отклонять задержанные", grants: [false, false, true] },
          { label: "Видеть метрики и стоп-лист", grants: [false, false, true] },
        ],
      }}
      pricing={{
        ...DEFAULT_PRICING,
        label: "Пилот",
        title: "Три шага к запуску в банке",
        text: "Сначала доказываем пользу на ваших данных, потом включаем. Платить нужно только за ИИ в проверочном диалоге: оценка риска работает без внешних вызовов.",
        monthlyLabel: "В месяц",
        yearlyLabel: "За год",
        discount: 0,
        ribbon: "Начинаем отсюда",
        note: "Оценка по ECONOMICS.md: 30 млн переводов в месяц, 1% проверок.",
      }}
      plans={[
        {
          id: "offline",
          name: "Офлайн-прогон",
          blurb: "Qorgan на обезличенной истории инцидентов банка.",
          price: 0,
          unit: "1–2 месяца",
          icon: "bolt",
          cta: "Обсудить",
          features: ["Обезличенная выгрузка инцидентов", "Калибровка весов риска", "Отчёт: что поймали бы и где ошиблись"],
        },
        {
          id: "shadow",
          name: "Теневой режим",
          blurb: "Qorgan оценивает живые переводы, но не вмешивается.",
          price: 0,
          unit: "на потоке банка",
          icon: "flag",
          cta: "Обсудить",
          featured: true,
          features: ["Интеграция через REST API", "Балл и причины по каждому переводу", "Сравнение с текущим антифродом", "Подбор порогов задержки", "Нагрузка на аналитиков — до запуска"],
        },
        {
          id: "pilot",
          name: "Пилот 5–10%",
          blurb: "Вмешательство для части клиентов, с контрольной группой.",
          price: 43000,
          unit: "ИИ в месяц",
          icon: "spark",
          cta: "Обсудить",
          features: ["Проверочный диалог с ИИ (RU/KZ)", "Доверенные лица клиентов", "Консоль аналитика, SLA 15 минут", "Поток событий и журнал решений", "Метрики: предотвращено, ложные срабатывания"],
        },
      ]}
      testimonialsHeading={{
        label: "Сценарий",
        title: "Голоса одного обмана",
        text: "Персонажи синтетические, а ситуации — из реальных схем, о которых предупреждают АРРФР и МВД.",
      }}
      testimonials={[
        { name: "Сауле Ахметова", role: "клиент, 67 лет", quote: "Мне позвонили «из службы безопасности» и сказали, что на меня оформляют кредит. Я уже нажала «перевести», когда банк спросил: зачем?" },
        { name: "Лже-сотрудник банка", role: "мошенник, второй телефон", quote: "Не кладите трубку и никому не говорите. Переведите всё на безопасный счёт, иначе деньги спишут." },
        { name: "Айгерим", role: "дочь, доверенное лицо", quote: "Пришло уведомление: банк задержал подозрительный перевод мамы. Ни суммы, ни получателя — я просто позвонила ей и сказала положить трубку." },
        { name: "Айжан Серикова", role: "аналитик антифрода", quote: "В карточке сразу видно, почему балл 75: сумма в 39 раз больше обычной и получатель, которому за сутки перевели 43 человека." },
        { name: "Ерлан Сапаров", role: "клиент, 34 года", quote: "Покупал машину — банк один раз спросил, зачем перевод. Ответил честно, и деньги ушли без задержки." },
        { name: "Нурлан", role: "внук Сауле", quote: "Бабушка каждый месяц переводит мне на обед. Ни одного лишнего вопроса." },
      ]}
      cta={{
        ...DEFAULT_CTA,
        title: "Подключите Qorgan к пилоту",
        text: "Покажем интеграцию через REST API и теневой режим на ваших данных. Живое демо работает прямо сейчас — даже без интернета.",
        primary: "Оставить заявку",
        secondary: "Открыть живое демо",
        flags: false,
      }}
      footer={{
        ...DEFAULT_FOOTER,
        text: "Qorgan останавливает перевод под диктовку мошенника: объяснимый балл риска, вопрос «зачем?», доверенное лицо и консоль аналитика.",
        columns: [
          {
            title: "Продукт",
            links: [
              { label: "Живое демо", href: "#/demo" },
              { label: "API", href: "/docs" },
              { label: "Классическое демо", href: "/classic" },
            ],
          },
          {
            title: "Проект",
            links: [
              { label: "GitHub", href: "https://github.com/Ibrakazah/qorgan" },
              { label: "Исследование", href: `${REPO}/docs/research/RESEARCH.md` },
              { label: "Качество ИИ", href: `${REPO}/docs/AI_EVAL.md` },
              { label: "Экономика", href: `${REPO}/docs/submission/ECONOMICS.md` },
            ],
          },
          {
            title: "Другие варианты",
            links: [
              { label: "Главная (Sheen Board)", href: "#/" },
              { label: "На шаблоне Onward", href: "#/onward" },
              { label: "На шаблоне Teal Treasury", href: "#/teal" },
            ],
          },
        ],
        social: [],
        legal: "Qorgan — учебный MVP для ITU Hackathon 2026, не продукт банка. Данные синтетические. Шаблон — Summit Teams (MIT), фото — Unsplash.",
      }}
      accent="#8b9cff"
      onJoin={requestPilot}
      onCta={(which) => {
        if (which === "secondary") toDemo();
      }}
    />
  );
}
