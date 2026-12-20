// =========================================================================
// RF CIRCUIT SYNTHESIZER ENGINE (MATCH, FILTER, MATCH+FILTER, BLOCKS, TUNE)
// =========================================================================
import {
  C, M, gToZ, compABCD, abcdToPortS2P, computeNet, calcPortS2P,
  snapToESeries, stepESeries, isESeriesCompType, isRfBlock2P
} from './rf-math.js';
import { interpTS } from './touchstone.js';
import { createComp, createSubElement } from './state.js';

export const DEFAULT_GEN_CONFIG = {
  category: 'match',          // 'match' | 'filter' | 'matchfilter' | 'block' | 'tune'
  f0Val: 1.0,
  f0Unit: 1e9,
  Z0: 50,
  ZS: { re: 50, im: 0 },
  ZL: { re: 150, im: 0 },
  matchLoadMode: 'fixed',     // 'fixed' | 'snp'
  matchLoadTS: null,          // { fileName, targetPort, rawTs, tsData }
  matchScope: 'f0',           // 'f0' | 'broadband' | 'multiband'
  matchPref: 'balanced',      // 'balanced' | 'max_rl' | 'low_comp' | 'low_q'
  matchBands: [
    { fStartVal: 0.9, fStartUnit: 1e9, fStopVal: 1.1, fStopUnit: 1e9, weight: 1 }
  ],
  matchFamily: 'any',         // 'any' | 'L' | 'Pi' | 'T' | 'L2' | 'qwave' | 'stub'
  loadedQ: 3.0,
  tlZc: 50,
  filterType: 'LP',           // 'LP' | 'HP' | 'BP' | 'BS'
  filterResp: 'any',          // 'any' | 'butterworth' | 'chebyshev' | 'bessel' | 'mderived'
  mFactor: 0.6,
  filterOrder: 'any',         // 'any' | 2..7
  filterTopo: 'any',          // 'any' | 'pi' | 't'
  rippleDb: 0.5,
  filterBwVal: 200,
  filterBwUnit: 1e6,
  stopbandEnabled: false,
  stopFreqVal: 2.0,
  stopFreqUnit: 1e9,
  stopAttenDb: 30,
  blockType: 'atten',         // 'atten' | 'splitter' | 'bias' | 'phase'
  attenDb: 6,
  attenTopo: 'any',           // 'any' | 'pi' | 't' | 'minloss'
  splitterType: 'any',        // 'any' | 'wilkinson' | 'resistive'
  biasMode: 'any',            // 'any' | 'dcblock' | 'choke' | 'biastee'
  biasMaxIlDb: 0.05,
  phaseDeg: 90,
  phaseDir: 'any',            // 'any' | 'lag' | 'lead'
  dcGoal: 'any',              // 'any' | 'pass' | 'block' | 'gnd'
  responseGoal: 'any',        // 'any' | 'lp' | 'hp'
  filterPriority: 'any',      // 'any' | 'flat' | 'steep' | 'phase'
  maxRippleEnabled: false,
  maxRippleDb: 0.5,
  minRolloffEnabled: false,
  minRolloffDbOct: 18,
  maxIlEnabled: false,
  maxIlDb: 0.5,
  minRlEnabled: false,
  minRlDb: 15,
  maxQEnabled: false,
  maxQ: 8,
  maxCompsEnabled: false,
  maxComps: 4,
  rangeEnabled: false,
  minLnH: 0.5,
  maxLnH: 200,
  minCpF: 0.2,
  maxCpF: 500,
  noInductors: false,
  noStubs: false,
  eSeries: 'off',             // 'off' | 'E6' | 'E12' | 'E24' | 'E48' | 'E96'
  uiMode: 'desktop',          // 'mobile' | 'desktop' | 'advanced'
  tuneGoal: 'match_f0',       // 'match_f0' | 'match_bw' | 'lp_filter' | 'bp_filter'
  tuneSourceCircuit: 'A',
  tuneLockedIds: [],
  selectedSolId: null
};

// ==================== GEN-PREFIXED PRIVATE HELPERS & CONSTANTS ====================
const genLUnits = [[1, 1], [1e-3, 1e-3], [1e-6, 1e-6], [1e-9, 1e-9], [0, 1e-12]];
const genCUnits = [[1e-3, 1e-3], [1e-6, 1e-6], [1e-9, 1e-9], [0.2e-12, 1e-12], [0.2e-15, 1e-15], [0, 1e-18]];
const genRUnits = [[1e6, 1e6], [1e3, 1e3], [0.2, 1], [0, 1e-3]];

// Doubly-terminated 3 dB cutoff-normalized (R_S = R_L = Z0) Bessel-Thomson prototypes (N = 2..7)
const genBesselG = {
  2: [2.147806, 0.575503],
  3: [2.203411, 0.970512, 0.337421],
  4: [2.240379, 1.081516, 0.672525, 0.233416],
  5: [2.258217, 1.111033, 0.804011, 0.507241, 0.174319],
  6: [2.264524, 1.112643, 0.853786, 0.639155, 0.400190, 0.136492],
  7: [2.265901, 1.105164, 0.869027, 0.702009, 0.524893, 0.325888, 0.110562]
};

const genFallbackESeries = {
  E6: [1.0, 1.5, 2.2, 3.3, 4.7, 6.8],
  E12: [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2],
  E24: [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1],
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

const genStubTypes = new Set(['openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub']);

function genRound(v, dec = 2) {
  if (!Number.isFinite(v)) return 1;
  const av = Math.abs(v);
  const effDec = av < 1 ? Math.max(dec, 3) : (av < 10 ? Math.max(dec, 3) : dec);
  return Math.max(0.001, Math.round(v * Math.pow(10, effDec)) / Math.pow(10, effDec));
}

function genKeepVal(v) {
  if (!Number.isFinite(v) || v <= 0) return 0.001;
  return Number(v.toPrecision(10));
}

function genPickUnit(val, table) {
  const av = Math.abs(val);
  for (let i = 0; i < table.length; i++) {
    if (av >= table[i][0] || i === table.length - 1) return table[i][1];
  }
  return table[table.length - 1][1];
}

function genMakeL(type, henries) {
  const c = createComp(type);
  const u = genPickUnit(henries, genLUnits);
  c.unit = u;
  c.val = genKeepVal(henries / u);
  c.min = genRound(Math.max(0.05, c.val * 0.1), 2);
  c.max = genRound(Math.max(c.val * 4, 20), 1);
  c.step = c.val >= 20 ? 0.5 : (c.val < 3 ? 0.05 : 0.1);
  return c;
}

function genMakeC(type, farads) {
  const c = createComp(type);
  const u = genPickUnit(farads, genCUnits);
  c.unit = u;
  c.val = genKeepVal(farads / u);
  c.min = genRound(Math.max(0.05, c.val * 0.1), 2);
  c.max = genRound(Math.max(c.val * 4, 15), 1);
  c.step = c.val >= 20 ? 0.5 : (c.val < 3 ? 0.05 : 0.1);
  return c;
}

function genMakeR(type, ohms) {
  const c = createComp(type);
  const u = genPickUnit(ohms, genRUnits);
  c.unit = u;
  c.val = genKeepVal(ohms / u);
  c.min = genRound(Math.max(0.05, c.val * 0.1), 2);
  c.max = Math.max(500, Math.ceil(c.val * 3));
  c.step = c.val >= 20 ? 0.5 : 0.1;
  return c;
}

function genMakeSubL(henries) {
  const el = createSubElement('L');
  const u = genPickUnit(henries, genLUnits);
  el.unit = u;
  el.val = genKeepVal(henries / u);
  el.min = genRound(Math.max(0.05, el.val * 0.1), 2);
  el.max = genRound(Math.max(el.val * 4, 20), 1);
  el.step = el.val >= 20 ? 0.5 : (el.val < 3 ? 0.05 : 0.1);
  return el;
}

function genMakeSubC(farads) {
  const el = createSubElement('C');
  const u = genPickUnit(farads, genCUnits);
  el.unit = u;
  el.val = genKeepVal(farads / u);
  el.min = genRound(Math.max(0.05, el.val * 0.1), 2);
  el.max = genRound(Math.max(el.val * 4, 15), 1);
  el.step = el.val >= 20 ? 0.5 : (el.val < 3 ? 0.05 : 0.1);
  return el;
}

function genMakeTL(type, ztl, deg) {
  const c = createComp(type);
  c.ztl = genKeepVal(Math.max(0.1, ztl));
  c.lenMode = 'elec';
  c.lenUnit = 'deg';
  c.val = Number.isFinite(deg) ? Number(Math.max(0, deg).toPrecision(10)) : 90;
  c.min = 0;
  c.max = Math.max(180, Math.ceil(c.val * 1.25));
  c.step = 0.1;
  return c;
}

function genFormatBw(bwHz) {
  const b = Math.max(1e-3, bwHz);
  let unit = 1;
  if (b >= 1e9) unit = 1e9;
  else if (b >= 1e6) unit = 1e6;
  else if (b >= 1e3) unit = 1e3;
  return { bwVal: Number((b / unit).toPrecision(4)), bwUnit: unit };
}

function genFmtValUnit(siVal, kind) {
  if (kind === 'L') {
    const u = genPickUnit(siVal, genLUnits);
    const lbl = u === 1e-12 ? 'pH' : (u === 1e-9 ? 'nH' : (u === 1e-6 ? 'µH' : (u === 1e-3 ? 'mH' : 'H')));
    return `${genRound(siVal / u, 2)} ${lbl}`;
  }
  if (kind === 'C') {
    const u = genPickUnit(siVal, genCUnits);
    const lbl = u === 1e-18 ? 'aF' : (u === 1e-15 ? 'fF' : (u === 1e-12 ? 'pF' : (u === 1e-9 ? 'nF' : (u === 1e-6 ? 'µF' : 'mF'))));
    return `${genRound(siVal / u, 2)} ${lbl}`;
  }
  const u = genPickUnit(siVal, genRUnits);
  const lbl = u === 1e-3 ? 'mΩ' : (u === 1e3 ? 'kΩ' : (u === 1e6 ? 'MΩ' : 'Ω'));
  return `${genRound(siVal / u, 2)} ${lbl}`;
}

function genFmtZ(Z) {
  const re = Math.abs(Z.re) < 0.05 ? '0' : Number(Z.re.toFixed(1));
  if (Math.abs(Z.im) < 0.05) return `${re} Ω`;
  const sign = Z.im < 0 ? '−' : '+';
  return `${re} ${sign} j${Number(Math.abs(Z.im).toFixed(1))} Ω`;
}

function genMakeReactanceComp(mount, val, w0, zRef = 50) {
  const ref = Math.max(1, zRef || 50);
  if (mount === 'series') {
    // val is reactance X in Ohms (+X => serL, -X => serC)
    if (!Number.isFinite(val) || Math.abs(val) < 1e-6 * ref) return null;
    if (val > 0) {
      const L = val / w0;
      if (L < 1e-14) return null;
      return genMakeL('serL', L);
    }
    const Cap = -1 / (w0 * val);
    if (Cap < 1e-16 || Cap > 10) return null;
    return genMakeC('serC', Cap);
  }
  // mount === 'shunt': val is susceptance B in Siemens (+B => parC, -B => parL)
  if (!Number.isFinite(val) || Math.abs(val) < 1e-6 / ref) return null;
  if (val > 0) {
    const Cap = val / w0;
    if (Cap < 1e-16) return null;
    return genMakeC('parC', Cap);
  }
  const L = -1 / (w0 * val);
  if (L < 1e-14 || L > 10) return null;
  return genMakeL('parL', L);
}

function genFallbackSnapVal(value, series) {
  const table = genFallbackESeries[series];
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
  return Number(best.toPrecision(4));
}

function genSnapNumber(val, series) {
  if (!Number.isFinite(val) || val <= 0 || !series || series === 'off') return val;
  if (typeof snapToESeries === 'function') {
    const res = snapToESeries(val, series);
    if (typeof res === 'number' && Number.isFinite(res) && res > 0) return res;
    if (res && typeof res === 'object' && Number.isFinite(res.val) && res.val > 0) return res.val;
  }
  return genFallbackSnapVal(val, series);
}

function genStepNumber(val, series, dir) {
  if (!Number.isFinite(val) || val <= 0 || !series || series === 'off') return val;
  if (typeof stepESeries === 'function') {
    const res = stepESeries(val, series, dir);
    if (typeof res === 'number' && Number.isFinite(res) && res > 0) return res;
  }
  const table = genFallbackESeries[series];
  if (!table) return val;
  const exp = Math.floor(Math.log10(val));
  const tol = 1e-9;
  if (dir > 0) {
    const threshold = val * (1 + tol);
    for (let d = exp - 1; d <= exp + 1; d++) {
      const scale = Math.pow(10, d);
      for (let i = 0; i < table.length; i++) {
        const cand = Number((table[i] * scale).toPrecision(4));
        if (Number.isFinite(cand) && cand > threshold) return cand;
      }
    }
    return val;
  }
  if (dir < 0) {
    const threshold = val * (1 - tol);
    for (let d = exp + 1; d >= exp - 1; d--) {
      const scale = Math.pow(10, d);
      for (let i = table.length - 1; i >= 0; i--) {
        const cand = Number((table[i] * scale).toPrecision(4));
        if (Number.isFinite(cand) && cand > 0 && cand < threshold) return cand;
      }
    }
  }
  return val;
}

function genIsESeriesType(type) {
  if (typeof isESeriesCompType === 'function') return Boolean(isESeriesCompType(type));
  return ['serR', 'parR', 'serL', 'parL', 'serC', 'parC', 'R', 'L', 'C'].includes(type);
}

function genApplyUnitAfterSnap(obj, siVal, unitTable, prec = 4) {
  const u = genPickUnit(siVal, unitTable);
  obj.unit = u;
  obj.val = Number((siVal / u).toPrecision(prec));
  obj.min = genRound(Math.max(0.05, obj.val * 0.1), 2);
  obj.max = genRound(Math.max(obj.val * 4, 20), 1);
  obj.step = obj.val >= 20 ? 0.5 : (obj.val < 3 ? 0.05 : 0.1);
}

function genSnapCompsToESeries(comps, series) {
  if (!series || series === 'off') return comps;
  for (const c of comps) {
    if (!c) continue;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      for (const el of c.elements) {
        const k = el.kind || el.type;
        if (!genIsESeriesType(k)) continue;
        const snappedDisplay = genSnapNumber(el.val, series);
        const siVal = snappedDisplay * (el.unit || 1);
        const tbl = k === 'L' ? genLUnits : (k === 'C' ? genCUnits : genRUnits);
        genApplyUnitAfterSnap(el, siVal, tbl, 4);
      }
      continue;
    }
    if (!genIsESeriesType(c.type)) continue;
    const snappedDisplay = genSnapNumber(c.val, series);
    const siVal = snappedDisplay * (c.unit || 1);
    const tbl = (c.type === 'serL' || c.type === 'parL')
      ? genLUnits
      : ((c.type === 'serC' || c.type === 'parC') ? genCUnits : genRUnits);
    genApplyUnitAfterSnap(c, siVal, tbl, 4);
  }
  return comps;
}

function genCanMergeReactive(c) {
  if (!c || c.enabled === false) return false;
  if (c.q || c.esr || c.srf || c.esl || c.lp || c.cp || c.tolVal) return false;
  return c.type === 'serL' || c.type === 'serC' || c.type === 'parL' || c.type === 'parC';
}

function genMergeAdjacentComps(comps, w0, zRef = 50) {
  const out = [];
  for (const raw of (comps || [])) {
    if (!raw) continue;
    out.push(raw);
    while (out.length >= 2) {
      const b = out[out.length - 1];
      const a = out[out.length - 2];
      if (!genCanMergeReactive(a) || !genCanMergeReactive(b)) break;
      const aSer = a.type === 'serL' || a.type === 'serC';
      const bSer = b.type === 'serL' || b.type === 'serC';
      if (aSer !== bSer) break;
      out.pop();
      out.pop();
      let merged = null;
      if (aSer) {
        if (a.type === 'serL' && b.type === 'serL') {
          const L = a.val * (a.unit || 1) + b.val * (b.unit || 1);
          if (L >= 1e-14) merged = genMakeL('serL', L);
        } else if (a.type === 'serC' && b.type === 'serC') {
          const c1 = a.val * (a.unit || 1);
          const c2 = b.val * (b.unit || 1);
          const cNet = (c1 * c2) / (c1 + c2);
          if (cNet >= 1e-16 && cNet <= 10) merged = genMakeC('serC', cNet);
        } else {
          const x1 = a.type === 'serL' ? w0 * (a.val * (a.unit || 1)) : -1 / (w0 * a.val * (a.unit || 1));
          const x2 = b.type === 'serL' ? w0 * (b.val * (b.unit || 1)) : -1 / (w0 * b.val * (b.unit || 1));
          merged = genMakeReactanceComp('series', x1 + x2, w0, zRef);
        }
      } else {
        if (a.type === 'parC' && b.type === 'parC') {
          const cNet = a.val * (a.unit || 1) + b.val * (b.unit || 1);
          if (cNet >= 1e-16) merged = genMakeC('parC', cNet);
        } else if (a.type === 'parL' && b.type === 'parL') {
          const l1 = a.val * (a.unit || 1);
          const l2 = b.val * (b.unit || 1);
          const lNet = (l1 * l2) / (l1 + l2);
          if (lNet >= 1e-14 && lNet <= 10) merged = genMakeL('parL', lNet);
        } else {
          const b1 = a.type === 'parC' ? w0 * (a.val * (a.unit || 1)) : -1 / (w0 * a.val * (a.unit || 1));
          const b2 = b.type === 'parC' ? w0 * (b.val * (b.unit || 1)) : -1 / (w0 * b.val * (b.unit || 1));
          merged = genMakeReactanceComp('shunt', b1 + b2, w0, zRef);
        }
      }
      if (merged) out.push(merged);
    }
  }
  return out;
}

// DC path analysis from Load -> Source across the ladder
function genAnalyzeDc(comps) {
  let seriesDcPass = true;
  let hasGndShort = false;
  for (const c of comps || []) {
    if (!c || c.enabled === false) continue;
    if (c.type === 'serC' || c.type === 'openSeriesStub' || c.type === 'transformer') {
      seriesDcPass = false;
    } else if (c.type === 'parL' || c.type === 'shortShuntStub') {
      hasGndShort = true;
    } else if (c.type === 'subgroup') {
      const els = (c.elements || []).filter(e => e.enabled !== false);
      if (c.mount === 'series') {
        if (c.groupType === 'parallel') {
          if (!els.some(e => e.kind === 'R' || e.kind === 'L')) seriesDcPass = false;
        } else {
          if (els.some(e => e.kind === 'C')) seriesDcPass = false;
        }
      } else {
        if (c.groupType === 'parallel') {
          if (els.some(e => e.kind === 'L')) hasGndShort = true;
        } else {
          if (els.length > 0 && els.every(e => e.kind === 'L')) hasGndShort = true;
        }
      }
    }
  }
  const dcState = !seriesDcPass ? 'block' : (hasGndShort ? 'gnd-short' : 'pass');
  return { dcState, seriesDcPass, hasGndShort };
}

function genClassifyMatchResponse(comps) {
  if (!comps || !comps.length) return 'flat';
  const types = comps.map(c => c.type);
  if (types.some(t => genStubTypes.has(t))) return 'stub';
  if (types.some(t => t === 'seriesTL' || t === 'qwave')) return 'bp';
  const hasSerL = types.includes('serL');
  const hasParC = types.includes('parC');
  const hasSerC = types.includes('serC');
  const hasParL = types.includes('parL');
  const hasR = types.includes('serR') || types.includes('parR');
  if (!hasSerL && !hasParC && !hasSerC && !hasParL && hasR) return 'flat';
  if ((hasSerL || hasParC) && !hasSerC && !hasParL) return 'lp';
  if ((hasSerC || hasParL) && !hasSerL && !hasParC) return 'hp';
  return 'bp';
}

function genCountPhysicalComps(comps) {
  let count = 0;
  for (const c of comps || []) {
    if (!c || c.enabled === false) continue;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      count += c.elements.filter(e => e && e.enabled !== false).length;
    } else {
      count += 1;
    }
  }
  return count;
}

function genCompsFingerprint(comps) {
  return (comps || []).map(c => {
    if (c.type === 'subgroup') {
      return `G(${c.mount},${c.groupType}:` +
        (c.elements || []).map(e => `${e.kind}:${Number((e.val * (e.unit || 1)).toPrecision(5))}`).join(',') + ')';
    }
    if (c.type === 'seriesTL' || c.type === 'openShuntStub' || c.type === 'shortShuntStub' || c.type === 'openSeriesStub' || c.type === 'shortSeriesStub') {
      return `${c.type}(${Number(c.ztl.toPrecision(5))},${Number(c.val.toPrecision(5))})`;
    }
    if (c.type === 'qwave') return `qwave(${Number(c.val.toPrecision(5))})`;
    return `${c.type}(${Number((c.val * (c.unit || 1)).toPrecision(5))})`;
  }).join('|');
}

