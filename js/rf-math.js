// =========================================================================
// RF MATH: COMPLEX ARITHMETIC, 2x2 ABCD / S-PARAMETERS, GROUPS & MODELS
// =========================================================================

export const C = {
  c: (re, im = 0) => ({ re, im }),
  conj: (a) => ({ re: a.re, im: -a.im }),
  add: (a, b) => ({ re: a.re + b.re, im: a.im + b.im }),
  sub: (a, b) => ({ re: a.re - b.re, im: a.im - b.im }),
  mul: (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  scale: (a, s) => ({ re: a.re * s, im: a.im * s }),
  neg: (a) => ({ re: -a.re, im: -a.im }),
  div: (a, b) => {
    const d = b.re * b.re + b.im * b.im;
    if (d < 1e-24) return { re: 1e12, im: 0 };
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
  abs: (a) => Math.hypot(a.re, a.im),
  arg: (a) => Math.atan2(a.im, a.re),
  cosh: (a) => ({ re: Math.cosh(a.re) * Math.cos(a.im), im: Math.sinh(a.re) * Math.sin(a.im) }),
  sinh: (a) => ({ re: Math.sinh(a.re) * Math.cos(a.im), im: Math.cosh(a.re) * Math.sin(a.im) }),
  tanh: (a) => C.div(C.sinh(a), C.cosh(a)),
  coth: (a) => C.div(C.cosh(a), C.sinh(a)),
  clampG: (g) => {
    const m = Math.hypot(g.re, g.im);
    if (!Number.isFinite(m)) return { re: 1, im: 0 };
    return m > 1 ? { re: g.re / m, im: g.im / m } : g;
  },
  // Snaps tiny IEEE-754 passive roundoff (1 < |Γ| <= 1+1e-9) onto the unit circle
  // while preserving genuine |Γ| > 1 reflections from active Touchstone devices
  snapPassiveG: (g) => {
    const m = Math.hypot(g.re, g.im);
    if (!Number.isFinite(m)) return { re: 1, im: 0 };
    if (m > 1 && m <= 1 + 1e-9) return { re: g.re / m, im: g.im / m };
    if (m > 100) return { re: (g.re / m) * 100, im: (g.im / m) * 100 };
    return g;
  }
};

export const M = {
  eye: () => [C.c(1), C.c(0), C.c(0), C.c(1)],
  mul: (a, b) => [
    C.add(C.mul(a[0], b[0]), C.mul(a[1], b[2])),
    C.add(C.mul(a[0], b[1]), C.mul(a[1], b[3])),
    C.add(C.mul(a[2], b[0]), C.mul(a[3], b[2])),
    C.add(C.mul(a[2], b[1]), C.mul(a[3], b[3]))
  ]
};

export const C0 = 299792458;
export const DB_PER_NP = 20 / Math.LN10; // 8.685889638065037 dB/Np

export const COMP_LABELS = {
  serR: 'Series Resistor',
  serL: 'Series Inductor',
  serC: 'Series Capacitor',
  parR: 'Shunt Resistor',
  parL: 'Shunt Inductor',
  parC: 'Shunt Capacitor',
  seriesTL: 'Series T-Line',
  qwave: 'λ/4 Transformer',
  openShuntStub: 'Shunt Open Stub',
  shortShuntStub: 'Shunt Short Stub',
  openSeriesStub: 'Series Open Stub',
  shortSeriesStub: 'Series Short Stub',
  transformer: 'Ideal Transformer',
  amp: 'RF Amplifier',
  atten: 'RF Attenuator',
  mutualL: 'Coupled Inductors',
  touchstone: 'Touchstone (SnP)',
  subgroup: 'RLC Subgroup'
};

export function unitLabelR(u) {
  if (u === 1e-3) return 'mΩ';
  if (u === 1e3) return 'kΩ';
  if (u === 1e6) return 'MΩ';
  return 'Ω';
}

export function unitLabelL(u) {
  if (u === 1e-12) return 'pH';
  if (u === 1e-6) return 'µH';
  if (u === 1e-3) return 'mH';
  if (u === 1) return 'H';
  return 'nH';
}

export function unitLabelC(u) {
  if (u === 1e-18) return 'aF';
  if (u === 1e-15) return 'fF';
  if (u === 1e-9) return 'nF';
  if (u === 1e-6) return 'µF';
  if (u === 1e-3) return 'mF';
  return 'pF';
}

export function physToM(v, u) {
  if (u === 'um' || u === 'µm') return v * 1e-6;
  if (u === 'mm') return v * 1e-3;
  if (u === 'cm') return v * 1e-2;
  if (u === 'm') return v;
  if (u === 'mil') return v * 25.4e-6;
  if (u === 'in') return v * 0.0254;
  return v * 0.3048;
}

export function zToG(Z, Z0) {
  if (!Number.isFinite(Z.re) || !Number.isFinite(Z.im) || C.abs(Z) > 1e12) return C.c(1, 0);
  return C.snapPassiveG(C.div(C.sub(Z, C.c(Z0)), C.add(Z, C.c(Z0))));
}

export function gToZ(G, Z0) {
  const d = C.sub(C.c(1), G);
  return C.abs(d) < 1e-11 ? C.c(1e12, 0) : C.scale(C.div(C.add(C.c(1), G), d), Z0);
}

export function gToY(G, Z0) {
  const d = C.add(C.c(1), G);
  return C.abs(d) < 1e-11 ? C.c(1e12, 0) : C.scale(C.div(C.sub(C.c(1), G), d), 1 / Z0);
}

export function yToG(Y, Z0) {
  if (!Number.isFinite(Y.re) || !Number.isFinite(Y.im) || C.abs(Y) > 1e12) return C.c(-1, 0);
  const Y0 = 1 / Z0;
  return C.snapPassiveG(C.div(C.sub(C.c(Y0), Y), C.add(C.c(Y0), Y)));
}

export function getSourceZ(state, fHz = null, interpTSFn = null) {
  if (state && state.sourceMode === 's1p' && state.sourceS1P && state.sourceS1P.tsData && interpTSFn) {
    const ts = state.sourceS1P.tsData;
    const f = Number.isFinite(fHz) ? fHz : Math.max(1e-3, (state.f0Val || 1) * (state.f0Unit || 1e9));
    const f0 = Math.max(1e-3, (state.f0Val || 1) * (state.f0Unit || 1e9));
    const p = evalTouchstonePt(state.sourceS1P, f, interpTSFn, f0);
    if (p && p.s11) {
      const z = gToZ(p.s11, ts.rRef || state.Z0 || 50);
      return { re: Math.max(0, z.re), im: z.im };
    }
  }
  return (state && state.ZS) ? state.ZS : { re: 50, im: 0 };
}

export function isKurokawa(state, fHz = null, interpTSFn = null) {
  if (!state) return false;
  if (state.sourceMode === 's1p' && state.sourceS1P && state.sourceS1P.tsData) {
    if (!interpTSFn) return true;
    const zs = getSourceZ(state, fHz, interpTSFn);
    return Math.abs(zs.re - state.Z0) > 1e-3 || Math.abs(zs.im) > 1e-3;
  }
  return Math.abs(state.ZS.re - state.Z0) > 1e-3 || Math.abs(state.ZS.im) > 1e-3;
}

export function isLoadKurokawa(ZL, Z0) {
  return Boolean(ZL && (Math.abs(ZL.re - Z0) > 1e-3 || Math.abs(ZL.im) > 1e-3));
}

export function calcRefl(Zin, state, fHz = null, interpTSFn = null) {
  const zs = getSourceZ(state, fHz, interpTSFn);
  if (Math.abs(zs.re - state.Z0) <= 1e-3 && Math.abs(zs.im) <= 1e-3) return zToG(Zin, state.Z0);
  if (!Number.isFinite(Zin.re) || !Number.isFinite(Zin.im) || C.abs(Zin) > 1e12) return C.c(1, 0);
  if (zs.re <= 1e-9) return zToG(Zin, state.Z0);
  return C.snapPassiveG(C.div(C.sub(Zin, C.conj(zs)), C.add(Zin, zs)));
}

// Exact Möbius constant-|Γ_p| = ρ mismatch circle on the real-Rc Smith chart
// Maps | (Z - Zport*) / (Z + Zport) | = ρ onto Γ_c = (Z - Rc) / (Z + Rc)
export function calcMismatchCircle(Zport, Rc, rho) {
  if (!Number.isFinite(rho) || rho <= 0 || rho >= 1) return null;
  const z0 = Math.max(1e-3, Rc || 50);
  const g0 = (Zport && Zport.re > 1e-9) ? zToG(Zport, z0) : C.c(0, 0);
  const g0Conj = C.conj(g0);
  const g0Mag2 = g0.re * g0.re + g0.im * g0.im;
  const rho2 = rho * rho;
  const den = 1 - rho2 * g0Mag2;
  if (Math.abs(den) < 1e-12) return null;
  return {
    center: C.c((g0Conj.re * (1 - rho2)) / den, (g0Conj.im * (1 - rho2)) / den),
    radius: (rho * (1 - g0Mag2)) / den
  };
}

// Singularity-free Redheffer star product of two 2-port S-matrices in identical real reference R_ref
export function starS2P(sa, sb) {
  let d = C.sub(C.c(1), C.mul(sa.s22, sb.s11));
  if (C.abs(d) < 1e-12) d = C.c(1e-12, 0);
  const safeG = (z) => {
    const m = C.abs(z);
    if (!Number.isFinite(m)) return C.c(0, 0);
    if (m > 1e4) return C.scale(z, 1e4 / m);
    return z;
  };
  return {
    s11: safeG(C.add(sa.s11, C.div(C.mul(C.mul(sa.s12, sb.s11), sa.s21), d))),
    s21: safeG(C.div(C.mul(sb.s21, sa.s21), d)),
    s12: safeG(C.div(C.mul(sa.s12, sb.s12), d)),
    s22: safeG(C.add(sb.s22, C.div(C.mul(C.mul(sb.s21, sa.s22), sb.s12), d)))
  };
}

// Exact singularity-free 2-port Kurokawa power-wave renormalization (S0 at real Rref -> Sp at complex ZS, ZL)
// Sp = R0^(-1/2) [(Rref*I - Z0*) + (Rref*I + Z0*) S0] [(Rref*I + Z0) + (Rref*I - Z0) S0]^(-1) R0^(1/2)
export function renormS2P(s0, Rref, ZS, ZL) {
  const R = Math.max(1e-3, Rref || 50);
  const RS = Math.max(0, ZS.re);
  const RL = Math.max(0, ZL.re);

  // Compute exact input/output impedances seen through S0 without ABCD inversion (handles S21=0 or S12=0 cleanly)
  const gL0 = zToG(ZL, R);
  const gS0 = zToG(ZS, R);
  const gIn0 = C.add(s0.s11, C.div(C.mul(C.mul(s0.s12, s0.s21), gL0), C.sub(C.c(1), C.mul(s0.s22, gL0))));
  const gOut0 = C.add(s0.s22, C.div(C.mul(C.mul(s0.s12, s0.s21), gS0), C.sub(C.c(1), C.mul(s0.s11, gS0))));
  const Zin = gToZ(gIn0, R);
  const Zout = gToZ(gOut0, R);

  // Purely reactive port termination guard (Re(Z_0i) <= 0 => zero available real power, R_0^(-1/2) undefined)
  if (RS <= 1e-9 || RL <= 1e-9) {
    const s11 = RS > 1e-9
      ? C.snapPassiveG(C.div(C.sub(Zin, C.conj(ZS)), C.add(Zin, ZS)))
      : C.snapPassiveG(gIn0);
    const s22 = RL > 1e-9
      ? C.snapPassiveG(C.div(C.sub(Zout, C.conj(ZL)), C.add(Zout, ZL)))
      : C.snapPassiveG(gOut0);
    return { s11, s21: C.c(0, 0), s12: C.c(0, 0), s22, Zin, Zout };
  }

  const ZSConj = C.conj(ZS);
  const ZLConj = C.conj(ZL);
  const rC = C.c(R, 0);

  const a1m = C.sub(rC, ZSConj);
  const a1p = C.add(rC, ZSConj);
  const a2m = C.sub(rC, ZLConj);
  const a2p = C.add(rC, ZLConj);

  const b1p = C.add(rC, ZS);
  const b1m = C.sub(rC, ZS);
  const b2p = C.add(rC, ZL);
  const b2m = C.sub(rC, ZL);

  const A11 = C.add(a1m, C.mul(a1p, s0.s11));
  const A12 = C.mul(a1p, s0.s12);
  const A21 = C.mul(a2p, s0.s21);
  const A22 = C.add(a2m, C.mul(a2p, s0.s22));

  const B11 = C.add(b1p, C.mul(b1m, s0.s11));
  const B12 = C.mul(b1m, s0.s12);
  const B21 = C.mul(b2m, s0.s21);
  const B22 = C.add(b2p, C.mul(b2m, s0.s22));

  const detB = C.sub(C.mul(B11, B22), C.mul(B12, B21));
  const M11 = C.div(C.sub(C.mul(A11, B22), C.mul(A12, B21)), detB);
  const M12 = C.div(C.sub(C.mul(A12, B11), C.mul(A11, B12)), detB);
  const M21 = C.div(C.sub(C.mul(A21, B22), C.mul(A22, B21)), detB);
  const M22 = C.div(C.sub(C.mul(A22, B11), C.mul(A21, B12)), detB);

  const k12 = Math.sqrt(RL / RS);
  const k21 = Math.sqrt(RS / RL);

  return {
    s11: C.snapPassiveG(M11),
    s12: C.scale(M12, k12),
    s21: C.scale(M21, k21),
    s22: C.snapPassiveG(M22),
    Zin,
    Zout
  };
}

export function s2pToABCD(s, R0) {
  const one = C.c(1);
  let d = C.scale(s.s21, 2);
  // Guard zero-transmission (isolated) 2-ports with tiny epsilon so S11/S22 are preserved instead of collapsing to thru
  if (C.abs(d) < 1e-15) d = C.c(2e-15, 0);
  const A = C.div(C.add(C.mul(C.add(one, s.s11), C.sub(one, s.s22)), C.mul(s.s12, s.s21)), d);
  const B = C.scale(C.div(C.sub(C.mul(C.add(one, s.s11), C.add(one, s.s22)), C.mul(s.s12, s.s21)), d), R0);
  const Cv = C.scale(C.div(C.sub(C.mul(C.sub(one, s.s11), C.sub(one, s.s22)), C.mul(s.s12, s.s21)), d), 1 / R0);
  const D = C.div(C.add(C.mul(C.sub(one, s.s11), C.add(one, s.s22)), C.mul(s.s12, s.s21)), d);
  return [A, B, Cv, D];
}

export function abcdToS2P(m, Z0) {
  const [A, B, Cv, D] = m;
  const BZ = C.scale(B, 1 / Z0);
  const CZ = C.scale(Cv, Z0);
  const den = C.add(C.add(A, BZ), C.add(CZ, D));
  return {
    s11: C.div(C.sub(C.add(A, BZ), C.add(CZ, D)), den),
    s21: C.div(C.c(2), den),
    s12: C.div(C.scale(C.sub(C.mul(A, D), C.mul(B, Cv)), 2), den),
    s22: C.div(C.sub(C.add(C.sub(D, A), BZ), CZ), den)
  };
}

// Generalized 2-port Kurokawa power-wave S-parameters for arbitrary complex port impedances Z_S & Z_L
// Reference: K. Kurokawa (IEEE Trans. MTT, 1965) & D. A. Frickey (IEEE Trans. MTT, Vol. 42, No. 2, 1994, Table I)
export function abcdToPortS2P(m, ZS, ZL, Z0 = 50) {
  const [A, B, Cv, D] = m;
  const RS = Math.max(0, ZS.re);
  const RL = Math.max(0, ZL.re);
  const ZSConj = C.conj(ZS);
  const ZLConj = C.conj(ZL);

  const Zin = C.div(C.add(C.mul(A, ZL), B), C.add(C.mul(Cv, ZL), D));
  const Zout = C.div(C.add(C.mul(D, ZS), B), C.add(C.mul(Cv, ZS), A));

  // Purely reactive termination fallback (R_L <= 0 or R_S <= 0 -> zero real transducer power)
  if (RS <= 1e-9 || RL <= 1e-9) {
    const s11 = RS > 1e-9
      ? C.snapPassiveG(C.div(C.sub(Zin, ZSConj), C.add(Zin, ZS)))
      : zToG(Zin, Z0);
    const s22 = RL > 1e-9
      ? C.snapPassiveG(C.div(C.sub(Zout, ZLConj), C.add(Zout, ZL)))
      : zToG(Zout, Z0);
    return { s11, s21: C.c(0, 0), s12: C.c(0, 0), s22, Zin, Zout };
  }

  // Δ = A*Z_L + B + C*Z_S*Z_L + D*Z_S
  const AZL = C.mul(A, ZL);
  const CZSZL = C.mul(Cv, C.mul(ZS, ZL));
  const DZS = C.mul(D, ZS);
  const den = C.add(C.add(AZL, B), C.add(CZSZL, DZS));

  const scale2 = 2 * Math.sqrt(RS * RL);
  const detM = C.sub(C.mul(A, D), C.mul(B, Cv));

  const num11 = C.sub(C.add(AZL, B), C.add(C.mul(Cv, C.mul(ZSConj, ZL)), C.mul(D, ZSConj)));
  const num22 = C.add(C.sub(B, C.mul(A, ZLConj)), C.sub(DZS, C.mul(Cv, C.mul(ZS, ZLConj))));

  return {
    s11: C.snapPassiveG(C.div(num11, den)),
    s21: C.div(C.c(scale2, 0), den),
    s12: C.div(C.scale(detM, scale2), den),
    s22: C.snapPassiveG(C.div(num22, den)),
    Zin,
    Zout
  };
}

export function isShunt(c) {
  if (c.type === 'subgroup') return c.mount === 'shunt';
  if (c.type === 'shuntGroup') return true;
  if (c.type === 'seriesGroup') return false;
  if (c.type === 'touchstone') return Boolean(c.tsData && c.tsData.ports === 1 && (c.s1pMode === 'shunt' || c.s1pMode === 'load'));
  return ['parR', 'parL', 'parC', 'openShuntStub', 'shortShuntStub'].includes(c.type);
}

export function getTLParams(c, fHz, f0Hz) {
  const r = fHz / f0Hz;
  if (c.type === 'qwave') {
    // Loss specified in dB at f0; scales proportionally with electrical length (0 dB at DC)
    return { theta: (Math.PI / 2) * r, alphaNp: ((c.loss || 0) * r) / DB_PER_NP, degF0: 90 };
  }
  if (c.lenMode === 'phys') {
    const lm = physToM(c.physLen || 0, c.physUnit || 'mm');
    const vf = 1 / Math.sqrt(Math.max(1, c.erEff || 1));
    const lamF = (C0 * vf) / fHz;
    const lamF0 = (C0 * vf) / f0Hz;
    // Physical mode loss α specified in dB/m
    return { theta: (lm / lamF) * 2 * Math.PI, alphaNp: ((c.loss || 0) * lm) / DB_PER_NP, degF0: (lm / lamF0) * 360 };
  }
  const deg = c.lenUnit === 'lam' ? c.val * 360 : c.val;
  const theta = (deg * Math.PI / 180) * r;
  // Electrical mode loss α specified in dB/λ
  return { theta, alphaNp: ((c.loss || 0) * (theta / (2 * Math.PI))) / DB_PER_NP, degF0: deg };
}

export function lumpedZ(c, fHz) {
  const w = 2 * Math.PI * Math.max(1e-3, fHz);
  const t = c.kind || c.type;
  if (t === 'serR' || t === 'parR' || t === 'R') {
    let Z = C.c(Math.max(1e-9, c.val * (c.unit || 1)), w * (c.lp || 0) * 1e-9);
    if (c.cp > 0) Z = C.div(C.c(1), C.add(C.div(C.c(1), Z), C.c(0, w * c.cp * 1e-12)));
    return Z;
  }
  if (t === 'serL' || t === 'parL' || t === 'L') {
    const L = Math.max(1e-18, c.val * (c.unit || 1e-9));
    // Industry-standard constant-Q inductor model (R_Q(ω) = ωL / Q) + frequency-independent ohmic ESR
    const R = (c.q > 0 ? (w * L) / c.q : 0) + (c.esr || 0);
    const Zs = C.c(R, w * L);
    if (c.srf > 0) {
      const wS = 2 * Math.PI * c.srf * 1e6;
      return C.div(C.c(1), C.add(C.div(C.c(1), Zs), C.c(0, w / (wS * wS * L))));
    }
    return Zs;
  }
  if (t === 'serC' || t === 'parC' || t === 'C') {
    const Cap = Math.max(1e-21, c.val * (c.unit || 1e-12));
    // Dielectric loss tangent tan(δ) = 1/Q -> R_Q(ω) = 1 / (ωCQ) + frequency-independent ohmic ESR
    const R = (c.q > 0 ? 1 / (w * Cap * c.q) : 0) + (c.esr || 0);
    return C.c(R, -1 / (w * Cap) + w * (c.esl || 0) * 1e-9);
  }
  return C.c(0);
}

export function stageBranchImpedance(c, fHz, f0Hz) {
  let els = [];
  let gType = 'series';
  if (c.type === 'subgroup') {
    els = (c.elements || []).filter(el => el.enabled !== false);
    gType = c.groupType === 'parallel' ? 'parallel' : 'series';
  } else if (c.type === 'shuntGroup') {
    els = (c.children || []).filter(el => el.enabled !== false);
    gType = 'series';
  } else if (c.type === 'seriesGroup') {
    els = (c.children || []).filter(el => el.enabled !== false);
    gType = 'parallel';
  }
  if (!els.length) return null;

  if (gType === 'parallel') {
    let Y = C.c(0, 0);
    for (const el of els) Y = C.add(Y, C.div(C.c(1), lumpedZ(el, fHz, f0Hz)));
    const Z = C.abs(Y) < 1e-18 ? C.c(1e12, 0) : C.div(C.c(1), Y);
    return { Z, Y };
  }
  let Z = C.c(0, 0);
  for (const el of els) Z = C.add(Z, lumpedZ(el, fHz, f0Hz));
  const Y = C.abs(Z) < 1e-18 ? C.c(1e12, 0) : C.div(C.c(1), Z);
  return { Z, Y };
}

function rotPhaseRad(z, rad) {
  if (!z || Math.abs(rad) < 1e-12) return z;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  return { re: z.re * cs - z.im * sn, im: z.re * sn + z.im * cs };
}

const C0_MM_PER_PS = 0.299792458; // speed of light in vacuum (mm/ps)

export function portExtPsToDisplay(ps, mode = 'ps', er = 1, f0Hz = 1e9) {
  const t = Number(ps) || 0;
  if (mode === 'mm') {
    const sqEr = Math.sqrt(Math.max(1, Number(er) || 1));
    return (t * C0_MM_PER_PS) / sqEr;
  }
  if (mode === 'deg') {
    const f = Math.max(1, Number(f0Hz) || 1e9);
    return t * 1e-12 * f * 360;
  }
  return t;
}

export function portExtDisplayToPs(val, mode = 'ps', er = 1, f0Hz = 1e9) {
  const v = Number(val) || 0;
  if (mode === 'mm') {
    const sqEr = Math.sqrt(Math.max(1, Number(er) || 1));
    return (v * sqEr) / C0_MM_PER_PS;
  }
  if (mode === 'deg') {
    const f = Math.max(1, Number(f0Hz) || 1e9);
    return (v / (360 * f)) * 1e12;
  }
  return v;
}

export function evalPortExtLossLin(lossDbAtF0, fHz, f0Hz = 1e9) {
  const l0 = Number(lossDbAtF0) || 0;
  if (l0 === 0) return 1;
  const fRef = Math.max(1, Number(f0Hz) || 1e9);
  const f = Math.max(0, Number(fHz) || 0);
  const alphaDb = Math.max(-40, Math.min(40, l0 * Math.sqrt(f / fRef)));
  return Math.pow(10, alphaDb / 20);
}

export function estimateAutoPortExtPs(tsData, portIdx = 1) {
  if (!tsData || !Array.isArray(tsData.data) || tsData.data.length < 2) return null;
  const useS22 = portIdx === 2 && tsData.ports === 2;
  const pts = [];
  for (const row of tsData.data) {
    if (!row || !Number.isFinite(row.f)) continue;
    const z = useS22 ? row.s22 : row.s11;
    if (!z || !Number.isFinite(z.re) || !Number.isFinite(z.im)) continue;
    if (Math.hypot(z.re, z.im) < 1e-3) continue;
    pts.push({ f: row.f, ph: Math.atan2(z.im, z.re) });
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.f - b.f);
  // Unwrap phase across frequency
  const uPh = [pts[0].ph];
  for (let i = 1; i < pts.length; i++) {
    let d = pts[i].ph - pts[i - 1].ph;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    uPh.push(uPh[i - 1] + d);
  }
  let sumF = 0, sumP = 0;
  for (let i = 0; i < pts.length; i++) {
    sumF += pts[i].f;
    sumP += uPh[i];
  }
  const meanF = sumF / pts.length;
  const meanP = sumP / pts.length;
  let num = 0, den = 0;
  for (let i = 0; i < pts.length; i++) {
    const df = pts[i].f - meanF;
    num += df * (uPh[i] - meanP);
    den += df * df;
  }
  if (den <= 0) return null;
  const slope = num / den; // rad / Hz
  const tauPs = -(slope / (4 * Math.PI)) * 1e12;
  if (!Number.isFinite(tauPs)) return null;
  return Math.max(-50000, Math.min(50000, Math.round(tauPs * 100) / 100));
}

function scaleComplex(z, k) {
  if (!z || Math.abs(k - 1) < 1e-12) return z;
  return { re: z.re * k, im: z.im * k };
}

export function evalTouchstonePt(c, fHz, interpTSFn, f0Hz = 1e9) {
  if (!c || !c.tsData || !interpTSFn) return null;
  const raw = interpTSFn(c.tsData, fHz);
  if (!raw) return null;
  let pt = (c.flipped && c.tsData.ports === 2)
    ? { s11: raw.s22, s22: raw.s11, s21: raw.s12, s12: raw.s21 }
    : raw;
  // Port extension / de-embedding: +ps moves reference plane inward toward DUT (removes fixture delay)
  // Optional loss compensation: +dB @ f0 removes skin-effect fixture loss α(f) = L0·√(f/f0)
  const ext1Ps = Number(c.portExt1Ps) || 0;
  const ext2Ps = Number(c.portExt2Ps) || 0;
  const loss1Db = Number(c.portExtLoss1) || 0;
  const loss2Db = Number(c.portExtLoss2) || 0;
  const hasAny = ext1Ps !== 0 || loss1Db !== 0 || (c.tsData.ports === 2 && (ext2Ps !== 0 || loss2Db !== 0));
  if (hasAny) {
    const t1 = ext1Ps * 1e-12;
    const t2 = ext2Ps * 1e-12;
    const w = 2 * Math.PI * fHz;
    const k1 = evalPortExtLossLin(loss1Db, fHz, f0Hz);
    const k2 = evalPortExtLossLin(loss2Db, fHz, f0Hz);
    if (c.tsData.ports === 1) {
      pt = { f: fHz, s11: scaleComplex(rotPhaseRad(pt.s11, w * 2 * t1), k1 * k1) };
    } else {
      pt = {
        f: fHz,
        s11: scaleComplex(rotPhaseRad(pt.s11, w * 2 * t1), k1 * k1),
        s22: scaleComplex(rotPhaseRad(pt.s22, w * 2 * t2), k2 * k2),
        s21: scaleComplex(rotPhaseRad(pt.s21, w * (t1 + t2)), k1 * k2),
        s12: scaleComplex(rotPhaseRad(pt.s12, w * (t1 + t2)), k1 * k2)
      };
    }
  }
  return pt;
}

// Evaluate active/non-linear RF Amplifier 2-port S-parameters (in system Z0)
// Supports small-signal gain (val in dB), reverse isolation (s12Db), S11/S22 (dB & deg),
// 1-pole high-frequency roll-off (f3dbMHz), delay (delayPs), and Rapp p=2 gain compression (pinDbm / op1dbDbm / amPmDeg)
export function evalAmpS2P(c, fHz, f0Hz = 1e9, ignoreNonLinear = false) {
  const gainDb = Number.isFinite(Number(c.val)) ? Number(c.val) : 15;
  const s12Db = Number.isFinite(Number(c.s12Db)) ? Number(c.s12Db) : -30;
  const s11Db = Number.isFinite(Number(c.s11Db)) ? Number(c.s11Db) : -15;
  const s11Deg = Number.isFinite(Number(c.s11Deg)) ? Number(c.s11Deg) : 0;
  const s22Db = Number.isFinite(Number(c.s22Db)) ? Number(c.s22Db) : -15;
  const s22Deg = Number.isFinite(Number(c.s22Deg)) ? Number(c.s22Deg) : 0;
  const basePhaseDeg = Number.isFinite(Number(c.phaseDeg)) ? Number(c.phaseDeg) : 0;
  const delayPs = Number.isFinite(Number(c.delayPs)) ? Number(c.delayPs) : 0;
  const f3dbMHz = Number(c.f3dbMHz) > 0 ? Number(c.f3dbMHz) : 0;

  let s21Mag = Math.pow(10, gainDb / 20);
  let s21Rad = (basePhaseDeg * Math.PI) / 180 - 2 * Math.PI * Math.max(0, fHz) * delayPs * 1e-12;

  if (f3dbMHz > 0) {
    const ratio = Math.max(0, fHz) / (f3dbMHz * 1e6);
    s21Mag /= Math.sqrt(1 + ratio * ratio);
    s21Rad -= Math.atan(ratio);
  }

  let compDb = 0;
  let poutDbm = null;
  if (!ignoreNonLinear && c.nlEnabled && Number.isFinite(Number(c.op1dbDbm)) && Number.isFinite(Number(c.pinDbm))) {
    const pinDbm = Number(c.pinDbm);
    const op1dbDbm = Number(c.op1dbDbm);
    const gLinPow = Math.max(1e-12, s21Mag * s21Mag);
    const pInMw = Math.pow(10, pinDbm / 10);
    const p1dBOutMw = Math.pow(10, op1dbDbm / 10);
    const g1 = Math.pow(10, -0.1); // 10^(-1/10) = 0.7943282347...
    const pSatMw = p1dBOutMw / Math.sqrt(1 - g1 * g1);
    const pLinOutMw = pInMw * gLinPow;
    const ratio2 = Math.pow(pLinOutMw / Math.max(1e-18, pSatMw), 2);
    const compPowFactor = 1 / Math.sqrt(1 + ratio2);
    s21Mag *= Math.sqrt(compPowFactor);
    compDb = -10 * Math.log10(Math.max(1e-12, compPowFactor));
    poutDbm = 10 * Math.log10(Math.max(1e-18, pLinOutMw * compPowFactor));
    const amPm = Number.isFinite(Number(c.amPmDeg)) ? Number(c.amPmDeg) : 0;
    if (amPm !== 0) s21Rad += ((amPm * compDb) * Math.PI) / 180;
  }

  const dbDeg = (db, deg) => {
    if (db <= -120) return C.c(0, 0);
    const m = Math.pow(10, db / 20);
    const r = (deg * Math.PI) / 180;
    return C.c(m * Math.cos(r), m * Math.sin(r));
  };

  const s11 = dbDeg(s11Db, s11Deg);
  const s22 = dbDeg(s22Db, s22Deg);
  const s12 = dbDeg(s12Db, 0);
  const s21 = C.c(s21Mag * Math.cos(s21Rad), s21Mag * Math.sin(s21Rad));
  if (c._reverse) {
    return { s11: s22, s21: s12, s12: s21, s22: s11, compDb, compressionDb: compDb, poutDbm };
  }
  return { s11, s21, s12, s22, compDb, compressionDb: compDb, poutDbm };
}

export function isRfBlock2P(type) {
  return type === 'amp' || type === 'atten' || type === 'mutualL';
}

export function evalAttenS2P(c) {
  const attDb = Math.max(0, Number.isFinite(Number(c.val)) ? Number(c.val) : 3);
  const t = Math.pow(10, -attDb / 20);
  const rlDb = Number(c.rlDb) || 0;
  const r = rlDb > 0 ? (rlDb >= 120 ? 0 : Math.pow(10, -rlDb / 20)) : 0;
  return { s11: C.c(r, 0), s21: C.c(t, 0), s12: C.c(t, 0), s22: C.c(r, 0) };
}

export function evalMutualLS2P(c, fHz, Z0 = 50) {
  const w = 2 * Math.PI * Math.max(1e-3, fHz);
  const zRef = Math.max(1e-3, Number(Z0) || 50);
  const L1 = Math.max(1e-15, (Number(c.val) || 10) * (Number(c.unit) || 1e-9));
  const L2 = Math.max(1e-15, (Number(c.l2) || 10) * (Number(c.l2Unit) || 1e-9));
  const kRaw = Number.isFinite(Number(c.k)) ? Number(c.k) : 0.7;
  const k = Math.max(0, Math.min(0.999, kRaw));
  const M = (c.dotInvert ? -1 : 1) * k * Math.sqrt(L1 * L2);
  const z11 = C.c(0, w * L1);
  const z22 = C.c(0, w * L2);
  const z12 = C.c(0, w * M);
  const z0C = C.c(zRef, 0);
  const z11p = C.add(z11, z0C);
  const z22p = C.add(z22, z0C);
  const z11m = C.sub(z11, z0C);
  const z22m = C.sub(z22, z0C);
  const z12sq = C.mul(z12, z12);
  let den = C.sub(C.mul(z11p, z22p), z12sq);
  if (C.abs(den) < 1e-18) den = C.c(1e-18, 0);
  const s11 = C.div(C.sub(C.mul(z11m, z22p), z12sq), den);
  const s22 = C.div(C.sub(C.mul(z11p, z22m), z12sq), den);
  const s21 = C.div(C.mul(z12, C.c(2 * zRef, 0)), den);
  const s12 = s21;
  if (c._reverse) return { s11: s22, s21: s12, s12: s21, s22: s11 };
  return { s11, s21, s12, s22 };
}

export function evalRfBlockS2P(c, fHz, f0Hz = 1e9, Z0 = 50, ignoreNonLinear = false) {
  if (c.type === 'amp') return evalAmpS2P(c, fHz, f0Hz, ignoreNonLinear);
  if (c.type === 'atten') return evalAttenS2P(c);
  if (c.type === 'mutualL') return evalMutualLS2P(c, fHz, Z0);
  return { s11: C.c(0), s21: C.c(1), s12: C.c(1), s22: C.c(0) };
}

export function compABCD(c, fHz, f0Hz, interpTSFn, Z0 = 50) {
  const w = 2 * Math.PI * Math.max(1e-3, fHz);
  if (['serR', 'serL', 'serC'].includes(c.type)) return [C.c(1), lumpedZ(c, fHz, f0Hz), C.c(0), C.c(1)];
  if (['parR', 'parL', 'parC'].includes(c.type)) return [C.c(1), C.c(0), C.div(C.c(1), lumpedZ(c, fHz, f0Hz)), C.c(1)];
  if (c.type === 'subgroup' || c.type === 'shuntGroup' || c.type === 'seriesGroup') {
    const br = stageBranchImpedance(c, fHz, f0Hz);
    if (!br) return M.eye();
    return isShunt(c) ? [C.c(1), C.c(0), br.Y, C.c(1)] : [C.c(1), br.Z, C.c(0), C.c(1)];
  }
  if (c.type === 'seriesTL' || c.type === 'qwave') {
    const Zt = Math.max(0.1, c.type === 'qwave' ? c.val : c.ztl);
    const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
    const gl = C.c(alphaNp, theta);
    const ch = C.cosh(gl);
    const sh = C.sinh(gl);
    return [ch, C.scale(sh, Zt), C.scale(sh, 1 / Zt), ch];
  }
  if (c.type === 'openShuntStub' || c.type === 'shortShuntStub') {
    const Zt = Math.max(0.1, c.ztl);
    const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
    const gl = C.c(alphaNp, theta);
    const Y = c.type === 'openShuntStub' ? C.scale(C.tanh(gl), 1 / Zt) : C.scale(C.coth(gl), 1 / Zt);
    return [C.c(1), C.c(0), Y, C.c(1)];
  }
  if (c.type === 'openSeriesStub' || c.type === 'shortSeriesStub') {
    const Zt = Math.max(0.1, c.ztl);
    const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
    const gl = C.c(alphaNp, theta);
    const Z = c.type === 'shortSeriesStub' ? C.scale(C.tanh(gl), Zt) : C.scale(C.coth(gl), Zt);
    return [C.c(1), Z, C.c(0), C.c(1)];
  }
  if (c.type === 'transformer') {
    const n = Math.max(0.05, c.val);
    let m = [C.c(n), C.c(0), C.c(0), C.c(1 / n)];
    // Passive, reciprocal (det = 1, S12 = S21) dissipative loss pad matched to primary Z0
    if (c.ilDb > 0) {
      const alpha = c.ilDb / DB_PER_NP;
      const ch = Math.cosh(alpha);
      const sh = Math.sinh(alpha);
      const zRef = Math.max(1, Z0 || 50);
      m = M.mul([C.c(ch), C.c(zRef * sh), C.c(sh / zRef), C.c(ch)], m);
    }
    if (c.lm > 0) m = M.mul([C.c(1), C.c(0), C.div(C.c(1), C.c(0, w * c.lm * 1e-9)), C.c(1)], m);
    return m;
  }
  if (isRfBlock2P(c.type)) {
    return s2pToABCD(evalRfBlockS2P(c, fHz, f0Hz, Z0), Z0);
  }
  if (c.type === 'touchstone' && c.tsData && interpTSFn) {
    const pt = evalTouchstonePt(c, fHz, interpTSFn, f0Hz);
    if (!pt) return M.eye();
    if (c.tsData.ports === 1) {
      const Z1 = gToZ(pt.s11, c.tsData.rRef || Z0);
      return isShunt(c) ? [C.c(1), C.c(0), C.div(C.c(1), Z1), C.c(1)] : [C.c(1), Z1, C.c(0), C.c(1)];
    }
    return s2pToABCD(pt, c.tsData.rRef || Z0);
  }
  return M.eye();
}

export function getLoadZ(state, fHz, interpTSFn = null) {
  if (state.loadMode === 's1p' && state.loadS1P && state.loadS1P.tsData && interpTSFn) {
    const ts = state.loadS1P.tsData;
    const f0 = Math.max(1e-3, (state.f0Val || 1) * (state.f0Unit || 1e9));
    const p = evalTouchstonePt(state.loadS1P, fHz, interpTSFn, f0);
    if (p && p.s11) return gToZ(p.s11, ts.rRef || state.Z0 || 50);
  }
  return state.ZL;
}

// Resolves any inline 1-port .s1p 'load' termination block in the ladder
function stripParasiticsIfNeeded(list, st) {
  if (!st || !st._ignoreParasitics) return list;
  return list.map(c => {
    if (!c) return c;
    const out = { ...c, q: 0, esr: 0, esl: 0, lp: 0, cp: 0, srf: 0, nlEnabled: false, f3dbMHz: 0, delayPs: 0, loss: 0, ilDb: 0, lm: 0 };
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      out.elements = c.elements.map(e => ({ ...e, q: 0, esr: 0, esl: 0, lp: 0, cp: 0, srf: 0 }));
    }
    return out;
  });
}

function resolveEffectiveCascade(comps, state, fHz, interpTSFn = null) {
  const enabled = stripParasiticsIfNeeded((comps || []).filter(x => x.enabled), state);
  let lastLoadIdx = -1;
  for (let i = 0; i < enabled.length; i++) {
    const c = enabled[i];
    if (c.type === 'touchstone' && c.tsData && c.tsData.ports === 1 && c.s1pMode === 'load') {
      lastLoadIdx = i;
    }
  }
  if (lastLoadIdx === -1) {
    return { activeStages: enabled, effZL: getLoadZ(state, fHz, interpTSFn), hasInlineLoad: false };
  }
  const loadComp = enabled[lastLoadIdx];
  let effZL = getLoadZ(state, fHz, interpTSFn);
  if (interpTSFn && loadComp.tsData) {
    const f0 = Math.max(1e-3, (state.f0Val || 1) * (state.f0Unit || 1e9));
    const pt = evalTouchstonePt(loadComp, fHz, interpTSFn, f0);
    if (pt && pt.s11) effZL = gToZ(pt.s11, loadComp.tsData.rRef || state.Z0 || 50);
  }
  return { activeStages: enabled.slice(lastLoadIdx + 1), effZL, hasInlineLoad: true };
}

export function evalStep(c, g0, fHz, f0Hz, Z0, steps = 72, interpTSFn = null) {
  const pts = [];
  const Zp = gToZ(g0, Z0);
  const Yp = gToY(g0, Z0);
  const subBr = (c.type === 'subgroup' || c.type === 'shuntGroup' || c.type === 'seriesGroup')
    ? stageBranchImpedance(c, fHz, f0Hz)
    : null;
  const isTsLoad = c.type === 'touchstone' && c.tsData && c.tsData.ports === 1 && c.s1pMode === 'load';
  let gLoadEnd = g0;
  if (isTsLoad && interpTSFn) {
    const pt = evalTouchstonePt(c, fHz, interpTSFn, f0Hz);
    if (pt && pt.s11) gLoadEnd = zToG(gToZ(pt.s11, c.tsData.rRef || Z0), Z0);
  }
  const isTs2P = c.type === 'touchstone' && c.tsData && c.tsData.ports === 2 && interpTSFn;
  const isAmp2P = isRfBlock2P(c.type);
  let gTs2PEnd = g0;
  if (isTs2P || isAmp2P) {
    const pt = isAmp2P ? evalRfBlockS2P(c, fHz, f0Hz, Z0) : evalTouchstonePt(c, fHz, interpTSFn, f0Hz);
    if (pt) {
      // Exact Pozar Eq. (4.41a) 2-port S-parameter input reflection (works even when unilateral S12=0 or isolated S21=0!)
      const rRef = isAmp2P ? Z0 : (c.tsData.rRef || Z0);
      const gLRef = C.div(C.sub(Zp, C.c(rRef)), C.add(Zp, C.c(rRef)));
      const num = C.mul(C.mul(pt.s12, pt.s21), gLRef);
      let den = C.sub(C.c(1), C.mul(pt.s22, gLRef));
      if (C.abs(den) < 1e-12) den = C.c(1e-12, 0);
      const gInRef = C.add(pt.s11, C.div(num, den));
      gTs2PEnd = Math.abs(rRef - Z0) < 1e-6 ? C.snapPassiveG(gInRef) : zToG(gToZ(gInRef, rRef), Z0);
    }
  }

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let g = g0;
    if (isTsLoad) {
      g = C.c(g0.re + (gLoadEnd.re - g0.re) * t, g0.im + (gLoadEnd.im - g0.im) * t);
    } else if (isTs2P || isAmp2P) {
      g = C.c(g0.re + (gTs2PEnd.re - g0.re) * t, g0.im + (gTs2PEnd.im - g0.im) * t);
    } else if (['serR', 'serL', 'serC'].includes(c.type)) {
      g = zToG(C.add(Zp, C.scale(lumpedZ(c, fHz, f0Hz), t)), Z0);
    } else if (['parR', 'parL', 'parC'].includes(c.type)) {
      g = yToG(C.add(Yp, C.scale(C.div(C.c(1), lumpedZ(c, fHz, f0Hz)), t)), Z0);
    } else if (c.type === 'subgroup' || c.type === 'shuntGroup' || c.type === 'seriesGroup') {
      if (!subBr) g = g0;
      else if (isShunt(c)) g = yToG(C.add(Yp, C.scale(subBr.Y, t)), Z0);
      else g = zToG(C.add(Zp, C.scale(subBr.Z, t)), Z0);
    } else if (c.type === 'seriesTL' || c.type === 'qwave') {
      const Zt = Math.max(0.1, c.type === 'qwave' ? c.val : c.ztl);
      const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
      const gl = C.c(t * alphaNp, t * theta);
      const ch = C.cosh(gl);
      const sh = C.sinh(gl);
      g = zToG(C.scale(C.div(C.add(C.mul(Zp, ch), C.scale(sh, Zt)), C.add(C.scale(ch, Zt), C.mul(Zp, sh))), Zt), Z0);
    } else if (c.type === 'openShuntStub') {
      const Zt = Math.max(0.1, c.ztl);
      const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
      const gl = C.c(t * alphaNp, t * theta);
      g = yToG(C.add(Yp, C.scale(C.tanh(gl), 1 / Zt)), Z0);
    } else if (c.type === 'shortShuntStub') {
      const Zt = Math.max(0.1, c.ztl);
      const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
      const gl = C.c(alphaNp, theta);
      g = yToG(C.add(Yp, C.scale(C.scale(C.coth(gl), 1 / Zt), t)), Z0);
    } else if (c.type === 'shortSeriesStub') {
      const Zt = Math.max(0.1, c.ztl);
      const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
      const gl = C.c(t * alphaNp, t * theta);
      g = zToG(C.add(Zp, C.scale(C.tanh(gl), Zt)), Z0);
    } else if (c.type === 'openSeriesStub') {
      const Zt = Math.max(0.1, c.ztl);
      const { theta, alphaNp } = getTLParams(c, fHz, f0Hz);
      const gl = C.c(alphaNp, theta);
      g = zToG(C.add(Zp, C.scale(C.scale(C.coth(gl), Zt), t)), Z0);
    } else if (c.type === 'transformer') {
      const w = 2 * Math.PI * Math.max(1, fHz);
      const nt = Math.pow(Math.max(0.05, c.val), t);
      let m = [C.c(nt), C.c(0), C.c(0), C.c(1 / nt)];
      if (c.ilDb > 0) {
        const alpha = (t * c.ilDb) / DB_PER_NP;
        const ch = Math.cosh(alpha);
        const sh = Math.sinh(alpha);
        const zRef = Math.max(1, Z0 || 50);
        m = M.mul([C.c(ch), C.c(zRef * sh), C.c(sh / zRef), C.c(ch)], m);
      }
      if (c.lm > 0) {
        m = M.mul([C.c(1), C.c(0), C.scale(C.div(C.c(1), C.c(0, w * c.lm * 1e-9)), t), C.c(1)], m);
      }
      // Port-reversed ABCD of any reciprocal 2-port swaps A and D
      const [A, B, Cv, D] = c._reverse ? [m[3], m[1], m[2], m[0]] : m;
      g = zToG(C.div(C.add(C.mul(A, Zp), B), C.add(C.mul(Cv, Zp), D)), Z0);
    } else {
      const [A, B, Cv, D] = compABCD(c, fHz, f0Hz, interpTSFn, Z0);
      const gE = zToG(C.div(C.add(C.mul(A, Zp), B), C.add(C.mul(Cv, Zp), D)), Z0);
      g = C.c(g0.re + (gE.re - g0.re) * t, g0.im + (gE.im - g0.im) * t);
    }
    pts.push(g);
  }
  return { pts, end: pts[pts.length - 1], isBlackBox: Boolean(isTs2P || isAmp2P || isTsLoad) };
}

