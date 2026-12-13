# ATN listing content (English, default locale)

Paste these into the add-on's listing page on addons.thunderbird.net (Manage → Edit Product Page).
Add the French version as a second locale.

## Summary (max 250 chars)

Send mail and autocomplete recipients (contacts + GAL) straight through the Zimbra SOAP API. No local SMTP/LDAP proxy needed. Your password is never stored.

## Description

**Zimbra SOAP Connector** lets Thunderbird talk to a Zimbra server whose SMTP/LDAP ports are not exposed, using only Zimbra's HTTPS web API.

**Features**
- Send mail through Zimbra for the identities you choose (HTML + plain text, To/Cc/Bcc, attachments, pasted inline images, reply threading). Zimbra saves the copy in "Sent".
- Recipient autocomplete from your Zimbra personal contacts and the company directory (GAL), shown as the "Zimbra directory" address book.
- Your password is never written to disk. It is used once to obtain a temporary Zimbra token that is kept in memory (optionally persisted across restarts).
- HTTPS only: `http://` addresses are upgraded to `https://`.

**Getting started**
1. Open the add-on options: click the **Zimbra SOAP Connector** button in the Thunderbird toolbar, or go to *Add-ons and Themes → Zimbra SOAP Connector → Options*.
2. Enter your Zimbra server address (for example `https://webmail.example.com`) and click **Test connection**. Thunderbird asks you to allow access to that single server.
3. Tick the Thunderbird identity (or identities) that should be sent through Zimbra, then click **Save**.
4. Click **Sign in** and enter your Zimbra password (you will also be asked automatically the first time you send a mail or when the token expires).
5. Write a mail as usual and click **Send**: it is delivered through Zimbra and the compose window closes.
6. For autocomplete, start typing a name in the To/Cc/Bcc field: results from the "Zimbra directory" appear in the suggestion list.

**Entry points**
- Toolbar button (badge ✓ = signed in, ! = sign-in required) → opens the options page.
- Options page: server, identities, sign-in/sign-out, autocomplete test, activity log.
- Compose window: nothing to change, sending is intercepted for the selected identities only.

**Permissions**
- Access to the single Zimbra server you enter (requested at runtime, never broader).
- Accounts (read identities), Compose, Address books (autocomplete directory), Messages read/delete (reply threading and draft cleanup), Cookies (Zimbra upload cookie), Notifications, Storage.

Source code: https://github.com/Rem7474/zimbra-thunderbird-addon (MPL-2.0).

## Screenshots to upload (take them in Thunderbird 161)

1. Options page: server + identities section.
2. Options page: signed-in state (green badge).
3. Compose window showing the "Zimbra directory" autocomplete suggestions.
4. Sign-in popup.

## Notes for reviewers (paste in "Notes to Reviewer")

- English + French locales added (`_locales/en`, `_locales/fr`, `default_locale: en`).
- `runtime.onMessage` listener is no longer `async`; it only returns a Promise for the add-on's own message types.
- Server URLs are forced to HTTPS (`http://` upgraded, other schemes refused; only loopback addresses may stay HTTP for local testing).
- Broad host permissions removed from install time: `optional_host_permissions` + runtime `permissions.request()` for the single user-entered Zimbra origin.
