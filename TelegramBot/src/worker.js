const GOVERNORATES = [
  ["damascus", "دمشق"],
  ["rural_damascus", "ريف دمشق"],
  ["aleppo", "حلب"],
  ["homs", "حمص"],
  ["hama", "حماة"],
  ["latakia", "اللاذقية"],
  ["tartus", "طرطوس"],
  ["idlib", "إدلب"],
  ["raqqa", "الرقة"],
  ["deir_ezzor", "دير الزور"],
  ["hasakah", "الحسكة"],
  ["daraa", "درعا"],
  ["sweida", "السويداء"],
  ["quneitra", "القنيطرة"],
];

const BARRIER_IDS = [
  "fuel_availability",
  "fuel_price",
  "low_price",
  "labor",
  "other",
  "none",
  "unknown",
];
const SESSION_TTL_DAYS = 14;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_AREA_HA = 100000;

function isoNow() {
  return new Date().toISOString();
}

function cropLabel(crop) {
  return crop === "barley" ? "الشعير" : "القمح";
}

function governorateLabel(key) {
  return GOVERNORATES.find(([id]) => id === key)?.[1] ?? "غير محددة";
}

function barrierLabel(id, crop) {
  const labels = {
    fuel_availability: "عدم توفر الوقود",
    fuel_price: "ارتفاع سعر الوقود",
    low_price: crop === "barley" ? "انخفاض سعر شراء الشعير" : "انخفاض سعر شراء القمح",
    labor: "نقص العمالة",
    other: "سبب آخر",
    none: "لا يوجد عائق حاليًا",
    unknown: "غير معروف / لم يتحدد بعد",
  };
  return labels[id] ?? "سبب غير محدد";
}

