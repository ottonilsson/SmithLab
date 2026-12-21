// =========================================================================
// SMITH & POLAR CHART RENDERER + ZOOM / PAN / MARKER INTERACTION
// =========================================================================
import {
  C, zToG, gToZ, isKurokawa, isLoadKurokawa, getSourceZ, getLoadZ, calcMismatchCircle, calcPortS2P, calcStabilityCircles,
  computeNet, computeNetReverse, computeOutputRefl, buildPlotFreqGrid, isOnePortNetwork, fmtZ, fmtFreq, fmtFreqSpan, fmtSignedFreq, fmtSignedNum,
  hasActiveTolerances, evalToleranceAtF0, evalToleranceSweep, convexHull2D, getCompDesignator
} from './rf-math.js';
import { interpTS } from './touchstone.js';
import { state, view, getComps, getSlotComps, getFreqHz, getBwHz, getSpan, getTargetRho, getCircuitMeta } from './state.js';

export const sGeom = { w: 300, h: 300, cx: 150, cy: 150, R0: 120 };
let _tolCanvas = null;

function smInterpPt(pts, targetF) {
  if (!pts || !pts.length) return null;
  if (pts.length === 1 || targetF <= pts[0].f) {
    const p = pts[0].p;
    return (p && Number.isFinite(p.x) && Number.isFinite(p.y)) ? { x: p.x, y: p.y } : null;
  }
  const last = pts[pts.length - 1];
  if (targetF >= last.f) {
    const p = last.p;
    return (p && Number.isFinite(p.x) && Number.isFinite(p.y)) ? { x: p.x, y: p.y } : null;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const f0 = pts[i].f;
    const f1 = pts[i + 1].f;
    if (f0 <= targetF && targetF <= f1) {
      const p0 = pts[i].p;
      const p1 = pts[i + 1].p;
      const ok0 = Boolean(p0 && Number.isFinite(p0.x) && Number.isFinite(p0.y));
      const ok1 = Boolean(p1 && Number.isFinite(p1.x) && Number.isFinite(p1.y));
      if (targetF === f0 && ok0) return { x: p0.x, y: p0.y };
      if (targetF === f1 && ok1) return { x: p1.x, y: p1.y };
      if (!ok0 || !ok1) return null;
      const df = f1 - f0;
      const t = df > 1e-12 ? (targetF - f0) / df : 0;
      return { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t };
    }
  }
  return null;
}

function smDrawSubNote(ctx, x, y, param, color) {
  const pre = param === 'S22' ? 'Power-wave S₂₂ (0 = Z' : 'Power-wave S₁₁ (0 = Z';
  const sub = param === 'S22' ? 'L' : 'S';
  const post = '*)';
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.font = '500 8.5px ui-monospace, monospace';
  ctx.fillText(pre, x, y);
  const wPre = ctx.measureText(pre).width;
  ctx.font = '500 6.5px ui-monospace, monospace';
  ctx.fillText(sub, x + wPre, y + 1.5);
  const wSub = ctx.measureText(sub).width;
  ctx.font = '500 8.5px ui-monospace, monospace';
  ctx.fillText(post, x + wPre + wSub, y);
  ctx.restore();
}

// Reserves clean perimeter margin so outer reflection-angle ticks (0°, ±90°, 180°, etc.) never clip asymmetrically
export function computeSmithR0(w, h) {
  const m = Math.min(w, h);
  if (m >= 150) {
    return Math.max(48, Math.min(w / 2 - 28, h / 2 - 17, m * 0.425));
  }
  return Math.max(24, Math.min(w / 2 - 14, h / 2 - 14, m * 0.415));
}

export function clampSmithPan(vObj = view, geom = sGeom) {
  if (vObj.zoom <= 1) {
    vObj.zoom = 1;
    vObj.panX = 0;
    vObj.panY = 0;
    return;
  }
  const m = geom.R0 * vObj.zoom;
  vObj.panX = Math.max(-m, Math.min(m, vObj.panX));
  vObj.panY = Math.max(-m, Math.min(m, vObj.panY));
}

export function clampPan() {
  clampSmithPan(view, sGeom);
}

