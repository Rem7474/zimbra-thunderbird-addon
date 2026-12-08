const SOAP_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 90_000;

export class SoapFaultError extends Error {
  constructor(message, code = "") {
    super(`zimbra: ${message}`);
    this.name = "SoapFaultError";
    this.code = code;
    this.faultMessage = message;
  }

  isAuthExpired() {
    if (this.code === "service.AUTH_EXPIRED" || this.code === "service.AUTH_REQUIRED") {
      return true;
    }
    const lower = (this.faultMessage || "").toLowerCase();
    return lower.includes("authtoken") || lower.includes("auth expired");
  }
}

export function normalizeBaseUrl(raw) {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function makeTimeoutSignal(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

export async function soapCall(baseUrl, token, body, { timeoutMs = SOAP_TIMEOUT_MS } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) {
    throw new Error("Adresse du serveur Zimbra non configurée.");
  }

  const hdr = { _jsns: "urn:zimbra" };
  if (token) {
    hdr.authToken = { _content: token };
  }

  let response;
  try {
    response = await fetch(`${base}/service/soap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        Header: { context: hdr },
        Body: body,
      }),
      signal: makeTimeoutSignal(timeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error("Délai d'attente dépassé lors de la connexion à Zimbra.");
    }
    throw new Error(`Serveur Zimbra inaccessible : ${err.message}`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Réponse non-Zimbra (HTTP ${response.status})`);
  }

  if (!data || !data.Body) {
    throw new Error(`Réponse SOAP invalide (HTTP ${response.status})`);
  }

  const fault = data.Body.Fault;
  if (fault) {
    const msg = fault?.Reason?.Text || "erreur inconnue";
    const code = fault?.Detail?.Error?.Code || "";
    throw new SoapFaultError(msg, code);
  }

  return data.Body;
}

export async function pingZimbra(baseUrl) {
  const t0 = performance.now();
  try {
    await soapCall(baseUrl, "", {
      NoOpRequest: { _jsns: "urn:zimbraMail" },
    }, { timeoutMs: 12_000 });
    return { ok: true, latencyMs: Math.round(performance.now() - t0) };
  } catch (err) {
    if (err instanceof SoapFaultError) {
      // Without a token, Zimbra replies with AUTH_REQUIRED: confirms the SOAP API is reachable.
      return { ok: true, latencyMs: Math.round(performance.now() - t0) };
    }
    throw err;
  }
}

export async function zimbraAuth(baseUrl, username, password) {
  const body = await soapCall(baseUrl, "", {
    AuthRequest: {
      _jsns: "urn:zimbraAccount",
      account: { _content: username, by: "name" },
      password: { _content: password },
    },
  });

  const ar = body.AuthResponse || {};
  const tokens = Array.isArray(ar.authToken) ? ar.authToken : [];
  const token = tokens[0]?._content || "";
  if (!token) {
    throw new Error("authToken absent de la réponse Zimbra.");
  }

  const lifetimeMs = Number(ar.lifetime) > 0 ? Number(ar.lifetime) : 3600 * 1000;
  return {
    token,
    expiresAt: Date.now() + lifetimeMs,
  };
}

export function parseAddress(raw) {
  const s = String(raw || "").trim();
  if (!s) {
    return null;
  }
  const angleMatch = s.match(/^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1].trim().replace(/^"(.*)"$/, "$1").trim();
    const email = angleMatch[2].trim();
    return { a: email, p: name || undefined };
  }
  if (/^[^\s@]+@[^\s@]+$/.test(s)) {
    return { a: s };
  }
  return null;
}

export function rankContacts(contacts, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return contacts;

  const score = (c) => {
    const email = (c.email || "").toLowerCase();
    const display = (c.displayName || "").toLowerCase();
    const first = (c.firstName || "").toLowerCase();
    const last = (c.lastName || "").toLowerCase();
    if (email === q || display === q) return 0;
    if (display.startsWith(q) || first.startsWith(q) || last.startsWith(q)) return 1;
    if (email.startsWith(q)) return 2;
    if (display.includes(q)) return 3;
    return 4;
  };

  return [...contacts].sort((a, b) => {
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return (a.displayName || a.email).localeCompare(b.displayName || b.email);
  });
}

export async function zimbraAutoComplete(baseUrl, token, query) {
  const body = await soapCall(baseUrl, token, {
    AutoCompleteRequest: {
      _jsns: "urn:zimbraMail",
      name: query,
      includeGal: 1,
    },
  }, { timeoutMs: 10_000 });

  const matches = body?.AutoCompleteResponse?.match;
  if (!Array.isArray(matches) || matches.length === 0) {
    return [];
  }

  const seen = new Set();
  const contacts = [];

  for (const m of matches) {
    if (!m || typeof m !== "object") continue;
    const parsed = parseAddress(m.email);
    if (!parsed) continue;

    const key = parsed.a.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    let first = (m.first || "").trim();
    let last = (m.last || "").trim();
    let display = (m.display || "").trim();

    if (!display) {
      display = `${first} ${last}`.trim();
    }
    if (!display && parsed.p) {
      display = parsed.p;
    }
    if (!display) {
      display = parsed.a;
    }
    if (!first && !last && display !== parsed.a) {
      const parts = display.split(/\s+/);
      if (parts.length >= 2) {
        first = parts[0];
        last = parts.slice(1).join(" ");
      }
    }

    contacts.push({
      email: parsed.a,
      displayName: display,
      firstName: first,
      lastName: last,
    });
  }

  return rankContacts(contacts, query);
}

