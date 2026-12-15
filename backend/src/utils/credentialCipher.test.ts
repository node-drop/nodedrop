import { expect, test } from 'bun:test';
import { createCipheriv, randomBytes } from 'node:crypto';
import { credentialKey, decryptCredential, encryptCredential } from './credentialCipher';
import { validateProduction } from '../config/production';

const data = { username: 'test', password: 'synthetic-ç', fields: [true, null, 2] };
const key = randomBytes(32);

test('new credential writes use distinct authenticated ciphertext', () => {
  const value = encryptCredential(data, key);
  expect(encryptCredential(data, key)).not.toBe(value);
  expect(value).not.toContain(data.password);
  expect(decryptCredential(value, key)).toEqual(data);
  expect(() => decryptCredential(value, randomBytes(32))).toThrow();
  for (const index of [1, 2, 3]) {
    const parts = value.split(':');
    parts[index] = (parts[index][0] === '0' ? '1' : '0') + parts[index].slice(1);
    expect(() => decryptCredential(parts.join(':'), key)).toThrow();
  }
  expect(() => decryptCredential(value + ':extra', key)).toThrow();
});

test('the legacy credential reader supports a verified transition to a new key', () => {
  const iv = randomBytes(16);
  const old = createCipheriv('aes-256-cbc', key, iv);
  const legacy = iv.toString('hex') + ':' + old.update(JSON.stringify(data), 'utf8', 'hex') + old.final('hex');
  const next = credentialKey(randomBytes(32).toString('hex'));
  const rotated = encryptCredential(decryptCredential(legacy, key), next);
  expect(decryptCredential(rotated, next)).toEqual(data);
  expect(() => decryptCredential(rotated, key)).toThrow();
});

test('production rejects missing, malformed and reused authentication or credential keys', () => {
  const url = 'https://workflow.example.com';
  const env = { NODE_ENV: 'production', BETTER_AUTH_URL: url, FRONTEND_URL: url, CORS_ORIGIN: url,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), CREDENTIAL_ENCRYPTION_KEY: key.toString('hex') };
  expect(() => validateProduction(env)).not.toThrow();
  for (const value of ['', undefined, 'short', 'change-in-production'.repeat(2)]) {
    expect(() => validateProduction({ ...env, BETTER_AUTH_SECRET: value })).toThrow();
    expect(() => validateProduction({ ...env, CREDENTIAL_ENCRYPTION_KEY: value })).toThrow();
  }
  expect(() => validateProduction({ ...env, BETTER_AUTH_SECRET: env.CREDENTIAL_ENCRYPTION_KEY })).toThrow();
});
