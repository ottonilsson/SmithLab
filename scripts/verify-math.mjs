#!/usr/bin/env node
// Independent numerical cross-checks of SmithLab RF math against textbook closed forms.
// Run: node scripts/verify-math.mjs   (exit code 1 on any failure)
import {
  C, M, zToG, gToZ, renormS2P, abcdToPortS2P, cascadeABCD, cascadeS2P, calcPortS2P, compABCD,
  evalMathExpr, computeNet, lumpedZ, evalTouchstonePt, getCompDesignator,
  evalAmpS2P, calcActiveStability, calcStabilityCircles
} from '../js/rf-math.js';
import {
  parseTouchstone, extractTouchstonePortPair, extractTouchstoneSinglePort,
  interpTS, buildS2PText, generateSampleS1P, generateSampleActiveS2P
} from '../js/touchstone.js';
import { state, createComp, exportProjectJSON, importProjectJSON, inspectProjectJSON } from '../js/state.js';
import { DEFAULT_GEN_CONFIG, synthesizeCircuits } from '../js/generator.js';

let fails = 0;
let passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('FAIL:', msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} (±${tol})`);
const cnear = (a, b, tol, msg) => ok(C.abs(C.sub(a, b)) <= tol, `${msg}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const dB = (c) => 20 * Math.log10(Math.max(1e-15, C.abs(c)));

// ---------- generic 2x2 complex matrix helpers (independent of app code) ----------
const m2 = {
  mul: (a, b) => [[C.add(C.mul(a[0][0], b[0][0]), C.mul(a[0][1], b[1][0])), C.add(C.mul(a[0][0], b[0][1]), C.mul(a[0][1], b[1][1]))],
                  [C.add(C.mul(a[1][0], b[0][0]), C.mul(a[1][1], b[1][0])), C.add(C.mul(a[1][0], b[0][1]), C.mul(a[1][1], b[1][1]))]],
  inv: (a) => { const d = C.sub(C.mul(a[0][0], a[1][1]), C.mul(a[0][1], a[1][0]));
    return [[C.div(a[1][1], d), C.div(C.neg(a[0][1]), d)], [C.div(C.neg(a[1][0]), d), C.div(a[0][0], d)]]; },
  add: (a, b) => a.map((r, i) => r.map((v, j) => C.add(v, b[i][j]))),
  sub: (a, b) => a.map((r, i) => r.map((v, j) => C.sub(v, b[i][j]))),
  diag: (x, y) => [[x, C.c(0)], [C.c(0), y]]
};
// Kurokawa power-wave S from Z-matrix and complex reference impedances
function zToSpw(Z, z1, z2) {
  const Zr = m2.diag(z1, z2);
  const Zrc = m2.diag(C.conj(z1), C.conj(z2));
  const F = m2.diag(C.c(1 / (2 * Math.sqrt(z1.re))), C.c(1 / (2 * Math.sqrt(z2.re))));
  const Fi = m2.inv(F);
  return m2.mul(m2.mul(F, m2.mul(m2.sub(Z, Zrc), m2.inv(m2.add(Z, Zr)))), Fi);
}
const abcdToZ = ([A, B, Cv, D]) => [[C.div(A, Cv), C.div(C.sub(C.mul(A, D), C.mul(B, Cv)), Cv)], [C.div(C.c(1), Cv), C.div(D, Cv)]];

// ---------- 1) Kurokawa / Frickey port S-parameters vs independent matrix formula ----------
{
  const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: { re: 30, im: 20 }, ZL: { re: 80, im: -35 }, sourceMode: 'fixed', loadMode: 'fixed' };
  const comps = [
    { type: 'parC', val: 2.2, unit: 1e-12, enabled: true },
    { type: 'serL', val: 6.8, unit: 1e-9, enabled: true, q: 40 },
    { type: 'seriesTL', ztl: 70, val: 37, lenUnit: 'deg', enabled: true },
    { type: 'parR', val: 300, unit: 1, enabled: true }
  ];
  for (const f of [0.6e9, 1e9, 1.7e9]) {
    const abcd = cascadeABCD(comps, st, f);
    const ref = zToSpw(abcdToZ(abcd), st.ZS, st.ZL);
    const p = calcPortS2P(comps, st, f);
    const q = abcdToPortS2P(abcd, st.ZS, st.ZL, 50);
    cnear(p.s11, ref[0][0], 1e-9, `Kurokawa S11 @${f}`);
    cnear(p.s21, ref[1][0], 1e-9, `Kurokawa S21 @${f}`);
    cnear(p.s12, ref[0][1], 1e-9, `Kurokawa S12 @${f}`);
    cnear(p.s22, ref[1][1], 1e-9, `Kurokawa S22 @${f}`);
    cnear(q.s11, ref[0][0], 1e-9, `Frickey S11 @${f}`);
    cnear(q.s22, ref[1][1], 1e-9, `Frickey S22 @${f}`);
    cnear(q.s21, ref[1][0], 1e-9, `Frickey S21 @${f}`);
    // Smith-chart path (computeNet) must reach the same Zin
    const net = computeNet(comps, st, f, 16);
    const Zin = gToZ(net.gammaIn, 50);
    cnear(Zin, p.Zin, 1e-6 * C.abs(p.Zin), `computeNet Zin == ABCD Zin @${f}`);
    // Passive lossless check of power conservation is skipped (lossy network); check |S21|^2 <= 1 - |S11|^2
    ok(C.abs(p.s21) ** 2 <= 1 - C.abs(p.s11) ** 2 + 1e-9, `passivity @${f}`);
  }
}

