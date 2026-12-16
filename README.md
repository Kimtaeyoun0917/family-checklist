# 🧺 우리집 체크리스트 (PWA)

김태연 님 가족(아빠·엄마·연아·연우)이 함께 쓰는 체크리스트입니다.
**구글 시트가 데이터베이스**, **Apps Script가 서버**, **이 폴더가 앱 화면**입니다.
휴대폰 홈 화면에 설치하면 앱처럼 열리고, 서로의 체크는 **앱을 열 때**와 **새로고침 버튼**을 누를 때 맞춰집니다. (15초 자동 폴링은 배터리 때문에 없냈습니다 · v1.2.3)

---

## 0. 지금 상태 (2026-12-10)

| 항목 | 상태 |
| --- | --- |
| 구글 시트 + 예시 3개 | ✅ 완료 |
| 앱 코드 (PWA) | ✅ 완료 (로컬 폴더) |
| Apps Script 웹 앱 배포 | ⬜ 직접 (아래 2번, 5분) |
| 앱 호스팅 (깃허브 페이지스) | ⬜ 저장소를 만든 뒤 |

---

## 1. 이미 만들어 둔 구글 시트

| 항목 | 값 |
| --- | --- |
| 시트 이름 | 가족 체크리스트 |
| 주소 | https://docs.google.com/spreadsheets/d/1oq1wUVrb616dIJIhjsQgSLFK-z7c8kX_AvpFCual_UA/edit |
| Spreadsheet ID | `1oq1wUVrb616dIJIhjsQgSLFK-z7c8kX_AvpFCual_UA` |
| 탭 이름 | `Checklist` |
| 예시 항목 | 우산 챙겨오기 / 학원 결제하기 / 연우 돌봄교실 신청서 제출 |

시트 1행은 아래 11개 열로 고정되어 있습니다. **열 순서를 바꾸거나 열을 지우면 앱이 값을 잘못 읽습니다.**

```
A id | B title | C assignee | D category | E dueDate | F completed
G completedBy | H completedAt | I createdBy | J createdAt | K note
```

- `completed`는 TRUE/FALSE (시트에서 체크박스로 바뀌어도 그대로 동작합니다)
- `dueDate`는 `2026-12-15` 형식, `completedAt`·`createdAt`은 `2026-12-10 07:12` 형식
- 앱에서 직접 고쳐도 되지만, **행을 지우는 것보다는 앱의 🗑 버튼**을 쓰는 편이 안전합니다.

---

## 2. 5분 설치 — Apps Script 웹 앱 배포

> 이 단계만 직접 해주시면 됩니다. (코드는 이미 다 준비되어 있습니다)

1. 위 시트를 연 상태에서 상단 메뉴 **확장 프로그램 → Apps Script** 클릭
2. 편집기에 원래 있던 `function myFunction() { ... }` 를 모두 지우고
   **`apps-script/Code.gs` 파일 내용을 통째로 복사해서 붙여넣기**
3. 왼쪽 위 저장(💾) 또는 `Ctrl+S` (파일 이름은 `Code.gs` 그대로 두면 됩니다)
4. 오른쪽 위 **배포 → 새 배포**
   - 유형 선택(⚙️) → **웹 앱**
   - 설명: `가족 체크리스트 API`
   - **다음 사용자 권한으로 실행: 나**
   - **액세스 권한: 모든 사용자** ← 이게 아니면 휴대폰에서 저장이 안 됩니다
   - **배포** 클릭
5. 처음이면 권한 승인 화면이 뜹니다.
   `권한 검토 → 계정 선택 → 고급 → (안전하지 않음)으로 이동 → 허용`
   (내가 만든 스크립트라서 나오는 기본 경고입니다)
6. 나오는 **웹 앱 URL**을 복사 — `https://script.google.com/macros/s/AKfycb.../exec` 형태
7. 브라우저 새 탭에 그 URL을 붙여 넣어 아래처럼 보이면 성공:

```json
{"ok":true,"action":"list","version":"1.0.0","items":[...]}
```

> 💡 코드를 고친 뒤에는 **배포 → 배포 관리 → 연필(수정) → 버전: 새 버전 → 배포**로 다시 배포해야 반영됩니다.
> 같은 배포를 수정하면 **URL이 그대로 유지**됩니다. (새 배포를 만들면 URL이 바뀝니다)

---

## 3. 앱에 URL 연결

### 방법 A — 화면에서 (권장)
1. 앱(`index.html`)을 연다
2. 위쪽 노란 안내의 **[연동 URL 입력하기]** 또는 오른쪽 위 ⚙️ **[설정]**
3. 6번에서 복사한 URL을 붙여넣고 **[연결 확인]** → "연결 성공" 확인 → **[저장]**

이 값은 그 휴대폰의 브라우저 저장소(localStorage)에만 저장됩니다.
가족 각자의 휴대폰에서 한 번씩만 넣어주면 됩니다.

### 방법 B — 코드에 박아두기 (가족 모두에게 같은 URL을 미리 넣어 배포할 때)
`app.js` 맨 위:

```js
var CONFIG = {
  SCRIPT_URL: 'https://script.google.com/macros/s/..../exec',
  ...
```

URL을 채워두면 설정 안내가 뜨지 않고 바로 동작합니다.
(화면에서 저장한 값이 있으면 그 값이 우선합니다)

---

## 4. 휴대폰에 앱으로 설치

앱을 웹 주소로 한 번 열어둔 다음:

- **안드로이드(Chrome)**: 오른쪽 위 ⋮ → **앱 설치** 또는 **홈 화면에 추가**
- **아이폰(Safari)**: 아래 공유 버튼 → **홈 화면에 추가**

홈 화면 아이콘으로 열면 주소창 없이 전체 화면으로 뜨고, 인터넷이 잠깐 끊겨도
마지막 목록은 그대로 보입니다. (저장은 연결됐을 때만 됩니다)

### 4-1. 안드로이드 APK (WebView 앱)

홈 화면 추가 대신 APK 로 설치하려면:

- 빌드: `bash android/build-apk.sh` → `downloads/family_checklist.apk`
- 패키지: `com.kimtaeyoun.familychecklist` · 앱 이름: `우리집 체크리스트`
- 서명 키: `work/apk-build/family-checklist.keystore` (비밀번호 `family-checklist-2026`)
  — 키를 잃으면 기존 설치 위에 덮어 설치할 수 없고 삭제 후 설치해야 합니다.
- WebView 설정: JavaScript · DOM Storage(담당자·캐시) 사용, 마이크(`RECORD_AUDIO`) 권한과
  `onPermissionRequest` 처리(보이스 등록), 시작 시 `clearCache(true)` + 주소에 타임스탬프
  (`?app=1&v=1.2.3&t=…`)를 붙여 **이전 화면이 남지 않게** 했습니다.
- **v1.2.3 — 브라우저 없는 아이 폰용 단독 앱**: `build-apk.sh` 가 웹앱 파일(`index.html`,
  `style.css`, `app.js`, `sw.js`, `manifest.json`, 아이콘 3개)을 `android/app/src/main/assets/` 에
  자동으로 복사해 APK 에 내장합니다. 사이트 주소 요청은 네트워크를 먼저 시도하고, 오프라인이거나
  실패하면 내장 파일로 **같은 https 주소에** 응답하므로 인터넷 없이도 화면이 열리고 `localStorage`
  (`fc_cache_v1`)에 저장된 마지막 목록을 볼 수 있습니다. 크롬·삼성 인터넷 같은 브라우저 앱이 없어도
  안드로이드 기본 **Android System WebView** 로 동작합니다.
