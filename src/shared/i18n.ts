/**
 * User-facing text in German and English. The language follows the browser
 * (chrome.i18n.getUILanguage, else navigator.language): German for "de*",
 * English for everything else. `en` must list every key of `de`, so a missing
 * translation fails the typecheck.
 *
 * Placeholders are written as {name}. Extension pages mark static text with
 * data-i18n attributes, see applyI18n.
 */

export type Language = "de" | "en";

const de = {
  appName: "Sprachnachrichten transkribieren",
  transcribe: "Transkribieren",
  summarize: "Zusammenfassen",
  transcribing: "Wird transkribiert …",
  summarizing: "Wird zusammengefasst …",
  transcript: "Transkript",
  summary: "Zusammenfassung",
  copy: "Kopieren",
  copied: "Kopiert",
  copyFailed: "Kopieren nicht möglich",
  retry: "Erneut versuchen",
  settings: "Einstellungen",
  openSettings: "Einstellungen öffnen",

  "action.grantAccess": "Zugriff freigeben",
  "action.checkApiKey": "API-Key prüfen",
  "action.checkSettings": "Einstellungen prüfen",
  "action.sendAsWav": "Als WAV senden",
  "action.checkModelId": "Modell-ID prüfen",
  "action.checkModel": "Modell prüfen",
  "action.checkBaseUrl": "Base URL prüfen",
  "action.manualFallback": "Datei manuell transkribieren",
  "action.reloadPage": "Seite neu laden",

  "error.summaryNotConfigured": "Zusammenfassungen sind noch nicht eingerichtet.",
  "error.notConfigured": "Bitte zuerst den Transkriptionsdienst in den Einstellungen einrichten.",
  "error.permissionMissing": "Chrome hat den Zugriff auf {host} noch nicht freigegeben.",
  "error.permissionMissingHost": "den API-Host",
  "error.invalidApiKey": "Der Dienst hat den API-Key abgelehnt.",
  "error.rateLimitedFor": "Rate-Limit des Dienstes erreicht. Bitte in etwa {seconds} s erneut versuchen.",
  "error.rateLimited": "Rate-Limit des Dienstes erreicht. Bitte kurz warten und erneut versuchen.",
  "error.timeout": "Der Dienst hat nicht rechtzeitig geantwortet.",
  "error.unsupportedFormatWav": "Der Dienst lehnt das Audioformat ab, auch als WAV.",
  "error.unsupportedFormat": "Der Dienst unterstützt das Audioformat Ogg/Opus nicht.",
  "error.fileTooLargeSized": "Die Audiodatei ist {size} groß, erlaubt sind höchstens {limit}.",
  "error.fileTooLarge": "Die Audiodatei ist für den Dienst zu groß.",
  "error.modelNotFound": "Der Dienst kennt die eingestellte Modell-ID nicht.",
  "error.endpointNotFound": "Unter der Base URL wurde kein Transkriptions-Endpunkt gefunden.",
  "error.badRequest": "Der Dienst hat die Anfrage abgelehnt.",
  "error.network": "Der Dienst ist nicht erreichbar. Bitte Internetverbindung und Base URL prüfen.",
  "error.server": "Beim Dienst ist ein Fehler aufgetreten.",
  "error.emptyResult": "Der Dienst hat keinen Text erkannt.",
  "error.badResponse": "Der Dienst hat eine unerwartete Antwort geliefert.",
  "error.audioUnavailable":
    "Die Audiodatei dieser Nachricht ließ sich nicht eindeutig abrufen. Sie können sie herunterladen und über das Erweiterungssymbol manuell transkribieren.",
  "error.conversionFailed": "Die Audiodatei konnte nicht lokal in WAV umgewandelt werden.",
  "error.extensionReloaded": "Die Erweiterung wurde neu geladen. Bitte WhatsApp Web neu laden.",
  "error.unknown": "Unbekannter Fehler bei der Transkription.",
  "error.summaryModelNotFound": "Der Dienst kennt das Modell für Zusammenfassungen nicht.",
  "error.summaryEndpointNotFound": "Der Dienst bietet keinen Chat-Endpunkt (/chat/completions) für Zusammenfassungen.",
  "error.summaryBadResult": "Der Dienst hat keine brauchbare Zusammenfassung geliefert.",
  "error.summaryUnknown": "Unbekannter Fehler bei der Zusammenfassung.",

  "detail.localServerDown": "Unter {host} antwortet kein Server. Läuft der lokale Server?",
  "detail.invalidSender": "Unzulässiger Absender",
  "detail.unknownMessage": "Unbekannte Nachricht",
  "detail.emptyAudio": "Leere Audiodatei",
  "detail.noFileSelected": "Keine Datei ausgewählt",
  "detail.bridgeUnavailable": "WhatsApp-interne Schnittstelle nicht gefunden (WhatsApp Web wurde evtl. aktualisiert).",
  "detail.bridgeNotFound": "Nachricht ist in WhatsApp Web nicht geladen.",
  "detail.bridgeAmbiguous": "Nachricht ließ sich nicht eindeutig zuordnen.",
  "detail.bridgeNotVoice": "Die Nachricht enthält keine Audiodatei.",
  "detail.bridgeDownloadFailed": "Download der Audiodatei fehlgeschlagen.",
  "detail.bridgeTimeout": "Zeitüberschreitung beim Abruf aus WhatsApp Web.",

  "url.empty": "Bitte eine Base URL eingeben.",
  "url.invalid": "Die Base URL ist keine gültige Adresse.",
  "url.https": "Die Base URL muss mit https:// beginnen (http:// nur für localhost).",
  "url.credentials": "Die Base URL darf keine Zugangsdaten enthalten.",
  "url.params": "Die Base URL darf keine Parameter (? oder #) enthalten.",

  "options.title": "Einstellungen – Sprachnachrichten transkribieren",
  "options.intro": "Verbinden Sie einen Dienst mit OpenAI-kompatibler API, etwa OpenAI, OpenRouter oder einen lokalen Whisper-Server. Danach erscheinen „Transkribieren“ und „Zusammenfassen“ unter jeder Sprachnachricht.",
  "options.connections": "Zugänge",
  "options.connectionsIntro": "API-Keys und Adressen. Richten Sie nur die Dienste ein, die Sie nutzen.",
  "options.models": "Modelle",
  "options.modelsIntro": "Welcher Dienst mit welchem Modell welche Aufgabe übernimmt.",
  "options.transcriptionDesc": "Wandelt die Sprachnachricht in Text um.",
  "options.summaryDesc": "Fasst das Transkript kurz zusammen, mit Punkten, Aufgaben und Terminen.",
  "options.general": "Allgemein",
  "options.setUp": "Einrichten",
  "options.edit": "Bearbeiten",
  "options.close": "Schließen",
  "options.statusReady": "Bereit",
  "options.statusMissing": "Nicht eingerichtet",
  "options.usedForBoth": "Für Transkription und Zusammenfassung",
  "options.usedForTranscription": "Für Transkription",
  "options.usedForSummary": "Für Zusammenfassung",
  "options.notUsed": "Nicht in Verwendung",
  "options.providerOpenrouter": "OpenRouter",
  "options.providerHintOpenrouter": "Ein Key für viele Modelle, auch zum Transkribieren. Key unter openrouter.ai/keys erstellen.",
  "options.transcriptionSection": "Transkription",
  "options.summarySection": "Zusammenfassung",
  "options.summaryOff": "Aus",
  "options.providerNotReady": "{provider} (noch nicht eingerichtet)",
  "options.connectionMissing": "Für {provider} fehlt noch der API-Key oder die Base URL.",
  "options.summaryHostInfo": "Transkripte gehen an {host}{note}",
  "options.summaryOffHint": "Der Button „Zusammenfassen“ meldet dann, dass Zusammenfassungen nicht eingerichtet sind.",
  "options.enterSummaryModel": "Bitte ein Modell für Zusammenfassungen eingeben oder Zusammenfassungen ausschalten.",
  "options.language": "Sprache",
  "options.languageLabel": "Sprache der Oberfläche",
  "options.languageAuto": "Wie der Browser",
  "options.languageHint": "Gilt für Einstellungen, Rückfallweg und die Buttons in WhatsApp Web (dort nach dem Neuladen). Den Namen der Erweiterung legt Chrome nach der Browsersprache fest.",
  "options.provider": "Dienst",
  "options.providerOpenai": "OpenAI",
  "options.providerLocal": "Lokaler Server (localhost)",
  "options.providerCustom": "Eigene URL (OpenAI-kompatibel)",
  "options.providerHintOpenai": "API-Key unter platform.openai.com/api-keys erstellen.",
  "options.providerHintLocal":
    "Ein OpenAI-kompatibler Whisper-Server auf diesem Rechner, etwa Speaches. Audio verlässt den Rechner nicht. Port bei Bedarf in der Base URL anpassen.",
  "options.providerHintCustom": "Jeder Dienst mit OpenAI-kompatiblem Endpunkt /audio/transcriptions, etwa Groq.",
  "options.baseUrl": "Base URL",
  "options.baseUrlHint": "Vollständiger API-Präfix des Anbieters. Gesendet wird an {endpoint}.",
  "options.hostInfo": "Audio geht an {host}{note}",
  "options.hostLocalNote": " auf diesem Rechner",
  "options.permissionGranted": "Zugriff freigegeben",
  "options.permissionMissing": "Zugriff noch nicht freigegeben, Chrome fragt beim Speichern",
  "options.apiKey": "API-Key",
  "options.apiKeyOptional": "API-Key (optional)",
  "options.show": "Anzeigen",
  "options.hide": "Verbergen",
  "options.keyPlaceholderStored": "•••••••• gespeichert",
  "options.keyPlaceholderOptional": "Leer lassen, wenn der Server keinen Key verlangt",
  "options.keyStored":
    "Ein API-Key ist gespeichert (endet auf …{last4}). Zum Ersetzen neuen Key eingeben, leer lassen zum Beibehalten.",
  "options.keyOtherHost": "Der gespeicherte Key gehört zu {host} und wird für diesen Dienst nicht verwendet.",
  "options.keyOptional": "Lokale Server brauchen meist keinen Key. Nur eintragen, wenn der Server einen verlangt.",
  "options.keyNone": "Noch kein API-Key gespeichert. Er bleibt lokal in diesem Chrome-Profil und geht nur an den API-Host.",
  "options.model": "Modell-ID",
  "options.modelPlaceholder": "z. B. whisper-1",
  "options.modelHintPreset": "Zum Beispiel {first} oder {second}.",
  "options.modelHintCustom": "Hängt vom Anbieter ab, etwa {first} oder {second}.",
  "options.summaryModelPlaceholder": "z. B. gpt-6-luna",
  "options.summaryHintLocal":
    "Speaches kann nur transkribieren. Für Zusammenfassungen braucht der Server einen Chat-Endpunkt ({endpoint}), etwa LocalAI. Sonst einen anderen Dienst oder „Aus“ wählen.",
  "options.summaryHint":
    "Chat-Modell für „Zusammenfassen“, gesendet an {endpoint}.",
  "options.advanced": "Erweitert",
  "options.uploadFormat": "Upload-Format",
  "options.uploadOriginal": "Original aus WhatsApp (Ogg/Opus)",
  "options.uploadWav": "WAV, vor dem Upload lokal umgewandelt",
  "options.uploadHint": "WAV nur wählen, wenn der Dienst Ogg/Opus ablehnt. WAV-Dateien sind größer.",
  "options.maxFileSize": "Max. Dateigröße (MB)",
  "options.timeout": "Zeitlimit (Sekunden)",
  "options.save": "Speichern",
  "options.test": "Verbindung testen",
  "options.deleteKey": "API-Key löschen",
  "options.footnote":
    "Nur die Sprachnachricht, die Sie ausdrücklich auswählen, wird an den eingestellten Dienst gesendet. Audio und Transkripte bleiben nur im Arbeitsspeicher und werden nicht gespeichert.",
  "options.enterApiKey": "Bitte einen API-Key eingeben.",
  "options.enterModel": "Bitte eine Modell-ID eingeben.",
  "options.saved": "Gespeichert. Audiodateien werden an {host} gesendet.",
  "options.savedNoAccess":
    "Gespeichert, aber Chrome hat den Zugriff auf {host} nicht freigegeben. Ohne Freigabe ist keine Transkription möglich.",
  "options.accessGranted": "Zugriff auf {host} freigegeben.",
  "options.accessDenied": "Zugriff wurde nicht freigegeben.",
  "options.confirmDeleteKey": "Gespeicherten API-Key für {provider} wirklich löschen?",
  "options.keyDeleted": "API-Key gelöscht.",
  "options.saveFirst": "Bitte die Änderungen zuerst speichern.",
  "options.testing": "Verbindung wird getestet …",
  "options.testTranscript": "Hallo, das ist ein kurzer Test der Verbindung.",
  "options.testOkNoSummary": "Verbindung funktioniert. Für Zusammenfassungen ist kein Modell eingestellt.",
  "options.testOk": "Verbindung funktioniert, für Transkription und Zusammenfassung.",
  "options.testSummaryFailed": "Transkription funktioniert, Zusammenfassung nicht: {error}",

  "popup.title": "Audiodatei transkribieren",
  "popup.notConfigured": "Bitte zuerst den Transkriptionsdienst einrichten.",
  "popup.intro":
    "In WhatsApp Web erscheint „Transkribieren“ direkt unter jeder Sprachnachricht. Lässt sich eine Nachricht dort nicht abrufen, wählen Sie hier eine gespeicherte Audiodatei aus.",
  "popup.drop": "Audiodatei auswählen oder hierher ziehen",
  "popup.openTab": "In eigenem Tab öffnen",
  "popup.sendingTo": "Audio wird gesendet an {host}.",
} as const;

