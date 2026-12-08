import { SoapFaultError, normalizeBaseUrl, zimbraAuth } from "./zimbra.js";
import { appendLog } from "./store.js";

const TOKENS_KEY = "zimbraAuthTokens";
const SAFETY_MARGIN_MS = 60 * 1000;

let pendingLoginPromise = null;
let pendingLoginResolve = null;
let pendingLoginReject = null;
let pendingLoginWindowId = null;

export function makeTokenKey(baseUrl, username) {
  return `${normalizeBaseUrl(baseUrl)}|${String(username || "").trim().toLowerCase()}`;
}

function isValidEntry(entry, now = Date.now()) {
  if (!entry || !entry.token) return false;
  return Number(entry.expiresAt) > now + SAFETY_MARGIN_MS;
}

async function readTokenMap(area) {
  const data = await area.get(TOKENS_KEY);
  const map = data[TOKENS_KEY];
  return map && typeof map === "object" ? { ...map } : {};
}

export async function getTokenStatus(baseUrl, username, persistToken) {
  const key = makeTokenKey(baseUrl, username);
  const sessionMap = await readTokenMap(browser.storage.session);
  const sessionEntry = sessionMap[key];
  if (isValidEntry(sessionEntry)) {
    return {
      authenticated: true,
      token: sessionEntry.token,
      expiresAt: sessionEntry.expiresAt,
      storage: "session",
    };
  }

  if (persistToken) {
    const localMap = await readTokenMap(browser.storage.local);
    const localEntry = localMap[key];
    if (isValidEntry(localEntry)) {
      sessionMap[key] = localEntry;
      await browser.storage.session.set({ [TOKENS_KEY]: sessionMap });
      return {
        authenticated: true,
        token: localEntry.token,
        expiresAt: localEntry.expiresAt,
        storage: "local",
      };
    }
  }

  return { authenticated: false, token: "", expiresAt: 0, storage: null };
}

export async function saveToken(baseUrl, username, token, expiresAt, persistToken) {
  const key = makeTokenKey(baseUrl, username);
  const entry = {
    baseUrl: normalizeBaseUrl(baseUrl),
    username: String(username || "").trim(),
    token,
    expiresAt,
  };

  const sessionMap = await readTokenMap(browser.storage.session);
  sessionMap[key] = entry;
  await browser.storage.session.set({ [TOKENS_KEY]: sessionMap });

  if (persistToken) {
    const localMap = await readTokenMap(browser.storage.local);
    localMap[key] = entry;
    await browser.storage.local.set({ [TOKENS_KEY]: localMap });
  } else {
    const localMap = await readTokenMap(browser.storage.local);
    if (key in localMap) {
      delete localMap[key];
      await browser.storage.local.set({ [TOKENS_KEY]: localMap });
    }
  }
}

export async function clearToken(baseUrl = "", username = "") {
  if (baseUrl && username) {
    const key = makeTokenKey(baseUrl, username);
    const sessionMap = await readTokenMap(browser.storage.session);
    delete sessionMap[key];
    await browser.storage.session.set({ [TOKENS_KEY]: sessionMap });

    const localMap = await readTokenMap(browser.storage.local);
    delete localMap[key];
    await browser.storage.local.set({ [TOKENS_KEY]: localMap });
  } else {
    await browser.storage.session.remove(TOKENS_KEY);
    await browser.storage.local.remove(TOKENS_KEY);
  }

  const base = normalizeBaseUrl(baseUrl);
  if (base && browser.cookies?.remove) {
    try {
      await browser.cookies.remove({ url: `${base}/`, name: "ZM_AUTH_TOKEN" });
    } catch {
      // Cookie might not exist
    }
  }
}

export async function clearPersistedTokens() {
  await browser.storage.local.remove(TOKENS_KEY);
}

export async function loginWithPassword(baseUrl, username, password, persistToken) {
  const { token, expiresAt } = await zimbraAuth(baseUrl, username, password);
  await saveToken(baseUrl, username, token, expiresAt, persistToken);
  await appendLog("info", `Authentification Zimbra réussie pour ${username}`);
  return { token, expiresAt };
}

export function completeLoginPrompt(result) {
  if (pendingLoginResolve) {
    const resolve = pendingLoginResolve;
    cleanupLoginPrompt();
    resolve(result);
  }
}

export function cancelLoginPrompt(reason = "Connexion annulée par l'utilisateur.") {
  if (pendingLoginReject) {
    const reject = pendingLoginReject;
    cleanupLoginPrompt();
    reject(new Error(reason));
  }
}

function cleanupLoginPrompt() {
  pendingLoginPromise = null;
  pendingLoginResolve = null;
  pendingLoginReject = null;
  pendingLoginWindowId = null;
}

if (typeof browser !== "undefined" && browser.windows?.onRemoved) {
  browser.windows.onRemoved.addListener((windowId) => {
    if (pendingLoginWindowId !== null && windowId === pendingLoginWindowId) {
      cancelLoginPrompt("Fenêtre de connexion fermée.");
    }
  });
}

export async function promptForLogin(baseUrl, username) {
  if (pendingLoginPromise) {
    if (pendingLoginWindowId !== null) {
      try {
        await browser.windows.update(pendingLoginWindowId, { focused: true });
      } catch {
        // Ignore if window already closed
      }
    }
    return pendingLoginPromise;
  }

  pendingLoginPromise = new Promise((resolve, reject) => {
    pendingLoginResolve = resolve;
    pendingLoginReject = reject;
  });

  const url = browser.runtime.getURL(
    `ui/login.html?baseUrl=${encodeURIComponent(normalizeBaseUrl(baseUrl))}&username=${encodeURIComponent(username)}`
  );

  try {
    const win = await browser.windows.create({
      url,
      type: "popup",
      width: 440,
      height: 360,
    });
    pendingLoginWindowId = win.id;
  } catch (err) {
    cancelLoginPrompt(`Impossible d'ouvrir la fenêtre de connexion: ${err.message}`);
  }

  return pendingLoginPromise;
}

export async function withZimbraAuth(baseUrl, username, persistToken, { interactive = false } = {}, fn) {
  let status = await getTokenStatus(baseUrl, username, persistToken);
  if (!status.authenticated) {
    if (!interactive) {
      throw new Error("Non authentifié auprès de Zimbra.");
    }
    const loginResult = await promptForLogin(baseUrl, username);
    status = { authenticated: true, token: loginResult.token, expiresAt: loginResult.expiresAt };
  }

  try {
    return await fn(status.token);
  } catch (err) {
    if (err instanceof SoapFaultError && err.isAuthExpired()) {
      await appendLog("warn", "Jeton Zimbra expiré, réauthentification requise.");
      await clearToken(baseUrl, username);
      if (!interactive) {
        throw err;
      }
      const loginResult = await promptForLogin(baseUrl, username);
      return fn(loginResult.token);
    }
    throw err;
  }
}