- **외부 링크 차단**: 앱은 `https://kimtaeyoun0917.github.io/family-checklist/` 안에서만 이동합니다.
  유튜브·구글 시트 등 외부 링크는 브라우저로 넘기지 않고 앱 안에서 막으며
  `"외부 링크는 이 앱에서 열 수 없어요"` 토스트만 보여 줍니다. (구글 시트 동기화는 앱 내부 API
  통신이라 그대로 동작합니다)

---

## 4-2. 캐시 방지(버전 올리기)

배포 후 앱에서 옛 화면이 보이면:

1. `index.html` 의 `style.css` · `app.js` · `manifest.json` 주소 뒤 `?v=` 값을 올립니다.
2. `sw.js` 의 `VERSION` 과 `CACHE_NAME`(예: `family-checklist-v9`)도 함께 올립니다.
3. `android/.../MainActivity.java` 의 `APP_VERSION`(`FamilyChecklistApp/1.2.3`, `?v=`)과
   `android/build-apk.sh` · `AndroidManifest.xml` 의 버전도 같이 맞춥니다.

서비스워커는 화면 이동을 네트워크 우선(`no-store`)으로 받고, 새 버전이 생기면
`SKIP_WAITING` 으로 바로 교체합니다.

---

## 5. 쓰는 법

| 기능 | 설명 |
| --- | --- |
| 👤 사용자 선택 | 처음 한 번 고르면 기억합니다. 상단 이름을 누르면 언제든 전환 |
| ✅ 체크 | 동그라미를 누르면 완료. **누가 언제 완료했는지** 카드에 남습니다 |
| ➕ 할 일 | 오른쪽 아래 버튼 → 제목·담당자·분류·마감일·메모 입력 |
| ✏️ 수정 | 카드 오른쪽 연필 → 제목·담당자·분류·마감일·**세부내용(여러 줄 메모)** 변경 |
| 📝 세부내용 | 카드를 누르면 세부내용이 부드럽게 펼쳐지고, 다시 누르면 접힙니다. `📝 세부내용` 배지가 붙은 항목만 펼쳐집니다 (체크·수정·삭제 버튼은 그대로 동작) |
| 🗑 삭제 | 확인 후 삭제, 잠시 동안 **[되돌리기]** 가능 |
| 필터 | 전체/미완료/완료 + 담당자(연아·연우·엄마·아빠·가족 모두) |
| 🔄 새로고침 | 왼쪽 아래 동그란 버튼. 누를 때만 새로 불러옵니다 (앱을 열거나 화면으로 돌아올 때도 한 번 갱신) |
| 📅 마감일 | 오늘/내일/D-3/지남 표시, 지난 일은 빨갛게 |

---

## 6. 파일 목록

```
work/family-checklist/
├── index.html                 앱 화면 (구조)
├── style.css                  앱 디자인 (모바일 세로 최적화)
├── app.js                     앱 동작 (API 통신·필터·폼·동기화)
├── manifest.json              PWA 정보 (이름·아이콘·standalone)
├── sw.js                      오프라인 캐시 (API 요청은 캐시하지 않음)
├── icon-192.png               홈 화면 아이콘
├── icon-512.png               큰 아이콘
├── icon-maskable-512.png      안드로이드 마스커블 아이콘
├── make_icons.py              아이콘 다시 만들 때 쓰는 스크립트(선택)
├── README.md                  이 문서
├── apps-script/
│   ├── Code.gs                구글 시트에 붙여넣을 백엔드 코드
│   └── appsscript.json        (선택) 스크립트 설정 — 시간대·웹앱 접근 권한
├── tests/                     자체 점검 스크립트 (python3, 선택)
│   ├── test_code_gs.py        Code.gs 를 가짜 시트로 돌려 44개 항목 확인
│   └── test_app_js.py         app.js 를 가짜 화면으로 돌려 55개 항목 확인
├── sheet-setup/               시트에 실제로 쓴 값·서식 기록
└── android/                   안드로이드 WebView 앱 (APK)
    ├── build-apk.sh           Gradle 없이 aapt2 + d8 + apksigner 로 APK 만드는 스크립트
    └── app/src/main/          AndroidManifest.xml · MainActivity.java · res/
```

