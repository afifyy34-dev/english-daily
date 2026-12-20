(function () {
  'use strict';
  var LS = 'engdaily.v2';
  var THEME_KEY = 'engdaily.theme';
  function theme() { try { return localStorage.getItem(THEME_KEY) || 'system'; } catch (e) { return 'system'; } }
  function resolvedTheme(t) { return t === 'system' ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light') : t; }
  function applyTheme(t) {
    var preference = (t === 'light' || t === 'dark') ? t : 'system';
    document.documentElement.setAttribute('data-theme', resolvedTheme(preference));
    document.documentElement.setAttribute('data-theme-preference', preference);
    try { localStorage.setItem(THEME_KEY, preference); } catch (e) {}
    var button = document.getElementById('themebtn');
    if (button) { button.textContent = preference === 'system' ? 'Auto' : preference === 'dark' ? 'Dark' : 'Light'; button.title = 'Theme: ' + preference + ' (tap to change)'; button.setAttribute('aria-label', 'Theme: ' + preference + '. Change theme'); }
  }
  var MEAN_KEY = 'engdaily.mean';
  function meaningLang() { try { return localStorage.getItem(MEAN_KEY) || 'ar'; } catch (e) { return 'ar'; } }
  function setMeaningLang(v) { try { localStorage.setItem(MEAN_KEY, v); } catch (e) {} render(); }
  var PER = { words: 40, work: 10, func: 5 };
  var PASS_PCT = 80;        // a lesson unlocks at this share of its XP
  var EXAM_PASS_PCT = 70;   // an exam passes at this share of its questions
  var XPMAX = { words: 55, quiz: 15, book: 20, listening: 15, speaking: 15, grammar: 15 };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) {}
    if (!s || s.v !== 2) s = { revealed: {}, exams: {}, xpBonus: {}, v: 2, start: todayISO(), xp: {}, words: {}, answers: {}, quiz: {}, review: [], writing: {}, speaking: {}, grammar: {}, book: {}, listen: {} };
    return s;
  }
  var S = load();
  if (!S.revealed) S.revealed = {};
  if (!S.exams) S.exams = {};
  if (!S.xpBonus) S.xpBonus = {};
  function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} if (window.HOOKS && HOOKS.state) { try { HOOKS.state(S); } catch (e) {} } }
  function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast._h); toast._h = setTimeout(function () { t.classList.remove('show'); }, 1600); }
  function el(id) { return document.getElementById(id); }

  // ---------- data helpers ----------
  function pool() { return window.DATA_WORDS; }
  function wordsFor(n) {
    var off = ((n - 1) * PER.words) % DATA_WORDS.length, out = [];
    for (var i = 0; i < PER.words; i++) out.push(DATA_WORDS[(off + i) % DATA_WORDS.length]);
    return out;
  }
  function workFor(n) {
    var off = ((n - 1) * PER.work) % DATA_WORK.length, out = [];
    for (var i = 0; i < PER.work; i++) out.push(DATA_WORK[(off + i) % DATA_WORK.length]);
    return out;
  }
  function funcFor(n) {
    var off = ((n - 1) * PER.func) % DATA_FUNC.length, out = [];
    for (var i = 0; i < PER.func; i++) out.push(DATA_FUNC[(off + i) % DATA_FUNC.length]);
    return out;
  }
  function lesson(n) { return DATA_LESSONS[n - 1]; }
  function xpOf(n, part) { return (S.xp[n] && S.xp[n][part]) || 0; }
  function addXp(n, part, v) {
    if (!S.xp[n]) S.xp[n] = {};
    S.xp[n][part] = Math.min(XPMAX[part], Math.max(S.xp[n][part] || 0, v));
    save(); paintXp();
  }
  function lessonXp(n) { if (window.UNITS && UNITS.isUnit(n)) return UNITS.xp(n); var t = 0; for (var k in XPMAX) t += xpOf(n, k); return t; }
  function lessonMax(n) { if (window.UNITS && UNITS.isUnit(n)) return UNITS.maxXp(n); return XPMAX.words + XPMAX.quiz + XPMAX.book + XPMAX.listening + XPMAX.speaking + XPMAX.grammar; }
  function passMark(n) { return Math.ceil(lessonMax(n) * PASS_PCT / 100); }
  function passed(n) { if (window.UNITS && UNITS.isUnit(n)) return UNITS.passed(n); return lessonXp(n) >= passMark(n); }
  var EXAM_XP = 5;              // XP per exam question
  var UNITS_PER_EXAM = 4;   // one cumulative exam per four units, built from the units that exist
  function exams() {
    var nums = (window.UNITS && UNITS.order) ? UNITS.order() : [];
    var byCh = {}, chs = [];
    nums.forEach(function (u) {
      var c = Math.ceil(u / UNITS_PER_EXAM);
      if (!byCh[c]) { byCh[c] = []; chs.push(c); }
      byCh[c].push(u);
    });
    chs.sort(function (a, b) { return a - b; });
    return chs.map(function (c, i) {
      var us = byCh[c], first = us[0], last = us[us.length - 1];
      return {
        id: 'e' + c, chapter: c, units: us,
        title: (i === chs.length - 1 ? 'Final exam' : 'Cumulative exam ' + c),
        covers: (last > first ? 'Units ' + first + ' to ' + last : 'Unit ' + first)
      };
    });
  }
  function examById(id) { var l = exams(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function examLockedBy(ex) {                 // the first unit of this exam that is not passed yet
    if (!ex || isAdmin()) return null;
    for (var i = 0; i < ex.units.length; i++) {
      var n = ex.units[i];
      if (window.UNITS && UNITS.isUnit(n) && !UNITS.passed(n)) return n;
    }
    return null;
  }
  function examLockText(ex, n) {
    return 'Finish Unit ' + n + ' first: this exam opens when ' + (ex.units.length > 1 ? 'Units ' + ex.units[0] + ' to ' + ex.units[ex.units.length - 1] + ' are' : 'that unit is') + ' complete.';
  }
  function examState(id) { return S.exams[id] || null; }
  function examPassed(id) { var e = examState(id); return !!(e && e.passed); }
  function unitMaxXp(units) {
    var t = 0;
    DATA_LESSONS.forEach(function (L) { if (units.indexOf(L.ch) >= 0) t += lessonMax(L.n); });
    return t;
  }
  function unitXp(units) {
    var t = 0;
    DATA_LESSONS.forEach(function (L) { if (units.indexOf(L.ch) >= 0) t += lessonXp(L.n); });
    return t;
  }
  function xpGateFor(unit) {           // 60% of the XP of everything before this unit
    var prev = [];
    for (var c = 1; c < unit; c++) prev.push(c);
    return Math.round(unitMaxXp(prev) * 0.6);
  }
  function examGateFor(unit) {         // the exam that must be passed to enter this unit
    if (!(window.UNITS && UNITS.isUnit(unit))) return null;
    var ch = Math.ceil(unit / UNITS_PER_EXAM);
    if (ch <= 1) return null;
    var id = 'e' + (ch - 1);
    return examById(id) ? id : null;      // a chapter that has not landed yet gates nothing
  }
  function isAdmin() { return !!(window.IS_ADMIN); }
  function unlocked(n) {
    if (n === 1) return true;
    // the admin can open any unit to review it; this only changes what he can reach, never a score
    if (isAdmin() && window.UNITS && UNITS.isUnit(n)) return true;
    if (window.UNITS && UNITS.isUnit(n)) {
      var g0 = examGateFor(n);
      if (g0 && !examPassed(g0)) return false;
      if (UNITS.isUnit(n - 1)) return UNITS.passed(n - 1);
      return passed(n - 1);
    }
    if (window.UNITS && UNITS.count() >= n - 1 && UNITS.isUnit(n - 1)) return UNITS.passed(n - 1);
    var L = lesson(n);
    if (!passed(n - 1)) return false;
    var g = examGateFor(L.ch);
    if (g && !examPassed(g)) return false;
    if (L.ch > 1 && unitXp([L.ch]) === 0 && unitXp((function () { var a = []; for (var c = 1; c < L.ch; c++) a.push(c); return a; })()) < xpGateFor(L.ch)) return false;
    return true;
  }
  function unitLockReason(unit) {
    var g = examGateFor(unit);
    if (g && !examPassed(g)) return 'Pass ' + examById(g).title + ' to open this unit';
    var need = xpGateFor(unit);
    if (need && unitXp((function () { var a = []; for (var c = 1; c < unit; c++) a.push(c); return a; })()) < need) return 'Need ' + need + ' XP in the earlier units to open this unit';
    return '';
  }
  function examXpTotal() { var t = 0; for (var k in (S.xpBonus || {})) { var e = examState(k); if (e && e.passed) t += e.total * EXAM_XP; } return t; }
  function totalXp() { var t = 0; for (var k in S.xp) t += lessonXp(+k); return t + examXpTotal(); }
  function paintXp() { var p = el('xppill'); if (p) p.textContent = totalXp() + ' XP'; }

  // ---------- routing ----------
  var VIEW = { tab: 'home', lesson: null, part: null, page: 0, exam: null };
  function hashFor() {
    var h = '#/' + VIEW.tab;
    if (VIEW.tab === 'lesson' && VIEW.lesson) { h += '/' + VIEW.lesson; if (VIEW.part) h += '/' + VIEW.part; }
    return h;
  }
  function syncHash() { try { if (location.hash !== hashFor()) history.replaceState(null, '', hashFor()); } catch (e) {} }
  function go(tab, lessonN, part, page) {
    VIEW.tab = tab; VIEW.lesson = lessonN || VIEW.lesson; VIEW.part = part || null; VIEW.page = page || 0;
    syncHash(); render(); window.scrollTo(0, 0);
  }
  function fromHash() {
    var bits = String(location.hash || '').replace(/^#\/?/, '').split('/');
    if (!bits[0]) return false;
    if (bits[0] === 'home' || bits[0] === 'review' || bits[0] === 'account') { go(bits[0]); return true; }
    if (bits[0] === 'exam' && bits[1]) { VIEW.exam = bits[1]; VIEW.tab = 'exam'; render(); return true; }
    if (bits[0] === 'board') { go('board'); return true; }
    if (bits[0] === 'lesson' && bits[1]) {
      var n = Math.max(1, Math.min(DATA_LESSONS.length, +bits[1] || 1));
      go('lesson', n, bits[2] || null);
      if (bits[2] === 'quiz') renderQuizView();
      return true;
    }
    return false;
  }
  function render() {
    var m = el('main');
    if (VIEW.tab === 'lesson' && VIEW.part === 'quiz') m.innerHTML = renderQuiz(VIEW.lesson);
    else if (VIEW.tab === 'home') m.innerHTML = viewHome();
    else if (VIEW.tab === 'lesson') m.innerHTML = VIEW.part ? viewPart() : viewLesson();
    else if (VIEW.tab === 'review') m.innerHTML = viewReview();
    else if (VIEW.tab === 'exam') m.innerHTML = EXAMRUN && EXAMRUN.id === VIEW.exam ? viewExamRun(VIEW.exam) : viewExamIntro(VIEW.exam);
    else if (VIEW.tab === 'board') m.innerHTML = viewBoard();
    else if (VIEW.tab === 'account') m.innerHTML = viewAccount();
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
      var on = b.getAttribute('data-tab') === VIEW.tab;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    paintXp(); wire();
    if (VIEW.tab === 'lesson' && window.UNITS && UNITS.isUnit(VIEW.lesson)) UNITS.wire(m, VIEW.lesson);
    if (VIEW.tab === 'account' && window.AUTH_PAINT) window.AUTH_PAINT();
  }

  // ---------- leaderboard ----------
  function viewBoard() {
    var rows = window.LEADER || null;
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">Leaderboard</h1><p class="sub">Points across everyone on the plan. Yours updates as you study.</p>';
    if (rows === null) { h += '<div class="empty">Sign in to see the leaderboard.</div>'; return h; }
    if (!rows.length) { h += '<div class="empty">No scores yet. Be the first.</div>'; return h; }
    var me = (window.ME_NAME || '');
    h += '<div class="card" style="padding:6px 0">';
    rows.slice(0, 20).forEach(function (r, i) {
      var mine = me && r.name === me;
      h += '<div class="urow" style="display:flex;align-items:center;gap:10px;padding:10px 14px' + (mine ? ';background:var(--teal-soft)' : '') + '">';
      h += '<b style="width:22px;color:var(--muted)">' + (i + 1) + '</b>';
      h += '<span style="flex:1;font-weight:700">' + esc(r.name || 'No name') + (mine ? ' (you)' : '') + '</span>';
      h += '<b style="color:var(--teal)">' + (r.xp || 0) + ' XP</b></div>';
    });
    h += '</div>';
    return h;
  }

  // ---------- exam screens ----------
  function viewExamIntro(id) {
    var ex = examById(id), st = examState(id);
    var lockN = examLockedBy(ex);
    if (lockN) {
      var lh = '<button class="back" data-go="home">‹ Journey</button>';
      lh += '<h1 class="pt">' + esc(ex.title) + '</h1>';
      lh += '<p class="sub">' + esc(ex.covers) + '</p>';
      lh += '<div class="card"><p class="msg" style="margin:0">' + esc(examLockText(ex, lockN)) + '</p></div>';
      lh += '<button class="btn" data-go="home">Back to the journey</button>';
      return lh;
    }
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">' + esc(ex.title) + '</h1>';
    var qn = examQuestions(ex).length;
    h += '<p class="sub">Covers ' + esc(ex.covers) + ' · ' + qn + ' questions · ' + (qn * EXAM_XP) + ' XP · pass mark ' + EXAM_PASS_PCT + '%</p>';
    if (st) h += '<p class="msg ' + (st.passed ? 'ok' : '') + '">Last attempt: ' + st.score + ' of ' + st.total + ' (' + Math.round(st.score * 100 / st.total) + '%)</p>';
    var isLast = ex.chapter === exams().length;
    h += '<div class="card"><p class="muted" style="margin:0">Answer all ' + qn + ' questions. You need 70% to pass. ' + (isLast ? 'Passing adds the XP to your total.' : 'Passing opens the next unit and adds the XP to your total.') + '</p></div>';
    h += '<button class="btn" data-exstart="' + id + '">' + (st ? 'Take it again' : 'Start the exam') + '</button>';
    return h;
  }
  function viewExamRun(id) {
    var E = EXAMRUN;
    if (!E || E.id !== id) { E = EXAMRUN = { id: id, qs: examQuestions(examById(id)), ans: {}, i: 0 }; }
    var q = E.qs[E.i];
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">' + esc(examById(id).title) + '</h1>';
    h += '<p class="sub">Question ' + (E.i + 1) + ' of ' + E.qs.length + ' · ' + (E.qs.length * EXAM_XP) + ' XP</p>';
    var lead = q.kind === 'reading' ? 'Read the passage, then answer:' : q.kind === 'listening' ? 'Listen, then answer:' : q.kind === 'grammar' ? 'Complete the sentence:' : 'Choose the correct answer:';
    if (q.kind === 'reading' && q.passage) h += '<div class="passage" style="max-height:38vh;overflow-y:auto">' + esc(q.passage) + '</div>';
    if (q.kind === 'listening' && q.audio) h += '<audio controls preload="metadata" src="' + esc(q.audio) + '"></audio>';
    h += '<div class="qbox"><div class="muted" style="margin-bottom:6px">' + lead + '</div>';
    h += '<div class="qt" dir="ltr" style="text-align:left">' + esc(q.q) + '</div>';
    q.o.forEach(function (o) {
      var cls = E.ans[E.i] === o ? ' ok' : '';
      h += '<button class="opt' + cls + '" data-exopt="' + E.i + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
    });
    h += '</div>';
    h += '<div class="pager"><button data-expage="' + (E.i - 1) + '"' + (E.i === 0 ? ' disabled' : '') + '>‹ Prev</button>';
    if (E.i < E.qs.length - 1) h += '<button data-expage="' + (E.i + 1) + '">Next ›</button>';
    else h += '<button data-exsubmit="1">Finish</button>';
    h += '</div>';
    return h;
  }
  function examResult(id) {
    var E = EXAMRUN, correct = 0;
    E.qs.forEach(function (q, i) { if (E.ans[i] === q.a) correct++; });
    var total = E.qs.length, pct = Math.round(correct * 100 / total), ok = pct >= EXAM_PASS_PCT;
    var prev = examState(id);
    var best = prev && prev.passed ? prev : { score: correct, total: total, passed: ok };
    if (!prev || correct > prev.score) S.exams[id] = { score: correct, total: total, passed: ok || (prev ? prev.passed : false) };
    else if (ok && !prev.passed) S.exams[id] = { score: prev.score, total: total, passed: true };
    if (ok) { S.xpBonus = S.xpBonus || {}; if (!S.xpBonus[id]) { S.xpBonus[id] = 1; } }
    save(); paintXp();
    if (window.HOOKS && HOOKS.exam) HOOKS.exam({ exam: id, score: correct, total: total, passed: ok });
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">' + esc(examById(id).title) + '</h1>';
    h += '<div class="qbox"><div class="score" dir="ltr">' + correct + ' / ' + total + '</div><p class="sub">' + pct + '%</p>';
    var lastEx = (function () { var ex = examById(id); return ex && ex.chapter === exams().length; })();
    h += '<p class="msg ' + (ok ? 'ok' : '') + '">' + (ok ? (lastEx ? 'Passed. That is the last exam in the course.' : 'Passed. The next unit is open.') : 'Not yet. You need ' + EXAM_PASS_PCT + '%. Read the words of the units again, then try once more.') + '</p></div>';
    if (ok) h += '<div class="card"><b>Unit complete.</b><p class="muted" style="margin:6px 0 0">You finished ' + esc(examById(id).covers) + '. That is real progress, and it came from showing up on the days you did not feel like it. Keep the streak, and start the next unit while this one is still fresh.</p></div>';
    h += '<button class="btn" data-go="home">Back to the journey</button>';
    return h;
  }

  // ---------- exams ----------
  function unitAudio(id) { return 'audio/units/' + String(id || '').toLowerCase().replace(/_/g, '-') + '.mp3'; }
  function examQuestions(ex) {
    var out = [];
    (ex.units || []).forEach(function (n) {
      var u = (window.UNITS && UNITS.get(n)) || null;
      if (!u) return;
      var sc = u.scoring || {}, answers = {};
      function collect(groups) {
        (groups || []).forEach(function (g) {
          var m = g.correct_answers || {};
          Object.keys(m).forEach(function (k) { if (m[k] && m[k].length) answers[k] = m[k][0]; });
        });
      }
      collect(sc.grammar); collect(sc.reading); collect(sc.listening);
      var own = {};
      (u.assessment || []).forEach(function (q) { if (q && q.id) own[q.id] = 1; });
      var picked = [];
      function take(list, limit, kind, extra) {
        var items = [];
        (list || []).forEach(function (q) {
          if (!q || !q.options || !q.options.length) return;   // a typed blank cannot be offered as choices
          if (own[q.id]) return;                               // never repeat a question from the unit's own assessment
          var a = answers[q.id] || q.answer;
          if (!a || q.options.indexOf(a) < 0) return;
          var item = { q: q.question, o: shuffle(q.options.slice()), a: a, kind: kind };
          if (q.passage) item.passage = q.passage;
          if (q.audio) item.audio = q.audio;
          items.push(item);
        });
        picked = picked.concat(shuffle(items).slice(0, limit));
      }
      var gq = [], rq = [], lq = [];
      (u.grammar || []).forEach(function (sec) { gq = gq.concat(sec.exercises || []); });
      (u.reading || []).forEach(function (sec) { rq = rq.concat((sec.questions || []).map(function (q) { return { q: q, passage: sec.text, title: sec.title }; })); });
      (u.listening || []).forEach(function (sec) { lq = lq.concat((sec.questions || []).map(function (q) { return { q: q, audio: unitAudio(sec.id), title: sec.title }; })); });
      take(gq, 3, 'grammar');     // five questions per unit, four units to an exam
      take(rq.map(function (x) { x.q.passage = x.passage; x.q.passageTitle = x.title; return x.q; }), 1, 'reading');
      var lqFlat = lq.map(function (x) { x.q.audio = x.audio; x.q.audioTitle = x.title; return x.q; });
      take(lqFlat, 1, 'listening');
      out = out.concat(picked);
    });
    return shuffle(out);
  }

  // ---------- home ----------
  function ring(pct, txt) {
    var r = 16, c = 2 * Math.PI * r, off = c * (1 - pct / 100);
    return '<div class="ring"><svg viewBox="0 0 38 38"><circle class="bg" cx="19" cy="19" r="' + r + '"/><circle class="fg" cx="19" cy="19" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>' + txt + '</div>';
  }
  function currentLesson() {
    for (var i = 1; i <= DATA_LESSONS.length; i++) if (!passed(i)) return i;
    return DATA_LESSONS.length;
  }
  function examCard(ex) {
    var st = examState(ex.id), ok = examPassed(ex.id), lockN = examLockedBy(ex);
    var h = '<div class="chap' + (lockN ? ' locked' : '') + '" style="border-color:' + (ok ? '#2f7d6d' : 'var(--line)') + '"><div class="hd" style="background:transparent"><div class="no" style="background:' + (ok ? '#0e7c6b' : lockN ? '#c3bdb1' : '#8a9691') + '">★</div><b>' + esc(ex.title) + '</b></div>';
    h += '<div class="les" style="cursor:default"><span class="ttl" style="font-size:13px">' + esc(ex.covers) + '<small>' + (lockN ? esc(examLockText(ex, lockN)) : (ok ? 'Passed ✓ · ' + st.score + '/' + st.total : st ? 'Last try ' + st.score + '/' + st.total + ' · pass mark ' + EXAM_PASS_PCT + '%' : '20 questions · ' + (20 * EXAM_XP) + ' XP · pass mark ' + EXAM_PASS_PCT + '%')) + '</small></span>';
    h += lockN ? '<span class="lock" style="font-size:12px;color:#c3bdb1">Locked</span>' : '<button class="iconbtn" data-go="exam" data-exam="' + ex.id + '">' + (ok ? 'Retake' : 'Take exam') + '</button>';
    h += '</div></div>';
    return h;
  }
  function viewHome() {
    var cur = currentLesson(), passedN = 0;
    for (var i = 1; i <= DATA_LESSONS.length; i++) if (passed(i)) passedN++;
    var pct = DATA_LESSONS.length ? Math.round(passedN * 100 / DATA_LESSONS.length) : 0;
    var isUnitNow = window.UNITS && UNITS.isUnit(cur);
    var nextLabel = isUnitNow ? ('Unit ' + cur + ' · ' + UNITS.get(cur).title) : lesson(cur).title;
    var nextExtra = '';
    if (isUnitNow) { var pg = UNITS.progress(cur); nextExtra = pg.got + ' of ' + pg.total + ' learning sections completed'; }
    var complete = passedN === DATA_LESSONS.length;
    var h = '<section class="dash-intro"><div><div class="dash-kicker">AFIFY ENGLISH · YOUR LEARNING SPACE</div>';
    h += '<h1 class="dash-title">Your learning journey</h1><p class="dash-sub">Build your English step by step. Every lesson takes you closer to your goal.</p></div>';
    h += '<div class="dash-level"><span class="dash-level-dot"></span> Keep your progress moving</div></section>';

    h += '<section class="dash-overview">';
    h += '<div class="dash-mainstat"><div class="dash-stat-label">TOTAL EXPERIENCE</div><div class="dash-xp"><bdi>' + totalXp() + '</bdi><span>XP</span></div>';
    h += '<div class="dash-progress-track"><i style="width:' + pct + '%"></i></div>';
    h += '<div class="dash-progress-meta"><span>' + passedN + ' of ' + DATA_LESSONS.length + ' lessons completed</span><b>' + pct + '%</b></div></div>';
    h += '<div class="dash-stat-grid"><div class="dash-stat"><span class="dash-stat-icon">✓</span><b>' + passedN + '</b><small>Completed</small></div>';
    h += '<div class="dash-stat"><span class="dash-stat-icon">◷</span><b>' + (DATA_LESSONS.length - passedN) + '</b><small>Remaining</small></div></div></section>';

    h += '<section class="continue-card"><div class="continue-copy"><span class="dash-kicker">YOUR NEXT STEP</span>';
    h += '<h2>' + (complete ? 'Course completed!' : 'Ready to continue?') + '</h2>';
    h += '<p>' + (complete ? 'You have completed every lesson. Revisit any lesson to keep practising.' : esc(nextLabel) + (nextExtra ? ' · ' + esc(nextExtra) : '')) + '</p>';
    h += '<button class="continue-btn" data-go="lesson" data-n="' + cur + '">' + (complete ? 'Review last lesson' : 'Continue learning') + '<span>→</span></button></div>';
    h += '<div class="continue-art" aria-hidden="true"><div class="art-circle art-one"></div><div class="art-circle art-two"></div><div class="art-book">Aa</div><span class="art-star">✦</span></div></section>';

    h += '<section class="dash-shortcuts"><button class="shortcut-card" data-go="review"><span class="shortcut-icon">↻</span><span><b>Review words</b><small>Practise your saved vocabulary</small></span><span class="shortcut-arrow">→</span></button>';
    h += '<button class="shortcut-card" data-go="board"><span class="shortcut-icon">♛</span><span><b>Leaderboard</b><small>See how learners are progressing</small></span><span class="shortcut-arrow">→</span></button></section>';

    var chapters = {}, order = [];
    var UN = (window.UNITS && UNITS.count) ? UNITS.count() : 0;
    if (UN) {
      h += '<section class="journey-section"><div class="section-heading"><div><div class="dash-kicker">START WHERE YOU LEFT OFF</div><h2>Learning units</h2></div><span class="section-count">' + UN + ' units</span></div>';
      var exs = exams();
      exs.forEach(function (ex, exi) {
        var exDone = examPassed(ex.id), lockN = examLockedBy(ex);
        h += '<div class="learning-group"><div class="learning-group-head"><span class="group-index">' + String(exi + 1).padStart(2, '0') + '</span><div><b>' + esc(ex.title) + '</b><small>' + esc(ex.covers) + '</small></div><span class="group-status' + (exDone ? ' is-done' : '') + '">' + (exDone ? 'Passed' : lockN ? 'In progress' : 'Available') + '</span></div>';
        ex.units.forEach(function (ui) {
          var u = UNITS.get(ui), pg = UNITS.progress(ui), uok = unlocked(ui);
          h += '<a class="les dash-lesson' + (uok ? '' : ' locked') + (UNITS.passed(ui) ? ' pass' : '') + '" data-go="lesson" data-n="' + ui + '">';
          h += ring(pg.pct, uok ? pg.pct + '%' : '');
          h += '<span class="ttl"><b>Unit ' + ui + ': ' + esc(u.title) + '</b><small>' + (UNITS.passed(ui) ? 'Completed successfully' : uok ? pg.got + ' of ' + pg.total + ' sections · ' + UNITS.xp(ui) + '/' + UNITS.maxXp(ui) + ' XP' : 'Complete the previous unit to unlock') + '</small></span>';
          h += uok ? '<span class="lock">→</span>' : '<span class="lock">🔒</span>';
          h += '</a>';
        });
        h += '</div>';
        h += '<div class="exam-strip"><span>✦</span><div><b>' + esc(ex.title) + '</b><small>' + (lockN ? 'Complete Unit ' + lockN + ' to unlock this exam' : exDone ? 'Exam passed · ' + (examState(ex.id).score || 0) + '/' + (examState(ex.id).total || 0) : 'Test what you have learned') + '</small></div>';
        h += lockN ? '<span class="exam-locked">Locked</span>' : '<button class="iconbtn" data-go="exam" data-exam="' + ex.id + '">' + (exDone ? 'Retake' : 'Start exam') + '</button>';
        h += '</div>';
      });
      h += '</section>';
    }
    DATA_LESSONS.forEach(function (L) { if (L.n <= UN) return; if (!chapters[L.ch]) { chapters[L.ch] = []; order.push(L.ch); } chapters[L.ch].push(L); });
    if (order.length) {
      h += '<section class="journey-section"><div class="section-heading"><div><div class="dash-kicker">THE FULL COURSE</div><h2>Chapters and lessons</h2></div><span class="section-count">' + order.length + ' chapters</span></div>';
      order.forEach(function (c) {
        h += '<div class="learning-group"><div class="learning-group-head"><span class="group-index">' + String(c).padStart(2, '0') + '</span><div><b>' + esc(chapters[c][0].chName) + '</b><small>Chapter ' + c + '</small></div></div>';
        chapters[c].forEach(function (L) {
          var open = unlocked(L.n), lpct = Math.round(lessonXp(L.n) * 100 / lessonMax(L.n));
          h += '<a class="les dash-lesson' + (open ? '' : ' locked') + (passed(L.n) ? ' pass' : '') + '" data-go="lesson" data-n="' + L.n + '">';
          h += ring(lpct, open ? lpct + '%' : '');
          var why = '';
          if (!open && L.lesson === 1 && L.ch > 1) why = unitLockReason(L.ch);
          h += '<span class="ttl"><b>' + esc(L.title) + '</b><small>' + (passed(L.n) ? 'Completed successfully' : open ? 'Available · ' + lessonXp(L.n) + '/' + passMark(L.n) + ' XP' : (why ? esc(why) : 'Complete the previous lesson to unlock')) + '</small></span>';
          h += open ? '<span class="lock">→</span>' : '<span class="lock">🔒</span>';
          h += '</a>';
        });
        h += '</div>';
      });
      h += '</section>';
    }
    return h;
  }

  // ---------- lesson ----------
  function partRow(L, key, icon, title, sub, xp, max, done) {
    return '<div class="part' + (done ? ' done' : '') + '" data-go="part" data-part="' + key + '">' +
      '<div class="ic">' + icon + '</div><div class="tt"><b>' + title + '</b><small>' + sub + '</small></div>' +
      '<div class="xp' + (xp ? '' : ' zero') + '">' + xp + '/' + max + '</div><span class="lock">›</span></div>';
  }
  function viewLesson() {
    var n = VIEW.lesson;
    if (window.UNITS && UNITS.isUnit(n)) {
      if (!unlocked(n)) { VIEW.tab = 'home'; return viewHome(); }
      return UNITS.viewLesson(n);
    }
    var L = lesson(n);
    if (!unlocked(n)) { VIEW.tab = 'home'; return viewHome(); }
    var wDone = wordsDone(n), q = S.quiz[n];
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">' + esc(L.title) + '</h1>';
    h += '<p class="sub">' + lessonXp(n) + ' of ' + lessonMax(n) + ' XP · pass at ' + passMark(n) + ' XP</p>';
    h += '<div class="card"><div class="top" style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted)"><span>Lesson XP</span><b style="color:var(--ink)" dir="ltr">' + lessonXp(n) + ' / ' + lessonMax(n) + '</b></div>';
    h += '<div style="height:9px;background:#eee9df;border-radius:999px;margin-top:8px;overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(lessonXp(n) * 100 / lessonMax(n)) + '%;background:linear-gradient(90deg,#0e7c6b,#2fa894)"></i></div></div>';
    h += partRow(L, 'words', '🔤', 'Words', wDone + ' of ' + (PER.words + PER.work + PER.func) + ' words' + (q ? ' · quiz ' + q.score + '/' + q.total : ''), xpOf(n, 'words') + xpOf(n, 'quiz'), XPMAX.words + XPMAX.quiz, wDone >= 55);
    h += partRow(L, 'book', L.book.kind === 'reading' ? '📖' : L.book.kind === 'vocab' ? '📚' : '✍️', esc(L.book.title), L.book.kind === 'writing' ? 'Writing from the book' : 'From In the Workplace', xpOf(n, 'book'), XPMAX.book, xpOf(n, 'book') >= XPMAX.book);
    h += partRow(L, 'listening', '🎧', 'Listening', 'Two recordings', xpOf(n, 'listening'), XPMAX.listening, xpOf(n, 'listening') >= XPMAX.listening);
    h += partRow(L, 'speaking', '🎙️', 'Speaking', 'Record your voice', xpOf(n, 'speaking'), XPMAX.speaking, xpOf(n, 'speaking') >= XPMAX.speaking);
    h += partRow(L, 'grammar', '📘', 'Grammar', esc(DATA_GRAMMAR[L.grammar].t), xpOf(n, 'grammar'), XPMAX.grammar, xpOf(n, 'grammar') >= XPMAX.grammar);
    if (passed(n) && n < DATA_LESSONS.length) h += '<button class="btn" data-go="lesson" data-n="' + (n + 1) + '">Next lesson unlocked ›</button>';
    return h;
  }
  function wordsDone(n) {
    var t = 0, keys = ['a1:', 'work:', 'func:'];
    keys.forEach(function (k) { for (var key in S.words) if (key.indexOf(n + ':' + k) === 0 && S.words[key]) t++; });
    return t;
  }

  // ---------- part dispatcher ----------
  function viewPart() {
    var n = VIEW.lesson, p = VIEW.part;
    if (window.UNITS && UNITS.isUnit(n)) return UNITS.viewPart(n, p);
    var L = lesson(n);
    var back = '<button class="back" data-go="lesson" data-n="' + n + '">‹ ' + esc(L.title) + '</button>';
    if (p === 'words') return back + partWords(n);
    if (p === 'book') return back + partBook(n);
    if (p === 'listening') return back + partListening(n);
    if (p === 'speaking') return back + partSpeaking(n);
    if (p === 'grammar') return back + partGrammar(n);
    return back;
  }

  // ---------- words ----------
  function wordItems(n) {
    var out = [];
    wordsFor(n).forEach(function (r) {
      out.push({ k: 'a1:' + r[0], w: r[0], pos: r[1], ar: r[2], syn: r[3], ant: r[4], ex: r[6], em: r[8] || '' });
    });
    workFor(n).forEach(function (r) {
      out.push({ k: 'work:' + r[0], w: r[0], pos: '', ar: r[1], syn: r[2], ant: r[3], ex: r[4], em: '' });
    });
    funcFor(n).forEach(function (r) {
      out.push({ k: 'func:' + r[0], w: r[0], pos: '', ar: r[1], how: r[2], ex: r[3], em: '' });
    });
    return out;
  }
  function audioFor(key) { var f = (window.DATA_AUDIO || {})[key]; return f ? 'audio/w/' + f : ''; }
  function audioWord(key) { var f = (window.DATA_AUDIO || {})[key]; return f ? 'audio/w2/' + f : ''; }
  function speak(text, rate) {
    try {
      if (!window.speechSynthesis) { toast('This browser cannot speak'); return; }
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = rate || 0.95;
      var vs = window.speechSynthesis.getVoices().filter(function (v) { return /en[-_]/i.test(v.lang); });
      var pick = vs.filter(function (v) { return /US|United States|Google US|Samantha|Alex/i.test(v.name + ' ' + v.lang); })[0] || vs[0];
      if (pick) u.voice = pick;
      window.speechSynthesis.speak(u);
    } catch (e) { toast('Speech is not available'); }
  }
  var RECW = {};   // per-word recordings made by the learner (data URLs, this session)
  var FCPAL = [
    ['#eef7f4', '#cfe6df', '#0e7c6b', '#13211f', '#22322f'],
    ['#fdf3e7', '#f0dcc2', '#b45309', '#241d16', '#3b2f22'],
    ['#eef2fb', '#d3ddf3', '#2b4fa2', '#161d2b', '#28324a'],
    ['#f7eef8', '#e6d3ea', '#7a3b8f', '#221a26', '#372a3d'],
    ['#f0f7ee', '#d5e8d0', '#3f7a34', '#182418', '#2a3a27'],
    ['#fdf0f0', '#f2d3d3', '#a23b3b', '#251a1a', '#3d2a2a']
  ];
  function wordCard(n, it, done, idx) {
    var key = n + ':' + it.k;
    var revealed = !!S.revealed[key];
    var mine = RECW[it.k];
    var pal = FCPAL[(idx || 0) % FCPAL.length];
    var st = ' style="--fcbg:' + pal[0] + ';--fcbd:' + pal[1] + ';--fcin:' + pal[2] + ';--fcdk:' + pal[3] + ';--fcbddk:' + pal[4] + '"';
    var h = '<div class="wcard fc' + (done ? ' done' : '') + '"' + st + '>';
    h += '<div class="fctap" data-reveal="' + esc(key) + '">';
    if (revealed) {
      h += '<div class="fcmedia"><div class="emoji">' + (it.em || '·') + '</div></div>';
    }
    h += '<div class="w">' + esc(it.w) + (it.pos ? '<span class="pos">' + esc(it.pos) + '</span>' : '') + '</div>';
    if (revealed) {
      if (meaningLang() === 'ar' && it.ar) {
        h += '<div class="ar" lang="ar" dir="auto" style="text-align:center">' + esc(it.ar) + (it.how ? ' · <span class="muted" style="font-size:12.5px">' + esc(it.how) + '</span>' : '') + '</div>';
      } else if (it.how) {
        h += '<div class="ar" style="font-size:12.5px">' + esc(it.how) + '</div>';
      }
      var chips = '';
      if (it.syn) chips += '<span class="chip syn">Synonym: <bdi>' + esc(it.syn) + '</bdi></span>';
      if (it.ant) chips += '<span class="chip ant">Opposite: <bdi>' + esc(it.ant) + '</bdi></span>';
      if (chips) h += '<div class="chips">' + chips + '</div>';
      if (it.ex) h += '<div class="ex">' + esc(it.ex) + '</div>';
    } else {
      h += '<div class="fchint">Tap the card to see the meaning</div>';
    }
    h += '</div>';
    h += '<div class="acts">';
    h += '<button class="iconbtn" data-audio="' + esc(audioWord(it.k)) + '" data-speak="' + esc(it.w) + '">🔊 Word</button>';
    if (it.ex) h += '<button class="iconbtn" data-sentence="' + esc(audioFor(it.k)) + '" data-say="' + esc(it.ex) + '">🔊 Sentence</button>';
    h += '<button class="iconbtn" data-recword="' + esc(it.k) + '">🎙️ ' + (mine ? 'Record again' : 'Record me') + '</button>';
    if (mine) h += '<button class="iconbtn" data-playmine="' + esc(it.k) + '">▶ My voice</button>';
    h += '<button class="iconbtn' + (done ? ' on' : '') + '" data-done="' + esc(key) + '">' + (done ? '✓ Learned' : 'Mark as learned') + '</button>';
    h += '</div>';
    h += '</div>';
    return h;
  }
  function partWords(n) {
    var items = wordItems(n), per = 10, pages = Math.ceil(items.length / per);
    if (VIEW.page >= pages) VIEW.page = 0;
    var slice = items.slice(VIEW.page * per, VIEW.page * per + per);
    var h = '<h1 class="pt">Lesson words</h1>';
    h += '<p class="sub">' + PER.words + ' everyday words (A1–A2) + ' + PER.work + ' work words + ' + PER.func + ' function words. Every word has audio and an icon.</p>';
    h += '<div class="pager"><button data-page="' + (VIEW.page - 1) + '"' + (VIEW.page === 0 ? ' disabled' : '') + '>‹ Prev</button>';
    h += '<span class="num" dir="ltr">' + (VIEW.page + 1) + ' / ' + pages + '</span>';
    h += '<button data-page="' + (VIEW.page + 1) + '"' + (VIEW.page >= pages - 1 ? ' disabled' : '') + '>Next ›</button></div>';
    slice.forEach(function (it, i) { h += wordCard(n, it, !!S.words[n + ':' + it.k], i); });
    h += '<div class="pager"><button data-page="' + (VIEW.page - 1) + '"' + (VIEW.page === 0 ? ' disabled' : '') + '>‹ Prev</button>';
    h += '<span class="num" dir="ltr">' + (VIEW.page + 1) + ' / ' + pages + '</span>';
    h += '<button data-page="' + (VIEW.page + 1) + '"' + (VIEW.page >= pages - 1 ? ' disabled' : '') + '>Next ›</button></div>';
    h += '<button class="btn" data-go="quiz">Word quiz (' + XPMAX.quiz + ' XP)</button>';
    return h;
  }
  function renderQuiz(n) {
    var items = wordItems(n);
    if (!Q || Q.n !== n) {
      var qs = shuffle(items.slice()).slice(0, 10).map(function (it) {
        var opts = [it.w], guard = 0;
        var local = items.filter(function (x) { return x.w !== it.w; }).map(function (x) { return x.w; });
        while (opts.length < 4 && guard++ < 400) {
          var src = (local.length && guard < 200) ? local : DATA_WORDS.map(function (r) { return r[0]; });
          var c = src[Math.floor(Math.random() * src.length)];
          if (opts.indexOf(c) === -1) opts.push(c);
        }
        return { it: it, o: shuffle(opts), a: it.w };
      });
      Q = { n: n, qs: qs, i: 0, score: 0, wrong: [], locked: false };
    }
    if (Q.i >= Q.qs.length) {
      var sc = Q.score, tot = Q.qs.length;
      S.quiz[n] = { score: sc, total: tot };
      Q.wrong.forEach(addReview); save();
      addXp(n, 'quiz', Math.round(sc * XPMAX.quiz / tot));
      if (window.HOOKS && HOOKS.quiz) HOOKS.quiz({ day: n, score: sc, total: tot, wrong: Q.wrong.slice() });
      var h2 = '<h1 class="pt">Quiz result</h1><div class="qbox"><div class="score" dir="ltr">' + sc + ' / ' + tot + '</div>';
      h2 += '<p class="muted" style="text-align:center">' + (sc === tot ? 'Perfect score.' : sc >= tot * 0.7 ? 'Good, keep going.' : 'Review the words you missed.') + '</p>';
      h2 += '<button class="btn" data-go="part" data-part="words">Back to words</button>';
      if (Q.wrong.length) h2 += '<button class="btn ghost" data-go="review">Review (' + Q.wrong.length + ')</button>';
      h2 += '</div>';
      var q0 = Q; Q = null;
      return h2;
    }
    var q = Q.qs[Q.i];
    var h = '<h1 class="pt">Word quiz</h1><p class="sub">Question ' + (Q.i + 1) + ' of ' + Q.qs.length + ' · Correct ' + Q.score + '</p>';
    h += '<div class="qbox"><div class="muted" style="margin-bottom:6px">Choose the English word that means:</div>';
    h += '<div class="qt" style="font-size:20px">' + esc(q.it.ar) + '</div>';
    q.o.forEach(function (o) { h += '<button class="opt" data-opt="' + esc(o) + '">' + esc(o) + '</button>'; });
    h += '</div>';
    return h;
  }
  function addReview(it) {
    for (var i = 0; i < S.review.length; i++) if (S.review[i].k === it.k) return;
    S.review.push({ k: it.k, w: it.w, ar: it.ar, syn: it.syn || '', ant: it.ant || '', ex: it.ex || '' });
  }

  // ---------- book ----------
  function writingResult(n, text) {
    var b = lesson(n).book, t = String(text || '');
    var words = t.trim() ? t.trim().split(/\s+/).length : 0;
    var items = [{ label: 'At least ' + b.minWords + ' words', ok: words >= b.minWords, got: words + ' words' }];
    (b.check || []).forEach(function (c) {
      var res = Array.isArray(c.re) ? c.re : [c.re];
      var ok = res.every(function (re) { try { return new RegExp(re, 'i').test(t); } catch (e) { return false; } });
      items.push({ label: c.label, ok: ok });
    });
    var low = t.toLowerCase(), hit = [];
    wordItems(n).forEach(function (it) { if (it.w && low.indexOf(String(it.w).toLowerCase()) >= 0 && hit.length < 3) hit.push(it.w); });
    items.push({ label: 'Use a word from this lesson', ok: hit.length > 0, got: hit.join(', ') });
    var met = items.filter(function (x) { return x.ok; }).length;
    return { words: words, items: items, met: met, total: items.length, xp: words >= b.minWords ? Math.round(met * XPMAX.book / items.length) : 0 };
  }
  function partBook(n) {
    var L = lesson(n), b = L.book, h = '<h1 class="pt">' + esc(b.title) + '</h1>';
    if (b.kind === 'writing') {
      var saved = S.writing[n] || '';
      var res = writingResult(n, saved);
      h += '<p class="sub">From In the Workplace · ' + b.minWords + ' words minimum · ' + XPMAX.book + ' XP</p>';
      h += '<p class="credit">Task based on <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0.</p>';
      h += '<div class="card"><div class="ar" style="font-size:15px">' + esc(b.prompt) + '</div></div>';
      h += '<textarea id="wtxt" placeholder="Write here in English...">' + esc(saved) + '</textarea>';
      h += '<p class="muted" id="wcount">' + res.words + ' words</p>';
      h += '<button class="btn" data-savewrite="' + n + '">Save and check</button>';
      if (saved) {
        h += '<div class="card"><div class="muted" style="margin-bottom:6px">Checklist</div>';
        res.items.forEach(function (it) {
          h += '<div style="display:flex;gap:8px;padding:6px 0"><b style="color:' + (it.ok ? '#0e7c6b' : '#b45309') + '">' + (it.ok ? '✓' : '·') + '</b><span style="font-size:14px">' + esc(it.label) + (it.got ? ' <span class="muted">(' + esc(it.got) + ')</span>' : '') + '</span></div>';
        });
        h += '<p class="msg ' + (res.met === res.total ? 'ok' : '') + '">' + res.met + ' of ' + res.total + ' checks · ' + xpOf(n, 'book') + ' of ' + XPMAX.book + ' XP</p></div>';
      }
      return h;
    }
    var qs = b.qs || [], ans = (S.answers[n + ':book'] || {});
    if (b.kind === 'reading') {
      h += '<p class="sub">Reading from the book · ' + XPMAX.book + ' XP</p>';
      h += '<div class="passage">' + esc(b.text) + '</div>';
      h += '<p class="credit">Source: <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0.</p>';
    } else {
      h += '<p class="sub">Chapter vocabulary · ' + XPMAX.book + ' XP</p>';
      h += '<p class="credit">Source: <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0.</p>';
      (b.words || []).forEach(function (w) {
        h += '<div class="card" style="padding:10px 12px"><b dir="ltr" style="display:block;text-align:left">' + esc(w.w) + ' <span class="muted" style="font-size:12px">' + esc(w.pos) + '</span></b><div class="muted" style="font-size:13.5px;direction:ltr;text-align:left">' + esc(w.d) + '</div></div>';
      });
    }
    h += '<h1 class="pt" style="font-size:16px;margin-top:16px">Questions</h1>';
    qs.forEach(function (q, i) {
      var picked = ans[i], ok = picked === q.a;
      h += '<div class="qbox"><div class="qt" dir="ltr" style="text-align:left">' + (i + 1) + '. ' + esc(q.q) + '</div>';
      q.o.forEach(function (o) {
        var cls = picked == null ? '' : (o === q.a ? ' ok' : (o === picked ? ' no' : ''));
        h += '<button class="opt' + cls + '" data-bq="' + i + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
      });
      h += '</div>';
    });
    if (Object.keys(ans).length >= qs.length && qs.length) {
      var correct = 0; qs.forEach(function (q, i) { if (ans[i] === q.a) correct++; });
      h += '<p class="msg ok">All questions answered · correct ' + correct + ' of ' + qs.length + ' · earned ' + xpOf(n, 'book') + ' XP</p>';
      h += '<button class="btn ghost" data-retry="' + n + '">Try again</button>';
    }
    return h;
  }

  // ---------- listening ----------
  function listenQuestions(n) {
    var ids = (lesson(n).listen && lesson(n).listen.items) || [], out = [];
    (DATA_LISTEN.tracks || []).forEach(function (tr) {
      if (ids.indexOf(tr.id) < 0 || !tr.qs || !tr.qs.length) return;
      tr.qs.forEach(function (q) { out.push({ tr: tr, q: q, key: out.length }); });
    });
    return out;
  }
  function listenScore(n) {
    var qs = listenQuestions(n), ans = S.answers[n + ':listen'] || {}, c = 0, a = 0;
    qs.forEach(function (x) { if (ans[x.key] != null) a++; if (ans[x.key] === x.q.a) c++; });
    return { correct: c, total: qs.length, answered: a };
  }
  function partListening(n) {
    var L = lesson(n), h = '<h1 class="pt">Listening</h1>';
    var ids = (L.listen && L.listen.items) || [];
    var items = (DATA_LISTEN.tracks || []).filter(function (t) { return ids.indexOf(t.id) >= 0; });
    var qs = listenQuestions(n), sc = listenScore(n), ans = S.answers[n + ':listen'] || {};
    h += '<p class="sub">Listen twice, then answer the questions about the call. The ' + XPMAX.listening + ' XP comes from correct answers, not from pressing a button.</p>';
    if (!items.length) h += '<div class="empty">Audio file not found.</div>';
    items.forEach(function (tr, i) {
      var label = tr.kind === 'book' ? 'The book passage (practice, not scored)' : 'A call you will hear at work';
      h += '<div class="card"><div class="lbl2">' + (i + 1) + ' · ' + esc(label) + '</div>';
      h += '<div class="ar" style="margin:2px 0 8px">' + esc(tr.title) + '</div>';
      h += '<audio controls preload="metadata" src="' + esc(tr.file) + '"></audio>';
      if (tr.kind === 'book') h += '<p class="credit">Text: <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0, read aloud.</p>';
      h += '</div>';
    });
    if (!qs.length) { h += '<div class="empty">No comprehension questions for this lesson.</div>'; return h; }
    h += '<h1 class="pt" style="font-size:16px">Comprehension</h1>';
    qs.forEach(function (x, qi) {
      var picked = ans[x.key];
      h += '<div class="qbox"><div class="muted" style="margin-bottom:4px">Question ' + (qi + 1) + ' of ' + qs.length + '</div>';
      h += '<div class="qt" dir="ltr" style="text-align:left">' + esc(x.q.q) + '</div>';
      x.q.o.forEach(function (o) {
        var cls = picked == null ? '' : (o === x.q.a ? ' ok' : (o === picked ? ' no' : ''));
        h += '<button class="opt' + cls + '" data-lq="' + x.key + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
      });
      h += '</div>';
    });
    if (sc.answered >= sc.total) {
      h += '<p class="msg ' + (sc.correct === sc.total ? 'ok' : '') + '">Correct ' + sc.correct + ' of ' + sc.total + ' · earned ' + xpOf(n, 'listening') + ' of ' + XPMAX.listening + ' XP</p>';
      if (sc.correct < sc.total) h += '<button class="btn ghost" data-lretry="' + n + '">Listen again and retry</button>';
    } else {
      h += '<p class="muted">Answered ' + sc.answered + ' of ' + sc.total + '. All the questions count together.</p>';
    }
    return h;
  }

  // ---------- speaking ----------
  var REC = { mr: null, chunks: [], t0: 0, timer: null, sr: null, text: '' };
  var RECPLAY = {};
  var SPEAK_MIN_WORDS = 20, SPEAK_MIN_CONTENT = 10;
  var STOPW = { the: 1, and: 1, to: 1, a: 1, an: 1, of: 1, in: 1, is: 1, it: 1, you: 1, i: 1, that: 1, for: 1, on: 1, with: 1, my: 1, me: 1, we: 1, he: 1, she: 1, they: 1, this: 1, be: 1, are: 1, was: 1, were: 1, at: 1, so: 1, do: 1, does: 1, not: 1, have: 1, has: 1, but: 1, or: 1, if: 1, um: 1, uh: 1, er: 1, ah: 1, hmm: 1, mm: 1, like: 1, okay: 1, ok: 1, yeah: 1, just: 1, very: 1, really: 1, can: 1, will: 1, would: 1, about: 1, from: 1, there: 1, what: 1, when: 1, how: 1, am: 1, been: 1, them: 1, his: 1, her: 1, our: 1, your: 1, its: 1, all: 1, some: 1, any: 1, get: 1, got: 1, going: 1, up: 1, out: 1, then: 1, than: 1, too: 1, also: 1, because: 1, here: 1, now: 1, yes: 1, no: 1, one: 1, two: 1 };
  function speechStats(text) {
    var words = String(text || '').toLowerCase().match(/[a-z][a-z']*/g) || [];
    var content = words.filter(function (w) { return w.length > 2 && !STOPW[w]; });
    return { words: words.length, content: content.length };
  }
  function hasSpeechRecognition() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  function applySpeech(n, text, sec, typed) {
    var L = lesson(n), st = speechStats(text), cur = S.speaking[n] || {};
    var passes = (sec || cur.sec || 0) >= L.speak.minSec && st.words >= SPEAK_MIN_WORDS && st.content >= SPEAK_MIN_CONTENT;
    cur.sec = Math.max(sec || 0, cur.sec || 0);
    cur.at = todayISO();
    if (typed) cur.typed = text; else cur.text = text;
    if (passes) cur.passed = true;
    S.speaking[n] = cur;
    save();
    if (cur.passed) addXp(n, 'speaking', XPMAX.speaking);
    return { stats: st, passed: !!cur.passed, enough: passes };
  }
  function partSpeaking(n) {
    var L = lesson(n), s = S.speaking[n] || {}, h = '';
    h += '<h1 class="pt">Speaking</h1><p class="sub">Speak for at least ' + L.speak.minSec + ' seconds, in full sentences · ' + XPMAX.speaking + ' XP</p>';
    h += '<div class="card"><div class="ar" style="font-size:15px">' + esc(L.speak.prompt) + '</div></div>';
    h += '<div class="card"><div id="recstate" class="muted">Ready to record</div>';
    h += '<button class="btn" id="recbtn">🎙️ Start recording</button>';
    h += '<div id="rectrans" style="margin-top:10px"></div>';
    h += '<p class="muted" style="margin:10px 0 0;font-size:12.5px">A take counts when the words are real: at least ' + SPEAK_MIN_WORDS + ' words, ' + SPEAK_MIN_CONTENT + ' of them content words, and ' + L.speak.minSec + ' seconds of speech.</p></div>';
    if (s.text || s.typed) {
      var t = s.typed || s.text, st = speechStats(t);
      h += '<div class="card"><div class="muted" style="margin-bottom:4px">' + (s.typed ? 'What you typed' : 'What was heard') + ' · ' + (s.sec || 0) + ' seconds</div>';
      h += '<div style="direction:ltr;text-align:left">' + esc(t) + '</div>';
      h += '<p class="muted" style="margin:8px 0 0">' + st.words + ' words, ' + st.content + ' content words.</p>';
      h += '<p class="msg ' + (s.passed ? 'ok' : '') + '">' + (s.passed ? 'Counted ✓ ' + XPMAX.speaking + ' XP' : 'Not counted. You need ' + SPEAK_MIN_WORDS + ' words with ' + SPEAK_MIN_CONTENT + ' content words, and ' + L.speak.minSec + ' seconds.') + '</p></div>';
    }
    h += '<div class="card"><div class="muted" style="margin-bottom:6px">' + (hasSpeechRecognition() ? 'If the recording did not hear you, type what you said and check it:' : 'This browser cannot turn a recording into words, so type what you said. The check uses your typing, not the audio.') + '</div>';
    h += '<textarea id="sptext" dir="ltr" style="min-height:80px">' + esc(s.typed || '') + '</textarea>';
    h += '<button class="btn ghost" data-spcheck="' + n + '">Check what I said</button></div>';
    if (RECPLAY[n] || s.path) {
      h += '<div class="card"><div class="muted" style="margin-bottom:6px">Your last recording</div>';
      h += '<audio id="spaudio" controls preload="metadata"' + (RECPLAY[n] ? ' src="' + esc(RECPLAY[n]) + '"' : '') + '></audio>';
      h += '<p class="muted" id="spstore" style="margin:8px 0 0">' + (s.path ? 'Saved on your account.' : (s.stored === false ? 'Saved on this device only.' : '')) + '</p></div>';
    }
    return h;
  }

  // ---------- grammar ----------
  function partGrammar(n) {
    var L = lesson(n), g = DATA_GRAMMAR[L.grammar];
    var ans = (S.answers[n + ':gram'] || {});
    var h = '<h1 class="pt">Grammar</h1><p class="sub">Lesson rule · ' + XPMAX.grammar + ' XP</p>';
    h += '<div class="card"><div class="w" style="font-size:16px;direction:rtl;text-align:right">' + esc(g.t) + '</div>';
    h += '<p style="margin:8px 0 6px;font-size:14.5px">' + esc(g.s) + '</p><ul style="margin:0;padding-inline-start:18px;font-size:13.5px;color:#3c4a58">';
    g.ex.forEach(function (e) { h += '<li dir="ltr" style="text-align:left">' + esc(e) + '</li>'; });
    h += '</ul>';
    if (g.v) h += '<a class="iconbtn" style="display:inline-block;margin-top:8px;text-decoration:none" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=' + esc(g.v) + '">▶ Rule video</a>';
    h += '</div>';
    h += '<h1 class="pt" style="font-size:16px">Exercise</h1>';
    g.q.forEach(function (q, i) {
      var picked = ans[i];
      h += '<div class="qbox"><div class="qt" dir="ltr" style="text-align:left">' + (i + 1) + '. ' + esc(q.q) + '</div>';
      q.o.forEach(function (o) {
        var cls = picked == null ? '' : (o === q.a ? ' ok' : (o === picked ? ' no' : ''));
        h += '<button class="opt' + cls + '" data-gq="' + i + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
      });
      h += '</div>';
    });
    if (Object.keys(ans).length >= g.q.length) {
      var c = 0; g.q.forEach(function (q, i) { if (ans[i] === q.a) c++; });
      h += '<p class="msg ok">Correct ' + c + ' of ' + g.q.length + ' · ' + xpOf(n, 'grammar') + ' XP</p>';
      h += '<button class="btn ghost" data-gretry="' + n + '">Try again</button>';
    }
    return h;
  }

  // ---------- review / account ----------
  function viewReview() {
    var h = '<h1 class="pt">Review</h1>';
    if (!S.review.length) return h + '<div class="empty">No words yet. Any word you miss in a quiz shows up here.</div>';
    h += '<p class="sub">' + S.review.length + ' words</p>';
    S.review.forEach(function (it) {
      h += '<div class="wcard"><div class="wtop"><div class="wmain"><div class="w">' + esc(it.w) + '</div>' + (meaningLang() === 'ar' ? '<div class="ar" lang="ar" dir="auto" style="text-align:right">' + esc(it.ar) + '</div>' : '') + '';
      if (it.ex) h += '<div class="ex">' + esc(it.ex) + '</div>';
      h += '</div></div><div class="acts"><button class="iconbtn" data-speak="' + esc(it.w) + '">🔊</button><button class="iconbtn" data-rm="' + esc(it.k) + '">Remove ✓</button></div></div>';
    });
    return h;
  }
  function viewAccount() {
    var cur = meaningLang();
    var h = '<div id="accwrap"></div>';
    h += '<div class="card" style="margin-top:14px"><div class="muted" style="margin-bottom:8px">Word meanings</div>';
    h += '<div class="pager" style="gap:8px"><button data-mean="ar" class="' + (cur === 'ar' ? 'on' : '') + '">Arabic</button>';
    h += '<button data-mean="en" class="' + (cur === 'en' ? 'on' : '') + '">English</button></div>';
    h += '<p class="sub" style="margin:8px 0 0">The interface is English. This setting only changes the meaning line under each word.</p></div>';
    return h;
  }

  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  function playAudio(src, btn, onFail) {
    if (!src) { if (onFail) onFail(); return; }
    var a = new Audio();
    a.preload = 'auto';
    a.setAttribute('playsinline', '');
    var settled = false;
    function finish(ok) {
      if (settled) return;
      settled = true;
      if (btn) btn.classList.remove('busy');
      if (!ok && onFail) onFail();
    }
    a.addEventListener('ended', function () { finish(true); });
    a.addEventListener('error', function () { finish(false); });
    a.src = src;
    var p = a.play();
    if (p && p.catch) p.catch(function () { finish(false); });
    // if it is still loading after 9s, stop the spinner but do not fake a failure
    setTimeout(function () { if (!settled && a.readyState < 2) { if (btn) btn.classList.remove('busy'); } }, 9000);
  }
  function playWord(btn) {
    var src = btn.getAttribute('data-audio');
    btn.classList.add('busy');
    playAudio(src, btn, function () {
      var w = btn.getAttribute('data-speak');
      if (window.speechSynthesis) { speak(w, 0.9); toast('Word audio did not load, using the phone voice'); }
      else toast('Audio cannot play on this device');
    });
  }
  function playSentence(btn) {
    var src = btn.getAttribute('data-sentence');
    btn.classList.add('busy');
    playAudio(src, btn, function () {
      var ex = btn.getAttribute('data-say');
      if (window.speechSynthesis && ex) { speak(ex, 0.95); toast('Sentence audio did not load, using the phone voice'); }
      else toast('Audio cannot play on this device');
    });
  }

  var WMR = null;
  function recordWord(key) {
    if (!window.MediaRecorder) { toast('Recording is not available in this browser'); return; }
    if (WMR && WMR.state === 'recording') { WMR.stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Microphone permission needed'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var chunks = [], mr = new MediaRecorder(stream);
      WMR = mr;
      mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        var blob = new Blob(chunks, { type: chunks[0] && chunks[0].type || 'audio/webm' });
        RECW[key] = URL.createObjectURL(blob);
        toast('Recorded, tap My voice to hear it'); render();
      };
      mr.start();
      toast('Recording, tap Record me again to stop');
    }).catch(function () { toast('Microphone permission needed'); });
  }

  // ---------- wiring ----------
  var Q = null, EXAMRUN = null;
  function wire() {
    var m = el('main');
    m.querySelectorAll('audio[preload="metadata"]').forEach(function (a) {
      try { a.load(); } catch (e) {}   // without this the control sits at 0:00 until the user presses play
    });
    m.querySelectorAll('[data-go]').forEach(function (b) {
      b.onclick = function (e) {
        e.preventDefault();
        var t = b.getAttribute('data-go');
        if (t === 'home') go('home');
        else if (t === 'lesson') go('lesson', +(b.getAttribute('data-n') || VIEW.lesson));
        else if (t === 'part') { VIEW.part = b.getAttribute('data-part'); VIEW.page = 0; Q = null; if (VIEW.part === 'quiz') { VIEW.tab = 'lesson'; renderQuizView(); } else { VIEW.tab = 'lesson'; render(); } }
        else if (t === 'review') go('review');
        else if (t === 'board') go('board');
        else if (t === 'exam') { VIEW.exam = b.getAttribute('data-exam'); VIEW.tab = 'exam'; EXAMRUN = null; syncHash(); render(); window.scrollTo(0, 0); }
        else if (t === 'quiz') { VIEW.part = 'quiz'; renderQuizView(); }
      };
    });
    m.querySelectorAll('[data-exstart]').forEach(function (b) {
      b.onclick = function () {
        VIEW.tab = 'exam'; VIEW.exam = b.getAttribute('data-exstart');
        var lockN = examLockedBy(examById(VIEW.exam));
        if (lockN) { toast(examLockText(examById(VIEW.exam), lockN)); return; }
        var qs = examQuestions(examById(VIEW.exam));
        if (!qs.length) { toast('This exam has no questions yet'); return; }
        EXAMRUN = { id: VIEW.exam, qs: qs, ans: {}, i: 0 };
        syncHash(); render(); window.scrollTo(0, 0);
      };
    });
    m.querySelectorAll('[data-exopt]').forEach(function (b) {
      b.onclick = function () { EXAMRUN.ans[+b.getAttribute('data-exopt')] = b.getAttribute('data-val'); render(); };
    });
    m.querySelectorAll('[data-expage]').forEach(function (b) {
      b.onclick = function () { EXAMRUN.i = +b.getAttribute('data-expage'); render(); };
    });
    m.querySelectorAll('[data-exsubmit]').forEach(function (b) {
      b.onclick = function () {
        if (Object.keys(EXAMRUN.ans).length < EXAMRUN.qs.length) { toast('Answer all ' + EXAMRUN.qs.length + ' questions first'); return; }
        var id = EXAMRUN.id; VIEW.tab = 'exam'; VIEW.exam = id;
        var html = examResult(id);   // examResult reads the run, so it must still exist here
        EXAMRUN = null;
        el('main').innerHTML = html; wire();
      };
    });
    m.querySelectorAll('[data-mean]').forEach(function (b) {
      b.onclick = function () { setMeaningLang(b.getAttribute('data-mean')); };
    });
    m.querySelectorAll('[data-page]').forEach(function (b) {
      b.onclick = function () { VIEW.page = +b.getAttribute('data-page'); render(); };
    });
    m.querySelectorAll('[data-reveal]').forEach(function (c) {
      c.onclick = function () {
        var k = c.getAttribute('data-reveal');
        S.revealed[k] = S.revealed[k] ? 0 : 1;
        save(); render();
      };
    });
    m.querySelectorAll('[data-audio]').forEach(function (b) {
      b.onclick = function () { playWord(b); };
    });
    m.querySelectorAll('[data-speak]:not([data-audio])').forEach(function (b) {
      b.onclick = function () { speak(b.getAttribute('data-speak'), 0.9); };
    });
    m.querySelectorAll('[data-sentence]').forEach(function (b) {
      b.onclick = function () { playSentence(b); };
    });
    m.querySelectorAll('[data-recword]').forEach(function (b) {
      b.onclick = function () { recordWord(b.getAttribute('data-recword')); };
    });
    m.querySelectorAll('[data-playmine]').forEach(function (b) {
      b.onclick = function () {
        var u = RECW[b.getAttribute('data-playmine')];
        if (u) playAudio(u, b, function () { toast('Could not play your recording'); });
      };
    });
    m.querySelectorAll('[data-done]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-done');
        S.words[k] = S.words[k] ? 0 : 1; save();
        var n = +k.split(':')[0];
        var cnt = wordsDone(n);
        addXp(n, 'words', Math.min(XPMAX.words, cnt));
        if (window.HOOKS && HOOKS.done) HOOKS.done(n, k.split(':').slice(1).join(':'), !!S.words[k]);
        render();
      };
    });
    m.querySelectorAll('[data-opt]').forEach(function (b) {
      b.onclick = function () { answerQuiz(b); };
    });
    m.querySelectorAll('[data-bq]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.getAttribute('data-bq'), n = VIEW.lesson;
        if (!S.answers[n + ':book']) S.answers[n + ':book'] = {};
        if (S.answers[n + ':book'][i] != null) return;
        S.answers[n + ':book'][i] = b.getAttribute('data-val'); save();
        var qs = lesson(n).book.qs, ans = S.answers[n + ':book'];
        if (Object.keys(ans).length >= qs.length) {
          var c = 0; qs.forEach(function (q, k) { if (ans[k] === q.a) c++; });
          addXp(n, 'book', Math.round(c * XPMAX.book / qs.length));
        }
        render();
      };
    });
    m.querySelectorAll('[data-gq]').forEach(function (b) {
      b.onclick = function () {
        var i = +b.getAttribute('data-gq'), n = VIEW.lesson;
        if (!S.answers[n + ':gram']) S.answers[n + ':gram'] = {};
        if (S.answers[n + ':gram'][i] != null) return;
        S.answers[n + ':gram'][i] = b.getAttribute('data-val'); save();
        var qs = DATA_GRAMMAR[lesson(n).grammar].q, ans = S.answers[n + ':gram'];
        if (Object.keys(ans).length >= qs.length) {
          var c = 0; qs.forEach(function (q, k) { if (ans[k] === q.a) c++; });
          addXp(n, 'grammar', Math.round(c * XPMAX.grammar / qs.length));
        }
        render();
      };
    });
    m.querySelectorAll('[data-retry]').forEach(function (b) { b.onclick = function () { var n = +b.getAttribute('data-retry'); delete S.answers[n + ':book']; save(); render(); }; });
    m.querySelectorAll('[data-gretry]').forEach(function (b) { b.onclick = function () { var n = +b.getAttribute('data-gretry'); delete S.answers[n + ':gram']; save(); render(); }; });
    var w = el('wtxt');
    if (w) {
      w.oninput = function () { el('wcount').textContent = (w.value.trim() ? w.value.trim().split(/\s+/).length : 0) + ' words'; };
    }
    var sw = m.querySelector('[data-savewrite]');
    if (sw) sw.onclick = function () {
      var n = +sw.getAttribute('data-savewrite'), t = el('wtxt').value.trim();
      S.writing[n] = t; save();
      var res = writingResult(n, t);
      if (res.xp > 0) addXp(n, 'book', res.xp);
      if (res.words < lesson(n).book.minWords) toast('Need ' + lesson(n).book.minWords + ' words (' + res.words + ')');
      else toast(res.met + ' of ' + res.total + ' checks');
      if (window.HOOKS && HOOKS.submit) HOOKS.submit(n, 'writing', t, res.words);
      render();
    };
    var ld = m.querySelector('[data-listendone]');
    if (ld) ld.onclick = function () { render(); };
    m.querySelectorAll('[data-lq]').forEach(function (b) {
      b.onclick = function () {
        var key = +b.getAttribute('data-lq'), n = VIEW.lesson;
        if (!S.answers[n + ':listen']) S.answers[n + ':listen'] = {};
        if (S.answers[n + ':listen'][key] != null) return;
        S.answers[n + ':listen'][key] = b.getAttribute('data-val'); save();
        var sc = listenScore(n);
        if (sc.answered >= sc.total) addXp(n, 'listening', Math.round(sc.correct * XPMAX.listening / sc.total));
        render();
      };
    });
    m.querySelectorAll('[data-lretry]').forEach(function (b) {
      b.onclick = function () { var n = +b.getAttribute('data-lretry'); delete S.answers[n + ':listen']; save(); render(); };
    });
    m.querySelectorAll('[data-spcheck]').forEach(function (b) {
      b.onclick = function () {
        var n = +b.getAttribute('data-spcheck');
        var txt = ((el('sptext') || {}).value || '').trim();
        var cur = S.speaking[n] || {};
        if (!cur.sec) { toast('Record first: the check needs a recording of ' + lesson(n).speak.minSec + ' seconds'); return; }
        if (!txt) { toast('Type what you said first'); return; }
        var r = applySpeech(n, txt, cur.sec, true);
        toast(r.enough ? 'Counted ✓' : r.stats.words + ' words, ' + r.stats.content + ' content words');
        render();
      };
    });
    var rm = m.querySelectorAll('[data-rm]');
    rm.forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-rm');
        S.review = S.review.filter(function (r) { return r.k !== k; }); save();
        if (window.HOOKS && HOOKS.reviewRemove) HOOKS.reviewRemove(k);
        render();
      };
    });
    var rb = el('recbtn');
    if (rb) rb.onclick = function () { toggleRec(VIEW.lesson); };
  }
  function renderQuizView() { el('main').innerHTML = renderQuiz(VIEW.lesson); wireQuizOpts(); }
  function wireQuizOpts() {
    var m = el('main');
    m.querySelectorAll('[data-opt]').forEach(function (b) { b.onclick = function () { answerQuiz(b); }; });
    m.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function (e) { e.preventDefault(); var t = b.getAttribute('data-go'); if (t === 'part') { VIEW.part = b.getAttribute('data-part'); render(); } else if (t === 'review') go('review'); }; });
  }
  function answerQuiz(btn) {
    if (!Q || Q.locked) return;
    Q.locked = true;
    var q = Q.qs[Q.i], picked = btn.getAttribute('data-opt'), ok = picked === q.a;
    if (ok) { Q.score++; btn.classList.add('ok'); } else {
      btn.classList.add('no');
      document.querySelectorAll('.opt').forEach(function (b) { if (b.getAttribute('data-opt') === q.a) b.classList.add('ok'); });
      Q.wrong.push(q.it);
    }
    setTimeout(function () { Q.locked = false; Q.i++; renderQuizView(); }, ok ? 420 : 1000);
  }

  // ---------- recorder ----------
  function toggleRec(n) {
    var btn = el('recbtn'), st = el('recstate'), box = el('rectrans');
    if (REC.mr && REC.mr.state === 'recording') { stopRec(n); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Recording is not available in this browser'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      REC.chunks = []; REC.text = '';
      var mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '' });
      mr.ondataavailable = function (e) { if (e.data && e.data.size) REC.chunks.push(e.data); };
      mr.start(); REC.mr = mr; REC.t0 = Date.now();
      btn.textContent = '⏹ Stop recording'; btn.classList.add('ghost');
      st.innerHTML = '<span class="recdot"></span> recording… <b id="recsec">0</b> seconds';
      REC.timer = setInterval(function () { var s = Math.floor((Date.now() - REC.t0) / 1000); var e = el('recsec'); if (e) e.textContent = s; }, 500);
      try {
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SR) {
          var sr = new SR(); sr.lang = 'en-US'; sr.continuous = true; sr.interimResults = true;
          sr.onresult = function (ev) {
            var t = '';
            for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript + ' ';
            REC.text = t.trim();
            if (box) box.innerHTML = '<div class="muted" style="margin-bottom:4px">What was heard:</div><div style="direction:ltr;text-align:left">' + esc(REC.text) + '</div>';
          };
          sr.onerror = function () {};
          sr.start(); REC.sr = sr;
        }
      } catch (e) {}
    }).catch(function () { toast('Microphone permission needed'); });
  }
  function stopRec(n) {
    var btn = el('recbtn');
    clearInterval(REC.timer);
    var sec = Math.round((Date.now() - REC.t0) / 1000);
    var mr = REC.mr;
    if (!mr) return;
    mr.onstop = function () {
      var blob = new Blob(REC.chunks, { type: (REC.chunks[0] && REC.chunks[0].type) || 'audio/webm' });
      var text = REC.text || '';
      RECPLAY[n] = URL.createObjectURL(blob);
      var rec = S.speaking[n] || {};
      rec.sec = Math.max(sec, rec.sec || 0);
      rec.at = todayISO();
      rec.path = null;
      S.speaking[n] = rec;
      if (text) applySpeech(n, text, sec, false); else save();
      render();
      if (window.HOOKS && HOOKS.audio) {
        HOOKS.audio(n, blob).then(function (path) {
          var cur = S.speaking[n] || {};
          cur.path = path || null; cur.stored = !!path;
          S.speaking[n] = cur; save(); render();
        }).catch(function () {
          var c = S.speaking[n] || {}; c.stored = false; S.speaking[n] = c; save(); render();
        });
      } else {
        var c2 = S.speaking[n] || {}; c2.stored = false; S.speaking[n] = c2; save(); render();
      }
      mr.stream.getTracks().forEach(function (t) { t.stop(); });
    };
    try { mr.stop(); } catch (e) {}
    if (REC.sr) { try { REC.sr.stop(); } catch (e) {} }
    REC.mr = null;
    if (btn) btn.textContent = '🎙️ Start recording';
  }

  // ---------- restore from the account ----------
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function mergeMax(a, b) {
    var out = {};
    [a || {}, b || {}].forEach(function (src) {
      for (var n in src) {
        var s = src[n];
        if (!s || typeof s !== 'object') continue;
        out[n] = out[n] || {};
        for (var p in s) out[n][p] = Math.max(num(out[n][p]), num(s[p]));
      }
    });
    return out;
  }
  function mergeFlags(a, b) {
    var out = {};
    [a || {}, b || {}].forEach(function (src) { for (var k in src) if (src[k]) out[k] = 1; });
    return out;
  }
  function applyRemote(remote) {
    if (!remote || typeof remote !== 'object') return false;
    var r = remote, k;
    S.xp = mergeMax(S.xp, r.xp);
    S.xpBonus = mergeFlags(S.xpBonus, r.xpBonus);
    S.words = mergeFlags(S.words, r.words);
    S.revealed = mergeFlags(S.revealed, r.revealed);
    S.answers = S.answers || {};
    for (k in (r.answers || {})) if (!S.answers[k]) S.answers[k] = r.answers[k];
    S.quiz = S.quiz || {};
    for (k in (r.quiz || {})) {
      var q = r.quiz[k] || {}, mine = S.quiz[k];
      if (!mine || (num(q.score) / Math.max(1, num(q.total))) > (num(mine.score) / Math.max(1, num(mine.total)))) S.quiz[k] = q;
    }
    S.writing = S.writing || {};
    for (k in (r.writing || {})) if (!S.writing[k] || String(r.writing[k]).length > String(S.writing[k]).length) S.writing[k] = r.writing[k];
    S.speaking = S.speaking || {};
    for (k in (r.speaking || {})) {
      var rs = r.speaking[k] || {}, ms = S.speaking[k];
      if (!ms) { S.speaking[k] = rs; continue; }
      ms.sec = Math.max(num(ms.sec), num(rs.sec));
      if (!ms.text && rs.text) ms.text = rs.text;
      if (!ms.typed && rs.typed) ms.typed = rs.typed;
      if (!ms.path && rs.path) ms.path = rs.path;
      if (rs.passed) ms.passed = true;
    }
    S.exams = S.exams || {};
    for (k in (r.exams || {})) {
      var re = r.exams[k] || {}, me = S.exams[k];
      if (!me) { S.exams[k] = re; continue; }
      me.passed = !!(me.passed || re.passed);
      if (num(re.score) > num(me.score)) me.score = re.score;
      me.total = Math.max(num(me.total), num(re.total));
    }
    S.units = S.units || {};
    for (k in (r.units || {})) {
      var ru = r.units[k] || {}, mu = S.units[k];
      if (!mu) { S.units[k] = ru; continue; }
      mu.done = mergeFlags(mu.done, ru.done);
      // Reading and assessment keep one flat answers map, {answers: {qid: value}}.
      // Grammar and listening nest one map per section. Running reading and
      // assessment through the nested loop dropped the other device's answers
      // and left a stray empty answers object inside the map, so the unit could
      // look complete until the next answer recomputed its XP.
      ['reading', 'assessment'].forEach(function (part) {
        var rp = ru[part]; if (!rp || !rp.answers) return;
        mu[part] = mu[part] || {};
        var mine = mu[part].answers = mu[part].answers || {};
        for (var stray in mine) {
          var sv = mine[stray];
          if (sv && typeof sv === 'object' && !Array.isArray(sv) && !Object.keys(sv).length) delete mine[stray];
        }
        for (var aq in rp.answers) if (mine[aq] == null) mine[aq] = rp.answers[aq];
      });
      ['grammar', 'listening'].forEach(function (part) {
        var rp = ru[part]; if (!rp) return;
        mu[part] = mu[part] || {};
        for (var key in rp) {
          var rsec = rp[key] || {}, msec = mu[part][key];
          if (!msec) { mu[part][key] = rsec; continue; }
          msec.answers = msec.answers || {};
          for (var gq in (rsec.answers || {})) if (msec.answers[gq] == null) msec.answers[gq] = rsec.answers[gq];
        }
      });
      if (ru.writing && ru.writing.text && (!mu.writing || String(ru.writing.text).length > String(mu.writing.text || '').length)) mu.writing = ru.writing;
      if (ru.speaking) {
        mu.speaking = mu.speaking || {};
        for (var sk in ru.speaking) {
          var rs2 = ru.speaking[sk] || {}, ms2 = mu.speaking[sk];
          if (!ms2) { mu.speaking[sk] = rs2; continue; }
          ms2.sec = Math.max(num(ms2.sec), num(rs2.sec));
          if (!ms2.typed && rs2.typed) ms2.typed = rs2.typed;
          if (!ms2.text && rs2.text) ms2.text = rs2.text;
          if (!ms2.path && rs2.path) ms2.path = rs2.path;
          if (rs2.passed) ms2.passed = true;
        }
      }
    }
    S.review = S.review || [];
    var seenK = {};
    S.review.forEach(function (it) { if (it && it.k) seenK[it.k] = 1; });
    (r.review || []).forEach(function (it) { if (it && it.k && !seenK[it.k]) { seenK[it.k] = 1; S.review.push(it); } });
    if (r.start && (!S.start || r.start < S.start)) S.start = r.start;
    save(); paintXp();
    return true;
  }
  function applyLegacy(d) {
    if (!d) return false;
    var changed = false, k, n;
    (d.progress || []).forEach(function (p) {
      if (!p || p.day == null || !p.item_key) return;
      var key = p.day + ':' + p.item_key;
      if (!S.words[key]) { S.words[key] = 1; changed = true; }
    });
    var counts = {};
    for (k in S.words) if (S.words[k]) { n = +String(k).split(':')[0]; if (n) counts[n] = (counts[n] || 0) + 1; }
    for (n in counts) {
      var target = Math.min(XPMAX.words, counts[n]);
      if (xpOf(+n, 'words') < target) { if (!S.xp[n]) S.xp[n] = {}; S.xp[n].words = target; changed = true; }
    }
    (d.quiz || []).forEach(function (q) {
      if (!q || !q.total) return;
      var cur = S.quiz[q.day];
      if (!cur || (q.score / q.total) > (cur.score / cur.total)) S.quiz[q.day] = { score: q.score, total: q.total };
      var t = Math.round(q.score * XPMAX.quiz / q.total);
      if (xpOf(q.day, 'quiz') < t) { if (!S.xp[q.day]) S.xp[q.day] = {}; S.xp[q.day].quiz = t; changed = true; }
    });
    (d.exams || []).forEach(function (e) {
      if (!e || !e.exam) return;
      var cur = S.exams[e.exam];
      if (!cur) S.exams[e.exam] = { score: num(e.score), total: num(e.total), passed: !!e.passed };
      else {
        if (num(e.score) > num(cur.score)) cur.score = e.score;
        cur.total = Math.max(num(cur.total), num(e.total));
        if (e.passed) cur.passed = true;
      }
      if (e.passed) { S.xpBonus = S.xpBonus || {}; S.xpBonus[e.exam] = 1; }
      changed = true;
    });
    (d.review || []).forEach(function (x) {
      if (!x || !x.item_key) return;
      for (var i = 0; i < S.review.length; i++) if (S.review[i].k === x.item_key) return;
      S.review.push({ k: x.item_key, w: x.word, ar: x.ar || '', syn: x.syn || '', ant: x.ant || '', ex: x.ex || '' });
      changed = true;
    });
    (d.subs || []).forEach(function (s) {
      if (!s) return;
      if (s.kind === 'writing' && s.body && !S.writing[s.lesson]) { S.writing[s.lesson] = s.body; changed = true; }
      if (s.kind === 'speaking' && s.body) {
        var sp = S.speaking[s.lesson] || {};
        if (!sp.text && !sp.typed) sp.text = s.body;
        sp.sec = Math.max(num(sp.sec), num(s.amount));
        S.speaking[s.lesson] = sp;
        changed = true;
      }
    });
    if (changed) { save(); paintXp(); }
    return changed;
  }

  // ---------- boot ----------
  Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
    b.onclick = function () {
      var t = b.getAttribute('data-tab');
      if (t === 'lesson') { go('lesson', VIEW.lesson || 1); return; }
      go(t);
    };
  });
  if (window.HOOKS && HOOKS.done === undefined) window.HOOKS = window.HOOKS || {};
  window.APP = {
    toast: toast,
    render: render,
    paintAccount: function () { if (window.AUTH_PAINT) window.AUTH_PAINT(); },
    totalXp: totalXp,
    lessonXp: lessonXp,
    passed: passed,
    lessons: function () { return DATA_LESSONS.length; },
    getState: function () { return S; },
    applyRemote: applyRemote,
    applyLegacy: applyLegacy,
    ownerId: function () { return S.owner || null; },
    saveNow: function () { save(); },
    paintXpNow: function () { paintXp(); },
    setOwner: function (id) { S.owner = id || null; save(); },
    resetLocal: function (id) {
      S = { revealed: {}, exams: {}, xpBonus: {}, v: 2, start: todayISO(), xp: {}, words: {}, answers: {}, quiz: {}, review: [], writing: {}, speaking: {}, grammar: {}, book: {}, listen: {}, owner: id || null };
      save(); paintXp();
    }
  };
  VIEW.lesson = 1;
  applyTheme(theme());
  var tb = el('themebtn');
  if (tb) tb.onclick = function () { var current = theme(); applyTheme(current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system'); };
  if (window.matchMedia) { var systemTheme = window.matchMedia('(prefers-color-scheme: dark)'); var onSystemTheme = function () { if (theme() === 'system') applyTheme('system'); }; if (systemTheme.addEventListener) systemTheme.addEventListener('change', onSystemTheme); else if (systemTheme.addListener) systemTheme.addListener(onSystemTheme); }
  var fab = el('fab'), sheet = el('sheet'), fbMode = 'suggestion';
  function openSheet() { if (!sheet) return; sheet.hidden = false; var t = el('fbtext'); if (t) t.focus(); }
  function closeSheet() { if (!sheet) return; sheet.hidden = true; if (fab) fab.focus(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet && !sheet.hidden) closeSheet(); });
  if (fab) fab.onclick = openSheet;
  if (sheet) {
    sheet.querySelectorAll('[data-fb]').forEach(function (b) {
      b.onclick = function () {
        fbMode = b.getAttribute('data-fb');
        sheet.querySelectorAll('[data-fb]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      };
    });
    el('fbcancel').onclick = closeSheet;
    el('fbsend').onclick = function () {
      var t = (el('fbtext').value || '').trim();
      if (t.length < 4) { toast('Write a little more first'); return; }
      if (window.HOOKS && HOOKS.feedback) HOOKS.feedback(fbMode, t);
      else toast('Saved on this device only');
      el('fbtext').value = ''; closeSheet(); toast('Thank you, sent');
    };
  }
  var BOOTED = false;
  function boot() { if (BOOTED) return; BOOTED = true; if (!fromHash()) render(); }
  var waits = [];
  if (window.AUTH_READY && typeof window.AUTH_READY.then === 'function') waits.push(window.AUTH_READY);
  if (window.UNITS_READY && typeof window.UNITS_READY.then === 'function') waits.push(window.UNITS_READY);
  if (waits.length) {
    Promise.all(waits).then(boot, boot);
    setTimeout(boot, 3500);
  } else boot();
  window.addEventListener('hashchange', function () { fromHash(); });

  // ---------- opening splash ----------
  (function () {
    var sp = el('splash');
    function done() {
      if (!sp || sp._done) return;
      sp._done = true;
      sp.classList.add('out');
      setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 420);
      window.dispatchEvent(new Event('splash:done'));
    }
    if (!sp) { setTimeout(function () { window.dispatchEvent(new Event('splash:done')); }, 0); return; }
    sp.addEventListener('click', done);
    sp.addEventListener('touchstart', done, { passive: true });
    setTimeout(done, 1650);
  })();

})();
