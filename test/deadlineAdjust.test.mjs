// 納期調整依頼。実行: node test/deadlineAdjust.test.mjs
// 名前・案件はすべて作り物。
import assert from 'node:assert/strict';
import { buildDeadlineAdjustText, computeDeadlineReport } from '../src/lib/deadlineAdjust.js';
import { addDays, fmtYMD, isNonWorkingDay, startOfDay } from '../src/lib/utils.js';
import { scheduleTasks } from '../src/lib/schedule.js';

// ---- 予定（scheduledEnd）から、遅れ・余りなしを案件ごとにまとめる ----
const D = (ymd, min = 17 * 60) => ({ scheduledEnd: new Date(`${ymd}T00:00:00`), scheduledEndMin: min });
const active = [
  // 案件A：EX1 は納期 12/10 に 12/12 終了（2日遅れ）、IN1 は間に合う
  { projectName: '案件A', projectNameInternal: 'AA.1', companyName: 'C1', customerContact: '山田様', viewpointName: 'EXE1', deadline: '2026-12-10', ...D('2026-12-11') },
  { projectName: '案件A', projectNameInternal: 'AA.1', companyName: 'C1', customerContact: '山田様', viewpointName: 'EXE1', deadline: '2026-12-10', ...D('2026-12-12', 10 * 60) },
  { projectName: '案件A', projectNameInternal: 'AA.1', companyName: 'C1', viewpointName: 'INE1', deadline: '2026-12-10', ...D('2026-12-09') },
  // 案件B：案件の納期（projectDeadline）の当日に終わる → 余りなし
  { projectName: '案件B', companyName: 'C2', viewpointName: 'EXE1', projectDeadline: '2026-12-08', ...D('2026-12-08') },
  // 案件C：納期なし → 出さない
  { projectName: '案件C', companyName: 'C2', viewpointName: 'EXE1', ...D('2026-12-20') },
  // 案件D：5日遅れ（遅れの大きい順で先頭）
  { projectName: '案件D', companyName: 'C3', viewpointName: 'IN2', deadline: '2026-12-01', ...D('2026-12-06') },
  // 案件E：まだ予定に入っていない（0時間など）→ 出さない
  { projectName: '案件E', companyName: 'C3', viewpointName: 'IN1', deadline: '2026-12-01', scheduledEnd: null },
];
const rep = computeDeadlineReport(active);
assert.deepEqual(rep.map(r => [r.projectName, r.status, r.deadline, r.endYmd, r.lateDays]), [
  ['案件D', 'late', '2026-12-01', '2026-12-06', 5],
  ['案件A', 'late', '2026-12-10', '2026-12-12', 2],
  ['案件B', 'tight', '2026-12-08', '2026-12-08', 0],
]);
assert.deepEqual(rep[1].viewpoints.map(v => [v.viewpointName, v.status]), [['EXE1', 'late']], '間に合う視点は出さない');
assert.equal(rep[1].customerContact, '山田様');

// ---- 依頼の文 ----
const text = buildDeadlineAdjustText(rep[1]);
assert.equal(text.split('\n')[0], '山田様');
assert.match(text, /案件Aの納期についてご相談がございます。/);
assert.match(text, /ご希望の12\/10\(木\)納品に向けて調整いたしましたが、現在お預かりしている案件の制作順の都合により、12\/12\(土\)の納品とさせていただけませんでしょうか。/);
assert.match(text, /12\/10\(木\)までの納品が必要な場合は、ほかの案件との制作順の入れ替えについてご指示いただけますと幸いでございます。/);
assert.ok(text.endsWith('お手数をお掛けしますが、ご確認のほどよろしくお願いいたします'));
assert.equal(buildDeadlineAdjustText({ ...rep[0], customerContact: '' }).split('\n')[0], '【ご担当者名】さん');
assert.equal(buildDeadlineAdjustText({ ...rep[0], customerContact: '佐藤' }).split('\n')[0], '佐藤さん');

// ---- 実際のスケジューラで：新しい案件は一番後ろ（priority 99）のまま。順番は入れ替えない ----
{
  const settings = { morningStart: '08:00', morningEnd: '12:00', afternoonStart: '13:00', afternoonEnd: '17:00', absences: [], overtimes: [] };
  const now = new Date();
  const workdays = [];
  for (let d = startOfDay(now); workdays.length < 10; d = addDays(d, 1)) if (!isNonWorkingDay(d)) workdays.push(fmtYMD(d));
  // 1人で 1日 8時間。前の案件 P1 が 16 時間（2日）、あとから来た P2（4時間）の納期は 1日目
  const tasks = [
    { id: 'a', projectName: 'P1', companyName: 'C1', viewpointName: 'EX1', assignee: 'X', hours: 16, completedHours: 0, priority: 1, createdAt: 1, status: 'pending', stepName: 'ホワイト' },
    { id: 'b', projectName: 'P2', companyName: 'C1', viewpointName: 'EX1', assignee: 'X', hours: 4, completedHours: 0, priority: 99, createdAt: 2, status: 'pending', stepName: 'ホワイト', deadline: workdays[0] },
    { id: 'c', projectName: 'P3', companyName: 'C1', viewpointName: 'EX1', assignee: 'X', hours: 4, completedHours: 0, priority: 100, createdAt: 3, status: 'pending', stepName: 'ホワイト', deadline: workdays[3] },
  ];
  const sch = scheduleTasks(tasks, settings, [], now).active;
  assert.deepEqual(sch.map(t => t.id), ['a', 'b', 'c'], '納期の早い P2 も一番後ろのまま（自動で前に出さない）');
  const r = computeDeadlineReport(sch);
  assert.equal(r.length, 1);
  assert.equal(r[0].projectName, 'P2');
  assert.equal(r[0].status, 'late');
  assert.ok(r[0].lateDays >= 2);
  // 一覧を作っても予定は変わらない
  assert.deepEqual(scheduleTasks(tasks, settings, [], now).active.map(t => t.id), ['a', 'b', 'c']);
}

console.log('deadlineAdjust: ok');
