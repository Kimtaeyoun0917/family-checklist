/**
 * 우리집 체크리스트 — Google Apps Script 백엔드
 * ------------------------------------------------------------
 * 시트: [가족 체크리스트] / 탭: Checklist
 * 사용법:
 *   1) 스프레드시트를 열고 [확장 프로그램] → [Apps Script]
 *   2) 기본 코드(Code.gs)를 지우고 이 파일 내용을 통째로 붙여넣기 → 저장(Ctrl+S)
 *   3) [배포] → [새 배포] → 유형: 웹 앱
 *      - 설명: 가족 체크리스트 API
 *      - 다음 사용자 권한으로 실행: 나
 *      - 액세스 권한: 모든 사용자
 *      → [배포] → 권한 승인 → 웹 앱 URL(https://script.google.com/macros/s/..../exec) 복사
 *   4) 그 URL을 PWA 화면의 [설정]에 붙여넣기
 *
 * API (모두 JSON 응답)
 *   GET/POST ?action=list                     전체 목록
 *   GET/POST ?action=ping                     연결 확인
 *   POST    {action:'add', title, assignee, category, dueDate, note, createdBy}
 *   POST    {action:'toggle', id, by}
 *   POST    {action:'update', id, title?, assignee?, category?, dueDate?, note?, completed?, completedBy?}
 *   POST    {action:'delete', id}
 *   POST    {action:'seed'}                   시트가 비었을 때만 예시 3개 채우기
 *
 * CORS 메모:
 *   Apps Script 웹 앱은 브라우저의 CORS 사전요청(preflight)에 답하지 못합니다.
 *   그래서 프론트엔드는 POST 본문을 JSON으로 보내되
 *   Content-Type을 'text/plain;charset=utf-8'로 보냅니다(단순 요청 → preflight 없음).
 *   여기서는 e.postData.contents 를 JSON.parse 해서 처리합니다.
 */

var SHEET_NAME = 'Checklist';
var HEADERS = ['id', 'title', 'assignee', 'category', 'dueDate', 'completed',
               'completedBy', 'completedAt', 'createdBy', 'createdAt', 'note'];
var APP_VERSION = '1.0.0';

/** GET 요청 (브라우저에서 ?action=list 로 열어볼 때도 사용) */
function doGet(e) {
  return handle_(e);
}

/** POST 요청 (앱의 실제 쓰기/읽기 경로) */
function doPost(e) {
  return handle_(e);
}

/** 모든 요청의 공통 진입점 */
function handle_(e) {
  var action = 'list';
  try {
    var req = readRequest_(e);
    action = String(req.action || 'list').toLowerCase();
    var result;

    switch (action) {
      case 'list':
        result = { items: listItems_() };
        break;
      case 'ping':
        result = ping_();
        break;
      case 'add':
        result = { item: addItem_(req) };
        break;
      case 'toggle':
        result = { item: toggleItem_(req) };
        break;
      case 'update':
        result = { item: updateItem_(req) };
        break;
      case 'delete':
        result = deleteItem_(req);
        break;
      case 'seed':
        result = seed_(req);
        break;
      default:
        throw new Error('알 수 없는 action 입니다: ' + action);
    }

    return json_(Object.assign({ ok: true, action: action, version: APP_VERSION }, result));
  } catch (err) {
    return json_({
      ok: false,
      action: action,
      error: String((err && err.message) || err || '알 수 없는 오류')
    });
  }
}

/* ------------------------------------------------------------------ */
/* 요청 파싱                                                            */
/* ------------------------------------------------------------------ */

function readRequest_(e) {
  var req = {};
  if (e && e.parameter) {
    for (var k in e.parameter) {
      if (Object.prototype.hasOwnProperty.call(e.parameter, k)) req[k] = e.parameter[k];
    }
  }
  if (e && e.postData && e.postData.contents) {
    var body = parseJson_(e.postData.contents);
    if (body) {
      for (var j in body) {
        if (Object.prototype.hasOwnProperty.call(body, j)) req[j] = body[j];
      }
    }
  }
  return req;
}

