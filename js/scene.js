/* «Сборка»: здание из знака СтройРесурс. Чистый WebGL, без библиотек.
   SRScene.create(canvas) -> { set(r), resize(), project(p), ... } или null, если WebGL нет.
   r: 0 первый экран, 1 изыскания, 2 проектирование, 3 строительство, 4 благоустройство. */
(function () {
  'use strict';

  /* ---------- математика ---------- */
  const mix = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const lin = (a, b, x) => clamp((x - a) / (b - a));
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const mat4mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };

  /* ---------- группы анимации ---------- */
  const FRAME = 0, SKIN = 1, LAND = 2, CRANE = 3, SURVEY = 4, BP = 5, JIB = 6;

  /* ---------- цвета бренда ---------- */
  const G1 = hex('#5d5d5d'), G2 = hex('#2b2a29'), B1 = hex('#0b52a6'), B2 = hex('#00a0e3');
  const CONC = hex('#c3c8ca'), WHITE = [1, 1, 1];
  const CRANE_POS = [8.4, 0, -4.6];

  /* ---------- накопители геометрии ---------- */
  const S = [], L = [];
  const vert = (p, n, c, piv, off, g, d, spin, mat, lit) =>
    S.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], piv[0], piv[1], piv[2], off[0], off[1], off[2], g, d, spin, mat, lit);
  const ZERO = [0, 0, 0];

  function fan(pts, n, cols, o) {
    for (let i = 1; i < pts.length - 1; i++) for (const k of [0, i, i + 1])
      vert(pts[k], n, Array.isArray(cols[0]) ? cols[k] : cols, o.piv || ZERO, o.off || ZERO, o.g, o.d || 0, o.spin || 0, o.mat || 0, o.lit || 0);
  }
  function box(x0, y0, z0, x1, y1, z1, c, o) {
    const q = Object.assign({ piv: [(x0 + x1) / 2, y0, (z0 + z1) / 2] }, o);
    fan([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, q);
    fan([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], c, q);
    fan([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], c, q);
    fan([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c, q);
    fan([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], c, q);
    fan([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], c, q);
  }
  function cyl(x, z, y0, y1, r0, r1, n, c, o) {
    const q = Object.assign({ piv: [x, y0, z] }, o), top = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, m = (a + b) / 2;
      const P = (t, r, y) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      fan([P(a, r0, y0), P(b, r0, y0), P(b, r1, y1), P(a, r1, y1)], [Math.cos(m), 0, Math.sin(m)], c, q);
      top.push(P(a, r1, y1));
    }
    fan(top, [0, 1, 0], c, q);
  }
  function line(g, a, b, c, w, d, alpha = 1) {
    for (const [t, s] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]])
      L.push(a[0], a[1], a[2], b[0], b[1], b[2], t, s, d, c[0], c[1], c[2], alpha, g, w);
  }
  function poly(g, pts, c, w, d0, d1, alpha, close) {
    const n = close ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) line(g, pts[i], pts[(i + 1) % pts.length], c, w, mix(d0, d1, i / n), alpha);
  }

  /* ---------- здание: координаты сняты со знака ---------- */
  const X0 = -4.5, W1 = 5.41, W2 = 9.01, H = 13.65, HL = 7.8, HR = 10.1, HR2 = 5.95;
  const ZF = 3, ZB = -4, ZF2 = 2.3, ZB2 = -2.5, CELL = 0.902, FLOOR = 0.91;

  function clipHalf(p, ax, v, sign) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], da = (a[ax] - v) * sign, db = (b[ax] - v) * sign;
      if (da >= 0) out.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([mix(a[0], b[0], t), mix(a[1], b[1], t)]); }
    }
    return out;
  }
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s / 2); };

  function surface(p2, map, n, col, o = {}) {
    const cu = o.cu || CELL, cv = o.cv || FLOOR, u0 = o.u0 || 0;
    const us = p2.map(p => p[0]), vs = p2.map(p => p[1]);
    for (let iu = Math.floor((Math.min(...us) - u0) / cu + 1e-4); u0 + iu * cu < Math.max(...us) - 1e-4; iu++)
      for (let iv = Math.floor(Math.min(...vs) / cv + 1e-4); iv * cv < Math.max(...vs) - 1e-4; iv++) {
        const a = u0 + iu * cu, b = a + cu, c = iv * cv, d = c + cv;
        let q = clipHalf(clipHalf(clipHalf(clipHalf(p2, 0, a, 1), 0, b, -1), 1, c, 1), 1, d, -1);
        const ar = q.length > 2 ? area(q) : 0;
        if (ar < 0.004) continue;
        const cx = q.reduce((s, p) => s + p[0], 0) / q.length, cy = q.reduce((s, p) => s + p[1], 0) / q.length;
        const piv = map(cx, cy);
        if (o.skip && o.skip(piv)) continue;
        const back = q, gap = 0.012;
        q = q.map(p => { const dx = p[0] - cx, dy = p[1] - cy, l = Math.hypot(dx, dy) || 1; return [cx + dx * (1 - gap / l * 1.3), cy + dy * (1 - gap / l * 1.3)]; });
        const dist = 4 + rnd() * 6;
        const opt = {
          g: SKIN, piv, spin: (rnd() - 0.5) * 5, mat: o.mat || 0,
          off: add(mul(n, dist), [(rnd() - 0.5) * 5, 1 + rnd() * 4, (rnd() - 0.5) * 3]),
          d: clamp(piv[1] / H * 0.74 + rnd() * 0.24)
        };
        fan(q.map(p => map(p[0], p[1])), n, q.map(p => col(p[0], p[1])), opt);
        fan(back.map(p => add(map(p[0], p[1]), mul(n, -0.03))), n, back.map(p => mul(col(p[0], p[1]), .5)), Object.assign({}, opt, { mat: 0 }));
        if (o.win && ar > cu * cv * 0.985) {
          const w = [[a + cu * .2, c + cv * .2], [b - cu * .2, c + cv * .2], [b - cu * .2, d - cv * .16], [a + cu * .2, d - cv * .16]];
          const lit = rnd();
          fan(w.map(p => add(map(p[0], p[1]), mul(n, 0.02))), n, hex('#33383c'), Object.assign({}, opt, { mat: 1, lit: lit > 0.74 ? lit : 0 }));
        }
      }
  }

  function building() {
    const front = z => (u, v) => [X0 + u, v, z];
    const dark = (u, v) => mix3(G1, G2, ramp(0.18, 0.72, u / W1 * 0.42 + (1 - v / H) * 0.62));
    const flat = c => () => c;
    // левая башня: три грани фасада
    surface([[0, HL], [0, 6.25], [5.35, 0], [W1, 0], [W1, H]], front(ZF), [0, 0, 1], dark, { win: 1 });
    surface([[0, 6.25], [0, 5.55], [4.7, 0], [5.35, 0]], front(ZF), [0, 0, 1],
      (u, v) => mix3(B2, B1, clamp((v - (5.55 - u * 5.55 / 4.7)) / 0.72)), { mat: 1 });
    surface([[0, 5.55], [0, 0], [4.7, 0]], front(ZF), [0, 0, 1],
      (u, v) => mix3(G1, G2, ramp(0.25, 0.8, u / 4.7 * 0.7 + (1 - v / 5.55) * 0.5)), { win: 1 });
    // правый корпус: стекло, вход, тёмный торец
    const br = [W2, HR2 - 0.03], bm = [7.05 - 0.16, 3.55];
    surface([[W1, HR], [W1, 1.95], br], front(ZF2), [0, 0, 1],
      u => mix3(B1, B2, ramp(W1, W1 + 2, u)), { mat: 1, u0: W1 });
    surface([[W1, 1.95], [W1, 0], [bm[0], 0], bm], front(ZF2), [0, 0, 1],
      (u, v) => mix3(B2, B1, ramp(1.2, 3.4, v)), { mat: 1, u0: W1, cu: 0.74 });
    surface([bm, [bm[0], 0], [W2, 0], br], front(ZF2), [0, 0, 1], flat(G2), { win: 1, u0: W1 });
    // боковые, задние стены и кровли
    const side = hex('#3b3b3b');
    surface([[ZB, 0], [ZF, 0], [ZF, HL], [ZB, HL]], (u, v) => [X0, v, u], [-1, 0, 0], (u, v) => mix3(side, G1, v / H * .8), { win: 1, u0: ZB, cu: 0.875 });
    surface([[ZB, 0], [ZF, 0], [ZF, H], [ZB, H]], (u, v) => [X0 + W1, v, u], [1, 0, 0], flat(side),
      { win: 1, u0: ZB, cu: 0.875, skip: p => p[2] < ZF2 && p[2] > ZB2 && p[1] < HR - .3 });
    surface([[ZB2, 0], [ZF2, 0], [ZF2, HR2], [ZB2, HR2]], (u, v) => [X0 + W2, v, u], [1, 0, 0], flat(side), { win: 1, u0: ZB2, cu: 0.96 });
    surface([[0, 0], [W1, 0], [W1, H], [0, HL]], front(ZB), [0, 0, -1], flat(side), { win: 1 });
    surface([[W1, 0], [W2, 0], [W2, HR2], [W1, HR]], front(ZB2), [0, 0, -1], flat(side), { win: 1, u0: W1 });
    const sl = Math.hypot(W1, H - HL), s2 = Math.hypot(W2 - W1, HR - HR2);
    surface([[0, ZB], [sl, ZB], [sl, ZF], [0, ZF]], (u, v) => [X0 + u / sl * W1, HL + u / sl * (H - HL), v], norm([-(H - HL), W1, 0]), flat(hex('#6b6d6e')), { cu: sl / 8, cv: 1 });
    surface([[0, ZB2], [s2, ZB2], [s2, ZF2], [0, ZF2]], (u, v) => [X0 + W1 + u / s2 * (W2 - W1), HR - u / s2 * (HR - HR2), v], norm([HR - HR2, W2 - W1, 0]), flat(hex('#4c5052')), { cu: s2 / 6, cv: .96 });
  }

  const xl = y => y < HL ? 0 : (y - HL) / (H - HL) * W1;
  const xr = y => y < HR2 ? W2 : W1 + (HR - y) / (HR - HR2) * (W2 - W1);
  function frame() {
    box(X0 - 1.1, -0.35, ZB - 1.1, X0 + W2 + 1.1, 0.04, ZF + 1.1, hex('#aeb4b6'), { g: FRAME, d: 0, mat: 2, piv: [0, -0.35, -.5] });
    const drop = k => ({ g: FRAME, d: 0.06 + k / 15 * 0.9, off: [0, 5, 0] });
    for (let k = 0; k <= 14; k++) {
      const y = k * FLOOR, a = xl(y + .1) + .14, inn = .14;
      if (W1 - a > .5) box(X0 + a, y, ZB + inn, X0 + W1 - .12, y + .13, ZF - inn, CONC, drop(k));
      if (y + .1 < HR - .5) box(X0 + W1 - .1, y, ZB2 + inn, X0 + xr(y + .1) - inn, y + .13, ZF2 - inn, CONC, drop(k));
      const top = y + FLOOR, col = (x, z) => box(X0 + x - .09, y + .1, z - .09, X0 + x + .09, top, z + .09, hex('#a7adb0'), { g: FRAME, d: 0.08 + k / 15 * 0.9 });
      for (const z of [ZB + .35, -1.7, .55, ZF - .35]) for (const x of [.35, 1.95, 3.55, 5.1]) if (x > xl(top) + .15 && top < H) col(x, z);
      for (const z of [ZB2 + .35, 0, ZF2 - .35]) for (const x of [7, 8.65]) if (x < xr(top) - .15 && top < HR) col(x, z);
    }
  }

  /* ---------- башенный кран ---------- */
  function crane() {
    const [cx, , cz] = CRANE_POS, h = 16.6, r = .42, c = hex('#0071bc'), w = 1.7;
    const cor = [[-r, -r], [r, -r], [r, r], [-r, r]];
    box(cx - 1.1, -.3, cz - 1.1, cx + 1.1, .25, cz + 1.1, hex('#9aa1a4'), { g: CRANE, d: 0 });
    for (let y = 0, i = 0; y < h - .01; y += h / 18, i++) {
      const d = y / h * .8;
      for (let k = 0; k < 4; k++) {
        const a = cor[k], b = cor[(k + 1) % 4];
        line(CRANE, [cx + a[0], y, cz + a[1]], [cx + a[0], y + h / 18, cz + a[1]], c, w + .5, d);
        line(CRANE, [cx + a[0], y, cz + a[1]], [cx + b[0], y, cz + b[1]], c, w * .7, d);
        const p = i % 2 ? a : b, q = i % 2 ? b : a;
        line(CRANE, [cx + p[0], y, cz + p[1]], [cx + q[0], y + h / 18, cz + q[1]], c, w * .7, d);
      }
    }
    // стрела строится вдоль -X от оси, поворачивается в шейдере
    const jib = (x0, x1, y, wd, d0) => {
      const n = Math.round(Math.abs(x1 - x0) / .9), st = (x1 - x0) / n;
      for (let i = 0; i < n; i++) {
        const a = x0 + st * i, b = a + st, m = (a + b) / 2, d = mix(d0, 1, i / n), t = y + .85;
        for (const s of [-wd, wd]) {
          line(JIB, [cx + a, y, cz + s], [cx + b, y, cz + s], c, w, d);
          line(JIB, [cx + a, y, cz + s], [cx + m, t, cz], c, w * .7, d);
          line(JIB, [cx + m, t, cz], [cx + b, y, cz + s], c, w * .7, d);
        }
        if (i < n - 1) line(JIB, [cx + m, t, cz], [cx + m + st, t, cz], c, w, d);
        line(JIB, [cx + a, y, cz - wd], [cx + a, y, cz + wd], c, w * .7, d);
      }
    };
    jib(0, -13.5, h, .36, .6); jib(0, 4.5, h, .36, .6);
    const top = [cx, h + 3, cz];
    for (const s of cor) line(JIB, [cx + s[0], h, cz + s[1]], top, c, w, .7);
    line(JIB, top, [cx - 9, h + .85, cz], c, 1.2, .85); line(JIB, top, [cx + 4.2, h + .5, cz], c, 1.2, .85);
    box(cx + 2.9, h - 1.1, cz - .45, cx + 4.3, h + .2, cz + .45, hex('#8d9497'), { g: JIB, d: .8 });
    box(cx - 1.15, h - 1.15, cz + .1, cx - .3, h - .1, cz + 1, hex('#0071bc'), { g: JIB, d: .7 });
    line(JIB, [cx - 9.6, h, cz], [cx - 9.6, h - 3.4, cz], hex('#4c5154'), 1.3, 1);
    box(cx - 10.5, h - 3.75, cz - .5, cx - 8.7, h - 3.45, cz + .5, hex('#00a0e3'), { g: JIB, d: 1 });
  }

  /* ---------- деревья: крона из сотен листовых спрайтов ---------- */
  const T = [];
  const leaf = (p, n, c, piv, g, d, size, ao) => T.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], piv[0], piv[1], piv[2], g, d, size, rnd(), ao);
  const ball = () => { const z = rnd() * 2 - 1, a = rnd() * 6.2832, r = Math.sqrt(1 - z * z); return [Math.cos(a) * r, z, Math.sin(a) * r]; };
  function limb(a, b, r0, r1, c, o) {
    const ax = norm(sub(b, a)), u = norm(cross(ax, Math.abs(ax[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(ax, u), n = 5;
    const R = t => add(mul(u, Math.cos(t)), mul(v, Math.sin(t)));
    for (let i = 0; i < n; i++) { const p = R(i / n * 6.2832), q = R((i + 1) / n * 6.2832); fan([add(a, mul(p, r0)), add(a, mul(q, r0)), add(b, mul(q, r1)), add(b, mul(p, r1))], norm(add(p, q)), c, o); }
  }
  const LEAF = ['#4f5f35', '#5b6a3a', '#465831', '#66713f', '#53643c'].map(hex), FIR = ['#33472f', '#3a4c35', '#2e4030'].map(hex), BARK = hex('#574b40'), BIRCH = hex('#c9c7c0');
  // kind: 0 раскидистое, 1 стройное, 2 ель
  function tree(g, x, y, z, h, kind, d, q = 1) {
    const piv = [x, y, z], o = { g, d, piv }, hue = kind === 2 ? FIR[Math.floor(rnd() * 3)] : mix3(LEAF[Math.floor(rnd() * 5)], hex('#7d8148'), rnd() * .3);
    if (kind === 2) {
      limb(piv, [x, y + h * .95, z], .035 * h, .008 * h, BARK, o);
      for (let i = 0, N = Math.round(620 * q); i < N; i++) {
        const t = Math.pow(rnd(), .62), yy = h * (1 - t * .9), tier = .72 + .28 * Math.abs(((t * 9) % 1) * 2 - 1), a = rnd() * 6.2832, k = .45 + .6 * Math.sqrt(rnd()), r = h * .235 * t * tier * k;
        leaf([x + Math.cos(a) * r, y + yy - r * .28, z + Math.sin(a) * r], norm([Math.cos(a), .45, Math.sin(a)]), mul(hue, .85 + rnd() * .3), piv, g, d, h * .1 * (.7 + .5 * rnd()), clamp(k * .9 + .05));
      }
      return;
    }
    const slim = kind === 1, w = h * (slim ? .2 : .33), cy = y + h * (slim ? .62 : .63), ch = h * (slim ? .38 : .36), bark = slim ? BIRCH : BARK;
    limb(piv, [x, y + h * .5, z], .026 * h, .016 * h, bark, o); limb([x, y + h * .5, z], [x + w * .15, y + h * .85, z], .016 * h, .005 * h, bark, o);
    const lobes = Array.from({ length: slim ? 9 : 13 }, (_, i) => {
      const b = ball(), k = i < 3 ? .25 : .68; return { c: [x + b[0] * w * k, cy + b[1] * ch * k, z + b[2] * w * k], r: w * (slim ? .5 : .42) * (.75 + rnd() * .45) };
    });
    lobes.slice(3, 9).forEach(l => limb([x, y + h * (.32 + rnd() * .15), z], l.c, .011 * h, .004 * h, bark, o));
    const cc = [x, cy, z];
    for (let i = 0, N = Math.round((slim ? 560 : 860) * q); i < N; i++) {
      const l = lobes[i % lobes.length], b = ball(), p = add(l.c, mul(b, l.r * (.7 + .4 * rnd()))), v = sub(p, cc), e = Math.hypot(v[0] / w, v[1] / ch, v[2] / w);
      if (p[1] < y + h * .22) continue;
      leaf(p, norm(add(mul(b, .55), norm(v))), mul(hue, .84 + rnd() * .34), piv, g, d, h * .105 * (.7 + .6 * rnd()), clamp(.3 + .62 * e * (.72 + .28 * (v[1] / ch))));
    }
  }

  /* ---------- изыскания: геологический разрез участка ---------- */
  const BX = 8.6, BZ = 6.6, BASE = -8.2;
  const gy = (x, z) => .42 * Math.sin(x * .3 + 1.1) * Math.cos(z * .28 - .4) + .24 * Math.sin(x * .5 - z * .4 + 2) - .03 * z;
  const wave = (x, z, k) => .3 * Math.sin(x * .34 + k * 1.9) + .16 * Math.cos(z * .5 + k * 2.3 + x * .2) + .05 * Math.sin(x * 2.3 + z * 1.7 + k) + .03 * Math.sin(x * 5.1 - z * 4.3 + k * 3);
  const STRATA = [
    { c: '#3f352c', y: (x, z) => gy(x, z) },
    { c: '#86725c', y: (x, z) => gy(x, z) - .34 - .05 * Math.sin(x * 3.1 + z * 2), name: 'Суглинок' },
    { c: '#b7a583', y: (x, z) => -1.95 + wave(x, z, 1), name: 'Песок' },
    { c: '#75868a', y: (x, z) => -3.5 + wave(x, z, 2) * .12, name: 'Грунтовые воды' },
    { c: '#776860', y: (x, z) => -4.7 + wave(x, z, 3), name: 'Глина' },
    { c: '#c2bfb4', y: (x, z) => -6.45 + wave(x, z, 4) * .8, name: 'Известняк' }
  ];
  const CORES = [-2.7, 1.6, 5.9];
  function survey() {
    const NX = 64, NZ = 48, xs = i => mix(-BX, BX, i / NX), zs = j => mix(-BZ, BZ, j / NZ), n = STRATA.length;
    const bot = k => k + 1 < n ? STRATA[k + 1].y : () => BASE;
    STRATA.forEach((s, k) => {
      const c = hex(s.c), top = s.y, low = bot(k);
      const o = { g: SURVEY, mat: 3, lit: k, piv: [0, (top(0, 0) + low(0, 0)) / 2, 0], off: [0, (2.2 - k) * 1.5, 0], d: (n - 1 - k) * .07 };
      for (let i = 0; i < NX; i++) for (const [z, nz] of [[BZ, 1], [-BZ, -1]]) {
        const a = xs(i), b = xs(i + 1); fan([[a, low(a, z), z], [b, low(b, z), z], [b, top(b, z), z], [a, top(a, z), z]], [0, 0, nz], c, o);
      }
      for (let j = 0; j < NZ; j++) for (const [x, nx] of [[BX, 1], [-BX, -1]]) {
        const a = zs(j), b = zs(j + 1); fan([[x, low(x, a), a], [x, low(x, b), b], [x, top(x, b), b], [x, top(x, a), a]], [nx, 0, 0], c, o);
      }
      // верх слоя; у первого это луг
      const q = k ? 4 : 2, m = k ? o : Object.assign({}, o, { mat: 4 }), P = (a, b) => [xs(a), top(xs(a), zs(b)), zs(b)];
      for (let i = 0; i < NX; i += q) for (let j = 0; j < NZ; j += q) {
        const v = [P(i, j + q), P(i + q, j + q), P(i + q, j), P(i, j)];
        fan(v, norm(cross(sub(v[1], v[0]), sub(v[3], v[0]))), k ? c : hex('#737550'), m);
      }
    });
    // трава
    const gr = ['#6a7044', '#7d7b50', '#8b8259', '#5c663c'].map(hex);
    for (let i = 0; i < 7000; i++) {
      const x = (rnd() * 2 - 1) * BX, z = (rnd() * 2 - 1) * BZ, y = gy(x, z), w = Math.sin(x * .9 + 2) * Math.cos(z * 1.1) + rnd() * .8;
      leaf([x, y + .03, z], [0, 1, 0], mul(gr[Math.floor(clamp(w * .5 + .5, 0, .99) * 4)], .8 + rnd() * .35), [x, y, z], SURVEY, .45 + rnd() * .2, .1 + rnd() * rnd() * .16, .8);
    }
    [[-7.3, -5.2, 3.5, 0], [-5.4, -5.7, 2.9, 1], [-7.6, -2.9, 2.7, 0], [7.4, -5.6, 3.6, 0], [5.6, -5.9, 2.7, 2], [2.4, -5.7, 2.2, 1], [-7.7, .4, 1.5, 0], [7.8, .4, 1.3, 0]]
      .forEach(([x, z, h, k], i) => tree(SURVEY, x, gy(x, z) - .03, z, h, k, .5 + i * .02));
    // керны на срезе: тонкая колонка в стальной обсадке
    CORES.forEach((x, ci) => {
      for (let k = 0; k < n; k++) {
        const y1 = STRATA[k].y(x, BZ), y0 = k + 1 < n ? STRATA[k + 1].y(x, BZ) : BASE + .9;
        cyl(x, BZ, y0 + .02, y1 - .02, .17, .17, 16, mix3(hex(STRATA[k].c), WHITE, .3), { g: SURVEY, d: .5 + ci * .05 + k * .025, piv: [x, y1, BZ], mat: 3, lit: k });
      }
      for (const s of [-.19, .19]) line(SURVEY, [x + s, gy(x, BZ), BZ + .17], [x + s, BASE + .9, BZ + .17], WHITE, 1.3, .55 + ci * .05, .75);
      cyl(x, BZ, gy(x, BZ) - .1, gy(x, BZ) + .42, .11, .11, 14, hex('#d9dee0'), { g: SURVEY, d: .7 });
    });
    // уровень грунтовых вод
    for (let i = 0; i < 40; i++) { const a = mix(-BX, BX, i / 40), b = mix(-BX, BX, (i + 1) / 40), f = STRATA[3].y; line(SURVEY, [a, f(a, BZ), BZ + .02], [b, f(b, BZ), BZ + .02], hex('#cfe6ee'), 1.5, .7 + i / 400, .8); }
    // горизонтали рельефа
    const st = .43, step = .14;
    for (let x = -BX; x < BX - .01; x += st) for (let z = -BZ; z < BZ - .01; z += st) {
      const x1 = Math.min(BX, x + st), z1 = Math.min(BZ, z + st), P = [[x, z], [x1, z], [x1, z1], [x, z1]], V = P.map(p => gy(p[0], p[1]));
      for (let k = Math.ceil(Math.min(...V) / step); k * step <= Math.max(...V); k++) {
        const lv = k * step, pt = [];
        for (let e = 0; e < 4; e++) { const a = V[e], b = V[(e + 1) % 4]; if ((a < lv) !== (b < lv)) { const t = (lv - a) / (b - a), p = P[e], q = P[(e + 1) % 4]; pt.push([mix(p[0], q[0], t), lv + .1, mix(p[1], q[1], t)]); } }
        for (let m = 0; m + 1 < pt.length; m += 2) line(SURVEY, pt[m], pt[m + 1], WHITE, 1, .76 + rnd() * .1, k % 4 ? .3 : .62);
      }
    }
    // контур будущего здания
    const foot = [[X0, ZF - .6], [X0, ZB], [X0 + W1, ZB], [X0 + W1, ZB2], [X0 + W2, ZB2], [X0 + W2, ZF2 - .6], [X0 + W1, ZF2 - .6], [X0 + W1, ZF - .6]], h = (x, z) => gy(x, z) + .16;
    foot.forEach((a, i) => {
      const b = foot[(i + 1) % foot.length];
      for (let k = 0; k < 8; k++) { const p = [mix(a[0], b[0], k / 8), mix(a[1], b[1], k / 8)], q = [mix(a[0], b[0], (k + 1) / 8), mix(a[1], b[1], (k + 1) / 8)]; line(SURVEY, [p[0], h(p[0], p[1]), p[1]], [q[0], h(q[0], q[1]), q[1]], WHITE, 2.6, .78 + i * .012); }
      line(SURVEY, [a[0], h(a[0], a[1]) - .2, a[1]], [a[0], h(a[0], a[1]) + .5, a[1]], WHITE, 1.6, .85);
    });
    derrick(CORES[1], BZ - .02, hex('#23282b'));
  }
  // буровая вышка: решётчатая мачта в том же языке, что и башенный кран
  function derrick(x, z, c) {
    const y = gy(x, z) + .05, H0 = 5.6, r = t => mix(.62, .16, t), N = 9, cor = [[-1, -1], [1, -1], [1, 1], [-1, 1]], z0 = z - .62;
    const P = (k, t) => [x + cor[k][0] * r(t), y + H0 * t, z0 + cor[k][1] * r(t)];
    box(x - .85, y - .12, z0 - .8, x + .85, y + .06, z0 + .55, hex('#4a5054'), { g: SURVEY, d: .6 });
    box(x - 1.9, y - .1, z0 - .55, x - .95, y + .5, z0 + .25, hex('#3a4044'), { g: SURVEY, d: .62 });
    for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) {
      const a = i / N, b = (i + 1) / N, m = (k + 1) % 4, d = .64 + a * .2;
      line(SURVEY, P(k, a), P(k, b), c, 2.1, d); line(SURVEY, P(k, b), P(m, b), c, 1.1, d); line(SURVEY, P(i % 2 ? k : m, a), P(i % 2 ? m : k, b), c, 1.1, d);
    }
    box(x - .2, y + H0, z0 - .2, x + .2, y + H0 + .14, z0 + .2, hex('#3a4044'), { g: SURVEY, d: .8 });
    limb([x, y - .1, z0], [x, y + H0, z0], .05, .05, hex('#aab1b4'), { g: SURVEY, d: .7, piv: [x, y, z0] });
    box(x - .2, y + 2.9, z0 - .16, x + .2, y + 3.5, z0 + .16, hex('#0071bc'), { g: SURVEY, d: .75 });
  }

  /* ---------- чертёж ---------- */
  const AXX = [X0, X0 + W1, X0 + W2], AXZ = [ZF, ZF2 - 2.4, ZB];
  function blueprint() {
    const w = WHITE, f1 = [[0, 0], [0, HL], [W1, H], [W1, 0]], f2 = [[W1, HR], [W2, HR2], [W2, 0], [W1, 0]];
    const at = (p, z) => [X0 + p[0], p[1], z];
    for (const z of [ZF, ZB]) poly(BP, f1.map(p => at(p, z)), w, 2.6, .3, .8, z === ZF ? 1 : .6, true);
    for (const z of [ZF2, ZB2]) poly(BP, f2.map(p => at(p, z)), w, 2.6, .4, .9, z === ZF2 ? 1 : .6, true);
    f1.forEach(p => line(BP, at(p, ZF), at(p, ZB), w, 2, .6, .8));
    f2.slice(0, 3).forEach(p => line(BP, at(p, ZF2), at(p, ZB2), w, 2, .65, .8));
    // грани знака
    const c = hex('#7fd6ff');
    line(BP, at([0, 6.25], ZF), at([5.35, 0], ZF), c, 2.4, .7); line(BP, at([0, 5.55], ZF), at([4.7, 0], ZF), c, 2.4, .72);
    line(BP, at([W1, 1.95], ZF2), at([W2, HR2], ZF2), c, 2.4, .74); line(BP, at([6.89, 0], ZF2), at([6.89, 3.55], ZF2), c, 2.4, .76);
    // перекрытия
    for (let k = 1; k < 15; k++) {
      const y = k * FLOOR, d = .45 + k * .035;
      line(BP, at([xl(y), y], ZF), at([W1, y], ZF), w, 1, d, .5);
      line(BP, at([xl(y), y], ZF), at([xl(y), y], ZB), w, 1, d, .35);
      line(BP, at([xl(y), y], ZB), at([W1, y], ZB), w, 1, d, .22);
      if (y < HR) {
        line(BP, at([W1, y], ZF2), at([xr(y), y], ZF2), w, 1, d, .5);
        line(BP, at([xr(y), y], ZF2), at([xr(y), y], ZB2), w, 1, d, .35);
      }
    }
    // сетка участка и оси
    for (let i = -14; i <= 14; i++) {
      const a = i % 7 === 0 ? .3 : .13, d = Math.abs(i) / 14 * .4;
      line(BP, [i, 0, -14], [i, 0, 14], w, 1, d, a); line(BP, [-14, 0, i], [14, 0, i], w, 1, d, a);
    }
    AXX.forEach(x => line(BP, [x, .02, ZB - 2], [x, .02, 8], c, 1.6, .15));
    AXZ.forEach(z => line(BP, [X0 - 4.6, .02, z], [X0 + W2 + 2, .02, z], c, 1.6, .15));
    // отметка высоты
    line(BP, [X0 - 1.6, 0, ZF], [X0 - 1.6, HL, ZF], w, 1.6, .5); line(BP, [X0 - 2, HL, ZF], [X0, HL, ZF], w, 1.2, .8, .8); line(BP, [X0 - 2, 0, ZF], [X0, 0, ZF], w, 1.2, .5, .8);
  }

  /* ---------- благоустройство: участок в городской застройке ---------- */
  function land() {
    const M = { g: LAND }, plate = (pts, y, c, d, mat, piv) => fan(pts.map(p => [p[0], y, p[1]]), [0, 1, 0], c, { g: LAND, mat, d, piv: piv || [0, y, 0] });
    const rect = (x0, z0, x1, z1, y, c, d, mat) => plate([[x0, z1], [x1, z1], [x1, z0], [x0, z0]], y, c, d, mat, [(x0 + x1) / 2, y, (z0 + z1) / 2]);
    const base = hex('#cfd4d6'), road = hex('#aab0b3'), pave = hex('#c9c8c2'), pave2 = hex('#b4b4af'), lawn = hex('#6d7a48'), stone = hex('#b9bab5'), wood = hex('#a07c56');
    const Q = 12; // кромка набережной
    rect(-60, -60, 60, Q, .02, base, 0, 9);
    rect(-60, Q, 60, 60, -1.1, hex('#3c5866'), 0, 8);
    fan([[-60, -1.1, Q], [60, -1.1, Q], [60, .02, Q], [-60, .02, Q]], [0, 0, 1], stone, { g: LAND, mat: 7, d: 0, piv: [0, 0, Q] });
    // улицы
    rect(-60, -14.4, 60, -10.9, .03, road, .02, 9); rect(-18, -60, -14.6, 9.4, .032, road, .02, 9); rect(14.6, -60, 18, 9.4, .032, road, .02, 9);
    for (let x = -34; x < 34; x += 1.6) if (Math.abs(Math.abs(x) - 16) > 2.6) rect(x, -12.69, x + .8, -12.61, .04, WHITE, .1, 9);
    for (const s of [-16.3, 16.3]) for (let z = -34; z < 8; z += 1.6) if (Math.abs(z + 12.4) > 2.6) rect(s - .04, z, s + .04, z + .8, .04, WHITE, .1, 9);
    // участок
    rect(-14, -10.4, 14, 9.4, .05, pave2, .04, 7);
    rect(-13.4, -9.8, 13.4, 9.2, .06, lawn, .06, 6);
    rect(-6.9, -6, 6.9, 5.4, .075, pave, .1, 7);
    rect(.3, 5.4, 2.7, 9.4, .076, pave, .12, 7); rect(-13.4, .2, -6.9, 1.7, .076, pave, .12, 7); rect(6.9, -5.2, 13.4, -3.8, .076, pave, .12, 7); rect(-4.4, -9.8, -3, -6, .076, pave, .12, 7);
    const ribbon = (pts, wd, y, c, d) => {
      const t = k => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l * wd / 2, (b[0] - a[0]) / l * wd / 2]; };
      for (let i = 0; i < pts.length - 1; i++) { const m = t(i), n = t(i + 1), a = pts[i], b = pts[i + 1]; plate([[a[0] - m[0], a[1] - m[1]], [a[0] + m[0], a[1] + m[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]]], y, c, d + i / pts.length * .2, 7, [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2]); }
    };
    const curve = (f, n) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
    const walk = curve(t => [mix(-13.4, .4, t), 7.6 - 3.4 * Math.pow(Math.sin(t * 3.1416), 1.4) + (1 - t) * .6], 40); ribbon(walk, 1, .073, pave, .12);
    // круглая площадка со скамьёй, как на объекте в Москворечье-Сабурово
    const PX = 10, PZ = 4.6, circ = (r, n = 56) => Array.from({ length: n }, (_, i) => { const a = -i / n * 6.2832; return [PX + Math.cos(a) * r, PZ + Math.sin(a) * r]; });
    plate(circ(3), .078, pave, .14, 7, [PX, .07, PZ]); plate(circ(1.15), .09, lawn, .16, 6, [PX, .08, PZ]); rect(6.9, 3.9, 7.6, 5.2, .077, pave, .14, 7);
    const ring = (r0, r1, y1, a0, a1, n) => {
      for (let i = 0; i < n; i++) {
        const a = mix(a0, a1, i / n), b = mix(a0, a1, (i + .86) / n), m = (a + b) / 2, P = (t, r, y) => [PX + Math.cos(t) * r, y, PZ + Math.sin(t) * r], o = { g: LAND, d: .5 + i / n * .2, piv: P(m, r0, .08), mat: 10 };
        fan([P(a, r0, y1), P(a, r1, y1), P(b, r1, y1), P(b, r0, y1)], [0, 1, 0], wood, o);
        fan([P(a, r1, .08), P(b, r1, .08), P(b, r1, y1), P(a, r1, y1)], [Math.cos(m), 0, Math.sin(m)], wood, o);
        fan([P(b, r0, .08), P(a, r0, .08), P(a, r0, y1), P(b, r0, y1)], [-Math.cos(m), 0, -Math.sin(m)], wood, o);
      }
    };
    ring(1.75, 2.2, .3, -.5, 4.1, 60);
    // набережная: мощение, настил, парапет
    rect(-60, 9.4, 60, Q, .055, pave, .08, 7); rect(-26, 10.5, 26, 11.6, .08, wood, .14, 10);
    box(-60, .05, Q - .22, 60, .2, Q, stone, { g: LAND, d: .1, mat: 5 });
    for (let x = -26; x < 26; x += .65) { line(LAND, [x, .2, Q - .1], [x, .62, Q - .1], G2, 1.1, .4 + Math.abs(x) / 90, .8); line(LAND, [x, .62, Q - .1], [x + .65, .62, Q - .1], G2, 1.7, .45 + Math.abs(x) / 90, .85); line(LAND, [x, .4, Q - .1], [x + .65, .4, Q - .1], G2, .8, .45 + Math.abs(x) / 90, .6); }
    for (let x = -22; x < 24; x += 3.6) { box(x, .08, 9.95, x + 1.1, .24, 10.2, wood, { g: LAND, d: .5, mat: 10 }); line(LAND, [x + 2.3, .06, 10.1], [x + 2.3, 1.7, 10.1], G2, 1.5, .5); line(LAND, [x + 2.3, 1.7, 10.1], [x + 2.3, 1.7, 10.5], G2, 2, .6); }
    for (const [x, z] of [[-6.2, 5], [-2.6, 5], [6.3, 5], [6.3, -.5], [-6.2, -4.8]]) { line(LAND, [x, .07, z], [x, 1.25, z], G2, 1.5, .5); }
    // окружающая застройка: светлые объёмы, чтобы главным оставалось здание
    const vol = hex('#d3d8da'), mass = (x0, z0, x1, z1, fl, i) => {
      const h = fl * FLOOR, d = .12 + (i % 7) * .03; box(x0, 0, z0, x1, h, z1, vol, { g: LAND, d, mat: 5 });
      box(mix(x0, x1, .3), h, mix(z0, z1, .3), mix(x0, x1, .55), h + .5, mix(z0, z1, .6), vol, { g: LAND, d, mat: 5, piv: [(x0 + x1) / 2, 0, (z0 + z1) / 2] });
    };
    [[-13, -18.6, -3, -16, 5], [-13, -26, -10.4, -18.6, 5], [-5.6, -26, -3, -18.6, 6], [0, -18.6, 8, -16, 7], [0, -25, 2.6, -18.6, 4], [5.4, -25, 8, -18.6, 5], [10.2, -20.6, 13.4, -16, 10],
      [-24, -9, -20, -6.4, 5], [-24, -6.4, -21.4, 2, 5], [-30, -.6, -24, 2, 4], [-29, -18.6, -20, -16, 6], [-29, -27, -26.4, -18.6, 5], [-23, -30, -20, -22, 9], [-24, 4.6, -20, 8, 3],
      [20, -9, 23, 0, 6], [23, -2.6, 31, 0, 5], [26, -9.5, 33, -6.6, 7], [20, 3.2, 28, 6.4, 4], [20, -20, 30, -16.4, 5], [20, -30, 23, -22, 11], [27, -29, 30, -20, 6],
      [-13, -36, -2, -31, 7], [2, -34, 12, -30, 6], [-34, -13, -31, -3, 8], [-10, -45, 6, -40, 9]].forEach((b, i) => mass(...b, i));
    // озеленение
    const add1 = (x, z, h, k, q) => tree(LAND, x, .05, z, h, k, .32 + rnd() * .4, q);
    for (let x = -13; x < 13.5; x += 2.15) if (Math.abs(x + 3.7) > 1) add1(x, -9.2, 2.9 + rnd() * .6, 0, .8);
    for (let z = -7; z < 8; z += 2.3) { if (Math.abs(z - 1) > 1.1) add1(-12.7, z, 2.7 + rnd() * .7, 0, 1); if (Math.abs(z + 4.5) > 1.1) add1(12.8, z, 2.6 + rnd() * .5, 1, 1); }
    [[-10.4, -6.8, 3.4, 0], [-8.6, -7.6, 2.8, 1], [-9.3, -4.4, 3.1, 2], [-10.8, -2.6, 3.3, 0], [-8.4, -1.7, 2.6, 1], [-10.6, 3.4, 3, 0], [-8.7, 3, 2.3, 1], [-11, 6, 2.5, 2], [-8.6, 8.4, 2.2, 0], [-5.2, 8.3, 2, 0],
      [9, -7, 3.2, 0], [10.9, -6.6, 2.7, 1], [8.6, -2, 2.4, 1], [10.8, -.6, 3, 0], [10, 4.6, 2.7, 0], [5.2, 8.3, 2, 0], [8.4, 8.6, 2.1, 1], [12.3, 8.3, 2.5, 0], [-1.6, -7.8, 2.6, 0], [1.4, -7.4, 2.4, 1], [4.6, -7.7, 2.8, 0]]
      .forEach(t => add1(t[0], t[1], t[2], t[3], 1.1));
    // уличные ряды: дальше от камеры, поэтому легче
    for (let x = -31; x < 32; x += 2.7) if (Math.abs(Math.abs(x) - 16) > 2.4) add1(x, -15.2, 2.4 + rnd() * .5, 0, .4);
    for (let z = -8.6; z < 9; z += 2.6) { add1(-18.9, z, 2.3 + rnd() * .5, 0, .5); add1(18.9, z, 2.3 + rnd() * .5, 0, .5); }
    for (let i = 0; i < 16; i++) add1(mix(-9.6, -6.4, rnd()), mix(-29, -20, rnd()), 2 + rnd(), 0, .3);
    // живая изгородь и луговые травы
    const hedge = (x0, z0, x1, z1) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) * 70); for (let i = 0; i < n; i++) { const t = rnd(), a = rnd() - .5, b = rnd(), x = mix(x0, x1, t) + a * .42, z = mix(z0, z1, t) + (rnd() - .5) * .42; leaf([x, .1 + b * .42, z], norm([a, .5 + b, .35]), mul(hex('#4d5e36'), .8 + rnd() * .35), [x, .06, z], LAND, .4 + rnd() * .2, .2, .35 + b * .6); } };
    hedge(-6.9, 5.8, -.1, 5.8); hedge(3.1, 5.8, 6.7, 5.8); hedge(-7.3, -5.8, -7.3, -.2); hedge(7.3, -3.2, 7.3, 3.4);
    for (let i = 0; i < 5200; i++) {
      const x = mix(-13.3, 13.3, rnd()), z = mix(-9.7, 9.1, rnd());
      if ((Math.abs(x) < 7 && z > -6.1 && z < 5.5) || (x > .2 && x < 2.8 && z > 5) || (x < -6.8 && z > .1 && z < 1.8) || (x > 6.8 && z > -5.3 && z < -3.7) || (x > -4.5 && x < -2.9 && z < -5.9) || Math.hypot(x - PX, z - PZ) < 3.1 || walk.some(p => Math.hypot(p[0] - x, p[1] - z) < .62)) continue;
      const w = Math.sin(x * .8) * Math.cos(z * .9 + 1); leaf([x, .08, z], [0, 1, 0], mul(w > .45 ? hex('#8a8a58') : hex('#6c7a47'), .8 + rnd() * .35), [x, .06, z], LAND, .3 + rnd() * .2, w > .45 ? .2 : .11, .85);
    }
  }

  /* ---------- шейдеры ---------- */
  const COMMON = `precision highp float;uniform mat4 u_vp;uniform float u_g[8];uniform float u_jib;uniform vec3 u_cr;
    vec3 jib(vec3 p){float c=cos(u_jib),s=sin(u_jib);vec2 q=p.xz-u_cr.xz;return vec3(u_cr.x+c*q.x-s*q.y,p.y,u_cr.z+s*q.x+c*q.y);}`;
  // карта теней и растворение города в фоне: общие для поверхностей и листвы
  const LIGHT = `precision highp float;uniform sampler2D u_sm;uniform mat4 u_lm;uniform vec3 u_L,u_eye,u_bg;uniform vec4 u_fd;uniform vec2 u_cv;uniform float u_st;
    vec4 pack(float d){vec4 e=fract(d*vec4(1.,255.,65025.,16581375.));return e-e.yzww*vec4(1./255.,1./255.,1./255.,0.);}
    float dep(vec2 p){return dot(texture2D(u_sm,p),vec4(1.,1./255.,1./65025.,1./16581375.));}
    float shade(vec3 w,float b){vec3 c=(u_lm*vec4(w,1.)).xyz*.5+.5;if(c.x<.01||c.x>.99||c.y<.01||c.y>.99||c.z>.99)return 1.;
      float s=0.;for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)s+=step(c.z-b,dep(c.xy+vec2(float(i),float(j))*u_st*1.35));return s/9.;}
    float fade(vec3 w){vec2 q=gl_FragCoord.xy/u_cv*2.-1.;float f=1.-smoothstep(u_fd.z,u_fd.w,length(w.xz));
      return f*(u_fd.x>.5?smoothstep(u_fd.y,u_fd.y+.4,q.y):smoothstep(-.26,.12,q.x)*smoothstep(-.98,-.6,q.y));}`;
  const VS = COMMON + `attribute vec3 a_p,a_n,a_c,a_v,a_o;attribute vec4 a_m;attribute float a_l;
    uniform float u_sh,u_sy;uniform vec3 u_L;varying vec3 v_n,v_c,v_w,v_o;varying float v_m,v_l,v_f;
    void main(){int gi=int(a_m.x+.5);float g=u_g[gi];float k=clamp((g*1.35-a_m.y)/.35,0.,1.);float e=1.-pow(1.-k,3.);
      vec3 q=a_p-a_v;vec3 n=a_n;float s=gi==1?min(1.,k*4.):e;q*=s;
      float r=a_m.z*(1.-e),c=cos(r),d=sin(r);
      q=vec3(c*q.x+d*q.z,q.y,-d*q.x+c*q.z);n=vec3(c*n.x+d*n.z,n.y,-d*n.x+c*n.z);
      q=vec3(q.x,c*q.y-d*q.z,d*q.y+c*q.z);n=vec3(n.x,c*n.y-d*n.z,d*n.y+c*n.z);
      vec3 p=a_v+q+a_o*(1.-e);if(gi==6){p=jib(p);n=jib(n+u_cr)-u_cr;}
      bool flatM=u_sh>.5&&u_sh<1.5;
      if(flatM){float y=max(p.y-u_sy,0.);p.xz-=u_L.xz/u_L.y*y;p.y=u_sy;}
      v_n=n;v_c=a_c;v_w=p;v_o=a_p;v_m=a_m.w;v_l=a_l;v_f=gi==2?1.:0.;gl_Position=u_vp*vec4(p,1.);
      bool ground=a_m.w>1.5&&a_m.w<2.5||a_m.w>3.5&&a_m.w<4.5||a_m.w>5.5&&a_m.w<9.5;
      if(k<=0.||(flatM&&(ground||gi==2||(gi==4)!=(u_sy<-1.)))||(u_sh>1.5&&(ground||a_m.w>2.5&&a_m.w<3.5)))gl_Position=vec4(2.,2.,2.,1.);}`;
  const FS = LIGHT + `uniform float u_sh,u_sha,u_lit;varying vec3 v_n,v_c,v_w,v_o;varying float v_m,v_l,v_f;
    float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
    float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
      return mix(mix(mix(h3(i),h3(i+vec3(1.,0.,0.)),f.x),mix(h3(i+vec3(0.,1.,0.)),h3(i+vec3(1.,1.,0.)),f.x),f.y),mix(mix(h3(i+vec3(0.,0.,1.)),h3(i+vec3(1.,0.,1.)),f.x),mix(h3(i+vec3(0.,1.,1.)),h3(i+vec3(1.,1.,1.)),f.x),f.y),f.z);}
    float fb(vec3 p){return ns(p)*.52+ns(p*2.1+3.)*.27+ns(p*4.3+7.)*.14+ns(p*9.1)*.07;}
    vec3 soil(vec3 c,vec3 p,float t){float a=fb(p*1.3),b=ns(p*24.);c*=.68+.64*a;c*=.93+.14*b;
      if(t<.5)c*=.75+.5*ns(p*11.);
      else if(t<1.5){c*=mix(vec3(1.),vec3(1.16,.98,.82),smoothstep(.35,.75,ns(p*1.7+5.))*.4);c=mix(c,vec3(.6,.56,.5),smoothstep(.76,.82,ns(p*5.5))*.55);}
      else if(t<3.5){float y=p.y+.34*ns(vec3(p.x*.45,p.y*.5,p.z*.45));c*=.9+.18*ns(vec3(1.3,y*9.,2.1))+.05*ns(vec3(p.x*2.,y*30.,p.z*2.));c=mix(c,c*.72,smoothstep(.8,.86,ns(p*7.))*.5);}
      else if(t<4.5){float y=p.y+.5*ns(p*.5);c*=.8+.36*ns(vec3(.7,y*4.,.3))*.9;c*=1.-.22*smoothstep(.03,.0,abs(ns(p*vec3(1.6,3.2,1.6))-.5));}
      else{float y=p.y*1.5+.22*ns(p*.9);float bed=smoothstep(.05,.0,abs(fract(y)-.5));float row=floor(y+.5);float cr=smoothstep(.012,.0,abs(ns(vec3(p.x*1.5+row*7.3,row*3.1,p.z*1.5))-.5));c*=1.-.34*max(bed,cr*.9);c*=.9+.2*ns(p*3.);}
      return c;}
    float box2(vec2 p,vec2 c,vec2 h){vec2 d=abs(p-c)-h;return length(max(d,0.));}
    void main(){
      if(u_sh>1.5){gl_FragColor=pack(gl_FragCoord.z);return;}
      if(u_sh>.5){float f=1.-smoothstep(9.,24.,length(v_w.xz));gl_FragColor=vec4(vec3(.08,.12,.16)*u_sha*f,u_sha*f);return;}
      float fo=1.;if(v_f>.5){fo=fade(v_w);if(fo<.004){gl_FragColor=vec4(u_bg,1.);return;}}
      vec3 N=normalize(v_n),V=normalize(u_eye-v_w);if(dot(N,V)<0.)N=-N;float df=max(dot(N,u_L),0.);
      float sh=df>0.?shade(v_w+N*.07,.0012):0.;df*=sh;
      vec3 c=v_c;
      if(v_m<1.5){c*=.54+.78*df+.1*max(N.y,0.);
        if(v_m>.5){vec3 R=reflect(-V,N);float fr=pow(1.-max(dot(N,V),0.),3.);
          float sky=smoothstep(-.35,.75,R.y);float b=dot(v_w,vec3(.16,.21,-.12));float str=smoothstep(.42,.5,fract(b))*(1.-smoothstep(.74,.82,fract(b)));
          c+=vec3(.74,.88,1.)*(sky*.1+fr*.4+str*.075);
          c=mix(c,vec3(1.,.9,.7),u_lit*step(.01,v_l)*(.35+.6*v_l));}}
      else if(v_m<2.5)c*=.62+.48*df;
      else{
        vec3 p=v_o;float ao=1.;
        if(v_m<3.5)c=soil(c,p,v_l);
        else if(v_m<4.5){float a=fb(p*vec3(.8,0.,.8)+2.),b=ns(p*vec3(13.,0.,13.));c=mix(c,vec3(.50,.45,.33),smoothstep(.46,.68,a));c=mix(c,vec3(.33,.38,.22),smoothstep(.5,.3,a)*.7);c*=.8+.4*b;}
        else if(v_m<5.5){float u=dot(p.xz,vec2(N.z,-N.x));if(N.y<.5&&p.y>.25){vec2 f=abs(fract(vec2(u/.9,p.y/.91))-.5);c*=1.-.13*(1.-smoothstep(.2,.26,f.x))*(1.-smoothstep(.24,.3,f.y));}ao=mix(.72,1.,smoothstep(-.2,3.2,p.y));}
        else if(v_m<6.5){float a=ns(p*vec3(.55,0.,.55)),b=ns(p*vec3(16.,0.,16.));c*=(.82+.3*a)*(.86+.28*b);}
        else if(v_m<7.5){vec2 k=abs(N.y)>.5?p.xz/vec2(.7,.35):vec2(p.x/1.4,p.y/.37);k.x+=.5*mod(floor(k.y),2.);vec2 f=abs(fract(k)-.5);c*=1.-.13*max(smoothstep(.465,.5,f.x),smoothstep(.44,.5,f.y));c*=.94+.1*h3(vec3(floor(k),1.7));}
        else if(v_m<8.5){N=normalize(vec3((ns(vec3(p.x*1.1,p.z*2.6,1.))-.5)*.16+(ns(vec3(p.x*4.,p.z*8.,4.))-.5)*.1,1.,(ns(vec3(p.x*1.1,p.z*2.6,9.))-.5)*.2));
          float fr=.05+.95*pow(1.-max(dot(N,V),0.),4.);vec3 R=reflect(-V,N);c=c*.75+mix(vec3(.6,.7,.77),vec3(.86,.9,.92),R.y)*(fr*.75+.1);c+=vec3(1.,.95,.85)*pow(max(dot(R,u_L),0.),90.)*.5*sh;c*=mix(.8,1.,smoothstep(12.,14.5,p.z));}
        else if(v_m<9.5)c*=.95+.1*ns(p*vec3(3.,0.,3.));
        else{float a=max(abs(N.y),.0)>.5?p.x*6.:p.y*9.;c*=.86+.24*h3(vec3(floor(a),3.,1.));c*=1.-.3*smoothstep(.43,.5,abs(fract(a)-.5));}
        if(v_f>.5&&N.y>.9&&v_m>5.5&&p.y<1.){float d=min(box2(p.xz,vec2(-1.8,-.5),vec2(2.7,3.5)),box2(p.xz,vec2(2.7,-.1),vec2(1.8,2.4)));ao*=mix(.55,1.,smoothstep(-.3,2.4,d));}
        c*=ao*(vec3(.50,.54,.60)*(.82+.18*N.y)+vec3(.70,.66,.58)*df)*(v_f>.5?1.:1.2);}
      gl_FragColor=vec4(mix(u_bg,c,fo),1.);}`;
  const PVS = COMMON + `attribute vec3 a_p,a_n,a_c,a_v;attribute vec4 a_m;attribute float a_l;uniform float u_sh,u_ps;uniform vec3 u_L;varying vec3 v_c,v_w,v_n;varying float v_r,v_a,v_f;
    void main(){int gi=int(a_m.x+.5);float k=clamp((u_g[gi]*1.35-a_m.y)/.35,0.,1.);float e=1.-pow(1.-k,3.);vec3 p=a_v+(a_p-a_v)*e;
      v_c=a_c;v_w=p;v_n=a_n;v_r=a_m.w*6.2832;v_a=a_l;v_f=gi==2?1.:0.;gl_Position=k<=0.?vec4(2.,2.,2.,1.):u_vp*vec4(p,1.);gl_PointSize=max(1.5,a_m.z*e*u_ps/gl_Position.w);}`;
  const PFS = LIGHT + `uniform sampler2D u_lf;uniform float u_sh;varying vec3 v_c,v_w,v_n;varying float v_r,v_a,v_f;
    void main(){float c0=cos(v_r),s0=sin(v_r);vec2 q=gl_PointCoord-.5;q=vec2(c0*q.x-s0*q.y,s0*q.x+c0*q.y)*1.12+.5;
      vec4 t=texture2D(u_lf,q);if(t.a<.35)discard;if(u_sh>1.5){gl_FragColor=pack(gl_FragCoord.z);return;}
      float fo=v_f>.5?fade(v_w):1.;float d=dot(v_n,u_L),sh=shade(v_w+v_n*.12,.004);
      vec3 V=normalize(u_eye-v_w);float back=pow(max(dot(-V,u_L),0.),2.)*.3;
      vec3 c=v_c*(.62+.62*t.r)*(vec3(.52,.58,.62)*v_a+vec3(1.12,1.04,.80)*(max(d*.72+.28,0.)*(.12+.88*sh)*(.35+.65*v_a)+back*sh));
      gl_FragColor=vec4(mix(u_bg,c,fo),smoothstep(.35,.6,t.a));}`;
  const LVS = COMMON + `attribute vec3 a_a,a_b,a_t;attribute vec4 a_c;attribute vec2 a_g;uniform vec2 u_res;uniform vec4 u_fd;uniform float u_px,u_al[8],u_por;varying vec4 v_c;
    void main(){int gi=int(a_g.x+.5);float k=clamp((u_g[gi]*1.25-a_t.z)/.25,0.,1.);k=k*k*(3.-2.*k);
      vec3 A=a_a,B=mix(a_a,a_b,k);if(gi==6){A=jib(A);B=jib(B);}
      vec4 ca=u_vp*vec4(A,1.),cb=u_vp*vec4(B,1.);vec2 sa=ca.xy/ca.w*u_res,sb=cb.xy/cb.w*u_res,d=sb-sa;float l=length(d);d=l>1e-4?d/l:vec2(1.,0.);
      vec4 c=a_t.x<.5?ca:cb;vec2 w=vec2(-d.y,d.x)*a_t.y*a_g.y*u_px;c.xy+=w/u_res*c.w;c.z-=.0006*c.w;
      float al=a_c.a*u_al[gi];vec2 q=c.xy/c.w;float R=length((a_t.x<.5?A:B).xz);
      if(gi==5){al*=1.-smoothstep(10.,19.,R);al*=u_por>.5?mix(.12,1.,smoothstep(-.35,.1,q.y)):mix(.1,1.,smoothstep(-.6,-.1,q.x));}
      if(gi==2)al*=(1.-smoothstep(u_fd.z*.8,u_fd.w*.8,R))*(u_por>.5?smoothstep(u_fd.y,u_fd.y+.4,q.y):smoothstep(-.22,.14,q.x)*smoothstep(-.95,-.55,q.y));
      v_c=vec4(a_c.rgb,al);gl_Position=k<=0.?vec4(2.,2.,2.,1.):c;}`;
  const LFS = `precision highp float;varying vec4 v_c;void main(){gl_FragColor=vec4(v_c.rgb*v_c.a,v_c.a);}`;

  // спрайт с горстью листьев
  function leafSprite() {
    const c = document.createElement('canvas'), n = c.width = c.height = 128, x = c.getContext('2d');
    for (let i = 0; i < 30; i++) {
      const a = rnd() * 6.2832, r = Math.sqrt(rnd()) * n * .36, v = Math.round(110 + i / 30 * 110 + rnd() * 30);
      x.save(); x.translate(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r); x.rotate(rnd() * 6.2832); x.fillStyle = `rgb(${v},${v},${v})`;
      x.beginPath(); x.moveTo(-13, 0); x.quadraticCurveTo(0, -9, 14, 0); x.quadraticCurveTo(0, 9, -13, 0); x.fill(); x.restore();
    }
    return c;
  }

  /* ---------- ключи камеры ---------- */
  // азимут, подъём, дистанция, цель, сдвиг кадра (ПК), fit: ширина и высота, которые должны влезть над текстом (моб.)
  const CAM = [
    { az: -.40, el: .09, d: 32.5, t: [0, 6.9, 0], s: [.42, -.07], fit: [17, 17.5] },
    { az: .46, el: .34, d: 48.5, t: [0, -1.3, 0], s: [.45, .07], fit: [21.5, 19] },
    { az: .62, el: .30, d: 41, t: [0, 5.4, 0], s: [.42, .02], fit: [17.8, 18] },
    { az: -.46, el: .16, d: 46, t: [1.5, 8.6, 0], s: [.40, -.02], fit: [18.8, 22] },
    { az: -.52, el: .40, d: 56, t: [0, 4.4, 1], s: [.42, .02], fit: [23, 19] }
  ];
  const BG = ['#eef0f0', '#dfe4e6', '#0064b3', '#dfe4e6', '#eef0f0'].map(hex);

  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    // каждая часть лежит в буфере подряд: рисуем только то, что сейчас видно
    const parts = [[building, [SKIN]], [frame, [FRAME]], [crane, [CRANE, JIB]], [survey, [SURVEY]], [blueprint, [BP]], [land, [LAND]]].map(([fn, groups]) => {
      const s0 = S.length / 20, l0 = L.length / 15, t0 = T.length / 17; fn();
      return { groups, s0, sn: S.length / 20 - s0, l0, ln: L.length / 15 - l0, t0, tn: T.length / 17 - t0 };
    });

    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, cache = n => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)));
      return { p, u: cache };
    };
    const P1 = prog(VS, FS), P2 = prog(LVS, LFS), P3 = prog(PVS, PFS);
    const buf = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return b; };
    const bS = buf(S), bL = buf(L), bT = buf(T);
    S.length = 0; L.length = 0; T.length = 0;
    // листовой спрайт и карта теней
    const tex = (min, wrap) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, min === gl.NEAREST ? min : gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    const tLeaf = tex(gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, leafSprite()); gl.generateMipmap(gl.TEXTURE_2D);
    const SM = Math.min(2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)), tShadow = tex(gl.NEAREST, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SM, SM, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer(), rbo = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.bindRenderbuffer(gl.RENDERBUFFER, rbo); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SM, SM);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tShadow, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const layout = (P, b, stride, list) => {
      for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER, b); let o = 0;
      for (const [n, s] of list) { const a = gl.getAttribLocation(P.p, n); if (a >= 0) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, s, gl.FLOAT, false, stride * 4, o * 4); } o += s; }
    };
    let vp = null, css = [1, 1], dpr = 1, portrait = false;

    let free = [400, 400, 400, 400, 400]; // нижняя граница свободной зоны над текстом каждого шага, px
    function resize(f) {
      if (f) free = f;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      css = [canvas.clientWidth || 1, canvas.clientHeight || 1];
      const w = Math.round(css[0] * dpr), h = Math.round(css[1] * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      portrait = css[0] < 860;
    }

    // r: положение по этапам; intro 0..1: сборка при загрузке; time: сек; ptr: указатель -1..1
    function draw(r, intro, time, ptr) {
      const i = Math.min(3, Math.floor(r)), f = r - i, t = ramp(.18, .82, f), a = CAM[i], b = CAM[i + 1];
      const K = (k, j) => mix(j === undefined ? a[k] : a[k][j], j === undefined ? b[k] : b[k][j], t);
      const az = K('az') + ptr[0] * .07 + (1 - intro) * .5, el = K('el') + ptr[1] * .03;
      const asp = css[0] / css[1], up = mix(free[i], free[i + 1], t), lo = 62, hh = Math.max(120, up - lo) / css[1];
      const dist = portrait ? Math.max(K('fit', 0) / (.532 * asp), K('fit', 1) / (.532 * hh)) : K('d') * Math.max(1, 1.7 / asp);
      const sx = portrait ? .02 : K('s', 0), sy = portrait ? 1 - (lo + up) / css[1] : K('s', 1);
      const tg = [K('t', 0), K('t', 1), K('t', 2)];
      const eye = [tg[0] + Math.sin(az) * Math.cos(el) * dist, tg[1] + Math.sin(el) * dist, tg[2] + Math.cos(az) * Math.cos(el) * dist];
      const z = norm(sub(eye, tg)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
      const view = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]), -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]), -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1]);
      const fo = 1 / Math.tan(.52 / 2), n = 4, fr = 260;
      const proj = new Float32Array([fo / asp, 0, 0, 0, 0, fo, 0, 0, -sx, -sy, (fr + n) / (n - fr), -1, 0, 0, 2 * fr * n / (n - fr), 0]);
      vp = mat4mul(proj, view);

      const g = new Float32Array(8), al = new Float32Array(8).fill(1);
      g[SKIN] = r < 1.5 ? Math.min(intro, 1 - lin(.04, .5, r)) : lin(3.08, 3.62, r);
      g[FRAME] = r < 1.5 ? Math.min(clamp(intro * 1.6), 1 - lin(.26, .56, r)) : lin(2.42, 2.92, r);
      g[LAND] = lin(3.5, 4, r);
      g[CRANE] = g[JIB] = Math.min(lin(2.4, 2.8, r), 1 - lin(3.45, 3.72, r));
      g[SURVEY] = Math.min(lin(.54, .9, r), 1 - lin(1.2, 1.62, r));
      g[BP] = lin(1.5, 2, r); al[BP] = 1 - lin(2.5, 2.76, r);
      const bt = ramp(.66, .84, f), bg = mix3(BG[i], BG[i + 1], bt);
      const jibA = Math.sin(time * .22) * .5 + .75;

      const live = parts.filter(p => p.groups.some(k => g[k] > 0 && al[k] > 0));
      const solids = () => live.forEach(p => p.sn && gl.drawArrays(gl.TRIANGLES, p.s0, p.sn));
      const leaves = () => live.forEach(p => p.tn && gl.drawArrays(gl.POINTS, p.t0, p.tn));
      const city = r > 3.45, soil = r > .6 && r < 2;
      // солнце: на последнем этапе ниже и сбоку, чтобы тени легли по участку
      const Ld = norm(mix3([-.5, .82, .62], [-.86, .74, .30], lin(3.3, 3.8, r)));
      const R = city ? 27 : soil ? 13 : 17, C = city ? [0, 1, -1] : soil ? [0, 0, 0] : [0, 6, 0], D = 60, lx = norm(cross([0, 1, 0], Ld)), ly = cross(Ld, lx), dt3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const lm = new Float32Array([lx[0] / R, ly[0] / R, -Ld[0] / D, 0, lx[1] / R, ly[1] / R, -Ld[1] / D, 0, lx[2] / R, ly[2] / R, -Ld[2] / D, 0, -dt3(lx, C) / R, -dt3(ly, C) / R, dt3(Ld, C) / D, 1]);
      const fd = [portrait ? 1 : 0, portrait ? 1 - 2 * (up + 6) / css[1] : 0, 17, 34];
      const useS = (m, sh) => {
        gl.useProgram(P1.p); layout(P1, bS, 20, [['a_p', 3], ['a_n', 3], ['a_c', 3], ['a_v', 3], ['a_o', 3], ['a_m', 4], ['a_l', 1]]); shared(P1, m, sh);
        gl.uniform1f(P1.u('u_jib'), jibA); gl.uniform3fv(P1.u('u_cr'), CRANE_POS); gl.uniform1f(P1.u('u_lit'), lin(3.6, 4, r) * .45);
      };
      const useT = (m, sh, ps) => { gl.useProgram(P3.p); layout(P3, bT, 17, [['a_p', 3], ['a_n', 3], ['a_c', 3], ['a_v', 3], ['a_m', 4], ['a_l', 1]]); shared(P3, m, sh); gl.uniform1f(P3.u('u_ps'), ps); gl.uniform1i(P3.u('u_lf'), 1); };
      function shared(P, m, sh) {
        gl.uniformMatrix4fv(P.u('u_vp'), false, m); gl.uniformMatrix4fv(P.u('u_lm'), false, lm); gl.uniform1fv(P.u('u_g[0]'), g); gl.uniform1f(P.u('u_sh'), sh);
        gl.uniform3fv(P.u('u_L'), Ld); gl.uniform3fv(P.u('u_eye'), eye); gl.uniform3fv(P.u('u_bg'), bg); gl.uniform4fv(P.u('u_fd'), fd);
        gl.uniform2f(P.u('u_cv'), canvas.width, canvas.height); gl.uniform1f(P.u('u_st'), 1 / SM); gl.uniform1i(P.u('u_sm'), 0);
      }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tLeaf); gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST);

      // 1. карта теней
      gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SM, SM);
      gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      useS(lm, 2); solids(); useT(lm, 2, SM / 2 / R); leaves();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, tShadow);

      // 2. сцена
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      useS(vp, 0); solids();
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); useT(vp, 0, fo * canvas.height / 2); leaves(); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

      // 3. тень на пустом фоне под макетом
      const sha = .2 * (soil ? Math.min(lin(.7, .95, r), 1 - lin(1.2, 1.4, r)) : r < 1.5 ? 1 - lin(.3, .55, r) : lin(2.45, 2.7, r) * (1 - lin(3.45, 3.65, r)));
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      if (sha > .003) {
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        useS(vp, 1); gl.uniform1f(P1.u('u_sy'), soil ? BASE - .02 : .12); gl.uniform1f(P1.u('u_sha'), sha); solids(); gl.disable(gl.STENCIL_TEST);
      }
      // 4. линии
      gl.useProgram(P2.p); layout(P2, bL, 15, [['a_a', 3], ['a_b', 3], ['a_t', 3], ['a_c', 4], ['a_g', 2]]);
      gl.uniformMatrix4fv(P2.u('u_vp'), false, vp); gl.uniform1fv(P2.u('u_g[0]'), g); gl.uniform1fv(P2.u('u_al[0]'), al); gl.uniform1f(P2.u('u_jib'), jibA); gl.uniform3fv(P2.u('u_cr'), CRANE_POS);
      gl.uniform2f(P2.u('u_res'), canvas.width, canvas.height); gl.uniform1f(P2.u('u_px'), dpr); gl.uniform4fv(P2.u('u_fd'), fd); gl.uniform1f(P2.u('u_por'), portrait ? 1 : 0);
      live.forEach(p => p.ln && gl.drawArrays(gl.TRIANGLES, p.l0, p.ln)); gl.depthMask(true);
      return bg;
    }
    // мировая точка -> пиксели холста
    function project(p) {
      if (!vp) return null;
      const c = k => vp[k] * p[0] + vp[4 + k] * p[1] + vp[8 + k] * p[2] + vp[12 + k], w = c(3);
      return [(c(0) / w * .5 + .5) * css[0], (.5 - c(1) / w * .5) * css[1]];
    }
    const labels = [
      ...STRATA.map((l, k) => ({ stage: 1, soil: 1, text: l.name, dark: k === 2 || k === 5, p: [-BX + .35, (l.y(-6, BZ) + (k + 1 < STRATA.length ? STRATA[k + 1].y(-6, BZ) : BASE)) / 2, BZ] })).filter(l => l.text),
      ...['1', '2', '3'].map((s, i) => ({ stage: 2, axis: 1, text: s, p: [AXX[i], 0, 8.5] })),
      ...['А', 'Б', 'В'].map((s, i) => ({ stage: 2, axis: 1, text: s, p: [X0 - 5.1, 0, AXZ[i]] })),
      { stage: 2, text: '±0,000', p: [X0 - 2.1, 0, ZF], left: 1 }
    ];
    return { draw, resize, project, labels, get portrait() { return portrait; } };
  }
  window.SRScene = { create, lin };
})();
