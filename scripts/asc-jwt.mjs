// App Store Connect API 用のJWTを作る（ES256）。鍵や値は表示しない。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function makeToken() {
  const keyId = process.env.ASC_KEY_ID;
  const issuer = process.env.ASC_ISSUER_ID;
  const pem = process.env.ASC_KEY_P8;
  if (!keyId || !issuer || !pem) throw new Error('ASC_KEY_ID / ASC_ISSUER_ID / ASC_KEY_P8 が未設定です');
  const b64u = (buf) => Buffer.from(buf).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ iss: issuer, iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' }));
  const data = `${header}.${payload}`;
  const key = crypto.createPrivateKey(pem.replace(/\\n/g, '\n'));
  const sig = crypto.sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64u(sig)}`;
}

export function savePrivateKeyFile() {
  const dir = path.join(os.homedir(), '.appstoreconnect', 'private_keys');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `AuthKey_${process.env.ASC_KEY_ID}.p8`);
  fs.writeFileSync(file, process.env.ASC_KEY_P8.replace(/\\n/g, '\n'), { mode: 0o600 });
  return file;
}
