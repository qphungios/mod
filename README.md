# qphungios — Free File Builder

Rebranded source project maintained by qphungios. Existing item catalogs, thumbnails, motion assets, and builder pages are preserved.

## Run locally

- Windows: double-click `START-WINDOWS.bat` (Python 3.9+ required).
- macOS: run `./start-mac.command`.
- Linux: run `./start.sh`.

Open `http://127.0.0.1:8080`. No pip packages are required; the server uses the Python standard library.

## Accounts and admin

The local server uses its built-in local sign-in. On a fresh database, the first account becomes the administrator. Keep the admin account private.

## Free generation

All builder costs are set to zero. The Create File actions generate ZIP files and start a direct same-site download; the result dialog also keeps a direct download link as a fallback. No coin purchase or link-shortener step is required. A user account is still required by the original application flow.

## Branding and contact

- Website: qphungios
- Owner: qphungios
- Telegram channel: https://t.me/qphungioz
- Telegram contact: https://t.me/qphungios

## Deployment note

This is a Python HTTP server with SQLite and generated-file storage. It is not a static-only Vercel site. Deploy it to a host that supports a persistent Python process and persistent disk; otherwise generated files and the database may not persist.
