// =========================================================================
// FULLSCREEN VIEW & DEVICE-PROFILE DARK/LIGHT HIGH-DPI IMAGE EXPORT
// =========================================================================
import { C, computeNet, isKurokawa, evalPointMetrics, calcPortS2P, buildPlotFreqGrid, isOnePortNetwork, fmtFreq, fmtFreqInUnit, fmtFreqSpan, fmtSignedFreq, fmtSignedNum, chooseAxisFreqUnit, fmtImpedance, fmtRefl } from './rf-math.js';
import { interpTS } from './touchstone.js';
import { state, getComps, getSlotComps, getCircuitKeys, getCircuitMeta, getCircuitPortState, getFreqHz, getSpan } from './state.js';
import { renderSmithTo, computeSmithR0 } from './smith-canvas.js';
import { renderRectTo } from './rect-canvas.js';
import { buildSchematicSVG } from './schematic.js';

// Preset output pixel widths (rendered at 2x DPR so lines/text stay crisp on all screens)
const PRESET_OUTPUT_W = {
  small: 960,
  medium: 1800,
  large: 3200
};

function buildExportProfile(sizeKey, customW = state.imgCustomW, customH = state.imgCustomH) {
  const dpr = 2;
  let outW;
  let explicitOutH = null;
  if (sizeKey === 'custom') {
    outW = Math.max(400, Math.min(5000, Math.round(Number(customW) || 1600)));
    const parsedH = Number(customH);
    if (customH !== '' && customH !== null && customH !== undefined && Number.isFinite(parsedH) && parsedH >= 300) {
      explicitOutH = Math.max(300, Math.min(4000, Math.round(parsedH)));
    }
  } else {
    outW = PRESET_OUTPUT_W[sizeKey] || PRESET_OUTPUT_W.medium;
  }

  const logicalW = outW / dpr;
  const isLarge = sizeKey === 'large';
  // Smooth continuous scaling factor across all widths
  const scaleF = Math.max(0.62, Math.min(1.65, logicalW / 800));
  const previewPct = sizeKey === 'small'
    ? '56%'
    : (sizeKey === 'medium' ? '78%' : (sizeKey === 'large' ? '100%' : `${Math.round(Math.max(48, Math.min(100, (outW / 3200) * 100)))}%`));

  return {
    sizeKey,
    dpr,
    logicalW,
    explicitLogicalH: explicitOutH ? (explicitOutH / dpr) : null,
    scaleF,
    pad: Math.round(16 * scaleF),
    gap: Math.round(9 * scaleF),
    brandFont: Number((13 * scaleF).toFixed(1)),
    logoR: Number((8.2 * scaleF).toFixed(1)),
    titleFont: Number((18 * scaleF).toFixed(1)),
    subFont: Number((13.4 * scaleF).toFixed(1)),
    simFont: Number((11 * scaleF).toFixed(1)),
    metCols: logicalW < 560 ? 2 : 4,
    metH: Math.round(36 * scaleF),
    metLblFont: Number((10.5 * scaleF).toFixed(1)),
    metValFont: Number((12 * scaleF).toFixed(1)),
    stackCharts: logicalW < 580,
    threeAcross: isLarge || logicalW >= 1150,
    singleChartH: isLarge ? 560 : Math.round(450 * scaleF),
    multiSmithH: isLarge ? 480 : Math.round(350 * scaleF),
    multiRectH: isLarge ? 310 : Math.round(235 * scaleF),
    mkFont: Number((10.5 * scaleF).toFixed(1)),
    mkRowH: Math.round(20 * scaleF),
    schH: Math.round(98 * scaleF),
    previewPct
  };
}

let latestExportCanvas = null;
let fsLatestExportBlob = null;

function sanitizeFileName(title) {
  const clean = (title || '')
    .trim()
    .replace(/\.png$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean ? `${clean}.png` : 'smithlab_view.png';
}

const FS_SUB_DIGITS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

function fsSplitRichRuns(text) {
  const str = String(text ?? '');
  const runs = [];
  const re = /\b([ZYz])in\b|τg|ZS\*|([₀₁₂₃₄₅₆₇₈₉]+)/g;
  let last = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) runs.push({ text: str.slice(last, m.index), sub: false });
    if (m[1]) {
      runs.push({ text: m[1], sub: false }, { text: 'in', sub: true });
    } else if (m[0] === 'τg') {
      runs.push({ text: 'τ', sub: false }, { text: 'g', sub: true });
    } else if (m[0] === 'ZS*') {
      runs.push({ text: 'Z', sub: false }, { text: 'S', sub: true }, { text: '*', sub: false });
    } else if (m[2]) {
      const ascii = m[2].split('').map(ch => FS_SUB_DIGITS[ch] || ch).join('');
      runs.push({ text: ascii, sub: true });
    }
    last = re.lastIndex;
  }
  if (last < str.length) runs.push({ text: str.slice(last), sub: false });
  return runs;
}

function fsDrawRichText(ctx, text, x, y, fontSize, weight, fontFamily, color, align = 'left', maxWidth = null) {
  const runs = fsSplitRichRuns(text);
  const subSize = Math.max(6.5, Number((fontSize * 0.72).toFixed(1)));
  const mainFont = `${weight} ${fontSize}px ${fontFamily}`;
  const subFont = `${weight} ${subSize}px ${fontFamily}`;
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let totalW = 0;
  const measured = runs.map(r => {
    ctx.font = r.sub ? subFont : mainFont;
    const w = ctx.measureText(r.text).width;
    totalW += w;
    return { ...r, w };
  });
  const scaleX = (maxWidth && totalW > maxWidth && totalW > 0) ? (maxWidth / totalW) : 1;
  let startX = x;
  if (align === 'right') startX = x - totalW * scaleX;
  else if (align === 'center') startX = x - (totalW * scaleX) / 2;
  if (scaleX < 1) {
    ctx.translate(startX, y);
    ctx.scale(scaleX, 1);
    startX = 0;
    y = 0;
  }
  let cx = startX;
  const subDrop = Math.max(1.8, fontSize * 0.22);
  for (const r of measured) {
    ctx.font = r.sub ? subFont : mainFont;
    ctx.fillText(r.text, cx, r.sub ? y + subDrop : y);
    cx += r.w;
  }
  ctx.restore();
  return totalW * scaleX;
}

function fsFormatSlotTitleHtml(slot) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return fsSplitRichRuns(formatSlotTitle(slot))
    .map(r => (r.sub ? `<sub>${esc(r.text)}</sub>` : esc(r.text)))
    .join('');
}

function fsFmtDeltaZ(zM, zR, Z0 = 50, format = 'rx') {
  if (!zM || !zR || !Number.isFinite(zM.re) || !Number.isFinite(zM.im) || !Number.isFinite(zR.re) || !Number.isFinite(zR.im) || C.abs(zM) > 1e10 || C.abs(zR) > 1e10) {
    return '—';
  }
  if (format === 'magang') {
    const dMag = C.abs(zM) - C.abs(zR);
    let dAng = ((C.arg(zM) - C.arg(zR)) * 180) / Math.PI;
    while (dAng > 180) dAng -= 360;
    while (dAng < -180) dAng += 360;
    return `${fmtSignedNum(dMag, 1, 'Ω')} ∠${fmtSignedNum(dAng, 0)}°`;
  }
  if (format === 'gb') {
    const yM = C.abs(zM) < 1e-6 ? C.c(1e9, 0) : C.div(C.c(1), zM);
    const yR = C.abs(zR) < 1e-6 ? C.c(1e9, 0) : C.div(C.c(1), zR);
    if (!Number.isFinite(yM.re) || !Number.isFinite(yR.re) || C.abs(yM) > 1e6 || C.abs(yR) > 1e6) return '—';
    const dG = (yM.re - yR.re) * 1e3;
    const dB = (yM.im - yR.im) * 1e3;
    return `${fmtSignedNum(dG, 1)} ${dB <= -0.05 ? '−' : '+'} j${Math.abs(dB).toFixed(1)}\u00A0mS`;
  }
  if (format === 'norm') {
    const z0 = Math.max(1e-3, Z0 || 50);
    const dr = (zM.re - zR.re) / z0;
    const dx = (zM.im - zR.im) / z0;
    return `${fmtSignedNum(dr, 2)} ${dx <= -0.005 ? '−' : '+'} j${Math.abs(dx).toFixed(2)}`;
  }
  const dR = zM.re - zR.re;
  const dX = zM.im - zR.im;
  return `${fmtSignedNum(dR, 1)} ${dX <= -0.05 ? '−' : '+'} j${Math.abs(dX).toFixed(1)}\u00A0Ω`;
}

