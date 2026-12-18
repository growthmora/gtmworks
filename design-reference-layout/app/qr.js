/* gtmworks · a small QR encoder (byte mode, error correction M, versions 1–10) so the card and the board
   share real, scannable codes. Checked module for module against the segno library (see NOTES.md, Round 3). */
(function () {
  const GW = (window.GW = window.GW || {});
  /* [ec codewords per block, blocks in group 1, data per block g1, blocks in group 2, data per block g2] */
  const EC_M = [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0], [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const EXP = new Array(512), LOG = new Array(256);
  (function () { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  function rsGen(n) { let g = [1]; for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); g.forEach((c, j) => { ng[j] ^= c; ng[j + 1] ^= mul(c, EXP[i]); }); g = ng; } return g; }
  function rsRem(data, n) { const g = rsGen(n), r = data.concat(new Array(n).fill(0)); for (let i = 0; i < data.length; i++) { const f = r[i]; if (f) for (let j = 0; j < g.length; j++) r[i + j] ^= mul(g[j], f); } return r.slice(data.length); }
  const cap = v => { const e = EC_M[v]; return e[1] * e[2] + e[3] * e[4]; };

  function encode(text, forceVersion, forceMask) {
    const bytes = Array.from(new TextEncoder().encode(text));
    let v = forceVersion || 1;
    while (!forceVersion && v <= 10 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > cap(v) * 8) v++;
    if (v > 10) throw new Error('Text too long for this QR encoder');
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    const total = cap(v) * 8;
    put(0, Math.min(4, total - bits.length)); while (bits.length % 8) bits.push(0);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let p = 0; data.length < cap(v); p++) data.push(p % 2 ? 0x11 : 0xec);
    const [ec, b1, d1, b2, d2] = EC_M[v], blocks = [], ecs = [];
    let k = 0; for (let i = 0; i < b1 + b2; i++) { const n = i < b1 ? d1 : d2; const blk = data.slice(k, k + n); k += n; blocks.push(blk); ecs.push(rsRem(blk, ec)); }
    const seq = []; const maxD = Math.max(d1, d2 || 0);
    for (let i = 0; i < maxD; i++) blocks.forEach(b => { if (i < b.length) seq.push(b[i]); });
    for (let i = 0; i < ec; i++) ecs.forEach(e => seq.push(e[i]));
    const stream = []; seq.forEach(c => { for (let i = 7; i >= 0; i--) stream.push((c >> i) & 1); });
    const rem = v >= 2 && v <= 6 ? 7 : 0; for (let i = 0; i < rem; i++) stream.push(0);

    const N = v * 4 + 17, M = [], F = [];
    for (let i = 0; i < N; i++) { M.push(new Array(N).fill(0)); F.push(new Array(N).fill(false)); }
    const set = (r, c, val) => { M[r][c] = val ? 1 : 0; F[r][c] = true; };
    const finder = (r, c) => { for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) { const rr = r + i, cc = c + j; if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue; const on = i >= 0 && i <= 6 && j >= 0 && j <= 6 && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4)); set(rr, cc, on); } };
    finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
    for (let i = 8; i < N - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const al = ALIGN[v];
    const L2 = al.length - 1;
    al.forEach((r, ri) => al.forEach((c, ci) => { if ((ri === 0 && ci === 0) || (ri === 0 && ci === L2) || (ri === L2 && ci === 0)) return; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1); }));
    for (let i = 0; i < 9; i++) { if (!F[8][i]) set(8, i, 0); if (!F[i][8]) set(i, 8, 0); }
    for (let i = 0; i < 8; i++) { set(8, N - 1 - i, 0); set(N - 1 - i, 8, 0); }
    set(N - 8, 8, 1);
    if (v >= 7) { let rem2 = v; for (let i = 0; i < 12; i++) rem2 = (rem2 << 1) ^ ((rem2 >> 11) * 0x1f25); const vb = (v << 12) | rem2; for (let i = 0; i < 18; i++) { const bit = (vb >> i) & 1, a = Math.floor(i / 3), b = N - 11 + (i % 3); set(a, b, bit); set(b, a, bit); } }

    /* data placement, right to left in column pairs, zigzag */
    const order = [];
    for (let right = N - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < N; vert++) for (let j = 0; j < 2; j++) { const c = right - j, up = ((right + 1) & 2) === 0, r = up ? N - 1 - vert : vert; if (!F[r][c]) order.push([r, c]); } }
    const MASKS = [(r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
    const build = mask => {
      const G = M.map(row => row.slice());
      order.forEach(([r, c], i) => { let bit = i < stream.length ? stream[i] : 0; if (MASKS[mask](r, c)) bit ^= 1; G[r][c] = bit; });
      let f = (0 << 3) | mask, rem3 = f; for (let i = 0; i < 10; i++) rem3 = (rem3 << 1) ^ ((rem3 >> 9) * 0x537); const fb = ((f << 10) | rem3) ^ 0x5412;
      for (let i = 0; i <= 5; i++) G[i][8] = (fb >> i) & 1; G[7][8] = (fb >> 6) & 1; G[8][8] = (fb >> 7) & 1; G[8][7] = (fb >> 8) & 1;
      for (let i = 9; i < 15; i++) G[8][14 - i] = (fb >> i) & 1;
      for (let i = 0; i < 8; i++) G[8][N - 1 - i] = (fb >> i) & 1;
      for (let i = 8; i < 15; i++) G[N - 15 + i][8] = (fb >> i) & 1;
      G[N - 8][8] = 1;
      return G;
    };
    const penalty = G => {
      let p = 0;
      for (let t = 0; t < 2; t++) for (let i = 0; i < N; i++) { let run = 1; for (let j = 1; j < N; j++) { const a = t ? G[j][i] : G[i][j], b2 = t ? G[j - 1][i] : G[i][j - 1]; if (a === b2) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
      for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) { const c = G[i][j]; if (c === G[i + 1][j] && c === G[i][j + 1] && c === G[i + 1][j + 1]) p += 3; }
      const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      for (let i = 0; i < N; i++) for (let j = 0; j <= N - 11; j++) for (const pat of [pat1, pat2]) { if (pat.every((x, k2) => G[i][j + k2] === x)) p += 40; if (pat.every((x, k2) => G[j + k2][i] === x)) p += 40; }
      let dark = 0; G.forEach(row => row.forEach(x => { dark += x; })); p += Math.floor(Math.abs(dark * 20 - N * N * 10) / (N * N)) * 10;
      return p;
    };
    let best = null, bestP = Infinity, bestMask = 0;
    (forceMask != null ? [forceMask] : [0, 1, 2, 3, 4, 5, 6, 7]).forEach(m => { const G = build(m), p = penalty(G); if (p < bestP) { bestP = p; best = G; bestMask = m; } });
    return { size: N, version: v, mask: bestMask, modules: best };
  }
  GW.qrMatrix = encode;
  /* an SVG with a 4-module quiet zone, dark modules on white so any phone camera reads it */
  GW.qrSvg = (text, px = 160) => {
    const q = encode(text), n = q.size + 8;
    let d = ''; q.modules.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
    return `<svg class="qr-svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" role="img" aria-label="QR code for ${GW.esc ? GW.esc(text) : text}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
  };
})();
