# Sprachnachrichten transkribieren für WhatsApp Web

<img src="docs/banner.png" alt="Sprachnachrichten lesen statt anhören: Chrome-Erweiterung für WhatsApp Web" width="100%">

Chrome-Erweiterung (Manifest V3). Sie transkribiert Sprachnachrichten in WhatsApp Web mit einem Klick, über Ihren eigenen API-Key bei OpenAI oder einem anderen OpenAI-kompatiblen Whisper-Dienst. Der Text erscheint direkt unter der Nachricht.

<img src="docs/screenshot-button.png" alt="Sprachnachricht in WhatsApp Web mit dem Button „Transkribieren“ darunter" width="380">

- **Ein Klick pro Nachricht:** Nur die ausgewählte Sprachnachricht wird gesendet, und das ohne Abspielen.
- **Eigener Dienst:** Base URL, API-Key und Modell legen Sie selbst fest. Es gibt keinen Server der Erweiterung dazwischen.
- **Gesprochene Sprache bleibt:** Die Sprache wird automatisch erkannt, es wird nicht übersetzt.
- **Rückfallweg:** Gespeicherte Audiodateien lassen sich über das Erweiterungssymbol transkribieren.

> Inoffizielles Projekt, nicht mit WhatsApp oder Meta verbunden. Die Erweiterung nutzt interne Schnittstellen von WhatsApp Web. Ein WhatsApp-Update kann sie jederzeit brechen. Wie man das prüft und behebt, steht unter [Fehlersuche](#fehlersuche-audiozugriff-in-whatsapp-web-prüfen).

## Installation

Voraussetzungen: Chrome ab Version 116 und [Bun](https://bun.sh).

```bash
bun install
bun run build
```

1. In Chrome `chrome://extensions` öffnen und oben rechts den **Entwicklermodus** einschalten.
2. **Entpackte Erweiterung laden** wählen und den Ordner `dist/` auswählen.
3. Nach der Installation öffnen sich die Einstellungen automatisch. Später erreichen Sie sie über das Erweiterungssymbol → **Einstellungen**.

Nach einer Codeänderung: `bun run build` ausführen und die Erweiterung unter `chrome://extensions` neu laden. Danach WhatsApp Web neu laden. Mit `bun run dev` baut ein Watcher bei jeder Änderung neu.

## API-Einstellungen

| Feld | Bedeutung |
|---|---|
| **Base URL** | Vollständiger API-Präfix des Anbieters, nur `https://`. Gesendet wird an `{Base URL}/audio/transcriptions`. Ein abschließender `/` wird ignoriert. |
| **API-Key** | Wird als `Authorization: Bearer …` gesendet. |
| **Modell-ID** | Hängt vom Anbieter ab. |

**Schnellstart mit OpenAI:** Base URL `https://api.openai.com/v1`, API-Key von [platform.openai.com/api-keys](https://platform.openai.com/api-keys), Modell-ID `whisper-1`. Alternativ funktionieren `gpt-4o-mini-transcribe` und `gpt-4o-transcribe`.

Weitere Beispiele (Modell-IDs bitte beim Anbieter prüfen):

| Anbieter | Base URL | Modell-ID |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `whisper-1` |
| Groq | `https://api.groq.com/openai/v1` | `whisper-large-v3` |
| Eigener Server (z. B. faster-whisper mit OpenAI-API) | `https://whisper.example.com/v1` | je nach Server |

Beim **Speichern** zeigt die Seite, an welchen Host die Audiodateien gehen. Chrome fragt dann den Zugriff auf genau diesen Host an. Ohne diese Freigabe ist keine Transkription möglich. Fehlt die Freigabe später, lässt sie sich über **Zugriff freigeben** nachholen. Wechseln Sie den Host, entfernt die Erweiterung die alte Freigabe.

**Verbindung testen** sendet eine Sekunde Stille an den Dienst. So lassen sich URL, API-Key, Modell und Freigabe prüfen, ohne echte Audiodaten zu senden.

Unter **Erweitert**:

- **Upload-Format:** Standard ist das Original aus WhatsApp (Ogg/Opus). Lehnt der Dienst Ogg ab, zeigt die Nachricht **„Als WAV senden“**. Die Erweiterung wandelt die Datei dann lokal in WAV um (16 kHz mono, ohne Abspielen). Mit der Einstellung **WAV** passiert das immer.
- **Max. Dateigröße:** Standard 25 MB, das Limit von OpenAI. Größere Dateien werden vor dem Upload abgelehnt.
- **Zeitlimit:** Standard 120 s.

Den API-Key können Sie jederzeit durch Eingabe eines neuen Keys ersetzen oder über **API-Key löschen** entfernen.

## Bedienung

1. `web.whatsapp.com` öffnen. Unter jeder Sprachnachricht erscheint **„Transkribieren“**.
2. Ein Klick verarbeitet genau diese Nachricht. Währenddessen steht dort **„Wird transkribiert …“**.
3. Der Text erscheint unter der Nachricht in der gesprochenen Sprache. **„Kopieren“** übernimmt ihn in die Zwischenablage.
4. Bei Fehlern steht an derselben Stelle eine Meldung mit passender Aktion, zum Beispiel **„API-Key prüfen“**, **„Erneut versuchen“**, **„Als WAV senden“** oder **„Zugriff freigeben“**.

Transkripte bleiben nur bis zum Neuladen von WhatsApp Web im Speicher.

## Fehlersuche: Audiozugriff in WhatsApp Web prüfen

Der Zugriff auf die Audiodatei nutzt interne Module von WhatsApp Web. Diese können sich mit Updates ändern. Erscheint kein Button oder lässt sich eine Nachricht nicht abrufen, prüfen Sie den Zugriff mit einer eigenen Test-Sprachnachricht:

1. Senden Sie sich selbst eine kurze Sprachnachricht, etwa über den Chat „Du“ oder einen Testkontakt.
2. Öffnen Sie in WhatsApp Web die Entwicklertools (`⌥⌘I`), Tab **Console**, und filtern Sie nach `[WVT]`.
3. Klicken Sie **„Transkribieren“**, **ohne** die Nachricht vorher abzuspielen. Es darf nichts hörbar sein.
   Schon beim Öffnen des Chats sollte `[WVT] … Nachrichten geprüft: N Sprachnachricht(en) …` erscheinen. Steht dort 0, obwohl der Chat Sprachnachrichten enthält, findet die Erweiterung die Nachrichten nicht in WhatsApps Speicher.
4. Erwartet wird `[WVT] audio retrieved via download-manager (… bytes)` oder `via cached-media-blob`. Danach muss das Transkript unter der richtigen Nachricht stehen.
5. Wiederholen Sie das mit einer zweiten, inhaltlich anderen Sprachnachricht. Beide Texte müssen zur jeweiligen Nachricht gehören.

Ist die Datei nicht eindeutig abrufbar, meldet die Erweiterung das an der Nachricht. In der Konsole steht dann `[WVT] audio retrieval failed …` mit dem Grund. In diesem Fall hilft der manuelle Rückfallweg (unten). Die Anpassung gehört in `src/whatsapp/`.

## Manueller Rückfallweg

Wenn sich eine Nachricht nicht direkt abrufen lässt:

1. Die Audiodatei anderweitig speichern, etwa auf dem Smartphone über **Teilen → Speichern** oder per Export.
2. In Chrome das Erweiterungssymbol anklicken. Optional **In eigenem Tab öffnen** wählen. Das ist bei längeren Dateien sicherer, weil sich das Popup beim Wegklicken schließt.
3. Datei auswählen oder in das Feld ziehen, dann **Transkribieren** klicken. Das Ergebnis erscheint in der Erweiterung, mit **Kopieren**.

Unterstützt werden alle Formate, die der Dienst annimmt, etwa `.ogg`, `.opus`, `.m4a`, `.mp3`, `.wav` und `.webm`.

## Datenschutz

- Gesendet wird nur die Audiodatei, die Sie ausdrücklich auswählen, und nur an den eingestellten HTTPS-Host.
- Den API-Key liest ausschließlich der Service Worker der Erweiterung. Er liegt in der IndexedDB des Erweiterungs-Origins (`chrome-extension://…`). Content Scripts auf WhatsApp Web laufen im Origin der Seite und kommen an ihn nicht heran. `chrome.storage.local` wäre für Content Scripts lesbar.
- Audiodaten und Transkripte werden nur im Arbeitsspeicher gehalten, nicht gespeichert und nicht geloggt. Die Konsole zeigt nur Größe und Abrufweg.
- Transkripte werden als reiner Text gerendert (`textContent`), in einem eigenen Shadow DOM.

## Aufbau

```
src/
  background/service-worker.ts  API-Aufruf, Konfigurations- und Freigabeprüfung, Doppel-Upload-Sperre
  content/                      UI unter Sprachnachrichten (index.ts, ui.ts), Zustand pro Nachricht (controller.ts)
  whatsapp/                     ALLES WhatsApp-Spezifische:
    dom.ts                        Selektoren (Nachrichtenzeilen, data-id, Einhängepunkt)
    page-bridge.ts                läuft im Seitenkontext, holt das Audio über WhatsApps Nachrichtenspeicher
    audio-source.ts               Schnittstelle für den Rest der Erweiterung
  shared/                       Whisper-Client, Fehler/Meldungen, Einstellungen, WAV-Umwandlung, Schlüsselablage
  options/, popup/              Einstellungen und manueller Rückfallweg
```

Zuordnung und Nebenläufigkeit: Jeder Zustand ist an die WhatsApp-Nachrichten-ID gebunden (`data-id`), nicht an DOM-Knoten. Neu gerenderte Zeilen, Chatwechsel und nachgeladene Nachrichten finden so immer ihren eigenen Zustand. Pro Nachricht läuft höchstens eine Anfrage. Der Service Worker sperrt doppelte Uploads zusätzlich pro Tab und Nachricht.

Ändert WhatsApp Web sein Markup oder seine internen Module, betrifft das nur `src/whatsapp/`.

## Entwicklung und Tests

```bash
bun run typecheck   # TypeScript strict
bun run test        # Unit-Tests: Whisper-Client, Fehlerzuordnung, Einstellungen, WAV, Zustandslogik
bun run test:e2e    # Build und End-to-End-Test in Chromium
```

Der End-to-End-Test lädt `dist/` in Chromium. Er stellt unter `https://web.whatsapp.com` eine nachgebaute Testseite bereit, mit Nachrichtenzeilen und nachgebildeten internen Modulen, und startet einen Mock-Whisper-Server über HTTPS. Geprüft werden: zwei Nachrichten einzeln samt Kopieren, Doppelklick, Chatwechsel während der Verarbeitung, neu gerenderte Nachrichten, nicht abrufbares Audio, Rate-Limit, nicht unterstütztes Format samt WAV-Umwandlung, Zeitüberschreitung, ungültiger API-Key, fehlende Freigabe, fehlende Konfiguration, der manuelle Rückfallweg und die Einstellungsseite.

Benötigt werden `ffmpeg` für die Testaudios und `openssl` für das Testzertifikat. Playwright nutzt seinen eigenen Chromium (`bunx playwright install chromium`). Alternativ geben Sie einen vorhandenen Chromium an: `CHROMIUM_PATH=/pfad/zu/Chromium bun run test:e2e`. Weitere Variablen: `HEADED=1` für ein sichtbares Fenster, `DEBUG=1` für Konsolenausgaben, `SCREENSHOTS=<ordner>` für Screenshots.

Der End-to-End-Test ersetzt nicht den Praxistest mit dem echten WhatsApp Web (siehe [Fehlersuche](#fehlersuche-audiozugriff-in-whatsapp-web-prüfen)).

## Mitwirken

Issues und Pull Requests sind willkommen. Bricht ein WhatsApp-Update die Erweiterung, hilft am meisten:

- die `[WVT]`-Zeilen aus der Konsole von WhatsApp Web,
- eine Beschreibung, was sich am Markup oder an den internen Modulen geändert hat.

Bitte keine Screenshots mit echten Chatinhalten, Telefonnummern oder Profilbildern anhängen. Änderungen an WhatsApp-Spezifika gehören nach `src/whatsapp/`. Vor einem Pull Request bitte `bun run typecheck`, `bun run test` und `bun run test:e2e` ausführen.

## Lizenz

[MIT](LICENSE) © 2026 Philipp Michalik
