/* 바탕 지도 모듈: 카카오맵을 쓰고, 키가 없거나 불러오기에 실패하면 OpenStreetMap(Leaflet)으로 대신한다.
   app.js 는 아래 공통 기능만 쓴다.
     view.kind                         'kakao' | 'leaflet'
     view.fit(points, { padding, maxZoom })
     view.panTo([lat, lng])
     view.group() -> { html([lat,lng], html, { z, onClick }), polygon(path, style), clear() }
   html 은 크기 0 인 상자 안에 넣으므로, 위치 맞추기는 CSS(.cx-label 등)의 transform 으로 한다. */
window.MapView = (() => {
  const CENTER = [37.281, 127.06];

  function loadKakao(key, timeoutMs = 7000) {
    return new Promise((resolve, reject) => {
      if (window.kakao?.maps?.LatLng) return resolve();
      const s = document.createElement('script');
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
      const timer = setTimeout(() => reject(new Error('카카오맵 응답 없음')), timeoutMs);
      s.onload = () => {
        if (!window.kakao?.maps?.load) { clearTimeout(timer); reject(new Error('카카오맵 SDK 오류 (키·도메인 등록 확인)')); return; }
        window.kakao.maps.load(() => { clearTimeout(timer); resolve(); });
      };
      s.onerror = () => { clearTimeout(timer); reject(new Error('카카오맵 SDK를 불러오지 못함 (키·도메인 등록 확인)')); };
      document.head.appendChild(s);
    });
  }

  // 크기 0 상자에 html 을 넣은 DOM 요소
  function anchorEl(html, onClick) {
    const el = document.createElement('div');
    el.style.cssText = 'position:relative;width:0;height:0;';
    el.innerHTML = html;
    if (onClick) {
      el.firstElementChild?.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    }
    return el;
  }

  // ---------- 카카오맵 ----------
  function kakaoView(container) {
    const k = window.kakao.maps;
    const map = new k.Map(container, { center: new k.LatLng(...CENTER), level: 5 });
    map.addControl(new k.ZoomControl(), k.ControlPosition.RIGHT);
    map.addControl(new k.MapTypeControl(), k.ControlPosition.TOPRIGHT);
    const LL = ([lat, lng]) => new k.LatLng(lat, lng);
    // 화면 크기가 바뀌면(휴대폰 회전 등) 지도 크기도 다시 맞춘다
    window.addEventListener('resize', () => map.relayout());
    return {
      kind: 'kakao',
      fit(points, { padding = 30, maxZoom = 17 } = {}) {
        if (!points.length) return;
        const b = new k.LatLngBounds();
        points.forEach((p) => b.extend(LL(p)));
        map.setBounds(b, padding, padding, padding, padding);
        // 카카오 레벨은 숫자가 작을수록 가까움. Leaflet 줌 17 ≈ 카카오 레벨 2
        const minLevel = Math.max(1, 19 - maxZoom);
        if (map.getLevel() < minLevel) map.setLevel(minLevel);
      },
      panTo(p) { map.panTo(LL(p)); },
      group() {
        let items = [];
        return {
          html(p, html, { z = 0, onClick } = {}) {
            const o = new k.CustomOverlay({ position: LL(p), content: anchorEl(html, onClick), xAnchor: 0, yAnchor: 0, zIndex: z, clickable: true });
            o.setMap(map);
            items.push(o);
          },
          polygon(path, s) {
            const o = new k.Polygon({
              path: path.map(LL), strokeWeight: 2, strokeColor: s.color, strokeOpacity: 0.9, strokeStyle: 'dash',
              fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.07,
            });
            o.setMap(map);
            items.push(o);
          },
          clear() { items.forEach((o) => o.setMap(null)); items = []; },
        };
      },
    };
  }

  // ---------- OpenStreetMap (Leaflet) ----------
  function leafletView(container) {
    const map = L.map(container, { zoomControl: true }).setView(CENTER, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    return {
      kind: 'leaflet',
      fit(points, { padding = 30, maxZoom = 17 } = {}) {
        if (points.length) map.fitBounds(points, { padding: [padding, padding], maxZoom });
      },
      panTo(p) { map.panTo(p); },
      group() {
        const layer = L.layerGroup().addTo(map);
        return {
          html(p, html, { z = 0, onClick } = {}) {
            const m = L.marker(p, { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), zIndexOffset: z * 10 });
            if (onClick) m.on('click', onClick);
            m.addTo(layer);
          },
          polygon(path, s) {
            L.polygon(path, { color: s.color, weight: 2, dashArray: '6 6', fillColor: s.color, fillOpacity: s.fillOpacity ?? 0.07, interactive: false }).addTo(layer);
          },
          clear() { layer.clearLayers(); },
        };
      },
    };
  }

  async function create(containerId) {
    const el = document.getElementById(containerId);
    const key = (window.APP_CONFIG?.KAKAO_JS_KEY || '').trim();
    if (key) {
      try {
        await loadKakao(key);
        return kakaoView(el);
      } catch (e) {
        console.warn('카카오맵 대신 OpenStreetMap 을 씁니다:', e.message);
      }
    }
    return leafletView(el);
  }

  return { create };
})();