export type MessageKey = keyof typeof de;

const en: Record<MessageKey, string> = {
  appName: "Transcribe voice messages",
  transcribe: "Transcribe",
  summarize: "Summarize",
  transcribing: "Transcribing…",
  summarizing: "Summarizing…",
  transcript: "Transcript",
  summary: "Summary",
  copy: "Copy",
  copied: "Copied",
  copyFailed: "Couldn't copy",
  retry: "Try again",
  settings: "Settings",
  openSettings: "Open settings",

  "action.grantAccess": "Grant access",
  "action.checkApiKey": "Check API key",
  "action.checkSettings": "Check settings",
  "action.sendAsWav": "Send as WAV",
  "action.checkModelId": "Check model ID",
  "action.checkModel": "Check model",
  "action.checkBaseUrl": "Check base URL",
  "action.manualFallback": "Transcribe file manually",
  "action.reloadPage": "Reload page",

  "error.summaryNotConfigured": "Summaries aren't set up yet.",
  "error.notConfigured": "Set up the transcription service in the settings first.",
  "error.permissionMissing": "Chrome hasn't granted access to {host} yet.",
  "error.permissionMissingHost": "the API host",
  "error.invalidApiKey": "The service rejected the API key.",
  "error.rateLimitedFor": "The service's rate limit was reached. Try again in about {seconds} s.",
  "error.rateLimited": "The service's rate limit was reached. Wait a moment and try again.",
  "error.timeout": "The service didn't respond in time.",
  "error.unsupportedFormatWav": "The service rejects the audio format, even as WAV.",
  "error.unsupportedFormat": "The service doesn't support the Ogg/Opus audio format.",
  "error.fileTooLargeSized": "The audio file is {size}; the limit is {limit}.",
  "error.fileTooLarge": "The audio file is too large for the service.",
  "error.modelNotFound": "The service doesn't know the configured model ID.",
  "error.endpointNotFound": "No transcription endpoint was found at the base URL.",
  "error.badRequest": "The service rejected the request.",
  "error.network": "The service can't be reached. Check your internet connection and the base URL.",
  "error.server": "The service ran into an error.",
  "error.emptyResult": "The service didn't recognize any speech.",
  "error.badResponse": "The service sent an unexpected response.",
  "error.audioUnavailable":
    "The audio of this message couldn't be fetched reliably. Download it and transcribe it manually from the extension icon.",
  "error.conversionFailed": "The audio file couldn't be converted to WAV locally.",
  "error.extensionReloaded": "The extension was reloaded. Reload WhatsApp Web.",
  "error.unknown": "Unknown error while transcribing.",
  "error.summaryModelNotFound": "The service doesn't know the summary model.",
  "error.summaryEndpointNotFound": "The service has no chat endpoint (/chat/completions) for summaries.",
  "error.summaryBadResult": "The service didn't return a usable summary.",
  "error.summaryUnknown": "Unknown error while summarizing.",

  "detail.localServerDown": "No server responds at {host}. Is the local server running?",
  "detail.invalidSender": "Sender not allowed",
  "detail.unknownMessage": "Unknown message",
  "detail.emptyAudio": "Empty audio file",
  "detail.noFileSelected": "No file selected",
  "detail.bridgeUnavailable": "WhatsApp's internal interface wasn't found (WhatsApp Web may have been updated).",
  "detail.bridgeNotFound": "The message isn't loaded in WhatsApp Web.",
  "detail.bridgeAmbiguous": "The message couldn't be identified unambiguously.",
  "detail.bridgeNotVoice": "The message contains no audio file.",
  "detail.bridgeDownloadFailed": "Downloading the audio file failed.",
  "detail.bridgeTimeout": "Fetching from WhatsApp Web timed out.",

  "url.empty": "Enter a base URL.",
  "url.invalid": "The base URL isn't a valid address.",
  "url.https": "The base URL must start with https:// (http:// only for localhost).",
  "url.credentials": "The base URL must not contain credentials.",
  "url.params": "The base URL must not contain parameters (? or #).",

  "options.title": "Settings – Transcribe voice messages",
  "options.intro":
    "Connect a service with an OpenAI-compatible API, such as OpenAI, OpenRouter or a local Whisper server. Then “Transcribe” and “Summarize” appear under every voice message.",
  "options.connections": "Connections",
  "options.connectionsIntro": "API keys and addresses. Only set up the services you use.",
  "options.models": "Models",
  "options.modelsIntro": "Which service and model handle each task.",
  "options.transcriptionDesc": "Turns the voice message into text.",
  "options.summaryDesc": "Sums up the transcript briefly, with points, tasks and dates.",
  "options.general": "General",
  "options.setUp": "Set up",
  "options.edit": "Edit",
  "options.close": "Close",
  "options.statusReady": "Ready",
  "options.statusMissing": "Not set up",
  "options.usedForBoth": "Used for transcription and summaries",
  "options.usedForTranscription": "Used for transcription",
  "options.usedForSummary": "Used for summaries",
  "options.notUsed": "Not in use",
  "options.providerOpenrouter": "OpenRouter",
  "options.providerHintOpenrouter": "One key for many models, including transcription. Create a key at openrouter.ai/keys.",
  "options.transcriptionSection": "Transcription",
  "options.summarySection": "Summary",
  "options.summaryOff": "Off",
  "options.providerNotReady": "{provider} (not set up yet)",
  "options.connectionMissing": "{provider} still needs an API key or base URL.",
  "options.summaryHostInfo": "Transcripts go to {host}{note}",
  "options.summaryOffHint": "The Summarize button then says that summaries aren't set up.",
  "options.enterSummaryModel": "Enter a model for summaries or turn summaries off.",
  "options.language": "Language",
  "options.languageLabel": "Interface language",
  "options.languageAuto": "Same as the browser",
  "options.languageHint": "Applies to the settings, the fallback and the buttons in WhatsApp Web (there after a reload). Chrome picks the extension's name by the browser language.",
  "options.provider": "Service",
  "options.providerOpenai": "OpenAI",
  "options.providerLocal": "Local server (localhost)",
  "options.providerCustom": "Custom URL (OpenAI-compatible)",
  "options.providerHintOpenai": "Create an API key at platform.openai.com/api-keys.",
  "options.providerHintLocal":
    "An OpenAI-compatible Whisper server on this computer, such as Speaches. Audio never leaves the computer. Change the port in the base URL if needed.",
  "options.providerHintCustom": "Any service with an OpenAI-compatible /audio/transcriptions endpoint, such as Groq.",
  "options.baseUrl": "Base URL",
  "options.baseUrlHint": "The provider's full API prefix. Requests go to {endpoint}.",
  "options.hostInfo": "Audio goes to {host}{note}",
  "options.hostLocalNote": " on this computer",
  "options.permissionGranted": "Access granted",
  "options.permissionMissing": "No access yet, Chrome asks when you save",
  "options.apiKey": "API key",
  "options.apiKeyOptional": "API key (optional)",
  "options.show": "Show",
  "options.hide": "Hide",
  "options.keyPlaceholderStored": "•••••••• saved",
  "options.keyPlaceholderOptional": "Leave empty if the server needs no key",
  "options.keyStored": "An API key is saved (ends in …{last4}). Enter a new key to replace it, or leave empty to keep it.",
  "options.keyOtherHost": "The saved key belongs to {host} and isn't used for this service.",
  "options.keyOptional": "Local servers usually need no key. Only enter one if the server asks for it.",
  "options.keyNone": "No API key saved yet. It stays in this Chrome profile and only goes to the API host.",
  "options.model": "Model ID",
  "options.modelPlaceholder": "e.g. whisper-1",
  "options.modelHintPreset": "For example {first} or {second}.",
  "options.modelHintCustom": "Depends on the provider, for example {first} or {second}.",
  "options.summaryModelPlaceholder": "e.g. gpt-6-luna",
  "options.summaryHintLocal":
    "Speaches only transcribes. For summaries, the server needs a chat endpoint ({endpoint}), such as LocalAI. Otherwise choose another service or “Off”.",
  "options.summaryHint": "Chat model for “Summarize”, sent to {endpoint}.",
  "options.advanced": "Advanced",
  "options.uploadFormat": "Upload format",
  "options.uploadOriginal": "Original from WhatsApp (Ogg/Opus)",
  "options.uploadWav": "WAV, converted locally before upload",
  "options.uploadHint": "Only choose WAV if the service rejects Ogg/Opus. WAV files are larger.",
  "options.maxFileSize": "Max. file size (MB)",
  "options.timeout": "Timeout (seconds)",
  "options.save": "Save",
  "options.test": "Test connection",
  "options.deleteKey": "Delete API key",
  "options.footnote":
    "Only the voice message you explicitly choose is sent to the configured service. Audio and transcripts stay in memory and are never stored.",
  "options.enterApiKey": "Enter an API key.",
  "options.enterModel": "Enter a model ID.",
  "options.saved": "Saved. Audio files are sent to {host}.",
  "options.savedNoAccess": "Saved, but Chrome hasn't granted access to {host}. Transcription won't work without it.",
  "options.accessGranted": "Access to {host} granted.",
  "options.accessDenied": "Access wasn't granted.",
  "options.confirmDeleteKey": "Delete the saved API key for {provider}?",
  "options.keyDeleted": "API key deleted.",
  "options.saveFirst": "Save your changes first.",
  "options.testing": "Testing connection…",
  "options.testTranscript": "Hi, this is a short connection test.",
  "options.testOkNoSummary": "The connection works. No model is set up for summaries.",
  "options.testOk": "The connection works, for transcription and summaries.",
  "options.testSummaryFailed": "Transcription works, summaries don't: {error}",

  "popup.title": "Transcribe an audio file",
  "popup.notConfigured": "Set up the transcription service first.",
  "popup.intro":
    "In WhatsApp Web, “Transcribe” appears right under every voice message. If a message can't be fetched there, pick a saved audio file here.",
  "popup.drop": "Choose an audio file or drop it here",
  "popup.openTab": "Open in a tab",
  "popup.sendingTo": "Audio is sent to {host}.",
};

