// 退職した担当者の未完了の作業を、別の人へまとめて付け替える（マスタ → 従業員設定の、その人の行の下に出る）。
// 完了済みの作業の名前はそのまま。付け替えは「まとめて保存」の1回だけ書く。元に戻すあり。
import { useState } from 'react';
import { useApp } from '../appContext.js';
import { planRetireReassign } from '../lib/retired.js';

export function RetireReassign({ name }) {
  const { tasks, assigneeList, patchTasksEach, notify, colors, fontJP } = useApp();
  const [to, setTo] = useState('');
  const open = (tasks || []).filter(t => t.status !== 'done' && (t.assignee || '').trim() === name);
  if (!name || open.length === 0) return null;
  const projects = new Set(open.map(t => t.projectName || ''));
  const hours = Math.round(open.reduce((s, t) => s + Math.max(0, (Number(t.hours) || 0) - (Number(t.completedHours) || 0)), 0) * 10) / 10;
  const options = (assigneeList || []).filter(a => a !== name);
  const save = () => {
    const plan = planRetireReassign(tasks, name, to);
    if (!plan.length) return;
    patchTasksEach(plan.map(x => ({ id: x.id, patch: { assignee: x.to } })));
    const before = plan.map(x => ({ id: x.id, patch: { assignee: x.from } }));
    notify(`${name} さんの未完了の作業 ${plan.length} 件を ${to} さんへ付け替えました`, { type: 'success', undo: () => patchTasksEach(before) });
    setTo('');
  };
  return (
    <div style={{ margin: '6px 0 4px 58px', padding: '10px 12px', border: `1px solid #c46a16`, borderRadius: 5, background: '#fdf6ee', fontSize: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontFamily: fontJP }}>
      <span style={{ color: '#c46a16', fontWeight: 700 }}>退職：未完了の作業が {open.length} 件（{projects.size} 案件・残り {hours} 時間）残っています</span>
      <span style={{ color: colors.textMute }}>付け替え先</span>
      <select value={to} onChange={(e) => setTo(e.target.value)}
        style={{ padding: '6px 8px', border: `1px solid ${colors.border}`, borderRadius: 4, fontFamily: fontJP, fontSize: 12, background: '#fff', minWidth: 160 }}>
        <option value="">選んでください</option>
        {options.map(a => <option key={a} value={a}>{a}</option>)}
      </select>
      <button type="button" onClick={save} disabled={!to}
        style={{ background: to ? colors.accent : '#ccc', border: 'none', color: '#fff', borderRadius: 4, padding: '7px 14px', cursor: to ? 'pointer' : 'not-allowed', fontFamily: fontJP, fontSize: 12, fontWeight: 700 }}>
        まとめて保存
      </button>
      <span style={{ color: colors.textMute, width: '100%' }}>完了した作業の担当者名はそのまま残ります。</span>
    </div>
  );
}
