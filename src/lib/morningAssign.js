// 朝の割り振りの取り込み（純ロジック）。
// 管理者が毎朝 LINE に書く「担当者ごとの ①②… の案件」の文を読み、
//   (a) 合った視点の未完了の作業の担当者を付け替える案
//   (b) 「今日の順番」：担当者ごとの ①②… が今日の作業の先頭に来る案件の並び（data/projectOrder）
// を作る。画面は src/views/input/MorningAssignModal.jsx、使い方は docs/13_朝の割り振りの取り込み.md。
//
// 読む文の形（名前は作り物）：
//   @All
//   各自担当案件のすべて確認とスケジュール報告をお願いします。
//
//   Ms.A
//   ①CG.39
//
//   Ms.B
//   ①OFFICE 209
//   修正内容：…（添え書き。何行でも）
//   ②OFFICE.214
//
//   Mr.C            ← 何も書いていない担当者
//
//   Mr.D
//   ①TANAKA.371_IN1,IN2
// サマリーの「担当者ごとの案件メッセージ」（buildAssigneeMessage）が出す文も同じ形で読める
// （担当者の行は Mr./Ms. が無くても、工程図の担当者名と同じなら担当者の行とみなす）。

const MARU = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const HONORIFIC = /^(mr|ms|mrs|miss)\s*\.\s*/i;
const PERSON_LINE = /^(mr|ms|mrs|miss)\s*\.\s*\S/i;

/** 担当者名の照合用：Mr./Ms. を外し、小文字・空白と記号を除く（'Ms.Linh(new)' → 'linhnew'） */
function normName(s) {
  return String(s || '').trim().replace(HONORIFIC, '').toLowerCase()
    .replace(/[\s　()（）[\]【】・.\-_]/g, '');
}

/** 社内案件名の照合キー：会社コード（英字・大文字）＋番号（0 埋めなし）。'esaki.48' 'OFFICE 209' 'office055' → 'ESAKI.48' 'OFFICE.209' 'OFFICE.55' */
function projectKey(s) {
  const m = String(s || '').trim().match(/^([A-Za-z]+)[\s._\-]*0*(\d+)/);
  return m ? `${m[1].toUpperCase()}.${parseInt(m[2], 10)}` : '';
}

/** 視点名 → 英字・番号・その後ろ（'INE1_2F' → INE・1・2F、'EX1-A' → EX・1・A、'HOTEL_IN1(D)' → IN・1・(D)） */
function viewCodeOf(name) {
  const u = String(name || '').trim().toUpperCase();
  const m = u.match(/([A-Z]+)(\d+)(.*)$/);
  if (!m) return null;
  return { letters: m[1], num: parseInt(m[2], 10), suffix: m[3].replace(/^[_\-\s]+/, '') };
}

/** 朝の文の書き方に合わせた短い視点名（目線の E を外す：INE1 → IN1、EXE1_2F → EX1_2F） */
function shortViewLabel(name) {
  const c = viewCodeOf(name);
  if (!c) return String(name || '').trim();
  const letters = /^(IN|EX)E$/.test(c.letters) ? c.letters.slice(0, 2) : c.letters;
  return `${letters}${c.num}${c.suffix ? '_' + c.suffix : ''}`;
}

/**
 * 視点の書き方（'IN1,IN2'・'EX1,EX2'・'IN1,2'・'IN1_2F'）→ [{ letters, num, suffix, label }]。
 * 番号だけの物は前の英字を引き継ぐ（'IN1,2' → IN1・IN2）。読めない物があれば null（添え書きとして扱う）
 */
