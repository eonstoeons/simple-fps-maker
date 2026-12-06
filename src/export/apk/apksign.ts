/**
 * Signing an APK in the browser with APK Signature Scheme v2 (Android 7+; the
 * shell's minSdk is 24, so the old JAR signature is not needed).
 *
 * The key is RSA 2048 made by the browser (WebCrypto); its certificate is a
 * self-signed X.509 certificate written here as DER. Android only checks that
 * every update is signed with the same certificate, so the key is made once
 * per project and kept with it (project.settings.export.signingKey).
 *
 *   APK = [ZIP entries] [APK Signing Block] [central directory] [end record]
 *
 * The signing block holds the v2 block: a SHA-256 digest of the three other
 * parts (in 1 MB chunks), the certificate, and an RSA signature over them.
 * See https://source.android.com/docs/security/features/apksigning/v2
 */

import { fromBase64, toBase64 } from '../desktop/bytes';
import { bitString, children, nul, oid, readDer, seq, setOf, time, uint, utf8String } from './der';
import { findEocd } from './apkzip';

/** The signing key kept with a project. All parts are base64. */
export interface SigningKey {
  /** PKCS #8 private key. */
  privateKey: string;
  /** SubjectPublicKeyInfo (the public key). */
  publicKey: string;
  /** Self-signed X.509 certificate, DER. */
  certificate: string;
  /** When it was made (ISO date). */
  created: string;
}

export const V2_BLOCK_ID = 0x7109871a;
/** RSASSA-PKCS1-v1_5 with SHA2-256, chunked SHA2-256 content digest. */
export const RSA_PKCS1_SHA256 = 0x0103;
export const SIGNING_BLOCK_MAGIC = 'APK Sig Block 42';
const CHUNK_SIZE = 1024 * 1024;
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
const SHA256_WITH_RSA = () => seq(oid('1.2.840.113549.1.1.11'), nul());

type Bytes = Uint8Array<ArrayBuffer>;
/** A copy WebCrypto accepts as a BufferSource. */
const own = (b: Uint8Array): Bytes =>
  b.buffer instanceof ArrayBuffer && b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b as Bytes) : b.slice();

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s)
    throw new Error('This browser cannot sign apps from here. Open Simple FPS Maker from its file, or from an https:// address, in an up-to-date browser.');
  return s;
}

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
};
const u64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};
export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
/** uint32 little-endian length, then the bytes. */
const lp = (...parts: Uint8Array[]) => {
  const body = concat(...parts);
  return concat(u32(body.length), body);
};

// ---------------------------------------------------------------- the key

