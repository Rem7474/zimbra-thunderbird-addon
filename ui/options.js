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

function renderLogs(logs) {
  els.logBox.replaceChildren();
  if (!logs || logs.length === 0) {
    els.logBox.textContent = "(aucun événement)";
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
    els.authBadge.textContent = "Connecté";
    els.authBadge.className = "badge ok";
    const exp = new Date(authStatus.expiresAt).toLocaleString();
    const where = authStatus.storage === "local" ? "jeton persistant" : "mémoire uniquement";
    els.authMeta.textContent = `${resolvedUsername} · expire le ${exp} (${where})`;
  } else {
    els.authBadge.textContent = "Non connecté";
    els.authBadge.className = "badge warn";
    els.authMeta.textContent = resolvedUsername ? `Compte cible : ${resolvedUsername}` : "Sélectionnez une identité";
  }
}

function renderIdentities(identities, enabledIds) {
  els.identitiesList.replaceChildren();
  if (!identities || identities.length === 0) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = "Aucune identité Thunderbird détectée.";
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
  if (state.version && els.versionSubtitle) {
    els.versionSubtitle.textContent = `v${state.version} — Envoi SOAP & Autocomplétion sans serveur local`;
  }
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
    setStatus(els.pingStatus, "Indiquez une adresse Zimbra.", "err");
    return;
  }
  els.pingBtn.disabled = true;
  setStatus(els.pingStatus, "Test en cours…");
  try {
    const res = await browser.runtime.sendMessage({ type: "pingZimbra", zimbraUrl: url });
    setStatus(els.pingStatus, `Serveur Zimbra joignable (${res.latencyMs} ms).`, "ok");
  } catch (err) {
    setStatus(els.pingStatus, `Erreur : ${err.message}`, "err");
  } finally {
    els.pingBtn.disabled = false;
    await loadState();
  }
});

els.saveBtn.addEventListener("click", async () => {
  els.saveBtn.disabled = true;
  setStatus(els.saveStatus, "");
  try {
    await browser.runtime.sendMessage({
      type: "saveConfig",
      config: {
        zimbraUrl: els.zimbraUrl.value.trim(),
        username: els.username.value.trim(),
        enabledIdentityIds: getSelectedIdentityIds(),
        enableAutocomplete: els.enableAutocomplete.checked,
        persistToken: els.persistToken.checked,
      },
    });
    setStatus(els.saveStatus, "Configuration enregistrée.", "ok");
  } catch (err) {
    setStatus(els.saveStatus, `Erreur : ${err.message}`, "err");
  } finally {
    els.saveBtn.disabled = false;
    await loadState();
  }
});

els.loginBtn.addEventListener("click", async () => {
  const password = els.loginPassword.value;
  if (!password) {
    setStatus(els.authStatusMsg, "Saisissez votre mot de passe Zimbra.", "err");
    return;
  }
  els.loginBtn.disabled = true;
  setStatus(els.authStatusMsg, "Authentification en cours…");
  try {
    await browser.runtime.sendMessage({
      type: "saveConfig",
      config: {
        zimbraUrl: els.zimbraUrl.value.trim(),
        username: els.username.value.trim(),
        enabledIdentityIds: getSelectedIdentityIds(),
        enableAutocomplete: els.enableAutocomplete.checked,
        persistToken: els.persistToken.checked,
      },
    });
    await browser.runtime.sendMessage({
      type: "login",
      password,
    });
    els.loginPassword.value = "";
    setStatus(els.authStatusMsg, "Connecté. Le mot de passe n'a pas été enregistré.", "ok");
  } catch (err) {
    setStatus(els.authStatusMsg, `Échec : ${err.message}`, "err");
  } finally {
    els.loginBtn.disabled = false;
    await loadState();
  }
});

els.logoutBtn.addEventListener("click", async () => {
  await browser.runtime.sendMessage({ type: "logout" });
  setStatus(els.authStatusMsg, "Session effacée.", "ok");
  await loadState();
});

els.acTestBtn.addEventListener("click", async () => {
  const q = els.acQuery.value.trim();
  if (q.length < 2) {
    els.acResults.textContent = "Saisissez au moins 2 caractères.";
    return;
  }
  els.acTestBtn.disabled = true;
  els.acResults.textContent = "Recherche…";
  try {
    const res = await browser.runtime.sendMessage({ type: "testAutocomplete", query: q });
    if (!res.contacts || res.contacts.length === 0) {
      els.acResults.textContent = "Aucun contact trouvé.";
    } else {
      els.acResults.textContent = res.contacts
        .slice(0, 8)
        .map((c) => `${c.displayName} <${c.email}>`)
        .join(" · ");
    }
  } catch (err) {
    els.acResults.textContent = `Erreur : ${err.message}`;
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