function genEvalAndCheck(sol, cfg) {
  const f0Hz = Math.max(1e-3, sol.f0Val * sol.f0Unit);
  const simState = {
    Z0: sol.Z0,
    f0Val: sol.f0Val,
    f0Unit: sol.f0Unit,
    ZS: sol.ZS,
    ZL: sol.ZL,
    sourceMode: sol._portMeta?.sourceMode || 'fixed',
    sourceS1P: sol._portMeta?.sourceS1P || null,
    loadMode: sol._portMeta?.loadMode || 'fixed',
    loadS1P: sol._portMeta?.loadS1P || null,
    _ignoreParasitics: false
  };
  const net = computeNet(sol.comps, simState, f0Hz, 24, interpTS);
  const pS = calcPortS2P(sol.comps, simState, f0Hz, interpTS);
  const s11Mag = C.abs(pS.s11);
  const s21Mag = C.abs(pS.s21);
  const rlDb = s11Mag < 1e-7 ? 140 : -20 * Math.log10(s11Mag);
  const s21Db = s21Mag < 1e-6 ? -120 : 20 * Math.log10(s21Mag);
  const vswr = s11Mag >= 0.9995 ? 999 : (1 + s11Mag) / (1 - s11Mag);
  const maxQ = Number.isFinite(net.maxQ) ? net.maxQ : 999;

  sol.metrics = { rlDb, s21Db, vswr, maxQ };
  if (sol._bandMetrics) {
    sol.metrics.worstRlDb = sol._bandMetrics.worstRlDb;
    sol.metrics.avgRlDb = sol._bandMetrics.avgRlDb;
    sol.metrics.bandResults = sol._bandMetrics.bandResults;
  }

  if (cfg.stopbandEnabled && (cfg.category === 'filter' || cfg.category === 'matchfilter' || (cfg.category === 'tune' && (cfg.tuneGoal === 'lp_filter' || cfg.tuneGoal === 'hp_filter' || cfg.tuneGoal === 'bp_filter' || cfg.tuneGoal === 'bs_filter')))) {
    const fStopHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 2.0) * (Number(cfg.stopFreqUnit) || 1e9));
    const pStop = calcPortS2P(sol.comps, simState, fStopHz, interpTS);
    const s21StopMag = Math.max(1e-6, C.abs(pStop.s21));
    const stopAtten = -20 * Math.log10(s21StopMag);
    sol.metrics.stopAttenDb = stopAtten;
  }

  // 1-octave roll-off sharpness (dB/oct) for filters
  const isFilterCat = cfg.category === 'filter' || cfg.category === 'matchfilter';
  if (isFilterCat) {
    const ft = cfg.filterType || 'LP';
    const bwHz = Math.max(1e-3, (Number(cfg.filterBwVal) || 200) * (Number(cfg.filterBwUnit) || 1e6));
    let fOct = f0Hz * 2;
    if (ft === 'HP') fOct = Math.max(1e-3, f0Hz * 0.5);
    else if (ft === 'BP') fOct = f0Hz + bwHz; // Ω ≈ 2 (1 octave outside passband edge)
    else if (ft === 'BS') fOct = f0Hz; // Center notch depth
    const pOct = calcPortS2P(sol.comps, simState, fOct, interpTS);
    const roDb = -20 * Math.log10(Math.max(1e-6, C.abs(pOct.s21)));
    sol.metrics.rolloffDbOct = roDb;
  }

  const { dcState } = genAnalyzeDc(sol.comps);
  sol.dcState = dcState;

  const violations = Array.isArray(sol._baseViolations) ? sol._baseViolations.slice() : [];

  if (cfg.dcGoal === 'pass' && sol.dcState !== 'pass') {
    violations.push(sol.dcState === 'gnd-short' ? 'Shorts DC to GND (need DC pass)' : 'Blocks DC (need DC pass)');
  } else if (cfg.dcGoal === 'block' && sol.dcState !== 'block') {
    violations.push('Does not block DC between ports');
  } else if (cfg.dcGoal === 'gnd' && sol.dcState !== 'gnd-short') {
    violations.push(sol.dcState === 'block' ? 'Blocks DC without shunt GND path' : 'No shunt DC path to GND');
  }

  if (cfg.responseGoal === 'lp' && sol.responseKind !== 'lp') {
    violations.push(`Response is ${sol.responseKind.toUpperCase()} (need LP)`);
  } else if (cfg.responseGoal === 'hp' && sol.responseKind !== 'hp') {
    violations.push(`Response is ${sol.responseKind.toUpperCase()} (need HP)`);
  }

  if (isFilterCat && cfg.filterPriority && cfg.filterPriority !== 'any') {
    const resp = sol._fResp || (sol.family && sol.family.startsWith('filter-') ? sol.family.slice(7) : '');
    if (cfg.filterPriority === 'flat' && resp && resp !== 'butterworth') {
      violations.push('Not maximally flat (Butterworth)');
    } else if (cfg.filterPriority === 'steep' && resp && resp !== 'chebyshev') {
      violations.push('Not steepest roll-off (Chebyshev)');
    } else if (cfg.filterPriority === 'phase' && resp && resp !== 'bessel') {
      violations.push('Not linear phase (Bessel)');
    }
  }

  if (isFilterCat && cfg.maxRippleEnabled) {
    const maxRip = Math.max(0, Number(cfg.maxRippleDb) || 0.5);
    const solRip = Number.isFinite(sol._rippleDb) ? sol._rippleDb : (String(sol.family || '').includes('chebyshev') ? (Number(cfg.rippleDb) || 0.5) : 0);
    if (solRip > maxRip + 1e-4) {
      violations.push(`Passband ripple ${solRip.toFixed(2)} dB > max ${maxRip} dB`);
    }
  }

  if (isFilterCat && cfg.minRolloffEnabled && Number.isFinite(sol.metrics.rolloffDbOct)) {
    const minRo = Math.max(1, Number(cfg.minRolloffDbOct) || 18);
    if (sol.metrics.rolloffDbOct < minRo - 0.15) {
      violations.push(`Roll-off ${sol.metrics.rolloffDbOct.toFixed(1)} dB/oct < ${minRo} dB/oct`);
    }
  }

  if (cfg.minRlEnabled) {
    const minRlTarget = Number(cfg.minRlDb) || 15;
    const chkRl = Number.isFinite(sol.metrics.worstRlDb) ? sol.metrics.worstRlDb : rlDb;
    if (chkRl < minRlTarget - 0.05) {
      violations.push(Number.isFinite(sol.metrics.worstRlDb)
        ? `Band Min RL = ${chkRl.toFixed(1)} dB < min ${minRlTarget} dB`
        : `RL = ${rlDb.toFixed(1)} dB < min ${minRlTarget} dB`);
    }
  }

  const checkIl = cfg.maxIlEnabled && !(cfg.category === 'block' && (cfg.blockType === 'atten' || cfg.blockType === 'splitter'));
  if (checkIl) {
    const maxIl = Math.max(0, Number(cfg.maxIlDb) || 0.5);
    let passIlDb = Math.max(0, -s21Db);
    // For LP/HP/BS filters (or matching Tuner goals), f0 is the cutoff/notch, so check insertion loss inside the passband
    const tuneFiltGoal = cfg.category === 'tune' ? (cfg.tuneGoal || '') : '';
    const isLpPass = (isFilterCat && cfg.filterType === 'LP') || tuneFiltGoal === 'lp_filter';
    const isHpPass = (isFilterCat && cfg.filterType === 'HP') || tuneFiltGoal === 'hp_filter';
    const isBsPass = (isFilterCat && cfg.filterType === 'BS') || tuneFiltGoal === 'bs_filter';
    if (isLpPass || isHpPass || isBsPass) {
      const bwHzPass = Math.max(1e-3, (Number(cfg.filterBwVal) || 200) * (Number(cfg.filterBwUnit) || 1e6));
      const fbwPass = Math.max(0.05, Math.min(0.6, bwHzPass / Math.max(1e-3, f0Hz)));
      const fPass = isLpPass ? Math.max(1e-3, f0Hz * 0.15) : (isHpPass ? f0Hz * 6.0 : Math.max(1e-3, f0Hz * Math.exp(-2.2 * fbwPass)));
      const pPass = calcPortS2P(sol.comps, simState, fPass, interpTS);
      passIlDb = Math.max(0, -20 * Math.log10(Math.max(1e-6, C.abs(pPass.s21))));
    }
    if (passIlDb > maxIl + 0.02) {
      violations.push(`IL = ${passIlDb.toFixed(2)} dB > max ${maxIl} dB`);
    }
  }

  if (cfg.maxQEnabled && maxQ > (Number(cfg.maxQ) || 8) + 1e-6) {
    violations.push(`Peak Q = ${maxQ.toFixed(1)} > max ${cfg.maxQ}`);
  }

  const compCount = genCountPhysicalComps(sol.comps);
  if (cfg.maxCompsEnabled) {
    const maxCompsLim = Math.max(1, Math.round(Number(cfg.maxComps) || 4));
    if (compCount > maxCompsLim) {
      violations.push(`${compCount} elements > max ${maxCompsLim}`);
    }
  }

  if (cfg.stopbandEnabled && Number.isFinite(sol.metrics.stopAttenDb)) {
    const reqAtten = Math.max(0, Number(cfg.stopAttenDb) || 30);
    if (sol.metrics.stopAttenDb < reqAtten - 0.1) {
      violations.push(`Stopband atten ${sol.metrics.stopAttenDb.toFixed(1)} dB < ${reqAtten} dB`);
    }
  }

  const checkLumpedRange = (siVal, kind) => {
    if (!cfg.rangeEnabled) return;
    if (kind === 'L') {
      const nH = siVal * 1e9;
      if (nH < cfg.minLnH - 1e-6 || nH > cfg.maxLnH + 1e-6) {
        violations.push(`L = ${nH < 10 ? nH.toFixed(2) : nH.toFixed(1)} nH out of [${cfg.minLnH}, ${cfg.maxLnH}] nH`);
      }
    } else if (kind === 'C') {
      const pF = siVal * 1e12;
      if (pF < cfg.minCpF - 1e-6 || pF > cfg.maxCpF + 1e-6) {
        violations.push(`C = ${pF < 10 ? pF.toFixed(2) : pF.toFixed(1)} pF out of [${cfg.minCpF}, ${cfg.maxCpF}] pF`);
      }
    }
  };

  let usesInductor = false;
  let usesStub = false;

  for (const c of sol.comps) {
    if (!c || c.enabled === false) continue;
    if (genStubTypes.has(c.type)) usesStub = true;
    if (c.type === 'serL' || c.type === 'parL') {
      usesInductor = true;
      checkLumpedRange(c.val * (c.unit || 1), 'L');
    } else if (c.type === 'serC' || c.type === 'parC') {
      checkLumpedRange(c.val * (c.unit || 1), 'C');
    } else if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      for (const el of c.elements) {
        if (!el || el.enabled === false) continue;
        if (el.kind === 'L') usesInductor = true;
        checkLumpedRange(el.val * (el.unit || 1), el.kind);
      }
    }
  }

  if (cfg.noInductors && usesInductor) {
    violations.push('Uses inductor(s)');
  }
  if (cfg.noStubs && usesStub) {
    violations.push('Uses transmission-line stub(s)');
  }

  sol.violations = [...new Set(violations)];
  sol.feasible = sol.violations.length === 0;
  return sol;
}

function genBuildSolution(opts, cfg) {
  const Z0 = Math.max(0.1, Number(cfg.Z0) || 50);
  const f0Val = Number(opts.f0Val) > 0 ? Number(opts.f0Val) : (Number(cfg.f0Val) > 0 ? Number(cfg.f0Val) : 1.0);
  const f0Unit = Number(opts.f0Unit) > 0 ? Number(opts.f0Unit) : (Number(cfg.f0Unit) > 0 ? Number(cfg.f0Unit) : 1e9);
  const f0Hz = f0Val * f0Unit;
  const bwInfo = genFormatBw(opts.bwHz || f0Hz * 0.4);
  const comps = opts.skipESeriesSnap
    ? (opts.comps || [])
    : genSnapCompsToESeries(opts.comps || [], cfg.eSeries);

  const sol = {
    id: opts.id,
    family: opts.family,
    name: opts.name,
    shortLabel: opts.shortLabel,
    summary: opts.summary,
    note: opts.note || '',
    responseKind: opts.responseKind || genClassifyMatchResponse(comps),
    dcState: 'pass',
    comps,
    ZS: opts.ZS ? { re: opts.ZS.re, im: opts.ZS.im } : { re: cfg.ZS.re, im: cfg.ZS.im },
    ZL: opts.ZL ? { re: opts.ZL.re, im: opts.ZL.im } : { re: cfg.ZL.re, im: cfg.ZL.im },
    Z0,
    f0Val,
    f0Unit,
    bwVal: bwInfo.bwVal,
    bwUnit: bwInfo.bwUnit,
    sweepEnabled: true,
    targets: opts.targets || {
      matchEnabled: true,
      matchMode: 'rl',
      matchVal: cfg.minRlEnabled ? (Number(cfg.minRlDb) || 15) : 20,
      qEnabled: Boolean(cfg.maxQEnabled),
      qVal: Number(cfg.maxQ) || 8,
      refEnabled: false,
      refRe: Z0,
      refIm: 0
    },
    metrics: { rlDb: 0, s21Db: 0, vswr: 1, maxQ: 0 },
    violations: [],
    feasible: true,
    highlightBands: Array.isArray(opts.highlightBands) ? opts.highlightBands : null,
    _bandMetrics: opts._bandMetrics || null,
    _baseViolations: opts._baseViolations || [],
    _topo: opts._topo || null,
    _orderRank: opts._orderRank || 0,
    _filterN: opts._filterN || 0,
    _passRl: opts._passRl ?? null,
    _portMeta: opts._portMeta || cfg._portMeta || null
  };
  return genEvalAndCheck(sol, cfg);
}

function genNormalizeCfg(rawCfg) {
  const cfg = {
    ...DEFAULT_GEN_CONFIG,
    ...(rawCfg || {}),
    ZS: { ...DEFAULT_GEN_CONFIG.ZS, ...((rawCfg && rawCfg.ZS) || {}) },
    ZL: { ...DEFAULT_GEN_CONFIG.ZL, ...((rawCfg && rawCfg.ZL) || {}) },
    matchBands: Array.isArray(rawCfg && rawCfg.matchBands) && rawCfg.matchBands.length
      ? rawCfg.matchBands.slice(0, 3).map(b => ({ ...b }))
      : DEFAULT_GEN_CONFIG.matchBands.map(b => ({ ...b })),
    tuneLockedIds: Array.isArray(rawCfg && rawCfg.tuneLockedIds) ? rawCfg.tuneLockedIds.slice() : []
  };
  if (cfg.matchFamily === 'all') cfg.matchFamily = 'any';
  if (!['fixed', 'snp'].includes(cfg.matchLoadMode)) cfg.matchLoadMode = 'fixed';
  if (!['f0', 'broadband', 'multiband'].includes(cfg.matchScope)) cfg.matchScope = 'f0';
  if (!['balanced', 'max_rl', 'low_comp', 'low_q'].includes(cfg.matchPref)) cfg.matchPref = 'balanced';
  if (cfg.blockType === 'wilkinson') {
    cfg.blockType = 'splitter';
    cfg.splitterType = 'wilkinson';
  }
  if (!['mobile', 'desktop', 'advanced'].includes(cfg.uiMode)) {
    cfg.uiMode = 'desktop';
  }
  return cfg;
}

// ==================== A) IMPEDANCE MATCHING SYNTHESIZERS ====================
function genSolveLSection(w0, Zfrom, Ztarget, zRef = 50) {
  const out = [];
  const RL = Zfrom.re, XL = Zfrom.im;
  const RT = Ztarget.re, XT = Ztarget.im;
  const ref = Math.max(RL, RT, zRef || 50);

  if (Math.hypot(RL - RT, XL - XT) < 1e-4 * ref) {
    return [{ comps: [], kind: 'direct', topo: 'direct', rootIdx: 0 }];
  }

  const glDen = RL * RL + XL * XL;
  const gtDen = RT * RT + XT * XT;
  if (glDen <= 1e-18 || gtDen <= 1e-18 || RL <= 1e-9 || RT <= 1e-9) return out;

  const GL = RL / glDen, BL = -XL / glDen;
  const GT = RT / gtDen, BT = -XT / gtDen;
  const RLp = 1 / GL, RTp = 1 / GT;

  // Topology A: Shunt B1 at Zfrom (comps[0]) + Series X2 toward Ztarget (comps[1])
  if (RT <= RLp * (1 + 1e-9)) {
    const u = Math.max(0, GL / RT - GL * GL);
    const sqU = Math.sqrt(u);
    const roots = sqU < 1e-9 ? [0] : [sqU, -sqU];
    roots.forEach((bTot, idx) => {
      const B1 = bTot - BL;
      const X2 = (RT / GL) * bTot + XT;
      const c1 = genMakeReactanceComp('shunt', B1, w0, ref);
      const c2 = genMakeReactanceComp('series', X2, w0, ref);
      const comps = [c1, c2].filter(Boolean);
      const rk = genClassifyMatchResponse(comps);
      const kind = rk === 'lp' ? 'LP' : (rk === 'hp' ? 'HP' : (idx === 0 ? 'Root +' : 'Root −'));
      out.push({ comps, kind, topo: 'shunt-load', rootIdx: idx, rk });
    });
  }

  // Topology B: Series X1 at Zfrom (comps[0]) + Shunt B2 toward Ztarget (comps[1])
  if (RL <= RTp * (1 + 1e-9)) {
    const v = Math.max(0, RL / GT - RL * RL);
    const sqV = Math.sqrt(v);
    const roots = sqV < 1e-9 ? [0] : [sqV, -sqV];
    roots.forEach((xTot, idx) => {
      const X1 = xTot - XL;
      const B2 = (GT / RL) * xTot + BT;
      const c1 = genMakeReactanceComp('series', X1, w0, ref);
      const c2 = genMakeReactanceComp('shunt', B2, w0, ref);
      const comps = [c1, c2].filter(Boolean);
      const rk = genClassifyMatchResponse(comps);
      const kind = rk === 'lp' ? 'LP' : (rk === 'hp' ? 'HP' : (idx === 0 ? 'Root +' : 'Root −'));
      out.push({ comps, kind, topo: 'series-load', rootIdx: idx, rk });
    });
  }

  return out;
}

function genSynthesizeL(cfg, f0Hz, w0, Z0, ZS, ZL) {
  const out = [];
  const zRef = Math.max(ZS.re, ZL.re, Z0);

  if (Math.hypot(ZL.re - ZS.re, ZL.im + ZS.im) < 1e-4 * zRef) {
    out.push(genBuildSolution({
      id: 'gen-l-direct',
      family: 'L',
      name: 'Direct Connection (Already Matched)',
      shortLabel: 'Direct',
      summary: `Z_L = Z_S* (${genFmtZ(ZL)}) · No reactive components needed`,
      note: 'Load is already conjugate-matched to the source.',
      responseKind: 'flat',
      comps: [],
      bwHz: f0Hz * 0.4,
      _orderRank: 1
    }, cfg));
    return out;
  }

  const sects = genSolveLSection(w0, ZL, { re: ZS.re, im: -ZS.im }, zRef);
  sects.forEach((sec) => {
    const comps = sec.comps;
    const rk = sec.rk || genClassifyMatchResponse(comps);
    const { hasGndShort } = genAnalyzeDc(comps);
    const isShuntFirst = sec.topo === 'shunt-load';
    const tag = sec.kind;
    out.push(genBuildSolution({
      id: `gen-l-${isShuntFirst ? 'a' : 'b'}-${sec.rootIdx}`,
      family: 'L',
      name: `L-Match ${tag} (${isShuntFirst ? 'Shunt at Load' : 'Series at Load'})`,
      shortLabel: `L-${tag} (${isShuntFirst ? 'Shunt-L' : 'Ser-L'})`,
      summary: comps.map(x => `${x.type === 'parC' || x.type === 'parL' ? 'Shunt' : 'Ser'} ${x.type.slice(-1)}`).join(' → ') + ` · ${genFmtZ(ZL)} → ${genFmtZ(ZS)}`,
      note: hasGndShort && comps.some(x => x.type === 'serC')
        ? (isShuntFirst
          ? 'Series C isolates ports at DC; shunt L provides a DC ground return at Load.'
          : 'Series C isolates Load at DC; shunt L provides DC ground return at Source.')
        : (isShuntFirst ? 'Shunt element at Load + Series element toward Source.' : 'Series element at Load + Shunt element toward Source.'),
      responseKind: rk,
      comps,
      bwHz: f0Hz * 0.4,
      _orderRank: (isShuntFirst ? 2 : 4) + sec.rootIdx
    }, cfg));
  });

  return out;
}

function genSynthesizeL2(cfg, f0Hz, w0, Z0, ZS, ZL) {
  const out = [];
  const RS = ZS.re, XS = ZS.im;
  const RL = ZL.re, XL = ZL.im;
  const zRef = Math.max(RS, RL, Z0);

  // Skip degenerate equal-real or already-matched cases where single-stage L is strictly identical
  if (Math.abs(RS - RL) < 1e-3 && Math.abs(XS) < 1e-3 && Math.abs(XL) < 1e-3) return out;
  if (Math.hypot(RL - RS, XL + XS) < 1e-4 * zRef) return out;

  const Rm = Math.sqrt(RS * RL);
  const Zmid = { re: Rm, im: 0 };
  const Zstar = { re: RS, im: -XS };

  const s1List = genSolveLSection(w0, ZL, Zmid, zRef).filter(s => s.comps.length > 0);
  const s2List = genSolveLSection(w0, Zmid, Zstar, zRef).filter(s => s.comps.length > 0);
  if (!s1List.length || !s2List.length) return out;

  const simCheck = {
    Z0,
    f0Val: cfg.f0Val || 1.0,
    f0Unit: cfg.f0Unit || 1e9,
    ZS,
    ZL,
    sourceMode: 'fixed',
    loadMode: 'fixed',
    _ignoreParasitics: false
  };

  const seenFp = new Set();
  let emitIdx = 0;

  for (const s1 of s1List) {
    for (const s2 of s2List) {
      const merged = genMergeAdjacentComps([...s1.comps, ...s2.comps], w0, zRef);
      if (merged.length < 3) continue; // Redundant with single-stage L
      const pCheck = calcPortS2P(merged, simCheck, f0Hz);
      if (C.abs(pCheck.s11) >= 1e-4) continue;

      const fp = genCompsFingerprint(merged);
      if (seenFp.has(fp)) continue;
      seenFp.add(fp);

      const k1 = (s1.kind === 'LP' || s1.kind === 'HP') ? s1.kind : 'L';
      const k2 = (s2.kind === 'LP' || s2.kind === 'HP') ? s2.kind : 'L';
      const pairLbl = `${k1}–${k2}`;
      const pairSlug = `${k1.toLowerCase()}-${k2.toLowerCase()}`;
      const rank = pairLbl === 'LP–LP' ? 6 : (pairLbl === 'HP–HP' ? 7 : (pairLbl === 'LP–HP' ? 8 : 9));
      const rk = genClassifyMatchResponse(merged);

      const elemStr = merged.map(x => `${x.type.startsWith('par') ? 'Shunt' : 'Ser'} ${x.type.slice(-1)}`).join(' → ');
      out.push(genBuildSolution({
        id: `gen-l2-${pairSlug}-${emitIdx++}`,
        family: 'L2',
        name: `2-Stage L-Match (${pairLbl})`,
        shortLabel: `L2 ${pairLbl}`,
        summary: `R_v = √(R_S·R_L) = ${Rm.toFixed(1)} Ω · ${elemStr}`,
        note: `Broadband 2-stage L cascade (${s1.comps.length}+${s2.comps.length} elements) transforming ${genFmtZ(ZL)} → ${Rm.toFixed(1)} Ω → ${genFmtZ(ZS)} with lower stage Q.`,
        responseKind: rk,
        comps: merged,
        bwHz: f0Hz * 0.7,
        _orderRank: rank
      }, cfg));
    }
  }

  return out;
}