export function computeNet(comps, state, fHz, steps = 72, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
  const ZL = getLoadZ(state, fHz, interpTSFn);
  const ZS = getSourceZ(state, fHz, interpTSFn);
  const gammaL = zToG(ZL, Z0);
  const gammaS = zToG(ZS, Z0);
  const gammaSConj = zToG(C.conj(ZS), Z0);
  let curr = gammaL;
  let maxQ = 0;
  const traces = [];
  const wireNodes = [{ idx: 0, gamma: curr, Z: gToZ(curr, Z0) }];

  const chkQ = (g) => {
    const Z = gToZ(g, Z0);
    if (Z.re > 1e-4) {
      const q = Math.abs(Z.im) / Z.re;
      if (q > maxQ) maxQ = q;
    } else if (Math.abs(Z.im) > 1e-4) {
      maxQ = Infinity;
    }
  };

  chkQ(gammaL);
  const effComps = stripParasiticsIfNeeded(comps || [], state);
  for (let ci = 0; ci < effComps.length; ci++) {
    const c = effComps[ci];
    if (!c.enabled) {
      wireNodes.push({ idx: ci + 1, gamma: curr, Z: gToZ(curr, Z0) });
      continue;
    }
    if (c.type === 'touchstone' && c.tsData && c.tsData.ports === 1 && c.s1pMode === 'load') {
      // Inline 1-port load termination resets maxQ tracking to the new termination
      maxQ = 0;
    }
    const r = evalStep(c, curr, fHz, f0Hz, Z0, steps, interpTSFn);
    if (r.isBlackBox) {
      chkQ(r.end);
    } else {
      for (let i = 1; i < r.pts.length; i++) chkQ(r.pts[i]);
    }
    traces.push({ comp: c, shunt: isShunt(c), pts: r.pts, start: curr, end: r.end });
    curr = r.end;
    wireNodes.push({ idx: ci + 1, gamma: curr, Z: gToZ(curr, Z0) });
  }
  return { gammaL, gammaS, gammaSConj, gammaIn: curr, traces, wireNodes, maxQ, ZL, ZS };
}

