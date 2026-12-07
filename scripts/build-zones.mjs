// 수원교육지원청 통학구역 CSV에서 광교호수초·매원초 배정 주소를 골라
// 단지별로 묶고, 좌표(OpenStreetMap Nominatim)를 붙여 web/data/complexes.js 로 저장한다.
//
// 실행: node scripts/build-zones.mjs
// 좌표가 틀리거나 없는 단지는 data/manual-coords.json 에 "지번|단지명": [위도, 경도] 로 넣으면 그 값을 쓴다.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'data', 'suwon_school_zone.csv');
const CACHE = path.join(ROOT, 'data', 'geocode-cache.json');
const MANUAL = path.join(ROOT, 'data', 'manual-coords.json');
const OUT = path.join(ROOT, 'web', 'data', 'complexes.js');

const SCHOOLS = [
  { id: 'hosu', name: '광교호수초', fullName: '광교호수초등학교', color: '#2563eb' },
  { id: 'maewon', name: '매원초', fullName: '매원초등학교', color: '#ea580c' },
];
// 광교호수공원 주변으로 검색 범위를 묶는다 (서, 북, 동, 남)
const VIEWBOX = '127.030,37.300,127.085,37.258';

// ---------- CSV ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// "광교아이파크아파트 101동 401~4901호 ..." -> "광교아이파크아파트"
function baseName(building) {
  if (!building) return '';
  let s = building.split(' / ')[0].trim();
  s = s.replace(/\s+\d{1,4}동.*$/, '').replace(/\s*\(.*$/, '').trim();
  return s;
}

function kindOf(name) {
  if (!name) return 'etc';
  if (/오피스텔/.test(name)) return 'officetel';
  if (/백화점|컨벤션|센터|사업소|연화장/.test(name)) return 'etc';
  return 'apt';
}

// 검색용 이름: "광교아이파크아파트" -> "광교아이파크"
const searchName = (n) => n.replace(/아파트$/, '').replace(/\s+/g, ' ').trim();

const csv = parseCsv(fs.readFileSync(SRC, 'utf8'));
const header = csv.shift();
const idx = (k) => header.indexOf(k);
const [iRoad, iJibun, iBld, iSchool] = ['상세주소', '지번', '건물명', '학교명'].map(idx);

const groups = new Map();
for (const r of csv) {
  const school = (r[iSchool] || '').trim();
  const matched = SCHOOLS.filter((s) => school.includes(s.name)).map((s) => s.id);
  if (!matched.length) continue;
  const jibunFull = (r[iJibun] || '').trim(); // "영통구 원천동 593"
  const m = jibunFull.match(/(\S+동)\s+(\S+)$/);
  const dong = m ? m[1] : '';
  const jibun = m ? m[2] : '';
  const name = baseName(r[iBld]);
  const key = `${jibun}|${name}`;
  if (!groups.has(key)) {
    groups.set(key, {
      key, name: name || `${dong} ${jibun}`, hasName: !!name, kind: kindOf(name),
      dong, jibun, jibunFull, road: (r[iRoad] || '').trim(),
      schools: new Set(), schoolText: new Set(), buildings: [],
    });
  }
  const g = groups.get(key);
  matched.forEach((id) => g.schools.add(id));
  g.schoolText.add(school);
  if (r[iBld]) g.buildings.push(r[iBld].trim());
  if (!g.road && r[iRoad]) g.road = r[iRoad].trim();
}

// ---------- 좌표 ----------
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const manual = fs.existsSync(MANUAL) ? JSON.parse(fs.readFileSync(MANUAL, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return {};
  return Object.fromEntries(
    fs.readFileSync(f, 'utf8').split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
}
const ENV = { ...readEnv(), ...process.env };

// ---- 1순위: 카카오 / VWorld 지번 주소 검색 (키가 있을 때, 정확함) ----
async function kakaoAddress(addr) {
  const ck = `kakao|${addr}`;
  if (ck in cache) return cache[ck];
  const res = await fetch(`https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(addr)}`, {
    headers: { Authorization: `KakaoAK ${ENV.KAKAO_REST_KEY}` },
  });
  if (!res.ok) throw new Error(`카카오 주소 검색 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = (await res.json()).documents?.[0];
  const val = d ? { latlng: [Number(d.y), Number(d.x)], what: `kakao ${d.address_name}` } : null;
  cache[ck] = val;
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  return val;
}
async function vworldAddress(addr) {
  const ck = `vworld|${addr}`;
  if (ck in cache) return cache[ck];
  const url = 'https://api.vworld.kr/req/address?service=address&request=getcoord&version=2.0&crs=epsg:4326&type=parcel&format=json'
    + `&key=${encodeURIComponent(ENV.VWORLD_KEY)}&address=${encodeURIComponent(addr)}`;
  const js = await (await fetch(url)).json();
  const st = js.response?.status;
  if (st === 'ERROR') throw new Error(`VWorld 오류: ${JSON.stringify(js.response.error)}`);
  const p = js.response?.result?.point;
  const val = st === 'OK' && p ? { latlng: [Number(p.y), Number(p.x)], what: `vworld ${addr}` } : null;
  cache[ck] = val;
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  return val;
}
const addressGeocoder = ENV.KAKAO_REST_KEY ? kakaoAddress : ENV.VWORLD_KEY ? vworldAddress : null;
console.log(addressGeocoder ? `주소 검색: ${ENV.KAKAO_REST_KEY ? '카카오' : 'VWorld'} 키 사용` : '주소 검색 키 없음 → OpenStreetMap 이름 검색만 사용 (일부 단지 위치가 빠질 수 있음)');

// ---- 2순위: OpenStreetMap 이름 검색 (키 없이) ----
// 도로·버스정류장·주유소처럼 엉뚱한 결과를 막으려고 단지 경계·건물·학교만 받고,
// 두 학교 사이 중심에서 1.5km 안쪽만 인정한다 (같은 이름의 다른 동네 단지 방지)
const CENTER = [37.277, 127.061];
const distKm = ([a, b], [c, d]) => Math.hypot((a - c) * 110.5, (b - d) * 88.6);
function precise(h) {
  if (h.category === 'landuse' && h.type === 'residential') return true;
  if (h.category === 'building') return true;
  if (h.category === 'amenity' && ['school', 'conference_centre'].includes(h.type)) return true;
  return false;
}

async function nominatim(q) {
  const ck = `osm4|${q}`;
  if (ck in cache) return cache[ck];
  await sleep(1100); // Nominatim 이용 규칙: 초당 1회 이하
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&countrycodes=kr&bounded=1'
    + `&viewbox=${VIEWBOX}&q=${encodeURIComponent(q)}`;
  let hits;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'school-zone-map/0.1 (personal study project)', 'Accept-Language': 'ko' } });
    hits = await res.json();
  } catch (e) {
    console.warn('  검색 실패:', q, e.message);
    return null; // 네트워크 오류는 캐시하지 않음
  }
  // 이름 검색이면 이름이 (띄어쓰기·"아파트" 빼고) 정확히 같아야 한다.
  // 예: "광교더샵"으로 찾았는데 "광교더샵 레이크파크"가 나오면 다른 단지이므로 버린다.
  const norm = (s) => (s || '').replace(/\s+/g, '').replace(/아파트$/, '');
  const isAddress = /\d/.test(q) && /로|길/.test(q);
  const best = hits.find((h) => precise(h)
    && distKm([Number(h.lat), Number(h.lon)], CENTER) < 1.5
    && (isAddress || norm(h.name) === norm(q)));
  const val = best ? { latlng: [Number(best.lat), Number(best.lon)], what: `${best.category}/${best.type} ${best.name || ''}`.trim() } : null;
  cache[ck] = val;
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  return val;
}

const roadOnly = (road) => (road ? road.replace(/^영통구\s+/, '') : null);

const complexes = [];
for (const g of groups.values()) {
  let latlng = manual[g.key] || null;
  let source = latlng ? 'manual' : null;
  if (!latlng && addressGeocoder && g.jibunFull) {
    const hit = await addressGeocoder(`경기도 수원시 ${g.jibunFull}`);
    if (hit) { latlng = hit.latlng; source = hit.what; }
  }
  const sn = g.hasName ? searchName(g.name) : null;
  const tries = [
    sn,
    // "힐스테이트광교" ↔ "힐스테이트 광교" 처럼 띄어쓰기만 다른 이름도 찾아본다
    sn && /광교/.test(sn) ? sn.replace(/\s*광교\s*/, ' 광교 ').trim() : null,
    // 도로명 주소 검색은 근처 다른 학교·시설이 걸리기 쉬워 건물로 나올 때만 쓴다
    g.road ? `${roadOnly(g.road)}, 수원시` : null,
  ].filter((q, i, a) => q && a.indexOf(q) === i);
  const isRoadQuery = (q) => g.road && q === `${roadOnly(g.road)}, 수원시`;
  for (const q of tries) {
    if (latlng) break;
    const hit = await nominatim(q);
    if (hit && isRoadQuery(q) && !hit.what.startsWith('building/')) continue;
    if (hit) { latlng = hit.latlng; source = `OSM: ${q} → ${hit.what}`; }
  }
  console.log(`${latlng ? 'OK ' : '-- '} ${g.key.padEnd(26)} ${source || ''}`);
  complexes.push({
    key: g.key, name: g.name, kind: g.kind, dong: g.dong, jibun: g.jibun,
    road: g.road, schools: [...g.schools], schoolText: [...g.schoolText],
    buildings: g.buildings, latlng, geoSource: source,
  });
}

// 같은 본번(예: 614-1, 614-3)의 다른 필지가 위치를 찾았으면 그 근처로 둔다 (주택·상가용)
for (const c of complexes) {
  if (c.latlng) continue;
  const main = c.jibun.split('-')[0];
  const sib = complexes.find((o) => o.latlng && o.dong === c.dong && o.jibun.split('-')[0] === main && o.geoSource !== 'sibling');
  if (sib) { c.latlng = sib.latlng; c.geoSource = 'sibling'; }
}

const schoolPoints = {};
for (const s of SCHOOLS) {
  schoolPoints[s.id] = manual[`school|${s.id}`] || (await nominatim(s.fullName))?.latlng || null;
}

const out = {
  generatedAt: new Date().toISOString(),
  source: '경기도수원교육지원청 통합홈페이지 통학구역 (공공데이터포털 15152713, 2025학년도 기준)',
  schools: SCHOOLS.map((s) => ({ ...s, latlng: schoolPoints[s.id] })),
  complexes,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `window.ZONE_DATA = ${JSON.stringify(out, null, 1)};\n`);
const ok = complexes.filter((c) => c.latlng).length;
const apt = complexes.filter((c) => c.kind === 'apt');
console.log(`\n${complexes.length}곳 중 ${ok}곳 위치 확인 (아파트 ${apt.filter((c) => c.latlng).length}/${apt.length}) -> ${path.relative(ROOT, OUT)}`);
console.log('학교:', JSON.stringify(schoolPoints));