// ---------- 2) Element models vs closed form ----------
{
  const f = 1e9, w = 2 * Math.PI * f;
  cnear(lumpedZ({ type: 'serL', val: 10, unit: 1e-9 }, f), C.c(0, w * 10e-9), 1e-9, 'Ideal L');
  cnear(lumpedZ({ type: 'serC', val: 1, unit: 1e-12 }, f), C.c(0, -1 / (w * 1e-12)), 1e-6, 'Ideal C');
  cnear(lumpedZ({ type: 'serL', val: 10, unit: 1e-9, q: 50 }, f), C.c(w * 10e-9 / 50, w * 10e-9), 1e-9, 'L with Q');
  // Lossless TL: Zin = Zc (ZL + jZc tan) / (Zc + jZL tan)
  const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: { re: 50, im: 0 }, ZL: { re: 20, im: 15 }, sourceMode: 'fixed', loadMode: 'fixed' };
  const t = Math.tan(50 * Math.PI / 180), Zc = 75, ZL = st.ZL;
  const ref = C.scale(C.div(C.add(ZL, C.c(0, Zc * t)), C.add(C.c(Zc), C.mul(C.c(0, t), ZL))), Zc);
  const p = calcPortS2P([{ type: 'seriesTL', ztl: 75, val: 50, lenUnit: 'deg', enabled: true }], st, f);
  cnear(p.Zin, ref, 1e-9, 'Lossless TL input impedance');
  // Open/short shunt stubs (lossless): Y = jY0 tan, -jY0 cot
  const os = compABCD({ type: 'openShuntStub', ztl: 50, val: 30, lenUnit: 'deg' }, f, f, null);
  cnear(os[2], C.c(0, Math.tan(Math.PI / 6) / 50), 1e-12, 'Open shunt stub admittance');
  const ss = compABCD({ type: 'shortShuntStub', ztl: 50, val: 30, lenUnit: 'deg' }, f, f, null);
  cnear(ss[2], C.c(0, -1 / Math.tan(Math.PI / 6) / 50), 1e-12, 'Short shunt stub admittance');
  // Ideal transformer n: Zin = n^2 * ZL
  const tr = compABCD({ type: 'transformer', val: 2 }, f, f, null);
  const zin = C.div(C.add(C.mul(tr[0], C.c(50)), tr[1]), C.add(C.mul(tr[2], C.c(50)), tr[3]));
  cnear(zin, C.c(200), 1e-9, 'Transformer n=2 → 4·ZL');
  // Group delay of 1 GHz 90° matched line = 0.25 ns (rect plot formula reproduced)
  const comps = [{ type: 'seriesTL', ztl: 50, val: 90, lenUnit: 'deg', enabled: true }];
  const st50 = { ...st, ZL: { re: 50, im: 0 } };
  const df = 1e6;
  const a1 = C.arg(calcPortS2P(comps, st50, f - df).s21), a2 = C.arg(calcPortS2P(comps, st50, f + df).s21);
  near(-(a2 - a1) / (2 * df) / (2 * Math.PI), 0.25e-9, 1e-15, 'Group delay of λ/4 line');
}

