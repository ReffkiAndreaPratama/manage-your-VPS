import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotp, totp, verifyTotp, base32Decode, base32Encode, generateTotpSecret, generateBackupCodes, hashBackupCode } from '../src/totp';

// RFC 4226 test secret "12345678901234567890" (ASCII) -> base32.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

test('base32 roundtrip', () => {
  const buf = Buffer.from([0, 1, 2, 3, 254, 255, 16]);
  assert.deepEqual(base32Decode(base32Encode(buf)), buf);
});

test('HOTP RFC4226 first value', () => {
  assert.equal(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(hotp(RFC_SECRET, 0, 6), '755224');
});

test('TOTP verify accepts current +/- window, rejects invalid', () => {
  const secret = generateTotpSecret();
  const T = 1_700_000_000_000; // fixed time
  const token = totp(secret, T);
  assert.equal(verifyTotp(secret, token, 1, T), true);
  // one step off still accepted with window=1
  const tokenPrev = totp(secret, T - 30000);
  assert.equal(verifyTotp(secret, tokenPrev, 1, T), true);
  // two steps off rejected
  const tokenOld = totp(secret, T - 60000);
  assert.equal(verifyTotp(secret, tokenOld, 1, T), false);
  // wrong token rejected
  const wrong = token === '000000' ? '111111' : '000000';
  assert.equal(verifyTotp(secret, wrong, 1, T), false);
  assert.equal(verifyTotp(secret, 'abc', 1, T), false);
  assert.equal(verifyTotp(secret, token, 1, T + 60000), false); // far future
});

test('backup codes are random + hashed', () => {
  const codes = generateBackupCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  const h = hashBackupCode(codes[0]);
  assert.notEqual(h, codes[0]);
  assert.equal(h, hashBackupCode(codes[0].toLowerCase()));
});
