// 読み取り専用の接続テスト。結果の値（ID・名前）は表示せず、件数と状態だけを出す。
import { makeToken } from './asc-jwt.mjs';

const BUNDLE_ID = 'jp.teraitadashi.takibi';
const base = 'https://api.appstoreconnect.apple.com/v1';

async function get(pathAndQuery) {
  const res = await fetch(base + pathAndQuery, { headers: { Authorization: `Bearer ${makeToken()}` } });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const bundles = await get(`/bundleIds?filter[identifier]=${BUNDLE_ID}`);
console.log(`bundleIds lookup: HTTP ${bundles.status}, matches=${bundles.body.data?.length ?? 'n/a'}`);

const apps = await get(`/apps?filter[bundleId]=${BUNDLE_ID}`);
console.log(`apps lookup by bundle id: HTTP ${apps.status}, matches=${apps.body.data?.length ?? 'n/a'}`);

const all = await get(`/apps?limit=50`);
console.log(`apps total visible to key: HTTP ${all.status}, count=${all.body.data?.length ?? 'n/a'}`);

if (bundles.status !== 200 || apps.status !== 200) {
  console.error(JSON.stringify(bundles.body.errors ?? apps.body.errors ?? {}, null, 2).slice(0, 2000));
  process.exit(1);
}
