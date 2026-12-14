// Haftalık / aylık karne: uzman başına oranlar, hedefe uzaklık, gidişat, önceki döneme göre değişim,
// 45 dk uyarı sayısı, mola aşımları ve (yönetici için) resmi raporla uyum. Excel'e aktarılabilir.
import { ITEMS, emptyTotals, rates, pct, unwrap, esc, toast, istanbulToday, fmtShort, fmtDateTime, monthRange } from './common.js';

const D = (s) => new Date(s + 'T00:00:00Z');
const S = (d) => d.toISOString().slice(0, 10);
const add = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return S(d); };
const monday = (s) => add(s, -((D(s).getUTCDay() + 6) % 7));
const minS = (a, b) => (a < b ? a : b);
const pts = (a, b) => (a === null || b === null ? null : (a - b) * 100);
const fmtPts = (p) => (p === null ? '—' : `${p >= 0 ? '+' : '−'}${Math.abs(p).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}`);
const iknaOf = (t) => t.pp_ikna + t.sd_ikna;
const callsOf = (t) => ITEMS.reduce((n, i) => n + t[i.code], 0);
const OVER = [['mola_over', 'Mola aşımı'], ['yemek_over', 'Yemek molası aşımı'], ['day_over', '90 dk hakkı doldu']];
const overOf = (x) => OVER.reduce((n, [k]) => n + x[k], 0);
const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const MON = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const dm = (s) => `${Number(s.slice(8))} ${MON[Number(s.slice(5, 7)) - 1]}`;

// Dönem: hafta (Pzt–Paz, gün dilimleri) veya ay (hafta dilimleri). Önceki dönem aynı gün sayısıyla kıyaslanır.
function range(mode, anchor, cap) {
  const today = cap || istanbulToday();
  if (mode === 'week') {
    const from = monday(anchor || istanbulToday()); const end = add(from, 6); const to = minS(end, today);
    const buckets = Array.from({ length: 7 }, (_, i) => add(from, i)).filter((d) => d <= to);
    const n = buckets.length;
    return { from, to, bucket: 'day', buckets, label: (b) => `${DAYS[(D(b).getUTCDay() + 6) % 7]} ${dm(b)}`, title: `${dm(from)} – ${dm(end)} haftası`, pFrom: add(from, -7), pTo: add(from, -7 + n - 1), pName: 'önceki hafta' };
  }
  const ym = (anchor || istanbulToday()).slice(0, 7);
  const { from, to: end, days } = monthRange(ym);
  const to = minS(end, today);
  const buckets = [];
  for (let w = monday(from); w <= to; w = add(w, 7)) buckets.push(w);
  const [y, m] = ym.split('-').map(Number);
  const pym = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const p = monthRange(pym);
  const n = days.indexOf(to) + 1;
  return { from, to, bucket: 'week', buckets, label: (b) => `${dm(b < from ? from : b)} haftası`, title: `${MON[m - 1]} ${y}`, pFrom: p.from, pTo: p.days[Math.min(n, p.days.length) - 1] || p.to, pName: 'önceki ay' };
}

