import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { encodeQr } from '../src/lib/qrencode.js';
import { buildOtpauthUri } from '../src/lib/otpauth.js';
import { createAccount } from '../src/lib/accounts.js';

const jsQR = createRequire(import.meta.url)('jsqr');

/** Dibuja la matriz con zona de silencio y la lee con jsQR, como haría una cámara. */
function decode(modules, scale = 4) {
  const quiet = 4;
  const n = (modules.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const my = Math.floor(y / scale) - quiet;
      const mx = Math.floor(x / scale) - quiet;
      if (modules[my]?.[mx]) data.fill(0, (y * n + x) * 4, (y * n + x) * 4 + 3);
    }
  }
  return jsQR(data, n, n)?.data ?? null;
}

test('el QR se lee con jsQR en todos los tamaños habituales', () => {
  // Longitudes que caen en versiones distintas: sin y con alineación, con información de versión (≥7)
  // y con contador de 16 bits (≥10).
  for (const len of [1, 14, 20, 60, 100, 150, 230, 300, 420, 600]) {
    const text = 'otpauth://totp/A?secret=' + 'JBSWY3DPEHPK3PXP'.repeat(40).slice(0, Math.max(0, len - 24));
    const value = text.slice(0, len);
    const modules = encodeQr(value);
    assert.equal(decode(modules), value, `longitud ${len} (versión ${(modules.length - 17) / 4})`);
  }
});

test('el enlace otpauth de una cuenta (con UTF-8) sobrevive al QR', () => {
  const acc = createAccount({ secret: 'JBSWY3DPEHPK3PXP', issuer: 'Señor Café', account: 'josé@example.com', digits: 8 });
  const uri = buildOtpauthUri(acc);
  assert.equal(decode(encodeQr(uri)), uri);
});

test('rechaza textos que no caben', () => {
  assert.throws(() => encodeQr('x'.repeat(3000)));
});
