/* Approved additions: seasonal timeline, historical analogs, and Euphrates Lake exploration. */
(() => {
  const byId = (id) => document.getElementById(id);
  const state = { data: null, lakeData: null, lakeError: null, forecastByCode: {}, lang: window.dashboardLanguage === "en" ? "en" : "ar", crop: "wheat" };
  const T = (ar, en) => state.lang === "en" ? en : ar;
  const number = (value, digits = 1) => value !== null && value !== undefined && Number.isFinite(Number(value))
    ? new Intl.NumberFormat(state.lang === "en" ? "en-US" : "ar-SY", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value))
    : T("غير متاح", "Not available");
  const whole = (value) => value !== null && value !== undefined && Number.isFinite(Number(value))
    ? new Intl.NumberFormat(state.lang === "en" ? "en-US" : "ar-SY", { maximumFractionDigits: 0 }).format(Number(value))
    : T("غير متاح", "Not available");
  const delta = (value, unit = "") => Number.isFinite(value)
    ? `${value > 0 ? "+" : value < 0 ? "−" : ""}${number(Math.abs(value), 1)}${unit}`
    : T("—", "—");
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const clear = (node) => { if (node) node.replaceChildren(); };
  const setText = (id, text) => { const node = byId(id); if (node) node.textContent = text; };
  const formatDate = (value, includeYear = false) => {
    if (!value) return T("غير متاح", "Not available");
    const date = new Date(`${value}T12:00:00+03:00`);
    if (!Number.isFinite(date.getTime())) return value;
    return new Intl.DateTimeFormat(state.lang === "en" ? "en-US" : "ar-SY", {
      day: "numeric", month: "short", ...(includeYear ? { year: "numeric" } : {}), timeZone: "Asia/Damascus"
    }).format(date);
  };
  const cropName = (crop) => crop === "barley" ? T("الشعير", "Barley") : T("القمح", "Wheat");
  const appendMetric = (parent, label, value, note = "") => {
    const card = element("div", "experimental-measure");
    card.append(element("span", "experimental-measure-label", label), element("strong", "experimental-measure-value", value));
    if (note) card.append(element("small", "experimental-measure-note", note));
    parent.append(card);
    return card;
  };
  const appendSimpleMetric = (parent, label, value, note = "") => {
    const card = element("article", "analog-current-card");
    card.append(element("span", "analog-current-label", label), element("strong", "analog-current-value", value));
    if (note) card.append(element("small", "analog-current-note", note));
    parent.append(card);
  };
  const monthDay = (date) => formatDate(date, false);
  const dateRange = (start, end) => `${monthDay(start)} – ${monthDay(end)}`;
  const comparisonLabel = (baseline) => baseline?.comparisonMode === "same_elapsed_dates"
    ? T("نفس الأيام المنقضية · 1991–2020", "Same elapsed dates · 1991–2020")
    : T("متوسط المرحلة الكاملة · 1991–2020", "Full-stage average · 1991–2020");

  function forecastSummaryForStage(stage) {
    const codes = state.data?.weatherCoverage?.selectedCodes || [];
    const expected = codes.length || Object.keys(state.forecastByCode || {}).length;
    const records = codes.length
      ? codes.map((code) => state.forecastByCode?.[code]).filter(Boolean)
      : Object.values(state.forecastByCode || {});
    if (!records.length) return null;
    const sample = records.find((record) => record?.daily?.time?.length);
    if (!sample) return null;
    const dates = sample.daily.time.filter((date) => date >= stage.currentStart && date <= stage.currentEnd);
    if (!dates.length) return null;
    const sites = [];
    for (const record of records) {
      const daily = record?.daily;
      if (!daily?.time?.length) continue;
      const selected = dates.map((date) => daily.time.indexOf(date));
      if (selected.some((index) => index < 0)) continue;
      const rain = selected.map((index) => daily.precipitation_sum?.[index]);
      const max = selected.map((index) => daily.temperature_2m_max?.[index]);
      const min = selected.map((index) => daily.temperature_2m_min?.[index]);
      if ([...rain, ...max, ...min].some((value) => !Number.isFinite(value))) continue;
      sites.push({ rain: rain.reduce((sum, value) => sum + value, 0), temp: max.reduce((sum, value, i) => sum + (value + min[i]) / 2, 0) / dates.length });
    }
    if (sites.length !== expected) return { dates, sites: sites.length, expected, rain: null, temp: null };
    return {
      dates, sites: sites.length, expected,
      rain: sites.reduce((sum, site) => sum + site.rain, 0) / sites.length,
      temp: sites.reduce((sum, site) => sum + site.temp, 0) / sites.length
    };
  }

  function stageStatus(stage) {
    const today = new Date().toISOString().slice(0, 10);
    if (today < stage.currentStart) return T("قادمة", "Upcoming");
    if (today > stage.currentEnd) return T("منقضية", "Past");
    return T("المرحلة الحالية", "Current stage");
  }

  function renderTimeline() {
    const target = byId("seasonTimeline");
    if (!target || !state.data) return;
    clear(target);
    state.data.stages.forEach((stage, index) => {
      const today = new Date().toISOString().slice(0, 10);
      const statusClass = today < stage.currentStart ? "future" : today > stage.currentEnd ? "past" : "current";
      const card = element("article", `experimental-stage-card stage-${statusClass}`);
      const head = element("div", "experimental-stage-head");
      head.append(element("span", "experimental-stage-number", String(index + 1)));
      const heading = element("div");
      const title = element("h4", "experimental-stage-name", state.lang === "en" ? stage.labelEn : stage.labelAr);
      const meta = element("div", "experimental-stage-meta");
      meta.append(element("span", "experimental-stage-status", stageStatus(stage)), element("span", "experimental-stage-dates", dateRange(stage.currentStart, stage.currentEnd)));
      heading.append(title, meta); head.append(heading); card.append(head);

      const actual = stage.actualWeather;
      const weatherBlock = element("div", "experimental-metric-block");
      const weatherLabel = element("div", "experimental-block-label");
      weatherLabel.append(element("span", "", T("سجل الطقس اليومي · NASA POWER", "Daily weather series · NASA POWER")));
      const stageActualEnd = state.data.currentWeatherActualCutoff < stage.currentEnd ? state.data.currentWeatherActualCutoff : stage.currentEnd;
      weatherLabel.append(element("small", "", actual ? `${T("حتى", "through")} ${formatDate(stageActualEnd, true)} · ${actual.completeSites}/${state.data.weatherExpectedSites} ${T("موقعاً كاملاً", "complete sites")}` : T("لا توجد بيانات مكتملة عبر مجموعة المواقع المختارة لهذه المرحلة", "No complete data across the selected site cohort for this stage")));
      weatherBlock.append(weatherLabel);
      if (actual) {
        const grid = element("div", "experimental-measure-grid");
        appendMetric(grid, T("مجموع المطر", "Rainfall total"), `${number(actual.precipMm)} ${T("مم", "mm")}`, `${T("مقابل", "vs.")} ${number(stage.weatherBaseline.precipMm)} ${T("مم", "mm")}${stage.weatherBaseline.nSeasons ? ` · ${stage.weatherBaseline.nSeasons} ${T("مواسم", "seasons")}` : ""}`);
        appendMetric(grid, T("متوسط الحرارة", "Mean temperature"), `${number(actual.meanTempC)}°C`, `${T("المتوسط المرجعي", "Reference mean")}: ${number(stage.weatherBaseline.meanTempC)}°C`);
        weatherBlock.append(grid);
        const rainDifference = Number.isFinite(actual.precipMm) && Number.isFinite(stage.weatherBaseline.precipMm) ? actual.precipMm - stage.weatherBaseline.precipMm : null;
        const tempDifference = Number.isFinite(actual.meanTempC) && Number.isFinite(stage.weatherBaseline.meanTempC) ? actual.meanTempC - stage.weatherBaseline.meanTempC : null;
        weatherBlock.append(element("small", "experimental-measure-note", `${T("الفرق عن المتوسط", "Difference from average")}: ${delta(rainDifference, ` ${T("مم", "mm")}`)} المطر · ${delta(tempDifference, "°C")} · ${comparisonLabel(stage.weatherBaseline)}`));
      } else {
        weatherBlock.append(element("div", "experimental-empty", T("لا يُنشأ تقدير حالي للمرحلة من دون بيانات مكتملة.", "No current-stage estimate is created without complete data.")));
        const grid = element("div", "experimental-measure-grid");
        appendMetric(grid, T("مطر تاريخي للمرحلة", "Historical stage rainfall"), `${number(stage.weatherBaseline.precipMm)} ${T("مم", "mm")}`, comparisonLabel(stage.weatherBaseline));
        appendMetric(grid, T("حرارة تاريخية للمرحلة", "Historical stage temperature"), `${number(stage.weatherBaseline.meanTempC)}°C`, `${whole(stage.weatherBaseline.nSeasons)} ${T("مواسم ذات بيانات", "seasons with data")}`);
        weatherBlock.append(grid);
      }
      card.append(weatherBlock);

      const forecast = forecastSummaryForStage(stage);
      if (forecast) {
        const forecastBlock = element("div", "experimental-forecast-block");
        const label = element("div", "experimental-block-label");
        label.append(element("span", "", T("توقع جوي · نافذة قصيرة فقط", "Weather forecast · short window only")));
        label.append(element("small", "", `${formatDate(forecast.dates[0])} – ${formatDate(forecast.dates.at(-1))} · ${forecast.sites}/${forecast.expected} ${T("موقعاً كاملاً", "complete sites")}`));
        forecastBlock.append(label);
        if (forecast.sites === forecast.expected) {
          const grid = element("div", "experimental-measure-grid");
          appendMetric(grid, `${T("مجموع المطر المتوقع", "Forecast rainfall total")} · ${forecast.dates.length} ${T("أيام", "days")}`, `${number(forecast.rain)} ${T("مم", "mm")}`, T("متوسط المواقع التمثيلية", "Mean across representative sites"));
          appendMetric(grid, T("متوسط الحرارة المتوقع", "Forecast mean temperature"), `${number(forecast.temp)}°C`, T("متوسط العظمى/الصغرى اليومية", "Mean of daily highs/lows"));
          forecastBlock.append(grid);
        } else {
          forecastBlock.append(element("div", "experimental-empty", T(`بيانات التوقع غير مكتملة عبر المواقع المختارة (${forecast.sites}/${forecast.expected})؛ لم تُحسب قيمة مجمعة.`, `Forecast data were incomplete across the selected sites (${forecast.sites}/${forecast.expected}); no aggregate was calculated.`)));
        }
        card.append(forecastBlock);
      } else if (statusClass === "current") {
        const forecastBlock = element("div", "experimental-forecast-block");
        forecastBlock.append(element("div", "experimental-block-label", T("توقع جوي · نافذة قصيرة فقط", "Weather forecast · short window only")));
        forecastBlock.append(element("div", "experimental-empty", T("لم تتوفر بيانات التوقع لهذه المرحلة حالياً. يمكن إعادة المحاولة من قسم الطقس.", "Forecast data for this stage are not currently available. Retry from the weather section.")));
        card.append(forecastBlock);
      }

      const asiBlock = element("div", "experimental-metric-block");
      const asiLabel = element("div", "experimental-block-label");
      asiLabel.append(element("span", "", T("ASI · ضغط نباتي عام", "ASI · general vegetation stress")));
      const currentAsi = stage.currentAsi;
      const latestAsi = state.data.analogCurrent.asiLatestSourceDate;
      asiLabel.append(element("small", "", latestAsi ? `${T("آخر سجل مصدر", "Latest source record")}: ${formatDate(latestAsi, true)}` : T("لا يوجد سجل مصدر حديث", "No recent source record")));
      asiBlock.append(asiLabel);
      const asiGrid = element("div", "experimental-measure-grid");
      if (currentAsi) {
        appendMetric(asiGrid, T("متوسط ASI الحالي", "Current ASI mean"), `${number(currentAsi.asiPct)}%`, `${whole(currentAsi.records)} ${T("سجلاً متاحاً", "records available")} · ${whole(currentAsi.uniqueSourceGeographies)} ${T("جغرافية مصدر", "source geographies")}`);
        appendMetric(asiGrid, T("مرجع المرحلة التاريخي", "Historical stage reference"), `${number(stage.asiBaseline.asiPct)}%`, `${whole(stage.asiBaseline.nSeasons)} ${T("مواسم ذات سجلات", "seasons with records")}`);
      } else {
        appendMetric(asiGrid, T("مرجع ASI التاريخي", "Historical ASI reference"), `${number(stage.asiBaseline?.asiPct)}%`, `${whole(stage.asiBaseline?.nSeasons)} ${T("مواسم ذات سجلات", "seasons with records")}`);
        const empty = element("div", "experimental-empty", T("لا توجد سجلات ASI حالية في نافذة هذه المرحلة حتى آخر تاريخ للمصدر.", "No current-season ASI records fall within this stage through the source cutoff."));
        asiGrid.append(empty);
      }
      asiBlock.append(asiGrid); card.append(asiBlock); target.append(card);
    });
  }

  function renderAnalogCropButtons() {
    const target = byId("analogCropSwitch");
    if (!target) return;
    clear(target);
    target.setAttribute("aria-label", T("اختيار محصول نتائج السنوات المشابهة", "Choose crop for analog outcomes"));
    for (const crop of ["wheat", "barley"]) {
      const button = element("button", "", cropName(crop));
      button.type = "button"; button.dataset.analogCrop = crop;
      button.setAttribute("aria-pressed", String(state.crop === crop));
      button.addEventListener("click", () => { state.crop = crop; renderAnalogCropButtons(); renderAnalogCards(); });
      target.append(button);
    }
  }

  function renderAnalogs() {
    const current = state.data.analogCurrent;
    const currentGrid = byId("analogCurrent");
    clear(currentGrid);
    appendSimpleMetric(currentGrid, T("مطر · 1 أكتوبر–10 نوفمبر", "Rainfall · Oct 1–Nov 10"), `${number(current.rainfallMm)} ${T("مم", "mm")}`, `${current.weatherSites}/${current.weatherExpectedSites} ${T("موقعاً تمثيلياً كاملاً · NASA POWER (LST)", "complete representative sites · NASA POWER (LST)")}`);
    appendSimpleMetric(currentGrid, T("متوسط الحرارة · الفترة نفسها", "Mean temperature · same window"), `${number(current.meanTempC)}°C`, T("متوسط مراكز المحافظات، غير موزون مساحياً", "Mean of governorate centers; not area-weighted"));
    appendSimpleMetric(currentGrid, T("ASI · آخر المؤشرات المتاحة", "ASI · latest available indicators"), `${number(current.asiPct)}%`, `${whole(current.asiRecords)}/${whole(current.asiExpectedRecords)} ${T("سجلاً من حد نظري (14 × 4) ·", "records out of theoretical 14 × 4 ·")} ${whole(current.asiGeographies)} ${T("جغرافية مصدر", "source geographies")} · ${current.asiLatestSourceDate ? formatDate(current.asiLatestSourceDate, true) : T("التاريخ غير متاح", "date unavailable")}`);
    setText("analogEligibility", T(
      `${state.data.analogEligibleYears} سنة مكتملة الميزات والنتائج ضمن قاعدة المقارنة؛ السنوات الناقصة لا تُملأ. التشابه مُرتب بمسافة معيارية للميزات الثلاث، وليس احتمالاً.`,
      `${state.data.analogEligibleYears} complete feature-and-outcome years in the comparison pool; missing years are not filled. Similarity is ranked by standardized distance across the three indicators, not a probability.`
    ));
    renderAnalogCropButtons();
    renderAnalogCards();
  }

  function renderAnalogCards() {
    const target = byId("analogCards");
    if (!target || !state.data) return;
    clear(target);
    const key = `${state.crop}ProductionTonnes`;
    const rows = state.data.analogs.filter((row) => Number.isFinite(row[key])).slice(0, 5);
    rows.forEach((row, index) => {
      const card = element("article", "analog-card");
      const head = element("div", "analog-card-head");
      head.append(element("strong", "", `#${index + 1} · ${row.year}/${String(row.outcomeYear).slice(-2)}`), element("span", "", `${T("مسافة معيارية", "Standardized distance")} ${number(row.distance, 2)}`));
      const metrics = element("div", "analog-card-metrics");
      for (const [label, value] of [
        [T("المطر", "Rainfall"), `${number(row.rainfallMm)} ${T("مم", "mm")}`],
        [T("متوسط الحرارة", "Mean temperature"), `${number(row.meanTempC)}°C`],
        ["ASI", `${number(row.asiPct)}%`]
      ]) {
        const line = element("div", "analog-card-metric"); line.append(element("span", "", label), element("b", "", value)); metrics.append(line);
      }
      metrics.append(element("small", "experimental-measure-note", `${T("تغطية ASI", "ASI coverage")}: ${whole(row.asiRecords)} ${T("سجلاً", "records")} · ${whole(row.asiGeographies)} ${T("جغرافية مصدر", "source geographies")}`));
      const outcome = element("div", "analog-outcome");
      outcome.append(element("small", "", `${T("إنتاج", "Production")} ${cropName(state.crop)} · ${T("سنة الحصاد في المصدر", "source harvest year")}: ${row.outcomeYear}`));
      outcome.append(element("strong", "", `${whole(row[key])} ${T("طن", "tonnes")}`));
      card.append(head, metrics, outcome); target.append(card);
    });
    if (!rows.length) target.append(element("p", "experimental-empty", T("لا توجد سنوات مكتملة قابلة للمقارنة لهذا الاختيار.", "No complete analog years are available for this selection.")));
  }

  function renderLakeAnalysis() {
    const metricsTarget = byId("foodWaterMetrics");
    const chartTarget = byId("foodWaterChart");
    if (!metricsTarget || !chartTarget) return;
    clear(metricsTarget); clear(chartTarget);
    if (!state.lakeData) {
      setText("foodWaterStatus", state.lakeError
        ? T("تعذر تحميل سلسلة البحيرة؛ لم تُستبدل بقيم تقديرية.", "Could not load the lake series; no values were substituted.")
        : T("جارٍ تحميل سلسلة ناسا الشهرية…", "Loading NASA's monthly series…"));
      chartTarget.append(element("div", "food-water-empty", T("لا تظهر نتيجة قبل تحميل بيانات البحيرة ومطابقتها مع المواسم المكتملة.", "No result is shown until lake data load and match complete seasons.")));
      return;
    }
    const data = state.lakeData;
    const rows = data.comparisonRows || [];
    const level = data.association?.rain14GovMeanVsSeasonMeanArea || {};
    const change = data.association?.rain14GovMeanVsChangeInSeasonMeanArea || {};
    const startYear = rows[0]?.seasonYearLabel;
    const endYear = rows.at(-1)?.seasonYearLabel;
    setText("foodWaterBadge", T("استكشافي · غير حاسم", "Exploratory · not conclusive"));
    setText("foodWaterStatus", T(
      `الارتباط الوصفي بين انحراف المطر ومتوسط مساحة الموسم: r=${number(level.pearsonR, 2)} (عدد المواسم ${whole(level.n)}) — لا يثبت علاقة أو سبباً.`,
      `Descriptive correlation between rainfall anomaly and mean seasonal area: r=${number(level.pearsonR, 2)} (${whole(level.n)} seasons) — this does not establish a relationship or cause.`
    ));
    const card = (label, value, note) => {
      const node = element("article", "food-water-metric");
      node.append(element("span", "", label), element("strong", "", value), element("small", "", note));
      metricsTarget.append(node);
    };
    card(T("المواسم المطابقة", "Matched seasons"), `${whole(rows.length)} · ${startYear}–${endYear}`, T("موسم كامل وفق مواءمة سنة الحصاد الافتراضية", "Complete seasons using the provisional harvest-year alignment"));
    card(T("سلسلة مساحة البحيرة", "Lake-area series"), `${whole(data.coverage.monthlyRows)} ${T("شهراً", "months")}`, `${data.coverage.startDate.slice(0, 7)}–${data.coverage.endDate.slice(0, 7)} · ${T("كم²", "km²")}`);
    card(T("المطر مقابل متوسط المساحة", "Rain vs. mean area"), `r = ${number(level.pearsonR, 2)}`, `${T("متوسط غير موزون لـ14 محافظة · n=", "Unweighted mean of 14 governorates · n=")}${whole(level.n)}`);
    card(T("المطر مقابل تغير المساحة", "Rain vs. area change"), `r = ${number(change.pearsonR, 2)}`, `${T("تغير متوسط الموسم عن الموسم السابق · n=", "Change in seasonal mean vs. prior season · n=")}${whole(change.n)}`);

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 760 340");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", T("مخطط مبعثر لانحراف مطر المحافظات السورية مقابل متوسط مساحة بحيرة الفرات في الموسم نفسه", "Scatter plot of Syrian-governorate rainfall anomaly versus Euphrates Lake mean area in the same season"));
    const add = (tag, attrs, text = null) => {
      const node = document.createElementNS(svgNS, tag);
      Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
      if (text !== null) node.textContent = text;
      svg.append(node);
      return node;
    };
    const xVals = rows.map((row) => row.rainAnomalyPctMean14Governates);
    const yVals = rows.map((row) => row.lakeSeasonMeanAreaKm2);
    const xLo = Math.floor((Math.min(...xVals) - 5) / 10) * 10;
    const xHi = Math.ceil((Math.max(...xVals) + 5) / 10) * 10;
    const yLo = Math.floor((Math.min(...yVals) - 3) / 10) * 10;
    const yHi = Math.ceil((Math.max(...yVals) + 3) / 10) * 10;
    const left = 74, right = 20, top = 18, bottom = 62, width = 760, height = 340;
    const plotW = width - left - right, plotH = height - top - bottom;
    const x = (value) => left + ((value - xLo) / (xHi - xLo || 1)) * plotW;
    const y = (value) => top + (1 - ((value - yLo) / (yHi - yLo || 1))) * plotH;
    const xStep = xHi - xLo > 80 ? 20 : 10;
    const yStep = yHi - yLo > 80 ? 20 : 10;
    for (let tick = Math.ceil(xLo / xStep) * xStep; tick <= xHi; tick += xStep) {
      const px = x(tick);
      add("line", { x1: px, y1: top, x2: px, y2: height - bottom, class: "fw-grid" });
      add("text", { x: px, y: height - bottom + 17, "text-anchor": "middle", class: "fw-label" }, `${tick}%`);
    }
    for (let tick = Math.ceil(yLo / yStep) * yStep; tick <= yHi; tick += yStep) {
      const py = y(tick);
      add("line", { x1: left, y1: py, x2: width - right, y2: py, class: "fw-grid" });
      add("text", { x: left - 9, y: py + 4, "text-anchor": "end", class: "fw-label" }, String(tick));
    }
    add("line", { x1: left, y1: top, x2: left, y2: height - bottom, class: "fw-axis" });
    add("line", { x1: left, y1: height - bottom, x2: width - right, y2: height - bottom, class: "fw-axis" });
    add("text", { x: left + plotW / 2, y: height - 12, "text-anchor": "middle", class: "fw-axis-title" }, T("انحراف المطر · متوسط غير موزون للمحافظات (%)", "Rainfall anomaly · unweighted governorate mean (%)"));
    add("text", { x: 16, y: top + plotH / 2, transform: `rotate(-90 16 ${top + plotH / 2})`, "text-anchor": "middle", class: "fw-axis-title" }, T("متوسط مساحة بحيرة الفرات · كم²", "Mean Euphrates Lake area · km²"));
    rows.forEach((row) => {
      const point = add("circle", { cx: x(row.rainAnomalyPctMean14Governates), cy: y(row.lakeSeasonMeanAreaKm2), r: 5, class: "fw-point" });
      const title = document.createElementNS(svgNS, "title");
      title.textContent = `${row.seasonYearLabel} · ${T("مطر", "Rain")}: ${number(row.rainAnomalyPctMean14Governates, 1)}% · ${T("مساحة", "Area")}: ${number(row.lakeSeasonMeanAreaKm2, 1)} km²`;
      point.append(title);
    });
    chartTarget.append(svg);
  }
  function render() {
    setText("experimentalNavLink", T("تحليل الموسم", "Season analysis"));
    setText("experimentalEyebrow", T("متابعة الموسم · مؤشرات وتحليل", "Season monitoring · indicators and analysis"));
    setText("experimentalTitle", T("تحليل الموسم الزراعي", "Seasonal crop analysis"));
    setText("experimentalIntro", T("خط زمني من أربع مراحل للمؤشرات، ومقارنة مع خمس سنوات سورية متشابهة، وفحص أولي لعلاقة المطر بمساحة بحيرة الفرات. هذه مقارنات استكشافية وليست تنبؤاً مستقلاً بالإنتاج.", "A four-stage indicator timeline, comparison with five similar Syrian seasons, and an initial check of rainfall and Euphrates Lake area. These are exploratory comparisons, not independent production forecasts."));
    setText("seasonalKicker", T("القمح السوري · 2026/27", "Syrian wheat · 2026/27"));
    setText("seasonalTitle", T("خط زمني للموسم والمؤشرات", "Seasonal indicator timeline"));
    setText("seasonalIntro", T("تجميع يومي لإعادة التحليل والمقارنة التاريخية، مع تمييز نافذة التوقع الجوي القصيرة عن القيم الماضية.", "Daily reanalysis summaries and historical comparisons, with the short weather-forecast window clearly separated from past values."));
    setText("analogsKicker", T("استكشاف تاريخي · 1 أكتوبر–10 نوفمبر", "Historical exploration · Oct 1–Nov 10"));
    setText("analogsTitle", T("مواسم سورية شبيهة في المؤشرات", "Syrian seasons with similar indicators"));
    setText("analogsIntro", T("مقارنة المطر وASI والحرارة في نافذة مبكرة مع مواسم سورية مكتملة، ثم عرض إنتاج كل سنة كما ورد في بيانات المصدر.", "Compare rainfall, ASI, and temperature over an early-season window with complete Syrian seasons, then show each year’s production as recorded in the source data."));
    setText("analogListTitle", T("أقرب خمس سنوات مكتملة", "Five closest complete years"));
    setText("foodWaterKicker", T("نتائج تستحق الاستقصاء بمزيد من البيانات", "Findings worth investigating with more data"));
    setText("foodWaterTitle", T("مطر المحافظات ومساحة بحيرة الفرات", "Governorate rainfall and Euphrates Lake area"));
    setText("foodWaterIntro", T("تُظهر البيانات المتاحة ارتباطاً وصفياً بين انحراف المطر ومتوسط مساحة البحيرة. العينة صغيرة ومطر المحافظات ليس مطر حوض الفرات؛ لذلك تُعرض النتيجة كسؤال للاستقصاء، لا كدليل سببي أو كمقياس لحجم المياه.", "The available data show a descriptive association between rainfall anomaly and mean lake area. The sample is small, and governorate rainfall is not Euphrates-basin rainfall; treat this as a question for further investigation, not evidence of causation or water storage volume."));
    setText("foodWaterBadge", T("تحميل البيانات…", "Loading data…"));
    renderLakeAnalysis();
    if (!state.data) {
      setText("experimentalStatus", T("جارٍ تحميل بيانات مؤشرات الموسم…", "Loading seasonal indicator data…"));
      return;
    }
    setText("experimentalStatus", T(`آخر سجل يومي مكتمل: ${formatDate(state.data.currentWeatherActualCutoff, true)} · السجل التاريخي من NASA POWER؛ التوقع القصير من Open‑Meteo، منفصل عنه.`, `Latest complete daily record: ${formatDate(state.data.currentWeatherActualCutoff, true)} · historical data from NASA POWER; the short-range forecast is from Open-Meteo, separately.`));
    renderTimeline(); renderAnalogs();
  }

  function addReportSection(sheet, title) {
    const section = element("section", "print-summary-section");
    section.append(element("h2", "", title));
    sheet.append(section);
    return section;
  }
  function addReportParagraph(parent, text, className = "") {
    const paragraph = element("p", className, text);
    parent.append(paragraph);
    return paragraph;
  }
  function addReportTable(parent, headers, rows) {
    const table = element("table", "print-summary-table");
    const thead = element("thead"), head = element("tr");
    headers.forEach((label) => head.append(element("th", "", label)));
    thead.append(head); table.append(thead);
    const tbody = element("tbody");
    rows.forEach((values) => {
      const row = element("tr");
      values.forEach((value) => row.append(element("td", "", value)));
      tbody.append(row);
    });
    table.append(tbody); parent.append(table);
    return table;
  }
  function renderPrintSummary() {
    const sheet = byId("printSummarySheet");
    if (!sheet) return;
    clear(sheet);
    sheet.lang = state.lang === "en" ? "en" : "ar";
    sheet.dir = state.lang === "en" ? "ltr" : "rtl";
    const header = element("header", "print-summary-header");
    header.append(element("p", "print-summary-kicker", T("مرصد الحبوب والمناخ · سورية", "Grain & Climate Observatory · Syria")));
    header.append(element("h1", "", T("موجز الموسم الزراعي", "Agricultural season brief")));
    const generated = new Intl.DateTimeFormat(state.lang === "en" ? "en-US" : "ar-SY", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Damascus" }).format(new Date());
    header.append(element("p", "print-summary-generated", `${T("أُعدّ في", "Generated")}: ${generated}`));
    sheet.append(header);

    const dashboard = window.dashboardData || {};
    const season = state.data?.currentSeasonLabel || T("غير متاح", "Not available");
    const latestActual = state.data?.currentWeatherActualCutoff;
    const overview = addReportSection(sheet, T("لقطة سريعة", "At a glance"));
    addReportParagraph(overview, `${T("الموسم", "Season")}: ${season} · ${T("آخر سجل طقس يومي مكتمل", "Latest complete daily weather record")}: ${formatDate(latestActual, true)}`);
    addReportParagraph(overview, T("توقعات الطقس مستقلة عن تقدير إنتاج القمح أو الشعير؛ الأرقام أدناه نتائج تاريخية وليست توقعات تشغيلية للموسم الحالي.", "Weather forecasts are separate from wheat or barley production estimates; the results below are historical evaluations, not operational forecasts for the current season."), "print-summary-caveat");

    const hindcasts = dashboard.hindcasts || {};
    const productionRows = ["wheat", "barley"].filter((crop) => hindcasts[crop]).map((crop) => {
      const result = hindcasts[crop];
      return [cropName(crop), result.window || "—", `${whole(result.within20)}/${whole(result.n)} · ${number(result.ratePct)}%`, `${number(result.wapePct, 2)}%`];
    });
    if (productionRows.length) {
      const section = addReportSection(sheet, T("تقييم الإنتاج الرقمي · تاريخي", "Numeric production evaluation · historical"));
      addReportTable(section, [T("المحصول", "Crop"), T("الفترة", "Window"), T("ضمن ±20%", "Within ±20%"), "WAPE"], productionRows);
      addReportParagraph(section, T("WAPE مقياس خطأ منفصل؛ ونتيجة ±20% لا تمثل تحققاً تشغيلياً مستقلاً.", "WAPE is a separate error metric; the ±20% result is not independent operational validation."), "print-summary-caveat");
    }

    const classification = dashboard.barleyClassification;
    if (classification?.evaluation?.classificationMetrics) {
      const metrics = classification.evaluation.classificationMetrics;
      const matrix = metrics.confusionMatrix || {};
      const actualLow = Number(matrix.truePositiveLow || 0) + Number(matrix.falseNegativeLow || 0);
      const numeric = classification.evaluation.numericForecastMetrics || {};
      const threshold = Number(classification.classificationRule?.thresholdRatio) * 100;
      const section = addReportSection(sheet, T("تصنيف انخفاض إنتاج الشعير · منفصل عن الإنتاج الرقمي", "Barley low-production classification · separate from numeric production"));
      addReportParagraph(section, `${T("القاعدة", "Rule")}: ${T("إنتاج فعلي أقل من", "Actual production below")} ${number(threshold)}% ${T("من وسيط الأعوام العشرة السابقة", "of the preceding 10-year median")}. ${T("الفترة", "Period")}: ${classification.evaluation.startYear}–${classification.evaluation.endYear}.`);
      addReportTable(section, [T("مقياس التصنيف", "Classification metric"), T("النتيجة", "Result")], [
        [T("صحة التصنيف", "Classification accuracy"), `${whole(metrics.correctCount)}/${whole(classification.evaluation.nYears)} · ${number(metrics.accuracyPct)}%`],
        [T("التقاط سنوات الانخفاض", "Low years detected"), `${whole(matrix.truePositiveLow)}/${whole(actualLow)} · ${number(metrics.lowRecallPct)}%`],
        [T("أداء الإنتاج الرقمي (منفصل)", "Numeric production performance (separate)"), `${whole(numeric.within20Count)}/${whole(numeric.within20Total)} ${T("ضمن ±20%", "within ±20%")} · WAPE ${number(numeric.wapePct, 2)}%`]
      ]);
      addReportParagraph(section, classification.caveats?.[state.lang] || T("اختبار تاريخي متدرج فقط، وليس توقعاً حالياً أو مستقبلياً.", "Historical walk-forward test only, not a current or future forecast."), "print-summary-caveat");
      const sourceYears = (classification.rows || []).filter((row) => row.actualClass === "low").map((row) => String(row.year));
      addReportParagraph(section, `${T("سنوات الإنتاج المنخفض الفعلية في الاختبار", "Actual low-production years in the test")}: ${sourceYears.join(", ") || T("غير متاحة", "Unavailable")}.`, "print-summary-small");
    } else {
      const section = addReportSection(sheet, T("تصنيف انخفاض إنتاج الشعير", "Barley low-production classification"));
      addReportParagraph(section, T("بيانات التصنيف غير متاحة في هذا التحميل؛ لم تُقدّر النتائج.", "Classification data are unavailable in this page load; no results were estimated."));
    }

    const monthlyClassification = dashboard.barleyMonthlyClassification;
    if (monthlyClassification?.months?.length) {
      const section = addReportSection(sheet, T("اختبارات تصنيف الشعير حسب شهر الرصد · إجمالية وتاريخية فقط", "Monthly barley classification · aggregate and historical only"));
      const rows = monthlyClassification.months.map((month) => {
        const metrics = month.metrics;
        return [
          state.lang === "en" ? month.label.en : month.label.ar,
          `${whole(metrics.correctCount)}/${whole(metrics.nYears)} · ${number(metrics.accuracyPct)}%`,
          `${whole(metrics.truePositiveLow)}/${whole(metrics.actualLowCount)}`,
          whole(metrics.falseAlarms)
        ];
      });
      addReportTable(section, [T("الشهر", "Month"), T("التصنيفات الصحيحة", "Correct classifications"), T("سنوات الانخفاض المرصودة", "Low years detected"), T("إنذارات كاذبة", "False alarms")], rows);
      addReportParagraph(section, monthlyClassification.caveats?.[state.lang] || T("اختبارات رجعية تاريخية إجمالية فقط؛ لا تُعرض نتائج سنة بسنة ولا يُحسب إنذار للموسم الحالي.", "Historical aggregate backtests only; no year-by-year labels or current-season alert are shown."), "print-summary-caveat");
    }

    if (state.data?.stages?.length) {
      const section = addReportSection(sheet, T("الموسم على أربع مراحل", "The season in four stages"));
      const rows = state.data.stages.map((stage) => {
        const weather = stage.actualWeather;
        return [state.lang === "en" ? stage.labelEn : stage.labelAr, dateRange(stage.currentStart, stage.currentEnd), weather ? `${number(weather.precipMm)} ${T("مم مطر", "mm rain")} · ${number(weather.meanTempC)}°C` : T("لا توجد قيمة مكتملة", "No complete value"), weather ? `${whole(weather.completeSites)}/${whole(state.data.weatherExpectedSites)} ${T("مواقع", "sites")}` : "—"];
      });
      addReportTable(section, [T("المرحلة", "Stage"), T("الفترة", "Dates"), T("السجل الفعلي المتاح", "Available actual record"), T("التغطية", "Coverage")], rows);
      addReportParagraph(section, state.lang === "en" ? "The stages are illustrative, not a locally validated crop calendar. Historical weather is gridded NASA POWER data, not station observations." : "المراحل تقريبية وليست تقويماً محلياً متحققاً للمحصول. سجل الطقس التاريخي شبكي من NASA POWER وليس قياسات محطات.", "print-summary-caveat");
    }

    if (state.data?.analogs?.length) {
      const section = addReportSection(sheet, T("خمس سنوات سورية شبيهة", "Five similar Syrian years"));
      for (const crop of ["wheat", "barley"]) {
        const key = `${crop}ProductionTonnes`;
        const rows = state.data.analogs.filter((row) => Number.isFinite(row[key])).slice(0, 5).map((row) => [String(row.year), String(row.outcomeYear), `${number(row.distance, 2)}`, `${whole(row[key])} ${T("طن", "tonnes")}`]);
        if (rows.length) {
          section.append(element("h3", "print-summary-subhead", cropName(crop)));
          addReportTable(section, [T("سنة المؤشرات", "Indicator year"), T("سنة الحصاد في المصدر", "Source harvest year"), T("مسافة التشابه", "Similarity distance"), T("الإنتاج المرصود", "Observed production")], rows);
        }
      }
      addReportParagraph(section, T("التشابه ترتيب وصفي وليس توقعاً أو احتمالاً للإنتاج؛ مواءمة سنة الحصاد افتراضية.", "Similarity is descriptive ranking, not a production forecast or probability; harvest-year alignment is assumed."), "print-summary-caveat");
    }

    if (state.lakeData?.association) {
      const association = state.lakeData.association;
      const relation = association.rain14GovMeanVsSeasonMeanArea || {};
      const section = addReportSection(sheet, T("مطر المحافظات ومساحة بحيرة الفرات", "Governorate rainfall and Euphrates Lake area"));
      addReportParagraph(section, `${T("ارتباط وصفي", "Descriptive correlation")}: r = ${number(relation.pearsonR, 2)} · n = ${whole(relation.n)} ${T("موسماً", "seasons")}.`);
      addReportParagraph(section, T("نتائج تستحق الاستقصاء بمزيد من البيانات. العينة محدودة؛ الارتباط لا يثبت السببية ولا يقيس حجم المياه المخزنة.", "Findings worth investigating with more data. The sample is limited; correlation does not establish causation or measure stored water volume."), "print-summary-caveat");
      const chart = byId("foodWaterChart")?.querySelector("svg");
      if (chart) {
        const holder = element("div", "print-summary-chart");
        holder.append(chart.cloneNode(true)); section.append(holder);
      }
    }

    const sources = addReportSection(sheet, T("مصادر مختارة", "Selected sources"));
    const links = [
      ["https://power.larc.nasa.gov/docs/services/api/temporal/daily/", "NASA POWER"],
      ["https://open-meteo.com/en/docs", "Open‑Meteo"],
      ["https://www.fao.org/giews/earthobservation/asis/index_1.jsp?lang=en", "FAO GIEWS / ASIS"],
      ["https://www.fao.org/faostat/en/#data/QCL", "FAOSTAT · crop production"],
      ["https://www.chc.ucsb.edu/data/chirps", "CHIRPS"],
      ["https://earthdata.nasa.gov/data/catalog/lpcloud-vnp28c3-002", "NASA VIIRS / VNP28C3"]
    ];
    const sourceList = element("ul", "print-summary-sources");
    links.forEach(([url, label]) => {
      const li = element("li"); const link = element("a", "", label); link.href = url; link.target = "_blank"; link.rel = "noreferrer"; li.append(link); sourceList.append(li);
    });
    sources.append(sourceList);
    addReportParagraph(sheet, T("موجز مبني على البيانات المحمّلة في لوحة التحكم؛ راجع مصادر البيانات والقيود المعروضة في اللوحة قبل استخدام النتائج.", "This brief uses data loaded in the dashboard; review the dashboard’s sources and limitations before using the results."), "print-summary-footer-note");
  }

  byId("printSummaryButton")?.addEventListener("click", () => {
    renderPrintSummary();
    const sheet = byId("printSummarySheet");
    sheet.hidden = false;
    const originalTitle = document.title;
    document.title = state.lang === "en" ? "Syria-Grain-Season-Brief" : "موجز-مرصد-الحبوب-والمناخ";
    window.addEventListener("afterprint", () => { sheet.hidden = true; document.title = originalTitle; }, { once: true });
    window.setTimeout(() => window.print(), 150);
  });

  window.addEventListener("dashboardlanguagechange", (event) => {
    state.lang = event.detail?.language === "en" ? "en" : "ar";
    render();
  });
  window.addEventListener("dashboardweatherupdated", (event) => {
    state.forecastByCode = event.detail?.forecastByCode || {};
    renderTimeline();

  });
  fetch("data/lake_assad_viirs_monthly.json?v=20261205-approved1", { cache: "no-store" })
    .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
    .then((data) => { state.lakeData = data; state.lakeError = null; renderLakeAnalysis(); })
    .catch((error) => { state.lakeError = error.message; renderLakeAnalysis(); });

  fetch("data/seasonal_context_data.json?v=20261205-approved1", { cache: "no-store" })
    .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
    .then((data) => { state.data = data; render(); })
    .catch((error) => {
      console.error("Seasonal indicator data unavailable:", error.message);
      render();
      setText("experimentalStatus", T("تعذر تحميل بيانات مؤشرات الموسم؛ لم تُستبدل بقيم تقديرية.", "Could not load seasonal indicators; no values were substituted."));
    });
  render();
})();
