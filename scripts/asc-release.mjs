// 掲載情報の設定（APPLY=true のときだけ書き込む）。値（電話番号など）は表示しない。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { makeToken } from './asc-jwt.mjs';

const APPLY = process.env.APPLY === 'true';
const BUNDLE_ID = 'jp.teraitadashi.takibi';
const APP_NAME = '焚き火日和 Campfire Calm';
const SUBTITLE = '実写の焚き火で心を休める';
const KEYWORDS = '焚き火,キャンプ,癒し,リラックス,たき火,焚き火台,ソロキャンプ,放置,ゲーム,ヒーリング';
const DESCRIPTION = `焚き火日和は、実写の焚き火とキャンプ道具で、ゆっくり火を育てる癒やしのゲームです。

夜のキャンプサイトを選び、焚き火台を置いて、火口から薪へと火を移していきます。炎の揺らぎや薪のはぜる音を楽しみながら、好きなペースで過ごせます。

・実写の星空、紅葉、雪景色のキャンプサイト
・ステンレスのコンパクト台、メッシュスタンド、石組みサークルなど、焚き火台を選べます
・火口、薪、道具を組み合わせて、炎の勢いを調整します
・遊び終わると、炎の勢いと点火時間に応じた結果が表示されます

無料でプレイできます。寝る前や休憩のひとときに、焚き火の時間をお楽しみください。`;
const PRIVACY_URL = 'https://teraitadashi.github.io/takibi/privacy/';
const SUPPORT_URL = 'https://teraitadashi.github.io/takibi/support/';
const REVIEW_NOTES = `This app is free. Players can watch a full-screen rewarded interstitial ad (Google AdMob, test ad unit during review) to earn in-game points. No in-app purchases. Ads are shown only after the player taps the "全画面広告を見て獲得" button; a "不適切な広告を報告する" link is provided next to it. ATT permission is requested on the first ad. The app works offline and requires no account.`;
const SCREENSHOTS_DIR = 'app/store';
const SCREENSHOT_SET = 'APP_IPHONE_67';

