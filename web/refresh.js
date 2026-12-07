/* 최신화 버튼: Cloudflare 함수(/api/refresh)로 GitHub Actions 업데이트를 요청하고,
   새 자료가 사이트에 올라올 때까지 진행 상황을 보여 준 뒤 새로고침한다. */
(() => {
  const btn = document.getElementById('refreshBtn');
  const msg = document.getElementById('refreshMsg');
  const label = document.getElementById('updatedAt');
  const PW_KEY = 'school-zone-map:refresh-password';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const fmt = (iso) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const meta = window.TRADE_META;
  label.textContent = meta ? `실거래 확인 ${fmt(meta.checkedAt)}` : '';
  label.title = meta ? `거래 내용이 마지막으로 바뀐 때: ${fmt(meta.tradesUpdatedAt)}` : '';

  function say(text, kind = 'info') {
    msg.hidden = !text;
    msg.textContent = text || '';
    msg.dataset.kind = kind;
  }

  // 사이트에 올라간 meta.js 의 확인 시각을 읽는다 (캐시 우회)
  async function remoteCheckedAt() {
    const res = await fetch(`data/meta.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const m = (await res.text()).match(/"checkedAt":"([^"]+)"/);
    return m ? m[1] : null;
  }

  async function run() {
    // 이 PC에서 python 으로 띄운 경우처럼 함수가 없는 곳이면 안내만 한다
    let status;
    try {
      const r = await fetch('api/status', { cache: 'no-store' });
      status = r.ok ? await r.json() : null;
    } catch { status = null; }
    if (!status) {
      say('여기서는 버튼이 동작하지 않아요. 이 PC에서는 "node scripts/fetch-trades.mjs" 로 최신화하세요. 인터넷 주소(pages.dev)에서는 버튼이 동작해요.', 'warn');
      return;
    }
    if (!status.configured) {
      say('사이트 설정(GitHub 토큰)이 아직 안 돼 있어요. README 의 "외부 접속" 부분을 확인해 주세요.', 'warn');
      return;
    }

    let pw = localStorage.getItem(PW_KEY);
    if (!pw) {
      pw = prompt('최신화 비밀번호를 입력하세요');
      if (!pw) return;
    }

    btn.disabled = true;
    const before = window.TRADE_META?.checkedAt || (await remoteCheckedAt());
    try {
      say('업데이트를 요청하고 있어요…');
      const res = await fetch('api/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        localStorage.removeItem(PW_KEY);
        say('비밀번호가 맞지 않아요. 다시 눌러서 입력해 주세요.', 'error');
        return;
      }
      if (!res.ok) {
        say(data.error || `요청 실패 (${res.status})`, 'error');
        return;
      }
      localStorage.setItem(PW_KEY, pw);
      const since = Date.parse(data.startedAt || data.requestedAt) - 15000;

      // 1) GitHub Actions 실행이 끝날 때까지
      const t0 = Date.now();
      let done = null;
      while (Date.now() - t0 < 10 * 60 * 1000) {
        await sleep(8000);
        const s = await (await fetch('api/status', { cache: 'no-store' })).json().catch(() => null);
        const runInfo = s?.run;
        if (!runInfo || Date.parse(runInfo.createdAt) < since) { say('GitHub에서 업데이트를 시작하는 중이에요…'); continue; }
        if (runInfo.status !== 'completed') { say('국토부 실거래가를 받는 중이에요… (보통 1~3분)'); continue; }
        done = runInfo;
        break;
      }
      if (!done) { say('업데이트가 오래 걸리고 있어요. 잠시 뒤 새로고침해 보세요.', 'warn'); return; }
      if (done.conclusion !== 'success') {
        say(`업데이트가 실패했어요 (${done.conclusion}). GitHub 저장소의 Actions 탭에서 이유를 볼 수 있어요.`, 'error');
        return;
      }

      // 2) Cloudflare 에 새 자료가 올라갈 때까지
      const t1 = Date.now();
      while (Date.now() - t1 < 5 * 60 * 1000) {
        say('새 자료를 사이트에 올리는 중이에요… (보통 1분 안팎)');
        const now = await remoteCheckedAt();
        if (now && now !== before) {
          say('최신 자료로 바꿨어요. 화면을 다시 불러올게요.', 'ok');
          await sleep(800);
          location.reload();
          return;
        }
        await sleep(8000);
      }
      say('업데이트는 끝났는데 사이트 반영이 늦어요. 잠시 뒤 새로고침해 주세요.', 'warn');
    } catch (e) {
      say(`문제가 생겼어요: ${e.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  btn.addEventListener('click', run);
})();
