// 국토교통부 아파트 매매·전월세 실거래가 API로 수원시 영통구 거래를 받아
// 광교호수초·매원초 배정 단지(지번 기준)만 골라 web/data/trades.js 로 저장한다.
//
// 준비: 공공데이터포털에서 "국토교통부_아파트 매매 실거래가 자료",
//       "국토교통부_아파트 전월세 실거래가 자료" 를 활용신청하고 .env 에 DATA_GO_KR_KEY=키 를 적는다.
//       (Encoding 키, Decoding 키 어느 쪽이든 된다)
// 실행: node scripts/fetch-trades.mjs          (기본 최근 36개월)
//       node scripts/fetch-trades.mjs 60       (최근 60개월)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'data', 'trades.js');
const CACHE_DIR = path.join(ROOT, 'data', 'trades-cache');
const LAWD_CD = '41117'; // 수원시 영통구
const MONTHS = Number(process.argv[2] || 36);

const SERVICES = {
  sale: { label: '매매', url: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade', cache: '' },
  rent: { label: '전월세', url: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent', cache: 'rent-' },
};

function readEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return {};
  return Object.fromEntries(
    fs.readFileSync(f, 'utf8').split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
}
const RAW_KEY = process.env.DATA_GO_KR_KEY || readEnv().DATA_GO_KR_KEY;
if (!RAW_KEY) {
  console.error('DATA_GO_KR_KEY 가 없습니다. .env.example 을 .env 로 복사하고 키를 넣어 주세요.');
  process.exit(1);
}
// 포털의 Encoding 키(%2B 등 포함)와 Decoding 키 둘 다 받는다: 항상 Decoding 형태로 바꾼 뒤 한 번만 인코딩한다
const KEY = RAW_KEY.includes('%') ? decodeURIComponent(RAW_KEY) : RAW_KEY;

global.window = {};
await import(pathToFileURL(path.join(ROOT, 'web', 'data', 'complexes.js')).href);
const zone = window.ZONE_DATA;
// 지번(동+번지) -> 단지 key. 국토부 단지명은 교육청 자료와 다르게 적힌 경우가 많아 지번으로 맞춘다.
const byLot = new Map();
for (const c of zone.complexes) {
  if (c.kind === 'officetel') continue;
  const k = `${c.dong}|${c.jibun}`;
  if (!byLot.has(k)) byLot.set(k, []);
  byLot.get(k).push(c.key);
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

const tag = (xml, t) => {
  const m = xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`));
  return m ? m[1].trim() : '';
};
const num = (s) => Number(String(s).replace(/,/g, '')) || 0;

async function fetchPage(svc, ym, page) {
  const url = `${svc.url}?serviceKey=${encodeURIComponent(KEY)}&LAWD_CD=${LAWD_CD}&DEAL_YMD=${ym}&numOfRows=1000&pageNo=${page}`;
  const xml = await (await fetch(url)).text();
  const apiFail = (msg) => Object.assign(new Error(`${svc.label} ${ym}: ${msg}`), { apiError: true });
  if (!xml.includes('<response>')) {
    const reason = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg') || xml.slice(0, 200);
    throw apiFail(`${reason}${/NOT_REGISTERED|등록되지/.test(xml) ? ` → 공공데이터포털에서 "${svc.label}" 실거래가 서비스 활용신청이 됐는지 확인하세요 (승인 후 반영까지 1시간쯤 걸릴 수 있어요)` : ''}`);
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

function matchKey(it) {
  const keys = byLot.get(`${tag(it, 'umdNm')}|${tag(it, 'jibun')}`);
  if (!keys) return null;
  return keys.length === 1 ? keys[0] : (keys.find((k) => !/오피스텔/.test(k)) || keys[0]);
}
function common(it, key) {
  return {
    key,
    aptNm: tag(it, 'aptNm'),
    date: `${tag(it, 'dealYear')}-${tag(it, 'dealMonth').padStart(2, '0')}-${tag(it, 'dealDay').padStart(2, '0')}`,
    area: num(tag(it, 'excluUseAr')), // 전용면적 ㎡
    floor: num(tag(it, 'floor')),
    buildYear: num(tag(it, 'buildYear')),
  };
}

const trades = [];
const counts = { sale: 0, jeonse: 0, wolse: 0 };
for (const [type, svc] of Object.entries(SERVICES)) {
  console.log(`\n[${svc.label}]`);
  for (const ym of months(MONTHS)) {
    let items;
    try {
      items = await fetchMonth(svc, ym);
    } catch (e) {
      // 키 미등록·승인 대기·호출 한도 같은 API 오류는 다음 달도 똑같이 실패하므로 이 서비스는 건너뛴다
      console.error('  실패', e.message);
      if (e.apiError) break;
      continue;
    }
    let hit = 0;
    for (const it of items) {
      const key = matchKey(it);
      if (!key) continue;
      if (type === 'sale') {
        if (tag(it, 'cdealType')) continue; // 해제(취소)된 거래 제외
        trades.push({ ...common(it, key), type: 'sale', price: num(tag(it, 'dealAmount')), dealingGbn: tag(it, 'dealingGbn') });
        counts.sale++;
      } else {
        const rent = num(tag(it, 'monthlyRent'));
        const t = rent > 0 ? 'wolse' : 'jeonse';
        trades.push({
          ...common(it, key), type: t,
          deposit: num(tag(it, 'deposit')), // 보증금 만원
          rent,                             // 월세 만원
          contractType: tag(it, 'contractType'),   // 신규 / 갱신
          useRRRight: tag(it, 'useRRRight'),       // 계약갱신요구권 사용 여부
          contractTerm: tag(it, 'contractTerm'),   // 예: 26.11~28.11
          preDeposit: num(tag(it, 'preDeposit')) || null,
          preRent: num(tag(it, 'preMonthlyRent')) || null,
        });
        counts[t]++;
      }
      hit++;
    }
    console.log(`  ${ym}: 영통구 ${items.length}건 중 대상 ${hit}건`);
  }
}

trades.sort((a, b) => b.date.localeCompare(a.date));
fs.writeFileSync(OUT, `window.TRADE_DATA = ${JSON.stringify({ generatedAt: new Date().toISOString(), months: MONTHS, trades })};\n`);
console.log(`\n매매 ${counts.sale}건 · 전세 ${counts.jeonse}건 · 월세 ${counts.wolse}건 -> ${path.relative(ROOT, OUT)}`);