function sanitizeFilename(name) {
  const cleaned = String(name || "attachment.bin")
    .replace(/[\r\n"\\]/g, "_")
    .trim();
  return cleaned || "attachment.bin";
}

export async function uploadAttachment(baseUrl, token, file) {
  const base = normalizeBaseUrl(baseUrl);
  const secure = base.startsWith("https://");

  await browser.cookies.set({
    url: `${base}/`,
    name: "ZM_AUTH_TOKEN",
    value: token,
    path: "/",
    secure,
  });

  const filename = sanitizeFilename(file.name);
  const encodedFilename = encodeURIComponent(filename);

  let response;
  try {
    response = await fetch(`${base}/service/upload?fmt=raw`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodedFilename}`,
      },
      body: file,
      signal: makeTimeoutSignal(UPLOAD_TIMEOUT_MS),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error(`Délai dépassé lors de l'envoi de la pièce jointe « ${filename} ».`);
    }
    throw new Error(`Erreur réseau lors de l'upload de « ${filename} » : ${err.message}`);
  }

  const text = await response.text();
  if (!text.startsWith("200,")) {
    throw new Error(`Upload refusé (HTTP ${response.status}): ${text.slice(0, 200)}`);
  }

  const match = text.match(/'([^']*)'\s*$/);
  if (!match || !match[1]) {
    throw new Error(`aid introuvable dans la réponse d'upload: ${text.slice(0, 200)}`);
  }

  return match[1];
}

function base64ToUint8Array(base64) {
  const clean = base64.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const DATA_IMG_RE = /(<img\b[^>]*\bsrc=)(["'])(data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+))\2/gi;

/**
 * Extracts inline base64 data:image/... URIs from HTML and replaces them with cid: references.
 * Returns { html, inlineImages: [{ cid, mimeType, file }] }.
 */
export function extractInlineDataImages(html) {
  if (!html || !html.includes("data:image/")) {
    return { html: html || "", inlineImages: [] };
  }

  const inlineImages = [];
  let index = 0;

  const rewritten = html.replace(DATA_IMG_RE, (fullMatch, prefix, quote, _dataUri, mimeType, b64) => {
    try {
      const bytes = base64ToUint8Array(b64);
      const ext = mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
      index += 1;
      const cid = `inline-${index}-${Date.now()}@zimbra-soap-connector`;
      const filename = `image-${index}.${ext}`;
      const file = typeof File !== "undefined"
        ? new File([bytes], filename, { type: mimeType })
        : Object.assign(new Blob([bytes], { type: mimeType }), { name: filename });
      inlineImages.push({ cid, mimeType, file });
      return `${prefix}${quote}cid:${cid}${quote}`;
    } catch {
      return fullMatch;
    }
  });

  return { html: rewritten, inlineImages };
}

export function htmlToPlainText(html) {
  if (!html) return "";
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      return (doc.body?.textContent || "").trim();
    } catch {
      // Fallback below
    }
  }
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function zimbraSendMessage(baseUrl, token, msg) {
  const recipients = [];
  const pushList = (list, type) => {
    for (const entry of list || []) {
      const parsed = parseAddress(entry);
      if (parsed) {
        const rec = { t: type, a: parsed.a };
        if (parsed.p) rec.p = parsed.p;
        recipients.push(rec);
      }
    }
  };

  if (msg.from) {
    const parsedFrom = parseAddress(msg.from);
    if (parsedFrom) {
      const fromRec = { t: "f", a: parsedFrom.a };
      if (parsedFrom.p) fromRec.p = parsedFrom.p;
      recipients.push(fromRec);
    }
  }

  pushList(msg.to, "t");
  pushList(msg.cc, "c");
  pushList(msg.bcc, "b");
  pushList(msg.replyTo, "r");

  if (recipients.filter((r) => r.t === "t" || r.t === "c" || r.t === "b").length === 0) {
    throw new Error("Aucun destinataire valide.");
  }

  let mp;
  if (msg.isPlainText) {
    mp = [
      {
        ct: "text/plain",
        content: { _content: msg.plainTextBody || "" },
      },
    ];
  } else {
    const { html, inlineImages } = extractInlineDataImages(msg.body || "");
    const plain = msg.plainTextBody || htmlToPlainText(html);

    let htmlPart = { ct: "text/html", content: { _content: html } };
    if (inlineImages.length > 0) {
      const relatedParts = [htmlPart];
      for (const img of inlineImages) {
        const aid = await uploadAttachment(baseUrl, token, img.file);
        relatedParts.push({
          ct: img.mimeType,
          ci: img.cid,
          cd: "inline",
          attach: { aid },
        });
      }
      htmlPart = {
        ct: "multipart/related",
        mp: relatedParts,
      };
    }

    mp = [
      {
        ct: "multipart/alternative",
        mp: [
          { ct: "text/plain", content: { _content: plain } },
          htmlPart,
        ],
      },
    ];
  }

  const m = {
    e: recipients,
    su: { _content: msg.subject || "" },
    mp,
  };

  if (msg.inReplyTo) {
    m.irt = { _content: msg.inReplyTo };
  }

  if (Array.isArray(msg.customHeaders) && msg.customHeaders.length > 0) {
    m.header = msg.customHeaders
      .filter((h) => h && h.name && h.value !== undefined)
      .map((h) => ({ name: String(h.name), _content: String(h.value) }));
  }

  if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
    const aids = [];
    for (const file of msg.attachments) {
      const aid = await uploadAttachment(baseUrl, token, file);
      aids.push(aid);
    }
    m.attach = { aid: aids.join(",") };
  }

  return soapCall(baseUrl, token, {
    SendMsgRequest: {
      _jsns: "urn:zimbraMail",
      m,
    },
  });
}
