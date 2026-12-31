# 2027 한국수어의 날 — Vercel + Supabase 배포용

기존 ChatGPT Sites의 한국수어 주간 홈페이지를 **GitHub → Vercel 호스팅 → Supabase 백엔드**에서 운영할 수 있도록 변환했습니다. 기존 공개 사이트는 수정하거나 삭제하지 않았습니다.

- 기존 홈페이지, 수어 퀴즈, 카드 짝맞추기, 농문화 상황 퀴즈, 수어 연구소 탈출, 오늘의 수어, 개인 기록, 인증서, 아이콘과 공유 이미지를 유지합니다.
- 일반 참가자 로그인은 필요 없습니다. 참여 기록은 기존과 같이 브라우저에 저장되고, 행사 실적 집계만 Supabase로 전송합니다.
- 운영자 보고서는 새 주소 뒤에 `/report`를 붙여 접속합니다. Supabase Auth에서 만든 운영자 계정과 허용된 사용자 UUID로만 접근할 수 있습니다. 로그인 후 최대 1시간 세션을 사용하며, 만료되면 다시 로그인합니다.
- 방문·게임·학습 완료·인증서 집계, 활동별·일별 통계, CSV 다운로드, 인쇄 기능은 기존 보고서대로 유지합니다.
- 외부 숫자 이벤트 게임과 수어온, YouTube 영상은 기존 링크 그대로입니다. 외부 게임의 내부 점수/순위 데이터와 원본은 이 패키지에 포함되지 않습니다.

## 1. Supabase 준비 (처음 한 번)

