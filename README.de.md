# Sprachnachrichten transkribieren für WhatsApp Web

[English](README.md) · **Deutsch**

<img src="docs/banner.de.png" alt="Sprachnachrichten lesen statt anhören: Chrome-Erweiterung für WhatsApp Web" width="100%">

Chrome-Erweiterung (Manifest V3). Sie transkribiert Sprachnachrichten in WhatsApp Web mit einem Klick, über deinen eigenen API-Key bei OpenAI, OpenRouter, einem anderen OpenAI-kompatiblen Dienst oder über ein lokales Whisper-Modell auf deinem Rechner. Der Text erscheint direkt unter der Nachricht, auf Wunsch als strukturierte Zusammenfassung.

- **Ein Klick pro Nachricht:** Nur die ausgewählte Sprachnachricht wird gesendet, und das ohne Abspielen.
- **Eigener Dienst:** OpenAI, OpenRouter, ein lokaler Whisper-Server (localhost, ohne API-Key) oder eine eigene URL. Es gibt keinen Server der Erweiterung dazwischen.
- **Zusammenfassen:** Ein zweiter Button fasst die Nachricht in ein, zwei Sätzen zusammen und listet Punkte, Aufgaben und Termine auf. Das läuft über denselben Dienst wie die Transkription oder einen anderen (`/chat/completions`).
- **Gesprochene Sprache bleibt:** Die Sprache wird automatisch erkannt, es wird nicht übersetzt.
- **Rückfallweg:** Gespeicherte Audiodateien lassen sich über das Erweiterungssymbol transkribieren.
- **Deutsch und Englisch:** Die Oberfläche folgt der Sprache des Browsers (Deutsch bei `de-*`, sonst Englisch) oder der Sprache, die du in den Einstellungen wählst.