// Forward Source -> Load synthesis trajectory (Port 1 Z_S -> Port 2 Z_out aiming at Z_L*)
export function computeNetReverse(comps, state, fHz, steps = 72, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
  const { activeStages, effZL } = resolveEffectiveCascade(comps, state, fHz, interpTSFn);
  const ZS = getSourceZ(state, fHz, interpTSFn);
  const gammaS = zToG(ZS, Z0);
  const gammaL = zToG(effZL, Z0);
  const gammaLConj = zToG(C.conj(effZL), Z0);
  let curr = gammaS;
  const traces = [];

  for (let i = activeStages.length - 1; i >= 0; i--) {
    const c = activeStages[i];
    let stepComp = c;
    if (c.type === 'touchstone' && c.tsData && c.tsData.ports === 2) {
      stepComp = { ...c, flipped: !c.flipped };
    } else if (c.type === 'transformer' || isRfBlock2P(c.type)) {
      stepComp = { ...c, _reverse: true };
    }
    const r = evalStep(stepComp, curr, fHz, f0Hz, Z0, steps, interpTSFn);
    traces.push({ comp: c, shunt: isShunt(c), pts: r.pts, start: curr, end: r.end });
    curr = r.end;
  }
  return { gammaS, gammaL, gammaLConj, gammaOut: curr, traces, ZL: effZL, ZS };
}

