// Mola planını yeniden dengeler: vardiyalar, mola sayısı ve sırası aynı kalır; saatler aynı anda molada
// olan kişi sayısı azalacak şekilde kaydırılır. lockBefore'dan önce başlayan molalara dokunulmaz.
const GAP = 35, MAX_GAP = 100, FIRST = 50, LAST = 45, STEP = 5;
const LUNCH = { 7: [190, 260], 9: [190, 315], 11: [240, 390] }; // vardiya uzunluğu (saat) → yemek penceresi (dk)

function items(e, s) {
  const over = e.start != null && e.end != null && e.end <= e.start;
  const rel = (m) => m + (over && m < e.start ? 1440 : 0);
  return [...e.breaks.map((m, i) => ({ i, m, len: s.breakMin })), { i: 'lunch', m: e.lunch, len: s.lunchMin }]
    .filter((x) => x.m != null).map((x) => ({ i: x.i, at: rel(x.m), len: x.len })).sort((a, b) => a.at - b.at);
}
const cells = (x) => { const out = []; for (let m = Math.floor(x.at / STEP) * STEP; m < x.at + x.len; m += STEP) out.push(m); return out; };

export function peakOf(employees, settings, from = -Infinity) {
  const occ = new Map();
  for (const e of employees) for (const x of items(e, settings)) for (const c of cells(x)) if (c >= from) occ.set(c, (occ.get(c) || 0) + 1);
  return Math.max(0, ...occ.values());
}

export function rebalance(employees, settings, lockBefore = -Infinity, rounds = 60) {
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const occ = new Map();
  const add = (x, d) => { for (const c of cells(x)) occ.set(c, (occ.get(c) || 0) + d); };
  const cost = (x) => cells(x).reduce((n, c) => n + (occ.get(c) || 0) ** 2, 0);
  const people = employees.map((e) => {
    const list = items(e, settings).map((x) => ({ ...x, from: x.at, locked: x.at < lockBefore }));
    const end = e.start != null && e.end != null ? (e.end <= e.start ? e.end + 1440 : e.end) : null;
    return { e, list, end };
  });
  for (const p of people) for (const x of p.list) add(x, 1);

  for (let round = 0; round < rounds; round++) {
    let moved = 0;
    const order = people.map((p) => [rnd(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const { e, list, end } of order) {
      if (e.start == null || end == null) continue;
      const win = LUNCH[Math.round((end - e.start) / 60)];
      list.forEach((x, k) => {
        if (x.locked) return;
        const prev = list[k - 1], next = list[k + 1];
        let lo = Math.max(prev ? prev.at + prev.len + GAP : e.start + FIRST, lockBefore);
        let hi = next ? next.at - GAP - x.len : end - LAST - x.len;
        hi = Math.min(hi, prev ? prev.at + prev.len + MAX_GAP : e.start + 95);
        if (next) lo = Math.max(lo, next.at - MAX_GAP - x.len);
        else lo = Math.max(lo, end - MAX_GAP - 20 - x.len);
        if (x.i === 'lunch' && win) { lo = Math.max(lo, e.start + win[0]); hi = Math.min(hi, e.start + win[1]); }
        add(x, -1);
        let best = x.at, bestCost = cost(x) + (x.at === x.from ? 0 : 1.5);
        for (let t = Math.ceil(lo / STEP) * STEP; t <= hi; t += STEP) {
          const c = cost({ at: t, len: x.len }) + (t === x.from ? 0 : 1.5); // gereksiz değişikliği önler
          if (c < bestCost - 1e-9) { best = t; bestCost = c; }
        }
        if (best !== x.at) moved++;
        x.at = best; add(x, 1);
      });
    }
    if (!moved) break;
  }

  const changes = [];
  const result = people.map(({ e, list }) => {
    const breaks = [...e.breaks];
    let lunch = e.lunch;
    const diff = list.filter((x) => x.at !== x.from);
    for (const x of diff) { if (x.i === 'lunch') lunch = x.at % 1440; else breaks[x.i] = x.at % 1440; }
    if (diff.length) changes.push({ name: e.name, items: diff.map((x) => ({ label: x.i === 'lunch' ? 'Yemek' : `${x.i + 1}. Mola`, from: x.from % 1440, to: x.at % 1440 })) });
    return { ...e, breaks, lunch };
  });
  return { employees: result, changes, before: peakOf(employees, settings, lockBefore), after: peakOf(result, settings, lockBefore) };
}
