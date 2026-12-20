// =========================================================================
// CURATED RF CIRCUIT TEMPLATES (DYNAMICALLY SCALED TO CURRENT f0 & Z0)
// =========================================================================
import { createComp, createSubElement } from './state.js';

function roundSig(v, dec = 2) {
  if (!Number.isFinite(v)) return 1;
  const av = Math.abs(v);
  const effDec = av < 1 ? Math.max(dec, 3) : (av < 10 ? Math.max(dec, 3) : dec);
  return Math.max(0.001, Math.round(v * Math.pow(10, effDec)) / Math.pow(10, effDec));
}

function pickUnit(val, table) {
  const av = Math.abs(val);
  for (let i = 0; i < table.length; i++) {
    if (av >= table[i][0] || i === table.length - 1) return table[i][1];
  }
  return table[table.length - 1][1];
}

const L_UNITS = [[1, 1], [1e-3, 1e-3], [1e-6, 1e-6], [1e-9, 1e-9], [0, 1e-12]];
const C_UNITS = [[1e-3, 1e-3], [1e-6, 1e-6], [1e-9, 1e-9], [0.2e-12, 1e-12], [0.2e-15, 1e-15], [0, 1e-18]];
const R_UNITS = [[1e6, 1e6], [1e3, 1e3], [0.2, 1], [0, 1e-3]];

function makeL(type, henries) {
  const c = createComp(type);
  const u = pickUnit(henries, L_UNITS);
  c.unit = u;
  c.val = roundSig(henries / u, 2);
  c.min = roundSig(Math.max(0.05, c.val * 0.1), 2);
  c.max = roundSig(Math.max(c.val * 4, 20), 1);
  c.step = c.val >= 20 ? 0.5 : (c.val < 3 ? 0.05 : 0.1);
  return c;
}

function makeC(type, farads) {
  const c = createComp(type);
  const u = pickUnit(farads, C_UNITS);
  c.unit = u;
  c.val = roundSig(farads / u, 2);
  c.min = roundSig(Math.max(0.05, c.val * 0.1), 2);
  c.max = roundSig(Math.max(c.val * 4, 15), 1);
  c.step = c.val >= 20 ? 0.5 : (c.val < 3 ? 0.05 : 0.1);
  return c;
}

function makeR(type, ohms) {
  const c = createComp(type);
  const u = pickUnit(ohms, R_UNITS);
  c.unit = u;
  c.val = roundSig(ohms / u, 2);
  c.min = roundSig(Math.max(0.05, c.val * 0.1), 2);
  c.max = Math.max(500, Math.ceil(c.val * 3));
  c.step = c.val >= 20 ? 0.5 : 0.1;
  return c;
}

function makeSubL(henries) {
  const el = createSubElement('L');
  const u = pickUnit(henries, L_UNITS);
  el.unit = u;
  el.val = roundSig(henries / u, 2);
  el.min = roundSig(Math.max(0.05, el.val * 0.1), 2);
  el.max = roundSig(Math.max(el.val * 4, 20), 1);
  el.step = el.val >= 20 ? 0.5 : (el.val < 3 ? 0.05 : 0.1);
  return el;
}

function makeSubC(farads) {
  const el = createSubElement('C');
  const u = pickUnit(farads, C_UNITS);
  el.unit = u;
  el.val = roundSig(farads / u, 2);
  el.min = roundSig(Math.max(0.05, el.val * 0.1), 2);
  el.max = roundSig(Math.max(el.val * 4, 15), 1);
  el.step = el.val >= 20 ? 0.5 : (el.val < 3 ? 0.05 : 0.1);
  return el;
}