function genSynthesizePi(cfg, f0Hz, w0, Z0, ZS, ZL) {
  const out = [];
  const RS = ZS.re, XS = ZS.im;
  const RL = ZL.re, XL = ZL.im;
  const gsDen = RS * RS + XS * XS;
  const glDen = RL * RL + XL * XL;
  const GS = RS / gsDen, BS = -XS / gsDen;
  const GL = RL / glDen, BL = -XL / glDen;
  const RSp = 1 / GS, RLp = 1 / GL;
  const Rmax = Math.max(RSp, RLp);
  const Rmin = Math.min(RSp, RLp);
  const Qmin = Math.sqrt(Math.max(0, Rmax / Rmin - 1));
  const Qeff = Math.max(Number(cfg.loadedQ) || 3.0, Qmin + 0.25);
  const Rv = Rmax / (1 + Qeff * Qeff);
  const Q1 = Math.sqrt(Math.max(0, RLp / Rv - 1));
  const Q2 = Math.sqrt(Math.max(0, RSp / Rv - 1));
  const zRef = Math.max(RSp, RLp, Z0);

  const modes = [
    { id: 'lp', s1: 1, s2: 1, label: 'Pi-Match LP (C–L–C)', shortLabel: 'Pi-LP', desc: 'Low-pass harmonic attenuation · DC pass' },
    { id: 'hp', s1: -1, s2: -1, label: 'Pi-Match HP (L–C–L)', shortLabel: 'Pi-HP', desc: 'High-pass DC block · Shunt L DC ground paths' }
  ];

  modes.forEach((m, idx) => {
    const B1 = m.s1 * (Q1 / RLp) - BL;
    const Xtot = (m.s1 * Q1 + m.s2 * Q2) * Rv;
    const B2 = m.s2 * (Q2 / RSp) - BS;
    const c1 = genMakeReactanceComp('shunt', B1, w0, zRef);
    const c2 = genMakeReactanceComp('series', Xtot, w0, zRef);
    const c3 = genMakeReactanceComp('shunt', B2, w0, zRef);
    const comps = [c1, c2, c3].filter(Boolean);
    const rk = genClassifyMatchResponse(comps);
    out.push(genBuildSolution({
      id: `gen-pi-${m.id}`,
      family: 'Pi',
      name: m.label,
      shortLabel: m.shortLabel,
      summary: `Q_eff = ${Qeff.toFixed(2)} (R_v = ${Rv.toFixed(1)} Ω) · ${m.desc}`,
      note: `Virtual intermediate resistance R_v = ${Rv.toFixed(2)} Ω (Q_min = ${Qmin.toFixed(2)}, Q_eff = ${Qeff.toFixed(2)}).`,
      responseKind: rk,
      comps,
      bwHz: f0Hz * (0.8 / Math.max(1, Qeff)),
      _orderRank: 10 + idx
    }, cfg));
  });

  return out;
}

function genSynthesizeT(cfg, f0Hz, w0, Z0, ZS, ZL) {
  const out = [];
  const RS = ZS.re, XS = ZS.im;
  const RL = ZL.re, XL = ZL.im;
  const Rmax = Math.max(RS, RL);
  const Rmin = Math.min(RS, RL);
  const Qmin = Math.sqrt(Math.max(0, Rmax / Rmin - 1));
  const Qeff = Math.max(Number(cfg.loadedQ) || 3.0, Qmin + 0.25);
  const Rv = Rmin * (1 + Qeff * Qeff);
  const Q1 = Math.sqrt(Math.max(0, Rv / RL - 1));
  const Q2 = Math.sqrt(Math.max(0, Rv / RS - 1));
  const zRef = Math.max(RS, RL, Z0);

  const modes = [
    { id: 'lp', s1: 1, s2: 1, label: 'T-Match LP (L–C–L)', shortLabel: 'T-LP', desc: 'Low-pass response · DC pass' },
    { id: 'hp', s1: -1, s2: -1, label: 'T-Match HP (C–L–C)', shortLabel: 'T-HP', desc: 'High-pass DC block · Shunt L ESD return' }
  ];

  modes.forEach((m, idx) => {
    const X1 = m.s1 * Q1 * RL - XL;
    const Btot = (m.s1 * Q1 + m.s2 * Q2) / Rv;
    const X2 = m.s2 * Q2 * RS - XS;
    const c1 = genMakeReactanceComp('series', X1, w0, zRef);
    const c2 = genMakeReactanceComp('shunt', Btot, w0, zRef);
    const c3 = genMakeReactanceComp('series', X2, w0, zRef);
    const comps = [c1, c2, c3].filter(Boolean);
    const rk = genClassifyMatchResponse(comps);
    out.push(genBuildSolution({
      id: `gen-t-${m.id}`,
      family: 'T',
      name: m.label,
      shortLabel: m.shortLabel,
      summary: `Q_eff = ${Qeff.toFixed(2)} (R_v = ${Rv.toFixed(1)} Ω) · ${m.desc}`,
      note: `Virtual intermediate resistance R_v = ${Rv.toFixed(2)} Ω (Q_min = ${Qmin.toFixed(2)}, Q_eff = ${Qeff.toFixed(2)}).`,
      responseKind: rk,
      comps,
      bwHz: f0Hz * (0.8 / Math.max(1, Qeff)),
      _orderRank: 15 + idx
    }, cfg));
  });

  return out;
}

function genSynthesizeQWave(cfg, f0Hz, w0, Z0, ZS, ZL) {
  const out = [];
  const RS = ZS.re, XS = ZS.im;
  const RL = ZL.re, XL = ZL.im;
  const zRef = Math.max(RS, RL, Z0);
  const isReal = Math.abs(XS) <= 1e-3 && Math.abs(XL) <= 1e-3;
  const ZcReal = Math.sqrt(RS * RL);

  if (isReal) {
    const tl = genMakeTL('seriesTL', ZcReal, 90);
    out.push(genBuildSolution({
      id: 'gen-qw-ideal',
      family: 'qwave',
      name: 'Quarter-Wave (λ/4) Transformer',
      shortLabel: 'λ/4 Line',
      summary: `90° T-Line · Z_c = √(R_S·R_L) = ${ZcReal.toFixed(2)} Ω`,
      note: 'Pure quarter-wavelength transformer matching real port resistances at f₀ and odd harmonics.',
      responseKind: 'bp',
      comps: [tl],
      bwHz: f0Hz * 0.6,
      _orderRank: 20
    }, cfg));
    return out;
  }

  // Reactive port(s): 1) Reactance-cancelled seriesTL
  const cLoad = genMakeReactanceComp('series', -XL, w0, zRef);
  const cSrc = genMakeReactanceComp('series', -XS, w0, zRef);
  const tlMain = genMakeTL('seriesTL', ZcReal, 90);
  const cancelledComps = [cLoad, tlMain, cSrc].filter(Boolean);
  out.push(genBuildSolution({
    id: 'gen-qw-xcancel',
    family: 'qwave',
    name: 'Quarter-Wave + Series Reactance Cancel',
    shortLabel: 'λ/4 + X-Cancel',
    summary: `Series reactance tuning + 90° Z_c = ${ZcReal.toFixed(2)} Ω line`,
    note: 'Series reactive element(s) cancel jX_L / jX_S to present pure real resistances to the 90° λ/4 line.',
    responseKind: genClassifyMatchResponse(cancelledComps),
    comps: cancelledComps,
    bwHz: f0Hz * 0.5,
    _orderRank: 21
  }, cfg));

  // 2) Pure distributed (when X_S ≈ 0): seriesTL(tlZc, θ_rot) + seriesTL(sqrt(R_S * R_cross), 90°)
  if (Math.abs(XS) <= 1e-2 && Math.abs(XL) > 1e-3) {
    const Zc1 = Math.max(0.1, Number(cfg.tlZc) || Z0);
    const gL = C.div(C.sub(ZL, C.c(Zc1, 0)), C.add(ZL, C.c(Zc1, 0)));
    const magG = C.abs(gL);
    const phiDeg = (C.arg(gL) * 180) / Math.PI;
    const normDeg = (d) => {
      const r = ((d % 180) + 180) % 180;
      return r < 1e-4 ? 180 : r;
    };
    const theta1 = normDeg(phiDeg / 2);
    const rCross1 = Zc1 * ((1 + magG) / Math.max(1e-9, 1 - magG));
    const theta2 = normDeg((phiDeg - 180) / 2);
    const rCross2 = Zc1 * (Math.max(1e-9, 1 - magG) / (1 + magG));
    const useFirst = theta1 <= theta2;
    const thetaRot = useFirst ? theta1 : theta2;
    const rCross = useFirst ? rCross1 : rCross2;
    const Zc2 = Math.sqrt(RS * rCross);

    const tlRot = genMakeTL('seriesTL', Zc1, thetaRot);
    const tlQ = genMakeTL('seriesTL', Zc2, 90);
    out.push(genBuildSolution({
      id: 'gen-qw-dist',
      family: 'qwave',
      name: 'Pure Distributed 2-Section λ/4 Match',
      shortLabel: '2-TL λ/4',
      summary: `${thetaRot.toFixed(1)}° (${Zc1.toFixed(1)} Ω) + 90° (${Zc2.toFixed(1)} Ω) · Inductor-free`,
      note: `Rotates Z_L along ${Zc1.toFixed(1)} Ω line to real resistance ${rCross.toFixed(1)} Ω, then 90° line transforms to R_S = ${RS.toFixed(1)} Ω.`,
      responseKind: 'bp',
      comps: [tlRot, tlQ],
      bwHz: f0Hz * 0.5,
      _orderRank: 22
    }, cfg));
  }

  return out;
}

function genSolveSingleStubOrder(Zc, Zfrom, Zto) {
  const Yfrom = C.div(C.c(1), Zfrom);
  const Yto = C.div(C.c(1), Zto);
  const gL = Zc * Yfrom.re;
  const bL = Zc * Yfrom.im;
  const gT = Zc * Yto.re;
  const bS = Zc * Yto.im;

  const A = gT * (gL * gL + bL * bL) - gL;
  const B = -2 * gT * bL;
  const Cq = gT - gL;

  const tRoots = [];
  if (Math.abs(A) < 1e-11) {
    if (Math.abs(B) > 1e-11) tRoots.push(-Cq / B);
    tRoots.push(Infinity); // 90 deg
  } else {
    const disc = B * B - 4 * A * Cq;
    if (disc < -1e-9) return [];
    const sq = Math.sqrt(Math.max(0, disc));
    const t1 = (-B - sq) / (2 * A);
    const t2 = (-B + sq) / (2 * A);
    tRoots.push(t1);
    if (Math.abs(t2 - t1) > 1e-6) tRoots.push(t2);
  }

  const results = [];
  for (const t of tRoots) {
    let degD = Number.isFinite(t) ? (Math.atan(t) * 180) / Math.PI : 90;
    if (degD < -1e-6) degD += 180;
    if (Math.abs(degD) < 1e-4) degD = 0;

    const radD = (degD * Math.PI) / 180;
    const cs = Math.cos(radD);
    const sn = Math.sin(radD);
    const yFrom = C.c(gL, bL);
    const yLine = C.div(
      C.add(C.scale(yFrom, cs), C.c(0, sn)),
      C.add(C.c(cs, 0), C.mul(C.c(0, sn), yFrom))
    );
    const bIn = yLine.im;
    const bStub = -bIn - bS;

    // Open shunt stub: bStub = tan(theta_s)
    let degOpen = (Math.atan(bStub) * 180) / Math.PI;
    if (degOpen < -1e-6) degOpen += 180;
    if (Math.abs(degOpen) < 1e-4) degOpen = 0;

    // Short shunt stub: bStub = -cot(theta_s) => theta_s = atan2(1, -bStub)
    let degShort = (Math.atan2(1, -bStub) * 180) / Math.PI;
    if (degShort < -1e-6) degShort += 180;

    results.push({ degD, degOpen, degShort, bStub });
  }
  return results;
}

function genSynthesizeStub(cfg, f0Hz, Z0, ZS, ZL) {
  const out = [];
  const Zc = Math.max(0.1, Number(cfg.tlZc) || Z0);
  let reversed = false;
  let roots = genSolveSingleStubOrder(Zc, ZL, ZS);

  // If target conductance lies outside Z_L's SWR circle at Zc, swap to stub-at-Load + line-toward-Source
  if (!roots.length) {
    roots = genSolveSingleStubOrder(Zc, ZS, ZL);
    reversed = true;
  }

  roots.forEach((rt, idx) => {
    const branchLbl = roots.length > 1 ? ` (Branch ${idx + 1})` : '';
    const mkLine = () => genMakeTL('seriesTL', Zc, rt.degD);

    const openStub = genMakeTL('openShuntStub', Zc, rt.degOpen);
    const openComps = reversed ? [openStub, mkLine()] : [mkLine(), openStub];
    out.push(genBuildSolution({
      id: `gen-stub-open-${idx}`,
      family: 'stub',
      name: `Single-Stub Open${branchLbl}`,
      shortLabel: `Open Stub${roots.length > 1 ? ` #${idx + 1}` : ''}`,
      summary: reversed
        ? `Shunt Open ${rt.degOpen.toFixed(1)}° (at Load) + Series ${rt.degD.toFixed(1)}° · Z_c = ${Zc} Ω`
        : `Series ${rt.degD.toFixed(1)}° + Shunt Open ${rt.degOpen.toFixed(1)}° · Z_c = ${Zc} Ω`,
      note: reversed
        ? `Target conductance lay outside Z_L's ${Zc} Ω SWR circle, so the shunt open stub is placed at Load followed by the series line.`
        : `Open-circuited shunt stub (${rt.degOpen.toFixed(1)}°) passes DC and needs no ground via.`,
      responseKind: 'stub',
      comps: openComps,
      bwHz: f0Hz * 0.4,
      _orderRank: 30 + idx * 2
    }, cfg));

    const shortStub = genMakeTL('shortShuntStub', Zc, rt.degShort);
    const shortComps = reversed ? [shortStub, mkLine()] : [mkLine(), shortStub];
    out.push(genBuildSolution({
      id: `gen-stub-short-${idx}`,
      family: 'stub',
      name: `Single-Stub Short${branchLbl}`,
      shortLabel: `Short Stub${roots.length > 1 ? ` #${idx + 1}` : ''}`,
      summary: reversed
        ? `Shunt Short ${rt.degShort.toFixed(1)}° (at Load) + Series ${rt.degD.toFixed(1)}° · Z_c = ${Zc} Ω`
        : `Series ${rt.degD.toFixed(1)}° + Shunt Short ${rt.degShort.toFixed(1)}° · Z_c = ${Zc} Ω`,
      note: reversed
        ? `Target conductance lay outside Z_L's ${Zc} Ω SWR circle, so the shunt shorted stub is placed at Load; shorts DC to GND.`
        : `Short-circuited shunt stub (${rt.degShort.toFixed(1)}°) provides a DC/ESD ground return.`,
      responseKind: 'stub',
      comps: shortComps,
      bwHz: f0Hz * 0.4,
      _orderRank: 31 + idx * 2
    }, cfg));
  });

  return out;
}

// ==================== B) FILTER SYNTHESIZER ====================
function genComputeFilterPrototype(resp, N, rippleDb) {
  if (resp === 'butterworth') {
    const g = [];
    for (let k = 1; k <= N; k++) {
      g.push(2 * Math.sin(((2 * k - 1) * Math.PI) / (2 * N)));
    }
    return { g, gEnd: 1 };
  }
  if (resp === 'chebyshev') {
    const rDb = Math.max(0.01, Math.min(3.0, Number(rippleDb) || 0.5));
    const x = (rDb * Math.LN10) / 40;
    const cothX = (Math.exp(2 * x) + 1) / (Math.exp(2 * x) - 1);
    const beta = Math.log(cothX);
    const gamma = Math.sinh(beta / (2 * N));
    const a = [];
    const b = [];
    for (let k = 1; k <= N; k++) {
      a.push(Math.sin(((2 * k - 1) * Math.PI) / (2 * N)));
      const s = Math.sin((k * Math.PI) / N);
      b.push(gamma * gamma + s * s);
    }
    const g = [(2 * a[0]) / gamma];
    for (let k = 1; k < N; k++) {
      g.push((4 * a[k - 1] * a[k]) / (b[k - 1] * g[k - 1]));
    }
    let gEnd = 1;
    if (N % 2 === 0) {
      const th = Math.tanh(beta / 4);
      gEnd = 1 / (th * th); // coth²(beta / 4) > 1
    }
    return { g, gEnd };
  }
  // Bessel-Thomson (doubly-terminated 3 dB normalized, R_S = R_L = Z0)
  const table = genBesselG[N] || genBesselG[3];
  return { g: table.slice(), gEnd: 1 };
}

function genMakeSubgroupTank(mount, groupType, henries, farads) {
  const grp = createComp(mount === 'shunt' ? 'shuntSubgroup' : 'seriesSubgroup');
  grp.mount = mount;
  grp.groupType = groupType;
  const eL = genMakeSubL(henries);
  const eC = genMakeSubC(farads);
  grp.elements = [eL, eC];
  grp.selectedElemId = eL.id;
  grp.expanded = false;
  return grp;
}

function genBuildFilterComps(fType, g, Rref, w0, fbw, isPi) {
  const comps = [];
  const N = g.length;
  for (let k = 0; k < N; k++) {
    const gk = g[k];
    const isShuntEl = isPi ? (k % 2 === 0) : (k % 2 === 1);
    if (fType === 'LP') {
      if (isShuntEl) comps.push(genMakeC('parC', gk / (w0 * Rref)));
      else comps.push(genMakeL('serL', (gk * Rref) / w0));
    } else if (fType === 'HP') {
      if (isShuntEl) comps.push(genMakeL('parL', Rref / (w0 * gk)));
      else comps.push(genMakeC('serC', 1 / (w0 * gk * Rref)));
    } else if (fType === 'BP') {
      if (isShuntEl) {
        const Csh = gk / (w0 * Rref * fbw);
        const Lsh = (fbw * Rref) / (w0 * gk);
        comps.push(genMakeSubgroupTank('shunt', 'parallel', Lsh, Csh));
      } else {
        const Lser = (gk * Rref) / (w0 * fbw);
        const Cser = fbw / (w0 * gk * Rref);
        comps.push(genMakeSubgroupTank('series', 'series', Lser, Cser));
      }
    } else {
      // BS (Bandstop / Notch)
      if (isShuntEl) {
        const Lsh = Rref / (w0 * fbw * gk);
        const Csh = (fbw * gk) / (w0 * Rref);
        comps.push(genMakeSubgroupTank('shunt', 'series', Lsh, Csh));
      } else {
        const Lser = (fbw * gk * Rref) / w0;
        const Cser = 1 / (w0 * fbw * gk * Rref);
        comps.push(genMakeSubgroupTank('series', 'parallel', Lser, Cser));
      }
    }
  }
  return comps;
}

// Zobel m-Derived LPF / HPF section (T = shunt series-LC, Pi = series parallel-LC)
function genBuildMDerivedComps(fType, Z0, f0Hz, mRaw, isPi) {
  const m = Math.max(0.2, Math.min(0.95, Number(mRaw) || 0.6));
  const m2 = m * m;
  const oneMm2 = Math.max(1e-4, 1 - m2);
  if (fType === 'LP') {
    const Lk = Z0 / (Math.PI * f0Hz);
    const Ck = 1 / (Math.PI * f0Hz * Z0);
    const fInf = f0Hz / Math.sqrt(oneMm2);
    if (isPi) {
      const Csh = (m * Ck) / 2;
      const Lser = m * Lk;
      const Cser = (oneMm2 / (4 * m)) * Ck;
      return {
        fInf,
        comps: [genMakeC('parC', Csh), genMakeSubgroupTank('series', 'parallel', Lser, Cser), genMakeC('parC', Csh)]
      };
    }
    const Lser = (m * Lk) / 2;
    const Lsh = (oneMm2 / (4 * m)) * Lk;
    const Csh = m * Ck;
    return {
      fInf,
      comps: [genMakeL('serL', Lser), genMakeSubgroupTank('shunt', 'series', Lsh, Csh), genMakeL('serL', Lser)]
    };
  }
  // HP
  const Lk = Z0 / (4 * Math.PI * f0Hz);
  const Ck = 1 / (4 * Math.PI * f0Hz * Z0);
  const fInf = f0Hz * Math.sqrt(oneMm2);
  if (isPi) {
    const Lsh = (2 * Lk) / m;
    const Lser = ((4 * m) / oneMm2) * Lk;
    const Cser = Ck / m;
    return {
      fInf,
      comps: [genMakeL('parL', Lsh), genMakeSubgroupTank('series', 'parallel', Lser, Cser), genMakeL('parL', Lsh)]
    };
  }
  const Cser = (2 * Ck) / m;
  const Lsh = Lk / m;
  const Csh = ((4 * m) / oneMm2) * Ck;
  return {
    fInf,
    comps: [genMakeC('serC', Cser), genMakeSubgroupTank('shunt', 'series', Lsh, Csh), genMakeC('serC', Cser)]
  };
}

function genStopbandOmega(fType, f0Hz, bwHz, stopFreqHz) {
  if (!Number.isFinite(stopFreqHz) || stopFreqHz <= 0 || !Number.isFinite(f0Hz) || f0Hz <= 0) return null;
  if (fType === 'LP') {
    return stopFreqHz > f0Hz * (1 + 1e-6) ? stopFreqHz / f0Hz : null;
  }
  if (fType === 'HP') {
    return stopFreqHz < f0Hz * (1 - 1e-6) ? f0Hz / stopFreqHz : null;
  }
  const fbw = Math.max(1e-4, (bwHz || f0Hz * 0.2) / f0Hz);
  const x = Math.abs(stopFreqHz / f0Hz - f0Hz / stopFreqHz);
  if (fType === 'BP') {
    const om = x / fbw;
    return om > 1 + 1e-6 ? om : null;
  }
  if (x < 1e-9) return Infinity;
  const om = fbw / x;
  return om > 1 + 1e-6 ? om : null;
}

