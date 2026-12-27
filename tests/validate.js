/* 問題データの検証：局面が成り立つか、手順がすべて指せるか、文章と用語集に抜けがないか。
 * 使い方: node tests/validate.js */
'use strict';
const path = require('path');
const S = require(path.join(__dirname, '../js/engine.js'));
const DATA = require(path.join(__dirname, '../js/problems.js'));
const GL = require(path.join(__dirname, '../js/glossary.js'));

const errs = [];
const TOTAL = { P: 18, L: 4, N: 4, S: 4, G: 4, B: 2, R: 2, K: 2 };
const LEVELS = ['never', 'bad', 'mild', 'line', 'even'];
const groupIds = new Set(DATA.groups.map(g => g.id));
const ids = new Set();

function checkPosition(id, pos) {
  const cnt = { P: 0, L: 0, N: 0, S: 0, G: 0, B: 0, R: 0, K: 0 }, kings = [0, 0];
  for (let f = 1; f <= 9; f++) {
    const pawns = [0, 0];
    for (let r = 1; r <= 9; r++) {
      const pc = S.get(pos, f, r);
      if (!pc) continue;
      cnt[pc.t]++;
      if (pc.t === 'K') kings[pc.c]++;
      if (pc.t === 'P' && !pc.p) pawns[pc.c]++;
      if (!pc.p && S.mustPromote(pc.c, pc.t, r)) errs.push(`${id}: ${f}筋${r}段に動けない駒がある`);
    }
    if (pawns[0] > 1 || pawns[1] > 1) errs.push(`${id}: ${f}筋が二歩`);
  }
  for (const c of [0, 1]) for (const t in pos.hands[c]) cnt[t] += pos.hands[c][t];
  for (const t in TOTAL) if (cnt[t] !== TOTAL[t]) errs.push(`${id}: 駒 ${t} が ${cnt[t]} 枚（本来 ${TOTAL[t]} 枚）`);
  if (kings[0] !== 1 || kings[1] !== 1) errs.push(`${id}: 玉の数がおかしい`);
  else if (S.inCheck(pos, 1 - pos.turn)) errs.push(`${id}: 手番でない側に王手がかかっている`);
}
function checkLine(id, label, pos, usis) {
  let p = pos;
  usis.forEach((u, i) => {
    if (!p) return;
    const mv = S.parseUsi(u);
    if (!S.isLegal(p, mv)) { errs.push(`${id}: ${label}の${i + 1}手目 ${u} が指せない`); p = null; return; }
    p = S.apply(p, mv);
  });
}

for (const p of DATA.problems) {
  if (ids.has(p.id)) errs.push(`${p.id}: id が重複`);
  ids.add(p.id);
  if (!groupIds.has(p.group)) errs.push(`${p.id}: 戦型 ${p.group} がない`);
  if (!LEVELS.includes(p.level)) errs.push(`${p.id}: level が不正`);
  for (const k of ['title', 'q', 'hint', 'why', 'badEnd', 'fix', 'goodEnd']) if (!p[k] || !String(p[k]).trim()) errs.push(`${p.id}: ${k} が空`);
  const pos = S.fromSfen(p.sfen);
  if (S.toSfen(pos) !== p.sfen) errs.push(`${p.id}: SFEN の書き方が標準形でない`);
  checkPosition(p.id, pos);
  if (!p.badLine.length || p.badLine[0] !== p.bad) errs.push(`${p.id}: 悪い手順の1手目が bad と違う`);
  if (!p.good.length || p.goodLine[0] !== p.good[0]) errs.push(`${p.id}: 正しい手順の1手目が good と違う`);
  if (p.good.includes(p.bad) || p.others.includes(p.bad)) errs.push(`${p.id}: 悪い手が、良い手の一覧に入っている`);
  if (p.others.some(u => p.good.includes(u))) errs.push(`${p.id}: others と good が重複`);
  checkLine(p.id, '悪い手順', pos, p.badLine);
  checkLine(p.id, '正しい手順', pos, p.goodLine);
  for (const u of p.good.concat(p.others)) checkLine(p.id, '候補の手', pos, [u]);
  for (const k of ['bad', 'good', 'end']) if (typeof p.ai[k] !== 'number') errs.push(`${p.id}: ai.${k} がない`);
}

const seen = new Set();
for (const t of GL.terms) {
  for (const w of [t.t].concat(t.also || [])) { if (seen.has(w)) errs.push(`用語集: 「${w}」が重複`); seen.add(w); }
  if (!t.d || !GL.groups.some(g => g.id === t.g)) errs.push(`用語集: 「${t.t}」の説明か分類がない`);
}

if (errs.length) { console.error(errs.join('\n')); console.error(`\nNG: ${errs.length} 件`); process.exit(1); }
console.log(`OK: 問題 ${DATA.problems.length} 問・用語 ${GL.terms.length} 語を確認しました`);
