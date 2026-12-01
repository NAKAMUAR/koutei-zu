// 朝の割り振りの取り込み（案件タブの「朝の割り振りを貼る」）。
// 管理者が LINE に書く「担当者ごとの ①②… の案件」の文を貼る → 確かめの一覧 → 「まとめて保存」。
// 保存するまで何も変えない。保存で入る物：
//   (a) 合った視点の未完了の作業の担当者（サポートで分担した作業は動かさない）
//   (b) 今日の順番：担当者ごとの ①②… の案件を、案件の並び（data/projectOrder）の先頭へ。
//       前の取り込みで先頭へ出した案件は、元の位置へ戻してから入れる（data/morningOrder に記録）
//   (c) 何も書いていない担当者で「今日は休み」を選んだ人の休み（終日）
// 読み取り・案づくりは src/lib/morningAssign.js。
import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../../appContext.js';
import { storage } from '../../firebase.js';
import { computeProjectOrder } from '../../lib/schedule.js';
import { fmtYMD } from '../../lib/utils.js';
import { buildMorningPlan, parseMorningText, planMorningOrder } from '../../lib/morningAssign.js';

const NAME_MAP_KEY = 'kz-morningNameMap'; // 文の名前 → 工程図の担当者（この端末だけの覚え）
const loadNameMap = () => {
  try { return JSON.parse(localStorage.getItem(NAME_MAP_KEY) || '{}') || {}; } catch (e) { return {}; }
};
const saveNameMap = (m) => {
  try { localStorage.setItem(NAME_MAP_KEY, JSON.stringify(m)); } catch (e) { /* 保存できなくても動く */ }
};
const readMorningState = async () => {
  try {
    const r = await storage.get('morningOrder');
    return r && r.value ? JSON.parse(r.value) : null;
  } catch (e) { return null; }
};