function genCalcAutoOrder(resp, fType, f0Hz, bwHz, stopFreqHz, stopAttenDb, rippleDb = 0.5, maxOrd = 7) {
  const omega = genStopbandOmega(fType, f0Hz, bwHz, stopFreqHz);
  if (omega === null) return null;
  const targetDb = Math.max(0, Number(stopAttenDb) || 30);
  const hiOrd = Math.max(2, Math.min(7, Math.round(maxOrd) || 7));
  if (!Number.isFinite(omega)) return 2;

  if (resp === 'butterworth') {
    for (let N = 2; N <= hiOrd; N++) {
      const atten = 10 * Math.log10(1 + Math.pow(omega, 2 * N));
      if (atten >= targetDb - 1e-6) return N;
    }
    return hiOrd;
  }
  if (resp === 'chebyshev') {
    const rDb = Math.max(0.01, Math.min(3.0, Number(rippleDb) || 0.5));
    const eps2 = Math.pow(10, rDb / 10) - 1;
    const ac = Math.acosh(omega);
    for (let N = 2; N <= hiOrd; N++) {
      const ch = Math.cosh(N * ac);
      const atten = 10 * Math.log10(1 + eps2 * ch * ch);
      if (atten >= targetDb - 1e-6) return N;
    }
    return hiOrd;
  }

  // Bessel: direct S21 check
  const Z0 = 50;
  const w0 = 2 * Math.PI * f0Hz;
  const fbw = Math.max(0.005, Math.min(1.5, (bwHz || f0Hz * 0.2) / f0Hz));
  const simSt = {
    Z0,
    f0Val: f0Hz / 1e9,
    f0Unit: 1e9,
    ZS: { re: Z0, im: 0 },
    ZL: { re: Z0, im: 0 },
    sourceMode: 'fixed',
    loadMode: 'fixed',
    _ignoreParasitics: false
  };
  for (let N = 2; N <= hiOrd; N++) {
    const { g } = genComputeFilterPrototype('bessel', N, rippleDb);
    const comps = genBuildFilterComps(fType, g, Z0, w0, fbw, true);
    const pStop = calcPortS2P(comps, simSt, stopFreqHz);
    const atten = -20 * Math.log10(Math.max(1e-9, C.abs(pStop.s21)));
    if (atten >= targetDb - 1e-6) return N;
  }
  return hiOrd;
}

function genSynthesizeFilters(cfg) {
  const warnings = [];
  const uiMode = ['mobile', 'desktop', 'advanced'].includes(cfg.uiMode) ? cfg.uiMode : 'desktop';
  const maxAutoOrd = uiMode === 'mobile' ? 5 : 7;
  const Z0 = Math.max(0.1, Number(cfg.Z0) || 50);
  const f0Val = Number(cfg.f0Val) > 0 ? Number(cfg.f0Val) : 1.0;
  const f0Unit = Number(cfg.f0Unit) > 0 ? Number(cfg.f0Unit) : 1e9;
  const f0Hz = f0Val * f0Unit;
  const w0 = 2 * Math.PI * f0Hz;

  const fType = ['LP', 'HP', 'BP', 'BS'].includes(cfg.filterType) ? cfg.filterType : 'LP';
  const rDb = Math.max(0.01, Math.min(3.0, Number(cfg.rippleDb) || 0.5));
  const bwRawHz = Math.max(1e-3, (Number(cfg.filterBwVal) || 200) * (Number(cfg.filterBwUnit) || 1e6));
  let fbw = bwRawHz / f0Hz;
  if ((fType === 'BP' || fType === 'BS') && (fbw < 0.005 || fbw > 1.5)) {
    fbw = Math.max(0.005, Math.min(1.5, fbw));
    warnings.push(`Fractional bandwidth clamped to ${(fbw * 100).toFixed(1)}% of f₀.`);
  }

  const rawResp = cfg.filterResp || 'any';
  const allowMDerived = uiMode === 'advanced' && (fType === 'LP' || fType === 'HP');
  if (rawResp === 'mderived' && fType !== 'LP' && fType !== 'HP') {
    warnings.push('m-Derived sections are defined for Low-Pass (LP) and High-Pass (HP) filters.');
  }
  const resps = rawResp === 'any'
    ? (uiMode === 'mobile'
        ? ['butterworth', 'chebyshev']
        : (allowMDerived ? ['butterworth', 'chebyshev', 'bessel', 'mderived'] : ['butterworth', 'chebyshev', 'bessel']))
    : (['butterworth', 'chebyshev', 'bessel', 'mderived'].includes(rawResp)
        ? (rawResp === 'mderived' && !allowMDerived ? ['butterworth'] : [rawResp])
        : ['butterworth']);

  const rawTopo = cfg.filterTopo || 'any';
  const topos = rawTopo === 'any' ? ['pi', 't'] : [rawTopo === 't' ? 't' : 'pi'];

  const isAutoOrder = cfg.filterOrder === 'any' || cfg.filterOrder === 'auto' || cfg.filterOrder === null || cfg.filterOrder === undefined;
  let explicitN = 3;
  if (!isAutoOrder) {
    explicitN = Math.round(Number(cfg.filterOrder) || 3);
    if (explicitN < 2 || explicitN > 7) {
      explicitN = Math.max(2, Math.min(7, explicitN));
      warnings.push(`Filter order clamped to ${explicitN} (supported range: 2–7).`);
    }
  }

  const stopFreqHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 2.0) * (Number(cfg.stopFreqUnit) || 1e9));
  const stopAttenDb = Math.max(0, Number(cfg.stopAttenDb) || 30);
  const stopOmega = cfg.stopbandEnabled ? genStopbandOmega(fType, f0Hz, bwRawHz, stopFreqHz) : null;
  const stopValid = stopOmega !== null;
  if (cfg.stopbandEnabled && !stopValid) {
    warnings.push(`Stopband frequency is not on the stopband side for ${fType}; check stopband frequency relative to f₀.`);
  }

  const rk = fType.toLowerCase();
  const typeLbl = fType === 'LP' ? 'LPF' : (fType === 'HP' ? 'HPF' : (fType === 'BP' ? 'BPF' : 'BSF'));
  const sweepBwHz = (fType === 'LP' || fType === 'HP')
    ? f0Hz * 1.8
    : Math.min(f0Hz * 1.8, Math.max(bwRawHz * 2.5, f0Hz * 0.35));

  const solutions = [];
  const respOrderMap = { butterworth: 0, chebyshev: 1, bessel: 2, mderived: 3 };

  for (const fResp of resps) {
    if (fResp === 'mderived') {
      const mVal = Math.max(0.2, Math.min(0.95, Number(cfg.mFactor) || 0.6));
      for (const topo of topos) {
        const isPi = topo === 'pi';
        const { fInf, comps } = genBuildMDerivedComps(fType, Z0, f0Hz, mVal, isPi);
        const fInfTxt = fInf >= 1e9 ? `${(fInf / 1e9).toFixed(3)} GHz` : (fInf >= 1e6 ? `${(fInf / 1e6).toFixed(2)} MHz` : `${(fInf / 1e3).toFixed(1)} kHz`);
        const topoLbl = isPi ? 'Pi (Series Parallel-LC)' : 'T (Shunt Series-LC)';
        const sol = genBuildSolution({
          id: `gen-flt-mderived-${rk}-${topo}`,
          family: 'filter-mderived',
          name: `m-Derived ${typeLbl} (${isPi ? 'Pi' : 'T'}, m=${mVal.toFixed(2)})`,
          shortLabel: `m-Der ${typeLbl} (${isPi ? 'Pi' : 'T'})`,
          summary: `${topoLbl} · f∞ = ${fInfTxt} · Z_S = Z_L = ${Z0} Ω`,
          note: `Zobel m-Derived ${typeLbl} section with m = ${mVal.toFixed(2)}, creating a sharp finite transmission zero (notch) at f∞ = ${fInfTxt}.`,
          responseKind: rk,
          comps,
          ZS: { re: Z0, im: 0 },
          ZL: { re: Z0, im: 0 },
          bwHz: Math.max(sweepBwHz, fType === 'LP' ? Math.min(f0Hz * 1.9, (fInf - f0Hz) * 2.6 + f0Hz * 0.4) : sweepBwHz),
          targets: {
            matchEnabled: false,
            matchMode: 'rl',
            matchVal: 15,
            qEnabled: Boolean(cfg.maxQEnabled),
            qVal: Number(cfg.maxQ) || 8,
            refEnabled: false,
            refRe: Z0,
            refIm: 0
          },
          _topo: topo,
          _filterN: 3,
          _fResp: 'mderived',
          _rippleDb: 0,
          _orderRank: 30 + (isPi ? 0 : 1)
        }, cfg);
        solutions.push(sol);
      }
      continue;
    }
    let orders;
    if (isAutoOrder) {
      let nMin = null;
      if (cfg.stopbandEnabled && stopValid) {
        nMin = genCalcAutoOrder(fResp, fType, f0Hz, bwRawHz, stopFreqHz, stopAttenDb, rDb, maxAutoOrd);
      }
      if (cfg.minRolloffEnabled) {
        const fOct = fType === 'HP' ? Math.max(1e-3, f0Hz * 0.5) : (fType === 'BP' ? f0Hz + bwRawHz : f0Hz * 2);
        const nRo = genCalcAutoOrder(fResp, fType, f0Hz, bwRawHz, fOct, Math.max(1, Number(cfg.minRolloffDbOct) || 18), rDb, maxAutoOrd);
        if (nRo !== null) nMin = nMin !== null ? Math.max(nMin, nRo) : nRo;
      }
      if (nMin !== null) {
        const nNext = Math.min(maxAutoOrd, nMin + 1);
        orders = nNext !== nMin ? [nMin, nNext] : [nMin];
      } else {
        orders = [3, 5].filter(n => n <= maxAutoOrd);
      }
    } else {
      orders = [explicitN];
    }

    const respTitle = fResp === 'butterworth' ? 'Butterworth' : (fResp === 'chebyshev' ? `Chebyshev (${rDb} dB)` : 'Bessel');

    for (const N of orders) {
      const { g, gEnd } = genComputeFilterPrototype(fResp, N, rDb);
      for (const topo of topos) {
        const isPi = topo === 'pi';
        const Rref = (N % 2 === 0 && fResp === 'chebyshev' && gEnd !== 1)
          ? (isPi ? Z0 * gEnd : Z0 / gEnd)
          : Z0;
        const ZL = { re: Rref, im: 0 };
        const ZS = { re: Z0, im: 0 };
        const comps = genBuildFilterComps(fType, g, Rref, w0, fbw, isPi);

        const topoLbl = isPi ? 'Pi (Shunt-First)' : 'T (Series-First)';
        const edgeDesc = (fType === 'BP' || fType === 'BS')
          ? `f₀, ${(fbw * 100).toFixed(1)}% BW`
          : `f_c = f₀`;
        const termNote = (N % 2 === 0 && fResp === 'chebyshev')
          ? ` Even-order Chebyshev termination: Z_L = ${Rref.toFixed(2)} Ω, Z_S = ${Z0} Ω (g_k = ${gEnd.toFixed(3)}).`
          : '';

        const sol = genBuildSolution({
          id: `gen-flt-${fResp}-${rk}-n${N}-${topo}`,
          family: `filter-${fResp}`,
          name: `${N}-Pole ${respTitle} ${typeLbl} (${isPi ? 'Pi' : 'T'})`,
          shortLabel: `${N}P ${fResp.slice(0, 4).toUpperCase()} ${typeLbl} (${isPi ? 'Pi' : 'T'})`,
          summary: `${topoLbl} · ${edgeDesc} · Z_S = ${Z0} Ω, Z_L = ${Rref.toFixed(1)} Ω`,
          note: `${N}th-order ${respTitle} ${typeLbl} synthesized from exact prototype g_k = [${g.map(v => v.toFixed(3)).join(', ')}].${termNote}`,
          responseKind: rk,
          comps,
          ZS,
          ZL,
          bwHz: sweepBwHz,
          targets: {
            matchEnabled: false,
            matchMode: 'rl',
            matchVal: 15,
            qEnabled: Boolean(cfg.maxQEnabled),
            qVal: Number(cfg.maxQ) || 8,
            refEnabled: false,
            refRe: Z0,
            refIm: 0
          },
          _topo: topo,
          _filterN: N,
          _fResp: fResp,
          _rippleDb: fResp === 'chebyshev' ? rDb : 0,
          _orderRank: (respOrderMap[fResp] ?? 5) * 10 + (isPi ? 0 : 1)
        }, cfg);

        if (cfg.stopbandEnabled && Number.isFinite(sol.metrics.stopAttenDb)) {
          sol.summary += ` · Stop: ${sol.metrics.stopAttenDb.toFixed(1)} dB`;
        }
        solutions.push(sol);
      }
    }
  }

  // Deduplicate, rank cleanly, and cap at top 12
  const seen = new Set();
  const deduped = solutions.filter(s => {
    const fp = `${s.family}::${s.ZL.re.toFixed(3)}::${genCompsFingerprint(s.comps)}`;
    if (seen.has(fp)) return false;
    seen.add(fp);
    return true;
  });

  genSortSolutions(deduped, 'filter', cfg);
  return { solutions: deduped.slice(0, 12), warning: warnings.length ? warnings.join(' ') : null };
}

// ==================== C) BUILDING BLOCKS (ATTEN / SPLITTER / BIAS) ====================
function genSynthesizeAtten(cfg, f0Hz, Z0) {
  const warnings = [];
  const RS = Math.max(1e-3, Number(cfg.ZS && cfg.ZS.re) || Z0);
  const RL = Math.max(1e-3, Number(cfg.ZL && cfg.ZL.re) || Z0);
  if (Math.abs((cfg.ZS && cfg.ZS.im) || 0) > 1e-2 || Math.abs((cfg.ZL && cfg.ZL.im) || 0) > 1e-2) {
    warnings.push('Resistive attenuators synthesize for positive real port resistances R_S, R_L (imaginary parts zeroed).');
  }

  const topo = ['any', 'pi', 't', 'minloss'].includes(cfg.attenTopo) ? cfg.attenTopo : 'any';
  const reqDb = Math.max(0.1, Number(cfg.attenDb) || 6);
  const Rmax = Math.max(RS, RL);
  const Rmin = Math.min(RS, RL);
  const rho = Rmax / Rmin;
  const kMin = Math.sqrt(rho) + Math.sqrt(Math.max(0, rho - 1));
  const aMinDb = 20 * Math.log10(kMin);
  const belowMin = reqDb < aMinDb - 1e-3;

  if (belowMin && topo !== 'minloss') {
    warnings.push(`Requested ${reqDb.toFixed(2)} dB is below passive minimum attenuation A_min = ${aMinDb.toFixed(2)} dB for ${RS} Ω ↔ ${RL} Ω.`);
  }

  const effDb = belowMin ? aMinDb + 0.5 : reqDb;
  const K = Math.pow(10, effDb / 20);
  const K2 = K * K;
  const sqrtR = Math.sqrt(RS * RL);
  const ZS = { re: RS, im: 0 };
  const ZL = { re: RL, im: 0 };
  const solutions = [];

  // 1) Min-Loss L-Pad (valid when RS != RL)
  if (topo === 'any' || topo === 'minloss') {
    if (Math.abs(RS - RL) > 1e-3 * Math.max(RS, RL)) {
      let lComps;
      let lDesc;
      if (RL > RS) {
        const rSer = Math.sqrt(RL * (RL - RS));
        const rPar = RS * Math.sqrt(RL / (RL - RS));
        lComps = [genMakeR('serR', rSer), genMakeR('parR', rPar)];
        lDesc = `Series ${genFmtValUnit(rSer, 'R')} (Load) + Shunt ${genFmtValUnit(rPar, 'R')} (Source)`;
      } else {
        const rPar = RL * Math.sqrt(RS / (RS - RL));
        const rSer = Math.sqrt(RS * (RS - RL));
        lComps = [genMakeR('parR', rPar), genMakeR('serR', rSer)];
        lDesc = `Shunt ${genFmtValUnit(rPar, 'R')} (Load) + Series ${genFmtValUnit(rSer, 'R')} (Source)`;
      }
      solutions.push(genBuildSolution({
        id: 'gen-att-minloss',
        family: 'atten',
        name: `Min-Loss L-Pad (${aMinDb.toFixed(2)} dB)`,
        shortLabel: `Min-Loss ${aMinDb.toFixed(1)} dB`,
        summary: `${lDesc} · ${RS} Ω ↔ ${RL} Ω`,
        note: `Minimum possible broadband resistive insertion loss between ${RS} Ω and ${RL} Ω is ${aMinDb.toFixed(2)} dB.`,
        responseKind: 'flat',
        comps: lComps,
        ZS,
        ZL,
        bwHz: f0Hz * 0.4,
        _orderRank: 3
      }, cfg));
    } else if (topo === 'minloss') {
      warnings.push('Min-Loss L-Pad requires unequal port resistances (R_S ≠ R_L).');
    }
  }

  // 2) Asymmetric Pi Pad: [parR(RpL), serR(Rs), parR(RpS)]
  if (topo === 'any' || topo === 'pi') {
    const rSerPi = ((K2 - 1) / (2 * K)) * sqrtR;
    const denL = K2 + 1 - 2 * K * Math.sqrt(RL / RS);
    const denS = K2 + 1 - 2 * K * Math.sqrt(RS / RL);
    if (denL > 1e-9 && denS > 1e-9 && rSerPi > 1e-9) {
      const rParL = (RL * (K2 - 1)) / denL;
      const rParS = (RS * (K2 - 1)) / denS;
      const baseV = belowMin ? [`Requested ${reqDb.toFixed(2)} dB < A_min (${aMinDb.toFixed(2)} dB); clamped to ${effDb.toFixed(2)} dB`] : [];
      solutions.push(genBuildSolution({
        id: 'gen-att-pi',
        family: 'atten',
        name: `${effDb.toFixed(1)} dB Pi Attenuator`,
        shortLabel: `${effDb.toFixed(1)} dB Pi`,
        summary: `Shunt ${genFmtValUnit(rParL, 'R')} – Ser ${genFmtValUnit(rSerPi, 'R')} – Shunt ${genFmtValUnit(rParS, 'R')}`,
        note: `Matched ${RS} Ω ↔ ${RL} Ω broadband Pi pad.`,
        responseKind: 'flat',
        comps: [genMakeR('parR', rParL), genMakeR('serR', rSerPi), genMakeR('parR', rParS)],
        ZS,
        ZL,
        bwHz: f0Hz * 0.4,
        _baseViolations: baseV,
        _orderRank: 1
      }, cfg));
    }
  }

  // 3) Asymmetric T Pad: [serR(RsL), parR(Rp), serR(RsS)]
  if (topo === 'any' || topo === 't') {
    const rParT = ((2 * K) / (K2 - 1)) * sqrtR;
    const numL = K2 + 1 - 2 * K * Math.sqrt(RS / RL);
    const numS = K2 + 1 - 2 * K * Math.sqrt(RL / RS);
    if (numL > 1e-9 && numS > 1e-9 && rParT > 1e-9) {
      const rSerL = (RL * numL) / (K2 - 1);
      const rSerS = (RS * numS) / (K2 - 1);
      const baseV = belowMin ? [`Requested ${reqDb.toFixed(2)} dB < A_min (${aMinDb.toFixed(2)} dB); clamped to ${effDb.toFixed(2)} dB`] : [];
      solutions.push(genBuildSolution({
        id: 'gen-att-t',
        family: 'atten',
        name: `${effDb.toFixed(1)} dB T Attenuator`,
        shortLabel: `${effDb.toFixed(1)} dB T`,
        summary: `Ser ${genFmtValUnit(rSerL, 'R')} – Shunt ${genFmtValUnit(rParT, 'R')} – Ser ${genFmtValUnit(rSerS, 'R')}`,
        note: `Matched ${RS} Ω ↔ ${RL} Ω broadband T pad.`,
        responseKind: 'flat',
        comps: [genMakeR('serR', rSerL), genMakeR('parR', rParT), genMakeR('serR', rSerS)],
        ZS,
        ZL,
        bwHz: f0Hz * 0.4,
        _baseViolations: baseV,
        _orderRank: 2
      }, cfg));
    }
  }

  return { solutions, warning: warnings.length ? warnings.join(' ') : null };
}

function genSynthesizeSplitter(cfg, f0Hz, Z0) {
  const sType = ['any', 'wilkinson', 'resistive'].includes(cfg.splitterType) ? cfg.splitterType : 'any';
  const zArm = Math.SQRT2 * Z0;
  const rSplit = 2 * Z0;
  let warning = null;
  if (Math.abs((cfg.ZS && cfg.ZS.re) - Z0) > 1 || Math.abs((cfg.ZL && cfg.ZL.re) - Z0) > 1 ||
      Math.abs((cfg.ZS && cfg.ZS.im) || 0) > 0.1 || Math.abs((cfg.ZL && cfg.ZL.im) || 0) > 0.1) {
    warning = sType === 'resistive'
      ? `Resistive 2-way splitter synthesizes for matched Z₀ = ${Z0} Ω reference ports.`
      : `2-way power splitters synthesize for Z₀ = ${Z0} Ω reference ports (and 2·Z₀ = ${rSplit} Ω even-mode source).`;
  }

  const solutions = [];
  if (sType === 'any' || sType === 'wilkinson') {
    solutions.push(
      genBuildSolution({
        id: 'gen-wilk-thru',
        family: 'wilkinson',
        name: '2-Way Wilkinson Through-Branch',
        shortLabel: 'Wilkinson Split',
        summary: `90° (${zArm.toFixed(1)} Ω) + Shunt ${rSplit.toFixed(1)} Ω · Z_S = Z_L = ${Z0} Ω · −3.01 dB`,
        note: 'Represents the Port 1 → Port 2 power-split branch with the symmetric arm modeled by shunt 2·Z₀ at the junction.',
        responseKind: 'bp',
        comps: [genMakeTL('seriesTL', zArm, 90), genMakeR('parR', rSplit)],
        ZS: { re: Z0, im: 0 },
        ZL: { re: Z0, im: 0 },
        bwHz: f0Hz * 0.6,
        _orderRank: 1
      }, cfg),
      genBuildSolution({
        id: 'gen-wilk-even',
        family: 'wilkinson',
        name: 'Wilkinson Even-Mode Half-Circuit',
        shortLabel: 'Wilkinson Even',
        summary: `90° (${zArm.toFixed(1)} Ω) · Z_S = ${rSplit.toFixed(1)} Ω → Z_L = ${Z0} Ω · 0 dB match`,
        note: 'Even-mode half-circuit with 2·Z₀ split symmetry at Source transforming to Z₀ Load.',
        responseKind: 'bp',
        comps: [genMakeTL('seriesTL', zArm, 90)],
        ZS: { re: rSplit, im: 0 },
        ZL: { re: Z0, im: 0 },
        bwHz: f0Hz * 0.6,
        _orderRank: 2
      }, cfg)
    );
  }

  if (sType === 'any' || sType === 'resistive') {
    const rSer = Z0 / 3;
    const rPar = (4 * Z0) / 3;
    solutions.push(genBuildSolution({
      id: 'gen-split-resistive',
      family: 'splitter',
      name: '2-Way Resistive Splitter (6.0 dB)',
      shortLabel: '6 dB Splitter',
      summary: `Ser ${genFmtValUnit(rSer, 'R')} – Shunt ${genFmtValUnit(rPar, 'R')} – Ser ${genFmtValUnit(rSer, 'R')} · Z_S = Z_L = ${Z0} Ω · −6.02 dB`,
      note: 'Broadband 2-way resistive star splitter (6.02 dB insertion loss from DC) matching Z₀ at both ports; shunt arm models the terminated third branch (Z₀ + Z₀/3).',
      responseKind: 'flat',
      comps: [genMakeR('serR', rSer), genMakeR('parR', rPar), genMakeR('serR', rSer)],
      ZS: { re: Z0, im: 0 },
      ZL: { re: Z0, im: 0 },
      bwHz: f0Hz * 0.6,
      _orderRank: 3
    }, cfg));
  }

  return { solutions, warning };
}

