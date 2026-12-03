# CLAUDE.md

Chrome extension (MV3, TypeScript, Bun) that transcribes WhatsApp Web voice messages via a user-configured OpenAI-compatible Whisper API. User-facing text is German and English (setting `language`: `auto` follows the browser, `de*` → German, else English).

## Commands

- `bun run build`: bundle `src/` into `dist/` (load `dist/` unpacked in Chrome)
- `bun run typecheck`, `bun run test` (unit), `bun run test:e2e` (Playwright, needs ffmpeg + openssl; `CHROMIUM_PATH` optional, `E2E_LANG=en|de` forces the UI language)
- `bun run icons`: regenerate PNG icons
- `bun run capture-ui <dir>`: record the real UI (EN/DE, invented data) for README banners and store images in `docs/`; the brand frames live outside this repo

## Architecture rules

- **All WhatsApp-specific code lives in `src/whatsapp/`** (DOM selectors in `dom.ts`, internal module access in `page-bridge.ts`, which runs in the MAIN world). Nothing outside that folder may touch WhatsApp internals or selectors.
- Current WhatsApp Web (checked Dec 2026): `data-id` holds only the bare message id (matched against `msg.id.id`; confirm on the live site), voice bubbles have no icon/aria hints, and internals must be loaded via `window.require` (`importNamespace` wraps exports in `{ default }`). Voice detection therefore goes through the bridge (message type `ptt`/`audio`), resolved within the active chat.
- State is keyed by WhatsApp message id (`data-id`), never by DOM node. `TranscriptionController` allows max. one in-flight request per id; the service worker dedupes again per tab+id.
- Only the service worker reads the API key and calls the API. The key is stored in extension-origin IndexedDB (`shared/secret-store.ts`), **not** in `chrome.storage.local`, because content scripts can read storage.local and `setAccessLevel` is unavailable for local in current Chrome.
- Settings (`shared/settings.ts`, schema v2): `connections` per provider (`openai`, `openrouter`, `local`, `custom`: base URL + key) are separate from the model choice: `transcription {provider, model}` and `summary {provider | "off", model}`. `sanitizeSettings` migrates the flat 0.4 shape. Keys are stored per provider as `apiKey:<provider>`; the legacy `apiKey` entry is removed on save. Host access is requested for `requiredHostPatterns()` (transcription host + summary host).
- The content script can't read `chrome.storage.local` reliably, so it asks the service worker for the UI language (`uiLanguage` message) before rendering.
- Base URLs must be `https://`, except `http://localhost` and `http://127.0.0.1` (local Whisper servers, no API key required, no `Authorization` header sent). The loopback list in `shared/settings.ts` must match the http entries in the manifest's `optional_host_permissions`; a unit test checks this. A stored API key is only reused for the host it was saved for.
- Never throw at service-worker top level: listeners registered after a throw are lost.
- Summaries are model output derived from untrusted chat content: render them only through `shared/markdown.ts` (DOM nodes + `textContent`, no links, no raw HTML). Never use `innerHTML` for them. A summary reuses the stored transcript; never upload the audio again for it.
- Render provider/transcript text only via `textContent`. Do not log audio, transcripts or message ids (they contain phone numbers).
- Content scripts are bundled as IIFE (classic scripts); the service worker is ESM.
- Errors cross contexts as plain `ErrorInfo`; user text + action come from `describeError()` in `shared/errors.ts`.
- Every user-facing string goes through `t()` in `shared/i18n.ts`, in both `de` and `en` (the typecheck enforces complete `en`). Static page markup uses `data-i18n` attributes. Manifest strings live in `static/_locales/`. German UI and German docs address the user with "du". Console logs are English and never contain personal data.
- Options page and popup look like a calm app UI (`static/pages.css`): system font, soft gray background, white rounded cards with hairline rows, pill buttons, one dark primary action, light and dark mode via tokens. No web fonts, nothing loads remotely. Settings patterns: connections as expandable rows with a status badge, model choice as one row per task. The in-WhatsApp UI keeps WhatsApp's own look.

## Not verifiable in CI

The e2e test uses a stand-in WhatsApp page. Whether `page-bridge.ts` works against the live WhatsApp Web must be checked manually (README, "Fehlersuche").
