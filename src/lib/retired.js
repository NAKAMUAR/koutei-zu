// 退職した担当者（従業員マスタの retired: true、retiredAt: 'YYYY-MM-DD'）。2026-12-01。
// 印の付いた人は、担当を選ぶ一覧・担当レーン・会社の既定の担当・シート連携の既定の担当に出さない。
// 完了済みの作業の名前はそのまま残す（記録のため）。
// 連携スクリプト（sync/Code.gs の isRetired_）も同じ印を見る。

/** 退職した人の名前の集合 */
function retiredNameSet(employeeMaster) {
  return new Set((employeeMaster || []).filter(e => e && e.retired).map(e => String(e.name || '').trim()).filter(Boolean));
}

function isRetired(employeeMaster, name) {
  const n = String(name || '').trim();
  return !!n && retiredNameSet(employeeMaster).has(n);
}

/** 退職した人の未完了の作業を to へまとめて付け替える案。完了済みは触らない。戻り値 [{ id, from, to }] */
function planRetireReassign(tasks, name, to) {
  const from = String(name || '').trim();
  const dest = String(to || '').trim();
  if (!from || !dest || from === dest) return [];
  return (tasks || [])
    .filter(t => t && t.status !== 'done' && String(t.assignee || '').trim() === from)
    .map(t => ({ id: t.id, from: t.assignee, to: dest }));
}

export { retiredNameSet, isRetired, planRetireReassign };
