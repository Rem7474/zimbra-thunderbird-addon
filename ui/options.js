import { applyI18n, t } from "../src/i18n.js";
import { requestHostPermission } from "../src/permissions.js";

applyI18n();
document.title = t("optPageTitle");

const els = {
  versionSubtitle: document.getElementById("versionSubtitle"),
  zimbraUrl: document.getElementById("zimbraUrl"),
  username: document.getElementById("username"),
  identitiesList: document.getElementById("identitiesList"),
  enableAutocomplete: document.getElementById("enableAutocomplete"),
  persistToken: document.getElementById("persistToken"),
  pingBtn: document.getElementById("pingBtn"),
  pingStatus: document.getElementById("pingStatus"),
  saveBtn: document.getElementById("saveBtn"),
  saveStatus: document.getElementById("saveStatus"),
  authBadge: document.getElementById("authBadge"),
  authMeta: document.getElementById("authMeta"),
  loginPassword: document.getElementById("loginPassword"),
  loginBtn: document.getElementById("loginBtn"),
  logoutBtn: document.getElementById("logoutBtn"),
  authStatusMsg: document.getElementById("authStatusMsg"),
  acQuery: document.getElementById("acQuery"),
  acTestBtn: document.getElementById("acTestBtn"),
  acResults: document.getElementById("acResults"),
  refreshLogsBtn: document.getElementById("refreshLogsBtn"),
  clearLogsBtn: document.getElementById("clearLogsBtn"),
  logBox: document.getElementById("logBox"),
};

function setStatus(el, text, kind = "") {
  el.textContent = text;
  el.className = `status-msg ${kind}`.trim();
}

/**
 * Asks the user for access to the single Zimbra host (optional host permission).
 * Must be the first awaited call of a click handler to keep the user gesture.
 */
async function ensureHostAccess(url) {
  try {
    return await requestHostPermission(url);
  } catch (err) {
    throw new Error(err.message);
  }
}

function currentConfig() {
  return {
    zimbraUrl: els.zimbraUrl.value.trim(),
    username: els.username.value.trim(),
    enabledIdentityIds: getSelectedIdentityIds(),
    enableAutocomplete: els.enableAutocomplete.checked,
    persistToken: els.persistToken.checked,
  };
}

function renderLogs(logs) {
  els.logBox.replaceChildren();
  if (!logs || logs.length === 0) {
    els.logBox.textContent = t("optLogEmpty");
    return;
  }
  for (const entry of logs) {
    const div = document.createElement("div");
    div.className = `log-line ${entry.level || "info"}`;
    const time = entry.ts ? entry.ts.slice(11, 19) : "";
    const extra = entry.details ? ` — ${entry.details}` : "";
    div.textContent = `[${time}] [${(entry.level || "info").toUpperCase()}] ${entry.message}${extra}`;
    els.logBox.appendChild(div);
  }
  els.logBox.scrollTop = els.logBox.scrollHeight;
}

function renderAuthStatus(authStatus, resolvedUsername) {
  if (authStatus?.authenticated) {
    els.authBadge.textContent = t("optConnected");
    els.authBadge.className = "badge ok";
    const exp = new Date(authStatus.expiresAt).toLocaleString();
    const where = authStatus.storage === "local" ? t("optWherePersistent") : t("optWhereMemory");
    els.authMeta.textContent = t("optExpires", resolvedUsername, exp, where);
  } else {
    els.authBadge.textContent = t("optNotConnected");
    els.authBadge.className = "badge warn";
    els.authMeta.textContent = resolvedUsername ? t("optTarget", resolvedUsername) : t("optSelectIdentity");
  }
}

function renderIdentities(identities, enabledIds) {
  els.identitiesList.replaceChildren();
  if (!identities || identities.length === 0) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = t("optNoIdentities");
    els.identitiesList.appendChild(p);
    return;
  }

  for (const id of identities) {
    const label = document.createElement("label");
    label.className = "checkbox-row";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = id.id;
    input.checked = enabledIds.includes(id.id);

    const span = document.createElement("span");
    span.textContent = `${id.email} (${id.accountName})`;

    label.append(input, span);
    els.identitiesList.appendChild(label);
  }
}

function getSelectedIdentityIds() {
  return Array.from(els.identitiesList.querySelectorAll('input[type="checkbox"]:checked')).map(
    (cb) => cb.value
  );
}