function parseViewTokens(s) {
  const parts = String(s || '').split(/[,、，/／\s]+/).map(x => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out = [];
  let prev = '';
  for (const p of parts) {
    const m = p.toUpperCase().match(/^([A-Z]+)?(\d+)(?:[_-]([A-Z0-9()\-]+))?$/);
    if (!m) return null;
    const letters = m[1] || prev;
    if (!letters) return null;
    prev = letters;
    const num = parseInt(m[2], 10);
    const suffix = m[3] || '';
    out.push({ letters, num, suffix, label: `${letters}${num}${suffix ? '_' + suffix : ''}` });
  }
  return out;
}

/** 工程図の視点名が、朝の文の視点（token）に当たるか。英字は同じか目線の E の違いだけ、番号が同じ。部屋名・パターンは書いてある時だけ見る */
function viewMatches(viewpointName, token) {
  const c = viewCodeOf(viewpointName);
  if (!c || !token || c.num !== token.num) return false;
  const sameLetters = c.letters === token.letters || c.letters === token.letters + 'E' || c.letters + 'E' === token.letters;
  if (!sameLetters) return false;
  if (!token.suffix) return true;
  return c.suffix.replace(/[_\-\s]/g, '') === token.suffix.replace(/[_\-\s]/g, '');
}

/**
 * 朝の割り振りの文を読む。
 * opts.knownNames：工程図の担当者名（Mr./Ms. が無い行も、この名前なら担当者の行とみなす）
 * 戻り値 { persons: [{ name, key, items: [{ rank, raw, code, viewText, views, note }], note }] }
 *   views：視点の指定（無ければ null ＝ その案件の未完了の視点すべて）
 */
function parseMorningText(text, opts = {}) {
  const known = new Set((opts.knownNames || []).map(normName).filter(Boolean));
  const persons = [];
  let person = null;
  let last = null;
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const isItem = MARU.includes(line[0]);
    if (!isItem && (PERSON_LINE.test(line) || (known.size && known.has(normName(line)) && !line.startsWith('@')))) {
      person = { name: line, key: normName(line), items: [], note: '' };
      persons.push(person);
      last = null;
      continue;
    }
    if (!person) continue; // 先頭の @All・あいさつの行
    if (isItem) {
      const body = line.slice(1).trim();
      const m = body.match(/^([A-Za-z]+[\s._\-]*\d+)(.*)$/);
      let code = '', viewText = '', views = null, note = '';
      if (m) {
        code = projectKey(m[1]);
        const rest = m[2].trim();
        if (rest.startsWith('_')) {
          viewText = rest.slice(1).trim();
          views = parseViewTokens(viewText);
          if (!views) { note = viewText; viewText = ''; }
        } else if (rest) {
          note = rest;
        }
      }
      last = { rank: MARU.indexOf(line[0]) + 1, raw: body, code, viewText, views, note };
      person.items.push(last);
      continue;
    }
    // 添え書き（修正内容など）：直前の案件に付ける。案件の前なら担当者に付ける
    if (last) last.note = last.note ? `${last.note}\n${line}` : line;
    else person.note = person.note ? `${person.note}\n${line}` : line;
  }
  return { persons };
}

/** 担当者名の自動の当てはめ（照合用の名前が同じ人）。見つからなければ '' */
function autoAssignee(personKey, assignees) {
  if (!personKey) return '';
  return (assignees || []).find(a => normName(a) === personKey) || '';
}

const isOpen = (t) => t && t.status !== 'done' && !t.suspended;

/**
 * 読んだ文と今の作業から、保存する内容の案を作る（まだ何も変えない）。
 * opts:
 *   assignees：工程図の担当者の一覧（自動の当てはめに使う）
 *   nameMap：{ 照合用の名前: 担当者名 }（画面で選び直した分。'' は取り込まない）
 *   projectPicks：{ 'p-i': 社外案件名 }（案件が見つからない行で選んだ案件）
 *   viewPicks：{ 'p-i::視点': 視点名 | '' }（合わなかった視点で選んだ視点。'' は使わない）
 * 戻り値 { persons, changes: [{ id, from, to }], rankedProjects: [[案件,…]（担当者ごと・順番どおり）] }
 */
