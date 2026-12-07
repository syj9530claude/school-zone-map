// 국토교통부 아파트·오피스텔 매매/전월세 실거래가 API로 수원시 영통구 거래를 받아
// 광교호수초·매원초 배정 단지(지번 기준)만 골라 web/data/trades.js 로 저장한다.
//
// 준비: 공공데이터포털에서 아래 서비스를 활용신청하고 .env 에 DATA_GO_KR_KEY=키 를 적는다.
//       (Encoding 키, Decoding 키 어느 쪽이든 된다. GitHub Actions 에서는 저장소 Secret 으로 넣는다)
//         - 국토교통부_아파트 매매 실거래가 자료
//         - 국토교통부_아파트 전월세 실거래가 자료
//         - 국토교통부_오피스텔 매매 신고 자료        (선택: 없으면 오피스텔만 건너뜀)
//         - 국토교통부_오피스텔 전월세 신고 자료      (선택)
// 실행: node scripts/fetch-trades.mjs          (기본 최근 36개월)
//       node scripts/fetch-trades.mjs 60       (최근 60개월)
//
// 결과:
//   web/data/trades.js  거래 목록. 내용이 바뀐 경우에만 다시 쓴다 (저장소가 매일 불어나지 않게)
//   web/data/meta.js    마지막 확인 시각·건수. 매번 쓴다

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'data', 'trades.js');
const META = path.join(ROOT, 'web', 'data', 'meta.js');
const CACHE_DIR = path.join(ROOT, 'data', 'trades-cache');
const LAWD_CD = '41117'; // 수원시 영통구
const MONTHS = Number(process.argv[2] || 36);
const BASE = 'https://apis.data.go.kr/1613000';

// cat: apt(아파트) / offi(오피스텔), kind: sale(매매) / rent(전월세)
const SERVICES = [
  { id: 'aptSale', cat: 'apt', kind: 'sale', label: '아파트 매매', path: 'RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade', cache: '', nameTag: 'aptNm' },
  { id: 'aptRent', cat: 'apt', kind: 'rent', label: '아파트 전월세', path: 'RTMSDataSvcAptRent/getRTMSDataSvcAptRent', cache: 'rent-', nameTag: 'aptNm' },
  { id: 'offiSale', cat: 'offi', kind: 'sale', label: '오피스텔 매매', path: 'RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade', cache: 'offi-', nameTag: 'offiNm', optional: true },
  { id: 'offiRent', cat: 'offi', kind: 'rent', label: '오피스텔 전월세', path: 'RTMSDataSvcOffiRent/getRTMSDataSvcOffiRent', cache: 'offirent-', nameTag: 'offiNm', optional: true },
];

function readEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return {};
  return Object.fromEntries(
    fs.readFileSync(f, 'utf8').split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
}
// 앞뒤 공백·줄바꿈은 지운다 (Secret 에 붙여 넣을 때 줄바꿈이 따라 들어가는 경우가 있음)
const RAW_KEY = (process.env.DATA_GO_KR_KEY || readEnv().DATA_GO_KR_KEY || '').trim();
if (!RAW_KEY) {
  console.error('DATA_GO_KR_KEY 가 없습니다. .env.example 을 .env 로 복사하고 키를 넣어 주세요.');
  process.exit(1);
}
// 포털의 Encoding 키(%2B 등 포함)와 Decoding 키 둘 다 받는다: 항상 Decoding 형태로 바꾼 뒤 한 번만 인코딩한다
const KEY = RAW_KEY.includes('%') ? decodeURIComponent(RAW_KEY) : RAW_KEY;