function MorningAssignModal({ onClose }) {
  const {
    colors, fontJP, fontDisplay, tasks, projectOrder, assigneeList, now,
    patchTasksEach, saveProjectOrderFull, addAbsence, removeAbsence, notify,
  } = useApp();
  const [text, setText] = useState('');
  const [nameMap, setNameMap] = useState(loadNameMap);
  const [projectPicks, setProjectPicks] = useState({});
  const [viewPicks, setViewPicks] = useState({});
  const [offToday, setOffToday] = useState({}); // { 照合用の名前: true }（何も書いていない担当者を今日は休みに）
  const [saving, setSaving] = useState(false);

  const parsed = useMemo(() => parseMorningText(text, { knownNames: assigneeList }), [text, assigneeList]);
  const plan = useMemo(() => buildMorningPlan(parsed, tasks, { assignees: assigneeList, nameMap, projectPicks, viewPicks }),
    [parsed, tasks, assigneeList, nameMap, projectPicks, viewPicks]);
  // 見つからない案件で選べる候補：進行中の案件（社内案件名があれば併記）
  const projectOptions = useMemo(() => {
    const m = new Map();
    for (const t of tasks) {
      if (t.status === 'done' || t.suspended) continue;
      const p = t.projectName || '';
      if (p && !m.has(p)) m.set(p, (t.projectNameInternal || '').trim());
    }
    return [...m.entries()].map(([p, internal]) => ({ value: p, label: internal ? `${internal}（${p}）` : p }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ja'));
  }, [tasks]);

  const today = fmtYMD(now || new Date());
  const offNames = plan.persons.filter(p => p.empty && p.assignee && offToday[p.key]).map(p => p.assignee);
  const pinCount = plan.rankedProjects.reduce((n, l) => n + l.length, 0);
  const canSave = !saving && plan.persons.length > 0 && (plan.changes.length > 0 || pinCount > 0 || offNames.length > 0);

  const setName = (key, v) => {
    const next = { ...nameMap, [key]: v };
    setNameMap(next);
    saveNameMap(next);
  };

  // 開いたときに前の取り込みの記録を読んでおく（1件だけ）
  const [prevState, setPrevState] = useState(undefined);
  useEffect(() => { let on = true; readMorningState().then(s => { if (on) setPrevState(s); }); return () => { on = false; }; }, []);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const prev = prevState === undefined ? await readMorningState() : prevState;
      // (a) 担当の付け替え
      const before = plan.changes.map(c => ({ id: c.id, patch: { assignee: c.from } }));
      if (plan.changes.length) patchTasksEach(plan.changes.map(c => ({ id: c.id, patch: { assignee: c.to } })));
      // (b) 今日の順番（付け替えた後の作業で並びを計算する）
      const changed = new Map(plan.changes.map(c => [c.id, c.to]));
      const active = tasks.filter(t => t.status !== 'done').map(t => (changed.has(t.id) ? { ...t, assignee: changed.get(t.id) } : t));
      const currentFull = computeProjectOrder(active, projectOrder);
      const { order, state } = planMorningOrder(currentFull, plan.rankedProjects, prev, today);
      const prevOrder = projectOrder;
      saveProjectOrderFull(order);
      await storage.set('morningOrder', JSON.stringify(state));
      // (c) 今日は休み
      const absIds = offNames.map(a => addAbsence({ assignee: a, startDate: today, endDate: today, allDay: true, startTime: '', endTime: '', label: '朝の割り振りで休み' }));
      const parts = [];
      if (plan.changes.length) parts.push(`担当 ${plan.changes.length} 件`);
      if (state.projects.length) parts.push(`今日の順番 ${state.projects.length} 案件`);
      if (absIds.length) parts.push(`休み ${absIds.length} 人`);
      notify(`朝の割り振りを保存しました（${parts.join('・')}）`, {
        type: 'success',
        undo: async () => {
          if (before.length) patchTasksEach(before);
          saveProjectOrderFull(prevOrder);
          try { await storage.set('morningOrder', JSON.stringify(prev || null)); } catch (e) { console.error('朝の割り振りの記録を戻せませんでした:', e); }
          absIds.filter(Boolean).forEach(id => removeAbsence(id));
        },
      });
      onClose();
    } catch (e) {
      console.error('朝の割り振りの保存エラー:', e);
      notify('保存できませんでした: ' + (e && e.message ? e.message : e), { type: 'error' });
      setSaving(false);
    }
  };

  const input = { padding: '6px 8px', border: `1px solid ${colors.border}`, borderRadius: 4, fontFamily: fontJP, fontSize: 12, boxSizing: 'border-box', background: '#fff' };
  const label = { fontSize: 11, fontWeight: 700, color: colors.textMute, marginBottom: 4, display: 'block' };
  const warn = '#c46a16';
  const fromText = (from) => (from.length ? from.join('・') : '担当なし');

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', border: `1px solid ${colors.border}`, borderRadius: 8, width: '100%', maxWidth: 900, maxHeight: '92vh', display: 'flex', flexDirection: 'column', fontFamily: fontJP, boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }}>
        <div style={{ padding: '16px 22px', borderBottom: `1px solid ${colors.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ fontFamily: fontDisplay, fontSize: 17, margin: 0, fontWeight: 600 }}>朝の割り振りを取り込む</h3>
          <button type="button" onClick={onClose} title="閉じる" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: colors.textMute, display: 'flex' }}><X size={18} /></button>
        </div>
        <div style={{ overflowY: 'auto', padding: '14px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={label}>LINE に書いた朝の割り振りの文（@All から最後まで）をそのまま貼ってください</label>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} autoFocus
              placeholder={'@All\n各自担当案件のすべて確認とスケジュール報告をお願いします。\n\nMs.〇〇\n①OFFICE.200\n②ABC.12_IN1,IN2\n\nMr.〇〇'}
              style={{ ...input, width: '100%', resize: 'vertical', fontSize: 12 }} />
          </div>
          {text.trim() && plan.persons.length === 0 && (
            <div style={{ fontSize: 12, color: warn }}>担当者の行（「Mr.〇〇」「Ms.〇〇」）が見つかりません。</div>
          )}
          {plan.persons.length > 0 && (
            <div>
              <label style={label}>確かめの一覧（担当者ごと。保存するまで何も変わりません）</label>
              <div style={{ border: `1px solid ${colors.border}`, borderRadius: 5 }}>
                {plan.persons.map((p, pi) => (
                  <div key={pi} style={{ padding: '10px 12px', borderTop: pi ? `1px solid ${colors.border}` : 'none', fontSize: 12 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 13, minWidth: 120 }}>{p.name}</span>
                      <span style={{ color: colors.textMute }}>→ 工程図の担当者</span>
                      <select value={p.assignee} onChange={(e) => setName(p.key, e.target.value)} style={{ ...input, minWidth: 160, borderColor: p.assignee ? colors.border : warn }}>
                        <option value="">（取り込まない）</option>
                        {(assigneeList || []).map(a => <option key={a} value={a}>{a}</option>)}
                      </select>
                      {!p.assignee && <span style={{ color: warn }}>担当者を選んでください（選ばなければこの人の分は変えません）</span>}
                    </div>
                    {p.empty && (
                      <div style={{ marginTop: 6, display: 'flex', gap: 12, alignItems: 'center', color: colors.textMute }}>
                        何も書いていません：
                        <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer', color: colors.text }}>
                          <input type="radio" checked={!offToday[p.key]} onChange={() => setOffToday(o => ({ ...o, [p.key]: false }))} /> そのまま
                        </label>
                        <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', cursor: p.assignee ? 'pointer' : 'not-allowed', color: p.assignee ? colors.text : colors.textMute }}>
                          <input type="radio" disabled={!p.assignee} checked={!!offToday[p.key]} onChange={() => setOffToday(o => ({ ...o, [p.key]: true }))} /> 今日は休みにする（終日）
                        </label>
                      </div>
                    )}
                    {p.note && <div style={{ marginTop: 4, color: colors.textMute, whiteSpace: 'pre-wrap' }}>{p.note}</div>}
                    {p.items.map(it => (
                      <div key={it.itemId} style={{ marginTop: 6, paddingLeft: 14 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700 }}>{'①②③④⑤⑥⑦⑧⑨⑩'[it.rank - 1] || `(${it.rank})`} {it.raw}</span>
                          {it.projectMissing && (<>
                            <span style={{ color: warn }}>この案件が見つかりません →</span>
                            <select value={projectPicks[it.itemId] || ''} onChange={(e) => setProjectPicks(o => ({ ...o, [it.itemId]: e.target.value }))} style={{ ...input, maxWidth: 320 }}>
                              <option value="">（使わない）</option>
                              {projectOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </>)}
                          {!it.projectMissing && it.projectNames.length > 1 && <span style={{ color: warn }}>同じ番号の案件が {it.projectNames.length} つあります（{it.projectNames.join('・')}）</span>}
                        </div>
                        {it.viewpoints.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                            {it.viewpoints.map(v => (
                              <span key={v.projectName + v.viewpointName} style={{ padding: '2px 8px', borderRadius: 10, border: `1px solid ${v.willChange ? colors.accent : colors.border}`, background: v.willChange ? colors.accentSoft : '#fbf9f4' }}>
                                {v.viewpointName}（{v.hours}h）{v.helping ? `：サポートで分担中のため担当は変えません` : v.willChange ? `：${fromText(v.from)} → ${p.assignee}` : `：今も ${fromText(v.from)}`}
                              </span>
                            ))}
                          </div>
                        )}
                        {!it.projectMissing && it.viewpoints.length === 0 && it.unmatchedViews.length === 0 && <div style={{ color: colors.textMute, marginTop: 4 }}>未完了の視点はありません</div>}
                        {it.unmatchedViews.map(u => (
                          <div key={u.pickKey} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                            <span style={{ color: warn }}>視点「{u.label}」が合いません →</span>
                            <select value={viewPicks[u.pickKey] ?? ''} onChange={(e) => setViewPicks(o => ({ ...o, [u.pickKey]: e.target.value }))} style={input}>
                              <option value="">（使わない）</option>
                              {u.candidates.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </div>
                        ))}
                        {it.note && <div style={{ marginTop: 4, color: colors.textMute, whiteSpace: 'pre-wrap' }}>{it.note}</div>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11, color: colors.textMute, marginTop: 6, lineHeight: 1.6 }}>
                ・視点が書いていない案件は、その案件の未完了の視点すべてをその人にします。完了した作業・サポートで分担した作業はそのままです。<br />
                ・各人の ①②… の案件を今日の作業の先頭に並べます。前の取り込みで先頭にした案件は、今日の文に無ければ元の位置に戻ります。
              </div>
            </div>
          )}
        </div>
        <div style={{ padding: '12px 22px', borderTop: `1px solid ${colors.border}`, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: colors.textMute }}>
            {plan.persons.length ? `担当が変わる作業 ${plan.changes.length} 件・今日の順番 ${pinCount} 案件${offNames.length ? `・休み ${offNames.length} 人` : ''}` : '文を貼ると、ここに変わる所が出ます'}
          </span>
          <button type="button" onClick={onClose}
            style={{ marginLeft: 'auto', background: '#fff', border: `1px solid ${colors.border}`, borderRadius: 4, padding: '8px 14px', cursor: 'pointer', fontFamily: fontJP, fontSize: 12 }}>
            やめる
          </button>
          <button type="button" onClick={save} disabled={!canSave}
            style={{ background: canSave ? colors.accent : '#ccc', border: 'none', color: '#fff', borderRadius: 4, padding: '8px 16px', cursor: canSave ? 'pointer' : 'not-allowed', fontFamily: fontJP, fontSize: 12, fontWeight: 700 }}>
            まとめて保存
          </button>
        </div>
      </div>
    </div>
  );
}

export default MorningAssignModal;