// ---------- 3) Touchstone parsing: formats, data order, Z/Y conversion, per-port reference ----------
{
  const s11 = C.c(0.3, -0.4), s21 = C.c(0.8, 0.1), s12 = C.c(0.05, 0.02), s22 = C.c(-0.2, 0.25);
  const ma = (c) => `${C.abs(c)} ${C.arg(c) * 180 / Math.PI}`;
  const db = (c) => `${20 * Math.log10(C.abs(c))} ${C.arg(c) * 180 / Math.PI}`;
  const ri = (c) => `${c.re} ${c.im}`;
  for (const [fmt, fn] of [['RI', ri], ['MA', ma], ['DB', db]]) {
    const ts = parseTouchstone(`# MHz S ${fmt} R 50\n100 ${fn(s11)} ${fn(s21)} ${fn(s12)} ${fn(s22)}\n200 ${fn(s11)} ${fn(s21)} ${fn(s12)} ${fn(s22)}\n`, 2);
    cnear(ts.data[0].s11, s11, 1e-12, `${fmt} S11`);
    cnear(ts.data[0].s21, s21, 1e-12, `${fmt} S21 (N11 N21 N12 N22 order)`);
    cnear(ts.data[0].s12, s12, 1e-12, `${fmt} S12`);
    ok(ts.data[0].f === 100e6, `${fmt} freq unit`);
  }
  // Defaults: GHz, S, MA, 50 Ω
  const tsd = parseTouchstone(`#\n1 0.5 90\n2 0.5 90\n`, 1);
  ok(tsd.data[0].f === 1e9 && tsd.rRef === 50, 'Default option line GHz/MA/50');
  cnear(tsd.data[0].s11, C.c(0, 0.5), 1e-12, 'Default MA');
  // v2 Two-Port Data Order 12_21
  const ts12 = parseTouchstone(`[Version] 2.0\n# GHz S RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] 12_21\n[Network Data]\n1 ${ri(s11)} ${ri(s12)} ${ri(s21)} ${ri(s22)}\n[End]\n`);
  cnear(ts12.data[0].s21, s21, 1e-12, 'v2 12_21 order S21');
  // Independent Z-matrix → S at reference R
  const R = 50;
  const Zm = [[C.c(40, 10), C.c(15, -5)], [C.c(15, -5), C.c(60, -20)]];
  const Sref = zToSpw(Zm, C.c(R), C.c(R));
  // v1 Z normalized
  const zn = (c) => ri(C.scale(c, 1 / R));
  const tsZ1 = parseTouchstone(`# GHz Z RI R 50\n1 ${zn(Zm[0][0])} ${zn(Zm[1][0])} ${zn(Zm[0][1])} ${zn(Zm[1][1])}\n`, 2);
  cnear(tsZ1.data[0].s11, Sref[0][0], 1e-12, 'v1 Z→S S11'); cnear(tsZ1.data[0].s21, Sref[1][0], 1e-12, 'v1 Z→S S21');
  cnear(tsZ1.data[0].s22, Sref[1][1], 1e-12, 'v1 Z→S S22');
  // v1 Y normalized
  const Ym = m2.inv(Zm);
  const yn = (c) => ri(C.scale(c, R));
  const tsY1 = parseTouchstone(`# GHz Y RI R 50\n1 ${yn(Ym[0][0])} ${yn(Ym[1][0])} ${yn(Ym[0][1])} ${yn(Ym[1][1])}\n`, 2);
  cnear(tsY1.data[0].s11, Sref[0][0], 1e-12, 'v1 Y→S S11'); cnear(tsY1.data[0].s21, Sref[1][0], 1e-12, 'v1 Y→S S21');
  cnear(tsY1.data[0].s22, Sref[1][1], 1e-12, 'v1 Y→S S22');
  // v2 Z un-normalized
  const tsZ2 = parseTouchstone(`[Version] 2.0\n# GHz Z RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] 21_12\n[Network Data]\n1 ${ri(Zm[0][0])} ${ri(Zm[1][0])} ${ri(Zm[0][1])} ${ri(Zm[1][1])}\n`);
  cnear(tsZ2.data[0].s11, Sref[0][0], 1e-12, 'v2 Z→S S11'); cnear(tsZ2.data[0].s22, Sref[1][1], 1e-12, 'v2 Z→S S22');
  // v2 per-port reference S data [50 75] → renormalized to [50 50]
  const S7550 = zToSpw(Zm, C.c(50), C.c(75));
  const tsRef = parseTouchstone(`[Version] 2.0\n# GHz S RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] 21_12\n[Reference] 50 75\n[Network Data]\n1 ${ri(S7550[0][0])} ${ri(S7550[1][0])} ${ri(S7550[0][1])} ${ri(S7550[1][1])}\n`);
  cnear(tsRef.data[0].s11, Sref[0][0], 1e-12, 'v2 per-port ref S11'); cnear(tsRef.data[0].s21, Sref[1][0], 1e-12, 'v2 per-port ref S21');
  cnear(tsRef.data[0].s22, Sref[1][1], 1e-12, 'v2 per-port ref S22');
  // v2 per-port reference with Z data: Z→S must use each port's own reference
  const tsRefZ = parseTouchstone(`[Version] 2.0\n# GHz Z RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] 21_12\n[Reference] 50 75\n[Network Data]\n1 ${ri(Zm[0][0])} ${ri(Zm[1][0])} ${ri(Zm[0][1])} ${ri(Zm[1][1])}\n`);
  cnear(tsRefZ.data[0].s11, Sref[0][0], 1e-12, 'v2 Z data + per-port ref S11'); cnear(tsRefZ.data[0].s22, Sref[1][1], 1e-12, 'v2 Z data + per-port ref S22');
  // Wrapped 2-port rows, comments, noise block
  const tsW = parseTouchstone(`! c\n# GHz S RI R 50\n1 ${ri(s11)} ${ri(s21)}\n ${ri(s12)} ${ri(s22)}\n2 ${ri(s11)} ${ri(s21)} ! x\n ${ri(s12)} ${ri(s22)}\n1 1.0 0.5 10 0.3\n2 1.1 0.5 12 0.3\n`, 2);
  ok(tsW.data.length === 2, 'Wrapped rows + noise block length');
  cnear(tsW.data[1].s22, s22, 1e-12, 'Wrapped rows S22');
  // Different reference in file vs system Z0 is renormalized when used in a 50 Ω system
  const ts75 = parseTouchstone(`# GHz S RI R 75\n1 ${ri(S7550[0][0])} 0 0 0 0 0 0\n`, 2);
  ok(ts75.rRef === 75, 'R 75 option');
  // Export → import round trip (RI/MA/DB)
  const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' };
  const comps = [{ type: 'serL', val: 5, unit: 1e-9, enabled: true }, { type: 'parC', val: 2, unit: 1e-12, enabled: true }];
  for (const fmt of ['RI', 'MA', 'DB']) {
    const txt = buildS2PText(comps, st, 500, 1500, 11, fmt);
    const back = parseTouchstone(txt, 2);
    const ref = cascadeS2P(comps, st, 1e9);
    const p = interpTS(back, 1e9);
    cnear(p.s21, ref.s21, 1e-6, `Export/import ${fmt} S21`);
    cnear(p.s11, ref.s11, 1e-6, `Export/import ${fmt} S11`);
  }
}

