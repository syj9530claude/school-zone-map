/* 최신화 버튼: GitHub Actions 의 "실거래가 최신화" 실행 화면을 새 탭으로 열어 준다.
   거기서 "Run workflow" 를 누르면 2~4분 뒤 새 자료가 GitHub Pages 에 올라오고,
   이 화면은 그동안 새 자료가 올라왔는지 확인하다가 올라오면 저절로 새로고침한다. */
(() => {
  const REPO = 'syj9530claude/school-zone-map';
  const RUN_URL = `https://github.com/${REPO}/actions/workflows/update-data.yml`;

  const btn = document.getElementById('refreshBtn');
  const msg = document.getElementById('refreshMsg');
  const label = document.getElementById('updatedAt');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const fmt = (iso) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const meta = window.TRADE_META;
  label.textContent = meta ? `실거래 확인 ${fmt(meta.checkedAt)}` : '';
  label.title = meta ? `거래 내용이 마지막으로 바뀐 때: ${fmt(meta.tradesUpdatedAt)} · 매일 새벽 6시 자동 확인` : '';

  function say(html, kind = 'info') {
    msg.hidden = !html;
    msg.innerHTML = html || '';
    msg.dataset.kind = kind;
  }

  // 사이트에 올라간 meta.js 의 확인 시각 (캐시 우회)
  async function remoteCheckedAt() {
    try {
      const res = await fetch(`data/meta.js?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const m = (await res.text()).match(/"checkedAt":"([^"]+)"/);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  }

  let watching = false;
  async function watchForNewData() {
    if (watching) return;
    watching = true;
    const before = window.TRADE_META?.checkedAt || (await remoteCheckedAt());
    const t0 = Date.now();
    while (Date.now() - t0 < 12 * 60 * 1000) {
      await sleep(15000);
      const now = await remoteCheckedAt();
      if (now && now !== before) {
        say('새 자료가 올라왔어요. 화면을 다시 불러올게요.', 'ok');
        await sleep(1000);
        location.reload();
        return;
      }
    }
    watching = false;
    say('아직 새 자료가 안 보여요. GitHub 실행이 끝났는지 확인하고 잠시 뒤 새로고침해 주세요.', 'warn');
  }

  btn.addEventListener('click', () => {
    window.open(RUN_URL, '_blank', 'noopener');
    say(`GitHub 화면에서 오른쪽의 <b>Run workflow</b> → 초록색 <b>Run workflow</b>를 눌러 주세요 (GitHub 로그인 필요).
      보통 2~4분 뒤 새 자료가 올라오고, 이 화면은 그때 저절로 새로고침돼요.`);
    watchForNewData();
  });
})();
