# Voice message transcriber for WhatsApp Web

**English** · [Deutsch](README.de.md)

<img src="docs/banner.png" alt="Read voice messages instead of listening: a Chrome extension for WhatsApp Web" width="100%">

A Chrome extension (Manifest V3) that transcribes voice messages in WhatsApp Web with one click. It uses your own API key with OpenAI, another OpenAI-compatible Whisper service, or a local Whisper model on your computer. The text appears right under the message, or as a structured summary if you prefer.

- **One click per message:** only the voice message you pick is sent, and it is never played.
- **Your own service:** OpenAI, a local Whisper server (localhost, no API key) or any custom URL. There is no extension server in between.
- **Summarize:** a second button sums the message up in one or two sentences and lists points, tasks and dates. It uses the same service (`/chat/completions`).
- **Spoken language stays:** the language is detected automatically, nothing is translated.
- **Fallback:** saved audio files can be transcribed from the extension icon.
- **English and German:** the interface follows the browser language. German for `de-*`, English for everything else.

> Unofficial project, not affiliated with WhatsApp or Meta. The extension relies on internal interfaces of WhatsApp Web, so any WhatsApp update can break it. [Troubleshooting](#troubleshooting-audio-access-in-whatsapp-web) explains how to check and fix that.

## Installation

Requirements: Chrome 116 or later and [Bun](https://bun.sh).

```bash
bun install
bun run build
```

1. Open `chrome://extensions` in Chrome and turn on **Developer mode** in the top right corner.
2. Choose **Load unpacked** and select the `dist/` folder.
3. The settings open automatically after installation. Later you reach them from the extension icon → **Settings**.

For the Chrome Web Store: `bun run package` builds the extension and packs it as `transcribe-wa-web-<version>.zip`.

After a code change, run `bun run build`, reload the extension on `chrome://extensions`, then reload WhatsApp Web. `bun run dev` starts a watcher that rebuilds on every change.

## API settings

| Field | Meaning |
|---|---|
| **Service** | **OpenAI**, **Local server (localhost)** or **Custom URL**. The choice fills in the base URL and model ID. |
| **Base URL** | The provider's full API prefix. `https://` is required; `http://` only works for `localhost` and `127.0.0.1`. Requests go to `{Base URL}/audio/transcriptions`. A trailing `/` is ignored. |
| **API key** | Sent as `Authorization: Bearer …`. Optional for a local server. A saved key only applies to the host it was entered for. |
| **Model ID** | The transcription model. Depends on the provider; the suggestion list shows common IDs. |
| **Model for summaries** | Chat model for **Summarize**, sent to `{Base URL}/chat/completions`. Leave it empty if the service offers no chat models. |

**Quick start with OpenAI:** choose **OpenAI**, enter an API key from [platform.openai.com/api-keys](https://platform.openai.com/api-keys) and save. `whisper-1` is prefilled for transcription and `gpt-6-luna` for summaries. OpenAI shuts `whisper-1` down on February 26, 2027; its successor is `gpt-transcribe` (as of December 2026, see [Deprecations](https://developers.openai.com/api/docs/deprecations)).

### Local Whisper model

With a local OpenAI-compatible server, audio never leaves your computer and there are no API costs. The integration is tested against a stand-in server. An example with [Speaches](https://speaches.ai) and Docker:

```bash
docker run --rm --detach --publish 8000:8000 --name speaches \
  --volume hf-hub-cache:/home/ubuntu/.cache/huggingface/hub \
  ghcr.io/speaches-ai/speaches:latest-cpu

# Download a model once
SPEACHES_BASE_URL=http://localhost:8000 uvx speaches-cli model download Systran/faster-whisper-small
```

Speaches only transcribes. For summaries, the local server also needs a chat endpoint `/chat/completions` under the same base URL, such as [LocalAI](https://localai.io). Otherwise leave **Model for summaries** empty.

Then choose **Local server (localhost)** in the settings. Base URL `http://localhost:8000/v1` and model ID `Systran/faster-whisper-small` are prefilled, and the API key stays empty. If the server runs on another port, change it in the base URL. Larger models such as `Systran/faster-whisper-large-v3` are more accurate but slower. On slow machines, raise the **Timeout** under **Advanced**.

### Other providers

Choose **Custom URL** (check the model IDs with your provider):

| Provider | Base URL | Model ID |
|---|---|---|
| Groq | `https://api.groq.com/openai/v1` | `whisper-large-v3` |
| Your own server (e.g. Speaches behind HTTPS) | `https://whisper.example.com/v1` | depends on the server |

### Saving, access and testing

When you **save**, the page shows which host receives the audio files, and Chrome asks for access to exactly that host. Without it, transcription is not possible. If access is missing later, **Grant access** asks again. When you switch hosts, the extension removes access to the old one.

**Test connection** sends one second of silence to the service. That checks URL, API key, model and access without sending real audio. If a model for summaries is set, a short test sentence goes to `/chat/completions` as well.

Under **Advanced**:

- **Upload format:** by default the original file from WhatsApp (Ogg/Opus). If the service rejects Ogg, the message offers **Send as WAV**, and the extension converts the file to WAV locally (16 kHz mono, without playing it). With the **WAV** setting this always happens.
- **Max. file size:** 25 MB by default, OpenAI's limit. Larger files are rejected before upload.
- **Timeout:** 120 s by default.

You can replace the API key at any time by entering a new one, or remove it with **Delete API key**.

## Usage

1. Open `web.whatsapp.com`. **Transcribe** and **Summarize** appear under every voice message.
2. One click processes exactly that message. Meanwhile it shows **Transcribing…** or **Summarizing…**.
3. The text appears under the message in the spoken language. **Copy** puts it on the clipboard.
4. **Summarize** shows a short summary with points, tasks and dates. **Transcript** reveals the full text below it. If a transcript already exists, only the text is summarized; the audio is not sent again.
5. Errors show up in the same place with a matching action, such as **Check API key**, **Try again**, **Send as WAV** or **Grant access**.

Transcripts only stay in memory until WhatsApp Web is reloaded.

## Troubleshooting: audio access in WhatsApp Web

Fetching the audio file relies on internal modules of WhatsApp Web, which can change with updates. If no button appears or a message can't be fetched, check access with a voice message of your own:

1. Send yourself a short voice message, for example in the chat with yourself or with a test contact.
2. Open the developer tools in WhatsApp Web (`⌥⌘I`), tab **Console**, and filter by `[WVT]`.
3. Click **Transcribe** **without** playing the message first. Nothing should be audible.
   Opening the chat should already log `[WVT] … messages checked: N voice …`. If it says 0 although the chat contains voice messages, the extension can't find them in WhatsApp's message store.
4. Expect `[WVT] audio retrieved via download-manager (… bytes)`, `via cached-media-blob` or `via direct-decrypt`. With the last one, the extension downloads the encrypted file from WhatsApp's media server (`mmg.whatsapp.net`) itself, decrypts it in the browser and checks it against the message's checksums. The transcript must then appear under the right message.
5. Repeat with a second voice message with different content. Each text must belong to its own message.

If a file can't be fetched reliably, the extension says so at the message. The console then shows `[WVT] audio retrieval failed: …` with a reason for each retrieval path. The manual fallback (below) helps in that case. Fixes belong in `src/whatsapp/`.

## Manual fallback

If a message can't be fetched directly:

1. Save the audio file another way, for example on your phone via **Share → Save** or by exporting the chat.
2. Click the extension icon in Chrome. Optionally choose **Open in a tab**; that is safer for longer files, because the popup closes when you click elsewhere.
3. Pick the file or drop it into the field, then click **Transcribe**. The result appears in the extension, with **Copy**.

Every format the service accepts works, such as `.ogg`, `.opus`, `.m4a`, `.mp3`, `.wav` and `.webm`.

## Privacy

The full privacy policy is in [PRIVACY.md](PRIVACY.md) (German, like the published version on [pm-michalik.de](https://www.pm-michalik.de/privacy/transcribe-wa-web)).

- Only the audio file you explicitly choose is sent, and only to the configured HTTPS host or the local server on `localhost`. **Summarize** also sends the transcript to the same host.
- The extension gets the audio file through WhatsApp Web itself. If WhatsApp doesn't hand it over, the extension downloads the encrypted file from WhatsApp's media server (`mmg.whatsapp.net`), as WhatsApp Web does, decrypts it in the browser and checks it against the message's checksums.
- Only the extension's service worker reads the API key. It lives in the IndexedDB of the extension origin (`chrome-extension://…`). Content scripts on WhatsApp Web run in the page's origin and can't reach it; `chrome.storage.local` would be readable for them.
- Audio and transcripts are only held in memory, never stored and never logged. The console only shows size and retrieval path.
- Transcripts are rendered as plain text (`textContent`) in their own shadow DOM. Summaries go through a small Markdown renderer of its own (`shared/markdown.ts`) that only creates DOM elements with `textContent`. HTML in the answer stays visible text, and links appear without a target.

## Architecture

```
src/
  background/service-worker.ts  API calls, configuration and access checks, duplicate upload guard
  content/                      UI under voice messages (index.ts, ui.ts), state per message (controller.ts)
  whatsapp/                     EVERYTHING WhatsApp-specific:
    dom.ts                        selectors (message rows, data-id, mount point)
    page-bridge.ts                runs in the page context, gets the audio via WhatsApp's message store
    media-crypto.ts               decrypts media files from WhatsApp's media server (fallback when WhatsApp's helpers return nothing)
    audio-source.ts               interface for the rest of the extension
  shared/                       Whisper and chat client (whisper.ts, summarize.ts, http.ts), Markdown renderer,
                                errors and messages, settings, WAV conversion, key storage, i18n
  options/, popup/              settings and manual fallback
  static/_locales/              manifest name and description, English and German
```

All interface text lives in `src/shared/i18n.ts`, in German and English. If an English translation is missing, `bun run typecheck` fails. Settings and fallback use the fonts DM Serif Display, Instrument Sans and Fragment Mono (SIL Open Font License). They ship with the extension and are never loaded from the network.

Matching and concurrency: every state is keyed by the WhatsApp message ID (`data-id`), not by DOM nodes. Re-rendered rows, chat switches and lazily loaded messages therefore always find their own state. At most one request runs per message, and the service worker also blocks duplicate uploads per tab and message.

If WhatsApp Web changes its markup or internal modules, only `src/whatsapp/` is affected.

## Development and tests

```bash
bun run typecheck   # TypeScript strict
bun run test        # unit tests: Whisper client, error mapping, settings, WAV, state logic, i18n, media decryption
bun run test:e2e    # build and end-to-end test in Chromium
```

The end-to-end test loads `dist/` into Chromium. It serves a stand-in page at `https://web.whatsapp.com`, with message rows and mocked internal modules, and starts a mock Whisper server over HTTPS. It covers: two messages transcribed separately including copy, double click, switching chats during processing, re-rendered messages, unavailable audio, rate limit, unsupported format including WAV conversion, timeout, invalid API key, missing access, missing configuration, the manual fallback, a local server over `http://localhost` without an API key, summaries including Markdown rendering and HTML injection, the settings page including the service choice, and complete translation of the pages. Expected texts come from the same dictionary as the extension, so the test runs in both languages.

It needs `ffmpeg` for the test audio and `openssl` for the test certificate. Playwright uses its own Chromium (`bunx playwright install chromium`), or point it at an existing one: `CHROMIUM_PATH=/path/to/Chromium bun run test:e2e`. More variables: `E2E_LANG=en` or `E2E_LANG=de` forces the interface language (on macOS through the test browser's `AppleLanguages` setting, which is removed afterwards), `HEADED=1` for a visible window, `DEBUG=1` for console output, `SCREENSHOTS=<folder>` for screenshots.

The end-to-end test doesn't replace a real test with the live WhatsApp Web (see [Troubleshooting](#troubleshooting-audio-access-in-whatsapp-web)).

## Contributing

Issues and pull requests are welcome. If a WhatsApp update breaks the extension, these help most:

- the `[WVT]` lines from the WhatsApp Web console,
- a description of what changed in the markup or the internal modules.

Please don't attach screenshots with real chat content, phone numbers or profile pictures. Changes to WhatsApp specifics belong in `src/whatsapp/`. Before opening a pull request, run `bun run typecheck`, `bun run test` and `bun run test:e2e`.

## License

[MIT](LICENSE) © 2026 Philipp Michalik
