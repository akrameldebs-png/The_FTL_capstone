/* Local bilingual runtime. Arabic remains the source language; translations are bundled locally. */
(() => {
  const toggle = document.getElementById("languageToggle");
  if (!toggle) return;

  const STORE_KEY = "syria-drought-grain-language";
  const ARABIC = /[\u0600-\u06FF]/;
  const ARABIC_WORD = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3\u06FA-\u06FC]/;
  const ARABIC_WORD_GLOBAL = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3\u06FA-\u06FC]+/g;
  const originalText = new WeakMap();
  const originalAttrs = new WeakMap();
  let language = "ar";
  let applying = false;
  let dictionary = { static: {}, phrases: {}, words: {} };

  const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const isToggle = (element) => element?.id === "languageToggle" || element?.closest?.("#languageToggle");

  function transliterateArabic(word) {
    const letters = {
      ا: "a", أ: "a", إ: "i", آ: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh",
      د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z",
      ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", ة: "a",
      و: "w", ؤ: "u", ي: "y", ى: "a", ئ: "i", ء: ""
    };
    return [...word].map((letter) => letters[letter] ?? "").join("") || "term";
  }

  function sanitizeArabic(value) {
    const digits = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };
    const punctuation = { "،": ",", "؛": ";", "؟": "?", "ـ": "" };
    return value.replace(/[\u0600-\u06FF]/g, (character) => {
      if (digits[character] != null) return digits[character];
      if (punctuation[character] != null) return punctuation[character];
      return transliterateArabic(character);
    });
  }

  function toEnglish(value) {
    const source = normalize(value);
    if (!source) return source;
    if (Object.hasOwn(dictionary.static, source)) return dictionary.static[source];
    if (Object.hasOwn(dictionary.phrases, source)) return dictionary.phrases[source];

    let translated = source;
    const mapTitle = source.match(/^(.*?) حسب المحافظة في سورية$/);
    if (mapTitle) return `${toEnglish(mapTitle[1])} by governorate in Syria`;
    const overviewTitle = source.match(/^الإنتاج المرصود والتوقع الرجعي،\s*(Wheat|Barley)،\s*(\d{4}[–-]\d{4})$/i);
    if (overviewTitle) return `Observed vs. backcast production — ${overviewTitle[1]}, ${overviewTitle[2]}`;
    if (source === "الإنتاج السنوي بملايين الأطنان، وفق بيانات الاختبار الرجعي المرفقة.") {
      return "Annual production in million tonnes, based on the supplied backtest data.";
    }
    const hindcastTitle = source.match(/^الإنتاج الفعلي والتوقع الرجعي،\s*(\d{4}[–-]\d{4})$/);
    if (hindcastTitle) return `Observed vs. backcast production, ${hindcastTitle[1]}`;
    if (source === "البيانات مأخوذة من نتائج الاختبار الرجعي المرفقة.") {
      return "Data are from the supplied backtest results.";
    }
    const barleyNote = source.match(/^الشعير · ASI \+ Ridge،\s*([^:]+):\s*(\d+)\/(\d+) سنة ضمن ±20% · WAPE ([\d.]+)%. ASI متوسط بسيط عبر 14 محافظة، وليس خاصاً بالشعير أو موزوناً بمساحته؛ والنتيجة ليست اختباراً مستقلاً غير ممسوس\.$/);
    if (barleyNote) {
      return `Barley · ASI + Ridge, ${barleyNote[1]}: ${barleyNote[2]}/${barleyNote[3]} years within ±20% · WAPE ${barleyNote[4]}%. ASI is a simple average across 14 governorates, not barley-specific or area-weighted; these are not independent holdout-test results.`;
    }
    const classificationNote = source.match(/^تصنيف الإنتاج المنخفض للشعير · (\d{4})–(\d{4}): (\d+)\/(\d+) سنة صحيحة \(([\d.]+)%\)\. استدعاء فئة الإنتاج المنخفض ([\d.]+)%\. حد الانخفاض: أقل من ([\d.]+)% من وسيط الأعوام العشرة السابقة\. اختبار رجعي تاريخي فقط، وليس توقعاً حالياً أو مستقبلياً؛ فترة التقييم ليست تحققاً مستقبلياً مستقلاً غير ممسوس؛ ودقة الإنتاج الرقمي منفصلة \((\d+)\/(\d+) ضمن ±20%، WAPE ([\d.]+)%\)\.$/);
    if (classificationNote) {
      return `Historical barley low-production classification · ${classificationNote[1]}–${classificationNote[2]}: ${classificationNote[3]}/${classificationNote[4]} years correctly classified (${classificationNote[5]}%). Recall for low-production years: ${classificationNote[6]}%. Low is defined as below ${classificationNote[7]}% of the preceding 10-year production median. Historical backtest only, not a current or future forecast; the evaluation period is not an untouched prospective validation set; numeric production performance is separate (${classificationNote[8]}/${classificationNote[9]} within ±20%; WAPE ${classificationNote[10]}%).`;
    }
    const wheatNote = source.match(/^القمح · (.+)،\s*([^:]+):\s*(\d+)\/(\d+) سنة ضمن ±20% · WAPE ([\d.]+)%. نافذة تطوير تاريخية وليست تحققاً تشغيلياً مستقلاً\.$/);
    if (wheatNote) {
      return `Wheat · ${toEnglish(wheatNote[1])}, ${wheatNote[2]}: ${wheatNote[3]}/${wheatNote[4]} years within ±20% · WAPE ${wheatNote[5]}%. Historical development-window results, not independent operational validation.`;
    }
    const publishedCrop = source.match(/^إنتاج\s+(?:القمح|الشعير|Wheat|Barley)\s+المنشور$/i);
    if (publishedCrop) return `Published ${/الشعير|Barley/i.test(source) ? "barley" : "wheat"} production`;
    const sourceYear = source.match(/^قيم ابتدائية منشورة لعام (\d{4}) من FAOSTAT عبر HDX؛ النتيجة شرطية وليست توقعاً\.$/);
    if (sourceYear) return `Published baseline values for ${sourceYear[1]} from FAOSTAT via HDX; this is a conditional scenario, not a forecast.`;
    const missingDependency = source.match(/^مكتبة ([A-Za-z0-9_.-]+) غير مثبتة\. ثبّت المتطلبات من requirements-lake\.txt ثم أعد تشغيل الخادم\.$/);
    if (missingDependency) return `Python dependency ${missingDependency[1]} is missing. Install requirements-lake.txt, then restart the server.`;
    const baselineInfo = source.match(/^الأساس (\d{4}) · FAOSTAT عبر HDX · عدّل القيم ثم احسب$/);
    if (baselineInfo) return `${baselineInfo[1]} baseline · FAOSTAT via HDX · Edit values, then calculate.`;
    const scenarioAssociation = source.match(/^ارتباط تاريخي (القمح|الشعير) \((\d{4})–(\d{4})\): ([+-]?\d+) نقطة انحراف مطري تغيّر الغلة حسابياً ([+-]?[\d.]+)% · β=([\d.]+)\.$/);
    if (scenarioAssociation) {
      const crop = scenarioAssociation[1] === "القمح" ? "wheat" : "barley";
      return `Historical ${crop} association (${scenarioAssociation[2]}–${scenarioAssociation[3]}): ${scenarioAssociation[4]} rainfall-anomaly percentage points give a calculated yield change of ${scenarioAssociation[5]}% · β=${scenarioAssociation[6]}.`;
    }
    const baselineRain = source.match(/^الأساس (\d{4}) · FAOSTAT عبر HDX · (.+) · الغلة بعد أثر المطر ([\d.]+) طن\/هكتار\.$/);
    if (baselineRain) return `${baselineRain[1]} FAOSTAT baseline · ${toEnglish(baselineRain[2])} · yield after rainfall effect ${baselineRain[3]} t/ha.`;
    const userBaselineRain = source.match(/^أساس المستخدم · (.+) · الغلة بعد أثر المطر ([\d.]+) طن\/هكتار\.$/);
    if (userBaselineRain) return `User baseline · ${toEnglish(userBaselineRain[1])} · yield after rainfall effect ${userBaselineRain[2]} t/ha.`;
    const historyDone = source.match(/^اكتمل تحليل الصورة المختارة \((\d{4}-\d{2}-\d{2})\)\.$/);
    if (historyDone) return `Selected image analysis complete (${historyDone[1]}).`;
    const historyNoArea = source.match(/^الصورة (\d{4}-\d{2}-\d{2}): لا يتوفر تقدير مساحة صالح\.$/);
    if (historyNoArea) return `Image ${historyNoArea[1]}: no valid area estimate is available.`;
    
    const entries = Object.entries(dictionary.phrases)
      .filter(([key]) => key.length > 1 && ARABIC.test(key))
      .sort((a, b) => b[0].length - a[0].length);
    for (const [arabic, english] of entries) {
      const escaped = arabic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const leftBoundary = ARABIC_WORD.test(arabic[0]) ? "(?<![\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06FA-\\u06FC])" : "";
      const rightBoundary = ARABIC_WORD.test(arabic.at(-1)) ? "(?![\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06FA-\\u06FC])" : "";
      translated = translated.replace(new RegExp(`${leftBoundary}${escaped}${rightBoundary}`, "g"), english);
    }
    translated = translated.replace(ARABIC_WORD_GLOBAL, (word) => dictionary.words?.[word] || transliterateArabic(word));
    translated = translated.replace(/[\u064B-\u065F\u0670]/g, "").replace(/،/g, ",").replace(/؛/g, ";").replace(/؟/g, "?");
    return sanitizeArabic(translated.replace(/\s+/g, " ").trim());
  }

  function translatedTextNode(node) {
    if (node.nodeType !== Node.TEXT_NODE || !node.parentElement) return;
    if (node.parentElement.closest("script,style,noscript") || isToggle(node.parentElement)) return;
    const current = node.nodeValue;
    if (language === "ar") {
      if (ARABIC.test(current)) originalText.set(node, current);
      const source = originalText.get(node);
      if (source != null && current !== source) node.nodeValue = source;
      return;
    }
    if (ARABIC.test(current)) originalText.set(node, current);
    const source = originalText.get(node);
    if (source != null) {
      const english = toEnglish(source);
      if (node.nodeValue !== english) node.nodeValue = english;
    }
  }

  const TRANSLATABLE_ATTRIBUTES = ["aria-label", "aria-description", "title", "placeholder", "alt", "content"];
  function translatedAttributes(element, mutation = false) {
    if (!(element instanceof Element) || isToggle(element)) return;
    let originals = originalAttrs.get(element);
    if (!originals) { originals = new Map(); originalAttrs.set(element, originals); }
    for (const name of TRANSLATABLE_ATTRIBUTES) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name);
      const saved = originals.get(name);
      if (language === "ar") {
        if (ARABIC.test(current)) originals.set(name, current);
        else if (saved != null && current === toEnglish(saved)) element.setAttribute(name, saved);
        continue;
      }
      if (ARABIC.test(current)) originals.set(name, current);
      else if (mutation && saved != null && current !== toEnglish(saved)) originals.delete(name);
      const source = originals.get(name);
      if (source != null) {
        const english = toEnglish(source);
        if (element.getAttribute(name) !== english) element.setAttribute(name, english);
      }
    }
  }

  function translateTree(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) { translatedTextNode(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE && root !== document) return;
    const element = root instanceof Element ? root : null;
    if (element && (element.matches("script,style,noscript") || isToggle(element))) return;
    if (element) translatedAttributes(element);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE && (node.matches("script,style,noscript") || isToggle(node))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) translatedTextNode(node);
      else translatedAttributes(node);
    }
  }

  function setLanguage(next) {
    language = next === "en" ? "en" : "ar";
    applying = true;
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    translateTree(document.head);
    translateTree(document.body);
    document.title = language === "ar"
      ? "Syria Drought & Grain | مرصد الحبوب والمناخ"
      : "Syria Drought & Grain | Grain & Climate Observatory";
    toggle.textContent = language === "ar" ? "English" : "Arabic";
    toggle.setAttribute("lang", "en");
    toggle.setAttribute("dir", "ltr");
    toggle.setAttribute("aria-label", language === "ar" ? "Switch to English" : "Switch to Arabic");
    try { localStorage.setItem(STORE_KEY, language); } catch (_error) { /* Storage may be unavailable in private mode. */ }
    window.dashboardLanguage = language;
    applying = false;
    window.dispatchEvent(new CustomEvent("dashboardlanguagechange", { detail: { language } }));
  }

  const observer = new MutationObserver((records) => {
    if (applying) return;
    for (const record of records) {
      if (record.type === "characterData") {
        const node = record.target;
        if (language === "en") {
          if (ARABIC.test(node.nodeValue)) {
            originalText.set(node, node.nodeValue);
            translatedTextNode(node);
          } else if (originalText.has(node) && node.nodeValue !== toEnglish(originalText.get(node))) {
            originalText.delete(node);
          }
        } else if (ARABIC.test(node.nodeValue)) {
          originalText.set(node, node.nodeValue);
        }
      } else if (record.type === "attributes") {
        translatedAttributes(record.target, true);
      } else {
        for (const added of record.addedNodes) translateTree(added);
      }
    }
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATABLE_ATTRIBUTES
  });

  toggle.addEventListener("click", () => setLanguage(language === "ar" ? "en" : "ar"));
  fetch("data/i18n-en.json?v=20261204-weather-alerts2", { cache: "force-cache" })
    .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
    .then((data) => {
      dictionary = data;
      const saved = (() => { try { return localStorage.getItem(STORE_KEY); } catch (_error) { return null; } })();
      setLanguage(saved === "en" ? "en" : "ar");
    })
    .catch((error) => {
      console.error("Could not load the local English translations.", error);
      toggle.disabled = true;
      toggle.title = "English translation file could not be loaded";
    });
})();