export function cascadeABCD(comps, state, fHz, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
  const { activeStages } = resolveEffectiveCascade(comps, state, fHz, interpTSFn);
  let m = M.eye();
  for (const c of [...activeStages].reverse()) {
    m = M.mul(m, compABCD(c, fHz, f0Hz, interpTSFn, Z0));
  }
  return m;
}

// Singularity-free single-stage 2-port S-matrix in real reference Z0
export function compS2P(c, fHz, f0Hz, interpTSFn, Z0 = 50) {
  if (isRfBlock2P(c.type)) {
    const pt = evalRfBlockS2P(c, fHz, f0Hz, Z0);
    return { s11: pt.s11, s21: pt.s21, s12: pt.s12, s22: pt.s22 };
  }
  if (c.type === 'touchstone' && c.tsData && c.tsData.ports === 2 && interpTSFn) {
    const pt = evalTouchstonePt(c, fHz, interpTSFn, f0Hz);
    if (!pt) return { s11: C.c(0), s21: C.c(1), s12: C.c(1), s22: C.c(0) };
    const rRef = c.tsData.rRef || Z0;
    if (Math.abs(rRef - Z0) < 1e-9) return pt;
    const zReal = C.c(Z0, 0);
    const rn = renormS2P(pt, rRef, zReal, zReal);
    return { s11: rn.s11, s21: rn.s21, s12: rn.s12, s22: rn.s22 };
  }
  return abcdToS2P(compABCD(c, fHz, f0Hz, interpTSFn, Z0), Z0);
}

// Singularity-free real-Z0 cascaded 2-port S-parameters (used internally and for Touchstone .s2p export)
export function cascadeS2P(comps, state, fHz, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
  const { activeStages } = resolveEffectiveCascade(comps, state, fHz, interpTSFn);
  let s = { s11: C.c(0), s21: C.c(1), s12: C.c(1), s22: C.c(0) };
  for (let i = activeStages.length - 1; i >= 0; i--) {
    s = starS2P(s, compS2P(activeStages[i], fHz, f0Hz, interpTSFn, Z0));
  }
  return s;
}

// Generalized Kurokawa / Frickey 2-port power-wave S-parameters between actual Z_S(f) and Z_L(f)
// Strictly separates internal real-Z0 cascade (S0) from external complex port renormalization (Sp)
export function calcPortS2P(comps, state, fHz, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const { activeStages, effZL, hasInlineLoad } = resolveEffectiveCascade(comps, state, fHz, interpTSFn);
  const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
  let s0 = { s11: C.c(0), s21: C.c(1), s12: C.c(1), s22: C.c(0) };
  for (let i = activeStages.length - 1; i >= 0; i--) {
    s0 = starS2P(s0, compS2P(activeStages[i], fHz, f0Hz, interpTSFn, Z0));
  }
  const ZS = getSourceZ(state, fHz, interpTSFn);
  const sp = renormS2P(s0, Z0, ZS, effZL);
  if (hasInlineLoad) {
    // An inline 1-port load termination blocks Port-2 transmission & reflection
    sp.s21 = C.c(0, 0);
    sp.s12 = C.c(0, 0);
    sp.s22 = C.c(0, 0);
  }
  return { ...sp, s0, effZL, effZS: ZS, isOnePort: hasInlineLoad };
}

export function isOnePortNetwork(comps) {
  return Boolean((comps || []).some(c => c && c.enabled !== false && c.type === 'touchstone' && c.tsData && c.tsData.ports === 1 && c.s1pMode === 'load'));
}

