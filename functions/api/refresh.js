// Cloudflare Pages 함수: POST /api/refresh
// 비밀번호가 맞으면 GitHub Actions 의 "실거래가 최신화" 워크플로를 실행시킨다.
//
// Cloudflare Pages > 설정 > 변수 및 비밀(Variables and Secrets) 에 넣을 값:
//   REFRESH_PASSWORD  최신화 버튼 비밀번호 (직접 정한 값)
//   GITHUB_TOKEN      GitHub fine-grained 토큰 (이 저장소만, Actions: Read and write)
//   GITHUB_REPO       "계정/저장소" 형식, 예: myname/school-zone-map

const WORKFLOW = 'update-data.yml';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

const github = (env, path, init = {}) => fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
  ...init,
  headers: {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'school-zone-map',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
  },
});

// 비밀번호 비교: 두 값을 SHA-256 으로 바꿔 같은 길이로 만든 뒤 끝까지 비교한다 (응답 시간으로 추측 못 하게)
async function samePassword(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.REFRESH_PASSWORD || !env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return json({ error: '사이트 설정(REFRESH_PASSWORD, GITHUB_TOKEN, GITHUB_REPO)이 아직 안 됐어요.' }, 500);
  }
  let password = '';
  try {
    ({ password = '' } = await request.json());
  } catch { /* 본문이 없거나 JSON이 아님 */ }
  if (!password || !(await samePassword(String(password), env.REFRESH_PASSWORD))) {
    // 무작정 대입을 늦추려고 틀리면 1초 기다렸다 답한다
    await new Promise((r) => setTimeout(r, 1000));
    return json({ error: '비밀번호가 맞지 않아요.' }, 401);
  }

  // 이미 돌고 있으면 새로 시작하지 않고 그 실행을 알려 준다
  const runsRes = await github(env, `/actions/workflows/${WORKFLOW}/runs?per_page=1`);
  if (runsRes.ok) {
    const run = (await runsRes.json()).workflow_runs?.[0];
    if (run && run.status !== 'completed') {
      return json({ ok: true, alreadyRunning: true, startedAt: run.created_at });
    }
  }

  const requestedAt = new Date().toISOString();
  const res = await github(env, `/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status !== 204) {
    const detail = (await res.text()).slice(0, 300);
    return json({ error: `GitHub 실행 요청이 실패했어요 (${res.status}). 토큰 권한과 저장소 이름을 확인해 주세요.`, detail }, 502);
  }
  return json({ ok: true, requestedAt });
}

export function onRequestGet() {
  return json({ error: 'POST 로 요청해 주세요.' }, 405);
}
