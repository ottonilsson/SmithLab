// =========================================================================
// RECTANGULAR PLOT RENDERER (ZOOM/PAN, SUBSET BANDS, MARKERS, GROUP DELAY)
// =========================================================================
import { C, gToZ, calcRefl, computeNet, calcPortS2P, calcActiveStability, buildPlotFreqGrid, isOnePortNetwork, fmtFreq, fmtFreqSpan, fmtSignedFreq, fmtSignedNum, chooseAxisFreqUnit, hasActiveTolerances, evalToleranceSweep } from './rf-math.js';
import { interpTS } from './touchstone.js';
import { state, rectView, getComps, getSlotComps, getSpan, getTargetRho, getCircuitMeta } from './state.js';

function rcInterpY(arr, k, targetF, yMapper) {
  if (!arr || !arr.length) return null;
  if (targetF <= arr[0].f) {
    const y = yMapper(arr[0][k]);
    return Number.isFinite(y) ? y : null;
  }
  const last = arr[arr.length - 1];
  if (targetF >= last.f) {
    const y = yMapper(last[k]);
    return Number.isFinite(y) ? y : null;
  }
  for (let i = 0; i < arr.length - 1; i++) {
    const f0 = arr[i].f;
    const f1 = arr[i + 1].f;
    if (f0 <= targetF && targetF <= f1) {
      const y0 = yMapper(arr[i][k]);
      const y1 = yMapper(arr[i + 1][k]);
      if (targetF === f0 && Number.isFinite(y0)) return y0;
      if (targetF === f1 && Number.isFinite(y1)) return y1;
      if (!Number.isFinite(y0) || !Number.isFinite(y1)) return null;
      const df = f1 - f0;
      const t = df > 1e-12 ? (targetF - f0) / df : 0;
      return y0 + (y1 - y0) * t;
    }
  }
  return null;
}

function rcEvalSamplePt(comps, stObj, f) {
  const pS = calcPortS2P(comps, stObj, f, interpTS);
  const Zin = pS.Zin || gToZ(computeNet(comps, stObj, f, 1, interpTS).gammaIn, stObj.Z0);
  const rf = pS.s11;
  const m = C.abs(rf);
  const m22 = C.abs(pS.s22);
  const s21Mag = C.abs(pS.s21);
  const s12Mag = C.abs(pS.s12);
  const phiS21Rad = s21Mag > 1e-11 ? C.arg(pS.s21) : 0;
  const phiS11Rad = C.arg(rf);
  const stab = pS.isOnePort ? null : calcActiveStability(pS);
  const kFactor = stab && Number.isFinite(stab.K) ? Math.max(-5, Math.min(20, stab.K)) : null;
  const muFactor = stab && Number.isFinite(stab.mu) ? Math.max(-2, Math.min(20, stab.mu)) : null;
  const gMaxDb = stab && Number.isFinite(stab.gMaxDb) ? Math.max(-80, Math.min(80, stab.gMaxDb)) : null;
  return {
    f,
    s11db: m < 1e-9 ? -180 : 20 * Math.log10(m),
    s22db: m22 < 1e-9 ? -180 : 20 * Math.log10(m22),
    rl: m < 1e-9 ? 180 : -20 * Math.log10(m),
    s22: m22 < 1e-9 ? 180 : -20 * Math.log10(m22),
    vswr: m > 1.0001 ? NaN : (m >= 0.999 ? 999 : (1 + m) / (1 - m)),
    s21: s21Mag < 1e-9 ? -180 : 20 * Math.log10(s21Mag),
    s12db: s12Mag < 1e-9 ? -180 : 20 * Math.log10(s12Mag),
    kFactor,
    muFactor,
    gMaxDb,
    gMaxKind: stab ? stab.gMaxKind : null,
    R: Zin.re,
    X: Zin.im,
    phase: (phiS21Rad * 180) / Math.PI,
    s11phase: (phiS11Rad * 180) / Math.PI,
    phiS21Rad,
    s21Mag,
    tauG: 0
  };
}

export function computeRectAutoMetrics(pts, metric, targetRlDb = 10) {
  if (!Array.isArray(pts) || pts.length < 3) return [];
  const fPref = state.freqUnitPref || 'auto';
  const crossFreq = (p0, p1, v0, v1, level) => {
    const dv = v1 - v0;
    const t = Math.abs(dv) > 1e-12 ? Math.max(0, Math.min(1, (level - v0) / dv)) : 0.5;
    return p0.f + t * (p1.f - p0.f);
  };
  const lines = [];

  if (metric === 's21') {
    let maxV = -Infinity, maxI = 0, minV = Infinity, minI = 0;
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i].s21;
      if (!Number.isFinite(v)) continue;
      if (v > maxV) { maxV = v; maxI = i; }
      if (v < minV) { minV = v; minI = i; }
    }
    const edgeL = pts[0].s21;
    const edgeR = pts[pts.length - 1].s21;
    if (maxV - minV < 3.0) {
      lines.push(`Pass: ${maxV.toFixed(2).replace('-', '−')} dB (flat)`);
      return lines;
    }
    const isNotch = minI > 0 && minI < pts.length - 1 && (edgeL - minV) >= 6 && (edgeR - minV) >= 6;
    const isBP = maxI > 0 && maxI < pts.length - 1 && (maxV - edgeL) >= 3 && (maxV - edgeR) >= 3;
    if (isNotch && !isBP) {
      const refLvl = Math.min(edgeL, edgeR) - 3.01;
      let fL = null, fR = null;
      for (let i = minI; i > 0; i--) {
        if (pts[i].s21 <= refLvl && pts[i - 1].s21 >= refLvl) { fL = crossFreq(pts[i - 1], pts[i], pts[i - 1].s21, pts[i].s21, refLvl); break; }
      }
      for (let i = minI; i < pts.length - 1; i++) {
        if (pts[i].s21 <= refLvl && pts[i + 1].s21 >= refLvl) { fR = crossFreq(pts[i], pts[i + 1], pts[i].s21, pts[i + 1].s21, refLvl); break; }
      }
      lines.push(`Notch: ${minV.toFixed(1).replace('-', '−')} dB @ ${fmtFreq(pts[minI].f, fPref)}`);
      if (fL !== null && fR !== null && fR > fL) {
        lines.push(`Notch BW₃dB: ${fmtFreq(fR - fL, fPref)}`);
      }
      return lines;
    }
    if (isBP) {
      const lvl = maxV - 3.01;
      let fL = null, fR = null;
      for (let i = maxI; i > 0; i--) {
        if (pts[i].s21 >= lvl && pts[i - 1].s21 <= lvl) { fL = crossFreq(pts[i - 1], pts[i], pts[i - 1].s21, pts[i].s21, lvl); break; }
      }
      for (let i = maxI; i < pts.length - 1; i++) {
        if (pts[i].s21 >= lvl && pts[i + 1].s21 <= lvl) { fR = crossFreq(pts[i], pts[i + 1], pts[i].s21, pts[i + 1].s21, lvl); break; }
      }
      lines.push(`Peak: ${maxV.toFixed(2).replace('-', '−')} dB @ ${fmtFreq(pts[maxI].f, fPref)}`);
      if (fL !== null && fR !== null && fR > fL) {
        const bw = fR - fL;
        const fc = Math.sqrt(fL * fR);
        lines.push(`BW₃dB: ${fmtFreq(bw, fPref)} (Q ≈ ${(fc / bw).toFixed(1)})`);
      }
      return lines;
    }
    // Low-pass or High-pass −3 dB cutoff
    const lvl = maxV - 3.01;
    let fc = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i].s21, b = pts[i + 1].s21;
      if ((a >= lvl && b <= lvl) || (a <= lvl && b >= lvl)) {
        fc = crossFreq(pts[i], pts[i + 1], a, b, lvl);
        break;
      }
    }
    lines.push(`Pass: ${maxV.toFixed(2).replace('-', '−')} dB`);
    if (fc !== null) {
      const kind = edgeL >= edgeR ? 'LP' : 'HP';
      lines.push(`${kind} Cutoff (−3 dB): ${fmtFreq(fc, fPref)}`);
    }
    return lines;
  }

  if (metric === 's12db') {
    let maxV = -Infinity, maxI = 0;
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i].s12db;
      if (Number.isFinite(v) && v > maxV) { maxV = v; maxI = i; }
    }
    if (Number.isFinite(maxV)) {
      lines.push(`Peak |S₁₂|: ${maxV <= -179.5 ? '−∞' : maxV.toFixed(1).replace('-', '−')} dB @ ${fmtFreq(pts[maxI].f, fPref)}`);
    }
    return lines;
  }

  if (metric === 'gain') {
    let maxS21 = -Infinity, maxI = 0, maxG = -Infinity, maxGI = 0;
    for (let i = 0; i < pts.length; i++) {
      if (Number.isFinite(pts[i].s21) && pts[i].s21 > maxS21) { maxS21 = pts[i].s21; maxI = i; }
      if (Number.isFinite(pts[i].gMaxDb) && pts[i].gMaxDb > maxG) { maxG = pts[i].gMaxDb; maxGI = i; }
    }
    if (Number.isFinite(maxS21)) {
      lines.push(`Peak |S₂₁|: ${maxS21 >= 0 ? '+' : ''}${maxS21.toFixed(1).replace('-', '−')} dB @ ${fmtFreq(pts[maxI].f, fPref)}`);
    }
    if (Number.isFinite(maxG)) {
      const lbl = pts[maxGI].gMaxKind || 'Gmax';
      lines.push(`Peak ${lbl}: ${maxG >= 0 ? '+' : ''}${maxG.toFixed(1).replace('-', '−')} dB`);
    }
    return lines;
  }

  if (metric === 'stability') {
    let minK = Infinity, minKI = 0, minMu = Infinity, minMuI = 0;
    for (let i = 0; i < pts.length; i++) {
      if (Number.isFinite(pts[i].kFactor) && pts[i].kFactor < minK) { minK = pts[i].kFactor; minKI = i; }
      if (Number.isFinite(pts[i].muFactor) && pts[i].muFactor < minMu) { minMu = pts[i].muFactor; minMuI = i; }
    }
    if (Number.isFinite(minK) || Number.isFinite(minMu)) {
      const kStr = Number.isFinite(minK) ? `Min K: ${minK.toFixed(2).replace('-', '−')}` : '';
      const muStr = Number.isFinite(minMu) ? `Min μ: ${minMu.toFixed(2).replace('-', '−')}` : '';
      lines.push([kStr, muStr].filter(Boolean).join(' · '));
      const unstable = (Number.isFinite(minMu) && minMu < 1) || (Number.isFinite(minK) && minK < 1);
      const worstF = Number.isFinite(minMu) ? pts[minMuI].f : pts[minKI].f;
      lines.push(unstable ? `Cond. Unstable @ ${fmtFreq(worstF, fPref)}` : 'Uncond. Stable (sweep)');
    }
    return lines;
  }

  if (metric === 'rl' || metric === 's11db' || metric === 'vswr' || metric === 's22' || metric === 's22db') {
    const isRl = metric === 'rl' || metric === 's22';
    const isDb = metric === 's11db' || metric === 's22db';
    const rlOf = (p) => isRl ? p[metric] : (isDb ? -p[metric] : (!Number.isFinite(p.vswr) ? NaN : (p.vswr > 1.0001 ? -20 * Math.log10((p.vswr - 1) / (p.vswr + 1)) : 120)));
    let bestRl = -Infinity, bestI = 0;
    for (let i = 0; i < pts.length; i++) {
      const rv = rlOf(pts[i]);
      if (Number.isFinite(rv) && rv > bestRl) { bestRl = rv; bestI = i; }
    }
    if (!Number.isFinite(bestRl)) {
      lines.push('Best RL: —');
      return lines;
    }
    const thr = Math.max(3, Math.min(40, Number(targetRlDb) || 10));
    const bestValStr = bestRl >= 60 ? '>60 dB' : `${bestRl.toFixed(1)} dB`;
    lines.push(`Best RL: ${bestValStr} @ ${fmtFreq(pts[bestI].f, fPref)}`);
    if (bestRl >= thr) {
      let fL = pts[0].f, fR = pts[pts.length - 1].f;
      let clipL = true, clipR = true;
      for (let i = bestI; i > 0; i--) {
        const a = rlOf(pts[i - 1]), b = rlOf(pts[i]);
        if (b >= thr && a < thr) { fL = crossFreq(pts[i - 1], pts[i], a, b, thr); clipL = false; break; }
      }
      for (let i = bestI; i < pts.length - 1; i++) {
        const a = rlOf(pts[i]), b = rlOf(pts[i + 1]);
        if (a >= thr && b < thr) { fR = crossFreq(pts[i], pts[i + 1], a, b, thr); clipR = false; break; }
      }
      const bw = Math.max(0, fR - fL);
      const frac = pts[bestI].f > 0 ? (bw / pts[bestI].f) * 100 : 0;
      const prefix = (clipL || clipR) ? '≥' : '';
      lines.push(`BW (RL ≥ ${thr.toFixed(0)} dB): ${prefix}${fmtFreq(bw, fPref)} (${frac.toFixed(1)}%)`);
    }
    return lines;
  }

  return lines;
}