export function buildPlotFreqGrid(comps, stObj, fS, fE, userPts = 81) {
  const nPts = Math.max(2, Math.min(10001, Math.round(Number(userPts) || 81)));
  const lo = Math.max(1e-3, Number(fS) || 1e-3);
  const hi = Math.max(lo, Number(fE) || lo);
  const enabledComps = (comps || []).filter(c => c && c.enabled !== false);
  const tsList = [];
  for (const c of enabledComps) {
    if (c.type === 'touchstone' && c.tsData && Array.isArray(c.tsData.data) && c.tsData.data.length) {
      tsList.push(c.tsData);
    }
  }
  const hasPortTS = Boolean(
    (stObj && stObj.sourceMode === 's1p' && stObj.sourceS1P && stObj.sourceS1P.tsData) ||
    (stObj && stObj.loadMode === 's1p' && stObj.loadS1P && stObj.loadS1P.tsData)
  );
  if (stObj && stObj.sourceMode === 's1p' && stObj.sourceS1P && stObj.sourceS1P.tsData) {
    tsList.push(stObj.sourceS1P.tsData);
  }
  if (stObj && stObj.loadMode === 's1p' && stObj.loadS1P && stObj.loadS1P.tsData) {
    tsList.push(stObj.loadS1P.tsData);
  }

  const isPureSingleTS = enabledComps.length === 1 && enabledComps[0].type === 'touchstone' && enabledComps[0].tsData && !hasPortTS;
  const span = Math.max(1e-6, hi - lo);
  const eps = Math.max(1e-6, span * 1e-9);

  if (isPureSingleTS) {
    const ts = enabledComps[0].tsData;
    const effS = Math.max(lo, ts.fMin);
    const effE = Math.min(hi, ts.fMax);
    if (effS > effE + eps) return [];
    const pts = [];
    if (effE - effS <= eps) return [effS];
    pts.push(effS);
    const d = ts.data;
    for (let i = 0; i < d.length; i++) {
      const f = d[i].f;
      if (f > effS + eps && f < effE - eps) pts.push(f);
    }
    pts.push(effE);
    // When zoomed tightly onto a few measured points, add a smooth uniform grid alongside raw points
    if (pts.length < 25) {
      for (let i = 1; i < 60; i++) {
        pts.push(effS + (i / 60) * (effE - effS));
      }
      pts.sort((a, b) => a - b);
    }
    const dedup = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i] - dedup[dedup.length - 1] > eps) dedup.push(pts[i]);
    }
    return dedup;
  }

  const out = [];
  for (let i = 0; i < nPts; i++) {
    out.push(lo + (i / (nPts - 1)) * (hi - lo));
  }
  if (!tsList.length) return out;

  for (const ts of tsList) {
    const d = ts.data;
    for (let i = 0; i < d.length; i++) {
      const f = d[i].f;
      if (f >= lo - eps && f <= hi + eps) {
        out.push(Math.max(lo, Math.min(hi, f)));
      }
    }
  }
  out.sort((a, b) => a - b);
  const dedup = [out[0]];
  for (let i = 1; i < out.length; i++) {
    if (out[i] - dedup[dedup.length - 1] > eps) dedup.push(out[i]);
  }
  return dedup;
}

// Port-2 output impedance reflection mapped to the real-Z0 Smith chart (so Smith grid reads Z_out directly)
export function computeOutputRefl(comps, state, fHz, interpTSFn = null) {
  const Z0 = Math.max(1e-3, state.Z0);
  const pS = calcPortS2P(comps, state, fHz, interpTSFn);
  return zToG(pS.Zout, Z0);
}

// Active 2-port stability & gain analysis (Rollett K / |Δ|, Edwards-Sinsky μ / μ', MSG, MAG)
export function calcActiveStability(s) {
  if (!s || !s.s11 || !s.s22 || !s.s21 || !s.s12) {
    return {
      absDelta: 0, K: Infinity, mu: Infinity, muPrime: Infinity, B1: 1,
      msgDb: null, magDb: null, gMaxDb: null, gMaxKind: 'none',
      isActive: false, isUncondStable: true, isCondUnstable: false
    };
  }
  const m11 = C.abs(s.s11);
  const m22 = C.abs(s.s22);
  const m21 = C.abs(s.s21);
  const m12 = C.abs(s.s12);
  const delta = C.sub(C.mul(s.s11, s.s22), C.mul(s.s12, s.s21));
  const absDelta = C.abs(delta);
  const m11_2 = m11 * m11;
  const m22_2 = m22 * m22;
  const d2 = absDelta * absDelta;
  const prod = m12 * m21;

  const numK = 1 - m11_2 - m22_2 + d2;
  const K = prod > 1e-12 ? (numK / (2 * prod)) : (numK >= 0 ? Infinity : -Infinity);
  const B1 = 1 + m11_2 - m22_2 - d2;

  // Edwards-Sinsky μ (load) and μ' (source): single necessary & sufficient stability test (μ > 1)
  const muDen = C.abs(C.sub(s.s22, C.mul(delta, C.conj(s.s11)))) + prod;
  const mu = muDen > 1e-12 ? ((1 - m11_2) / muDen) : (m11 < 1 ? Infinity : -Infinity);
  const muPrimeDen = C.abs(C.sub(s.s11, C.mul(delta, C.conj(s.s22)))) + prod;
  const muPrime = muPrimeDen > 1e-12 ? ((1 - m22_2) / muPrimeDen) : (m22 < 1 ? Infinity : -Infinity);

  const isActive = m21 > 1.005 || m11 > 1.005 || m22 > 1.005 || m12 > 1.005 || (m11_2 + m21 * m21 > 1.02) || (m22_2 + m12 * m12 > 1.02);
  const isUncondStable = (mu > 1 - 1e-9 && m11 < 1 && m22 < 1) || (K > 1 && absDelta < 1 && m11 < 1 && m22 < 1);
  const isCondUnstable = !isUncondStable;

  let msgDb = null;
  let magDb = null;
  let gMaxDb = null;
  let gMaxKind = 'none';
  if (m21 > 1e-9) {
    if (m12 > 1e-9) {
      const ratio = m21 / m12;
      msgDb = 10 * Math.log10(Math.max(1e-12, ratio));
      if (K >= 1 && absDelta < 1) {
        const magLin = ratio * Math.max(1e-12, K - Math.sqrt(Math.max(0, K * K - 1)));
        magDb = 10 * Math.log10(magLin);
        gMaxDb = magDb;
        gMaxKind = 'MAG';
      } else {
        gMaxDb = msgDb;
        gMaxKind = 'MSG';
      }
    } else if (m11 < 0.9999 && m22 < 0.9999) {
      // Unilateral maximum transducer gain G_TU,max
      const gtu = (m21 * m21) / ((1 - m11_2) * (1 - m22_2));
      gMaxDb = 10 * Math.log10(Math.max(1e-12, gtu));
      gMaxKind = 'GTU';
    }
  }

  return {
    delta, absDelta, K, mu, muPrime, B1,
    msgDb, magDb, gMaxDb, gMaxKind,
    isActive, isUncondStable, isCondUnstable
  };
}

// Exact Source (S11-plane) & Load (S22-plane) Stability Circles (Pozar Eq. 12.14 / 12.16)
export function calcStabilityCircles(s) {
  if (!s || !s.s11 || !s.s22 || !s.s21 || !s.s12) return { source: null, load: null };
  const m11 = C.abs(s.s11);
  const m22 = C.abs(s.s22);
  const prod = C.abs(C.mul(s.s12, s.s21));
  if (prod < 1e-9) return { source: null, load: null };
  const delta = C.sub(C.mul(s.s11, s.s22), C.mul(s.s12, s.s21));
  const d2 = C.abs(delta) * C.abs(delta);

  const mkCircle = (sSelf, sOther, mSelf, mOther) => {
    const den = mSelf * mSelf - d2;
    if (Math.abs(den) < 1e-9) return null;
    const num = C.conj(C.sub(sSelf, C.mul(delta, C.conj(sOther))));
    const center = C.scale(num, 1 / den);
    const radius = Math.abs(prod / den);
    if (!Number.isFinite(center.re) || !Number.isFinite(center.im) || !Number.isFinite(radius) || radius > 50) return null;
    // Origin (Γ = 0) is stable iff |S_other| < 1; origin is inside circle iff |center| < radius
    const centerStable = mOther < 1;
    const originInside = C.abs(center) < radius;
    const unstableInside = centerStable ? !originInside : originInside;
    return { center, radius, centerStable, unstableInside };
  };

  return {
    source: mkCircle(s.s11, s.s22, m11, m22),
    load: mkCircle(s.s22, s.s11, m22, m11)
  };
}

export function isNetworkActive(comps, state, fHz, interpTSFn = null) {
  const list = (comps || []).filter(c => c && c.enabled !== false);
  if (list.some(c => c.type === 'amp')) return true;
  if (list.some(c => c.type === 'touchstone' && c.tsData && c.tsData.isActive)) return true;
  const pS = calcPortS2P(comps, state, fHz, interpTSFn);
  return calcActiveStability(pS).isActive;
}

export function evalPointMetrics(comps, state, fHz, interpTSFn = null) {
  const net = computeNet(comps, state, fHz, 12, interpTSFn);
  const Zin = gToZ(net.gammaIn, state.Z0);
  const pS = calcPortS2P(comps, state, fHz, interpTSFn);
  const rf = pS.s11;
  const mag = C.abs(rf);
  const ang = (C.arg(rf) * 180) / Math.PI;
  const rl = mag < 1e-7 ? Infinity : -20 * Math.log10(mag);
  const isActiveRefl = mag > 1.0001;
  const vswr = isActiveRefl ? NaN : (mag >= 0.9995 ? Infinity : (1 + mag) / (1 - mag));
  const s21Abs = C.abs(pS.s21);
  const s21Db = s21Abs < 1e-9 ? -180 : 20 * Math.log10(s21Abs);
  const s12Abs = C.abs(pS.s12);
  const s12Db = s12Abs < 1e-9 ? -180 : 20 * Math.log10(s12Abs);
  const s22Mag = C.abs(pS.s22);
  const s22Rl = s22Mag < 1e-7 ? Infinity : -20 * Math.log10(s22Mag);
  const q = Zin.re > 1e-4 ? Math.abs(Zin.im) / Zin.re : (Math.abs(Zin.im) > 1e-4 ? Infinity : 0);
  const stability = pS.isOnePort ? null : calcActiveStability(pS);
  return { fHz, Zin, rf, mag, ang, rl, vswr, isActiveRefl, s21: pS.s21, s21Db, s12: pS.s12, s12Db, s22: pS.s22, s22Rl, q, maxQ: net.maxQ, gammaIn: net.gammaIn, isOnePort: pS.isOnePort, stability };
}

