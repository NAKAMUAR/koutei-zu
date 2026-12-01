// 朝の割り振りの取り込み。実行: node test/morningAssign.test.mjs
// 名前・案件はすべて作り物。
import assert from 'node:assert/strict';
import {
  normName, projectKey, viewCodeOf, shortViewLabel, parseViewTokens, viewMatches,
  parseMorningText, buildMorningPlan, todayProjectList, releasePins, planMorningOrder, buildAssigneeMessage,
} from '../src/lib/morningAssign.js';
import { computeProjectOrder, scheduleTasks } from '../src/lib/schedule.js';

// ---- 名前・案件・視点の読み方 ----
assert.equal(normName('Ms.Alpha(new)'), 'alphanew');
assert.equal(normName('Ms. Alpha to'), 'alphato');
assert.equal(normName('alpha to'), 'alphato');
assert.equal(projectKey('esaki.48'), 'ESAKI.48');
assert.equal(projectKey('OFFICE 209'), 'OFFICE.209');
assert.equal(projectKey('xyz.08'), 'XYZ.8');
assert.equal(projectKey('OFFICE055'), 'OFFICE.55');
assert.equal(projectKey('〇〇様邸'), '');
assert.deepEqual(viewCodeOf('INE1_2F'), { letters: 'INE', num: 1, suffix: '2F' });
assert.deepEqual(viewCodeOf('EX1-A'), { letters: 'EX', num: 1, suffix: 'A' });
assert.equal(shortViewLabel('INE1'), 'IN1');
assert.equal(shortViewLabel('EXE2_2F'), 'EX2_2F');
assert.equal(shortViewLabel('EXCB1'), 'EXCB1');
assert.deepEqual(parseViewTokens('IN1,2').map(t => t.label), ['IN1', 'IN2']);
assert.deepEqual(parseViewTokens('EX1, EX2').map(t => t.label), ['EX1', 'EX2']);
assert.deepEqual(parseViewTokens('IN1_2F,IN2').map(t => t.label), ['IN1_2F', 'IN2']);
assert.equal(parseViewTokens('全部お願いします'), null);
// 目線の E の違いは同じ視点とみなす。番号違い・区分違いは当たらない
assert.ok(viewMatches('INE1', parseViewTokens('IN1')[0]));
assert.ok(viewMatches('IN1', parseViewTokens('IN1')[0]));
assert.ok(viewMatches('INE1_2F', parseViewTokens('IN1')[0]), '部屋名が書いていなければ部屋は問わない');
assert.ok(!viewMatches('INE1_3F', parseViewTokens('IN1_2F')[0]));
assert.ok(!viewMatches('INE10', parseViewTokens('IN1')[0]));
assert.ok(!viewMatches('EXCB1', parseViewTokens('EX1')[0]));
assert.ok(!viewMatches('EXE1', parseViewTokens('IN1')[0]));

// ---- 朝の文の読み取り ----
const MORNING = `@All
各自担当案件のすべて確認とスケジュール報告をお願いします。

Ms.Alpha
①xyz.08_IN2

Ms.Bravo
①OFFICE 209
修正内容：会議室のガラスは均等割にしてください。
椅子の色は指定どおり。
②office.214

Mr.Charlie


Mr.Delta
①ABC.371_IN1,2
②zz.5
`;
const parsed = parseMorningText(MORNING);
assert.deepEqual(parsed.persons.map(p => p.name), ['Ms.Alpha', 'Ms.Bravo', 'Mr.Charlie', 'Mr.Delta']);
assert.deepEqual(parsed.persons[1].items.map(i => [i.rank, i.code, i.viewText]), [[1, 'OFFICE.209', ''], [2, 'OFFICE.214', '']]);
assert.equal(parsed.persons[1].items[0].note, '修正内容：会議室のガラスは均等割にしてください。\n椅子の色は指定どおり。');
assert.equal(parsed.persons[2].items.length, 0, '何も書いていない担当者');
assert.deepEqual(parsed.persons[3].items[0].views.map(v => v.label), ['IN1', 'IN2']);
assert.equal(parsed.persons[0].items[0].code, 'XYZ.8');