function fsFmtDeltaRefl(pm, refPm, format = 'ma') {
  if (!pm || !refPm || !pm.rf || !refPm.rf) return '—';
  if (format === 'ri') {
    const dRe = pm.rf.re - refPm.rf.re;
    const dIm = pm.rf.im - refPm.rf.im;
    return `${fmtSignedNum(dRe, 2)} ${dIm <= -0.005 ? '−' : '+'} j${Math.abs(dIm).toFixed(2)}`;
  }
  let dAng = pm.ang - refPm.ang;
  while (dAng > 180) dAng -= 360;
  while (dAng < -180) dAng += 360;
  if (format === 'db') {
    const dbM = pm.mag < 1e-4 ? -80 : 20 * Math.log10(pm.mag);
    const dbR = refPm.mag < 1e-4 ? -80 : 20 * Math.log10(refPm.mag);
    return `${fmtSignedNum(dbM - dbR, 1, 'dB')} ∠${fmtSignedNum(dAng, 0)}°`;
  }
  return `${fmtSignedNum(pm.mag - refPm.mag, 2)} ∠${fmtSignedNum(dAng, 0)}°`;
}

function formatSimInfoLine() {
  const fHz = getFreqHz();
  const parts = [`f₀ = ${fmtFreq(fHz, state.freqUnitPref)}`];
  if (state.sweepEnabled) {
    const { fS, fE } = getSpan();
    parts.push(`Sweep: ${fmtFreqSpan(fS, fE, state.freqUnitPref)}`);
  }
  parts.push(`Z₀ = ${state.Z0}\u00A0Ω`);
  if (state.sourceMode === 's1p' && state.sourceS1P && state.sourceS1P.fileName) {
    parts.push(`Source: ${state.sourceS1P.fileName}`);
  }
  if (state.loadMode === 's1p' && state.loadS1P && state.loadS1P.fileName) {
    parts.push(`Load: ${state.loadS1P.fileName}`);
  }
  return parts.join(' · ');
}

function spCellText(c, fmt) {
  if (fmt === 'RI') return `${c.re.toFixed(3)}${c.im < 0 ? '−' : '+'}j${Math.abs(c.im).toFixed(3)}`;
  const m = Math.hypot(c.re, c.im);
  const a = Math.atan2(c.im, c.re) * 180 / Math.PI;
  if (fmt === 'MA') return `${m.toFixed(3)}∠${a.toFixed(0)}°`;
  const db = m > 1e-9 ? 20 * Math.log10(m) : -180;
  return `${db.toFixed(1).replace('-', '−')}∠${a.toFixed(0)}°`;
}

function safeRoundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// Draws the S-parameter table of a Table plot slot onto a canvas context (fullscreen + PNG export)
function getLiveUITheme() {
  return document.body && document.body.classList.contains('theme-light') ? 'soft-light' : 'dark';
}

