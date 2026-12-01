/* Marker Puzzle — arrange Pattern Maker pieces on fabric by hand (drag, rotate 180°, mirror, fold / 2 layers).
   Fabric coordinates: cm, x across the width (0..W), y along the length (0..L, downwards). */
(function () {
  "use strict";
  const { MODELS } = window.PolaEngine, P = window.PolaPDF;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const COLORS = ["#d62728", "#1f5fbf", "#2ca02c", "#e07b00", "#8e44ad", "#00838f", "#c2185b"];
  const FILL = ["#f8d3d3", "#cfe0f5", "#d6efd5", "#fde3c7", "#e7d6f1", "#cdeef0", "#f8d0e2"];
  const ls = { get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } } };
  function toast(m, ms = 2000) { const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }

  // ---------------- state ----------------
  const S = Object.assign({ type: "tubular", w: 42, unit: "in", len: 250, model: "kaos_os", sa: 1, hem: 2.5, aim: 0.5, items: [], size: null, zoom: 1 }, ls.get("marker:state", {}));
  let geo = null;          // {sizes, pieces: {size: {key: {name, need, full, half, area}}}}
  let sel = null;          // selected item id
  const W = () => (S.unit === "in" ? S.w * 2.54 : S.w);
  const save = () => ls.set("marker:state", S);
  const uid = () => Math.random().toString(36).slice(2, 9);

  // ---------------- geometry from Pattern Maker ----------------
  function rdp(pts, eps) {
    if (pts.length < 4) return pts;
    let dmax = 0, idx = 0; const a = pts[0], b = pts[pts.length - 1];
    const L = Math.hypot(b[1] - a[1], b[0] - a[0]);
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const d = L < 1e-9 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((b[1] - a[1]) * p[0] - (b[0] - a[0]) * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > eps) { const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps); return l.slice(0, -1).concat(r); }
    return [a, b];
  }
  const area = (p) => Math.abs(p.reduce((s, q, i) => { const t = p[(i + 1) % p.length]; return s + q[0] * t[1] - t[0] * q[1]; }, 0) / 2);
  function norm(pts) { const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])); const o = pts.map((p) => [p[0] - x0, p[1] - y0]); return { pts: o, w: Math.max(...o.map((p) => p[0])), h: Math.max(...o.map((p) => p[1])) }; }
  function clipX(poly, sign) { const out = []; for (let i = 0; i < poly.length; i++) { const A = poly[i], B = poly[(i + 1) % poly.length], ia = sign * A[0] >= 0, ib = sign * B[0] >= 0; if (ia) out.push(A); if (ia !== ib) { const t = A[0] / (A[0] - B[0]); out.push([0, A[1] + (B[1] - A[1]) * t]); } } return out; }
  function simplifyClosed(pts) { const half = Math.floor(pts.length / 2); return rdp(pts.slice(0, half + 1), 0.06).slice(0, -1).concat(rdp(pts.slice(half).concat([pts[0]]), 0.06).slice(0, -1)); }

  function buildGeo() {
    const M = MODELS[S.model];
    const pm = ls.get("pola:" + S.model, null), pg = ls.get("pola:global", null);
    const chart = (pm && pm.chart) || M.chart;
    const params = {}; M.params.forEach((p) => (params[p.k] = p.def));
    if (pm && pm.params) Object.assign(params, pm.params);
    params.sa = S.sa; if ("hem" in params) params.hem = S.hem;
    $("srcNote").textContent = pm ? "Size chart diambil dari Pattern Maker (yang terakhir Kakak isi)." : "Size chart contoh dari Pattern Maker. Isi size chart di Pattern Maker untuk memakai ukuran client.";
    const run = P.runModel(M, chart, params, { aim: S.aim, shrinkL: pg ? pg.shrinkL : 0, shrinkW: pg ? pg.shrinkW : 0 });
    const out = { sizes: run.sizes, pieces: {} };
    for (const s of run.sizes) {
      out.pieces[s] = {};
      for (const [k, pc] of Object.entries(run.results[s].pieces)) {
        const cut = pc.cutLine.map((p) => [p[0], -p[1]]); // y down
        const need = parseInt((String(pc.cut).match(/(\d+)/) || [0, 1])[1], 10) || 1;
        let full, half;
        if (pc.fold) {
          const fx = pc.fold[0][0];
          const side = cut.filter((p) => p[0] >= fx - 1e-6).length >= cut.length / 2 ? 1 : -1;
          const h0 = cut.map((p) => [(p[0] - fx) * side, p[1]]);
          half = h0; full = h0.concat(h0.map((p) => [-p[0], p[1]]).reverse());
        } else {
          full = cut;
          const top = cut.reduce((a, q) => (q[1] < a[1] ? q : a), cut[0]);
          const c = cut.map((p) => [p[0] - top[0], p[1]]);
          const r = clipX(c, 1), l = clipX(c, -1).map((p) => [-p[0], p[1]]);
          half = (Math.max(...r.map((p) => p[0])) >= Math.max(...l.map((p) => p[0])) ? r : l);
        }
        const F = norm(simplifyClosed(full)), H = norm(simplifyClosed(half));
        out.pieces[s][k] = { key: k, name: pc.name, need, fold: !!pc.fold, full: F, half: H, areaFull: area(F.pts) };
      }
    }
    geo = out;
    if (!S.size || !geo.sizes.includes(S.size)) S.size = geo.sizes[Math.min(2, geo.sizes.length - 1)];
    S.items = S.items.filter((it) => geo.pieces[it.size] && geo.pieces[it.size][it.key]);
  }

  // ---------------- item geometry ----------------
  function shapeOf(it) {
    const g = geo.pieces[it.size][it.key], base = it.mode === "fold" ? g.half : g.full;
    const pts = base.pts.map(([x, y]) => {
      if (it.mir) x = base.w - x;
      if (it.rot) { x = base.w - x; y = base.h - y; }
      return [x + it.x, y + it.y];
    });
    return { pts, w: base.w, h: base.h };
  }
  const foldRight = (it) => !!(it.mir ^ it.rot);
  const yieldOf = (it) => (S.type === "tubular" ? (it.mode === "fold" ? 1 : 2) : 1);

  function segX(a, b, c, d) {
    const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]);
    const d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
    const e = 1e-6;
    return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
  }
  function inside(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function centroid(p) { let x = 0, y = 0; p.forEach((q) => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; }
  function overlap(A, B) {
    const ba = bbox(A.pts), bb = bbox(B.pts);
    if (ba[2] <= bb[0] + 0.01 || bb[2] <= ba[0] + 0.01 || ba[3] <= bb[1] + 0.01 || bb[3] <= ba[1] + 0.01) return false;
    const a = A.pts, b = B.pts;
    for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; for (let j = 0; j < b.length; j++) if (segX(p, q, b[j], b[(j + 1) % b.length])) return true; }
    return inside(centroid(a), b) || inside(centroid(b), a);
  }
  function bbox(p) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; }
  // problems: {id: "bad"|"warn"}
  function problems() {
    const out = {}, shapes = S.items.map((it) => [it, shapeOf(it)]), Wc = W();
    for (const [it, sh] of shapes) {
      if (it.x < -0.05 || it.y < -0.05 || it.x + sh.w > Wc + 0.05 || it.y + sh.h > S.len + 0.05) out[it.id] = "bad";
      if (S.type === "tubular" && it.mode === "full" && (it.x < 0.8 || it.x + sh.w > Wc - 0.8)) out[it.id] = out[it.id] || "warn";
    }
    for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) if (overlap(shapes[i][1], shapes[j][1])) { out[shapes[i][0].id] = "bad"; out[shapes[j][0].id] = "bad"; }
    return out;
  }
  function valid(it, others) {
    const sh = shapeOf(it), Wc = W();
    if (it.x < -0.01 || it.y < -0.01 || it.x + sh.w > Wc + 0.01 || it.y + sh.h > S.len + 0.01) return false;
    if (S.type === "tubular" && it.mode === "full" && (it.x < 0.99 || it.x + sh.w > Wc - 0.99)) return false;
    for (const o of others) if (o !== it && overlap(sh, shapeOf(o))) return false;
    return true;
  }
  function placeFold(it) { if (it.mode === "fold" && S.type === "tubular") { const sh = shapeOf(Object.assign({}, it, { x: 0, y: it.y })); it.x = foldRight(it) ? W() - sh.w : 0; } }

  // ---------------- counts ----------------
  function counts() {
    const per = {};
    for (const s of geo.sizes) {
      const have = {}; for (const k of Object.keys(geo.pieces[s])) have[k] = 0;
      S.items.filter((i) => i.size === s).forEach((i) => (have[i.key] += yieldOf(i)));
      const used = Object.keys(have).filter((k) => have[k] > 0);
      let kaos = 0;
      if (used.length) kaos = Math.min(...Object.keys(geo.pieces[s]).filter((k) => !/rib/i.test(geo.pieces[s][k].name) || have[k] > 0).map((k) => have[k] / geo.pieces[s][k].need));
      per[s] = { have, kaos };
    }
    return per;
  }
  const fmtK = (k) => { const f = Math.floor(k * 2) / 2; return f % 1 ? `${Math.floor(f)}½` : String(f); };

  // ---------------- render ----------------
  const svg = $("svg"), wrap = $("wrap");
  let scale = 1;
  function render() {
    const Wc = W(), L = S.len, pad = 12;
    const px = Math.max(320, (wrap.clientWidth - 8) * S.zoom);
    scale = px / (Wc + 2 * pad);
    svg.setAttribute("viewBox", `${-pad} -4 ${Wc + 2 * pad} ${L + 10}`);
    svg.setAttribute("width", px); svg.setAttribute("height", (L + 10) * scale);
    const pr = problems(), sizeIdx = (s) => geo.sizes.indexOf(s);
    let h = `<rect x="0" y="0" width="${Wc}" height="${L}" fill="#f1ece2" stroke="#8a7f6a" stroke-width="0.15"/>`;
    for (let y = 0; y <= L; y += 10) h += `<line x1="${y % 50 ? -1.2 : -2.5}" y1="${y}" x2="0" y2="${y}" stroke="#8a7f6a" stroke-width="0.15"/>` + (y % 50 === 0 ? `<text x="-3" y="${y + 1}" font-size="2.6" text-anchor="end" fill="#8a7f6a">${y}</text>` : "");
    if (S.type === "tubular") {
      h += `<line x1="0" y1="0" x2="0" y2="${L}" stroke="#6b5f48" stroke-width="0.8"/><line x1="${Wc}" y1="0" x2="${Wc}" y2="${L}" stroke="#6b5f48" stroke-width="0.8"/>`;
      h += `<text x="${Wc + 2}" y="${L / 2}" font-size="2.6" fill="#6b5f48" transform="rotate(90 ${Wc + 2} ${L / 2})" text-anchor="middle">LIPATAN</text>`;
    }
    const used = usedLen();
    if (used > 0 && used < L) h += `<line x1="-6" y1="${used}" x2="${Wc + 6}" y2="${used}" stroke="#c62828" stroke-width="0.3" stroke-dasharray="1.5 1"/><text x="${Wc + 1}" y="${used - 1}" font-size="2.6" fill="#c62828">${used.toFixed(1)} cm</text>`;
    for (const it of S.items) {
      const sh = shapeOf(it), g = geo.pieces[it.size][it.key], ci = sizeIdx(it.size);
      const bad = pr[it.id] === "bad", warn = pr[it.id] === "warn";
      const stroke = bad ? "#c62828" : warn ? "#e07b00" : COLORS[ci % COLORS.length];
      const fill = bad ? "#f6b3b3" : FILL[ci % FILL.length];
      const c = centroid(sh.pts), fs = Math.max(2.2, Math.min(5, Math.min(sh.w, sh.h) / 5));
      const tag = S.type === "tubular" ? (it.mode === "fold" ? "fold ×1" : "2 lapis ×2") : "";
      h += `<g class="piece${it.id === sel ? " sel" : ""}" data-id="${it.id}">
        <polygon points="${sh.pts.map((p) => p[0].toFixed(2) + "," + p[1].toFixed(2)).join(" ")}" fill="${fill}" fill-opacity="${it.id === sel ? 0.95 : 0.85}" stroke="${stroke}" stroke-width="${it.id === sel ? 0.55 : 0.25}" ${warn ? 'stroke-dasharray="1 0.6"' : ""}/>
        <text x="${c[0]}" y="${c[1] - fs * 0.2}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="${stroke}" pointer-events="none">${esc(it.size)} ${esc(short(g.name))}</text>
        <text x="${c[0]}" y="${c[1] + fs * 0.95}" font-size="${fs * 0.7}" text-anchor="middle" fill="${stroke}" pointer-events="none">${tag}</text></g>`;
    }
    svg.innerHTML = h;
    renderStats(pr, used);
    renderTools();
  }
  const short = (n) => String(n).replace(/^BADAN /, "").replace(/ KERAH$/, "").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  function usedLen() { let m = 0; for (const it of S.items) m = Math.max(m, it.y + shapeOf(it).h); return m; }
  function renderStats(pr, used) {
    const c = counts(), bad = Object.values(pr).filter((v) => v === "bad").length, warn = Object.values(pr).filter((v) => v === "warn").length;
    let tot = 0; const parts = [];
    for (const s of geo.sizes) if (c[s].kaos > 0) { tot += Math.floor(c[s].kaos * 2) / 2; parts.push(`${s} ${fmtK(c[s].kaos)}`); }
    const covered = S.items.reduce((a, it) => a + area(shapeOf(it).pts), 0);
    const eff = used > 0 ? Math.round((covered / (W() * used)) * 100) : 0;
    $("stats").innerHTML = `<span class="ok">👕 ${fmtK(tot)} kaos</span>` + (parts.length ? `<span>${esc(parts.join(" · "))}</span>` : "") +
      `<span>📏 ${used.toFixed(1)} / ${S.len} cm</span><span>efisiensi ${eff}%</span>` +
      `<span>${S.type === "tubular" ? "tubular" : "terbuka"} ${S.unit === "in" ? S.w + '"' : S.w + " cm"} (${W().toFixed(1)} cm)</span>` +
      (bad ? `<span class="bad">⚠ ${bad} tabrakan/keluar kain</span>` : "") + (warn ? `<span class="bad">${warn} potongan 2 lapis terlalu dekat lipatan</span>` : "");
  }
  function renderTools() {
    const it = S.items.find((i) => i.id === sel);
    ["tRot", "tMir", "tDup", "tDel"].forEach((id) => ($(id).disabled = !it));
    $("tFold").disabled = !it || S.type !== "tubular";
    $("tFold").textContent = it && it.mode === "fold" ? "→ 2 lapis" : "→ On fold";
    $("tMir").textContent = it && it.mode === "fold" ? "⇋ Pindah sisi" : "⇋ Cermin";
  }
  function renderPalette() {
    $("sizes").innerHTML = geo.sizes.map((s, i) => `<button data-s="${esc(s)}" class="${s === S.size ? "on" : ""}" style="${s === S.size ? "background:" + COLORS[i % COLORS.length] : "color:" + COLORS[i % COLORS.length]}">${esc(s)}</button>`).join("");
    $("sizes").querySelectorAll("button").forEach((b) => (b.onclick = () => { S.size = b.dataset.s; save(); renderPalette(); }));
    const ci = geo.sizes.indexOf(S.size), ps = geo.pieces[S.size];
    $("pieces").innerHTML = Object.values(ps).map((g) => {
      const f = g.full, sc = 34 / Math.max(f.w, f.h);
      return `<button data-k="${esc(g.key)}"><svg viewBox="-1 -1 ${f.w + 2} ${f.h + 2}"><polygon points="${f.pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" fill="${FILL[ci % FILL.length]}" stroke="${COLORS[ci % COLORS.length]}" stroke-width="${1 / sc}"/></svg>
        <span>${esc(short(g.name))}<small>${f.w.toFixed(0)}×${f.h.toFixed(0)} cm · butuh ${g.need}</small></span></button>`;
    }).join("");
    $("pieces").querySelectorAll("button").forEach((b) => (b.onclick = () => addPiece(S.size, b.dataset.k)));
  }

  // ---------------- actions ----------------
  function addPiece(size, key) {
    const g = geo.pieces[size][key];
    const it = { id: uid(), size, key, mode: S.type === "tubular" && g.fold ? "fold" : "full", rot: false, mir: false, x: 0, y: 0 };
    // first free spot scanning down the fabric
    const Wc = W(), stepY = 1, stepX = 1;
    let found = false;
    const tryModes = S.type === "tubular" ? [it.mode, it.mode === "fold" ? "full" : "fold"] : ["full"];
    outer: for (const mode of tryModes) {
      it.mode = mode;
      for (let y = 0; y <= S.len; y += stepY) {
        if (mode === "fold") {
          for (const right of [false, true]) { it.mir = right; it.rot = false; it.y = y; placeFold(it); if (valid(it, S.items)) { found = true; break outer; } }
        } else {
          for (let x = S.type === "tubular" ? 1 : 0; x <= Wc; x += stepX) { it.x = x; it.y = y; if (valid(it, S.items)) { found = true; break outer; } }
        }
      }
    }
    if (!found) { it.mode = tryModes[0]; it.mir = false; it.x = 0; it.y = usedLen() + 2; placeFold(it); toast("Tidak ada tempat kosong — potongan ditaruh di bawah (merah = keluar kain)", 2600); }
    S.items.push(it); sel = it.id; save(); render();
    const el = svg.querySelector(`[data-id="${it.id}"]`); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const cur = () => S.items.find((i) => i.id === sel);
  $("tRot").onclick = () => { const it = cur(); if (!it) return; it.rot = !it.rot; placeFold(it); save(); render(); };
  $("tMir").onclick = () => { const it = cur(); if (!it) return; it.mir = !it.mir; placeFold(it); save(); render(); };
  $("tFold").onclick = () => {
    const it = cur(); if (!it || S.type !== "tubular") return;
    const before = shapeOf(it);
    it.mode = it.mode === "fold" ? "full" : "fold";
    if (it.mode === "full") it.x = Math.min(Math.max(1, it.x), W() - shapeOf(it).w - 1); else placeFold(it);
    it.y = Math.min(it.y, S.len - shapeOf(it).h); if (before) { /* keep y */ }
    save(); render();
  };
  $("tDup").onclick = () => { const it = cur(); if (!it) return; addPieceLike(it); };
  function addPieceLike(src) {
    const it = Object.assign({}, src, { id: uid() });
    let ok = false;
    for (let y = 0; y <= S.len && !ok; y += 1) {
      if (it.mode === "fold" && S.type === "tubular") { for (const m of [src.mir, !src.mir]) { it.mir = m; it.y = y; placeFold(it); if (valid(it, S.items)) { ok = true; break; } } }
      else for (let x = S.type === "tubular" ? 1 : 0; x <= W() && !ok; x += 1) { it.x = x; it.y = y; if (valid(it, S.items)) ok = true; }
    }
    if (!ok) { it.y = usedLen() + 2; toast("Tidak ada tempat kosong", 1800); }
    S.items.push(it); sel = it.id; save(); render();
  }
  $("tDel").onclick = () => { S.items = S.items.filter((i) => i.id !== sel); sel = null; save(); render(); };
  $("tClear").onclick = () => { if (confirm("Hapus semua potongan dari kain?")) { S.items = []; sel = null; save(); render(); } };
  $("tZoomIn").onclick = () => { S.zoom = Math.min(4, S.zoom * 1.3); save(); render(); };
  $("tZoomOut").onclick = () => { S.zoom = Math.max(0.6, S.zoom / 1.3); save(); render(); };
  // push every piece up (and left for 2-layer / open pieces) as far as it goes
  $("tCompact").onclick = () => {
    const order = S.items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    for (let pass = 0; pass < 3; pass++) for (const it of order) {
      const others = S.items.filter((o) => o !== it);
      for (const step of [5, 1, 0.25]) { while (true) { it.y -= step; if (!valid(it, others)) { it.y += step; break; } } }
      if (it.mode !== "fold" || S.type !== "tubular") for (const step of [5, 1, 0.25]) { while (true) { it.x -= step; if (!valid(it, others)) { it.x += step; break; } } }
      it.y = Math.round(it.y * 100) / 100; it.x = Math.round(it.x * 100) / 100;
    }
    save(); render(); toast("Dirapatkan ke atas");
  };

  // ---------------- drag ----------------
  let drag = null;
  function svgPt(e) { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); }
  svg.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".piece");
    if (!g) { sel = null; render(); return; }
    const it = S.items.find((i) => i.id === g.dataset.id); sel = it.id;
    const p = svgPt(e); drag = { it, dx: p.x - it.x, dy: p.y - it.y, moved: false };
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
    e.preventDefault(); render();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = svgPt(e), it = drag.it, sh = shapeOf(it), Wc = W();
    let x = p.x - drag.dx, y = p.y - drag.dy;
    // snap: grid, fabric edges, neighbours
    x = Math.round(x * 4) / 4; y = Math.round(y * 4) / 4;
    const others = S.items.filter((o) => o !== it).map((o) => { const b = bbox(shapeOf(o).pts); return b; });
    const sx = [0, Wc - sh.w].concat(...others.map((b) => [b[2], b[0] - sh.w, b[0], b[2] - sh.w]));
    const sy = [0].concat(...others.map((b) => [b[3], b[1] - sh.h, b[1]]));
    for (const v of sx) if (Math.abs(x - v) < 0.8) { x = v; break; }
    for (const v of sy) if (Math.abs(y - v) < 0.8) { y = v; break; }
    if (S.type === "tubular" && it.mode === "fold") { it.y = y; placeFold(it); }
    else { it.x = x; it.y = y; }
    drag.moved = true; render();
  });
  const end = () => { if (drag) { drag = null; save(); render(); } };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);

  // ---------------- dialogs ----------------
  function openSet() {
    const d = $("dSet");
    const mk = () => $("fType").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === tmpType));
    let tmpType = S.type;
    $("fType").querySelectorAll("button").forEach((b) => (b.onclick = () => { tmpType = b.dataset.v; mk(); $("wLabel").textContent = tmpType === "tubular" ? "Lebar tubular (rata, lipatan ke lipatan)" : "Lebar kain"; }));
    mk(); $("wLabel").textContent = tmpType === "tubular" ? "Lebar tubular (rata, lipatan ke lipatan)" : "Lebar kain";
    $("fW").value = S.w; $("fU").value = S.unit; $("fL").value = S.len; $("fSa").value = S.sa; $("fHem").value = S.hem; $("fAim").value = S.aim;
    $("fModel").innerHTML = Object.entries(MODELS).filter(([, m]) => m.source !== "FreeSewing").map(([id, m]) => `<option value="${id}" ${id === S.model ? "selected" : ""}>${esc(m.name)}</option>`).join("");
    $("dSetOk").onclick = () => {
      const changedGeo = $("fModel").value !== S.model || +$("fSa").value !== S.sa || +$("fHem").value !== S.hem || +$("fAim").value !== S.aim;
      Object.assign(S, { type: tmpType, w: +$("fW").value || S.w, unit: $("fU").value, len: +$("fL").value || S.len, model: $("fModel").value, sa: +$("fSa").value, hem: +$("fHem").value, aim: +$("fAim").value });
      if ($("fModel").value !== S.model) S.items = [];
      if (S.type === "open") S.items.forEach((i) => (i.mode = "full"));
      try { if (changedGeo) buildGeo(); } catch (e) { toast("Gagal membuat pola: " + e.message, 3000); }
      S.items.forEach(placeFold);
      save(); d.close(); renderPalette(); render();
    };
    $("dSetCancel").onclick = () => d.close();
    d.showModal();
  }
  $("openSet").onclick = (e) => { e.preventDefault(); openSet(); };
  $("openCount").onclick = (e) => {
    e.preventDefault();
    const c = counts();
    $("countBody").innerHTML = geo.sizes.map((s, i) => {
      const ps = geo.pieces[s];
      return `<p style="margin:10px 0 4px"><b style="color:${COLORS[i % COLORS.length]}">${esc(s)}</b> — <b>${fmtK(c[s].kaos)}</b> kaos</p><table><tr><th>Potongan</th><th class="n">Ada</th><th class="n">Butuh/kaos</th></tr>` +
        Object.values(ps).map((g) => `<tr><td>${esc(short(g.name))}</td><td class="n">${c[s].have[g.key]}</td><td class="n">${g.need}</td></tr>`).join("") + `</table>`;
    }).join("");
    $("dCount").showModal();
  };

  // ---------------- export ----------------
  $("tPng").onclick = () => {
    const keepSel = sel; sel = null; render();
    const clone = svg.cloneNode(true); clone.setAttribute("width", 1400); clone.setAttribute("height", (1400 / svg.viewBox.baseVal.width) * svg.viewBox.baseVal.height);
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height + 80;
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "#18212b"; g.font = "bold 30px system-ui, sans-serif"; g.fillText($("stats").innerText.replace(/\n/g, "  ·  ").slice(0, 120), 20, 48);
      g.drawImage(img, 0, 80);
      c.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "Marker.png"; a.click(); });
      URL.revokeObjectURL(url); sel = keepSel; render();
    };
    img.src = url;
  };
  $("tPdf").onclick = () => {
    if (!S.items.length) { toast("Belum ada potongan di kain"); return; }
    const { jsPDF } = window.jspdf, Wc = W(), used = Math.min(S.len, Math.ceil(usedLen() + 5)), M = 20, TOP = 18;
    const doc = new jsPDF({ unit: "cm", format: [Wc + 2 * M, used + TOP + 8], compress: true });
    const X = (x) => M + x, Y = (y) => TOP + y, c = counts();
    doc.setFont("helvetica", "bold"); doc.setFontSize(34); doc.text(`MARKER - ${MODELS[S.model].name}`, 3, 4);
    doc.setFont("helvetica", "normal"); doc.setFontSize(20);
    doc.text(`Kain ${S.type === "tubular" ? "tubular 2 lapis" : "terbuka 1 lapis"} lebar ${W().toFixed(1)} cm, terpakai ${usedLen().toFixed(1)} cm. Kampuh ${S.sa} cm, kelim ${S.hem} cm, pola +${S.aim} cm.`, 3, 6.5);
    doc.text("Hasil: " + geo.sizes.filter((s) => c[s].kaos > 0).map((s) => `${s} ${fmtK(c[s].kaos)} kaos`).join(", ") + ". Skala 1:1, cek kotak uji 10 x 10 cm.", 3, 9);
    if (S.type === "tubular") doc.text("ON FOLD = tepi potongan di lipatan, hasil 1 potongan utuh. 2 LAPIS = hasil 2 potongan.", 3, 11.5);
    doc.setDrawColor(120, 110, 90); doc.setLineWidth(0.05); doc.rect(X(0), Y(0), Wc, used);
    if (S.type === "tubular") { doc.setLineWidth(0.25); doc.line(X(0), Y(0), X(0), Y(used)); doc.line(X(Wc), Y(0), X(Wc), Y(used)); }
    doc.setFontSize(16); doc.setTextColor(110);
    for (let y = 0; y <= used; y += 10) { doc.setLineWidth(0.03); doc.line(X(0) - (y % 50 ? 0.6 : 1.2), Y(y), X(0), Y(y)); if (y % 50 === 0) doc.text(String(y), X(0) - 5, Y(y) + 0.4); }
    doc.setDrawColor(0); doc.setLineWidth(0.05); doc.rect(X(Wc) + 4, Y(2), 10, 10); doc.setTextColor(0); doc.text("10 x 10 cm", X(Wc) + 4.5, Y(7.5));
    for (const it of S.items) {
      const sh = shapeOf(it), ci = geo.sizes.indexOf(it.size), col = COLORS[ci % COLORS.length];
      const rgb = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
      doc.setDrawColor(...rgb); doc.setLineWidth(it.mode === "fold" ? 0.12 : 0.07);
      const pts = sh.pts.map((p) => [X(p[0]), Y(p[1])]);
      doc.lines(pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], "S", true);
      const ct = centroid(sh.pts), g = geo.pieces[it.size][it.key];
      doc.setTextColor(...rgb); doc.setFont("helvetica", "bold"); doc.setFontSize(Math.max(14, Math.min(36, sh.w)));
      doc.text(`${it.size} ${short(g.name)}`, X(ct[0]), Y(ct[1]), { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(14);
      if (S.type === "tubular") doc.text(it.mode === "fold" ? "ON FOLD (1)" : "2 LAPIS (2)", X(ct[0]), Y(ct[1]) + 1.2, { align: "center" });
      // grain line
      doc.setLineWidth(0.04); const gl = Math.min(25, sh.h * 0.5); doc.line(X(ct[0]), Y(ct[1]) + 2, X(ct[0]), Y(ct[1]) + 2 + gl);
    }
    doc.save(`Marker_${MODELS[S.model].name.replace(/[^\w]+/g, "_")}_${Math.round(W())}cm.pdf`);
  };

  // ---------------- start ----------------
  try { buildGeo(); } catch (e) { S.model = "kaos_os"; S.items = []; buildGeo(); }
  renderPalette(); render();
  window.addEventListener("resize", render);
  if (!ls.get("marker:seen", false)) { ls.set("marker:seen", true); setTimeout(() => toast("Pilih size di bawah, ketuk potongan untuk menaruh di kain, lalu geser-geser. ⚙ Kain untuk atur lebar.", 4500), 400); }
})();