function parseJson_(text) {
  try {
    var v = JSON.parse(text);
    return (v && typeof v === 'object') ? v : null;
  } catch (err) {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 시트 접근                                                            */
/* ------------------------------------------------------------------ */

function getSheet_() {
  var ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (err) {
    ss = null;
  }
  if (!ss) {
    var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
  }
  if (!ss) {
    throw new Error('시트에 연결할 수 없습니다. 스프레드시트에서 [확장 프로그램 → Apps Script]로 연 스크립트인지 확인해 주세요.');
  }

  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    setupHeader_(sh);
  } else if (sh.getLastRow() === 0) {
    setupHeader_(sh);
  }
  return sh;
}

function setupHeader_(sh) {
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  sh.getRange(1, 1, 1, HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#FFE3EC')
    .setHorizontalAlignment('center');
  sh.setFrozenRows(1);
}

function lock_() {
  var lock = LockService.getScriptLock();
  // 동시에 두 사람이 체크해도 행이 꼬이지 않도록 최대 20초 대기
  if (!lock.tryLock(20000)) {
    throw new Error('지금 여러 사람이 동시에 저장 중입니다. 잠시 후 다시 시도해 주세요.');
  }
  return lock;
}

/* ------------------------------------------------------------------ */
/* 조회                                                                 */
/* ------------------------------------------------------------------ */

function listItems_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];

  var values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var items = [];
  for (var i = 0; i < values.length; i++) {
    var item = rowToItem_(values[i]);
    if (item.id) items.push(item);
  }
  return items;
}

function rowToItem_(row) {
  var item = {};
  for (var i = 0; i < HEADERS.length; i++) {
    var key = HEADERS[i];
    var v = row[i];

    if (v instanceof Date) {
      v = (key === 'dueDate') ? fmtDate_(v) : fmtDateTime_(v);
    } else if (v === null || v === undefined) {
      v = '';
    } else if (typeof v !== 'string') {
      v = String(v);
    }
    item[key] = v;
  }
  item.completed = toBool_(item.completed);
  item.title = String(item.title || '').trim();
  item.dueDate = normalizeDue_(item.dueDate);
  return item;
}

function ping_() {
  var sh = getSheet_();
  return {
    sheet: sh.getName(),
    title: sh.getParent().getName(),
    rows: Math.max(sh.getLastRow() - 1, 0),
    time: nowStr_()
  };
}

/* ------------------------------------------------------------------ */
/* 추가                                                                 */
/* ------------------------------------------------------------------ */