export function normalizeArabicDigits(value) {
  return String(value)
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

export function parseDecimal(value, { allowZero = false, max = MAX_AREA_HA } = {}) {
  const normalized = normalizeArabicDigits(value)
    .replace(/\u066c/g, "")
    .replace(/\u066b/g, ".")
    .replace(/[\s\u00a0]/g, "")
    .trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const number = Number(normalized);
  if (!Number.isFinite(number) || number > max || (allowZero ? number < 0 : number <= 0)) return null;
  return number;
}

export function parsePercent(value) {
  const normalized = normalizeArabicDigits(value).replace(/[\s\u00a0]/g, "").trim();
  if (!/^\d{1,3}$/.test(normalized)) return null;
  const number = Number(normalized);
  return number >= 0 && number <= 100 ? number : null;
}

export function seasonLabelForYear(startYear) {
  if (!Number.isInteger(startYear) || startYear < 2000 || startYear > 2100) return null;
  return `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function seasonStartYearOptions(referenceDate = new Date()) {
  const calendarYear = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Damascus",
    year: "numeric",
  }).format(referenceDate));
  return [calendarYear, ...Array.from({ length: 5 }, (_, i) => calendarYear - i - 1), calendarYear + 1]
    .filter((year) => year >= 2000 && year <= 2100);
}

function hasSeasonSelection(data) {
  return Number.isInteger(data.seasonStartYear)
    && data.seasonLabel === seasonLabelForYear(data.seasonStartYear);
}

function seasonDisplay(seasonLabel, seasonYear) {
  return seasonLabel || `موسم غير محدد (السنة المسجلة قديمًا: ${seasonYear})`;
}

function keyboard(rows) {
  return { inline_keyboard: rows };
}

async function telegram(env, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Telegram API request failed");
  const result = await response.json();
  if (!result.ok) throw new Error("Telegram API rejected the request");
  return result.result;
}

async function sendMessage(env, chatId, text, replyMarkup) {
  const payload = { chat_id: chatId, text };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return telegram(env, "sendMessage", payload);
}

async function getSession(env, chatId) {
  const row = await env.DB.prepare(
    "SELECT chat_id, step, data_json, consent_at, updated_at FROM bot_sessions WHERE chat_id = ?",
  ).bind(String(chatId)).first();
  if (!row) return null;
  if (Date.now() - Date.parse(row.updated_at) > SESSION_TTL_DAYS * 24 * 60 * 60 * 1000) {
    await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
    return null;
  }
  let data = {};
  try {
    data = JSON.parse(row.data_json || "{}");
  } catch {
    await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
    return null;
  }
  const session = { chatId: String(chatId), step: row.step, data, consentAt: row.consent_at };
  const collectionSteps = ["governorate", "city", "planted_area", "expected_percent", "barriers", "other_barrier", "farmer_name", "review"];
  if (collectionSteps.includes(session.step) && !hasSeasonSelection(session.data)) {
    session.step = "season";
    await saveSession(env, session);
  }
  return session;
}

async function saveSession(env, session) {
  await env.DB.prepare(`
    INSERT INTO bot_sessions (chat_id, step, data_json, consent_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(chat_id) DO UPDATE SET
      step = excluded.step,
      data_json = excluded.data_json,
      consent_at = excluded.consent_at,
      updated_at = excluded.updated_at
  `).bind(
    session.chatId,
    session.step,
    JSON.stringify(session.data),
    session.consentAt,
    isoNow(),
  ).run();
}

async function removeSession(env, chatId) {
  await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
}

function privacyText() {
  return [
    "هذا البوت مخصص لتوثيق عوائق حصاد القمح والشعير والمساعدة في الإنذار المبكر. التقارير طوعية ولا تمثل جميع مزارعي سوريا، وليست إحصاءً وطنيًا. البوت لا يقدم نصائح زراعية.",
    "إذا تابعت، فسيُحفظ ما تدخله في قاعدة بيانات المشروع، بما فيه المحصول والموسم الزراعي والموقع والمساحات والأسباب. يُحفظ معرّف محادثة تيليغرام داخليًا لربط التقرير بك وإتاحة تحديثه أو حذفه. لا يجمع البوت رقم هاتفك أو اسم مستخدم تيليغرام، ولا ينسخ اسم حسابك تلقائيًا. قد يطّلع مشغّلو المشروع على البيانات. الاسم الذي تكتبه اختياري.",
    "يمكنك حذف تقرير محفوظ باستخدام /delete. لا تكتب معلومات تعريفية لا تحتاجها.",
  ].join("\n\n");
}

async function showConsent(env, chatId) {
  await sendMessage(env, chatId, `${privacyText()}\n\nهل توافق على حفظ البيانات للغرض المذكور؟`, keyboard([
    [{ text: "أوافق وأبدأ", callback_data: "consent:yes" }],
    [{ text: "لا أوافق", callback_data: "consent:no" }],
  ]));
}

function cropKeyboard() {
  return keyboard([
    [
      { text: "قمح", callback_data: "crop:wheat" },
      { text: "شعير", callback_data: "crop:barley" },
    ],
  ]);
}

function governorateKeyboard() {
  const rows = [];
  for (let i = 0; i < GOVERNORATES.length; i += 2) {
    rows.push(GOVERNORATES.slice(i, i + 2).map(([id, label]) => ({
      text: label,
      callback_data: `gov:${id}`,
    })));
  }
  return keyboard(rows);
}

function seasonKeyboard() {
  const years = seasonStartYearOptions();
  const rows = [];
  for (let i = 0; i < years.length; i += 2) {
    rows.push(years.slice(i, i + 2).map((year) => ({
      text: seasonLabelForYear(year),
      callback_data: `season:${year}`,
    })));
  }
  return keyboard(rows);
}

function barriersKeyboard(data) {
  const selected = new Set(data.barriers ?? []);
  const ids = BARRIER_IDS.slice(0, 5);
  const rows = [];
  for (let i = 0; i < ids.length; i += 2) {
    rows.push(ids.slice(i, i + 2).map((id) => ({
      text: `${selected.has(id) ? "✓ " : ""}${barrierLabel(id, data.crop)}`,
      callback_data: `barrier:${id}`,
    })));
  }
  rows.push([
    { text: `${selected.has("none") ? "✓ " : ""}لا يوجد عائق حاليًا`, callback_data: "barrier:none" },
    { text: `${selected.has("unknown") ? "✓ " : ""}غير معروف`, callback_data: "barrier:unknown" },
  ]);
  rows.push([{ text: "تم اختيار الأسباب", callback_data: "barrier:done" }]);
  return keyboard(rows);
}

function reportSummary(data) {
  const barriers = (data.barriers ?? []).map((id) => barrierLabel(id, data.crop));
  if (data.otherBarrier) barriers.push(`تفصيل السبب الآخر: ${data.otherBarrier}`);
  return [
    "راجع التقرير قبل الحفظ:",
    `المحصول: ${cropLabel(data.crop)}`,
    `الموسم الزراعي: ${data.seasonLabel || "غير محدد"}`,
    `المحافظة: ${governorateLabel(data.governorate)}`,
    `المدينة/المنطقة: ${data.city}`,
    `المساحة المزروعة: ${data.plantedAreaHa} هكتار`,
    `نسبة الحصاد المتوقعة: ${data.expectedPercent}%`,
    `العوائق: ${barriers.length ? barriers.join("، ") : "غير محددة"}`,
    `الاسم: ${data.farmerName || "لم يُذكر"}`,
  ].join("\n");
}

async function promptStep(env, chatId, session) {
  const textPrompts = {
    city: "اكتب اسم المدينة أو المنطقة. وإذا لا تريد تحديدها، اضغط الزر.",
    planted_area: "كم المساحة المزروعة بهذا المحصول؟ أرسلها بالهكتار، مثال: 2.5. استخدم النقطة للفاصلة العشرية.",
    expected_percent: "ما نسبة المساحة التي تتوقع حصادها؟ أرسل رقمًا صحيحًا من 0 إلى 100.",
    other_barrier: "اكتب وصفًا قصيرًا للسبب الآخر (حتى 160 حرفًا).",
    farmer_name: "هل تريد إضافة اسمك؟ هذا اختياري ويُحفظ مع التقرير. اكتب الاسم أو اضغط تخطي.",
    actual_area: `كم المساحة التي حُصدت فعليًا من ${cropLabel(session.data.crop)}؟ أرسلها بالهكتار (يمكن إدخال 0)، أو تخطَّ إذا لم تعرفها بعد.`,
  };
  switch (session.step) {
    case "crop":
      return sendMessage(env, chatId, "اختر المحصول:", cropKeyboard());
    case "season":
      return sendMessage(env, chatId, "اختر الموسم الزراعي الذي ينتمي إليه هذا التقرير (مثل 2026/27):", seasonKeyboard());
    case "governorate":
      return sendMessage(env, chatId, "اختر المحافظة:", governorateKeyboard());
    case "city":
      return sendMessage(env, chatId, textPrompts.city, keyboard([[{ text: "لا أريد تحديد المدينة", callback_data: "city:unknown" }]]));
    case "planted_area":
    case "expected_percent":
    case "other_barrier":
      return sendMessage(env, chatId, textPrompts[session.step]);
    case "barriers":
      return sendMessage(env, chatId, "اختر كل العوائق التي تنطبق، ثم اضغط «تم اختيار الأسباب». إذا لم يوجد عائق أو لم يتحدد السبب، اختر الخيار المناسب.", barriersKeyboard(session.data));
    case "farmer_name":
      return sendMessage(env, chatId, textPrompts.farmer_name, keyboard([[{ text: "تخطي الاسم", callback_data: "name:skip" }]]));
    case "review":
      return sendMessage(env, chatId, reportSummary(session.data), keyboard([
        [{ text: "تأكيد وحفظ التقرير", callback_data: "review:save" }],
        [{ text: "إلغاء المسودة", callback_data: "session:discard" }],
      ]));
    case "actual_area":
      return sendMessage(env, chatId, textPrompts.actual_area, keyboard([[{ text: "لا أعرف الآن، سأحدث لاحقًا", callback_data: "harvest:skip" }]]));
    default:
      return sendMessage(env, chatId, "انتهت هذه الجلسة. أرسل /start للبدء من جديد.");
  }
}

async function startOrResume(env, chatId, isNew = false) {
  const session = await getSession(env, chatId);
  if (session && !isNew) {
    return sendMessage(env, chatId, "لديك إدخال غير مكتمل. هل تريد المتابعة من حيث توقفت؟", keyboard([
      [{ text: "متابعة", callback_data: "session:resume" }],
      [{ text: "إلغاء المسودة والبدء من جديد", callback_data: "session:restart" }],
    ]));
  }
  if (session) await removeSession(env, chatId);
  return showConsent(env, chatId);
}

function parseCommand(text) {
  if (!text?.startsWith("/")) return null;
  return text.trim().split(/\s+/, 1)[0].split("@")[0].toLowerCase();
}

async function handleCommand(env, chatId, command) {
  if (command === "/start") return startOrResume(env, chatId);
  if (command === "/new") return startOrResume(env, chatId, true);
  if (command === "/help") {
    return sendMessage(env, chatId, [
      "الأوامر المتاحة:",
      "/start أو /new — بدء تقرير جديد",
      "/harvest — إضافة المساحة المحصودة فعليًا لاحقًا",
      "/reports — عرض تقاريرك الخاصة",
      "/delete — حذف تقرير أو كل تقاريرك",
      "/privacy — شرح البيانات المستخدمة",
      "/cancel — إلغاء المسودة الحالية فقط",
    ].join("\n"));
  }
  if (command === "/privacy") return sendMessage(env, chatId, privacyText());
  if (command === "/cancel") {
    await removeSession(env, chatId);
    return sendMessage(env, chatId, "أُلغيت المسودة الحالية. التقارير المحفوظة لم تتغير. أرسل /start إذا أردت بدء تقرير جديد.");
  }
  if (command === "/reports" || command === "/myreports") return showReports(env, chatId);
  if (command === "/harvest") return beginHarvestUpdate(env, chatId);
  if (command === "/delete") return beginDelete(env, chatId);
  return sendMessage(env, chatId, "لم أفهم الأمر. أرسل /help لعرض الخيارات.");
}

async function showReports(env, chatId) {
  const result = await env.DB.prepare(`
    SELECT id, season_year, season_label, crop, governorate, city, planted_area_ha,
           expected_harvest_percent, actual_harvested_area_ha, created_at
    FROM harvest_reports WHERE chat_id = ? ORDER BY created_at DESC LIMIT 10
  `).bind(String(chatId)).all();
  const reports = result.results ?? [];
  if (!reports.length) return sendMessage(env, chatId, "لا توجد تقارير محفوظة لحسابك بعد. أرسل /start لإضافة تقرير.");
  const lines = reports.map((r, i) => {
    const actual = r.actual_harvested_area_ha === null
      ? "لم تُحدّث المساحة الفعلية بعد"
      : `${r.actual_harvested_area_ha} هكتار فعليًا`;
    return `${i + 1}) ${cropLabel(r.crop)} — ${r.city}، ${governorateLabel(r.governorate)} (${seasonDisplay(r.season_label, r.season_year)})\n   مزروعة: ${r.planted_area_ha} هكتار؛ المتوقع: ${r.expected_harvest_percent}٪؛ ${actual}`;
  });
  return sendMessage(env, chatId, `هذه تقاريرك الخاصة (الأحدث أولًا):\n\n${lines.join("\n\n")}`);
}

async function beginHarvestUpdate(env, chatId) {
  const current = await getSession(env, chatId);
  if (current) {
    return sendMessage(env, chatId, "لديك إدخال مفتوح. أكمله أو ألغِه أولًا باستخدام /cancel، ثم أرسل /harvest.");
  }
  const result = await env.DB.prepare(`
    SELECT id, crop, governorate, city, season_year, season_label, planted_area_ha
    FROM harvest_reports WHERE chat_id = ? AND actual_harvested_area_ha IS NULL
    ORDER BY created_at DESC LIMIT 20
  `).bind(String(chatId)).all();
  const reports = result.results ?? [];
  if (!reports.length) return sendMessage(env, chatId, "لا توجد تقارير بانتظار المساحة الفعلية. أرسل /start لإضافة تقرير جديد.");
  const rows = reports.map((r) => [{
    text: `${cropLabel(r.crop)} — ${r.city} (${seasonDisplay(r.season_label, r.season_year)})`,
    callback_data: `harvest:${r.id}`,
  }]);
  rows.push([{ text: "إلغاء", callback_data: "harvest:cancel" }]);
  return sendMessage(env, chatId, "اختر التقرير الذي تريد إضافة المساحة المحصودة إليه:", keyboard(rows));
}

async function beginDelete(env, chatId) {
  const result = await env.DB.prepare(`
    SELECT id, crop, city, season_year, season_label FROM harvest_reports
    WHERE chat_id = ? ORDER BY created_at DESC LIMIT 10
  `).bind(String(chatId)).all();
  const reports = result.results ?? [];
  if (!reports.length) return sendMessage(env, chatId, "لا توجد تقارير محفوظة لحسابك لحذفها.");
  const rows = reports.map((r) => [{
    text: `${cropLabel(r.crop)} — ${r.city} (${seasonDisplay(r.season_label, r.season_year)})`,
    callback_data: `delete:${r.id}`,
  }]);
  rows.push([{ text: "حذف كل تقاريري", callback_data: "delete:all" }]);
  rows.push([{ text: "إلغاء", callback_data: "delete:cancel" }]);
  return sendMessage(env, chatId, "اختر تقريرًا لحذفه، أو احذف كل تقاريرك:", keyboard(rows));
}

async function handleText(env, chatId, text, updateId) {
  const command = parseCommand(text);
  if (command) return handleCommand(env, chatId, command);
  const session = await getSession(env, chatId);
  if (!session) return sendMessage(env, chatId, "للبدء أو معرفة الأوامر أرسل /start أو /help.");
  const value = text.trim();

  if (session.step === "season") return promptStep(env, chatId, session);

  if (session.step === "city") {
    if (!value || value.length > 80) return sendMessage(env, chatId, "اكتب اسمًا قصيرًا للمدينة أو المنطقة (حتى 80 حرفًا)، أو استخدم زر عدم التحديد.");
    session.data.city = value;
    session.step = "planted_area";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (session.step === "planted_area") {
    const area = parseDecimal(value);
    if (area === null || area <= 0) return sendMessage(env, chatId, `أرسل رقمًا موجبًا بالهكتار، حتى ${MAX_AREA_HA} هكتار، وبحد أقصى منزلتين عشريتين. مثال: 2.5.`);
    session.data.plantedAreaHa = area;
    session.step = "expected_percent";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (session.step === "expected_percent") {
    const percent = parsePercent(value);
    if (percent === null) return sendMessage(env, chatId, "أرسل نسبة صحيحة من 0 إلى 100، مثل 75.");
    session.data.expectedPercent = percent;
    session.data.barriers = [];
    session.step = "barriers";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (session.step === "other_barrier") {
    if (!value || value.length > 160) return sendMessage(env, chatId, "اكتب وصفًا من 1 إلى 160 حرفًا.");
    session.data.otherBarrier = value;
    session.step = "farmer_name";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (session.step === "farmer_name") {
    if (!value || value.length > 80) return sendMessage(env, chatId, "الاسم اختياري. اكتب اسمًا حتى 80 حرفًا أو اضغط تخطي.");
    session.data.farmerName = value;
    session.step = "review";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (session.step === "actual_area") {
    const area = parseDecimal(value, { allowZero: true });
    const report = await env.DB.prepare(
      "SELECT id, crop, planted_area_ha FROM harvest_reports WHERE id = ? AND chat_id = ?",
    ).bind(session.data.reportId, String(chatId)).first();
    if (!report) {
      await removeSession(env, chatId);
      return sendMessage(env, chatId, "لم أعد أجد التقرير المحدد. أرسل /harvest لاختيار تقرير آخر.");
    }
    if (area === null || area < 0 || area > report.planted_area_ha) {
      return sendMessage(env, chatId, `أرسل مساحة من 0 إلى ${report.planted_area_ha} هكتار. لا يمكن أن تتجاوز المساحة المحصودة المساحة المزروعة المسجلة. إذا كانت المساحة المزروعة غير صحيحة، احذف التقرير وأنشئه مجددًا.`);
    }
    await env.DB.prepare(`
      UPDATE harvest_reports SET actual_harvested_area_ha = ?, updated_at = ?
      WHERE id = ? AND chat_id = ?
    `).bind(area, isoNow(), report.id, String(chatId)).run();
    await removeSession(env, chatId);
    return sendMessage(env, chatId, `تم تحديث التقرير: المساحة المحصودة فعليًا من ${cropLabel(report.crop)} هي ${area} هكتار. بقيت نسبة التوقع الأصلية محفوظة للمقارنة.`);
  }
  return sendMessage(env, chatId, "استخدم الأزرار الظاهرة أو أرسل /help. إذا تعطلت المسودة، أرسل /cancel ثم /start.");
}

async function saveHarvestReport(env, chatId, session, updateId) {
  const data = session.data;
  if (!hasSeasonSelection(data)) {
    session.step = "season";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  const reportId = crypto.randomUUID();
  await env.DB.prepare(`
    INSERT INTO harvest_reports (
      id, chat_id, season_year, season_label, crop, governorate, city, planted_area_ha,
      expected_harvest_percent, barriers_json, other_barrier, farmer_name,
      actual_harvested_area_ha, consent_at, source_update_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
  `).bind(
    reportId,
    String(chatId),
    data.seasonStartYear,
    data.seasonLabel,
    data.crop,
    data.governorate,
    data.city,
    data.plantedAreaHa,
    data.expectedPercent,
    JSON.stringify(data.barriers ?? []),
    data.otherBarrier ?? null,
    data.farmerName ?? null,
    session.consentAt,
    updateId,
    isoNow(),
    isoNow(),
  ).run();
  await removeSession(env, chatId);
  return sendMessage(env, chatId, `تم حفظ التقرير الخاص بك برقم ${reportId.slice(-8)}. يمكنك إضافة المساحة المحصودة لاحقًا عبر /harvest، أو عرض تقاريرك عبر /reports. تذكير: هذه التقارير الطوعية ليست إحصاءً تمثيليًا على مستوى سوريا.`);
}

async function handleCallback(env, chatId, callbackData, updateId) {
  const session = await getSession(env, chatId);

  if (callbackData === "consent:yes") {
    if (session) return promptStep(env, chatId, session);
    const newSession = { chatId: String(chatId), step: "crop", data: {}, consentAt: isoNow() };
    await saveSession(env, newSession);
    return promptStep(env, chatId, newSession);
  }
  if (callbackData === "consent:no") {
    await removeSession(env, chatId);
    return sendMessage(env, chatId, "لم تُحفظ إجابات جديدة. إذا كانت لديك تقارير سابقة، فهي باقية حتى تحذفها عبر /delete.");
  }
  if (callbackData === "session:resume") {
    if (!session) return startOrResume(env, chatId);
    return promptStep(env, chatId, session);
  }
  if (callbackData === "session:restart") {
    await removeSession(env, chatId);
    return showConsent(env, chatId);
  }
  if (callbackData === "session:discard") {
    await removeSession(env, chatId);
    return sendMessage(env, chatId, "أُلغيت المسودة ولم تُحفظ. أرسل /start إذا أردت البدء مجددًا.");
  }
  if (callbackData === "crop:wheat" || callbackData === "crop:barley") {
    if (!session || session.step !== "crop") return staleButton(env, chatId);
    session.data.crop = callbackData.endsWith("wheat") ? "wheat" : "barley";
    session.step = "season";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (callbackData.startsWith("season:")) {
    if (!session || session.step !== "season") return staleButton(env, chatId);
    const startYear = Number(callbackData.slice("season:".length));
    if (!Number.isSafeInteger(startYear) || !seasonStartYearOptions().includes(startYear)) return staleButton(env, chatId);
    session.data.seasonStartYear = startYear;
    session.data.seasonLabel = seasonLabelForYear(startYear);
    session.step = "governorate";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (callbackData.startsWith("gov:")) {
    if (!session || session.step !== "governorate") return staleButton(env, chatId);
    const id = callbackData.slice(4);
    if (!GOVERNORATES.some(([key]) => key === id)) return staleButton(env, chatId);
    session.data.governorate = id;
    session.step = "city";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (callbackData === "city:unknown") {
    if (!session || session.step !== "city") return staleButton(env, chatId);
    session.data.city = "غير محدد";
    session.step = "planted_area";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (callbackData.startsWith("barrier:")) {
    if (!session || session.step !== "barriers") return staleButton(env, chatId);
    const id = callbackData.slice("barrier:".length);
    if (id === "done") {
      if (!session.data.barriers?.length) {
        return sendMessage(env, chatId, "اختر «لا يوجد عائق حاليًا» أو «غير معروف»، أو اختر سببًا واحدًا على الأقل.", barriersKeyboard(session.data));
      }
      if (session.data.barriers.includes("other")) {
        session.step = "other_barrier";
      } else {
        session.step = "farmer_name";
      }
      await saveSession(env, session);
      return promptStep(env, chatId, session);
    }
    if (!BARRIER_IDS.includes(id)) return staleButton(env, chatId);
    const selected = new Set(session.data.barriers ?? []);
    if (id === "none" || id === "unknown") {
      if (selected.has(id)) selected.delete(id);
      else {
        selected.clear();
        selected.add(id);
      }
    } else {
      selected.delete("none");
      selected.delete("unknown");
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
    }
    session.data.barriers = [...selected];
    await saveSession(env, session);
    return sendMessage(env, chatId, "يمكنك اختيار أكثر من سبب.", barriersKeyboard(session.data));
  }
  if (callbackData === "name:skip") {
    if (!session || session.step !== "farmer_name") return staleButton(env, chatId);
    delete session.data.farmerName;
    session.step = "review";
    await saveSession(env, session);
    return promptStep(env, chatId, session);
  }
  if (callbackData === "review:save") {
    if (!session) return staleButton(env, chatId);
    if (session.step === "season") return promptStep(env, chatId, session);
    if (session.step !== "review") return staleButton(env, chatId);
    return saveHarvestReport(env, chatId, session, updateId);
  }
  if (callbackData === "harvest:cancel") {
    return sendMessage(env, chatId, "تم الإلغاء، ولم يتغير أي تقرير.");
  }
  if (callbackData === "harvest:skip") {
    if (!session || session.step !== "actual_area") return staleButton(env, chatId);
    await removeSession(env, chatId);
    return sendMessage(env, chatId, "لا مشكلة؛ لم يتغير التقرير. يمكنك إضافة المساحة لاحقًا عبر /harvest.");
  }
  if (callbackData.startsWith("harvest:")) {
    if (session) {
      return sendMessage(env, chatId, "لديك إدخال مفتوح. أكمله أو ألغِه أولًا باستخدام /cancel، ثم أرسل /harvest.");
    }
    const reportId = callbackData.slice("harvest:".length);
    const report = await env.DB.prepare(`
      SELECT id, crop, governorate, city, season_year, planted_area_ha, consent_at
      FROM harvest_reports WHERE id = ? AND chat_id = ? AND actual_harvested_area_ha IS NULL
    `).bind(reportId, String(chatId)).first();
    if (!report) return sendMessage(env, chatId, "لم أجد هذا التقرير ضمن تقاريرك أو أنه حُدّث سابقًا. أرسل /harvest مجددًا.");
    const updateSession = {
      chatId: String(chatId),
      step: "actual_area",
      data: { reportId: report.id, crop: report.crop, plantedAreaHa: report.planted_area_ha },
      consentAt: report.consent_at,
    };
    await saveSession(env, updateSession);
    return promptStep(env, chatId, updateSession);
  }
  if (callbackData === "delete:cancel" || callbackData === "delete:cancelled") {
    return sendMessage(env, chatId, "تم الإلغاء، ولم يُحذف أي تقرير.");
  }
  if (callbackData === "delete:all") {
    return sendMessage(env, chatId, "هل تؤكد حذف جميع تقاريرك والمسودة الحالية؟ لا يمكن التراجع عن الحذف.", keyboard([
      [{ text: "نعم، احذف كل تقاريري", callback_data: "delete:all_confirm" }],
      [{ text: "إبقاء البيانات", callback_data: "delete:cancel" }],
    ]));
  }
  if (callbackData === "delete:all_confirm") {
    await env.DB.prepare("DELETE FROM harvest_reports WHERE chat_id = ?").bind(String(chatId)).run();
    await removeSession(env, chatId);
    return sendMessage(env, chatId, "حُذفت جميع تقاريرك والمسودة الحالية من قاعدة بيانات البوت.");
  }
  if (callbackData.startsWith("delete:")) {
    const reportId = callbackData.slice("delete:".length);
    const report = await env.DB.prepare(
      "SELECT id, crop, city, season_year, season_label FROM harvest_reports WHERE id = ? AND chat_id = ?",
    ).bind(reportId, String(chatId)).first();
    if (!report) return sendMessage(env, chatId, "لم أجد هذا التقرير ضمن تقاريرك؛ لم يُحذف شيء.");
    return sendMessage(env, chatId, `هل تؤكد حذف تقرير ${cropLabel(report.crop)} — ${report.city} (${seasonDisplay(report.season_label, report.season_year)})؟`, keyboard([
      [{ text: "نعم، احذف هذا التقرير", callback_data: `delete_confirm:${report.id}` }],
      [{ text: "إبقاء التقرير", callback_data: "delete:cancel" }],
    ]));
  }
  if (callbackData.startsWith("delete_confirm:")) {
    const reportId = callbackData.slice("delete_confirm:".length);
    const report = await env.DB.prepare(
      "SELECT id FROM harvest_reports WHERE id = ? AND chat_id = ?",
    ).bind(reportId, String(chatId)).first();
    if (!report) return sendMessage(env, chatId, "التقرير غير موجود؛ لم يُحذف شيء.");
    await env.DB.prepare("DELETE FROM harvest_reports WHERE id = ? AND chat_id = ?").bind(reportId, String(chatId)).run();
    const current = await getSession(env, chatId);
    if (current?.data?.reportId === reportId) await removeSession(env, chatId);
    return sendMessage(env, chatId, "حُذف التقرير من قاعدة بيانات البوت.");
  }
  return staleButton(env, chatId);
}

async function staleButton(env, chatId) {
  return sendMessage(env, chatId, "هذا الزر قديم أو لم يعد مناسبًا للخطوة الحالية. أرسل /start للمتابعة أو /help للمساعدة.");
}

async function routeUpdate(env, update) {
  if (update.callback_query) {
    const callback = update.callback_query;
    const chat = callback.message?.chat;
    if (!chat || chat.type !== "private") return;
    try {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id });
    } catch {
      // A failed spinner acknowledgement should not prevent processing the user's choice.
    }
    return handleCallback(env, chat.id, String(callback.data ?? ""), update.update_id);
  }
  const message = update.message;
  if (!message?.chat || message.chat.type !== "private" || typeof message.text !== "string") return;
  return handleText(env, message.chat.id, message.text, update.update_id);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") {
      return new Response("Harvest reporting bot worker is running.", { status: 200 });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!env.DB || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET || !env.WEBHOOK_PATH_SECRET) {
      return new Response("Service is not configured", { status: 503 });
    }
    if (url.pathname !== `/telegram/${env.WEBHOOK_PATH_SECRET}`) return new Response("Not found", { status: 404 });
    if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Forbidden", { status: 403 });
    }
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    let update;
    try {
      update = JSON.parse(rawBody);
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    if (!update || !Number.isSafeInteger(update.update_id)) return new Response("Invalid update", { status: 400 });

    const now = isoNow();
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare("DELETE FROM bot_sessions WHERE updated_at < ?").bind(
      new Date(Date.now() - SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    ).run();
    await env.DB.prepare("DELETE FROM processed_updates WHERE processed_at < ?").bind(cutoff).run();
    const receipt = await env.DB.prepare(
      "INSERT OR IGNORE INTO processed_updates (update_id, processed_at) VALUES (?, ?)",
    ).bind(update.update_id, now).run();
    if (receipt.meta?.changes === 0) return new Response("OK", { status: 200 });

    try {
      await routeUpdate(env, update);
    } catch {
      // Never log message text, names, locations, or database contents.
      console.error("Harvest bot update failed");
      const chatId = update.message?.chat?.type === "private"
        ? update.message.chat.id
        : update.callback_query?.message?.chat?.type === "private"
          ? update.callback_query.message.chat.id
          : null;
      if (chatId !== null) {
        try {
          await sendMessage(env, chatId, "تعذرت معالجة هذه الخطوة مؤقتًا. أرسل /start أو أعد المحاولة من آخر خطوة ظاهرة.");
        } catch {
          // Do not log the failed outbound request or its token-bearing URL.
        }
      }
    }
    return new Response("OK", { status: 200 });
  },
};
