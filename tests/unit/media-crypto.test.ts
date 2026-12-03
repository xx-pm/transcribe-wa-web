import { describe, expect, test } from "bun:test";
import { MediaCryptoError, decryptMedia, deriveMediaKeys, mediaUrl } from "../../src/whatsapp/media-crypto";

const b64 = (bytes: Uint8Array | ArrayBuffer): string => Buffer.from(bytes as ArrayBuffer).toString("base64");
const sha = async (data: BufferSource): Promise<string> => b64(await crypto.subtle.digest("SHA-256", data));

/** Encrypts like a WhatsApp client does, so decryptMedia can be checked end to end. */
async function encrypt(plain: Uint8Array<ArrayBuffer>, mediaKey: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const { iv, cipherKey, macKey } = await deriveMediaKeys(mediaKey, "ptt");
  const aes = await crypto.subtle.importKey("raw", cipherKey, "AES-CBC", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, aes, plain));
  const hmac = await crypto.subtle.importKey("raw", macKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", hmac, new Uint8Array([...iv, ...ciphertext]))).slice(0, 10);
  return new Uint8Array([...ciphertext, ...mac]).buffer;
}

describe("media-crypto", () => {
  const mediaKey = crypto.getRandomValues(new Uint8Array(32));
  const plain = new TextEncoder().encode("OggS fake opus payload for the test");

  test("derives the documented 16/32/32 byte keys", async () => {
    const keys = await deriveMediaKeys(mediaKey, "ptt");
    expect([keys.iv.length, keys.cipherKey.length, keys.macKey.length]).toEqual([16, 32, 32]);
  });

  test("decrypts and checks both hashes", async () => {
    const encrypted = await encrypt(plain, mediaKey);
    const result = await decryptMedia(encrypted, {
      type: "ptt",
      mediaKey: b64(mediaKey),
      encFilehash: await sha(encrypted),
      filehash: await sha(plain),
    });
    expect(new TextDecoder().decode(result)).toBe("OggS fake opus payload for the test");
  });

  test("rejects a tampered file, a wrong key and a wrong filehash", async () => {
    const encrypted = await encrypt(plain, mediaKey);
    const tampered = new Uint8Array(encrypted.slice(0));
    tampered[3]! ^= 1;
    await expect(decryptMedia(tampered.buffer, { type: "ptt", mediaKey: b64(mediaKey) })).rejects.toThrow("MAC mismatch");
    const otherKey = b64(crypto.getRandomValues(new Uint8Array(32)));
    await expect(decryptMedia(encrypted, { type: "ptt", mediaKey: otherKey })).rejects.toThrow("MAC mismatch");
    await expect(
      decryptMedia(encrypted, { type: "ptt", mediaKey: b64(mediaKey), filehash: await sha(new Uint8Array([1])) }),
    ).rejects.toThrow("filehash mismatch");
    await expect(
      decryptMedia(encrypted, { type: "ptt", mediaKey: b64(mediaKey), encFilehash: await sha(plain) }),
    ).rejects.toThrow("encFilehash mismatch");
  });

  test("only builds CDN URLs from absolute direct paths", () => {
    expect(mediaUrl("/v/t62.7117-24/abc.enc?ccb=11-4")).toBe("https://mmg.whatsapp.net/v/t62.7117-24/abc.enc?ccb=11-4");
    expect(() => mediaUrl("https://evil.example/x")).toThrow(MediaCryptoError);
  });
});
