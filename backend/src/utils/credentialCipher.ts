import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const header = Buffer.from('nodedrop:credential:v2');

export function credentialKey(value?: string): Buffer {
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) throw new Error('Invalid credential encryption key');
  return Buffer.from(value, 'hex');
}

export function encryptCredential(data: Record<string, unknown>, key: Buffer): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(header);
  const payload = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return ['v2', nonce.toString('hex'), payload.toString('hex'), cipher.getAuthTag().toString('hex')].join(':');
}

export function decryptCredential(value: string, key: Buffer): Record<string, unknown> {
  const parts = value.split(':');
  let plaintext: Buffer;
  if (parts.length === 4 && parts[0] === 'v2' && /^[a-f0-9]{24}$/i.test(parts[1]) &&
      /^(?:[a-f0-9]{2})+$/i.test(parts[2]) && /^[a-f0-9]{32}$/i.test(parts[3])) {
    const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex'));
    cipher.setAAD(header);
    cipher.setAuthTag(Buffer.from(parts[3], 'hex'));
    plaintext = Buffer.concat([cipher.update(Buffer.from(parts[2], 'hex')), cipher.final()]);
  } else if (parts.length === 2 && /^[a-f0-9]{32}$/i.test(parts[0]) && /^(?:[a-f0-9]{32})+$/i.test(parts[1])) {
    // Read existing CBC rows until the installation has completed offline rotation.
    const cipher = createDecipheriv('aes-256-cbc', key, Buffer.from(parts[0], 'hex'));
    plaintext = Buffer.concat([cipher.update(Buffer.from(parts[1], 'hex')), cipher.final()]);
  } else {
    throw new Error('Unsupported credential encoding');
  }
  const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid credential data');
  return parsed;
}