function drawTableTo(ctx, w, h, slot, theme = 'dark') {
  const isDark = theme === 'dark';
  const isSoft = theme === 'soft-light';
  const fmt = slot.tableFmt || 'DB';
  const { fS, fE, f0 } = getSpan();
  const sc = getSlotComps(slot);
  const stObj = sc.primaryState || state;
  const onePort = isOnePortNetwork(sc.primary);
  const rawGrid = buildPlotFreqGrid(sc.primary, stObj, fS, fE, Math.max(11, Math.min(10001, state.sweepPts || 81)));
  const srcFreqs = rawGrid.length ? rawGrid : [fS, f0, fE];
  const maxRows = Math.max(3, Math.min(21, srcFreqs.length));
  const freqs = [];
  if (srcFreqs.length <= maxRows) {
    freqs.push(...srcFreqs);
  } else {
    for (let i = 0; i < maxRows; i++) {
      const idx = Math.round((i / (maxRows - 1)) * (srcFreqs.length - 1));
      if (!freqs.length || srcFreqs[idx] > freqs[freqs.length - 1]) freqs.push(srcFreqs[idx]);
    }
  }
  const N = freqs.length;
  const rowH = Math.max(12, Math.min(26, (h - 8) / (N + 1)));
  const fs = Math.max(8, Math.floor(rowH * 0.62));
  const cols = onePort ? ['f', 'S₁₁'] : ['f', 'S₁₁', 'S₂₁', 'S₁₂', 'S₂₂'];
  const cw = w / cols.length;
  ctx.save();
  ctx.fillStyle = isDark ? '#1c2128' : (isSoft ? '#b7b9bd' : '#ffffff');
  ctx.fillRect(0, 0, w, h);
  ctx.font = `${fs}px ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillStyle = isDark ? '#e8a848' : '#8a4b00';
  cols.forEach((c, j) => ctx.fillText(c, (j + 1) * cw - 6, 4 + rowH / 2));
  ctx.fillStyle = isDark ? '#d6dde6' : '#141618';
  for (let i = 0; i < N; i++) {
    const f = freqs[i];
    const sp = calcPortS2P(sc.primary, stObj, f, interpTS);
    const y = 4 + rowH * (i + 1) + rowH / 2;
    const cells = onePort
      ? [fmtFreq(f, state.freqUnitPref), spCellText(sp.s11, fmt)]
      : [fmtFreq(f, state.freqUnitPref), spCellText(sp.s11, fmt), spCellText(sp.s21, fmt), spCellText(sp.s12, fmt), spCellText(sp.s22, fmt)];
    cells.forEach((t, j) => ctx.fillText(t, (j + 1) * cw - 6, y));
  }
  ctx.restore();
}

export function formatSlotTitle(slot, compact = false) {
  if (!slot) return 'Smith Z · S₁₁';
  let base = '';
  if (slot.kind === 'rect') {
    const map = compact
      ? {
          s11db: '|S₁₁| (dB)',
          s22db: '|S₂₂| (dB)',
          rl: 'RL (dB)',
          s22: 'Out RL',
          vswr: 'VSWR',
          s21: '|S₂₁|',
          s12db: '|S₁₂|',
          gain: 'Gain & Gmax',
          stability: 'Stab. (K, μ)',
          zin: 'Zin',
          phase: '∠S₂₁ & τg',
          s11phase: '∠S₁₁'
        }
      : {
          s11db: '|S₁₁| (dB)',
          s22db: '|S₂₂| (dB)',
          rl: 'Return loss (dB)',
          s22: 'Output RL (dB)',
          vswr: 'VSWR',
          s21: '|S₂₁| (dB)',
          s12db: '|S₁₂| (dB)',
          gain: 'Gain (|S₂₁|, Gmax)',
          stability: 'Stability (K, μ)',
          zin: 'Zin (R, X)',
          phase: '∠S₂₁ & τg',
          s11phase: '∠S₁₁ Phase (°)'
        };
    base = map[slot.rectMetric] || '|S₁₁| (dB)';
  } else if (slot.kind === 'table') {
    base = `Table · ${slot.tableFmt || 'DB'}`;
  } else if (slot.kind === 'polar') {
    const pLbl = slot.param === 'S22' ? 'S₂₂' : 'S₁₁';
    base = `Polar · ${pLbl}`;
  } else {
    const mMap = compact
      ? { Z: 'Smith Z', Y: 'Smith Y', dual: 'Z+Y', polar: 'Polar' }
      : { Z: 'Smith Z', Y: 'Smith Y', dual: 'Smith Z+Y', polar: 'Polar' };
    const pLbl = slot.param === 'S22' ? 'S₂₂' : 'S₁₁';
    base = `${mMap[slot.smithMode] || 'Smith Z'} · ${pLbl}`;
  }
  if (slot.source && slot.source !== 'active') return `${base} (${slot.source})`;
  return base;
}

function getFullscreenSlots() {
  const activeOnly = Boolean(state.fsActiveOnly);
  if (!activeOnly && state.compareMode && state.compareViewMode === 'side') {
    const vis = getCircuitKeys().filter(k => getCircuitMeta(k).visible !== false);
    if (vis.length >= 2) {
      return vis.slice(0, 4).map(k => ({ ...state.plotSlots[0], source: k, _noOverlay: true }));
    }
  }
  const isMob = document.body && document.body.classList.contains('ui-mode-mobile');
  const isAdv = document.body && document.body.classList.contains('ui-mode-advanced');
  const maxN = isMob ? 2 : (isAdv ? 6 : 4);
  const n = Math.max(1, Math.min(maxN, parseInt(state.plotLayout, 10) || 1));
  return state.plotSlots.slice(0, n).map(sl => activeOnly ? { ...sl, source: state.activeCircuit, _noOverlay: true } : sl);
}

function drawCanvasLogo(ctx, cx, cy, r, theme = 'dark') {
  const isLight = theme === 'light';
  const blue = isLight ? '#2563eb' : '#6fa8e8';
  const teal = isLight ? '#0d9488' : '#4fc4ad';
  const orange = '#e88948';
  ctx.save();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.strokeStyle = blue;
  ctx.globalAlpha = 0.44;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  const rCircs = [
    { rv: 0.5, alpha: 0.34, lw: 0.72 },
    { rv: 1.0, alpha: 0.64, lw: 0.85 },
    { rv: 2.0, alpha: 0.36, lw: 0.72 }
  ];
  for (const rc of rCircs) {
    const rad = r / (rc.rv + 1);
    const ox = cx + (rc.rv / (rc.rv + 1)) * r;
    ctx.beginPath();
    ctx.arc(ox, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = blue;
    ctx.globalAlpha = rc.alpha;
    ctx.lineWidth = rc.lw;
    ctx.stroke();
  }

  const xArcs = [
    { xv: 0.5, alpha: 0.32, lw: 0.72 },
    { xv: 1.0, alpha: 0.58, lw: 0.82 },
    { xv: 2.0, alpha: 0.36, lw: 0.72 }
  ];
  for (const xa of xArcs) {
    const rad = r / xa.xv;
    ctx.strokeStyle = teal;
    ctx.globalAlpha = xa.alpha;
    ctx.lineWidth = xa.lw;
    ctx.beginPath();
    ctx.arc(cx + r, cy - rad, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + r, cy + rad, rad, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = blue;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = orange;
  ctx.fill();
  ctx.restore();
}

function getVisibleMarkerCols(hasDelta = false) {
  const mc = state.markerCols || { zin: true, gam: true, rl: true, vswr: true, s21: true, q: false };
  const kuro = isKurokawa(state, getFreqHz(), interpTS);
  const zFmt = state.zFormat || 'rx';
  const sFmt = state.s11Format || 'ma';
  const zHdr = zFmt === 'gb' ? 'Yin' : (zFmt === 'norm' ? 'zin' : 'Zin');
  const zHtml = zFmt === 'gb' ? 'Y<sub>in</sub>' : (zFmt === 'norm' ? 'z<sub>in</sub>' : 'Z<sub>in</sub>');
  const useS11 = kuro || sFmt !== 'ma';
  const cols = [
    { key: 'label', hdr: '#', htmlHdr: '#', num: false, weight: hasDelta ? 1.15 : 0.65 },
    { key: 'freq', hdr: 'Freq', htmlHdr: 'Freq', num: true, weight: 1.35 }
  ];
  if (mc.zin) cols.push({ key: 'zin', hdr: zHdr, htmlHdr: zHtml, num: true, weight: 1.9 });
  if (mc.gam) cols.push({ key: 'gam', hdr: useS11 ? 'S₁₁' : 'Γ', htmlHdr: useS11 ? 'S<sub>11</sub>' : 'Γ', num: true, weight: 1.45 });
  if (mc.rl) cols.push({ key: 'rl', hdr: 'RL', htmlHdr: 'RL', num: true, weight: 1.05 });
  if (mc.vswr) cols.push({ key: 'vswr', hdr: 'VSWR', htmlHdr: 'VSWR', num: true, weight: 0.9 });
  if (mc.s21) cols.push({ key: 's21', hdr: '|S₂₁|', htmlHdr: '|S<sub>21</sub>|', num: true, weight: 1.05 });
  if (mc.q) cols.push({ key: 'q', hdr: 'Q', htmlHdr: 'Q', num: true, weight: 0.75 });
  return cols;
}

function getMarkerRowsData() {
  if (!state.showMarkers || !state.markers || !state.markers.length) return [];
  const comps = getComps();
  const fVals = state.markers.map(m => m.fHz);
  const fUnit = chooseAxisFreqUnit(Math.min(...fVals, getFreqHz()), Math.max(...fVals, getFreqHz()), state.freqUnitPref);
  const pms = state.markers.map(mk => evalPointMetrics(comps, state, mk.fHz, interpTS));
  return state.markers.map((mk, idx) => {
    const pm = pms[idx];
    const refIdx = (mk.deltaRefId !== null && mk.deltaRefId !== undefined)
      ? state.markers.findIndex(x => x.id === mk.deltaRefId)
      : -1;
    const refMk = (refIdx >= 0 && state.markers[refIdx] !== mk) ? state.markers[refIdx] : null;
    if (refMk) {
      const refPm = pms[refIdx];
      return {
        isDelta: true,
        label: `ΔM${idx + 1}→M${refIdx + 1}`,
        idx: idx + 1,
        refIdx: refIdx + 1,
        freq: fmtSignedFreq(mk.fHz - refMk.fHz, state.freqUnitPref),
        zin: fsFmtDeltaZ(pm.Zin, refPm.Zin, state.Z0, state.zFormat),
        gam: fsFmtDeltaRefl(pm, refPm, state.s11Format),
        rl: (!Number.isFinite(pm.rl) || !Number.isFinite(refPm.rl)) ? '—' : fmtSignedNum(pm.rl - refPm.rl, 1, 'dB'),
        vswr: (!Number.isFinite(pm.vswr) || !Number.isFinite(refPm.vswr)) ? '—' : fmtSignedNum(pm.vswr - refPm.vswr, 2),
        s21: (!Number.isFinite(pm.s21Db) || !Number.isFinite(refPm.s21Db)) ? '—' : fmtSignedNum(pm.s21Db - refPm.s21Db, 1, 'dB'),
        q: (!Number.isFinite(pm.q) || !Number.isFinite(refPm.q)) ? '—' : fmtSignedNum(pm.q - refPm.q, 2)
      };
    }
    return {
      isDelta: false,
      label: `M${idx + 1}`,
      idx: idx + 1,
      freq: fmtFreqInUnit(mk.fHz, fUnit),
      zin: fmtImpedance(pm.Zin, state.Z0, state.zFormat),
      gam: fmtRefl(pm.rf, state.s11Format),
      rl: !Number.isFinite(pm.rl) ? '∞\u00A0dB' : `${pm.rl.toFixed(1)}\u00A0dB`,
      vswr: (pm.isActiveRefl || Number.isNaN(pm.vswr)) ? '—' : (!Number.isFinite(pm.vswr) ? '∞' : pm.vswr.toFixed(2)),
      s21: `${pm.s21Db.toFixed(1)}\u00A0dB`,
      q: Number.isFinite(pm.q) ? pm.q.toFixed(2) : '∞'
    };
  });
}

export function openFullscreen() {
  document.getElementById('fs-overlay').classList.remove('hidden');
  const inpT = document.getElementById('inp-fs-title');
  const inpS = document.getElementById('inp-fs-subtitle');
  if (inpT) inpT.value = state.fsTitle || '';
  if (inpS) inpS.value = state.fsSubtitle || '';
  const monoEl = document.getElementById('fsc-mono-comps');
  if (monoEl) monoEl.checked = Boolean(state.fsMonoComps);
  const actOnlyEl = document.getElementById('fsc-active-only');
  if (actOnlyEl) actOnlyEl.checked = Boolean(state.fsActiveOnly);
  const allSchEl = document.getElementById('fsc-all-schems');
  if (allSchEl) allSchEl.checked = Boolean(state.fsAllSchems);
  syncFsVisibility();
}

export function closeFullscreen() {
  document.getElementById('fs-overlay').classList.add('hidden');
  document.getElementById('fs-custom-sheet').classList.add('hidden');
}

export function toggleFsCustom(e) {
  e.stopPropagation();
  document.getElementById('fs-custom-sheet').classList.toggle('hidden');
}

export function syncFsVisibility() {
  const shBrand = document.getElementById('fsc-brand').checked;
  const shSim = document.getElementById('fsc-siminfo').checked;
  const shZG = document.getElementById('fsc-zingam').checked;
  const shRV = document.getElementById('fsc-rlvswr').checked;
  const shT = document.getElementById('fsc-targets').checked;
  const shMk = document.getElementById('fsc-markers').checked;
  const shSc = document.getElementById('fsc-schem').checked;
  const monoEl = document.getElementById('fsc-mono-comps');
  if (monoEl) state.fsMonoComps = Boolean(monoEl.checked);
  const actOnlyEl = document.getElementById('fsc-active-only');
  if (actOnlyEl) state.fsActiveOnly = Boolean(actOnlyEl.checked);
  const allSchEl = document.getElementById('fsc-all-schems');
  if (allSchEl) state.fsAllSchems = Boolean(allSchEl.checked);
  const allSchRow = document.getElementById('fsc-all-schems-row');
  if (allSchRow) allSchRow.classList.toggle('hidden', state.activeWorkspace === 'inspect' || getCircuitKeys().length < 2);

  const isSingleLayout = (parseInt(state.plotLayout, 10) || 1) === 1;
  
  const titleTxt = (state.fsTitle || '').trim();
  const subTxt = (state.fsSubtitle || '').trim();
  const hasCustomTitle = Boolean(titleTxt || subTxt);
  const hasMarkers = Boolean(shMk && state.showMarkers && state.markers && state.markers.length > 0);
  const activeBadges = shT
    ? document.querySelectorAll('#readout-strip .ro-badges .badge:not(.hidden)').length > 0
    : false;

  document.getElementById('fs-header').classList.toggle('hidden', !shBrand && !hasCustomTitle && !activeBadges);
  document.getElementById('fs-brand-block').classList.toggle('brand-hidden', !shBrand);
  document.getElementById('fs-center-block').classList.toggle('brand-hidden', !hasCustomTitle);
  document.getElementById('fs-target-badges').classList.toggle('brand-hidden', !shT);

  const titleEl = document.getElementById('fs-custom-title');
  const subEl = document.getElementById('fs-custom-sub');
  titleEl.textContent = titleTxt;
  titleEl.classList.toggle('hidden', !titleTxt);
  subEl.textContent = subTxt;
  subEl.classList.toggle('hidden', !subTxt);

  document.getElementById('fs-sim-bar').classList.toggle('hidden', !shSim);

  document.getElementById('fs-m-zin').classList.toggle('hidden', !shZG);
  document.getElementById('fs-m-gam').classList.toggle('hidden', !shZG);
  document.getElementById('fs-m-rl').classList.toggle('hidden', !shRV);
  document.getElementById('fs-m-vswr').classList.toggle('hidden', !shRV);
  const metricsEl = document.getElementById('fs-metrics');
  metricsEl.classList.toggle('hidden', !shZG && !shRV);
  metricsEl.classList.toggle('fs-metrics-2', (shZG && !shRV) || (!shZG && shRV));

  document.getElementById('fs-markers').classList.toggle('hidden', !hasMarkers);
  document.getElementById('fs-schematic').classList.toggle('hidden', !shSc);

  const slots = getFullscreenSlots();
  const fsCharts = document.getElementById('fs-charts');
  fsCharts.className = `layout-${slots.length}`;
  if (slots.length === 2 && state.splitDir === 'vertical') {
    fsCharts.classList.add('split-vertical');
  }
  for (let i = 0; i < 6; i++) {
    const box = document.getElementById(`fs-slot-${i}`);
    if (box) box.classList.toggle('hidden', i >= slots.length);
  }

  setTimeout(renderFullscreen, 20);
}

export function renderFullscreen() {
  const fHz = getFreqHz();
  const kuro = isKurokawa(state, fHz, interpTS);
  const zFmt = state.zFormat || 'rx';
  const sFmt = state.s11Format || 'ri';
  const monoComps = Boolean(state.fsMonoComps);
  const zHtml = zFmt === 'gb' ? 'Y<sub>in</sub>' : (zFmt === 'norm' ? 'z<sub>in</sub>' : 'Z<sub>in</sub>');
  const useS11 = kuro || sFmt !== 'ma';
  document.getElementById('fs-freq-txt').textContent = formatSimInfoLine();
  document.getElementById('fs-kuro-badge').classList.toggle('hidden', !kuro);
  const fsZinLbl = document.querySelector('#fs-m-zin .ro-lbl');
  if (fsZinLbl) fsZinLbl.innerHTML = zHtml;
  document.getElementById('fs-lbl-gam').innerHTML = useS11 ? 'S<sub>11</sub>' : 'Γ';
  document.getElementById('fs-val-zin').textContent = document.getElementById('ro-zin-a').textContent;
  document.getElementById('fs-val-gam').textContent = document.getElementById('ro-gam-a').textContent;
  document.getElementById('fs-val-rl').textContent = document.getElementById('ro-rl-a').textContent;
  document.getElementById('fs-val-vswr').textContent = document.getElementById('ro-vswr-a').textContent;
  const cmpMetricsEl = document.getElementById('fs-compare-metrics');
  if (cmpMetricsEl) {
    const vis = getCircuitKeys().filter(k => getCircuitMeta(k).visible !== false);
    const showCmp = Boolean(state.compareMode && !state.fsActiveOnly && vis.length >= 2);
    cmpMetricsEl.classList.toggle('hidden', !showCmp);
    if (showCmp) {
      cmpMetricsEl.innerHTML = vis.map(k => {
        const m = getCircuitMeta(k);
        const stK = { ...state, ...getCircuitPortState(k) };
        const pm = evalPointMetrics(getComps(k), stK, fHz, interpTS);
        const rlStr = !Number.isFinite(pm.rl) ? '∞ dB' : `${pm.rl.toFixed(1)} dB`;
        const vswrStr = (pm.isActiveRefl || Number.isNaN(pm.vswr)) ? '—' : (!Number.isFinite(pm.vswr) ? '∞' : pm.vswr.toFixed(2));
        return `<div class="fs-cmp-row"><span class="slot-circ-badge"><span class="slot-circ-dot" style="background:${m.color};"></span>${k}${m.label ? ' · ' + m.label : ''}</span><span class="mono">${fmtImpedance(pm.Zin, state.Z0, zFmt)}</span><span class="mono">${fmtRefl(pm.rf, sFmt)}</span><span class="mono">RL ${rlStr}</span><span class="mono">VSWR ${vswrStr}</span></div>`;
      }).join('');
    }
  }
  document.getElementById('fs-target-badges').innerHTML = document.querySelector('.ro-badges').innerHTML;

  // Render STATIC Markers Strip in Fullscreen (Zero scrolling!)
  const fsMkEl = document.getElementById('fs-markers');
  const shMk = document.getElementById('fsc-markers').checked;
  const mkRows = shMk ? getMarkerRowsData() : [];
  fsMkEl.classList.toggle('hidden', !mkRows.length);
  if (mkRows.length) {
    const cols = getVisibleMarkerCols(mkRows.some(r => r.isDelta));
    const isSoftUi = getLiveUITheme() === 'soft-light';
    fsMkEl.innerHTML = `<table class="mk-table fs-mk-table">
      <thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}">${c.htmlHdr}</th>`).join('')}</tr></thead>
      <tbody>${mkRows.map(m => {
        const badgeCol = m.isDelta ? (isSoftUi ? '#0f766e' : '#4fc4ad') : (isSoftUi ? '#b45309' : '#facc15');
        const badgeHtml = m.isDelta ? `ΔM<sub>${m.idx}</sub>→M<sub>${m.refIdx}</sub>` : `M<sub>${m.idx}</sub>`;
        return `<tr>${cols.map((c, ci) =>
          ci === 0
            ? `<td class="mono" style="color:${badgeCol};font-weight:700;">${badgeHtml}</td>`
            : `<td class="mono ${c.num ? 'num' : ''}">${m[c.key]}</td>`
        ).join('')}</tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  const fsSchemEl = document.getElementById('fs-schematic');
  const visKeys = getCircuitKeys().filter(k => getCircuitMeta(k).visible !== false);
  const showAllSch = Boolean(state.fsAllSchems && !state.fsActiveOnly && state.activeWorkspace === 'lab' && visKeys.length >= 2);
  fsSchemEl.classList.toggle('fs-multi-schem', showAllSch);
  if (showAllSch) {
    fsSchemEl.innerHTML = visKeys.map(k => {
      const m = getCircuitMeta(k);
      const lbl = m.label ? ` · ${m.label}` : '';
      return `<div class="fs-schem-item"><span class="slot-circ-badge"><span class="slot-circ-dot" style="background:${m.color};"></span>${k}${lbl}</span><div class="fs-schem-svg-wrap">${buildSchematicSVG(true, getLiveUITheme(), monoComps, k, true)}</div></div>`;
    }).join('');
  } else {
    fsSchemEl.innerHTML = buildSchematicSVG(true, getLiveUITheme(), monoComps, null, true);
  }

  const slots = getFullscreenSlots();
  const showSlotHdr = slots.length > 1 || (slots[0] && slots[0].kind !== 'smith');

  slots.forEach((slot, i) => {
    const hdr = document.getElementById(`fs-slot-hdr-${i}`);
    const ttl = document.getElementById(`fs-slot-title-${i}`);
    if (hdr && ttl) {
      hdr.classList.toggle('hidden', !showSlotHdr);
      ttl.innerHTML = fsFormatSlotTitleHtml(slot);
    }
    const fc = document.getElementById(`fs-canvas-${i}`);
    if (!fc) return;
    const fctx = fc.getContext('2d');
    if (slot.kind === 'table') {
      const r0 = fc.getBoundingClientRect();
      const dpr0 = window.devicePixelRatio || 1;
      fc.width = Math.round(r0.width * dpr0);
      fc.height = Math.round(r0.height * dpr0);
      fctx.setTransform(dpr0, 0, 0, dpr0, 0, 0);
      drawTableTo(fctx, r0.width, r0.height, slot, getLiveUITheme());
    } else if (slot.kind === 'rect') {
      renderRectTo(fc, fctx, null, null, null, false, getLiveUITheme(), slot);
    } else {
      const r = fc.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        const dpr = window.devicePixelRatio || 1;
        fc.width = Math.round(r.width * dpr);
        fc.height = Math.round(r.height * dpr);
        fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const sc = getSlotComps(slot);
        const sNetA = computeNet(sc.primary, sc.primaryState || state, fHz, 72, interpTS);
        const sNetB = sc.secondary ? computeNet(sc.secondary, (sc.overlays[0] && sc.overlays[0].portState) || state, fHz, 72, interpTS) : null;
        renderSmithTo(
          fctx,
          { w: r.width, h: r.height, cx: r.width / 2, cy: r.height / 2, R0: computeSmithR0(r.width, r.height) },
          sNetA,
          sNetB,
          false,
          getLiveUITheme(),
          { ...slot, monoComps, ignoreSelection: true }
        );
      }
    }
  });
}

export async function renderExportCanvas(sizeKey = state.imgExportSize, theme = state.imgExportTheme) {
  fsLatestExportBlob = null;
  const prof = buildExportProfile(sizeKey, state.imgCustomW, state.imgCustomH);
  const isLight = theme === 'light';
  const pal = isLight
    ? {
        bg: '#dfe1e4',
        card: '#eeeff1',
        slotHdr: '#e5e7ea',
        border: '#9fa3a9',
        rowSep: '#cfd2d6',
        txt: '#141618',
        txt2: '#3c4046',
        okBg: 'rgba(13,148,136,0.14)',
        okBorder: 'rgba(13,148,136,0.48)',
        okTxt: '#0f766e',
        warnBg: 'rgba(180,83,9,0.14)',
        warnBorder: 'rgba(180,83,9,0.5)',
        warnTxt: '#92400e',
        failBg: 'rgba(220,38,38,0.14)',
        failBorder: 'rgba(220,38,38,0.48)',
        failTxt: '#b91c1c',
        mkTxt: '#b45309',
        deltaTxt: '#0f766e'
      }
    : {
        bg: '#222730',
        card: '#2b313b',
        slotHdr: '#323945',
        border: '#4e5b6e',
        rowSep: 'rgba(78,91,110,0.58)',
        txt: '#edf1f7',
        txt2: '#a5b1c2',
        okBg: 'rgba(79,196,173,0.16)',
        okBorder: 'rgba(79,196,173,0.5)',
        okTxt: '#4fc4ad',
        warnBg: 'rgba(229,184,75,0.16)',
        warnBorder: 'rgba(229,184,75,0.56)',
        warnTxt: '#e5b84b',
        failBg: 'rgba(224,112,112,0.18)',
        failBorder: 'rgba(224,112,112,0.55)',
        failTxt: '#e07070',
        mkTxt: '#e8a848',
        deltaTxt: '#4fc4ad'
      };

  const showBrand = document.getElementById('fsc-brand').checked;
  const showSim = document.getElementById('fsc-siminfo').checked;
  const showZG = document.getElementById('fsc-zingam').checked;
  const showRV = document.getElementById('fsc-rlvswr').checked;
  const showT = document.getElementById('fsc-targets').checked;
  const showMk = document.getElementById('fsc-markers').checked;
  const showSc = document.getElementById('fsc-schem').checked;

  const slots = getFullscreenSlots();
  const nSlots = slots.length;
  const isVert2 = nSlots === 2 && (state.splitDir === 'vertical' || prof.stackCharts);
  const showSlotHdr = nSlots > 1 || (slots[0] && slots[0].kind === 'rect');

  const titleTxt = (state.fsTitle || '').trim();
  const subTxt = (state.fsSubtitle || '').trim();
  const hasTitle = Boolean(titleTxt);
  const hasSub = Boolean(subTxt);
  const activeBadges = showT
    ? [...document.querySelectorAll('#readout-strip .ro-badges .badge:not(.hidden)')]
    : [];
  const showTopBox = showBrand || hasTitle || hasSub || activeBadges.length > 0;
  const mkRows = showMk ? getMarkerRowsData() : [];

  const logicalW = prof.logicalW;
  const scale = prof.dpr;
  let pad = prof.pad;
  let gap = prof.gap;
  const innerW = logicalW - 2 * pad;

  // Single unified Top Header Bar: optional headings are ALWAYS at the very top beside RF plotter & badges
  let hdrH = 0;
  if (showTopBox) {
    const centerH = (hasTitle ? prof.titleFont * 1.25 : 0) + (hasSub ? prof.subFont * 1.25 : 0) + (hasTitle && hasSub ? 4 : 0);
    hdrH = Math.max(Math.round(38 * prof.scaleF), Math.ceil(centerH + 14 * prof.scaleF));
  }
  let simBarH = showSim ? Math.round(26 * prof.scaleF) : 0;

  // Metrics items & responsive 2x2 vs 4-across layout
  const metItems = [];
  const zFmt = state.zFormat || 'rx';
  const sFmt = state.s11Format || 'ma';
  const zLbl = zFmt === 'gb' ? 'Yin' : (zFmt === 'norm' ? 'zin' : 'Zin');
  const reflLbl = (isKurokawa(state, getFreqHz(), interpTS) || sFmt !== 'ma') ? 'S₁₁' : 'Γ';
  if (showZG) {
    metItems.push([zLbl, document.getElementById('fs-val-zin').textContent]);
    metItems.push([reflLbl, document.getElementById('fs-val-gam').textContent]);
  }
  if (showRV) {
    metItems.push(['RL', document.getElementById('fs-val-rl').textContent]);
    metItems.push(['VSWR', document.getElementById('fs-val-vswr').textContent]);
  }
  const metCols = Math.min(metItems.length || 1, prof.metCols);
  const metRows = metItems.length ? Math.ceil(metItems.length / metCols) : 0;
  let metH = prof.metH;
  let metTotalH = metRows ? (metRows * metH + (metRows - 1) * 6) : 0;

  let mkH = mkRows.length ? (Math.round(24 * prof.scaleF) + mkRows.length * prof.mkRowH + 6) : 0;
  const visSchKeys = getCircuitKeys().filter(k => getCircuitMeta(k).visible !== false);
  const expAllSchems = Boolean(showSc && state.fsAllSchems && !state.fsActiveOnly && state.activeWorkspace === 'lab' && visSchKeys.length >= 2);
  let schH = showSc ? Math.round(prof.schH * (expAllSchems ? Math.min(4, visSchKeys.length) * 0.82 : 1)) : 0;

  const computeChartLayout = (targetChartsH = null) => {
    const boxes = [];
    let totalH = 0;
    if (nSlots === 1) {
      totalH = targetChartsH !== null ? targetChartsH : prof.singleChartH;
      boxes.push({ x: pad, y: 0, w: innerW, h: totalH });
    } else if (prof.stackCharts) {
      const weights = slots.map(s => (s.kind === 'rect' ? prof.multiRectH : prof.multiSmithH));
      const baseSum = weights.reduce((a, b) => a + b, 0);
      const avail = targetChartsH !== null ? Math.max(80 * nSlots, targetChartsH - gap * (nSlots - 1)) : baseSum;
      let cy = 0;
      for (let i = 0; i < nSlots; i++) {
        const bh = (weights[i] / baseSum) * avail;
        boxes.push({ x: pad, y: cy, w: innerW, h: bh });
        cy += bh + (i < nSlots - 1 ? gap : 0);
      }
      totalH = cy;
    } else if (nSlots === 2 && !isVert2) {
      const halfW = (innerW - gap) / 2;
      totalH = targetChartsH !== null ? targetChartsH : (prof.multiSmithH + Math.round(24 * prof.scaleF));
      boxes.push({ x: pad, y: 0, w: halfW, h: totalH });
      boxes.push({ x: pad + halfW + gap, y: 0, w: halfW, h: totalH });
    } else if (nSlots === 2 && isVert2) {
      const sum = prof.multiSmithH + prof.multiRectH;
      const avail = targetChartsH !== null ? Math.max(140, targetChartsH - gap) : sum;
      const h0 = (prof.multiSmithH / sum) * avail;
      const h1 = (prof.multiRectH / sum) * avail;
      totalH = h0 + gap + h1;
      boxes.push({ x: pad, y: 0, w: innerW, h: h0 });
      boxes.push({ x: pad, y: h0 + gap, w: innerW, h: h1 });
    } else if (nSlots === 3 && prof.threeAcross) {
      const thirdW = (innerW - 2 * gap) / 3;
      totalH = targetChartsH !== null ? targetChartsH : prof.multiSmithH;
      boxes.push({ x: pad, y: 0, w: thirdW, h: totalH });
      boxes.push({ x: pad + thirdW + gap, y: 0, w: thirdW, h: totalH });
      boxes.push({ x: pad + 2 * (thirdW + gap), y: 0, w: thirdW, h: totalH });
    } else if (nSlots === 3) {
      const halfW = (innerW - gap) / 2;
      const sum = prof.multiSmithH + prof.multiRectH;
      const avail = targetChartsH !== null ? Math.max(150, targetChartsH - gap) : sum;
      const hTop = (prof.multiSmithH / sum) * avail;
      const hBot = (prof.multiRectH / sum) * avail;
      totalH = hTop + gap + hBot;
      boxes.push({ x: pad, y: 0, w: halfW, h: hTop });
      boxes.push({ x: pad + halfW + gap, y: 0, w: halfW, h: hTop });
      boxes.push({ x: pad, y: hTop + gap, w: innerW, h: hBot });
    } else if (nSlots === 4) {
      const halfW = (innerW - gap) / 2;
      const hRow = targetChartsH !== null ? Math.max(80, (targetChartsH - gap) / 2) : (prof.multiSmithH - Math.round(22 * prof.scaleF));
      totalH = hRow * 2 + gap;
      boxes.push({ x: pad, y: 0, w: halfW, h: hRow });
      boxes.push({ x: pad + halfW + gap, y: 0, w: halfW, h: hRow });
      boxes.push({ x: pad, y: hRow + gap, w: halfW, h: hRow });
      boxes.push({ x: pad + halfW + gap, y: hRow + gap, w: halfW, h: hRow });
    } else if (nSlots === 5) {
      const halfW = (innerW - gap) / 2;
      const hTop = targetChartsH !== null ? Math.max(70, (targetChartsH - 2 * gap) * 0.38) : Math.round(prof.multiSmithH * 0.85);
      const hMid = targetChartsH !== null ? Math.max(60, (targetChartsH - 2 * gap) * 0.31) : Math.round(prof.multiRectH * 0.85);
      const hBot = targetChartsH !== null ? Math.max(60, (targetChartsH - 2 * gap) * 0.31) : Math.round(prof.multiRectH * 0.85);
      totalH = hTop + hMid + hBot + 2 * gap;
      boxes.push({ x: pad, y: 0, w: halfW, h: hTop });
      boxes.push({ x: pad + halfW + gap, y: 0, w: halfW, h: hTop });
      boxes.push({ x: pad, y: hTop + gap, w: halfW, h: hMid });
      boxes.push({ x: pad + halfW + gap, y: hTop + gap, w: halfW, h: hMid });
      boxes.push({ x: pad, y: hTop + hMid + 2 * gap, w: innerW, h: hBot });
    } else {
      const halfW = (innerW - gap) / 2;
      const hRow = targetChartsH !== null ? Math.max(60, (targetChartsH - 2 * gap) / 3) : Math.round(prof.multiSmithH * 0.75);
      totalH = hRow * 3 + 2 * gap;
      for (let r = 0; r < 3; r++) {
        boxes.push({ x: pad, y: r * (hRow + gap), w: halfW, h: hRow });
        boxes.push({ x: pad + halfW + gap, y: r * (hRow + gap), w: halfW, h: hRow });
      }
    }
    return { boxes, totalH };
  };

  let chromeH = pad * 2;
  if (showTopBox) chromeH += hdrH + gap;
  if (simBarH) chromeH += simBarH + 6;
  if (metTotalH) chromeH += metTotalH + gap;
  if (mkH) chromeH += mkH + gap;
  if (showSc) chromeH += schH + gap;

  let slotBoxes;
  let chartsTotalH;
  let logicalH;

  let targetExplicitH = prof.explicitLogicalH;
  if (!targetExplicitH && sizeKey === 'large') {
    const natLay = computeChartLayout(null);
    const natLogicalH = chromeH + natLay.totalH;
    if (natLogicalH > Math.round(logicalW * 0.68)) {
      targetExplicitH = Math.round(logicalW * 0.62);
    }
  }

  if (targetExplicitH) {
    // Fit exact target height (custom height or Large widescreen cap)
    const minChartsH = nSlots === 1 ? 120 : 160;
    if (targetExplicitH - chromeH < minChartsH) {
      const compress = Math.max(0.55, (targetExplicitH - minChartsH) / Math.max(1, chromeH));
      pad = Math.max(6, Math.round(pad * compress));
      gap = Math.max(4, Math.round(gap * compress));
      if (hdrH) hdrH = Math.max(28, Math.round(hdrH * compress));
      if (simBarH) simBarH = Math.max(18, Math.round(simBarH * compress));
      if (metRows) {
        metH = Math.max(22, Math.round(metH * compress));
        metTotalH = metRows * metH + (metRows - 1) * 4;
      }
      if (schH) schH = Math.max(54, Math.round(schH * compress));
      chromeH = pad * 2 + (showTopBox ? hdrH + gap : 0) + (simBarH ? simBarH + 4 : 0) + (metTotalH ? metTotalH + gap : 0) + (mkH ? mkH + gap : 0) + (showSc ? schH + gap : 0);
    }
    const targetChartsH = Math.max(90, targetExplicitH - chromeH);
    const lay = computeChartLayout(targetChartsH);
    slotBoxes = lay.boxes;
    chartsTotalH = lay.totalH;
    logicalH = Math.max(targetExplicitH, chromeH + chartsTotalH);
  } else {
    const lay = computeChartLayout(null);
    slotBoxes = lay.boxes;
    chartsTotalH = lay.totalH;
    logicalH = chromeH + chartsTotalH;
  }

  const out = document.createElement('canvas');
  out.width = Math.round(logicalW * scale);
  out.height = Math.round(logicalH * scale);
  const ctx = out.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  const drawRoundRect = (x, y, w, h, r, fill, stroke = pal.border) => {
    ctx.beginPath();
    safeRoundRect(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };

  let y = pad;

  // 1. Top Header Bar — Headings ALWAYS centered at the very top beside RF plotter & Target Badges
  if (showTopBox) {
    drawRoundRect(pad, y, innerW, hdrH, 9, pal.card);
    const midY = y + hdrH / 2;
    let leftReserve = 10;
    let rightReserve = 10;

    if (showBrand) {
      const logoCx = pad + 10 + prof.logoR;
      drawCanvasLogo(ctx, logoCx, midY, prof.logoR, theme);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = pal.txt;
      ctx.font = `700 ${prof.brandFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const brandX = logoCx + prof.logoR + 6;
      ctx.fillText('SmithLab', brandX, midY);
      const brandW = ctx.measureText('SmithLab').width;
      const verFont = Math.max(9, Math.round(prof.brandFont * 0.68));
      ctx.font = `500 ${verFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = pal.txt2;
      ctx.fillText('v0.1', brandX + brandW + 5, midY + 1);
      leftReserve = (brandX - pad) + brandW + 5 + ctx.measureText('v0.1').width + 10;
    }

    if (activeBadges.length) {
      let bx = logicalW - pad - 10;
      const bh = Math.round(19 * Math.max(0.85, Math.min(1.15, prof.scaleF)));
      const by = midY - bh / 2;
      ctx.font = `600 ${Math.round(10 * Math.max(0.85, Math.min(1.15, prof.scaleF)))}px -apple-system, sans-serif`;
      ctx.textBaseline = 'middle';
      for (let i = activeBadges.length - 1; i >= 0; i--) {
        const el = activeBadges[i];
        const txt = el.textContent.trim();
        const isOk = el.classList.contains('badge-ok');
        const isWarn = el.classList.contains('badge-warn');
        const tw = ctx.measureText(txt).width + 13;
        bx -= tw;
        drawRoundRect(
          bx, by, tw, bh, bh / 2,
          isOk ? pal.okBg : (isWarn ? pal.warnBg : pal.failBg),
          isOk ? pal.okBorder : (isWarn ? pal.warnBorder : pal.failBorder)
        );
        ctx.fillStyle = isOk ? pal.okTxt : (isWarn ? pal.warnTxt : pal.failTxt);
        ctx.textAlign = 'center';
        ctx.fillText(txt, bx + tw / 2, by + bh / 2);
        bx -= 5;
      }
      rightReserve = (logicalW - pad) - bx + 6;
    }

    if (hasTitle || hasSub) {
      const sideMax = Math.max(leftReserve, rightReserve);
      const availCenterW = Math.max(60, Math.min(innerW - 2 * sideMax - 12, innerW * 0.56));
      const truncateToWidth = (text, maxW) => {
        if (!text || ctx.measureText(text).width <= maxW) return text;
        const ell = '…';
        let lo = 0;
        let hi = text.length;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (ctx.measureText(text.slice(0, mid).trimEnd() + ell).width <= maxW) lo = mid;
          else hi = mid - 1;
        }
        return lo > 0 ? text.slice(0, lo).trimEnd() + ell : ell;
      };
      const cx = logicalW / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (hasTitle && hasSub) {
        ctx.fillStyle = pal.txt;
        ctx.font = `700 ${prof.titleFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText(truncateToWidth(titleTxt, availCenterW), cx, midY - prof.subFont * 0.65);
        ctx.fillStyle = pal.txt2;
        ctx.font = `500 ${prof.subFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText(truncateToWidth(subTxt, availCenterW), cx, midY + prof.titleFont * 0.56);
      } else if (hasTitle) {
        ctx.fillStyle = pal.txt;
        ctx.font = `700 ${prof.titleFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText(truncateToWidth(titleTxt, availCenterW), cx, midY);
      } else {
        ctx.fillStyle = pal.txt2;
        ctx.font = `500 ${prof.subFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillText(truncateToWidth(subTxt, availCenterW), cx, midY);
      }
    }
    y += hdrH + gap;
  }

  // 2. Frequency, Sweep & Reference Impedance Line
  if (simBarH) {
    drawRoundRect(pad, y, innerW, simBarH, 7, pal.card);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.txt2;
    ctx.font = `500 ${prof.simFont}px ui-monospace, monospace`;
    const kuroNow = isKurokawa(state, getFreqHz(), interpTS);
    ctx.fillText(formatSimInfoLine(), pad + 10, y + simBarH / 2, innerW - (kuroNow ? 120 : 20));
    if (kuroNow) {
      fsDrawRichText(
        ctx,
        'Kurokawa ZS*',
        logicalW - pad - 10,
        y + simBarH / 2,
        Math.max(9.5, prof.simFont - 0.5),
        600,
        '-apple-system, sans-serif',
        isLight ? '#2563eb' : '#5ea2ff',
        'right'
      );
    }
    y += simBarH + 6;
  }

  // 3. Responsive Metrics Strip (2×2 on Small, 4-across on Medium/Large)
  if (metItems.length) {
    const cardGap = 7;
    const cardW = (innerW - cardGap * (metCols - 1)) / metCols;
    metItems.forEach(([lbl, val], i) => {
      const col = i % metCols;
      const row = Math.floor(i / metCols);
      const cx = pad + col * (cardW + cardGap);
      const cy = y + row * (metH + 6);
      drawRoundRect(cx, cy, cardW, metH, 7, pal.card);
      ctx.textBaseline = 'middle';
      fsDrawRichText(ctx, lbl, cx + 10, cy + metH / 2, prof.metLblFont, 500, '-apple-system, sans-serif', pal.txt2, 'left');
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.txt;
      ctx.font = `600 ${prof.metValFont}px ui-monospace, monospace`;
      ctx.fillText(val, cx + cardW - 10, cy + metH / 2, cardW - 44);
    });
    y += metTotalH + gap;
  }

  // 4. Multi-Plot Grid
  const fHz = getFreqHz();
  slots.forEach((slot, i) => {
    const b = slotBoxes[i];
    if (!b) return;
    const bx = b.x;
    const by = y + b.y;
    drawRoundRect(bx, by, b.w, b.h, 9, pal.card);
    ctx.save();
    ctx.beginPath();
    safeRoundRect(ctx, bx, by, b.w, b.h, 9);
    ctx.clip();

    const hdrBarH = showSlotHdr ? Math.round(23 * Math.max(0.85, Math.min(1.2, prof.scaleF))) : 0;
    if (showSlotHdr) {
      ctx.fillStyle = pal.slotHdr;
      ctx.fillRect(bx, by, b.w, hdrBarH);
      ctx.beginPath();
      ctx.moveTo(bx, by + hdrBarH);
      ctx.lineTo(bx + b.w, by + hdrBarH);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      fsDrawRichText(
        ctx,
        formatSlotTitle(slot),
        bx + 10,
        by + hdrBarH / 2,
        Math.round(11 * Math.max(0.85, Math.min(1.2, prof.scaleF))),
        600,
        '-apple-system, sans-serif',
        pal.txt,
        'left',
        b.w - 20
      );
    }

    const py = by + hdrBarH;
    const ph = b.h - hdrBarH;
    ctx.translate(bx, py);
    if (slot.kind === 'table') {
      drawTableTo(ctx, b.w, ph, slot, theme);
    } else if (slot.kind === 'rect') {
      renderRectTo(out, ctx, null, null, { w: b.w, h: ph }, false, theme, slot);
    } else {
      const sc = getSlotComps(slot);
      const sNetA = computeNet(sc.primary, sc.primaryState || state, fHz, 72, interpTS);
      const sNetB = sc.secondary ? computeNet(sc.secondary, (sc.overlays[0] && sc.overlays[0].portState) || state, fHz, 72, interpTS) : null;
      renderSmithTo(
        ctx,
        { w: b.w, h: ph, cx: b.w / 2, cy: ph / 2, R0: computeSmithR0(b.w, ph) },
        sNetA,
        sNetB,
        false,
        theme,
        { ...slot, monoComps: Boolean(state.fsMonoComps), ignoreSelection: true }
      );
    }
    ctx.restore();
    ctx.beginPath();
    safeRoundRect(ctx, bx, by, b.w, b.h, 9);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  });
  y += chartsTotalH + gap;

  // 5. Markers Table (Static, all rows shown)
  if (mkH) {
    drawRoundRect(pad, y, innerW, mkH, 8, pal.card);
    const cols = getVisibleMarkerCols(mkRows.some(r => r.isDelta));
    const totalW = cols.reduce((s, c) => s + c.weight, 0);
    const innerPadX = 10;
    const availW = innerW - innerPadX * 2;
    let curX = pad + innerPadX;
    const colGeom = cols.map(c => {
      const w = (c.weight / totalW) * availW;
      const g = { ...c, w, xLeft: curX, xRight: curX + w - 6 };
      curX += w;
      return g;
    });

    const hdrRowH = Math.round(23 * prof.scaleF);
    ctx.textBaseline = 'middle';
    const hdrFontSz = Math.max(8.5, prof.mkFont - 0.5);
    colGeom.forEach(cg => {
      fsDrawRichText(
        ctx,
        cg.hdr,
        cg.num ? cg.xRight : cg.xLeft,
        y + hdrRowH / 2,
        hdrFontSz,
        600,
        '-apple-system, sans-serif',
        pal.txt2,
        cg.num ? 'right' : 'left',
        cg.w - 4
      );
    });

    ctx.beginPath();
    ctx.moveTo(pad + 8, y + hdrRowH);
    ctx.lineTo(pad + innerW - 8, y + hdrRowH);
    ctx.strokeStyle = pal.rowSep;
    ctx.lineWidth = 1;
    ctx.stroke();

    mkRows.forEach((m, rIdx) => {
      const ry = y + hdrRowH + rIdx * prof.mkRowH + prof.mkRowH / 2;
      colGeom.forEach((cg, i) => {
        ctx.textAlign = cg.num ? 'right' : 'left';
        ctx.font = `${i === 0 ? '700' : '500'} ${prof.mkFont}px ui-monospace, monospace`;
        ctx.fillStyle = i === 0 ? (m.isDelta ? pal.deltaTxt : pal.mkTxt) : pal.txt;
        ctx.fillText(m[cg.key], cg.num ? cg.xRight : cg.xLeft, ry, cg.w - 4);
      });
    });
    y += mkH + gap;
  }

  // 6. Schematic Strip (Single or Multi-Circuit Comparison)
  if (showSc) {
    drawRoundRect(pad, y, innerW, schH, 8, pal.card);
    const keysToDraw = expAllSchems ? visSchKeys.slice(0, 4) : [null];
    const rowH = schH / keysToDraw.length;
    for (let si = 0; si < keysToDraw.length; si++) {
      const ck = keysToDraw[si];
      const ry = y + si * rowH;
      if (si > 0) {
        ctx.beginPath(); ctx.moveTo(pad + 8, ry); ctx.lineTo(pad + innerW - 8, ry);
        ctx.strokeStyle = pal.rowSep; ctx.lineWidth = 1; ctx.stroke();
      }
      let leftPad = 14;
      if (ck) {
        const m = getCircuitMeta(ck);
        ctx.fillStyle = m.color;
        ctx.beginPath(); ctx.arc(pad + 14, ry + rowH / 2, 4, 0, Math.PI * 2); ctx.fill();
        ctx.font = `700 ${Math.round(10.5 * prof.scaleF)}px -apple-system, sans-serif`;
        ctx.fillStyle = pal.txt;
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(m.label ? `${ck} · ${m.label}` : ck, pad + 22, ry + rowH / 2);
        leftPad = Math.round(78 * prof.scaleF);
      }
      const svgUrl = URL.createObjectURL(new Blob([buildSchematicSVG(false, theme, Boolean(state.fsMonoComps), ck, true)], { type: 'image/svg+xml;charset=utf-8' }));
      await new Promise(res => {
        const img = new Image();
        img.onload = () => {
          const maxW = innerW - leftPad - 14;
          const maxH = rowH - 10;
          const sc = Math.min(maxW / img.width, maxH / img.height);
          ctx.drawImage(img, pad + leftPad + (maxW - img.width * sc) / 2, ry + (rowH - img.height * sc) / 2, img.width * sc, img.height * sc);
          URL.revokeObjectURL(svgUrl);
          res();
        };
        img.onerror = () => { URL.revokeObjectURL(svgUrl); res(); };
        img.src = svgUrl;
      });
    }
  }
  return out;
}

export async function refreshImageExportPreview() {
  const prof = buildExportProfile(state.imgExportSize, state.imgCustomW, state.imgCustomH);
  const out = await renderExportCanvas(state.imgExportSize, state.imgExportTheme);
  latestExportCanvas = out;
  const blob = await new Promise(res => out.toBlob(res, 'image/png'));
  fsLatestExportBlob = blob || null;
  const img = document.getElementById('png-preview-img');
  if (img) {
    img.src = out.toDataURL('image/png');
    img.style.width = prof.previewPct;
  }
  const customRow = document.getElementById('img-custom-size-row');
  if (customRow) customRow.classList.toggle('hidden', state.imgExportSize !== 'custom');
  const inpW = document.getElementById('inp-img-w');
  const inpH = document.getElementById('inp-img-h');
  if (inpW && document.activeElement !== inpW) inpW.value = state.imgCustomW || 1600;
  if (inpH && document.activeElement !== inpH) inpH.value = state.imgCustomH === '' ? '' : state.imgCustomH;

  const dimsLbl = document.getElementById('png-dims-lbl');
  if (dimsLbl) {
    const kb = blob ? Math.max(1, Math.round(blob.size / 1024)) : null;
    dimsLbl.textContent = kb
      ? `Output: ${out.width} × ${out.height}\u00A0px · ~${kb}\u00A0KB`
      : `Output: ${out.width} × ${out.height}\u00A0px`;
  }
  ['small', 'medium', 'large', 'custom'].forEach(k => {
    const b = document.getElementById(`isz-${k}`);
    if (b) b.classList.toggle('active', state.imgExportSize === k);
  });
  ['dark', 'light'].forEach(k => {
    const b = document.getElementById(`ith-${k}`);
    if (b) b.classList.toggle('active', state.imgExportTheme === k);
  });
}

export async function openImageExportModal(openModal) {
  if (!state._imgExportThemeUserSet) {
    state.imgExportTheme = getLiveUITheme() === 'soft-light' ? 'light' : 'dark';
  }
  const fnInp = document.getElementById('inp-png-filename');
  if (fnInp) fnInp.value = sanitizeFileName(state.fsTitle);
  ['small', 'medium', 'large', 'custom'].forEach(k => {
    const b = document.getElementById(`isz-${k}`);
    if (b) b.classList.toggle('active', state.imgExportSize === k);
  });
  ['dark', 'light'].forEach(k => {
    const b = document.getElementById(`ith-${k}`);
    if (b) b.classList.toggle('active', state.imgExportTheme === k);
  });
  openModal('modal-png');
  await refreshImageExportPreview();
}

export async function executeImageExport(isCopy, showToast, customFileName = '') {
  try {
    const fnInp = document.getElementById('inp-png-filename');
    const titleTxt = (state.fsTitle || '').trim();
    const fileName = sanitizeFileName(customFileName || (fnInp ? fnInp.value : '') || titleTxt || '');

    if (isCopy === true) {
      let blob = fsLatestExportBlob;
      if (!blob) {
        const out = latestExportCanvas || await renderExportCanvas(state.imgExportSize, state.imgExportTheme);
        latestExportCanvas = out;
        blob = await new Promise(res => out.toBlob(res, 'image/png'));
        fsLatestExportBlob = blob || null;
      }
      if (blob && navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof window.ClipboardItem === 'function') {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          showToast('Image copied to clipboard');
          return;
        } catch (_) {}
      }
      if (blob && navigator.share && navigator.canShare) {
        try {
          const file = new File([blob], fileName, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ title: titleTxt || 'SmithLab View', files: [file] });
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      showToast('Clipboard copy unavailable — use Save PNG');
      return;
    }

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        // FIRST await MUST be showSaveFilePicker so Chrome honors the user gesture
        const handle = await window.showSaveFilePicker({
          suggestedName: fileName,
          types: [{ description: 'PNG Image', accept: { 'image/png': ['.png'] } }]
        });
        let blob = fsLatestExportBlob;
        if (!blob) {
          const out = latestExportCanvas || await renderExportCanvas(state.imgExportSize, state.imgExportTheme);
          latestExportCanvas = out;
          blob = await new Promise(res => out.toBlob(res, 'image/png'));
          fsLatestExportBlob = blob || null;
        }
        if (!blob) throw new Error('PNG render failed');
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        showToast(`Saved ${handle.name || fileName}`);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const out = latestExportCanvas || await renderExportCanvas(state.imgExportSize, state.imgExportTheme);
    latestExportCanvas = out;
    if (!fsLatestExportBlob) {
      fsLatestExportBlob = await new Promise(res => out.toBlob(res, 'image/png'));
    }
    const blobUrl = fsLatestExportBlob ? URL.createObjectURL(fsLatestExportBlob) : null;
    const a = document.createElement('a');
    a.href = blobUrl || out.toDataURL('image/png');
    a.download = fileName;
    a.click();
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    showToast(`Saved ${fileName}`);
  } catch (_) {
    showToast('Export cancelled');
  }
}
