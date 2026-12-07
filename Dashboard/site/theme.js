/* Theme toggle for the local Syria Drought & Grain dashboard. */
(() => {
  const button = document.getElementById("themeToggle");
  if (!button) return;

  const storageKey = "syria-drought-grain-theme";
  const root = document.documentElement;

  function applyTheme(theme, save = true) {
    const dark = theme === "dark";
    root.dataset.theme = dark ? "dark" : "light";
    root.style.colorScheme = dark ? "dark" : "light";
    const label = dark ? "تفعيل الوضع الفاتح" : "تفعيل الوضع الداكن";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(dark));
    if (save) {
      try { localStorage.setItem(storageKey, dark ? "dark" : "light"); }
      catch (_error) { /* Storage may be unavailable in private mode. */ }
    }
  }

  let savedTheme = null;
  try { savedTheme = localStorage.getItem(storageKey); }
  catch (_error) { /* Use the light theme when storage is unavailable. */ }
  applyTheme(savedTheme === "dark" ? "dark" : "light", false);

  button.addEventListener("click", () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });
})();
