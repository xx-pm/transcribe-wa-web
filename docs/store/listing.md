# Chrome Web Store listing

Texts for the developer dashboard, in English (default language, from `default_locale: "en"`) and German (add it as a second language on the **Store listing** tab). Name and summary come from `src/static/_locales/*/messages.json`; the store reads them from the uploaded ZIP and they can't be edited in the dashboard.

Version: 0.5.1. Build the ZIP with `bun run package`.

## Store listing tab

| Field | Value |
|---|---|
| Category | Communication |
| Language | English (default), German |
| Store icon | `docs/store/store-icon-128.png` |
| Screenshots (1280 × 800) | `docs/store/en/screenshot-1.png` to `-5.png`; German listing: `docs/store/de/` |
| Small promo tile (440 × 280) | `docs/store/en/promo-small-440x280.png` |
| Marquee promo tile (1400 × 560) | `docs/store/en/promo-marquee-1400x560.png` |
| Homepage URL | https://www.pm-michalik.de/tools |
| Support URL | https://github.com/xx-pm/transcribe-wa-web/issues |

The images show the real interface of 0.5.0 with invented messages and fake keys. `bun run capture-ui <dir>` records the interface in both languages; the brand frames around it are maintained outside this repository.

### English

**Name** (from the manifest): Voice message transcriber for WhatsApp Web

**Summary** (from the manifest, at most 132 characters): Transcribes and summarizes selected voice messages in WhatsApp Web with a Whisper service you configure yourself.

**Description:**

```
Read voice messages instead of listening to them.

The extension adds two buttons under every voice message in WhatsApp Web:

• Transcribe: the spoken text appears right under the message, in the language it was spoken in.
• Summarize: one or two sentences plus the points, tasks and dates in the message.

You choose the service:

• OpenAI or OpenRouter with your own API key
• a local Whisper server on your computer (for example Speaches), so audio never leaves your machine
• any other OpenAI-compatible service, such as Groq

Transcription and summaries can use different services, for example a local server for the audio and OpenRouter for the summary.

Privacy first:

• Only the voice message you click is sent, and only to the service you configured. There is no server of ours in between.
• Messages are never played back and never stored. Transcripts and summaries stay in memory until you reload the page.
• Your API key stays in your Chrome profile and only goes to the host you entered it for.
• Open source under the MIT license: https://github.com/xx-pm/transcribe-wa-web

More features:

• Copy transcripts and summaries with one click.
• If a service rejects WhatsApp's Ogg/Opus format, the extension converts the file to WAV locally.
• Fallback: transcribe a saved audio file from the extension icon.
• Interface in English and German, following the browser or set in the settings.

Unofficial project, not affiliated with WhatsApp or Meta. A WhatsApp Web update can break the extension at any time; fixes are published on GitHub.
```

### German

**Name** (aus dem Manifest): Sprachnachrichten transkribieren für WhatsApp Web

**Zusammenfassung** (aus dem Manifest, höchstens 132 Zeichen): Transkribiert und fasst ausgewählte Sprachnachrichten in WhatsApp Web zusammen, mit einem selbst konfigurierten Whisper-Dienst.

**Beschreibung:**

```
Sprachnachrichten lesen statt anhören.

Die Erweiterung zeigt unter jeder Sprachnachricht in WhatsApp Web zwei Buttons:

• Transkribieren: Der gesprochene Text erscheint direkt unter der Nachricht, in der Sprache, in der gesprochen wurde.
• Zusammenfassen: ein, zwei Sätze und dazu die Punkte, Aufgaben und Termine aus der Nachricht.

Den Dienst wählst du selbst:

• OpenAI oder OpenRouter mit deinem eigenen API-Key
• einen lokalen Whisper-Server auf deinem Rechner (etwa Speaches), dann verlässt das Audio deinen Rechner nicht
• einen anderen OpenAI-kompatiblen Dienst, etwa Groq

Transkription und Zusammenfassung können über verschiedene Dienste laufen, etwa ein lokaler Server für das Audio und OpenRouter für die Zusammenfassung.

Datenschutz zuerst:

• Gesendet wird nur die Sprachnachricht, die du anklickst, und nur an den eingestellten Dienst. Es gibt keinen Server der Erweiterung dazwischen.
• Nachrichten werden nicht abgespielt und nicht gespeichert. Transkripte und Zusammenfassungen bleiben nur bis zum Neuladen der Seite im Arbeitsspeicher.
• Dein API-Key bleibt in deinem Chrome-Profil und geht nur an den Host, für den du ihn eingegeben hast.
• Open Source unter MIT-Lizenz: https://github.com/xx-pm/transcribe-wa-web

Außerdem:

• Transkripte und Zusammenfassungen mit einem Klick kopieren.
• Lehnt ein Dienst WhatsApps Format Ogg/Opus ab, wandelt die Erweiterung die Datei lokal in WAV um.
• Rückfallweg: gespeicherte Audiodateien über das Erweiterungssymbol transkribieren.
• Oberfläche auf Deutsch und Englisch, nach Browsersprache oder in den Einstellungen gewählt.

Inoffizielles Projekt, nicht mit WhatsApp oder Meta verbunden. Ein Update von WhatsApp Web kann die Erweiterung jederzeit brechen; Korrekturen erscheinen auf GitHub.
```

## Privacy practices tab

The dashboard takes these texts in one language. English is used here.

**Single purpose:**

```
Transcribe and summarize voice messages in WhatsApp Web that the user selects, using a speech-to-text service the user configures (OpenAI, OpenRouter, another OpenAI-compatible service or a local server).
```

**Permission justification, `storage`:**

```
Stores the user's settings locally: base URLs, the chosen services and model IDs for transcription and summaries, interface language, upload format, maximum file size and timeout. Nothing is synced or sent to the developer.
```

**Permission justification, host permissions** (content script on `web.whatsapp.com`, optional access to `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`):

```
The content script on web.whatsapp.com shows the Transcribe and Summarize buttons under voice messages and, after the user clicks one, fetches the audio of exactly that message. The optional host access is requested only for the API hosts the user chooses in the settings: the transcription host for the audio and, if summaries use a different service, that host for the transcript. It is broad because users choose their own services; access to a host that is no longer used is removed. http:// is only allowed for localhost and 127.0.0.1, for a Whisper server on the user's own computer.
```

**Remote code:** No, I am not using remote code. All JavaScript ships in the package.

**Data usage**, check:

- **Personal communications:** the selected voice message and its transcript are sent to the services the user configured.
- **Authentication information:** the user's API key is stored locally and sent only to the service it was entered for.

Leave everything else unchecked, then confirm all three statements:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://www.pm-michalik.de/de/privacy/transcribe-wa-web

## Account tab

Contact email: hello@pm-michalik.de (must be verified once in the dashboard).