function buildMorningPlan(parsed, tasks, opts = {}) {
  const assignees = opts.assignees || [];
  const nameMap = opts.nameMap || {};
  const projectPicks = opts.projectPicks || {};
  const viewPicks = opts.viewPicks || {};
  const open = (tasks || []).filter(isOpen);
  // 照合キー → 社外案件名（社内案件名があればそれ、無ければ社外案件名から作る）
  const byKey = new Map();
  for (const t of open) {
    const k = projectKey(t.projectNameInternal) || projectKey(t.projectName);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    const list = byKey.get(k);
    if (!list.includes(t.projectName || '')) list.push(t.projectName || '');
  }
  const changes = [];
  const changed = new Set();
  const rankedProjects = [];
  const persons = (parsed.persons || []).map((p, pi) => {
    const mapped = Object.prototype.hasOwnProperty.call(nameMap, p.key) ? nameMap[p.key] : null;
    const assignee = (mapped === '' || (mapped && assignees.includes(mapped))) ? mapped : autoAssignee(p.key, assignees);
    const myProjects = [];
    const items = p.items.map((it, ii) => {
      const itemId = `${pi}-${ii}`;
      const picked = projectPicks[itemId];
      // 会社コード＋番号の形でない案件名は、社内案件名（無ければ社外案件名）がそのまま同じ物を探す
      const byName = () => [...new Set(open.filter(t => ((t.projectNameInternal || '').trim() || (t.projectName || '').trim()) === it.raw.trim()).map(t => t.projectName || ''))];
      const projectNames = picked ? [picked] : (it.code ? (byKey.get(it.code) || []) : byName());
      const projTasks = open.filter(t => projectNames.includes(t.projectName || ''));
      const vpNames = [...new Set(projTasks.map(t => t.viewpointName || ''))];
      let chosen = [];
      const unmatchedViews = [];
      if (!it.views) {
        chosen = vpNames;
      } else {
        for (const tok of it.views) {
          const pk = `${itemId}::${tok.label}`;
          if (Object.prototype.hasOwnProperty.call(viewPicks, pk)) {
            if (viewPicks[pk]) chosen.push(viewPicks[pk]);
            continue;
          }
          const hit = vpNames.filter(v => viewMatches(v, tok));
          if (hit.length) chosen.push(...hit);
          else unmatchedViews.push({ label: tok.label, pickKey: pk, candidates: vpNames });
        }
      }
      chosen = [...new Set(chosen)];
      const viewpoints = chosen.map(vn => {
        const vt = projTasks.filter(t => (t.viewpointName || '') === vn);
        const movable = vt.filter(t => !t.supportOf);
        const from = [...new Set(movable.map(t => (t.assignee || '').trim()))].filter(Boolean);
        const hours = vt.reduce((s, t) => s + Math.max(0, (Number(t.hours) || 0) - (Number(t.completedHours) || 0)), 0);
        // その人がサポート（残り時間の一部を受け持つ分担）で入っている視点は、元の作業の担当を変えない
        const helping = vt.some(t => t.supportOf && (t.assignee || '').trim() === assignee);
        if (assignee && !helping) {
          for (const t of movable) {
            if ((t.assignee || '').trim() === assignee || changed.has(t.id)) continue;
            changed.add(t.id);
            changes.push({ id: t.id, from: t.assignee || '', to: assignee });
          }
        }
        return { projectName: vt[0] ? vt[0].projectName || '' : '', viewpointName: vn, from, hours: Math.round(hours * 10) / 10, willChange: !!assignee && !helping && from.some(a => a !== assignee), helping };
      });
      if (assignee) for (const pn of projectNames) if (!myProjects.includes(pn)) myProjects.push(pn);
      return { ...it, itemId, projectNames, projectMissing: projectNames.length === 0, viewpoints, unmatchedViews };
    });
    rankedProjects.push(myProjects);
    return { ...p, index: pi, assignee, items, empty: p.items.length === 0 };
  });
  return { persons, changes, rankedProjects };
}

/** 今日の順番の案件の並び：①を全員ぶん → ②を全員ぶん …（担当者ごとに見れば ①②… の順） */
function todayProjectList(rankedProjects) {
  const out = [];
  const max = Math.max(0, ...(rankedProjects || []).map(l => l.length));
  for (let r = 0; r < max; r++) {
    for (const list of rankedProjects) {
      const p = list[r];
      if (p !== undefined && !out.includes(p)) out.push(p);
    }
  }
  return out;
}

