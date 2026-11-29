const DATA = { hindcasts: null, rainfall: null, rainYieldResponse: null, map: null, lakeOutline: null, faostat: null, governorateCrops: null, lake: [], lakeSource: null, lakeMeasurements: { current: null, history: null } };
const state = { crop: "wheat", governorate: "SY02", rainYear: null, mapLayer: "anomaly", scenarioSource: "manual", scenarioCalculated: false };
const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const fmtArea = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtWape = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const q = (selector) => document.querySelector(selector);
const byId = (id) => document.getElementById(id);

function setGlobalStatus(kind, text) {
  const box = byId("globalStatus");
  box.classList.remove("ok", "error");
  if (kind) box.classList.add(kind);
  byId("globalStatusText").textContent = text;
}
function formatTons(value) {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1_000_000) return `${fmt2.format(value / 1_000_000)} مليون طن`;
  if (value >= 1_000) return `${fmt.format(value)} طن`;
  return `${fmt2.format(value)} طن`;
}
function formatArea(value) { return Number.isFinite(value) ? `${fmtArea.format(value)} كم²` : "—"; }
function formatPct(value) { return Number.isFinite(value) ? `${value > 0 ? "+" : ""}${fmt1.format(value)}%` : "—"; }
function shortDateNow() {
  const locale = window.dashboardLanguage === "en" ? "en-US" : "ar-SY";
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date());
}
async function getText(url, timeout = 22000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally { clearTimeout(timer); }
}
async function getJson(url) {
  const text = await getText(url, 15000);
  return JSON.parse(text);
}

function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim().replace(/^\uFEFF/, ""));
  return rows.slice(1).filter((r) => r.length > 1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] || "").trim()])));
}
function latestCropRows(csvText) {
  const records = parseCSV(csvText);
  const result = {};
  const numberOrNull = (value) => {
    const text = String(value ?? "").trim(), number = Number(text);
    return text !== "" && Number.isFinite(number) ? number : null;
  };
  for (const crop of ["Wheat", "Barley"]) {
    const cropRows = records.filter((r) => (r.Item || "").trim().toLowerCase() === crop.toLowerCase());
    const years = [...new Set(cropRows.map((r) => numberOrNull(r.Year)).filter(Number.isFinite))].sort((a, b) => b - a);
    const rowsFor = (year) => cropRows.filter((r) => numberOrNull(r.Year) === year);
    const element = (rows, name) => rows.find((r) => (r.Element || "").trim().toLowerCase() === name.toLowerCase());
    const completeYear = years.find((year) => {
      const rows = rowsFor(year), production = element(rows, "Production"), area = element(rows, "Area harvested"), yieldRow = element(rows, "Yield");
      return production?.Unit === "t" && area?.Unit === "ha" && yieldRow?.Unit === "kg/ha"
        && [production, area, yieldRow].every((row) => numberOrNull(row.Value) !== null);
    });
    if (!Number.isFinite(completeYear)) continue;
    const inYear = rowsFor(completeYear), production = element(inYear, "Production"), area = element(inYear, "Area harvested"), yieldRow = element(inYear, "Yield");
    result[crop.toLowerCase()] = {
      year: completeYear,
      production: numberOrNull(production.Value), productionUnit: production.Unit,
      areaHa: numberOrNull(area.Value), areaUnit: area.Unit,
      yieldKgHa: numberOrNull(yieldRow.Value), yieldUnit: yieldRow.Unit
    };
  }
  return result;
}
function showProduction() {
  for (const crop of ["wheat", "barley"]) {
    const item = DATA.faostat?.[crop];
    const id = crop === "wheat" ? "wheat" : "barley";
    if (!byId(`${id}Latest`)) continue;
    if (item && Number.isFinite(item.production)) {
      byId(`${id}Latest`).textContent = formatTons(item.production);
      byId(`${id}Year`).textContent = `آخر سنة مكتملة في الملف: ${item.year}`;
    } else {
      byId(`${id}Latest`).textContent = "غير متاح";
      byId(`${id}Year`).textContent = "تعذر جلب الصف المنشور";
    }
  }
  if (byId("retrievedAt")) byId("retrievedAt").textContent = shortDateNow();
  updateDashboardStats();
}
function updateDashboardStats() {
  if (!byId("dashboardWheatProduction")) return;
  const wheatProduction = DATA.faostat?.wheat;
  byId("dashboardWheatProduction").textContent = wheatProduction ? formatTons(wheatProduction.production) : "غير متاح";
  byId("dashboardWheatYear").textContent = wheatProduction ? `FAOSTAT · ${wheatProduction.year}` : "تعذّر جلب قيمة منشورة";
  for (const crop of ["wheat", "barley"]) {
    const result = DATA.hindcasts?.[crop];
    if (!result) continue;
    byId(`dashboard${crop === "wheat" ? "Wheat" : "Barley"}Hit`).textContent = `${fmt1.format(result.ratePct)}%`;
    byId(`dashboard${crop === "wheat" ? "Wheat" : "Barley"}Count`).textContent = `${result.within20}/${result.n} سنوات · ${result.window}`;
  }
  if (DATA.rainfall?.years?.length) {
    const years = DATA.rainfall.years.map(Number).filter(Number.isFinite).sort((a,b) => a-b);
    byId("dashboardRainYears").textContent = `${years[0]}–${years.at(-1)}`;
    byId("dashboardRainSeasons").textContent = `${DATA.rainfall.nSeasons} موسماً · سجل تاريخي`;
  }
}
function updateEditorialMetrics() {
  const rainValues = DATA.map?.features.map((feature) => rainfallAt(feature.properties.code)?.rainMm).filter(Number.isFinite) || [];
  const mean = rainValues.length ? rainValues.reduce((sum, value) => sum + value, 0) / rainValues.length : null;
  if (byId("introRainAvg")) byId("introRainAvg").textContent = Number.isFinite(mean) ? fmt1.format(mean) : "—";
  const years = DATA.rainfall?.years?.map(Number).filter(Number.isFinite).sort((a, b) => a - b) || [];
  if (byId("introRainYear")) byId("introRainYear").textContent = years.length ? String(years.at(-1)) : "—";
  const wheat = DATA.hindcasts?.wheat;
  if (byId("introWheatHit")) byId("introWheatHit").textContent = wheat ? `${wheat.within20}/${wheat.n} · ${fmt1.format(wheat.ratePct)}%` : "—";
}
function renderCropOverview() {
  for (const crop of ["wheat", "barley"]) {
    const data = DATA.hindcasts?.[crop];
    if (!data) continue;
    const panel = document.querySelector(`[data-overview-crop="${crop}"]`);
    if (panel) panel.hidden = crop !== state.crop;
    byId(`${crop}OverviewHit`).textContent = `${fmt1.format(data.ratePct)}%`;
    byId(`${crop}OverviewCount`).textContent = `${data.within20}/${data.n} سنوات ضمن النطاق`;
    byId(`${crop}OverviewWape`).textContent = `${fmtWape.format(data.wapePct)}%`;
    byId(`${crop}OverviewWindow`).textContent = data.window;
    byId(`${crop}OverviewYears`).textContent = data.window;
    const modelNode = byId(`${crop}OverviewModel`);
    if (modelNode) modelNode.textContent = data.modelLabel || (crop === "wheat" ? "Ridge ثنائي المرحلة · نافذة تطوير" : "ASI + Ridge · اختبار متدرج");
    drawOverviewChart(`${crop}OverviewChart`, data);
  }
  const active = DATA.hindcasts?.[state.crop];
  if (byId("cropOverviewNote") && active) byId("cropOverviewNote").textContent = state.crop === "barley"
    ? `الشعير · ASI + Ridge، ${active.window}: ${active.within20}/${active.n} سنة ضمن ±20% · WAPE ${fmtWape.format(active.wapePct)}%. ASI متوسط بسيط عبر 14 محافظة، وليس خاصاً بالشعير أو موزوناً بمساحته؛ والنتيجة ليست اختباراً مستقلاً غير ممسوس.`
    : `القمح · ${active.modelLabel || "Ridge ثنائي المرحلة"}، ${active.window}: ${active.within20}/${active.n} سنة ضمن ±20% · WAPE ${fmtWape.format(active.wapePct)}%. نافذة تطوير تاريخية وليست تحققاً تشغيلياً مستقلاً.`;
  updateDashboardStats();
  updateEditorialMetrics();
}
function drawOverviewChart(id, data) {
  const svg = byId(id);
  if (!svg || !data?.rows?.length) return;
  const W = 760, H = 270, left = 56, right = 18, top = 18, bottom = 38;
  const plotW = W - left - right, plotH = H - top - bottom;
  const maxValue = Math.max(1, ...data.rows.flatMap((row) => [row.actual, row.estimate]));
  const axisMax = Math.ceil(maxValue / 500000) * 500000;
  const yAt = (value) => top + plotH - (value / axisMax) * plotH;
  const xAt = (index) => left + (data.rows.length === 1 ? plotW / 2 : index * plotW / (data.rows.length - 1));
  const bits = [`<title>الإنتاج المرصود والتوقع الرجعي، ${data.crop}، ${data.window}</title>`,`<desc>الإنتاج السنوي بملايين الأطنان، وفق بيانات الاختبار الرجعي المرفقة.</desc>`];
  for (let i = 0; i <= 4; i++) {
    const value = axisMax * i / 4, y = yAt(value);
    bits.push(`<line class="grid-line" x1="${left}" x2="${W-right}" y1="${y}" y2="${y}"/>`);
    bits.push(`<text class="axis-label" x="${left-8}" y="${y+3}" text-anchor="end">${value === 0 ? "0" : `${fmt1.format(value/1e6)}م`}</text>`);
  }
  for (const series of ["actual", "estimate"]) {
    const points = data.rows.map((row, index) => [xAt(index), yAt(row[series])]);
    bits.push(`<path class="overview-line ${series === "actual" ? "actual-line" : "estimate-line"}" d="${points.map(([x,y],i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}"/>`);
    points.forEach(([x,y], index) => {
      const row = data.rows[index], label = series === "actual" ? "المرصود" : "التوقع الرجعي";
      bits.push(`<circle class="overview-point ${series === "actual" ? "actual-point" : "estimate-point"}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4"><title>${row.year} · ${label}: ${fmt.format(row[series])} طن</title></circle>`);
    });
  }
  const labelEvery = Math.max(1, Math.ceil(data.rows.length / 8));
  data.rows.forEach((row, index) => {
    if (index % labelEvery === 0 || index === data.rows.length - 1) bits.push(`<text class="chart-year-label" x="${xAt(index).toFixed(1)}" y="${H-10}" text-anchor="middle">${row.year}</text>`);
  });
  svg.innerHTML = bits.join("");
}

