// 納期調整依頼（純ロジック）。
// 決まり（2026-12-01）：新しい依頼は、お客様から優先順位の指定が無ければ順番の一番後ろ。
// 納期の指定がある案件が、今の順番と担当ではその日までに納品できない時は、順番を勝手に入れ替えず、
// お客様への「納期調整依頼」にする。ここでは、その対象の案件と依頼の文（下書き）を作るだけで、順番は変えない。
// 画面はサマリーの「納期調整依頼」（src/views/DeadlineAdjustPanel.jsx）。
import { dayName, fmtMD, fmtYMD, parseYMD } from './utils.js';

const DOW_DATE = (ymd) => {
  const d = parseYMD(ymd);
  return d ? `${fmtMD(d)}(${dayName(d)})` : ymd;
};

/**
 * 今の予定（scheduleTasks の active）から、納期（視点の deadline か案件の projectDeadline）がある案件のうち
 *   late：終了予定が納期を過ぎる（納期調整依頼の対象）
 *   tight：納期の当日に終わる見込み（間に合うが余りなし）
 * を案件ごとにまとめて返す。順番は変えない。
 * 戻り値 [{ projectName, projectNameInternal, companyName, customerContact, status, deadline, endYmd, lateDays,
 *           viewpoints: [{ viewpointName, deadline, endYmd, lateDays, status, assignee }] }]
 *   （late を遅れの大きい順 → tight を納期の早い順）
 */
function computeDeadlineReport(activeScheduled) {
  // 視点ごと（案件＋視点）に、納期と終了予定（作業の最遅）をまとめる
  const vps = new Map();
  for (const t of activeScheduled || []) {
    const dl = String(t.deadline || t.projectDeadline || '').trim();
    if (!dl || !parseYMD(dl) || !t.scheduledEnd) continue;
    const key = `${t.projectName || ''}::${t.viewpointName || ''}`;
    const endTs = t.scheduledEnd.getTime() + (t.scheduledEndMin || 0) * 60000;
    const e = vps.get(key) || { t, viewpointName: t.viewpointName || '', deadline: dl, endTs: 0, assignee: t.assignee || '' };
    if (endTs > e.endTs) { e.endTs = endTs; e.assignee = t.assignee || e.assignee; }
    if (dl < e.deadline) e.deadline = dl;
    vps.set(key, e);
  }
  const projects = new Map();
  for (const e of vps.values()) {
    const endYmd = fmtYMD(new Date(e.endTs));
    const lateDays = Math.round((parseYMD(endYmd).getTime() - parseYMD(e.deadline).getTime()) / 86400000);
    const status = lateDays > 0 ? 'late' : lateDays === 0 ? 'tight' : 'ok';
    if (status === 'ok') continue;
    const p = e.t.projectName || '';
    if (!projects.has(p)) {
      projects.set(p, {
        projectName: p, projectNameInternal: e.t.projectNameInternal || '', companyName: e.t.companyName || '',
        customerContact: e.t.customerContact || '', viewpoints: [],
      });
    }
    const pr = projects.get(p);
    if (!pr.customerContact && e.t.customerContact) pr.customerContact = e.t.customerContact;
    pr.viewpoints.push({ viewpointName: e.viewpointName, deadline: e.deadline, endYmd, lateDays, status, assignee: e.assignee });
  }
  const out = [];
  for (const pr of projects.values()) {
    const late = pr.viewpoints.filter(v => v.status === 'late');
    const pick = late.length ? late : pr.viewpoints;
    const deadline = pick.map(v => v.deadline).sort()[0];
    const endYmd = pick.map(v => v.endYmd).sort().slice(-1)[0];
    const lateDays = Math.max(...pick.map(v => v.lateDays));
    pr.viewpoints.sort((a, b) => b.lateDays - a.lateDays || a.viewpointName.localeCompare(b.viewpointName, 'ja'));
    out.push({ ...pr, status: late.length ? 'late' : 'tight', deadline, endYmd, lateDays });
  }
  return out.sort((a, b) => (a.status === b.status ? 0 : a.status === 'late' ? -1 : 1)
    || (a.status === 'late' ? b.lateDays - a.lateDays : 0)
    || (a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0)
    || a.projectName.localeCompare(b.projectName, 'ja'));
}

/**
 * 納期調整依頼の文（下書き。送るのは管理者）。
 * contact：お客様の担当者（「〇〇様」ならそのまま、無ければ【ご担当者名】さん）
 */
function buildDeadlineAdjustText(item) {
  const c = String(item.customerContact || '').trim();
  const to = !c ? '【ご担当者名】さん' : /(様|さん|殿)$/.test(c) ? c : `${c}さん`;
  const want = DOW_DATE(item.deadline);
  const can = DOW_DATE(item.endYmd);
  return [
    to,
    'お世話になっております。',
    `${item.projectName}の納期についてご相談がございます。`,
    '',
    `ご希望の${want}納品に向けて調整いたしましたが、現在お預かりしている案件の制作順の都合により、${can}の納品とさせていただけませんでしょうか。`,
    `${want}までの納品が必要な場合は、ほかの案件との制作順の入れ替えについてご指示いただけますと幸いでございます。`,
    '',
    'お手数をお掛けしますが、ご確認のほどよろしくお願いいたします',
  ].join('\n');
}

export { computeDeadlineReport, buildDeadlineAdjustText };