### API 요약 (`Code.gs`)

| 요청 | 하는 일 |
| --- | --- |
| `{"action":"list"}` | 전체 항목 배열 |
| `{"action":"ping"}` | 연결 확인 (시트 이름·항목 수) |
| `{"action":"add","title","assignee","category","dueDate","note","createdBy"}` | 추가 |
| `{"action":"toggle","id","by"}` | 완료↔미완료, `completedBy`·`completedAt` 기록 |
| `{"action":"update","id", ...}` | 항목 수정 |
| `{"action":"delete","id"}` | 행 삭제 |
| `{"action":"seed"}` | 시트가 비었을 때만 예시 3개 채우기 |

브라우저 CORS 사전요청을 피하려고 앱은 `Content-Type: text/plain;charset=utf-8`로
JSON 본문을 보내고, 서버는 `JSON.parse(e.postData.contents)`로 읽습니다.

---

## 7. 로컬에서 미리 보기

```bash
cd work/family-checklist
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

`file://`로 직접 열면 서비스 워커가 등록되지 않으니(앱 화면은 뜸) 위처럼 간단한 서버로 확인하세요.

---

## 8. 막힐 때

| 증상 | 원인 / 해결 |
| --- | --- |
| "연결 실패" | 액세스 권한이 **모든 사용자**인지 확인. 코드 수정 후 **새 버전으로 재배포**했는지 확인 |
| 저장이 안 되고 "HTTP 401/403" | 배포를 "나만"으로 한 경우. 배포 관리에서 수정 후 다시 배포 |
| 목록이 안 바뀜 | 🔄 버튼. 시트를 직접 고쳤다면 몇 초 뒤 자동 반영 |
| 완료가 자꾸 풀림 | 열 순서가 바뀌었는지 확인 (A~K 11개) |
| 앱이 예전 화면 | 새로고침 두 번, 또는 브라우저 캐시 삭제. `sw.js`의 `CACHE_NAME`을 올리면 확실 |

---

## 8-1. 자체 점검 다시 돌리기 (선택)

```bash
python3 work/family-checklist/tests/test_code_gs.py   # 백엔드 44개
python3 work/family-checklist/tests/test_app_js.py    # 화면 55개
```

node 없이 파이썬에 내장된 JS 엔진(quickjs)으로 돌아갑니다.

---

## 9. 알아둘 점 (보안)

- 웹 앱 URL을 아는 사람은 **누구나 이 목록을 읽고 고칠 수 있습니다.**
  가족에게만 공유하고, 공개된 곳(블로그·오픈채팅)에는 올리지 마세요.
- 시트 자체는 지금처럼 태연 님 계정에만 공유되어 있으면 됩니다.
- Apps Script 쪽에서 `action=seed`는 **시트가 비어 있을 때만** 동작하도록 막아두었습니다.

---

## 10. 다음 단계 (GitHub Pages)

지금은 로컬 폴더에만 있습니다. GitHub에 올리면 `https://kimtaeyoun0917.github.io/저장소이름/`
주소로 가족 모두가 같은 앱을 쓸 수 있습니다.

1. 깃허브에 새 저장소 만들기 (예: `family-checklist`, Public)
2. 이 폴더의 파일을 올리기 (`.gitignore` 없이 그대로, `apps-script/` 포함해도 무방)
3. Settings → Pages → Branch: `main` / `/ (root)` → Save
4. 몇 분 뒤 나오는 주소를 가족에게 공유 → 각자 홈 화면에 추가
5. (선택) `app.js`의 `CONFIG.SCRIPT_URL`에 웹 앱 URL을 넣어두면 설정 단계 없이 바로 사용

> 공개 저장소에 올라가는 것은 **앱 코드뿐**입니다. 시트 ID는 들어 있지만, 그 시트는
> 태연 님 계정만 열 수 있고, 실제 접근은 Apps Script URL 권한을 따릅니다.
