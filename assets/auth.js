/* Accounts, sync and the admin panel for the lesson-based app. */
(function () {
  'use strict';
  var sb = null, USER = null, PROFILE = null, MODE = 'signin', BUSY = false, LASTMSG = null;

  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso), diff = Math.round((Date.now() - d.getTime()) / 86400000);
    if (diff <= 0) return 'today';
    if (diff === 1) return 'yesterday';
    if (diff < 7) return diff + ' days ago';
    return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function msg(k, t) { LASTMSG = t ? { kind: k, text: t } : null; }

  try {
    if (window.supabase && window.SUPA && /^https:\/\//.test(window.SUPA.url || '')) {
      sb = window.supabase.createClient(window.SUPA.url, window.SUPA.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    }
  } catch (e) { sb = null; }

  window.HOOKS = window.HOOKS || {};
  window.HOOKS.done = function (lesson, key, on) {
    if (!sb || !USER) return;
    var q = on
      ? sb.from('progress').upsert({ user_id: USER.id, day: lesson, item_key: key }, { onConflict: 'user_id,day,item_key' })
      : sb.from('progress').delete().eq('user_id', USER.id).eq('day', lesson).eq('item_key', key);
    q.then(function (r) { if (r.error) console.warn('progress', r.error.message); });
  };
  window.HOOKS.quiz = function (r) {
    if (!sb || !USER) return;
    sb.from('quiz_attempts').insert({ user_id: USER.id, day: r.day, score: r.score, total: r.total })
      .then(function (x) { if (x.error) console.warn('quiz', x.error.message); });
    if (r.wrong && r.wrong.length) {
      var rows = r.wrong.map(function (it) { return { user_id: USER.id, item_key: it.k, word: it.w, ar: it.ar || '', syn: it.syn || '', ant: it.ant || '', ex: it.ex || '', kind: 'word' }; });
      sb.from('review_items').upsert(rows, { onConflict: 'user_id,item_key' }).then(function () {});
    }
  };
  window.HOOKS.reviewRemove = function (k) {
    if (!sb || !USER) return;
    sb.from('review_items').delete().eq('user_id', USER.id).eq('item_key', k).then(function () {});
  };
  window.HOOKS.submit = function (lesson, kind, text, n) {
    if (!sb || !USER) return;
    var row = { user_id: USER.id, lesson: lesson, kind: kind, body: text, amount: n || 0, created_at: new Date().toISOString() };
    sb.from('submissions').insert(row).then(function (r) { if (r.error) console.warn('submit', r.error.message); });
  };

  // ---------- speaking audio: Supabase Storage, one object per take ----------
  var BUCKET = 'recordings';
  function speakingNow(lesson) {
    var S = window.APP ? APP.getState() : null;
    return (S && S.speaking && S.speaking[lesson]) || {};
  }
  function insertSpeaking(lesson, path) {
    var sp = speakingNow(lesson);
    var row = { user_id: USER.id, lesson: lesson, kind: 'speaking', body: sp.text || sp.typed || '', amount: sp.sec || 0, created_at: new Date().toISOString(), audio_path: path };
    return sb.from('submissions').insert(row).then(function (r) {
      if (!r.error) return true;
      // older schema without audio_path: keep the row, store the path in the old text column
      var row2 = { user_id: USER.id, lesson: lesson, kind: 'speaking', body: row.body, amount: row.amount, created_at: row.created_at, audio: path || '' };
      return sb.from('submissions').insert(row2).then(function (r2) { if (r2.error) console.warn('submission', r2.error.message); return !r2.error; });
    });
  }
  window.HOOKS.audio = function (lesson, blob) {
    if (!sb || !USER || !blob) return Promise.resolve(null);
    var ext = /mp4|m4a|aac/.test(blob.type || '') ? 'm4a' : 'webm';
    var path = USER.id + '/' + lesson + '-' + Date.now() + '.' + ext;
    return sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: false }).then(function (r) {
      if (r.error) { console.warn('audio upload', r.error.message); return insertSpeaking(lesson, null).then(function () { return null; }); }
      return insertSpeaking(lesson, path).then(function () { return path; });
    }).catch(function (e) { console.warn('audio upload', e && e.message); return null; });
  };
  window.HOOKS.audioUrl = function (path) {
    if (!sb || !USER || !path) return Promise.resolve(null);
    return sb.storage.from(BUCKET).createSignedUrl(path, 3600).then(function (r) {
      if (r && r.data && r.data.signedUrl) return r.data.signedUrl;
      return null;
    }).catch(function () { return null; });
  };

  // ---------- progress state: pushed to profiles.state, restored on sign-in ----------
  var SYNC_MODE = 'local', STATE_OK = true, STATE_TIMER = null;
  window.SYNC = 'local';
  function setSync(m) { SYNC_MODE = m; window.SYNC = m; }
  function snapshot() {
    var S = window.APP ? APP.getState() : null;
    if (!S) return null;
    try { return JSON.parse(JSON.stringify(S)); } catch (e) { return null; }
  }
  function pushState() {
    if (!sb || !USER) return Promise.resolve(false);
    // The server copy is only safe to overwrite once the profile has been read.
    // If that read failed, PROFILE is null and the local state may be thinner.
    if (!PROFILE) return Promise.resolve(false);
    var snap = snapshot();
    if (!snap) return Promise.resolve(false);
    return sb.from('profiles').update({ state: snap }).eq('id', USER.id).then(function (r) {
      if (r.error) {
        var m = (r.error.message || '') + ' ' + (r.error.code || '');
        if (r.error.code === 'PGRST204' || /state|column|schema/i.test(m)) { STATE_OK = false; setSync('partial'); }
        return false;
      }
      STATE_OK = true; setSync('full');
      return true;
    }).catch(function () { return false; });
  }
  window.HOOKS.state = function () {
    if (!sb || !USER || !STATE_OK) return;
    clearTimeout(STATE_TIMER);
    STATE_TIMER = setTimeout(function () { pushState(); }, 2000);
  };
  function restoreTables() {
    return Promise.all([
      sb.from('progress').select('day,item_key').eq('user_id', USER.id),
      sb.from('quiz_attempts').select('day,score,total').eq('user_id', USER.id),
      sb.from('exam_attempts').select('exam,score,total,passed').eq('user_id', USER.id),
      sb.from('review_items').select('item_key,word,ar,syn,ant,ex').eq('user_id', USER.id),
      sb.from('submissions').select('lesson,kind,body,amount').eq('user_id', USER.id).order('created_at', { ascending: false }).limit(200)
    ]).then(function (res) {
      var d = {
        progress: (res[0] && res[0].data) || [], quiz: (res[1] && res[1].data) || [],
        exams: (res[2] && res[2].data) || [], review: (res[3] && res[3].data) || [],
        subs: (res[4] && res[4].data) || []
      };
      if (window.APP && APP.applyLegacy) APP.applyLegacy(d);
    });
  }

  window.HOOKS.feedback = function (kind, body) {
    if (!sb || !USER) { if (window.APP) APP.toast('Saved on this device only'); return; }
    var row = { user_id: USER.id, kind: kind, body: body, created_at: new Date().toISOString() };
    sb.from('feedback').insert(row).then(function (r) {
      if (r.error) { console.warn('feedback', r.error.message); if (window.APP) APP.toast('Could not send, try again later'); }
    });
  };
  window.HOOKS.exam = function (r) {
    if (!sb || !USER) return;
    sb.from('exam_attempts').insert({ user_id: USER.id, exam: r.exam, score: r.score, total: r.total, passed: !!r.passed })
      .then(function (x) { if (x.error) console.warn('exam', x.error.message); });
    pushXp();
  };
  var XP_PUSHED = 0;
  function pushXp() {
    if (!sb || !USER || !window.APP) return;
    var xp = APP.totalXp();
    if (xp === XP_PUSHED) return;
    XP_PUSHED = xp;
    sb.from('profiles').update({ xp: xp }).eq('id', USER.id).then(function () {});
  }
  function loadLeaderboard() {
    if (!sb || !USER) { window.LEADER = null; return; }
    sb.rpc('leaderboard').then(function (r) {
      if (r.error) { window.LEADER = null; return; }
      window.LEADER = (r.data || []).map(function (x) { return { name: x.display_name, xp: x.xp }; });
      window.ME_NAME = (PROFILE && PROFILE.display_name) || '';
      if (window.APP && window.VIEWTAB === 'board') APP.render();
    });
  }

  function syncLine() {
    if (!sb) return 'The server is not reachable right now, so progress is saved on this device only.';
    if (!USER) return 'Saved on this device. Sign in to keep it on your account.';
    if (SYNC_MODE === 'full') return 'Your progress is saved to your account and opens on any device.';
    if (SYNC_MODE === 'unknown') return 'Could not read your saved progress just now. Nothing on the server was overwritten; your work is on this device until it loads.';
    return 'Words, quizzes, exams, writing and speaking notes sync to your account. Book answers and grammar practice stay on this device.';
  }
  function updateBtn() {
    var b = el('accbtn'); if (!b) return;
    if (USER) { var n = (PROFILE && PROFILE.display_name) || ''; b.textContent = n ? n.slice(0, 1) : 'Account'; b.classList.add('on'); }
    else { b.textContent = 'Sign in'; b.classList.remove('on'); }
  }

  // ---------- account panel (rendered inside the app's account tab) ----------
  window.AUTH_PAINT = function () {
    var box = el('accwrap');
    if (!box) { updateBtn(); return; }
    var h = '';
    if (!sb) {
      h = '<h1 class="pt">Account</h1><div class="card"><p class="muted">The server is not reachable right now, so progress is saved on this device only.</p></div>';
      box.innerHTML = h; updateBtn(); return;
    }
    if (USER) {
      var name = (PROFILE && PROFILE.display_name) || (USER.email || '').split('@')[0];
      var adm = PROFILE && PROFILE.role === 'admin';
      h = '<h1 class="pt">Account</h1><div class="card">';
      h += '<div class="w" style="font-size:17px">' + esc(name) + ' <span class="badge' + (adm ? ' adm' : '') + '">' + (adm ? 'admin' : 'student') + '</span></div>';
      h += '<div class="em" style="margin-top:4px">' + esc(USER.email || '') + '</div>';
      h += '<div class="meta"><span class="mini">XP <b>' + (window.APP ? APP.totalXp() : 0) + '</b></span><span class="mini">lessons passed <b>' + passedCount() + '</b></span></div>';
      h += '<p class="muted" style="margin-top:10px">' + syncLine() + '</p>';
      if (adm) h += '<button class="btn" id="toadmin">Dashboard</button>';
      h += '<button class="btn ghost" id="signout">Sign out</button></div>';
      h += '<div class="card"><div class="w" style="font-size:15px">The name shown to others</div>';
      h += '<label class="field" style="margin-top:10px"><span>Name</span><input id="dn" type="text" value="' + esc(name) + '" maxlength="40"></label>';
      h += '<button class="btn small" id="savedn">Save name</button></div>';
    } else {
      h = '<h1 class="pt">Account</h1><div class="card">';
      h += '<p class="muted" style="margin:0 0 12px">Sign in so your progress is saved to your account.</p>';
      h += '<div class="seg2"><button data-mode="signin" class="' + (MODE === 'signin' ? 'on' : '') + '">Sign in</button><button data-mode="signup" class="' + (MODE === 'signup' ? 'on' : '') + '">New account</button></div>';
      if (MODE === 'signup') h += '<label class="field"><span>Your name</span><input id="a-name" type="text" maxlength="40"></label>';
      h += '<label class="field"><span>Email</span><input id="a-email" type="email" dir="ltr"></label>';
      h += '<label class="field"><span>Password</span><input id="a-pass" type="password" dir="ltr"></label>';
      if (LASTMSG) h += '<div class="msg ' + LASTMSG.kind + '">' + esc(LASTMSG.text) + '</div>';
      h += '<button class="btn" id="a-go">' + (MODE === 'signup' ? 'Create account' : 'Sign in') + '</button></div>';
    }
    h += '<div id="adminbox"></div>';
    box.innerHTML = h;
    updateBtn();
    var so = el('signout'); if (so) so.onclick = doOut;
    var sd = el('savedn'); if (sd) sd.onclick = saveName;
    var ta = el('toadmin'); if (ta) ta.onclick = renderAdmin;
    var g = el('a-go'); if (g) g.onclick = function () { submit('a-'); };
    box.querySelectorAll('[data-mode]').forEach(function (b) { b.onclick = function () { MODE = b.getAttribute('data-mode'); LASTMSG = null; window.AUTH_PAINT(); }; });
  };
  // ---------- opening gate: sign in / create account ----------
  var GATE_READY = false, SPLASH_DONE = false;
  function gateHTML() {
    var h = '<div class="gin">';
    h += '<img class="gmark" src="assets/icon.svg" alt="" width="56" height="56">';
    h += '<div class="gbrand">Afify <span>English Plan</span></div>';
    h += '<p class="gsub">' + (MODE === 'signup'
      ? 'Create your account so your progress is saved to it, not just to this phone.'
      : 'Sign in to keep your progress on your account.') + '</p>';
    h += '<div class="gcard">';
    if (MODE === 'signup') h += '<label class="field"><span>Your name</span><input id="f-name" type="text" maxlength="40" autocomplete="name"></label>';
    h += '<label class="field"><span>Email</span><input id="f-email" type="email" dir="ltr" autocomplete="email"></label>';
    h += '<label class="field"><span>Password</span><input id="f-pass" type="password" dir="ltr" autocomplete="' + (MODE === 'signup' ? 'new-password' : 'current-password') + '"></label>';
    if (LASTMSG) h += '<div class="msg ' + LASTMSG.kind + '">' + esc(LASTMSG.text) + '</div>';
    h += '<button class="btn" id="go">' + (MODE === 'signup' ? 'Create account' : 'Sign in') + '</button>';
    h += '<button class="gswitch" data-gmode="' + (MODE === 'signup' ? 'signin' : 'signup') + '">' + (MODE === 'signup' ? 'I already have an account' : 'New here? Create an account') + '</button>';
    h += '</div>';
    h += '<button class="gskip" id="gskip">Continue as guest</button>';
    h += '<p class="gskip2">As a guest your work is saved in this browser only. If you sign in or create an account later on this phone, what you did as a guest is added to that account.</p>';
    return h;
  }
  function paintGate() {
    var g = el('gate');
    if (!g || !sb) return;
    g.innerHTML = gateHTML();
    g.hidden = false;
    document.body.classList.add('gated');
    var go = el('go'); if (go) go.onclick = function () { submit('f-'); };
    var sk = el('gskip'); if (sk) sk.onclick = function () { markSeen(); closeGate(); };
    g.querySelectorAll('[data-gmode]').forEach(function (b) {
      b.onclick = function () { MODE = b.getAttribute('data-gmode'); LASTMSG = null; paintGate(); };
    });
  }
  function closeGate() {
    var g = el('gate');
    if (g) { g.hidden = true; g.innerHTML = ''; }
    document.body.classList.remove('gated');
  }
  function seenBefore() { try { return !!localStorage.getItem('engdaily.seen'); } catch (e) { return false; } }
  var GUEST = false;
  try { GUEST = sessionStorage.getItem('engdaily.guest') === '1'; } catch (e) {}
  function markSeen() {
    GUEST = true;
    try { localStorage.setItem('engdaily.seen', '1'); } catch (e) {}
    try { sessionStorage.setItem('engdaily.guest', '1'); } catch (e) {}
  }
  function maybeGate() {
    if (GUEST || !sb || USER || !SPLASH_DONE) return;
    paintGate();
  }

  function repaint() {
    var g = el('gate');
    if (g && !g.hidden) { paintGate(); return; }
    window.AUTH_PAINT();
  }
  function passedCount() { var c = 0; for (var i = 1; i <= (window.APP ? APP.lessons() : 0); i++) if (APP.passed(i)) c++; return c; }

  function submit(prefix) {
    if (BUSY) return;
    var p = prefix || 'f-';
    var email = ((el(p + 'email') || {}).value || '').trim(), pass = (el(p + 'pass') || {}).value || '', name = (el(p + 'name') || {}).value || '';
    if (email.indexOf('@') < 1) { msg('err', 'Enter a valid email.'); repaint(); return; }
    if (pass.length < 6) { msg('err', 'The password must be 6 characters or more.'); repaint(); return; }
    BUSY = true;
    var p = MODE === 'signup' ? sb.auth.signUp({ email: email, password: pass, options: { data: { display_name: name.trim() } } })
                              : sb.auth.signInWithPassword({ email: email, password: pass });
    p.then(function (r) {
      BUSY = false;
      if (r.error) { msg('err', arErr(r.error.message)); repaint(); return; }
      if (MODE === 'signup' && !r.data.session) { msg('ok', 'Account created. Confirm your email, then sign in.'); MODE = 'signin'; repaint(); return; }
      USER = r.data.user || (r.data.session && r.data.session.user);
      msg('ok', 'Welcome back.');
      afterLogin();
    }).catch(function () { BUSY = false; msg('err', 'Cannot reach the server.'); repaint(); });
  }
  function arErr(m) {
    if (/Invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/already registered|already exists/i.test(m)) return 'That email already has an account. Try signing in.';
    if (/Password should be at least/i.test(m)) return 'Password too short.';
    if (/Email not confirmed/i.test(m)) return 'Confirm your email first.';
    return String(m || '');
  }
  function doOut() {
    sb.auth.signOut().then(function () {
      USER = null; PROFILE = null; window.IS_ADMIN = false;
      try { localStorage.removeItem('engdaily.v2'); } catch (e) {}
      if (window.APP && APP.resetLocal) APP.resetLocal(null);
      if (window.APP) APP.render();
      window.AUTH_PAINT();
    });
  }
  function saveName() {
    var v = ((el('dn') || {}).value || '').trim().slice(0, 40);
    if (!v || !USER) return;
    sb.from('profiles').update({ display_name: v }).eq('id', USER.id).then(function (r) {
      if (r.error) return;
      PROFILE.display_name = v; window.AUTH_PAINT(); if (window.APP) APP.toast('Saved');
    });
  }
  function loadProfile() {
    return sb.from('profiles').select('*').eq('id', USER.id).maybeSingle().then(function (r) {
      if (r.data) { PROFILE = r.data; window.IS_ADMIN = PROFILE.role === 'admin'; return; }
      return sb.from('profiles').insert({ id: USER.id, email: USER.email, display_name: (USER.user_metadata && USER.user_metadata.display_name) || (USER.email || '').split('@')[0] }).select().maybeSingle().then(function (r2) { if (r2.data) { PROFILE = r2.data; window.IS_ADMIN = false; } });
    });
  }
  function afterLogin() {
    updateBtn();
    closeGate();
    return loadProfile().then(function () {
      updateBtn();
      var localOwner = (window.APP && APP.ownerId) ? APP.ownerId() : null;
      if (window.APP && APP.resetLocal) {
        if (localOwner && localOwner !== USER.id) APP.resetLocal(USER.id);
        else APP.setOwner(USER.id);
      }
      var remote = PROFILE && PROFILE.state ? PROFILE.state : null;
      // A failed profile read leaves PROFILE null and the server state unknown.
      // Pushing now would replace whatever is stored there with the local copy.
      if (!PROFILE) {
        setSync('unknown');
        if (window.APP) { APP.render(); APP.toast('Could not load your saved progress. Nothing was overwritten.'); }
        window.AUTH_PAINT();
        return false;
      }
      var merged = !!(remote && window.APP && APP.applyRemote && APP.applyRemote(remote));
      if (remote) setSync('full'); else setSync('partial');
      return (merged ? Promise.resolve() : restoreTables()).then(function () {
        return pushState();
      }).then(function () {
        sb.from('profiles').update({ last_active: new Date().toISOString() }).eq('id', USER.id);
        pushXp(); loadLeaderboard();
        if (window.APP) APP.render();
        window.AUTH_PAINT();
        return true;
      });
    }).catch(function () {
      if (window.APP) APP.render();
      window.AUTH_PAINT();
    });
  }

  // ---------- admin ----------
  function renderAdmin() {
    var box = el('adminbox');
    if (!box || !PROFILE || PROFILE.role !== 'admin') return;
    box.innerHTML = '<div class="empty">Loading…</div>';
    Promise.all([
      sb.from('profiles').select('*').order('last_active', { ascending: false }),
      sb.from('quiz_attempts').select('user_id,day,score,total,taken_at').order('taken_at', { ascending: false }).limit(2000),
      sb.from('progress').select('user_id'),
      sb.from('submissions').select('user_id,lesson,kind,amount,created_at').order('created_at', { ascending: false }).limit(200),
      sb.from('feedback').select('user_id,kind,body,created_at').order('created_at', { ascending: false }).limit(200)
    ]).then(function (res) {
      var users = res[0].data || [], quizzes = res[1].data || [], prog = res[2].data || [], subs = res[3].data || [], fbs = res[4].data || [];
      var nameOf = {}; users.forEach(function (u) { nameOf[u.id] = u.display_name || u.email; });
      var byU = {}, prU = {}, subU = {};
      quizzes.forEach(function (q) { (byU[q.user_id] = byU[q.user_id] || []).push(q); });
      prog.forEach(function (p) { prU[p.user_id] = (prU[p.user_id] || 0) + 1; });
      subs.forEach(function (s) { (subU[s.user_id] = subU[s.user_id] || []).push(s); });
      var h = '<h1 class="pt">Dashboard</h1><p class="sub">' + users.length + ' accounts</p>';
      users.forEach(function (u) {
        var qs = byU[u.id] || [];
        var avg = qs.length ? Math.round(qs.reduce(function (a, q) { return a + q.score * 100 / Math.max(1, q.total); }, 0) / qs.length) : null;
        h += '<div class="urow"><div class="nm">' + esc(u.display_name || 'No name') + (u.role === 'admin' ? '<span class="badge adm">admin</span>' : '') + '</div>';
        h += '<div class="em">' + esc(u.email || '') + '</div>';
        h += '<div class="meta"><span class="mini">Last active <b>' + esc(fmtDate(u.last_active)) + '</b></span><span class="mini">Words <b>' + (prU[u.id] || 0) + '</b></span>';
        if (avg !== null) h += '<span class="mini">Average <b>' + avg + '%</b></span>';
        h += '</div>';
        if (qs.length) { h += '<div class="scores">'; qs.slice(0, 10).forEach(function (q) { var pc = Math.round(q.score * 100 / Math.max(1, q.total)); h += '<span class="sc ' + (pc >= 70 ? 'good' : pc < 40 ? 'bad' : '') + '">Lesson ' + q.day + ': ' + q.score + '/' + q.total + '</span>'; }); h += '</div>'; }
        var ss = subU[u.id] || [];
        if (ss.length) { h += '<div class="scores">'; ss.slice(0, 6).forEach(function (s) { h += '<span class="sc">' + (s.kind === 'speaking' ? '🎙️' : '✍️') + ' lessons ' + s.lesson + ' · ' + (s.amount || 0) + (s.kind === 'speaking' ? 's' : 'words') + '</span>'; }); h += '</div>'; }
        h += '</div>';
      });
      if (fbs.length) {
        h += '<h1 class="pt" style="font-size:16px;margin-top:18px">Suggestions and problems (' + fbs.length + ')</h1>';
        fbs.forEach(function (f) {
          h += '<div class="urow"><div class="nm">' + esc(nameOf[f.user_id] || 'Unknown') + ' <span class="badge">' + esc(f.kind) + '</span></div>';
          h += '<div class="em">' + esc(fmtDate(f.created_at)) + '</div>';
          h += '<div style="margin-top:6px;font-size:14px">' + esc(f.body) + '</div></div>';
        });
      }
      box.innerHTML = h;
    });
  }

  // ---------- boot ----------
  var resolveAuthReady = null, AUTH_RESOLVED = false;
  window.AUTH_READY = new Promise(function (res) { resolveAuthReady = res; });
  function authReady() { if (AUTH_RESOLVED) return; AUTH_RESOLVED = true; try { resolveAuthReady(); } catch (e) {} }
  setTimeout(authReady, 2800);
  var b = el('accbtn');
  if (b) b.onclick = function () {
    if (!USER && sb) { MODE = 'signin'; LASTMSG = null; paintGate(); return; }
    var t = document.querySelector('nav.tabs button[data-tab="account"]'); if (t) t.click();
  };
  window.addEventListener('splash:done', function () { SPLASH_DONE = true; if (GATE_READY) maybeGate(); });
  if (sb) {
    sb.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session;
      GATE_READY = true;
      if (s && s.user) { USER = s.user; return afterLogin(); }
      updateBtn(); if (SPLASH_DONE) maybeGate();
      return null;
    }).then(authReady, authReady);
    sb.auth.onAuthStateChange(function (e) { if (e === 'SIGNED_OUT') { USER = null; PROFILE = null; updateBtn(); } });
  } else { updateBtn(); authReady(); }
  if (/^#\/signup/.test(location.hash || '')) { MODE = 'signup'; window.addEventListener('splash:done', function () { SPLASH_DONE = true; paintGate(); }); }
  try { window.AUTH_PAINT(); } catch (e) {}
})();
