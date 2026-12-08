import { appendLog, clearLogs, getConfig, getLogs, saveConfig } from "./store.js";
import {
  normalizeBaseUrl,
  pingZimbra,
  zimbraAutoComplete,
  zimbraSendMessage,
} from "./zimbra.js";
import {
  cancelLoginPrompt,
  clearPersistedTokens,
  clearToken,
  completeLoginPrompt,
  getTokenStatus,
  loginWithPassword,
  withZimbraAuth,
} from "./auth.js";
import { resolveRecipients } from "./recipients.js";

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const MIN_QUERY_LEN = 2;

const autocompleteCache = new Map();
let loggedUnauthAutocomplete = false;

function clearAutocompleteCache() {
  autocompleteCache.clear();
}

function getCachedContacts(key) {
  const entry = autocompleteCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    autocompleteCache.delete(key);
    return null;
  }
  return entry.contacts;
}

function setCachedContacts(key, contacts) {
  if (autocompleteCache.size >= CACHE_MAX_ENTRIES) {
    const firstKey = autocompleteCache.keys().next().value;
    if (firstKey !== undefined) {
      autocompleteCache.delete(firstKey);
    }
  }
  autocompleteCache.set(key, {
    contacts,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

async function listAllIdentities() {
  const accounts = await browser.accounts.list(false);
  const identities = [];
  for (const account of accounts) {
    for (const id of account.identities || []) {
      identities.push({
        id: id.id,
        accountId: account.id,
        accountName: account.name,
        email: id.email,
        name: id.name || id.email,
      });
    }
  }
  return identities;
}

async function resolveUsername(config, identityId = null) {
  if (config.username && config.username.trim()) {
    return config.username.trim();
  }
  if (identityId) {
    try {
      const identity = await browser.identities.get(identityId);
      if (identity?.email) return identity.email;
    } catch {
      // Fallback below
    }
  }
  if (config.enabledIdentityIds.length > 0) {
    try {
      const identity = await browser.identities.get(config.enabledIdentityIds[0]);
      if (identity?.email) return identity.email;
    } catch {
      // Ignore
    }
  }
  return "";
}

async function updateBadge() {
  if (!browser.action?.setBadgeText) return;
  try {
    const config = await getConfig();
    const username = await resolveUsername(config);
    if (!config.zimbraUrl || !username) {
      await browser.action.setBadgeText({ text: "" });
      await browser.action.setTitle({ title: "Zimbra SOAP Connector — Non configuré" });
      return;
    }
    const status = await getTokenStatus(config.zimbraUrl, username, config.persistToken);
    if (status.authenticated) {
      await browser.action.setBadgeText({ text: "✓" });
      await browser.action.setBadgeBackgroundColor({ color: "#15803d" });
      await browser.action.setTitle({ title: `Zimbra SOAP Connector — Connecté (${username})` });
    } else {
      await browser.action.setBadgeText({ text: "!" });
      await browser.action.setBadgeBackgroundColor({ color: "#d97706" });
      await browser.action.setTitle({ title: "Zimbra SOAP Connector — Connexion requise" });
    }
  } catch {
    // Ignore badge update errors
  }
}

async function notify(title, message) {
  try {
    await browser.notifications.create({
      type: "basic",
      iconUrl: browser.runtime.getURL("icons/icon.svg"),
      title,
      message,
    });
  } catch {
    // Notifications may be disabled by OS
  }
}

function extractSearchText(searchString, query) {
  const direct = String(searchString || "").trim();
  if (direct) return direct;
  if (typeof query === "string") {
    const m = query.match(/,c,([^)]+)\)/);
    if (m && m[1]) return decodeURIComponent(m[1]).trim();
  }
  return "";
}

// ---------- 1. Send Interception ----------

browser.compose.onBeforeSend.addListener(async (tab, details) => {
  const config = await getConfig();
  if (!config.zimbraUrl || !config.enabledIdentityIds.includes(details.identityId)) {
    return {};
  }

  const username = await resolveUsername(config, details.identityId);
  if (!username) {
    const msg = "Identifiant Zimbra introuvable pour cette identité.";
    await appendLog("error", msg);
    await notify("Zimbra SOAP — Erreur d'envoi", msg);
    return { cancel: true };
  }

  await appendLog("info", `Interception de l'envoi (${username}) : "${details.subject || "(sans objet)"}"`);

  try {
    const [to, cc, bcc, replyTo, attachmentInfos] = await Promise.all([
      resolveRecipients(details.to),
      resolveRecipients(details.cc),
      resolveRecipients(details.bcc),
      resolveRecipients(details.replyTo),
      browser.compose.listAttachments(tab.id),
    ]);

    const attachments = [];
    for (const info of attachmentInfos) {
      const file = await browser.compose.getAttachmentFile(info.id);
      attachments.push(file);
    }

    let fromAddress = "";
    try {
      const identity = await browser.identities.get(details.identityId);
      if (identity?.email) {
        fromAddress = identity.name && identity.name !== identity.email
          ? `"${identity.name.replace(/"/g, '\\"')}" <${identity.email}>`
          : identity.email;
      }
    } catch {
      // Optional
    }

    let inReplyTo = "";
    if (details.relatedMessageId && (details.type === "reply" || details.type === "forward")) {
      try {
        const full = await browser.messages.getFull(details.relatedMessageId);
        inReplyTo = full?.headers?.["message-id"]?.[0] || "";
      } catch (err) {
        await appendLog("warn", "Impossible de lire le Message-ID du message parent", err.message);
      }
    }

    await withZimbraAuth(
      config.zimbraUrl,
      username,
      config.persistToken,
      { interactive: true },
      (token) =>
        zimbraSendMessage(config.zimbraUrl, token, {
          from: fromAddress,
          to,
          cc,
          bcc,
          replyTo,
          subject: details.subject,
          isPlainText: details.isPlainText,
          plainTextBody: details.plainTextBody,
          body: details.body,
          inReplyTo,
          customHeaders: details.customHeaders,
          attachments,
        })
    );

    loggedUnauthAutocomplete = false;
    await updateBadge();
    await appendLog(
      "info",
      `Mail envoyé via Zimbra à ${[...to, ...cc, ...bcc].length} destinataire(s), ${attachments.length} pièce(s) jointe(s).`
    );
    await notify("Mail envoyé via Zimbra", details.subject || "(sans objet)");

    if (details.type === "draft" && details.relatedMessageId && browser.messages?.delete) {
      try {
        await browser.messages.delete([details.relatedMessageId], true);
        await appendLog("info", "Brouillon source supprimé après envoi.");
      } catch (err) {
        await appendLog("warn", "Impossible de supprimer le brouillon source", err.message);
      }
    }

    try {
      await browser.compose.setComposeDetails(tab.id, { isModified: false });
    } catch (err) {
      await appendLog("warn", "setComposeDetails(isModified: false) non supporté", err.message);
    }

    setTimeout(() => {
      browser.tabs.remove(tab.id).catch((err) => {
        appendLog("warn", "Impossible de fermer l'onglet de rédaction", err.message);
      });
    }, 50);

    return { cancel: true };
  } catch (err) {
    await appendLog("error", "Échec de l'envoi via Zimbra", err.message);
    await notify("Zimbra SOAP — Échec d'envoi", err.message);
    await updateBadge();
    return { cancel: true };
  }
});

// ---------- 2. Autocomplete Provider ----------

browser.addressBooks.provider.onSearchRequest.addListener(
  async (_node, searchString, queryObj) => {
    const query = extractSearchText(searchString, queryObj);
    if (query.length < MIN_QUERY_LEN) {
      return { isCompleteResult: true, results: [] };
    }

    const config = await getConfig();
    if (!config.enableAutocomplete || !config.zimbraUrl) {
      return { isCompleteResult: true, results: [] };
    }

    const username = await resolveUsername(config);
    if (!username) {
      return { isCompleteResult: true, results: [] };
    }

    const cacheKey = `${normalizeBaseUrl(config.zimbraUrl)}|${username.toLowerCase()}|${query.toLowerCase()}`;
    const cached = getCachedContacts(cacheKey);
    if (cached) {
      return { isCompleteResult: true, results: cached };
    }

    try {
      const contacts = await withZimbraAuth(
        config.zimbraUrl,
        username,
        config.persistToken,
        { interactive: false },
        (token) => zimbraAutoComplete(config.zimbraUrl, token, query)
      );

      loggedUnauthAutocomplete = false;
      const results = contacts.map((c) => ({
        DisplayName: c.displayName,
        PrimaryEmail: c.email,
        FirstName: c.firstName,
        LastName: c.lastName,
      }));
      setCachedContacts(cacheKey, results);
      await appendLog("info", `Autocomplétion "${query}" : ${results.length} résultat(s)`);
      return { isCompleteResult: true, results };
    } catch (err) {
      if (!loggedUnauthAutocomplete) {
        loggedUnauthAutocomplete = true;
        await appendLog(
          "warn",
          `Autocomplétion inactive (${err.message}). Connectez-vous dans les options de l'extension.`
        );
        await updateBadge();
      }
      return { isCompleteResult: true, results: [] };
    }
  },
  {
    addressBookName: "Annuaire Zimbra",
    isSecure: true,
  }
);

// ---------- 3. Toolbar Action & UI Messages ----------

browser.action.onClicked.addListener(() => {
  browser.runtime.openOptionsPage();
});

browser.runtime.onMessage.addListener(async (msg) => {
  switch (msg?.type) {
    case "getState": {
      const config = await getConfig();
      const identities = await listAllIdentities();
      const username = await resolveUsername(config);
      const authStatus = config.zimbraUrl && username
        ? await getTokenStatus(config.zimbraUrl, username, config.persistToken)
        : { authenticated: false, expiresAt: 0, storage: null };
      const logs = await getLogs();
      const version = browser.runtime.getManifest().version;
      return { config, identities, resolvedUsername: username, authStatus, logs, version };
    }

    case "saveConfig": {
      const prev = await getConfig();
      const next = await saveConfig({
        zimbraUrl: normalizeBaseUrl(msg.config.zimbraUrl),
        username: String(msg.config.username || "").trim(),
        enabledIdentityIds: Array.isArray(msg.config.enabledIdentityIds)
          ? msg.config.enabledIdentityIds
          : [],
        enableAutocomplete: Boolean(msg.config.enableAutocomplete),
        persistToken: Boolean(msg.config.persistToken),
      });
      if (prev.zimbraUrl !== next.zimbraUrl || prev.username !== next.username) {
        clearAutocompleteCache();
        await clearToken(prev.zimbraUrl);
      } else if (prev.persistToken && !next.persistToken) {
        await clearPersistedTokens();
      }
      await updateBadge();
      await appendLog("info", `Configuration enregistrée (${next.zimbraUrl || "URL vide"})`);
      return { ok: true, config: next };
    }

    case "pingZimbra": {
      const res = await pingZimbra(msg.zimbraUrl);
      await appendLog("info", `Ping Zimbra OK (${res.latencyMs} ms)`);
      return { ok: true, ...res };
    }

    case "login": {
      const config = await getConfig();
      const baseUrl = normalizeBaseUrl(msg.baseUrl || config.zimbraUrl);
      const username = String(msg.username || (await resolveUsername(config))).trim();
      if (!baseUrl || !username || !msg.password) {
        throw new Error("URL Zimbra, identifiant et mot de passe requis.");
      }
      const persist = msg.persistToken !== undefined ? Boolean(msg.persistToken) : config.persistToken;
      const res = await loginWithPassword(baseUrl, username, msg.password, persist);
      loggedUnauthAutocomplete = false;
      completeLoginPrompt(res);
      await updateBadge();
      return { ok: true, expiresAt: res.expiresAt };
    }

    case "cancelLogin": {
      cancelLoginPrompt();
      return { ok: true };
    }

    case "logout": {
      const config = await getConfig();
      await clearToken(config.zimbraUrl);
      clearAutocompleteCache();
      await updateBadge();
      await appendLog("info", "Session Zimbra déconnectée (jeton effacé).");
      return { ok: true };
    }

    case "testAutocomplete": {
      const config = await getConfig();
      const username = await resolveUsername(config);
      const contacts = await withZimbraAuth(
        config.zimbraUrl,
        username,
        config.persistToken,
        { interactive: false },
        (token) => zimbraAutoComplete(config.zimbraUrl, token, msg.query || "")
      );
      return { ok: true, contacts };
    }

    case "clearLogs": {
      await clearLogs();
      return { ok: true };
    }

    default:
      return undefined;
  }
});

updateBadge();
appendLog("info", `Zimbra SOAP Connector v${browser.runtime.getManifest().version} prêt.`);