function genSynthesizeBias(cfg, f0Hz, w0, Z0) {
  const ilDb = Math.max(1e-4, Math.min(3.0, Number(cfg.biasMaxIlDb) || 0.05));
  const delta = Math.sqrt(Math.pow(10, ilDb / 10) - 1);
  const mode = ['any', 'dcblock', 'choke', 'biastee'].includes(cfg.biasMode) ? cfg.biasMode : 'any';
  const ports = { ZS: { re: Z0, im: 0 }, ZL: { re: Z0, im: 0 } };
  const targets = {
    matchEnabled: false,
    matchMode: 'rl',
    matchVal: 15,
    qEnabled: Boolean(cfg.maxQEnabled),
    qVal: Number(cfg.maxQ) || 8,
    refEnabled: false,
    refRe: Z0,
    refIm: 0
  };
  let warning = null;
  if (Math.abs((cfg.ZS && cfg.ZS.re) - Z0) > 1 || Math.abs((cfg.ZL && cfg.ZL.re) - Z0) > 1) {
    warning = `Bias / DC-Block / Choke networks are sized in the ${Z0} Ω system for ≤ ${ilDb} dB insertion loss at f₀.`;
  }

  const solutions = [];
  if (mode === 'any' || mode === 'biastee') {
    // Combined Bias-Tee: |X_C| = Z0 * delta, X_L = Z0 / delta => |S₂₁|² = 1 / (1 + delta⁴ / 4)
    const Cblk = 1 / (w0 * Z0 * delta);
    const Lchk = Z0 / (w0 * delta);
    solutions.push(genBuildSolution({
      id: 'gen-bias-tee-load',
      family: 'bias',
      name: 'Bias-Tee (Load Bias / Source DC-Block)',
      shortLabel: 'Bias-Tee (Load)',
      summary: `Shunt ${genFmtValUnit(Lchk, 'L')} (at Load) + Series ${genFmtValUnit(Cblk, 'C')} (at Source)`,
      note: `Injects DC bias on the Load (Z_L) side through the choke while isolating the Source (Z_S) port with the series DC-blocking capacitor.`,
      responseKind: 'hp',
      comps: [genMakeL('parL', Lchk), genMakeC('serC', Cblk)],
      ...ports,
      bwHz: f0Hz * 1.2,
      targets,
      _orderRank: 1
    }, cfg));
    solutions.push(genBuildSolution({
      id: 'gen-bias-tee-src',
      family: 'bias',
      name: 'Bias-Tee (Source Bias / Load DC-Block)',
      shortLabel: 'Bias-Tee (Src)',
      summary: `Series ${genFmtValUnit(Cblk, 'C')} (at Load) + Shunt ${genFmtValUnit(Lchk, 'L')} (at Source)`,
      note: `Blocks DC toward Load (Z_L) while injecting DC bias on the Source (Z_S) side.`,
      responseKind: 'hp',
      comps: [genMakeC('serC', Cblk), genMakeL('parL', Lchk)],
      ...ports,
      bwHz: f0Hz * 1.2,
      targets,
      _orderRank: 2
    }, cfg));
  }
  if (mode === 'any' || mode === 'dcblock') {
    const Cblk = 1 / (w0 * 2 * Z0 * delta);
    solutions.push(genBuildSolution({
      id: 'gen-bias-dcblock',
      family: 'bias',
      name: `Series DC-Block (${ilDb} dB max IL)`,
      shortLabel: 'DC-Block',
      summary: `Series ${genFmtValUnit(Cblk, 'C')} (|X_C| = ${(2 * Z0 * delta).toFixed(2)} Ω at f₀)`,
      note: `Blocks DC between Load and Source while holding insertion loss ≤ ${ilDb} dB at f₀ in a ${Z0} Ω line.`,
      responseKind: 'hp',
      comps: [genMakeC('serC', Cblk)],
      ...ports,
      bwHz: f0Hz * 1.2,
      targets,
      _orderRank: 3
    }, cfg));
  }
  if (mode === 'any' || mode === 'choke') {
    const Lchk = Z0 / (2 * w0 * delta);
    solutions.push(genBuildSolution({
      id: 'gen-bias-choke',
      family: 'bias',
      name: `Shunt RF Choke (${ilDb} dB max IL)`,
      shortLabel: 'RF Choke',
      summary: `Shunt ${genFmtValUnit(Lchk, 'L')} (X_L = ${(Z0 / (2 * delta)).toFixed(1)} Ω at f₀)`,
      note: `High-impedance shunt choke holding RF shunting loss ≤ ${ilDb} dB at f₀; provides a direct DC path to bias/ground.`,
      responseKind: 'hp',
      comps: [genMakeL('parL', Lchk)],
      ...ports,
      bwHz: f0Hz * 1.2,
      targets,
      _orderRank: 4
    }, cfg));
  }

  return { solutions, warning };
}

function genSynthesizePhaseShifter(cfg, f0Hz, w0, Z0) {
  const rawDeg = Number(cfg.phaseDeg);
  const deg = Math.max(1, Math.min(359, Number.isFinite(rawDeg) ? rawDeg : 90));
  const dir = ['any', 'lag', 'lead'].includes(cfg.phaseDir) ? cfg.phaseDir : 'any';
  const ports = { ZS: { re: Z0, im: 0 }, ZL: { re: Z0, im: 0 } };
  let warning = null;
  if (Math.abs((cfg.ZS && cfg.ZS.re) - Z0) > 1 || Math.abs((cfg.ZL && cfg.ZL.re) - Z0) > 1) {
    warning = `Phase shifters synthesize for matched Z₀ = ${Z0} Ω reference ports.`;
  }
  const solutions = [];
  const canLumped = deg >= 5 && deg <= 175;
  const phi = (deg * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const tanHalf = Math.tan(phi / 2);

  if (canLumped && (dir === 'any' || dir === 'lag')) {
    // Low-Pass Pi (phase lag −φ): Csh = tan(φ/2)/(ω₀·Z₀), Lser = Z₀·sin(φ)/ω₀
    const Cpi = tanHalf / (w0 * Z0);
    const Lpi = (Z0 * sinPhi) / w0;
    solutions.push(genBuildSolution({
      id: 'gen-phase-lp-pi',
      family: 'phase',
      name: `−${deg.toFixed(0)}° Low-Pass Pi Phase Shifter`,
      shortLabel: `−${deg.toFixed(0)}° LP Pi`,
      summary: `Shunt ${genFmtValUnit(Cpi, 'C')} – Ser ${genFmtValUnit(Lpi, 'L')} – Shunt ${genFmtValUnit(Cpi, 'C')} · ∠S₂₁ = −${deg.toFixed(1)}°`,
      note: `Matched ${Z0} Ω lumped low-pass Pi network producing −${deg.toFixed(1)}° phase lag at f₀ (|S₁₁| = 0, DC pass).`,
      responseKind: 'lp',
      comps: [genMakeC('parC', Cpi), genMakeL('serL', Lpi), genMakeC('parC', Cpi)],
      ...ports,
      bwHz: f0Hz * 0.6,
      _orderRank: 1
    }, cfg));

    // Low-Pass T (phase lag −φ): Lser = Z₀·tan(φ/2)/ω₀, Csh = sin(φ)/(ω₀·Z₀)
    const Lt = (Z0 * tanHalf) / w0;
    const Ct = sinPhi / (w0 * Z0);
    solutions.push(genBuildSolution({
      id: 'gen-phase-lp-t',
      family: 'phase',
      name: `−${deg.toFixed(0)}° Low-Pass T Phase Shifter`,
      shortLabel: `−${deg.toFixed(0)}° LP T`,
      summary: `Ser ${genFmtValUnit(Lt, 'L')} – Shunt ${genFmtValUnit(Ct, 'C')} – Ser ${genFmtValUnit(Lt, 'L')} · ∠S₂₁ = −${deg.toFixed(1)}°`,
      note: `Matched ${Z0} Ω lumped low-pass T network producing −${deg.toFixed(1)}° phase lag at f₀ (|S₁₁| = 0, DC pass).`,
      responseKind: 'lp',
      comps: [genMakeL('serL', Lt), genMakeC('parC', Ct), genMakeL('serL', Lt)],
      ...ports,
      bwHz: f0Hz * 0.6,
      _orderRank: 2
    }, cfg));
  }

  if (canLumped && (dir === 'any' || dir === 'lead')) {
    // High-Pass Pi (phase lead +φ): Lsh = Z₀/(ω₀·tan(φ/2)), Cser = 1/(ω₀·Z₀·sin(φ))
    const Lpi = Z0 / (w0 * tanHalf);
    const Cpi = 1 / (w0 * Z0 * sinPhi);
    solutions.push(genBuildSolution({
      id: 'gen-phase-hp-pi',
      family: 'phase',
      name: `+${deg.toFixed(0)}° High-Pass Pi Phase Shifter`,
      shortLabel: `+${deg.toFixed(0)}° HP Pi`,
      summary: `Shunt ${genFmtValUnit(Lpi, 'L')} – Ser ${genFmtValUnit(Cpi, 'C')} – Shunt ${genFmtValUnit(Lpi, 'L')} · ∠S₂₁ = +${deg.toFixed(1)}°`,
      note: `Matched ${Z0} Ω lumped high-pass Pi network producing +${deg.toFixed(1)}° phase lead at f₀ (|S₁₁| = 0, blocks DC).`,
      responseKind: 'hp',
      comps: [genMakeL('parL', Lpi), genMakeC('serC', Cpi), genMakeL('parL', Lpi)],
      ...ports,
      bwHz: f0Hz * 0.6,
      _orderRank: 3
    }, cfg));

    // High-Pass T (phase lead +φ): Cser = 1/(ω₀·Z₀·tan(φ/2)), Lsh = Z₀/(ω₀·sin(φ))
    const Ct = 1 / (w0 * Z0 * tanHalf);
    const Lt = Z0 / (w0 * sinPhi);
    solutions.push(genBuildSolution({
      id: 'gen-phase-hp-t',
      family: 'phase',
      name: `+${deg.toFixed(0)}° High-Pass T Phase Shifter`,
      shortLabel: `+${deg.toFixed(0)}° HP T`,
      summary: `Ser ${genFmtValUnit(Ct, 'C')} – Shunt ${genFmtValUnit(Lt, 'L')} – Ser ${genFmtValUnit(Ct, 'C')} · ∠S₂₁ = +${deg.toFixed(1)}°`,
      note: `Matched ${Z0} Ω lumped high-pass T network producing +${deg.toFixed(1)}° phase lead at f₀ (|S₁₁| = 0, blocks DC).`,
      responseKind: 'hp',
      comps: [genMakeC('serC', Ct), genMakeL('parL', Lt), genMakeC('serC', Ct)],
      ...ports,
      bwHz: f0Hz * 0.6,
      _orderRank: 4
    }, cfg));
  }

  if (dir === 'any' || dir === 'lag') {
    solutions.push(genBuildSolution({
      id: 'gen-phase-tl',
      family: 'phase',
      name: `−${deg.toFixed(0)}° T-Line Delay (${Z0} Ω)`,
      shortLabel: `−${deg.toFixed(0)}° T-Line`,
      summary: `Series T-Line Z_c = ${Z0} Ω, θ = ${deg.toFixed(1)}° · Linear phase lag`,
      note: `Ideal ${Z0} Ω transmission line giving broadband constant group delay and −${deg.toFixed(1)}° phase lag at f₀.`,
      responseKind: 'flat',
      comps: [genMakeTL('seriesTL', Z0, deg)],
      ...ports,
      bwHz: f0Hz * 0.6,
      _orderRank: 5
    }, cfg));
  } else if (!canLumped) {
    warning = `Single-stage lumped phase-lead networks support 5°–175°; choose a smaller angle or Phase Lag (T-Line).`;
  }

  return { solutions, warning };
}

// ==================== D) COMBINED MATCH + FILTER SYNTHESIZER ====================
function genSynthesizeMatchFilter(cfg) {
  const warnings = [];
  const uiMode = ['mobile', 'desktop', 'advanced'].includes(cfg.uiMode) ? cfg.uiMode : 'desktop';
  const Z0 = Math.max(0.1, Number(cfg.Z0) || 50);
  const f0Val = Number(cfg.f0Val) > 0 ? Number(cfg.f0Val) : 1.0;
  const f0Unit = Number(cfg.f0Unit) > 0 ? Number(cfg.f0Unit) : 1e9;
  const f0Hz = f0Val * f0Unit;
  const w0 = 2 * Math.PI * f0Hz;
  const ZS = { re: Number(cfg.ZS && cfg.ZS.re) || 0, im: Number(cfg.ZS && cfg.ZS.im) || 0 };
  const ZL = { re: Number(cfg.ZL && cfg.ZL.re) || 0, im: Number(cfg.ZL && cfg.ZL.im) || 0 };

  if (ZS.re <= 1e-6 || ZL.re <= 1e-6) {
    return {
      solutions: [],
      warning: 'Source and Load real resistances (R_S, R_L) must be > 0 Ω for combined Match + Filter synthesis.'
    };
  }

  const fType = ['LP', 'HP', 'BP', 'BS'].includes(cfg.filterType) ? cfg.filterType : 'LP';
  const rDb = Math.max(0.01, Math.min(3.0, Number(cfg.rippleDb) || 0.5));
  const bwRawHz = Math.max(1e-3, (Number(cfg.filterBwVal) || 200) * (Number(cfg.filterBwUnit) || 1e6));
  let fbw = bwRawHz / f0Hz;
  if ((fType === 'BP' || fType === 'BS') && (fbw < 0.005 || fbw > 1.5)) {
    fbw = Math.max(0.005, Math.min(1.5, fbw));
    warnings.push(`Fractional bandwidth clamped to ${(fbw * 100).toFixed(1)}% of f₀.`);
  }

  const rawResp = cfg.filterResp || 'any';
  const resps = rawResp === 'any'
    ? (uiMode === 'mobile' ? ['butterworth', 'chebyshev'] : ['butterworth', 'chebyshev', 'bessel'])
    : (['butterworth', 'chebyshev', 'bessel'].includes(rawResp) ? [rawResp] : ['butterworth']);

  const rawTopo = cfg.filterTopo || 'any';
  const topos = rawTopo === 'any' ? ['pi', 't'] : [rawTopo === 't' ? 't' : 'pi'];

  const isAutoOrder = cfg.filterOrder === 'any' || cfg.filterOrder === 'auto' || cfg.filterOrder === null || cfg.filterOrder === undefined;
  let explicitN = 3;
  if (!isAutoOrder) {
    explicitN = Math.round(Number(cfg.filterOrder) || 3);
    if (explicitN < 2 || explicitN > 5) {
      explicitN = Math.max(2, Math.min(5, explicitN));
      warnings.push(`Combined Match + Filter order clamped to ${explicitN} (supported range: 2–5).`);
    }
  }

  const stopFreqHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 2.0) * (Number(cfg.stopFreqUnit) || 1e9));
  const stopAttenDb = Math.max(0, Number(cfg.stopAttenDb) || 30);
  const stopValid = cfg.stopbandEnabled ? genStopbandOmega(fType, f0Hz, bwRawHz, stopFreqHz) !== null : false;
  if (cfg.stopbandEnabled && !stopValid) {
    warnings.push(`Stopband frequency is not on the stopband side for ${fType}; check stopband frequency relative to f₀.`);
  }

  const RS = ZS.re, XS = ZS.im;
  const RL = ZL.re, XL = ZL.im;
  const zRef = Math.max(RS, RL, Z0);
  const rk = fType.toLowerCase();
  const typeLbl = fType === 'LP' ? 'LPF' : (fType === 'HP' ? 'HPF' : (fType === 'BP' ? 'BPF' : 'BSF'));
  const sweepBwHz = (fType === 'LP' || fType === 'HP')
    ? f0Hz * 1.8
    : Math.min(f0Hz * 1.8, Math.max(bwRawHz * 2.5, f0Hz * 0.45));

  const simCheck = {
    Z0,
    f0Val,
    f0Unit,
    ZS,
    ZL,
    sourceMode: 'fixed',
    loadMode: 'fixed',
    _ignoreParasitics: false
  };

  const evalMetricsAt = (comps, fHz) => {
    const p = calcPortS2P(comps, simCheck, fHz);
    const s11M = C.abs(p.s11);
    const s21M = C.abs(p.s21);
    return {
      rlDb: s11M < 1e-7 ? 140 : -20 * Math.log10(s11M),
      s21Db: s21M < 1e-7 ? -140 : 20 * Math.log10(s21M)
    };
  };

  const verifyMatchFilterShape = (comps, isChebEven) => {
    if (fType === 'BP') {
      const p0 = evalMetricsAt(comps, f0Hz);
      const pLo = evalMetricsAt(comps, Math.max(1e-3, f0Hz * Math.exp(-1.5 * fbw)));
      const pHi = evalMetricsAt(comps, f0Hz * Math.exp(1.5 * fbw));
      const minRlReq = isChebEven ? Math.max(3.0, -10 * Math.log10(Math.max(1e-6, 1 - Math.pow(10, -rDb / 10))) - 1.5) : 12.0;
      const ok = p0.s21Db >= -(rDb + 1.5) && p0.rlDb >= minRlReq &&
        pLo.s21Db < p0.s21Db - 6.0 && pHi.s21Db < p0.s21Db - 6.0;
      return { ok, passRl: p0.rlDb };
    }
    if (fType === 'BS') {
      const p0 = evalMetricsAt(comps, f0Hz);
      const pLo = evalMetricsAt(comps, Math.max(1e-3, f0Hz * Math.exp(-1.5 * fbw)));
      const pHi = evalMetricsAt(comps, f0Hz * Math.exp(1.5 * fbw));
      const ok = p0.s21Db <= -18.0 && pLo.s21Db >= -5.5 && pHi.s21Db >= -5.5;
      const passRl = Math.min(pLo.rlDb, pHi.rlDb) * 0.5 + ((pLo.rlDb + pHi.rlDb) * 0.25);
      return { ok, passRl };
    }
    if (fType === 'LP') {
      const p1 = evalMetricsAt(comps, 0.35 * f0Hz);
      const p2 = evalMetricsAt(comps, 0.65 * f0Hz);
      const pC = evalMetricsAt(comps, f0Hz);
      const pS = evalMetricsAt(comps, 2.0 * f0Hz);
      const ok = p1.s21Db >= -4.5 && p2.s21Db >= -3.5 && pC.s21Db <= 0.15 && pC.s21Db >= -5.0 && pS.s21Db < p2.s21Db - 8.0;
      const passRl = Math.max(p1.rlDb, p2.rlDb) * 0.4 + ((p1.rlDb + p2.rlDb) * 0.3);
      return { ok, passRl };
    }
    // HP
    const pS = evalMetricsAt(comps, 0.45 * f0Hz);
    const pC = evalMetricsAt(comps, f0Hz);
    const p1 = evalMetricsAt(comps, 1.5 * f0Hz);
    const p2 = evalMetricsAt(comps, 2.2 * f0Hz);
    const ok = p1.s21Db >= -4.0 && p2.s21Db >= -4.5 && pC.s21Db <= 0.15 && pC.s21Db >= -5.0 && pS.s21Db < p1.s21Db - 8.0;
    const passRl = Math.max(p1.rlDb, p2.rlDb) * 0.4 + ((p1.rlDb + p2.rlDb) * 0.3);
    return { ok, passRl };
  };

  const candidates = [];
  const respOrderMap = { butterworth: 0, chebyshev: 1, bessel: 2 };

  for (const fResp of resps) {
    let orders;
    if (isAutoOrder) {
      if (cfg.stopbandEnabled && stopValid) {
        const nMin = genCalcAutoOrder(fResp, fType, f0Hz, bwRawHz, stopFreqHz, stopAttenDb, rDb, 5);
        const nNext = Math.min(5, nMin + 1);
        orders = nNext !== nMin ? [nMin, nNext] : [nMin];
      } else {
        orders = [3, 5];
      }
    } else {
      orders = [explicitN];
    }

    const respTitle = fResp === 'butterworth' ? 'Butterworth' : (fResp === 'chebyshev' ? `Chebyshev (${rDb} dB)` : 'Bessel');

    for (const N of orders) {
      const { g, gEnd } = genComputeFilterPrototype(fResp, N, rDb);
      const isChebEven = (N % 2 === 0 && fResp === 'chebyshev' && gEnd !== 1);

      for (const topo of topos) {
        const isPi = topo === 'pi';

        // Route 1: Filter in R_S system (cancel -X_S at Source), L-match Z_L -> R_flt_load at Load (comps[0..])
        const rFltLoad1 = isChebEven ? (isPi ? RS * gEnd : RS / gEnd) : RS;
        const flt1 = genBuildFilterComps(fType, g, rFltLoad1, w0, fbw, isPi);
        const cSrc = Math.abs(XS) > 1e-4 * zRef ? genMakeReactanceComp('series', -XS, w0, zRef) : null;
        const lm1List = genSolveLSection(w0, ZL, { re: rFltLoad1, im: 0 }, zRef);

        lm1List.forEach((lm, idx) => {
          const raw = [...lm.comps, ...flt1, ...(cSrc ? [cSrc] : [])];
          const merged = genMergeAdjacentComps(raw, w0, zRef);
          const chk = verifyMatchFilterShape(merged, isChebEven);
          if (!chk.ok) return;

          const sol = genBuildSolution({
            id: `gen-mf-${fResp}-${rk}-n${N}-${topo}-r1-${idx}`,
            family: 'matchfilter',
            name: `${N}-Pole ${respTitle} ${typeLbl} + Match (${isPi ? 'Pi' : 'T'}, Load-L)`,
            shortLabel: `${N}P ${fResp.slice(0, 4).toUpperCase()} ${typeLbl}+L`,
            summary: `${genFmtZ(ZL)} → ${genFmtZ(ZS)} · ${isPi ? 'Pi' : 'T'} ${typeLbl} in R_S (${RS.toFixed(1)} Ω) + Load L-match`,
            note: `Route 1: ${N}-pole ${respTitle} ${typeLbl} referenced to R_S = ${RS.toFixed(1)} Ω${cSrc ? ' (with series −X_S cancellation at Source)' : ''} preceded by Load L-match (${merged.length} stages after merging).`,
            responseKind: rk,
            comps: merged,
            ZS,
            ZL,
            bwHz: sweepBwHz,
            targets: {
              matchEnabled: fType === 'BP',
              matchMode: 'rl',
              matchVal: 15,
              qEnabled: Boolean(cfg.maxQEnabled),
              qVal: Number(cfg.maxQ) || 8,
              refEnabled: false,
              refRe: Z0,
              refIm: 0
            },
            _topo: topo,
            _filterN: N,
            _passRl: chk.passRl,
            _orderRank: (respOrderMap[fResp] ?? 5) * 20 + idx
          }, cfg);

          if (cfg.stopbandEnabled && Number.isFinite(sol.metrics.stopAttenDb)) {
            sol.summary += ` · Stop: ${sol.metrics.stopAttenDb.toFixed(1)} dB`;
          }
          candidates.push(sol);
        });

        // Route 2: Filter in R_L system (cancel -X_L at Load), L-match R_flt_src -> Z_S* at Source (comps[..last])
        const rFltSrc2 = isChebEven ? (isPi ? RL / gEnd : RL * gEnd) : RL;
        const flt2 = genBuildFilterComps(fType, g, RL, w0, fbw, isPi);
        const cLoad = Math.abs(XL) > 1e-4 * zRef ? genMakeReactanceComp('series', -XL, w0, zRef) : null;
        const lm2List = genSolveLSection(w0, { re: rFltSrc2, im: 0 }, { re: RS, im: -XS }, zRef);

        lm2List.forEach((lm, idx) => {
          const raw = [...(cLoad ? [cLoad] : []), ...flt2, ...lm.comps];
          const merged = genMergeAdjacentComps(raw, w0, zRef);
          const chk = verifyMatchFilterShape(merged, isChebEven);
          if (!chk.ok) return;

          const sol = genBuildSolution({
            id: `gen-mf-${fResp}-${rk}-n${N}-${topo}-r2-${idx}`,
            family: 'matchfilter',
            name: `${N}-Pole ${respTitle} ${typeLbl} + Match (${isPi ? 'Pi' : 'T'}, Src-L)`,
            shortLabel: `${N}P ${fResp.slice(0, 4).toUpperCase()} ${typeLbl}+L`,
            summary: `${genFmtZ(ZL)} → ${genFmtZ(ZS)} · ${isPi ? 'Pi' : 'T'} ${typeLbl} in R_L (${RL.toFixed(1)} Ω) + Source L-match`,
            note: `Route 2: ${N}-pole ${respTitle} ${typeLbl} referenced to R_L = ${RL.toFixed(1)} Ω${cLoad ? ' (with series −X_L cancellation at Load)' : ''} followed by Source L-match (${merged.length} stages after merging).`,
            responseKind: rk,
            comps: merged,
            ZS,
            ZL,
            bwHz: sweepBwHz,
            targets: {
              matchEnabled: fType === 'BP',
              matchMode: 'rl',
              matchVal: 15,
              qEnabled: Boolean(cfg.maxQEnabled),
              qVal: Number(cfg.maxQ) || 8,
              refEnabled: false,
              refRe: Z0,
              refIm: 0
            },
            _topo: topo,
            _filterN: N,
            _passRl: chk.passRl,
            _orderRank: (respOrderMap[fResp] ?? 5) * 20 + 10 + idx
          }, cfg);

          if (cfg.stopbandEnabled && Number.isFinite(sol.metrics.stopAttenDb)) {
            sol.summary += ` · Stop: ${sol.metrics.stopAttenDb.toFixed(1)} dB`;
          }
          candidates.push(sol);
        });
      }
    }
  }

  const seen = new Set();
  const deduped = candidates.filter(s => {
    const fp = genCompsFingerprint(s.comps);
    if (seen.has(fp)) return false;
    seen.add(fp);
    return true;
  });

  genSortSolutions(deduped, 'matchfilter', cfg);
  return { solutions: deduped.slice(0, 10), warning: warnings.length ? warnings.join(' ') : null };
}