/** Make a new key and its self-signed certificate. `name` goes in the certificate (CN). */
export async function createSigningKey(name: string, now = new Date()): Promise<SigningKey> {
  const c = subtle();
  const pair = (await c.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const spki = new Uint8Array(await c.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await c.exportKey('pkcs8', pair.privateKey));
  const certificate = await makeCertificate(pair.privateKey, spki, name, now);
  return { privateKey: toBase64(pkcs8), publicKey: toBase64(spki), certificate: toBase64(certificate), created: now.toISOString() };
}

/** A self-signed X.509 v1 certificate (no extensions), valid for 50 years. */
async function makeCertificate(key: CryptoKey, spki: Uint8Array, name: string, now: Date): Promise<Uint8Array> {
  const serial = crypto.getRandomValues(new Uint8Array(16));
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, 16 bytes long
  const cn = Array.from(name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() || 'Game')
    .slice(0, 64)
    .join('');
  const dn = seq(setOf(seq(oid('2.5.4.3'), utf8String(cn))));
  const start = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const end = new Date(start);
  end.setUTCFullYear(start.getUTCFullYear() + 50);
  const tbs = seq(uint(serial), SHA256_WITH_RSA(), dn, seq(time(start), time(end)), dn, spki);
  const signature = new Uint8Array(await subtle().sign(RSA, key, own(tbs)));
  return seq(tbs, SHA256_WITH_RSA(), bitString(signature));
}

/** The SubjectPublicKeyInfo inside a DER certificate. */
export function certificatePublicKey(cert: Uint8Array): Uint8Array {
  const tbs = children(children(readDer(cert))[0]);
  const at = tbs[0].tag === 0xa0 ? 1 : 0; // v3 certificates start with [0] version
  return tbs[at + 5].whole;
}

// ---------------------------------------------------------------- digests

/** The v2 content digest: SHA-256 over 1 MB chunks of each section, then over the chunk digests. */
export async function contentDigest(sections: Uint8Array[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for (const s of sections) for (let at = 0; at < s.length; at += CHUNK_SIZE) chunks.push(s.subarray(at, Math.min(s.length, at + CHUNK_SIZE)));
  const digests = await Promise.all(
    chunks.map(async (part) => new Uint8Array(await subtle().digest('SHA-256', concat(Uint8Array.of(0xa5), u32(part.length), part)))),
  );
  return new Uint8Array(await subtle().digest('SHA-256', concat(Uint8Array.of(0x5a), u32(digests.length), ...digests)));
}

// ---------------------------------------------------------------- signing

/**
 * Sign an unsigned, aligned APK (see apkzip.ts). The signing block goes
 * between the last entry and the central directory, and the end record's
 * central directory offset moves past it.
 */
export async function signApk(zip: Uint8Array, key: SigningKey): Promise<Uint8Array> {
  const eocd = findEocd(zip);
  if (eocd < 0) throw new Error('The app is not a ZIP file.');
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const cdSize = v.getUint32(eocd + 12, true);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (cdOffset + cdSize !== eocd) throw new Error('The app has data after its file list, so it cannot be signed.');
  if (hasSigningBlock(zip, cdOffset)) throw new Error('The app is signed already.');
  const entries = zip.subarray(0, cdOffset);
  const cd = zip.subarray(cdOffset, eocd);
  const end = zip.slice(eocd);
  // While unsigned, the end record's offset already points where the signing block will start.
  const digest = await contentDigest([entries, cd, end]);

  const cert = fromBase64(key.certificate);
  const spki = fromBase64(key.publicKey);
  const signedData = concat(lp(lp(u32(RSA_PKCS1_SHA256), lp(digest))), lp(lp(cert)), lp());
  const privateKey = await subtle().importKey('pkcs8', own(fromBase64(key.privateKey)), RSA, false, ['sign']);
  const signature = new Uint8Array(await subtle().sign(RSA, privateKey, signedData));
  const signer = concat(lp(signedData), lp(lp(u32(RSA_PKCS1_SHA256), lp(signature))), lp(spki));
  const v2 = lp(lp(signer));
  const pair = concat(u64(4 + v2.length), u32(V2_BLOCK_ID), v2);
  const size = pair.length + 8 + 16;
  const block = concat(u64(size), pair, u64(size), new TextEncoder().encode(SIGNING_BLOCK_MAGIC));

  new DataView(end.buffer).setUint32(16, cdOffset + block.length, true);
  return concat(entries, block, cd, end);
}

function hasSigningBlock(apk: Uint8Array, cdOffset: number): boolean {
  if (cdOffset < 32) return false;
  return new TextDecoder().decode(apk.subarray(cdOffset - 16, cdOffset)) === SIGNING_BLOCK_MAGIC;
}

// ---------------------------------------------------------------- checking

/** What verifyApk found in a v2-signed APK. */
export interface ApkSignature {
  /** Where the signing block starts. */
  blockOffset: number;
  blockSize: number;
  /** Every id-value pair in the signing block. */
  pairIds: number[];
  algorithm: number;
  /** The digest stored in the signature, and the one worked out from the file now. */
  digest: Uint8Array;
  computedDigest: Uint8Array;
  certificate: Uint8Array;
  publicKey: Uint8Array;
  signatureValid: boolean;
  /** True when the signature checks out, the digests match and the certificate holds the public key. */
  ok: boolean;
}

/** Read a cursor of uint32-length-prefixed items. */
function items(bytes: Uint8Array): Uint8Array[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length;) {
    const n = v.getUint32(at, true);
    if (at + 4 + n > bytes.length) throw new Error('A length in the signature is wrong.');
    out.push(bytes.subarray(at + 4, at + 4 + n));
    at += 4 + n;
  }
  return out;
}

/** Check the v2 signature of an APK the way Android does (one signer, RSA PKCS #1 SHA-256). Throws when there is none. */
export async function verifyApk(apk: Uint8Array): Promise<ApkSignature> {
  const eocd = findEocd(apk);
  if (eocd < 0) throw new Error('Not a ZIP file.');
  const v = new DataView(apk.buffer, apk.byteOffset, apk.byteLength);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (!hasSigningBlock(apk, cdOffset)) throw new Error('There is no APK signing block.');
  const size = Number(v.getBigUint64(cdOffset - 24, true));
  const blockOffset = cdOffset - size - 8;
  if (blockOffset < 0 || Number(v.getBigUint64(blockOffset, true)) !== size) throw new Error('The signing block sizes do not match.');

  const pairIds: number[] = [];
  let v2: Uint8Array | null = null;
  for (let at = blockOffset + 8; at < cdOffset - 24;) {
    const len = Number(v.getBigUint64(at, true));
    const id = v.getUint32(at + 8, true);
    pairIds.push(id);
    if (id === V2_BLOCK_ID) v2 = apk.subarray(at + 12, at + 8 + len);
    at += 8 + len;
  }
  if (!v2) throw new Error('There is no v2 signature.');
  const signers = items(items(v2)[0]);
  if (signers.length !== 1) throw new Error('Expected one signer.');
  const [signedData, signatures, publicKey] = items(signers[0]);
  const [digests, certs] = items(signedData);
  const digestRecord = items(digests)[0];
  const algorithm = new DataView(digestRecord.buffer, digestRecord.byteOffset).getUint32(0, true);
  const digest = items(digestRecord.subarray(4))[0];
  const certificate = items(certs)[0];
  const sigRecord = items(signatures)[0];
  const sigAlgorithm = new DataView(sigRecord.buffer, sigRecord.byteOffset).getUint32(0, true);
  const signature = items(sigRecord.subarray(4))[0];

  const c = subtle();
  const key = await c.importKey('spki', own(publicKey), RSA, false, ['verify']);
  const signatureValid = sigAlgorithm === algorithm && (await c.verify(RSA, key, own(signature), own(signedData)));

  const end = apk.slice(eocd);
  new DataView(end.buffer).setUint32(16, blockOffset, true);
  const computedDigest = await contentDigest([apk.subarray(0, blockOffset), apk.subarray(cdOffset, eocd), end]);
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
  const ok = algorithm === RSA_PKCS1_SHA256 && signatureValid && same(digest, computedDigest) && same(certificatePublicKey(certificate), publicKey);
  return {
    blockOffset,
    blockSize: size + 8,
    pairIds,
    algorithm,
    digest: digest.slice(),
    computedDigest,
    certificate: certificate.slice(),
    publicKey: publicKey.slice(),
    signatureValid,
    ok,
  };
}
