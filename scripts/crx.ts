/**
 * CRX3 packaging without Chrome: a small protobuf header signed with
 * RSA-SHA256, followed by the zip. Format: Chromium's
 * components/crx_file/crx3.proto.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';

/** Protobuf length-delimited field (wire type 2). */
function field(num: number, payload: Buffer): Buffer {
  return Buffer.concat([varint((num << 3) | 2), varint(payload.length), payload]);
}

function varint(n: number): Buffer {
  const out: number[] = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return Buffer.from(out);
}

function uint32le(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}

export function newPrivateKeyPem(): string {
  return generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;
}

/** DER SubjectPublicKeyInfo of the key. */
export function publicKeyDer(privateKeyPem: string): Buffer {
  return createPublicKey(createPrivateKey(privateKeyPem)).export({ type: 'spki', format: 'der' });
}

/** Chromium extension id: first 128 bits of sha256(public key), hex digits mapped to a–p. */
export function extensionId(privateKeyPem: string): string {
  const hash = createHash('sha256').update(publicKeyDer(privateKeyPem)).digest('hex').slice(0, 32);
  return [...hash].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

export function packCrx3(zip: Buffer, privateKeyPem: string): Buffer {
  const pub = publicKeyDer(privateKeyPem);
  const crxId = createHash('sha256').update(pub).digest().subarray(0, 16);
  const signedHeaderData = field(1, crxId); // SignedData { crx_id }
  const toSign = Buffer.concat([
    Buffer.from('CRX3 SignedData\x00', 'binary'),
    uint32le(signedHeaderData.length),
    signedHeaderData,
    zip,
  ]);
  const signature = sign('sha256', toSign, createPrivateKey(privateKeyPem));
  const header = Buffer.concat([
    field(2, Buffer.concat([field(1, pub), field(2, signature)])), // sha256_with_rsa
    field(10000, signedHeaderData),
  ]);
  return Buffer.concat([Buffer.from('Cr24'), uint32le(3), uint32le(header.length), header, zip]);
}

export function updateManifestXml(id: string, crxUrl: string, version: string): string {
  return `<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='${id}'>
    <updatecheck codebase='${crxUrl}' version='${version}' />
  </app>
</gupdate>
`;
}
