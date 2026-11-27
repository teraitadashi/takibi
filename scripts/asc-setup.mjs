// バンドルIDの登録（APPLY=true のときだけ作成）。既にあれば何もしない。値は表示しない。
import { makeToken } from './asc-jwt.mjs';

const BUNDLE_ID = 'jp.teraitadashi.takibi';
const NAME = 'Hibiyori Bonfire';
const base = 'https://api.appstoreconnect.apple.com/v1';
const headers = { Authorization: `Bearer ${makeToken()}`, 'Content-Type': 'application/json' };

const found = await fetch(`${base}/bundleIds?filter[identifier]=${BUNDLE_ID}`, { headers }).then((r) => r.json());
if (found.data?.length) {
  console.log('bundle ID already registered: skip');
  process.exit(0);
}
if (process.env.APPLY !== 'true') {
  console.log('bundle ID not registered. APPLY=false, so nothing created (dry run).');
  process.exit(0);
}
const res = await fetch(`${base}/bundleIds`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ data: { type: 'bundleIds', attributes: { identifier: BUNDLE_ID, name: NAME, platform: 'IOS' } } }),
});
const body = await res.json().catch(() => ({}));
if (res.status !== 201) {
  console.error(`create failed: HTTP ${res.status}`, JSON.stringify(body.errors ?? {}).slice(0, 1500));
  process.exit(1);
}
console.log('bundle ID registered: created');