// ---- 保存する内容の案 ----
let seq = 0;
const T = (o) => ({ id: `t${++seq}`, status: 'pending', priority: seq, createdAt: seq, hours: 4, completedHours: 0, companyName: o.companyName || 'C1', stepName: 'ホワイト', ...o });
const tasks = [
  T({ projectName: 'Pオフィス209', projectNameInternal: 'OFFICE.209', viewpointName: 'INE1', assignee: 'Charlie' }),
  T({ projectName: 'Pオフィス209', projectNameInternal: 'OFFICE.209', viewpointName: 'INE1', assignee: 'Charlie', stepName: 'カラー', status: 'done' }),
  T({ projectName: 'Pオフィス214', projectNameInternal: 'OFFICE214', viewpointName: 'EXE1', assignee: 'Bravo' }),
  T({ projectName: 'Pエックス8', projectNameInternal: 'XYZ.8', viewpointName: 'INE1', assignee: 'Alpha to' }),
  T({ projectName: 'Pエックス8', projectNameInternal: 'XYZ.8', viewpointName: 'INE2', assignee: 'Echo' }),
  T({ projectName: 'Pエービー371', projectNameInternal: 'ABC.371', viewpointName: 'INE1', assignee: 'Echo' }),
  T({ projectName: 'Pエービー371', projectNameInternal: 'ABC.371', viewpointName: 'INE2', assignee: 'Echo' }),
  T({ projectName: 'Pエービー371', projectNameInternal: 'ABC.371', viewpointName: 'EXE1', assignee: 'Echo' }),
  T({ projectName: 'Pエービー371', projectNameInternal: 'ABC.371', viewpointName: 'INE2', assignee: 'Foxtrot', supportOf: 't7', stepName: 'ホワイト（サポート）' }),
  T({ projectName: 'Pほか', projectNameInternal: 'QQ.1', viewpointName: 'EXE1', assignee: 'Echo' }),
];
const assignees = ['Alpha to', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
let plan = buildMorningPlan(parsed, tasks, { assignees });
assert.equal(plan.persons[0].assignee, '', 'Ms.Alpha は名前が完全には合わないので自動では当てない');
assert.equal(plan.persons[1].assignee, 'Bravo');
assert.equal(plan.persons[2].empty, true);
// ①ABC.371_IN1,2 → INE1・INE2 だけ。EXE1 とサポートの作業は動かさない
const delta = plan.persons[3];
assert.deepEqual(delta.items[0].viewpoints.map(v => v.viewpointName), ['INE1', 'INE2']);
assert.ok(delta.items[1].projectMissing, 'zz.5 は見つからない');
const ids = plan.changes.map(c => c.id).sort();
// Bravo：OFFICE.209 の未完了（t1）を Charlie → Bravo。完了の t2 は触らない。OFFICE214（t3）はすでに Bravo
// Delta：t6・t7（Echo → Delta）。t8（EXE1）・t9（サポート）は触らない
assert.deepEqual(ids, ['t1', 't6', 't7']);
assert.ok(plan.changes.every(c => (c.id === 't1' ? c.to === 'Bravo' : c.to === 'Delta')));
// 名前を選び直す・見つからない案件を選ぶ・合わない視点を選ぶ
plan = buildMorningPlan(parsed, tasks, {
  assignees,
  nameMap: { alpha: 'Alpha to' },
  projectPicks: { '3-1': 'Pほか' },
});
assert.equal(plan.persons[0].assignee, 'Alpha to');
assert.deepEqual(plan.persons[0].items[0].viewpoints.map(v => v.viewpointName), ['INE2']);
assert.ok(plan.changes.some(c => c.id === 't5' && c.to === 'Alpha to'), 'IN2 は INE2（今は Echo）');
assert.ok(plan.changes.some(c => c.id === 't10' && c.to === 'Delta'));
assert.deepEqual(plan.rankedProjects, [['Pエックス8'], ['Pオフィス209', 'Pオフィス214'], [], ['Pエービー371', 'Pほか']]);
// 合わない視点：選べる候補はその案件の視点。'' を選ぶと使わない
const p2 = parseMorningText('Mr.Delta\n①ABC.371_IN9');
let pl = buildMorningPlan(p2, tasks, { assignees });
assert.deepEqual(pl.persons[0].items[0].unmatchedViews.map(u => [u.label, u.candidates.sort().join(',')]), [['IN9', 'EXE1,INE1,INE2']]);
pl = buildMorningPlan(p2, tasks, { assignees, viewPicks: { '0-0::IN9': 'EXE1' } });
assert.deepEqual(pl.changes.map(c => c.id), ['t8']);
pl = buildMorningPlan(p2, tasks, { assignees, viewPicks: { '0-0::IN9': '' } });
assert.deepEqual(pl.changes, []);
// 「取り込まない」（nameMap で ''）の担当者は何も変えない
pl = buildMorningPlan(parsed, tasks, { assignees, nameMap: { bravo: '', delta: '' } });
assert.deepEqual(pl.changes, []);

// ---- 今日の順番 ----
assert.deepEqual(todayProjectList([['A1', 'A2'], ['B1'], ['C1', 'C2', 'C3']]), ['A1', 'B1', 'C1', 'A2', 'C2', 'C3']);
const full = ['X', 'Y', 'A1', 'Z', 'B1', 'W'];
let r = planMorningOrder(full, [['A1'], ['B1']], null, '2026-12-01');
assert.deepEqual(r.order, ['A1', 'B1', 'X', 'Y', 'Z', 'W']);
assert.deepEqual(r.state, { date: '2026-12-01', projects: ['A1', 'B1'], before: full });
// 次の日：前の日に先頭へ出した A1 は、今日の文に無いので元の位置（Y の後ろ）へ戻る
const r2 = planMorningOrder(r.order, [['B1'], ['W']], r.state, '2026-12-02');
assert.deepEqual(r2.order, ['B1', 'W', 'X', 'Y', 'A1', 'Z']);
assert.deepEqual(releasePins(r.order, r.state), full);
// 同じ日の取り直しも、前の取り込みの前の並びに戻してから入れ直す
const r3 = planMorningOrder(r.order, [['Z']], r.state, '2026-12-01');
assert.deepEqual(r3.order, ['Z', 'X', 'Y', 'A1', 'B1', 'W']);
// 進行中でなくなった案件は並びに入れない
assert.deepEqual(planMorningOrder(['X'], [['GONE', 'X']], null, 'd').order, ['X']);

// 取り込んだ順番が予定に効く：Echo の作業 QQ.1 を ① にすると、Echo の今日の先頭が QQ.1 になる。
// ほかの担当者（Bravo）の作業の順は変わらない
{
  const settings = { morningStart: '08:00', morningEnd: '12:00', afternoonStart: '13:00', afternoonEnd: '17:00', absences: [], overtimes: [] };
  const now = new Date();
  const active = tasks.filter(t => t.status !== 'done');
  const before = computeProjectOrder(active, []);
  const p = parseMorningText('Mr.Echo\n①QQ.1\n②ABC.371');
  const pn = buildMorningPlan(p, tasks, { assignees });
  const { order } = planMorningOrder(before, pn.rankedProjects, null, 'd');
  const sch = scheduleTasks(tasks, settings, order, now).active;
  const echo = sch.filter(t => t.assignee === 'Echo').map(t => t.projectName);
  assert.equal(echo[0], 'Pほか');
  assert.equal(echo[1], 'Pエービー371');
  const bravoBefore = scheduleTasks(tasks, settings, before, now).active.filter(t => t.assignee === 'Bravo').map(t => t.id);
  const bravoAfter = sch.filter(t => t.assignee === 'Bravo').map(t => t.id);
  assert.deepEqual(bravoAfter, bravoBefore);
}

// ---- サマリーの「担当者ごとの案件メッセージ」と行き来できる ----
{
  const settings = { morningStart: '08:00', morningEnd: '12:00', afternoonStart: '13:00', afternoonEnd: '17:00', absences: [], overtimes: [] };
  const p = parseMorningText(MORNING);
  const pn = buildMorningPlan(p, tasks, { assignees, nameMap: { alpha: 'Alpha to' }, projectPicks: { '3-1': 'Pほか' } });
  const changed = new Map(pn.changes.map(c => [c.id, c.to]));
  const after = tasks.map(t => (changed.has(t.id) ? { ...t, assignee: changed.get(t.id) } : t));
  const active = after.filter(t => t.status !== 'done');
  const { order } = planMorningOrder(computeProjectOrder(active, []), pn.rankedProjects, null, 'd');
  const sch = scheduleTasks(after, settings, order, new Date()).active;
  const msg = buildAssigneeMessage(sch, assignees);
  assert.ok(msg.startsWith('@All'));
  assert.match(msg, /Bravo\n①OFFICE\.209\n②OFFICE214/, '取り込んだ順番で出る（登録順ではない）');
  assert.match(msg, /Delta\n①ABC\.371_IN1,IN2\n②QQ\.1/, '案件の一部の視点だけ持つ人には視点を付ける');
  assert.match(msg, /Alpha to\n①XYZ\.8\n/, '案件の視点をすべて持つ人には視点を付けない');
  assert.match(msg, /Foxtrot\n①ABC\.371_IN2/, 'サポートで入っている人も出る');
  // 出した文をもう一度取り込んでも、担当も順番も変わらない
  const back = parseMorningText(msg, { knownNames: assignees });
  const pb = buildMorningPlan(back, after, { assignees });
  assert.deepEqual(pb.changes, [], '担当は変わらない');
  const again = planMorningOrder(order, pb.rankedProjects, null, 'd').order;
  for (const a of assignees) {
    const s1 = sch.filter(t => t.assignee === a).map(t => t.id);
    const s2 = scheduleTasks(after, settings, again, new Date()).active.filter(t => t.assignee === a).map(t => t.id);
    assert.deepEqual(s2, s1, `${a} の作業の順は同じ`);
  }
}

console.log('morningAssign: ok');
