// Cloudflare Pages 함수: GET /api/status
// 가장 최근 "실거래가 최신화" 실행 상태를 알려 준다 (최신화 버튼이 진행 상황을 보여 줄 때 씀).

const WORKFLOW = 'update-data.yml';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export async function onRequestGet({ env }) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return json({ configured: false });
  }
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1`, {
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'school-zone-map',
    },
  });
  if (!res.ok) return json({ configured: true, error: `GitHub 응답 ${res.status}` }, 502);
  const run = (await res.json()).workflow_runs?.[0];
  return json({
    configured: true,
    run: run ? {
      status: run.status,         // queued / in_progress / completed
      conclusion: run.conclusion, // success / failure / cancelled ...
      createdAt: run.created_at,
      updatedAt: run.updated_at,
      event: run.event,           // schedule / workflow_dispatch
    } : null,
  });
}
