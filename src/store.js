export const DEFAULT_CONFIG = {
  zimbraUrl: "",
  username: "",
  enabledIdentityIds: [],
  enableAutocomplete: true,
  persistToken: false,
};

const CONFIG_KEY = "zimbraConfig";
const LOGS_KEY = "zimbraLogs";
const MAX_LOGS = 150;

export async function getConfig() {
  const data = await browser.storage.local.get(CONFIG_KEY);
  return { ...DEFAULT_CONFIG, ...(data[CONFIG_KEY] || {}) };
}

export async function saveConfig(partial) {
  const current = await getConfig();
  const next = { ...current, ...partial };
  await browser.storage.local.set({ [CONFIG_KEY]: next });
  return next;
}

export async function appendLog(level, message, details = null) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    details: details ? String(details) : "",
  };
  const prefix = `[ZimbraSOAP] [${level.toUpperCase()}]`;
  if (level === "error") {
    console.error(prefix, message, details ?? "");
  } else if (level === "warn") {
    console.warn(prefix, message, details ?? "");
  } else {
    console.log(prefix, message, details ?? "");
  }

  try {
    const data = await browser.storage.session.get(LOGS_KEY);
    const logs = Array.isArray(data[LOGS_KEY]) ? data[LOGS_KEY] : [];
    logs.push(entry);
    if (logs.length > MAX_LOGS) {
      logs.splice(0, logs.length - MAX_LOGS);
    }
    await browser.storage.session.set({ [LOGS_KEY]: logs });
  } catch {
    // Ignore storage errors when logging
  }
}

export async function getLogs() {
  const data = await browser.storage.session.get(LOGS_KEY);
  return Array.isArray(data[LOGS_KEY]) ? data[LOGS_KEY] : [];
}

export async function clearLogs() {
  await browser.storage.session.remove(LOGS_KEY);
}
