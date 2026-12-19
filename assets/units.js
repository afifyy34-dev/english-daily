/* Unit course: content loader and scoring engine.
   A unit is data/units/unit-N.json. Adding a unit is dropping in the file and
   adding its number to data/units/index.json. */
(function () {
  'use strict';
  var UNITS = {}, ORDER = [], LOADED = false;

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }
  function stripEnd(s) { return s.replace(/[.!?,;:]+$/g, '').trim(); }
  function tokens(s) { var n = norm(s); return n ? n.split(' ').filter(Boolean) : []; }
  var FILLERS = { um: 1, uh: 1, erm: 1, ah: 1 };
  function contentTokens(s) { return tokens(s).filter(function (w) { return !FILLERS[w.replace(/[^a-z']/g, '')]; }); }
  function sentenceList(t) {
    return String(t || '').split(/[.!?]+/).map(function (x) { return x.trim(); }).filter(function (x) { return x.split(/\s+/).filter(Boolean).length > 1; });
  }
  function hitOne(text, p) {
    var esc2 = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // apostrophes may be typed either way; allow them to match each other
    esc2 = esc2.replace(/'/g, "['\u2019]?");
    return new RegExp('(^|[^a-z])' + esc2 + '($|[^a-z])', 'i').test(text);
  }
  function patternHit(text, pat) {
    var p = stripEnd(norm(pat));
    if (!p) return false;
    var t = norm(text);
    if (hitOne(t, p)) return true;
    // a single word also counts in its common inflections: colleague / colleagues,
    // report / reports / reported, help / helps / helped / helping
    if (p.indexOf(' ') === -1 && p.length > 2) {
      var forms = [p + 's', p + 'es', p + 'd', p + 'ed', p + 'ing'];
      if (/e$/.test(p)) forms.push(p.slice(0, -1) + 'ing');
      for (var i = 0; i < forms.length; i++) if (hitOne(t, forms[i])) return true;
    }
    return false;
  }
  function countOccurrences(text, list) {
    var t = norm(text), n = 0;
    (list || []).forEach(function (pat) {
      var p = stripEnd(norm(pat)); if (!p) return;
      var e = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['\u2019]?");
      var re = new RegExp('(^|[^a-z])' + e + '($|[^a-z])', 'g');
      var m = t.match(re);
      if (m) n += m.length;
    });
    return n;
  }
  function countPatterns(text, list) {
    var n = 0;
    (list || []).forEach(function (p) { if (patternHit(text, p)) n++; });
    return n;
  }
  function listOfGroups(groups) {
    // normalises both shapes: [["a","b"],["c"]] and [{group_id,accepted_patterns,minimum_matches}]
    return (groups || []).map(function (g) {
      if (Array.isArray(g)) return { id: null, patterns: g, min: 1 };
      return { id: g.group_id || g.pattern_id || null, patterns: g.accepted_patterns || g.patterns || [], min: g.minimum_matches || 1 };
    });
  }
  function singular(name) {
    var parts = String(name).split('_'), last = parts[parts.length - 1];
    if (last.length > 3 && /s$/.test(last) && !/ss$/.test(last)) parts[parts.length - 1] = last.slice(0, -1);
    return parts.join('_');
  }
  function registerMetric(m, id, n) {
    if (!id) return;
    [String(id), singular(id)].forEach(function (base) {
      var parts = base.split('_');
      for (var k = parts.length; k >= 1; k--) {
        var name = parts.slice(0, k).join('_');
        if (m[name + '_matches'] === undefined) m[name + '_matches'] = n;
        if (m['grammar_' + name + '_matches'] === undefined) m['grammar_' + name + '_matches'] = n;
      }
    });
  }
  function elementKey(el) { return (typeof el === 'string') ? el : (el.element || el.id || 'element'); }
  function elementLabel(el) {
    var n = elementKey(el);
    return String(n).replace(/_/g, ' ');
  }
  function detectElements(text, elements, groups) {
    var hit = [];
    var gl = listOfGroups(groups || []);
    (elements || []).forEach(function (el) {
      if (typeof el === 'string') {
        // a bare name may be a group id, or contain one ("at_least_four_workplace_roles")
        var g = gl.filter(function (x) { return x.id && (el === x.id || el.indexOf(x.id) > -1); })[0];
        if (g) { if (countPatterns(text, g.patterns) >= g.min) hit.push(el); return; }
        var words = el.replace(/_/g, ' ');
        if (patternHit(text, words)) hit.push(el);
        return;
      }
      var groups = el.phrase_groups || el.accepted_patterns || [];
      var need = el.minimum_matches || 1, got = 0;
      groups.forEach(function (g) {
        var alts = Array.isArray(g) ? g : (g.accepted_patterns || [g]);
        got += countPatterns(text, alts);
      });
      if (got >= need) hit.push(el.element || el.id || 'element');
    });
    return hit;
  }
  var TIME_WORDS = ['in the morning', 'in the afternoon', 'in the evening', 'at night', 'at noon', 'at midnight', 'every day', 'every morning', 'every evening', 'every week', 'every monday', 'every tuesday', 'every wednesday', 'every thursday', 'every friday', 'every saturday', 'every sunday', 'on monday', 'on tuesday', 'on wednesday', 'on thursday', 'on friday', 'on saturday', 'on sunday', 'at 6', 'at 7', 'at 8', 'at 9', 'at 10', 'at 11', 'at 12', 'o\'clock', 'early', 'late', 'before', 'after', 'until', 'then', 'first', 'next', 'usually', 'sometimes', 'always', 'never', 'often', 'rarely'];
  var FREQ_WORDS = ['always', 'usually', 'often', 'sometimes', 'never', 'rarely', 'hardly ever', 'every day', 'every week'];
  function countAny(text, list) { var n = 0; list.forEach(function (p) { if (patternHit(text, p)) n++; }); return n; }
  function repetitionRatio(t) {
    var w = tokens(t); if (!w.length) return 0;
    var seen = {}, d = 0;
    w.forEach(function (x) { if (!seen[x]) { seen[x] = 1; d++; } });
    return 1 - d / w.length;
  }
  function duplicateSentences(t) {
    var s = sentenceList(t).map(norm), seen = {}, dup = 0;
    s.forEach(function (x) { if (seen[x]) dup++; else seen[x] = 1; });
    return dup;
  }
  function copiedRatio(text, prompt) {
    var t = tokens(text); if (!t.length) return 0;
    var p = {}; tokens(prompt).forEach(function (w) { p[w] = 1; });
    var c = 0; t.forEach(function (w) { if (p[w]) c++; });
    return c / t.length;
  }
  function openingDetected(t) {
    var s = sentenceList(t)[0] || '';
    return /^(hello|hi|hey|dear|good (morning|afternoon|evening)|my name is|i am|i'm|let me)/i.test(s.trim());
  }

  // ---------- rule evaluation ----------
  function evalRule(rule, metrics) {
    var text = String((rule && rule.award_xp_if) || '');
    if (!text) return { ok: false, unknown: ['no rule'] };
    var clauses = text.split(/\s+AND\s+/i);
    var unknown = [], failed = [];
    clauses.forEach(function (c) {
      c = c.trim();
      var m = c.match(/^([a-z_0-9]+)\s*(>=|<=|==|>|<)\s*(\d+(?:\.\d+)?)$/i);
      if (m) {
        var name = m[1].toLowerCase(), op = m[2], val = parseFloat(m[3]);
        var have = metrics[name];
        if (typeof have !== 'number') { unknown.push(name); return; }
        var pass = op === '>=' ? have >= val : op === '<=' ? have <= val : op === '>' ? have > val : op === '<' ? have < val : have === val;
        if (!pass) failed.push(name + ' ' + op + ' ' + val + ' (got ' + have + ')');
        return;
      }
      var flag = metrics[c.toLowerCase()];
      if (typeof flag === 'number') { if (!flag) failed.push(c); return; }
      if (flag === undefined) { unknown.push(c); return; }
      if (!flag) failed.push(c);
    });
    return { ok: failed.length === 0 && unknown.length === 0, failed: failed, unknown: unknown };
  }

  // ---------- metrics ----------
  function sameAnswer(given, expected) {
    if (given == null || expected == null) return false;
    var list = Array.isArray(expected) ? expected : [expected];
    var g = stripEnd(norm(given)).replace(/\s+/g, ' ');
    for (var i = 0; i < list.length; i++) {
      if (g === stripEnd(norm(list[i])).replace(/\s+/g, ' ')) return true;
    }
    return false;
  }
  function mcMetrics(answers, key, total) {
    var correct = 0, wrong = [];
    (key || []).forEach(function (k) {
      if (sameAnswer(answers[k.q], k.a)) correct++;
      else wrong.push(k);
    });
    return { correct_count: correct, total_questions: (key || []).length || total, wrong: wrong };
  }
  function speakingMetrics(text, sec, spec) {
    var t = String(text || '');
    var w = contentTokens(t);
    var m = {
      word_count: w.length,
      intelligible_word_count: w.length,
      repetition_ratio: repetitionRatio(t),
      detected_required_elements: detectElements(t, spec.required_elements, spec.required_phrase_groups).length
    };
    var groups = listOfGroups(spec.required_phrase_groups);
    var all = groups.length > 0;
    groups.forEach(function (g) {
      var n = countPatterns(t, g.patterns);
      registerMetric(m, g.id, n);
      if (n < g.min) all = false;
    });
    m.required_phrase_groups_all_matched = all;
    m.weekday_weekend_groups_matched = all;
    m.time_expression_count = countAny(t, TIME_WORDS);
    m.frequency_adverb_detected = countAny(t, FREQ_WORDS) > 0 ? 1 : 0;
    m.frequency_adverb_count = countAny(t, FREQ_WORDS);
    return m;
  }
  function writingMetrics(text, spec) {
    var t = String(text || '');
    var w = tokens(t);
    var m = {
      word_count: w.length,
      sentence_count: sentenceList(t).length,
      detected_required_elements: detectElements(t, spec.required_elements, spec.required_grammar_patterns).length,
      duplicate_sentence_count: duplicateSentences(t),
      copied_prompt_ratio: copiedRatio(t, spec.prompt || ''),
      opening_detected: openingDetected(t) ? 1 : 0,
      repetition_ratio: repetitionRatio(t)
    };
    var vocab = spec.required_vocabulary || [], seen = {}, distinct = 0;
    vocab.forEach(function (v) { if (patternHit(t, v) && !seen[v]) { seen[v] = 1; distinct++; } });
    m.distinct_required_vocabulary_count = distinct;
    listOfGroups(spec.required_grammar_patterns).forEach(function (g) {
      var n = countOccurrences(t, g.patterns);
      if (!g.id) return;
      // a rule may name a pattern by a shorter or singular form (present_simple_matches
      // for present_simple_first_person, article_matches for articles)
      registerMetric(m, g.id, n);
    });
    m.present_simple_matches = m.present_simple_matches || countAny(t, ['i ', 'you ', 'we ', 'they ', 'he ', 'she ', 'do ', 'does ', 'don\'t ', 'doesn\'t ']);
    m.frequency_adverb_matches = m.frequency_adverb_matches || countAny(t, FREQ_WORDS);
    m.time_expression_matches = m.time_expression_matches || countAny(t, TIME_WORDS);
    return m;
  }

  // ---------- state ----------
  function S() { return window.APP ? APP.getState() : null; }
  function st(n) {
    var s = S(); if (!s) return {};
    s.units = s.units || {};
    s.units[n] = s.units[n] || {};
    return s.units[n];
  }
  function saveState() { if (window.APP && APP.saveNow) APP.saveNow(); }

  // ---------- unit helpers ----------
  function get(n) { return UNITS[n] || null; }
  function isUnit(n) { return !!UNITS[n]; }
  function count() { return ORDER.length; }
  function xpMax(n) {
    var u = get(n); if (!u) return 0;
    var s = u.scoring, t = 0;
    (s.listening || []).forEach(function (x) { t += (x.xp_rule || {}).xp || 0; });
    (s.grammar || []).forEach(function (x) { t += (x.xp_rule || {}).xp || 0; });
    t += ((s.reading || [])[0] || {}).xp_rule ? s.reading[0].xp_rule.xp || 0 : 0;
    (s.speaking || []).forEach(function (x) { t += (x.xp_rule || {}).xp || 0; });
    (s.writing || []).forEach(function (x) { t += (x.xp_rule || {}).xp || 0; });
    t += (s.assessment || {}).xp_rule ? s.assessment.xp_rule.xp || 0 : 0;
    return t;
  }
  function xp(n) { var s = S(); return (s && s.xp && s.xp[n] && s.xp[n].unit) || 0; }
  function done(n, key) { var u = st(n); return !!(u.done && u.done[key]); }
  var PARTS = [['listening', 'listening', 'listening'], ['grammar', 'grammar', 'grammar'],
               ['reading', 'reading', 'reading'], ['speaking', 'speaking', 'speaking'],
               ['writing', 'writing', 'writing'], ['assessment', 'assessment', 'assessment']];
  // Recomputes a unit's passed parts and XP from the stored answers. Idempotent:
  // XP is never added by pressing a button, only by a rule that reads the answers.
  function recomputeXp(n) {
    var u = get(n), s = S(); if (!u || !s) return 0;
    var d = st(n), total = 0;
    d.done = {};
    function pass(key, spec, qs, answers) {
      if (!qs || !qs.length || !answers) return false;
      if (Object.keys(answers).length < qs.length) return false;
      var res = sectionResult(qs, answers, spec.correct_answers || {});
      if (res.correct >= (spec.min_correct || 0)) { d.done[key] = 1; total += (spec.xp_rule || {}).xp || 0; return true; }
      return false;
    }
    (u.listening || []).forEach(function (rec, i) {
      var st0 = (d.listening || {})['listening' + (i + 1)] || {};
      pass('listening' + (i + 1), u.scoring.listening[i], rec.questions, st0.answers);
    });
    (u.grammar || []).forEach(function (g, i) {
      var st0 = (d.grammar || {})['grammar' + (i + 1)] || {};
      pass('grammar' + (i + 1), u.scoring.grammar[i], g.exercises, st0.answers);
    });
    pass('reading', u.scoring.reading[0], u.reading[0].questions, (d.reading || {}).answers);
    pass('assessment', u.scoring.assessment, u.assessment, (d.assessment || {}).answers);
    (u.speaking || []).forEach(function (sp, i) {
      var key = 'speaking' + (i + 1), rec = (d.speaking || {})[key] || {};
      var txt = rec.typed || rec.text;
      if (!txt) return;
      var spec = u.scoring.speaking[i];
      var rule = evalRule(spec.xp_rule, speakingMetrics(txt, rec.sec, spec));
      if (rule.ok) { d.done[key] = 1; total += (spec.xp_rule || {}).xp || 0; }
    });
    var wspec = u.scoring.writing[0], wtxt = (d.writing || {}).text;
    if (wtxt) {
      var wrule = evalRule(wspec.xp_rule, writingMetrics(wtxt, { required_elements: wspec.required_elements, required_vocabulary: wspec.required_vocabulary, required_grammar_patterns: wspec.required_grammar_patterns, prompt: u.writing[0].prompt }));
      if (wrule.ok) { d.done.writing = 1; total += (wspec.xp_rule || {}).xp || 0; }
    }
    s.xp = s.xp || {};
    s.xp[n] = s.xp[n] || {};
    s.xp[n].unit = total;
    saveState();
    if (window.APP) APP.paintXpNow();
    return total;
  }
  function passed(n) {
    var u = get(n); if (!u) return false;
    var d = st(n).done || {};
    var keys = [];
    (u.listening || []).forEach(function (x, i) { keys.push('listening' + (i + 1)); });
    (u.grammar || []).forEach(function (x, i) { keys.push('grammar' + (i + 1)); });
    keys.push('reading');
    (u.speaking || []).forEach(function (x, i) { keys.push('speaking' + (i + 1)); });
    keys.push('writing', 'assessment');
    for (var i = 0; i < keys.length; i++) if (!d[keys[i]]) return false;
    return true;
  }
  function progress(n) {
    var u = get(n); if (!u) return { got: 0, total: 1, pct: 0 };
    var d = st(n).done || {}, keys = [];
    (u.listening || []).forEach(function (x, i) { keys.push('listening' + (i + 1)); });
    (u.grammar || []).forEach(function (x, i) { keys.push('grammar' + (i + 1)); });
    keys.push('reading');
    (u.speaking || []).forEach(function (x, i) { keys.push('speaking' + (i + 1)); });
    keys.push('writing', 'assessment');
    var got = 0;
    keys.forEach(function (k) { if (d[k]) got++; });
    return { got: got, total: keys.length, pct: Math.round(got * 100 / keys.length) };
  }

  // ---------- rendering ----------
  function audioFor(id) { return 'audio/units/' + String(id).toLowerCase().replace(/_/g, '-') + '.mp3'; }

  function viewLesson(n) {
    var u = get(n); if (!u) return '<div class="empty">Unit not found</div>';
    var p = progress(n), s = u.scoring;
    var h = '<button class="back" data-go="home">‹ Journey</button>';
    h += '<h1 class="pt">Unit ' + u.unit + ': ' + esc(u.title) + '</h1>';
    h += '<p class="sub">' + p.got + ' of ' + p.total + ' parts passed · ' + xp(n) + ' of ' + xpMax(n) + ' XP</p>';
    if (u.objectives && u.objectives.length) {
      h += '<div class="card"><div class="muted" style="margin-bottom:6px">In this unit</div><ul style="margin:0;padding-inline-start:18px;font-size:14px">';
      u.objectives.forEach(function (o) { h += '<li>' + esc(o) + '</li>'; });
      h += '</ul></div>';
    }
    var rows = [
      ['words', '🔤', 'Words', u.words.length + ' words · study, no XP', done(n, 'words')],
      ['grammar', '📘', 'Grammar', u.grammar.length + ' sections · ' + ((s.grammar || []).reduce(function (a, x) { return a + (x.xp_rule.xp || 0); }, 0)) + ' XP', done(n, 'grammar1') && done(n, 'grammar2') && done(n, 'grammar3')],
      ['reading', '📖', 'Reading', esc(u.reading[0].title) + ' · ' + (s.reading[0].xp_rule.xp || 0) + ' XP', done(n, 'reading')],
      ['listening', '🎧', 'Listening', u.listening.length + ' recordings · ' + ((s.listening || []).reduce(function (a, x) { return a + (x.xp_rule.xp || 0); }, 0)) + ' XP', done(n, 'listening1') && done(n, 'listening2')],
      ['speaking', '🎙️', 'Speaking', u.speaking.length + ' prompts · ' + ((s.speaking || []).reduce(function (a, x) { return a + (x.xp_rule.xp || 0); }, 0)) + ' XP', done(n, 'speaking1') && done(n, 'speaking2')],
      ['writing', '✍️', 'Writing', '1 task · ' + (s.writing[0].xp_rule.xp || 0) + ' XP', done(n, 'writing')],
      ['assessment', '★', 'Unit assessment', u.assessment.length + ' questions · ' + (s.assessment.xp_rule.xp || 0) + ' XP', done(n, 'assessment')]
    ];
    rows.forEach(function (r) {
      h += '<div class="part' + (r[4] ? ' done' : '') + '" data-go="part" data-n="' + n + '" data-part="' + r[0] + '">';
      h += '<div class="ic">' + r[1] + '</div><div class="tt"><b>' + r[2] + '</b><small>' + r[3] + '</small></div>';
      h += '<span class="lock">›</span></div>';
    });
    if (passed(n)) h += '<p class="msg ok">Unit complete ✓ ' + xp(n) + ' of ' + xpMax(n) + ' XP</p>';
    return h;
  }

  function viewPart(n, part) {
    var u = get(n); if (!u) return '<div class="empty">Unit not found</div>';
    var back = '<button class="back" data-go="lesson" data-n="' + n + '">‹ Unit ' + u.unit + '</button>';
    if (part === 'words') return back + partWords(n, u);
    if (part === 'grammar') return back + partGrammar(n, u);
    if (part === 'reading') return back + partReading(n, u);
    if (part === 'listening') return back + partListening(n, u);
    if (part === 'speaking') return back + partSpeaking(n, u);
    if (part === 'writing') return back + partWriting(n, u);
    if (part === 'assessment') return back + partAssessment(n, u);
    return back;
  }

  function partWords(n, u) {
    var h = '<h1 class="pt">Words</h1><p class="sub">' + u.words.length + ' words for this unit. Tap a card for the meaning and the example. Studying them earns no XP; the graded parts do.</p>';
    u.words.forEach(function (w, i) {
      var key = 'u' + n + ':' + w.word;
      var S0 = S(); var open = S0 && S0.revealed && S0.revealed[key];
      h += '<div class="wcard fc' + '">';
      h += '<div class="fctap" data-ureveal="' + esc(key) + '">';
      if (open) h += '<div class="fcmedia"><div class="emoji">' + esc(w.emoji || '·') + '</div></div>';
      h += '<div class="w">' + esc(w.word) + '<span class="pos">' + esc(w.pos || '') + '</span></div>';
      if (open) {
        h += '<div class="ar" lang="ar" dir="auto" style="text-align:center">' + esc(w.meaning_ar) + '</div>';
        var chips = '';
        if (w.synonym) chips += '<span class="chip syn">Synonym: <bdi>' + esc(w.synonym) + '</bdi></span>';
        if (w.antonym) chips += '<span class="chip ant">Opposite: <bdi>' + esc(w.antonym) + '</bdi></span>';
        if (chips) h += '<div class="chips">' + chips + '</div>';
        if (w.sentence) h += '<div class="ex">' + esc(w.sentence) + '</div>';
      } else {
        h += '<div class="fchint">Tap the card to see the meaning</div>';
      }
      h += '</div>';
      var wslug = String(w.word).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      var wpath = 'audio/uw/u' + n + '-' + wslug + '.mp3';
      h += '<div class="acts"><button class="iconbtn" data-uword="' + esc(wpath) + '" data-speak="' + esc(w.word) + '">🔊 Word</button>';
      if (w.sentence) h += '<button class="iconbtn" data-usentence="' + esc(wpath.replace(/\.mp3$/, '-s.mp3')) + '" data-say="' + esc(w.sentence) + '">🔊 Sentence</button>';
      h += '</div></div>';
    });
    return h;
  }

  function questionBlock(q, picked, prefix) {
    var h = '<div class="qbox"><div class="qt" dir="ltr" style="text-align:left">' + esc(q.question) + '</div>';
    if (!q.options || !q.options.length) {
      var done = picked != null;
      h += '<div style="display:flex;gap:8px;margin-top:8px"><input id="fin-' + esc(q.id) + '" type="text" dir="ltr" autocomplete="off" value="' + esc(done ? picked : '') + '"' + (done ? ' disabled' : '') + ' style="flex:1;padding:11px 12px;border:1px solid var(--line);border-radius:12px;font:inherit;background:var(--card);color:var(--ink)">';
      if (!done) h += '<button class="btn" style="width:auto;padding:0 16px" data-fq="' + esc(q.id) + '">Check</button>';
      h += '</div></div>';
      return h;
    }
    (q.options || []).forEach(function (o) {
      var cls = picked == null ? '' : (norm(o) === norm(q.answer) ? ' ok' : (o === picked ? ' no' : ''));
      h += '<button class="opt' + cls + '" data-' + prefix + '="' + esc(q.id) + '" data-val="' + esc(o) + '">' + esc(o) + '</button>';
    });
    h += '</div>';
    return h;
  }
  function answerKey(questions, keyMap) {
    return (questions || []).map(function (q) { return { q: q.id, a: (keyMap || {})[q.id] }; });
  }
  function sectionResult(questions, answers, keyMap) {
    var m = mcMetrics(answers, answerKey(questions, keyMap));
    var wrongIds = {};
    m.wrong.forEach(function (w) { wrongIds[w.q] = 1; });
    return { correct: m.correct_count, total: (questions || []).length, wrongIds: wrongIds };
  }

  function videoLink(url) {
    var u = String(url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(u)) return '';   // no link: no button, no empty box
    return '<a class="btn ghost" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" style="text-align:center;text-decoration:none">▶ Watch the video</a>';
  }
  function partGrammar(n, u) {
    var h = '<h1 class="pt">Grammar</h1><p class="sub">' + u.grammar.length + ' sections. Each section counts when you get ' + (u.scoring.grammar[0].min_correct) + ' of ' + (u.grammar[0].exercises.length) + ' right.</p>';
    var s = st(n); s.grammar = s.grammar || {};
    u.grammar.forEach(function (g, gi) {
      var key = 'grammar' + (gi + 1);
      var answers = (s.grammar[key] && s.grammar[key].answers) || {};
      var spec = u.scoring.grammar[gi];
      var keyMap = spec.correct_answers || {};
      var res = sectionResult(g.exercises, answers, keyMap);
      var complete = Object.keys(answers).length >= g.exercises.length;
      h += '<h1 class="pt" style="font-size:16px;margin-top:16px">' + esc(g.title) + '</h1>';
      h += '<div class="card"><p style="margin:0 0 8px;font-size:14.5px">' + esc(g.explanation) + '</p>';
      if (g.explanation_ar) h += '<p class="ar" dir="rtl" lang="ar" style="margin:8px 0 0;font-size:15px;line-height:1.8;text-align:right">' + esc(g.explanation_ar) + '</p>';
      if (g.examples && g.examples.length) h += '<ul style="margin:8px 0 0;padding-inline-start:18px;font-size:13.5px;color:#3c4a58">' + g.examples.map(function (e) { return '<li dir="ltr" style="text-align:left">' + esc(e) + '</li>'; }).join('') + '</ul>';
      h += videoLink(g.video_url);
      h += '</div>';
      g.exercises.forEach(function (q, qi) {
        var picked = answers[q.id];
        var h2 = questionBlock(q, picked, 'gq');
        if (complete && res.wrongIds[q.id]) {
          h2 = h2.replace('</div>', '<p class="muted" style="margin:6px 0 0;font-size:13px">Correct answer: <b dir="ltr">' + esc(q.answer) + '</b></p></div>');
        }
        h += h2;
      });
      if (complete) {
        var ok = res.correct >= (spec.min_correct || 0);
        h += '<p class="msg ' + (ok ? 'ok' : '') + '">' + res.correct + ' of ' + res.total + ' correct · ' + (ok ? 'section passed, ' + (spec.xp_rule.xp || 0) + ' XP' : 'needs ' + spec.min_correct + ' correct') + '</p>';
        if (!ok) h += '<button class="btn ghost" data-greset="' + n + '|' + key + '">Try this section again</button>';
      } else {
        h += '<p class="muted">Answered ' + Object.keys(answers).length + ' of ' + g.exercises.length + '.</p>';
      }
    });
    return h;
  }

  function partReading(n, u) {
    var r = u.reading[0], spec = u.scoring.reading[0];
    var s = st(n); s.reading = s.reading || {};
    var answers = s.reading.answers || {};
    var res = sectionResult(r.questions, answers, spec.correct_answers);
    var complete = Object.keys(answers).length >= r.questions.length;
    var h = '<h1 class="pt">' + esc(r.title) + '</h1><p class="sub">Read once, then answer. ' + spec.min_correct + ' of ' + r.questions.length + ' correct passes the part.</p>';
    h += '<div class="passage">' + esc(r.text) + '</div>';
    r.questions.forEach(function (q) {
      var picked = answers[q.id];
      var b = questionBlock(q, picked, 'rq');
      if (complete && res.wrongIds[q.id]) b = b.replace('</div>', '<p class="muted" style="margin:6px 0 0;font-size:13px">Correct answer: <b dir="ltr">' + esc(q.answer) + '</b></p></div>');
      h += b;
    });
    if (complete) {
      var ok = res.correct >= spec.min_correct;
      h += '<p class="msg ' + (ok ? 'ok' : '') + '">' + res.correct + ' of ' + res.total + ' correct · ' + (ok ? 'passed, ' + spec.xp_rule.xp + ' XP' : 'needs ' + spec.min_correct) + '</p>';
      if (!ok) h += '<button class="btn ghost" data-rreset="' + n + '">Try again</button>';
    } else {
      h += '<p class="muted">Answered ' + Object.keys(answers).length + ' of ' + r.questions.length + '.</p>';
    }
    return h;
  }

  function partListening(n, u) {
    var h = '<h1 class="pt">Listening</h1><p class="sub">Two recordings. Each one counts when you get ' + u.scoring.listening[0].min_correct + ' of ' + u.listening[0].questions.length + ' questions right.</p>';
    var s = st(n); s.listening = s.listening || {};
    u.listening.forEach(function (rec, ri) {
      var key = 'listening' + (ri + 1);
      var answers = (s.listening[key] && s.listening[key].answers) || {};
      var spec = u.scoring.listening[ri];
      var res = sectionResult(rec.questions, answers, spec.correct_answers);
      var complete = Object.keys(answers).length >= rec.questions.length;
      h += '<div class="card"><div class="lbl2">' + (ri + 1) + ' · ' + esc(rec.title) + '</div>';
      h += '<audio controls preload="metadata" src="' + esc(audioFor(rec.id)) + '"></audio></div>';
      rec.questions.forEach(function (q) {
        var picked = answers[q.id];
        var b = questionBlock(q, picked, 'lq');
        if (complete && res.wrongIds[q.id]) b = b.replace('</div>', '<p class="muted" style="margin:6px 0 0;font-size:13px">Correct answer: <b dir="ltr">' + esc(q.answer) + '</b></p></div>');
        h += b;
      });
      if (complete) {
        var ok = res.correct >= spec.min_correct;
        h += '<p class="msg ' + (ok ? 'ok' : '') + '">' + res.correct + ' of ' + res.total + ' · ' + (ok ? 'passed, ' + spec.xp_rule.xp + ' XP' : 'needs ' + spec.min_correct) + '</p>';
        if (!ok) h += '<button class="btn ghost" data-lreset="' + n + '|' + key + '">Listen again and retry</button>';
      }
    });
    return h;
  }

  function partSpeaking(n, u) {
    var h = '<h1 class="pt">Speaking</h1><p class="sub">Record, then check what you said. Each prompt counts only when the words are there.</p>';
    var s = st(n); s.speaking = s.speaking || {};
    u.speaking.forEach(function (sp, si) {
      var key = 'speaking' + (si + 1);
      var rec = s.speaking[key] || {};
      var spec = u.scoring.speaking[si];
      var h2 = '<h1 class="pt" style="font-size:16px;margin-top:16px">' + (si + 1) + ' · ' + (sp.target_seconds || 45) + ' seconds</h1>';
      var els = spec.required_elements || [];
      var scoredText = rec.typed || rec.text || '';
      var foundMap = {};
      if (scoredText) detectElements(scoredText, els).forEach(function (k) { foundMap[k] = 1; });
      h2 += '<div class="card"><div class="ar" style="font-size:15px">' + esc(sp.prompt) + '</div>';
      if (els.length) {
        h2 += '<div class="muted" style="margin:10px 0 4px;font-size:12.5px">' + (scoredText ? 'What this prompt must contain, and what we found:' : 'What this prompt must contain:') + '</div>';
        h2 += '<div class="chips">' + els.map(function (el) {
          var k = elementKey(el), lab = elementLabel(el);
          if (!scoredText) return '<span class="chip">' + esc(lab) + '</span>';
          var ok = !!foundMap[k];
          return '<span class="chip" style="' + (ok ? 'border-color:#0e7c6b;color:#0e7c6b' : 'opacity:.55') + '">' + (ok ? '✓ ' : '✗ ') + esc(lab) + '</span>';
        }).join('') + '</div>';
        h2 += '<div class="muted" style="margin-top:6px;font-size:12px">' + spec.minimum_required_elements + ' of these ' + els.length + ' must be found' + (spec.minimum_intelligible_words ? ', in at least ' + spec.minimum_intelligible_words + ' words' : '') + '.</div>';
      }
      h2 += '</div>';
      h2 += '<div class="card"><div id="ustate-' + key + '" class="muted">Ready to record</div>';
      h2 += '<button class="btn" data-urec="' + n + '|' + key + '">🎙️ Start recording</button>';
      h2 += '<div id="utrans-' + key + '" style="margin-top:10px"></div></div>';
      if (rec.text || rec.typed) {
        var m = speakingMetrics(rec.typed || rec.text, rec.sec, spec);
        var rule = evalRule(spec.xp_rule, m);
        h2 += '<div class="card"><div class="muted" style="margin-bottom:4px">' + (rec.typed ? 'What you typed' : 'What was heard') + ' · ' + (rec.sec || 0) + ' seconds</div>';
        h2 += '<div style="direction:ltr;text-align:left">' + esc(rec.typed || rec.text) + '</div>';
        h2 += '<p class="muted" style="margin:8px 0 0">' + m.word_count + ' words · ' + m.detected_required_elements + ' of ' + (spec.required_elements || []).length + ' required elements found.</p>';
        h2 += ruleLine(rule, spec);
        h2 += '</div>';
      }
      h2 += '<div class="card"><div class="muted" style="margin-bottom:6px">If the recording did not hear you, type what you said:</div>';
      h2 += '<textarea id="utype-' + key + '" dir="ltr" style="min-height:80px">' + esc(rec.typed || '') + '</textarea>';
      h2 += '<button class="btn ghost" data-utype="' + n + '|' + key + '">Check what I said</button></div>';
      h += h2;
    });
    return h;
  }

  var RULE_LABELS = {
    'articles': 'articles', 'plural noun': 'plural nouns', 'can or cant': "can / can't",
    'distinct required vocabulary': 'unit vocabulary', 'detected required elements': 'content elements',
    'word': 'words', 'sentence': 'sentences', 'duplicate sentence': 'repeated sentences',
    'copied prompt ratio': 'text copied from the prompt', 'intelligible word': 'words heard',
    'workplace role': 'workplace roles', 'work area': 'work areas', 'cooperation': 'cooperation'
  };
  function friendlyRule(s) {
    var m = /^([a-z_]+)\s*(>=|<=)\s*([\d.]+)\s*\(got\s*([\d.]+)\)$/i.exec(String(s).trim());
    if (!m) return String(s).replace(/_/g, ' ');
    var name = m[1].replace(/_matches$/, '').replace(/_count$/, '').replace(/_/g, ' ');
    var lab = RULE_LABELS[name] || name;
    return lab + ': need ' + (m[2] === '>=' ? 'at least ' : 'at most ') + m[3] + ', got ' + m[4];
  }
  function ruleLine(rule, spec) {
    if (rule.ok) return '<p class="msg ok">Passed ✓ ' + (spec.xp_rule.xp || 0) + ' XP</p>';
    var bits = [];
    if (rule.failed.length) bits.push('not met yet: ' + rule.failed.slice(0, 4).map(friendlyRule).join('; '));
    if (rule.unknown.length) bits.push('cannot be checked automatically: ' + rule.unknown.slice(0, 4).map(friendlyRule).join(', '));
    return '<p class="msg">' + esc(bits.join(' · ')) + '</p>';
  }

  function partWriting(n, u) {
    var w = u.writing[0], spec = u.scoring.writing[0];
    var s = st(n); s.writing = s.writing || {};
    var text = s.writing.text || '';
    var h = '<h1 class="pt">Writing</h1><p class="sub">' + spec.minimum_words + ' words minimum · ' + spec.minimum_sentences + ' sentences · ' + (spec.xp_rule.xp || 0) + ' XP</p>';
    h += '<div class="card"><div class="ar" style="font-size:15px">' + esc(w.prompt) + '</div></div>';
    h += '<textarea id="uwtxt" style="min-height:180px" dir="ltr">' + esc(text) + '</textarea>';
    h += '<button class="btn" data-uwsave="' + n + '">Save and check</button>';
    if (text) {
      var m = writingMetrics(text, { required_elements: spec.required_elements, required_vocabulary: spec.required_vocabulary, required_grammar_patterns: spec.required_grammar_patterns, prompt: w.prompt });
      var rule = evalRule(spec.xp_rule, m);
      h += '<div class="card"><div class="muted" style="margin-bottom:6px">Checklist</div>';
      [['Words', m.word_count + ' of ' + spec.minimum_words],
       ['Sentences', m.sentence_count + ' of ' + spec.minimum_sentences],
       ['Content elements', m.detected_required_elements + ' of ' + (spec.required_elements || []).length],
       ['Unit vocabulary used', m.distinct_required_vocabulary_count + ' of ' + spec.minimum_required_vocabulary_count],
       ['Repeated sentences', String(m.duplicate_sentence_count)]].forEach(function (r) {
        h += '<div style="display:flex;justify-content:space-between;padding:5px 0;font-size:14px"><span>' + r[0] + '</span><b>' + esc(r[1]) + '</b></div>';
      });
      h += ruleLine(rule, spec) + '</div>';
    }
    return h;
  }

  function partAssessment(n, u) {
    var spec = u.scoring.assessment;
    var s = st(n); s.assessment = s.assessment || {};
    var answers = s.assessment.answers || {};
    var res = sectionResult(u.assessment, answers, spec.correct_answers);
    var complete = Object.keys(answers).length >= u.assessment.length;
    var h = '<h1 class="pt">Unit assessment</h1><p class="sub">' + u.assessment.length + ' questions · ' + spec.min_correct + ' correct passes · ' + (spec.xp_rule.xp || 0) + ' XP</p>';
    u.assessment.forEach(function (q) {
      var picked = answers[q.id];
      var b = questionBlock(q, picked, 'aq');
      if (complete && res.wrongIds[q.id]) b = b.replace('</div>', '<p class="muted" style="margin:6px 0 0;font-size:13px">Correct answer: <b dir="ltr">' + esc(q.answer) + '</b></p></div>');
      h += b;
    });
    if (complete) {
      var ok = res.correct >= spec.min_correct;
      h += '<p class="msg ' + (ok ? 'ok' : '') + '">' + res.correct + ' of ' + res.total + ' · ' + (ok ? 'passed, ' + spec.xp_rule.xp + ' XP' : 'needs ' + spec.min_correct) + '</p>';
      if (!ok) h += '<button class="btn ghost" data-areset="' + n + '">Try the assessment again</button>';
    } else {
      h += '<p class="muted">Answered ' + Object.keys(answers).length + ' of ' + u.assessment.length + '.</p>';
    }
    return h;
  }

  // ---------- interaction ----------
  function sectionOf(u, id, kind) {
    var list = u[kind] || [], found = null;
    list.forEach(function (item, i) {
      var qs = item.questions || item.exercises || (kind === 'assessment' ? u.assessment : []);
      if (kind === 'assessment' && u.assessment.some(function (q) { return q.id === id; })) { found = { i: 0, item: { questions: u.assessment }, spec: u.scoring.assessment }; return; }
      if ((qs || []).some(function (q) { return q.id === id; })) found = { i: i, item: item, spec: (u.scoring[kind] || [])[i] };
    });
    return found;
  }
  function speakFallback(text) {
    if (window.speechSynthesis && text) {
      try {
        var u2 = new SpeechSynthesisUtterance(text);
        u2.lang = 'en-US'; u2.rate = 0.95;
        var started = false;
        u2.onstart = function () { started = true; };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u2);
        setTimeout(function () {
          if (!started && window.APP && APP.toast) APP.toast('Audio unavailable on this device');
        }, 1300);
        return true;
      } catch (e) { /* fall through */ }
    }
    if (window.APP && APP.toast) APP.toast('Audio unavailable on this device');
    return false;
  }
  function playClip(src, btn, fallbackText) {
    var done = false;
    function fail() { if (done) return; done = true; if (btn) btn.classList.remove('busy'); speakFallback(fallbackText); }
    if (!src) { fail(); return; }
    try {
      var a = new Audio();
      a.preload = 'auto';
      a.setAttribute('playsinline', '');
      a.addEventListener('ended', function () { done = true; if (btn) btn.classList.remove('busy'); });
      a.addEventListener('error', fail);
      if (btn) btn.classList.add('busy');
      a.src = src;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(fail);
      setTimeout(function () { if (!done && a.readyState < 2) { if (btn) btn.classList.remove('busy'); fail(); } }, 4000);
    } catch (e) { fail(); }
  }
  function wire(m, n) {
    var u = get(n); if (!u) return;
    var d = st(n);
    m.querySelectorAll('[data-uword]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); playClip(b.getAttribute('data-uword'), b, b.getAttribute('data-speak')); };
    });
    m.querySelectorAll('[data-usentence]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); playClip(b.getAttribute('data-usentence'), b, b.getAttribute('data-say')); };
    });
    m.querySelectorAll('[data-speak]:not([data-uword])').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); speakFallback(b.getAttribute('data-speak')); };
    });
    m.querySelectorAll('[data-ureveal]').forEach(function (c) {
      c.onclick = function () {
        var k = c.getAttribute('data-ureveal'), S0 = S();
        S0.revealed = S0.revealed || {};
        S0.revealed[k] = S0.revealed[k] ? 0 : 1;
        saveState(); APP.render();
      };
    });
    function answer(attr, kind) {
      m.querySelectorAll('[data-' + attr + ']').forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-' + attr);
          var where = sectionOf(u, id, kind);
          if (!where) return;
          if (kind === 'reading' || kind === 'assessment') {
            d[kind] = d[kind] || {};
            d[kind].answers = d[kind].answers || {};
            if (d[kind].answers[id] != null) return;
            d[kind].answers[id] = b.getAttribute('data-val');
            saveState(); recomputeXp(n); APP.render(); return;
          }
          var key = kind + (where.i + 1);
          d[kind] = d[kind] || {};
          d[kind][key] = d[kind][key] || { answers: {} };
          if (d[kind][key].answers[id] != null) return;
          d[kind][key].answers[id] = b.getAttribute('data-val');
          saveState();
          recomputeXp(n);
          APP.render();
        };
      });
    }
    answer('gq', 'grammar');
    m.querySelectorAll('[data-fq]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-fq');
        var inp = document.getElementById('fin-' + id);
        var val = ((inp && inp.value) || '').trim();
        if (!val) { APP.toast('Type an answer first'); return; }
        var where = sectionOf(u, id, 'grammar');
        if (!where) return;
        var key = 'grammar' + (where.i + 1);
        d.grammar = d.grammar || {};
        d.grammar[key] = d.grammar[key] || { answers: {} };
        if (d.grammar[key].answers[id] != null) return;
        d.grammar[key].answers[id] = val;
        saveState(); recomputeXp(n); APP.render();
      };
    });
    answer('rq', 'reading');
    answer('lq', 'listening');
    answer('aq', 'assessment');
    [['greset', 'grammar'], ['rreset', 'reading'], ['areset', 'assessment'], ['lreset', 'listening']].forEach(function (pair) {
      m.querySelectorAll('[data-' + pair[0] + ']').forEach(function (b) {
        b.onclick = function () {
          var v = b.getAttribute('data-' + pair[0]);
          if (v && v.indexOf('|') > -1) { var p = v.split('|'); d[pair[1]] = d[pair[1]] || {}; delete d[pair[1]][p[1]]; }
          else { d[pair[1]] = {}; }
          saveState(); recomputeXp(n); APP.render();
        };
      });
    });
    m.querySelectorAll('[data-urec]').forEach(function (b) {
      b.onclick = function () { toggle(n, b.getAttribute('data-urec').split('|')[1], u); };
    });
    m.querySelectorAll('[data-utype]').forEach(function (b) {
      b.onclick = function () {
        var key = b.getAttribute('data-utype').split('|')[1];
        var ta = document.getElementById('utype-' + key);
        var txt = ((ta && ta.value) || '').trim();
        if (!txt) { APP.toast('Type what you said first'); return; }
        var si = +(key.replace('speaking', '')) - 1;
        var spec = u.scoring.speaking[si];
        d.speaking = d.speaking || {};
        var rec = d.speaking[key] || {};
        if (!rec.sec) { APP.toast('Record first: the check needs a recording'); return; }
        rec.typed = txt; d.speaking[key] = rec; saveState();
        recomputeXp(n);
        var rule = evalRule(spec.xp_rule, speakingMetrics(txt, rec.sec, spec));
        APP.toast(rule.ok ? 'Passed ✓' : 'Not yet: ' + (rule.failed[0] || rule.unknown[0] || 'check the list'));
        APP.render();
      };
    });
    var ws = m.querySelector('[data-uwsave]');
    if (ws) ws.onclick = function () {
      var txt = ((document.getElementById('uwtxt') || {}).value || '').trim();
      d.writing = d.writing || {}; d.writing.text = txt; saveState();
      recomputeXp(n);
      var spec = u.scoring.writing[0];
      var rule = evalRule(spec.xp_rule, writingMetrics(txt, { required_elements: spec.required_elements, required_vocabulary: spec.required_vocabulary, required_grammar_patterns: spec.required_grammar_patterns, prompt: u.writing[0].prompt }));
      APP.toast(rule.ok ? 'Writing passed ✓' : 'Not yet: ' + (rule.failed[0] || rule.unknown[0] || 'check the list'));
      APP.render();
    };
  }

  // ---------- recorder ----------
  var R = { mr: null, chunks: [], t0: 0, timer: null, sr: null, text: '', key: null, n: null };
  function toggle(n, key, u) {
    if (R.mr && R.mr.state === 'recording') { stop(n, key, u); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { APP.toast('Recording is not available in this browser'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      R.chunks = []; R.text = ''; R.key = key; R.n = n;
      var mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '' });
      mr.ondataavailable = function (e) { if (e.data && e.data.size) R.chunks.push(e.data); };
      mr.start(); R.mr = mr; R.t0 = Date.now();
      var stEl = document.getElementById('ustate-' + key);
      if (stEl) stEl.innerHTML = '<span class="recdot"></span> recording… <b id="usec">0</b> seconds';
      R.timer = setInterval(function () { var e2 = document.getElementById('usec'); if (e2) e2.textContent = Math.floor((Date.now() - R.t0) / 1000); }, 500);
      try {
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (SR) {
          var sr = new SR(); sr.lang = 'en-US'; sr.continuous = true; sr.interimResults = true;
          sr.onresult = function (ev) {
            var t = '';
            for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript + ' ';
            R.text = t.trim();
            var box = document.getElementById('utrans-' + key);
            if (box) box.innerHTML = '<div class="muted" style="margin-bottom:4px">What was heard:</div><div style="direction:ltr;text-align:left">' + esc(R.text) + '</div>';
          };
          sr.onerror = function () {};
          sr.start(); R.sr = sr;
        }
      } catch (e) {}
    }).catch(function () { APP.toast('Microphone permission needed'); });
  }
  function stop(n, key, u) {
    clearInterval(R.timer);
    var sec = Math.round((Date.now() - R.t0) / 1000), mr = R.mr;
    if (!mr) return;
    mr.onstop = function () {
      var text = R.text || '';
      var s = st(n); s.speaking = s.speaking || {};
      var rec = s.speaking[key] || {};
      rec.sec = Math.max(sec, rec.sec || 0);
      if (text) rec.text = text;
      s.speaking[key] = rec;
      saveState();
      recomputeXp(n);
      if (window.HOOKS && HOOKS.audio) {
        var blob = new Blob(R.chunks, { type: (R.chunks[0] && R.chunks[0].type) || 'audio/webm' });
        HOOKS.audio(n, blob);
      }
      APP.render();
    };
    try { mr.stop(); } catch (e) {}
    if (R.sr) { try { R.sr.stop(); } catch (e) {} }
    R.mr = null;
    mr.stream.getTracks().forEach(function (t) { t.stop(); });
  }

  // ---------- load ----------
  function load() {
    return fetch('data/units/index.json', { cache: 'no-cache' })
      .then(function (r) { return r.json(); })
      .then(function (idx) {
        var nums = (idx && idx.units) || [];
        return Promise.all(nums.map(function (n) {
          return fetch('data/units/unit-' + n + '.json', { cache: 'no-cache' })
            .then(function (r) { return r.json(); })
            .then(function (u) { UNITS[u.unit || n] = u; ORDER.push(u.unit || n); });
        }));
      })
      .then(function () { ORDER.sort(function (a, b) { return a - b; }); LOADED = true; })
      .catch(function (e) { LOADED = false; if (window.console) console.warn('units', e && e.message); });
  }
  window.UNITS_READY = load();
  window.UNITS_REC = { toggle: toggle };
  window.UNITS = {
    count: count, get: get, isUnit: isUnit, passed: passed, xp: xp, maxXp: xpMax,
    viewLesson: viewLesson, viewPart: viewPart, wire: wire, progress: progress,
    order: function () { return ORDER.slice(); }
  };
})();
