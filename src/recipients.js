/**
 * Extracts primary email and display name from a Thunderbird ContactNode
 * (supports both vCard 4.0 and legacy properties).
 */
export function formatContactNode(contact) {
  if (!contact) return null;

  const props = contact.properties || {};
  let email = props.PrimaryEmail || props.primaryEmail || "";
  let displayName = props.DisplayName || props.displayName || "";

  if ((!email || !displayName) && typeof props.vCard === "string") {
    const lines = props.vCard.split(/\r?\n/);
    for (const line of lines) {
      if (!email && /^EMAIL(?:;[^:]*)?:/i.test(line)) {
        email = line.replace(/^EMAIL(?:;[^:]*)?:/i, "").trim();
      } else if (!displayName && /^FN(?:;[^:]*)?:/i.test(line)) {
        displayName = line.replace(/^FN(?:;[^:]*)?:/i, "").trim();
      }
    }
  }

  email = email.trim();
  if (!email || !email.includes("@")) {
    return null;
  }

  displayName = displayName.trim();
  if (displayName && displayName !== email) {
    const safeName = displayName.replace(/"/g, '\\"');
    return `"${safeName}" <${email}>`;
  }
  return email;
}

/**
 * Resolves a Thunderbird ComposeRecipientList (strings, contact nodes, or mailing lists)
 * into a flat array of RFC 5322 address strings.
 */
export async function resolveRecipients(list, api = globalThis.browser) {
  if (!list) return [];
  const items = Array.isArray(list) ? list : [list];
  const out = [];

  for (const item of items) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
      continue;
    }

    if (!item || typeof item !== "object") continue;

    if (item.type === "contact" && item.id && api?.contacts?.get) {
      try {
        const contact = await api.contacts.get(item.id);
        const formatted = formatContactNode(contact);
        if (formatted) out.push(formatted);
      } catch {
        // Ignore unresolvable contact
      }
    } else if (item.type === "mailingList" && item.id && api?.mailingLists?.listMembers) {
      try {
        const members = await api.mailingLists.listMembers(item.id);
        for (const member of members || []) {
          const formatted = formatContactNode(member);
          if (formatted) out.push(formatted);
        }
      } catch {
        // Ignore unresolvable mailing list
      }
    }
  }

  return out;
}
