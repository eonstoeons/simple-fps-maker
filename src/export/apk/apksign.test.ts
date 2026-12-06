import { createHash, X509Certificate } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { fromBase64 } from '../desktop/bytes';
import { readZip } from '../../project/zip';
import { deflatedRecord, storedRecord, writeApkZip } from './apkzip';
import { RSA_PKCS1_SHA256, SIGNING_BLOCK_MAGIC, V2_BLOCK_ID, certificatePublicKey, createSigningKey, signApk, verifyApk, type SigningKey } from './apksign';
import { children, readDer } from './der';

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The v2 digest worked out separately with Node's own SHA-256, straight from the scheme's description. */
function nodeDigest(apk: Uint8Array): Buffer {
  const v = view(apk);
  const eocd = apk.length - 22;
  const cd = v.getUint32(eocd + 16, true);
  const blockSize = Number(v.getBigUint64(cd - 24, true)) + 8;
  const block = cd - blockSize;
  const end = Buffer.from(apk.subarray(eocd));
  end.writeUInt32LE(block, 16);
  const sections = [apk.subarray(0, block), apk.subarray(cd, eocd), end];
  const chunkDigests: Buffer[] = [];
  for (const s of sections)
    for (let at = 0; at < s.length; at += 1 << 20) {
      const part = s.subarray(at, Math.min(at + (1 << 20), s.length));
      const head = Buffer.alloc(5);
      head[0] = 0xa5;
      head.writeUInt32LE(part.length, 1);
      chunkDigests.push(createHash('sha256').update(head).update(part).digest());
    }
  const head = Buffer.alloc(5);
  head[0] = 0x5a;
  head.writeUInt32LE(chunkDigests.length, 1);
  return createHash('sha256').update(head).update(Buffer.concat(chunkDigests)).digest();
}

let key: SigningKey;
beforeAll(async () => {
  key = await createSigningKey('Night Run', new Date(Date.UTC(2026, 11, 6, 12, 0, 0)));
});

async function sampleZip(big = false): Promise<Uint8Array> {
  const records = [
    await deflatedRecord('AndroidManifest.xml', new TextEncoder().encode('manifest '.repeat(50))),
    storedRecord('resources.arsc', new Uint8Array(301).fill(7)),
    storedRecord('res/a.png', new Uint8Array(55).fill(1)),
  ];
  // Over 2 MB, so the digest runs over several 1 MB chunks.
  if (big)
    records.push(
      storedRecord(
        'assets/big.bin',
        Uint8Array.from({ length: 2_500_000 }, (_, i) => (i * 31) & 0xff),
      ),
    );
  return writeApkZip(records).bytes;
}

describe('APK signature scheme v2', () => {
  it('makes a key with a self-signed X.509 certificate that holds its public key', async () => {
    const cert = fromBase64(key.certificate);
    expect(certificatePublicKey(cert)).toEqual(fromBase64(key.publicKey));
    // Node reads the certificate and checks its signature.
    const x = new X509Certificate(Buffer.from(cert));
    expect(x.subject).toBe('CN=Night Run');
    expect(x.issuer).toBe('CN=Night Run');
    expect(x.verify(x.publicKey)).toBe(true);
    expect(x.publicKey.asymmetricKeyDetails?.modulusLength).toBe(2048);
    expect(new Date(x.validFrom).toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(new Date(x.validTo).getUTCFullYear()).toBe(2076); // GeneralizedTime after 2049
    // Signed with SHA-256 with RSA.
    const algo = children(children(readDer(cert))[1])[0];
    expect(Buffer.from(algo.value).toString('hex')).toBe('2a864886f70d01010b');
  });

  it('signs: the block parses, the signature verifies and the digest matches a recomputation', async () => {
    for (const big of [false, true]) {
      const zip = await sampleZip(big);
      const apk = await signApk(zip, key);
      const v = view(apk);
      const eocd = apk.length - 22;
      const cd = v.getUint32(eocd + 16, true);
      // The block sits right before the central directory, which moved by the block's size.
      expect(new TextDecoder().decode(apk.subarray(cd - 16, cd))).toBe(SIGNING_BLOCK_MAGIC);
      const zipCd = view(zip).getUint32(zip.length - 22 + 16, true);
      const blockSize = cd - zipCd;
      expect(Number(v.getBigUint64(zipCd, true))).toBe(blockSize - 8);
      expect(Number(v.getBigUint64(cd - 24, true))).toBe(blockSize - 8);
      expect(apk.subarray(0, zipCd)).toEqual(zip.subarray(0, zipCd));
      expect(apk.subarray(cd, eocd)).toEqual(zip.subarray(zipCd, zip.length - 22));

      const sig = await verifyApk(apk);
      expect(sig.pairIds).toEqual([V2_BLOCK_ID]);
      expect(sig.algorithm).toBe(RSA_PKCS1_SHA256);
      expect(sig.signatureValid).toBe(true);
      expect(sig.ok).toBe(true);
      expect(Buffer.from(sig.digest).equals(nodeDigest(apk))).toBe(true);
      expect(Buffer.from(sig.computedDigest).equals(nodeDigest(apk))).toBe(true);
      expect(sig.certificate).toEqual(fromBase64(key.certificate));
      expect(sig.publicKey).toEqual(fromBase64(key.publicKey));
      // Still an ordinary ZIP for everyone else.
      expect((await readZip(apk)).get('res/a.png')).toEqual(new Uint8Array(55).fill(1));
    }
  });

  it('notices any change to a signed app', async () => {
    const apk = await signApk(await sampleZip(), key);
    const changed = apk.slice();
    changed[40] ^= 1;
    const sig = await verifyApk(changed);
    expect(sig.signatureValid).toBe(true);
    expect(sig.ok).toBe(false);
    await expect(signApk(apk, key)).rejects.toThrow(/signed already/);
  });

  it('signs with the same certificate every time the same key is used', async () => {
    const a = await verifyApk(await signApk(await sampleZip(), key));
    const b = await verifyApk(await signApk(await sampleZip(true), key));
    expect(a.certificate).toEqual(b.certificate);
    const other = await createSigningKey('Someone Else');
    const c = await verifyApk(await signApk(await sampleZip(), other));
    expect(c.ok).toBe(true);
    expect(c.certificate).not.toEqual(a.certificate);
  });
});