function fmtDelay(sec) {
  const abs = Math.abs(sec);
  const sign = sec < -1e-18 ? '−' : '';
  if (abs >= 1) return `${sign}${abs.toFixed(2)}\u00A0s`;
  if (abs >= 1e-3) return `${sign}${(abs * 1e3).toFixed(2)}\u00A0ms`;
  if (abs >= 1e-6) return `${sign}${(abs * 1e6).toFixed(2)}\u00A0µs`;
  if (abs >= 1e-9) return `${sign}${(abs * 1e9).toFixed(2)}\u00A0ns`;
  if (abs >= 1e-12) return `${sign}${(abs * 1e12).toFixed(1)}\u00A0ps`;
  return `${sign}${(abs * 1e15).toFixed(1)}\u00A0fs`;
}

export function clampRectViewPan(vObj = rectView) {
  const zx = Math.max(1, Math.min(20, Number(vObj.zoomX ?? vObj.zoom) || 1));
  const zy = Math.max(1, Math.min(20, Number(vObj.zoomY ?? vObj.zoom) || 1));
  vObj.zoomX = zx;
  vObj.zoomY = zy;
  vObj.zoom = Math.max(zx, zy);
  const maxPanX = zx <= 1 ? 0 : Math.max(0, 0.5 - 0.5 / zx);
  const maxPanY = zy <= 1 ? 0 : Math.max(0, 0.5 - 0.5 / zy);
  vObj.panX = Math.max(-maxPanX, Math.min(maxPanX, Number(vObj.panX) || 0));
  vObj.panY = Math.max(-maxPanY, Math.min(maxPanY, Number(vObj.panY) || 0));
}

export function clampRectPan() {
  clampRectViewPan(rectView);
}

function niceTicks(yMin, yMax, targetCount) {
  const span = Math.max(1e-9, yMax - yMin);
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let nice = 1;
  if (norm <= 1.2) nice = 1;
  else if (norm <= 2.2) nice = 2;
  else if (norm <= 3.5) nice = 2.5;
  else if (norm <= 7) nice = 5;
  else nice = 10;
  const step = nice * mag;
  const start = Math.ceil(yMin / step - 1e-9) * step;
  const ticks = [];
  for (let v = start; v <= yMax + step * 1e-6; v += step) {
    ticks.push(Math.abs(v) < 1e-9 ? 0 : Math.round(v * 1e6) / 1e6);
  }
  return { ticks, step };
}

function fmtTick(v, step) {
  let s;
  if (step >= 1) s = String(Math.round(v));
  else if (step >= 0.1) s = v.toFixed(1);
  else s = v.toFixed(2);
  return s === '-0' || s === '-0.0' || s === '-0.00' ? s.slice(1) : s.replace('-', '−');
}

