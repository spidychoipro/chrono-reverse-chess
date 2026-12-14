# Chrono-Reverse Chess (크로노 리버스)

자체 JavaScript 규칙 엔진 기반의 100% 클라이언트 사이드 변형 체스 웹 게임입니다.
퀸 대신 배치된 특수 기물 **크로노스(Chronos)**의 각성과, 상대의 직전 수를 되돌리는 **시간 역행(Rewind)**으로 승부합니다.

- 정적 웹사이트 (서버 없음)
- GitHub Pages 즉시 배포 가능
- MIT License
- 외부 이미지 파일 없음 (모든 기물 인라인 SVG)

## 플레이

- 라이브: https://spidychoipro.github.io/chrono-reverse-chess/
- 저장소: https://github.com/spidychoipro/chrono-reverse-chess

### 로컬 실행
WASM/ES Module 로딩 때문에 `file://`로 직접 열면 브라우저가 차단할 수 있습니다. 간단한 정적 서버로 실행하세요.

```bash
# 예시 1
npx serve .

# 예시 2
python -m http.server 8080
```

그 다음 `http://localhost:8080` 접속.

## 게임 규칙

### 기본
- 8x8 표준 체스 보드
- 양측 모두 **퀸 자리**에 특수 기물 **크로노스** 배치
- 승리: 체크메이트
- 무승부: 스테일메이트 / 3회 동형 반복(엔진 판정)

### 크로노스 (Chronos)
- **기본 상태**: 나이트처럼 L자 이동 (기물 도약 가능)
- **각성**: 크로노스로 상대 기물을 **포획**하면 즉시 각성
- **각성 상태**: 바로 다음 자신의 턴 **1회** 동안 룩처럼 상하좌우 직선 이동 (도약 불가)
- 각성 상태에서 다시 포획하면 다음 자신의 턴 각성을 갱신합니다.
- 포획 없이 각성 턴이 끝나면(크로노스를 움직이든 다른 수를 두든) 기본 상태로 복귀
- 대기석에서 소환되는 크로노스는 항상 기본 상태

### 대기석 소환 (Crazyhouse)
- 상대 기물을 잡으면 내 색으로 변환되어 대기석(Pocket)에 쌓임
- 자기 턴에 기물 이동 대신 대기석 기물을 빈 칸에 내려놓기 가능
- 폰은 1랭크/8랭크에 소환 불가
- 소환으로 체크메이트 가능

### 시간 역행 (Rewind)
- 각 플레이어당 게임당 **2회**
- 내 턴 시작 시 수를 두는 대신 사용
- **상대의 직전 1수(half-move)** 를 취소하고 보드/대기석/크로노스 각성 상태를 복구
- 사용하면 내 턴을 소모하고 다시 상대 턴이 됨
- 제한:
  1. 체크 상태에서는 사용 불가
  2. 상대가 방금 시간 역행을 써서 돌아온 턴에는 연속 사용 불가
  3. 게임 첫 수(상대가 둔 수가 없을 때) 사용 불가

## 모드

### AI 대전
내장 JavaScript AI가 Web Worker에서 시간 제한 내 반복 심화 탐색을 수행합니다.
난이도에 따라 탐색 깊이(최대 1/2/3/4), 무작위성, 역행 사용 확률을 조절합니다.
Fairy-Stockfish WASM은 선택적으로 로드하지만 현재 합법 수 판정과 AI 탐색에는 사용하지 않습니다.

AI도 시간 역행 횟수를 가지며, 자신의 크로노스/주요 기물이 치명적으로 손해를 본 직후 일정 확률로 시간 역행을 발동합니다.

### 로컬 2인 대전 (Pass & Play)
한 화면에서 번갈아 두는 모드. 턴마다 보드 자동 회전 옵션 제공.

## 기술 구조

- `vendor/ffish.js`, `vendor/ffish.wasm`: Fairy-Stockfish WASM (ffish-es6 빌드, 로컬 포함)
- `src/engine.js`: 엔진 래퍼 (로딩, 수 탐색, FEN/합법수 API)
- `src/main.js`: 게임 상태 머신, 크로노스 각성/복귀, 시간 역행, UI 렌더링
- `src/pieces.js`: 전 기물 인라인 SVG (기본/각성 크로노스 포함)
- `src/variants.ini`: Fairy-Stockfish 커스텀 변형 설정 참고용

### 규칙 처리 방식
- `src/rules.js`: 일반 체스 이동, Crazyhouse 포획/소환, 승격 기물 원형 추적(`~`), 크로노스 각성/복귀, 체크메이트/스테일메이트
- `src/engine.js`: FEN 상태, 동형 반복 집계와 복원, 시간 제한 AI 탐색
- `src/main.js`: UI, 턴과 역행 횟수, 스냅샷 복원
- `src/ai-worker.js`: UI와 독립적으로 AI 탐색 실행
- 승격 선택은 일반 체스의 퀸/룩/비숍/나이트를 사용하며, 잡히면 Crazyhouse에 따라 폰으로 돌아갑니다.
- 동형 반복은 기물 배치(각성/승격 포함), 대기석의 종류별 개수, 차례, 캐슬링 권리, 합법 앙파상 가능성을 비교합니다. 취소된 수의 반복 집계는 역행 시 복원합니다.
- 50수 무승부는 사용하지 않습니다.

### 모바일
휴대폰은 화면 가로폭에 맞는 정사각 보드와 두 열 역행 버튼을 사용합니다.
기물/대기석을 탭한 뒤 표시된 목적지를 탭해서 이동하거나 소환합니다.
모바일에서는 보드·대기석·역행 버튼을 첫 화면에 모으고, 설정은 상단 설정 버튼으로 엽니다. 대기석 내용과 브라우저의 실제 가시 영역에 맞춰 보드 크기를 조정하며, 가로 모드에서는 보드 옆에 대기석과 버튼을 배치합니다. 기보는 아래에서 확인합니다.

### 테스트
```bash
node --test tests/*.test.mjs
```

브라우저 회귀 검증(Playwright가 설치된 환경):
```bash
node tests/mobile-browser.cjs
```
`PLAYWRIGHT_PATH`와 `CHROMIUM_PATH` 환경변수로 기존 설치 경로를 지정할 수 있습니다.

## 크레딧 / 라이선스

- 게임 코드: MIT License (see `LICENSE`)
- Fairy-Stockfish / ffish-es6: GPL-3.0 (upstream). 이 프로젝트는 `vendor/`에 해당 WASM/JS 빌드를 포함하여 브라우저에서 사용합니다. Fairy-Stockfish 라이선스 및 소스는 upstream 저장소를 참고하세요:
  - https://github.com/fairy-stockfish/Fairy-Stockfish
  - https://github.com/fairy-stockfish/fairy-stockfish.wasm
  - https://www.npmjs.com/package/ffish-es6

## GitHub Pages 배포

이 저장소는 정적 사이트라서 GitHub Pages에 바로 배포됨.
- 브랜치: `master`
- 폴더: `/` (루트)
- `.nojekyll` 포함 (정적 파일 그대로 서빙)

## 파일 구조

```text
.
├─ index.html
├─ styles.css
├─ LICENSE
├─ README.md
├─ vendor/
│  ├─ ffish.js
│  └─ ffish.wasm
└─ src/
   ├─ main.js
   ├─ engine.js
   ├─ pieces.js
   └─ variants.ini
```