// ==================== E) TUNE LAB CIRCUIT OPTIMIZER ====================
function genExtractTuneVars(comps, cfg) {
  const lockedSet = new Set((cfg.tuneLockedIds || []).map(x => String(x)));
  const primaryVars = [];
  const ztlVars = [];

  const addVar = (targetList, obj, prop, kind, isSiUnit, unitTable, isESeries) => {
    let lo, hi;
    if (kind === 'L') {
      if (cfg.rangeEnabled) {
        lo = Math.max(1e-14, (Number(cfg.minLnH) || 0.5) * 1e-9);
        hi = Math.max(lo * 1.01, (Number(cfg.maxLnH) || 200) * 1e-9);
      } else {
        lo = 1e-12;
        hi = 1e-2;
      }
    } else if (kind === 'C') {
      if (cfg.rangeEnabled) {
        lo = Math.max(1e-17, (Number(cfg.minCpF) || 0.2) * 1e-12);
        hi = Math.max(lo * 1.01, (Number(cfg.maxCpF) || 500) * 1e-12);
      } else {
        lo = 1e-15;
        hi = 1e-4;
      }
    } else if (kind === 'R') {
      lo = 0.1;
      hi = 5000;
    } else if (kind === 'TL_DEG') {
      lo = 1;
      hi = 179;
    } else if (kind === 'TL_LAM') {
      lo = 1 / 360;
      hi = 179 / 360;
    } else if (kind === 'TL_PHYS') {
      lo = 0.1;
      hi = 500;
    } else if (kind === 'TLZ') {
      lo = 10;
      hi = 200;
    } else {
      lo = 0.1;
      hi = 10;
    }
    targetList.push({ obj, prop, kind, isSiUnit, unitTable, isESeries, lo, hi });
  };

  for (const c of comps || []) {
    if (!c || c.enabled === false) continue;
    if (c.type === 'touchstone' || c.type === 'amp' || c.type === 'atten' || c.type === 'mutualL') continue;
    if (lockedSet.has(String(c.id))) continue;

    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      for (const el of c.elements) {
        if (!el || el.enabled === false) continue;
        if (lockedSet.has(String(el.id))) continue;
        const k = el.kind || el.type;
        if (k === 'L' || k === 'C' || k === 'R') {
          const tbl = k === 'L' ? genLUnits : (k === 'C' ? genCUnits : genRUnits);
          addVar(primaryVars, el, 'val', k, true, tbl, true);
        }
      }
    } else if (['serR', 'parR', 'serL', 'parL', 'serC', 'parC'].includes(c.type)) {
      const k = c.type.slice(-1);
      const tbl = k === 'L' ? genLUnits : (k === 'C' ? genCUnits : genRUnits);
      addVar(primaryVars, c, 'val', k, true, tbl, true);
    } else if (c.type === 'qwave') {
      addVar(primaryVars, c, 'val', 'TLZ', false, null, false);
    } else if (c.type === 'transformer') {
      addVar(primaryVars, c, 'val', 'XFRM', false, null, false);
    } else if (['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'].includes(c.type)) {
      if (c.lenMode === 'phys') {
        addVar(primaryVars, c, 'physLen', 'TL_PHYS', false, null, false);
      } else if (c.lenUnit === 'lam') {
        addVar(primaryVars, c, 'val', 'TL_LAM', false, null, false);
      } else {
        addVar(primaryVars, c, 'val', 'TL_DEG', false, null, false);
      }
      addVar(ztlVars, c, 'ztl', 'TLZ', false, null, false);
    }
  }

  const vars = primaryVars.slice();
  if (primaryVars.length > 0 && primaryVars.length < 4 && ztlVars.length > 0) {
    for (const zv of ztlVars) vars.push(zv);
  }
  return vars;
}

function genGetTuneVarVal(v) {
  const raw = Number(v.obj[v.prop]);
  const scale = v.isSiUnit ? (v.obj.unit || 1) : 1;
  return Math.max(1e-24, (Number.isFinite(raw) && raw > 0 ? raw : 1) * scale);
}

function genSetTuneVarVal(v, val) {
  if (v.isSiUnit) {
    v.obj[v.prop] = val / (v.obj.unit || 1);
  } else {
    v.obj[v.prop] = val;
  }
}

function genBuildTuneCostFn(comps, simState, f0Hz, bwHz, cfg) {
  const goal = ['match_f0', 'match_bw', 'lp_filter', 'hp_filter', 'bp_filter', 'bs_filter'].includes(cfg.tuneGoal) ? cfg.tuneGoal : 'match_f0';
  const activeStages = (comps || []).filter(c => c && c.enabled !== false);
  const useSafeCascade = simState.sourceMode === 's1p' || simState.loadMode === 's1p' ||
    activeStages.some(c => c.type === 'touchstone' || isRfBlock2P(c.type));
  const Z0 = simState.Z0;
  const ZS = simState.ZS;
  const ZL = simState.ZL;

  const evalPt = (fHz) => {
    if (useSafeCascade) {
      return calcPortS2P(comps, simState, fHz, interpTS);
    }
    let m = M.eye();
    for (let i = activeStages.length - 1; i >= 0; i--) {
      m = M.mul(m, compABCD(activeStages[i], fHz, f0Hz, null, Z0));
    }
    return abcdToPortS2P(m, ZS, ZL, Z0);
  };

  if (goal === 'match_f0') {
    return () => {
      const p = evalPt(f0Hz);
      const m = C.abs(p.s11);
      return (m * m) / Math.max(1e-4, 1 - m * m) + 0.02 * Math.log(1e-14 + m * m);
    };
  }

  if (goal === 'match_bw') {
    const halfBw = Math.min(f0Hz * 0.85, Math.max(f0Hz * 0.02, bwHz * 0.5));
    const freqs = [
      Math.max(1e-3, f0Hz - halfBw),
      Math.max(1e-3, f0Hz - halfBw * 0.5),
      f0Hz,
      f0Hz + halfBw * 0.5,
      f0Hz + halfBw
    ];
    return () => {
      let maxM2 = 0;
      let sumM2 = 0;
      for (let i = 0; i < freqs.length; i++) {
        const p = evalPt(freqs[i]);
        const m = C.abs(p.s11);
        const m2 = m * m;
        if (m2 > maxM2) maxM2 = m2;
        sumM2 += m2;
      }
      const meanM2 = sumM2 / freqs.length;
      return maxM2 / Math.max(1e-4, 1 - maxM2) + 0.7 * maxM2 + 0.3 * meanM2 + 0.015 * Math.log(1e-12 + maxM2 + meanM2);
    };
  }

  if (goal === 'lp_filter') {
    const passFreqs = [0.25 * f0Hz, 0.55 * f0Hz, 0.8 * f0Hz];
    const stopTargets = [[1.6 * f0Hz, -14], [2.2 * f0Hz, -22]];
    if (cfg.stopbandEnabled) {
      const fStopHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 2.0) * (Number(cfg.stopFreqUnit) || 1e9));
      if (fStopHz > f0Hz * 1.02) {
        stopTargets.push([fStopHz, -(Math.max(0, Number(cfg.stopAttenDb) || 30))]);
      }
    }
    return () => {
      let cost = 0;
      for (let i = 0; i < passFreqs.length; i++) {
        const p = evalPt(passFreqs[i]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const m = C.abs(p.s11);
        cost += Math.pow(Math.max(0, -s21Db - 0.1), 2) + 6 * m * m;
      }
      const pCut = evalPt(f0Hz);
      const cutDb = 20 * Math.log10(Math.max(1e-7, C.abs(pCut.s21)));
      cost += 0.8 * Math.pow(cutDb + 3.0103, 2);

      for (let i = 0; i < stopTargets.length; i++) {
        const p = evalPt(stopTargets[i][0]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const tgt = stopTargets[i][1];
        cost += 0.6 * Math.pow(Math.max(0, s21Db - tgt), 2) + 0.05 * Math.max(-60, s21Db);
      }
      return cost;
    };
  }

  if (goal === 'hp_filter') {
    const passFreqs = [1.25 * f0Hz, 1.8 * f0Hz, 4.0 * f0Hz];
    const stopTargets = [[Math.max(1e-3, 0.625 * f0Hz), -14], [Math.max(1e-3, 0.45 * f0Hz), -22]];
    if (cfg.stopbandEnabled) {
      const fStopHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 0.5) * (Number(cfg.stopFreqUnit) || 1e9));
      if (fStopHz < f0Hz * 0.98) {
        stopTargets.push([fStopHz, -(Math.max(0, Number(cfg.stopAttenDb) || 30))]);
      }
    }
    return () => {
      let cost = 0;
      for (let i = 0; i < passFreqs.length; i++) {
        const p = evalPt(passFreqs[i]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const m = C.abs(p.s11);
        cost += Math.pow(Math.max(0, -s21Db - 0.1), 2) + 6 * m * m;
      }
      const pCut = evalPt(f0Hz);
      const cutDb = 20 * Math.log10(Math.max(1e-7, C.abs(pCut.s21)));
      cost += 0.8 * Math.pow(cutDb + 3.0103, 2);

      for (let i = 0; i < stopTargets.length; i++) {
        const p = evalPt(stopTargets[i][0]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const tgt = stopTargets[i][1];
        cost += 0.6 * Math.pow(Math.max(0, s21Db - tgt), 2) + 0.05 * Math.max(-60, s21Db);
      }
      return cost;
    };
  }

  if (goal === 'bs_filter') {
    const fbw = Math.max(0.05, Math.min(0.6, bwHz / f0Hz));
    const halfFbw = fbw * 0.5;
    const fEdgeLo = Math.max(1e-3, f0Hz * (Math.sqrt(1 + halfFbw * halfFbw) - halfFbw));
    const fEdgeHi = f0Hz * (Math.sqrt(1 + halfFbw * halfFbw) + halfFbw);
    const passFreqs = [
      Math.max(1e-3, f0Hz * Math.exp(-1.8 * fbw)),
      Math.max(1e-3, f0Hz * Math.exp(-2.6 * fbw)),
      f0Hz * Math.exp(1.8 * fbw),
      f0Hz * Math.exp(2.6 * fbw)
    ];
    const stopTargets = [
      [f0Hz, -28],
      [Math.max(1e-3, f0Hz - (f0Hz - fEdgeLo) * 0.35), -18],
      [f0Hz + (fEdgeHi - f0Hz) * 0.35, -18]
    ];
    if (cfg.stopbandEnabled) {
      const fStopHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 1.0) * (Number(cfg.stopFreqUnit) || 1e9));
      if (fStopHz >= fEdgeLo && fStopHz <= fEdgeHi) {
        stopTargets.push([fStopHz, -(Math.max(0, Number(cfg.stopAttenDb) || 30))]);
      }
    }
    return () => {
      let cost = 0;
      for (let i = 0; i < passFreqs.length; i++) {
        const p = evalPt(passFreqs[i]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const m = C.abs(p.s11);
        cost += Math.pow(Math.max(0, -s21Db - 0.15), 2) + 6 * m * m;
      }
      const pE1 = evalPt(fEdgeLo);
      const pE2 = evalPt(fEdgeHi);
      const e1Db = 20 * Math.log10(Math.max(1e-7, C.abs(pE1.s21)));
      const e2Db = 20 * Math.log10(Math.max(1e-7, C.abs(pE2.s21)));
      cost += 0.5 * Math.pow(e1Db + 3.0103, 2) + 0.5 * Math.pow(e2Db + 3.0103, 2);

      for (let i = 0; i < stopTargets.length; i++) {
        const p = evalPt(stopTargets[i][0]);
        const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
        const tgt = stopTargets[i][1];
        cost += 0.65 * Math.pow(Math.max(0, s21Db - tgt), 2) + 0.05 * Math.max(-60, s21Db);
      }
      return cost;
    };
  }

  // bp_filter
  const fbw = Math.max(0.01, Math.min(1.5, bwHz / f0Hz));
  const halfFbw = fbw * 0.5;
  const fEdgeLo = f0Hz * (Math.sqrt(1 + halfFbw * halfFbw) - halfFbw);
  const fEdgeHi = f0Hz * (Math.sqrt(1 + halfFbw * halfFbw) + halfFbw);
  const passFreqs = [
    Math.max(1e-3, f0Hz - (f0Hz - fEdgeLo) * 0.6),
    f0Hz,
    f0Hz + (fEdgeHi - f0Hz) * 0.6
  ];
  const stopTargets = [
    [Math.max(1e-3, f0Hz * Math.exp(-1.8 * fbw)), -22],
    [f0Hz * Math.exp(1.8 * fbw), -22]
  ];
  if (cfg.stopbandEnabled) {
    const fStopHz = Math.max(1e-3, (Number(cfg.stopFreqVal) || 2.0) * (Number(cfg.stopFreqUnit) || 1e9));
    if (genStopbandOmega('BP', f0Hz, bwHz, fStopHz) !== null) {
      stopTargets.push([fStopHz, -(Math.max(0, Number(cfg.stopAttenDb) || 30))]);
    }
  }
  return () => {
    let cost = 0;
    for (let i = 0; i < passFreqs.length; i++) {
      const p = evalPt(passFreqs[i]);
      const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
      const m = C.abs(p.s11);
      cost += Math.pow(Math.max(0, -s21Db - 0.15), 2) + 6 * m * m;
    }
    const pE1 = evalPt(fEdgeLo);
    const pE2 = evalPt(fEdgeHi);
    const e1Db = 20 * Math.log10(Math.max(1e-7, C.abs(pE1.s21)));
    const e2Db = 20 * Math.log10(Math.max(1e-7, C.abs(pE2.s21)));
    cost += 0.5 * Math.pow(e1Db + 3.0103, 2) + 0.5 * Math.pow(e2Db + 3.0103, 2);

    for (let i = 0; i < stopTargets.length; i++) {
      const p = evalPt(stopTargets[i][0]);
      const s21Db = 20 * Math.log10(Math.max(1e-7, C.abs(p.s21)));
      const tgt = stopTargets[i][1];
      cost += 0.6 * Math.pow(Math.max(0, s21Db - tgt), 2) + 0.05 * Math.max(-60, s21Db);
    }
    return cost;
  };
}

