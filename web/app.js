/* 광교호수초·매원초 배정 단지 지도 */
(async () => {
  const Z = window.ZONE_DATA;
  const T = window.TRADE_DATA; // 실거래가 파일이 아직 없으면 null
  const SCHOOL = Object.fromEntries(Z.schools.map((s) => [s.id, s]));
  // 예전 형식(매매만 있던 파일)도 읽히게 type 기본값을 매매로
  if (T) T.trades.forEach((t) => { t.type = t.type || 'sale'; t.cat = t.cat || 'apt'; });
  const CAT_LABEL = { apt: '아파트', offi: '오피스텔' };

  document.getElementById('zoneSource').textContent = Z.source;

  const TYPE_LABEL = { sale: '매매', jeonse: '전세', wolse: '월세' };

  // ---------- 상태 ----------
  const state = {
    type: 'jeonse',
    schools: new Set(['hosu', 'maewon']),
    cat: 'apt', // apt / offi / all
    area: 'all',
    period: 36,
    selected: null,
  };

  // ---------- 유틸 ----------
  const won = (man) => {
    if (man == null || isNaN(man)) return '-';
    const eok = Math.floor(man / 10000);
    const rest = man % 10000;
    if (!eok) return `${rest.toLocaleString()}만`;
    return rest ? `${eok}억 ${rest.toLocaleString()}` : `${eok}억`;
  };
  const shortWon = (man) => (man >= 10000 ? `${(man / 10000).toFixed(man % 10000 ? 1 : 0)}억` : `${man.toLocaleString()}만`);
  // 거래 한 건의 금액 표시: 매매 12억 1,000 / 전세 6억 5,000 / 월세 1억/150
  const amount = (t, short = false) => {
    const f = short ? shortWon : won;
    if (t.type === 'sale') return f(t.price);
    if (t.type === 'jeonse') return f(t.deposit);
    return `${f(t.deposit)}/${t.rent}`;
  };
  // 그래프·정렬에 쓰는 값: 매매가 / 전세 보증금 / 월세액
  const yValue = (t) => (t.type === 'sale' ? t.price : t.type === 'jeonse' ? t.deposit : t.rent);
  // 평형 묶음: 전용면적 소수점 버림 (97.12㎡, 97.55㎡ → 97㎡ 타입). 반올림한 평으로 묶으면 같은 타입이 29평/30평으로 갈라진다
  const sizeType = (m2) => Math.floor(m2);
  const approxPyeong = (m2) => Math.round(m2 / 3.3058);
  const median = (arr) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const colorOf = (c) => (c.schools.length > 1 ? 'var(--both)' : SCHOOL[c.schools[0]].color);
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const naverUrl = (c) => `https://search.naver.com/search.naver?query=${encodeURIComponent(`수원 ${c.name} 매물`)}`;
  const mapUrl = (c) => `https://map.naver.com/p/search/${encodeURIComponent(c.road ? `수원시 영통구 ${c.road.replace(/^영통구\s+/, '')}` : c.name)}`;

  function areaOk(a) {
    if (state.area === 'all') return true;
    const [lo, hi] = state.area.split('-').map(Number);
    return a > lo && a <= hi;
  }
  function monthsAgo(n) {
    const d = new Date();
    d.setMonth(d.getMonth() - n);
    return d.toISOString().slice(0, 10);
  }
  const periodStart = () => (state.period >= 999 ? '0000' : monthsAgo(state.period));
  const allTradesOf = (c) => (T ? T.trades.filter((t) => t.key === c.key) : []);
  // 지금 고른 거래유형·기간·평형에 맞는 거래 (최신순)
  function tradesOf(c, type = state.type) {
    const from = periodStart();
    return allTradesOf(c).filter((t) => t.type === type && catOk(t) && t.date >= from && areaOk(t.area));
  }
  const catOk = (t) => state.cat === 'all' || t.cat === state.cat;
  // 단지를 보여 줄지: 고른 종류의 단지이거나, 그 종류의 거래가 있는 단지 (주상복합은 아파트 단지에 오피스텔 거래가 붙기도 함)
  const hasCat = (c, cat) => allTradesOf(c).some((t) => t.cat === cat);
  function visible(c) {
    if (!c.schools.some((s) => state.schools.has(s))) return false;
    // 교육청 자료엔 아파트로 적혔지만 실제 거래가 전부 오피스텔인 주상복합(해링턴타워 등)은 오피스텔 쪽에서 보여 준다
    const offiOnly = !hasCat(c, 'apt') && hasCat(c, 'offi');
    if (state.cat === 'apt') return c.kind === 'apt' && !offiOnly;
    if (state.cat === 'offi') return c.kind === 'officetel' || hasCat(c, 'offi');
    return c.kind !== 'etc' || allTradesOf(c).length > 0;
  }

  // ---------- 지도 ---------- (카카오맵, 안 되면 OpenStreetMap: mapview.js)
  const view = await window.MapView.create('map');
  document.body.dataset.map = view.kind;

  const located = Z.complexes.filter((c) => c.latlng);
  const pts = located.map((c) => c.latlng);
  Z.schools.forEach((s) => s.latlng && pts.push(s.latlng));
  view.fit(pts, { padding: 30 });

  // 학교 위치
  const schoolLayer = view.group();
  for (const s of Z.schools) {
    if (!s.latlng) continue;
    schoolLayer.html(s.latlng,
      `<div class="school-icon" style="background:${s.color}" title="누르면 ${esc(s.name)} 배정 단지만 보여요">🏫 ${esc(s.name)}</div>`,
      { z: 100, onClick: () => focusSchool(s.id) });
  }

  // 학교를 누르면 그 학교 배정 단지만 보이게. 이미 그 학교만 보고 있으면 다시 두 학교 모두.
  function focusSchool(id) {
    const only = state.schools.size === 1 && state.schools.has(id);
    state.schools = only ? new Set(Z.schools.map((s) => s.id)) : new Set([id]);
    document.querySelectorAll('[data-school]').forEach((el) => { el.checked = state.schools.has(el.dataset.school); });
    state.selected = null;
    refresh();
    // 보이는 단지(와 학교)가 화면에 다 들어오게 맞춘다
    const pts = located.filter(visible).map((c) => c.latlng);
    Z.schools.filter((s) => state.schools.has(s.id) && s.latlng).forEach((s) => pts.push(s.latlng));
    view.fit(pts, { padding: 40, maxZoom: 16 });
  }

  // 배정 단지 위치를 감싼 대략적 범위 (실제 학구도 경계가 아님)
  const hullLayer = view.group();
  function convexHull(points) {
    const p = points.map(([y, x]) => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
    for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }
  function padded(hull, meters = 90) {
    // 중심에서 바깥쪽으로 조금 밀어 단지 마커가 경계에 걸리지 않게 한다
    const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length;
    const cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
    const dx = meters / (111320 * Math.cos((cy * Math.PI) / 180));
    const dy = meters / 110540;
    return hull.map(([x, y]) => {
      const vx = x - cx, vy = y - cy;
      const len = Math.hypot(vx / dx, vy / dy) || 1;
      return [y + (vy / len) * dy, x + (vx / len) * dx];
    });
  }
  function drawHulls() {
    hullLayer.clear();
    for (const s of Z.schools) {
      if (!state.schools.has(s.id)) continue;
      const sp = located.filter((c) => c.schools.includes(s.id) && c.kind === 'apt').map((c) => c.latlng);
      if (sp.length < 3) continue;
      hullLayer.polygon(padded(convexHull(sp)), { color: s.color, fillOpacity: 0.07 });
    }
  }

  // 단지 마커
  const markerLayer = view.group();
  const latest = (c) => tradesOf(c)[0] || null;
  function drawMarkers() {
    markerLayer.clear();
    // 같은 좌표에 여러 단지가 겹치면 살짝 벌려 놓는다
    const seen = new Map();
    for (const c of located) {
      if (!visible(c)) continue;
      const k = c.latlng.join(',');
      const n = seen.get(k) || 0;
      seen.set(k, n + 1);
      const ll = [c.latlng[0] - n * 0.00025, c.latlng[1]];
      const t = latest(c);
      const sel = state.selected === c.key ? ' selected' : '';
      const html = `<div class="cx-label${sel}" style="--c:${colorOf(c)}">${esc(c.name)}${t ? `<small>${t.cat === 'offi' ? '오피 ' : ''}${TYPE_LABEL[t.type]} ${amount(t, true)} · ${sizeType(t.area)}㎡</small>` : ''}</div>`;
      markerLayer.html(ll, html, { z: sel ? 90 : c.kind === 'apt' ? 10 : 1, onClick: () => select(c.key) });
    }
  }

  // ---------- 패널 ----------
  const body = document.getElementById('panelBody');
  const schoolTags = (c) => c.schools.map((s) => `<span class="tag ${s}">${esc(SCHOOL[s].name)}</span>`).join('');

  function renderList() {
    const items = Z.complexes.filter(visible).map((c) => ({ c, t: latest(c), n: tradesOf(c).length }));
    items.sort((a, b) => (b.t ? yValue(b.t) : -1) - (a.t ? yValue(a.t) : -1) || a.c.name.localeCompare(b.c.name, 'ko'));
    const counts = Z.schools.map((s) => `${s.name} ${Z.complexes.filter((c) => visible(c) && c.schools.includes(s.id)).length}곳`).join(' · ');
    body.innerHTML = `
      <h2 class="panel-title">배정 단지 목록 · ${TYPE_LABEL[state.type]}</h2>
      <div class="school-switch" role="group" aria-label="학교 고르기">
        <button type="button" data-focus="all" class="${state.schools.size > 1 ? 'on' : ''}">두 학교 모두</button>
        ${Z.schools.map((s) => `<button type="button" data-focus="${s.id}" style="--c:${s.color}" class="${state.schools.size === 1 && state.schools.has(s.id) ? 'on' : ''}">${esc(s.name)}만</button>`).join('')}
      </div>
      <p class="sub">${counts}<br>단지를 누르면 실거래 내역이 나와요. 가격은 최근 거래 1건 기준이에요.
        점선은 배정 단지 위치를 이은 <b>대략적인 범위</b>예요(공식 경계선 아님).</p>
      ${T ? '' : `<div class="empty">아직 실거래가 자료가 없어요. 공공데이터포털 API 키를 <code>.env</code>에 넣고 <code>node scripts/fetch-trades.mjs</code>를 실행하면 가격이 표시돼요.</div>`}
      <ul class="list">
        ${items.map(({ c, t, n }) => `
          <li data-key="${esc(c.key)}">
            <div>${schoolTags(c)}<b>${esc(c.name)}</b>
              <div class="meta">${esc(c.dong)} ${esc(c.jibun)}${c.latlng ? '' : ' · 지도 위치 미확인'}${n ? ` · ${TYPE_LABEL[state.type]} ${n}건` : ''}</div>
            </div>
            <div class="price">${t ? `${amount(t)}<div class="meta">${t.date.slice(2)} · ${sizeType(t.area)}㎡</div>` : ''}</div>
          </li>`).join('')}
      </ul>`;
    body.querySelectorAll('li[data-key]').forEach((li) => li.addEventListener('click', () => select(li.dataset.key)));
    body.querySelectorAll('[data-focus]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.focus;
      if (id === 'all') {
        if (state.schools.size > 1) return;
        focusSchool([...state.schools][0]); // 한 학교만 보던 상태에서 다시 누르면 두 학교 모두로 돌아감
      } else if (!(state.schools.size === 1 && state.schools.has(id))) {
        focusSchool(id);
      }
    }));
  }

  // 평형별 최근 6개월 중간값: 매매 / 전세 / 전세가율 / 월세
  function summaryTable(c) {
    const from = monthsAgo(6);
    const recent = allTradesOf(c).filter((t) => t.date >= from && catOk(t));
    if (!recent.length) return '';
    // 아파트와 오피스텔은 같은 면적이어도 시세가 달라서 따로 묶는다
    const mixed = new Set(recent.map((t) => t.cat)).size > 1;
    const groups = [...new Set(recent.map((t) => `${t.cat}|${sizeType(t.area)}`))]
      .map((g) => g.split('|')).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
    const rows = groups.map(([cat, ps]) => {
      const p = Number(ps);
      const of = (type) => recent.filter((t) => t.type === type && t.cat === cat && sizeType(t.area) === p);
      const sale = median(of('sale').map((t) => t.price));
      const js = median(of('jeonse').map((t) => t.deposit));
      const ws = of('wolse');
      const wsDep = median(ws.map((t) => t.deposit));
      const wsRent = median(ws.map((t) => t.rent));
      const ratio = sale && js ? `${Math.round((js / sale) * 100)}%` : '-';
      return `<tr><td>${mixed ? `<span class="meta">${CAT_LABEL[cat]}</span><br>` : ''}${p}㎡<br><span class="meta">약 ${approxPyeong(p)}평</span></td><td>${sale ? won(sale) : '-'}</td><td>${js ? won(js) : '-'}</td><td>${ratio}</td><td>${ws.length ? `${shortWon(wsDep)}/${wsRent}` : '-'}</td></tr>`;
    }).join('');
    return `
      <h3>평형별 시세 (최근 6개월 중간값)</h3>
      <table class="trades summary">
        <thead><tr><th>전용</th><th>매매</th><th>전세</th><th>전세가율</th><th>월세</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="meta" style="font-size:11px;color:#6b7280;margin-top:4px">전용면적 타입 기준(평은 전용 ÷ 3.3). 월세는 보증금/월세(만원).</div>`;
  }

  function chartSvg(trades) {
    if (trades.length < 2) return '';
    const W = 340, H = 180, P = { l: 44, r: 8, t: 10, b: 22 };
    const xs = trades.map((t) => Date.parse(t.date));
    const ys = trades.map(yValue);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padY = (y1 - y0) * 0.1 || y1 * 0.05 || 1;
    y0 = Math.max(0, y0 - padY); y1 += padY;
    const X = (v) => P.l + ((v - x0) / (x1 - x0 || 1)) * (W - P.l - P.r);
    const Y = (v) => H - P.b - ((v - y0) / (y1 - y0)) * (H - P.t - P.b);
    const palette = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#be123c'];
    const sizes = [...new Set(trades.map((t) => sizeType(t.area)))].sort((a, b) => a - b);
    const col = (t) => palette[sizes.indexOf(sizeType(t.area)) % palette.length];
    const fmtY = state.type === 'wolse' ? (v) => `${Math.round(v)}만` : (v) => shortWon(Math.round(v));
    const ticks = [0, 0.5, 1].map((f) => y0 + (y1 - y0) * f);
    const years = [];
    for (let y = new Date(x0).getFullYear() + 1; y <= new Date(x1).getFullYear(); y++) years.push(y);
    const renew = (t) => t.contractType === '갱신';
    return `
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${TYPE_LABEL[state.type]} 실거래 추이">
        ${ticks.map((v) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${P.l - 4}" y="${Y(v) + 4}" font-size="10" text-anchor="end" fill="#6b7280">${fmtY(v)}</text>`).join('')}
        ${years.map((y) => { const x = X(Date.parse(`${y}-01-01`)); return `<line x1="${x}" x2="${x}" y1="${P.t}" y2="${H - P.b}" stroke="#f1f1f1"/><text x="${x}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#6b7280">${y}</text>`; }).join('')}
        ${trades.map((t) => `<circle cx="${X(Date.parse(t.date))}" cy="${Y(yValue(t))}" r="3.5" fill="${renew(t) ? '#fff' : col(t)}" stroke="${col(t)}" stroke-width="1.5" fill-opacity=".8"><title>${t.date} ${TYPE_LABEL[t.type]} ${amount(t)} (${t.area}㎡, ${t.floor}층${t.contractType ? `, ${t.contractType}` : ''})</title></circle>`).join('')}
      </svg>
      <div class="meta" style="font-size:12px;color:#6b7280">${sizes.map((s, i) => `<span style="color:${palette[i % palette.length]}">●</span> ${s}㎡`).join('&nbsp; ')}
        ${state.type !== 'sale' ? ' · 속 빈 점 = 갱신계약' : ''}${state.type === 'wolse' ? ' · 세로축은 월세액' : ''}</div>`;
  }

  function tradeRow(t) {
    let extra = '';
    if (t.type === 'sale') {
      if (t.dealingGbn === '직거래') extra = '<br><span class="meta">직거래</span>';
    } else {
      const bits = [];
      if (t.contractType) bits.push(t.contractType);
      if (t.useRRRight === '사용') bits.push('갱신권 사용');
      if (t.contractType === '갱신' && t.preDeposit) bits.push(`종전 ${t.preRent ? `${shortWon(t.preDeposit)}/${t.preRent}` : shortWon(t.preDeposit)}`);
      if (bits.length) extra = `<br><span class="meta">${esc(bits.join(' · '))}</span>`;
    }
    if (state.cat === 'all' && t.cat === 'offi') extra += '<br><span class="meta">오피스텔</span>';
    return `<tr><td>${t.date}</td><td>${sizeType(t.area)}㎡<br><span class="meta">약 ${approxPyeong(t.area)}평</span></td><td>${t.floor}</td><td><b>${amount(t)}</b>${extra}</td></tr>`;
  }

  function renderDetail(c) {
    const trades = tradesOf(c);
    const all = allTradesOf(c);
    const molitNames = [...new Set(all.map((t) => `${t.aptNm}(${CAT_LABEL[t.cat]})`))];
    const built = all.find((t) => t.buildYear)?.buildYear;
    const priceHead = state.type === 'sale' ? '가격' : state.type === 'jeonse' ? '보증금' : '보증금/월세';
    body.innerHTML = `
      <button class="btn" id="back">← 목록</button>
      <h2 class="panel-title" style="margin-top:10px">${esc(c.name)}</h2>
      <p class="sub">${schoolTags(c)}<br>${esc(c.road || '')}${c.road ? '<br>' : ''}지번 ${esc(c.dong)} ${esc(c.jibun)}
        ${molitNames.length ? `<br>국토부 단지명: ${esc(molitNames.join(', '))}${built ? ` · ${built}년 준공` : ''}` : ''}
        ${c.schoolText.some((s) => /공동/.test(s)) ? `<br><b>공동통학구역:</b> ${esc(c.schoolText.join(', '))}` : ''}</p>
      <div class="row">
        <a class="btn primary" href="${naverUrl(c)}" target="_blank" rel="noopener">네이버에서 매물 보기</a>
        <a class="btn" href="${mapUrl(c)}" target="_blank" rel="noopener">네이버지도</a>
      </div>
      ${summaryTable(c)}
      <h3>${TYPE_LABEL[state.type]} 실거래 ${trades.length ? `(${trades.length}건)` : ''}</h3>
      ${!T ? `<div class="empty">실거래가 자료를 아직 받지 않았어요.</div>`
        : !trades.length ? `<div class="empty">${all.length
            ? (state.cat !== 'all' && !all.some(catOk)
              ? `이 단지는 ${CAT_LABEL[state.cat]} 거래가 없고 ${CAT_LABEL[all[0].cat]} 거래만 있어요. 위쪽에서 "${CAT_LABEL[all[0].cat]}"을 골라 보세요.`
              : `선택한 기간·평형에는 ${TYPE_LABEL[state.type]} 거래가 없어요. 위쪽에서 거래유형이나 필터를 바꿔 보세요.`)
            : c.kind === 'etc' ? '상가·주택·시설은 아파트·오피스텔 실거래 자료에 없어요.'
            : '국토부 아파트·오피스텔 실거래 자료에 이 지번의 거래가 없어요. 임대 단지일 수 있어요.'}</div>`
        : `${chartSvg([...trades].reverse())}
          <table class="trades">
            <thead><tr><th>계약일</th><th>전용</th><th>층</th><th>${priceHead}</th></tr></thead>
            <tbody>${trades.slice(0, 80).map(tradeRow).join('')}</tbody>
          </table>
          ${trades.length > 80 ? `<p class="meta" style="font-size:12px;color:#6b7280">최근 80건만 표시했어요.</p>` : ''}`}
      <p class="sub" style="margin-top:12px">지도 위치: ${!c.latlng ? '아직 못 찾음 (카카오 키로 다시 만들면 표시돼요)'
        : /^OSM/.test(c.geoSource || '') ? 'OpenStreetMap 이름 검색 결과라 조금 어긋날 수 있어요'
        : c.geoSource === 'sibling' ? '같은 본번의 옆 필지 위치로 대략 표시했어요'
        : c.geoSource === 'manual' ? '직접 입력한 좌표' : '지번 주소 검색'}</p>
      ${c.buildings.length ? `<details style="margin-top:14px"><summary>교육청 자료의 배정 동·호수 (${c.buildings.length}줄)</summary><ul>${c.buildings.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></details>` : ''}`;
    document.getElementById('back').addEventListener('click', () => select(null));
  }

  function select(key) {
    state.selected = key;
    drawMarkers();
    const c = key && Z.complexes.find((x) => x.key === key);
    if (c) {
      renderDetail(c);
      if (c.latlng) view.panTo(c.latlng);
    } else renderList();
  }

  function refresh() {
    drawHulls();
    drawMarkers();
    select(state.selected);
  }

  // ---------- 필터 ----------
  document.querySelectorAll('[name="dealType"]').forEach((el) => el.addEventListener('change', () => {
    state.type = el.value;
    refresh();
  }));
  document.querySelectorAll('[data-school]').forEach((el) => el.addEventListener('change', () => {
    el.checked ? state.schools.add(el.dataset.school) : state.schools.delete(el.dataset.school);
    refresh();
  }));
  document.getElementById('catFilter').addEventListener('change', (e) => { state.cat = e.target.value; refresh(); });
  document.getElementById('areaFilter').addEventListener('change', (e) => { state.area = e.target.value; refresh(); });
  document.getElementById('periodFilter').addEventListener('change', (e) => { state.period = Number(e.target.value); refresh(); });

  refresh();
})();
