// 買い切り商品（無制限プラン）の登録。APPLY=true のときだけ書き込む。既にある項目は作り直さない。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { makeToken } from './asc-jwt.mjs';

const APPLY = process.env.APPLY === 'true';
const BUNDLE_ID = 'jp.teraitadashi.takibi';
const PRODUCT_ID = 'jp.teraitadashi.takibi.unlimited';
const NAME = '無制限プラン';
const DESCRIPTION = 'ポイントを使わず、すべての薪と道具で遊べます';
const PRICE = 100;
const SHOT = 'resources/iap-review.png';

const host = 'https://api.appstoreconnect.apple.com';
const token = makeToken();
async function call(method, p, body, soft = false) {
  const r = await fetch(host + p, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  const j = t ? JSON.parse(t) : {};
  if (r.status >= 300) {
    if (soft) return null;
    console.error(`${method} ${p.split('?')[0]}: HTTP ${r.status} ${JSON.stringify(j.errors).slice(0, 900)}`);
    process.exit(1);
  }
  return j;
}

const appId = (await call('GET', `/v1/apps?filter[bundleId]=${BUNDLE_ID}`)).data[0].id;
let iap = (await call('GET', `/v1/apps/${appId}/inAppPurchasesV2?filter[productId]=${PRODUCT_ID}`)).data[0];
if (!iap) {
  if (!APPLY) { console.log('[dry-run] would create the in-app purchase'); process.exit(0); }
  iap = (await call('POST', '/v2/inAppPurchases', { data: { type: 'inAppPurchases', attributes: { name: NAME, productId: PRODUCT_ID, inAppPurchaseType: 'NON_CONSUMABLE', familySharable: false, reviewNote: 'Tap "ポイント" at the top left, then "無制限プランを購入". After purchase, every item can be used without points.' }, relationships: { app: { data: { type: 'apps', id: appId } } } } })).data;
  console.log('created');
}
const rel = { inAppPurchaseV2: { data: { type: 'inAppPurchases', id: iap.id } } };
if (APPLY) {
  const locs = (await call('GET', `/v2/inAppPurchases/${iap.id}/inAppPurchaseLocalizations`)).data;
  if (!locs.some((l) => l.attributes.locale === 'ja')) await call('POST', '/v1/inAppPurchaseLocalizations', { data: { type: 'inAppPurchaseLocalizations', attributes: { locale: 'ja', name: NAME, description: DESCRIPTION }, relationships: rel } });

  if (!(await call('GET', `/v2/inAppPurchases/${iap.id}/iapPriceSchedule`, null, true))?.data) {
    let next = `/v2/inAppPurchases/${iap.id}/pricePoints?filter[territory]=JPN&limit=200`;
    let point;
    while (next && !point) {
      const j = await call('GET', next);
      point = j.data.find((p) => Number(p.attributes.customerPrice) === PRICE);
      next = j.links?.next?.replace(host, '');
    }
    if (!point) { console.error(`price point ${PRICE} not found`); process.exit(1); }
    await call('POST', '/v1/inAppPurchasePriceSchedules', {
      data: { type: 'inAppPurchasePriceSchedules', relationships: { inAppPurchase: { data: { type: 'inAppPurchases', id: iap.id } }, baseTerritory: { data: { type: 'territories', id: 'JPN' } }, manualPrices: { data: [{ type: 'inAppPurchasePrices', id: '${p}' }] } } },
      included: [{ type: 'inAppPurchasePrices', id: '${p}', attributes: { startDate: null }, relationships: { inAppPurchaseV2: rel.inAppPurchaseV2, inAppPurchasePricePoint: { data: { type: 'inAppPurchasePricePoints', id: point.id } } } }],
    });
  }
  if (!(await call('GET', `/v2/inAppPurchases/${iap.id}/inAppPurchaseAvailability`, null, true))?.data) {
    await call('POST', '/v1/inAppPurchaseAvailabilities', { data: { type: 'inAppPurchaseAvailabilities', attributes: { availableInNewTerritories: false }, relationships: { inAppPurchase: { data: { type: 'inAppPurchases', id: iap.id } }, availableTerritories: { data: [{ type: 'territories', id: 'JPN' }] } } } });
  }
  if (!(await call('GET', `/v2/inAppPurchases/${iap.id}/appStoreReviewScreenshot`, null, true))?.data) {
    const buf = fs.readFileSync(SHOT);
    const s = (await call('POST', '/v1/inAppPurchaseAppStoreReviewScreenshots', { data: { type: 'inAppPurchaseAppStoreReviewScreenshots', attributes: { fileName: 'iap-review.png', fileSize: buf.length }, relationships: rel } })).data;
    for (const op of s.attributes.uploadOperations) {
      const r = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])), body: buf.subarray(op.offset, op.offset + op.length) });
      if (!r.ok) { console.error(`screenshot upload: HTTP ${r.status}`); process.exit(1); }
    }
    await call('PATCH', `/v1/inAppPurchaseAppStoreReviewScreenshots/${s.id}`, { data: { type: 'inAppPurchaseAppStoreReviewScreenshots', id: s.id, attributes: { uploaded: true, sourceFileChecksum: crypto.createHash('md5').update(buf).digest('hex') } } });
  }
}
// 読み戻して確認
const now = (await call('GET', `/v2/inAppPurchases/${iap.id}`)).data.attributes;
const prices = await call('GET', `/v1/inAppPurchasePriceSchedules/${iap.id}/manualPrices?include=inAppPurchasePricePoint,territory`, null, true);
console.log(JSON.stringify({ state: now.state, type: now.inAppPurchaseType, productId: now.productId, price: prices?.included?.filter((x) => x.type === 'inAppPurchasePricePoints').map((x) => x.attributes.customerPrice) }));
