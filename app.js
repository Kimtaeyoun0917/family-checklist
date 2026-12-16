/* ─────────────────────────────────────────────────────────────
   우리집 체크리스트 — app.js
   김태연 님 가족 공유 체크리스트 (Google Sheets + Apps Script PWA)
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  /* ── 설정 ──────────────────────────────────────────────── */
  var CONFIG = {
    // 배포가 끝나면 여기에 웹 앱 URL을 넣어두면 설정 화면 없이 바로 동작합니다.
    // (화면의 [설정]에서 넣은 값이 있으면 그 값이 우선합니다.)
    SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwm5gwJq7pQPB-aeoYQ1rxG4lnrNXrNYHI4wPFVZPaodDn9pfSXl9Kf4p_qXXF7l2EDzw/exec',
    SHEET_URL: 'https://docs.google.com/spreadsheets/d/1oq1wUVrb616dIJIhjsQgSLFK-z7c8kX_AvpFCual_UA/edit',
    RESUME_DEBOUNCE_MS: 300,   // 앱 복귀 신호(visibilitychange·focus·online)가 겹칠 때 한 번만 요청
    KEY_URL: 'fc_script_url_v1',
    KEY_PROFILE: 'fc_profile_v1',
    KEY_CACHE: 'fc_cache_v1',
    KEY_FILTER: 'fc_filter_v1'
  };

  var MEMBERS = [
    { id: '아빠', emoji: '👨', accent: '#6C8CF5', soft: '#EAEFFF', hello: '아빠' },
    { id: '엄마', emoji: '👩', accent: '#EF7BA1', soft: '#FFE9F1', hello: '엄마' },
    { id: '연아', emoji: '👧', accent: '#E9A02C', soft: '#FFF3DC', hello: '연아' },
    { id: '연우', emoji: '👦', accent: '#3FB79A', soft: '#E4F8F2', hello: '연우' }
  ];

  var ASSIGNEES = ['아빠', '엄마', '연아', '연우', '엄마·아빠', '연아·연우', '가족 모두'];

  var CATEGORIES = [
    { name: '준비물', emoji: '🎒', accent: '#6C8CF5', soft: '#EAEFFF' },
    { name: '학교·학원', emoji: '🏫', accent: '#E9A02C', soft: '#FFF3DC' },
    { name: '결제·할일', emoji: '💳', accent: '#EF7BA1', soft: '#FFE9F1' },
    { name: '집안일', emoji: '🧹', accent: '#3FB79A', soft: '#E4F8F2' }
  ];

  var STATUS_LABEL = { all: '전체', todo: '미완료', done: '완료' };

  /* ── 상태 ──────────────────────────────────────────────── */
  var state = {
    url: '',
    profile: null,
    items: [],
    status: 'all',
    assignee: 'all',
    loading: true,
    syncing: false,
    online: true,
    lastSync: 0,
    openIds: {}   // 세부내용을 펼쳐 둔 항목 id
  };

  var form = { id: null, assignee: '', category: '준비물' };

  /* ── DOM 도우미 ────────────────────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ── 저장소 ────────────────────────────────────────────── */
  function storeGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storeSet(key, value) {
    try {
      if (value === null || value === undefined || value === '') window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch (e) { /* 사생활 보호 모드 등 */ }
  }
  function storeJson(key, obj) {
    try { storeSet(key, JSON.stringify(obj)); } catch (e) { /* 무시 */ }
  }
  function storeJsonGet(key) {
    try {
      var raw = storeGet(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  /* ── 날짜·시간 ─────────────────────────────────────────── */
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function nowLocalStr() {
    var d = new Date();
    return ymd(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  function parseStamp(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  }
  function daysUntil(dateStr) {
    var d = parseYmd(dateStr);
    if (!d) return null;
    var t = parseYmd(todayStr());
    return Math.round((d.getTime() - t.getTime()) / 86400000);
  }
  function dueInfo(dateStr) {
    var diff = daysUntil(dateStr);
    if (diff === null) return null;
    var label, cls = '';
    if (diff < 0) { label = Math.abs(diff) + '일 지남'; cls = 'overdue'; }
    else if (diff === 0) { label = '오늘'; cls = 'soon'; }
    else if (diff === 1) { label = '내일'; cls = 'soon'; }
    else { label = 'D-' + diff; cls = diff <= 3 ? 'soon' : ''; }
    return { label: label, cls: cls, diff: diff };
  }
  function shortTime(stamp) {
    var d = parseStamp(stamp);
    if (!d) return String(stamp || '');
    var sameDay = ymd(d) === todayStr();
    if (sameDay) {
      var h = d.getHours();
      var ampm = h < 12 ? '오전' : '오후';
      var hh = h % 12 === 0 ? 12 : h % 12;
      return ampm + ' ' + hh + ':' + pad2(d.getMinutes());
    }
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function timeAgo(ts) {
    if (!ts) return '';
    var sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 20) return '방금';
    if (sec < 60) return sec + '초 전';
    var min = Math.floor(sec / 60);
    if (min < 60) return min + '분 전';
    var hour = Math.floor(min / 60);
    return hour + '시간 전';
  }

  /* ── 구성원 도우미 ─────────────────────────────────────── */
  function member(id) {
    for (var i = 0; i < MEMBERS.length; i++) if (MEMBERS[i].id === id) return MEMBERS[i];
    return null;
  }
  function memberEmoji(name) {
    var s = String(name || '');
    if (s.indexOf('연아') >= 0 && s === '연아') return '👧';
    if (s.indexOf('연우') >= 0 && s === '연우') return '👦';
    if (s === '엄마') return '👩';
    if (s === '아빠') return '👨';
    if (s === '엄마·아빠') return '👩‍❤️‍👨';
    if (s === '연아·연우') return '🧒';
    if (s === '가족 모두') return '🏠';
    return '👥';
  }
  function assigneeAccent(name) {
    var s = String(name || '');
    var m = member(s);
    if (m) return m.accent;
    if (s === '엄마·아빠') return '#A98BD9';
    if (s === '연아·연우') return '#F2A93B';
    if (s === '가족 모두') return '#4FC3A6';
    return '#D9CFE0';
  }
  function categoryInfo(name) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].name === name) return CATEGORIES[i];
    }
    var s = String(name || '');
    for (var j = 0; j < CATEGORIES.length; j++) {
      if (s && (CATEGORIES[j].name.indexOf(s) === 0 || s.indexOf(CATEGORIES[j].name.split('·')[0]) === 0)) {
        return CATEGORIES[j];
      }
    }
    return { name: s || '기타', emoji: '📌', accent: '#8E879B', soft: '#F3F0F6' };
  }
  function profileName() { return state.profile || ''; }

  /* ── API ───────────────────────────────────────────────── */
  function hasUrl() { return !!state.url; }

  function callApi(action, payload) {
    if (!state.url) return Promise.reject(new Error('NO_URL'));
    var body = { action: action };
    if (payload) for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];

    return fetch(state.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      cache: 'no-store'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) {
      var data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        throw new Error('서버 응답을 이해하지 못했어요. 웹 앱 배포 상태를 확인해 주세요.');
      }
      if (!data || data.ok !== true) throw new Error((data && data.error) || '저장에 실패했어요.');
      return data;
    });
  }

  function errorMessage(err) {
    var msg = (err && err.message) || String(err || '');
    if (msg === 'NO_URL') return '먼저 구글 시트 연동 URL을 넣어주세요.';
    if (msg === 'Failed to fetch' || msg.indexOf('NetworkError') >= 0 || msg.indexOf('Load failed') >= 0) {
      return '인터넷 연결을 확인해 주세요. 오프라인이면 나중에 다시 시도해요.';
    }
    if (/HTTP 40[13]/.test(msg)) return '웹 앱 접근이 막혀 있어요. 배포 권한을 "모든 사용자"로 다시 확인해 주세요.';
    return msg || '알 수 없는 오류가 생겼어요.';
  }

  /* ── 동기화 ────────────────────────────────────────────── */
  var syncSeq = 0;

  function normalizeItem(raw) {
    raw = raw || {};
    return {
      id: String(raw.id || ''),
      title: String(raw.title || ''),
      assignee: String(raw.assignee || ''),
      category: String(raw.category || ''),
      dueDate: String(raw.dueDate || ''),
      completed: raw.completed === true || String(raw.completed).toUpperCase() === 'TRUE',
      completedBy: String(raw.completedBy || ''),
      completedAt: String(raw.completedAt || ''),
      createdBy: String(raw.createdBy || ''),
      createdAt: String(raw.createdAt || ''),
      note: String(raw.note || '')
    };
  }

  function cacheItems() {
    storeJson(CONFIG.KEY_CACHE, { items: state.items, ts: Date.now() });
  }

  function loadCache() {
    var cached = storeJsonGet(CONFIG.KEY_CACHE);
    if (cached && Array.isArray(cached.items)) {
      state.items = cached.items.map(normalizeItem);
      state.lastSync = Number(cached.ts) || 0;
    }
  }

  function setSync(kind, text) {
    var dot = $('syncDot');
    var label = $('syncText');
    if (!dot || !label) return;
    dot.className = 'dot' + (kind ? ' ' + kind : '');
    label.textContent = text;
  }

  function refresh(options) {
    options = options || {};
    if (!hasUrl()) {
      state.loading = false;
      render();
      return Promise.resolve();
    }
    if (state.syncing && !options.force) return Promise.resolve();
    state.syncing = true;
    var seq = ++syncSeq;
    if (!options.silent) setSync('busy', '동기화 중…');

    return callApi('list').then(function (data) {
      if (seq !== syncSeq) return;
      state.items = (data.items || []).map(normalizeItem);
      state.online = true;
      state.lastSync = Date.now();
      cacheItems();
      setSync('ok', '방금 동기화');
    }).catch(function (err) {
      if (seq !== syncSeq) return;
      state.online = false;
      setSync('off', state.lastSync ? '연결 안 됨 · 마지막 ' + timeAgo(state.lastSync) : '연결 안 됨');
      // 첫 로딩 실패는 보여줄 캐시가 있을 때만 조용히 넘어간다
      if (!options.quiet && (!options.firstLoad || !state.items.length)) toast(errorMessage(err));
    }).then(function () {
      state.syncing = false;
      state.loading = false;
      render();
    });
  }

  /* ── 렌더링 ────────────────────────────────────────────── */
  function render() {
    renderProfile();
    renderSummary();
    renderFilters();
    renderList();
    renderBanner();
    var link = $('linkSheet');
    if (link) link.href = CONFIG.SHEET_URL;
    var sp = $('settingsProfile');
    if (sp) {
      sp.textContent = state.profile
        ? (member(state.profile) ? member(state.profile).emoji + ' ' + state.profile : state.profile)
        : '아직 선택 안 함';
    }
  }

  function renderProfile() {
    var emoji = $('profileEmoji');
    var name = $('profileName');
    if (!emoji || !name) return;
    var m = member(state.profile);
    emoji.textContent = m ? m.emoji : '👤';
    name.textContent = m ? m.id : '누구세요?';
    var chip = $('btnProfile');
    if (chip && m) chip.style.boxShadow = '0 6px 18px ' + hexToRgba(m.accent, 0.22);
  }

  function renderBanner() {
    var banner = $('setupBanner');
    if (!banner) return;
    banner.hidden = hasUrl();
  }

  function mine(item) {
    if (!state.profile) return false;
    var a = String(item.assignee || '');
    return a.indexOf(state.profile) >= 0 || a === '가족 모두';
  }

  function renderSummary() {
    var todo = 0, done = 0, myTodo = 0;
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (it.completed) {
        if ((it.completedAt || '').indexOf(todayStr()) === 0) done++;
      } else {
        todo++;
        if (mine(it)) myTodo++;
      }
    }
    $('summaryTodo').textContent = todo;
    $('summaryDone').textContent = done;
    $('summaryMine').textContent = myTodo;
  }

  function matchAssignee(item, key) {
    var a = String(item.assignee || '');
    if (key === 'all') return true;
    if (key === '부모') return a.indexOf('엄마') >= 0 || a.indexOf('아빠') >= 0;
    if (key === '가족') return a === '가족 모두' || a === '전체';
    return a.indexOf(key) >= 0;
  }

  function filteredItems() {
    var out = [];
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (!matchAssignee(it, state.assignee)) continue;
      if (state.status === 'todo' && it.completed) continue;
      if (state.status === 'done' && !it.completed) continue;
      out.push(it);
    }
    return out;
  }

  function sortItems(items) {
    return items.slice().sort(function (a, b) {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (!a.completed) {
        var da = a.dueDate ? parseYmd(a.dueDate) : null;
        var db = b.dueDate ? parseYmd(b.dueDate) : null;
        var ta = da ? da.getTime() : Infinity;
        var tb = db ? db.getTime() : Infinity;
        if (ta !== tb) return ta < tb ? -1 : 1;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      }
      return String(b.completedAt).localeCompare(String(a.completedAt));
    });
  }

  function renderFilters() {
    var counts = { all: 0, todo: 0, done: 0 };
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (!matchAssignee(it, state.assignee)) continue;
      counts.all++;
      if (it.completed) counts.done++; else counts.todo++;
    }

    var segs = document.querySelectorAll('#statusFilter button');
    for (var s = 0; s < segs.length; s++) {
      var key = segs[s].getAttribute('data-status');
      segs[s].classList.toggle('active', key === state.status);
      var countEl = segs[s].querySelector('.seg-count');
      if (countEl) countEl.textContent = counts[key] || 0;
    }

    var chips = document.querySelectorAll('#assigneeFilter .chip');
    for (var c = 0; c < chips.length; c++) {
      chips[c].classList.toggle('active', chips[c].getAttribute('data-assignee') === state.assignee);
    }
  }

  function itemHtml(item) {
    var done = item.completed;
    var accent = assigneeAccent(item.assignee);
    var cat = categoryInfo(item.category);
    var due = item.dueDate ? dueInfo(item.dueDate) : null;
    var note = String(item.note || '').replace(/\r\n?/g, '\n').trim();
    var hasNote = note.length > 0;
    var open = hasNote && !!state.openIds[item.id];
    // 첫 줄은 제목처럼, 나머지는 줄바꿈 그대로 본문처럼 보여 준다
    var noteLines = note.split('\n');
    var noteHead = noteLines.length > 1 ? noteLines[0].trim() : '';
    var noteBody = noteLines.length > 1 ? noteLines.slice(1).join('\n').replace(/^\s*\n+/, '') : note;
    var parts = [];

    if (item.assignee) {
      parts.push('<span class="badge assignee">' + esc(memberEmoji(item.assignee)) + ' ' + esc(item.assignee) + '</span>');
    }
    if (item.category) {
      parts.push('<span class="badge" style="background:' + cat.soft + ';color:' + cat.accent + '">' +
        esc(cat.emoji) + ' ' + esc(item.category) + '</span>');
    }
    if (due && !done) {
      parts.push('<span class="badge due ' + due.cls + '">📅 ' + esc(due.label) + '</span>');
    }
    if (done) {
      var who = item.completedBy ? esc(item.completedBy) : '누군가';
      var when = item.completedAt ? shortTime(item.completedAt) : '';
      parts.push('<span class="badge doneby">✅ ' + who + (when ? ' · ' + esc(when) : '') + ' 완료</span>');
    }
    if (hasNote) {
      parts.push('<span class="badge note-badge">📝 세부내용<span class="note-chev" aria-hidden="true">▾</span></span>');
    }

    var bodyAttrs = hasNote
      ? ' data-act="detail" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') +
        '" aria-controls="detail-' + esc(item.id) + '" aria-label="세부내용 ' + (open ? '접기' : '보기') + '"'
      : '';

    return '' +
      '<article class="item' + (done ? ' done' : '') + (open ? ' open' : '') + (hasNote ? ' has-note' : '') +
        '" data-id="' + esc(item.id) + '" style="--accent:' + accent + '">' +
        '<button class="check" type="button" data-act="toggle" aria-pressed="' + (done ? 'true' : 'false') +
          '" aria-label="' + (done ? '완료 취소' : '완료로 표시') + '">✓</button>' +
        '<div class="item-body' + (hasNote ? ' has-note' : '') + '"' + bodyAttrs + '>' +
          '<p class="item-title">' + esc(item.title) + '</p>' +
          '<div class="item-meta">' + parts.join('') + '</div>' +
          (hasNote
            ? '<div class="item-detail" id="detail-' + esc(item.id) + '" aria-hidden="' + (open ? 'false' : 'true') + '">' +
                '<div class="item-detail-inner"><div class="item-note-box">' +
                  (noteHead ? '<p class="item-note-title">' + esc(noteHead) + '</p>' : '') +
                  '<p class="item-note">' + esc(noteBody) + '</p>' +
                '</div></div>' +
              '</div>'
            : '') +
        '</div>' +
        '<div class="item-side">' +
          '<button class="mini-icon" type="button" data-act="edit" aria-label="수정">✏️</button>' +
          '<button class="mini-icon" type="button" data-act="delete" aria-label="삭제">🗑️</button>' +
        '</div>' +
      '</article>';
  }

  /* 세부내용 펼치기/접기 — 목록을 다시 그리지 않고 화면에서 바로 전환 */
  function setDetailOpen(card, open) {
    if (!card) return;
    var detail = card.querySelector('.item-detail');
    if (!detail) return;
    var body = card.querySelector('.item-body');
    card.classList.toggle('open', !!open);
    detail.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (body) {
      body.setAttribute('aria-expanded', open ? 'true' : 'false');
      body.setAttribute('aria-label', open ? '세부내용 접기' : '세부내용 보기');
    }
    var id = card.getAttribute('data-id');
    if (id) {
      if (open) state.openIds[id] = true;
      else delete state.openIds[id];
    }
  }

  function renderList() {
    var list = $('list');
    if (!list) return;

    // 캐시된 목록이 있으면 로딩 화면 대신 바로 보여준다 (오프라인에서도 읽기 가능)
    if (state.loading && !state.items.length) {
      list.innerHTML = '<div class="loading"><span class="loading-dots"><i></i><i></i><i></i></span><p>목록을 불러오는 중…</p></div>';
      return;
    }

    var items = sortItems(filteredItems());
    var todo = items.filter(function (i) { return !i.completed; });
    var done = items.filter(function (i) { return i.completed; });
    var html = '';

    if (!items.length) {
      var msg, sub;
      if (!hasUrl()) {
        msg = '아직 구글 시트와 연결되지 않았어요';
        sub = '위의 [연동 URL 입력하기]를 눌러 웹 앱 URL을 넣어주세요.';
      } else if (state.items.length && state.status === 'todo') {
        msg = '남은 할 일이 없어요 🎉';
        sub = '가족 모두 오늘 할 일을 끝냈어요!';
      } else if (state.items.length && state.status === 'done') {
        msg = '완료한 일이 아직 없어요';
        sub = '체크하면 여기에 차곡차곡 쌓여요.';
      } else if (state.items.length) {
        msg = '이 담당자의 할 일이 없어요';
        sub = '다른 담당자를 눌러보거나 새 할 일을 추가해 보세요.';
      } else {
        msg = '첫 할 일을 추가해 보세요';
        sub = '오른쪽 아래 [＋ 할 일] 버튼을 누르면 돼요.';
      }
      list.innerHTML = '<div class="empty"><span class="empty-emoji">🧺</span>' +
        '<strong>' + esc(msg) + '</strong><p>' + esc(sub) + '</p></div>';
      return;
    }

    if (todo.length) {
      html += '<div class="group-head">남은 할 일 <span class="group-count">' + todo.length + '</span></div>';
      html += todo.map(itemHtml).join('');
    }
    if (done.length) {
      html += '<div class="group-head">완료 ' + (state.status === 'all' ? '✅' : '') +
        ' <span class="group-count">' + done.length + '</span></div>';
      html += done.map(itemHtml).join('');
    }
    list.innerHTML = html;
  }

  /* ── 알림·대화상자 ─────────────────────────────────────── */
  var toastTimer = null;

  function toast(message, actionLabel, onAction) {
    var el = $('toast');
    var text = $('toastText');
    var action = $('toastAction');
    if (!el) return;
    text.textContent = message;
    el.hidden = false;

    if (actionLabel && onAction) {
      action.hidden = false;
      action.textContent = actionLabel;
      action.onclick = function () {
        action.onclick = null;
        el.hidden = true;
        onAction();
      };
    } else {
      action.hidden = true;
      action.onclick = null;
    }

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, actionLabel ? 5200 : 2600);
  }

  var confirmResolver = null;

  function confirmDialog(title, text, okLabel) {
    var modal = $('confirmModal');
    $('confirmTitle').textContent = title || '삭제할까요?';
    $('confirmText').textContent = text || '';
    $('confirmOk').textContent = okLabel || '삭제';
    modal.hidden = false;
    return new Promise(function (resolve) {
      confirmResolver = resolve;
    });
  }

  function closeConfirm(result) {
    $('confirmModal').hidden = true;
    if (confirmResolver) {
      var r = confirmResolver;
      confirmResolver = null;
      r(result);
    }
  }

  function openSheet(id) {
    var el = $(id);
    if (el) el.hidden = false;
  }
  function closeSheet(id) {
    var el = $(id);
    if (el) el.hidden = true;
  }

  /* ── 항목 동작 ─────────────────────────────────────────── */
  function addItem(payload) {
    var temp = normalizeItem({
      id: 'tmp-' + Date.now(),
      title: payload.title,
      assignee: payload.assignee,
      category: payload.category,
      dueDate: payload.dueDate,
      note: payload.note,
      completed: false,
      createdBy: payload.createdBy,
      createdAt: nowLocalStr()
    });

    state.items.unshift(temp);
    render();

    return callApi('add', payload).then(function (data) {
      var idx = indexOfId(temp.id);
      if (idx >= 0 && data.item) state.items[idx] = normalizeItem(data.item);
      cacheItems();
      render();
      return data.item;
    }).catch(function (err) {
      state.items = state.items.filter(function (i) { return i.id !== temp.id; });
      render();
      toast(errorMessage(err));
      throw err;
    });
  }

  function indexOfId(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return i;
    return -1;
  }

  function toggleItem(id) {
    var idx = indexOfId(id);
    if (idx < 0) return Promise.resolve();
    var item = state.items[idx];
    if (String(item.id).indexOf('tmp-') === 0) {
      toast('저장되는 중이에요. 잠깐만요!');
      return Promise.resolve();
    }

    var before = { completed: item.completed, completedBy: item.completedBy, completedAt: item.completedAt };
    item.completed = !item.completed;
    item.completedBy = item.completed ? (state.profile || '가족') : '';
    item.completedAt = item.completed ? nowLocalStr() : '';
    if (item.completed) buzz();
    render();

    return callApi('toggle', { id: id, by: state.profile || '가족' }).then(function (data) {
      var i2 = indexOfId(id);
      if (i2 >= 0 && data.item) state.items[i2] = normalizeItem(data.item);
      cacheItems();
      render();
    }).catch(function (err) {
      var i3 = indexOfId(id);
      if (i3 >= 0) {
        state.items[i3].completed = before.completed;
        state.items[i3].completedBy = before.completedBy;
        state.items[i3].completedAt = before.completedAt;
      }
      render();
      toast(errorMessage(err));
    });
  }

  function deleteItem(id) {
    var idx = indexOfId(id);
    if (idx < 0) return Promise.resolve();
    var backup = state.items[idx];
    if (String(backup.id).indexOf('tmp-') === 0) return Promise.resolve();

    return confirmDialog('삭제할까요?', '"' + backup.title + '" 항목을 목록과 시트에서 지웁니다.', '삭제')
      .then(function (ok) {
        if (!ok) return;
        state.items = state.items.filter(function (i) { return i.id !== id; });
        render();
        return callApi('delete', { id: id }).then(function () {
          cacheItems();
          toast('삭제했어요', '되돌리기', function () { undoDelete(backup); });
        }).catch(function (err) {
          state.items.splice(Math.min(idx, state.items.length), 0, backup);
          render();
          toast(errorMessage(err));
        });
      });
  }

  function undoDelete(item) {
    var payload = {
      title: item.title,
      assignee: item.assignee,
      category: item.category,
      dueDate: item.dueDate,
      note: item.note,
      createdBy: item.createdBy || state.profile
    };
    addItem(payload).then(function (created) {
      if (item.completed && created && created.id) {
        return callApi('toggle', { id: created.id, by: item.completedBy || state.profile || '가족' })
          .then(function (data) {
            var i = indexOfId(created.id);
            if (i >= 0 && data.item) state.items[i] = normalizeItem(data.item);
            cacheItems();
            render();
          });
      }
      return null;
    }).then(function () {
      toast('되돌렸어요');
    }).catch(function () { /* addItem이 이미 알림 */ });
  }

  function updateItem(id, payload) {
    return callApi('update', Object.assign({ id: id }, payload)).then(function (data) {
      var i = indexOfId(id);
      if (i >= 0 && data.item) state.items[i] = normalizeItem(data.item);
      cacheItems();
      render();
      toast('수정했어요');
    }).catch(function (err) {
      toast(errorMessage(err));
      throw err;
    });
  }

  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* 무시 */ }
  }

  /* ── 구성원 선택 ───────────────────────────────────────── */
  function renderMembers(firstRun) {
    var grid = $('memberGrid');
    if (!grid) return;
    grid.innerHTML = MEMBERS.map(function (m) {
      var active = state.profile === m.id;
      return '<button type="button" class="member' + (active ? ' active' : '') + '" data-member="' + esc(m.id) + '"' +
        ' style="--m-accent:' + m.accent + ';--m-soft:' + m.soft + '">' +
        '<span class="member-avatar">' + m.emoji + '</span>' +
        '<span>' + esc(m.id) + '</span>' +
        '<span class="member-check">' + (active ? '✓' : '') + '</span>' +
        '</button>';
    }).join('');
    $('profileClose').hidden = !!firstRun || !state.profile;
    $('profileSub').textContent = firstRun
      ? '본인을 고르면 완료한 사람이 이름으로 기록돼요.'
      : '지금 사용자를 바꿀 수 있어요.';
  }

  function openProfile(firstRun) {
    renderMembers(firstRun);
    var modal = $('profileModal');
    modal.dataset.firstRun = firstRun ? '1' : '';
    openSheet('profileModal');
  }

  function chooseProfile(id) {
    state.profile = id;
    storeSet(CONFIG.KEY_PROFILE, id);
    closeSheet('profileModal');
    render();
    var m = member(id);
    if (m) toast(m.emoji + ' ' + m.id + '으로 시작할게요!');
  }

  /* ── 추가·수정 폼 ──────────────────────────────────────── */
  function buildFormChips() {
    var aBox = $('inputAssignee');
    var cBox = $('inputCategory');
    if (aBox) {
      aBox.innerHTML = ASSIGNEES.map(function (name) {
        return '<button type="button" class="pick" data-assignee="' + esc(name) + '">' +
          esc(memberEmoji(name)) + ' ' + esc(name) + '</button>';
      }).join('');
    }
    if (cBox) {
      cBox.innerHTML = CATEGORIES.map(function (c) {
        return '<button type="button" class="pick" data-category="' + esc(c.name) + '">' +
          esc(c.emoji) + ' ' + esc(c.name) + '</button>';
      }).join('');
    }
  }

  function syncFormChips() {
    var aBox = $('inputAssignee');
    var cBox = $('inputCategory');
    if (aBox) {
      var as_ = aBox.querySelectorAll('.pick');
      for (var i = 0; i < as_.length; i++) {
        as_[i].classList.toggle('active', as_[i].getAttribute('data-assignee') === form.assignee);
      }
    }
    if (cBox) {
      var cs = cBox.querySelectorAll('.pick');
      for (var j = 0; j < cs.length; j++) {
        cs[j].classList.toggle('active', cs[j].getAttribute('data-category') === form.category);
      }
    }
  }

  function openForm(item) {
    form.id = item ? item.id : null;
    form.assignee = item ? item.assignee : (state.profile || '가족 모두');
    form.category = item ? (item.category || '준비물') : '준비물';

    $('formTitle').textContent = item ? '할 일 수정' : '할 일 추가';
    $('formSubmit').textContent = item ? '수정하기' : '추가하기';
    $('inputTitle').value = item ? item.title : '';
    $('inputNote').value = item ? item.note : '';
    $('inputDue').value = item ? item.dueDate : '';
    syncFormChips();
    openSheet('formModal');
    setTimeout(function () {
      try { $('inputTitle').focus(); } catch (e) { /* 무시 */ }
    }, 250);
  }

  function closeForm() {
    closeSheet('formModal');
    $('itemForm').reset();
    form.id = null;
  }

  function submitForm(ev) {
    if (ev) ev.preventDefault();
    var title = $('inputTitle').value.trim();
    if (!title) {
      toast('할 일 제목을 적어주세요');
      $('inputTitle').focus();
      return;
    }

    var payload = {
      title: title,
      assignee: form.assignee || '',
      category: form.category || '',
      dueDate: $('inputDue').value || '',
      note: $('inputNote').value.trim()
    };

    var submitBtn = $('formSubmit');
    submitBtn.disabled = true;

    var done;
    if (form.id) {
      done = updateItem(form.id, payload);
    } else {
      payload.createdBy = state.profile || '';
      done = addItem(payload).then(function () { toast('추가했어요'); });
    }

    (done || Promise.resolve()).then(function () {
      submitBtn.disabled = false;
      closeForm();
    }).catch(function () {
      submitBtn.disabled = false;
    });
  }

  /* ── 설정 ──────────────────────────────────────────────── */
  function openSettings() {
    $('inputScriptUrl').value = state.url || '';
    render();
    openSheet('settingsModal');
  }

  function normalizeUrl(value) {
    var v = String(value || '').trim();
    if (!v) return '';
    if (v.indexOf('http') !== 0 && v.indexOf('script.google.com') >= 0) v = 'https://' + v;
    return v;
  }

  function testUrl() {
    var url = normalizeUrl($('inputScriptUrl').value);
    if (!url) { toast('웹 앱 URL을 붙여넣어 주세요'); return; }
    if (url.indexOf('script.google.com/macros/') < 0) {
      toast('Apps Script 웹 앱 주소가 아니에요. …/exec 로 끝나는 URL을 넣어주세요');
      return;
    }
    var btn = $('btnTestUrl');
    btn.disabled = true;
    btn.textContent = '확인 중…';

    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'ping' }),
      redirect: 'follow',
      cache: 'no-store'
    }).then(function (res) {
      return res.text().then(function (text) { return { res: res, text: text }; });
    }).then(function (out) {
      var data = null;
      try { data = JSON.parse(out.text); } catch (e) { data = null; }
      if (!data || data.ok !== true) {
        throw new Error('연결은 됐지만 응답이 올바르지 않아요. 배포한 코드를 확인해 주세요.');
      }
      toast('연결 성공 · ' + (data.title || '시트') + ' / ' + (data.rows || 0) + '개 항목');
      return true;
    }).catch(function (err) {
      toast('연결 실패: ' + errorMessage(err));
      return false;
    }).then(function (ok) {
      btn.disabled = false;
      btn.textContent = '연결 확인';
      return ok;
    });
  }

  function saveUrl() {
    var url = normalizeUrl($('inputScriptUrl').value);
    if (url && url.indexOf('script.google.com/macros/') < 0) {
      toast('…/exec 로 끝나는 웹 앱 URL을 넣어주세요');
      return;
    }
    state.url = url;
    storeSet(CONFIG.KEY_URL, url);
    closeSheet('settingsModal');
    render();
    if (url) {
      toast('연동 주소를 저장했어요');
      state.loading = true;
      render();
      refresh({ force: true, silent: true });
    } else {
      toast('연동 주소를 지웠어요');
    }
  }

  function hexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return 'rgba(0,0,0,' + alpha + ')';
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  /* ── 말로 등록 (음성 인식 + 스마트 파싱) ────────────────── */
  var voiceState = {
    rec: null,
    listening: false,
    manualStop: false,
    mode: 'modal', // 'modal' | 'form'
    parsed: null,
    accumulatedText: '',
    silenceTimer: null,
    SILENCE_GRACE_MS: 5000
  };

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function guessCategory(text) {
    var s = String(text || '');
    if (/학교|학원|수업|숙제|알림장|돌봄|방과후|등교|하교|수영|축구|피아노|미술|태권도|푸르넷|과학탐구|독서/.test(s)) return '학교·학원';
    if (/결제|송금|이체|입금|납부|신청|예약|구매|주문|해지|갱신|카드|은행|병원/.test(s)) return '결제·할일';
    if (/청소|설거지|빨래|정리|쓰레기|분리수거|요리|장보기|마트|세탁/.test(s)) return '집안일';
    return '준비물';
  }

  function normalizeVoiceTokens(rawText) {
    var s = String(rawText || '').replace(/[,·/]+/g, ' ').replace(/\s+/g, ' ').trim();
    // 2단어짜리 날짜·담당자 표현은 공백 없이 붙여 토큰화하기 쉽게 정리
    s = s
      .replace(/(이번|다음)\s+주\s+(월|화|수|목|금|토|일)요일/g, '$1주$2요일')
      .replace(/차주\s+(월|화|수|목|금|토|일)요일/g, '다음주$1요일')
      .replace(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, '$1월$2일')
      .replace(/엄마\s+아빠/g, '엄마아빠')
      .replace(/연아\s+연우/g, '연아연우')
      .replace(/가족\s+모두/g, '가족모두')
      .replace(/온\s+가족/g, '온가족')
      .replace(/다\s+같이/g, '다같이');
    return s ? s.split(' ') : [];
  }

  function matchDateToken(tok, base) {
    var mRel = /^(오늘|금일|내일|명일|모레|글피)(?:까지|에|도|은|는|꺼|거)?$/.exec(tok);
    if (mRel) {
      var offset = 0;
      if (mRel[1] === '내일' || mRel[1] === '명일') offset = 1;
      else if (mRel[1] === '모레') offset = 2;
      else if (mRel[1] === '글피') offset = 3;
      var dRel = new Date(base.getTime());
      dRel.setDate(dRel.getDate() + offset);
      return {
        dueDate: ymd(dRel),
        dueLabel: offset === 0 ? '오늘' : (offset === 1 ? '내일' : mRel[1])
      };
    }

    var mWeek = /^(?:(이번주|다음주))?(월|화|수|목|금|토|일)요일(?:까지|에|은|는|도)?$/.exec(tok);
    if (mWeek) {
      var wMap = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
      var targetDow = wMap[mWeek[2]];
      var curDow = base.getDay();
      var diff = targetDow - curDow;
      if (mWeek[1] === '다음주') {
        diff += 7;
        if (diff <= 0) diff += 7;
      } else if (!mWeek[1]) {
        if (diff < 0) diff += 7;
      }
      var dWeek = new Date(base.getTime());
      dWeek.setDate(dWeek.getDate() + diff);
      return {
        dueDate: ymd(dWeek),
        dueLabel: (mWeek[1] ? mWeek[1].replace('주', ' 주 ') : '') + mWeek[2] + '요일'
      };
    }

    var mMd = /^(\d{1,2})월(\d{1,2})일(?:까지|에|은|는|도)?$/.exec(tok);
    if (mMd) {
      var mm = Number(mMd[1]), dd = Number(mMd[2]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        var yr = base.getFullYear();
        var cand = new Date(yr, mm - 1, dd);
        if (cand.getTime() < base.getTime() - 86400000 * 30) cand = new Date(yr + 1, mm - 1, dd);
        return { dueDate: ymd(cand), dueLabel: mm + '월 ' + dd + '일' };
      }
    }

    var mDay = /^(\d{1,2})일(?:까지|에|은|는|도)?$/.exec(tok);
    if (mDay) {
      var dayNum = Number(mDay[1]);
      if (dayNum >= 1 && dayNum <= 31) {
        var candD = new Date(base.getFullYear(), base.getMonth(), dayNum);
        if (candD.getTime() < base.getTime()) candD = new Date(base.getFullYear(), base.getMonth() + 1, dayNum);
        return { dueDate: ymd(candD), dueLabel: (candD.getMonth() + 1) + '월 ' + dayNum + '일' };
      }
    }
    return null;
  }

  function matchAssigneeToken(tok) {
    if (/^(엄마아빠|부모님?)(?:이|가|은|는|꺼|거|한테|에게|도)?$/.test(tok)) return '엄마·아빠';
    if (/^(연아연우|아이들|애들)(?:이|가|은|는|꺼|거|한테|에게|도)?$/.test(tok)) return '연아·연우';
    if (/^(가족모두|온가족|다같이|가족들?)(?:이|가|은|는|꺼|거|도)?$/.test(tok)) return '가족 모두';
    if (/^연아(?:이|가|은|는|꺼|거|한테|에게|랑|도)?$/.test(tok)) return '연아';
    if (/^연우(?:이|가|은|는|꺼|거|한테|에게|랑|도)?$/.test(tok)) return '연우';
    if (/^아빠(?:가|은|는|꺼|거|한테|에게|랑|도)?$/.test(tok)) return '아빠';
    if (/^엄마(?:가|은|는|꺼|거|한테|에게|랑|도)?$/.test(tok)) return '엄마';
    return '';
  }

  function cleanTitleText(words, fallbackText) {
    var w = words.join(' ').trim();
    w = w
      .replace(/^(그리고|하고|또|그다음|다음에)\s+/g, '')
      .replace(/\s+(그리고|하고|또)$/g, '')
      .replace(/\s+(등록|추가|입력|저장|메모)\s*(해\s*줘|해줘|해주세요|해|하기)?$/g, '')
      .replace(/\s+(적어\s*줘|적어줘|넣어\s*줘|넣어줘|알려\s*줘|알려줘)$/g, '')
      .replace(/(챙기|하|사|보내|가|오|씻|쓰|내|읽)고$/g, '$1기')
      .replace(/\s+/g, ' ')
      .trim();
    return w || fallbackText;
  }

  function parseVoiceItems(rawText, baseDate) {
    var text = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];
    var base = baseDate ? new Date(baseDate.getTime()) : new Date();
    base.setHours(0, 0, 0, 0);

    var tokens = normalizeVoiceTokens(text);
    var items = [];
    var cur = { dueDate: '', dueLabel: '', assignee: '', words: [] };
    var lastDueDate = '';
    var lastDueLabel = '';

    function pushCurrent() {
      if (!cur.words.length) return;
      var title = cleanTitleText(cur.words, text);
      var assignee = cur.assignee || (state.profile || '가족 모두');
      items.push({
        raw: text,
        title: title,
        assignee: assignee,
        category: guessCategory(title),
        dueDate: cur.dueDate,
        dueLabel: cur.dueLabel
      });
    }

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (/^(그리고|또)$/.test(tok) && cur.words.length > 0) {
        pushCurrent();
        cur = { dueDate: lastDueDate, dueLabel: lastDueLabel, assignee: '', words: [] };
        continue;
      }

      var dHit = matchDateToken(tok, base);
      if (dHit) {
        if (cur.words.length > 0) {
          pushCurrent();
          cur = { dueDate: dHit.dueDate, dueLabel: dHit.dueLabel, assignee: '', words: [] };
        } else {
          cur.dueDate = dHit.dueDate;
          cur.dueLabel = dHit.dueLabel;
        }
        lastDueDate = dHit.dueDate;
        lastDueLabel = dHit.dueLabel;
        continue;
      }

      var aHit = matchAssigneeToken(tok);
      if (aHit) {
        if (cur.words.length > 0) {
          pushCurrent();
          cur = { dueDate: lastDueDate, dueLabel: lastDueLabel, assignee: aHit, words: [] };
        } else if (cur.assignee) {
          cur.assignee = aHit;
        } else {
          cur.assignee = aHit;
        }
        continue;
      }

      cur.words.push(tok);
    }

    if (cur.words.length > 0) {
      pushCurrent();
    } else if (!items.length) {
      items.push({
        raw: text,
        title: text,
        assignee: cur.assignee || (state.profile || '가족 모두'),
        category: guessCategory(text),
        dueDate: cur.dueDate,
        dueLabel: cur.dueLabel
      });
    }

    return items;
  }

  function parseVoiceCommand(rawText, baseDate) {
    var list = parseVoiceItems(rawText, baseDate);
    return list[0] || {
      raw: String(rawText || '').trim(),
      title: String(rawText || '').trim(),
      assignee: state.profile || '가족 모두',
      category: '준비물',
      dueDate: '',
      dueLabel: ''
    };
  }

  function clearVoiceTimers() {
    if (voiceState.silenceTimer) { clearTimeout(voiceState.silenceTimer); voiceState.silenceTimer = null; }
  }

  function stopVoiceRecognition(isManual) {
    if (isManual !== false) voiceState.manualStop = true;
    clearVoiceTimers();
    voiceState.listening = false;
    if (voiceState.rec) {
      try { voiceState.rec.onresult = null; voiceState.rec.onerror = null; voiceState.rec.onend = null; voiceState.rec.stop(); } catch (e) { /* 무시 */ }
      voiceState.rec = null;
    }
    var micBtn = $('btnVoiceMic');
    if (micBtn) { micBtn.classList.remove('listening'); micBtn.classList.add('idle'); }
    var fabV = $('fabVoice');
    if (fabV) fabV.classList.remove('listening');
    var formMic = $('btnFormVoice');
    if (formMic) formMic.classList.remove('listening');
  }

  function updateVoicePreview(items, rawText) {
    voiceState.parsed = items;
    $('voiceTranscriptBox').hidden = false;
    $('voiceTranscript').textContent = rawText;

    var box = $('voicePreview');
    box.hidden = false;
    box.innerHTML = items.map(function (p, idx) {
      var cat = categoryInfo(p.category);
      var dueText = p.dueDate ? ('📅 ' + (p.dueLabel || p.dueDate)) : '📅 날짜 없음';
      var prefix = items.length > 1 ? ((idx + 1) + '. ') : '';
      return '<div class="voice-preview-item">' +
        '<div class="voice-preview-row">' +
          '<span class="voice-preview-label">' + prefix + '할 일</span>' +
          '<strong>' + esc(p.title) + '</strong>' +
        '</div>' +
        '<div class="voice-preview-chips">' +
          '<span class="badge">' + esc(memberEmoji(p.assignee) + ' ' + p.assignee) + '</span>' +
          '<span class="badge">' + esc((cat ? cat.emoji + ' ' : '') + p.category) + '</span>' +
          '<span class="badge">' + esc(dueText) + '</span>' +
        '</div>' +
      '</div>';
    }).join('');

    $('voiceRetry').hidden = false;
    $('voiceEdit').hidden = items.length !== 1;
    $('voiceSave').hidden = false;
    $('voiceSave').textContent = items.length > 1 ? ('등록 (' + items.length + '건)') : '등록';
  }

  function commitVoiceParsed() {
    clearVoiceTimers();
    var items = voiceState.parsed;
    if (!items || !items.length) return;
    closeVoiceModal();

    var seq = Promise.resolve();
    items.forEach(function (p) {
      seq = seq.then(function () {
        return addItem({
          title: p.title,
          assignee: p.assignee,
          category: p.category,
          dueDate: p.dueDate,
          note: '',
          createdBy: state.profile || p.assignee || '가족'
        });
      });
    });

    seq.then(function () {
      if (items.length === 1) {
        var one = items[0];
        toast('🎙️ 등록했어요 · ' + one.assignee + (one.dueLabel ? ' (' + one.dueLabel + ')' : ''));
      } else {
        toast('🎙️ ' + items.length + '건을 나눠서 등록했어요!');
      }
      refresh({ silent: true, quiet: true });
    }).catch(function () { /* addItem에서 알림 */ });
  }

  function startVoice(mode, keepBuffer) {
    var Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      toast('이 브라우저에서는 음성 인식을 지원하지 않아요. 크롬이나 삼성 인터넷에서 열어 주세요.');
      return;
    }

    stopVoiceRecognition(true);
    voiceState.mode = mode;
    voiceState.manualStop = false;
    if (!keepBuffer) voiceState.accumulatedText = '';

    var rec = new Ctor();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = (mode === 'modal');
    rec.maxAlternatives = 1;
    voiceState.rec = rec;
    voiceState.listening = true;

    if (mode === 'modal') {
      $('btnVoiceMic').classList.add('listening');
      $('btnVoiceMic').classList.remove('idle');
      $('fabVoice').classList.add('listening');
      $('voiceStatus').textContent = '듣고 있어요… 천천히 말씀하세요 (5초 여유)';
      $('voiceCountdown').hidden = true;
    } else {
      $('btnFormVoice').classList.add('listening');
      toast('🎙️ 말씀해 주세요…');
    }

    var sessionFinal = '';

    function armSilenceTimer() {
      clearVoiceTimers();
      if (mode !== 'modal') return;
      voiceState.silenceTimer = setTimeout(function () {
        if (!voiceState.listening) return;
        stopVoiceRecognition(true);
        if (voiceState.parsed && voiceState.parsed.length) {
          $('voiceStatus').textContent = '확인 후 [등록]을 누르거나 🎙️로 이어 말하세요';
        } else {
          $('voiceStatus').textContent = '마이크가 꺼졌어요. 🎙️를 눌러 다시 말씀해 주세요';
        }
      }, voiceState.SILENCE_GRACE_MS);
    }

    armSilenceTimer();

    rec.onresult = function (ev) {
      armSilenceTimer();
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) sessionFinal += t + ' ';
        else interim += t;
      }
      var combined = [voiceState.accumulatedText, sessionFinal.trim(), interim.trim()]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!combined) return;

      if (mode === 'modal') {
        updateVoicePreview(parseVoiceItems(combined), combined);
      } else {
        var items = parseVoiceItems(combined);
        var p0 = items[0];
        if (p0) {
          $('inputTitle').value = p0.title;
          if (sessionFinal.trim()) {
            form.assignee = p0.assignee;
            form.category = p0.category;
            syncFormChips();
            if (p0.dueDate) $('inputDue').value = p0.dueDate;
            stopVoiceRecognition(true);
            toast('🎙️ 입력했어요! 확인 후 저장을 눌러주세요');
          }
        }
      }
    };

    rec.onerror = function (ev) {
      if (sessionFinal.trim()) {
        voiceState.accumulatedText = [voiceState.accumulatedText, sessionFinal.trim()].filter(Boolean).join(' ').trim();
      }
      if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) {
        stopVoiceRecognition(true);
        var permMsg = '마이크 권한이 필요해요. 브라우저 설정에서 마이크를 허용해 주세요.';
        if (mode === 'modal') $('voiceStatus').textContent = permMsg;
        else toast(permMsg);
        return;
      }
      if (mode === 'modal' && !voiceState.manualStop && ev && ev.error === 'no-speech') {
        // 무음 오류로 끊기려 해도 유예 시간 안이면 onend에서 이어서 대기
        return;
      }
      stopVoiceRecognition(true);
      var msg = '음성을 듣지 못했어요. 🎙️를 눌러 다시 말씀해 주세요.';
      if (mode === 'modal') {
        $('voiceStatus').textContent = voiceState.parsed
          ? '확인 후 [등록]을 누르거나 🎙️로 이어 말하세요'
          : msg;
      } else {
        toast(msg);
      }
    };

    rec.onend = function () {
      if (sessionFinal.trim()) {
        voiceState.accumulatedText = [voiceState.accumulatedText, sessionFinal.trim()].filter(Boolean).join(' ').trim();
        sessionFinal = '';
      }
      if (mode === 'modal' && !voiceState.manualStop && voiceState.listening) {
        // 유예 시간이 남아있으면 브라우저가 중간에 끊더라도 자동으로 이어 듣기
        try {
          rec.start();
          return;
        } catch (e) { /* 재시작 실패 시 아래 정지 처리 */ }
      }
      if (voiceState.listening) {
        stopVoiceRecognition(true);
        if (mode === 'modal') {
          $('voiceStatus').textContent = voiceState.parsed
            ? '확인 후 [등록]을 누르거나 🎙️로 이어 말하세요'
            : '마이크를 눌러 말씀해 주세요';
        }
      }
    };

    try {
      rec.start();
    } catch (e) {
      stopVoiceRecognition(true);
      toast('마이크를 시작하지 못했어요. 다시 눌러주세요.');
    }
  }

  function resetVoiceModalUI() {
    clearVoiceTimers();
    voiceState.parsed = null;
    voiceState.accumulatedText = '';
    $('voiceTranscriptBox').hidden = true;
    $('voiceTranscript').textContent = '';
    $('voicePreview').hidden = true;
    $('voicePreview').innerHTML = '';
    $('voiceCountdown').hidden = true;
    $('voiceRetry').hidden = true;
    $('voiceEdit').hidden = true;
    $('voiceSave').hidden = true;
    $('voiceStatus').textContent = '듣고 있어요… 천천히 말씀하세요 (5초 여유)';
  }

  function openVoiceModal() {
    if (!hasUrl()) { openSettings(); return; }
    resetVoiceModalUI();
    openSheet('voiceModal');
    startVoice('modal', false);
  }

  function closeVoiceModal() {
    stopVoiceRecognition(true);
    closeSheet('voiceModal');
  }

  /* ── 이벤트 연결 ───────────────────────────────────────── */
  function bindEvents() {
    // 목록: 체크·수정·삭제·세부내용 펼치기
    $('list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      var card = ev.target.closest('.item[data-id]');
      if (!btn) {
        // 버튼이 아닌 카드 영역(제목·여백 등)을 눌러도 세부내용이 열리고 닫힌다
        if (card && card.classList.contains('has-note')) {
          setDetailOpen(card, !card.classList.contains('open'));
        }
        return;
      }
      if (!card) return;
      var id = card.getAttribute('data-id');
      var act = btn.getAttribute('data-act');
      if (act === 'toggle') toggleItem(id);
      else if (act === 'detail') setDetailOpen(card, !card.classList.contains('open'));
      else if (act === 'edit') {
        var idx = indexOfId(id);
        if (idx >= 0) openForm(state.items[idx]);
      } else if (act === 'delete') {
        deleteItem(id);
      }
    });

    // 키보드(Enter·Space)로도 세부내용을 열고 닫기
    $('list').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
      var body = ev.target.closest('.item-body.has-note');
      if (!body) return;
      var card = body.closest('.item[data-id]');
      if (!card) return;
      ev.preventDefault();
      setDetailOpen(card, !card.classList.contains('open'));
    });

    // 상태 필터
    $('statusFilter').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-status]');
      if (!btn) return;
      state.status = btn.getAttribute('data-status');
      storeSet(CONFIG.KEY_FILTER, state.status);
      render();
    });

    // 담당자 필터
    $('assigneeFilter').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-assignee]');
      if (!btn) return;
      state.assignee = btn.getAttribute('data-assignee');
      render();
      btn.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });

    // 새로고침
    $('btnRefresh').addEventListener('click', function () {
      var btn = $('btnRefresh');
      btn.classList.add('spin');
      refresh({ force: true, silent: true }).then(function () {
        btn.classList.remove('spin');
        if (state.online) toast('최신 목록으로 새로고침했어요');
      });
    });

    // 프로필
    $('btnProfile').addEventListener('click', function () { openProfile(false); });
    $('profileClose').addEventListener('click', function () { closeSheet('profileModal'); });
    $('memberGrid').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-member]');
      if (btn) chooseProfile(btn.getAttribute('data-member'));
    });

    // 추가 폼
    $('fabAdd').addEventListener('click', function () {
      if (!hasUrl()) { openSettings(); return; }
      openForm(null);
    });
    $('fabVoice').addEventListener('click', openVoiceModal);
    $('btnFormVoice').addEventListener('click', function () {
      if (voiceState.listening && voiceState.mode === 'form') stopVoiceRecognition();
      else startVoice('form');
    });
    $('btnVoiceMic').addEventListener('click', function () {
      if (voiceState.listening && voiceState.mode === 'modal') {
        stopVoiceRecognition(true);
        $('voiceStatus').textContent = voiceState.parsed
          ? '일시 정지 · [등록]을 누르거나 🎙️로 이어 말하세요'
          : '마이크를 눌러 말씀해 주세요';
      } else {
        startVoice('modal', !!voiceState.parsed);
      }
    });
    $('voiceRetry').addEventListener('click', function () {
      resetVoiceModalUI();
      startVoice('modal', false);
    });
    $('voiceCancel').addEventListener('click', closeVoiceModal);
    $('voiceSave').addEventListener('click', commitVoiceParsed);
    $('voiceEdit').addEventListener('click', function () {
      var list = voiceState.parsed;
      var p = list && list[0];
      closeVoiceModal();
      openForm(null);
      if (p) {
        $('inputTitle').value = p.title;
        form.assignee = p.assignee;
        form.category = p.category;
        syncFormChips();
        if (p.dueDate) $('inputDue').value = p.dueDate;
      }
    });
    $('formCancel').addEventListener('click', closeForm);
    $('itemForm').addEventListener('submit', submitForm);

    $('inputAssignee').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-assignee]');
      if (!btn) return;
      form.assignee = btn.getAttribute('data-assignee');
      syncFormChips();
    });
    $('inputCategory').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-category]');
      if (!btn) return;
      form.category = btn.getAttribute('data-category');
      syncFormChips();
    });

    // 마감일 빠른 선택
    document.querySelectorAll('.mini-btn[data-due]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var v = btn.getAttribute('data-due');
        if (v === 'none') $('inputDue').value = '';
        else {
          var d = new Date();
          d.setDate(d.getDate() + Number(v));
          $('inputDue').value = ymd(d);
        }
      });
    });

    // 설정
    $('btnSettings').addEventListener('click', openSettings);
    $('btnSetupOpen').addEventListener('click', openSettings);
    $('settingsClose').addEventListener('click', function () { closeSheet('settingsModal'); });
    $('btnTestUrl').addEventListener('click', testUrl);
    $('btnSaveUrl').addEventListener('click', saveUrl);
    $('btnChangeProfile').addEventListener('click', function () {
      closeSheet('settingsModal');
      openProfile(false);
    });

    // 확인 대화상자
    $('confirmCancel').addEventListener('click', function () { closeConfirm(false); });
    $('confirmOk').addEventListener('click', function () { closeConfirm(true); });

    // 바깥을 누르면 닫기 (프로필 첫 선택 화면은 제외)
    document.querySelectorAll('.sheet-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (ev) {
        if (ev.target !== backdrop) return;
        if (backdrop.id === 'profileModal' && backdrop.dataset.firstRun === '1') return;
        if (backdrop.id === 'confirmModal') { closeConfirm(false); return; }
        if (backdrop.id === 'voiceModal') { closeVoiceModal(); return; }
        backdrop.hidden = true;
      });
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('confirmModal').hidden) { closeConfirm(false); return; }
      ['formModal', 'settingsModal'].forEach(function (id) {
        if (!$(id).hidden) $(id).hidden = true;
      });
      if (!$('voiceModal').hidden) closeVoiceModal();
      if (!$('profileModal').hidden && $('profileModal').dataset.firstRun !== '1') {
        $('profileModal').hidden = true;
      }
    });

    // 자동 동기화 — 앱을 열 때(첫 로드) · 화면으로 돌아올 때 · 새로고침 버튼을 누를 때만 갱신한다.
    // 주기적 폴링(setInterval)은 배터리를 잡아먹어 없앴다.
    // visibilitychange → focus → online 이 같은 순간에 겹쳐도 요청은 한 번만 나간다.
    var resumeTimer = null;
    function refreshOnReturn() {
      if (!hasUrl()) return;
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(function () {
        resumeTimer = null;
        refresh({ silent: true, quiet: true });
      }, CONFIG.RESUME_DEBOUNCE_MS);
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshOnReturn();
    });
    window.addEventListener('focus', refreshOnReturn);
    window.addEventListener('online', refreshOnReturn);
    window.addEventListener('offline', function () {
      state.online = false;
      setSync('off', '오프라인 · ' + (state.lastSync ? '마지막 ' + timeAgo(state.lastSync) : '저장 안 됨'));
    });
  }

  /* ── 시작 ──────────────────────────────────────────────── */
  function init() {
    state.profile = storeGet(CONFIG.KEY_PROFILE);
    if (state.profile && !member(state.profile)) state.profile = null;

    var savedUrl = storeGet(CONFIG.KEY_URL);
    state.url = normalizeUrl(savedUrl || CONFIG.SCRIPT_URL || '');

    var savedFilter = storeGet(CONFIG.KEY_FILTER);
    if (savedFilter && STATUS_LABEL[savedFilter]) state.status = savedFilter;

    loadCache();
    buildFormChips();
    bindEvents();
    render();

    if (!state.profile) {
      openProfile(true);
    }

    if (hasUrl()) {
      refresh({ silent: true, firstLoad: true });
    } else {
      state.loading = false;
      render();
      setSync('', '구글 시트 연결 전');
    }

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        // sw.js 는 항상 네트워크에서 확인하고(updateViaCache: none),
        // 새 버전이 준비되면 바로 대기 없이 교체해 이전 화면이 남지 않게 한다.
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (reg) {
          try { reg.update(); } catch (e) { /* 무시 */ }
          if (reg.waiting) reg.waiting.postMessage('SKIP_WAITING');
          reg.addEventListener('updatefound', function () {
            var nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', function () {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                nw.postMessage('SKIP_WAITING');
              }
            });
          });
          navigator.serviceWorker.addEventListener('controllerchange', function () {
            // 새 서비스워커가 이어받으면 한 번만 새로 고침해 최신 화면으로 맞춘다
            if (window.__fcSwReloaded) return;
            window.__fcSwReloaded = true;
            window.location.reload();
          });
        }).catch(function () { /* 오프라인 캐시 없이도 동작 */ });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
