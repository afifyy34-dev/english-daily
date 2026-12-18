(function () {
  'use strict';
  var LS = 'engdaily.v2';
  var MEAN_KEY = 'engdaily.mean';
  function meaningLang() { try { return localStorage.getItem(MEAN_KEY) || 'ar'; } catch (e) { return 'ar'; } }
  function setMeaningLang(v) { try { localStorage.setItem(MEAN_KEY, v); } catch (e) {} render(); }
  var PER = { words: 40, work: 10, func: 5 };
  var XPMAX = { words: 55, quiz: 15, book: 20, listening: 15, speaking: 15, grammar: 15 };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) {}
    if (!s || s.v !== 2) s = { revealed: {}, v: 2, start: todayISO(), xp: {}, words: {}, answers: {}, quiz: {}, review: [], writing: {}, speaking: {}, grammar: {}, book: {}, listen: {} };
    return s;
  }
  var S = load();
  if (!S.revealed) S.revealed = {};
  function save() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }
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
  function lessonXp(n) { var t = 0; for (var k in XPMAX) t += xpOf(n, k); return t; }
  function lessonMax(n) { var L = lesson(n); return XPMAX.words + XPMAX.quiz + XPMAX.book + XPMAX.listening + XPMAX.speaking + XPMAX.grammar; }
  function passMark(n) { return Math.ceil(lessonMax(n) * 0.8); }
  function passed(n) { return lessonXp(n) >= passMark(n); }
  function unlocked(n) { return n === 1 || passed(n - 1); }
  function totalXp() { var t = 0; for (var k in S.xp) t += lessonXp(+k); return t; }
  function paintXp() { var p = el('xppill'); if (p) p.textContent = totalXp() + ' XP'; }

  // ---------- routing ----------
  var VIEW = { tab: 'home', lesson: null, part: null, page: 0 };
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
    else if (VIEW.tab === 'account') m.innerHTML = viewAccount();
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === VIEW.tab);
    });
    paintXp(); wire();
    if (VIEW.tab === 'account' && window.AUTH_PAINT) window.AUTH_PAINT();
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
  function viewHome() {
    var cur = currentLesson(), passedN = 0;
    for (var i = 1; i <= DATA_LESSONS.length; i++) if (passed(i)) passedN++;
    var h = '<div class="hero"><div class="lbl">Total XP</div>';
    h += '<div class="big"><bdi>' + totalXp() + '</bdi> <small>XP</small></div>';
    h += '<div class="bar"><i style="width:' + Math.round(passedN * 100 / DATA_LESSONS.length) + '%"></i></div>';
    h += '<div class="row"><span class="chip2"><bdi>' + passedN + '</bdi> of <bdi>' + DATA_LESSONS.length + '</bdi> lessons passed</span>';
    h += '<span class="chip2">Current lesson: <bdi>' + cur + '</bdi></span>';
    h += '<button data-go="lesson" data-n="' + cur + '">Continue ›</button></div></div>';
    h += '<h1 class="pt" style="font-size:17px">Chapters and lessons</h1><p class="sub">Five chapters in order. Each lesson unlocks when you pass the one before it.</p>';
    var chapters = {}, order = [];
    DATA_LESSONS.forEach(function (L) { if (!chapters[L.ch]) { chapters[L.ch] = []; order.push(L.ch); } chapters[L.ch].push(L); });
    order.forEach(function (c) {
      h += '<div class="chap"><div class="hd"><div class="no">' + c + '</div><b>' + esc(chapters[c][0].chName) + '</b></div>';
      chapters[c].forEach(function (L) {
        var open = unlocked(L.n), pct = Math.round(lessonXp(L.n) * 100 / lessonMax(L.n));
        h += '<a class="les' + (open ? '' : ' locked') + (passed(L.n) ? ' pass' : '') + '" data-go="lesson" data-n="' + L.n + '">';
        h += ring(pct, open ? pct + '%' : '');
        h += '<span class="ttl">' + esc(L.title) + '<small>' + (passed(L.n) ? 'Passed ✓' : open ? 'Open · <bdi>' + lessonXp(L.n) + '/' + passMark(L.n) + '</bdi> XP' : 'Locked') + '</small></span>';
        h += open ? '<span class="lock">›</span>' : '<span class="lock" style="font-size:12px;color:#c3bdb1">Locked</span>';
        h += '</a>';
      });
      h += '</div>';
    });
    return h;
  }

  // ---------- lesson ----------
  function partRow(L, key, icon, title, sub, xp, max, done) {
    return '<div class="part' + (done ? ' done' : '') + '" data-go="part" data-part="' + key + '">' +
      '<div class="ic">' + icon + '</div><div class="tt"><b>' + title + '</b><small>' + sub + '</small></div>' +
      '<div class="xp' + (xp ? '' : ' zero') + '">' + xp + '/' + max + '</div><span class="lock">›</span></div>';
  }
  function viewLesson() {
    var n = VIEW.lesson, L = lesson(n);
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
    var n = VIEW.lesson, L = lesson(n), p = VIEW.part;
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
  function wordCard(n, it, done) {
    var key = n + ':' + it.k;
    var revealed = !!S.revealed[key];
    var mine = RECW[it.k];
    var h = '<div class="wcard fc' + (done ? ' done' : '') + '">';
    h += '<div class="fctap" data-reveal="' + esc(key) + '">';
    if (revealed) {
      h += '<div class="fcmedia"><div class="emoji">' + (it.em || '·') + '</div></div>';
    }
    h += '<div class="w">' + esc(it.w) + (it.pos ? '<span class="pos">' + esc(it.pos) + '</span>' : '') + '</div>';
    if (revealed) {
      if (meaningLang() === 'ar' && it.ar) {
        h += '<div class="ar" dir="rtl" style="text-align:center">' + esc(it.ar) + (it.how ? ' · <span class="muted" style="font-size:12.5px">' + esc(it.how) + '</span>' : '') + '</div>';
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
    h += '<p class="sub">' + PER.words + ' Cambridge words + ' + PER.work + ' work words + ' + PER.func + ' function words. Every word has audio and an icon.</p>';
    h += '<div class="pager"><button data-page="' + (VIEW.page - 1) + '"' + (VIEW.page === 0 ? ' disabled' : '') + '>‹ Prev</button>';
    h += '<span class="num" dir="ltr">' + (VIEW.page + 1) + ' / ' + pages + '</span>';
    h += '<button data-page="' + (VIEW.page + 1) + '"' + (VIEW.page >= pages - 1 ? ' disabled' : '') + '>Next ›</button></div>';
    slice.forEach(function (it) { h += wordCard(n, it, !!S.words[n + ':' + it.k]); });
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
  function partBook(n) {
    var L = lesson(n), b = L.book, h = '<h1 class="pt">' + esc(b.title) + '</h1>';
    if (b.kind === 'writing') {
      var saved = S.writing[n] || '';
      h += '<p class="sub">From In the Workplace · ' + b.minWords + ' words minimum · ' + XPMAX.book + ' XP</p>';
      h += '<p class="credit">Task based on <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0.</p>';
      h += '<div class="card"><div class="ar" style="font-size:15px">' + esc(b.prompt) + '</div></div>';
      h += '<textarea id="wtxt" placeholder="Write here in English...">' + esc(saved) + '</textarea>';
      h += '<p class="muted" id="wcount">' + (saved ? saved.trim().split(/\s+/).length : 0) + ' words</p>';
      h += '<button class="btn" data-savewrite="' + n + '">Save</button>';
      if (xpOf(n, 'book') >= XPMAX.book) h += '<p class="msg ok">Saved and XP counted ✓</p>';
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
  function partListening(n) {
    var L = lesson(n), h = '<h1 class="pt">Listening</h1>';
    var ids = (L.listen && L.listen.items) || [];
    var items = (DATA_LISTEN.tracks || []).filter(function (t) { return ids.indexOf(t.id) >= 0; });
    h += '<p class="sub">Two recordings: a phone call you will recognise, then the book passage. Listen twice, then write what you caught · ' + XPMAX.listening + ' XP</p>';
    if (!items.length) h += '<div class="empty">Audio file not found.</div>';
    items.forEach(function (tr, i) {
      var label = tr.kind === 'book' ? 'The book passage' : 'A call you will hear at work';
      h += '<div class="card"><div class="lbl2">' + (i + 1) + ' · ' + esc(label) + '</div>';
      h += '<div class="ar" style="margin:2px 0 8px">' + esc(tr.title) + '</div>';
      h += '<audio controls preload="metadata" src="' + esc(tr.file) + '"></audio>';
      if (tr.kind === 'book') h += '<p class="credit">Text: <b>In the Workplace</b>, Bow Valley College, CC BY-SA 4.0, read aloud.</p>';
      h += '</div>';
    });
    h += '<div class="card"><div class="ar" style="margin-bottom:6px">Write 3 phrases you heard</div><textarea id="lnotes" style="min-height:90px">' + esc((S.listen[n] && S.listen[n].notes) || '') + '</textarea></div>';
    h += '<button class="btn" data-listendone="' + n + '">Listening done</button>';
    if (xpOf(n, 'listening') >= XPMAX.listening) h += '<p class="msg ok">Counted ✓</p>';
    return h;
  }

  // ---------- speaking ----------
  var REC = { mr: null, chunks: [], t0: 0, timer: null, sr: null, text: '' };
  function partSpeaking(n) {
    var L = lesson(n), s = S.speaking[n] || {};
    var h = '<h1 class="pt">Speaking</h1><p class="sub">Record at least ' + L.speak.minSec + ' seconds minimum · ' + XPMAX.speaking + ' XP</p>';
    h += '<div class="card"><div class="ar" style="font-size:15px">' + esc(L.speak.prompt) + '</div></div>';
    h += '<div class="card"><div id="recstate" class="muted">Ready to record</div>';
    h += '<button class="btn" id="recbtn">🎙️ Start recording</button>';
    h += '<div id="rectrans" style="margin-top:10px"></div>';
    h += '</div>';
    if (s.text) h += '<div class="card"><div class="muted" style="margin-bottom:4px">Last take · ' + (s.sec || 0) + ' seconds</div><div style="direction:ltr;text-align:left">' + esc(s.text) + '</div></div>';
    if (s.audio) h += '<div class="card"><audio controls src="' + s.audio + '"></audio></div>';
    if (xpOf(n, 'speaking') >= XPMAX.speaking) h += '<p class="msg ok">Counted ✓</p>';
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
      h += '<div class="wcard"><div class="wtop"><div class="wmain"><div class="w">' + esc(it.w) + '</div>' + (meaningLang() === 'ar' ? '<div class="ar" dir="rtl" style="text-align:right">' + esc(it.ar) + '</div>' : '') + '';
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
        var fr = new FileReader();
        fr.onload = function () { RECW[key] = fr.result; toast('Recorded, tap My voice to hear it'); render(); };
        fr.readAsDataURL(blob);
      };
      mr.start();
      toast('Recording, tap Record me again to stop');
    }).catch(function () { toast('Microphone permission needed'); });
  }

  // ---------- wiring ----------
  var Q = null;
  function wire() {
    var m = el('main');
    m.querySelectorAll('[data-go]').forEach(function (b) {
      b.onclick = function (e) {
        e.preventDefault();
        var t = b.getAttribute('data-go');
        if (t === 'home') go('home');
        else if (t === 'lesson') go('lesson', +(b.getAttribute('data-n') || VIEW.lesson));
        else if (t === 'part') { VIEW.part = b.getAttribute('data-part'); VIEW.page = 0; Q = null; if (VIEW.part === 'quiz') { VIEW.tab = 'lesson'; renderQuizView(); } else { VIEW.tab = 'lesson'; render(); } }
        else if (t === 'review') go('review');
        else if (t === 'quiz') { VIEW.part = 'quiz'; renderQuizView(); }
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
          addXp(n, 'book', 10 + Math.round(c * 10 / qs.length));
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
          addXp(n, 'grammar', 5 + Math.round(c * 10 / qs.length));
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
      var wc = t ? t.split(/\s+/).length : 0;
      S.writing[n] = t; save();
      if (wc >= lesson(n).book.minWords) { addXp(n, 'book', XPMAX.book); toast('Saved ✓'); }
      else toast('Need ' + lesson(n).book.minWords + ' words (' + wc + ')');
      if (window.HOOKS && HOOKS.submit) HOOKS.submit(n, 'writing', t, wc);
      render();
    };
    var ld = m.querySelector('[data-listendone]');
    if (ld) ld.onclick = function () {
      var n = +ld.getAttribute('data-listendone');
      S.listen[n] = { notes: (el('lnotes') || {}).value || '', at: todayISO() }; save();
      addXp(n, 'listening', XPMAX.listening); toast('Counted ✓'); render();
    };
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
    var btn = el('recbtn'), st = el('recstate');
    clearInterval(REC.timer);
    var sec = Math.round((Date.now() - REC.t0) / 1000);
    var mr = REC.mr;
    mr.onstop = function () {
      var blob = new Blob(REC.chunks, { type: 'audio/webm' });
      var fr = new FileReader();
      fr.onload = function () {
        var dataUrl = fr.result;
        S.speaking[n] = { text: REC.text || '', sec: sec, audio: dataUrl, at: todayISO() };
        try { save(); } catch (e) { S.speaking[n] = { text: REC.text || '', sec: sec, at: todayISO() }; save(); toast('Recording too large, text saved only'); }
        if (sec >= lesson(n).speak.minSec) addXp(n, 'speaking', XPMAX.speaking);
        if (window.HOOKS && HOOKS.submit) HOOKS.submit(n, 'speaking', REC.text || '', sec, dataUrl);
        render();
      };
      fr.readAsDataURL(blob);
      mr.stream.getTracks().forEach(function (t) { t.stop(); });
    };
    try { mr.stop(); } catch (e) {}
    if (REC.sr) { try { REC.sr.stop(); } catch (e) {} }
    REC.mr = null;
    if (btn) btn.textContent = '🎙️ Start recording';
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
    getState: function () { return S; }
  };
  VIEW.lesson = 1;
  if (!fromHash()) render();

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
  window.addEventListener('hashchange', function () { fromHash(); });
})();
