// 審査への提出（CONFIRM=SUBMIT のときだけ実行）。
import { makeToken } from './asc-jwt.mjs';

const BUNDLE_ID = 'jp.teraitadashi.takibi';
const base = 'https://api.appstoreconnect.apple.com/v1';
const hdr = () => ({ Authorization: `Bearer ${makeToken()}`, 'Content-Type': 'application/json' });
async function call(method, p, body) {
  const res = await fetch(p.startsWith('http') ? p : base + p, { method, headers: hdr(), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {}
  return { status: res.status, json };
}
const errs = (r) => JSON.stringify(r.json.errors ?? r.json.meta ?? {}).slice(0, 3000);

if (process.env.CONFIRM !== 'SUBMIT') { console.log('CONFIRM is not SUBMIT: nothing submitted'); process.exit(0); }

const appId = (await call('GET', `/apps?filter[bundleId]=${BUNDLE_ID}`)).json.data?.[0]?.id;
if (!appId) { console.error('app not found'); process.exit(1); }
const versions = (await call('GET', `/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=5`)).json.data ?? [];
const version = versions.find((v) => v.attributes.appStoreState === 'PREPARE_FOR_SUBMISSION');
if (!version) { console.error('no version in PREPARE_FOR_SUBMISSION'); process.exit(1); }
console.log(`version ${version.attributes.versionString} ready`);

const sub = await call('POST', '/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: appId } } } } });
if (sub.status !== 201) { console.error(`create review submission: HTTP ${sub.status} ${errs(sub)}`); process.exit(1); }
const subId = sub.json.data.id;
console.log('review submission created');

const item = await call('POST', '/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: subId } }, appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } });
if (item.status !== 201) { console.error(`add item: HTTP ${item.status} ${errs(item)}`); process.exit(1); }
console.log('item added');

const fin = await call('PATCH', `/reviewSubmissions/${subId}`, { data: { type: 'reviewSubmissions', id: subId, attributes: { submitted: true } } });
if (fin.status !== 200) { console.error(`submit: HTTP ${fin.status} ${errs(fin)}`); process.exit(1); }
console.log(`submitted: state=${fin.json.data?.attributes?.state}`);