function spark(series, T) {
  const vals = series.flatMap((x) => [x.pp, x.sd]).filter((v) => v !== null);
  if (series.length < 2 || !vals.length) return '<span class="muted">—</span>';
  const lo = Math.min(...vals, T.pp, T.sd) - 0.03; const hi = Math.max(...vals, T.pp, T.sd) + 0.03;
  const W = 96; const H = 28;
  const x = (i) => 3 + (i * (W - 6)) / (series.length - 1);
  const y = (v) => H - 3 - ((v - lo) / (hi - lo)) * (H - 6);
  const line = (k, color) => {
    const p = series.map((s, i) => (s[k] === null ? null : `${x(i).toFixed(1)},${y(s[k]).toFixed(1)}`)).filter(Boolean);
    return p.length > 1 ? `<polyline points="${p.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '';
  };
  return `<svg class="spark" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Post Pre ve Savedesk gidişatı">${line('pp', 'var(--hot, #e67e22)')}${line('sd', 'var(--navy, #464646)')}</svg>`;
}

export function setupScorecard({ client, root, users, teams, teamName, targets, withOfficial }) {
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <div class="row">
          <div class="seg sc-mode" role="group" aria-label="Dönem"><button type="button" data-m="week" class="active">Hafta</button><button type="button" data-m="month">Ay</button></div>
          <input type="date" class="sc-day" aria-label="Haftadan bir gün">
          <input type="month" class="sc-month hidden" aria-label="Ay">
          ${teams ? '<span class="label-navy">Takım Lideri:</span><select class="sc-team"></select>' : ''}
          <button class="btn navy sc-export" type="button">Excel'e aktar</button>
        </div>
        <span class="muted small sc-sub"></span>
      </div>
      <div class="kpis sc-kpis"></div>
      <div class="table-wrap" style="margin-top:16px"><table class="sc-table"></table></div>
      <p class="muted small" style="margin:10px 0 0">Gidişat çizgisi: <b style="color:var(--hot)">Post Pre</b> ve <b>Savedesk</b> oranının <span class="sc-unit"></span> seyri. Tüm adetler ve oranlar <b>resmi rapora</b> göredir; dönem, resmi raporu yüklenmiş son güne kadar hesaplanır. Puan farkları hedefe ve önceki dönemin aynı gün sayısına göredir. Başlıklara tıklayarak sıralayabilirsiniz.</p>
    </div>`;
  const q = (c) => root.querySelector(c);
  let mode = 'week';
  let sort = { key: 'name', dir: 1 };
  let last = null;
  let anchorSet = false;
  q('.sc-day').value = istanbulToday();
  q('.sc-month').value = istanbulToday().slice(0, 7);
  const rerender = () => render().catch((e) => toast(e.message, 'error'));
  q('.sc-mode').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-m]');
    if (!b || b.dataset.m === mode) return;
    mode = b.dataset.m;
    q('.sc-mode').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    q('.sc-day').classList.toggle('hidden', mode !== 'week');
    q('.sc-month').classList.toggle('hidden', mode !== 'month');
    rerender();
  });
  ['.sc-day', '.sc-month', '.sc-team'].forEach((c) => q(c)?.addEventListener('change', rerender));
  q('.sc-table').addEventListener('click', (ev) => {
    const h = ev.target.closest('th[data-sort]');
    if (!h) return;
    const key = h.dataset.sort;
    sort = sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === 'name' || key === 'uyum' ? 1 : -1 };
    rerender();
  });
  q('.sc-export').addEventListener('click', () => exportExcel().catch((e) => toast(e.message, 'error')));

  async function render() {
    const T = targets();
    if (teams) {
      const sel = q('.sc-team'); const cur = sel.value;
      sel.innerHTML = `<option value="">Tümü</option>${teams().map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}<option value="none">(Takımı yok)</option>`;
      sel.value = [...sel.options].some((o) => o.value === cur) ? cur : '';
    }
    const days = (a) => (a || []).map((x) => (typeof x === 'string' ? x : Object.values(x)[0])).sort();
    if (!anchorSet) {
      anchorSet = true;
      const lastDay = days(unwrap(await client.rpc('official_days', { p_from: add(istanbulToday(), -62), p_to: istanbulToday() }))).pop();
      if (lastDay) { q('.sc-day').value = lastDay; q('.sc-month').value = lastDay.slice(0, 7); }
    }
    const anchor = mode === 'week' ? q('.sc-day').value : q('.sc-month').value;
    const r0 = range(mode, anchor);
    const od = days(unwrap(await client.rpc('official_days', { p_from: r0.from, p_to: r0.to })));
    if (!od.length) {
      last = null;
      q('.sc-sub').textContent = `${r0.title} · Bu dönem için resmi rapor yüklenmemiş`;
      q('.sc-kpis').innerHTML = '';
      q('.sc-table').innerHTML = '<tbody><tr><td class="empty">Bu dönem için resmi rapor yok. Resmi Rapor sekmesinden yüklendikten sonra karne çıkar.</td></tr></tbody>';
      return;
    }
    const r = range(mode, anchor, od[od.length - 1]);
    r.official = od.length;
    root.querySelector('.sc-unit').textContent = mode === 'week' ? 'günlük' : 'haftalık';
    const [cur, prev, off] = await Promise.all([
      client.rpc('scorecard', { p_from: r.from, p_to: r.to, p_bucket: r.bucket }).then(unwrap),
      client.rpc('scorecard', { p_from: r.pFrom, p_to: r.pTo, p_bucket: 'all' }).then(unwrap),
      withOfficial ? client.rpc('report_compare', { p_from: r.from, p_to: r.to }).then(unwrap) : Promise.resolve([]),
    ]);
    const team = q('.sc-team')?.value || '';
    const keep = (u) => !team || (team === 'none' ? !u.team_leader_id : u.team_leader_id === team);
    const per = new Map();
    const row = (id) => {
      if (!per.has(id)) {
        const u = users().find((x) => x.id === id);
        if (!u || !keep(u)) return null;
        per.set(id, { u, t: emptyTotals(), prev: emptyTotals(), by: Object.fromEntries(r.buckets.map((b) => [b, emptyTotals()])), alerts: 0, mola_over: 0, yemek_over: 0, day_over: 0, site: emptyTotals(), off: emptyTotals(), offDays: 0 });
      }
      return per.get(id);
    };
    users().filter((u) => u.active && keep(u)).forEach((u) => row(u.id));
    const addT = (dst, src) => { for (const [k, v] of Object.entries(src || {})) if (k in dst) dst[k] += Number(v); };
    for (const x of cur) { const p = row(x.user_id); if (!p) continue; addT(p.t, x.totals); if (p.by[x.bucket]) addT(p.by[x.bucket], x.totals); p.alerts += x.alerts; for (const [k] of OVER) p[k] += x[k] || 0; }
    for (const x of prev) { const p = per.get(x.user_id); if (p) addT(p.prev, x.totals); }
    let offDays = 0;
    for (const x of off) { const p = per.get(x.user_id); offDays = x.days_count; if (p) { p.site[x.item] += Number(x.site_total); p.off[x.item] += Number(x.official_total); } }
    const { agreement } = withOfficial ? await import('./report.js') : { agreement: () => null };

    const alertLimit = mode === 'week' ? 3 : 8;
    const list = [...per.values()].map((p) => {
      const rt = rates(p.t); const rp = rates(p.prev);
      const series = r.buckets.map((b) => rates(p.by[b]));
      const uyum = withOfficial && offDays ? agreement(p.site, p.off) : null;
      const notes = [];
      const calls = callsOf(p.t);
      if (!calls) notes.push(['gray', 'Resmi raporda kaydı yok']);
      for (const [k, name] of [['pp', 'Post Pre'], ['sd', 'Savedesk']]) {
        const d = pts(rt[k], T[k]);
        if (d !== null && d < 0) notes.push(['red', `${name} hedef ${fmtPts(d)}`]);
        const pd = pts(rt[k], rp[k]);
        if (pd !== null && pd <= -5) notes.push(['amber', `${name} ${fmtPts(pd)} vs ${r.pName}`]);
        const s = series.filter((x, i) => x[k] !== null && callsOf(p.by[r.buckets[i]]) >= 10);
        if (s.length >= 2 && pts(s[s.length - 1][k], s[0][k]) <= -5) notes.push(['amber', `${name} düşüşte`]);
      }
      if (p.alerts >= alertLimit) notes.push(['amber', `${p.alerts} kez 45 dk uyarısı`]);
      if (uyum !== null && uyum < 0.9) notes.push(['red', `Site kaydı uyumu %${Math.round(uyum * 100)}`]);
      if (calls && !notes.length) notes.push(['green', 'Hedefte']);
      for (const [k, name] of OVER) if (p[k]) notes.push(['amber', `${name}: ${p[k]} kez`]);
      return { ...p, rt, rp, series, uyum, notes, calls };
    });
    const val = (x, k) => (k === 'name' ? x.u.username : k === 'calls' ? x.calls : k === 'pp' || k === 'sd' ? x.rt[k] ?? -1 : k === 'ikna' ? iknaOf(x.t) : k === 'alerts' ? x.alerts : k === 'over' ? overOf(x) : k === 'uyum' ? x.uyum ?? 2 : k === 'dpp' || k === 'dsd' ? pts(x.rt[k.slice(1)], x.rp[k.slice(1)]) ?? -999 : 0);
    list.sort((a, b) => { const x = val(a, sort.key); const y = val(b, sort.key); return (typeof x === 'string' ? x.localeCompare(y, 'tr') : x - y) * sort.dir || a.u.username.localeCompare(b.u.username, 'tr'); });

    // Özet kartları
    const all = emptyTotals(); const allPrev = emptyTotals(); let alerts = 0;
    for (const p of list) { addT(all, p.t); addT(allPrev, p.prev); alerts += p.alerts; }
    const over = Object.fromEntries(OVER.map(([k]) => [k, list.reduce((n, p) => n + p[k], 0)]));
    const ra = rates(all); const rpa = rates(allPrev);
    const dl = (a, b) => { const d = pts(a, b); return d === null ? '' : `<span class="delta ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmtPts(d)} puan vs ${r.pName}</span>`; };
    const kpi = (lbl, v, cls, d, hint) => `<div class="kpi ${cls}"><span class="lbl">${lbl}</span><span class="val">${v}</span>${d || '<span class="delta"></span>'}<span class="hint">${hint}</span></div>`;
    q('.sc-kpis').innerHTML = [
      kpi('Post Pre Take Rate', pct(ra.pp), ra.pp === null ? '' : ra.pp >= T.pp ? 'ok' : 'low', dl(ra.pp, rpa.pp), `Hedef ${pct(T.pp)}`),
      kpi('Savedesk Take Rate', pct(ra.sd), ra.sd === null ? '' : ra.sd >= T.sd ? 'ok' : 'low', dl(ra.sd, rpa.sd), `Hedef ${pct(T.sd)}`),
      kpi('Toplam İkna', iknaOf(all).toLocaleString('tr-TR'), '', '', `${list.filter((x) => x.calls).length} / ${list.length} uzman resmi raporda`),
      kpi('45 dk uyarısı', alerts.toLocaleString('tr-TR'), '', '', `Hedefin altında: ${list.filter((x) => x.notes.some((n) => n[0] === 'red' && n[1].includes('hedef'))).length} uzman`),
      kpi('Mola aşımı', overOf(over).toLocaleString('tr-TR'), '', '', `${over.mola_over} mola, ${over.yemek_over} yemek, ${over.day_over} gün 90 dk`),
    ].join('');
    q('.sc-sub').textContent = `${r.title} · ${fmtShort(r.from)} – ${fmtShort(r.to)} · Kıyas: ${fmtShort(r.pFrom)} – ${fmtShort(r.pTo)} · Resmi raporu olan ${r.official} gün`;

    const th = (key, label, left) => `<th class="sortable${left ? ' left' : ''}${sort.key === key ? ' sorted' : ''}" data-sort="${key}">${esc(label)}${sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const rateTd = (v, t) => `<td><span class="rate ${v === null ? '' : v >= t ? 'ok' : 'low'}">${pct(v)}</span></td>`;
    const dTd = (a, b) => { const d = pts(a, b); return `<td class="num small"><span class="delta ${d === null ? '' : d >= 0 ? 'up' : 'down'}">${fmtPts(d)}</span></td>`; };
    q('.sc-table').innerHTML = `<thead><tr>${th('name', 'Kullanıcı', true)}${teams ? '<th class="left">Takım lideri</th>' : ''}${th('calls', 'Efor')}${th('pp', 'Post Pre %')}${th('dpp', 'PP değişim')}${th('sd', 'Savedesk %')}${th('dsd', 'SD değişim')}${th('ikna', 'Total İkna')}<th>Gidişat</th>${th('alerts', '45 dk uyarı')}${th('over', 'Mola aşımı')}${withOfficial ? th('uyum', 'Site uyumu') : ''}<th class="left">Değerlendirme</th></tr></thead><tbody>${
      list.map((x) => `<tr><td class="left"><b>${esc(x.u.username)}</b>${x.u.active ? '' : ' <span class="muted small">(silinmiş)</span>'}</td>${teams ? `<td class="left small">${esc(teamName(x.u.team_leader_id) || '—')}</td>` : ''}<td class="num">${x.calls.toLocaleString('tr-TR')}</td>${rateTd(x.rt.pp, T.pp)}${dTd(x.rt.pp, x.rp.pp)}${rateTd(x.rt.sd, T.sd)}${dTd(x.rt.sd, x.rp.sd)}<td class="num"><b>${iknaOf(x.t)}</b></td><td>${spark(x.series, T)}</td><td class="num">${x.alerts || '—'}</td><td class="num">${overOf(x) || '—'}</td>${withOfficial ? `<td>${x.uyum === null ? '<span class="muted">—</span>' : `<span class="rate ${x.uyum >= 0.9 ? 'ok' : 'low'}">%${Math.round(x.uyum * 100)}</span>`}</td>` : ''}<td class="left">${x.notes.map(([c, t]) => `<span class="pill ${c}">${esc(t)}</span>`).join(' ')}</td></tr>`).join('')
      || `<tr><td colspan="13" class="empty">Bu dönemde uzman yok.</td></tr>`}</tbody>`;
    last = { r, list, T, ra, rpa, all, alerts, over, offDays, team };
  }

  function loadExcelJs() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/exceljs.min.js?v=4.4.0';
      s.onload = () => resolve(window.ExcelJS);
      s.onerror = () => reject(new Error('Excel oluşturucu yüklenemedi'));
      document.head.appendChild(s);
    });
  }

  async function exportExcel() {
    if (!last || !last.list.length) return toast('Dışa aktarılacak karne yok', 'error');
    const btn = q('.sc-export');
    btn.disabled = true;
    try {
      const ExcelJS = await loadExcelJs();
      const { r, list, T, team } = last;
      const C = { navy: 'FF464646', brandSoft: 'FFE6F5F2', red: 'FFC62828', redSoft: 'FFFDE4E4', ok: 'FF1E8E3E', okSoft: 'FFE3F4E8', amber: 'FF8A5A00', border: 'FFDFE6E4', muted: 'FF6B7472' };
      const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
      const thin = { style: 'thin', color: { argb: C.border } };
      const box = { top: thin, left: thin, bottom: thin, right: thin };
      const p1 = (v) => (v === null ? null : Math.round(v * 1000) / 1000);
      const teamLabel = !teams ? '' : !team ? 'Tümü' : team === 'none' ? 'Takımı yok' : teamName(team);

      const head = ['Kullanıcı', ...(teams ? ['Takım lideri'] : []), 'Efor', ...ITEMS.map((i) => i.label), 'Post Pre %', 'PP değişim (puan)', 'Savedesk %', 'SD değişim (puan)', 'Total İkna',
        ...r.buckets.flatMap((b) => [`PP · ${r.label(b)}`, `SD · ${r.label(b)}`]), '45 dk uyarı', ...OVER.map((o) => o[1]), ...(withOfficial ? ['Site uyumu'] : []), 'Değerlendirme'];
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Uzman Hedef Takip';
      const ws = wb.addWorksheet('Karne', { views: [{ state: 'frozen', ySplit: 3, xSplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      ws.columns = head.map((h, i) => ({ width: i === 0 ? 22 : i === head.length - 1 ? 60 : h.startsWith('PP ·') || h.startsWith('SD ·') ? 12 : 12 }));
      ws.mergeCells(1, 1, 1, Math.min(head.length, 12));
      Object.assign(ws.getCell(1, 1), { value: `Karne (resmi rapor) — ${r.title}`, font: { bold: true, size: 15, color: { argb: C.navy } } });
      ws.mergeCells(2, 1, 2, Math.min(head.length, 12));
      Object.assign(ws.getCell(2, 1), { value: `Kaynak: resmi rapor (${r.official} gün) · ${fmtShort(r.from)} – ${fmtShort(r.to)} · Kıyas: ${fmtShort(r.pFrom)} – ${fmtShort(r.pTo)}${teams ? ` · Takım lideri: ${teamLabel}` : ''} · Hedef: Post Pre %${(T.pp * 100).toLocaleString('tr-TR')}, Savedesk %${(T.sd * 100).toLocaleString('tr-TR')} · Oluşturulma: ${fmtDateTime(new Date().toISOString())}`, font: { size: 10, color: { argb: C.muted } } });
      const hr = ws.getRow(3);
      head.forEach((h, i) => Object.assign(hr.getCell(i + 1), { value: h, font: { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }, fill: fill(C.navy), border: box, alignment: { horizontal: i === 0 || i === head.length - 1 ? 'left' : 'center', vertical: 'middle', wrapText: true } }));
      hr.height = 32;

      const addRow = (name, tl, x, total = false) => {
        const rt = rates(x.t); const rpv = rates(x.prev);
        const values = [name, ...(teams ? [tl] : []), callsOf(x.t), ...ITEMS.map((i) => x.t[i.code]), p1(rt.pp), pts(rt.pp, rpv.pp), p1(rt.sd), pts(rt.sd, rpv.sd), iknaOf(x.t),
          ...(x.series || []).flatMap((s) => [p1(s.pp), p1(s.sd)]), x.alerts, ...OVER.map(([k]) => x[k]), ...(withOfficial ? [x.uyum === null || x.uyum === undefined ? null : p1(x.uyum)] : []), (x.notes || []).map((n) => n[1]).join(' · ')];
        const row = ws.addRow(values);
        row.eachCell({ includeEmpty: true }, (c, k) => {
          const h = head[k - 1];
          c.border = box;
          c.alignment = { vertical: 'middle', horizontal: k === 1 || k === head.length ? 'left' : 'center', wrapText: k === head.length };
          if (h.includes('%') || h.startsWith('PP ·') || h.startsWith('SD ·') || h === 'Site uyumu') c.numFmt = '0.0%';
          if (h.includes('değişim')) { c.numFmt = '+0.0;-0.0;0.0'; if (typeof c.value === 'number') c.font = { color: { argb: c.value >= 0 ? C.ok : C.red }, bold: true }; }
          const tgt = h === 'Post Pre %' || h.startsWith('PP ·') ? T.pp : h === 'Savedesk %' || h.startsWith('SD ·') ? T.sd : null;
          if (tgt !== null && typeof c.value === 'number') c.fill = fill(c.value >= tgt ? C.okSoft : C.redSoft);
          if (h === 'Site uyumu' && typeof c.value === 'number' && c.value < 0.9) c.fill = fill(C.redSoft);
          if (total) { c.font = { ...(c.font || {}), bold: true }; if (!c.fill) c.fill = fill(C.brandSoft); }
        });
        row.getCell(1).font = { bold: true, color: { argb: C.navy } };
        row.height = 20;
      };
      for (const x of list) addRow(x.u.username, teamName?.(x.u.team_leader_id) || '—', x);
      const sumBy = (b) => { const t = emptyTotals(); for (const x of list) ITEMS.forEach((i) => { t[i.code] += x.by[b][i.code]; }); return rates(t); };
      const prevAll = emptyTotals(); for (const x of list) ITEMS.forEach((i) => { prevAll[i.code] += x.prev[i.code]; });
      addRow('TOPLAM', '', { t: last.all, prev: prevAll, series: r.buckets.map(sumBy), alerts: last.alerts, ...last.over, uyum: null, notes: [] }, true);

      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `Karne_${mode === 'week' ? 'Hafta' : 'Ay'}_${r.from}_${r.to}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } finally { btn.disabled = false; }
  }

  return { render };
}
