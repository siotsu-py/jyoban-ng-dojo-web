/* 序盤NG道場 — アプリ本体 */
(function () {
  'use strict';
  const S = window.Shogi, DATA = window.NG_DATA, K = window.Sensei, GL = window.GLOSSARY;
  const KEY = 'jyoban-ng-dojo-v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'html') el.innerHTML = attrs[k];
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
    }
    for (const kid of kids.flat(3)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  };

  /* ---------- 問題データの前処理 ---------- */
  // 手順（USI）を、局面の列と日本語の棋譜に直す
  function expand(pos, usis) {
    const positions = [pos], mvs = [], jp = [];
    let p = pos, prev = null;
    for (const u of usis) {
      const mv = S.parseUsi(u);
      jp.push(S.toJapanese(p, mv, prev));
      mvs.push(mv); prev = mv.to;
      p = S.apply(p, mv); positions.push(p);
    }
    return { positions, mvs, jp };
  }
  const PROBLEMS = DATA.problems.map(d => {
    const pos = S.fromSfen(d.sfen);
    const p = Object.assign({}, d, { pos, me: pos.turn });
    p.badX = expand(pos, d.badLine);
    p.goodX = expand(pos, d.goodLine);
    p.jpOf = u => S.toJapanese(pos, S.parseUsi(u), null);
    return p;
  });
  const GROUPS = DATA.groups.map(g => Object.assign({}, g, { items: PROBLEMS.filter(p => p.group === g.id) }));
  const byId = id => PROBLEMS.find(p => p.id === id);
  const groupOf = p => GROUPS.find(g => g.id === p.group);

  /* ---------- 保存（この端末のブラウザだけ） ---------- */
  let store = load();
  function load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* 保存データが無い・壊れているときは最初から */ }
    return Object.assign({ recs: {}, mode: 'pick', theme: null, seen: false }, s);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 保存できない環境でも動かす */ } }
  const rec = id => store.recs[id] || (store.recs[id] = { pick: null, play: null, review: false, n: 0 });
  const peek = id => store.recs[id] || { pick: null, play: null, review: false, n: 0 };
  const cleared = p => peek(p.id).pick === 'ok' || peek(p.id).play === 'ok';
  const tried = p => peek(p.id).n > 0;
  const reviewList = () => PROBLEMS.filter(p => peek(p.id).review);

  /* ---------- 形勢の言葉 ---------- */
  // 点数は「その手を指した側から見た」将棋AIの評価
  function evalWord(s) {
    const a = Math.abs(s);
    const w = a >= 1500 ? '勝勢' : a >= 600 ? '優勢' : a >= 300 ? '有利' : a >= 100 ? '指しやすい' : '互角';
    return w === '互角' ? '互角' : (s > 0 ? 'あなたが' : '相手が') + w;
  }
  const LEVEL = {
    never: { tag: '絶対NG', cls: 'lv-never', text: 'すぐに大きく形勢をそこねる手です。' },
    bad: { tag: 'はっきり損', cls: 'lv-bad', text: 'はっきり形勢を悪くする手です。' },
    mild: { tag: '少し損', cls: 'lv-mild', text: 'すぐ負けるわけではありませんが、少しずつ損をしやすい手です。' },
    line: { tag: '続けると危険', cls: 'lv-line', text: 'この一手だけなら形勢は大きく変わりません。ただ、そのあと自然に見える手を続けると一気に悪くなる、落とし穴のある手です。' },
    even: { tag: '好みが分かれる', cls: 'lv-even', text: '将棋AIの評価では大きな差はありません。ただ、初心者には指しこなすのがむずかしくなりやすい手です。' }
  };

  /* ---------- 用語の下線・マスの強調 ---------- */
  const ZEN2 = { '１': 1, '２': 2, '３': 3, '４': 4, '５': 5, '６': 6, '７': 7, '８': 8, '９': 9 };
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const TERM_OF = new Map();
  for (const t of GL.terms) for (const w of [t.t].concat(t.also || [])) TERM_OF.set(w, t);
  const termAlts = [...TERM_OF.keys()].sort((a, b) => b.length - a.length).map(esc);
  const RICH_RE = new RegExp('([1-9１-９][一二三四五六七八九])|(' + termAlts.join('|') + ')', 'g');
  const tipEl = $('#tip');
  function hideTip() { tipEl.hidden = true; }
  function showTip(anchor, term) {
    tipEl.innerHTML = ''; tipEl.append(h('b', {}, term.t), h('div', {}, term.d));
    tipEl.hidden = false;
    const a = anchor.getBoundingClientRect(), w = tipEl.offsetWidth, vw = document.documentElement.clientWidth;
    tipEl.style.left = Math.max(8, Math.min(vw - w - 8, a.left + a.width / 2 - w / 2)) + window.scrollX + 'px';
    const above = a.top - tipEl.offsetHeight - 8;
    tipEl.style.top = (above > 50 ? above : a.bottom + 8) + window.scrollY + 'px';
  }
  document.addEventListener('click', e => { if (!e.target.closest('.term')) hideTip(); });
  window.addEventListener('scroll', hideTip, { passive: true });
  function pin(f, r) { // 文中のマスをタップすると、盤のそのマスが光る
    document.querySelectorAll('.cell.pin').forEach(c => c.classList.remove('pin'));
    document.querySelectorAll('#view-quiz [data-sq="' + f + '-' + r + '"]').forEach(c => c.classList.add('pin'));
  }
  function rich(text) {
    const out = [], seen = new Set(); let i = 0, m;
    RICH_RE.lastIndex = 0;
    while ((m = RICH_RE.exec(text))) {
      if (m.index > i) out.push(text.slice(i, m.index));
      i = m.index + m[0].length;
      if (m[1]) {
        const f = ZEN2[m[1][0]] || +m[1][0], r = S.KAN.indexOf(m[1][1]);
        out.push(h('span', { class: 'sq', onclick: e => { e.stopPropagation(); pin(f, r); } }, m[1]));
        continue;
      }
      const term = TERM_OF.get(m[2]);
      if (seen.has(term)) { out.push(m[0]); continue; }
      seen.add(term);
      out.push(h('span', { class: 'term', tabindex: '0', onclick: e => { e.stopPropagation(); showTip(e.currentTarget, term); } }, m[0]));
    }
    if (i < text.length) out.push(text.slice(i));
    return out;
  }

  /* ---------- 案内役の吹き出し ---------- */
  const sensei = (mood, ...kids) => h('div', { class: 'sensei' },
    h('div', { class: 'ava m-' + mood, html: K.html(mood) }),
    h('div', { class: 'bubble' }, h('b', { class: 'who' }, K.name), kids));

  /* ---------- 画面切替・テーマ ---------- */
  let view = 'home';
  const DARK = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const dark = store.theme ? store.theme === 'dark' : DARK.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const m = $('meta[name=theme-color]'); if (m) m.content = dark ? '#25282b' : '#eeece8';
    $('#theme-btn').textContent = dark ? '☀️' : '🌙';
  }
  DARK.addEventListener('change', applyTheme);
  $('#theme-btn').addEventListener('click', () => { store.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); });
  applyTheme();
  const setHH = () => document.documentElement.style.setProperty('--hh', $('header.top').offsetHeight + 'px');
  window.addEventListener('resize', setHH);
  function show(v) {
    view = v;
    stopAuto();
    document.body.classList.toggle('train-on', v === 'quiz');
    setHH();
    document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'view-' + v));
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    ({ home: renderHome, quiz: renderQuiz, help: renderHelp })[v]();
    hideTip();
    window.scrollTo(0, 0);
  }
  $('#tabs').addEventListener('click', e => { if (e.target.dataset.view) show(e.target.dataset.view); });

  /* ---------- 出題の状態 ---------- */
  // phase: ask＝出題中 / result＝答え合わせ / summary＝ひとまとまり終了
  const Q = { p: null, phase: 'ask', sel: null, pick: null, choices: [], ok: false, verdict: '', line: 'bad', ply: 0, hint: false, badSq: null, ses: null, timer: null };
  const flipped = () => !!Q.p && Q.p.me === S.W;
  const FILES = () => flipped() ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : [9, 8, 7, 6, 5, 4, 3, 2, 1];
  const RANKS = () => flipped() ? [9, 8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function startSession(ids, label, review) {
    if (!ids.length) return;
    Q.ses = { ids, i: 0, label, review: !!review, ok: 0, ng: [] };
    openProblem(ids[0]);
    show('quiz');
  }
  function openProblem(id) {
    stopAuto();
    const p = byId(id);
    Object.assign(Q, { p, phase: 'ask', sel: null, pick: null, ok: false, verdict: '', line: 'bad', ply: 0, hint: false, badSq: null });
    Q.choices = shuffle([p.bad, p.good[0]].concat(p.others.slice(0, 2)));
  }
  function nextProblem() {
    const s = Q.ses;
    if (s.i + 1 >= s.ids.length) { stopAuto(); Q.phase = 'summary'; renderQuiz(); return; }
    s.i++; openProblem(s.ids[s.i]); renderQuiz();
  }
  function setMode(m) {
    if (store.mode === m) return;
    store.mode = m; save();
    if (Q.p && Q.phase !== 'summary') openProblem(Q.p.id);
    renderQuiz();
  }

  // 答え合わせ：記録をつけて、悪い手の進行を自動で見せる
  function judge(ok, verdict) {
    const p = Q.p, r = rec(p.id), s = Q.ses;
    r.n++; r[store.mode] = ok ? 'ok' : 'ng';
    r.review = !ok; r.t = Date.now();
    store.seen = true; store.last = p.id; save();
    if (s && !s.done) { if (ok) s.ok++; else s.ng.push(p.id); }
    Object.assign(Q, { phase: 'result', ok, verdict, line: 'bad', ply: 0, sel: null, hint: false });
    renderQuiz();
    startAuto();
  }
  function answerPick() {
    const p = Q.p, u = Q.pick;
    if (!u) return;
    if (u === p.bad) return judge(true, '');
    judge(false, p.jpOf(u) + ' は、悪い手ではありません。');
  }
  function answerPlay(mv) {
    const p = Q.p, u = S.toUsi(mv), name = S.toJapanese(p.pos, mv, null);
    if (p.good.includes(u)) return judge(true, '');
    if (u === p.bad) return judge(false, name + ' は、まさにここで指してはいけない手でした。');
    if (p.others.includes(u)) return judge(true, name + ' も、将棋AIの評価では悪くない手です。この問題で覚えたい手は ' + p.jpOf(p.good[0]) + ' です。');
    judge(false, name + ' は、この問題で覚えたい手とはちがいました。');
  }
  function giveUp() { judge(false, '答えを見てみましょう。'); }

  /* ---------- 進行の再生 ---------- */
  const curLine = () => Q.line === 'bad' ? Q.p.badX : Q.p.goodX;
  function stopAuto() { if (Q.timer) { clearTimeout(Q.timer); Q.timer = null; } }
  function startAuto() {
    stopAuto();
    const step = () => {
      Q.timer = null;
      if (view !== 'quiz' || Q.phase !== 'result' || Q.ply >= curLine().mvs.length) return;
      Q.ply++; renderQuiz();
      Q.timer = setTimeout(step, 1500);
    };
    Q.timer = setTimeout(step, 900);
  }
  function go(d) { stopAuto(); Q.ply = Math.max(0, Math.min(curLine().mvs.length, d)); renderQuiz(); }
  function setLine(k) { Q.line = k; Q.ply = 0; renderQuiz(); startAuto(); }

  /* ---------- 盤 ---------- */
  function pieceEl(pc) {
    const name = S.pieceName(pc);
    return h('div', { class: 'pc t-' + pc.t + (pc.c === S.W ? ' g' : '') + (pc.p ? ' pr' : '') + (name.length > 1 ? ' two' : '') }, name);
  }
  const canMove = () => Q.phase === 'ask' && store.mode === 'play';
  function handEl(pos, c) {
    const me = c === Q.p.me;
    const el = h('div', { class: 'hand ' + (c === S.B ? 'sente' : 'gote') + (me ? ' mine' : ' theirs') },
      h('span', { class: 'who' }, (c === S.B ? '☗ ' : '☖ ') + (me ? 'あなた' : '相手') + (c === S.B ? '（先手）' : '（後手）')));
    let any = false;
    for (const t of S.HAND_ORDER) {
      const n = pos.hands[c][t]; if (!n) continue;
      any = true;
      const sel = Q.sel && Q.sel.drop === t && me;
      el.append(h('div', { class: 'hp' + (sel ? ' sel' : ''), onclick: () => { if (me && canMove()) { Q.sel = sel ? null : { drop: t }; renderQuiz(); } } },
        pieceEl({ c: S.B, t, p: false }), n > 1 ? h('span', { class: 'cnt' }, String(n)) : null));
    }
    if (!any) el.append(h('span', { class: 'none' }, '持ち駒なし'));
    return el;
  }
  function onCell(f, r) {
    if (!canMove()) return;
    const pos = Q.p.pos, pc = S.get(pos, f, r);
    if (Q.sel) {
      const cands = S.legalMoves(pos).filter(m => m.to.f === f && m.to.r === r && (Q.sel.drop ? m.drop === Q.sel.drop : (!m.drop && m.from.f === Q.sel.f && m.from.r === Q.sel.r)));
      if (cands.length === 1) return answerPlay(cands[0]);
      if (cands.length === 2) return askPromote(cands);
    }
    Q.sel = pc && pc.c === Q.p.me && !(Q.sel && Q.sel.f === f && Q.sel.r === r) ? { f, r } : null;
    renderQuiz();
  }
  function askPromote(cands) {
    const dlg = $('#promo'); dlg.hidden = false;
    const fin = pr => { dlg.hidden = true; answerPlay(cands.find(m => !!m.promote === pr)); };
    $('#promo-yes').onclick = () => fin(true); $('#promo-no').onclick = () => fin(false);
  }
  const sqEq = (q, f, r) => q && q.f === f && q.r === r;
  function boardEl(pos, opt) {
    const board = h('div', { class: 'board' });
    for (const r of RANKS()) for (const f of FILES()) {
      const pc = S.get(pos, f, r);
      let cls = 'cell';
      if (opt.last && (sqEq(opt.last.to, f, r) || sqEq(opt.last.from, f, r))) cls += opt.lastBad ? ' last ngmv' : ' last';
      if (sqEq(Q.sel, f, r)) cls += ' sel';
      if (opt.targets.some(t => sqEq(t, f, r))) cls += ' tgt' + (pc ? ' occ' : '');
      if (opt.hint.some(q => sqEq(q, f, r))) cls += ' hint';
      board.append(h('div', { class: cls, 'data-sq': f + '-' + r, onclick: () => onCell(f, r) }, pc ? pieceEl(pc) : null));
    }
    return h('div', { class: 'bgrid' },
      h('div', { class: 'coords' }, FILES().map(x => h('span', {}, String(x)))), h('span', {}),
      board, h('div', { class: 'ranks r9' }, RANKS().map(r => h('span', {}, S.KAN[r]))));
  }

  /* ---------- 問題の画面 ---------- */
  const modeSeg = () => h('div', { class: 'seg' },
    h('button', { class: store.mode === 'pick' ? 'on' : '', onclick: () => setMode('pick') }, 'えらぶ'),
    h('button', { class: store.mode === 'play' ? 'on' : '', onclick: () => setMode('play') }, '指す'));
  const kifuEl = (x, ply, bad) => h('div', { class: 'qkifu' + (bad ? ' bad' : ' good') }, x.jp.map((s, i) =>
    h('span', { class: i + 1 === ply ? 'cur' : i + 1 < ply ? 'done' : '', onclick: () => go(i + 1) }, s)));

  function renderQuiz() {
    const el = $('#view-quiz'); el.innerHTML = '';
    if (!Q.p) {
      el.append(h('div', { class: 'card' }, h('p', {}, '「ホーム」で戦型をえらぶと、問題が始まります。'),
        h('button', { class: 'btn primary', onclick: () => show('home') }, 'ホームへ')));
      return;
    }
    if (Q.phase === 'summary') return renderSummary(el);
    const p = Q.p, s = Q.ses, g = groupOf(p), ask = Q.phase === 'ask';
    const x = curLine();
    const pos = ask ? p.pos : x.positions[Q.ply];
    const opt = { last: null, lastBad: false, targets: [], hint: [] };
    if (ask) {
      if (store.mode === 'pick' && Q.pick) { const m = S.parseUsi(Q.pick); opt.hint = [m.from, m.to].filter(Boolean); }
      if (canMove() && Q.sel) opt.targets = S.legalMoves(pos).filter(m => Q.sel.drop ? m.drop === Q.sel.drop : (!m.drop && m.from.f === Q.sel.f && m.from.r === Q.sel.r)).map(m => m.to);
      if (Q.hint) { const m = S.parseUsi(p.good[0]); opt.hint = [m.from || m.to]; }
    } else if (Q.ply > 0) { opt.last = x.mvs[Q.ply - 1]; opt.lastBad = Q.line === 'bad' && Q.ply === 1; }
    const fl = flipped();
    const handTop = handEl(pos, fl ? S.B : S.W), handBot = handEl(pos, fl ? S.W : S.B);
    const lv = LEVEL[p.level];

    // 吹き出し
    let mood, body;
    if (ask) {
      mood = Q.hint ? 'think' : 'normal';
      body = [
        h('div', { class: 'guide' }, store.mode === 'pick'
          ? (p.level === 'even' || p.level === 'line' ? 'この中で「落とし穴のある手」はどれ？' : 'この中で「やってはいけない手」はどれ？')
          : 'あなた（' + (p.me === S.B ? '先手・下側' : '後手・下側') + '）の番です。正しい手を指してください。'),
        h('div', { class: 'note' }, rich(p.q)),
        Q.hint ? h('div', { class: 'note ok' }, rich('ヒント：' + p.hint)) : null,
        store.mode === 'pick' ? h('div', { class: 'muted' }, Q.pick ? '盤で光っているのが ' + p.jpOf(Q.pick) + ' です。これが答えなら、同じボタンをもう一度押してください。' : '下のボタンを押すと、その手が盤の上で光ります。') : null
      ];
    } else {
      const end = Q.ply >= x.mvs.length;
      mood = Q.ok ? 'happy' : 'oops';
      const head = Q.ply <= 1 && Q.line === 'bad'
        ? h('div', { class: Q.ok ? 'praise' : 'note ng' }, (Q.ok ? '⭕ ' + K.say('praise') : '❌ ') + (Q.verdict ? ' ' + Q.verdict : ''))
        : null;
      body = Q.line === 'bad'
        ? [head,
          h('div', { class: 'ngline' }, h('span', { class: 'lvtag ' + lv.cls }, lv.tag), h('b', {}, (p.level === 'even' || p.level === 'line' ? '落とし穴のある手：' : 'やってはいけない手：') + x.jp[0])),
          kifuEl(x, Q.ply, true),
          h('div', { class: 'note' }, rich(p.why)),
          end ? h('div', { class: 'note ng' }, rich('▶ ' + p.badEnd)) : null,
          end ? h('div', { class: 'aibox' }, rich('AI評価：' + (p.level === 'line' ? 'この手の直後は「' + evalWord(p.ai.bad) + '」ですが、上の進行のとちゅうで「' + evalWord(p.ai.end) + '」になります。' : 'この手のあとは「' + evalWord(p.ai.bad) + '」、正しい手なら「' + evalWord(p.ai.good) + '」。') + lv.text)) : null]
        : [h('div', { class: 'ngline' }, h('span', { class: 'lvtag lv-good' }, '正しい手'), h('b', {}, p.good.map(u => p.jpOf(u)).join(' または '))),
          kifuEl(x, Q.ply, false),
          h('div', { class: 'note' }, rich(p.fix)),
          end && p.goodEnd ? h('div', { class: 'note ok' }, rich('▶ ' + p.goodEnd)) : null,
          p.goodAi ? h('div', { class: 'aibox' }, '2手目からは、将棋AIが読んだ進行の一例です。') : null];
    }
    const msg = h('div', { class: 'qs-msg' }, sensei(mood, body));

    // 操作ボタン
    let acts;
    if (ask && store.mode === 'pick') {
      acts = [h('div', { class: 'choices n' + Q.choices.length }, Q.choices.map(u =>
        h('button', { class: 'btn choice' + (Q.pick === u ? ' active' : ''), onclick: () => { if (Q.pick === u) return answerPick(); Q.pick = u; renderQuiz(); } },
          h('b', {}, p.jpOf(u)), h('small', {}, Q.pick === u ? 'もう一度で決定' : '\u00a0'))))];
    } else if (ask) {
      acts = [h('div', { class: 'qs-row' },
        h('button', { class: 'btn', onclick: () => { Q.hint = true; renderQuiz(); }, disabled: Q.hint }, '💡 ヒント'),
        h('button', { class: 'btn grow', onclick: giveUp }, '答えを見る'))];
    } else {
      const n = x.mvs.length, last = s && s.i + 1 >= s.ids.length;
      acts = [h('div', { class: 'qs-row' },
        h('div', { class: 'seg lines' },
          h('button', { class: Q.line === 'bad' ? 'on' : '', onclick: () => setLine('bad') }, '悪い手'),
          h('button', { class: Q.line === 'good' ? 'on' : '', onclick: () => setLine('good') }, '正しい手')),
        h('button', { class: 'btn', 'aria-label': '1手戻る', disabled: Q.ply === 0, onclick: () => go(Q.ply - 1) }, '◀'),
        h('button', { class: 'btn', 'aria-label': '1手進める', disabled: Q.ply === n, onclick: () => go(Q.ply + 1) }, '▶'),
        h('button', { class: 'btn primary grow', onclick: nextProblem }, last ? '結果 ▶' : '次の問題 ▶'))];
      body.push(h('div', { class: 'again' }, h('button', { class: 'btn sm', onclick: () => { openProblem(p.id); renderQuiz(); } }, 'この問題をもう一度')));
    }
    const no = g.items.indexOf(p) + 1;
    el.append(h('div', { class: 'qs' + (fl ? ' flip' : '') + (ask ? ' ask' : ' res') },
      h('div', { class: 'qs-top' },
        h('button', { class: 'btn sm qs-home', 'aria-label': 'ホームへ戻る', onclick: () => show('home') }, '‹ ホーム'),
        h('div', { class: 'qs-title' }, h('b', {}, g.name + ' 第' + no + '問' + (s && s.ids.length > 1 ? '（' + (s.review ? '復習 ' : '') + (s.i + 1) + '/' + s.ids.length + '）' : '')),
          h('span', {}, ask ? (store.mode === 'pick' ? '悪い手を当てる' : '正しい手を指す') : p.title)),
        modeSeg()),
      h('div', { class: 'qs-left' }, handTop, h('div', { class: 'qs-board' }, boardEl(pos, opt)), handBot),
      msg,
      h('div', { class: 'qs-acts' }, acts)));
  }

  function renderSummary(el) {
    const s = Q.ses, all = s.ok === s.ids.length;
    s.done = true;
    const ngs = s.ng.map(byId);
    el.append(h('div', { class: 'card' },
      sensei(all ? 'cheer' : 'happy',
        h('div', { class: 'praise' }, s.label + '：' + s.ids.length + '問中 ' + s.ok + '問 正解'),
        h('div', { class: 'note' }, all ? '全問正解です！ この調子でいきましょう♪' : 'おつかれさまでした。まちがえた問題は「復習」にためてあります。もう一度やると、ぐっと身につきますよ。')),
      ngs.length ? h('div', {}, h('h3', { class: 'sec' }, 'まちがえた問題'), ngs.map(p => problemRow(p))) : null,
      h('div', { class: 'row', style: 'margin-top:14px' },
        ngs.length ? h('button', { class: 'btn primary', onclick: () => startSession(s.ng.slice(), '復習', true) }, 'まちがえた問題を復習 ▶') : null,
        h('button', { class: ngs.length ? 'btn' : 'btn primary', onclick: () => show('home') }, 'ホームへ'))));
  }

  /* ---------- ホーム ---------- */
  const statusMark = p => {
    const r = peek(p.id);
    if (r.review) return h('span', { class: 'mk ng', title: 'まちがえた（復習待ち）' }, '✕');
    if (cleared(p)) return h('span', { class: 'mk ok', title: '正解ずみ' }, r.pick === 'ok' && r.play === 'ok' ? '◎' : '○');
    return h('span', { class: 'mk', title: 'まだ' }, '・');
  };
  const problemRow = p => h('button', { class: 'prow', onclick: () => startSession([p.id], groupOf(p).name) },
    statusMark(p), h('span', { class: 'ptitle' }, (groupOf(p).items.indexOf(p) + 1) + '. ' + (tried(p) ? p.title : 'まだ解いていない問題')),
    h('span', { class: 'lvtag ' + LEVEL[p.level].cls }, tried(p) ? LEVEL[p.level].tag : '？'));
  const openGroups = new Set();

  function renderHome() {
    const el = $('#view-home'); el.innerHTML = '';
    const total = PROBLEMS.length, done = PROBLEMS.filter(cleared).length, rv = reviewList();
    const both = PROBLEMS.filter(p => peek(p.id).pick === 'ok' && peek(p.id).play === 'ok').length;
    const nextG = GROUPS.find(g => g.items.some(p => !cleared(p)));
    const greet = !store.seen ? 'greetNew' : rv.length >= 3 ? 'greetDue' : total && done === total ? 'greetDone' : 'greet';
    const cont = () => { const ids = nextG.items.filter(p => !cleared(p)).map(p => p.id); startSession(ids, nextG.name); };
    el.append(h('div', { class: 'card' },
      sensei(greet === 'greetDone' ? 'cheer' : 'normal', h('div', { class: 'note' }, K.say(greet))),
      h('div', { class: 'row hero-acts' },
        nextG ? h('button', { class: 'btn primary big', onclick: cont }, (store.seen ? 'つづきから' : 'はじめる') + '（' + nextG.name + '）▶') : null,
        rv.length ? h('button', { class: 'btn big', onclick: () => startSession(rv.map(p => p.id), '復習', true) }, '復習する（' + rv.length + '問）▶') : null)));
    el.append(h('div', { class: 'grid g4' },
      h('div', { class: 'card stat' }, h('div', { class: 'ring', style: '--p:' + (total ? done / total * 100 : 0) }, h('div', {}, done + '/' + total, h('small', {}, '正解ずみ'))), h('div', { class: 'lbl' }, '進み具合')),
      h('div', { class: 'card stat' }, h('div', { class: 'num' }, String(rv.length)), h('div', { class: 'lbl' }, '復習待ち（まちがえた問題）'),
        h('button', { class: 'btn sm', style: 'margin-top:8px', disabled: !rv.length, onclick: () => startSession(rv.map(p => p.id), '復習', true) }, 'まとめて復習')),
      h('div', { class: 'card stat' }, h('div', { class: 'num' }, String(both)), h('div', { class: 'lbl' }, '「えらぶ」「指す」両方で正解 ◎')),
      h('div', { class: 'card stat' }, h('div', { class: 'lbl', style: 'margin-bottom:6px' }, '出題のしかた'), modeSegHome(),
        h('div', { class: 'muted', style: 'margin-top:6px' }, store.mode === 'pick' ? '候補の中から悪い手を当てます' : '盤の駒を動かして正しい手を指します'))));
    el.append(h('h3', { class: 'sec' }, '戦型ごとの問題'));
    for (const g of GROUPS) {
      const n = g.items.length, d = g.items.filter(cleared).length, r = g.items.filter(p => peek(p.id).review).length;
      if (!n) { el.append(h('div', { class: 'card todo-card' }, h('div', { class: 'chap-head' }, h('h3', {}, g.name), h('span', { class: 'badge' }, '準備中')), h('p', { class: 'muted', style: 'margin:.3rem 0 0' }, g.desc))); continue; }
      const rest = g.items.filter(p => !cleared(p)).map(p => p.id);
      el.append(h('div', { class: 'card' },
        h('div', { class: 'chap-head' }, h('h3', {}, g.name), h('span', { class: 'muted' }, d + ' / ' + n + ' 問 正解' + (r ? '・復習待ち ' + r : ''))),
        h('p', { class: 'muted', style: 'margin:.3rem 0 .6rem' }, rich(g.desc)),
        h('div', { class: 'bar' }, h('i', { style: 'width:' + (d / n * 100) + '%' })),
        h('div', { class: 'row', style: 'margin-top:12px' },
          rest.length && rest.length < n ? h('button', { class: 'btn primary', onclick: () => startSession(rest, g.name) }, 'つづきから ▶') : null,
          h('button', { class: rest.length && rest.length < n ? 'btn' : 'btn primary', onclick: () => startSession(g.items.map(p => p.id), g.name) }, '1問目から ▶'),
          r ? h('button', { class: 'btn', onclick: () => startSession(g.items.filter(p => peek(p.id).review).map(p => p.id), '復習', true) }, 'この戦型を復習（' + r + '）') : null),
        h('details', Object.assign({ class: 'plist', ontoggle: e => { if (e.target.open) openGroups.add(g.id); else openGroups.delete(g.id); } }, openGroups.has(g.id) ? { open: '' } : {}),
          h('summary', {}, '問題の一覧'), g.items.map(problemRow))));
    }
    el.append(h('div', { class: 'card' }, h('h3', {}, '記録について'),
      h('p', { class: 'muted' }, '進み具合は、この端末のブラウザの中だけに保存されます。ブラウザのデータを消すと記録も消えます。'),
      h('button', { class: 'btn sm', onclick: () => { if (confirm('これまでの記録をすべて消します。よろしいですか？')) { store.recs = {}; store.seen = false; save(); renderHome(); } } }, '記録をリセット')));
  }
  const modeSegHome = () => h('div', { class: 'seg' },
    h('button', { class: store.mode === 'pick' ? 'on' : '', onclick: () => { store.mode = 'pick'; save(); renderHome(); } }, 'えらぶ'),
    h('button', { class: store.mode === 'play' ? 'on' : '', onclick: () => { store.mode = 'play'; save(); renderHome(); } }, '指す'));

  /* ---------- ヘルプ・用語集 ---------- */
  function renderHelp() {
    const el = $('#view-help'); el.innerHTML = '';
    el.append(h('div', { class: 'card' }, h('h3', {}, '使い方'),
      h('ul', { class: 'plain' },
        h('li', {}, h('b', {}, 'えらぶ'), '：3つほどの候補から「やってはいけない手」を当てます。候補を押すと、その手が盤の上で光ります。'),
        h('li', {}, h('b', {}, '指す'), '：盤の駒を自分で動かして「正しい手」を指します。動かしたい駒 → 行き先のマス、の順に押してください。持ち駒は、駒台の駒を押してからマスを押します。'),
        h('li', {}, '答えたあとは、悪い手を指すとどうなるかが盤の上で自動的に進みます。◀ ▶ で1手ずつ見直せます。「正しい手の進行」に切り替えると、良い進め方が見られます。'),
        h('li', {}, 'まちがえた問題は「復習」にたまります。ホームからまとめて解き直せます。正解すると復習から外れます。'),
        h('li', {}, '解説の中の ', h('span', { class: 'term' }, '点線の言葉'), ' を押すと意味が出ます。', h('span', { class: 'sq' }, '８八'), ' のようなマスの名前を押すと、盤のそのマスが光ります。'))));
    el.append(h('div', { class: 'card' }, h('h3', {}, '盤の見かた'),
      h('ul', { class: 'plain' },
        h('li', {}, 'あなたの駒はいつも盤の下側で、上向きです。相手の駒は逆さ向きで表示されます。'),
        h('li', {}, 'あなたが後手の問題では、盤を180度回して、あなたが下側になるように表示します。上と右の数字も入れ替わります。'),
        h('li', {}, 'マスの名前は「たての数字（筋）→ よこの漢数字（段）」の順に読みます。「７六」は、7の列の、六の行です。'),
        h('li', {}, '▲は先手、△は後手の手を表します。「▲７六歩」は、先手が7六に歩を動かした、という意味です。'))));
    el.append(h('div', { class: 'card' }, h('h3', {}, '「悪さの強さ」のしるし'),
      h('p', { class: 'muted' }, '同じ「やってはいけない手」でも、悪さには強弱があります。将棋AIで調べた結果をもとに、5段階のしるしを付けています。'),
      h('dl', { class: 'gloss' }, Object.keys(LEVEL).flatMap(k => [h('dt', {}, h('span', { class: 'lvtag ' + LEVEL[k].cls }, LEVEL[k].tag)), h('dd', {}, LEVEL[k].text)]))));
    for (const g of GL.groups) {
      el.append(h('div', { class: 'card' }, h('h3', {}, '用語：' + g.name),
        h('dl', { class: 'gloss' }, GL.terms.filter(t => t.g === g.id).flatMap(t => [h('dt', {}, t.t), h('dd', {}, t.d)]))));
    }
  }

  show('home');
  window.addEventListener('pagehide', save);
})();