global.window = {};
await import(pathToFileURL(path.join(ROOT, 'web', 'data', 'complexes.js')).href);
const zone = window.ZONE_DATA;
// 지번(동+번지) -> 그 필지의 단지들. 국토부 단지명은 교육청 자료와 다르게 적힌 경우가 많아 지번으로 맞춘다.
const byLot = new Map();
for (const c of zone.complexes) {
  const k = `${c.dong}|${c.jibun}`;
  if (!byLot.has(k)) byLot.set(k, []);
  byLot.get(k).push(c);
}
// 아파트 거래는 아파트 단지에, 오피스텔 거래는 오피스텔 단지에 우선 붙인다.
// 같은 필지에 맞는 종류가 없으면(예: 주상복합이 교육청 자료엔 단지명 하나로만 있는 경우) 그 필지의 첫 단지에 붙인다.
function matchKey(it, cat) {
  const list = byLot.get(`${tag(it, 'umdNm')}|${tag(it, 'jibun')}`);
  if (!list) return null;
  const want = cat === 'offi' ? 'officetel' : 'apt';
  return (list.find((c) => c.kind === want) || list.find((c) => c.kind !== 'etc') || list[0]).key;
}

function months(n) {
  const out = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}
const RECENT = months(2); // 최근 2개월은 신고가 계속 들어오니 매번 새로 받는다

function tag(xml, t) {
  const m = xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`));
  return m ? m[1].trim() : '';
}
const num = (s) => Number(String(s).replace(/,/g, '')) || 0;

async function fetchPage(svc, ym, page) {
  const url = `${BASE}/${svc.path}?serviceKey=${encodeURIComponent(KEY)}&LAWD_CD=${LAWD_CD}&DEAL_YMD=${ym}&numOfRows=1000&pageNo=${page}`;
  let xml;
  for (let attempt = 1; ; attempt++) {
    try {
      xml = await (await fetch(url)).text();
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  const apiFail = (msg) => Object.assign(new Error(`${svc.label} ${ym}: ${msg}`), { apiError: true });
  if (!xml.includes('<response>')) {
    const reason = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg') || xml.slice(0, 200);
    const hint = /NOT_REGISTERED|등록되지/.test(xml)
      ? ` → 공공데이터포털에서 "${svc.label}" 서비스 활용신청을 확인하세요 (승인 후 반영까지 1시간쯤 걸릴 수 있어요)` : '';
    throw apiFail(reason + hint);
  }
  const code = tag(xml, 'resultCode');
  if (code && !/^0+$/.test(code)) throw apiFail(`${code} ${tag(xml, 'resultMsg')}`);
  return xml;
}

// 한 달치 item 목록 (여러 쪽이면 모두)
async function fetchMonth(svc, ym) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${svc.cache}${LAWD_CD}-${ym}.xml`);
  let xml;
  if (fs.existsSync(cacheFile) && !RECENT.includes(ym)) {
    xml = fs.readFileSync(cacheFile, 'utf8');
  } else {
    const first = await fetchPage(svc, ym, 1);
    const total = num(tag(first, 'totalCount'));
    const parts = [first];
    for (let p = 2; (p - 1) * 1000 < total; p++) parts.push(await fetchPage(svc, ym, p));
    xml = parts.join('\n');
    fs.writeFileSync(cacheFile, xml);
  }
  const items = xml.split('<item>').slice(1).map((s) => s.split('</item>')[0]);
  const total = num(tag(xml, 'totalCount'));
  if (total && items.length < total) console.warn(`  ⚠ ${svc.label} ${ym}: ${total}건 중 ${items.length}건만 받음`);
  return items;
}

function toTrade(svc, it, key) {
  const base = {
    key,
    cat: svc.cat,
    aptNm: tag(it, svc.nameTag),
    date: `${tag(it, 'dealYear')}-${tag(it, 'dealMonth').padStart(2, '0')}-${tag(it, 'dealDay').padStart(2, '0')}`,
    area: num(tag(it, 'excluUseAr')), // 전용면적 ㎡
    floor: num(tag(it, 'floor')),
    buildYear: num(tag(it, 'buildYear')),
  };
  if (svc.kind === 'sale') {
    if (tag(it, 'cdealType')) return null; // 해제(취소)된 거래 제외
    return { ...base, type: 'sale', price: num(tag(it, 'dealAmount')), dealingGbn: tag(it, 'dealingGbn') };
  }
  const rent = num(tag(it, 'monthlyRent'));
  return {
    ...base,
    type: rent > 0 ? 'wolse' : 'jeonse',
    deposit: num(tag(it, 'deposit')), // 보증금 만원
    rent,                             // 월세 만원
    contractType: tag(it, 'contractType'), // 신규 / 갱신
    useRRRight: tag(it, 'useRRRight'),     // 계약갱신요구권 사용 여부
    contractTerm: tag(it, 'contractTerm'), // 예: 26.11~28.11
    preDeposit: num(tag(it, 'preDeposit')) || null,
    preRent: num(tag(it, 'preMonthlyRent')) || null,
  };
}