const MESSAGES: Record<Language, Record<MessageKey, string>> = { de, en };

export function detectLanguage(): Language {
  let ui: string | undefined;
  try {
    ui = globalThis.chrome?.i18n?.getUILanguage?.();
  } catch {
    // Not available in the page world or in tests.
  }
  ui ??= globalThis.navigator?.language ?? "en";
  return ui.toLowerCase().startsWith("de") ? "de" : "en";
}

let current: Language = detectLanguage();

/** The stored preference ("de", "en" or "auto"/missing) as a concrete language. */
export function resolveLanguage(preference: unknown): Language {
  return preference === "de" || preference === "en" ? preference : detectLanguage();
}

export function language(): Language {
  return current;
}

/** For tests: switch the language of all later t() calls. */
export function setLanguage(lang: Language): void {
  current = lang;
}

/** BCP 47 tag for number formatting. */
export function locale(): string {
  return current === "de" ? "de-DE" : "en-US";
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = MESSAGES[current][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/**
 * Like t(), but placeholders become DOM nodes (e.g. a <code> element), so
 * word order can differ between languages. Strings are inserted as text.
 */
export function fillTemplate(target: Element, key: MessageKey, slots: Record<string, Node | string>): void {
  const parts = MESSAGES[current][key].split(/(\{\w+\})/);
  target.replaceChildren(
    ...parts
      .filter((part) => part !== "")
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        return name !== undefined && name in slots ? slots[name]! : part;
      }),
  );
}

/**
 * Translates static markup: data-i18n sets the text (child elements with
 * data-slot="name" fill {name}), data-i18n-placeholder and data-i18n-title
 * set those attributes.
 */
export function applyI18n(doc: Document = document): void {
  doc.documentElement.lang = current;
  for (const el of doc.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.dataset.i18n as MessageKey;
    const slots: Record<string, Node> = {};
    for (const slot of el.querySelectorAll<HTMLElement>(":scope > [data-slot]")) slots[slot.dataset.slot!] = slot;
    fillTemplate(el, key, slots);
  }
  for (const el of doc.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]")) {
    el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey);
  }
  for (const el of doc.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    if (el.tagName === "TITLE") el.textContent = t(el.dataset.i18nTitle as MessageKey);
    else el.title = t(el.dataset.i18nTitle as MessageKey);
  }
}