// ---------- 4) Filter synthesis vs textbook responses ----------
{
  const base = { ...DEFAULT_GEN_CONFIG, category: 'filter', f0Val: 1, f0Unit: 1e9, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, uiMode: 'advanced' };
  const s21At = (sol, f) => {
    const st = { Z0: sol.Z0, f0Val: sol.f0Val, f0Unit: sol.f0Unit, ZS: sol.ZS, ZL: sol.ZL, sourceMode: 'fixed', loadMode: 'fixed' };
    return dB(calcPortS2P(sol.comps, st, f).s21);
  };
  for (const topo of ['pi', 't']) {
    for (const N of [2, 3, 4, 5, 7]) {
      const bw = synthesizeCircuits({ ...base, filterType: 'LP', filterResp: 'butterworth', filterOrder: N, filterTopo: topo }).solutions[0];
      near(s21At(bw, 1e9), -3.0103, 0.03, `Butterworth LP N=${N} ${topo} at fc`);
      near(s21At(bw, 2e9), -10 * Math.log10(1 + 2 ** (2 * N)), 0.1, `Butterworth LP N=${N} ${topo} at 2fc`);
      const hp = synthesizeCircuits({ ...base, filterType: 'HP', filterResp: 'butterworth', filterOrder: N, filterTopo: topo }).solutions[0];
      near(s21At(hp, 1e9), -3.0103, 0.03, `Butterworth HP N=${N} ${topo} at fc`);
      const ch = synthesizeCircuits({ ...base, filterType: 'LP', filterResp: 'chebyshev', rippleDb: 0.5, filterOrder: N, filterTopo: topo }).solutions[0];
      near(s21At(ch, 1e9), -0.5, 0.03, `Chebyshev 0.5 dB LP N=${N} ${topo} at fc`);
      let worst = 0;
      for (let i = 1; i < 200; i++) worst = Math.min(worst, s21At(ch, (i / 200) * 1e9));
      ok(worst >= -0.53, `Chebyshev N=${N} ${topo} passband ripple ≤ 0.5 dB (worst ${worst.toFixed(3)})`);
      const eps2 = 10 ** 0.05 - 1;
      near(s21At(ch, 2e9), -10 * Math.log10(1 + eps2 * Math.cosh(N * Math.acosh(2)) ** 2), 0.1, `Chebyshev LP N=${N} ${topo} at 2fc`);
      const bp = synthesizeCircuits({ ...base, filterType: 'BP', filterResp: 'butterworth', filterOrder: N, filterTopo: topo, filterBwVal: 200, filterBwUnit: 1e6 }).solutions[0];
      // Band edges: f1·f2 = f0², f2 − f1 = BW
      const f2 = (200e6 + Math.sqrt(200e6 ** 2 + 4e18)) / 2, f1 = f2 - 200e6;
      near(s21At(bp, f1), -3.0103, 0.05, `Butterworth BP N=${N} ${topo} lower edge`);
      near(s21At(bp, f2), -3.0103, 0.05, `Butterworth BP N=${N} ${topo} upper edge`);
      near(s21At(bp, 1e9), 0, 0.01, `Butterworth BP N=${N} ${topo} center`);
      const bs = synthesizeCircuits({ ...base, filterType: 'BS', filterResp: 'butterworth', filterOrder: N, filterTopo: topo, filterBwVal: 200, filterBwUnit: 1e6 }).solutions[0];
      near(s21At(bs, f1), -3.0103, 0.05, `Butterworth BS N=${N} ${topo} lower edge`);
      ok(s21At(bs, 1e9) < -60, `Butterworth BS N=${N} ${topo} notch at center`);
      const be = synthesizeCircuits({ ...base, filterType: 'LP', filterResp: 'bessel', filterOrder: N, filterTopo: topo }).solutions[0];
      near(s21At(be, 1e9), -3.0103, 0.1, `Bessel LP N=${N} ${topo} 3 dB at fc`);
    }
  }
}

// ---------- 5) Matching networks: every generated candidate must match at f0 ----------
{
  const loads = [{ re: 150, im: 0 }, { re: 12, im: -30 }, { re: 75, im: 60 }, { re: 25, im: 10 }, { re: 300, im: -120 }];
  const sources = [{ re: 50, im: 0 }, { re: 30, im: 15 }];
  for (const ZS of sources) {
    for (const ZL of loads) {
      const res = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', matchFamily: 'any', uiMode: 'advanced', ZS, ZL, Z0: 50, eSeries: 'off' });
      ok(res.solutions.length > 0, `match candidates exist ZS=${ZS.re}+j${ZS.im} ZL=${ZL.re}+j${ZL.im}`);
      for (const s of res.solutions) {
        ok(s.metrics.rlDb >= 30, `${s.name} RL ${s.metrics.rlDb.toFixed(1)} dB (ZS=${ZS.re}+j${ZS.im} ZL=${ZL.re}+j${ZL.im})`);
      }
    }
  }
}

// ---------- 6) Attenuators, splitters, bias ----------
{
  for (const [RS, RL, A] of [[50, 50, 6], [50, 50, 20], [50, 75, 10], [75, 50, 10], [50, 200, 15]]) {
    const res = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'atten', attenDb: A, attenTopo: 'any', ZS: { re: RS, im: 0 }, ZL: { re: RL, im: 0 }, uiMode: 'advanced' });
    for (const s of res.solutions) {
      const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: s.ZS, ZL: s.ZL, sourceMode: 'fixed', loadMode: 'fixed' };
      const p = calcPortS2P(s.comps, st, 1e9);
      ok(C.abs(p.s11) < 1e-3 && C.abs(p.s22) < 1e-3, `${s.name} ${RS}→${RL} matched both ports`);
      if (s.id === 'gen-att-minloss') {
        const rho = Math.max(RS, RL) / Math.min(RS, RL);
        near(-dB(p.s21), 20 * Math.log10(Math.sqrt(rho) + Math.sqrt(rho - 1)), 0.02, `${s.name} loss`);
      } else if (!s.violations.length) near(-dB(p.s21), A, 0.02, `${s.name} ${RS}→${RL} attenuation`);
    }
  }
  const sp = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'splitter', splitterType: 'any', ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 } });
  for (const s of sp.solutions) {
    const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: s.ZS, ZL: s.ZL, sourceMode: 'fixed', loadMode: 'fixed' };
    const p = calcPortS2P(s.comps, st, 1e9);
    ok(C.abs(p.s11) < 1e-3, `${s.name} input matched`);
    if (s.id === 'gen-wilk-thru') near(dB(p.s21), -3.0103, 0.01, 'Wilkinson thru −3.01 dB');
    if (s.id === 'gen-split-resistive') near(dB(p.s21), -6.0206, 0.01, 'Resistive splitter −6.02 dB');
  }
  const bi = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'bias', biasMode: 'any', biasMaxIlDb: 0.1, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 } });
  for (const s of bi.solutions) {
    const st = { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: s.ZS, ZL: s.ZL, sourceMode: 'fixed', loadMode: 'fixed' };
    ok(-dB(calcPortS2P(s.comps, st, 1e9).s21) <= 0.1 + 0.005, `${s.name} IL ≤ 0.1 dB`);
  }
}

