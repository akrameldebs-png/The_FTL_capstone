/*
 * Euphrates Lake contextual satellite imagery
 * Source: NASA Worldview Global Imagery Browse Services (GIBS) WMS.
 *
 * This is contextual true-color imagery only. It does not measure lake area,
 * water volume, or independently verify any lake-area dataset. Clouds, haze,
 * missing observations, and other image gaps are possible.
 *
 * Optional markup expected by the page:
 *   <img id="satelliteImage" alt="">
 *   <input id="satelliteDate" type="date">
 *   <p id="satelliteStatus" role="status" aria-live="polite"></p>
 *   <button id="satelliteRefresh" type="button">Refresh satellite image</button>
 */
(function () {
  "use strict";

  var image = document.getElementById("satelliteImage");
  var dateInput = document.getElementById("satelliteDate");
  var status = document.getElementById("satelliteStatus");
  var refresh = document.getElementById("satelliteRefresh");

  // Do nothing when this optional dashboard panel is not present.
  if (!image && !dateInput && !status && !refresh) return;

  var LAYER = "VIIRS_NOAA20_CorrectedReflectance_TrueColor";
  var SOURCE_PAGE = "https://worldview.earthdata.nasa.gov/";
  var GIBS_ENDPOINT = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
  // WMS 1.1.1 uses longitude,latitude ordering here: west,south,east,north.
  // This contains Euphrates Lake and its immediate surroundings (Syria).
  var BBOX = "37.7,35.6,38.7,36.4";
  var WIDTH = 800;
  var HEIGHT = 640;
  var today = utcDateString(new Date());
  var yesterday = utcDateString(new Date(Date.now() - 86400000));
  var requestSerial = 0;

  if (dateInput) {
    dateInput.max = today; // Never offer a future, unavailable date.
    if (!dateInput.value || dateInput.value > today) dateInput.value = yesterday;
  }

  function utcDateString(date) {
    return date.getUTCFullYear() + "-" +
      String(date.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(date.getUTCDate()).padStart(2, "0");
  }

  function selectedDate() {
    var value = dateInput && dateInput.value ? dateInput.value : yesterday;
    // Keep the request strictly in the past/present UTC range.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return yesterday;
    return value;
  }

  function imageUrl(date) {
    var params = new URLSearchParams({
      SERVICE: "WMS",
      REQUEST: "GetMap",
      VERSION: "1.1.1",
      LAYERS: LAYER,
      STYLES: "",
      SRS: "EPSG:4326",
      BBOX: BBOX,
      WIDTH: String(WIDTH),
      HEIGHT: String(HEIGHT),
      FORMAT: "image/jpeg",
      TIME: date
    });
    return GIBS_ENDPOINT + "?" + params.toString();
  }

  function setStatus(text) {
    if (status) status.textContent = text;
  }

  function loadImage() {
    var date = selectedDate();
    var url = imageUrl(date);
    var serial = ++requestSerial;
    var label = "NASA GIBS · NOAA-20 / VIIRS · " + date;

    if (refresh) refresh.disabled = true;
    setStatus("جارٍ تحميل صورة " + label + "… قد تظهر السحب أو فجوات في الرصد.");

    if (!image) {
      setStatus("تعذر عرض الصورة. المصدر: NASA Worldview.");
      if (refresh) refresh.disabled = false;
      return;
    }

    // Preload before replacing the visible image, so a failed request does not
    // erase a previously valid image.
    var probe = new Image();
    probe.onload = function () {
      if (serial !== requestSerial) return;
      image.src = url;
      image.alt = "صورة فضائية لمنطقة بحيرة الفرات من " + label + ". صورة توضيحية وليست قياساً لمساحة البحيرة أو حجم المياه.";
      image.title = label;
      image.dataset.sourceUrl = url;
      image.dataset.sourcePage = SOURCE_PAGE;
      setStatus(label + " · صورة توضيحية فقط؛ قد تظهر سحب أو فجوات. لا تقيس المساحة أو حجم المياه، ولا تؤكد قراءة مساحة البحيرة.");
      if (refresh) refresh.disabled = false;
    };
    probe.onerror = function () {
      if (serial !== requestSerial) return;
      setStatus("تعذر تحميل صورة NASA للتاريخ " + date + ". قد تكون الخدمة أو البيانات غير متاحة؛ الصورة ليست قياساً للمساحة.");
      if (refresh) refresh.disabled = false;
    };
    probe.src = url;
  }

  if (dateInput) dateInput.addEventListener("change", loadImage);
  if (refresh) refresh.addEventListener("click", loadImage);
  loadImage();
}());
