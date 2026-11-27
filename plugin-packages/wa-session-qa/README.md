# WA Session QA Scheduler

Installable OpenWA extension package for the `masmdpz/OpenWA` plugin runtime.

## What it does

- Evaluates reminder windows in an IANA time zone (default: `Asia/Jakarta`, WIB).
- Logs when a QA reminder window starts or ends.
- Reports its current status through the plugin health check.
- Uses these default windows: Pagi 04:00–06:00, Sore 18:00–20:00, Malam 22:00–00:00 WIB.

## Safety and scope

This package is a **manual QA reminder**, not an automated WhatsApp warmer. It declares no messaging, conversation-send, media, network, or engine-write permissions. It does not send messages, stickers, photos, links, or calls; it does not simulate human activity or implement daily message/call quotas. Each reminder asks the operator to inspect session status and API health manually.

## Install

1. Zip the contents of this directory so `manifest.json` is at the ZIP root (not inside an extra parent folder).
2. In the OpenWA dashboard, open **Plugins** and install the ZIP, or use the authenticated `POST /plugins/install` endpoint with a multipart field named `file`.
3. Enable `wa-session-qa`.
4. Check the OpenWA application logs for window-start/window-end reminders and the plugin health endpoint for status.

No environment variables or additional npm packages are required.

## Configuration

- `timeZone`: IANA time zone; default `Asia/Jakarta`.
- `pollIntervalSeconds`: schedule polling interval, clamped to 10–300 seconds; default 30.
- `windows`: list of `{ name, start, end }` entries using 24-hour `HH:mm` strings.

## Development notes

- CommonJS entry point exports a default class, matching the OpenWA plugin loader contract.
- No plugin capabilities or permissions are requested. Runtime effects are limited to in-process timers and plugin logs.
