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
    SYNC_MS: 15000,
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
    lastSync: 0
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

    return '' +
      '<article class="item' + (done ? ' done' : '') + '" data-id="' + esc(item.id) + '" style="--accent:' + accent + '">' +
        '<button class="check" type="button" data-act="toggle" aria-pressed="' + (done ? 'true' : 'false') +
          '" aria-label="' + (done ? '완료 취소' : '완료로 표시') + '">✓</button>' +
        '<div class="item-body">' +
          '<p class="item-title">' + esc(item.title) + '</p>' +
          '<div class="item-meta">' + parts.join('') + '</div>' +
          (item.note ? '<p class="item-note">📝 ' + esc(item.note) + '</p>' : '') +
        '</div>' +
        '<div class="item-side">' +
          '<button class="mini-icon" type="button" data-act="edit" aria-label="수정">✏️</button>' +
          '<button class="mini-icon" type="button" data-act="delete" aria-label="삭제">🗑️</button>' +
        '</div>' +
      '</article>';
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

  /* ── 이벤트 연결 ───────────────────────────────────────── */
  function bindEvents() {
    // 목록: 체크·수정·삭제
    $('list').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      if (!btn) return;
      var card = btn.closest('[data-id]');
      if (!card) return;
      var id = card.getAttribute('data-id');
      var act = btn.getAttribute('data-act');
      if (act === 'toggle') toggleItem(id);
      else if (act === 'edit') {
        var idx = indexOfId(id);
        if (idx >= 0) openForm(state.items[idx]);
      } else if (act === 'delete') {
        deleteItem(id);
      }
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
        backdrop.hidden = true;
      });
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('confirmModal').hidden) { closeConfirm(false); return; }
      ['formModal', 'settingsModal'].forEach(function (id) {
        if (!$(id).hidden) $(id).hidden = true;
      });
      if (!$('profileModal').hidden && $('profileModal').dataset.firstRun !== '1') {
        $('profileModal').hidden = true;
      }
    });

    // 자동 동기화
    setInterval(function () {
      if (document.visibilityState === 'visible' && hasUrl()) refresh({ silent: true, quiet: true });
    }, CONFIG.SYNC_MS);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && hasUrl()) refresh({ silent: true, quiet: true });
    });
    window.addEventListener('focus', function () {
      if (hasUrl()) refresh({ silent: true, quiet: true });
    });
    window.addEventListener('online', function () {
      if (hasUrl()) refresh({ silent: true, quiet: true });
    });
    window.addEventListener('offline', function () {
      state.online = false;
      setSync('off', '오프라인 · ' + (state.lastSync ? '마지막 ' + timeAgo(state.lastSync) : '저장 안 됨'));
    });

    // 화면이 다시 보일 때 더 자주? 전체 갱신은 위에서 처리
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
        navigator.serviceWorker.register('./sw.js').catch(function () { /* 오프라인 캐시 없이도 동작 */ });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
