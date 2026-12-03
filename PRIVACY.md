# Datenschutzerklärung

Gilt für die Chrome-Erweiterung „Sprachnachrichten transkribieren für WhatsApp Web“ ([Quellcode](https://github.com/xx-pm/transcribe-wa-web)). Stand: 3. Dezember 2026.

Diese Erklärung steht auch auf [pm-michalik.de/de/privacy/transcribe-wa-web](https://www.pm-michalik.de/de/privacy/transcribe-wa-web). Die Fassung dort ist im Chrome Web Store verlinkt.

## Kurz gesagt

Die Erweiterung hat keinen eigenen Server. Der Entwickler erhält keine Daten: keine Audiodateien, keine Transkripte, keine API-Keys, keine Nutzungsstatistiken.

## Welche Daten verarbeitet werden

**Sprachnachrichten.** Nur wenn Sie unter einer Sprachnachricht auf „Transkribieren“ klicken (oder im Erweiterungsfenster eine Audiodatei auswählen), wird genau diese Audiodatei an den Transkriptionsdienst gesendet, den Sie in den Einstellungen selbst festgelegt haben. Das ist zum Beispiel OpenAI (`api.openai.com`), OpenRouter (`openrouter.ai`), ein anderer OpenAI-kompatibler Dienst oder ein Server auf Ihrem eigenen Rechner (`localhost`). Andere Nachrichten, Kontakte oder Chats werden weder gelesen noch gesendet.

**Abruf der Audiodatei.** Die Erweiterung holt die Audiodatei über WhatsApp Web selbst. Liefert WhatsApp Web sie nicht direkt heraus, lädt die Erweiterung die verschlüsselte Datei von WhatsApps eigenem Medienserver (`mmg.whatsapp.net`), so wie es WhatsApp Web beim Abspielen tut, und entschlüsselt sie in Ihrem Browser. Dabei gehen keine Daten an andere Stellen, und die Datei wird gegen die Prüfsummen der Nachricht geprüft.

**Transkripte.** Der erkannte Text wird unter der Nachricht angezeigt und nur im Arbeitsspeicher gehalten. Er wird nicht gespeichert und verschwindet beim Neuladen der Seite.

**Zusammenfassungen.** Klicken Sie auf „Zusammenfassen“, wird das Transkript dieser einen Nachricht als Text an den Dienst gesendet, den Sie für Zusammenfassungen gewählt haben (`/chat/completions`). Das kann derselbe Dienst wie für die Transkription sein oder ein anderer, und die Antwort erscheint unter der Nachricht. Auch Zusammenfassungen liegen nur im Arbeitsspeicher und werden nicht gespeichert.

**Einstellungen.** Base URLs, gewählte Dienste und Modelle für Transkription und Zusammenfassung, Sprache der Oberfläche, Upload-Format, maximale Dateigröße und Zeitlimit liegen lokal in Ihrem Chrome-Profil (`chrome.storage.local`). Sie werden nicht synchronisiert.

**API-Keys.** Die Keys liegen lokal in der IndexedDB der Erweiterung, einer pro Dienst. Jeder wird ausschließlich an den Host gesendet, für den Sie ihn eingegeben haben, als `Authorization`-Header der Anfragen zum Transkribieren und Zusammenfassen. Über „API-Key löschen“ entfernen Sie ihn jederzeit.

## Weitergabe an Dritte

Audiodateien, Transkripte zum Zusammenfassen und API-Keys gehen nur an die von Ihnen gewählten Dienste. Für deren Umgang mit den Daten gilt die Datenschutzerklärung des jeweiligen Anbieters, bei OpenAI etwa [openai.com/policies/privacy-policy](https://openai.com/policies/privacy-policy), bei OpenRouter [openrouter.ai/privacy](https://openrouter.ai/privacy). OpenRouter leitet Anfragen an den Anbieter des gewählten Modells weiter. Bei einem lokalen Server verlassen die Daten Ihren Rechner nicht.

Daten werden nicht verkauft, nicht für Werbung genutzt und nicht für Zwecke verwendet, die nichts mit dem Transkribieren zu tun haben.

## Berechtigungen

- **web.whatsapp.com:** um den Button unter Sprachnachrichten anzuzeigen und auf Klick die Audiodatei dieser Nachricht abzurufen.
- **storage:** um Ihre Einstellungen lokal zu speichern.
- **Zugriff auf die API-Hosts (optional):** wird beim Speichern der Einstellungen nur für die gewählten Hosts angefragt (Transkription und, falls abweichend, Zusammenfassung) und für nicht mehr genutzte Hosts wieder entfernt.

## Kontakt

Philipp Michalik, [hello@pm-michalik.de](mailto:hello@pm-michalik.de), Anschrift im [Impressum](https://www.pm-michalik.de/de/imprint). Fragen und Hinweise gern auch als [Issue auf GitHub](https://github.com/xx-pm/transcribe-wa-web/issues).
