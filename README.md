# Zimbra SOAP Connector (Thunderbird Add-on)

[![CI](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/ci.yml/badge.svg)](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/codeql.yml/badge.svg)](https://github.com/Rem7474/zimbra-thunderbird-addon/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Rem7474/zimbra-thunderbird-addon)](https://github.com/Rem7474/zimbra-thunderbird-addon/releases/latest)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

Extension Thunderbird (Manifest V3, JS pur, zéro dépendance) permettant d'**envoyer des e-mails** et d'**autocompléter les destinataires (contacts personnels + GAL)** directement via l'API SOAP de Zimbra — sans serveur SMTP/LDAP local, compatible Windows, macOS et Linux.

## Fonctionnalités

- **Envoi via SOAP (`SendMsgRequest`)** : intercepte uniquement les identités Thunderbird sélectionnées, conserve HTML + texte brut, `To`/`Cc`/`Bcc`/`Reply-To`, pièces jointes (`/service/upload?fmt=raw`), images collées inline (`data:` → `cid:` en `multipart/related`), en-têtes personnalisés, fil de discussion (`In-Reply-To`), résolution des contacts/listes de diffusion Thunderbird, et suppression du brouillon source après envoi.
- **Autocomplétion temps réel (`addressBooks.provider`)** : interroge `AutoCompleteRequest` (contacts + GAL), dédoublonne, classe par pertinence et met en cache 5 minutes en mémoire.
- **Zéro mot de passe sur disque** : le mot de passe Zimbra n'est jamais enregistré ; seul le jeton temporaire `authToken` est stocké en mémoire (`browser.storage.session`, vidé à la fermeture de Thunderbird), avec une option pour persister uniquement le jeton entre redémarrages. Support multi-identités inclus.
- **Indicateur dans la barre d'outils** : badge vert (`✓`) quand connecté, ambre (`!`) quand une connexion est requise.

## Installation dans Thunderbird (128+ / 161.0)

### Depuis le paquet `.xpi` (installation permanente)
1. Construire le paquet avec `.\build.ps1` (Windows) ou `./build.sh` (Linux/macOS) → produit `dist/zimbra-soap-connector-<version>.xpi`.
2. Dans Thunderbird : **Modules complémentaires et thèmes** (`Ctrl+Maj+A`) → roue crantée → **Installer un module depuis un fichier…** → sélectionner le `.xpi`.

### En mode développement (temporaire)
1. Dans Thunderbird : `Ctrl+Maj+A` → roue crantée → **Déboguer des modules complémentaires**.
2. **Charger un module complémentaire temporaire…** → sélectionner `manifest.json`.

### Configuration
Cliquer sur l'icône **Zimbra SOAP Connector** dans la barre d'outils :
1. Renseigner l'URL du serveur Zimbra et cliquer sur **Tester la connexion**.
2. Cocher la ou les identités Thunderbird à envoyer via Zimbra SOAP, puis **Enregistrer**.
3. Cliquer sur **Se connecter** (ou envoyer un premier mail : une fenêtre de connexion s'ouvrira automatiquement).

## Développement, tests & build

Prérequis : Node.js 20+ (zéro `npm install` nécessaire).

```powershell
# Tests unitaires (node:test intégré)
npm test

# Build du paquet .xpi + SHA256SUMS.txt
.\build.ps1
```

```bash
# Linux / macOS
npm test
./build.sh
```

## Structure

| Fichier | Rôle |
|---|---|
| `manifest.json` | Manifest V3 Thunderbird (`strict_min_version: 128.0`) |
| `src/zimbra.js` | Client SOAP Zimbra, upload `/service/upload?fmt=raw`, extraction images inline `cid:` |
| `src/auth.js` | Gestion multi-comptes des `authToken` (`storage.session`), fenêtre de connexion |
| `src/recipients.js` | Résolution des destinataires Thunderbird (chaînes, contacts vCard, listes de diffusion) |
| `src/store.js` | Configuration (`storage.local`) et journal de session (`storage.session`) |
| `src/background.js` | Hook `compose.onBeforeSend`, annuaire `addressBooks.provider`, badge et messages UI |
| `ui/options.html` / `options.js` | Page d'options (clair/sombre), test ping, session, test autocomplétion, journal |
| `ui/login.html` / `login.js` | Popup de connexion à la demande |
| `tests/*.test.js` | Suite de tests unitaires sans dépendance (`node --test`) |
| `build.ps1` / `build.sh` | Packaging `.xpi` + `SHA256SUMS.txt` |
| `.github/workflows/` | CI (`ci.yml`) et releases automatiques sur tag `v*` (`release.yml`) |

## Licence

Distribué sous licence [Mozilla Public License 2.0](LICENSE) (MPL-2.0).