const base = 'https://api.appstoreconnect.apple.com/v1';
const hdr = () => ({ Authorization: `Bearer ${makeToken()}`, 'Content-Type': 'application/json' });
async function call(method, p, body) {
  const res = await fetch(p.startsWith('http') ? p : base + p, { method, headers: hdr(), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {}
  return { status: res.status, json };
}
const log = (msg) => console.log(msg);
const errs = (r) => JSON.stringify(r.json.errors ?? {}).slice(0, 500);
const dry = (what) => log(`[dry-run] would ${what}`);

// 1. アプリ
const app = (await call('GET', `/apps?filter[bundleId]=${BUNDLE_ID}`)).json.data?.[0];
if (!app) { console.error('app not found'); process.exit(1); }
const appId = app.id;
log('app found');

// 2. 有効なビルド
const builds = (await call('GET', `/builds?filter[app]=${appId}&filter[processingState]=VALID&sort=-uploadedDate&limit=1`)).json.data ?? [];
const build = builds[0];
if (!build) { console.error('no VALID build'); process.exit(1); }
log(`valid build: ${build.attributes.version}`);

// 3. バージョン（1.0）
let versions = (await call('GET', `/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=5`)).json.data ?? [];
let version = versions.find((v) => ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'].includes(v.attributes.appStoreState));
if (!version) {
  if (!APPLY) { dry('create app store version 1.0'); }
  else {
    const r = await call('POST', '/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: '1.0' }, relationships: { app: { data: { type: 'apps', id: appId } } } } });
    if (r.status !== 201) { console.error(`create version: HTTP ${r.status} ${errs(r)}`); process.exit(1); }
    version = r.json.data;
    log('created version 1.0');
  }
} else log(`version found: ${version.attributes.versionString} (${version.attributes.appStoreState})`);

if (version) {
  if (APPLY) {
    const r = await call('PATCH', `/appStoreVersions/${version.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
    log(`attach build: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
  } else dry('attach build');
}

// 4. アプリ情報（カテゴリ・名前）
const infos = (await call('GET', `/apps/${appId}/appInfos`)).json.data ?? [];
const appInfo = infos[0];
if (appInfo && APPLY) {
  const r = await call('PATCH', `/appInfos/${appInfo.id}`, { data: { type: 'appInfos', id: appInfo.id, relationships: { primaryCategory: { data: { type: 'appCategories', id: 'GAMES' } } } } });
  log(`primary category GAMES: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
}
if (appInfo) {
  const locs = (await call('GET', `/appInfos/${appInfo.id}/appInfoLocalizations`)).json.data ?? [];
  const ja = locs.find((l) => l.attributes.locale === 'ja');
  const attrs = { name: APP_NAME, subtitle: SUBTITLE, privacyPolicyUrl: PRIVACY_URL };
  if (APPLY) {
    const r = ja
      ? await call('PATCH', `/appInfoLocalizations/${ja.id}`, { data: { type: 'appInfoLocalizations', id: ja.id, attributes: attrs } })
      : await call('POST', '/appInfoLocalizations', { data: { type: 'appInfoLocalizations', attributes: { locale: 'ja', ...attrs }, relationships: { appInfo: { data: { type: 'appInfos', id: appInfo.id } } } } });
    log(`app info localization ja: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
  } else dry('set app info localization ja');
}

// 5. 年齢制限（すべて なし＝4+）
if (appInfo && APPLY) {
  const age = await call('GET', `/appInfos/${appInfo.id}/ageRatingDeclaration`);
  if (age.status === 200 && age.json.data) {
    const none = {};
    for (const k of ['alcoholTobaccoOrDrugUseOrReferences','contests','gamblingSimulated','gunsOrOtherWeapons','horrorOrFearThemes','matureOrSuggestiveThemes','medicalOrTreatmentInformation','profanityOrCrudeHumor','sexualContentGraphicAndNudity','sexualContentOrNudity','violenceCartoonOrFantasy','violenceRealistic','violenceRealisticProlongedGraphicOrSadistic']) none[k] = 'NONE';
    none.socialMedia = false; none.gambling = false; none.unrestrictedWebAccess = false; none.lootBox = false; none.messagingAndChat = false; none.userGeneratedContent = false; none.advertising = true; none.healthOrWellnessTopics = false; none.parentalControls = false; none.ageAssurance = false;
    const r = await call('PATCH', `/ageRatingDeclarations/${age.json.data.id}`, { data: { type: 'ageRatingDeclarations', id: age.json.data.id, attributes: none } });
    log(`age rating: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
  } else log(`age rating declaration not readable: HTTP ${age.status}`);
}

// 6. バージョンのローカライズ（説明文・キーワード・URL）
if (version) {
  const vlocs = (await call('GET', `/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).json.data ?? [];
  const vja = vlocs.find((l) => l.attributes.locale === 'ja');
  const vattrs = { description: DESCRIPTION, keywords: KEYWORDS, supportUrl: SUPPORT_URL, promotionalText: '無料でプレイできる、実写の焚き火ゲームです。' };
  if (APPLY) {
    const r = vja
      ? await call('PATCH', `/appStoreVersionLocalizations/${vja.id}`, { data: { type: 'appStoreVersionLocalizations', id: vja.id, attributes: vattrs } })
      : await call('POST', '/appStoreVersionLocalizations', { data: { type: 'appStoreVersionLocalizations', attributes: { locale: 'ja', ...vattrs }, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } });
    log(`version localization ja: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
    const locId = vja?.id ?? r.json.data?.id;
    if (locId && fs.existsSync(SCREENSHOTS_DIR)) {
      const setR = await call('POST', '/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: SCREENSHOT_SET }, relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: locId } } } } });
      log(`screenshot set ${SCREENSHOT_SET}: HTTP ${setR.status} ${setR.status >= 300 ? errs(setR) : ''}`);
      let setId = setR.json.data?.id;
      if (!setId) {
        const sets = (await call('GET', `/appStoreVersionLocalizations/${locId}/appScreenshotSets`)).json.data ?? [];
        const existing = sets.find((x) => x.attributes.screenshotDisplayType === SCREENSHOT_SET);
        if (existing) {
          setId = existing.id;
          const shots = (await call('GET', `/appScreenshotSets/${setId}/appScreenshots`)).json.data ?? [];
          for (const sh of shots) {
            const d = await call('DELETE', `/appScreenshots/${sh.id}`);
            log(`delete old screenshot ${sh.attributes.fileName}: HTTP ${d.status}`);
          }
        }
      }
      if (setId) {
        const files = fs.readdirSync(SCREENSHOTS_DIR).filter((f) => f.endsWith('.png')).sort();
        for (const f of files) {
          const buf = fs.readFileSync(path.join(SCREENSHOTS_DIR, f));
          const res = await call('POST', '/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: f, fileSize: buf.length }, relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } } } } });
          if (res.status !== 201) { log(`screenshot ${f} reserve: HTTP ${res.status} ${errs(res)}`); continue; }
          for (const op of res.json.data.attributes.uploadOperations) {
            const slice = buf.subarray(op.offset, op.offset + op.length);
            const headers = Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value]));
            await fetch(op.url, { method: op.method, headers, body: slice });
          }
          const md5 = crypto.createHash('md5').update(buf).digest('hex');
          const c = await call('PATCH', `/appScreenshots/${res.json.data.id}`, { data: { type: 'appScreenshots', id: res.json.data.id, attributes: { uploaded: true, sourceFileChecksum: md5 } } });
          log(`screenshot ${f} commit: HTTP ${c.status} ${c.status >= 300 ? errs(c) : ''}`);
        }
      }
    }
  } else dry('set version localization ja (description, keywords, support URL) and upload screenshots');
}

// 6b. 著作権表記・コンテンツの権利
if (version && APPLY) {
  const cr = await call('PATCH', `/appStoreVersions/${version.id}`, { data: { type: 'appStoreVersions', id: version.id, attributes: { copyright: `${new Date().getFullYear()} Tadashi Terai` } } });
  log(`copyright: HTTP ${cr.status} ${cr.status >= 300 ? errs(cr) : ''}`);
  const rights = await call('PATCH', `/apps/${appId}`, { data: { type: 'apps', id: appId, attributes: { contentRightsDeclaration: 'DOES_NOT_USE_THIRD_PARTY_CONTENT' } } });
  log(`content rights: HTTP ${rights.status} ${rights.status >= 300 ? errs(rights) : ''}`);
}

// 7. 審査情報
if (version && APPLY) {
  const rd = await call('GET', `/appStoreVersions/${version.id}/appStoreReviewDetail`);
  const attrs = { contactFirstName: 'Tadashi', contactLastName: 'Terai', contactEmail: 'teraitadashi@gmail.com', contactPhone: process.env.REVIEW_PHONE, demoAccountRequired: false, notes: REVIEW_NOTES };
  const r = rd.json.data
    ? await call('PATCH', `/appStoreReviewDetails/${rd.json.data.id}`, { data: { type: 'appStoreReviewDetails', id: rd.json.data.id, attributes: attrs } })
    : await call('POST', '/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes: attrs, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } });
  log(`review details: HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
}

// 8. 価格（無料）・配信地域（日本のみ）
if (APPLY) {
  const pp = await call('GET', `/apps/${appId}/appPricePoints?filter[territory]=JPN&limit=200`);
  const free = (pp.json.data ?? []).find((p) => String(p.attributes.customerPrice) === '0' || p.attributes.customerPrice === '0.0' || p.attributes.customerPrice === 0);
  if (free) {
    const body = {
      data: { type: 'appPriceSchedules', relationships: { app: { data: { type: 'apps', id: appId } }, baseTerritory: { data: { type: 'territories', id: 'JPN' } }, manualPrices: { data: [{ type: 'appPrices', id: '${price1}' }] } } },
      included: [{ type: 'appPrices', id: '${price1}', attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: 'appPricePoints', id: free.id } } } }],
    };
    const r = await call('POST', '/appPriceSchedules', body);
    log(`price schedule (free, JPN base): HTTP ${r.status} ${r.status >= 300 ? errs(r) : ''}`);
  } else log('free price point not found');
  const terr = [];
  let next = '/territories?limit=200';
  while (next) {
    const page = await call('GET', next);
    terr.push(...(page.json.data ?? []));
    next = page.json.links?.next ? page.json.links.next : null;
  }
  const taIds = terr.map((t) => t.id);
  log(`territories: ${taIds.length}`);
  const tas = terr.map((t) => ({
    type: 'territoryAvailabilities',
    id: `\${ta_${t.id}}`,
    attributes: { available: t.id === 'JPN' },
    relationships: { territory: { data: { type: 'territories', id: t.id } } },
  }));
  const av = await call('POST', 'https://api.appstoreconnect.apple.com/v2/appAvailabilities', {
    data: {
      type: 'appAvailabilities',
      attributes: { availableInNewTerritories: false },
      relationships: {
        app: { data: { type: 'apps', id: appId } },
        territoryAvailabilities: { data: tas.map((x) => ({ type: 'territoryAvailabilities', id: x.id })) },
      },
    },
    included: tas,
  });
  log(`availability JPN only: HTTP ${av.status} ${av.status >= 300 ? errs(av) : ''}`);
}
log('done');