// ---------- 7) Expression parser ----------
{
  const v = (s) => evalMathExpr(s).value;
  near(v('-2^2'), -4, 0, '-2^2 = -4 (power binds tighter than unary minus)');
  near(v('2^-1'), 0.5, 0, '2^-1');
  near(v('2^3^2'), 512, 0, 'right-assoc power');
  near(v('1+2*3'), 7, 0, 'precedence');
  near(v('(1+2)*3'), 9, 0, 'parentheses');
  near(v('1e3/4'), 250, 0, 'sci notation');
  near(v('sqrt(50*75)'), Math.sqrt(3750), 1e-12, 'sqrt');
}

// ---------- 8) N-port SnP, Port Extensions, Designators & Layout Presets ----------
{
  // v2.0 UPPER and LOWER triangular 3-port S-parameter files
  const s3Upper = `[Version] 2.0
[Number of Ports] 3
[Reference] 50 50 50
[Matrix Format] UPPER
# GHz S RI R 50
1.0 0.10 0.01  0.20 0.02  0.30 0.03
    0.40 0.04  0.50 0.05
    0.60 0.06`;
  const pUp = parseTouchstone(s3Upper);
  ok(Boolean(pUp && pUp.rawPorts === 3 && pUp.data.length === 1), 'v2 UPPER 3-port parsed');
  if (pUp) {
    const ext23 = extractTouchstonePortPair(pUp, 2, 3);
    cnear(ext23.data[0].s11, C.c(0.40, 0.04), 1e-12, 'UPPER 3P->(2,3) S11=S22');
    cnear(ext23.data[0].s22, C.c(0.60, 0.06), 1e-12, 'UPPER 3P->(2,3) S22=S33');
    cnear(ext23.data[0].s21, C.c(0.50, 0.05), 1e-12, 'UPPER 3P->(2,3) mirrored S21=S32=S23');
    const ext1p = extractTouchstonePortPair(pUp, 3, 0);
    ok(ext1p.ports === 1, 'UPPER 3P->(3,0) is 1-port');
    cnear(ext1p.data[0].s11, C.c(0.60, 0.06), 1e-12, 'UPPER 3P->(3,0) S11=S33');
  }

  const s3Lower = `[Version] 2.0
[Number of Ports] 3
[Matrix Format] LOWER
# GHz S RI R 50
1.0 0.11 0
    0.22 0  0.33 0
    0.44 0  0.55 0  0.66 0`;
  const pLo = parseTouchstone(s3Lower);
  ok(Boolean(pLo && pLo.rawPorts === 3 && pLo.data.length === 1), 'v2 LOWER 3-port parsed');
  if (pLo) {
    const ext13 = extractTouchstonePortPair(pLo, 1, 3);
    cnear(ext13.data[0].s11, C.c(0.11, 0), 1e-12, 'LOWER 3P->(1,3) S11=S11');
    cnear(ext13.data[0].s22, C.c(0.66, 0), 1e-12, 'LOWER 3P->(1,3) S22=S33');
    cnear(ext13.data[0].s12, C.c(0.44, 0), 1e-12, 'LOWER 3P->(1,3) mirrored S12=S31');
  }

  // Port Extension / De-embedding: lossless 50-Ohm line of delay tau = 250 ps at 1 GHz (90 deg)
  const fTest = 1e9;
  const tauPs = 250; // 250 ps @ 1 GHz => theta = 2*pi*1e9*250e-12 = pi/2 (90 deg)
  const theta = 2 * Math.PI * fTest * tauPs * 1e-12;
  const s21Line = C.c(Math.cos(-theta), Math.sin(-theta)); // e^{-j theta}
  const s11Refl = C.c(0.5 * Math.cos(-2 * theta), 0.5 * Math.sin(-2 * theta)); // 0.5 e^{-j 2 theta}
  const tsLine = {
    ports: 2, rRef: 50, fMin: 0.5e9, fMax: 2e9,
    data: [
      { f: 0.5e9, s11: s11Refl, s21: s21Line, s12: s21Line, s22: s11Refl },
      { f: 1.0e9, s11: s11Refl, s21: s21Line, s12: s21Line, s22: s11Refl },
      { f: 2.0e9, s11: s11Refl, s21: s21Line, s12: s21Line, s22: s11Refl }
    ]
  };
  const compFull = { type: 'touchstone', tsData: tsLine, portExt1Ps: tauPs, portExt2Ps: 0 };
  const ptFull = evalTouchstonePt(compFull, fTest, interpTS);
  cnear(ptFull.s21, C.c(1, 0), 1e-12, 'Port Ext P1=250ps restores S21 = 1∠0°');
  cnear(ptFull.s11, C.c(0.5, 0), 1e-12, 'Port Ext P1=250ps restores S11 = 0.5∠0°');

  const compSplit = { type: 'touchstone', tsData: tsLine, portExt1Ps: tauPs / 2, portExt2Ps: tauPs / 2 };
  const ptSplit = evalTouchstonePt(compSplit, fTest, interpTS);
  cnear(ptSplit.s21, C.c(1, 0), 1e-12, 'Port Ext P1=125ps, P2=125ps restores S21 = 1∠0°');

  // Component designators (Source->Load order)
  const r1 = { id: 10, type: 'serR' };
  const c1 = { id: 11, type: 'parC' };
  const l1 = { id: 12, type: 'serL' };
  const r2 = { id: 13, type: 'parR' };
  const u1 = { id: 14, type: 'touchstone' };
  // Array is stored Load->Source, so Source->Load order is u1, r2, l1, c1, r1
  const chain = [r1, c1, l1, r2, u1];
  ok(getCompDesignator(chain, 13) === 'R1' && getCompDesignator(chain, 10) === 'R2', 'R designators ordered Source->Load');
  ok(getCompDesignator(chain, 12) === 'L1' && getCompDesignator(chain, 11) === 'C1' && getCompDesignator(chain, 14) === 'U1', 'L/C/U designators correct');

  // Preset export/inspect/import preserves existing circuits while applying settings
  const savedCirc = JSON.parse(JSON.stringify(state.circuits.A || []));
  const savedColor = state.colorComponents;
  const savedGuide = state.showSmithGuide;
  state.circuits.A = [createComp('serR')];
  state.colorComponents = false;
  state.showSmithGuide = true;
  const presetTxt = exportProjectJSON({ presetOnly: true });
  const info = inspectProjectJSON(presetTxt);
  ok(info.ok && info.isPresetOnly && !info.hasCircuits, 'exportProjectJSON({presetOnly:true}) creates preset-only JSON');
  state.colorComponents = true;
  state.showSmithGuide = false;
  importProjectJSON(presetTxt, { settingsOnly: true });
  ok(state.colorComponents === false && state.showSmithGuide === true, 'importProjectJSON({settingsOnly:true}) applies settings');
  ok(state.circuits.A.length === 1 && state.circuits.A[0].type === 'serR', 'importProjectJSON({settingsOnly:true}) preserves existing circuits');
  state.circuits.A = savedCirc;
  state.colorComponents = savedColor;
  state.showSmithGuide = savedGuide;
}