function addItem_(req) {
  var title = String(req.title || '').trim();
  if (!title) throw new Error('할 일 제목이 비어 있습니다.');

  var lock = lock_();
  try {
    var sh = getSheet_();
    var item = {
      id: newId_(),
      title: title,
      assignee: String(req.assignee || '').trim(),
      category: String(req.category || '').trim(),
      dueDate: normalizeDue_(req.dueDate),
      completed: false,
      completedBy: '',
      completedAt: '',
      createdBy: String(req.createdBy || '').trim(),
      createdAt: nowStr_(),
      note: String(req.note || '').trim()
    };

    var row = [];
    for (var i = 0; i < HEADERS.length; i++) row.push(item[HEADERS[i]]);
    sh.appendRow(row);

    return item;
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* 완료 토글                                                            */
/* ------------------------------------------------------------------ */

function toggleItem_(req) {
  var id = String(req.id || '').trim();
  if (!id) throw new Error('id 가 없습니다.');

  var lock = lock_();
  try {
    var sh = getSheet_();
    var rowIndex = findRow_(sh, id);
    if (!rowIndex) throw new Error('해당 항목을 찾을 수 없습니다: ' + id);

    var range = sh.getRange(rowIndex, 1, 1, HEADERS.length);
    var row = range.getValues()[0];
    var item = rowToItem_(row);

    var by = String(req.by || item.completedBy || item.createdBy || '').trim();
    item.completed = !item.completed;
    if (item.completed) {
      item.completedBy = by || '가족';
      item.completedAt = nowStr_();
    } else {
      item.completedBy = '';
      item.completedAt = '';
    }

    // 6~8열(completed, completedBy, completedAt)만 갱신
    sh.getRange(rowIndex, 6, 1, 3).setValues([[item.completed, item.completedBy, item.completedAt]]);
    return item;
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* 수정                                                                 */
/* ------------------------------------------------------------------ */

function updateItem_(req) {
  var id = String(req.id || '').trim();
  if (!id) throw new Error('id 가 없습니다.');

  var lock = lock_();
  try {
    var sh = getSheet_();
    var rowIndex = findRow_(sh, id);
    if (!rowIndex) throw new Error('해당 항목을 찾을 수 없습니다: ' + id);

    var range = sh.getRange(rowIndex, 1, 1, HEADERS.length);
    var item = rowToItem_(range.getValues()[0]);

    if (req.title !== undefined) {
      var t = String(req.title || '').trim();
      if (!t) throw new Error('할 일 제목이 비어 있습니다.');
      item.title = t;
    }
    if (req.assignee !== undefined) item.assignee = String(req.assignee || '').trim();
    if (req.category !== undefined) item.category = String(req.category || '').trim();
    if (req.dueDate !== undefined) item.dueDate = normalizeDue_(req.dueDate);
    if (req.note !== undefined) item.note = String(req.note || '').trim();

    if (req.completed !== undefined) {
      var done = toBool_(req.completed);
      if (done !== item.completed) {
        item.completed = done;
        item.completedBy = done ? String(req.completedBy || '가족') : '';
        item.completedAt = done ? nowStr_() : '';
      }
    }

    var row = [];
    for (var i = 0; i < HEADERS.length; i++) row.push(item[HEADERS[i]]);
    range.setValues([row]);

    return item;
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* 삭제                                                                 */
/* ------------------------------------------------------------------ */

function deleteItem_(req) {
  var id = String(req.id || '').trim();
  if (!id) throw new Error('id 가 없습니다.');

  var lock = lock_();
  try {
    var sh = getSheet_();
    var rowIndex = findRow_(sh, id);
    if (!rowIndex) throw new Error('해당 항목을 찾을 수 없습니다: ' + id);

    var deleted = rowToItem_(sh.getRange(rowIndex, 1, 1, HEADERS.length).getValues()[0]);
    sh.deleteRow(rowIndex);
    return { deleted: deleted };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* 예시 데이터 (시트가 비어 있을 때만)                                   */
/* ------------------------------------------------------------------ */

function seed_(req) {
  var lock = lock_();
  try {
    var sh = getSheet_();
    if (sh.getLastRow() >= 2) {
      return { added: 0, message: '이미 항목이 있어 예시를 넣지 않았습니다.' };
    }
    var by = String((req && req.createdBy) || '엄마').trim();
    var samples = [
      { id: 'seed-umbrella', title: '우산 챙겨오기', assignee: '연아·연우', category: '준비물',
        dueDate: todayStr_(), completed: false, completedBy: '', completedAt: '',
        createdBy: by, createdAt: nowStr_(), note: '오늘 비 소식' },
      { id: 'seed-payment', title: '학원 결제하기', assignee: '엄마·아빠', category: '결제·할일',
        dueDate: '', completed: false, completedBy: '', completedAt: '',
        createdBy: by, createdAt: nowStr_(), note: '' },
      { id: 'seed-daycare', title: '연우 돌봄교실 신청서 제출', assignee: '연우', category: '학교·학원',
        dueDate: addDaysStr_(5), completed: false, completedBy: '', completedAt: '',
        createdBy: by, createdAt: nowStr_(), note: '가방에 넣어두기' }
    ];
    var rows = [];
    for (var s = 0; s < samples.length; s++) {
      var row = [];
      for (var i = 0; i < HEADERS.length; i++) row.push(samples[s][HEADERS[i]]);
      rows.push(row);
    }
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
    return { added: rows.length };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* 도우미                                                               */
/* ------------------------------------------------------------------ */

function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return i + 2;
  }
  return 0;
}

function newId_() {
  return 'c' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
}

function toBool_(v) {
  if (v === true) return true;
  if (v === false) return false;
  var s = String(v == null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === 'o' || s === '완료';
}

/** '2026-12-15', '2026/12/15', '2026. 12. 15.' → '2026-12-15' (빈 값은 '') */
function normalizeDue_(v) {
  if (v instanceof Date) return fmtDate_(v);
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var m = s.match(/^(\d{4})[-./\s년]*(\d{1,2})[-./\s월]*(\d{1,2})/);
  if (!m) return s; // 해석할 수 없으면 그대로 둔다
  return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
}

function nowStr_() {
  return Utilities.formatDate(new Date(), timezone_(), 'yyyy-MM-dd HH:mm');
}

function todayStr_() {
  return Utilities.formatDate(new Date(), timezone_(), 'yyyy-MM-dd');
}

function addDaysStr_(days) {
  var d = new Date();
  d.setDate(d.getDate() + days);
  return Utilities.formatDate(d, timezone_(), 'yyyy-MM-dd');
}

function fmtDate_(d) {
  return Utilities.formatDate(d, timezone_(), 'yyyy-MM-dd');
}

function fmtDateTime_(d) {
  return Utilities.formatDate(d, timezone_(), 'yyyy-MM-dd HH:mm');
}

function timezone_() {
  try {
    return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() ||
           Session.getScriptTimeZone() || 'Asia/Seoul';
  } catch (err) {
    return Session.getScriptTimeZone() || 'Asia/Seoul';
  }
}

function pad2_(n) {
  n = String(n);
  return n.length < 2 ? '0' + n : n;
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* 편집기에서 바로 실행해 설치 상태를 확인하는 용도                       */
/* ------------------------------------------------------------------ */

function setup() {
  var sh = getSheet_();
  setupHeader_(sh);
  Logger.log('준비 완료: ' + sh.getParent().getName() + ' / ' + sh.getName());
  Logger.log('현재 항목 수: ' + Math.max(sh.getLastRow() - 1, 0));
}