function renderHindcast() {
  const data = DATA.hindcasts?.[state.crop];
  if (!data) return;
  byId("withinRate").textContent = `${data.within20}/${data.n} · ${fmt1.format(data.ratePct)}%`;
  byId("withinCount").textContent = "سنوات ضمن ±20% من المرصود";
  byId("wapeValue").textContent = `${fmtWape.format(data.wapePct)}%`;
  byId("evaluationWindow").textContent = data.window;
  byId("modelLabel").textContent = data.modelLabel || (state.crop === "wheat" ? "Ridge ثنائي المرحلة · نافذة تطوير" : "ASI + Ridge · اختبار تاريخي");
  byId("tableCaption").textContent = `نافذة ${data.window} · ${data.n} سنوات`;
  byId("evaluationCaveat").textContent = `${data.note} WAPE مقياس خطأ منفصل عن نسبة السنوات ضمن ±20%.`;
  const body = byId("hindcastTable");
  body.replaceChildren();
  for (const row of data.rows) {
    const tr = document.createElement("tr");
    const cells = [String(row.year), fmt.format(row.actual), fmt.format(row.estimate), `${fmt1.format(row.errorPct)}%`];
    for (const value of cells) { const td = document.createElement("td"); td.textContent = value; tr.append(td); }
    const status = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = row.within20 ? "within-badge" : "outside-badge";
    badge.textContent = row.within20 ? "ضمن النطاق" : "خارج النطاق";
    status.append(badge); tr.append(status); body.append(tr);
  }
  drawHindcastChart(data);
}
function drawHindcastChart(data) {
  const svg = byId("hindcastChart");
  const W = 760, H = 290, left = 60, right = 18, top = 17, bottom = 40;
  const plotW = W - left - right, plotH = H - top - bottom;
  const maxValue = Math.max(1, ...data.rows.flatMap((r) => [r.actual, r.estimate]));
  const axisMax = Math.ceil(maxValue / 500000) * 500000;
  const ticks = 4;
  const bits = [`<title>الإنتاج الفعلي والتوقع الرجعي، ${data.window}</title>`, `<desc>البيانات مأخوذة من نتائج الاختبار الرجعي المرفقة.</desc>`];
  for (let i = 0; i <= ticks; i++) {
    const val = axisMax * i / ticks, y = top + plotH - (val / axisMax) * plotH;
    bits.push(`<line class="grid-line" x1="${left}" x2="${W-right}" y1="${y}" y2="${y}"/>`);
    bits.push(`<text class="axis-label" x="${left-9}" y="${y+3}" text-anchor="end">${val === 0 ? "0" : `${fmt1.format(val/1e6)}م`}</text>`);
  }
  const groupW = plotW / data.rows.length, barW = Math.min(23, groupW * .27);
  data.rows.forEach((r, i) => {
    const center = left + groupW * (i + .5);
    const h1 = r.actual / axisMax * plotH, h2 = r.estimate / axisMax * plotH;
    const y1 = top + plotH - h1, y2 = top + plotH - h2;
    bits.push(`<rect class="bar-actual" x="${center-barW-2}" y="${y1}" width="${barW}" height="${h1}" rx="4"><title>${r.year} · المرصود: ${fmt.format(r.actual)} طن</title></rect>`);
    bits.push(`<rect class="bar-estimate ${r.within20 ? "bar-hit" : "bar-miss"}" x="${center+2}" y="${y2}" width="${barW}" height="${h2}" rx="4"><title>${r.year} · التوقع الرجعي: ${fmt.format(r.estimate)} طن · الخطأ ${fmt1.format(r.errorPct)}%</title></rect>`);
    bits.push(`<text class="chart-year-label" x="${center}" y="${H-12}" text-anchor="middle">${r.year}</text>`);
  });
  svg.innerHTML = bits.join("");
}