export function renderRectTo(canvas, ctx, hoverX = null, hoverEl = null, customDims = null, useZoom = true, theme = 'dark', slotOpts = null) {
  const isSoftLight = theme === 'soft-light';
  const isLight = theme === 'light' || isSoftLight;
  const metric = (slotOpts && slotOpts.rectMetric) || state.rectMetric;
  const vObj = (slotOpts && slotOpts.viewObj) || rectView;
  const slotComps = slotOpts
    ? getSlotComps(slotOpts)
    : getSlotComps({ source: 'active' });
  const overlays = Array.isArray(slotComps.overlays) ? slotComps.overlays : [];

  const pal = isLight
    ? {
        bg: isSoftLight ? '#b7b9bd' : '#ffffff',
        grid: isSoftLight ? '#94979c' : '#e2e8f0',
        minorGrid: isSoftLight ? 'rgba(142,145,150,0.58)' : 'rgba(226,232,240,0.58)',
        frame: isSoftLight ? '#5f6369' : '#94a3b8',
        tickLbl: isSoftLight ? '#1c1f24' : '#475569',
        f0Line: 'rgba(37,99,235,0.45)',
        f0Lbl: '#2563eb',
        targetLine: 'rgba(13,148,136,0.85)',
        dimCurve: 'rgba(100,116,139,0.38)',
        rl: '#2563eb',
        rlB: 'rgba(37,99,235,0.42)',
        s22: '#0284c7',
        s22B: 'rgba(2,132,199,0.42)',
        vswr: '#d97706',
        vswrB: 'rgba(217,119,6,0.42)',
        s21: '#0d9488',
        s21B: 'rgba(13,148,136,0.42)',
        s12: '#9333ea',
        s12B: 'rgba(147,51,234,0.42)',
        gMax: '#d97706',
        stabK: '#2563eb',
        stabMu: '#0d9488',
        stabWarn: 'rgba(220,38,38,0.10)',
        stabLine: 'rgba(220,38,38,0.72)',
        zinR: '#2563eb',
        zinRB: 'rgba(37,99,235,0.4)',
        zinX: '#d97706',
        zinXB: 'rgba(217,119,6,0.4)',
        phase: '#7c3aed',
        phaseB: 'rgba(124,58,237,0.4)',
        tau: '#0d9488',
        tauB: 'rgba(13,148,136,0.4)',
        mkLine: 'rgba(180,83,9,0.48)',
        mkFill: '#d97706',
        mkStroke: isSoftLight ? '#c5c7cb' : '#ffffff',
        mkLbl: '#b45309',
        legendBg: isSoftLight ? 'rgba(202,204,208,0.94)' : 'rgba(255,255,255,0.92)',
        legendBorder: isSoftLight ? '#84888e' : '#cbd5e1',
        legendTxt: isSoftLight ? '#141618' : '#0f172a',
        hoverLine: 'rgba(15,23,42,0.4)'
      }
    : {
        bg: '#2b313b',
        grid: '#3c4552',
        minorGrid: 'rgba(60,69,82,0.46)',
        frame: '#566273',
        tickLbl: '#a5b1c2',
        f0Line: 'rgba(111,168,232,0.50)',
        f0Lbl: '#6fa8e8',
        targetLine: 'rgba(79, 196, 173, 0.84)',
        dimCurve: 'rgba(165, 177, 194, 0.36)',
        rl: '#6fa8e8',
        rlB: 'rgba(111,168,232,0.52)',
        s22: '#58b8e0',
        s22B: 'rgba(88,184,224,0.52)',
        vswr: '#e5b55a',
        vswrB: 'rgba(229,181,90,0.52)',
        s21: '#4fc4ad',
        s21B: 'rgba(79,196,173,0.52)',
        s12: '#c084fc',
        s12B: 'rgba(192,132,252,0.50)',
        gMax: '#e5b55a',
        stabK: '#6fa8e8',
        stabMu: '#4fc4ad',
        stabWarn: 'rgba(224,108,108,0.13)',
        stabLine: 'rgba(224,108,108,0.78)',
        zinR: '#6fa8e8',
        zinRB: 'rgba(111,168,232,0.45)',
        zinX: '#e5b55a',
        zinXB: 'rgba(229,181,90,0.45)',
        phase: '#bc96ea',
        phaseB: 'rgba(188,150,234,0.45)',
        tau: '#4fc4ad',
        tauB: 'rgba(79,196,173,0.44)',
        mkLine: 'rgba(232, 168, 72, 0.52)',
        mkFill: '#e8a848',
        mkStroke: '#252b34',
        mkLbl: '#e8a848',
        legendBg: 'rgba(30,36,44,0.92)',
        legendBorder: '#4f5b6b',
        legendTxt: '#edf1f7',
        hoverLine: 'rgba(237,241,247,0.48)'
      };

  let W, H;
  if (customDims) {
    W = customDims.w;
    H = customDims.h;
  } else {
    const r = canvas.getBoundingClientRect();
    if (r.width < 30 || r.height < 30) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = r.width;
    H = r.height;
  }

  // Always paint solid background so Copy/Save image in normal mode never gets white background
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);

  const isPhase = metric === 'phase';
  const isEmptyInspect = state.activeWorkspace === 'inspect' && !slotComps.primary.length && !overlays.length;

  const { fS: baseFS, f0, fE: baseFE } = getSpan();
  const baseSpan = Math.max(1e-3, baseFE - baseFS);
  const zX = useZoom ? Math.max(1, vObj.zoomX ?? vObj.zoom ?? 1) : 1;
  const zY = useZoom ? Math.max(1, vObj.zoomY ?? vObj.zoom ?? 1) : 1;
  const pX = useZoom ? vObj.panX : 0;
  const pY = useZoom ? vObj.panY : 0;

  const visSpan = baseSpan / zX;
  const midF = (baseFS + baseFE) / 2 + pX * baseSpan;
  const fS = Math.max(1e-3, midF - visSpan / 2);
  const fE = Math.max(fS + 1e-3, midF + visSpan / 2);

  const N = Math.max(11, Math.min(10001, state.sweepPts || 81));

  const sample = (comps, stObj = state) => {
    const freqs = buildPlotFreqGrid(comps, stObj, fS, fE, N);
    const out = [];
    for (let i = 0; i < freqs.length; i++) {
      out.push(rcEvalSamplePt(comps, stObj, freqs[i]));
    }

    // Standard RF transmission group delay: τ_g(f) = - (1 / 2π) * d(∠S21)/df using local frequency steps
    if (out.length >= 2) {
      const unwrap = [out[0].phiS21Rad];
      for (let i = 1; i < out.length; i++) {
        let dPhi = out[i].phiS21Rad - out[i - 1].phiS21Rad;
        while (dPhi > Math.PI) dPhi -= 2 * Math.PI;
        while (dPhi < -Math.PI) dPhi += 2 * Math.PI;
        unwrap.push(unwrap[i - 1] + dPhi);
      }
      const twoPi = 2 * Math.PI;
      for (let i = 0; i < out.length; i++) {
        if (out[i].s21Mag <= 1e-11) {
          out[i].tauG = 0;
          continue;
        }
        let slope;
        if (i === 0) slope = (unwrap[1] - unwrap[0]) / Math.max(1e-6, out[1].f - out[0].f);
        else if (i === out.length - 1) slope = (unwrap[i] - unwrap[i - 1]) / Math.max(1e-6, out[i].f - out[i - 1].f);
        else slope = (unwrap[i + 1] - unwrap[i - 1]) / Math.max(1e-6, out[i + 1].f - out[i - 1].f);
        out[i].tauG = -slope / twoPi;
      }
    }
    return out;
  };

  const pState = slotComps.primaryState || state;
  const isOnePort = isOnePortNetwork(slotComps.primary) && !overlays.some(ov => !isOnePortNetwork(ov.comps));
  const hideOnePortMetric = isOnePort && (metric === 's22db' || metric === 's22' || metric === 's21' || metric === 's12db' || metric === 'gain' || metric === 'stability' || metric === 'phase');
  const pA = (isEmptyInspect || hideOnePortMetric) ? [] : sample(slotComps.primary, pState);
  const ovSamples = (isEmptyInspect || hideOnePortMetric) ? [] : overlays.map(ov => ({
    key: ov.key,
    color: (ov.meta && ov.meta.color) || pal.rlB,
    pts: sample(ov.comps, ov.portState || state)
  }));
  const showTol = !isEmptyInspect && !hideOnePortMetric && state.showTolerances !== false && !state._ignoreTolerances && hasActiveTolerances(slotComps.primary, pState);
  const tolSweep = showTol ? evalToleranceSweep(slotComps.primary, pState, fS, fE, Math.min(61, N), interpTS) : null;
  const tolPts = tolSweep ? tolSweep.flatMap(tb => [tb.min, tb.max]) : [];

  const isFine = state.gridDensity === 'fine';
  const targetTickCount = isFine ? 11 : 6;
  const snapRange = (lo, hi, minLo = null) => {
    const { step } = niceTicks(lo, hi, targetTickCount);
    let sLo = Math.floor(lo / step + 1e-9) * step;
    if (minLo !== null && sLo < minLo) sLo = minLo;
    let sHi = Math.ceil(hi / step - 1e-9) * step;
    if (sHi <= sLo + step * 0.5) sHi = sLo + step;
    const nt = niceTicks(sLo, sHi, targetTickCount);
    return { baseYMin: sLo, baseYMax: sHi, ticks: nt.ticks, step: nt.step };
  };

  let baseYMin = -30;
  let baseYMax = 0;
  let defaultTicks = isFine ? [-30, -25, -20, -15, -10, -5, 0] : [-30, -24, -18, -12, -6, 0];
  let defaultStep = isFine ? 5 : 6;

  const allPts = pA.concat(...ovSamples.map(o => o.pts), tolPts);
  const matchingRegionVals = (clampLo, clampHi) => {
    const regs = Array.isArray(state.targets && state.targets.regions)
      ? state.targets.regions.filter(r => r && r.enabled !== false && r.scope !== 'smith')
      : [];
    const out = [];
    for (const reg of regs) {
      let effVal = Number(reg.val);
      if (!Number.isFinite(effVal)) continue;
      let match = reg.metric === metric;
      if (!match && reg.metric === 's11db' && metric === 'rl') { match = true; effVal = -effVal; }
      else if (!match && reg.metric === 'rl' && metric === 's11db') { match = true; effVal = -effVal; }
      else if (!match && reg.metric === 's22db' && metric === 's22') { match = true; effVal = -effVal; }
      else if (!match && reg.metric === 's21' && metric === 'gain') { match = true; }
      if (!match) continue;
      out.push(Math.max(clampLo, Math.min(clampHi, effVal)));
    }
    return out;
  };
  const minMaxArr = (arr) => {
    let mn = arr[0];
    let mx = arr[0];
    for (let i = 1; i < arr.length; i++) {
      const v = arr[i];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    return { mn, mx };
  };

  if (metric === 's11db' || metric === 's22db') {
    const k = metric === 's22db' ? 's22db' : 's11db';
    const vals = [];
    for (const pt of allPts) {
      const v = pt[k];
      if (Number.isFinite(v) && v > -130) vals.push(Math.max(-80, Math.min(20, v)));
    }
    if (state.targets.matchEnabled) {
      const tVal = 20 * Math.log10(Math.max(1e-5, getTargetRho()));
      if (Number.isFinite(tVal)) vals.push(Math.max(-80, tVal));
    }
    vals.push(...matchingRegionVals(-80, 20));
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const pad = Math.max(2, (Math.max(0, maxV) - minV) * 0.12);
      const lo = Math.min(-10, minV - pad);
      const hi = maxV > 0.5 ? maxV + pad : 0;
      const r = snapRange(lo, hi);
      baseYMin = r.baseYMin;
      baseYMax = maxV > 0.5 ? r.baseYMax : Math.max(0, r.baseYMax);
      if (maxV <= 0.5 && baseYMax > 0) baseYMax = 0;
      defaultTicks = r.ticks.filter(t => t >= baseYMin - 1e-6 && t <= baseYMax + 1e-6);
      if (!defaultTicks.includes(0) && maxV <= 0.5) defaultTicks.push(0);
      defaultStep = r.step;
    }
  } else if (metric === 'rl' || metric === 's22') {
    baseYMin = 0;
    baseYMax = 30;
    defaultTicks = isFine ? [0, 5, 10, 15, 20, 25, 30] : [0, 6, 12, 18, 24, 30];
    defaultStep = isFine ? 5 : 6;
    const k = metric === 's22' ? 's22' : 'rl';
    const vals = [];
    for (const pt of allPts) {
      const v = pt[k];
      if (Number.isFinite(v) && v < 130) vals.push(Math.max(-20, Math.min(80, v)));
    }
    if (state.targets.matchEnabled) {
      const tVal = -20 * Math.log10(Math.max(1e-5, getTargetRho()));
      if (Number.isFinite(tVal)) vals.push(Math.min(80, tVal));
    }
    vals.push(...matchingRegionVals(-20, 80));
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const pad = Math.max(2, (maxV - Math.min(0, minV)) * 0.12);
      const lo = minV < -0.5 ? minV - pad : 0;
      const hi = Math.max(10, maxV + pad);
      const r = snapRange(lo, hi, minV < -0.5 ? null : 0);
      baseYMin = r.baseYMin;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    }
  } else if (metric === 'vswr') {
    const vals = [];
    for (const pt of allPts) {
      const v = pt.vswr;
      if (Number.isFinite(v) && v < 100) vals.push(Math.max(1, Math.min(20, v)));
    }
    if (state.targets.matchEnabled) {
      const rho = getTargetRho();
      const tVal = (1 + rho) / Math.max(1e-5, 1 - rho);
      if (Number.isFinite(tVal)) vals.push(Math.min(20, tVal));
    }
    vals.push(...matchingRegionVals(1, 20));
    if (vals.length) {
      const { mx: maxV } = minMaxArr(vals);
      const pad = Math.max(0.4, (maxV - 1) * 0.12);
      const hi = Math.max(2, maxV + pad);
      const r = snapRange(1, hi, 1);
      baseYMin = 1;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    } else {
      baseYMin = 1;
      baseYMax = 6;
      defaultTicks = isFine ? [1, 1.5, 2, 2.5, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6];
      defaultStep = isFine ? 0.5 : 1;
    }
  } else if (metric === 's21' || metric === 's12db') {
    const k = metric === 's12db' ? 's12db' : 's21';
    const vals = [];
    for (const pt of allPts) {
      const v = pt[k];
      if (Number.isFinite(v) && v > -150) vals.push(Math.max(-130, Math.min(60, v)));
    }
    vals.push(...matchingRegionVals(-100, 40));
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const pad = Math.max(2, (maxV - minV) * 0.12);
      const lo = Math.min(-5, minV - pad);
      const hi = maxV > 0.5 ? maxV + pad : Math.max(0, maxV + pad * 0.4);
      const r = snapRange(lo, hi);
      baseYMin = r.baseYMin;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    } else {
      baseYMin = metric === 's12db' ? -50 : -30;
      baseYMax = 0;
      defaultTicks = isFine ? [-30, -25, -20, -15, -10, -5, 0] : [-30, -20, -10, 0];
      defaultStep = isFine ? 5 : 10;
    }
  } else if (metric === 'gain') {
    const vals = [];
    for (const pt of allPts) {
      if (Number.isFinite(pt.s21) && pt.s21 > -150) vals.push(Math.max(-60, Math.min(60, pt.s21)));
      if (Number.isFinite(pt.gMaxDb) && pt.gMaxDb > -150) vals.push(Math.max(-60, Math.min(60, pt.gMaxDb)));
    }
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const pad = Math.max(2, (maxV - minV) * 0.14);
      const r = snapRange(Math.min(0, minV - pad), Math.max(5, maxV + pad));
      baseYMin = r.baseYMin;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    } else {
      baseYMin = -10;
      baseYMax = 30;
      defaultTicks = isFine ? [-10, -5, 0, 5, 10, 15, 20, 25, 30] : [-10, 0, 10, 20, 30];
      defaultStep = isFine ? 5 : 10;
    }
  } else if (metric === 'stability') {
    const vals = [];
    for (const pt of allPts) {
      if (Number.isFinite(pt.kFactor)) vals.push(Math.max(-2, Math.min(10, pt.kFactor)));
      if (Number.isFinite(pt.muFactor)) vals.push(Math.max(-2, Math.min(10, pt.muFactor)));
    }
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const pad = Math.max(0.25, (maxV - minV) * 0.12);
      const lo = Math.min(0, minV - pad);
      const hi = Math.max(2, Math.min(12, maxV + pad));
      const r = snapRange(lo, hi);
      baseYMin = r.baseYMin;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    } else {
      baseYMin = 0;
      baseYMax = 4;
      defaultTicks = isFine ? [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4] : [0, 1, 2, 3, 4];
      defaultStep = isFine ? 0.5 : 1;
    }
  } else if (metric === 'zin') {
    const vals = [];
    for (const pt of allPts) {
      if (Number.isFinite(pt.R)) vals.push(Math.max(-5000, Math.min(5000, pt.R)));
      if (Number.isFinite(pt.X)) vals.push(Math.max(-5000, Math.min(5000, pt.X)));
    }
    if (vals.length) {
      const { mn: minV, mx: maxV } = minMaxArr(vals);
      const span = Math.max(20, maxV - minV);
      const pad = span * 0.12;
      const r = snapRange(minV - pad, maxV + pad);
      baseYMin = r.baseYMin;
      baseYMax = r.baseYMax;
      defaultTicks = r.ticks;
      defaultStep = r.step;
    } else {
      baseYMin = -150;
      baseYMax = 150;
      defaultTicks = isFine ? [-150, -100, -50, 0, 50, 100, 150] : [-150, -75, 0, 75, 150];
      defaultStep = 50;
    }
  } else if (isPhase || metric === 's11phase') {
    baseYMin = -180;
    baseYMax = 180;
    defaultTicks = isFine ? [-180, -135, -90, -45, 0, 45, 90, 135, 180] : [-180, -90, 0, 90, 180];
    defaultStep = isFine ? 45 : 90;
  }

  const baseYSpan = baseYMax - baseYMin;
  const visYSpan = baseYSpan / zY;
  const midY = (baseYMin + baseYMax) / 2 + pY * baseYSpan;
  const yMin = midY - visYSpan / 2;
  const yMax = midY + visYSpan / 2;

  let ticks = defaultTicks;
  let tickStep = defaultStep;
  if (zY > 1.02) {
    const nt = niceTicks(yMin, yMax, isFine ? 9 : 4);
    ticks = nt.ticks;
    tickStep = nt.step;
  }

  // Tight dynamic left padding measured strictly from actual Y-axis tick labels
  ctx.font = '9.5px ui-monospace, monospace';
  let maxTickW = 14;
  for (const t of ticks) {
    if (t < yMin - 1e-6 || t > yMax + 1e-6) continue;
    maxTickW = Math.max(maxTickW, ctx.measureText(fmtTick(t, tickStep)).width);
  }
  const padL = Math.max(22, Math.min(44, Math.ceil(maxTickW) + 9));
  const padR = isPhase ? 42 : 10;
  const padT = 10;
  const padB = 20;
  const pw = Math.max(20, W - padL - padR);
  const ph = Math.max(20, H - padT - padB);
  if (canvas) canvas._lastPadL = padL;

  const toX = (f) => padL + ((f - fS) / Math.max(1e-3, fE - fS)) * pw;
  const toY = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * ph;

  // Vertical grid lines aligned to nice ISO frequency ticks (both Normal and Fine noticeably finer)
  const xUnit = chooseAxisFreqUnit(fS, fE, state.freqUnitPref);
  const fSDisp = fS / xUnit.div;
  const fEDisp = fE / xUnit.div;
  const targetXTicks = isFine
    ? (pw < 180 ? 7 : (pw < 320 ? 10 : 13))
    : (pw < 180 ? 4 : (pw < 320 ? 6 : 8));
  const xTickInfo = niceTicks(fSDisp, fEDisp, targetXTicks);
  const xTicks = xTickInfo.ticks.length >= 2
    ? xTickInfo.ticks
    : [fSDisp, (fSDisp + fEDisp) / 2, fEDisp];

  // Subtle minor half-step grid lines on both axes for crisp VNA reading precision
  ctx.strokeStyle = pal.minorGrid;
  ctx.lineWidth = 0.7;
  if (xTicks.length >= 2) {
    const xStep = xTicks[1] - xTicks[0];
    const startX = xTicks[0] - xStep * 0.5;
    for (let v = startX; v <= fEDisp + xStep * 0.01; v += xStep) {
      const mx = toX(v * xUnit.div);
      if (mx <= padL + 1 || mx >= W - padR - 1) continue;
      ctx.beginPath();
      ctx.moveTo(mx, padT);
      ctx.lineTo(mx, H - padB);
      ctx.stroke();
    }
  }
  if (ticks.length >= 2) {
    const yStepM = ticks[1] - ticks[0];
    const startY = ticks[0] - yStepM * 0.5;
    for (let v = startY; v <= yMax + yStepM * 0.01; v += yStepM) {
      const my = toY(v);
      if (my <= padT + 1 || my >= H - padB - 1) continue;
      ctx.beginPath();
      ctx.moveTo(padL, my);
      ctx.lineTo(W - padR, my);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (const tv of xTicks) {
    const x = toX(tv * xUnit.div);
    if (x < padL - 0.5 || x > W - padR + 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, H - padB);
    ctx.stroke();
  }

  // Horizontal grid lines
  ctx.font = '9.5px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const t of ticks) {
    const y = toY(t);
    if (y < padT - 1 || y > H - padB + 1) continue;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.fillStyle = pal.tickLbl;
    ctx.fillText(fmtTick(t, tickStep), padL - 4, y);
  }

  const activeBands = state.sweepEnabled
    ? (state.traceSubsets || []).filter(b => b.enabled !== false && b.fStopMHz > b.fStartMHz)
    : [];

  // Clip curves & overlays to the plot frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, pw, ph);
  ctx.clip();

  // Translucent shaded vertical regions for active highlighted bands
  for (const band of activeBands) {
    const x1 = toX(band.fStartMHz * 1e6);
    const x2 = toX(band.fStopMHz * 1e6);
    if (x2 >= padL && x1 <= W - padR) {
      ctx.save();
      ctx.fillStyle = band.color || '#3cd0b0';
      ctx.globalAlpha = isLight ? 0.12 : 0.08;
      ctx.fillRect(Math.max(padL, x1), padT, Math.min(W - padR, x2) - Math.max(padL, x1), ph);
      ctx.restore();
    }
  }

  // Active Match Target threshold line (|S11|, |S22|, RL, Out RL, or VSWR)
  if (state.targets.matchEnabled && (metric === 's11db' || metric === 's22db' || metric === 'rl' || metric === 's22' || metric === 'vswr')) {
    const rho = getTargetRho();
    const targetVal = (metric === 's11db' || metric === 's22db')
      ? 20 * Math.log10(Math.max(1e-5, rho))
      : (metric === 'rl' || metric === 's22')
        ? -20 * Math.log10(Math.max(1e-5, rho))
        : (1 + rho) / Math.max(1e-5, 1 - rho);
    if (targetVal >= yMin && targetVal <= yMax) {
      const ty = toY(targetVal);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, ty);
      ctx.lineTo(W - padR, ty);
      ctx.strokeStyle = pal.targetLine;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Shaded Target & Forbidden (Keep-out) Plot Regions
  const rectRegions = Array.isArray(state.targets && state.targets.regions)
    ? state.targets.regions.filter(r => r && r.enabled !== false && r.scope !== 'smith')
    : [];
  if (rectRegions.length) {
    for (const reg of rectRegions) {
      let effOp = reg.op === 'le' ? 'le' : 'ge';
      let effVal = Number(reg.val);
      if (!Number.isFinite(effVal)) continue;
      let match = reg.metric === metric;
      if (!match && reg.metric === 's11db' && metric === 'rl') { match = true; effVal = -effVal; effOp = effOp === 'ge' ? 'le' : 'ge'; }
      else if (!match && reg.metric === 'rl' && metric === 's11db') { match = true; effVal = -effVal; effOp = effOp === 'ge' ? 'le' : 'ge'; }
      else if (!match && reg.metric === 's22db' && metric === 's22') { match = true; effVal = -effVal; effOp = effOp === 'ge' ? 'le' : 'ge'; }
      else if (!match && reg.metric === 's21' && metric === 'gain') { match = true; }
      if (!match) continue;
      const rFS = Math.max(fS, (Number(reg.fStartMHz) || 0) * 1e6);
      const rFE = Math.min(fE, (Number(reg.fStopMHz) || 0) * 1e6);
      if (!(rFE > rFS)) continue;
      const x1 = Math.max(padL, toX(rFS));
      const x2 = Math.min(W - padR, toX(rFE));
      const rw = x2 - x1;
      if (rw < 1) continue;
      const yThr = toY(effVal);
      const yTop = effOp === 'ge' ? padT : Math.max(padT, Math.min(H - padB, yThr));
      const yBot = effOp === 'ge' ? Math.max(padT, Math.min(H - padB, yThr)) : (H - padB);
      const rh = yBot - yTop;
      if (rh < 1) continue;
      const isForb = reg.kind === 'forbidden';
      ctx.save();
      ctx.beginPath();
      ctx.rect(x1, yTop, rw, rh);
      ctx.clip();
      ctx.fillStyle = isForb
        ? (isLight ? 'rgba(185, 28, 28, 0.07)' : 'rgba(224, 108, 108, 0.08)')
        : (isLight ? 'rgba(13, 148, 136, 0.07)' : 'rgba(79, 196, 173, 0.08)');
      ctx.fillRect(x1, yTop, rw, rh);
      if (isForb) {
        ctx.strokeStyle = isLight ? 'rgba(185, 28, 28, 0.13)' : 'rgba(224, 108, 108, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let hx = x1 - rh; hx < x2 + rh; hx += 12) {
          ctx.moveTo(hx, yBot);
          ctx.lineTo(hx + rh, yTop);
        }
        ctx.stroke();
      }
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = isForb
        ? (isLight ? 'rgba(185, 28, 28, 0.65)' : 'rgba(224, 108, 108, 0.72)')
        : (isLight ? 'rgba(13, 148, 136, 0.65)' : 'rgba(79, 196, 173, 0.75)');
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x1, yTop, rw, rh);
      ctx.setLineDash([]);
      const lbl = reg.label || `${isForb ? 'Keep-out' : 'Target'} ${effOp === 'ge' ? '≥' : '≤'} ${Number(effVal.toFixed(1))}`;
      if (rw >= 46 && rh >= 16) {
        ctx.font = '600 9.5px -apple-system, sans-serif';
        ctx.fillStyle = isForb
          ? (isLight ? '#991b1b' : '#f29b9b')
          : (isLight ? '#0f766e' : '#7ae2ce');
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(lbl, x1 + 4, yTop + 3, rw - 8);
      }
      ctx.restore();
    }
  }

  // f0 center marker line
  const x0 = toX(f0);
  if (!isEmptyInspect && x0 >= padL && x0 <= W - padR) {
    ctx.beginPath();
    ctx.moveTo(x0, padT);
    ctx.lineTo(x0, H - padB);
    ctx.strokeStyle = pal.f0Line;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const plotCurve = (arr, k, col, dashed = false, yMapper = toY, allowHighlight = false, alpha = 1) => {
    if (!arr || !arr.length) return;
    const isPhaseKey = k === 'phase' || k === 's11phase';
    ctx.save();
    ctx.beginPath();
    let prevVal = null;
    let penDown = false;
    arr.forEach((p) => {
      const val = p[k];
      if (!Number.isFinite(val)) {
        penDown = false;
        prevVal = null;
        return;
      }
      const x = toX(p.f);
      const y = yMapper(val);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        penDown = false;
        prevVal = null;
        return;
      }
      const wrapped = isPhaseKey && prevVal !== null && Math.abs(val - prevVal) > 180;
      if (!penDown || wrapped) {
        ctx.moveTo(x, y);
        penDown = true;
      } else {
        ctx.lineTo(x, y);
      }
      prevVal = val;
    });
    const useDim = allowHighlight && activeBands.length > 0;
    ctx.strokeStyle = useDim ? pal.dimCurve : col;
    ctx.globalAlpha = dashed ? alpha : 1;
    ctx.lineWidth = dashed ? 1.55 : (useDim ? 1.5 : 2);
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.restore();

    if (useDim && arr.length >= 2) {
      const fMinArr = arr[0].f;
      const fMaxArr = arr[arr.length - 1].f;
      for (const band of activeBands) {
        const bStart = Math.max(fMinArr, band.fStartMHz * 1e6);
        const bStop = Math.min(fMaxArr, band.fStopMHz * 1e6);
        if (!(bStop > bStart)) continue;
        const yStart = isPhaseKey ? null : rcInterpY(arr, k, bStart, yMapper);
        const yStop = isPhaseKey ? null : rcInterpY(arr, k, bStop, yMapper);
        ctx.save();
        ctx.beginPath();
        let started = false;
        let prevBandVal = null;
        if (yStart !== null) {
          ctx.moveTo(toX(bStart), yStart);
          started = true;
        }
        for (const p of arr) {
          if (p.f > bStart && p.f < bStop) {
            const x = toX(p.f);
            const val = p[k];
            const y = Number.isFinite(val) ? yMapper(val) : NaN;
            if (Number.isFinite(x) && Number.isFinite(y)) {
              const wrapped = isPhaseKey && prevBandVal !== null && Math.abs(val - prevBandVal) > 180;
              if (!started || wrapped) { ctx.moveTo(x, y); started = true; }
              else ctx.lineTo(x, y);
              prevBandVal = val;
            } else {
              started = false;
              prevBandVal = null;
            }
          }
        }
        if (yStop !== null) {
          const xStop = toX(bStop);
          if (!started) ctx.moveTo(xStop, yStop);
          else ctx.lineTo(xStop, yStop);
        }
        ctx.strokeStyle = band.color || col;
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  const plotTolEnvelope = (tbArr, k, col, yMapper = toY, targetCfg = null) => {
    if (!tbArr || tbArr.length < 2) return;
    const pts = tbArr.filter(tb => Number.isFinite(tb.min[k]) && Number.isFinite(tb.max[k]));
    if (pts.length < 2) return;

    // 1. Translucent Min–Max Envelope Fill
    ctx.save();
    ctx.beginPath();
    pts.forEach((tb, i) => {
      const x = toX(tb.f);
      const y = yMapper(tb.max[k]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    for (let i = pts.length - 1; i >= 0; i--) {
      ctx.lineTo(toX(pts[i].f), yMapper(pts[i].min[k]));
    }
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.globalAlpha = isLight ? 0.22 : 0.17;
    ctx.fill();

    // 2. Dashed Envelope Outer Bounds
    ctx.globalAlpha = isLight ? 0.55 : 0.48;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    pts.forEach((tb, i) => {
      const x = toX(tb.f), y = yMapper(tb.max[k]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.beginPath();
    pts.forEach((tb, i) => {
      const x = toX(tb.f), y = yMapper(tb.min[k]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 3. Red Target-Violation Region Inside Envelope (intersected linearly against threshold)
    if (!targetCfg || !Number.isFinite(targetCfg.val)) return;
    const tv = targetCfg.val;
    const isAbove = targetCfg.badDir === 'above';
    const inScope = (fHz) => !activeBands.length || activeBands.some(b => fHz >= b.fStartMHz * 1e6 && fHz <= b.fStopMHz * 1e6);

    const drawBadRun = (runPts) => {
      if (runPts.length < 2) return;
      ctx.save();
      ctx.beginPath();
      runPts.forEach((rp, idx) => {
        const x = toX(rp.f), y = yMapper(rp.hi);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      for (let idx = runPts.length - 1; idx >= 0; idx--) {
        ctx.lineTo(toX(runPts[idx].f), yMapper(runPts[idx].lo));
      }
      ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(185, 28, 28, 0.28)' : 'rgba(224, 108, 108, 0.30)';
      ctx.fill();
      ctx.restore();
    };

    let curRun = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const sc = inScope(p.f);
      const vHi = isAbove ? Math.max(p.max[k], tv) : Math.min(p.max[k], tv);
      const vLo = isAbove ? Math.max(p.min[k], tv) : Math.min(p.min[k], tv);
      const bad = sc && (vHi - vLo > 1e-6);

      if (i > 0) {
        const prev = pts[i - 1];
        const prevSc = inScope(prev.f);
        const pHi = isAbove ? Math.max(prev.max[k], tv) : Math.min(prev.max[k], tv);
        const pLo = isAbove ? Math.max(prev.min[k], tv) : Math.min(prev.min[k], tv);
        const prevBad = prevSc && (pHi - pLo > 1e-6);
        if (prevBad !== bad && prevSc && sc) {
          const edgeA = isAbove ? prev.max[k] : prev.min[k];
          const edgeB = isAbove ? p.max[k] : p.min[k];
          const denom = edgeB - edgeA;
          const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, (tv - edgeA) / denom)) : 0.5;
          const fCross = prev.f + t * (p.f - prev.f);
          if (bad) {
            curRun = [{ f: fCross, hi: tv, lo: tv }];
          } else if (curRun.length) {
            curRun.push({ f: fCross, hi: tv, lo: tv });
            drawBadRun(curRun);
            curRun = [];
          }
        }
      }

      if (bad) {
        curRun.push({ f: p.f, hi: vHi, lo: vLo });
      } else if (curRun.length) {
        drawBadRun(curRun);
        curRun = [];
      }
    }
    if (curRun.length) drawBadRun(curRun);
  };

  const showSlotMarkers = !(slotOpts && slotOpts.showMarkers === false);
  const deltaCol = isLight ? '#d97706' : '#e88948';
  const deltaTxtCol = isLight ? '#b45309' : '#f09a5c';
  const deltaLineCol = isLight ? 'rgba(217, 119, 6, 0.55)' : 'rgba(232, 137, 72, 0.55)';

  let tauAxisInfo = null;
  let primaryKey = 's11db';
  if (!isEmptyInspect && hideOnePortMetric) {
    ctx.save();
    ctx.font = '500 11px -apple-system, sans-serif';
    ctx.fillStyle = pal.tickLbl;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1-Port (.s1p) — S₁₁ only', padL + pw / 2, padT + ph / 2);
    ctx.restore();
  }
  if (!isEmptyInspect && !hideOnePortMetric) {
    const matchTargetCfg = (mKey) => {
      if (!state.targets.matchEnabled) return null;
      const rho = getTargetRho();
      if (mKey === 's11db' || mKey === 's22db') return { val: 20 * Math.log10(Math.max(1e-5, rho)), badDir: 'above' };
      if (mKey === 'rl' || mKey === 's22') return { val: -20 * Math.log10(Math.max(1e-5, rho)), badDir: 'below' };
      if (mKey === 'vswr') return { val: (1 + rho) / Math.max(1e-5, 1 - rho), badDir: 'above' };
      return null;
    };

    const _inspPopCount = state.activeWorkspace === 'inspect'
      ? (state.circuitOrder || []).filter(k => (state.circuits[k] || []).length > 0).length
      : 0;
    const _inspPrimMeta = (state.activeWorkspace === 'inspect' && (ovSamples.length > 0 || _inspPopCount >= 2) && slotComps.tag)
      ? getCircuitMeta(slotComps.tag)
      : null;
    const pCol = (fb) => (_inspPrimMeta && _inspPrimMeta.color) ? _inspPrimMeta.color : fb;

    if (metric === 's11db') {
      primaryKey = 's11db';
      if (tolSweep) plotTolEnvelope(tolSweep, 's11db', pCol(pal.rl), toY, matchTargetCfg('s11db'));
      ovSamples.forEach(o => plotCurve(o.pts, 's11db', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's11db', pCol(pal.rl), false, toY, true);
    } else if (metric === 's22db') {
      primaryKey = 's22db';
      if (tolSweep) plotTolEnvelope(tolSweep, 's22db', pCol(pal.s22), toY, matchTargetCfg('s22db'));
      ovSamples.forEach(o => plotCurve(o.pts, 's22db', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's22db', pCol(pal.s22), false, toY, true);
    } else if (metric === 'rl') {
      primaryKey = 'rl';
      if (tolSweep) plotTolEnvelope(tolSweep, 'rl', pCol(pal.rl), toY, matchTargetCfg('rl'));
      ovSamples.forEach(o => plotCurve(o.pts, 'rl', o.color, true, toY, false, 0.78));
      plotCurve(pA, 'rl', pCol(pal.rl), false, toY, true);
    } else if (metric === 's22') {
      primaryKey = 's22';
      if (tolSweep) plotTolEnvelope(tolSweep, 's22', pCol(pal.s22), toY, matchTargetCfg('s22'));
      ovSamples.forEach(o => plotCurve(o.pts, 's22', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's22', pCol(pal.s22), false, toY, true);
    } else if (metric === 'vswr') {
      primaryKey = 'vswr';
      if (tolSweep) plotTolEnvelope(tolSweep, 'vswr', pCol(pal.vswr), toY, matchTargetCfg('vswr'));
      ovSamples.forEach(o => plotCurve(o.pts, 'vswr', o.color, true, toY, false, 0.78));
      plotCurve(pA, 'vswr', pCol(pal.vswr), false, toY, true);
    } else if (metric === 's21') {
      primaryKey = 's21';
      if (tolSweep) plotTolEnvelope(tolSweep, 's21', pCol(pal.s21), toY, null);
      ovSamples.forEach(o => plotCurve(o.pts, 's21', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's21', pCol(pal.s21), false, toY, true);
    } else if (metric === 's12db') {
      primaryKey = 's12db';
      ovSamples.forEach(o => plotCurve(o.pts, 's12db', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's12db', pCol(pal.s12), false, toY, true);
    } else if (metric === 'gain') {
      primaryKey = 's21';
      if (tolSweep) plotTolEnvelope(tolSweep, 's21', pCol(pal.s21), toY, null);
      ovSamples.forEach(o => {
        plotCurve(o.pts, 's21', o.color, true, toY, false, 0.78);
        plotCurve(o.pts, 'gMaxDb', pal.gMax, true, toY, false, 0.55);
      });
      plotCurve(pA, 'gMaxDb', pal.gMax, true, toY, false, 0.92);
      plotCurve(pA, 's21', pCol(pal.s21), false, toY, true);
    } else if (metric === 'stability') {
      primaryKey = 'muFactor';
      // Shaded K, μ < 1 conditionally-unstable region and dashed 1.0 boundary
      if (yMin < 1) {
        const yOne = Math.max(padT, toY(1));
        const yBot = H - padB;
        if (yBot > yOne) {
          ctx.save();
          ctx.fillStyle = pal.stabWarn;
          ctx.fillRect(padL, yOne, pw, yBot - yOne);
          ctx.restore();
        }
      }
      if (yMin <= 1 && yMax >= 1) {
        const yOne = toY(1);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(padL, yOne);
        ctx.lineTo(W - padR, yOne);
        ctx.strokeStyle = pal.stabLine;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }
      ovSamples.forEach(o => {
        plotCurve(o.pts, 'kFactor', o.color, true, toY, false, 0.65);
        plotCurve(o.pts, 'muFactor', pal.stabMu, true, toY, false, 0.55);
      });
      plotCurve(pA, 'kFactor', pal.stabK, false, toY, false);
      plotCurve(pA, 'muFactor', pal.stabMu, false, toY, true);
    } else if (metric === 'zin') {
      primaryKey = 'R';
      if (tolSweep) {
        plotTolEnvelope(tolSweep, 'R', pal.zinR, toY, null);
        plotTolEnvelope(tolSweep, 'X', pal.zinX, toY, null);
      }
      ovSamples.forEach(o => {
        plotCurve(o.pts, 'R', o.color, true, toY, false, 0.72);
        plotCurve(o.pts, 'X', pal.zinXB, true, toY, false, 0.65);
      });
      plotCurve(pA, 'R', pal.zinR, false, toY, true);
      plotCurve(pA, 'X', pal.zinX, false, toY, false);
    } else if (metric === 's11phase') {
      primaryKey = 's11phase';
      if (tolSweep) plotTolEnvelope(tolSweep, 's11phase', pal.phase, toY, null);
      ovSamples.forEach(o => plotCurve(o.pts, 's11phase', o.color, true, toY, false, 0.78));
      plotCurve(pA, 's11phase', pal.phase, false, toY, true);
    } else {
      primaryKey = 'phase';
      if (tolSweep) plotTolEnvelope(tolSweep, 'phase', pal.phase, toY, null);
      ovSamples.forEach(o => plotCurve(o.pts, 'phase', o.color, true, toY, false, 0.78));
      plotCurve(pA, 'phase', pal.phase, false, toY, true);

      const allTau = pA.map(p => p.tauG).concat(
        ...ovSamples.map(o => o.pts.map(p => p.tauG)),
        tolPts.map(p => p.tauG || 0)
      );
      const rawMin = Math.min(0, ...allTau);
      const rawMax = Math.max(1e-12, ...allTau);
      const maxNs = Math.max(0.05, rawMax * 1e9 * 1.15);
      const minNs = rawMin < -0.02 * rawMax ? Math.min(-0.05, rawMin * 1e9 * 1.15) : 0;
      const tauMin = minNs * 1e-9;
      const tauMax = Math.max(tauMin + 1e-11, maxNs * 1e-9);
      const toTauY = (v) => padT + (1 - (v - tauMin) / (tauMax - tauMin)) * ph;

      if (tolSweep) plotTolEnvelope(tolSweep, 'tauG', pal.tau, toTauY, null);
      ovSamples.forEach(o => plotCurve(o.pts, 'tauG', pal.tauB, true, toTauY, false, 0.7));
      plotCurve(pA, 'tauG', pal.tau, false, toTauY);
      tauAxisInfo = { minNs, maxNs: tauMax * 1e9, toTauY };
    }

    // Digital Frequency Markers (V-shaped ▽ tip touching trace)
    if (showSlotMarkers && state.markers && state.markers.length && pA.length) {
      state.markers.forEach((mk, idx) => {
        if (!state.showMarkers && mk.pinned === false) return;
        if (mk.fHz < fS || mk.fHz > fE) return;
        const refIdx = (mk.deltaRefId !== null && mk.deltaRefId !== undefined)
          ? state.markers.findIndex(x => x.id === mk.deltaRefId)
          : -1;
        const refMk = (refIdx >= 0 && state.markers[refIdx] !== mk) ? state.markers[refIdx] : null;
        const mx = toX(mk.fHz);
        const exactPt = rcEvalSamplePt(slotComps.primary, pState, mk.fHz);
        const myRaw = primaryKey === 'tauG' ? rcInterpY(pA, 'tauG', mk.fHz, v => v) : exactPt[primaryKey];
        const my = toY(Number.isFinite(myRaw) ? myRaw : pA[0][primaryKey]);
        const isActMk = state.activeMarkerId === mk.id;
        const hw = isActMk ? 5.2 : 4.2;
        const mh = isActMk ? 9 : 7.5;
        const fillCol = refMk ? deltaCol : pal.mkFill;
        const lblCol = refMk ? deltaCol : pal.mkLbl;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mx, padT);
        ctx.lineTo(mx, H - padB);
        ctx.strokeStyle = isActMk ? fillCol : (refMk ? deltaLineCol : pal.mkLine);
        ctx.lineWidth = isActMk ? 1.4 : 1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isActMk) {
          ctx.beginPath();
          ctx.arc(mx, my - mh * 0.45, 9, 0, Math.PI * 2);
          ctx.strokeStyle = fillCol;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - hw, my - mh);
        ctx.lineTo(mx + hw, my - mh);
        ctx.closePath();
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.strokeStyle = pal.mkStroke;
        ctx.lineWidth = isActMk ? 1.6 : 1.2;
        ctx.stroke();

        const mainLbl = refMk ? 'ΔM' : 'M';
        const subLbl = String(idx + 1);
        ctx.fillStyle = lblCol;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `${isActMk ? '700' : '600'} 9.5px -apple-system, sans-serif`;
        const mw = ctx.measureText(mainLbl).width;
        ctx.font = `${isActMk ? '700' : '600'} 7px -apple-system, sans-serif`;
        const sw = ctx.measureText(subLbl).width;
        const lx = Math.min(W - padR - mw - sw - 4, mx + 5);
        const ly = Math.max(padT + 11, my - mh + 1);
        ctx.font = `${isActMk ? '700' : '600'} 9.5px -apple-system, sans-serif`;
        ctx.fillText(mainLbl, lx, ly);
        ctx.font = `${isActMk ? '700' : '600'} 7px -apple-system, sans-serif`;
        ctx.fillText(subLbl, lx + mw + 0.5, ly + 2.5);
        ctx.restore();
      });
    }
  }

  // Box-Zoom Selection Overlay
  if (slotOpts && slotOpts.boxZoom) {
    const bz = slotOpts.boxZoom;
    const rx1 = Math.max(padL, Math.min(W - padR, Math.min(bz.x1, bz.x2)));
    const ry1 = Math.max(padT, Math.min(H - padB, Math.min(bz.y1, bz.y2)));
    const rw = Math.abs(bz.x2 - bz.x1);
    const rh = Math.abs(bz.y2 - bz.y1);
    if (rw > 3 && rh > 3) {
      ctx.save();
      ctx.fillStyle = isLight ? 'rgba(37,99,235,0.12)' : 'rgba(111,168,232,0.16)';
      ctx.strokeStyle = isLight ? '#2563eb' : '#6fa8e8';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(rx1, ry1, rw, rh);
      ctx.strokeRect(rx1, ry1, rw, rh);
      ctx.restore();
    }
  }

  ctx.restore(); // End plot clip

  // Bottom-left Band Subset Legend inside plot frame
  if (!isEmptyInspect && activeBands.length && state.showBandLegend !== false && pw >= 145 && ph >= 75) {
    ctx.save();
    ctx.font = '500 9.5px -apple-system, sans-serif';
    const padX = 7;
    const rowH = 15;
    const maxRows = Math.max(1, Math.floor((ph - 20) / rowH));
    const visBands = activeBands.slice(0, maxRows);
    const boxH = visBands.length * rowH + 8;
    let maxTw = 0;
    const labels = visBands.map(b => b.name?.trim() || fmtFreqSpan(b.fStartMHz * 1e6, b.fStopMHz * 1e6, state.freqUnitPref));
    labels.forEach(l => { maxTw = Math.max(maxTw, ctx.measureText(l).width); });
    const boxW = Math.min(pw - 24, maxTw + 26);
    const bx = padL + 6;
    const by = H - padB - boxH - 6;
    if (boxW >= 40 && by >= padT + 4) {
      ctx.fillStyle = pal.legendBg;
      ctx.strokeStyle = pal.legendBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, 6);
      else ctx.rect(bx, by, boxW, boxH);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.clip();
      labels.forEach((l, i) => {
        const ly = by + 4 + i * rowH + rowH / 2;
        ctx.fillStyle = visBands[i].color || '#3cd0b0';
        ctx.fillRect(bx + padX, ly - 2, 9, 4);
        ctx.fillStyle = pal.legendTxt;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(l, bx + padX + 13, ly);
      });
      ctx.restore();
    }
    ctx.restore();
  }

  // Optional Automatic BW / Passband / Notch / Match-BW Readout Pill
  if (state.showRectMetrics && !isEmptyInspect && pA.length >= 3 && pw >= 110 && ph >= 54) {
    const lines = computeRectAutoMetrics(pA, metric, state.targets && state.targets.matchEnabled ? -20 * Math.log10(Math.max(1e-5, getTargetRho())) : 10);
    if (lines.length) {
      ctx.save();
      const fs = pw < 210 ? 8.0 : 9.0;
      ctx.font = `600 ${fs}px ui-monospace, monospace`;
      const rowH = fs + 4;
      let maxW = 0;
      lines.forEach(l => { maxW = Math.max(maxW, ctx.measureText(l).width); });
      const bw = Math.min(pw - 16, maxW + 14);
      const bh = lines.length * rowH + 6;
      const bx = W - padR - bw - 6;
      const by = padT + 6;
      ctx.fillStyle = pal.legendBg;
      ctx.strokeStyle = pal.legendBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.legendTxt;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((l, i) => {
        ctx.fillText(l, bx + 7, by + 3 + i * rowH + rowH / 2);
      });
      ctx.restore();
    }
  }

  // Pinned Marker VNA Readout Corner Box (stays visible during hover, visible on small plots, clickable to select)
  if (canvas) canvas._mkBoxRows = [];
  if (showSlotMarkers && !isEmptyInspect && state.markers && state.markers.length && pA.length && pw >= 75 && ph >= 52) {
    const pinned = state.markers
      .map((mk, idx) => ({ mk, idx }))
      .filter(o => o.mk.pinned !== false)
      .slice(0, 5);
    if (pinned.length) {
      const fSize = pw < 185 ? 7.8 : (pw < 230 ? 8.5 : 9.5);
      const lineH = fSize + 4;
      ctx.save();
      ctx.font = `500 ${fSize}px ui-monospace, monospace`;
      const nearestOnCurve = (fHz) => {
        const pt = rcEvalSamplePt(slotComps.primary, pState, fHz);
        if (metric === 'phase' && fHz >= fS && fHz <= fE && pA.length) {
          const ph = rcInterpY(pA, 'phase', fHz, v => v);
          if (ph !== null) pt.phase = ph;
        }
        return pt;
      };
      const fmtMkVal = (pt) => {
        if (metric === 's11db') return `${pt.s11db <= -179.5 ? '−∞' : pt.s11db.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 's22db') return `${pt.s22db <= -179.5 ? '−∞' : pt.s22db.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 'rl') return `${pt.rl >= 179.5 ? '∞' : pt.rl.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 's22') return `${pt.s22 >= 179.5 ? '∞' : pt.s22.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 'vswr') return !Number.isFinite(pt.vswr) ? '—' : `${pt.vswr >= 100 ? '∞' : pt.vswr.toFixed(2)}`;
        if (metric === 's21') return `${pt.s21 <= -179.5 ? '−∞' : pt.s21.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 's12db') return `${pt.s12db <= -179.5 ? '−∞' : pt.s12db.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 'gain') {
          const s21Txt = `${pt.s21 <= -179.5 ? '−∞' : pt.s21.toFixed(1).replace('-', '−')}\u00A0dB`;
          const gTxt = Number.isFinite(pt.gMaxDb) ? ` (${pt.gMaxKind || 'Gmax'} ${pt.gMaxDb.toFixed(1).replace('-', '−')})` : '';
          return `${s21Txt}${gTxt}`;
        }
        if (metric === 'stability') {
          const kTxt = Number.isFinite(pt.kFactor) ? pt.kFactor.toFixed(2).replace('-', '−') : '—';
          const muTxt = Number.isFinite(pt.muFactor) ? pt.muFactor.toFixed(2).replace('-', '−') : '—';
          return `K=${kTxt} μ=${muTxt}`;
        }
        if (metric === 'zin') return `${pt.R.toFixed(0)} ${pt.X >= 0 ? '+ j' : '− j'}${Math.abs(pt.X).toFixed(0)}\u00A0Ω`;
        if (metric === 's11phase') return `${pt.s11phase.toFixed(0).replace('-', '−')}°`;
        return `${pt.phase.toFixed(0).replace('-', '−')}°`;
      };
      const fmtDeltaMkVal = (nM, nR) => {
        if (metric === 's11db') return (!Number.isFinite(nM.s11db) || !Number.isFinite(nR.s11db) || nM.s11db <= -179.5 || nR.s11db <= -179.5) ? '—' : fmtSignedNum(nM.s11db - nR.s11db, 1, 'dB');
        if (metric === 's22db') return (!Number.isFinite(nM.s22db) || !Number.isFinite(nR.s22db) || nM.s22db <= -179.5 || nR.s22db <= -179.5) ? '—' : fmtSignedNum(nM.s22db - nR.s22db, 1, 'dB');
        if (metric === 'rl') return (nM.rl >= 179.5 || nR.rl >= 179.5) ? '—' : fmtSignedNum(nM.rl - nR.rl, 1, 'dB');
        if (metric === 's22') return (nM.s22 >= 179.5 || nR.s22 >= 179.5) ? '—' : fmtSignedNum(nM.s22 - nR.s22, 1, 'dB');
        if (metric === 'vswr') return (!Number.isFinite(nM.vswr) || !Number.isFinite(nR.vswr) || nM.vswr >= 100 || nR.vswr >= 100) ? '—' : fmtSignedNum(nM.vswr - nR.vswr, 2);
        if (metric === 's21' || metric === 'gain') return (nM.s21 <= -179.5 || nR.s21 <= -179.5) ? '—' : fmtSignedNum(nM.s21 - nR.s21, 1, 'dB');
        if (metric === 's12db') return (nM.s12db <= -179.5 || nR.s12db <= -179.5) ? '—' : fmtSignedNum(nM.s12db - nR.s12db, 1, 'dB');
        if (metric === 'stability') return (Number.isFinite(nM.muFactor) && Number.isFinite(nR.muFactor)) ? `Δμ ${fmtSignedNum(nM.muFactor - nR.muFactor, 2)}` : '—';
        if (metric === 'zin') return `ΔR ${fmtSignedNum(nM.R - nR.R, 1)} · ΔX ${fmtSignedNum(nM.X - nR.X, 1)}\u00A0Ω`;
        if (metric === 's11phase') return `Δ${fmtSignedNum(nM.s11phase - nR.s11phase, 1)}°`;
        return `Δ${fmtSignedNum(nM.phase - nR.phase, 1)}°`;
      };
      const rows = pinned.map(({ mk, idx }) => {
        const refIdx = (mk.deltaRefId !== null && mk.deltaRefId !== undefined)
          ? state.markers.findIndex(x => x.id === mk.deltaRefId)
          : -1;
        const refMk = (refIdx >= 0 && state.markers[refIdx] !== mk) ? state.markers[refIdx] : null;
        const nM = nearestOnCurve(mk.fHz);
        if (refMk) {
          const nR = nearestOnCurve(refMk.fHz);
          return {
            id: mk.id,
            isDelta: true,
            txt: `ΔM${idx + 1}→M${refIdx + 1} ${fmtSignedFreq(mk.fHz - refMk.fHz, state.freqUnitPref)}  ${fmtDeltaMkVal(nM, nR)}`
          };
        }
        return {
          id: mk.id,
          isDelta: false,
          txt: `M${idx + 1} ${fmtFreq(mk.fHz, state.freqUnitPref)}  ${fmtMkVal(nM)}`
        };
      });
      const maxTw = Math.max(...rows.map(r => ctx.measureText(r.txt).width));
      const bwBox = Math.min(pw - 10, maxTw + 14);
      const bhBox = rows.length * lineH + 7;
      const bx = W - padR - bwBox - 6;
      const by = padT + 6;
      ctx.fillStyle = pal.legendBg;
      ctx.strokeStyle = pal.legendBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bwBox, bhBox, 5);
      else ctx.rect(bx, by, bwBox, bhBox);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      rows.forEach((r, i) => {
        const rowTop = by + 3.5 + i * lineH;
        const ry = rowTop + lineH / 2;
        const isAct = state.activeMarkerId === r.id;
        if (isAct) {
          ctx.fillStyle = r.isDelta
            ? (isLight ? 'rgba(13,148,136,0.16)' : 'rgba(79,196,173,0.2)')
            : (isLight ? 'rgba(217,119,6,0.16)' : 'rgba(232,168,72,0.2)');
          ctx.fillRect(bx + 2, rowTop, bwBox - 4, lineH);
        }
        ctx.font = `${isAct ? '700' : '500'} ${fSize}px ui-monospace, monospace`;
        ctx.fillStyle = r.isDelta ? deltaTxtCol : (isAct ? pal.mkLbl : pal.legendTxt);
        ctx.fillText(r.txt, bx + 7, ry, bwBox - 12);
        if (canvas) canvas._mkBoxRows.push({ id: r.id, x: bx, y: rowTop, w: bwBox, h: lineH });
      });
      ctx.restore();
    }
  }

  if (canvas) {
    canvas._lastRectMeta = { padL, padR, padT, padB, pw, ph, fS, fE, yMin, yMax, metric };
  }

  // Plot border frame
  ctx.strokeStyle = pal.frame;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, pw, ph);

  // Right-hand axis ticks for tau_g (ns)
  if (tauAxisInfo) {
    ctx.save();
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.tau;
    for (const frac of [1, 0.75, 0.5, 0.25, 0]) {
      const valNs = tauAxisInfo.minNs + (tauAxisInfo.maxNs - tauAxisInfo.minNs) * frac;
      const y = tauAxisInfo.toTauY(valNs * 1e-9);
      const dec = tauAxisInfo.maxNs - tauAxisInfo.minNs < 0.4 ? 2 : 1;
      const s = valNs < -1e-6 ? `−${Math.abs(valNs).toFixed(dec)}` : Math.abs(valNs).toFixed(dec);
      ctx.fillText(`${s}\u00A0ns`, W - padR + 4, y);
    }
    ctx.restore();
  }

  // Bottom frequency tickmarks & ISO-standard unified-unit labels at every grid line
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = pw < 160 ? '8.5px ui-monospace, monospace' : '9.5px ui-monospace, monospace';
  const unitTag = xUnit.suffix;
  const unitTagW = ctx.measureText(unitTag).width + 6;
  const labelRightLimit = W - padR - unitTagW - 4;
  let lastRightEdge = -1e9;

  for (const tv of xTicks) {
    const x = toX(tv * xUnit.div);
    if (x < padL - 0.5 || x > W - padR + 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(x, H - padB);
    ctx.lineTo(x, H - padB + 4);
    ctx.strokeStyle = pal.frame;
    ctx.lineWidth = 1;
    ctx.stroke();

    const lbl = fmtTick(tv, xTickInfo.step);
    const lw = ctx.measureText(lbl).width;
    let lx = x;
    let align = 'center';
    if (x - lw / 2 < padL) { lx = padL; align = 'left'; }
    else if (x + lw / 2 > labelRightLimit) { continue; }
    const leftEdge = align === 'left' ? lx : lx - lw / 2;
    if (leftEdge < lastRightEdge + 6) continue;
    ctx.textAlign = align;
    ctx.fillStyle = Math.abs(tv * xUnit.div - f0) < (fE - fS) * 0.015 ? pal.f0Lbl : pal.tickLbl;
    ctx.fillText(lbl, lx, H - 7);
    lastRightEdge = align === 'left' ? lx + lw : lx + lw / 2;
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.tickLbl;
  ctx.font = pw < 160 ? '600 8.5px ui-monospace, monospace' : '600 9.5px ui-monospace, monospace';
  ctx.fillText(unitTag, W - padR, H - 7);
  ctx.restore();

  // Hover crosshair + live numeric readout pill
  const findNearestByFreq = (arr, targetF) => {
    if (!arr || !arr.length) return null;
    let lo = 0;
    let hi = arr.length - 1;
    if (targetF <= arr[0].f) return arr[0];
    if (targetF >= arr[hi].f) return arr[hi];
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].f <= targetF) lo = mid;
      else hi = mid;
    }
    return Math.abs(arr[lo].f - targetF) <= Math.abs(arr[hi].f - targetF) ? arr[lo] : arr[hi];
  };
  if (!isEmptyInspect && pA.length && hoverX !== null && hoverX >= padL && hoverX <= W - padR) {
    const hoverF = fS + ((hoverX - padL) / pw) * (fE - fS);
    const p = findNearestByFreq(pA, hoverF);
    const cx = toX(p.f);
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, H - padB);
    ctx.strokeStyle = pal.hoverLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (hoverEl) {
      const fmtPt = (pt) => {
        if (metric === 's11db') return `|S<sub>11</sub>| ${pt.s11db <= -179.5 ? '−∞' : pt.s11db.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 's22db') return `|S<sub>22</sub>| ${pt.s22db <= -179.5 ? '−∞' : pt.s22db.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 'rl') return `RL ${pt.rl >= 179.5 ? '∞' : pt.rl.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 's22') return `Out RL ${pt.s22 >= 179.5 ? '∞' : pt.s22.toFixed(1).replace('-', '−')}\u00A0dB`;
        if (metric === 'vswr') return !Number.isFinite(pt.vswr) ? 'VSWR —' : `VSWR ${pt.vswr >= 100 ? '∞' : pt.vswr.toFixed(2)}`;
        if (metric === 's21') return `|S<sub>21</sub>| ${pt.s21 <= -179.5 ? '−∞' : pt.s21.toFixed(2).replace('-', '−')}\u00A0dB`;
        if (metric === 's12db') return `|S<sub>12</sub>| ${pt.s12db <= -179.5 ? '−∞' : pt.s12db.toFixed(2).replace('-', '−')}\u00A0dB`;
        if (metric === 'gain') {
          const s21Txt = `|S<sub>21</sub>| ${pt.s21 <= -179.5 ? '−∞' : pt.s21.toFixed(2).replace('-', '−')}\u00A0dB`;
          const gTxt = Number.isFinite(pt.gMaxDb) ? ` · ${pt.gMaxKind || 'Gmax'} ${pt.gMaxDb.toFixed(2).replace('-', '−')}\u00A0dB` : '';
          return `${s21Txt}${gTxt}`;
        }
        if (metric === 'stability') {
          const kTxt = Number.isFinite(pt.kFactor) ? pt.kFactor.toFixed(2).replace('-', '−') : '—';
          const muTxt = Number.isFinite(pt.muFactor) ? pt.muFactor.toFixed(2).replace('-', '−') : '—';
          return `K = ${kTxt} · μ = ${muTxt}`;
        }
        if (metric === 'zin') return `R ${pt.R.toFixed(1).replace('-', '−')}\u00A0Ω · X ${pt.X.toFixed(1).replace('-', '−')}\u00A0Ω`;
        if (metric === 's11phase') return `∠S<sub>11</sub> ${pt.s11phase.toFixed(1).replace('-', '−')}°`;
        return `∠S<sub>21</sub> ${pt.phase.toFixed(1).replace('-', '−')}° · τ<sub>g</sub> ${fmtDelay(pt.tauG)}`;
      };
      const primaryCol = (metric === 'rl' || metric === 's11db') ? pal.rl
        : (metric === 's22' || metric === 's22db') ? pal.s22
        : metric === 'vswr' ? pal.vswr
        : (metric === 's21' || metric === 'gain') ? pal.s21
        : metric === 's12db' ? pal.s12
        : metric === 'stability' ? pal.stabMu
        : metric === 'zin' ? pal.zinR
        : pal.phase;
      const showKeyPrefix = ovSamples.length > 0;
      const pKey = (slotComps && slotComps.primaryKey) || state.activeCircuit || 'A';
      const rows = [
        `<div class="hv-freq">${fmtFreq(p.f, state.freqUnitPref)}</div>`,
        `<div class="hv-row"><span class="hv-dot" style="background:${primaryCol}"></span><span>${showKeyPrefix ? `${pKey}: ` : ''}${fmtPt(p)}</span></div>`
      ];
      for (const ov of ovSamples.slice(0, 4)) {
        const pb = findNearestByFreq(ov.pts, p.f);
        if (!pb) continue;
        rows.push(`<div class="hv-row"><span class="hv-dot" style="background:${ov.color}"></span><span>${ov.key}: ${fmtPt(pb)}</span></div>`);
      }
      hoverEl.innerHTML = rows.join('');
      hoverEl.classList.remove('hidden');
    }
  } else if (hoverEl) {
    hoverEl.classList.add('hidden');
  }
}

export function initRectInteraction(rectCanvas, rCtx, hoverEl, callbacks) {
  const { onUpdate } = callbacks;
  let hoverX = null;

  const getPlotBox = () => {
    const r = rectCanvas.getBoundingClientRect();
    const padL = rectCanvas._lastPadL || 28;
    const padR = state.rectMetric === 'phase' ? 42 : 10;
    const padT = 10;
    const padB = 20;
    return {
      r,
      padL,
      padT,
      pw: Math.max(20, r.width - padL - padR),
      ph: Math.max(20, r.height - padT - padB)
    };
  };

  const zoomRect = (factor, fx = null, fy = null) => {
    const { padL, padT, pw, ph } = getPlotBox();
    const oz = rectView.zoom;
    const nz = Math.max(1, Math.min(20, oz * factor));
    const nx = fx !== null ? Math.max(-0.5, Math.min(0.5, (fx - padL) / pw - 0.5)) : 0;
    const ny = fy !== null ? Math.max(-0.5, Math.min(0.5, 0.5 - (fy - padT) / ph)) : 0;
    rectView.panX += nx * (1 / oz - 1 / nz);
    rectView.panY += ny * (1 / oz - 1 / nz);
    rectView.zoom = nz;
    clampRectPan();
    onUpdate(false);
  };

  const resetRectZoom = () => {
    rectView.zoom = 1;
    rectView.panX = 0;
    rectView.panY = 0;
    onUpdate(false);
  };

  rectCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (Math.abs(e.deltaY) < 1e-6) return;
    const r = rectCanvas.getBoundingClientRect();
    zoomRect(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  const ptrs = new Map();
  let mode = null;
  let lastPan = null;
  let lastPinch = 0;

  const ptOf = (e) => {
    const r = rectCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  rectCanvas.addEventListener('pointerdown', (e) => {
    const p = ptOf(e);
    ptrs.set(e.pointerId, p);
    rectCanvas.setPointerCapture(e.pointerId);
    if (ptrs.size === 2) {
      mode = 'pinch';
      const a = [...ptrs.values()];
      lastPinch = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      return;
    }
    if (rectView.zoom > 1) {
      mode = 'pan';
      lastPan = p;
    }
  });

  rectCanvas.addEventListener('pointermove', (e) => {
    const p = ptOf(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);
    if (mode === 'pinch' && ptrs.size === 2) {
      const a = [...ptrs.values()];
      const d = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      if (lastPinch > 5) zoomRect(d / lastPinch, (a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2);
      lastPinch = d;
      return;
    }
    if (mode === 'pan' && lastPan) {
      const { pw, ph } = getPlotBox();
      rectView.panX -= ((p.x - lastPan.x) / pw) / rectView.zoom;
      rectView.panY += ((p.y - lastPan.y) / ph) / rectView.zoom;
      lastPan = p;
      clampRectPan();
      onUpdate(false);
      return;
    }
    hoverX = p.x;
    renderRectTo(rectCanvas, rCtx, hoverX, hoverEl);
  });

  const endPtr = (e) => {
    ptrs.delete(e.pointerId);
    if (!ptrs.size) {
      mode = null;
      lastPan = null;
    }
  };
  rectCanvas.addEventListener('pointerup', endPtr);
  rectCanvas.addEventListener('pointercancel', endPtr);
  rectCanvas.addEventListener('pointerleave', () => {
    if (!mode) {
      hoverX = null;
      renderRectTo(rectCanvas, rCtx, null, hoverEl);
    }
  });

  return {
    zoomRect,
    resetRectZoom,
    getHoverX: () => hoverX
  };
}
