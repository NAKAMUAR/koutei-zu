// サマリーの「納期調整依頼」：納期がある案件のうち、今の順番と担当では納期を過ぎる物（と、当日ぎりぎりの物）を
// 1 か所にまとめ、お客様への「納期調整依頼」の文（下書き）をコピーできるようにする。順番は変えない。
// 計算は src/lib/deadlineAdjust.js。
import { useMemo, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { useApp } from '../appContext.js';
import { buildDeadlineAdjustText, computeDeadlineReport } from '../lib/deadlineAdjust.js';
import { dayName, fmtMD, parseYMD } from '../lib/utils.js';

const md = (ymd) => { const d = parseYMD(ymd); return d ? `${fmtMD(d)}(${dayName(d)})` : ymd; };

export function DeadlineAdjustPanel() {
  const { colors, fontJP, fontDisplay, scheduled, notify } = useApp();
  const report = useMemo(() => computeDeadlineReport(scheduled.active), [scheduled.active]);
  const late = report.filter(r => r.status === 'late');
  const tight = report.filter(r => r.status === 'tight');
  const [sel, setSel] = useState(null);
  const cur = report.find(r => r.projectName === sel) || late[0] || null;
  const text = cur ? buildDeadlineAdjustText(cur) : '';
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch (e) { notify('コピーに失敗しました: ' + e, { type: 'error' }); }
  };

  const row = (r) => {
    const on = cur && cur.projectName === r.projectName;
    const isLate = r.status === 'late';
    return (
      <button key={r.projectName} type="button" onClick={() => setSel(r.projectName)}
        style={{
          display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', width: '100%', textAlign: 'left',
          padding: '8px 12px', border: 'none', borderTop: `1px solid ${colors.border}`, cursor: 'pointer',
          background: on ? colors.accentSoft : '#fff', fontFamily: fontJP, fontSize: 12, color: colors.text,
        }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{r.projectNameInternal ? `${r.projectNameInternal}（${r.projectName}）` : r.projectName}</span>
        <span style={{ color: colors.textMute }}>{r.companyName}</span>
        <span>納期 {md(r.deadline)}</span>
        <span>終了予定 {md(r.endYmd)}</span>
        <span style={{ fontWeight: 700, color: isLate ? '#c1272d' : '#c46a16' }}>{isLate ? `${r.lateDays}日遅れ` : '間に合うが余りなし'}</span>
        <span style={{ color: colors.textMute }}>{r.viewpoints.map(v => `${v.viewpointName}${v.assignee ? `（${v.assignee}）` : ''}`).join('・')}</span>
      </button>
    );
  };

  return (
    <div style={{ background: '#fff', border: `1px solid ${colors.border}`, borderRadius: 6, padding: 24, marginBottom: 28 }}>
      <h3 style={{ fontFamily: fontDisplay, fontSize: 16, margin: '0 0 6px 0', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}>
        <AlertTriangle size={16} /> 納期調整依頼（今の順番では納期に間に合わない案件）
      </h3>
      <div style={{ fontSize: 11, color: colors.textMute, marginBottom: 12 }}>
        新しい案件は、お客様から優先の指定が無ければ一番後ろのまま。順番はここでは変えません（変える時は案件のドラッグ・↑↓、または「朝の割り振りを貼る」）。
      </div>
      {report.length === 0 ? (
        <div style={{ fontSize: 12, color: colors.textMute }}>納期を過ぎる案件・当日ぎりぎりの案件はありません。</div>
      ) : (<>
        <div style={{ border: `1px solid ${colors.border}`, borderRadius: 5, overflow: 'hidden', marginBottom: 12 }}>
          {late.length > 0 && <div style={{ padding: '6px 12px', fontSize: 11, fontWeight: 700, color: '#c1272d', background: '#fbf3f3' }}>納期を過ぎる（{late.length}件）：納期調整依頼の対象</div>}
          {late.map(row)}
          {tight.length > 0 && <div style={{ padding: '6px 12px', fontSize: 11, fontWeight: 700, color: '#c46a16', background: '#fdf6ee', borderTop: `1px solid ${colors.border}` }}>納期の当日に終わる見込み（{tight.length}件）：間に合うが余りなし</div>}
          {tight.map(row)}
        </div>
        {cur && (<>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: colors.textMute }}>「{cur.projectName}」の納期調整依頼（下書き。日付と宛名を確かめてから送ってください）</span>
            <button type="button" onClick={copy}
              style={{ marginLeft: 'auto', padding: '6px 14px', background: copied ? colors.progress : colors.text, color: '#fff', border: 'none', borderRadius: 3, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: fontJP, display: 'flex', alignItems: 'center', gap: 6 }}>
              {copied ? <><Check size={14} /> コピーしました</> : '依頼の文をコピー'}
            </button>
          </div>
          <textarea readOnly value={text} onFocus={(e) => e.target.select()}
            style={{ width: '100%', minHeight: 200, boxSizing: 'border-box', resize: 'vertical', border: `1px solid ${colors.border}`, borderRadius: 4, padding: 12, fontFamily: fontJP, fontSize: 13, lineHeight: 1.7, background: '#fbf9f4', color: colors.text }} />
        </>)}
      </>)}
    </div>
  );
}