export const CIRCUIT_TEMPLATES = [
  // ==================== MATCHING NETWORKS ====================
  {
    id: 'l-match-lp',
    category: 'Matching Networks',
    name: 'L-Match LP (Step-Down)',
    summary: 'Shunt C + Series L · 150 Ω → Z₀',
    info: {
      overview: '2-element low-pass L-section stepping a higher load resistance (3·Z₀ = 150\u00A0Ω) down to Z₀ at f₀.',
      specs: 'Shunt C across load + series L · Q ≈ √(R_L/Z₀ − 1) ≈ 1.41 · Harmonic attenuation',
      usage: 'Narrow-to-moderate impedance matching where high-frequency harmonic suppression or DC continuity is desired.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 3;
      const Q = Math.sqrt(RL / Z0 - 1);
      const Csh = Q / (w * RL);
      const Lser = (Q * Z0) / w;
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', Csh), makeL('serL', Lser)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'l-match-lp-up',
    category: 'Matching Networks',
    name: 'L-Match LP (Step-Up)',
    summary: 'Series L + Shunt C · 15 Ω → Z₀',
    info: {
      overview: '2-element low-pass L-section stepping a low load resistance (0.3·Z₀ = 15\u00A0Ω) up to Z₀ at f₀.',
      specs: 'Series L into load + shunt C at input · Q ≈ √(Z₀/R_L − 1) ≈ 1.53 · Low-pass response',
      usage: 'Matching low-impedance transistor outputs or electrically small antennas up toward 50\u00A0Ω.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 0.3; // 15 Ohm for Z0=50
      const Q = Math.sqrt(Z0 / RL - 1);
      const Lser = (Q * RL) / w;
      const Csh = Q / (w * Z0);
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('serL', Lser), makeC('parC', Csh)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'l-match-hp',
    category: 'Matching Networks',
    name: 'L-Match HP (Step-Down)',
    summary: 'Shunt L + Series C · 150 Ω → Z₀',
    info: {
      overview: '2-element high-pass L-section stepping a higher load (3·Z₀ = 150\u00A0Ω) down to Z₀ while blocking DC.',
      specs: 'Shunt L across load + series C · Q ≈ 1.41 · Series DC-block & shunt DC return path',
      usage: 'Use when DC isolation is needed on the RF path or when absorbing shunt stray inductance/capacitance.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 3;
      const Q = Math.sqrt(RL / Z0 - 1);
      const Lsh = RL / (w * Q);
      const Cser = 1 / (w * Q * Z0);
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('parL', Lsh), makeC('serC', Cser)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'l-match-hp-up',
    category: 'Matching Networks',
    name: 'L-Match HP (Step-Up)',
    summary: 'Series C + Shunt L · 15 Ω → Z₀',
    info: {
      overview: '2-element high-pass L-section stepping a low load (0.3·Z₀ = 15\u00A0Ω) up to Z₀ at f₀.',
      specs: 'Series C into load + shunt L at input · Q ≈ 1.53 · Rejects low-frequency / DC signals',
      usage: 'Provides built-in DC blocking and ESD shunt-to-ground protection on low-Z RF inputs.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 0.3;
      const Q = Math.sqrt(Z0 / RL - 1);
      const Cser = 1 / (w * Q * RL);
      const Lsh = Z0 / (w * Q);
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('serC', Cser), makeL('parL', Lsh)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'pi-match',
    category: 'Matching Networks',
    name: 'Pi-Network Match',
    summary: 'Shunt C · Series L · Shunt C (Q = 3)',
    info: {
      overview: '3-element C–L–C Pi network matching 3·Z₀ (150\u00A0Ω) to Z₀ with independently selectable circuit Q.',
      specs: 'Loaded Q = 3 · Low-pass harmonic suppression · Virtual intermediate resistance R_v < min(Z₀, R_L)',
      usage: 'Popular for RF power amplifiers and transmitters where extra harmonic rejection and shunt-C tuning are needed.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 3;
      const Q = 3.0;
      const Rv = RL / (1 + Q * Q);
      const Qs = Math.sqrt(Z0 / Rv - 1);
      const C1 = Q / (w * RL);
      const C2 = Qs / (w * Z0);
      const L = (Rv * (Q + Qs)) / w;
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', C1), makeL('serL', L), makeC('parC', C2)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 't-match',
    category: 'Matching Networks',
    name: 'T-Network Match',
    summary: 'Series L · Shunt C · Series L (Q = 3)',
    info: {
      overview: '3-element L–C–L T network matching 0.4·Z₀ (20\u00A0Ω) up to Z₀ at chosen nodal Q.',
      specs: 'Loaded Q = 3 · High intermediate virtual resistance R_v > max(Z₀, R_L) · Bandpass behavior',
      usage: 'Ideal for antenna tuners and higher-impedance loads where series inductors suit practical PCB/air-core values.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const RL = Z0 * 0.4;
      const Q = 3.0;
      const Rv = Z0 * (1 + Q * Q);
      const Ql = Math.sqrt(Rv / RL - 1);
      const L1 = (Ql * RL) / w;
      const L2 = (Q * Z0) / w;
      const Csh = (Q + Ql) / (w * Rv);
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('serL', L1), makeC('parC', Csh), makeL('serL', L2)],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'qwave-match',
    category: 'Matching Networks',
    name: 'λ/4 Transformer',
    summary: 'Quarter-wave line · 100 Ω → Z₀',
    info: {
      overview: 'Single quarter-wavelength transmission line matching a real load 2·Z₀ (100\u00A0Ω) to Z₀ at f₀.',
      specs: 'θ = 90° at f₀ · Z_c = √(Z₀·R_L) ≈ 70.7\u00A0Ω (for 50\u00A0Ω) · Repeats at odd harmonics 3f₀, 5f₀…',
      usage: 'Standard distributed narrowband match for resistive loads, microstrip feeds, and Wilkinson combiner arms.'
    },
    build(f0, Z0) {
      const RL = Z0 * 2;
      const qw = createComp('qwave');
      qw.val = roundSig(Math.sqrt(Z0 * RL), 2);
      qw.step = 0.05;
      return {
        ZL: { re: RL, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [qw],
        sweepEnabled: true,
        bwFrac: 0.6,
        showTraces: true
      };
    }
  },
  {
    id: 'stub-match',
    category: 'Matching Networks',
    name: 'Single-Stub (Shunt Open)',
    summary: 'Series T-Line + Shunt Open Stub · 100 Ω → Z₀',
    info: {
      overview: 'Distributed microstrip match combining a series Z₀ line (125.3°) with a shunt open-circuited stub (35.3°) for 2·Z₀ → Z₀.',
      specs: 'Series θ_d = 125.26° + Shunt open θ_s = 35.26° · Exact analytical G = Y₀ solution at f₀',
      usage: 'Common on RF PCBs because open microstrip stubs require no ground vias.'
    },
    build(f0, Z0) {
      // Exact analytical solution for R_L = 2*Z0: tan(θ_d) = -√2 -> θ_d = 125.264°, tan(θ_s) = 1/√2 -> θ_s = 35.264°
      const tl = createComp('seriesTL');
      tl.ztl = Z0;
      tl.lenMode = 'elec';
      tl.lenUnit = 'deg';
      tl.val = 125.26;
      tl.step = 0.1;
      const stub = createComp('openShuntStub');
      stub.ztl = Z0;
      stub.lenMode = 'elec';
      stub.lenUnit = 'deg';
      stub.val = 35.26;
      stub.step = 0.1;
      return {
        ZL: { re: Z0 * 2, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [tl, stub],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'stub-match-short',
    category: 'Matching Networks',
    name: 'Single-Stub (Shunt Short)',
    summary: 'Series T-Line + Shunt Short Stub · 100 Ω → Z₀',
    info: {
      overview: 'Distributed match using a short series Z₀ line (54.7°) and a shunt shorted stub (54.7°) for 2·Z₀ → Z₀.',
      specs: 'Series θ_d = 54.74° + Shunt short θ_s = 54.74° · Shunt DC ground return at stub',
      usage: 'Often more compact than the open-stub branch and adds DC/ESD grounding at the stub plane.'
    },
    build(f0, Z0) {
      // Exact analytical solution for R_L = 2*Z0: tan(θ_d) = +√2 -> θ_d = 54.736°, cot(θ_s) = 1/√2 -> θ_s = 54.736°
      const tl = createComp('seriesTL');
      tl.ztl = Z0;
      tl.lenMode = 'elec';
      tl.lenUnit = 'deg';
      tl.val = 54.74;
      tl.step = 0.1;
      const stub = createComp('shortShuntStub');
      stub.ztl = Z0;
      stub.lenMode = 'elec';
      stub.lenUnit = 'deg';
      stub.val = 54.74;
      stub.step = 0.1;
      return {
        ZL: { re: Z0 * 2, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [tl, stub],
        sweepEnabled: true,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },

  // ==================== RF FILTERS ====================
  {
    id: 'lpf-butterworth-3',
    category: 'RF Filters',
    name: 'Butterworth LPF (Pi)',
    summary: 'Maximally flat, f_c = f₀ · Shunt C – Ser L – Shunt C',
    info: {
      overview: '3rd-order maximally flat Pi low-pass filter (g₁ = g₃ = 1.0, g₂ = 2.0) with −3 dB cutoff at f₀.',
      specs: '0 dB passband ripple · −18 dB/octave stopband slope · Shunt C – Series L – Shunt C',
      usage: 'Best general-purpose low-pass response when flat amplitude and zero passband ripple matter.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const C1 = 1 / (w * Z0);
      const L2 = (2 * Z0) / w;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', C1), makeL('serL', L2), makeC('parC', C1)],
        sweepEnabled: true,
        bwFrac: 1.2,
        showTraces: false
      };
    }
  },
  {
    id: 'lpf-butterworth-3-t',
    category: 'RF Filters',
    name: 'Butterworth LPF (T)',
    summary: 'Maximally flat, f_c = f₀ · Ser L – Shunt C – Ser L',
    info: {
      overview: 'Dual 3rd-order maximally flat T low-pass filter (g₁ = g₃ = 1.0, g₂ = 2.0) with −3 dB cutoff at f₀.',
      specs: '0 dB passband ripple · −18 dB/octave stopband slope · Series L – Shunt C – Series L',
      usage: 'Prefer over Pi topology when high-impedance series inductive termination at the ports is advantageous.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const L1 = Z0 / w;
      const C2 = 2 / (w * Z0);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('serL', L1), makeC('parC', C2), makeL('serL', L1)],
        sweepEnabled: true,
        bwFrac: 1.2,
        showTraces: false
      };
    }
  },
  {
    id: 'lpf-chebyshev-3',
    category: 'RF Filters',
    name: 'Chebyshev LPF (Pi)',
    summary: 'Minimal ripple, f_c = f₀ · Steeper roll-off',
    info: {
      overview: '3rd-order equal-ripple Chebyshev Pi low-pass filter trading a small passband ripple for a steeper transition skirt.',
      specs: '0.5 dB passband ripple (RL ≈ 9.6 dB min in-band) · Steeper roll-off above f₀ than Butterworth',
      usage: 'Use when adjacent-channel or second-harmonic rejection must tighten without adding filter order.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      // 3rd-order 0.5 dB ripple Chebyshev: g1=g3=1.5963, g2=1.0967
      const C1 = 1.5963 / (w * Z0);
      const L2 = (1.0967 * Z0) / w;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', C1), makeL('serL', L2), makeC('parC', C1)],
        sweepEnabled: true,
        bwFrac: 1.4,
        showTraces: false
      };
    }
  },
  {
    id: 'lpf-bessel-3',
    category: 'RF Filters',
    name: 'Bessel LPF (Pi)',
    summary: 'Linear phase, f_c = f₀ (−3 dB) · Minimal overshoot',
    info: {
      overview: '3rd-order Bessel-Thomson Pi low-pass filter optimized for maximally flat group delay in the passband.',
      specs: 'Linear phase / constant group delay τ_g · Zero ringing / minimal pulse overshoot · Gradual skirt',
      usage: 'Ideal for broadband pulses, modulated baseband/IF waveforms, and phase-sensitive timing paths.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      // 3rd-order doubly-terminated Bessel normalized to w_3dB = 1: g1=0.3374, g2=0.9705, g3=2.2034
      const C1 = 0.3374 / (w * Z0);
      const L2 = (0.9705 * Z0) / w;
      const C3 = 2.2034 / (w * Z0);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', C1), makeL('serL', L2), makeC('parC', C3)],
        sweepEnabled: true,
        bwFrac: 1.4,
        showTraces: false
      };
    }
  },
  {
    id: 'lpf-elliptic-3',
    category: 'RF Filters',
    name: 'Elliptic (Cauer) LPF (Pi)',
    summary: 'Minimal ripple, notch 1.6·f₀ · Pi w/ L∥C trap',
    info: {
      overview: '3rd-order Cauer/Elliptic Pi low-pass filter with a series parallel-resonant L∥C trap placing a transmission zero at 1.6·f₀.',
      specs: '0.5 dB passband ripple · Steepest 3-stage transition skirt · Deep notch at 1.6·f₀',
      usage: 'Best choice when an interfering tone or LO spur sits close above the passband edge.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      // 3rd-order 0.5 dB ripple Cauer/Elliptic LPF (passband edge f0, finite transmission zero at 1.60*f0)
      const C1 = 1.2721 / (w * Z0);
      const L2 = (0.7548 * Z0) / w;
      const C2 = 0.5176 / (w * Z0);
      const tank = createComp('seriesSubgroup');
      tank.mount = 'series';
      tank.groupType = 'parallel';
      const eL = makeSubL(L2);
      const eC = makeSubC(C2);
      tank.elements = [eL, eC];
      tank.selectedElemId = eL.id;
      tank.expanded = false;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('parC', C1), tank, makeC('parC', C1)],
        sweepEnabled: true,
        bwFrac: 1.8,
        showTraces: false
      };
    }
  },
  {
    id: 'hpf-butterworth-3',
    category: 'RF Filters',
    name: 'Butterworth HPF (T)',
    summary: 'Maximally flat, f_c = f₀ · Ser C – Shunt L – Ser C',
    info: {
      overview: '3rd-order maximally flat T high-pass filter obtained by L↔C and impedance-inversion duality from Butterworth LPF.',
      specs: '0 dB passband ripple · −3 dB cutoff at f₀ · Blocks DC with series capacitors',
      usage: 'Clean low-loss high-pass filtering where series DC blocking on both ports is wanted.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const Cser = 1 / (w * Z0);
      const Lsh = Z0 / (2 * w);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('serC', Cser), makeL('parL', Lsh), makeC('serC', Cser)],
        sweepEnabled: true,
        bwFrac: 1.2,
        showTraces: false
      };
    }
  },
  {
    id: 'hpf-butterworth-3-pi',
    category: 'RF Filters',
    name: 'Butterworth HPF (Pi)',
    summary: 'Maximally flat, f_c = f₀ · Shunt L – Ser C – Shunt L',
    info: {
      overview: 'Dual 3rd-order maximally flat Pi high-pass filter (Shunt L – Series C – Shunt L) with −3 dB at f₀.',
      specs: '0 dB passband ripple · −18 dB/octave below f₀ · Shunt L DC ground paths at ports',
      usage: 'Useful where shunt inductors double as ESD bleed or RF choke bias feeds.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const Lsh = Z0 / w;
      const Cser = 1 / (2 * w * Z0);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('parL', Lsh), makeC('serC', Cser), makeL('parL', Lsh)],
        sweepEnabled: true,
        bwFrac: 1.2,
        showTraces: false
      };
    }
  },
  {
    id: 'hpf-chebyshev-3',
    category: 'RF Filters',
    name: 'Chebyshev HPF (T)',
    summary: 'Minimal ripple, f_c = f₀ · Steeper roll-off',
    info: {
      overview: '3rd-order Chebyshev T high-pass filter providing faster low-frequency rejection below f₀.',
      specs: '0.5 dB equal-ripple passband above f₀ · Steeper skirt than Butterworth HPF · DC blocked',
      usage: 'Use to reject close-in sub-band interferers, broadcast blockers, or IF feedthrough below f₀.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const C1 = 1 / (1.5963 * w * Z0);
      const L2 = Z0 / (1.0967 * w);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeC('serC', C1), makeL('parL', L2), makeC('serC', C1)],
        sweepEnabled: true,
        bwFrac: 1.4,
        showTraces: false
      };
    }
  },
  {
    id: 'bpf-resonator',
    category: 'RF Filters',
    name: 'Butterworth BPF (2-Pole)',
    summary: 'Shunt Tank + Series LC · Center f₀ (20% BW)',
    info: {
      overview: '2-pole maximally flat direct-coupled LC bandpass filter centered at f₀ with 20% fractional bandwidth.',
      specs: 'FBW = 20% · −3 dB edges at 0.90·f₀ and 1.10·f₀ · Shunt parallel LC + Series LC',
      usage: 'Compact preselector bandpass topology balancing insertion loss and symmetrical selectivity.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const fbw = 0.2;
      const g1 = Math.SQRT2;
      const g2 = Math.SQRT2;
      const Csh = g1 / (w * Z0 * fbw);
      const Lsh = (fbw * Z0) / (w * g1);
      const shGrp = createComp('shuntSubgroup');
      shGrp.mount = 'shunt';
      shGrp.groupType = 'parallel';
      const e1 = makeSubL(Lsh);
      const e2 = makeSubC(Csh);
      shGrp.elements = [e1, e2];
      shGrp.selectedElemId = e1.id;
      shGrp.expanded = false;
      const Lser = (g2 * Z0) / (w * fbw);
      const Cser = fbw / (w * g2 * Z0);
      const serGrp = createComp('seriesSubgroup');
      serGrp.mount = 'series';
      serGrp.groupType = 'series';
      const e3 = makeSubL(Lser);
      const e4 = makeSubC(Cser);
      serGrp.elements = [e3, e4];
      serGrp.selectedElemId = e3.id;
      serGrp.expanded = false;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [shGrp, serGrp],
        sweepEnabled: true,
        bwFrac: 0.8,
        showTraces: false
      };
    }
  },
  {
    id: 'bpf-chebyshev-3',
    category: 'RF Filters',
    name: 'Chebyshev BPF (3-Pole)',
    summary: 'Minimal ripple, center f₀ (20% BW) · 3 coupled tanks',
    info: {
      overview: '3-pole Chebyshev bandpass filter centered at f₀ with two shunt parallel tanks bracketing a series LC resonator.',
      specs: '0.5 dB passband ripple · FBW = 20% around f₀ · Much steeper skirts than 2-pole BPF',
      usage: 'Front-end RF receiver channel filter when adjacent-band blockers need sharp out-of-band rejection.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const fbw = 0.2;
      const g1 = 1.5963;
      const g2 = 1.0967;
      const mkShuntTank = () => {
        const g = createComp('shuntSubgroup');
        g.mount = 'shunt';
        g.groupType = 'parallel';
        const eL = makeSubL((fbw * Z0) / (w * g1));
        const eC = makeSubC(g1 / (w * Z0 * fbw));
        g.elements = [eL, eC];
        g.selectedElemId = eL.id;
        g.expanded = false;
        return g;
      };
      const serGrp = createComp('seriesSubgroup');
      serGrp.mount = 'series';
      serGrp.groupType = 'series';
      const e2L = makeSubL((g2 * Z0) / (w * fbw));
      const e2C = makeSubC(fbw / (w * g2 * Z0));
      serGrp.elements = [e2L, e2C];
      serGrp.selectedElemId = e2L.id;
      serGrp.expanded = false;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [mkShuntTank(), serGrp, mkShuntTank()],
        sweepEnabled: true,
        bwFrac: 0.8,
        showTraces: false
      };
    }
  },
  {
    id: 'notch-filter',
    category: 'RF Filters',
    name: 'Bandstop / Notch Filter',
    summary: 'Shunt Series-LC + Series Tank · Deep notch at f₀',
    info: {
      overview: '2-pole bandstop (notch) filter combining a shunt series-resonant short trap with a series parallel-resonant open trap at f₀.',
      specs: 'Deep attenuation notch centered at f₀ · 20% 3-dB stopband width · Passes both below & above f₀',
      usage: 'Suppresses strong single-frequency interferers (e.g., LO leakage or co-site transmitter spurs).'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      const fbw = 0.2;
      const g1 = Math.SQRT2;
      const g2 = Math.SQRT2;
      const Lsh = Z0 / (w * fbw * g1);
      const Csh = (fbw * g1) / (w * Z0);
      const shGrp = createComp('shuntSubgroup');
      shGrp.mount = 'shunt';
      shGrp.groupType = 'series';
      const e1 = makeSubL(Lsh);
      const e2 = makeSubC(Csh);
      shGrp.elements = [e1, e2];
      shGrp.selectedElemId = e1.id;
      shGrp.expanded = false;
      const Lser = (fbw * g2 * Z0) / w;
      const Cser = 1 / (w * fbw * g2 * Z0);
      const serGrp = createComp('seriesSubgroup');
      serGrp.mount = 'series';
      serGrp.groupType = 'parallel';
      const e3 = makeSubL(Lser);
      const e4 = makeSubC(Cser);
      serGrp.elements = [e3, e4];
      serGrp.selectedElemId = e3.id;
      serGrp.expanded = false;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [shGrp, serGrp],
        sweepEnabled: true,
        bwFrac: 0.8,
        showTraces: false
      };
    }
  },

  // ==================== ATTENUATORS & RF CONDITIONING ====================
  {
    id: 'att-pi-6db',
    category: 'Attenuators & Bias',
    name: '6 dB Pi Attenuator',
    summary: 'Matched Z₀ pad · −6.0 dB insertion loss',
    info: {
      overview: 'Symmetric resistive Pi pad matched to Z₀ on both ports with broadband −6.0 dB attenuation.',
      specs: 'R_shunt ≈ 150.5\u00A0Ω, R_series ≈ 37.4\u00A0Ω (for Z₀ = 50\u00A0Ω) · Broadband RL > 40 dB (ideal)',
      usage: 'Improves port return loss, stabilizes marginal amplifiers, or reduces power levels by a 4× power factor.'
    },
    build(f0, Z0) {
      const K = Math.pow(10, 6 / 20);
      const Rsh = Z0 * (K + 1) / (K - 1);
      const Rser = Z0 * (K * K - 1) / (2 * K);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeR('parR', Rsh), makeR('serR', Rser), makeR('parR', Rsh)],
        sweepEnabled: false,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'att-t-10db',
    category: 'Attenuators & Bias',
    name: '10 dB T Attenuator',
    summary: 'Matched Z₀ pad · −10.0 dB insertion loss',
    info: {
      overview: 'Symmetric resistive T pad providing broadband −10.0 dB (10:1 power) attenuation while maintaining Z₀ match.',
      specs: 'R_series ≈ 26.0\u00A0Ω, R_shunt ≈ 35.1\u00A0Ω (for Z₀ = 50\u00A0Ω) · Frequency-independent ideal loss',
      usage: 'Standard test pad for protecting spectrum analyzers/LNAs and isolating reflections (improves RL by 20 dB).'
    },
    build(f0, Z0) {
      const K = Math.pow(10, 10 / 20);
      const Rser = Z0 * (K - 1) / (K + 1);
      const Rsh = Z0 * (2 * K) / (K * K - 1);
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeR('serR', Rser), makeR('parR', Rsh), makeR('serR', Rser)],
        sweepEnabled: false,
        bwFrac: 0.4,
        showTraces: true
      };
    }
  },
  {
    id: 'rf-bias-tee',
    category: 'Attenuators & Bias',
    name: 'RF Bias-Tee (AC + Choke)',
    summary: 'Series DC-block C + Shunt RF choke L at f₀',
    info: {
      overview: 'Basic bias-injection network combining a low-reactance series DC-blocking capacitor and a high-reactance shunt RF choke.',
      specs: '|X_C| ≈ Z₀/20 and |X_L| ≈ 20·Z₀ at f₀ · Low insertion loss across RF band around f₀',
      usage: 'Injects DC supply or tuning voltage into an RF feedline/amplifier while isolating the DC source at RF.'
    },
    build(f0, Z0) {
      const w = 2 * Math.PI * f0;
      // Low reactance DC block (X_C ≈ Z0 / 20) & high reactance choke (X_L ≈ 20 * Z0)
      const Cblk = 20 / (w * Z0);
      const Lchk = (20 * Z0) / w;
      return {
        ZL: { re: Z0, im: 0 },
        ZS: { re: Z0, im: 0 },
        comps: [makeL('parL', Lchk), makeC('serC', Cblk)],
        sweepEnabled: true,
        bwFrac: 1.2,
        showTraces: true
      };
    }
  }
];