// ==================== SAFE RECURSIVE-DESCENT MATH EXPRESSION EVALUATOR ====================
export function evalMathExpr(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { ok: true, value: raw } : { ok: false, error: 'Result is not finite' };
  }
  const str = String(raw ?? '')
    .trim()
    .replace(/\u2212/g, '-')
    .replace(/\u00D7/g, '*')
    .replace(/\u00F7/g, '/')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
  if (!str) return { ok: false, empty: true, error: 'Value cannot be empty' };

  let pos = 0;
  const peek = () => str[pos];

  function parseExpr() {
    let left = parseTerm();
    while (pos < str.length && (peek() === '+' || peek() === '-')) {
      const op = str[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (pos < str.length && (peek() === '*' || peek() === '/')) {
      const op = str[pos++];
      const right = parseUnary();
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  // Unary sign binds looser than '^' (so -2^2 = -4), exponent is right-associative and may be signed (2^-1)
  function parseUnary() {
    if (pos < str.length && peek() === '+') {
      pos++;
      return parseUnary();
    }
    if (pos < str.length && peek() === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (pos < str.length && peek() === '^') {
      pos++;
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary() {
    if (pos >= str.length) throw new Error('Unexpected end of expression');
    if (peek() === '(') {
      pos++;
      const val = parseExpr();
      if (peek() !== ')') throw new Error('Missing closing parenthesis');
      pos++;
      return val;
    }
    const numMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(str.slice(pos));
    if (numMatch) {
      pos += numMatch[0].length;
      const v = Number(numMatch[0]);
      if (!Number.isFinite(v)) throw new Error('Invalid number');
      return v;
    }
    if (str[pos] === '\u03C0') {
      pos++;
      return Math.PI;
    }
    const idMatch = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(str.slice(pos));
    if (idMatch) {
      const name = idMatch[0].toLowerCase();
      pos += idMatch[0].length;
      if (name === 'pi') return Math.PI;
      if (name === 'e' && peek() !== '(') return Math.E;
      if (peek() === '(') {
        pos++;
        const arg = parseExpr();
        if (peek() !== ')') throw new Error('Missing closing parenthesis');
        pos++;
        if (name === 'sqrt') return Math.sqrt(arg);
        if (name === 'abs') return Math.abs(arg);
        if (name === 'sin') return Math.sin(arg);
        if (name === 'cos') return Math.cos(arg);
        if (name === 'tan') return Math.tan(arg);
        if (name === 'ln') return Math.log(arg);
        if (name === 'log' || name === 'log10') return Math.log10(arg);
        if (name === 'exp') return Math.exp(arg);
      }
      throw new Error('Unknown symbol');
    }
    throw new Error('Invalid syntax');
  }

  try {
    const val = parseExpr();
    if (pos !== str.length) return { ok: false, error: 'Invalid expression' };
    if (!Number.isFinite(val)) return { ok: false, error: 'Result is not finite or out of domain' };
    return { ok: true, value: val };
  } catch (_) {
    return { ok: false, error: 'Invalid expression' };
  }
}

// ==================== COMPONENT TOLERANCE ENSEMBLE & CONVEX HULL HELPERS ====================
const TL_TOL_TYPES = ['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'];
const ZERO_FLOOR_TOL_TYPES = ['serR', 'parR', 'R', ...TL_TOL_TYPES];

function getCompTolKey(c) {
  return (TL_TOL_TYPES.includes(c.type) && c.lenMode === 'phys') ? 'physLen' : 'val';
}

export function getToleranceSpecs(comps) {
  const specs = [];
  if (!Array.isArray(comps)) return specs;
  for (let ci = 0; ci < comps.length; ci++) {
    const c = comps[ci];
    if (!c || c.enabled === false || c.type === 'touchstone') continue;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      for (let ei = 0; ei < c.elements.length; ei++) {
        const el = c.elements[ei];
        if (!el || el.enabled === false) continue;
        const tv = Number(el.tolVal) || 0;
        if (tv <= 0) continue;
        const nom = Number(el.val) || 0;
        const delta = el.tolMode === 'abs' ? tv : Math.abs(nom) * (tv / 100);
        if (delta <= 0) continue;
        const floor = el.kind === 'R' ? 0 : 1e-4;
        specs.push({
          compIdx: ci, elemIdx: ei, valKey: 'val', nominal: nom, delta,
          minVal: Math.max(floor, nom - delta), maxVal: nom + delta
        });
      }
      continue;
    }
    const tv = Number(c.tolVal) || 0;
    if (tv <= 0) continue;
    const valKey = getCompTolKey(c);
    const nom = Number(c[valKey]) || 0;
    const delta = c.tolMode === 'abs' ? tv : Math.abs(nom) * (tv / 100);
    if (delta <= 0) continue;
    const floor = ZERO_FLOOR_TOL_TYPES.includes(c.type) ? 0 : 1e-4;
    specs.push({
      compIdx: ci, elemIdx: null, valKey, nominal: nom, delta,
      minVal: Math.max(floor, nom - delta), maxVal: nom + delta
    });
  }
  return specs;
}

export function hasActiveTolerances(comps, st) {
  if (!st || st._ignoreTolerances || st.showTolerances === false) return false;
  return getToleranceSpecs(comps).length > 0;
}

const HALTON_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];
function halton(idx, base) {
  let f = 1;
  let r = 0;
  let i = idx;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

function cloneCompsWithFactors(comps, specs, factors) {
  const out = comps.map(c => (c.type === 'subgroup' && Array.isArray(c.elements))
    ? { ...c, elements: c.elements.map(e => ({ ...e })) }
    : { ...c }
  );
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const t = factors[i] || 0;
    const v = t < 0
      ? sp.nominal + t * (sp.nominal - sp.minVal)
      : sp.nominal + t * (sp.maxVal - sp.nominal);
    if (sp.elemIdx !== null) {
      out[sp.compIdx].elements[sp.elemIdx][sp.valKey] = v;
    } else {
      out[sp.compIdx][sp.valKey] = v;
    }
  }
  return out;
}

export function buildToleranceEnsemble(comps, st) {
  if (!st || st._ignoreTolerances || st.showTolerances === false) return [];
  const specs = getToleranceSpecs(comps);
  const K = specs.length;
  if (K === 0) return [];

  const vecs = [];
  const seen = new Set();
  const pushVec = (v) => {
    const key = v.map(x => Math.round(x * 1000)).join(',');
    if (!seen.has(key)) {
      seen.add(key);
      vecs.push(v);
    }
  };

  if (K === 1) {
    [-1, -0.67, -0.33, 0.33, 0.67, 1].forEach(t => pushVec([t]));
  } else if (K === 2) {
    // 16 perimeter samples around the parameter square so curved Smith chart boundaries are smooth
    const ring = [-1, -0.5, 0, 0.5, 1];
    for (const a of ring) {
      pushVec([a, -1]);
      pushVec([1, a]);
      pushVec([-a, 1]);
      pushVec([-1, -a]);
    }
  } else if (K <= 4) {
    const nCorners = 1 << K;
    for (let mask = 0; mask < nCorners; mask++) {
      const v = [];
      for (let j = 0; j < K; j++) v.push((mask & (1 << j)) ? 1 : -1);
      pushVec(v);
    }
    for (let j = 0; j < K; j++) {
      const vMin = new Array(K).fill(0); vMin[j] = -1; pushVec(vMin);
      const vMax = new Array(K).fill(0); vMax[j] = 1; pushVec(vMax);
    }
  } else {
    for (let j = 0; j < K; j++) {
      const vMin = new Array(K).fill(0); vMin[j] = -1; pushVec(vMin);
      const vMax = new Array(K).fill(0); vMax[j] = 1; pushVec(vMax);
    }
    pushVec(new Array(K).fill(-1));
    pushVec(new Array(K).fill(1));
    pushVec(Array.from({ length: K }, (_, j) => (j % 2 === 0 ? 1 : -1)));
    pushVec(Array.from({ length: K }, (_, j) => (j % 2 === 0 ? -1 : 1)));
    for (let s = 1; vecs.length < 48 && s <= 64; s++) {
      const v = [];
      for (let j = 0; j < K; j++) {
        v.push(halton(s, HALTON_PRIMES[j % HALTON_PRIMES.length]) * 2 - 1);
      }
      pushVec(v);
    }
  }

  return vecs.map(v => cloneCompsWithFactors(comps, specs, v));
}

export function convexHull2D(pts) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts ? pts.slice() : [];
  const sorted = pts
    .filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice()
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  if (sorted.length <= 2) return sorted;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function tolStateSig(comps, st) {
  const cp = (comps || []).map(c => {
    if (!c || c.enabled === false) return '0';
    if (c.type === 'subgroup') {
      return `G:${c.mount}:${c.groupType}:${(c.elements || []).map(e => e.enabled === false ? '0' : `${e.kind}:${e.val}:${e.unit}:${e.tolVal || 0}:${e.tolMode || 'pct'}:${e.q || 0}:${e.esr || 0}:${e.srf || 0}:${e.esl || 0}:${e.lp || 0}:${e.cp || 0}`).join(',')}`;
    }
    if (c.type === 'touchstone') return `TS:${c.fileName || ''}:${c.flipped ? 1 : 0}:${c.s1pMode || ''}:${c.portExt1Ps || 0}:${c.portExt2Ps || 0}:${c.portExtLoss1 || 0}:${c.portExtLoss2 || 0}`;
    return `${c.type}:${c.val}:${c.unit || 1}:${c.physLen || 0}:${c.physUnit || ''}:${c.ztl || 50}:${c.lenMode || ''}:${c.lenUnit || ''}:${c.erEff || 2.1}:${c.tolVal || 0}:${c.tolMode || 'pct'}:${c.q || 0}:${c.esr || 0}:${c.srf || 0}:${c.esl || 0}:${c.lp || 0}:${c.cp || 0}:${c.loss || 0}`;
  }).join('|');
  const f0 = Math.max(1e-3, (st.f0Val || 1) * (st.f0Unit || 1e9));
  const zs = st.ZS ? `${st.ZS.re},${st.ZS.im}` : '50,0';
  const zl = st.ZL ? `${st.ZL.re},${st.ZL.im}` : '50,0';
  return `${cp}::${st.Z0}:${f0}:${zs}:${zl}:${st.sourceMode || 'fixed'}:${st.sourceS1P?.fileName || ''}:${st.loadMode || 'fixed'}:${st.loadS1P?.fileName || ''}:${st._ignoreParasitics ? 1 : 0}`;
}

const TOL_SWEEP_CACHE = new Map();
const TOL_F0_CACHE = new Map();

function cacheSet(map, key, val) {
  if (map.size >= 8) {
    const first = map.keys().next().value;
    map.delete(first);
  }
  map.set(key, val);
  return val;
}

export function evalToleranceAtF0(comps, st, fHz, interpTSFn = null) {
  if (!hasActiveTolerances(comps, st)) return null;
  const key = `${tolStateSig(comps, st)}@${fHz.toPrecision(8)}`;
  if (TOL_F0_CACHE.has(key)) return TOL_F0_CACHE.get(key);

  const ensemble = buildToleranceEnsemble(comps, st);
  if (!ensemble.length) return null;
  const specs = getToleranceSpecs(comps);

  const s11Pts = [];
  const s22Pts = [];
  const polarS11Pts = [];
  const polarS22Pts = [];
  let worstMinRL = Infinity;
  let worstMaxVSWR = 1;
  let worstMaxQ = 0;

  const evalList = [comps, ...ensemble];
  for (let i = 0; i < evalList.length; i++) {
    const cArr = evalList[i];
    const net = computeNet(cArr, st, fHz, 8, interpTSFn);
    const pS = calcPortS2P(cArr, st, fHz, interpTSFn);
    const rf = pS.s11;
    const m = C.abs(rf);
    const rl = m < 1e-5 ? Infinity : -20 * Math.log10(m);
    const vswr = m >= 0.9995 ? Infinity : (1 + m) / (1 - m);
    if (rl < worstMinRL) worstMinRL = rl;
    if (vswr > worstMaxVSWR) worstMaxVSWR = vswr;
    if (net.maxQ > worstMaxQ) worstMaxQ = net.maxQ;
    s11Pts.push(net.gammaIn);
    s22Pts.push(zToG(pS.Zout, Math.max(1e-3, st.Z0)));
    polarS11Pts.push(rf);
    polarS22Pts.push(pS.s22);
  }

  return cacheSet(TOL_F0_CACHE, key, {
    singleAxis: specs.length === 1,
    s11Pts, s22Pts, polarS11Pts, polarS22Pts,
    worstMinRL, worstMaxVSWR, worstMaxQ
  });
}

export function evalToleranceSweep(comps, st, fS, fE, N, interpTSFn = null) {
  if (!hasActiveTolerances(comps, st)) return null;
  const nTol = Math.max(11, Math.min(61, N || 41));
  const key = `${tolStateSig(comps, st)}@${fS.toPrecision(7)}:${fE.toPrecision(7)}:${nTol}`;
  if (TOL_SWEEP_CACHE.has(key)) return TOL_SWEEP_CACHE.get(key);

  const ensemble = buildToleranceEnsemble(comps, st);
  if (!ensemble.length) return null;

  const evalList = [comps, ...ensemble];
  const metricKeys = ['s11db', 's22db', 'rl', 's22', 'vswr', 's21', 'R', 'X', 'phase', 's11phase', 'tauG'];
  const df = (fE - fS) / nTol;

  // Per-member sweep sampling (needed so group delay tauG unwraps cleanly per sample)
  const memberRows = evalList.map(cArr => {
    const pts = [];
    for (let i = 0; i <= nTol; i++) {
      const f = fS + (i / nTol) * (fE - fS);
      const pS = calcPortS2P(cArr, st, f, interpTSFn);
      const Zin = pS.Zin || gToZ(computeNet(cArr, st, f, 1, interpTSFn).gammaIn, st.Z0);
      const rf = pS.s11;
      const m = C.abs(rf);
      const m22 = C.abs(pS.s22);
      const s21Mag = C.abs(pS.s21);
      const phiS21Rad = s21Mag > 1e-9 ? C.arg(pS.s21) : 0;
      const phiS11Rad = C.arg(rf);
      const z0 = Math.max(1e-3, st.Z0);
      pts.push({
        f,
        smithS11: zToG(Zin, z0),
        smithS22: zToG(pS.Zout, z0),
        polarS11: rf,
        polarS22: pS.s22,
        s11db: m < 1e-6 ? -120 : 20 * Math.log10(m),
        s22db: m22 < 1e-6 ? -120 : 20 * Math.log10(m22),
        rl: m < 1e-6 ? 120 : -20 * Math.log10(m),
        s22: m22 < 1e-6 ? 120 : -20 * Math.log10(m22),
        vswr: m >= 0.999 ? 999 : (1 + m) / (1 - m),
        s21: s21Mag < 1e-6 ? -120 : 20 * Math.log10(s21Mag),
        R: Zin.re,
        X: Zin.im,
        phase: (phiS21Rad * 180) / Math.PI,
        s11phase: (phiS11Rad * 180) / Math.PI,
        phiS21Rad,
        s21Mag,
        tauG: 0
      });
    }
    if (pts.length >= 2) {
      const unwrap = [pts[0].phiS21Rad];
      for (let i = 1; i < pts.length; i++) {
        let dPhi = pts[i].phiS21Rad - pts[i - 1].phiS21Rad;
        while (dPhi > Math.PI) dPhi -= 2 * Math.PI;
        while (dPhi < -Math.PI) dPhi += 2 * Math.PI;
        unwrap.push(unwrap[i - 1] + dPhi);
      }
      const twoPi = 2 * Math.PI;
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].s21Mag <= 1e-9) { pts[i].tauG = 0; continue; }
        let slope;
        if (i === 0) slope = (unwrap[1] - unwrap[0]) / Math.max(1e-6, df);
        else if (i === pts.length - 1) slope = (unwrap[i] - unwrap[i - 1]) / Math.max(1e-6, df);
        else slope = (unwrap[i + 1] - unwrap[i - 1]) / Math.max(1e-6, 2 * df);
        pts[i].tauG = -slope / twoPi;
      }
    }
    return pts;
  });

  const bandPts = [];
  for (let i = 0; i <= nTol; i++) {
    const f = memberRows[0][i].f;
    const min = {};
    const max = {};
    for (const mk of metricKeys) { min[mk] = Infinity; max[mk] = -Infinity; }
    const s11Pts = [];
    const s22Pts = [];
    const polarS11Pts = [];
    const polarS22Pts = [];
    for (let j = 0; j < memberRows.length; j++) {
      const r = memberRows[j][i];
      s11Pts.push(r.smithS11);
      s22Pts.push(r.smithS22);
      polarS11Pts.push(r.polarS11);
      polarS22Pts.push(r.polarS22);
      for (const mk of metricKeys) {
        const val = r[mk];
        if (Number.isFinite(val)) {
          if (val < min[mk]) min[mk] = val;
          if (val > max[mk]) max[mk] = val;
        }
      }
    }
    bandPts.push({ f, s11Pts, s22Pts, polarS11Pts, polarS22Pts, min, max });
  }

  return cacheSet(TOL_SWEEP_CACHE, key, bandPts);
}

export function evalTargetsScoped(comps, state, netAtF0, interpTSFn = null) {
  const activeBands = state.sweepEnabled
    ? (state.traceSubsets || []).filter(b => b.enabled !== false && b.fStopMHz > b.fStartMHz)
    : [];
  const tolActive = hasActiveTolerances(comps, state);

  if (!activeBands.length) {
    const f0Hz = Math.max(1e-3, state.f0Val * state.f0Unit);
    const Zin = gToZ(netAtF0.gammaIn, state.Z0);
    const rf = calcRefl(Zin, state, f0Hz, interpTSFn);
    const mag = C.abs(rf);
    const rl = mag < 1e-5 ? Infinity : -20 * Math.log10(mag);
    const vswr = mag >= 0.9995 ? Infinity : (1 + mag) / (1 - mag);
    const out = { minRL: rl, maxVSWR: vswr, maxQ: netAtF0.maxQ, scoped: false };
    if (tolActive) {
      const tF0 = evalToleranceAtF0(comps, state, f0Hz, interpTSFn);
      if (tF0) {
        out.tolActive = true;
        out.tolMinRL = tF0.worstMinRL;
        out.tolMaxVSWR = tF0.worstMaxVSWR;
        out.tolMaxQ = tF0.worstMaxQ;
      }
    }
    return out;
  }

  let minRL = Infinity;
  let maxVSWR = 1;
  let maxQ = 0;
  let tolMinRL = Infinity;
  let tolMaxVSWR = 1;
  let tolMaxQ = 0;
  const ensemble = tolActive ? buildToleranceEnsemble(comps, state) : [];

  for (const band of activeBands) {
    const fS = Math.max(1e-3, band.fStartMHz * 1e6);
    const fE = Math.max(fS + 1e-3, band.fStopMHz * 1e6);
    const grid = buildPlotFreqGrid(comps, state, fS, fE, 41);
    const evalFreqs = grid.length ? grid : [fS, (fS + fE) / 2, fE];
    for (let i = 0; i < evalFreqs.length; i++) {
      const f = evalFreqs[i];
      const pm = evalPointMetrics(comps, state, f, interpTSFn);
      if (pm.rl < minRL) minRL = pm.rl;
      if (pm.vswr > maxVSWR) maxVSWR = pm.vswr;
      if (pm.maxQ > maxQ) maxQ = pm.maxQ;
      if (pm.rl < tolMinRL) tolMinRL = pm.rl;
      if (pm.vswr > tolMaxVSWR) tolMaxVSWR = pm.vswr;
      if (pm.maxQ > tolMaxQ) tolMaxQ = pm.maxQ;
    }
    if (ensemble.length) {
      const tPts = 10;
      for (let i = 0; i <= tPts; i++) {
        const f = fS + (i / tPts) * (fE - fS);
        for (const cArr of ensemble) {
          const pm = evalPointMetrics(cArr, state, f, interpTSFn);
          if (pm.rl < tolMinRL) tolMinRL = pm.rl;
          if (pm.vswr > tolMaxVSWR) tolMaxVSWR = pm.vswr;
          if (pm.maxQ > tolMaxQ) tolMaxQ = pm.maxQ;
        }
      }
    }
  }
  const out = { minRL, maxVSWR, maxQ, scoped: true };
  if (ensemble.length) {
    out.tolActive = true;
    out.tolMinRL = tolMinRL;
    out.tolMaxVSWR = tolMaxVSWR;
    out.tolMaxQ = tolMaxQ;
  }
  return out;
}

// ==================== ISO 80000-1 FREQUENCY & UNIT FORMATTING ====================
const SUP_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
function toSup(n) {
  return String(n).split('').map(ch => SUP_MAP[ch] || ch).join('');
}

function fmtIsoNum(v, maxDec = 3) {
  if (!Number.isFinite(v)) return '0';
  const av = Math.abs(v);
  let dec = maxDec;
  if (av >= 100) dec = Math.min(1, maxDec);
  else if (av >= 10) dec = Math.min(2, maxDec);
  else if (av >= 1) dec = Math.min(2, maxDec);
  else dec = Math.min(3, maxDec);
  return Number(v.toFixed(dec)).toString();
}

export function chooseAxisFreqUnit(fStartHz, fStopHz, pref = 'auto') {
  const ref = Math.max(Math.abs(fStartHz || 0), Math.abs(fStopHz || 0), 1e-3);
  if (pref === 'Hz') return { div: 1, unit: 'Hz', suffix: 'Hz', isSI: false };
  if (pref === 'kHz') return { div: 1e3, unit: 'kHz', suffix: 'kHz', isSI: false };
  if (pref === 'MHz') return { div: 1e6, unit: 'MHz', suffix: 'MHz', isSI: false };
  if (pref === 'GHz' || pref === 'THz') return { div: 1e9, unit: 'GHz', suffix: 'GHz', isSI: false };
  if (pref === 'si') {
    const exp = Math.floor(Math.log10(ref) / 3) * 3;
    const div = Math.pow(10, exp);
    return {
      div,
      unit: 'Hz',
      suffix: exp === 0 ? 'Hz' : `× 10${toSup(exp)}\u00A0Hz`,
      isSI: true,
      exp
    };
  }
  // Auto: pick one coherent ISO SI prefix from Hz to GHz
  if (ref >= 1e9) return { div: 1e9, unit: 'GHz', suffix: 'GHz', isSI: false };
  if (ref >= 1e6) return { div: 1e6, unit: 'MHz', suffix: 'MHz', isSI: false };
  if (ref >= 1e3) return { div: 1e3, unit: 'kHz', suffix: 'kHz', isSI: false };
  return { div: 1, unit: 'Hz', suffix: 'Hz', isSI: false };
}

export function fmtFreqInUnit(hz, u) {
  const h = Math.max(0, Number(hz) || 0);
  const val = h / u.div;
  if (u.isSI) {
    const dec = val >= 100 ? 1 : 2;
    const s = u.exp === 0 ? (val < 10 ? val.toFixed(2) : Math.round(val).toString()) : val.toFixed(dec);
    return u.exp === 0 ? `${s}\u00A0Hz` : `${s} ${u.suffix}`;
  }
  if (u.unit === 'GHz') return `${val >= 100 ? val.toFixed(1) : (val < 1 ? val.toFixed(3) : val.toFixed(2))}\u00A0${u.unit}`;
  if (u.unit === 'MHz') return `${val >= 100 ? val.toFixed(1) : (val < 1 ? val.toFixed(3) : val.toFixed(2))}\u00A0MHz`;
  if (u.unit === 'kHz') return `${val >= 100 ? val.toFixed(0) : (val < 1 ? val.toFixed(3) : val.toFixed(1))}\u00A0kHz`;
  return `${val < 10 ? val.toFixed(2) : Math.round(val)}\u00A0Hz`;
}

export function fmtFreq(hz, pref = 'auto') {
  const h = Math.max(0, Number(hz) || 0);
  const u = chooseAxisFreqUnit(h, h, pref);
  return fmtFreqInUnit(h, u);
}

export function fmtFreqSpan(fStartHz, fStopHz, pref = 'auto') {
  const u = chooseAxisFreqUnit(fStartHz, fStopHz, pref);
  const v1 = fmtIsoNum(fStartHz / u.div, 3);
  const v2 = fmtIsoNum(fStopHz / u.div, 3);
  return u.isSI && u.exp !== 0
    ? `(${v1}–${v2}) ${u.suffix}`
    : `${v1}–${v2}\u00A0${u.suffix}`;
}

const FREQ_SUP_REV = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁻': '-', '⁺': '+'
};

