// 審査への提出。事前チェックは毎回行い、CONFIRM=SUBMIT のときだけ提出する。
import fs from 'node:fs';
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

const data = async (p) => {
  const r = await call('GET', p);
  if (r.status !== 200) { console.error(`GET ${p.split('?')[0]}: HTTP ${r.status} ${errs(r)}`); process.exit(1); }
  return r.json.data;
};

const appId = (await data(`/apps?filter[bundleId]=${BUNDLE_ID}`))[0]?.id;
if (!appId) { console.error('app not found'); process.exit(1); }
const version = (await data(`/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=5`))
  .find((v) => ['PREPARE_FOR_SUBMISSION', 'REJECTED', 'METADATA_REJECTED', 'DEVELOPER_REJECTED'].includes(v.attributes.appStoreState));
if (!version) { console.error('no submittable version'); process.exit(1); }

// --- 事前チェック：1つでも不合格なら提出しない ---
const ng = [];
const check = (name, ok) => { console.log(`${ok ? 'OK' : 'NG'} ${name}`); if (!ok) ng.push(name); };
const html = fs.readFileSync('app/index.html', 'utf8');
const wf = fs.readFileSync('.github/workflows/ios-testflight.yml', 'utf8');
const unitPub = html.match(/rewardedId: 'ca-app-(pub-\d+)\//)?.[1];
const appPub = wf.match(/GADApplicationIdentifier string ca-app-(pub-\d+)~/)?.[1];
check('本番の広告IDを使用', !!unitPub && unitPub === appPub && unitPub !== 'pub-3940256099942544');
const ads = await fetch('https://teraitadashi.github.io/app-ads.txt').then((r) => (r.ok ? r.text() : ''));
check('app-ads.txt のパブリッシャーIDが一致', !!unitPub && ads.includes(unitPub));
const locs = await data(`/appStoreVersions/${version.id}/appStoreVersionLocalizations`);
check('marketingUrl（全言語）', locs.length > 0 && locs.every((l) => l.attributes.marketingUrl?.startsWith('https://teraitadashi.github.io')));
const info = (await data(`/apps/${appId}/appInfos`)).find((i) => i.attributes.appStoreState !== 'READY_FOR_SALE');
const age = info ? (await data(`/appInfos/${info.id}/ageRatingDeclaration`)).attributes : {};
check('年齢制限の未回答なし', age.sharedLocation === false && age.datingAndRelationships === false);
const review = await data(`/appStoreVersions/${version.id}/appStoreReviewDetail`);
check('審査メモ', review?.attributes.notes?.includes('SCREEN RECORDING'));
const files = review ? (await data(`/appStoreReviewDetails/${review.id}/appStoreReviewAttachments`)) : [];
check('購入の流れを含む画面収録を添付', files.length > 0 && files.every((f) => f.attributes.fileName === 'screen-recording-purchase.mp4'));
const build = await data(`/appStoreVersions/${version.id}/build`);
check('課金を含むビルド（9以降）', Number(build?.attributes.version) > 8);
const iap = (await data(`/apps/${appId}/inAppPurchasesV2?filter[productId]=${BUNDLE_ID}.unlimited`))[0];
check('買い切り商品が提出できる状態', iap?.attributes.state === 'READY_TO_SUBMIT');
const iapVersion = iap ? (await call('GET', `https://api.appstoreconnect.apple.com/v2/inAppPurchases/${iap.id}/versions`)).json.data?.[0] : null;
check('買い切り商品の審査用バージョン', !!iapVersion);
check('アプリ内の商品IDと一致', !!iap && html.includes(`UNLIMITED_ID = '${iap.attributes.productId}'`));
if (ng.length) { console.error(`不合格 ${ng.length} 件のため提出しません`); process.exit(1); }
if (process.env.CONFIRM !== 'SUBMIT') { console.log('CONFIRM is not SUBMIT: check only'); process.exit(0); }

const must = (r, what) => { if (r.status >= 300) { console.error(`${what}: HTTP ${r.status} ${errs(r)}`); process.exit(1); } return r; };
const subs = await data(`/reviewSubmissions?filter[app]=${appId}&filter[state]=UNRESOLVED_ISSUES,READY_FOR_REVIEW&limit=20`);
let sub = subs.find((x) => x.attributes.state === 'UNRESOLVED_ISSUES');
if (sub) {
  // 却下された提出：項目を解決済みにして同じ提出を出し直す
  for (const it of await data(`/reviewSubmissions/${sub.id}/items`)) {
    if (it.attributes.state === 'REJECTED') must(await call('PATCH', `/reviewSubmissionItems/${it.id}`, { data: { type: 'reviewSubmissionItems', id: it.id, attributes: { resolved: true } } }), 'resolve item');
  }
} else {
  sub = subs[0] ?? must(await call('POST', '/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: appId } } } } }), 'create submission').json.data;
  if (!(await data(`/reviewSubmissions/${sub.id}/items`)).length) must(await call('POST', '/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } }), 'add item');
}
// 買い切り商品も同じ提出に入れる。アプリと商品の両方が入ったことを確かめてから提出する
const addIap = await call('POST', '/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, inAppPurchaseVersion: { data: { type: 'inAppPurchaseVersions', id: iapVersion.id } } } } });
const items = await data(`/reviewSubmissions/${sub.id}/items`);
if (addIap.status >= 300) console.error(`add purchase: HTTP ${addIap.status} ${errs(addIap)}`);
if (items.length !== 2) { console.error(`項目が ${items.length} 件（必要：2件）のため提出しません`); process.exit(1); }
const fin = must(await call('PATCH', `/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } }), 'submit');
console.log(`submitted: state=${fin.json.data?.attributes?.state}`);