const trades = [];
const status = {};
let hardFail = false;
for (const svc of SERVICES) {
  console.log(`\n[${svc.label}]`);
  let n = 0, ok = true;
  for (const ym of months(MONTHS)) {
    let items;
    try {
      items = await fetchMonth(svc, ym);
    } catch (e) {
      // 키 미등록·승인 대기·호출 한도 같은 API 오류는 다음 달도 똑같이 실패하므로 이 서비스는 건너뛴다
      console.error('  실패', e.message);
      ok = false;
      if (!svc.optional) hardFail = true;
      if (e.apiError) break;
      continue;
    }
    let hit = 0;
    for (const it of items) {
      const key = matchKey(it, svc.cat);
      if (!key) continue;
      const t = toTrade(svc, it, key);
      if (!t) continue;
      trades.push(t);
      hit++;
    }
    n += hit;
    console.log(`  ${ym}: 영통구 ${items.length}건 중 대상 ${hit}건`);
  }
  status[svc.id] = { ok, count: n };
}

trades.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
const count = (cat, type) => trades.filter((t) => t.cat === cat && t.type === type).length;

// 필수 서비스(아파트)가 실패했으면 예전 자료를 지우지 않고 멈춘다
if (hardFail) {
  console.error('\n아파트 실거래가를 다 받지 못해서 기존 자료를 그대로 둡니다.');
  process.exit(1);
}

// 거래 내용이 그대로면 trades.js 를 다시 쓰지 않는다
const body = JSON.stringify({ months: MONTHS, trades });
let prevBody = null;
if (fs.existsSync(OUT)) {
  const m = fs.readFileSync(OUT, 'utf8').match(/^window\.TRADE_DATA = (.*);\s*$/s);
  if (m) {
    try {
      const prev = JSON.parse(m[1]);
      prevBody = JSON.stringify({ months: prev.months, trades: prev.trades });
    } catch { /* 형식이 다르면 새로 쓴다 */ }
  }
}
const now = new Date().toISOString();
const changed = body !== prevBody;
if (changed) fs.writeFileSync(OUT, `window.TRADE_DATA = ${body};\n`);

let tradesUpdatedAt = now;
if (!changed && fs.existsSync(META)) {
  const m = fs.readFileSync(META, 'utf8').match(/"tradesUpdatedAt":"([^"]+)"/);
  if (m) tradesUpdatedAt = m[1];
}
const meta = {
  checkedAt: now,
  tradesUpdatedAt,
  months: MONTHS,
  counts: {
    aptSale: count('apt', 'sale'), aptJeonse: count('apt', 'jeonse'), aptWolse: count('apt', 'wolse'),
    offiSale: count('offi', 'sale'), offiJeonse: count('offi', 'jeonse'), offiWolse: count('offi', 'wolse'),
  },
  services: status,
};
fs.writeFileSync(META, `window.TRADE_META = ${JSON.stringify(meta)};\n`);

const c = meta.counts;
console.log(`\n아파트 매매 ${c.aptSale} · 전세 ${c.aptJeonse} · 월세 ${c.aptWolse} / 오피스텔 매매 ${c.offiSale} · 전세 ${c.offiJeonse} · 월세 ${c.offiWolse}`);
console.log(changed ? `거래가 바뀌어 ${path.relative(ROOT, OUT)} 를 새로 썼어요.` : '새로 바뀐 거래가 없어요.');