async function loadState() {
  const state = await browser.runtime.sendMessage({ type: "getState" });
  els.versionSubtitle.textContent = t("optSubtitle", browser.runtime.getManifest().version);
  els.zimbraUrl.value = state.config.zimbraUrl || "";
  els.username.value = state.config.username || "";
  els.enableAutocomplete.checked = Boolean(state.config.enableAutocomplete);
  els.persistToken.checked = Boolean(state.config.persistToken);
  renderIdentities(state.identities, state.config.enabledIdentityIds || []);
  renderAuthStatus(state.authStatus, state.resolvedUsername);
  renderLogs(state.logs);
}

els.pingBtn.addEventListener("click", async () => {
  const url = els.zimbraUrl.value.trim();
  if (!url) {
    setStatus(els.pingStatus, t("optPingNeedUrl"), "err");
    return;
  }
  els.pingBtn.disabled = true;
  setStatus(els.pingStatus, t("optPingBusy"));
  try {
    if (!(await ensureHostAccess(url))) {
      throw new Error(t("optPermissionDenied"));
    }
    const res = await browser.runtime.sendMessage({ type: "pingZimbra", zimbraUrl: url });
    setStatus(els.pingStatus, t("optPingOk", res.latencyMs), "ok");
  } catch (err) {
    setStatus(els.pingStatus, t("optError", err.message), "err");
  } finally {
    els.pingBtn.disabled = false;
    await loadState();
  }
});

els.saveBtn.addEventListener("click", async () => {
  els.saveBtn.disabled = true;
  setStatus(els.saveStatus, "");
  try {
    const cfg = currentConfig();
    if (cfg.zimbraUrl && !(await ensureHostAccess(cfg.zimbraUrl))) {
      throw new Error(t("optPermissionDenied"));
    }
    await browser.runtime.sendMessage({ type: "saveConfig", config: cfg });
    setStatus(els.saveStatus, t("optSaved"), "ok");
  } catch (err) {
    setStatus(els.saveStatus, t("optError", err.message), "err");
  } finally {
    els.saveBtn.disabled = false;
    await loadState();
  }
});

els.loginBtn.addEventListener("click", async () => {
  const password = els.loginPassword.value;
  if (!password) {
    setStatus(els.authStatusMsg, t("optNeedPassword"), "err");
    return;
  }
  els.loginBtn.disabled = true;
  setStatus(els.authStatusMsg, t("optAuthBusy"));
  try {
    const cfg = currentConfig();
    if (!(await ensureHostAccess(cfg.zimbraUrl))) {
      throw new Error(t("optPermissionDenied"));
    }
    await browser.runtime.sendMessage({ type: "saveConfig", config: cfg });
    await browser.runtime.sendMessage({ type: "login", password });
    els.loginPassword.value = "";
    setStatus(els.authStatusMsg, t("optLoginOk"), "ok");
  } catch (err) {
    setStatus(els.authStatusMsg, t("optLoginFail", err.message), "err");
  } finally {
    els.loginBtn.disabled = false;
    await loadState();
  }
});

els.logoutBtn.addEventListener("click", async () => {
  await browser.runtime.sendMessage({ type: "logout" });
  setStatus(els.authStatusMsg, t("optLoggedOut"), "ok");
  await loadState();
});

els.acTestBtn.addEventListener("click", async () => {
  const q = els.acQuery.value.trim();
  if (q.length < 2) {
    els.acResults.textContent = t("optAcMin");
    return;
  }
  els.acTestBtn.disabled = true;
  els.acResults.textContent = t("optAcBusy");
  try {
    const res = await browser.runtime.sendMessage({ type: "testAutocomplete", query: q });
    if (!res.contacts || res.contacts.length === 0) {
      els.acResults.textContent = t("optAcNone");
    } else {
      els.acResults.textContent = res.contacts
        .slice(0, 8)
        .map((c) => `${c.displayName} <${c.email}>`)
        .join(" · ");
    }
  } catch (err) {
    els.acResults.textContent = t("optError", err.message);
  } finally {
    els.acTestBtn.disabled = false;
  }
});

els.loginPassword.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    els.loginBtn.click();
  }
});

els.acQuery.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    els.acTestBtn.click();
  }
});

els.refreshLogsBtn.addEventListener("click", loadState);
els.clearLogsBtn.addEventListener("click", async () => {
  await browser.runtime.sendMessage({ type: "clearLogs" });
  await loadState();
});

loadState();