function freqSupToAscii(str) {
  return String(str).split('').map(ch => FREQ_SUP_REV[ch] || ch).join('');
}

const FREQ_UNIT_MULTS = {
  ghz: 1e9,
  g: 1e9,
  mhz: 1e6,
  m: 1e6,
  khz: 1e3,
  k: 1e3,
  hz: 1
};

export function fmtEngSI(hz) {
  const h = Number(hz);
  if (!Number.isFinite(h) || h <= 0) return '0';
  let exp = Math.floor(Math.log10(h) / 3) * 3;
  exp = Math.max(-24, Math.min(24, exp));
  let mant = Number((h / Math.pow(10, exp)).toPrecision(6));
  if (mant >= 1000) {
    exp += 3;
    mant = Number((mant / 1000).toPrecision(6));
  }
  exp = exp || 0;
  if (!Number.isFinite(mant) || String(mant).includes('e')) {
    return String(Number(h.toPrecision(6)));
  }
  return exp === 0 ? String(mant) : `${mant}e${exp}`;
}

export function parseFreqExpr(raw, defaultDiv = 1) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { ok: false, empty: true, error: 'Value cannot be empty' };

  let expr = trimmed
    .replace(/\u2212/g, '-')
    .replace(/\u00D7/g, '*')
    .replace(/(\*\s*10)\s*\^?\s*([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (_, p1, sup) => `${p1}^${freqSupToAscii(sup)}`);

  expr = expr.replace(
    /(^|[^/\d.)^a-zA-Z_])((?:\d+(?:[.,]\d*)?|[.,]\d+))\s*\*\s*10\s*\^\s*([+-]?\d+)(?!\s*[\^eE])/g,
    (match, pre, num, exp, offset, fullStr) => {
      const before = fullStr.slice(0, offset).trimEnd();
      if (before.endsWith('/') || before.endsWith('^')) return match;
      return `${pre}${num.replace(',', '.')}e${exp}`;
    }
  );

  let mult = (Number.isFinite(Number(defaultDiv)) && Number(defaultDiv) > 0) ? Number(defaultDiv) : 1;
  let hadUnit = false;
  const unitMatch = /^([\s\S]*(?:\d\.?|\)))\s*(ghz|mhz|khz|hz|[gmk])$/i.exec(expr)
    || /^([\s\S]*(?:π|\bpi|\be))\s+(ghz|mhz|khz|hz|[gmk])$/i.exec(expr);
  if (unitMatch) {
    mult = FREQ_UNIT_MULTS[unitMatch[2].toLowerCase()];
    expr = unitMatch[1].trim();
    hadUnit = true;
  }

  const ev = evalMathExpr(expr);
  if (!ev.ok) return { ok: false, error: ev.error };
  const hz = ev.value * mult;
  if (!Number.isFinite(hz)) return { ok: false, error: 'Result is not finite or out of domain' };
  return { ok: true, hz, hadUnit };
}

export function fmtSignedFreq(deltaHz, pref = 'auto') {
  const d = Number(deltaHz) || 0;
  if (Math.abs(d) < 1e-6) return '0 Hz';
  const s = d < 0 ? '−' : '+';
  return `${s}${fmtFreq(Math.abs(d), pref)}`;
}

export function fmtSignedNum(val, dec = 1, unit = '') {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const s = Math.abs(n) < 0.5 * Math.pow(10, -dec - 1) ? '' : (n < 0 ? '−' : '+');
  const absStr = Math.abs(n).toFixed(dec);
  return unit ? `${s}${absStr}\u00A0${unit}` : `${s}${absStr}`;
}

export function fmtZ(Z) {
  const mag = C.abs(Z);
  if (!Number.isFinite(Z.re) || !Number.isFinite(Z.im) || mag > 1e10) return '∞\u00A0Ω';
  if (mag >= 1e6) {
    const re = (Z.re / 1e6).toFixed(2);
    const imAbs = Math.abs(Z.im / 1e6).toFixed(2);
    const sign = Z.im < -5e3 ? '−' : '+';
    return `${re} ${sign} j${imAbs}\u00A0MΩ`;
  }
  if (mag >= 1e4) {
    const re = (Z.re / 1e3).toFixed(2);
    const imAbs = Math.abs(Z.im / 1e3).toFixed(2);
    const sign = Z.im < -5 ? '−' : '+';
    return `${re} ${sign} j${imAbs}\u00A0kΩ`;
  }
  if (mag > 1e-6 && mag < 0.5) {
    const reM = Z.re * 1e3;
    const imM = Z.im * 1e3;
    const re = Math.abs(reM) < 0.05 ? '0.0' : reM.toFixed(1);
    const imAbs = Math.abs(imM) < 0.05 ? '0.0' : Math.abs(imM).toFixed(1);
    const sign = imM < -0.05 ? '−' : '+';
    return `${re} ${sign} j${imAbs}\u00A0mΩ`;
  }
  const re = Math.abs(Z.re) < 0.05 ? '0.0' : Z.re.toFixed(1);
  const imAbs = Math.abs(Z.im) < 0.05 ? '0.0' : Math.abs(Z.im).toFixed(1);
  const sign = Z.im < -0.05 ? '−' : '+';
  return `${re} ${sign} j${imAbs}\u00A0Ω`;
}

export function fmtImpedance(Z, Z0 = 50, format = 'rx') {
  const zMag = C.abs(Z);
  if (!Number.isFinite(Z.re) || !Number.isFinite(Z.im) || zMag > 1e10) {
    if (format === 'gb') return '0.0 + j0.0\u00A0mS';
    return format === 'norm' ? '∞' : '∞\u00A0Ω';
  }
  if (format === 'magang') {
    const ang = (C.arg(Z) * 180) / Math.PI;
    const angStr = Math.abs(ang) < 0.5 ? '0' : (ang < 0 ? `−${Math.abs(ang).toFixed(0)}` : ang.toFixed(0));
    if (zMag >= 1e6) return `${(zMag / 1e6).toFixed(2)}\u00A0MΩ ∠${angStr}°`;
    if (zMag >= 1e4) return `${(zMag / 1e3).toFixed(2)}\u00A0kΩ ∠${angStr}°`;
    if (zMag > 1e-6 && zMag < 0.5) return `${(zMag * 1e3).toFixed(1)}\u00A0mΩ ∠${angStr}°`;
    return `${zMag.toFixed(1)}\u00A0Ω ∠${angStr}°`;
  }
  if (format === 'gb') {
    const Y = zMag < 1e-6 ? C.c(1e9, 0) : C.div(C.c(1), Z);
    const yMag = C.abs(Y);
    if (!Number.isFinite(Y.re) || yMag > 1e6) return '∞\u00A0S';
    let scale = 1e3;
    let unit = 'mS';
    if (yMag >= 1) { scale = 1; unit = 'S'; }
    else if (yMag > 0 && yMag < 1e-3) { scale = 1e6; unit = 'µS'; }
    const gV = Y.re * scale;
    const bV = Y.im * scale;
    const gStr = Math.abs(gV) < 0.05 ? '0.0' : gV.toFixed(1);
    const bAbs = Math.abs(bV) < 0.05 ? '0.0' : Math.abs(bV).toFixed(1);
    const sign = bV < -0.05 ? '−' : '+';
    return `${gStr} ${sign} j${bAbs}\u00A0${unit}`;
  }
  if (format === 'norm') {
    const z0 = Math.max(1e-3, Z0 || 50);
    const r = Z.re / z0;
    const x = Z.im / z0;
    const rStr = Math.abs(r) < 0.005 ? '0.00' : r.toFixed(2);
    const xAbs = Math.abs(x) < 0.005 ? '0.00' : Math.abs(x).toFixed(2);
    const sign = x < -0.005 ? '−' : '+';
    return `${rStr} ${sign} j${xAbs}`;
  }
  return fmtZ(Z);
}