function genNelderMeadOptimize(vars, costFn, maxIter = 240, extraSeeds = []) {
  const n = vars.length;
  const lo = vars.map(v => Math.log(v.lo));
  const hi = vars.map(v => Math.log(v.hi));
  const x0 = vars.map((v, i) => {
    const lv = Math.log(genGetTuneVarVal(v));
    return Math.max(lo[i], Math.min(hi[i], lv));
  });

  const clampVec = (vec) => vec.map((val, i) => Math.max(lo[i], Math.min(hi[i], val)));
  const evalVec = (vec) => {
    const cv = clampVec(vec);
    for (let i = 0; i < n; i++) genSetTuneVarVal(vars[i], Math.exp(cv[i]));
    return costFn();
  };
  const maxVecDist = (a, b) => {
    let md = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > md) md = d;
    }
    return md;
  };

  const nowFn = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? () => performance.now()
    : () => Date.now();

  const runSingleNM = (startVec, initStep, iterLimit, budgetMs) => {
    const sv = clampVec(startVec);
    const simplex = [{ x: sv.slice(), f: evalVec(sv) }];
    for (let i = 0; i < n; i++) {
      const xi = sv.slice();
      const span = hi[i] - lo[i];
      const step = Math.min(initStep, Math.max(1e-4, span * 0.25));
      xi[i] = xi[i] + step <= hi[i] ? xi[i] + step : Math.max(lo[i], xi[i] - step);
      simplex.push({ x: xi, f: evalVec(xi) });
    }
    const tStart = nowFn();
    for (let iter = 0; iter < iterLimit; iter++) {
      simplex.sort((a, b) => a.f - b.f);
      if (iter >= 30 && (nowFn() - tStart > budgetMs)) break;

      let maxParamSpan = 0;
      for (let j = 1; j <= n; j++) {
        const d = maxVecDist(simplex[j].x, simplex[0].x);
        if (d > maxParamSpan) maxParamSpan = d;
      }
      if (maxParamSpan < 1e-5 && Math.abs(simplex[n].f - simplex[0].f) < 1e-7) break;

      const centroid = new Array(n).fill(0);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) centroid[i] += simplex[j].x[i] / n;
      }

      const xr = clampVec(centroid.map((c, i) => c + (c - simplex[n].x[i])));
      const fr = evalVec(xr);

      if (fr < simplex[0].f) {
        const xe = clampVec(centroid.map((c, i) => c + 2.0 * (xr[i] - c)));
        const fe = evalVec(xe);
        simplex[n] = fe < fr ? { x: xe, f: fe } : { x: xr, f: fr };
      } else if (fr < simplex[n - 1].f) {
        simplex[n] = { x: xr, f: fr };
      } else {
        const xc = fr < simplex[n].f
          ? clampVec(centroid.map((c, i) => c + 0.5 * (xr[i] - c)))
          : clampVec(centroid.map((c, i) => c + 0.5 * (simplex[n].x[i] - c)));
        const fc = evalVec(xc);
        if (fc < simplex[n].f) {
          simplex[n] = { x: xc, f: fc };
        } else {
          for (let j = 1; j <= n; j++) {
            simplex[j].x = clampVec(simplex[0].x.map((x0i, i) => x0i + 0.5 * (simplex[j].x[i] - x0i)));
            simplex[j].f = evalVec(simplex[j].x);
          }
        }
      }
    }
    simplex.sort((a, b) => a.f - b.f);
    return { x: simplex[0].x.slice(), f: simplex[0].f };
  };

  let best = runSingleNM(x0, 0.55, maxIter, 35);

  if (Array.isArray(extraSeeds) && extraSeeds.length > 0) {
    const scored = extraSeeds.map(s => {
      const cv = clampVec(s);
      return { x: cv, f: evalVec(cv) };
    }).sort((a, b) => a.f - b.f);

    const chosen = [];
    for (const sc of scored) {
      if (chosen.length >= 2) break;
      if (maxVecDist(sc.x, x0) <= 0.15) continue;
      if (chosen.some(c => maxVecDist(sc.x, c.x) <= 0.15)) continue;
      chosen.push(sc);
    }
    for (const sc of chosen) {
      const cand = runSingleNM(sc.x, 0.6, maxIter, 30);
      if (cand.f < best.f) best = cand;
    }
  }

  let bestX = best.x.slice();
  let bestF = best.f;

  // Deterministic coordinate search polish (2 passes per step size)
  for (const step of [0.08, 0.025, 0.006, 0.0015]) {
    for (let pass = 0; pass < 2; pass++) {
      let improved = false;
      for (let i = 0; i < n; i++) {
        for (const dir of [-1, 1]) {
          const cand = bestX.slice();
          cand[i] = Math.max(lo[i], Math.min(hi[i], cand[i] + dir * step));
          const fc = evalVec(cand);
          if (fc < bestF) {
            bestF = fc;
            bestX = cand;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }

  // Apply optimal values & normalize display units cleanly
  for (let i = 0; i < n; i++) {
    const val = Math.exp(bestX[i]);
    if (vars[i].isSiUnit) {
      const u = genPickUnit(val, vars[i].unitTable);
      vars[i].obj.unit = u;
      vars[i].obj[vars[i].prop] = genKeepVal(val / u);
      vars[i].obj.min = genRound(Math.max(0.05, vars[i].obj[vars[i].prop] * 0.1), 2);
      vars[i].obj.max = genRound(Math.max(vars[i].obj[vars[i].prop] * 4, vars[i].kind === 'R' ? 500 : 20), 1);
      vars[i].obj.step = vars[i].obj[vars[i].prop] >= 20 ? 0.5 : (vars[i].obj[vars[i].prop] < 3 ? 0.05 : 0.1);
    } else {
      vars[i].obj[vars[i].prop] = genKeepVal(val);
    }
  }

  return bestF;
}

function genTuneCompSummary(comps) {
  const parts = [];
  for (const c of comps || []) {
    if (!c || c.enabled === false) continue;
    if (c.type === 'serL' || c.type === 'parL') {
      parts.push(`${c.type === 'parL' ? 'Shunt' : 'Ser'} ${genFmtValUnit(c.val * (c.unit || 1), 'L')}`);
    } else if (c.type === 'serC' || c.type === 'parC') {
      parts.push(`${c.type === 'parC' ? 'Shunt' : 'Ser'} ${genFmtValUnit(c.val * (c.unit || 1), 'C')}`);
    } else if (c.type === 'serR' || c.type === 'parR') {
      parts.push(`${c.type === 'parR' ? 'Shunt' : 'Ser'} ${genFmtValUnit(c.val * (c.unit || 1), 'R')}`);
    } else if (c.type === 'qwave') {
      parts.push(`λ/4 ${Number(c.val).toFixed(1)} Ω`);
    } else if (c.type === 'transformer') {
      parts.push(`${Number(c.val).toFixed(2)}:1`);
    } else if (c.type === 'subgroup') {
      parts.push(`${c.mount === 'shunt' ? 'Shunt' : 'Ser'} Group`);
    } else if (c.type === 'touchstone') {
      parts.push(c.customName || 'SnP');
    } else {
      parts.push(`${Number(c.val).toFixed(1)}° (${Number(c.ztl).toFixed(0)} Ω)`);
    }
  }
  return parts.join(' → ') || 'Direct';
}

export function synthesizeTunedLabCircuit(labComps, labPorts, rawCfg) {
  const cfg = genNormalizeCfg(rawCfg);
  cfg.category = 'tune';

  const Z0 = Math.max(0.1, Number((labPorts && labPorts.Z0) ?? cfg.Z0) || 50);
  const ZS = (labPorts && labPorts.ZS && Number.isFinite(Number(labPorts.ZS.re)))
    ? { re: Number(labPorts.ZS.re), im: Number(labPorts.ZS.im) || 0 }
    : { re: Number(cfg.ZS.re) || Z0, im: Number(cfg.ZS.im) || 0 };
  const ZL = (labPorts && labPorts.ZL && Number.isFinite(Number(labPorts.ZL.re)))
    ? { re: Number(labPorts.ZL.re), im: Number(labPorts.ZL.im) || 0 }
    : { re: Number(cfg.ZL.re) || Z0, im: Number(cfg.ZL.im) || 0 };

  cfg.Z0 = Z0;
  cfg.ZS = ZS;
  cfg.ZL = ZL;

  const portMeta = {
    sourceMode: (labPorts && labPorts.sourceMode === 's1p' && labPorts.sourceS1P) ? 's1p' : 'fixed',
    sourceS1P: (labPorts && labPorts.sourceMode === 's1p' && labPorts.sourceS1P) ? JSON.parse(JSON.stringify(labPorts.sourceS1P)) : null,
    loadMode: (labPorts && labPorts.loadMode === 's1p' && labPorts.loadS1P) ? 's1p' : 'fixed',
    loadS1P: (labPorts && labPorts.loadMode === 's1p' && labPorts.loadS1P) ? JSON.parse(JSON.stringify(labPorts.loadS1P)) : null
  };

  const f0Val = Number(cfg.f0Val) > 0 ? Number(cfg.f0Val) : 1.0;
  const f0Unit = Number(cfg.f0Unit) > 0 ? Number(cfg.f0Unit) : 1e9;
  const f0Hz = f0Val * f0Unit;
  const bwRawHz = Math.max(1e-3, (Number(cfg.filterBwVal) || 200) * (Number(cfg.filterBwUnit) || 1e6));
  const goal = ['match_f0', 'match_bw', 'lp_filter', 'hp_filter', 'bp_filter', 'bs_filter'].includes(cfg.tuneGoal) ? cfg.tuneGoal : 'match_f0';
  const goalLblMap = {
    match_f0: 'Match @ f₀',
    match_bw: 'Broadband Match',
    lp_filter: 'LP Filter @ f₀',
    hp_filter: 'HP Filter @ f₀',
    bp_filter: 'BP Filter @ f₀',
    bs_filter: 'BS Filter @ f₀'
  };
  const goalLbl = goalLblMap[goal];
  const tuneRespKind = (compsArr) => (
    goal === 'lp_filter' ? 'lp' :
    goal === 'hp_filter' ? 'hp' :
    goal === 'bp_filter' ? 'bp' :
    goal === 'bs_filter' ? 'bs' :
    genClassifyMatchResponse(compsArr)
  );

  const sweepBwHz = (goal === 'lp_filter' || goal === 'hp_filter')
    ? f0Hz * 1.8
    : ((goal === 'bp_filter' || goal === 'bs_filter')
      ? Math.min(f0Hz * 1.8, Math.max(bwRawHz * 2.5, f0Hz * 0.35))
      : (goal === 'match_bw' ? Math.max(bwRawHz * 1.6, f0Hz * 0.35) : f0Hz * 0.4));

  const solTargets = {
    matchEnabled: goal === 'match_f0' || goal === 'match_bw',
    matchMode: 'rl',
    matchVal: cfg.minRlEnabled ? (Number(cfg.minRlDb) || 15) : 20,
    qEnabled: Boolean(cfg.maxQEnabled),
    qVal: Number(cfg.maxQ) || 8,
    refEnabled: false,
    refRe: Z0,
    refIm: 0
  };

  if (!Array.isArray(labComps) || labComps.length === 0) {
    return {
      solutions: [],
      warning: 'Lab circuit is empty — add components in Lab before tuning.'
    };
  }

  const baselineComps = JSON.parse(JSON.stringify(labComps));
  const baselineSol = genBuildSolution({
    id: 'gen-tune-baseline',
    family: 'tune',
    name: 'Original Baseline',
    shortLabel: 'Baseline',
    summary: `${genTuneCompSummary(baselineComps)} · Untouched Lab topology`,
    note: `Original input circuit between ${genFmtZ(ZL)} and ${genFmtZ(ZS)} before optimization.`,
    responseKind: tuneRespKind(baselineComps),
    comps: baselineComps,
    ZS,
    ZL,
    bwHz: sweepBwHz,
    targets: solTargets,
    skipESeriesSnap: true,
    _portMeta: portMeta,
    _orderRank: 3
  }, cfg);

  const exactComps = JSON.parse(JSON.stringify(labComps));
  const tuneVars = genExtractTuneVars(exactComps, cfg);

  if (!tuneVars.length) {
    return {
      solutions: [genCleanSolution(baselineSol)],
      warning: 'No unlocked tunable parameters found (components are locked, disabled, or Touchstone). Showing Original Baseline.'
    };
  }

  const simState = {
    Z0,
    f0Val,
    f0Unit,
    ZS,
    ZL,
    sourceMode: portMeta.sourceMode,
    sourceS1P: portMeta.sourceS1P,
    loadMode: portMeta.loadMode,
    loadS1P: portMeta.loadS1P,
    _ignoreParasitics: false
  };

  const costFn = genBuildTuneCostFn(exactComps, simState, f0Hz, bwRawHz, cfg);
  const w0Tune = 2 * Math.PI * Math.max(1e-3, f0Hz);
  const r0Tune = Math.max(1, Math.sqrt(Math.max(1, ZS.re || Z0) * Math.max(1, ZL.re || Z0)));
  const l0Tune = r0Tune / w0Tune;
  const c0Tune = 1 / (w0Tune * r0Tune);
  const fbwTune = Math.max(0.05, Math.min(0.8, bwRawHz / Math.max(1e-3, f0Hz)));
  const mkTuneSeed = (lMult, cMult) => tuneVars.map(v => {
    if (v.kind === 'L') return Math.log(Math.max(1e-24, l0Tune * lMult));
    if (v.kind === 'C') return Math.log(Math.max(1e-24, c0Tune * cMult));
    if (v.kind === 'R') return Math.log(Math.max(1e-24, r0Tune));
    return Math.log(genGetTuneVarVal(v));
  });
  const isFiltGoal = goal === 'lp_filter' || goal === 'hp_filter' || goal === 'bp_filter' || goal === 'bs_filter';
  const extraSeeds = isFiltGoal
    ? [
        mkTuneSeed(1, 1),
        mkTuneSeed(0.5, 1),
        mkTuneSeed(1, 0.5),
        mkTuneSeed(2, 0.5),
        mkTuneSeed(0.5, 2),
        mkTuneSeed(fbwTune, 1 / fbwTune),
        mkTuneSeed(1 / fbwTune, fbwTune)
      ]
    : [mkTuneSeed(1, 1), mkTuneSeed(0.5, 0.5)];
  genNelderMeadOptimize(tuneVars, costFn, 240, extraSeeds);

  const exactSol = genBuildSolution({
    id: 'gen-tune-exact',
    family: 'tune',
    name: 'Tuned (Exact)',
    shortLabel: 'Tuned (Exact)',
    summary: `${genTuneCompSummary(exactComps)} · Goal: ${goalLbl}`,
    note: `Optimized ${tuneVars.length} unlocked parameter${tuneVars.length > 1 ? 's' : ''} via Nelder-Mead + coordinate polish for ${goalLbl}.`,
    responseKind: tuneRespKind(exactComps),
    comps: exactComps,
    ZS,
    ZL,
    bwHz: sweepBwHz,
    targets: solTargets,
    skipESeriesSnap: true,
    _portMeta: portMeta,
    _orderRank: 1
  }, cfg);

  const solutions = [exactSol];

  if (cfg.eSeries && cfg.eSeries !== 'off') {
    const esComps = JSON.parse(JSON.stringify(exactComps));
    const esVars = genExtractTuneVars(esComps, cfg).filter(v => v.isESeries);
    if (esVars.length > 0) {
      // Initial snap to E-Series
      for (const ev of esVars) {
        const siVal = genGetTuneVarVal(ev);
        const u = genPickUnit(siVal, ev.unitTable);
        const snapped = genSnapNumber(siVal / u, cfg.eSeries);
        const snappedSi = Math.max(ev.lo, Math.min(ev.hi, snapped * u));
        genApplyUnitAfterSnap(ev.obj, snappedSi, ev.unitTable, 4);
      }

      // 2-pass discrete coordinate search in E-Series space
      const esCostFn = genBuildTuneCostFn(esComps, simState, f0Hz, bwRawHz, cfg);
      let bestCost = esCostFn();
      for (let pass = 0; pass < 2; pass++) {
        for (const ev of esVars) {
          const curDisp = Number(ev.obj[ev.prop]);
          const curU = ev.obj.unit || 1;
          const saved = {
            val: ev.obj.val,
            unit: ev.obj.unit,
            min: ev.obj.min,
            max: ev.obj.max,
            step: ev.obj.step
          };
          let bestCand = null;
          let bestCandCost = bestCost;

          for (const dir of [-1, 1]) {
            const nextDisp = genStepNumber(curDisp, cfg.eSeries, dir);
            const nextSi = nextDisp * curU;
            if (!Number.isFinite(nextSi) || nextSi < ev.lo * (1 - 1e-9) || nextSi > ev.hi * (1 + 1e-9)) continue;
            genApplyUnitAfterSnap(ev.obj, nextSi, ev.unitTable, 4);
            const cCost = esCostFn();
            if (cCost < bestCandCost - 1e-12) {
              bestCandCost = cCost;
              bestCand = {
                val: ev.obj.val,
                unit: ev.obj.unit,
                min: ev.obj.min,
                max: ev.obj.max,
                step: ev.obj.step
              };
            }
          }

          if (bestCand) {
            Object.assign(ev.obj, bestCand);
            bestCost = bestCandCost;
          } else {
            Object.assign(ev.obj, saved);
          }
        }
      }
    }

    const esSol = genBuildSolution({
      id: 'gen-tune-eseries',
      family: 'tune',
      name: `Tuned (${cfg.eSeries})`,
      shortLabel: `Tuned (${cfg.eSeries})`,
      summary: `${genTuneCompSummary(esComps)} · ${cfg.eSeries} standard values`,
      note: `Snapped to ${cfg.eSeries} preferred values with 2-pass discrete neighborhood search around the exact optimum.`,
      responseKind: tuneRespKind(esComps),
      comps: esComps,
      ZS,
      ZL,
      bwHz: sweepBwHz,
      targets: solTargets,
      skipESeriesSnap: true,
      _portMeta: portMeta,
      _orderRank: 2
    }, cfg);
    solutions.push(esSol);
  }

  solutions.push(baselineSol);
  genSortSolutions(solutions, 'tune', cfg);
  const cleaned = solutions.map(genCleanSolution);
  let warning = null;
  if (cleaned.length > 0 && cleaned.every(s => !s.feasible)) {
    warning = 'No tuned variant meets all active design constraints; showing closest results alongside baseline.';
  }
  return { solutions: cleaned, warning };
}

// ==================== BROADBAND & MULTIBAND AUTOMATED MATCHING (FIXED Z OR .S1P/.SNP) ====================
function genBuildBandList(cfg, f0Hz) {
  const isMulti = cfg.matchScope === 'multiband';
  const raw = Array.isArray(cfg.matchBands) && cfg.matchBands.length ? cfg.matchBands : [];
  const take = isMulti ? raw.slice(0, 3) : raw.slice(0, 1);
  const out = [];
  for (const b of take) {
    const f1 = Math.max(1e-3, (Number(b.fStartVal) || 0.9) * (Number(b.fStartUnit) || 1e9));
    const f2 = Math.max(1e-3, (Number(b.fStopVal) || 1.1) * (Number(b.fStopUnit) || 1e9));
    const lo = Math.min(f1, f2);
    const hi = Math.max(f1, f2);
    const span = hi - lo;
    out.push({
      fStartHz: lo,
      fStopHz: span > 1e-3 ? hi : lo * 1.05,
      weight: Number(b.weight) > 0 ? Number(b.weight) : 1
    });
  }
  if (!out.length) {
    out.push({ fStartHz: Math.max(1e-3, f0Hz * 0.85), fStopHz: f0Hz * 1.15, weight: 1 });
  }
  return out;
}

function genEvalBandMetrics(comps, simState, bands) {
  let globalWorstRl = Infinity;
  let totalRl = 0;
  let totalPts = 0;
  const bandResults = [];
  for (let bi = 0; bi < bands.length; bi++) {
    const b = bands[bi];
    const nPts = bands.length === 1 ? 13 : 9;
    let bWorst = Infinity;
    let bSum = 0;
    for (let k = 0; k < nPts; k++) {
      const f = b.fStartHz + (k / (nPts - 1)) * (b.fStopHz - b.fStartHz);
      const pS = calcPortS2P(comps, simState, f, interpTS);
      const m = C.abs(pS.s11);
      const rl = m < 1e-7 ? 140 : -20 * Math.log10(m);
      if (rl < bWorst) bWorst = rl;
      bSum += rl;
      totalRl += rl;
      totalPts++;
    }
    if (bWorst < globalWorstRl) globalWorstRl = bWorst;
    bandResults.push({
      fStartHz: b.fStartHz,
      fStopHz: b.fStopHz,
      worstRlDb: bWorst,
      avgRlDb: bSum / nPts
    });
  }
  return {
    worstRlDb: Number.isFinite(globalWorstRl) ? globalWorstRl : 0,
    avgRlDb: totalPts ? (totalRl / totalPts) : 0,
    bandResults
  };
}

function genFmtBandFreqShort(hz) {
  if (hz >= 1e9) return `${Number((hz / 1e9).toPrecision(3))}G`;
  if (hz >= 1e6) return `${Number((hz / 1e6).toPrecision(3))}M`;
  if (hz >= 1e3) return `${Number((hz / 1e3).toPrecision(3))}k`;
  return `${Number(hz.toPrecision(3))}Hz`;
}

function genSynthesizeBandMatch(cfg, Z0, ZS, portMeta) {
  const f0CfgHz = Math.max(1e-3, (Number(cfg.f0Val) || 1.0) * (Number(cfg.f0Unit) || 1e9));
  const bands = genBuildBandList(cfg, f0CfgHz);
  const fMinAll = Math.min(...bands.map(b => b.fStartHz));
  const fMaxAll = Math.max(...bands.map(b => b.fStopHz));
  const fCenterHz = Math.sqrt(fMinAll * fMaxAll);
  const wCenter = 2 * Math.PI * fCenterHz;
  const fSpanAll = Math.max(fCenterHz * 0.12, fMaxAll - fMinAll);
  const sweepBwHz = Math.min(fCenterHz * 1.92, Math.max(fSpanAll * 1.45, fCenterHz * 0.35));

  // Choose readable f0Val/f0Unit at center of band(s)
  let fUnit = 1;
  if (fCenterHz >= 1e9) fUnit = 1e9;
  else if (fCenterHz >= 1e6) fUnit = 1e6;
  else if (fCenterHz >= 1e3) fUnit = 1e3;
  const f0Val = Number((fCenterHz / fUnit).toPrecision(6));

  const hasTS = Boolean(portMeta && portMeta.loadMode === 's1p' && portMeta.loadS1P && portMeta.loadS1P.tsData);
  const evalLoadAt = (fHz) => {
    if (hasTS) {
      const ts = portMeta.loadS1P.tsData;
      const pt = interpTS(ts, fHz);
      if (pt && pt.s11) {
        const z = gToZ(pt.s11, ts.rRef || Z0);
        if (Number.isFinite(z.re) && Number.isFinite(z.im)) return z;
      }
    }
    return { re: Number(cfg.ZL.re) || Z0, im: Number(cfg.ZL.im) || 0 };
  };

  const zMidRaw = evalLoadAt(fCenterHz);
  const zMidSafe = { re: Math.max(1, zMidRaw.re), im: zMidRaw.im };
  const simState = {
    Z0,
    f0Val,
    f0Unit: fUnit,
    ZS,
    ZL: zMidRaw,
    sourceMode: 'fixed',
    sourceS1P: null,
    loadMode: hasTS ? 's1p' : 'fixed',
    loadS1P: hasTS ? portMeta.loadS1P : null,
    _ignoreParasitics: false
  };

  // Precompute frequency sample points + weights for fast optimization
  const samplePts = [];
  const ptsPerBand = bands.length === 1 ? 11 : 7;
  for (const b of bands) {
    for (let k = 0; k < ptsPerBand; k++) {
      const f = b.fStartHz + (k / (ptsPerBand - 1)) * (b.fStopHz - b.fStartHz);
      samplePts.push({ f, w: b.weight });
    }
  }

  const pref = cfg.matchPref || 'balanced';
  const targetRlDb = cfg.minRlEnabled ? Math.max(1, Number(cfg.minRlDb) || 15) : 10;
  const targetRho = Math.pow(10, -targetRlDb / 20);
  const lNom = Math.max(1e-12, Z0 / wCenter);
  const cNom = Math.max(1e-15, 1 / (wCenter * Z0));
  const uiMode = cfg.uiMode || 'desktop';
  const isMulti = cfg.matchScope === 'multiband' && bands.length >= 2;
  const fam = cfg.matchFamily || 'any';
  const allowAny = fam === 'any' || fam === 'all';

  // Seed diverse candidate topologies
  const seeds = [];
  const pushSeed = (id, family, name, shortLabel, comps, rank) => {
    if (!Array.isArray(comps) || !comps.length) return;
    seeds.push({ id, family, name, shortLabel, comps, rank });
  };

  // 1) Closed-form L-sections at band center
  if (allowAny || fam === 'L') {
    const lSects = genSolveLSection(wCenter, zMidSafe, { re: ZS.re, im: -ZS.im }, Math.max(Z0, ZS.re, zMidSafe.re));
    const seenL = new Set();
    lSects.forEach((sec, idx) => {
      if (!sec.comps.length) return;
      const sig = sec.comps.map(c => c.type).join('-');
      if (seenL.has(sig)) return;
      seenL.add(sig);
      const isSh = sec.topo === 'shunt-load';
      pushSeed(`gen-bm-l-${idx}`, 'L', `L-Match ${sec.kind} (${isSh ? 'Shunt-L' : 'Ser-L'})`, `L-${sec.kind}`, sec.comps, 1 + idx);
    });
    if (!seenL.size) {
      pushSeed('gen-bm-l-lp', 'L', 'L-Match LP (Shunt C → Ser L)', 'L-LP', [genMakeC('parC', cNom), genMakeL('serL', lNom)], 1);
      pushSeed('gen-bm-l-hp', 'L', 'L-Match HP (Shunt L → Ser C)', 'L-HP', [genMakeL('parL', lNom), genMakeC('serC', cNom)], 2);
    }
  }

  // 2) 3-element Pi networks (LP, HP, Bandpass)
  if (allowAny || fam === 'Pi') {
    pushSeed('gen-bm-pi-lp', 'Pi', 'Pi-Match LP (C–L–C)', 'Pi-LP', [
      genMakeC('parC', cNom * 0.8), genMakeL('serL', lNom * 1.1), genMakeC('parC', cNom * 0.8)
    ], 5);
    pushSeed('gen-bm-pi-hp', 'Pi', 'Pi-Match HP (L–C–L)', 'Pi-HP', [
      genMakeL('parL', lNom * 1.2), genMakeC('serC', cNom * 0.9), genMakeL('parL', lNom * 1.2)
    ], 6);
    pushSeed('gen-bm-pi-bp', 'Pi', 'Pi-Match Mixed (L–C–C)', 'Pi-BP', [
      genMakeL('parL', lNom * 1.3), genMakeC('serC', cNom * 1.1), genMakeC('parC', cNom * 0.7)
    ], 7);
  }

  // 3) 3-element T networks (LP, HP, Bandpass)
  if (allowAny || fam === 'T') {
    pushSeed('gen-bm-t-lp', 'T', 'T-Match LP (L–C–L)', 'T-LP', [
      genMakeL('serL', lNom * 0.8), genMakeC('parC', cNom * 1.1), genMakeL('serL', lNom * 0.8)
    ], 8);
    pushSeed('gen-bm-t-hp', 'T', 'T-Match HP (C–L–C)', 'T-HP', [
      genMakeC('serC', cNom * 1.2), genMakeL('parL', lNom * 0.9), genMakeC('serC', cNom * 1.2)
    ], 9);
    pushSeed('gen-bm-t-bp', 'T', 'T-Match Mixed (C–L–L)', 'T-BP', [
      genMakeC('serC', cNom * 1.1), genMakeL('parL', lNom * 1.2), genMakeL('serL', lNom * 0.7)
    ], 10);
  }

  // 4) 4-element 2-Stage L & Dual-Resonant Ladders (Advanced, or Multiband)
  if (fam === 'L2' || (allowAny && (uiMode === 'advanced' || isMulti))) {
    pushSeed('gen-bm-l2-lp', 'L2', '2-Stage L Broadband (LP–LP)', 'L2-LP', [
      genMakeC('parC', cNom * 0.7), genMakeL('serL', lNom * 0.9),
      genMakeC('parC', cNom * 0.7), genMakeL('serL', lNom * 0.9)
    ], 11);
    pushSeed('gen-bm-l2-hp', 'L2', '2-Stage L Broadband (HP–HP)', 'L2-HP', [
      genMakeL('parL', lNom * 1.3), genMakeC('serC', cNom * 1.1),
      genMakeL('parL', lNom * 1.3), genMakeC('serC', cNom * 1.1)
    ], 12);
    pushSeed('gen-bm-l2-lphp', 'L2', '2-Stage L Bandpass (LP–HP)', 'L2-BP', [
      genMakeC('parC', cNom * 0.9), genMakeL('serL', lNom * 1.0),
      genMakeL('parL', lNom * 1.1), genMakeC('serC', cNom * 0.9)
    ], 13);
    if (isMulti) {
      pushSeed('gen-bm-dual-lad', 'L2', 'Dual-Band Ladder (Shunt L → Ser C → Shunt C → Ser L)', 'Dual-Lad', [
        genMakeL('parL', lNom * 1.4), genMakeC('serC', cNom * 0.8),
        genMakeC('parC', cNom * 0.8), genMakeL('serL', lNom * 1.0)
      ], 14);
    }
  }

  // 5) Advanced-only Resonant-Tank Dual-Band candidate (uses LC subgroup)
  if (uiMode === 'advanced' && isMulti && allowAny) {
    const tank = createComp('subgroup');
    tank.mount = 'shunt';
    tank.groupType = 'series';
    tank.elements = [genMakeSubL(lNom * 1.1), genMakeSubC(cNom * 0.9)];
    tank.selectedElemId = tank.elements[0].id;
    pushSeed('gen-bm-tank-sh', 'L2', 'Dual-Band Resonant Trap + L', 'Dual-Trap', [
      tank, genMakeL('serL', lNom * 0.9), genMakeC('parC', cNom * 0.8)
    ], 15);
  }

  const bandColors = ['#0d9488', '#d97706', '#7c3aed'];
  const highlightBands = bands.map((b, i) => ({
    name: bands.length === 1
      ? `Target (${genFmtBandFreqShort(b.fStartHz)}–${genFmtBandFreqShort(b.fStopHz)})`
      : `Band ${i + 1} (${genFmtBandFreqShort(b.fStartHz)}–${genFmtBandFreqShort(b.fStopHz)})`,
    fStartMHz: Number((b.fStartHz / 1e6).toPrecision(7)),
    fStopMHz: Number((b.fStopHz / 1e6).toPrecision(7)),
    color: bandColors[i % bandColors.length]
  }));

  const buildCostFn = (comps) => {
    const checkQ = pref === 'low_q' || cfg.maxQEnabled;
    const qLim = cfg.maxQEnabled ? (Number(cfg.maxQ) || 8) : 4.5;
    return () => {
      let maxRho = 0;
      let sumRho2 = 0;
      let excessSum = 0;
      let wSum = 0;
      for (let i = 0; i < samplePts.length; i++) {
        const sp = samplePts[i];
        const pS = calcPortS2P(comps, simState, sp.f, interpTS);
        const m = C.abs(pS.s11);
        const w = sp.w;
        if (m * Math.sqrt(w) > maxRho) maxRho = m * Math.sqrt(w);
        sumRho2 += w * m * m;
        if (m > targetRho) excessSum += w * (m - targetRho) * (m - targetRho);
        wSum += w;
      }
      const avgRho2 = wSum > 0 ? (sumRho2 / wSum) : 1;
      const avgEx = wSum > 0 ? (excessSum / wSum) : 0;
      let cost = pref === 'max_rl'
        ? (0.25 * maxRho * maxRho + 0.75 * avgRho2 + 3.0 * avgEx)
        : (0.60 * maxRho * maxRho + 0.40 * avgRho2 + 4.0 * avgEx);

      if (checkQ) {
        const netMid = computeNet(comps, simState, fCenterHz, 12, interpTS);
        const q = Number.isFinite(netMid.maxQ) ? netMid.maxQ : 50;
        if (q > qLim) cost += (pref === 'low_q' ? 0.02 : 0.008) * Math.pow(q - qLim, 2);
      }
      if (cfg.rangeEnabled) {
        for (const c of comps) {
          if (c.type === 'serL' || c.type === 'parL') {
            const nH = c.val * (c.unit || 1) * 1e9;
            if (nH < cfg.minLnH) cost += 0.25 * Math.pow(Math.log(cfg.minLnH / Math.max(1e-6, nH)), 2);
            if (nH > cfg.maxLnH) cost += 0.25 * Math.pow(Math.log(nH / Math.max(1e-6, cfg.maxLnH)), 2);
          } else if (c.type === 'serC' || c.type === 'parC') {
            const pF = c.val * (c.unit || 1) * 1e12;
            if (pF < cfg.minCpF) cost += 0.25 * Math.pow(Math.log(cfg.minCpF / Math.max(1e-6, pF)), 2);
            if (pF > cfg.maxCpF) cost += 0.25 * Math.pow(Math.log(pF / Math.max(1e-6, cfg.maxCpF)), 2);
          }
        }
      }
      return cost;
    };
  };

  const out = [];
  for (const seed of seeds) {
    const comps = JSON.parse(JSON.stringify(seed.comps));
    const vars = genExtractTuneVars(comps, { ...cfg, tuneLockedIds: [] });
    if (!vars.length) continue;
    const costFn = buildCostFn(comps);
    genNelderMeadOptimize(vars, costFn, 130);

    // Optional E-series 2-pass discrete polish in Advanced mode
    if (cfg.eSeries && cfg.eSeries !== 'off') {
      const esVars = vars.filter(v => v.isESeries);
      for (const ev of esVars) {
        const siVal = genGetTuneVarVal(ev);
        const u = genPickUnit(siVal, ev.unitTable);
        const snapped = genSnapNumber(siVal / u, cfg.eSeries);
        const snappedSi = Math.max(ev.lo, Math.min(ev.hi, snapped * u));
        genApplyUnitAfterSnap(ev.obj, snappedSi, ev.unitTable, 4);
      }
      let bestC = costFn();
      for (let pass = 0; pass < 2; pass++) {
        for (const ev of esVars) {
          const curDisp = Number(ev.obj[ev.prop]);
          const curU = ev.obj.unit || 1;
          const saved = { val: ev.obj.val, unit: ev.obj.unit, min: ev.obj.min, max: ev.obj.max, step: ev.obj.step };
          let bestCand = null;
          let bestCandC = bestC;
          for (const dir of [-1, 1]) {
            const nextDisp = genStepNumber(curDisp, cfg.eSeries, dir);
            const nextSi = nextDisp * curU;
            if (!Number.isFinite(nextSi) || nextSi < ev.lo * (1 - 1e-9) || nextSi > ev.hi * (1 + 1e-9)) continue;
            genApplyUnitAfterSnap(ev.obj, nextSi, ev.unitTable, 4);
            const cc = costFn();
            if (cc < bestCandC - 1e-12) {
              bestCandC = cc;
              bestCand = { val: ev.obj.val, unit: ev.obj.unit, min: ev.obj.min, max: ev.obj.max, step: ev.obj.step };
            }
          }
          if (bestCand) { Object.assign(ev.obj, bestCand); bestC = bestCandC; }
          else Object.assign(ev.obj, saved);
        }
      }
    }

    const bm = genEvalBandMetrics(comps, simState, bands);
    const bandSummary = bm.bandResults.map((br, i) =>
      `${bands.length > 1 ? `B${i + 1}: ` : ''}${genFmtBandFreqShort(br.fStartHz)}–${genFmtBandFreqShort(br.fStopHz)} ≥ ${br.worstRlDb.toFixed(1)} dB`
    ).join(' · ');
    const targetTag = hasTS
      ? `${portMeta.loadS1P.fileName}${portMeta.loadS1P.tsData.rawPorts > 1 ? ` (P${portMeta.loadS1P.tsData.selectedPortA || 1})` : ''}`
      : genFmtZ(zMidRaw);

    out.push(genBuildSolution({
      id: seed.id,
      family: seed.family,
      name: seed.name,
      shortLabel: seed.shortLabel,
      summary: `${genTuneCompSummary(comps)} · ${bandSummary}`,
      note: `${isMulti ? 'Multiband' : 'Broadband'} match for ${targetTag} (Avg RL ${bm.avgRlDb.toFixed(1)} dB, Min RL ${bm.worstRlDb.toFixed(1)} dB).`,
      comps,
      ZS,
      ZL: zMidRaw,
      f0Val,
      f0Unit: fUnit,
      bwHz: sweepBwHz,
      skipESeriesSnap: true,
      highlightBands,
      _bandMetrics: bm,
      _portMeta: portMeta,
      _orderRank: seed.rank
    }, cfg));
  }

  return out;
}

// ==================== SORTING & MAIN ENTRYPOINT ====================
function genSortSolutions(solutions, category, cfg) {
  const isBandMatch = category === 'match' && (cfg.matchScope === 'broadband' || cfg.matchScope === 'multiband');
  const pref = cfg.matchPref || 'balanced';
  return solutions.sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    if (a.violations.length !== b.violations.length) return a.violations.length - b.violations.length;
    if (category === 'tune') {
      return (a._orderRank || 0) - (b._orderRank || 0);
    }
    if (isBandMatch) {
      const wA = Number.isFinite(a.metrics.worstRlDb) ? a.metrics.worstRlDb : a.metrics.rlDb;
      const wB = Number.isFinite(b.metrics.worstRlDb) ? b.metrics.worstRlDb : b.metrics.rlDb;
      const avgA = Number.isFinite(a.metrics.avgRlDb) ? a.metrics.avgRlDb : wA;
      const avgB = Number.isFinite(b.metrics.avgRlDb) ? b.metrics.avgRlDb : wB;
      if (pref === 'low_comp') {
        const scoreA = Math.min(30, wA) - 2.2 * genCountPhysicalComps(a.comps);
        const scoreB = Math.min(30, wB) - 2.2 * genCountPhysicalComps(b.comps);
        if (Math.abs(scoreB - scoreA) > 0.35) return scoreB - scoreA;
      } else if (pref === 'low_q') {
        const qA = Number.isFinite(a.metrics.maxQ) ? a.metrics.maxQ : 99;
        const qB = Number.isFinite(b.metrics.maxQ) ? b.metrics.maxQ : 99;
        const scoreA = Math.min(30, wA) - 0.75 * qA;
        const scoreB = Math.min(30, wB) - 0.75 * qB;
        if (Math.abs(scoreB - scoreA) > 0.35) return scoreB - scoreA;
      } else if (pref === 'max_rl') {
        if (Math.abs(avgB - avgA) > 0.35) return avgB - avgA;
        if (Math.abs(wB - wA) > 0.35) return wB - wA;
      } else {
        if (Math.abs(wB - wA) > 0.35) return wB - wA;
        if (Math.abs(avgB - avgA) > 0.35) return avgB - avgA;
      }
      if (a.comps.length !== b.comps.length) return a.comps.length - b.comps.length;
      return (a._orderRank || 0) - (b._orderRank || 0);
    }
    if (category === 'filter') {
      if (cfg.filterTopo && cfg.filterTopo !== 'any') {
        const aPref = a._topo === cfg.filterTopo ? 0 : 1;
        const bPref = b._topo === cfg.filterTopo ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
      }
      if ((a._filterN || 0) !== (b._filterN || 0)) return (a._filterN || 0) - (b._filterN || 0);
      if (cfg.filterPriority === 'steep' || cfg.minRolloffEnabled) {
        const ra = a.metrics.rolloffDbOct || 0;
        const rb = b.metrics.rolloffDbOct || 0;
        if (Math.abs(rb - ra) > 0.5) return rb - ra;
      }
      if (cfg.stopbandEnabled) {
        const sa = a.metrics.stopAttenDb || 0;
        const sb = b.metrics.stopAttenDb || 0;
        if (Math.abs(sb - sa) > 0.5) return sb - sa;
      }
      return (a._orderRank || 0) - (b._orderRank || 0);
    }
    if (category === 'matchfilter') {
      const pa = Math.min(40, a._passRl !== null && a._passRl !== undefined ? a._passRl : a.metrics.rlDb);
      const pb = Math.min(40, b._passRl !== null && b._passRl !== undefined ? b._passRl : b.metrics.rlDb);
      if (Math.abs(pb - pa) > 0.5) return pb - pa;
      if (a.comps.length !== b.comps.length) return a.comps.length - b.comps.length;
      if (Math.abs(a.metrics.maxQ - b.metrics.maxQ) > 0.05) return a.metrics.maxQ - b.metrics.maxQ;
      return (a._orderRank || 0) - (b._orderRank || 0);
    }
    if (category === 'block') {
      const rlA = Math.min(40, a.metrics.rlDb);
      const rlB = Math.min(40, b.metrics.rlDb);
      if (Math.abs(rlB - rlA) > 0.25) return rlB - rlA;
      return (a._orderRank || 0) - (b._orderRank || 0);
    }
    const rlA = Math.min(40, a.metrics.rlDb);
    const rlB = Math.min(40, b.metrics.rlDb);
    if (Math.abs(rlB - rlA) > 0.25) return rlB - rlA;
    if (Math.abs(a.metrics.maxQ - b.metrics.maxQ) > 0.05) return a.metrics.maxQ - b.metrics.maxQ;
    if (a.comps.length !== b.comps.length) return a.comps.length - b.comps.length;
    return (a._orderRank || 0) - (b._orderRank || 0);
  });
}

function genCleanSolution(sol) {
  const { _baseViolations, _topo, _orderRank, _filterN, _fResp, _rippleDb, _passRl, _bandMetrics, _portMeta, ...pub } = sol;
  if (_portMeta) pub.portMeta = _portMeta;
  return pub;
}

export function synthesizeCircuits(rawCfg) {
  const cfg = genNormalizeCfg(rawCfg);

  if (cfg.category === 'tune') {
    const labComps = (rawCfg && Array.isArray(rawCfg.labComps)) ? rawCfg.labComps : [];
    const labPorts = (rawCfg && rawCfg.labPorts) ? rawCfg.labPorts : { ZS: cfg.ZS, ZL: cfg.ZL, Z0: cfg.Z0 };
    return synthesizeTunedLabCircuit(labComps, labPorts, cfg);
  }

  const Z0 = Math.max(0.1, Number(cfg.Z0) || 50);
  const f0Val = Number(cfg.f0Val) > 0 ? Number(cfg.f0Val) : 1.0;
  const f0Unit = Number(cfg.f0Unit) > 0 ? Number(cfg.f0Unit) : 1e9;
  const f0Hz = f0Val * f0Unit;
  const w0 = 2 * Math.PI * f0Hz;
  const ZS = { re: Number(cfg.ZS.re) || 0, im: Number(cfg.ZS.im) || 0 };
  let ZL = { re: Number(cfg.ZL.re) || 0, im: Number(cfg.ZL.im) || 0 };

  let solutions = [];
  let warning = null;

  if (cfg.category === 'filter') {
    const res = genSynthesizeFilters(cfg);
    solutions = res.solutions;
    warning = res.warning;
  } else if (cfg.category === 'matchfilter') {
    const res = genSynthesizeMatchFilter(cfg);
    solutions = res.solutions;
    warning = res.warning;
  } else if (cfg.category === 'block') {
    if (cfg.blockType === 'splitter') {
      const res = genSynthesizeSplitter(cfg, f0Hz, Z0);
      solutions = res.solutions;
      warning = res.warning;
    } else if (cfg.blockType === 'bias') {
      const res = genSynthesizeBias(cfg, f0Hz, w0, Z0);
      solutions = res.solutions;
      warning = res.warning;
    } else if (cfg.blockType === 'phase') {
      const res = genSynthesizePhaseShifter(cfg, f0Hz, w0, Z0);
      solutions = res.solutions;
      warning = res.warning;
    } else {
      if (ZS.re <= 1e-6 || ZL.re <= 1e-6) {
        return {
          solutions: [],
          warning: 'Attenuators require positive real port resistances (R_S > 0, R_L > 0).'
        };
      }
      const res = genSynthesizeAtten(cfg, f0Hz, Z0);
      solutions = res.solutions;
      warning = res.warning;
    }
  } else {
    // Category: 'match' (Fixed Z or Direct .s1p/.sNp Target; Single f0, Broadband, or Multiband)
    let portMeta = null;
    if (cfg.matchLoadMode === 'snp') {
      const lts = cfg.matchLoadTS;
      if (!lts || !lts.tsData || !Array.isArray(lts.tsData.data) || !lts.tsData.data.length) {
        return {
          solutions: [],
          warning: 'Load a Touchstone (.s1p / .sNp) file or click Sample .s1p to synthesize a match.'
        };
      }
      portMeta = {
        sourceMode: 'fixed',
        sourceS1P: null,
        loadMode: 's1p',
        loadS1P: { fileName: lts.fileName || 'Target.s1p', tsData: lts.tsData }
      };
      const pt0 = interpTS(lts.tsData, f0Hz);
      if (pt0 && pt0.s11) {
        ZL = gToZ(pt0.s11, lts.tsData.rRef || Z0);
      }
    }

    if (ZS.re <= 1e-6) {
      return {
        solutions: [],
        warning: 'Source real resistance (R_S) must be > 0 Ω for impedance matching.'
      };
    }

    if (cfg.matchScope === 'broadband' || cfg.matchScope === 'multiband') {
      if (!portMeta && ZL.re <= 1e-6) {
        return {
          solutions: [],
          warning: 'Load real resistance (R_L) must be > 0 Ω for impedance matching.'
        };
      }
      solutions = genSynthesizeBandMatch(cfg, Z0, ZS, portMeta);
    } else {
      if (ZL.re <= 1e-6) {
        return {
          solutions: [],
          warning: portMeta
            ? 'Target port has non-positive real resistance (R_L ≤ 0 Ω, active reflection |Γ| ≥ 1) at f_0 — cannot passive-match at this frequency.'
            : 'Source and Load real resistances (R_S, R_L) must be > 0 Ω for impedance matching.'
        };
      }
      const effCfg = portMeta ? { ...cfg, ZL, _portMeta: portMeta } : cfg;
      const fam = effCfg.matchFamily || 'any';
      const allowAny = fam === 'any' || fam === 'all';
      const uiMode = effCfg.uiMode;
      if (allowAny || fam === 'L') solutions.push(...genSynthesizeL(effCfg, f0Hz, w0, Z0, ZS, ZL));
      if (allowAny || fam === 'Pi') solutions.push(...genSynthesizePi(effCfg, f0Hz, w0, Z0, ZS, ZL));
      if (allowAny || fam === 'T') solutions.push(...genSynthesizeT(effCfg, f0Hz, w0, Z0, ZS, ZL));
      if (fam === 'L2' || (allowAny && uiMode === 'advanced')) {
        solutions.push(...genSynthesizeL2(effCfg, f0Hz, w0, Z0, ZS, ZL));
      }
      if (fam === 'qwave' || (allowAny && uiMode === 'advanced')) {
        solutions.push(...genSynthesizeQWave(effCfg, f0Hz, w0, Z0, ZS, ZL));
      }
      if (fam === 'stub' || (allowAny && uiMode === 'advanced')) {
        solutions.push(...genSynthesizeStub(effCfg, f0Hz, Z0, ZS, ZL));
      }
      if (portMeta && portMeta.loadS1P && portMeta.loadS1P.tsData) {
        const tsSpan = Math.max(f0Hz * 0.2, (portMeta.loadS1P.tsData.fMax - portMeta.loadS1P.tsData.fMin) || f0Hz * 0.4);
        const bwInfo = genFormatBw(Math.min(f0Hz * 1.9, tsSpan));
        solutions.forEach(s => { s.bwVal = bwInfo.bwVal; s.bwUnit = bwInfo.bwUnit; });
      }
    }

    // Deduplicate identical topologies + element values
    const seen = new Set();
    solutions = solutions.filter(s => {
      const fp = `${s.family}::${genCompsFingerprint(s.comps)}`;
      if (seen.has(fp)) return false;
      seen.add(fp);
      return true;
    });
  }

  genSortSolutions(solutions, cfg.category, cfg);
  const cleaned = solutions.map(genCleanSolution);
  if (cleaned.length > 0 && cleaned.every(s => !s.feasible) && !warning) {
    warning = 'No candidate meets all active design constraints; showing closest topologies with violation details.';
  }
  return { solutions: cleaned, warning };
}
