
(function () {
  "use strict";

  var image = document.getElementById("satelliteImage");
  var dateInput = document.getElementById("satelliteDate");
  var status = document.getElementById("satelliteStatus");
  var refresh = document.getElementById("satelliteRefresh");

  if (!image && !dateInput && !status && !refresh) return;

  var LAYER = "VIIRS_NOAA20_CorrectedReflectance_TrueColor";
  var SOURCE_PAGE = "https://worldview.earthdata.nasa.gov/";
  var GIBS_ENDPOINT = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
  var BBOX = "37.7,35.6,38.7,36.4";
  var WIDTH = 800;
  var HEIGHT = 640;
  var today = utcDateString(new Date());
  var yesterday = utcDateString(new Date(Date.now() - 86400000));
  var requestSerial = 0;

  if (dateInput) {
    dateInput.max = today; 
    if (!dateInput.value || dateInput.value > today) dateInput.value = yesterday;
  }

  function utcDateString(date) {
    return date.getUTCFullYear() + "-" +
      String(date.getUTCMonth() + 1).padStart(2, "0") + "-" +
      String(date.getUTCDate()).padStart(2, "0");
  }

  function selectedDate() {
    var value = dateInput && dateInput.value ? dateInput.value : yesterday;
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
