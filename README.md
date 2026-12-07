# 광교호수초 · 매원초 배정 단지 지도

수원교육지원청 통학구역 자료로 **광교호수초·매원초에 배정되는 단지**를 골라 지도에 띄우고,
국토교통부 **아파트·오피스텔 매매/전세/월세 실거래가**를 단지별로 보여 주는 프로그램이에요.
매일 새벽 6시에 GitHub Actions 가 실거래가를 자동으로 최신화하고 GitHub Pages 에 올려요.

**사이트:** https://syj9530claude.github.io/school-zone-map/

## 폴더
| 경로 | 내용 |
|---|---|
| `data/suwon_school_zone.csv` | 수원교육지원청 통학구역(2025학년도, 공공데이터포털 15152713) UTF-8 변환본 |
| `scripts/build-zones.mjs` | 두 학교 배정 주소를 단지별로 묶고 위치를 찾아 `web/data/complexes.js` 생성 |
| `scripts/fetch-trades.mjs` | 실거래가 API로 영통구 거래를 받아 배정 단지(지번 기준)만 `web/data/trades.js`, `meta.js` 에 저장 |
| `web/` | 지도 화면. GitHub Pages 가 이 폴더를 그대로 올려요 |
| `.github/workflows/update-data.yml` | 매일 06:00 실거래가 최신화 → 바뀐 자료 커밋 → Pages 배포 |
| `.github/workflows/deploy.yml` | `web/` 를 GitHub Pages 에 배포 (main 에 push 할 때도 실행) |

## 최신화
- **자동:** 매일 새벽 6시(한국 시간).
- **바로 하고 싶을 때:** 사이트의 **최신화** 버튼 → 열린 GitHub 화면에서 **Run workflow** → **Run workflow**.
  2~4분 뒤 새 자료가 올라오면 사이트가 저절로 새로고침돼요. (GitHub 로그인 필요, 저장소 주인만 실행 가능)
- 실거래가 키는 저장소 Secret `DATA_GO_KR_KEY` 에 있어요. 키를 바꾸면 이 폴더에서:
  ```powershell
  (Get-Content .env | Select-String '^DATA_GO_KR_KEY=').Line.Split('=',2)[1].Trim() | gh secret set DATA_GO_KR_KEY
  ```

## 이 PC에서 쓰기
1. `.env.example` 을 복사해서 `.env` 로 이름을 바꾸고 키를 넣어요. (`.env` 는 저장소에 올라가지 않아요)
   - **실거래가 키** `DATA_GO_KR_KEY`: 공공데이터포털(data.go.kr)에서 아래 4개를 활용신청 (Encoding·Decoding 키 어느 쪽이든 돼요)
     `국토교통부_아파트 매매 실거래가 자료`, `국토교통부_아파트 전월세 실거래가 자료`,
     `국토교통부_오피스텔 매매 신고 자료`, `국토교통부_오피스텔 전월세 신고 자료`
   - **단지 위치 키** `KAKAO_REST_KEY`: 카카오 디벨로퍼스 앱의 REST API 키. [앱 > 제품 설정 > 카카오맵]에서 활성화해야 해요.
2. 실행
   ```powershell
   cd C:\dev\school-zone-map
   git pull                          # GitHub 가 매일 올린 최신 자료 받기
   node scripts/build-zones.mjs      # 단지 목록·위치 만들기 (통학구역 자료가 바뀔 때만)
   node scripts/fetch-trades.mjs     # 실거래가 직접 받기 (보통은 GitHub 가 해 줌)
   python -m http.server 5190 --directory web
   ```
   브라우저에서 http://localhost:5190 을 열어요.

## 주의
- 이 저장소와 사이트는 **공개**예요. API 키는 Secret·`.env` 에만 두고 코드에 넣지 마세요.
- 통학구역은 **2025학년도 기준** 자료예요. 실제 배정은 해마다 수원교육지원청 고시로 정해지니 입학·전학 전에 꼭 확인하세요.
- 지도의 점선 범위는 배정 단지 위치를 이은 대략적인 범위이고, 공식 학구도 경계선이 아니에요.
- 실거래가는 신고 후 최대 30일 늦게 올라오고, 해제(취소)된 매매는 빼고 보여 줘요.
- 매물(호가)은 공식 API가 없어서 단지별 **네이버 매물 검색 링크**로만 연결해요.
