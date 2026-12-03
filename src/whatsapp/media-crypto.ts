/**
 * WhatsApp's end-to-end media encryption, as documented in the WhatsApp
 * security whitepaper and implemented by open-source clients (Baileys,
 * whatsapp-web.js). Used when WhatsApp's own download helpers return no data:
 * the encrypted file is fetched from the media CDN and decrypted here.
 *
 * Scheme: HKDF-SHA256(mediaKey, info = "WhatsApp <Type> Keys") → 112 bytes;
 * iv = [0, 16), cipherKey = [16, 48), macKey = [48, 80). The file is
 * AES-256-CBC ciphertext followed by the first 10 bytes of
 * HMAC-SHA256(macKey, iv ‖ ciphertext).
 *
 * Both hashes the message carries are checked, so the result is exactly the
 * audio of that message or an error.
 */

const MEDIA_INFO: Record<string, string> = {
  ptt: "WhatsApp Audio Keys",
  audio: "WhatsApp Audio Keys",
};

const MAC_LENGTH = 10;
export const MEDIA_HOST = "https://mmg.whatsapp.net";

export class MediaCryptoError extends Error {}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function sha256Base64(data: BufferSource): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

/** Accepts the forms WhatsApp uses for keys and hashes: base64 string or bytes. */
function toBytes(value: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof value === "string" && value) return base64ToBytes(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  return null;
}

function toBase64(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  const bytes = toBytes(value);
  return bytes ? bytesToBase64(bytes) : null;
}

export interface MediaKeys {
  iv: Uint8Array<ArrayBuffer>;
  cipherKey: Uint8Array<ArrayBuffer>;
  macKey: Uint8Array<ArrayBuffer>;
}

export async function deriveMediaKeys(mediaKey: Uint8Array<ArrayBuffer>, type: string): Promise<MediaKeys> {
  const info = MEDIA_INFO[type];
  if (!info) throw new MediaCryptoError(`unsupported media type ${type}`);
  const base = await crypto.subtle.importKey("raw", mediaKey, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode(info) },
    base,
    112 * 8,
  );
  const expanded = new Uint8Array(bits);
  return { iv: expanded.slice(0, 16), cipherKey: expanded.slice(16, 48), macKey: expanded.slice(48, 80) };
}

export interface EncryptedMedia {
  type: string;
  mediaKey: unknown;
  /** SHA-256 of the encrypted file (base64), optional. */
  encFilehash?: unknown;
  /** SHA-256 of the decrypted file (base64), optional. */
  filehash?: unknown;
}

export async function decryptMedia(encrypted: ArrayBuffer, media: EncryptedMedia): Promise<ArrayBuffer> {
  const mediaKey = toBytes(media.mediaKey);
  if (!mediaKey || mediaKey.length !== 32) throw new MediaCryptoError("invalid mediaKey");
  if (encrypted.byteLength <= MAC_LENGTH) throw new MediaCryptoError("encrypted file too short");

  const encFilehash = toBase64(media.encFilehash);
  if (encFilehash && (await sha256Base64(encrypted)) !== encFilehash) {
    throw new MediaCryptoError("encFilehash mismatch");
  }

  const { iv, cipherKey, macKey } = await deriveMediaKeys(mediaKey, media.type);
  const file = new Uint8Array(encrypted);
  const ciphertext = file.slice(0, file.length - MAC_LENGTH);
  const mac = file.slice(file.length - MAC_LENGTH);

  const hmacKey = await crypto.subtle.importKey("raw", macKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = new Uint8Array(iv.length + ciphertext.length);
  signed.set(iv);
  signed.set(ciphertext, iv.length);
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, signed)).slice(0, MAC_LENGTH);
  if (!expected.every((byte, i) => byte === mac[i])) throw new MediaCryptoError("MAC mismatch");

  const aesKey = await crypto.subtle.importKey("raw", cipherKey, "AES-CBC", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, aesKey, ciphertext);

  const filehash = toBase64(media.filehash);
  if (filehash && (await sha256Base64(plain)) !== filehash) throw new MediaCryptoError("filehash mismatch");
  return plain;
}

/** CDN URL for a message's directPath (which already carries its signed query). */
export function mediaUrl(directPath: string): string {
  if (!directPath.startsWith("/")) throw new MediaCryptoError("unexpected directPath");
  return `${MEDIA_HOST}${directPath}`;
}