// ---------- 9) Active / Non-Linear RF Math, H/G Touchstone, Single-Port Extract & Band/SnP Matching ----------
{
  // 9a) Rollett K, |Δ|, Edwards-Sinsky μ, MSG/MAG, and Pozar Stability Circles
  const polar = (m, deg) => C.c(m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180));
  // Classic conditionally-unstable transistor (Pozar Ch.12 style: S11=0.6∠-60°, S21=3.5∠110°, S12=0.1∠75°, S22=0.5∠-30°)
  const sTrans = {
    s11: polar(0.6, -60),
    s21: polar(3.5, 110),
    s12: polar(0.1, 75),
    s22: polar(0.5, -30)
  };
  const deltaExp = C.sub(C.mul(sTrans.s11, sTrans.s22), C.mul(sTrans.s12, sTrans.s21));
  const absDeltaExp = C.abs(deltaExp);
  const kExp = (1 - C.abs(sTrans.s11) ** 2 - C.abs(sTrans.s22) ** 2 + absDeltaExp ** 2) / (2 * C.abs(C.mul(sTrans.s12, sTrans.s21)));
  const muExp = (1 - C.abs(sTrans.s11) ** 2) / (C.abs(C.sub(sTrans.s22, C.mul(deltaExp, C.conj(sTrans.s11)))) + C.abs(C.mul(sTrans.s12, sTrans.s21)));
  const msgExpDb = 10 * Math.log10(C.abs(sTrans.s21) / C.abs(sTrans.s12));
  const stRes = calcActiveStability(sTrans);
  near(stRes.absDelta, absDeltaExp, 1e-12, 'calcActiveStability |Δ| exact');
  near(stRes.K, kExp, 1e-12, 'calcActiveStability Rollett K exact');
  near(stRes.mu, muExp, 1e-12, 'calcActiveStability Edwards-Sinsky μ exact');
  ok(stRes.K < 1 && !stRes.isUncondStable && stRes.isCondUnstable && stRes.isActive, 'Transistor flagged conditionally unstable & active');
  near(stRes.gMaxDb, msgExpDb, 1e-9, 'Conditionally unstable Gmax = MSG');
  ok(stRes.gMaxKind === 'MSG', 'gMaxKind is MSG when K < 1');

  // Unconditionally stable LNA (K > 1, |Δ| < 1 -> MAG)
  const sLna = {
    s11: polar(0.25, -45),
    s21: polar(5.0, 120),
    s12: polar(0.03, 60),
    s22: polar(0.20, -35)
  };
  const stLna = calcActiveStability(sLna);
  ok(stLna.K > 1 && stLna.absDelta < 1 && stLna.mu > 1 && stLna.isUncondStable, 'LNA unconditionally stable (K>1, |Δ|<1, μ>1)');
  const magExpDb = 10 * Math.log10((C.abs(sLna.s21) / C.abs(sLna.s12)) * (stLna.K - Math.sqrt(stLna.K * stLna.K - 1)));
  near(stLna.gMaxDb, magExpDb, 1e-9, 'Unconditionally stable Gmax = MAG');
  ok(stLna.gMaxKind === 'MAG', 'gMaxKind is MAG when K >= 1');

  // Pozar Eq. 12.14/12.16 Stability Circles cross-check
  const circles = calcStabilityCircles(sTrans);
  const dL = C.abs(sTrans.s22) ** 2 - absDeltaExp ** 2;
  const cLExp = C.scale(C.conj(C.sub(sTrans.s22, C.mul(deltaExp, C.conj(sTrans.s11)))), 1 / dL);
  const rLExp = Math.abs(C.abs(C.mul(sTrans.s12, sTrans.s21)) / dL);
  cnear(circles.load.center, cLExp, 1e-12, 'Load stability circle center matches Pozar Eq. 12.14');
  near(circles.load.radius, rLExp, 1e-12, 'Load stability circle radius matches Pozar Eq. 12.14');
  const dS = C.abs(sTrans.s11) ** 2 - absDeltaExp ** 2;
  const cSExp = C.scale(C.conj(C.sub(sTrans.s11, C.mul(deltaExp, C.conj(sTrans.s22)))), 1 / dS);
  const rSExp = Math.abs(C.abs(C.mul(sTrans.s12, sTrans.s21)) / dS);
  cnear(circles.source.center, cSExp, 1e-12, 'Source stability circle center matches Pozar Eq. 12.16');
  near(circles.source.radius, rSExp, 1e-12, 'Source stability circle radius matches Pozar Eq. 12.16');

  // Sample Active LNA .s2p sanity
  const sampleLna = generateSampleActiveS2P();
  ok(sampleLna && sampleLna.parsed && sampleLna.parsed.isActive && sampleLna.parsed.isNonReciprocal, 'Sample Active LNA flagged active & non-reciprocal');
  const lnaLow = calcActiveStability(interpTS(sampleLna.parsed, 0.3e9));
  const lnaHigh = calcActiveStability(interpTS(sampleLna.parsed, 2.4e9));
  ok(lnaLow.isCondUnstable && lnaLow.mu < 1, 'Sample Active LNA conditionally unstable at 0.3 GHz');
  ok(lnaHigh.isUncondStable && lnaHigh.mu > 1 && lnaHigh.K > 1, 'Sample Active LNA unconditionally stable at 2.4 GHz');

  // 9b) RF Amplifier block: small-signal gain, 1-pole f3dB roll-off, Rapp p=2 exact 1.000 dB OP1dB compression
  const ampC = createComp('amp');
  ampC.val = 15;
  ampC.s12Db = -28;
  ampC.s11Db = -16;
  ampC.s22Db = -14;
  ampC.f3dbMHz = 2000;
  ampC.delayPs = 0;
  ampC.nlEnabled = false;
  const ampLow = evalAmpS2P(ampC, 1e6, 1e9, false);
  near(dB(ampLow.s21), 15.0, 1e-4, 'Amp low-freq gain = 15.0 dB');
  near(dB(ampLow.s12), -28.0, 1e-4, 'Amp isolation = -28.0 dB');
  near(dB(ampLow.s11), -16.0, 1e-4, 'Amp |S11| = -16.0 dB');
  near(dB(ampLow.s22), -14.0, 1e-4, 'Amp |S22| = -14.0 dB');
  const amp3dB = evalAmpS2P(ampC, 2000e6, 1e9, false);
  near(dB(amp3dB.s21), 15.0 - 10 * Math.log10(2), 1e-4, 'Amp f3dB roll-off drops exactly 3.0103 dB');

  // Rapp p=2 exact OP1dB verification: when Pin = OP1dB - G0 + 1 dB, output = OP1dB and compression = 1.000 dB
  ampC.f3dbMHz = 0;
  ampC.nlEnabled = true;
  ampC.op1dbDbm = 15;
  ampC.pinDbm = 15 - 15 + 1; // +1 dBm -> linear Pout would be +16 dBm, compressed by 1.000 dB to +15 dBm!
  ampC.amPmDeg = 4;
  const ampComp = evalAmpS2P(ampC, 1e9, 1e9, false);
  near(dB(ampComp.s21), 14.0, 1e-6, 'Amp Rapp p=2 exact -1.000 dB compression at OP1dB');
  near(ampComp.compressionDb, 1.0, 1e-6, 'Amp compressionDb reports 1.000 dB');
  near(C.arg(ampComp.s21) * 180 / Math.PI, 4.0, 1e-5, 'Amp AM-PM shifts phase by +4 deg at 1 dB compression');

  // Amp in circuit cascade + A1 designator
  const ampChain = [ampC];
  ok(getCompDesignator(ampChain, ampC.id) === 'A1', 'Amp component gets A1 designator');
  const ampNetS = calcPortS2P(ampChain, { Z0: 50, f0Val: 1, f0Unit: 1e9, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' }, 1e9, interpTS);
  near(dB(ampNetS.s21), 14.0, 1e-5, 'calcPortS2P propagates active amp S21 gain');

  // 9c) Touchstone 2-port H and G hybrid parameter conversions (v2 unnormalized -> S)
  // Construct known Z-matrix of an asymmetric T-network (R1=20, R2=30, R3=60 -> z11=80, z12=60, z21=60, z22=90)
  const z11 = 80, z12 = 60, z21 = 60, z22 = 90, z0Ref = 50;
  // Exact S from Z via zToSpw
  const sFromZ = zToSpw([[C.c(z11), C.c(z12)], [C.c(z21), C.c(z22)]], C.c(z0Ref), C.c(z0Ref));
  // H-parameters: h11 = (z11*z22 - z12*z21)/z22, h12 = z12/z22, h21 = -z21/z22, h22 = 1/z22
  const detZ = z11 * z22 - z12 * z21;
  const h11 = detZ / z22, h12 = z12 / z22, h21 = -z21 / z22, h22 = 1 / z22;
  const hTxt = `[Version] 2.0\n# GHz H RI R 50\n[Number of Ports] 2\n[Network Data]\n1.0 ${h11} 0 ${h21} 0 ${h12} 0 ${h22} 0\n[End]\n`;
  const tsH = parseTouchstone(hTxt, 2);
  ok(Boolean(tsH && tsH.data.length === 1), 'Parsed 2-port v2 H-parameter Touchstone');
  if (tsH) {
    cnear(tsH.data[0].s11, sFromZ[0][0], 1e-6, 'H->S S11 exact');
    cnear(tsH.data[0].s21, sFromZ[1][0], 1e-6, 'H->S S21 exact');
    cnear(tsH.data[0].s12, sFromZ[0][1], 1e-6, 'H->S S12 exact');
    cnear(tsH.data[0].s22, sFromZ[1][1], 1e-6, 'H->S S22 exact');
  }
  // G-parameters: g11 = 1/z11, g12 = -z12/z11, g21 = z21/z11, g22 = detZ/z11
  const g11 = 1 / z11, g12 = -z12 / z11, g21 = z21 / z11, g22 = detZ / z11;
  const gTxt = `[Version] 2.0\n# GHz G RI R 50\n[Number of Ports] 2\n[Network Data]\n1.0 ${g11} 0 ${g21} 0 ${g12} 0 ${g22} 0\n[End]\n`;
  const tsG = parseTouchstone(gTxt, 2);
  ok(Boolean(tsG && tsG.data.length === 1), 'Parsed 2-port v2 G-parameter Touchstone');
  if (tsG) {
    cnear(tsG.data[0].s11, sFromZ[0][0], 1e-6, 'G->S S11 exact');
    cnear(tsG.data[0].s21, sFromZ[1][0], 1e-6, 'G->S S21 exact');
    cnear(tsG.data[0].s12, sFromZ[0][1], 1e-6, 'G->S S12 exact');
    cnear(tsG.data[0].s22, sFromZ[1][1], 1e-6, 'G->S S22 exact');
  }

  // 9d) extractTouchstoneSinglePort on 1-port, 2-port (Port 1 & Port 2), and 4-port (.s4p Port 3)
  const s1pSample = generateSampleS1P().parsed;
  const ext1p = extractTouchstoneSinglePort(s1pSample, 1);
  ok(ext1p && ext1p.ports === 1 && ext1p.data.length === s1pSample.data.length, 'extractTouchstoneSinglePort preserves 1-port');
  const ext2pP2 = extractTouchstoneSinglePort(sampleLna.parsed, 2);
  ok(ext2pP2 && ext2pP2.ports === 1 && ext2pP2.selectedPortA === 2, 'extractTouchstoneSinglePort extracts Port 2 from .s2p');
  cnear(ext2pP2.data[0].s11, sampleLna.parsed.data[0].s22, 1e-12, 'extractTouchstoneSinglePort Port 2 S11 == original S22');
  const s4pDummy = `# GHz S RI R 50\n1.0  0.1 0.0  0.0 0.0  0.0 0.0  0.0 0.0\n     0.0 0.0  0.2 0.0  0.0 0.0  0.0 0.0\n     0.0 0.0  0.0 0.0  0.35 -0.25  0.0 0.0\n     0.0 0.0  0.0 0.0  0.0 0.0  0.4 0.0\n`;
  const ts4 = parseTouchstone(s4pDummy, 4);
  const ext4pP3 = extractTouchstoneSinglePort(ts4, 3);
  ok(ext4pP3 && ext4pP3.ports === 1 && ext4pP3.rawPorts === 4 && ext4pP3.selectedPortA === 3, 'extractTouchstoneSinglePort extracts Port 3 from .s4p');
  cnear(ext4pP3.data[0].s11, C.c(0.35, -0.25), 1e-12, 'extractTouchstoneSinglePort Port 3 S11 == S33');

  // 9e) Generator direct .s1p target matching (f0, broadband, multiband, and preferences)
  const baseMatchCfg = {
    ...DEFAULT_GEN_CONFIG,
    category: 'match',
    uiMode: 'advanced',
    Z0: 50,
    ZS: { re: 50, im: 0 },
    matchLoadMode: 'snp',
    matchLoadTS: { fileName: 'Sample_Antenna.s1p', targetPort: 1, rawPorts: 1, tsData: s1pSample }
  };
  // Single-f0 direct .s1p match at 2.4 GHz
  const resF0 = synthesizeCircuits({ ...baseMatchCfg, matchScope: 'f0', f0Val: 2.4, f0Unit: 1e9 });
  ok(resF0.solutions.length >= 2, `Direct .s1p f0 match generated ${resF0.solutions.length} solutions`);
  if (resF0.solutions[0]) {
    ok(resF0.solutions[0].portMeta && resF0.solutions[0].portMeta.loadMode === 's1p', 'Direct .s1p f0 solution preserves portMeta.loadMode === s1p');
    ok(resF0.solutions[0].metrics.rlDb > 20, `Direct .s1p f0 best RL = ${resF0.solutions[0].metrics.rlDb.toFixed(1)} dB > 20 dB`);
  }
  // Broadband direct .s1p match (2.3–2.5 GHz) across all 4 preferences
  const unmPts = [2.3e9, 2.4e9, 2.5e9].map(f => -20 * Math.log10(Math.max(1e-9, C.abs(interpTS(s1pSample, f).s11))));
  const unmWorstRl = Math.min(...unmPts);
  for (const pref of ['balanced', 'max_rl', 'low_comp', 'low_q']) {
    const resBB = synthesizeCircuits({
      ...baseMatchCfg,
      matchScope: 'broadband',
      matchPref: pref,
      matchBands: [{ fStartVal: 2.3, fStartUnit: 1e9, fStopVal: 2.5, fStopUnit: 1e9, weight: 1 }]
    });
    ok(resBB.solutions.length >= 3, `Broadband .s1p (${pref}) generated ${resBB.solutions.length} solutions`);
    const bestBB = resBB.solutions[0];
    ok(bestBB && bestBB.portMeta && bestBB.portMeta.loadMode === 's1p', `Broadband (${pref}) preserves portMeta`);
    ok(bestBB && Array.isArray(bestBB.highlightBands) && bestBB.highlightBands.length === 1, `Broadband (${pref}) sets 1 highlightBand`);
    ok(bestBB && bestBB.metrics.worstRlDb > unmWorstRl + 3, `Broadband (${pref}) improves worst RL (${bestBB?.metrics.worstRlDb?.toFixed(1)} > ${unmWorstRl.toFixed(1)} + 3 dB)`);
  }
  // Multiband direct .s1p match (2.1–2.2 GHz + 2.6–2.7 GHz)
  const resMB = synthesizeCircuits({
    ...baseMatchCfg,
    matchScope: 'multiband',
    matchPref: 'max_rl',
    matchBands: [
      { fStartVal: 2.1, fStartUnit: 1e9, fStopVal: 2.2, fStopUnit: 1e9, weight: 1 },
      { fStartVal: 2.6, fStartUnit: 1e9, fStopVal: 2.7, fStopUnit: 1e9, weight: 1 }
    ]
  });
  ok(resMB.solutions.length >= 3, `Multiband .s1p generated ${resMB.solutions.length} solutions`);
  if (resMB.solutions[0]) {
    ok(Array.isArray(resMB.solutions[0].highlightBands) && resMB.solutions[0].highlightBands.length === 2, 'Multiband sets 2 highlightBands');
    ok(Number.isFinite(resMB.solutions[0].metrics.worstRlDb) && resMB.solutions[0].metrics.worstRlDb > 5, `Multiband worst RL = ${resMB.solutions[0].metrics.worstRlDb.toFixed(1)} dB`);
  }
}

console.log(`\nverify-math: ${passes} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