function projection(lon, lat) {
  const scale = 93.5, mid = 34.8, cos = Math.cos(mid * Math.PI / 180);
  const xMin = 35.58 * cos, yMin = 32.28, mapW = 760, mapH = 560, px = 95, py = 22;
  const xRange = (42.43 - 35.58) * cos, yRange = 37.36 - 32.28;
  const usedW = xRange * scale, usedH = yRange * scale;
  const x = (mapW - usedW) / 2 + (lon * cos - xMin) * scale;
  const y = py + (37.36 - lat) * scale;
  return [x, y];
}
function geometryPath(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((rings) => rings.map((ring) => {
    const pts = ring.map(([lon, lat]) => projection(lon, lat));
    if (!pts.length) return "";
    return `M${pts.map(([x,y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`;
  }).join("")).join("");
}
function rainfallAt(code, year = state.rainYear) { return DATA.rainfall?.values?.[String(year)]?.[code] || null; }
function anomalyClass(value) {
  if (!Number.isFinite(value)) return "#d9d6cc";
  if (value <= -20) return "#c87868";
  if (value < -10) return "#dea678";
  if (value < 10) return "#d6dccf";
  if (value < 25) return "#91b19a";
  return "#4f8778";
}
function anomalyText(value) {
  if (!Number.isFinite(value)) return "غير متاح";
  if (value <= -20) return "أقل من الوسيط بـ20% أو أكثر";
  if (value < -10) return "أقل من الوسيط بـ10% إلى أقل من 20%";
  if (value < 10) return "قريب من الوسيط (من −10% إلى أقل من +10%)";
  if (value < 25) return "أعلى من الوسيط بـ10% إلى أقل من 25%";
  return "أعلى من الوسيط بـ25% أو أكثر";
}
function cropProductionValue(code, crop) {
  const record = DATA.governorateCrops?.values?.[code]?.[crop];
  return record?.cellStatus === "reported_value" && Number.isFinite(record.productionTonnes) ? record.productionTonnes : null;
}
function mapLayerInfo() {
  const anomalyLegend = [["#c87868", "أقل من الوسيط بـ20% أو أكثر"], ["#dea678", "−20% إلى أقل من −10%"], ["#d6dccf", "من −10% إلى أقل من +10%"], ["#91b19a", "+10% إلى أقل من +25%"], ["#4f8778", "+25% أو أكثر"]];
  const rainColors = ["#EEEADB", "#D7D0AE", "#AABB96", "#759D84", "#396A5C"];
  const cropColors = ["#F1E8D1", "#DDC98E", "#BFA864", "#927A42", "#5E5538"];
  if (state.mapLayer === "rain") return { title: "كمية المطر الموسمي", subtitle: "مطر أكتوبر–مارس بالمليمتر؛ اللون يعرض المجال المطري لا الانحراف.", footnote: "المصدر: CHIRPS. القياس على المحافظة؛ لا يُحوّل إلى إنتاج أو غلة.", legend: [[rainColors[0], "أقل من 100 مم"], [rainColors[1], "100–199 مم"], [rainColors[2], "200–299 مم"], [rainColors[3], "300–399 مم"], [rainColors[4], "400 مم فأكثر"]] };
  if (state.mapLayer === "drought") return { title: "ضغط المطر · مؤشر سياقي", subtitle: "انحراف المطر السلبي عن وسيط المحافظة؛ ليس مؤشراً مستقلاً أو تنبؤاً بالجفاف.", footnote: "يُستخدم انحراف المطر عن وسيط 1991–2020 كإشارة سياقية فقط، ولا يمثّل قياساً مباشراً لرطوبة التربة أو أثره على المحصول.", legend: anomalyLegend };
  if (state.mapLayer === "wheat" || state.mapLayer === "barley") return { title: `إنتاج ${state.mapLayer === "wheat" ? "القمح" : "الشعير"} المنشور`, subtitle: "إجمالي الإنتاج بالطن لكل محافظة كما ورد في جدول 2023.", footnote: "وزارة الزراعة السورية · 2023 فقط. لا توجد سلسلة زمنية إنتاجية على مستوى المحافظة؛ الخانة غير المنشورة غير ملوّنة ولا تُعامل كصفر.", legend: [[cropColors[0], "أقل من 10 آلاف طن"], [cropColors[1], "10–49 ألف طن"], [cropColors[2], "50–99 ألف طن"], [cropColors[3], "100–249 ألف طن"], [cropColors[4], "250 ألف طن فأكثر"]] };
  return { title: "انحراف المطر عن الوسيط", subtitle: "تغيّر الموسم المختار مقارنة بوسيط المحافظة 1991–2020.", footnote: "المصدر: CHIRPS. الانحراف محسوب عن وسيط كل محافظة؛ الحدود OCHA COD-AB v02، 14 محافظة. الجولان ضمن القنيطرة، والإسكندرونة غير مدرجة.", legend: anomalyLegend };
}
function mapLayerValue(code, rain) {
  if (state.mapLayer === "rain") return rain?.rainMm ?? null;
  if (state.mapLayer === "wheat" || state.mapLayer === "barley") return cropProductionValue(code, state.mapLayer);
  return rain?.anomalyPct ?? null;
}
function mapLayerColor(value) {
  if (!Number.isFinite(value)) return "#e5e2d9";
  if (state.mapLayer === "anomaly" || state.mapLayer === "drought") return anomalyClass(value);
  if (state.mapLayer === "rain") return value < 100 ? "#EEEADB" : value < 200 ? "#D7D0AE" : value < 300 ? "#AABB96" : value < 400 ? "#759D84" : "#396A5C";
  return value < 10000 ? "#F1E8D1" : value < 50000 ? "#DDC98E" : value < 100000 ? "#BFA864" : value < 250000 ? "#927A42" : "#5E5538";
}
function renderMapLegend() {
  const info = mapLayerInfo();
  if (byId("mapTitle")) byId("mapTitle").textContent = info.title;
  if (byId("mapSubtitle")) byId("mapSubtitle").textContent = info.subtitle;
  if (byId("mapFootnote")) byId("mapFootnote").textContent = info.footnote;
  if (byId("mapLegend")) byId("mapLegend").innerHTML = info.legend.map(([color, label]) => `<span><i class="legend-swatch" style="background:${color}"></i>${label}</span>`).join("");
}
function setupMapLayerControls() {
  document.querySelectorAll("[data-map-layer]").forEach((button) => button.addEventListener("click", () => {
    state.mapLayer = button.dataset.mapLayer;
    document.querySelectorAll("[data-map-layer]").forEach((item) => {
      const active = item === button; item.classList.toggle("active", active); item.setAttribute("aria-pressed", String(active));
    });
    renderMapLegend(); buildMap();
  }));
  renderMapLegend();
}
function buildMap() {
  if (!DATA.map || !DATA.rainfall) return;
  renderMapLegend();
  const svg = byId("syriaMap"), layerTitle = mapLayerInfo().title;
  const bits = [`<title>${layerTitle} حسب المحافظة في سورية</title>`,`<desc>حدود OCHA COD-AB v02؛ 14 محافظة. الجولان ضمن القنيطرة دون طبقة منفصلة، والإسكندرونة غير مدرجة. اختر محافظة لعرض التفاصيل.</desc>`];
  for (const feature of DATA.map.features) {
    const p = feature.properties, code = p.code, rain = rainfallAt(code), value = mapLayerValue(code, rain), fill = mapLayerColor(value);
    const metric = state.mapLayer === "rain" ? `${fmt1.format(value)} مم` : state.mapLayer === "wheat" || state.mapLayer === "barley" ? formatTons(value) : formatPct(value);
    const title = `${p.nameAr} · ${Number.isFinite(value) ? metric : "لا توجد قيمة منشورة"}`;
    bits.push(`<path class="province ${code === state.governorate ? "selected" : ""}" id="map-${code}" data-code="${code}" d="${geometryPath(feature.geometry)}" fill="${fill}" fill-rule="evenodd" tabindex="0" role="button" aria-pressed="${code === state.governorate}" aria-label="${p.nameAr}: ${title}"><title>${title}</title></path>`);
  }
  if (DATA.lakeOutline) {
    const [lakeLabelX,lakeLabelY] = projection(38.35,35.9);
    bits.push(`<a class="map-lake-link" href="#lake" aria-label="انتقل إلى قسم بحيرة الفرات"><path class="map-lake-shape" d="${geometryPath(DATA.lakeOutline)}" fill-rule="evenodd"><title>بحيرة الفرات · شكل سطح البحيرة على الخريطة</title></path><text class="map-lake-label" x="${lakeLabelX.toFixed(1)}" y="${lakeLabelY.toFixed(1)}">بحيرة الفرات ↗</text></a>`);
  }
  for (const feature of DATA.map.features) {
    const p = feature.properties;
    let [x,y] = projection(p.centerLon, p.centerLat);
    const offsets = { SY01:[14,-9], SY03:[20,18], SY06:[-2,-2], SY10:[4,16], SY14:[-24,2], SY07:[11,-8], SY04:[-2,10], SY05:[-8,-5] };
    if (offsets[p.code]) { x += offsets[p.code][0]; y += offsets[p.code][1]; }
    bits.push(`<text class="province-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${p.nameAr}</text>`);
  }
  svg.innerHTML = bits.join("");
  svg.querySelectorAll(".province").forEach((path) => {
    const select = () => selectGovernorate(path.dataset.code);
    path.addEventListener("click", select);
    path.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); } });
  });
  updateRainDetail();
}
function setupRainControls() {
  const years = [...new Set((DATA.rainfall.years || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const yearSel = byId("rainYear");
  yearSel.replaceChildren();
  years.slice().reverse().forEach((year) => {
    const opt = document.createElement("option"); opt.value = String(year); opt.textContent = String(year); yearSel.append(opt);
  });
  if (!years.length) return;
  state.rainYear = years[years.length - 1];
  yearSel.value = String(state.rainYear);
  if (byId("rainCoverage")) byId("rainCoverage").textContent = `${years[0]}–${years[years.length-1]} · ${DATA.rainfall.nSeasons} موسماً`;
  const govSel = byId("governorateSelect");
  DATA.map.features.slice().sort((a,b) => a.properties.nameAr.localeCompare(b.properties.nameAr,"ar")).forEach((f) => {
    const o = document.createElement("option"); o.value = f.properties.code; o.textContent = f.properties.nameAr; govSel.append(o);
  });
  govSel.value = state.governorate;
  yearSel.addEventListener("change", () => { state.rainYear = Number(yearSel.value); buildMap(); });
  govSel.addEventListener("change", () => selectGovernorate(govSel.value));
  updateEditorialMetrics();
}
function selectGovernorate(code) {
  if (!DATA.map?.features.some((feature) => feature.properties.code === code)) return;
  state.governorate = code;
  byId("governorateSelect").value = code;
  buildMap();
}
function updateGovernorateCropDetail() {
  const rows = DATA.governorateCrops?.values?.[state.governorate] || null;
  byId("govCropYear").textContent = DATA.governorateCrops ? `وزارة الزراعة · ${DATA.governorateCrops.year}` : "غير متاح";
  const writeCrop = (crop, valueId, infoId) => {
    const record = rows?.[crop] || null;
    const value = byId(valueId), info = byId(infoId);
    if (!record || record.cellStatus !== "reported_value" || !Number.isFinite(record.productionTonnes)) {
      value.textContent = "غير متاح";
      info.textContent = record?.cellStatus === "dash_as_printed" ? "شرطة في الجدول · لا تُعامل كصفر" : "لا يوجد صف منشور لهذه المحافظة";
      return;
    }
    value.textContent = fmt.format(record.productionTonnes);
    const area = Number.isFinite(record.areaHa) ? `${fmt.format(record.areaHa)} هكتار` : "المساحة غير متاحة";
    const yieldText = Number.isFinite(record.yieldKgHa) ? `${fmt.format(record.yieldKgHa)} كغ/هكتار` : "الغلة غير متاحة";
    info.textContent = `${area} · ${yieldText}`;
  };
  writeCrop("wheat", "govWheatProduction", "govWheatInfo");
  writeCrop("barley", "govBarleyProduction", "govBarleyInfo");
}
function updateRainDetail() {
  updateGovernorateCropDetail();
  const feature = DATA.map?.features.find((f) => f.properties.code === state.governorate);
  const data = rainfallAt(state.governorate);
  if (!feature || !data) {
    byId("selectedGovernorate").textContent = feature?.properties.nameAr || "غير متاح";
    byId("selectedRain").textContent = "—";
    byId("selectedMedian").textContent = "—";
    byId("selectedAnomaly").textContent = "—";
    byId("anomalyIcon").textContent = "↔";
    byId("rainStatus").textContent = "لا توجد قراءة منشورة لهذا الاختيار";
    byId("rainStatus").style.color = "";
    return;
  }
  byId("selectedGovernorate").textContent = feature.properties.nameAr;
  byId("selectedRain").textContent = fmt1.format(data.rainMm);
  byId("selectedMedian").textContent = fmt1.format(data.median1991_2020Mm);
  byId("selectedAnomaly").textContent = formatPct(data.anomalyPct);
  byId("anomalyIcon").textContent = data.anomalyPct < -10 ? "↓" : data.anomalyPct >= 10 ? "↑" : "↔";
  const status = byId("rainStatus");
  status.textContent = anomalyText(data.anomalyPct);
  status.style.color = data.anomalyPct < -10 ? "#a9554a" : data.anomalyPct >= 10 ? "#347d74" : "#3d7761";
}

function scenarioDefault(crop) {
  const record = DATA.faostat?.[crop];
  if (!record || record.areaUnit !== "ha" || record.yieldUnit !== "kg/ha"
      || !Number.isFinite(record.areaHa) || !Number.isFinite(record.yieldKgHa)) return false;
  byId("scenarioArea").value = Math.round(record.areaHa);
  byId("scenarioYield").value = (record.yieldKgHa / 1000).toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  state.scenarioSource = "latest";
  byId("scenarioSource").textContent = `قيم ابتدائية منشورة لعام ${record.year} من FAOSTAT عبر HDX؛ النتيجة شرطية وليست توقعاً.`;
  updateScenario();
  return true;
}
function updateScenario(calculate = false) {
  const areaText = byId("scenarioArea").value, yieldText = byId("scenarioYield").value;
  const area = Number(areaText), yieldT = Number(yieldText);
  const rainChange = Number(byId("scenarioRainChange").value);
  const areaChange = Number(byId("scenarioAreaChange").value);
  const yieldChange = Number(byId("scenarioYieldChange").value);
  byId("scenarioRainOutput").textContent = `${rainChange > 0 ? "+" : ""}${rainChange} نقطة مئوية`;
  byId("scenarioAreaOutput").textContent = `${areaChange > 0 ? "+" : ""}${areaChange}%`;
  byId("scenarioYieldOutput").textContent = `${yieldChange > 0 ? "+" : ""}${yieldChange}%`;
  const result = byId("scenarioResult");
  const delta = byId("scenarioDelta");
  const valid = areaText.trim() && yieldText.trim() && area > 0 && yieldT >= 0 && Number.isFinite(area * yieldT);
  const crop = byId("scenarioCrop").value;
  const record = DATA.faostat?.[crop];
  const response = DATA.rainYieldResponse?.crops?.[crop];
  if (!calculate) {
    state.scenarioCalculated = false;
    result.textContent = "أدخل افتراضاتك ثم اضغط احسب النتيجة";
    delta.textContent = "—";
    byId("scenarioBaselineInfo").textContent = state.scenarioSource === "latest" && record
      ? `الأساس ${record.year} · FAOSTAT عبر HDX · عدّل القيم ثم احسب`
      : "أدخل المساحة والغلة أو حمّل أحدث قيم FAOSTAT.";
    return;
  }
  if (!valid) {
    result.textContent = "أدخل مساحة وغلة صحيحتين";
    delta.textContent = "—";
    byId("scenarioSource").textContent = "أدخل مساحة أكبر من صفر وغلة غير سالبة، أو حمّل أساس FAOSTAT.";
    return;
  }
  const beta = response?.expectedSlopePctLogYieldPerAnomalyPoint;
  if (!Number.isFinite(beta)) {
    result.textContent = "معامل الاستجابة التاريخية غير متاح";
    delta.textContent = "—";
    byId("scenarioSource").textContent = "تعذر تحميل سجل علاقة المطر بالغلة.";
    return;
  }
  state.scenarioCalculated = true;
  const base = area * yieldT;
  const rainYieldFactor = Math.exp(beta * rainChange / 100);
  const scenarioYield = yieldT * rainYieldFactor * (1 + yieldChange / 100);
  const scenario = (area * (1 + areaChange / 100)) * scenarioYield;
  result.textContent = formatTons(scenario);
  const change = scenario - base;
  const changePct = base === 0 ? 0 : (change / base) * 100;
  delta.textContent = `${change >= 0 ? "+" : ""}${formatTons(change)} · ${changePct >= 0 ? "+" : ""}${fmt1.format(changePct)}%`;
  const rainYieldChangePct = (rainYieldFactor - 1) * 100;
  byId("scenarioSource").textContent = `ارتباط تاريخي ${crop === "wheat" ? "القمح" : "الشعير"} (${response.yearStart}–${response.yearEnd}): ${rainChange > 0 ? "+" : ""}${rainChange} نقطة انحراف مطري تغيّر الغلة حسابياً ${rainYieldChangePct >= 0 ? "+" : ""}${fmt1.format(rainYieldChangePct)}% · β=${fmt2.format(beta)}.`;
  byId("scenarioBaselineInfo").textContent = state.scenarioSource === "latest" && record
    ? `الأساس ${record.year} · FAOSTAT عبر HDX · ${formatTons(base)} · الغلة بعد أثر المطر ${fmt2.format(scenarioYield)} طن/هكتار.`
    : `أساس المستخدم · ${formatTons(base)} · الغلة بعد أثر المطر ${fmt2.format(scenarioYield)} طن/هكتار.`;
}
function setupScenario() {
  ["scenarioArea", "scenarioYield", "scenarioRainChange", "scenarioAreaChange", "scenarioYieldChange"].forEach((id) => {
    byId(id).addEventListener("input", () => { if (id === "scenarioArea" || id === "scenarioYield") state.scenarioSource = "manual"; updateScenario(); });
  });
  byId("scenarioCrop").addEventListener("change", () => {
    if (!scenarioDefault(byId("scenarioCrop").value)) {
      state.scenarioSource = "unavailable";
      byId("scenarioArea").value = ""; byId("scenarioYield").value = "";
      updateScenario();
    }
  });
  byId("useLatestInputs").addEventListener("click", () => {
    if (!scenarioDefault(byId("scenarioCrop").value)) {
      state.scenarioSource = "unavailable";
      byId("scenarioArea").value = ""; byId("scenarioYield").value = "";
      updateScenario();
    }
  });
  byId("calculateScenarioButton").addEventListener("click", () => updateScenario(true));
  document.querySelectorAll("[data-scenario-preset]").forEach((button) => button.addEventListener("click", () => {
    const preset = button.dataset.scenarioPreset;
    byId("scenarioRainChange").value = preset === "rain" ? 20 : preset === "drought" ? -20 : 0;
    byId("scenarioAreaChange").value = 0;
    byId("scenarioYieldChange").value = preset === "quarter-yield" ? -75 : preset === "drought" ? -25 : 0;
    updateScenario();
  }));
  updateScenario();
}
function measurementRangeText(result) {
  const range = result?.thresholdSensitivityRangeKm2;
  if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite)) return "غير متاح";
  return `${fmtArea.format(range[0])}–${fmtArea.format(range[1])} كم²`;
}
function lakeFailureLabel(code) {
  if (code === "no_scene") return "لا توجد صورة قريبة";
  if (code === "date_out_of_range" || code === "bad_date") return "تاريخ غير مدعوم";
  if (code === "python_unavailable") return "Python غير متاح";
  if (code === "analysis_dependencies_missing") return "مكتبات التحليل غير مثبتة";
  return "تعذر التحليل";
}
function lakeFailureStatus(failure) {
  switch (failure?.error) {
    case "no_scene": return "لم يُعثر على مشهد Sentinel‑2 ضمن 8 أيام من التاريخ. جرّب تاريخاً آخر.";
    case "date_out_of_range": return "اختر تاريخاً من 1 يوليو 2015 وحتى اليوم.";
    case "bad_date": return "صيغة التاريخ غير صحيحة؛ اختر التاريخ من أداة التقويم.";
    case "python_unavailable": return "لم يُعثر على Python؛ يتطلب البحث التاريخي Python ومكتبات التحليل.";
    case "analysis_dependencies_missing": return failure.module
      ? `مكتبة ${failure.module} غير مثبتة. ثبّت المتطلبات من requirements-lake.txt ثم أعد تشغيل الخادم.`
      : "مكتبات التحليل غير مثبتة. ثبّت المتطلبات من requirements-lake.txt ثم أعد تشغيل الخادم.";
    case "network_error": return "تعذر الاتصال بالخادم؛ تأكد من تشغيل server.mjs ثم أعد المحاولة.";
    default: return "تعذر تحليل الصورة؛ تحقق من اتصال الإنترنت وإعداد Python ثم أعد المحاولة.";
  }
}
function setLakeQuality(prefix, result) {
  const node = byId(`${prefix}Quality`);
  if (!node) return;
  node.textContent = result?.error ? lakeFailureLabel(result.error) : result?.quality || "غير متاح";
  node.classList.remove("quality-good", "quality-medium", "quality-low");
  const quality = result?.quality || "";
  node.classList.add(quality.includes("جيدة") ? "quality-good" : quality.includes("متوسطة") ? "quality-medium" : "quality-low");
}
function renderLakeMeasurement(kind, result) {
  const current = kind === "current";
  const areaId = current ? "lakeCurrentArea" : "lakeHistoryArea";
  const dateId = current ? "lakeCurrentDate" : "lakeHistoryDateUsed";
  const coverageId = current ? "lakeCurrentCoverage" : "lakeHistoryCoverage";
  const sensitivityId = current ? "lakeCurrentSensitivity" : "lakeHistorySensitivity";
  const imageId = current ? "lakeCurrentImage" : "lakeHistoryImage";
  const captionId = current ? "lakeCurrentCaption" : "lakeHistoryCaption";
  const areaNode = byId(areaId);
  if (!result || result.error) {
    DATA.lakeMeasurements[current ? "current" : "history"] = null;
    if (!current) {
      byId("lakeHistoryResults").hidden = false;
      byId("lakeHistoryImageCard").hidden = true;
    }
    areaNode.textContent = lakeFailureLabel(result?.error || "analysis_error");
    byId(dateId).textContent = !current && result?.requestedDate ? result.requestedDate : "لا توجد صورة صالحة";
    byId(coverageId).textContent = "—";
    byId(sensitivityId).textContent = "—";
    byId(imageId).removeAttribute("src");
    if (current) {
      byId("lakeMeasurementImageCard").hidden = true;
      byId("lakeMeasurementImage").removeAttribute("src");
    }
    byId(captionId).textContent = lakeFailureLabel(result?.error || "analysis_error");
    setLakeQuality(current ? "lakeCurrent" : "lakeHistory", { error: result?.error || "analysis_error" });
    updateLakeComparison();
    return;
  }
  DATA.lakeMeasurements[current ? "current" : "history"] = result;
  if (!current) byId("lakeHistoryResults").hidden = false;
  areaNode.textContent = Number.isFinite(result.areaKm2) ? fmtArea.format(result.areaKm2) : "لا يوجد تقدير كافٍ";
  byId(dateId).textContent = result.sceneDate || "غير متاح";
  byId(coverageId).textContent = Number.isFinite(result.clearPct) ? `${fmt1.format(result.clearPct)}% صافي · ${fmt1.format(result.cloudPct)}% سحب/ظلال مصنّفة` : "—";
  const sensitivity = Number.isFinite(result.thresholdSensitivityPct) ? `${fmt1.format(result.thresholdSensitivityPct)}%` : "—";
  byId(sensitivityId).textContent = `${sensitivity} · ${measurementRangeText(result)}`;
  setLakeQuality(current ? "lakeCurrent" : "lakeHistory", result);
  const imageResult = current ? (result.latestImage || result) : result;
  const imagePreview = imageResult.preview || (current ? result.preview : null);
  if (imagePreview) byId(imageId).src = imagePreview;
  if (current) {
    const measurementCard = byId("lakeMeasurementImageCard");
    const measurementImage = byId("lakeMeasurementImage");
    if (result.latestImage && result.latestImage.sceneDate !== result.sceneDate && result.preview) {
      measurementCard.hidden = false;
      measurementImage.src = result.preview;
      byId("lakeMeasurementCaption").textContent = `${result.sceneDate} · صافي البحيرة ${fmt1.format(result.clearPct)}% · مصدر القياس ${fmtArea.format(result.areaKm2)} كم²`;
    } else {
      measurementCard.hidden = true;
      measurementImage.removeAttribute("src");
    }
  } else {
    const historyImageCard = byId("lakeHistoryImageCard");
    historyImageCard.hidden = !imagePreview;
    if (!imagePreview) byId("lakeHistoryImage").removeAttribute("src");
  }
  const offset = Number.isFinite(result.dateOffsetDays) && result.dateOffsetDays !== 0
    ? ` · أقرب مشهد: ${Math.abs(result.dateOffsetDays)} يوم ${result.dateOffsetDays > 0 ? "بعد" : "قبل"} التاريخ المطلوب` : "";
  if (current) {
    const imageDate = imageResult.sceneDate || result.sceneDate || "غير متاح";
    const imageCoverage = Number.isFinite(imageResult.clearPct) ? ` · صافي البحيرة ${fmt1.format(imageResult.clearPct)}%` : "";
    const imageCloud = Number.isFinite(imageResult.cloudPct) ? ` · سحب/ظلال ${fmt1.format(imageResult.cloudPct)}%` : "";
    const measurementNote = imageDate !== result.sceneDate ? ` · قياس المساحة من ${result.sceneDate}` : " · الصورة نفسها صالحة للقياس";
    byId(captionId).textContent = `${imageDate} · Sentinel‑2 · أحدث التقاط فعلي${imageCoverage}${imageCloud}${measurementNote}`;
  } else {
    byId(captionId).textContent = `${result.sceneDate || ""} · ${result.sensor || "Sentinel‑2"} · ألوان طبيعية B04/B03/B02 · 20 م${offset}`;
  }
  updateLakeComparison();
}
function signedArea(value) { return `${value > 0 ? "+" : value < 0 ? "−" : ""}${fmtArea.format(Math.abs(value))} كم²`; }
function updateLakeComparison() {
  const current = DATA.lakeMeasurements.current, history = DATA.lakeMeasurements.history;
  const absolute = byId("lakeChangeAbsolute"), percent = byId("lakeChangePercent"), detail = byId("lakeChangeDetail");
  if (!Number.isFinite(current?.areaKm2) || !Number.isFinite(history?.areaKm2) || history.areaKm2 === 0) {
    byId("lakeChangeCard").hidden = true;
    return;
  }
  byId("lakeChangeCard").hidden = false;
  const delta = current.areaKm2 - history.areaKm2;
  const deltaPct = delta / history.areaKm2 * 100;
  absolute.textContent = signedArea(delta);
  percent.textContent = formatPct(deltaPct);
  const currentRange = current.thresholdSensitivityRangeKm2, historyRange = history.thresholdSensitivityRangeKm2;
  let sensitivityNote = "";
  if (Array.isArray(currentRange) && Array.isArray(historyRange)) {
    const lo = currentRange[0] - historyRange[1], hi = currentRange[1] - historyRange[0];
    sensitivityNote = ` نطاق حساسية فرق المساحة عند تغيير العتبة: ${signedArea(lo)} إلى ${signedArea(hi)}؛ وليس مجال ثقة.`;
    if (lo <= 0 && hi >= 0) sensitivityNote += " اتجاه التغير غير محسوم ضمن حساسية العتبة.";
  }
  detail.textContent = `من ${history.sceneDate} إلى ${current.sceneDate}؛ النسبة محسوبة من تقدير الصورة التاريخية.${sensitivityNote}`;
}
async function requestLakeMeasurement(date, kind, refresh = false) {
  const status = byId("lakeMeasureStatus"), button = byId("lakeCompareButton");
  const refreshButton = byId("lakeRefreshButton");
  if (kind === "current" && refreshButton) refreshButton.disabled = true;
  if (kind === "history") {
    button.disabled = true;
    byId("lakeHistoryResults").hidden = false;
    byId("lakeHistoryImageCard").hidden = true;
    DATA.lakeMeasurements.history = null;
    byId("lakeHistoryArea").textContent = "جارٍ التحليل…";
    byId("lakeHistoryDateUsed").textContent = "—";
    byId("lakeHistoryCoverage").textContent = "—";
    byId("lakeHistorySensitivity").textContent = "—";
    byId("lakeHistoryImage").removeAttribute("src");
    byId("lakeHistoryCaption").textContent = "جارٍ تحليل الصورة الجديدة…";
    byId("lakeHistoryQuality").textContent = "جارٍ التحليل";
    updateLakeComparison();
  }
  status.textContent = kind === "current" ? "جارٍ تحديث صورة البحيرة وتحليلها…" : `جارٍ البحث عن صورة صالحة قرب ${date} وتحليلها…`;
  let failurePayload = null;
  try {
    const refreshParam = refresh && kind === "current" ? "&refresh=1" : "";
    const response = await fetch(`/api/lake-measure?date=${encodeURIComponent(date)}${refreshParam}`, { signal: AbortSignal.timeout(420000), cache: "no-store" });
    const result = await response.json();
    if (!response.ok || result.error) {
      failurePayload = result.error ? result : { error: "analysis_error" };
      throw new Error(`HTTP ${response.status}`);
    }
    renderLakeMeasurement(kind, result);
    status.textContent = kind === "current"
      ? Number.isFinite(result.areaKm2) ? "تم تحديث صورة البحيرة وقياسها." : "تم تحديث الصورة؛ لا يتوفر تقدير مساحة صالح."
      : Number.isFinite(result.areaKm2) ? `اكتمل تحليل الصورة المختارة (${result.sceneDate}).` : `الصورة ${result.sceneDate}: لا يتوفر تقدير مساحة صالح.`;
  } catch (error) {
    const failure = failurePayload || { error: "network_error" };
    if (kind === "current" && byId("lakeCurrentImage").getAttribute("src")) {
      status.textContent = `تعذر تحديث أحدث صورة؛ أبقينا الصورة المتاحة المعروضة. ${lakeFailureStatus(failure)}`;
    } else {
      renderLakeMeasurement(kind, { error: failure.error || "analysis_error", module: failure.module, requestedDate: date });
      status.textContent = lakeFailureStatus(failure);
    }
  } finally {
    if (kind === "history") button.disabled = false;
    if (kind === "current" && refreshButton) refreshButton.disabled = false;
  }
}
async function loadCachedLakePreview() {
  try {
    const cache = await getJson("data/lake_measurement_cache.json");
    const latest = cache.latest;
    const image = latest?.latestImage;
    if (!latest || !(image?.preview || (image?.sceneDate === latest.sceneDate && latest.preview))) return false;
    renderLakeMeasurement("current", latest);
    byId("lakeMeasureStatus").textContent = "جارٍ تحديث صورة البحيرة…";
    return true;
  } catch (_error) { return false; }
}
function setupLakeMeasurements() {
  const input = byId("lakeHistoryDate");
  const today = new Date().toISOString().slice(0, 10);
  input.max = today;
  input.addEventListener("change", () => {
    if (input.value) {
      requestLakeMeasurement(input.value, "history");
    } else {
      DATA.lakeMeasurements.history = null;
      byId("lakeHistoryResults").hidden = true;
      byId("lakeHistoryImageCard").hidden = true;
      byId("lakeHistoryImage").removeAttribute("src");
      updateLakeComparison();
    }
  });
  byId("lakeCompareButton").addEventListener("click", () => {
    if (!input.value) { byId("lakeMeasureStatus").textContent = "اختر تاريخاً تاريخياً أولاً."; return; }
    requestLakeMeasurement(input.value, "history");
  });
  byId("lakeRefreshButton").addEventListener("click", () => {
    requestLakeMeasurement("latest", "current", true);
  });
  loadCachedLakePreview().finally(() => requestLakeMeasurement("latest", "current"));
}

async function start() {
  setupMapLayerControls();
  setupLakeMeasurements();
  document.querySelectorAll("[data-crop]").forEach((button) => button.addEventListener("click", () => {
    state.crop = button.dataset.crop;
    document.querySelectorAll("[data-crop]").forEach((b) => { const active = b === button; b.classList.toggle("active", active); b.setAttribute("aria-pressed", String(active)); });
    renderCropOverview();
    renderHindcast();
  }));
  setupScenario();
  const localResults = await Promise.allSettled([
    getJson("data/hindcasts.json"), getJson("data/rainfall.json"), getJson("data/syria_admin1.json"), getJson("data/governorate_crops_2023.json"), getJson("data/lake_assad_map_outline.json"), getJson("data/rainfall_yield_response.json")
  ]);
  if (localResults[0].status === "fulfilled") { DATA.hindcasts = localResults[0].value; renderCropOverview(); renderHindcast(); }
  if (localResults[3].status === "fulfilled") DATA.governorateCrops = localResults[3].value;
  if (localResults[5].status === "fulfilled") DATA.rainYieldResponse = localResults[5].value;
  if (localResults[1].status === "fulfilled" && localResults[2].status === "fulfilled") {
    DATA.rainfall = localResults[1].value; DATA.map = localResults[2].value;
    if (localResults[4].status === "fulfilled") DATA.lakeOutline = localResults[4].value;
    setupRainControls(); buildMap(); updateDashboardStats(); updateGovernorateCropDetail();
  } else {
    byId("rainStatus").textContent = "غير متاح";
    byId("rainCoverage").textContent = "غير متاح";
  }
  const liveResults = await Promise.allSettled([getText("/api/faostat")]);
  if (liveResults[0].status === "fulfilled") {
    try { DATA.faostat = latestCropRows(liveResults[0].value); }
    catch (_e) { DATA.faostat = null; }
    showProduction();
  } else { showProduction(); if (byId("retrievedAt")) byId("retrievedAt").textContent = "غير متاح"; }
  const faoOK = liveResults[0].status === "fulfilled" && Object.keys(DATA.faostat || {}).length > 0;
  if (faoOK) setGlobalStatus("ok", "تم تحميل بيانات المحاصيل؛ تحليل البحيرة من صور Sentinel‑2");
  else setGlobalStatus("", "تعذر جلب بيانات FAOSTAT؛ تبقى بيانات اللوحة المحلية ظاهرة");
  if (DATA.faostat) scenarioDefault("wheat");
}

start().catch((_error) => { console.error("Dashboard initialization failed:", _error); setGlobalStatus("error", "تعذر تهيئة اللوحة؛ أعد تحميل الصفحة"); });
