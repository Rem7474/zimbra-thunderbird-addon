export function t(key, ...subs) {
  const msg = browser.i18n.getMessage(key, subs.map(String));
  return msg || key;
}

/** Translates every [data-i18n] / [data-i18n-placeholder] element of the current page. */
export function applyI18n(root = document) {
  document.documentElement.lang = browser.i18n.getUILanguage();
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
}
