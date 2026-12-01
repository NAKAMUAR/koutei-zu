// 退職した担当者。実行: node test/retired.test.mjs
// 名前はすべて作り物。
import assert from 'node:assert/strict';
import { isRetired, planRetireReassign, retiredNameSet } from '../src/lib/retired.js';
import { assigneesForCompany, fixedAssigneeFor, planCompanyReassign } from '../src/lib/companyAssignee.js';
import { buildAssigneePlan } from '../src/lib/scheduleSnapshot.js';
import { buildMorningPlan, parseMorningText } from '../src/lib/morningAssign.js';

const emp = [
  { id: 'e1', name: 'Gone One', assignType: 'lab', companies: ['C社'], retired: true, retiredAt: '2026-12-01' },
  { id: 'e2', name: 'Stay Two', assignType: 'lab', companies: ['C社'] },
  { id: 'e3', name: 'Helper', assignType: 'support' },
  { id: 'e4', name: 'Gone Sup', assignType: 'support', retired: true },
];
assert.deepEqual([...retiredNameSet(emp)].sort(), ['Gone One', 'Gone Sup']);
assert.ok(isRetired(emp, ' Gone One '));
assert.ok(!isRetired(emp, 'Stay Two'));
assert.ok(!isRetired(emp, ''));

// 会社の既定の担当・候補に出ない
assert.equal(fixedAssigneeFor(emp, 'C社', []), 'Stay Two', '上の人が退職なら次の人');
assert.deepEqual(assigneesForCompany(emp, 'C社', []), { fixed: ['Stay Two'], offshore: [], support: ['Helper'] });

// まとめて付け替え：未完了だけ。完了の記録の名前はそのまま
const tasks = [
  { id: 'a', assignee: 'Gone One', status: 'pending', companyName: 'C社', projectName: 'P1', hours: 3 },
  { id: 'b', assignee: 'Gone One', status: 'in_progress', companyName: 'C社', projectName: 'P1', hours: 2 },
  { id: 'c', assignee: 'Gone One', status: 'done', companyName: 'C社', projectName: 'P0', hours: 5 },
  { id: 'd', assignee: 'Stay Two', status: 'pending', companyName: 'C社', projectName: 'P2', hours: 1 },
];
assert.deepEqual(planRetireReassign(tasks, 'Gone One', 'Helper'), [
  { id: 'a', from: 'Gone One', to: 'Helper' },
  { id: 'b', from: 'Gone One', to: 'Helper' },
]);
assert.deepEqual(planRetireReassign(tasks, 'Gone One', ''), [], '付け替え先を選ぶまで何もしない');
assert.deepEqual(planRetireReassign(tasks, 'Gone One', 'Gone One'), []);

// 「今の担当分けで割り振り直す」でも退職した人へは割り振らない
assert.ok(planCompanyReassign(tasks, emp, []).every(x => x.to === 'Stay Two'));

// 予定のまとめ：退職した人を plan.retired に入れる（連携スクリプトが『予定_』タブを作らない）。いなければ載せない
const scheduled = { active: [] };
const now = new Date(2026, 11, 1, 9, 0);
assert.deepEqual(buildAssigneePlan(scheduled, now, 14, ['Gone One', 'Gone One', ' ']).retired, ['Gone One']);
assert.equal('retired' in buildAssigneePlan(scheduled, now, 14), false);

// 朝の割り振り：担当者の一覧（退職した人を除いた assigneeList）に無い名前は自動で当てない。覚えた組み合わせが退職した人でも使わない
{
  const assignees = ['Stay Two', 'Helper'];
  const parsed = parseMorningText('Mr.Gone One\n①PP.1');
  const ts = [{ id: 'x', projectName: 'P', projectNameInternal: 'PP.1', viewpointName: 'EX1', assignee: 'Stay Two', status: 'pending' }];
  assert.equal(buildMorningPlan(parsed, ts, { assignees }).persons[0].assignee, '');
  assert.equal(buildMorningPlan(parsed, ts, { assignees, nameMap: { goneone: 'Gone One' } }).persons[0].assignee, '');
  assert.deepEqual(buildMorningPlan(parsed, ts, { assignees }).changes, []);
}

console.log('retired: ok');