/** 前の取り込みで先頭へ出した案件（prev.projects）を、取り込み前の並び（prev.before）の位置へ戻す */
function releasePins(order, prev) {
  if (!prev || !Array.isArray(prev.projects) || !Array.isArray(prev.before)) return [...order];
  const pins = new Set(prev.projects.filter(p => order.includes(p)));
  const rest = order.filter(p => !pins.has(p));
  for (const p of prev.before.filter(x => pins.has(x))) {
    const after = prev.before.slice(prev.before.indexOf(p) + 1);
    const next = after.find(x => rest.includes(x));
    const at = next === undefined ? rest.length : rest.indexOf(next);
    rest.splice(at, 0, p);
  }
  // 取り込み前の並びに無かった案件（あとで足された物）はそのまま後ろへ
  for (const p of pins) if (!rest.includes(p)) rest.push(p);
  return rest;
}

/**
 * 保存する案件の並び（data/projectOrder）と、次の取り込みで外すための記録（data/morningOrder）を作る。
 * currentFull：今の実際の並び（computeProjectOrder の結果）
 * prev：前の取り込みの記録 { date, projects, before }（無ければ null）
 * 前の日（同じ日の取り直しも）に先頭へ出した案件は、今日の文に無ければ元の位置へ戻す。
 */
function planMorningOrder(currentFull, rankedProjects, prev, today) {
  const released = releasePins(currentFull || [], prev);
  const list = todayProjectList(rankedProjects).filter(p => released.includes(p));
  const set = new Set(list);
  const order = [...list, ...released.filter(p => !set.has(p))];
  return { order, state: { date: today, projects: list, before: released } };
}

const circled = (n) => (n >= 1 && n <= 20 ? MARU[n - 1] : `(${n})`);

/**
 * サマリーの「担当者ごとの案件メッセージ」の文。
 * 担当者ごとに、今の作業の順（scheduled.active の並び＝案件の並び。朝の割り振りを取り込めばその順）で ①②…。
 * 案件の未完了の視点の一部だけを持つ担当者には、その視点を「_IN1,IN2」の形で付ける（取り込み口でそのまま読める）。
 */
function buildAssigneeMessage(activeScheduled, assigneeOrder) {
  const list = (activeScheduled || []).filter(t => (t.assignee || '').trim());
  const vpsOfProject = new Map();
  for (const t of list) {
    const p = t.projectName || '';
    if (!vpsOfProject.has(p)) vpsOfProject.set(p, new Set());
    vpsOfProject.get(p).add(t.viewpointName || '');
  }
  const byAssignee = new Map();
  for (const t of list) {
    const a = t.assignee.trim();
    if (!byAssignee.has(a)) byAssignee.set(a, new Map());
    const projects = byAssignee.get(a);
    const p = t.projectName || '';
    if (!projects.has(p)) projects.set(p, { id: (t.projectNameInternal || '').trim() || p, vps: [] });
    const e = projects.get(p);
    if (!e.vps.includes(t.viewpointName || '')) e.vps.push(t.viewpointName || '');
  }
  const order = [...(assigneeOrder || []).filter(n => byAssignee.has(n)), ...[...byAssignee.keys()].filter(n => !(assigneeOrder || []).includes(n))];
  const header = '@All \n本日の案件スケジュールを送りますので、各自担当案件のすべて確認とスケジュール報告をお願いします。';
  const sections = order.map(a => {
    const lines = [a];
    let i = 0;
    for (const [p, e] of byAssignee.get(a)) {
      const all = vpsOfProject.get(p) || new Set();
      const partial = e.vps.length < all.size && e.vps.every(v => viewCodeOf(v));
      const suffix = partial ? '_' + e.vps.map(shortViewLabel).join(',') : '';
      lines.push(`${circled(++i)}${e.id}${suffix}`);
    }
    return lines.join('\n');
  });
  return [header, ...sections].join('\n\n');
}

export {
  normName, projectKey, viewCodeOf, shortViewLabel, parseViewTokens, viewMatches,
  parseMorningText, autoAssignee, buildMorningPlan, todayProjectList, releasePins, planMorningOrder,
  buildAssigneeMessage,
};