> Inoffizielles Projekt, nicht mit WhatsApp oder Meta verbunden. Die Erweiterung nutzt interne Schnittstellen von WhatsApp Web. Ein WhatsApp-Update kann sie jederzeit brechen. Wie man das prüft und behebt, steht unter [Fehlersuche](#fehlersuche-audiozugriff-in-whatsapp-web-prüfen).

## Installation

Installiere die Erweiterung aus dem [Chrome Web Store](https://chromewebstore.google.com/detail/hjhkdnpkjjfjaaajgkdcoglodhmdehmn). Nach der Installation öffnen sich die Einstellungen automatisch. Später erreichst du sie über das Erweiterungssymbol → **Einstellungen**.

### Aus dem Quellcode

Voraussetzungen: Chrome ab Version 116 und [Bun](https://bun.sh).

```bash
bun install
bun run build
```

1. In Chrome `chrome://extensions` öffnen und oben rechts den **Entwicklermodus** einschalten.
2. **Entpackte Erweiterung laden** wählen und den Ordner `dist/` auswählen.
3. Nach der Installation öffnen sich die Einstellungen automatisch. Später erreichst du sie über das Erweiterungssymbol → **Einstellungen**.

Für den Chrome Web Store: `bun run package` baut die Erweiterung und packt sie als `transcribe-wa-web-<version>.zip`.

Nach einer Codeänderung: `bun run build` ausführen und die Erweiterung unter `chrome://extensions` neu laden. Danach WhatsApp Web neu laden. Mit `bun run dev` baut ein Watcher bei jeder Änderung neu.

## Einstellungen

Die Einstellungsseite hat vier Teile: Zugänge, Transkription, Zusammenfassung und Sprache.

**Zugänge** sind Karten pro Dienst mit API-Key und, wo nötig, Adresse. Ausfüllen musst du nur die, die du nutzt.

| Dienst | Base URL | API-Key |
|---|---|---|
| **OpenAI** | fest: `https://api.openai.com/v1` | von [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| **OpenRouter** | fest: `https://openrouter.ai/api/v1` | von [openrouter.ai/keys](https://openrouter.ai/keys) |
| **Lokaler Server (localhost)** | `http://localhost:8000/v1`, Port bei Bedarf anpassen | optional |
| **Eigene URL** | jede OpenAI-kompatible API | je nach Anbieter |

`https://` ist Pflicht, `http://` geht nur für `localhost` und `127.0.0.1`. Ein abschließender `/` wird ignoriert. Keys werden als `Authorization: Bearer …` gesendet, und ein gespeicherter Key gilt nur für den Host, für den er eingegeben wurde.

| Abschnitt | Bedeutung |
|---|---|
| **Transkription** | Dienst und Modell-ID für **„Transkribieren“**. Gesendet wird an `{Base URL}/audio/transcriptions`. Die Vorschlagsliste zeigt gängige IDs. |
| **Zusammenfassung** | Dienst und Chat-Modell für **„Zusammenfassen“**, unabhängig von der Transkription, oder **Aus**. Gesendet wird an `{Base URL}/chat/completions`. |
| **Sprache** | **Wie der Browser** (Standard), **English** oder **Deutsch**. Gilt für Einstellungen, Rückfallweg und die Buttons in WhatsApp Web (dort nach dem Neuladen). Den Namen der Erweiterung legt Chrome nach der Browsersprache fest. |

Transkription und Zusammenfassung können über verschiedene Dienste laufen, etwa ein lokaler Whisper-Server für das Audio und OpenRouter für die Zusammenfassung. Der zweite Dienst bekommt dann das Transkript, nicht das Audio.

Einstellungen aus Version 0.4 werden übernommen: Der bisherige Dienst wird zu seinem Zugang, samt API-Key.

**Schnellstart mit OpenAI:** API-Key in der Karte **OpenAI** eintragen, speichern. OpenAI ist für beide Aufgaben vorausgewählt. Vorausgefüllt sind `whisper-1` für die Transkription und `gpt-6-luna` für Zusammenfassungen. OpenAI schaltet `whisper-1` am 26. Februar 2027 ab; Nachfolger ist `gpt-transcribe` (Stand: Dezember 2026, siehe [Deprecations](https://developers.openai.com/api/docs/deprecations)).

**Schnellstart mit OpenRouter:** Key von [openrouter.ai/keys](https://openrouter.ai/keys) in der Karte **OpenRouter** eintragen, unter **Transkription** und **Zusammenfassung** jeweils **OpenRouter** wählen, speichern. Vorausgefüllt sind `openai/whisper-large-v3-turbo` und `openai/gpt-6-luna`. Ob WhatsApps Ogg/Opus-Format angenommen wird, hängt vom Modell hinter OpenRouter ab; sonst hilft **„Als WAV senden“** oder das Upload-Format **WAV**.

### Lokales Whisper-Modell

Mit einem lokalen, OpenAI-kompatiblen Server verlässt das Audio deinen Rechner nicht, und es fallen keine API-Kosten an. Getestet ist das Zusammenspiel gegen einen nachgebauten Server. Ein Beispiel mit [Speaches](https://speaches.ai) und Docker:

```bash
docker run --rm --detach --publish 8000:8000 --name speaches \
  --volume hf-hub-cache:/home/ubuntu/.cache/huggingface/hub \
  ghcr.io/speaches-ai/speaches:latest-cpu

# Modell einmalig herunterladen
SPEACHES_BASE_URL=http://localhost:8000 uvx speaches-cli model download Systran/faster-whisper-small
```

Speaches transkribiert nur. Für Zusammenfassungen braucht der lokale Server zusätzlich einen Chat-Endpunkt `/chat/completions` unter derselben Base URL, etwa [LocalAI](https://localai.io). Sonst unter **Zusammenfassung** einen anderen Dienst oder **Aus** wählen.

Danach unter **Transkription** den Dienst **Lokaler Server (localhost)** wählen. Base URL `http://localhost:8000/v1` (in der Karte des Zugangs) und Modell-ID `Systran/faster-whisper-small` sind vorausgefüllt, das API-Key-Feld bleibt leer. Läuft der Server auf einem anderen Port, passe ihn in der Base URL an. Größere Modelle wie `Systran/faster-whisper-large-v3` erkennen genauer, brauchen aber mehr Zeit. Bei langsamen Rechnern hilft ein höheres **Zeitlimit** unter **Erweitert**.

### Weitere Anbieter

Base URL in der Karte **Eigene URL** eintragen und unter **Transkription** **Eigene URL** wählen (Modell-IDs bitte beim Anbieter prüfen):

| Anbieter | Base URL | Modell-ID |
|---|---|---|
| Groq | `https://api.groq.com/openai/v1` | `whisper-large-v3` |
| Eigener Server (z. B. Speaches hinter HTTPS) | `https://whisper.example.com/v1` | je nach Server |

### Speichern, Freigabe und Test

Beim **Speichern** zeigt die Seite, an welchen Host die Audiodateien gehen und an welchen die Transkripte zum Zusammenfassen. Chrome fragt dann den Zugriff auf genau diese Hosts an. Ohne diese Freigabe ist keine Transkription möglich. Fehlt die Freigabe später, lässt sie sich über **Zugriff freigeben** nachholen. Wird ein Host nicht mehr genutzt, entfernt die Erweiterung seine Freigabe.

**Verbindung testen** sendet eine Sekunde Stille an den Dienst. So lassen sich URL, API-Key, Modell und Freigabe prüfen, ohne echte Audiodaten zu senden. Sind Zusammenfassungen eingeschaltet, folgt ein kurzer Testsatz an den Dienst für Zusammenfassungen.

Unter **Erweitert**:

- **Upload-Format:** Standard ist das Original aus WhatsApp (Ogg/Opus). Lehnt der Dienst Ogg ab, zeigt die Nachricht **„Als WAV senden“**. Die Erweiterung wandelt die Datei dann lokal in WAV um (16 kHz mono, ohne Abspielen). Mit der Einstellung **WAV** passiert das immer.
- **Max. Dateigröße:** Standard 25 MB, das Limit von OpenAI. Größere Dateien werden vor dem Upload abgelehnt.
- **Zeitlimit:** Standard 120 s.

Einen API-Key kannst du jederzeit durch Eingabe eines neuen Keys in seiner Karte ersetzen oder über **API-Key löschen** entfernen.

## Bedienung

1. `web.whatsapp.com` öffnen. Unter jeder Sprachnachricht erscheinen **„Transkribieren“** und **„Zusammenfassen“**.
2. Ein Klick verarbeitet genau diese Nachricht. Währenddessen steht dort **„Wird transkribiert …“** bzw. **„Wird zusammengefasst …“**.
3. Der Text erscheint unter der Nachricht in der gesprochenen Sprache. **„Kopieren“** übernimmt ihn in die Zwischenablage.
4. **„Zusammenfassen“** zeigt eine kurze Zusammenfassung mit Stichpunkten, Aufgaben und Terminen. **„Transkript“** blendet den vollständigen Text darunter ein. Liegt schon ein Transkript vor, wird nur der Text zusammengefasst, das Audio geht nicht noch einmal raus.
5. Bei Fehlern steht an derselben Stelle eine Meldung mit passender Aktion, zum Beispiel **„API-Key prüfen“**, **„Erneut versuchen“**, **„Als WAV senden“** oder **„Zugriff freigeben“**.

Transkripte bleiben nur bis zum Neuladen von WhatsApp Web im Speicher.

## Fehlersuche: Audiozugriff in WhatsApp Web prüfen

Der Zugriff auf die Audiodatei nutzt interne Module von WhatsApp Web. Diese können sich mit Updates ändern. Erscheint kein Button oder lässt sich eine Nachricht nicht abrufen, prüfe den Zugriff mit einer eigenen Test-Sprachnachricht:

1. Sende dir selbst eine kurze Sprachnachricht, etwa über den Chat „Du“ oder einen Testkontakt.
2. Öffne in WhatsApp Web die Entwicklertools (`⌥⌘I`), Tab **Console**, und filtere nach `[WVT]`.
3. Klicke **„Transkribieren“**, **ohne** die Nachricht vorher abzuspielen. Es darf nichts hörbar sein.
   Schon beim Öffnen des Chats sollte `[WVT] … messages checked: N voice …` erscheinen (die Konsole ist englisch). Steht dort 0, obwohl der Chat Sprachnachrichten enthält, findet die Erweiterung die Nachrichten nicht in WhatsApps Speicher.
4. Erwartet wird `[WVT] audio retrieved via download-manager (… bytes)`, `via cached-media-blob` oder `via direct-decrypt`. Beim letzten Weg holt die Erweiterung die verschlüsselte Datei selbst von WhatsApps Medienserver (`mmg.whatsapp.net`), entschlüsselt sie im Browser und prüft sie gegen die Prüfsummen der Nachricht. Danach muss das Transkript unter der richtigen Nachricht stehen.
5. Wiederhole das mit einer zweiten, inhaltlich anderen Sprachnachricht. Beide Texte müssen zur jeweiligen Nachricht gehören.

Ist die Datei nicht eindeutig abrufbar, meldet die Erweiterung das an der Nachricht. In der Konsole steht dann `[WVT] audio retrieval failed …` mit dem Grund. In diesem Fall hilft der manuelle Rückfallweg (unten). Die Anpassung gehört in `src/whatsapp/`.

## Manueller Rückfallweg

Wenn sich eine Nachricht nicht direkt abrufen lässt:

1. Die Audiodatei anderweitig speichern, etwa auf dem Smartphone über **Teilen → Speichern** oder per Export.
2. In Chrome das Erweiterungssymbol anklicken. Optional **In eigenem Tab öffnen** wählen. Das ist bei längeren Dateien sicherer, weil sich das Popup beim Wegklicken schließt.
3. Datei auswählen oder in das Feld ziehen, dann **Transkribieren** klicken. Das Ergebnis erscheint in der Erweiterung, mit **Kopieren**.

Unterstützt werden alle Formate, die der Dienst annimmt, etwa `.ogg`, `.opus`, `.m4a`, `.mp3`, `.wav` und `.webm`.

## Datenschutz

Die vollständige Datenschutzerklärung steht in [PRIVACY.md](PRIVACY.md).

- Gesendet wird nur die Audiodatei, die du ausdrücklich auswählst, und nur an den eingestellten HTTPS-Host oder den lokalen Server auf `localhost`. Bei **„Zusammenfassen“** geht zusätzlich das Transkript an denselben Host.
- Die Audiodatei holt die Erweiterung über WhatsApp Web selbst. Liefert WhatsApp sie nicht direkt, lädt die Erweiterung die verschlüsselte Datei von WhatsApps Medienserver (`mmg.whatsapp.net`), wie es WhatsApp Web auch tut, entschlüsselt sie im Browser und prüft sie gegen die Prüfsummen der Nachricht.
- Den API-Key liest ausschließlich der Service Worker der Erweiterung. Er liegt in der IndexedDB des Erweiterungs-Origins (`chrome-extension://…`). Content Scripts auf WhatsApp Web laufen im Origin der Seite und kommen an ihn nicht heran. `chrome.storage.local` wäre für Content Scripts lesbar.
- Audiodaten und Transkripte werden nur im Arbeitsspeicher gehalten, nicht gespeichert und nicht geloggt. Die Konsole zeigt nur Größe und Abrufweg.
- Transkripte werden als reiner Text gerendert (`textContent`), in einem eigenen Shadow DOM. Zusammenfassungen laufen durch einen eigenen kleinen Markdown-Renderer (`shared/markdown.ts`), der nur DOM-Elemente mit `textContent` erzeugt. HTML aus der Antwort bleibt sichtbarer Text, Links erscheinen ohne Ziel.

## Aufbau

```
src/
  background/service-worker.ts  API-Aufruf, Konfigurations- und Freigabeprüfung, Doppel-Upload-Sperre
  content/                      UI unter Sprachnachrichten (index.ts, ui.ts), Zustand pro Nachricht (controller.ts)
  whatsapp/                     ALLES WhatsApp-Spezifische:
    dom.ts                        Selektoren (Nachrichtenzeilen, data-id, Einhängepunkt)
    page-bridge.ts                läuft im Seitenkontext, holt das Audio über WhatsApps Nachrichtenspeicher
    media-crypto.ts               entschlüsselt Mediendateien von WhatsApps Medienserver (Rückfall, wenn WhatsApps Helfer nichts liefern)
    audio-source.ts               Schnittstelle für den Rest der Erweiterung
  shared/                       Whisper- und Chat-Client (whisper.ts, summarize.ts, http.ts), Markdown-Renderer,
                                Fehler/Meldungen, Einstellungen, WAV-Umwandlung, Schlüsselablage
  options/, popup/              Einstellungen und manueller Rückfallweg
  static/_locales/              Name und Beschreibung im Manifest, Deutsch und Englisch
```

Alle Texte der Oberfläche stehen in `src/shared/i18n.ts`, auf Deutsch und Englisch. Fehlt eine englische Übersetzung, schlägt `bun run typecheck` fehl. Einstellungen und Rückfallweg nutzen die Systemschrift; nichts wird aus dem Netz geladen.

Zuordnung und Nebenläufigkeit: Jeder Zustand ist an die WhatsApp-Nachrichten-ID gebunden (`data-id`), nicht an DOM-Knoten. Neu gerenderte Zeilen, Chatwechsel und nachgeladene Nachrichten finden so immer ihren eigenen Zustand. Pro Nachricht läuft höchstens eine Anfrage. Der Service Worker sperrt doppelte Uploads zusätzlich pro Tab und Nachricht.

Ändert WhatsApp Web sein Markup oder seine internen Module, betrifft das nur `src/whatsapp/`.

## Entwicklung und Tests

```bash
bun run typecheck   # TypeScript strict
bun run test        # Unit-Tests: Whisper-Client, Fehlerzuordnung, Einstellungen, WAV, Zustandslogik
bun run test:e2e    # Build und End-to-End-Test in Chromium
```

Der End-to-End-Test lädt `dist/` in Chromium. Er stellt unter `https://web.whatsapp.com` eine nachgebaute Testseite bereit, mit Nachrichtenzeilen und nachgebildeten internen Modulen, und startet einen Mock-Whisper-Server über HTTPS. Geprüft werden: zwei Nachrichten einzeln samt Kopieren, Doppelklick, Chatwechsel während der Verarbeitung, neu gerenderte Nachrichten, nicht abrufbares Audio, Rate-Limit, nicht unterstütztes Format samt WAV-Umwandlung, Zeitüberschreitung, ungültiger API-Key, fehlende Freigabe, fehlende Konfiguration, der manuelle Rückfallweg, ein lokaler Server über `http://localhost` ohne API-Key, Zusammenfassungen samt Markdown-Darstellung und HTML-Injektion, die Einstellungsseite samt getrennten Zugängen und Spracheinstellung und die vollständige Übersetzung der Seiten. Die erwarteten Texte kommen aus demselben Wörterbuch wie die Erweiterung, der Test läuft also in beiden Sprachen.

Benötigt werden `ffmpeg` für die Testaudios und `openssl` für das Testzertifikat. Playwright nutzt seinen eigenen Chromium (`bunx playwright install chromium`). Alternativ gibst du einen vorhandenen Chromium an: `CHROMIUM_PATH=/pfad/zu/Chromium bun run test:e2e`. Weitere Variablen: `E2E_LANG=en` oder `E2E_LANG=de` erzwingt die Sprache der Oberfläche (auf macOS über die Einstellung `AppleLanguages` des Testbrowsers, die danach wieder entfernt wird), `HEADED=1` für ein sichtbares Fenster, `DEBUG=1` für Konsolenausgaben, `SCREENSHOTS=<ordner>` für Screenshots.

Der End-to-End-Test ersetzt nicht den Praxistest mit dem echten WhatsApp Web (siehe [Fehlersuche](#fehlersuche-audiozugriff-in-whatsapp-web-prüfen)).

## Mitwirken

Issues und Pull Requests sind willkommen. Bricht ein WhatsApp-Update die Erweiterung, hilft am meisten:

- die `[WVT]`-Zeilen aus der Konsole von WhatsApp Web,
- eine Beschreibung, was sich am Markup oder an den internen Modulen geändert hat.

Bitte keine Screenshots mit echten Chatinhalten, Telefonnummern oder Profilbildern anhängen. Änderungen an WhatsApp-Spezifika gehören nach `src/whatsapp/`. Vor einem Pull Request bitte `bun run typecheck`, `bun run test` und `bun run test:e2e` ausführen.

## Lizenz

[MIT](LICENSE) © 2026 Philipp Michalik
