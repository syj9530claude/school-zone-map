# 광교호수초 · 매원초 배정 단지 지도

수원교육지원청 통학구역 자료로 **광교호수초·매원초에 배정되는 단지**를 골라 지도에 띄우고,
국토교통부 **아파트·오피스텔 매매/전세/월세 실거래가**를 단지별로 보여 주는 프로그램이에요.
매일 새벽 6시에 GitHub Actions 가 실거래가를 자동으로 최신화하고, Cloudflare Pages 로 어디서나 열 수 있어요.

## 폴더
| 경로 | 내용 |
|---|---|
| `data/suwon_school_zone.csv` | 수원교육지원청 통학구역(2025학년도, 공공데이터포털 15152713) UTF-8 변환본 |
| `scripts/build-zones.mjs` | 두 학교 배정 주소를 단지별로 묶고 위치를 찾아 `web/data/complexes.js` 생성 |
| `scripts/fetch-trades.mjs` | 실거래가 API로 영통구 거래를 받아 배정 단지(지번 기준)만 `web/data/trades.js`, `meta.js` 에 저장 |
| `web/` | 지도 화면. Cloudflare Pages 가 이 폴더를 그대로 올려요 |
| `functions/api/` | Cloudflare Pages 함수: 최신화 버튼(`refresh`), 진행 상황(`status`) |
| `.github/workflows/update-data.yml` | 매일 06:00 실거래가 최신화 |

## 이 PC에서 쓰기
1. `.env.example` 을 복사해서 `.env` 로 이름을 바꾸고 키를 넣어요.
   - **실거래가 키** `DATA_GO_KR_KEY`: 공공데이터포털(data.go.kr)에서 아래 4개를 활용신청 (Encoding·Decoding 키 어느 쪽이든 돼요)
     `국토교통부_아파트 매매 실거래가 자료`, `국토교통부_아파트 전월세 실거래가 자료`,
     `국토교통부_오피스텔 매매 신고 자료`, `국토교통부_오피스텔 전월세 신고 자료`
   - **단지 위치 키** `KAKAO_REST_KEY`: 카카오 디벨로퍼스 앱의 REST API 키. [앱 > 제품 설정 > 카카오맵]에서 활성화해야 해요.
2. 실행
   ```powershell
   cd C:\dev\school-zone-map
   node scripts/build-zones.mjs      # 단지 목록·위치 만들기 (통학구역 자료가 바뀔 때만)
   node scripts/fetch-trades.mjs     # 최근 36개월 실거래가 받기
   python -m http.server 5190 --directory web
   ```
   브라우저에서 http://localhost:5190 을 열어요. (이 PC에서는 화면의 "최신화" 버튼 대신 위 명령을 써요)

## 외부 접속 (PC 없이) 설정 — 처음 한 번
### 1) GitHub 에 실거래가 키 등록
저장소 > Settings > Secrets and variables > Actions > **New repository secret**
- 이름 `DATA_GO_KR_KEY`, 값: 공공데이터포털 인증키

또는 이 폴더에서 PowerShell 로:
```powershell
(Get-Content .env | Select-String '^DATA_GO_KR_KEY=').Line.Split('=',2)[1].Trim() | gh secret set DATA_GO_KR_KEY
```
등록 뒤 저장소의 Actions 탭 > "실거래가 최신화" > **Run workflow** 로 한 번 돌려 보면 돼요.

### 2) Cloudflare Pages 에 사이트 만들기 (무료)
1. dash.cloudflare.com 가입/로그인 > **Workers & Pages** > Create > **Pages** > **Connect to Git**
2. GitHub 연결 후 이 저장소 선택
3. 빌드 설정: Framework preset **None**, Build command **비워 둠**, Build output directory **`web`**
4. 만들어진 주소(예: `https://school-zone-map.pages.dev`)로 접속

### 3) 최신화 버튼 켜기
1. GitHub > Settings(계정) > Developer settings > **Fine-grained tokens** > Generate new token
   - Repository access: **Only select repositories** → 이 저장소만
   - Permissions: **Actions → Read and write** (나머지는 건드리지 않음)
2. Cloudflare Pages 프로젝트 > Settings > **Variables and Secrets** 에 추가 (Production)
   - `GITHUB_TOKEN` (Secret): 위 토큰
   - `GITHUB_REPO` : `계정이름/school-zone-map`
   - `REFRESH_PASSWORD` (Secret): 최신화 버튼에 쓸 비밀번호 (직접 정하기)
3. Deployments 에서 **Retry deployment** (변수는 새 배포부터 적용돼요)

버튼을 누르면 비밀번호를 한 번 물어보고(그 브라우저에 기억), GitHub Actions 가 1~3분 동안 자료를 받은 뒤
Cloudflare 에 다시 올라가면 화면이 저절로 새로고침돼요.

## 주의
- 통학구역은 **2025학년도 기준** 자료예요. 실제 배정은 해마다 수원교육지원청 고시로 정해지니 입학·전학 전에 꼭 확인하세요.
- 지도의 점선 범위는 배정 단지 위치를 이은 대략적인 범위이고, 공식 학구도 경계선이 아니에요.
- 실거래가는 신고 후 최대 30일 늦게 올라오고, 해제(취소)된 매매는 빼고 보여 줘요.
- 매물(호가)은 공식 API가 없어서 단지별 **네이버 매물 검색 링크**로만 연결해요.
- pages.dev 주소는 아는 사람은 누구나 열 수 있어요(검색엔진에는 안 걸리게 해 둠). 공공 자료만 있지만 더 막고 싶으면
  Cloudflare **Zero Trust > Access** 로 이메일 인증을 걸 수 있어요(50명까지 무료).