1. [Supabase](https://supabase.com/dashboard)에 기관 계정으로 로그인한 후 새 프로젝트를 생성합니다. 프로젝트명 예: `ksl-week-2027`. 가능하면 한국과 가까운 제공 리전을 선택합니다. DB 비밀번호는 안전한 곳에 보관하세요.
2. 프로젝트의 **SQL Editor → New query**를 열고 ZIP의 `supabase/schema.sql` 내용을 전체 복사해 붙여넣고 **Run**을 누릅니다. 이 SQL은 테이블과 집계용 함수, 접근 권한을 만들며 기존 데이터를 삭제하지 않습니다.
3. 선택: 정확히 설치됐는지 확인하려면 새 쿼리에서 `supabase/verify.sql` 전체를 실행합니다. 임시 테스트 데이터는 끝에서 롤백되어 행사 실적에 남지 않습니다. SQL Editor에 권한 오류, 구문 오류가 나오면 배포를 진행하기 전에 확인하세요.
4. **Authentication → Users** 메뉴에서 이메일과 비밀번호로 운영자 계정을 추가합니다. 관리자 계정을 직접 생성하고 이메일 확인을 완료하거나 자동 확인 옵션을 사용합니다. 외부 공개 가입은 필요 없으므로 신규 가입 허용 설정을 끕니다. 공개 참가자 계정은 만들지 않습니다.
5. 생성한 운영자 행의 **User UID(UUID)**를 복사합니다. 여러 운영자라면 UID를 쉼표로 구분할 수 있습니다.
6. 프로젝트의 **Connect** 패널 또는 **Project Settings → API Keys**에서 다음 값을 준비합니다. (메뉴 이름은 서비스 업데이트에 따라 조금 다를 수 있습니다.)

| 필요한 값 | 찾는 값 |
|---|---|
| SUPABASE_URL | Project URL: https://프로젝트ID.supabase.co |
| SUPABASE_PUBLISHABLE_KEY | Publishable key (sb_publishable_...); 가능하면 최신 키 사용 |
| SUPABASE_SECRET_KEY | Secret key (sb_secret_...); 가능하면 최신 키 사용 |
| ADMIN_USER_IDS | 방금 만든 Authentication 사용자 UID |

기존 legacy anon 키와 service_role 키도 서버에서 호환되지만, 최신 publishable/secret 키 사용을 권장합니다. **Secret key나 DB 비밀번호는 GitHub, 소스, HTML, 채팅 등에 붙여넣지 마세요.** 이 프로젝트는 비밀 키를 프런트엔드에 노출하지 않습니다. Supabase의 비밀 키는 반드시 서버에서만 사용해야 합니다.

## 2. GitHub에 소스 올리기

1. [GitHub](https://github.com/new)에서 새 **Private repository**를 만듭니다. 이름 예: `ksl-week-2027`. 기관 계정/조직 소유를 권장합니다.
2. ZIP을 PC에서 압축 해제합니다. ZIP 파일 자체를 업로드하는 것이 아니라, 압축을 푼 **내용물**을 업로드해야 합니다.
3. GitHub 저장소에서 **Add file → Upload files**를 열고 폴더 구조 그대로 올린 후 **Commit changes**를 누릅니다. 파일 선택 화면에서 폴더와 숨김 파일의 누락 여부를 확인합니다. GitHub Desktop을 이용해 전체 폴더를 커밋·푸시해도 됩니다.
4. 저장소 최상단에 `vercel.json`, `package.json`, `public/`, `api/`, `lib/`, `scripts/`, `supabase/`가 바로 보이는지 확인합니다. 상위 폴더가 한 겹 더 있으면 Vercel의 Root Directory를 그 폴더로 지정해야 합니다.

`.env.example`에는 예시 이름만 들어 있고 실제 비밀 값은 없습니다. 기존 GitHub 프로젝트를 덮어쓰지 말고 새 저장소에서 테스트하세요. Vercel 연결 후에는 GitHub에 수정 내용을 커밋하면 설정된 Production 브랜치의 새 커밋이 자동 배포됩니다.

## 3. Vercel 연결 및 배포

1. [Vercel](https://vercel.com/new)에서 **Add New → Project**로 이동합니다.
2. GitHub 계정을 연결한 다음 위 저장소를 **Import**합니다.
3. 배포 설정을 다음과 같이 확인합니다. 파일에 설정되어 있으므로 정상적으로 읽혔다면 직접 바꿀 필요는 없습니다.

| 항목 | 값 |
|---|---|
| Framework Preset | Other |
| Root Directory | 저장소 최상단 |
| Node.js Version | 24.x |
| Build Command | npm run build |
| Output Directory | dist |

4. 배포 설정 화면의 **Environment Variables**에 아래 4개 값을 한 줄씩 입력합니다.

```
SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY
ADMIN_USER_IDS
```

값은 1단계에서 복사한 실제 값을 사용합니다. 환경은 우선 **Production**을 선택하고, 미리보기 배포에 운영 DB 비밀 키를 연결하지 않는 것을 권장합니다. 필요하면 별도 시험용 Supabase 프로젝트를 만들고 Preview에 연결하세요.

5. **Deploy**를 누릅니다. 배포가 끝나면 실제 주소를 엽니다. 공개 접속을 위해 Vercel의 Production Deployment Protection 설정도 확인합니다. 일반 참가자에게 Vercel 로그인 화면이 나오면 행사 공개 전에 해결해야 합니다.
6. 추가 설정이나 변경은 프로젝트 **Settings → Environment Variables**에서 하고 재배포합니다. 환경변수 변경은 기존 배포에 자동 적용되지 않습니다.
7. 공유 주소/미리보기 이미지는 Vercel이 제공하는 생성 주소를 빌드 시 자동 적용합니다. 원하는 운영 도메인(예: 기관 소유 도메인의 하위 주소)이 확정됐다면 선택 환경변수 `PUBLIC_SITE_URL`에 **https://로 시작하는 전체 사이트 주소**를 설정하고 재배포하세요. Vercel 시스템 환경변수가 비활성 상태라면 이 값을 직접 설정합니다.

**주의:** Vercel Hobby는 개인/비상업적 이용 조건이 있으므로 기관 행사에 해당하는 요금제인지 확인하세요. 기본 제공 트래픽과 사용량, 예상 초과 비용도 행사 전 확인해야 합니다.

## 4. 새 사이트 이용 방법

- 일반 참여: 배포된 주소 `https://[새주소]`
- 운영자 보고서: `https://[새주소]/report`
- 운영자 로그인: Supabase Authentication에서 생성한 이메일/비밀번호. 참가자는 로그인 불필요.
- 보고서에서 한국수어 주간(2027.2.1~2.7), 오늘, 전체 기간 또는 날짜 직접 지정 후 조회
- 엑셀용 CSV 저장, 인쇄/PDF 기능은 기존 동작 유지

인원은 브라우저 식별자에 기반한 추정치이며 실명 인원 수가 아닙니다. 이름과 인증서 닉네임을 통계 API에 보내지 않습니다. 앱 내 기록과 인증서 발급 내역은 기존과 같이 현재 브라우저의 로컬 저장소에 둡니다. 서버에는 방문일, 가명화한 식별자, 활동 종류, 횟수, 점수, 탈출 시간이 누적됩니다.

## 5. 실제 배포 후 꼭 확인할 항목

- [ ] 로그아웃 상태 또는 시크릿 창에서 공개 홈페이지 열기
- [ ] iPhone, iPad, Android 및 PC에서 레이아웃 확인
- [ ] 기존 OX 퀴즈, 카드 짝맞추기, 상황 퀴즈, 방탈출의 동작과 결과 확인
- [ ] 학습 영상, 외부 이벤트 게임 링크, 인증서 PNG 저장 및 공유 확인
- [ ] 일반 브라우저에서 게임 1개를 시작·완료 후 `/report`의 '오늘' 조회로 기록 반영 확인
- [ ] 운영자가 아닌 사람의 보고서 및 집계 API 접근 차단 확인
- [ ] 운영자 실적 CSV 저장, 인쇄
- [ ] 홍보 QR과 공유 URL을 새 주소로 변경하기 전, 시크릿 창에서 접근 가능 여부 점검
- [ ] 동시 접속 시험과 Vercel/Supabase 사용량 대시보드 확인

기존 사이트의 DB에 쌓인 데이터는 이 ZIP에 없습니다. 이전 사이트 관리자 보고서를 CSV로 내보내 별도 보관하세요. 집계 CSV만으로는 과거의 전체 순 방문자 수를 정확히 재구성하지 못할 수 있습니다. 과거 원본 DB 행을 확보할 수 있을 때만 별도 매핑/검증 후 이전하세요. 새 주소에서는 기기별 로컬 저장소 기록도 초기 상태에서 시작합니다.

공개 통계 API는 로그인 없이 요청하는 구조입니다. 입력 검증과 동일 오리진 검사를 적용했지만, 악의적인 자동 요청을 완전히 막거나 정확한 사람 수를 보장하지는 않습니다. 행사 전 사용량 알림 및 필요 시 Vercel Firewall의 속도 제한을 검토하세요. 참가 통계 안내 페이지를 추가했으나, 기관의 실제 보유기간, 개인정보 처리 안내 및 문의처는 공개 전 별도로 검토해 주세요.

## 6. 파일 구성

| 경로 | 내용 |
|---|---|
| `public/index.html` | 기존 사용자 화면과 게임 |
| `public/*.png`, manifest | 기존 아이콘 및 공유 이미지 |
| `public/privacy.html` | 참여 통계 안내 |
| `api/metrics.mjs` | 통계 수집 Vercel Function |
| `api/report.mjs` | Supabase 운영자 인증 및 보고서 API |
| `lib/report.html` | 수정 가능한 관리자 화면 |
| `lib/report-html.mjs` | 빌드 시 위 HTML과 동기화되는 서버용 모듈 |
| `lib/shared.mjs` | 공통 요청 검증 및 Supabase REST 연결 |
| `supabase/schema.sql` | 테이블/함수/접근권한 생성 SQL |
| `supabase/verify.sql` | 설치 후 선택 실행하는 데이터 검증 SQL |
| `vercel.json`, package.json | 자동 배포와 빌드 설정 |
| `tests/api.test.mjs` | 모의 Supabase 기반 보안·API 검증 테스트 |
| `.env.example` | 실제 값 없이 환경변수 이름만 정리 |

Node.js 24가 있는 PC에서는 다음 명령으로 별도 실행 환경 없이 코드 테스트와 정적 빌드를 할 수 있습니다.

```sh
npm ci
npm test
npm run build
```

## 검증 범위 및 공식 참고 문서

- Node.js 24에서 API 테스트 8개 통과: 이벤트 요청/집계 RPC, 무효 데이터 및 외부 출처 차단, DB 장애 처리, 보고서 보호, 관리자 인증/권한 확인, 보고서 데이터, 로그아웃, 설정 누락 시 접근 차단.
- 기존 HTML과 관리자 HTML의 JavaScript 구문 확인, 정적 빌드 및 공유 URL 변환을 검증했습니다.
- 이 검증은 **모의 Supabase API**로 수행했습니다. 실제 Supabase 데이터베이스의 SQL 실행, Vercel 실배포, 실브라우저 게임 동작·인증서 저장, 동시 접속 시험은 아직 수행하지 않았습니다. 로컬 Chromium 실행기가 설치되어 있지 않아 브라우저 자동 테스트는 진행하지 못했습니다.
- [Vercel Git 배포](https://vercel.com/docs/git) · [Vercel 빌드 설정](https://vercel.com/docs/builds/configure-a-build) · [Vercel 환경변수](https://vercel.com/docs/environment-variables) · [Supabase API Keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Supabase REST API](https://supabase.com/docs/guides/api/creating-routes)
