// TestFlight: ビルドの処理状態を確認し、有効なビルドを内部テストグループに入れ、テスターを追加する。
import { makeToken } from './asc-jwt.mjs';

const BUNDLE_ID = 'jp.teraitadashi.takibi';
const base = 'https://api.appstoreconnect.apple.com/v1';
const headers = () => ({ Authorization: `Bearer ${makeToken()}`, 'Content-Type': 'application/json' });
const TESTER_EMAIL = process.env.TESTER_EMAIL;

async function call(method, p, body) {
  const res = await fetch(base + p, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {}
  return { status: res.status, json };
}

const app = await call('GET', `/apps?filter[bundleId]=${BUNDLE_ID}`);
const appId = app.json.data?.[0]?.id;
if (!appId) { console.error(`app not found for bundle id (HTTP ${app.status})`); process.exit(1); }
console.log('app found');

const builds = await call('GET', `/builds?filter[app]=${appId}&sort=-uploadedDate&limit=5`);
const list = builds.json.data ?? [];
for (const b of list) {
  console.log(`build ${b.attributes.version} uploaded=${b.attributes.uploadedDate} state=${b.attributes.processingState}`);
}
const valid = list.find((b) => b.attributes.processingState === 'VALID');
if (!valid) { console.log('no VALID build yet (still processing or failed)'); process.exit(0); }

const groups = await call('GET', `/betaGroups?filter[app]=${appId}&limit=50`);
let internal = (groups.json.data ?? []).find((g) => g.attributes.isInternalGroup);
if (!internal) {
  const created = await call('POST', '/betaGroups', {
    data: {
      type: 'betaGroups',
      attributes: { name: 'Internal Testers', isInternalGroup: true, hasAccessToAllBuilds: true },
      relationships: { app: { data: { type: 'apps', id: appId } } },
    },
  });
  console.log(`create internal group: HTTP ${created.status} ${created.status >= 300 ? JSON.stringify(created.json.errors ?? {}).slice(0, 600) : ''}`);
  if (created.status !== 201) { process.exit(1); }
  internal = created.json.data;
}
console.log('internal group ready');

const addBuild = await call('POST', `/betaGroups/${internal.id}/relationships/builds`, { data: [{ type: 'builds', id: valid.id }] });
console.log(`add build to internal group: HTTP ${addBuild.status}`);

if (TESTER_EMAIL) {
  const tester = await call('POST', '/betaTesters', {
    data: {
      type: 'betaTesters',
      attributes: { email: TESTER_EMAIL, firstName: 'Tadashi', lastName: 'Terai' },
      relationships: { betaGroups: { data: [{ type: 'betaGroups', id: internal.id }] } },
    },
  });
  if (tester.status === 201) console.log('tester added to internal group');
  else console.log(`tester add: HTTP ${tester.status} ${JSON.stringify(tester.json.errors ?? {}).slice(0, 600)}`);
}
