import { normalizeBaseUrl } from "./zimbra.js";

/** Match pattern limited to the single Zimbra host entered by the user. */
export function originPattern(baseUrl) {
  const normalized = normalizeBaseUrl(baseUrl);
  if (!normalized) {
    throw new Error("Invalid or unsupported server URL.");
  }
  const u = new URL(normalized);
  return `${u.protocol}//${u.hostname}/*`;
}

export async function hasHostPermission(baseUrl) {
  return browser.permissions.contains({ origins: [originPattern(baseUrl)] });
}

/** Must be called directly from a user gesture (click handler). */
export async function requestHostPermission(baseUrl) {
  return browser.permissions.request({ origins: [originPattern(baseUrl)] });
}