export function renderSmithTo(ctx, geom, netA, netB, useZoom = true, theme = 'dark', slotOpts = null) {
  const isSoftLight = theme === 'soft-light';
  const isLight = theme === 'light' || isSoftLight;
  const mode = (slotOpts && slotOpts.smithMode) || state.chartMode;
  const isPolar = (slotOpts && slotOpts.kind === 'polar') || mode === 'polar';
  const param = (slotOpts && slotOpts.param) === 'S22' ? 'S22' : 'S11';
  const vObj = (slotOpts && slotOpts.viewObj) || view;
  const slotComps = slotOpts
    ? getSlotComps(slotOpts)
    : getSlotComps({ source: 'active' });
  const overlays = Array.isArray(slotComps.overlays) ? slotComps.overlays : [];

  const pal = isLight
    ? {
        bg: isSoftLight ? '#aaadb1' : '#ffffff',
        surface: isSoftLight ? '#b7b9bd' : '#ffffff',
        yFine: 'rgba(37,99,235,0.13)',
        yMin: 'rgba(37,99,235,0.28)',
        yMaj: 'rgba(37,99,235,0.52)',
        yLbl: '#1d4ed8',
        zFine: 'rgba(220,38,38,0.13)',
        zMin: 'rgba(220,38,38,0.28)',
        zMaj: 'rgba(220,38,38,0.52)',
        zLbl: '#b91c1c',
        polarMaj: 'rgba(71,85,105,0.34)',
        polarMin: 'rgba(71,85,105,0.16)',
        polarLbl: '#475569',
        axis: 'rgba(71,85,105,0.45)',
        rim: '#64748b',
        tick: '#64748b',
        tickLbl: '#334155',
        qStroke: 'rgba(13,148,136,0.82)',
        matchFill: 'rgba(37,99,235,0.08)',
        matchStroke: 'rgba(37,99,235,0.82)',
        sweepMain: '#7c3aed',
        sweepSec: 'rgba(124,58,237,0.42)',
        sweepDim: 'rgba(100,116,139,0.4)',
        legendBg: isSoftLight ? 'rgba(202,204,208,0.94)' : 'rgba(255,255,255,0.92)',
        legendBorder: isSoftLight ? '#84888e' : '#cbd5e1',
        legendTxt: isSoftLight ? '#141618' : '#0f172a',
        invLine: '#64748b',
        secFill: 'rgba(100,116,139,0.14)',
        secStroke: 'rgba(71,85,105,0.8)',
        secLbl: '#475569',
        mkFill: '#d97706',
        mkStroke: isSoftLight ? '#c5c7cb' : '#ffffff',
        mkLbl: '#b45309',
        zlFill: '#d97706',
        zlStroke: isSoftLight ? '#c5c7cb' : '#ffffff',
        zlLbl: '#b45309',
        zinCol: '#2563eb',
        s22Col: '#0284c7',
        zsFill: '#0d9488',
        zsStroke: isSoftLight ? '#c5c7cb' : '#ffffff',
        zsLbl: '#0f766e',
        zscCol: '#dc2626'
      }
    : {
        bg: '#2b313b',
        surface: '#252b34',
        yFine: 'rgba(125,172,224,0.15)',
        yMin: 'rgba(125,172,224,0.30)',
        yMaj: 'rgba(125,172,224,0.52)',
        yLbl: 'rgba(160,196,234,0.94)',
        zFine: 'rgba(202,138,140,0.15)',
        zMin: 'rgba(202,138,140,0.31)',
        zMaj: 'rgba(202,138,140,0.55)',
        zLbl: 'rgba(216,154,156,0.94)',
        polarMaj: 'rgba(132,146,166,0.40)',
        polarMin: 'rgba(132,146,166,0.18)',
        polarLbl: 'rgba(165,177,194,0.92)',
        axis: 'rgba(132,146,166,0.46)',
        rim: '#8290a4',
        tick: '#728094',
        tickLbl: '#a5b1c2',
        qStroke: 'rgba(79, 196, 173, 0.74)',
        matchFill: 'rgba(111,168,232,0.10)',
        matchStroke: 'rgba(111,168,232,0.84)',
        sweepMain: '#bc96ea',
        sweepSec: 'rgba(188,150,234,0.48)',
        sweepDim: 'rgba(165, 177, 194, 0.36)',
        legendBg: 'rgba(38, 44, 53, 0.90)',
        legendBorder: '#536073',
        legendTxt: '#edf1f7',
        invLine: '#a5b1c2',
        secFill: 'rgba(165, 177, 194, 0.16)',
        secStroke: 'rgba(206, 216, 230, 0.82)',
        secLbl: 'rgba(206, 216, 230, 0.90)',
        mkFill: '#e8a848',
        mkStroke: '#252b34',
        mkLbl: '#e8a848',
        zlFill: '#e5b55a',
        zlStroke: '#252b34',
        zlLbl: '#e5b55a',
        zinCol: '#6fa8e8',
        s22Col: '#58b8e0',
        zsFill: '#4fc4ad',
        zsStroke: '#252b34',
        zsLbl: '#4fc4ad',
        zscCol: '#e07070'
      };

  const { w, h, cx: bCx, cy: bCy, R0 } = geom;
  const z = useZoom ? vObj.zoom : 1;
  const px = useZoom ? vObj.panX : 0;
  const py = useZoom ? vObj.panY : 0;
  const baseOuterR = R0 * z;
  const cx = bCx + px;
  const cy = bCy + py;
  const isEmptyInspect = state.activeWorkspace === 'inspect' && !slotComps.primary.length && !overlays.length;

  // Auto-compress unit circle smoothly when an active device has |Γ| > 1.03 so active traces remain visible
  let activeScale = 1;
  if (!isEmptyInspect && slotComps.primary.length) {
    const chkSt = slotComps.primaryState || state;
    const fChk = getFreqHz();
    const evalChkG = (fHz) => {
      const pS = calcPortS2P(slotComps.primary, chkSt, fHz, interpTS);
      return param === 'S22' ? pS.s22 : pS.s11;
    };
    let maxMag = C.abs(evalChkG(fChk));
    if (state.sweepEnabled) {
      const { fS: aFS, fE: aFE } = getSpan();
      const nChk = 21;
      for (let i = 0; i < nChk; i++) {
        const fm = C.abs(evalChkG(aFS + (i / (nChk - 1)) * (aFE - aFS)));
        if (Number.isFinite(fm) && fm > maxMag) maxMag = fm;
      }
    }
    if (Number.isFinite(maxMag) && maxMag > 1.03) {
      activeScale = Math.min(3.5, Math.max(1.5, Math.ceil(maxMag * 4) / 4));
    }
  }
  const sR = baseOuterR / activeScale;
  const g2c = (g) => ({ x: cx + g.re * sR, y: cy - g.im * sR });

  // Always paint solid background so right-click Copy/Save image never composites onto white
  ctx.fillStyle = isLight ? pal.bg : (useZoom ? pal.bg : '#2b313b');
  ctx.fillRect(0, 0, w, h);

  // Active outer region ring when |Γ| > 1
  if (activeScale > 1.01) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, baseOuterR, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? 'rgba(220,38,38,0.04)' : 'rgba(224,112,112,0.05)';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(220,38,38,0.38)' : 'rgba(224,112,112,0.42)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '600 8.5px ui-monospace, monospace';
    ctx.fillStyle = isLight ? '#b91c1c' : '#e07070';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`Active |Γ| ≤ ${activeScale.toFixed(2).replace(/\.00$/, '')}`, cx, cy - baseOuterR + 4);
    ctx.restore();
  }

  // Unit Circle Surface
  ctx.beginPath();
  ctx.arc(cx, cy, sR, 0, Math.PI * 2);
  ctx.fillStyle = pal.surface;
  ctx.fill();

  // Safe polyline arc/circle helpers to prevent iPadOS WebKit/CoreGraphics large-radius ctx.arc glitches
  const traceArcPts = (acx, acy, ar, aStart, aEnd, moveFirst = true) => {
    const da = aEnd - aStart;
    const steps = Math.max(24, Math.min(96, Math.ceil((Math.abs(da) * ar) / 4)));
    for (let i = 0; i <= steps; i++) {
      const ang = aStart + (da * i) / steps;
      const px = acx + Math.cos(ang) * ar;
      const py = acy + Math.sin(ang) * ar;
      if (i === 0 && moveFirst) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  };

  const traceSafeCircle = (ccx, ccy, rr, ccw = false) => {
    if (rr <= 0) return;
    if (rr <= 220) {
      ctx.arc(ccx, ccy, rr, 0, Math.PI * 2, ccw);
      return;
    }
    const steps = Math.max(48, Math.min(160, Math.ceil((2 * Math.PI * rr) / 6)));
    for (let i = 0; i <= steps; i++) {
      const ang = (ccw ? -1 : 1) * (Math.PI * 2 * i) / steps;
      const px = ccx + Math.cos(ang) * rr;
      const py = ccy + Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Grid helper for Smith Z / Y (Normal vs Fine ALWAYS differs visibly at EVERY zoom level)
  const drawG = (isY) => {
    const sign = isY ? -1 : 1;
    const rMain = [0.2, 0.5, 1, 2, 5];
    const xMain = [0.2, 0.5, 1, 2, 5];
    const rFineMid = [0.1, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9, 1.1, 1.25, 1.4, 1.67, 2.5, 3.3, 4, 10];
    const rFineUltra = [
      0.05, 0.1, 0.15, 0.25, 0.3, 0.35, 0.4, 0.45, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95,
      1.05, 1.1, 1.18, 1.25, 1.33, 1.43, 1.54, 1.67, 1.82, 2.2, 2.5, 2.86, 3.3, 4, 6.7, 10, 20
    ];
    const isFine = state.gridDensity === 'fine';
    const showFineCurves = isFine;
    const fineList = isFine ? (sR >= 300 ? rFineUltra : rFineMid) : [];
    const cFine = isY ? pal.yFine : pal.zFine;
    const cMin = isY ? pal.yMin : pal.zMin;
    const cMaj = isY ? pal.yMaj : pal.zMaj;
    const cLbl = isY ? pal.yLbl : pal.zLbl;

    // Constant-r/g circles are mathematically 100% inside the unit circle — draw as polylines with no ctx.clip()/ctx.arc()
    const strokeResCircle = (rcx, rcy, rr, strokeCol, lw) => {
      const steps = Math.max(40, Math.min(128, Math.ceil((2 * Math.PI * rr) / 5)));
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const ang = (Math.PI * 2 * i) / steps;
        const px = rcx + Math.cos(ang) * rr;
        const py = rcy + Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    // Exact bounded reactance/susceptance arc segment inside the unit circle (no ctx.clip()/ctx.arc())
    const strokeReactArc = (v, strokeCol, lw) => {
      const ar = (1 / Math.abs(v)) * sR;
      const ax = cx + sign * sR;
      const ay = cy - sign * (1 / v) * sR;
      const p1x = cx + sign * sR;
      const p1y = cy;
      const a1 = Math.atan2(p1y - ay, p1x - ax);
      const da = (v > 0 ? 1 : -1) * 2 * Math.atan(Math.abs(v));
      ctx.beginPath();
      traceArcPts(ax, ay, ar, a1, a1 + da, true);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    ctx.save();
    if (showFineCurves) {
      for (const r of fineList) {
        strokeResCircle(cx + sign * (r / (r + 1)) * sR, cy, (1 / (r + 1)) * sR, cFine, 0.75);
      }
      for (const x of fineList) {
        for (const sg of [1, -1]) strokeReactArc(sg * x, cFine, 0.75);
      }
    }
    for (const r of rMain) {
      strokeResCircle(cx + sign * (r / (r + 1)) * sR, cy, (1 / (r + 1)) * sR, r === 1 ? cMaj : cMin, r === 1 ? 1.25 : 0.85);
    }
    for (const x of xMain) {
      for (const sg of [1, -1]) strokeReactArc(sg * x, x === 1 ? cMaj : cMin, x === 1 ? 1.15 : 0.8);
    }
    ctx.restore();

    if (sR < 52) return;

    ctx.save();
    ctx.font = (sR < 90 || isFine) ? '500 8.5px ui-monospace, monospace' : '500 9.5px ui-monospace, monospace';
    ctx.fillStyle = cLbl;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Symmetric priority list: major [1, 0.5, 2, 0.2, 5] first, then exact reciprocal pairs
    // so left side (x < 1) and right side (x > 1) ALWAYS label identically at every zoom level.
    const symCoarse = [1, 0.5, 2];
    const symMain = [1, 0.5, 2, 0.2, 5];
    const symMed = [1, 0.5, 2, 0.2, 5, 0.1, 10, 0.3, 3.3, 0.4, 2.5, 0.7, 1.4, 0.8, 1.25, 0.6, 1.67, 0.9, 1.1];
    const symUltra = [
      ...symMed,
      0.05, 20, 0.15, 6.7, 0.25, 4, 0.35, 2.86, 0.45, 2.2, 0.55, 1.82, 0.65, 1.54, 0.75, 1.33, 0.85, 1.18, 0.95, 1.05
    ];

    let lblOrder;
    if (isFine) {
      if (sR < 85) lblOrder = symMain;
      else if (sR >= 320) lblOrder = symUltra;
      else lblOrder = symMed;
    } else {
      if (sR < 92) lblOrder = symCoarse;
      else if (sR >= 380) lblOrder = symUltra;
      else if (sR >= 240) lblOrder = symMed;
      else lblOrder = symMain;
    }

    const rMinSpacing = isFine ? 16 : 20;
    const placedR = [];
    const rCenterY = cy + (isY ? 10 : -10);
    const clampAxisY = (z > 1.05 && (rCenterY < 10 || rCenterY > h - 10))
      ? Math.max(11, Math.min(h - 11, rCenterY))
      : rCenterY;
    for (const r of lblOrder) {
      const p = g2c({ re: sign * ((r - 1) / (r + 1)), im: 0 });
      const lx = p.x;
      const ly = clampAxisY;
      // Ensure circle actually reaches clampAxisY when zoomed vertically away from real axis
      const rcX = cx + sign * (r / (r + 1)) * sR;
      const rcR = (1 / (r + 1)) * sR;
      if (clampAxisY !== rCenterY && Math.hypot(lx - rcX, ly - cy) > rcR * 1.04) continue;
      if (lx > 12 && lx < w - 12 && ly > 7 && ly < h - 7) {
        if (placedR.some(px => Math.abs(px - lx) < rMinSpacing)) continue;
        placedR.push(lx);
        const lbl = Number.isInteger(r) ? String(r) : String(Number(r.toFixed(2)));
        ctx.fillText(lbl, lx, ly);
      }
    }

    if (!(mode === 'dual' && isY)) {
      const inset = sR < 90 ? 10 : 13;
      const colW = isFine ? 23 : 27;
      const colH = isFine ? 12 : 14;
      const xInArc = (arcCx, arcCy, arcR, rx, ry) =>
        rx > 12 && rx < w - 12 && ry > 9 && ry < h - 9 &&
        Math.hypot(rx - cx, ry - cy) <= sR + 1.5 &&
        arcR > 6;

      // Helper to find intersection of reactance arc with viewport inner margin when zoomed
      const clipArcPoint = (arcCx, arcCy, arcR, rimX, rimY) => {
        if (rimX > 12 && rimX < w - 12 && rimY > 9 && rimY < h - 9) {
          return { x: rimX, y: rimY };
        }
        if (z <= 1.05) return null;
        const cands = [];
        for (const bx of [16, w - 16]) {
          const dx = bx - arcCx;
          if (Math.abs(dx) <= arcR) {
            const dy = Math.sqrt(Math.max(0, arcR * arcR - dx * dx));
            cands.push({ x: bx, y: arcCy + dy }, { x: bx, y: arcCy - dy });
          }
        }
        for (const by of [11, h - 11]) {
          const dy = by - arcCy;
          if (Math.abs(dy) <= arcR) {
            const dx = Math.sqrt(Math.max(0, arcR * arcR - dy * dy));
            cands.push({ x: arcCx + dx, y: by }, { x: arcCx - dx, y: by });
          }
        }
        let best = null;
        let bestDist = Infinity;
        for (const pt of cands) {
          if (!xInArc(arcCx, arcCy, arcR, pt.x, pt.y)) continue;
          const d = Math.hypot(pt.x - rimX, pt.y - rimY);
          if (d < bestDist) { bestDist = d; best = pt; }
        }
        return best;
      };

      for (const s of [1, -1]) {
        const placedX = [];
        for (const x of lblOrder) {
          const v = s * x;
          const den = 1 + v * v;
          const gRe = sign * ((v * v - 1) / den);
          const gIm = sign * ((2 * v) / den);
          const ang = Math.atan2(-gIm, gRe);
          const rimX = cx + Math.cos(ang) * (sR - inset);
          const rimY = cy + Math.sin(ang) * (sR - inset);
          const arcCx = cx + sign * sR;
          const arcCy = cy - sign * (1 / v) * sR;
          const arcR = (1 / Math.abs(v)) * sR;
          const pt = clipArcPoint(arcCx, arcCy, arcR, rimX, rimY);
          if (!pt) continue;
          const collides = placedX.some(q => ((q.x - pt.x) / colW) ** 2 + ((q.y - pt.y) / colH) ** 2 < 1);
          if (collides) continue;
          placedX.push(pt);
          const lbl = Number.isInteger(x) ? String(x) : String(Number(x.toFixed(2)));
          ctx.fillText((s > 0 ? '+' : '−') + lbl, pt.x, pt.y);
        }
      }
    }
    ctx.restore();
  };

  // Polar |Gamma| Grid (Strictly Equally-Spaced Ring Labels!)
  const drawPolar = () => {
    const isFine = state.gridDensity === 'fine';
    const mags = isFine
      ? [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
      : [0.2, 0.4, 0.6, 0.8];
    const degStep = isFine ? 15 : 30;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, sR, 0, Math.PI * 2);
    ctx.clip();

    for (const m of mags) {
      const major = Math.abs(m * 10 - Math.round(m * 5) * 2) < 1e-6;
      ctx.beginPath();
      ctx.arc(cx, cy, sR * m, 0, Math.PI * 2);
      ctx.strokeStyle = major ? pal.polarMaj : pal.polarMin;
      ctx.lineWidth = major ? 1 : 0.75;
      ctx.stroke();
    }
    for (let d = 0; d < 360; d += degStep) {
      const rad = (d * Math.PI) / 180;
      const major = d % 45 === 0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(rad) * sR, cy - Math.sin(rad) * sR);
      ctx.strokeStyle = major ? pal.polarMaj : pal.polarMin;
      ctx.lineWidth = major ? 0.95 : 0.7;
      ctx.stroke();
    }
    ctx.restore();

    if (sR >= 58) {
      ctx.save();
      ctx.font = isFine ? '500 8px ui-monospace, monospace' : '500 9px ui-monospace, monospace';
      ctx.fillStyle = pal.polarLbl;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let lblMags;
      if (sR < 92) lblMags = [0.4, 0.8];
      else if (!isFine || sR < 170) lblMags = [0.2, 0.4, 0.6, 0.8];
      else lblMags = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
      for (const m of lblMags) {
        const pxM = cx + m * sR;
        if (pxM > 12 && pxM < w - 12 && cy > 12 && cy < h - 12) {
          ctx.fillText(m.toFixed(1), pxM, cy - 9);
        }
      }
      ctx.restore();
    }
  };

  if (isPolar) {
    drawPolar();
  } else if (mode === 'dual') {
    drawG(true);
    drawG(false);
  } else if (mode === 'Z') {
    drawG(false);
  } else {
    drawG(true);
  }

  // Real axis + Targets (clipped to unit circle)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, sR, 0, Math.PI * 2);
  ctx.clip();
  if (!isPolar) {
    ctx.beginPath();
    ctx.moveTo(cx - sR, cy);
    ctx.lineTo(cx + sR, cy);
    ctx.strokeStyle = pal.axis;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const pState = slotComps.primaryState || state;
  const f0Now = getFreqHz();
  const isSrcKuro = isKurokawa(pState, f0Now, interpTS);
  const isLdKuro = Boolean(netA && isLoadKurokawa(netA.ZL, pState.Z0));
  const showSlotMarkers = !(slotOpts && slotOpts.showMarkers === false);

  if (!isPolar && state.targets.qEnabled && state.targets.qVal > 0) {
    const Q = state.targets.qVal;
    const rad = Math.hypot(1, 1 / Q);
    ctx.strokeStyle = pal.qStroke;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    for (const s of [1, -1]) {
      ctx.beginPath();
      traceSafeCircle(cx, cy - s * (1 / Q) * sR, rad * sR);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  if (!isPolar && state.targets.refEnabled) {
    const refZ = { re: Number.isFinite(Number(state.targets.refRe)) ? Number(state.targets.refRe) : 50, im: Number.isFinite(Number(state.targets.refIm)) ? Number(state.targets.refIm) : 0 };
    const gRef = C.clampG(zToG(refZ, state.Z0));
    const pRef = g2c(gRef);
    const R = 8;
    const x = pRef.x, y = pRef.y;
    const refCol = isLight ? '#0369a1' : '#38bdf8';
    ctx.save();
    // Symmetric 4-arm star (equal width & height, concave astroid arms, no outer ring)
    ctx.beginPath();
    ctx.moveTo(x, y - R);
    ctx.quadraticCurveTo(x, y, x + R, y);
    ctx.quadraticCurveTo(x, y, x, y + R);
    ctx.quadraticCurveTo(x, y, x - R, y);
    ctx.quadraticCurveTo(x, y, x, y - R);
    ctx.closePath();
    ctx.fillStyle = refCol;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = isSoftLight ? '#c5c7cb' : (isLight ? '#ffffff' : '#252b34');
    ctx.stroke();
    ctx.font = '600 9.5px -apple-system, sans-serif';
    ctx.fillStyle = refCol;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('Ref', x + R + 3, y - 5);
    ctx.restore();
  }
  if (state.targets.matchEnabled) {
    const rho = getTargetRho();
    if (rho > 0 && rho < 1) {
      let pC = null;
      let rC = 0;
      if (isPolar) {
        // In Polar mode we plot Kurokawa power-wave S_p11 / S_p22 directly, so |S_p| = rho is concentric around (0,0)
        pC = { x: cx, y: cy };
        rC = rho;
      } else {
        const Zport = param === 'S22'
          ? (netA && netA.ZL ? netA.ZL : getLoadZ(pState, f0Now, interpTS))
          : (netA && netA.ZS ? netA.ZS : getSourceZ(pState, f0Now, interpTS));
        const circ = calcMismatchCircle(Zport, pState.Z0, rho);
        if (circ && circ.radius > 0) {
          pC = g2c(circ.center);
          rC = circ.radius;
        }
      }
      if (pC && rC > 0) {
        ctx.beginPath();
        ctx.arc(pC.x, pC.y, Math.max(0, rC * sR), 0, Math.PI * 2);
        ctx.fillStyle = pal.matchFill;
        ctx.fill();
        ctx.strokeStyle = pal.matchStroke;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // Smith Chart Matching Topology Zones: Yin-Yang (L-Match / C-Match), r=1 / g=1, or 4-Zone Map
  if (!isPolar && state.targets && state.targets.lMatchZones) {
    const zMode = ['yinyang', 'rg', 'both'].includes(state.targets.lMatchZoneMode) ? state.targets.lMatchZoneMode : 'yinyang';
    const pR1 = g2c({ re: 0.5, im: 0 });
    const pG1 = g2c({ re: -0.5, im: 0 });
    const rHalf = 0.5 * sR;
    const colAmberFill = isLight ? 'rgba(217, 119, 6, 0.085)' : 'rgba(232, 137, 72, 0.095)';
    const colAmberStroke = isLight ? 'rgba(217, 119, 6, 0.58)' : 'rgba(232, 137, 72, 0.62)';
    const colAmberTxt = isLight ? 'rgba(180, 83, 9, 0.90)' : 'rgba(240, 154, 92, 0.92)';
    const colTealFill = isLight ? 'rgba(13, 148, 136, 0.085)' : 'rgba(79, 196, 173, 0.095)';
    const colTealStroke = isLight ? 'rgba(13, 148, 136, 0.58)' : 'rgba(79, 196, 173, 0.62)';
    const colTealTxt = isLight ? 'rgba(15, 118, 110, 0.90)' : 'rgba(122, 226, 206, 0.92)';
    const colBlueFill = isLight ? 'rgba(37, 99, 235, 0.075)' : 'rgba(111, 168, 232, 0.09)';
    const colBlueTxt = isLight ? 'rgba(29, 78, 216, 0.88)' : 'rgba(147, 197, 253, 0.92)';
    const colVioletFill = isLight ? 'rgba(124, 58, 237, 0.075)' : 'rgba(188, 150, 234, 0.09)';
    const colVioletTxt = isLight ? 'rgba(109, 40, 217, 0.88)' : 'rgba(212, 186, 246, 0.92)';

    ctx.save();
    if (zMode === 'yinyang') {
      // Cool Yin half (upper unit circle + g=1 upper excluded + r=1 lower included) — C-Match / HP (Ser C · Sh L)
      ctx.beginPath();
      traceArcPts(cx, cy, sR, 0, -Math.PI, true);
      traceArcPts(pG1.x, pG1.y, rHalf, Math.PI, 2 * Math.PI, false);
      traceArcPts(pR1.x, pR1.y, rHalf, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = colTealFill;
      ctx.fill();

      // Warm Yang half (lower unit circle + g=1 upper included + r=1 lower excluded) — L-Match / LP (Ser L · Sh C)
      ctx.beginPath();
      traceArcPts(cx, cy, sR, 0, Math.PI, true);
      traceArcPts(pG1.x, pG1.y, rHalf, Math.PI, 2 * Math.PI, false);
      traceArcPts(pR1.x, pR1.y, rHalf, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = colAmberFill;
      ctx.fill();

      // Dashed r=1 and g=1 reference circles
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      traceSafeCircle(pR1.x, pR1.y, rHalf);
      ctx.strokeStyle = colTealStroke;
      ctx.stroke();
      ctx.beginPath();
      traceSafeCircle(pG1.x, pG1.y, rHalf);
      ctx.strokeStyle = colAmberStroke;
      ctx.stroke();
      ctx.setLineDash([]);

      // Solid S-curve dividing L-Match and C-Match halves
      ctx.beginPath();
      traceArcPts(pG1.x, pG1.y, rHalf, Math.PI, 2 * Math.PI, true);
      traceArcPts(pR1.x, pR1.y, rHalf, Math.PI, 0, false);
      ctx.strokeStyle = isLight ? 'rgba(51, 65, 85, 0.62)' : 'rgba(226, 232, 240, 0.58)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (sR >= 75) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 9.5px -apple-system, sans-serif';
        ctx.fillStyle = colTealTxt;
        ctx.fillText('C-Match', cx + sR * 0.24, cy - sR * 0.54);
        ctx.font = '600 8.2px -apple-system, sans-serif';
        ctx.fillText('HP · Ser C / Sh L', cx + sR * 0.24, cy - sR * 0.54 + 11);

        ctx.font = '700 9.5px -apple-system, sans-serif';
        ctx.fillStyle = colAmberTxt;
        ctx.fillText('L-Match', cx - sR * 0.24, cy + sR * 0.54);
        ctx.font = '600 8.2px -apple-system, sans-serif';
        ctx.fillText('LP · Ser L / Sh C', cx - sR * 0.24, cy + sR * 0.54 + 11);

        if (sR >= 100) {
          ctx.font = '600 7.8px ui-monospace, monospace';
          ctx.fillStyle = colAmberTxt;
          ctx.fillText('g > 1', pG1.x, pG1.y - 11);
          ctx.fillStyle = colTealTxt;
          ctx.fillText('r > 1', pR1.x, pR1.y + 11);
        }
      }
    } else if (zMode === 'both') {
      // 4-Zone Map: r>1 (upper/lower), g>1 (upper/lower), and outer inductive/capacitive crescents
      ctx.beginPath();
      traceArcPts(pR1.x, pR1.y, rHalf, Math.PI, 2 * Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = colTealFill;
      ctx.fill();

      ctx.beginPath();
      traceArcPts(pR1.x, pR1.y, rHalf, 0, Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = colBlueFill;
      ctx.fill();

      ctx.beginPath();
      traceArcPts(pG1.x, pG1.y, rHalf, Math.PI, 2 * Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = colAmberFill;
      ctx.fill();

      ctx.beginPath();
      traceArcPts(pG1.x, pG1.y, rHalf, 0, Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = colVioletFill;
      ctx.fill();

      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      traceSafeCircle(pR1.x, pR1.y, rHalf);
      ctx.strokeStyle = colTealStroke;
      ctx.stroke();
      ctx.beginPath();
      traceSafeCircle(pG1.x, pG1.y, rHalf);
      ctx.strokeStyle = colAmberStroke;
      ctx.stroke();
      ctx.setLineDash([]);

      if (sR >= 82) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 8px -apple-system, sans-serif';
        ctx.fillStyle = colTealTxt;
        ctx.fillText('r>1, +jX', pR1.x, pR1.y - rHalf * 0.42 - 5);
        ctx.fillText('Sh C / Ser L', pR1.x, pR1.y - rHalf * 0.42 + 5);

        ctx.fillStyle = colBlueTxt;
        ctx.fillText('r>1, −jX', pR1.x, pR1.y + rHalf * 0.42 - 5);
        ctx.fillText('Sh L / Ser C', pR1.x, pR1.y + rHalf * 0.42 + 5);

        ctx.fillStyle = colAmberTxt;
        ctx.fillText('g>1, +jX', pG1.x, pG1.y - rHalf * 0.42 - 5);
        ctx.fillText('Ser L / Sh C', pG1.x, pG1.y - rHalf * 0.42 + 5);

        ctx.fillStyle = colVioletTxt;
        ctx.fillText('g>1, −jX', pG1.x, pG1.y + rHalf * 0.42 - 5);
        ctx.fillText('Ser C / Sh L', pG1.x, pG1.y + rHalf * 0.42 + 5);
      }
    } else {
      // Classic r = 1 and g = 1 circles
      ctx.beginPath();
      traceSafeCircle(pR1.x, pR1.y, rHalf);
      ctx.fillStyle = colTealFill;
      ctx.fill();
      ctx.strokeStyle = colTealStroke;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.stroke();

      ctx.beginPath();
      traceSafeCircle(pG1.x, pG1.y, rHalf);
      ctx.fillStyle = colAmberFill;
      ctx.fill();
      ctx.strokeStyle = colAmberStroke;
      ctx.stroke();
      ctx.setLineDash([]);

      if (sR >= 75) {
        ctx.font = '600 9.5px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = colTealTxt;
        ctx.fillText('r > 1', pR1.x, pR1.y - 6);
        ctx.fillText('Shunt 1st', pR1.x, pR1.y + 6);
        ctx.fillStyle = colAmberTxt;
        ctx.fillText('g > 1', pG1.x, pG1.y - 6);
        ctx.fillText('Series 1st', pG1.x, pG1.y + 6);
        if (sR >= 92) {
          ctx.font = '600 8px -apple-system, sans-serif';
          ctx.fillStyle = isLight ? 'rgba(51, 65, 85, 0.72)' : 'rgba(203, 213, 225, 0.76)';
          ctx.fillText('+jX · C 1st / Both', cx, cy - sR * 0.68);
          ctx.fillText('−jX · L 1st / Both', cx, cy + sR * 0.68);
        }
      }
    }
    ctx.restore();
  }

  // Shaded Target & Forbidden (Keep-out) Smith/Polar Regions
  const smithRegions = Array.isArray(state.targets && state.targets.regions)
    ? state.targets.regions.filter(r => r && r.enabled !== false && r.scope === 'smith')
    : [];
  if (smithRegions.length) {
    for (const reg of smithRegions) {
      const isForb = reg.kind === 'forbidden';
      const fillCol = isForb
        ? (isLight ? 'rgba(185, 28, 28, 0.07)' : 'rgba(224, 108, 108, 0.08)')
        : (isLight ? 'rgba(13, 148, 136, 0.07)' : 'rgba(79, 196, 173, 0.08)');
      const strokeCol = isForb
        ? (isLight ? 'rgba(185, 28, 28, 0.55)' : 'rgba(224, 108, 108, 0.6)')
        : (isLight ? 'rgba(13, 148, 136, 0.55)' : 'rgba(79, 196, 173, 0.6)');
      const v = Number(reg.val);
      if (!Number.isFinite(v) || v <= 0) continue;
      if ((reg.smithType === 'rl' || reg.smithType === 'vswr')) {
        const rhoR = reg.smithType === 'rl' ? Math.pow(10, -v / 20) : (v > 1 ? (v - 1) / (v + 1) : 0);
        if (rhoR > 0 && rhoR < 1) {
          ctx.save();
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          if (isForb) {
            ctx.arc(cx, cy, sR, 0, Math.PI * 2);
            ctx.arc(cx, cy, rhoR * sR, 0, Math.PI * 2, true);
            ctx.fill('evenodd');
          } else {
            ctx.arc(cx, cy, rhoR * sR, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.beginPath();
          ctx.arc(cx, cy, rhoR * sR, 0, Math.PI * 2);
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      } else if (!isPolar && reg.smithType === 'q') {
        const Q = v;
        const rad = Math.hypot(1, 1 / Q);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, sR, 0, Math.PI * 2);
        ctx.clip();
        if (isForb) {
          // Exact symmetric split across y=cy: for y<cy boundary is lower Q circle; for y>=cy boundary is upper Q circle
          ctx.fillStyle = fillCol;
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx - sR, cy - sR, 2 * sR, sR);
          ctx.clip();
          ctx.beginPath();
          traceSafeCircle(cx, cy, sR);
          traceSafeCircle(cx, cy + (1 / Q) * sR, rad * sR, true);
          ctx.fill('evenodd');
          ctx.restore();
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx - sR, cy, 2 * sR, sR);
          ctx.clip();
          ctx.beginPath();
          traceSafeCircle(cx, cy, sR);
          traceSafeCircle(cx, cy - (1 / Q) * sR, rad * sR, true);
          ctx.fill('evenodd');
          ctx.restore();
        } else {
          ctx.beginPath();
          traceSafeCircle(cx, cy - (1 / Q) * sR, rad * sR);
          ctx.clip();
          ctx.beginPath();
          traceSafeCircle(cx, cy + (1 / Q) * sR, rad * sR);
          ctx.clip();
          ctx.fillStyle = fillCol;
          ctx.fillRect(cx - sR, cy - sR, 2 * sR, 2 * sR);
        }
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 3]);
        for (const s of [1, -1]) {
          ctx.beginPath();
          traceSafeCircle(cx, cy - s * (1 / Q) * sR, rad * sR);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }
  ctx.restore();

  // Unit Circle Rim + Strictly Equally-Spaced Outer Reflection Angle Ticks
  ctx.beginPath();
  traceSafeCircle(cx, cy, sR);
  ctx.strokeStyle = pal.rim;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Advanced-only Source / Load Stability Circles overlay (Pozar Eq. 12.14 / 12.16)
  if (state.showStabilityCircles && !state._ignoreParasitics && !isPolar && !isEmptyInspect && slotComps.primary.length && !isOnePortNetwork(slotComps.primary)) {
    const pStSc = slotComps.primaryState || state;
    const pSNow = calcPortS2P(slotComps.primary, pStSc, f0Now, interpTS);
    const sc = calcStabilityCircles(pSNow.s0 || pSNow);
    const circ = param === 'S22' ? sc.load : sc.source;
    if (circ && circ.radius > 1e-4) {
      const cPt = g2c(circ.center);
      const cRad = circ.radius * sR;
      ctx.save();
      ctx.beginPath();
      traceSafeCircle(cx, cy, baseOuterR);
      ctx.clip();
      const stabCol = isLight ? '#dc2626' : '#f07178';
      const stabFill = isLight ? 'rgba(220,38,38,0.10)' : 'rgba(240,113,120,0.13)';
      if (circ.unstableInside) {
        ctx.beginPath();
        traceSafeCircle(cPt.x, cPt.y, cRad);
        ctx.fillStyle = stabFill;
        ctx.fill();
      } else {
        ctx.beginPath();
        traceSafeCircle(cx, cy, baseOuterR, false);
        traceSafeCircle(cPt.x, cPt.y, cRad, true);
        ctx.fillStyle = stabFill;
        ctx.fill('evenodd');
      }
      ctx.beginPath();
      traceSafeCircle(cPt.x, cPt.y, cRad);
      ctx.strokeStyle = stabCol;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      const lbl = `${param === 'S22' ? 'Load' : 'Source'} Stab. (unstable ${circ.unstableInside ? 'inside' : 'outside'})`;
      ctx.font = '600 8.5px -apple-system, sans-serif';
      const lw = ctx.measureText(lbl).width + 10;
      const lx = Math.max(6, Math.min(w - lw - 6, cx - lw / 2));
      const ly = Math.min(h - 20, cy + sR - 18);
      ctx.fillStyle = pal.legendBg;
      ctx.strokeStyle = stabCol;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.roundRect(lx, ly, lw, 15, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = stabCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, lx + lw / 2, ly + 7.6);
      ctx.restore();
    }
  }

  if (sR >= 54) {
    ctx.save();
    ctx.font = sR < 85 ? '500 8px ui-monospace, monospace' : '500 8.5px ui-monospace, monospace';
    ctx.fillStyle = pal.tickLbl;
    ctx.strokeStyle = pal.tick;
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const isFineGrid = state.gridDensity === 'fine';
    const lblStep = (isFineGrid && sR >= 112) ? 30 : (sR >= 76 ? 45 : 90);
    const tickStep = (isFineGrid && lblStep === 30 && sR >= 135) ? 15 : lblStep;
    const lblOffset = sR < 85 ? 6.5 : 7;

    for (let deg = -180 + tickStep; deg <= 180; deg += tickStep) {
      const d = deg === -180 ? 180 : deg;
      const isLbl = Math.abs(d) % lblStep === 0;
      const rad = (-d * Math.PI) / 180;
      const cR = Math.cos(rad);
      const sRad = Math.sin(rad);
      const x1 = cx + cR * sR;
      const y1 = cy + sRad * sR;
      const tickLen = isLbl ? 4 : 2.5;
      const x2 = cx + cR * (sR + tickLen);
      const y2 = cy + sRad * (sR + tickLen);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (isLbl) {
        const lx = cx + cR * (sR + lblOffset);
        const ly = cy + sRad * (sR + lblOffset);
        ctx.textAlign = cR > 0.25 ? 'left' : (cR < -0.25 ? 'right' : 'center');
        ctx.textBaseline = sRad > 0.25 ? 'top' : (sRad < -0.25 ? 'bottom' : 'middle');
        if (lx > 4 && lx < w - 4 && ly > 4 && ly < h - 4) {
          const dTxt = d < 0 ? `−${Math.abs(d)}°` : `${d}°`;
          ctx.fillText(dTxt, lx, ly);
        }
      }
    }
    ctx.restore();
  }

  // Optional Smith Chart Helper Overlay (Inductive / Capacitive / Short / Open / Match / Motion hints)
  if (state.showSmithGuide && !isPolar && sR >= 55) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, sR, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.06)' : 'rgba(232, 168, 72, 0.07)';
    ctx.fillRect(cx - sR, cy - sR, sR * 2, sR);
    ctx.fillStyle = isLight ? 'rgba(37, 99, 235, 0.06)' : 'rgba(111, 168, 232, 0.07)';
    ctx.fillRect(cx - sR, cy, sR * 2, sR);

    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.35)' : 'rgba(220, 228, 238, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx - sR, cy);
    ctx.lineTo(cx + sR, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const drawGuidePill = (px, py, txt, fg, align = 'center', baseline = 'middle', fontSize = 9.5) => {
      if (px < 4 || px > w - 4 || py < 4 || py > h - 4) return;
      ctx.save();
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
      const tw = ctx.measureText(txt).width;
      const bw = tw + 10;
      const bh = fontSize + 6;
      const bx = align === 'left' ? px : (align === 'right' ? px - bw : px - bw / 2);
      const by = baseline === 'top' ? py : (baseline === 'bottom' ? py - bh : py - bh / 2);
      ctx.fillStyle = pal.legendBg;
      ctx.strokeStyle = fg;
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4);
      else ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    };

    const drawGuideDot = (gx, gy, col) => {
      const p = g2c(C.c(gx, gy));
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = pal.surface;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      return p;
    };

    const indCol = isLight ? '#b45309' : '#e5b55a';
    const capCol = isLight ? '#1d4ed8' : '#6fa8e8';
    const matchCol = isLight ? '#0f766e' : '#4fc4ad';
    const endCol = isLight ? '#334155' : '#dce4ee';
    const fs = sR < 105 ? 8.2 : 9.5;

    drawGuidePill(cx, cy - sR * 0.56, 'Inductive (+jX)', indCol, 'center', 'middle', fs + 0.5);
    drawGuidePill(cx, cy + sR * 0.56, 'Capacitive (−jX)', capCol, 'center', 'middle', fs + 0.5);
    if (sR >= 100) {
      drawGuidePill(cx, cy - sR * 0.36, 'Series L (↻) · Shunt L (↺)', pal.legendTxt, 'center', 'middle', 8.2);
      drawGuidePill(cx, cy + sR * 0.36, 'Series C (↺) · Shunt C (↻)', pal.legendTxt, 'center', 'middle', 8.2);
      drawGuidePill(cx + sR * 0.38, cy - 11, 'Pure R (X = 0)', endCol, 'center', 'bottom', 8);
    }

    const pShort = drawGuideDot(-1, 0, endCol);
    const pOpen = drawGuideDot(1, 0, endCol);
    const pMatch = drawGuideDot(0, 0, matchCol);
    drawGuidePill(pShort.x + 6, pShort.y - 12, 'Short (0 Ω)', endCol, 'left', 'bottom', 8.5);
    drawGuidePill(pOpen.x - 6, pOpen.y - 12, 'Open (∞ Ω)', endCol, 'right', 'bottom', 8.5);
    drawGuidePill(pMatch.x, pMatch.y + 12, 'Match (Z₀)', matchCol, 'center', 'top', 8.5);
  }

  if (isEmptyInspect) return;

  // Frequency Sweep Locus + Multi-Range Trace Subset Highlighting
  const activeBands = state.sweepEnabled
    ? (state.traceSubsets || []).filter(b => b.enabled !== false && b.fStopMHz > b.fStartMHz)
    : [];

  const monoComps = Boolean((slotOpts && slotOpts.monoComps) || state.colorComponents === false);
  const monoTraceCols = isLight ? ['#1e293b', '#475569'] : ['#e2e8f0', '#94a3b8'];

  const evalGammaAt = (comps, f, stObj = pState) => {
    if (isPolar) {
      const pS = calcPortS2P(comps, stObj, f, interpTS);
      return param === 'S22' ? pS.s22 : pS.s11;
    }
    return param === 'S22'
      ? computeOutputRefl(comps, stObj, f, interpTS)
      : computeNet(comps, stObj, f, 1, interpTS).gammaIn;
  };

  // Component Step-by-Step Traces in True Physical Γ-Plane (real-Z0 Smith chart only) — drawn UNDER frequency sweep
  const drawArrow = (x, y, ang, col, sz = 7) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-sz, -sz * 0.44);
    ctx.lineTo(-sz * 0.72, 0);
    ctx.lineTo(-sz, sz * 0.44);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.restore();
  };

  const drawInv = (p1, p2) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.strokeStyle = pal.invLine;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 16) {
      drawArrow(
        p1.x + (p2.x - p1.x) * 0.68,
        p1.y + (p2.y - p1.y) * 0.68,
        Math.atan2(p2.y - p1.y, p2.x - p1.x),
        pal.invLine,
        5.5
      );
    }
    ctx.restore();
  };

  const drawTraces = (net, isSec, isRev = false) => {
    if (!state.showTraces || isPolar || !net) return;
    const usePivot = Boolean(state.showZYPivot) && !isSec && (mode === 'Z' || mode === 'Y');
    let plane = mode === 'Y' ? 'Y' : 'Z';
    let currP = isRev ? net.gammaS : net.gammaL;
    const hiId = (isSec || (slotOpts && slotOpts.ignoreSelection)) ? null : (state.hoveredCompId ?? state.selectedCompId);
    const allComps = slotComps.primary || [];
    net.traces.forEach((tr, trIdx) => {
      const isHi = hiId === tr.comp.id;
      const isTS = tr.comp.type === 'touchstone';
      const traceCol = monoComps ? monoTraceCols[trIdx % monoTraceCols.length] : tr.comp.color;
      let inv = false;
      if (usePivot) {
        const tp = tr.shunt ? 'Y' : 'Z';
        if (plane !== tp) {
          const nxt = C.neg(currP);
          drawInv(g2c(currP), g2c(nxt));
          plane = tp;
          currP = nxt;
        }
        inv = (mode === 'Z' && plane === 'Y') || (mode === 'Y' && plane === 'Z');
      }
      const pts = tr.pts.map(g => g2c(inv ? C.neg(g) : g));
      ctx.save();
      ctx.globalAlpha = isSec ? 0.44 : (hiId !== null && !isHi ? 0.40 : 1);
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = traceCol;
      ctx.lineWidth = isSec ? 2.0 : (isHi ? 3.8 : 3.0);
      if (isTS) ctx.setLineDash([2.5, 4.5]);
      else if (isSec) ctx.setLineDash([5, 4]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
      if (!isSec && pts.length >= 4 && Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y) > 9) {
        const pT = pts[pts.length - 1];
        const pP = pts[pts.length - 4];
        drawArrow(pT.x, pT.y, Math.atan2(pT.y - pP.y, pT.x - pP.x), traceCol, isHi ? 8.2 : 7.0);
      }
      if (!isSec && monoComps && pts.length >= 3 && Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y) > 20) {
        const des = getCompDesignator(allComps, tr.comp.id);
        if (des) {
          const pm = pts[Math.floor(pts.length / 2)];
          ctx.font = '700 8.5px ui-monospace, monospace';
          const tw = ctx.measureText(des).width;
          const bw = tw + 6;
          const bh = 13;
          ctx.fillStyle = pal.legendBg;
          ctx.strokeStyle = traceCol;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(pm.x - bw / 2, pm.y - bh / 2, bw, bh, 3);
          else ctx.rect(pm.x - bw / 2, pm.y - bh / 2, bw, bh);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pal.legendTxt;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(des, pm.x, pm.y + 0.5);
        }
      }
      ctx.restore();
      currP = inv ? C.neg(tr.end) : tr.end;
    });
    if (usePivot && ((mode === 'Z' && plane === 'Y') || (mode === 'Y' && plane === 'Z'))) {
      drawInv(g2c(currP), g2c(isRev ? net.gammaOut : net.gammaIn));
    }
  };

  if (state.showTraces && mode !== 'polar') {
    if (param === 'S11') {
      for (const ov of overlays) {
        const ovNet = computeNet(ov.comps, ov.portState || state, f0Now, 36, interpTS);
        drawTraces(ovNet, true, false);
      }
      drawTraces(netA, false, false);
    } else {
      for (const ov of overlays) {
        const ovRev = computeNetReverse(ov.comps, ov.portState || state, f0Now, 36, interpTS);
        drawTraces(ovRev, true, true);
      }
      const revA = computeNetReverse(slotComps.primary, pState, f0Now, 72, interpTS);
      drawTraces(revA, false, true);
    }
  }

  // Frequency Sweep — drawn OVER component traces, slightly narrower so underlying traces remain visible
  const hideOnePortS22 = param === 'S22' && isOnePortNetwork(slotComps.primary) && !overlays.some(ov => !isOnePortNetwork(ov.comps));
  if (state.sweepEnabled && !hideOnePortS22) {
    const { fS, fE } = getSpan();
    const N = Math.max(11, Math.min(10001, state.sweepPts || 81));

    // Frequency-dependent conjugate target ghost trace (Z_S*(f) on S11, Z_L*(f) on S22) on real-Z0 Smith chart
    if (!isPolar) {
      const hasFreqSrcTarget = param === 'S11' && pState.sourceMode === 's1p' && pState.sourceS1P && pState.sourceS1P.tsData;
      const hasFreqLoadTarget = param === 'S22' && pState.loadMode === 's1p' && pState.loadS1P && pState.loadS1P.tsData;
      if (hasFreqSrcTarget || hasFreqLoadTarget) {
        const tgFreqs = buildPlotFreqGrid(null, pState, fS, fE, N);
        if (tgFreqs.length) {
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < tgFreqs.length; i++) {
            const f = tgFreqs[i];
            const zT = hasFreqSrcTarget
              ? getSourceZ(pState, f, interpTS)
              : getLoadZ(pState, f, interpTS);
            const pt = g2c(zToG(C.conj(zT), pState.Z0));
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.strokeStyle = pal.zscCol;
          ctx.globalAlpha = 0.52;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    }

    const drawSweep = (comps, isSec, ovColor = null, stObj = pState) => {
      const freqs = buildPlotFreqGrid(comps, stObj, fS, fE, N);
      if (!freqs.length) return;
      const pts = [];
      for (let i = 0; i < freqs.length; i++) {
        const f = freqs[i];
        pts.push({ f, p: g2c(evalGammaAt(comps, f, stObj)) });
      }
      ctx.save();
      ctx.beginPath();
      pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.p.x, pt.p.y) : ctx.lineTo(pt.p.x, pt.p.y)));
      if (isSec) {
        ctx.strokeStyle = ovColor || pal.sweepSec;
        ctx.globalAlpha = ovColor ? 0.78 : 1;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
      } else if (activeBands.length) {
        ctx.strokeStyle = pal.sweepDim;
        ctx.lineWidth = 1.35;
      } else {
        const _inspPopCount = state.activeWorkspace === 'inspect'
          ? (state.circuitOrder || []).filter(k => (state.circuits[k] || []).length > 0).length
          : 0;
        const _inspPrimMeta = (state.activeWorkspace === 'inspect' && (overlays.length > 0 || _inspPopCount >= 2) && slotComps.tag)
          ? getCircuitMeta(slotComps.tag)
          : null;
        ctx.strokeStyle = (_inspPrimMeta && _inspPrimMeta.color)
          ? _inspPrimMeta.color
          : (param === 'S22' ? pal.s22Col : pal.sweepMain);
        ctx.lineWidth = 1.75;
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      if (!isSec && activeBands.length && pts.length >= 2) {
        const fMinPts = pts[0].f;
        const fMaxPts = pts[pts.length - 1].f;
        for (const band of activeBands) {
          const bStart = Math.max(fMinPts, band.fStartMHz * 1e6);
          const bStop = Math.min(fMaxPts, band.fStopMHz * 1e6);
          if (!(bStop > bStart)) continue;
          const pStart = smInterpPt(pts, bStart);
          const pStop = smInterpPt(pts, bStop);
          const bandPts = [];
          if (pStart) bandPts.push(pStart);
          for (const pt of pts) {
            if (pt.f > bStart && pt.f < bStop) {
              if (pt.p && Number.isFinite(pt.p.x) && Number.isFinite(pt.p.y)) {
                bandPts.push({ x: pt.p.x, y: pt.p.y });
              } else {
                bandPts.push(null);
              }
            }
          }
          if (pStop) bandPts.push(pStop);
          ctx.save();
          ctx.beginPath();
          let started = false;
          for (const bp of bandPts) {
            if (!bp || !Number.isFinite(bp.x) || !Number.isFinite(bp.y)) {
              started = false;
              continue;
            }
            if (!started) { ctx.moveTo(bp.x, bp.y); started = true; }
            else ctx.lineTo(bp.x, bp.y);
          }
          ctx.strokeStyle = band.color || '#0d9488';
          ctx.lineWidth = 2.15;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    if (
      !isEmptyInspect &&
      state.showTolerances !== false &&
      !state._ignoreTolerances &&
      typeof document !== 'undefined' &&
      hasActiveTolerances(slotComps.primary, pState)
    ) {
      const tolSweep = evalToleranceSweep(slotComps.primary, pState, fS, fE, Math.min(45, N), interpTS);
      if (tolSweep && tolSweep.length >= 2) {
        const ptKey = isPolar
          ? (param === 'S22' ? 'polarS22Pts' : 'polarS11Pts')
          : (param === 'S22' ? 's22Pts' : 's11Pts');
        const tw = Math.max(1, Math.ceil(w));
        const th = Math.max(1, Math.ceil(h));
        if (!_tolCanvas) _tolCanvas = document.createElement('canvas');
        if (_tolCanvas.width !== tw || _tolCanvas.height !== th) {
          _tolCanvas.width = tw;
          _tolCanvas.height = th;
        }
        const tctx = _tolCanvas.getContext('2d');
        tctx.clearRect(0, 0, tw, th);
        const ribCol = param === 'S22' ? pal.s22Col : pal.sweepMain;
        tctx.fillStyle = ribCol;
        tctx.strokeStyle = ribCol;
        tctx.lineCap = 'round';
        tctx.lineJoin = 'round';
        for (let i = 0; i < tolSweep.length - 1; i++) {
          const ptsA = (tolSweep[i][ptKey] || []).map(g2c);
          const ptsB = (tolSweep[i + 1][ptKey] || []).map(g2c);
          const combined = ptsA.concat(ptsB);
          const hull = convexHull2D(combined);
          if (hull.length >= 3) {
            tctx.beginPath();
            hull.forEach((hp, hi) => (hi === 0 ? tctx.moveTo(hp.x, hp.y) : tctx.lineTo(hp.x, hp.y)));
            tctx.closePath();
            tctx.fill();
            tctx.lineWidth = 3.5;
            tctx.stroke();
          } else if (hull.length === 2) {
            tctx.beginPath();
            tctx.moveTo(hull[0].x, hull[0].y);
            tctx.lineTo(hull[1].x, hull[1].y);
            tctx.lineWidth = 5;
            tctx.stroke();
          }
        }
        ctx.save();
        ctx.globalAlpha = isLight ? 0.22 : 0.17;
        ctx.drawImage(_tolCanvas, 0, 0, w, h);
        ctx.restore();
      }
    }

    for (const ov of overlays) {
      drawSweep(ov.comps, true, ov.meta && ov.meta.color, ov.portState || state);
    }
    drawSweep(slotComps.primary, false, null, pState);

    if (activeBands.length && state.showBandLegend !== false && w >= 180) {
      ctx.save();
      ctx.font = '500 9.5px -apple-system, sans-serif';
      const padX = 7;
      const rowH = 15;
      const boxH = activeBands.length * rowH + 8;
      let maxTw = 0;
      const labels = activeBands.map(b => b.name?.trim() || fmtFreqSpan(b.fStartMHz * 1e6, b.fStopMHz * 1e6, state.freqUnitPref));
      labels.forEach(l => { maxTw = Math.max(maxTw, ctx.measureText(l).width); });
      const boxW = Math.min(w - 56, maxTw + 26);
      const bx = 8;
      const hasBottomNote = isPolar && w >= 170 && ((param === 'S11' && isSrcKuro) || (param === 'S22' && isLdKuro));
      const by = h - boxH - (hasBottomNote ? 22 : 8);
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
        ctx.fillStyle = activeBands[i].color || '#3cd0b0';
        ctx.fillRect(bx + padX, ly - 2, 9, 4);
        ctx.fillStyle = pal.legendTxt;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(l, bx + padX + 13, ly);
      });
      ctx.restore();
      ctx.restore();
    }
  }

  // Subscripted Marker Label Helper with Smart Collision Avoidance
  const placedLabels = [];
  const drawSubLabel = (ax, ay, main, sub, col, prefIdx = 0) => {
    ctx.save();
    ctx.font = '600 10.5px -apple-system, Inter, sans-serif';
    const mw = ctx.measureText(main).width;
    ctx.font = '600 7.5px -apple-system, Inter, sans-serif';
    const sw = ctx.measureText(sub).width;
    const lw = mw + sw + 3;
    const lh = 13;

    const offsets = [
      { dx: 9, dy: -6 },
      { dx: 9, dy: 12 },
      { dx: -(lw + 9), dy: -6 },
      { dx: -(lw + 9), dy: 12 },
      { dx: -lw / 2, dy: -12 },
      { dx: -lw / 2, dy: 18 }
    ];
    const order = [prefIdx, 0, 1, 2, 3, 4, 5].filter((v, i, a) => a.indexOf(v) === i);

    let best = null;
    for (const idx of order) {
      const o = offsets[idx];
      const lx = ax + o.dx;
      const ly = ay + o.dy;
      const box = { x1: lx - 2, y1: ly - lh + 2, x2: lx + lw + 2, y2: ly + 4 };
      const inBounds = box.x1 >= 4 && box.x2 <= w - 4 && box.y1 >= 4 && box.y2 <= h - 4;
      const overlaps = placedLabels.some(b =>
        !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)
      );
      if (inBounds && !overlaps) {
        best = { lx, ly, box };
        break;
      }
      if (!best && inBounds) best = { lx, ly, box };
    }
    if (!best) {
      const o = offsets[prefIdx];
      best = { lx: ax + o.dx, ly: ay + o.dy, box: { x1: ax + o.dx, y1: ay + o.dy - lh, x2: ax + o.dx + lw, y2: ay + o.dy + 4 } };
    }
    placedLabels.push(best.box);

    ctx.fillStyle = col;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = '600 10.5px -apple-system, Inter, sans-serif';
    ctx.fillText(main, best.lx, best.ly);
    ctx.font = '600 7.5px -apple-system, Inter, sans-serif';
    ctx.fillText(sub, best.lx + mw + 0.5, best.ly + 3);
    ctx.restore();
  };

  if (!isPolar) {
    if (param === 'S11' && isSrcKuro) {
      const pC = g2c(netA.gammaSConj);
      ctx.save();
      ctx.strokeStyle = pal.zscCol;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pC.x, pC.y, 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pC.x - 8, pC.y);
      ctx.lineTo(pC.x + 8, pC.y);
      ctx.moveTo(pC.x, pC.y - 8);
      ctx.lineTo(pC.x, pC.y + 8);
      ctx.stroke();
      ctx.restore();
      drawSubLabel(pC.x, pC.y, 'Z', 'S*', pal.zscCol, 1);

      const pS = g2c(netA.gammaS);
      ctx.save();
      ctx.translate(pS.x, pS.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = pal.zsFill;
      ctx.strokeStyle = pal.zsStroke;
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.restore();
      drawSubLabel(pS.x, pS.y, 'Z', 'S', pal.zsLbl, 2);
    } else if (param === 'S22') {
      if (isLdKuro) {
        const gLC = zToG(C.conj(netA.ZL), pState.Z0);
        const pLC = g2c(gLC);
        ctx.save();
        ctx.strokeStyle = pal.zscCol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pLC.x, pLC.y, 6.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(pLC.x - 8, pLC.y);
        ctx.lineTo(pLC.x + 8, pLC.y);
        ctx.moveTo(pLC.x, pLC.y - 8);
        ctx.lineTo(pLC.x, pLC.y + 8);
        ctx.stroke();
        ctx.restore();
        drawSubLabel(pLC.x, pLC.y, 'Z', 'L*', pal.zscCol, 1);

        const pL = g2c(netA.gammaL);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pL.x, pL.y, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = pal.zlFill;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = pal.zlStroke;
        ctx.stroke();
        ctx.restore();
        drawSubLabel(pL.x, pL.y, 'Z', 'L', pal.zlLbl, 2);
      }
      if (state.activeWorkspace !== 'inspect' && (state.showTraces || isSrcKuro) && netA && netA.gammaS) {
        const pS = g2c(netA.gammaS);
        ctx.save();
        ctx.translate(pS.x, pS.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = pal.zsFill;
        ctx.strokeStyle = pal.zsStroke;
        ctx.lineWidth = 1.5;
        ctx.fillRect(-4.5, -4.5, 9, 9);
        ctx.strokeRect(-4.5, -4.5, 9, 9);
        ctx.restore();
        drawSubLabel(pS.x, pS.y, 'Z', 'S', pal.zsLbl, 2);
      }
    }
  }

  // Overlay Compare / Multi-Touchstone Circuit Markers (up to 12 circuits)
  for (const ov of overlays) {
    const gOv = evalGammaAt(ov.comps, f0Now, ov.portState || state);
    const pO = g2c(gOv);
    const ovCol = (ov.meta && ov.meta.color) || pal.secStroke;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pO.x, pO.y, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = pal.secFill;
    ctx.fill();
    ctx.strokeStyle = ovCol;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([2.5, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(pO.x, pO.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = ovCol;
    ctx.fill();
    ctx.restore();
    if (isPolar) {
      drawSubLabel(pO.x, pO.y, 'S', `${param === 'S22' ? '22' : '11'},${ov.key}`, ovCol, 3);
    } else if (param === 'S22') {
      drawSubLabel(pO.x, pO.y, 'Z', `out,${ov.key}`, ovCol, 3);
    } else {
      drawSubLabel(pO.x, pO.y, 'Z', `in,${ov.key}`, ovCol, 3);
    }
  }

  // Digital Frequency Markers (V-shaped ▽ tip on trace)
  const deltaCol = isLight ? '#d97706' : '#e88948';
  const deltaTxtCol = isLight ? '#b45309' : '#f09a5c';
  if (showSlotMarkers && !hideOnePortS22 && state.markers && state.markers.length) {
    const { fS: mkFS, fE: mkFE } = getSpan();
    const tol = Math.max(1e-3, (mkFE - mkFS) * 1e-6);
    state.markers.forEach((mk, idx) => {
      if (!state.showMarkers && mk.pinned === false) return;
      if (mk.fHz < mkFS - tol || mk.fHz > mkFE + tol) return;
      const refIdx = (mk.deltaRefId !== null && mk.deltaRefId !== undefined)
        ? state.markers.findIndex(x => x.id === mk.deltaRefId)
        : -1;
      const refMk = (refIdx >= 0 && state.markers[refIdx] !== mk) ? state.markers[refIdx] : null;
      const gM = evalGammaAt(slotComps.primary, mk.fHz, pState);
      const pM = g2c(gM);
      const isActMk = state.activeMarkerId === mk.id;
      const hw = isActMk ? 5.5 : 4.5;
      const mh = isActMk ? 9.5 : 8;
      const fillCol = refMk ? deltaCol : pal.mkFill;
      const lblCol = refMk ? deltaCol : pal.mkLbl;
      ctx.save();
      if (isActMk) {
        ctx.beginPath();
        ctx.arc(pM.x, pM.y - mh * 0.45, 9.5, 0, Math.PI * 2);
        ctx.strokeStyle = fillCol;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.moveTo(pM.x, pM.y);
      ctx.lineTo(pM.x - hw, pM.y - mh);
      ctx.lineTo(pM.x + hw, pM.y - mh);
      ctx.closePath();
      ctx.fillStyle = fillCol;
      ctx.fill();
      ctx.lineWidth = isActMk ? 1.6 : 1.2;
      ctx.strokeStyle = pal.mkStroke;
      ctx.stroke();
      ctx.restore();
      drawSubLabel(pM.x, pM.y - mh * 0.5, refMk ? 'ΔM' : 'M', String(idx + 1), lblCol, 0);
    });
  }

  // Component Tolerance Region at f₀ (Smooth Arc for 1 Axis, Convex Hull Polygon for 2+ Axes)
  if (
    !isEmptyInspect &&
    state.showTolerances !== false &&
    !state._ignoreTolerances &&
    hasActiveTolerances(slotComps.primary, pState)
  ) {
    const tolF0 = evalToleranceAtF0(slotComps.primary, pState, f0Now, interpTS);
    if (tolF0) {
      const rawPts = isPolar
        ? (param === 'S22' ? tolF0.polarS22Pts : tolF0.polarS11Pts)
        : (param === 'S22' ? tolF0.s22Pts : tolF0.s11Pts);
      const cPts = rawPts.map(g2c);
      const matchMiss = state.targets.matchEnabled && (state.targets.matchMode === 'rl'
        ? tolF0.worstMinRL < state.targets.matchVal
        : tolF0.worstMaxVSWR > state.targets.matchVal);
      const qMiss = state.targets.qEnabled && tolF0.worstMaxQ > state.targets.qVal;
      const tolCol = (matchMiss || qMiss)
        ? (isLight ? '#dc2626' : '#f87171')
        : (param === 'S22' ? pal.s22Col : pal.zinCol);

      if (tolF0.singleAxis && cPts.length >= 2) {
        const arcPts = cPts.slice(1);
        if (arcPts.length >= 2) {
          ctx.save();
          ctx.beginPath();
          arcPts.forEach((ap, ai) => (ai === 0 ? ctx.moveTo(ap.x, ap.y) : ctx.lineTo(ap.x, ap.y)));
          ctx.strokeStyle = tolCol;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 8.5;
          ctx.globalAlpha = isLight ? 0.25 : 0.22;
          ctx.stroke();

          ctx.lineWidth = 1.4;
          ctx.globalAlpha = 0.85;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          [arcPts[0], arcPts[arcPts.length - 1]].forEach(ep => {
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, 2.3, 0, Math.PI * 2);
            ctx.fillStyle = tolCol;
            ctx.fill();
          });
          ctx.restore();
        }
      } else {
        const hull = convexHull2D(cPts);
        if (hull.length >= 3) {
          ctx.save();
          ctx.beginPath();
          hull.forEach((hp, hi) => (hi === 0 ? ctx.moveTo(hp.x, hp.y) : ctx.lineTo(hp.x, hp.y)));
          ctx.closePath();
          ctx.fillStyle = tolCol;
          ctx.globalAlpha = isLight ? 0.24 : 0.21;
          ctx.fill();
          ctx.strokeStyle = tolCol;
          ctx.globalAlpha = 0.82;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([3.5, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        } else if (hull.length === 2) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(hull[0].x, hull[0].y);
          ctx.lineTo(hull[1].x, hull[1].y);
          ctx.strokeStyle = tolCol;
          ctx.lineCap = 'round';
          ctx.lineWidth = 8;
          ctx.globalAlpha = isLight ? 0.25 : 0.22;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  const showTag = state.compareMode || overlays.length > 0 || slotComps.pinned;
  if (isPolar) {
    // Polar chart plots exact Kurokawa power-wave S_p11 / S_p22 where origin = exact conjugate match
    const gP = evalGammaAt(slotComps.primary, f0Now, pState);
    const pP = g2c(gP);
    const ptCol = param === 'S22' ? pal.s22Col : pal.zinCol;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pP.x, pP.y, 7, 0, Math.PI * 2);
    ctx.strokeStyle = ptCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pP.x, pP.y, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = ptCol;
    ctx.fill();
    ctx.restore();
    const sSub = param === 'S22' ? '22' : '11';
    drawSubLabel(pP.x, pP.y, 'S', showTag ? `${sSub},${slotComps.tag}` : sSub, ptCol, 0);

    if (w >= 170 && ((param === 'S11' && isSrcKuro) || (param === 'S22' && isLdKuro))) {
      smDrawSubNote(ctx, 8, h - 6, param, pal.polarLbl);
    }
  } else if (param === 'S11') {
    if (state.activeWorkspace !== 'inspect') {
      const pL = g2c(netA.gammaL);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pL.x, pL.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = pal.zlFill;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = pal.zlStroke;
      ctx.stroke();
      ctx.restore();
      drawSubLabel(pL.x, pL.y, 'Z', 'L', pal.zlLbl, 1);
    }

    const pIn = g2c(netA.gammaIn);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pIn.x, pIn.y, 7, 0, Math.PI * 2);
    ctx.strokeStyle = pal.zinCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pIn.x, pIn.y, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = pal.zinCol;
    ctx.fill();
    ctx.restore();
    drawSubLabel(pIn.x, pIn.y, 'Z', showTag ? `in,${slotComps.tag}` : 'in', pal.zinCol, 0);

    // Circuit Probe Node Indicator on Smith Chart
    if (
      !(slotOpts && slotOpts.ignoreSelection) &&
      state.activeWorkspace === 'lab' &&
      Number.isInteger(state.selectedProbeIdx) &&
      netA && Array.isArray(netA.wireNodes) &&
      netA.wireNodes[state.selectedProbeIdx]
    ) {
      const pNode = g2c(netA.wireNodes[state.selectedProbeIdx].gamma);
      const prCol = '#e88948';
      ctx.save();
      ctx.beginPath();
      ctx.arc(pNode.x, pNode.y, 9.5, 0, Math.PI * 2);
      ctx.strokeStyle = prCol;
      ctx.lineWidth = 1.7;
      ctx.setLineDash([3, 2.5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pNode.x, pNode.y - 5.5);
      ctx.lineTo(pNode.x + 5.5, pNode.y);
      ctx.lineTo(pNode.x, pNode.y + 5.5);
      ctx.lineTo(pNode.x - 5.5, pNode.y);
      ctx.closePath();
      ctx.fillStyle = prCol;
      ctx.fill();
      ctx.strokeStyle = isSoftLight ? '#c5c7cb' : (isLight ? '#ffffff' : '#252b34');
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
      drawSubLabel(pNode.x, pNode.y, 'Z', 'P', prCol, 4);
    }
  } else if (hideOnePortS22) {
    const msg = '1-Port (.s1p) — S₁₁ only';
    ctx.save();
    ctx.font = '500 10.5px -apple-system, sans-serif';
    const tw = ctx.measureText(msg).width;
    const bw = Math.min(w - 16, tw + 16);
    const bh = 22;
    const bx = cx - bw / 2;
    const by = cy - bh / 2;
    ctx.fillStyle = pal.legendBg;
    ctx.strokeStyle = pal.legendBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 6);
    else ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = pal.legendTxt || pal.tickLbl;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg, cx, cy, bw - 8);
    ctx.restore();
  } else {
    const gOut = computeOutputRefl(slotComps.primary, pState, f0Now, interpTS);
    const pOut = g2c(gOut);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pOut.x, pOut.y, 7, 0, Math.PI * 2);
    ctx.strokeStyle = pal.s22Col;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pOut.x, pOut.y, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = pal.s22Col;
    ctx.fill();
    ctx.restore();
    drawSubLabel(pOut.x, pOut.y, 'Z', showTag ? `out,${slotComps.tag}` : 'out', pal.s22Col, 0);
  }

  // Pinned Marker VNA Readout Corner Box (always visible on small plots & clickable to select active marker)
  if (ctx.canvas) ctx.canvas._mkBoxRows = [];
  if (showSlotMarkers && !hideOnePortS22 && state.markers && state.markers.length && w >= 92 && h >= 72) {
    const pinned = state.markers
      .map((mk, idx) => ({ mk, idx }))
      .filter(o => o.mk.pinned !== false)
      .slice(0, 5);
    if (pinned.length) {
      const fSize = w < 190 ? 7.8 : (w < 240 ? 8.5 : 9.5);
      const lineH = fSize + 4;
      ctx.save();
      ctx.font = `500 ${fSize}px ui-monospace, monospace`;
      const rows = pinned.map(({ mk, idx }) => {
        const refIdx = (mk.deltaRefId !== null && mk.deltaRefId !== undefined)
          ? state.markers.findIndex(x => x.id === mk.deltaRefId)
          : -1;
        const refMk = (refIdx >= 0 && state.markers[refIdx] !== mk) ? state.markers[refIdx] : null;
        const gM = evalGammaAt(slotComps.primary, mk.fHz, pState);
        if (refMk) {
          const gRef = evalGammaAt(slotComps.primary, refMk.fHz, pState);
          const fDiff = fmtSignedFreq(mk.fHz - refMk.fHz, state.freqUnitPref);
          let valStr;
          if (isPolar) {
            const magM = C.abs(gM);
            const magR = C.abs(gRef);
            const dMag = magM - magR;
            const dbM = magM < 1e-9 ? -180 : 20 * Math.log10(magM);
            const dbR = magR < 1e-9 ? -180 : 20 * Math.log10(magR);
            valStr = `${fmtSignedNum(dMag, 2)} (${fmtSignedNum(dbM - dbR, 1, 'dB')})`;
          } else {
            const zM = gToZ(gM, pState.Z0);
            const zR = gToZ(gRef, pState.Z0);
            if (!Number.isFinite(zM.re) || !Number.isFinite(zM.im) || !Number.isFinite(zR.re) || !Number.isFinite(zR.im) || C.abs(zM) > 1e10 || C.abs(zR) > 1e10) {
              valStr = '∞\u00A0Ω';
            } else {
              const dZ = { re: zM.re - zR.re, im: zM.im - zR.im };
              const imSign = dZ.im <= -0.05 ? '−' : '+';
              valStr = `${fmtSignedNum(dZ.re, 1)} ${imSign} j${Math.abs(dZ.im).toFixed(1)}\u00A0Ω`;
            }
          }
          return {
            id: mk.id,
            isDelta: true,
            txt: `ΔM${idx + 1}→M${refIdx + 1} ${fDiff}  ${valStr}`
          };
        }
        const mag = C.abs(gM);
        const dbStr = mag < 1e-9 ? '−180\u00A0dB' : `${(20 * Math.log10(mag)).toFixed(1).replace('-', '−')}\u00A0dB`;
        const valStr = isPolar
          ? `${mag.toFixed(2)}∠${((C.arg(gM) * 180) / Math.PI).toFixed(0)}° (${dbStr})`
          : fmtZ(gToZ(gM, pState.Z0));
        return {
          id: mk.id,
          isDelta: false,
          txt: `M${idx + 1} ${fmtFreq(mk.fHz, state.freqUnitPref)}  ${valStr}`
        };
      });
      const maxTw = Math.max(...rows.map(r => ctx.measureText(r.txt).width));
      const bwBox = Math.min(w - 14, maxTw + 14);
      const bhBox = rows.length * lineH + 7;
      const bx = Math.max(7, w - bwBox - 7);
      const by = (w < 215 && bx < 98) ? 33 : 7;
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
        if (ctx.canvas) ctx.canvas._mkBoxRows.push({ id: r.id, x: bx, y: rowTop, w: bwBox, h: lineH });
      });
      ctx.restore();
    }
  }
}

export function initSmithInteraction(smithCanvas, sCtx, hoverEl, callbacks) {
  const { onUpdate, onSyncInputs, onPushHistory } = callbacks;

  const zoomChart = (f, fx = sGeom.cx, fy = sGeom.cy) => {
    const oz = view.zoom;
    const nz = Math.max(1, Math.min(10, oz * f));
    const r = nz / oz;
    view.panX = fx - sGeom.cx - (fx - sGeom.cx - view.panX) * r;
    view.panY = fy - sGeom.cy - (fy - sGeom.cy - view.panY) * r;
    view.zoom = nz;
    clampPan();
    onUpdate(false);
  };

  const resetZoom = () => {
    view.zoom = 1;
    view.panX = 0;
    view.panY = 0;
    onUpdate(false);
  };

  const resizeSmith = () => {
    const sp = document.getElementById('smith-pane');
    if (!sp) return;
    const r = sp.getBoundingClientRect();
    if (r.width > 10 && r.height > 10) {
      const dpr = window.devicePixelRatio || 1;
      smithCanvas.width = Math.round(r.width * dpr);
      smithCanvas.height = Math.round(r.height * dpr);
      sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sGeom.w = r.width;
      sGeom.h = r.height;
      sGeom.cx = r.width / 2;
      sGeom.cy = r.height / 2;
      sGeom.R0 = Math.min(r.width, r.height) * 0.44;
      clampPan();
    }
  };

  smithCanvas.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) < 1e-6) return;
    e.preventDefault();
    const r = smithCanvas.getBoundingClientRect();
    zoomChart(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  const ptrs = new Map();
  let dMode = null;
  let lPan = null;
  let lPinch = 0;

  const ptOf = (e) => {
    const r = smithCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const g2cCur = (g) => ({
    x: sGeom.cx + view.panX + g.re * sGeom.R0 * view.zoom,
    y: sGeom.cy + view.panY - g.im * sGeom.R0 * view.zoom
  });
  const c2gCur = (x, y) => ({
    re: (x - sGeom.cx - view.panX) / (sGeom.R0 * view.zoom),
    im: -(y - sGeom.cy - view.panY) / (sGeom.R0 * view.zoom)
  });

  smithCanvas.addEventListener('pointerdown', (e) => {
    const p = ptOf(e);
    ptrs.set(e.pointerId, p);
    smithCanvas.setPointerCapture(e.pointerId);
    if (ptrs.size === 2) {
      dMode = 'pinch';
      const a = [...ptrs.values()];
      lPinch = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      return;
    }
    if (!state.dragLocked) {
      const pL = g2cCur(zToG(state.ZL, state.Z0));
      const dL = state.loadMode !== 's1p' ? Math.hypot(p.x - pL.x, p.y - pL.y) : 999;
      const pS = g2cCur(zToG(state.ZS, state.Z0));
      const dS = (state.sourceMode !== 's1p' && isKurokawa(state, getFreqHz(), interpTS)) ? Math.hypot(p.x - pS.x, p.y - pS.y) : 999;
      if (dL < 22 && dL <= dS) { dMode = 'ZL'; return; }
      if (dS < 22) { dMode = 'ZS'; return; }
    }
    if (view.zoom > 1) {
      dMode = 'pan';
      lPan = p;
    }
  });

  smithCanvas.addEventListener('pointermove', (e) => {
    const p = ptOf(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);
    if (dMode === 'pinch' && ptrs.size === 2) {
      const a = [...ptrs.values()];
      const d = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y);
      if (lPinch > 5) zoomChart(d / lPinch, (a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2);
      lPinch = d;
      return;
    }
    if (dMode === 'pan' && lPan) {
      view.panX += p.x - lPan.x;
      view.panY += p.y - lPan.y;
      lPan = p;
      clampPan();
      onUpdate(false);
      return;
    }
    if (dMode === 'ZL' || dMode === 'ZS') {
      const g = c2gCur(p.x, p.y);
      const m = C.abs(g);
      const Z = gToZ(m > 0.99 ? C.scale(g, 0.99 / m) : g, state.Z0);
      if (dMode === 'ZL') {
        state.ZL = { re: Math.max(0, Math.min(10000, Z.re)), im: Math.max(-10000, Math.min(10000, Z.im)) };
      } else {
        state.ZS = { re: Math.max(0.5, Math.min(10000, Z.re)), im: Math.max(-10000, Math.min(10000, Z.im)) };
      }
      onSyncInputs();
      onUpdate(false);
      return;
    }
    if (e.pointerType === 'mouse' && hoverEl) {
      const g = c2gCur(p.x, p.y);
      if (C.abs(g) <= 1.02) {
        const gc = C.clampG(g);
        const Z = gToZ(gc, state.Z0);
        hoverEl.classList.remove('hidden');
        hoverEl.textContent = `Z: ${fmtZ(Z)} · Γ: ${C.abs(gc).toFixed(2)} ∠${((C.arg(gc) * 180) / Math.PI).toFixed(0)}°`;
      } else {
        hoverEl.classList.add('hidden');
      }
    }
  });

  const endPtr = (e) => {
    ptrs.delete(e.pointerId);
    if (dMode === 'ZL' || dMode === 'ZS') onPushHistory(true);
    if (!ptrs.size) {
      dMode = null;
      lPan = null;
    }
  };
  smithCanvas.addEventListener('pointerup', endPtr);
  smithCanvas.addEventListener('pointercancel', endPtr);
  smithCanvas.addEventListener('pointerleave', () => {
    if (!dMode && hoverEl) hoverEl.classList.add('hidden');
  });

  return { zoomChart, resetZoom, resizeSmith };
}
