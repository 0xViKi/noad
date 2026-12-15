import { createHash, createPublicKey, createVerify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  extensionId,
  newPrivateKeyPem,
  packCrx3,
  publicKeyDer,
  updateManifestXml,
} from '../../scripts/crx.ts';

const key = newPrivateKeyPem();

/** Reads a protobuf length-delimited field list (enough for the CRX3 header). */
function fields(buf: Buffer): Map<number, Buffer[]> {
  const out = new Map<number, Buffer[]>();
  let i = 0;
  const varint = (): number => {
    let v = 0;
    let shift = 0;
    for (;;) {
      const b = buf[i++]!;
      v += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return v;
      shift += 7;
    }
  };
  while (i < buf.length) {
    const tag = varint();
    expect(tag & 7).toBe(2);
    const len = varint();
    const value = buf.subarray(i, i + len);
    i += len;
    out.set(tag >>> 3, [...(out.get(tag >>> 3) ?? []), value]);
  }
  return out;
}

describe('CRX3 packer', () => {
  it("derives the id from the public key, in Chromium's a–p alphabet", () => {
    const id = extensionId(key);
    expect(id).toMatch(/^[a-p]{32}$/);
    const hex = createHash('sha256').update(publicKeyDer(key)).digest('hex').slice(0, 32);
    expect([...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')).toBe(id);
  });

  it('writes a header whose signature verifies over the signed data and the zip', () => {
    const zip = Buffer.from('PK fake zip body');
    const crx = packCrx3(zip, key);
    expect(crx.subarray(0, 4).toString('latin1')).toBe('Cr24');
    expect(crx.readUInt32LE(4)).toBe(3);
    const headerLen = crx.readUInt32LE(8);
    const header = fields(crx.subarray(12, 12 + headerLen));
    expect(crx.subarray(12 + headerLen)).toEqual(zip);

    const proof = fields(header.get(2)![0]!);
    expect(proof.get(1)![0]).toEqual(publicKeyDer(key));
    const signedData = header.get(10000)![0]!;
    const crxId = fields(signedData).get(1)![0]!;
    expect(crxId).toEqual(createHash('sha256').update(publicKeyDer(key)).digest().subarray(0, 16));

    const len = Buffer.alloc(4);
    len.writeUInt32LE(signedData.length);
    const verify = createVerify('sha256');
    verify.update(Buffer.concat([Buffer.from('CRX3 SignedData\x00', 'latin1'), len, signedData, zip]));
    const pub = createPublicKey({ key: publicKeyDer(key), format: 'der', type: 'spki' });
    expect(verify.verify(pub, proof.get(2)![0]!)).toBe(true);
  });

  it('writes an update manifest naming the id, CRX URL and version', () => {
    const xml = updateManifestXml('a'.repeat(32), 'file:///opt/noad-full/noad-full.crx', '1.2.3');
    expect(xml).toContain(`appid='${'a'.repeat(32)}'`);
    expect(xml).toContain("codebase='file:///opt/noad-full/noad-full.crx'");
    expect(xml).toContain("version='1.2.3'");
  });
});
