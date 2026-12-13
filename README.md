# Zimbra SOAP Connector (Thunderbird Add-on)

[![CI](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/ci.yml/badge.svg)](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/codeql.yml/badge.svg)](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Rem7474/zimbra-thunderbird-addon)](https://github.com/Rem7474/zimbra-thunderbird-addon/releases/latest)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

Thunderbird extension (Manifest V3, plain JS, zero dependency) to **send mail** and **autocomplete recipients (personal contacts + GAL)** directly through the Zimbra SOAP API — no local SMTP/LDAP proxy, works on Windows, macOS and Linux. *(Version française : voir la section en bas.)*

## Features

- **Send via SOAP (`SendMsgRequest`)** for the Thunderbird identities you select: HTML + plain text, To/Cc/Bcc/Reply-To, attachments (`/service/upload?fmt=raw`), pasted inline images (`data:` → `cid:`), custom headers, threading (`In-Reply-To`), contacts / mailing-list resolution, source draft cleanup.
- **Live autocomplete (`addressBooks.provider`)**: `AutoCompleteRequest` (contacts + GAL), de-duplicated, ranked, cached for 5 minutes in memory.
- **No password on disk**: the password is only used for `AuthRequest`; the temporary `authToken` lives in `storage.session` (optionally persisted). Multi-identity aware.
- **HTTPS only**: `http://` server addresses are upgraded to `https://` (loopback excepted for testing).
- **Least-privilege host access**: no broad host permission at install; the add-on asks (`optional_host_permissions`) for the single Zimbra host you enter.
- **Localized UI**: English (default) and French, via the `i18n` API.
- **Toolbar badge**: green ✓ when signed in, amber ! when a sign-in is required.

## Install (Thunderbird 128+)

- **From a `.xpi`**: `Ctrl+Shift+A` → gear → *Install Add-on From File…* → pick `zimbra-soap-connector-<version>.xpi` (see [Releases](https://github.com/Rem7474/zimbra-thunderbird-addon/releases)).
- **Development**: gear → *Debug Add-ons* → *Load Temporary Add-on…* → pick `manifest.json`.

### Setup
Click the **Zimbra SOAP Connector** toolbar button:
1. Enter the Zimbra server address and click **Test connection** (Thunderbird asks to allow that single host).
2. Tick the identities to send through Zimbra, **Save**.
3. **Sign in** (also prompted automatically on first send / token expiry).

## Development

Node.js 20+, no `npm install` needed.

```bash
npm test          # node:test unit tests
./build.sh        # or .\build.ps1 on Windows -> dist/*.xpi + SHA256SUMS.txt
```

| Path | Role |
|---|---|
| `manifest.json` | MV3 manifest (`strict_min_version: 128.0`, `default_locale: en`) |
| `_locales/{en,fr}/messages.json` | Translations |
| `src/zimbra.js` | SOAP client, HTTPS enforcement, upload, inline images |
| `src/auth.js` | Per-identity `authToken` storage, sign-in popup |
| `src/permissions.js` | Optional host permission helpers |
| `src/recipients.js` | Thunderbird recipient resolution |
| `src/i18n.js` | `i18n` helpers |
| `src/store.js` | Settings (`storage.local`) and session log |
| `src/background.js` | `compose.onBeforeSend`, address book provider, badge, UI messages |
| `ui/` | Options and sign-in pages |
| `tests/` | Unit tests |
| `docs/ATN-LISTING.md` | Text for the addons.thunderbird.net listing |

## Licence

[Mozilla Public License 2.0](LICENSE).

---

## Version française

Extension Thunderbird pour **envoyer des mails** et **autocompléter les destinataires** (contacts + GAL) via l'API SOAP de Zimbra, sans proxy SMTP/LDAP local. Le mot de passe n'est jamais stocké sur disque (jeton temporaire en mémoire), seules les connexions HTTPS sont acceptées et l'accès réseau est limité au seul serveur Zimbra saisi (autorisation demandée à l'exécution). Installation : voir ci-dessus ; configuration : bouton de la barre d'outils → adresse Zimbra → *Tester la connexion* → cocher les identités → *Enregistrer* → *Se connecter*. L'interface est disponible en anglais et en français.
