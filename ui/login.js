import { applyI18n, t } from "../src/i18n.js";

applyI18n();
document.title = t("loginPageTitle");

const params = new URLSearchParams(window.location.search);
const baseUrl = params.get("baseUrl") || "";
const initialUsername = params.get("username") || "";

const serverInfo = document.getElementById("serverInfo");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const errorMsg = document.getElementById("errorMsg");
const submitBtn = document.getElementById("submitBtn");
const cancelBtn = document.getElementById("cancelBtn");
const loginForm = document.getElementById("loginForm");

serverInfo.textContent = baseUrl ? t("loginServer", baseUrl) : t("loginServerUnknown");
usernameInput.value = initialUsername;

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorMsg.textContent = "";
  submitBtn.disabled = true;

  try {
    await browser.runtime.sendMessage({
      type: "login",
      baseUrl,
      username: usernameInput.value.trim(),
      password: passwordInput.value,
    });
    window.close();
  } catch (err) {
    errorMsg.textContent = err.message || t("loginFailed");
    submitBtn.disabled = false;
    passwordInput.focus();
    passwordInput.select();
  }
});

cancelBtn.addEventListener("click", async () => {
  await browser.runtime.sendMessage({ type: "cancelLogin" });
  window.close();
});