export function fmtRefl(rf, format = 'ma') {
  const mag = C.abs(rf);
  const ang = (C.arg(rf) * 180) / Math.PI;
  const angStr = Math.abs(ang) < 0.5 ? '0' : (ang < 0 ? `−${Math.abs(ang).toFixed(0)}` : ang.toFixed(0));
  if (format === 'db') {
    const dbStr = mag < 1e-7 ? '−∞' : (20 * Math.log10(mag)).toFixed(1).replace('-', '−');
    return `${dbStr}\u00A0dB ∠${angStr}°`;
  }
  if (format === 'ri') {
    const re = Math.abs(rf.re) < 0.005 ? '0.00' : rf.re.toFixed(2).replace('-', '−');
    const imAbs = Math.abs(rf.im) < 0.005 ? '0.00' : Math.abs(rf.im).toFixed(2);
    const sign = rf.im < -0.005 ? '−' : '+';
    return `${re} ${sign} j${imAbs}`;
  }
  return `${mag.toFixed(2)} ∠${angStr}°`;
}

export function subElemShortLbl(el) {
  const k = el.kind || el.type;
  if (k === 'R') return `${el.val}\u00A0${unitLabelR(el.unit)}`;
  if (k === 'L') return `${el.val}\u00A0${unitLabelL(el.unit)}`;
  if (k === 'C') return `${el.val}\u00A0${unitLabelC(el.unit)}`;
  return `${el.val}`;
}

export function subElemTinyLbl(el) {
  const k = el.kind || el.type;
  const v = Number(el.val);
  const vs = Number.isFinite(v) ? String(Math.round(v * 100) / 100) : String(el.val);
  if (k === 'R') return `${vs}\u00A0${unitLabelR(el.unit)}`;
  if (k === 'L') return `${vs}\u00A0${unitLabelL(el.unit)}`;
  if (k === 'C') return `${vs}\u00A0${unitLabelC(el.unit)}`;
  return vs;
}

export function subgroupValueLines(c) {
  const els = (c.elements || []).filter(el => el.enabled !== false);
  if (!els.length) return ['Empty'];
  const sep = c.groupType === 'parallel' ? ' ‖ ' : ' + ';
  const parts = els.map(subElemTinyLbl);
  if (parts.length <= 2) return [parts.join(sep)];
  return [`${parts[0]}${sep}${parts[1]}`, `${c.groupType === 'parallel' ? '‖ ' : '+ '}${parts[2]}`];
}

export function subgroupTitle(c) {
  const mountLbl = c.mount === 'shunt' ? 'Shunt' : 'Series';
  const els = c.elements || [];
  const sep = c.groupType === 'parallel' ? '‖' : '+';
  const sig = els.map(el => el.kind || el.type).join(sep);
  return sig ? `${mountLbl} (${sig})` : `${mountLbl} Subgroup`;
}

function fmtShortNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? String(Number(n.toFixed(3))) : String(x ?? '');
}

export function compShortLbl(c) {
  const v = fmtShortNum(c.val);
  if (c.type === 'serR' || c.type === 'parR') return `${v}\u00A0${unitLabelR(c.unit)}`;
  if (c.type === 'serL' || c.type === 'parL') return `${v}\u00A0${unitLabelL(c.unit)}`;
  if (c.type === 'serC' || c.type === 'parC') return `${v}\u00A0${unitLabelC(c.unit)}`;
  if (c.type === 'qwave') return `${v}\u00A0Ω`;
  if (c.type === 'transformer') return `${v}:1`;
  if (c.type === 'amp') {
    const g = Number(c.val) || 0;
    return `${g >= 0 ? '+' : '−'}${Math.abs(Number(g.toFixed(1)))}\u00A0dB`;
  }
  if (c.type === 'atten') {
    const a = Number.isFinite(Number(c.val)) ? Number(c.val) : 3;
    return `${fmtShortNum(a)}\u00A0dB`;
  }
  if (c.type === 'mutualL') {
    const kn = Number.isFinite(Number(c.k)) ? Number(c.k) : 0.7;
    return `k=${kn.toFixed(2)}`;
  }
  if (c.type === 'touchstone') return c.customName || '';
  if (c.type === 'subgroup') {
    const els = (c.elements || []).filter(el => el.enabled !== false);
    if (!els.length) return 'Empty';
    const sep = c.groupType === 'parallel' ? ' ‖ ' : ' + ';
    return els.map(subElemTinyLbl).join(sep);
  }
  if (c.type === 'shuntGroup' || c.type === 'seriesGroup') {
    const kids = (c.children || []).filter(ch => ch.enabled !== false);
    if (!kids.length) return 'Empty';
    const sep = c.type === 'shuntGroup' ? '+' : '‖';
    return kids.map(k => k.type).join(sep);
  }
  if (c.lenMode === 'phys') return `${fmtShortNum(c.physLen)}\u00A0${c.physUnit}`;
  return c.lenUnit === 'lam' ? `${v}\u00A0λ` : `${v}°`;
}

export function stepDecimals(step) {
  const s = Number(step);
  if (!Number.isFinite(s) || s <= 0) return 0;
  const str = s.toString();
  if (str.includes('e-')) {
    const exp = parseInt(str.split('e-')[1], 10);
    return Math.min(6, Math.max(0, exp));
  }
  const dot = str.indexOf('.');
  return dot === -1 ? 0 : Math.min(6, str.length - dot - 1);
}

export function fmtStepVal(val, step) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  const dec = stepDecimals(step);
  const rounded = Number(n.toFixed(dec));
  return Object.is(rounded, -0) ? (0).toFixed(dec) : rounded.toFixed(dec);
}

// ==================== IEC 60063 E-SERIES TABLES & HELPERS ====================
export const E_SERIES_NAMES = ['E6', 'E12', 'E24', 'E48', 'E96'];

export const E_SERIES_VALUES = {
  E6: [1.0, 1.5, 2.2, 3.3, 4.7, 6.8],
  E12: [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2],
  E24: [
    1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0,
    2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3,
    4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1
  ],
  E48: [
    1.00, 1.05, 1.10, 1.15, 1.21, 1.27, 1.33, 1.40, 1.47, 1.54, 1.62, 1.69,
    1.78, 1.87, 1.96, 2.05, 2.15, 2.26, 2.37, 2.49, 2.61, 2.74, 2.87, 3.01,
    3.16, 3.32, 3.48, 3.65, 3.83, 4.02, 4.22, 4.42, 4.64, 4.87, 5.11, 5.36,
    5.62, 5.90, 6.19, 6.49, 6.81, 7.15, 7.50, 7.87, 8.25, 8.66, 9.09, 9.53
  ],
  E96: [
    1.00, 1.02, 1.05, 1.07, 1.10, 1.13, 1.15, 1.18, 1.21, 1.24, 1.27, 1.30,
    1.33, 1.37, 1.40, 1.43, 1.47, 1.50, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74,
    1.78, 1.82, 1.87, 1.91, 1.96, 2.00, 2.05, 2.10, 2.15, 2.21, 2.26, 2.32,
    2.37, 2.43, 2.49, 2.55, 2.61, 2.67, 2.74, 2.80, 2.87, 2.94, 3.01, 3.09,
    3.16, 3.24, 3.32, 3.40, 3.48, 3.57, 3.65, 3.74, 3.83, 3.92, 4.02, 4.12,
    4.22, 4.32, 4.42, 4.53, 4.64, 4.75, 4.87, 4.99, 5.11, 5.23, 5.36, 5.49,
    5.62, 5.76, 5.90, 6.04, 6.19, 6.34, 6.49, 6.65, 6.81, 6.98, 7.15, 7.32,
    7.50, 7.68, 7.87, 8.06, 8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76
  ]
};

const esCompTypes = new Set(['serR', 'parR', 'serL', 'parL', 'serC', 'parC', 'R', 'L', 'C']);

export function isESeriesCompType(type) {
  return esCompTypes.has(type);
}

function esCleanVal(v) {
  return Number(v.toPrecision(4));
}

export function snapToESeries(value, series) {
  const table = E_SERIES_VALUES[series];
  if (!Number.isFinite(value) || value <= 0 || !table) return value;
  const exp = Math.floor(Math.log10(value));
  const scale = Math.pow(10, exp);
  const cands = [table[table.length - 1] * 0.1, ...table, table[0] * 10];
  let best = table[0] * scale;
  let bestDist = Infinity;
  for (let i = 0; i < cands.length; i++) {
    const cand = cands[i] * scale;
    if (!Number.isFinite(cand) || cand <= 0) continue;
    const dist = Math.abs(Math.log(cand / value));
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return esCleanVal(best);
}

export function stepESeries(value, series, dir) {
  const table = E_SERIES_VALUES[series];
  if (!Number.isFinite(value) || value <= 0 || !table) return value;
  if (!dir) return snapToESeries(value, series);
  const exp = Math.floor(Math.log10(value));
  const tol = 1e-9;
  if (dir > 0) {
    const threshold = value * (1 + tol);
    for (let d = exp - 1; d <= exp + 1; d++) {
      const scale = Math.pow(10, d);
      for (let i = 0; i < table.length; i++) {
        const cand = esCleanVal(table[i] * scale);
        if (Number.isFinite(cand) && cand > threshold) return cand;
      }
    }
    return value;
  }
  const threshold = value * (1 - tol);
  for (let d = exp + 1; d >= exp - 1; d--) {
    const scale = Math.pow(10, d);
    for (let i = table.length - 1; i >= 0; i--) {
      const cand = esCleanVal(table[i] * scale);
      if (Number.isFinite(cand) && cand > 0 && cand < threshold) return cand;
    }
  }
  return value;
}

export function buildESeriesGrid(minVal, maxVal, series) {
  const table = E_SERIES_VALUES[series];
  if (!table) return [];
  const nLo = Number(minVal);
  const lo = Math.max(1e-4, Number.isFinite(nLo) && nLo > 0 ? nLo : 1e-4);
  const nHi = Number(maxVal);
  const hi = Math.max(lo, Number.isFinite(nHi) && nHi > 0 ? nHi : lo * 10);
  const expLo = Math.floor(Math.log10(lo)) - 1;
  const expHi = Math.min(24, Math.ceil(Math.log10(hi)) + 1);
  const loLim = lo * (1 - 1e-9);
  const hiLim = hi * (1 + 1e-9);
  const seen = new Set();
  const grid = [];
  for (let d = expLo; d <= expHi; d++) {
    const scale = Math.pow(10, d);
    for (let i = 0; i < table.length; i++) {
      const v = Number((table[i] * scale).toPrecision(4));
      if (v >= loLim && v <= hiLim && !seen.has(v)) {
        seen.add(v);
        grid.push(v);
      }
    }
  }
  grid.sort((a, b) => a - b);
  if (!grid.length) {
    grid.push(snapToESeries((lo + hi) / 2, series));
  }
  return grid;
}

export function findNearestESeriesIdx(grid, val) {
  if (!Array.isArray(grid) || !grid.length) return -1;
  const raw = Number(val);
  const v = Math.max(1e-9, Number.isFinite(raw) ? raw : 1e-9);
  if (grid.length === 1 || v <= grid[0]) return 0;
  const last = grid.length - 1;
  if (v >= grid[last]) return last;
  let lo = 0;
  let hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= v) lo = mid;
    else hi = mid;
  }
  const dLo = Math.abs(Math.log(Math.max(1e-9, grid[lo]) / v));
  const dHi = Math.abs(Math.log(Math.max(1e-9, grid[hi]) / v));
  return dLo <= dHi ? lo : hi;
}

export function fmtESeriesVal(val, series = null) {
  const n = Number(val);
  if (!Number.isFinite(n) || n === 0) return '0';
  if (series === 'E6' || series === 'E12' || series === 'E24') {
    return String(Number(n.toPrecision(2)));
  }
  if (series === 'E48' || series === 'E96') {
    return String(Number(n.toPrecision(3)));
  }
  if (Math.abs(n) >= 1000) return String(Number(n.toFixed(2)));
  return String(Number(n.toPrecision(4)));
}

// Deterministic reference designators (Source -> Load order) used across schematic, cards & Smith chart
export function getCompDesignator(comps, compId) {
  if (!Array.isArray(comps) || !comps.length) return '';
  const ordered = [...comps].reverse();
  const counts = { R: 0, L: 0, C: 0, TL: 0, ST: 0, T: 0, K: 0, AT: 0, A: 0, U: 0, G: 0 };
  for (let i = 0; i < ordered.length; i++) {
    const c = ordered[i];
    if (!c) continue;
    let pfx = 'X';
    if (c.type === 'serR' || c.type === 'parR') pfx = 'R';
    else if (c.type === 'serL' || c.type === 'parL') pfx = 'L';
    else if (c.type === 'serC' || c.type === 'parC') pfx = 'C';
    else if (c.type === 'seriesTL' || c.type === 'qwave') pfx = 'TL';
    else if (c.type === 'openShuntStub' || c.type === 'shortShuntStub' || c.type === 'openSeriesStub' || c.type === 'shortSeriesStub') pfx = 'ST';
    else if (c.type === 'transformer') pfx = 'T';
    else if (c.type === 'mutualL') pfx = 'K';
    else if (c.type === 'atten') pfx = 'AT';
    else if (c.type === 'amp') pfx = 'A';
    else if (c.type === 'touchstone') pfx = 'U';
    else if (c.type === 'subgroup' || c.type === 'shuntGroup' || c.type === 'seriesGroup') pfx = 'G';
    counts[pfx] = (counts[pfx] || 0) + 1;
    if (c.id === compId) return `${pfx}${counts[pfx]}`;
  }
  return '';
}


