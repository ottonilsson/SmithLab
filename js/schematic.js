// =========================================================================
// INTERACTIVE SCHEMATIC SVG BUILDER (CLICKABLE PORTS, 1-LEVEL SUBGROUPS, THEMES)
// =========================================================================
import { isShunt, compShortLbl, subgroupValueLines, getCompDesignator } from './rf-math.js';
import { state, getComps, getCircuitPortState } from './state.js';

function escSvg(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtPortLines(Z) {
  const re = Math.abs(Z.re) < 0.05 ? '0' : (Math.abs(Z.re - Math.round(Z.re)) < 0.05 ? String(Math.round(Z.re)) : Z.re.toFixed(1));
  if (Math.abs(Z.im) < 0.05) return [`${re}\u00A0Ω`];
  const imAbs = Math.abs(Z.im - Math.round(Z.im)) < 0.05 ? String(Math.round(Math.abs(Z.im))) : Math.abs(Z.im).toFixed(1);
  return [`${re}\u00A0Ω`, `${Z.im < 0 ? '−' : '+'}j${imAbs}\u00A0Ω`];
}

function drawMiniElemH(kind, x1, x2, y, col, bodyFill, isIEC) {
  const w = x2 - x1;
  const mx = (x1 + x2) / 2;
  let out = '';
  if (kind === 'R') {
    const bw = Math.min(18, Math.max(10, w - 6));
    const lx = mx - bw / 2;
    const rx = mx + bw / 2;
    out += `<line x1="${x1}" y1="${y}" x2="${lx}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${rx}" y1="${y}" x2="${x2}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
    if (isIEC) {
      out += `<rect x="${lx}" y="${y - 3.6}" width="${bw}" height="7.2" fill="${bodyFill}" stroke="${col}" stroke-width="1.5"/>`;
    } else {
      const s = bw / 6;
      out += `<path d="M${lx} ${y} L${lx + s * 0.5} ${y - 3.6} L${lx + s * 1.5} ${y + 3.6} L${lx + s * 2.5} ${y - 3.6} L${lx + s * 3.5} ${y + 3.6} L${lx + s * 4.5} ${y - 3.6} L${lx + s * 5.5} ${y + 3.6} L${rx} ${y}" fill="none" stroke="${col}" stroke-width="1.5"/>`;
    }
  } else if (kind === 'C') {
    const gap = 2.2;
    out += `<line x1="${x1}" y1="${y}" x2="${mx - gap}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${mx - gap}" y1="${y - 5.2}" x2="${mx - gap}" y2="${y + 5.2}" stroke="${col}" stroke-width="1.7"/>`;
    out += `<line x1="${mx + gap}" y1="${y - 5.2}" x2="${mx + gap}" y2="${y + 5.2}" stroke="${col}" stroke-width="1.7"/>`;
    out += `<line x1="${mx + gap}" y1="${y}" x2="${x2}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
  } else {
    const bw = Math.min(18, Math.max(12, w - 4));
    const lx = mx - bw / 2;
    const rx = mx + bw / 2;
    const cw = bw / 3;
    out += `<line x1="${x1}" y1="${y}" x2="${lx}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<path d="M${lx} ${y} c0 -5.6 ${cw} -5.6 ${cw} 0 c0 -5.6 ${cw} -5.6 ${cw} 0 c0 -5.6 ${cw} -5.6 ${cw} 0" fill="none" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${rx}" y1="${y}" x2="${x2}" y2="${y}" stroke="${col}" stroke-width="1.5"/>`;
  }
  return out;
}

function drawMiniElemV(kind, x, y1, y2, col, bodyFill, isIEC) {
  const h = y2 - y1;
  const my = (y1 + y2) / 2;
  let out = '';
  if (kind === 'R') {
    const bh = Math.min(15, Math.max(9, h - 5));
    const ty = my - bh / 2;
    const by = my + bh / 2;
    out += `<line x1="${x}" y1="${y1}" x2="${x}" y2="${ty}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${x}" y1="${by}" x2="${x}" y2="${y2}" stroke="${col}" stroke-width="1.5"/>`;
    if (isIEC) {
      out += `<rect x="${x - 3.6}" y="${ty}" width="7.2" height="${bh}" fill="${bodyFill}" stroke="${col}" stroke-width="1.5"/>`;
    } else {
      const s = bh / 5;
      out += `<path d="M${x} ${ty} L${x - 3.4} ${ty + s * 0.5} L${x + 3.4} ${ty + s * 1.5} L${x - 3.4} ${ty + s * 2.5} L${x + 3.4} ${ty + s * 3.5} L${x - 3.4} ${ty + s * 4.5} L${x} ${by}" fill="none" stroke="${col}" stroke-width="1.5"/>`;
    }
  } else if (kind === 'C') {
    const gap = 2.0;
    out += `<line x1="${x}" y1="${y1}" x2="${x}" y2="${my - gap}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${x - 5.2}" y1="${my - gap}" x2="${x + 5.2}" y2="${my - gap}" stroke="${col}" stroke-width="1.7"/>`;
    out += `<line x1="${x - 5.2}" y1="${my + gap}" x2="${x + 5.2}" y2="${my + gap}" stroke="${col}" stroke-width="1.7"/>`;
    out += `<line x1="${x}" y1="${my + gap}" x2="${x}" y2="${y2}" stroke="${col}" stroke-width="1.5"/>`;
  } else {
    const bh = Math.min(15, Math.max(10.5, h - 4));
    const ty = my - bh / 2;
    const by = my + bh / 2;
    const ch = bh / 3;
    out += `<line x1="${x}" y1="${y1}" x2="${x}" y2="${ty}" stroke="${col}" stroke-width="1.5"/>`;
    out += `<path d="M${x} ${ty} c4.6 0 4.6 ${ch} 0 ${ch} c4.6 0 4.6 ${ch} 0 ${ch} c4.6 0 4.6 ${ch} 0 ${ch}" fill="none" stroke="${col}" stroke-width="1.5"/>`;
    out += `<line x1="${x}" y1="${by}" x2="${x}" y2="${y2}" stroke="${col}" stroke-width="1.5"/>`;
  }
  return out;
}

function slotWidthOf(c, showVals, isMono = false) {
  if (c.type !== 'subgroup') {
    if (isMono && (isShunt(c) || c.type === 'openSeriesStub' || c.type === 'shortSeriesStub')) {
      return showVals ? 84 : 70;
    }
    return 58;
  }
  const n = Math.max(1, Math.min(3, (c.elements || []).length));
  if (c.mount === 'series' && c.groupType !== 'parallel') {
    return n >= 3 ? 112 : (n === 2 ? 88 : 58);
  }
  if (c.mount === 'shunt' && c.groupType === 'parallel') {
    const base = n >= 3 ? 98 : (n === 2 ? 82 : 58);
    return isMono ? base + (showVals ? 30 : 20) : base;
  }
  if (c.mount === 'series' && c.groupType === 'parallel') {
    return showVals ? 84 : 66;
  }
  const base = showVals ? (n >= 3 ? 82 : 78) : 58;
  return isMono ? base + 18 : base;
}

function schemCompColor(hex, isLight) {
  if (!isLight || typeof hex !== 'string') return hex;
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum <= 0.52) return hex;
  const dr = Math.max(0, Math.min(255, Math.round(r * 0.62)));
  const dg = Math.max(0, Math.min(255, Math.round(g * 0.62)));
  const db = Math.max(0, Math.min(255, Math.round(b * 0.62)));
  return `#${((1 << 24) + (dr << 16) + (dg << 8) + db).toString(16).slice(1)}`;
}

export function buildSchematicSVG(fitWidth = false, theme = 'dark', monoComps = false, circuitKey = null, hideSelection = false) {
  const isMono = Boolean(monoComps || state.colorComponents === false);
  const isSoftLight = theme === 'soft-light';
  const isLight = theme === 'light' || isSoftLight;
  const noSel = fitWidth || hideSelection;
  const pal = isLight
    ? {
        wire: '#22252a',
        gndLine: '#5c6066',
        portTxt: '#141618',
        portSub: '#35393f',
        bodyFill: isSoftLight ? '#bcbec2' : '#ffffff',
        dashFill: isSoftLight ? 'rgba(160,163,168,0.72)' : 'rgba(226,232,240,0.65)',
        dashStroke: isSoftLight ? '#62666c' : '#94a3b8',
        zin: '#1d4ed8',
        s22: '#0369a1',
        disabled: '#64748b',
        monoInk: '#141618',
        selFill: 'rgba(29,78,216,0.12)',
        selStroke: '#1d4ed8',
        subSelFill: 'rgba(29,78,216,0.18)',
        subSelStroke: '#1d4ed8'
      }
    : {
        wire: '#adb8c7',
        gndLine: '#637082',
        portTxt: '#dce4ee',
        portSub: '#9eaac0',
        bodyFill: '#353d48',
        dashFill: 'rgba(53,61,72,0.58)',
        dashStroke: '#78869a',
        zin: '#6fa8e8',
        s22: '#58b8e0',
        disabled: '#6d7888',
        monoInk: '#dbe3ee',
        selFill: 'rgba(111,168,232,0.16)',
        selStroke: '#6fa8e8',
        subSelFill: 'rgba(232,137,72,0.22)',
        subSelStroke: '#e88948'
      };

  const isIEC = state.schematicStd === 'IEC';
  const showVals = state.schemShowVals !== false;
  const showPorts = Boolean(state.schemShowPorts);
  const nPlots = Math.max(1, parseInt(state.plotLayout || '1', 10) || 1);
  const showZout = (state.plotSlots || []).slice(0, nPlots).some(sl =>
    sl && (((sl.kind === 'smith' || sl.kind === 'polar') && sl.param === 'S22') ||
      (sl.kind === 'rect' && (sl.rectMetric === 's22' || sl.rectMetric === 's22db')))
  );
  const compsOrig = circuitKey ? getComps(circuitKey) : getComps();
  const portSt = circuitKey ? getCircuitPortState(circuitKey) : state;
  const ordered = [...compsOrig].reverse();

  // Compute dynamic vertical dimensions if any vertical subgroup stack or 2-line value label exists
  let maxShuntStack = 1;
  let maxSerPar = 1;
  let hasTwoLineLbl = false;
  for (const c of ordered) {
    if (c.type === 'subgroup') {
      const n = Math.min(3, (c.elements || []).length);
      if (c.mount === 'shunt' && c.groupType !== 'parallel') maxShuntStack = Math.max(maxShuntStack, n);
      if (c.mount === 'series' && c.groupType === 'parallel') maxSerPar = Math.max(maxSerPar, n);
      if (showVals && (c.elements || []).filter(el => el.enabled !== false).length >= 3) hasTwoLineLbl = true;
    }
  }

  let topY = 27;
  if (hasTwoLineLbl) topY = Math.max(topY, 31);
  if (maxSerPar >= 3) topY = Math.max(topY, hasTwoLineLbl ? 43 : 38);
  else if (maxSerPar === 2) topY = Math.max(topY, 33);

  let midSpan = 40;
  if (maxShuntStack >= 3) midSpan = 60;
  else if (maxShuntStack === 2) midSpan = 46;
  else if (maxSerPar >= 3) midSpan = 44;

  const gndY = topY + midSpan;
  const h = gndY + 17;

  const srcX = showPorts ? 56 : 26;
  const startX = showPorts ? 84 : 54;
  const endPad = (showZout ? 32 : 20) + (showPorts ? 54 : 22);
  const widths = ordered.map(c => slotWidthOf(c, showVals, isMono));
  const bodyW = ordered.length ? widths.reduce((a, b) => a + b, 0) : 72;
  const totalW = Math.max(264, startX + bodyW + endPad);

  const drawGnd = (gx, gy, col = pal.portSub) =>
    `<line x1="${gx}" y1="${gy}" x2="${gx}" y2="${gy + 4}" stroke="${col}" stroke-width="1.4"/>` +
    `<line x1="${gx - 6}" y1="${gy + 4}" x2="${gx + 6}" y2="${gy + 4}" stroke="${col}" stroke-width="1.5"/>` +
    `<line x1="${gx - 4}" y1="${gy + 7}" x2="${gx + 4}" y2="${gy + 7}" stroke="${col}" stroke-width="1.4"/>` +
    `<line x1="${gx - 2}" y1="${gy + 10}" x2="${gx + 2}" y2="${gy + 10}" stroke="${col}" stroke-width="1.3"/>`;

  const drawPortVal = (tx, cy, anchor, lines) => {
    if (!lines || !lines.length) return '';
    if (lines.length === 1) {
      return `<text x="${tx}" y="${cy + 3}" text-anchor="${anchor}" fill="${pal.portSub}" font-size="8" font-family="monospace" pointer-events="none">${escSvg(lines[0])}</text>`;
    }
    return `<text x="${tx}" y="${cy - 2}" text-anchor="${anchor}" fill="${pal.portSub}" font-size="7.8" font-family="monospace" pointer-events="none">${escSvg(lines[0])}<tspan x="${tx}" dy="9.5">${escSvg(lines[1])}</tspan></text>`;
  };

  const sizeAttrs = fitWidth
    ? `width="100%" height="100%" preserveAspectRatio="xMidYMid meet"`
    : (hideSelection
        ? `width="${totalW}" height="${h}" preserveAspectRatio="xMidYMid meet"`
        : `class="schem-live-svg" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" data-vb-w="${totalW}" data-vb-h="${h}"`);

  let s = `<svg xmlns="http://www.w3.org/2000/svg" ${sizeAttrs} viewBox="0 0 ${totalW} ${h}">`;
  s += `<line x1="14" y1="${gndY}" x2="${totalW - 14}" y2="${gndY}" stroke="${pal.gndLine}" stroke-width="1.4"/>`;

  // Source Port (Vertical AC Source + Z_S / .s1p stack) — Clickable
  const zinX = startX - 10;
  const portMidY = (topY + gndY) / 2;
  const zsBoxTop = topY + 3;
  const zsBoxBot = topY + 17;
  const zsCy = (zsBoxTop + zsBoxBot) / 2;
  const acCy = Math.max(zsBoxBot + 9, gndY - 10);
  const acR = 6.5;
  const isS1PSrc = portSt.sourceMode === 's1p' && portSt.sourceS1P && portSt.sourceS1P.tsData;
  const zsCol = pal.wire;
  const zsBox = isS1PSrc
    ? `<rect x="${srcX - 11}" y="${zsBoxTop}" width="22" height="14" rx="3" fill="${pal.bodyFill}" stroke="${pal.wire}" stroke-width="1.6"/>
       <text x="${srcX}" y="${zsCy + 2.6}" text-anchor="middle" fill="${pal.portTxt}" font-size="6.8" font-weight="700" font-family="sans-serif">SnP</text>`
    : `<rect x="${srcX - 4.5}" y="${zsBoxTop}" width="9" height="14" fill="${pal.bodyFill}" stroke="${pal.wire}" stroke-width="1.6"/>`;
  s += `<g ${noSel ? '' : `class="schem-port" data-port="ZS" style="cursor:pointer"`}>
    ${noSel ? '' : `<rect x="4" y="0" width="${srcX + 14}" height="${h}" rx="5" fill="transparent" pointer-events="all"/>`}
    <line x1="${srcX}" y1="${topY}" x2="${zsBoxTop}" y2="${zsBoxTop}" stroke="none"/>
    <line x1="${srcX}" y1="${topY}" x2="${srcX}" y2="${zsBoxTop}" stroke="${zsCol}" stroke-width="1.5"/>
    ${zsBox}
    <line x1="${srcX}" y1="${zsBoxBot}" x2="${srcX}" y2="${acCy - acR}" stroke="${zsCol}" stroke-width="1.5"/>
    <circle cx="${srcX}" cy="${acCy}" r="${acR}" fill="none" stroke="${pal.wire}" stroke-width="1.5"/>
    <path d="M${srcX - 3.6} ${acCy} q1.8 -3.2 3.6 0 t3.6 0" fill="none" stroke="${pal.wire}" stroke-width="1.25"/>
    <line x1="${srcX}" y1="${acCy + acR}" x2="${srcX}" y2="${gndY}" stroke="${pal.wire}" stroke-width="1.5"/>
    ${drawGnd(srcX, gndY, pal.wire)}
    <line x1="${srcX}" y1="${topY}" x2="${startX}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>
    <text x="${srcX}" y="11.5" text-anchor="middle" fill="${pal.portTxt}" font-size="9.5" font-weight="600" font-family="sans-serif" pointer-events="none">Z<tspan dy="2" font-size="6.8">S</tspan></text>
    ${showPorts ? drawPortVal(srcX - 11, portMidY, 'end', isS1PSrc ? ['SnP'] : fmtPortLines(portSt.ZS)) : ''}
  </g>`;

  // Zin Input-Plane Arrow Indicator
  s += `<g pointer-events="none">
    <line x1="${zinX - 3}" y1="${topY - 7.5}" x2="${zinX + 4.5}" y2="${topY - 7.5}" stroke="${pal.zin}" stroke-width="1.4"/>
    <polyline points="${zinX + 1.5},${topY - 10} ${zinX + 4.5},${topY - 7.5} ${zinX + 1.5},${topY - 5}" fill="none" stroke="${pal.zin}" stroke-width="1.4"/>
    <text x="${zinX}" y="11.5" text-anchor="middle" fill="${pal.zin}" font-size="9" font-weight="600" font-family="sans-serif">Z<tspan dy="2" font-size="6.4">in</tspan></text>
  </g>`;

  let x = startX;
  const probeJunctions = [];
  if (!ordered.length) {
    const mx = x + bodyW / 2;
    s += `<g ${noSel ? '' : 'class="schem-empty" style="cursor:pointer"'}>
      ${noSel ? '' : `<rect x="${x + 2}" y="0" width="${bodyW - 4}" height="${h}" rx="5" fill="transparent" pointer-events="all"/>`}
      <line x1="${x}" y1="${topY}" x2="${mx - 16}" y2="${topY}" stroke="${pal.dashStroke}" stroke-width="1.4" stroke-dasharray="4 3"/>
      <rect x="${mx - 16}" y="${topY - 8.5}" width="32" height="17" rx="3" fill="${pal.dashFill}" stroke="${pal.dashStroke}" stroke-width="1.3" stroke-dasharray="4 3"/>
      <line x1="${mx + 16}" y1="${topY}" x2="${x + bodyW}" y2="${topY}" stroke="${pal.dashStroke}" stroke-width="1.4" stroke-dasharray="4 3"/>
    </g>`;
    x += bodyW;
  }

  ordered.forEach((c, cIdx) => {
    const segW = widths[cIdx];
    const col = c.enabled ? (isMono ? pal.monoInk : schemCompColor(c.color, isLight)) : pal.disabled;
    const op = c.enabled ? 1 : 0.4;
    const isShuntComp = isShunt(c);
    const isHangStub = c.type === 'openSeriesStub' || c.type === 'shortSeriesStub';
    const isSub = c.type === 'subgroup';
    const isShuntParSub = isSub && c.mount === 'shunt' && c.groupType === 'parallel' && (c.elements || []).length > 1;
    let mx = x + segW / 2;
    if (isMono && !isSub && (isShuntComp || isHangStub)) {
      mx = x + Math.min(26, Math.round(segW * 0.34));
    } else if (isMono && isSub && c.mount === 'shunt' && !isShuntParSub) {
      mx = x + Math.round((segW - 18) / 2);
    }
    const isSel = state.selectedCompId === c.id && !noSel;
    const desId = isMono ? getCompDesignator(compsOrig, c.id) : '';
    const cyMid = (topY + gndY) / 2;

    s += `<g opacity="${op}" ${noSel ? '' : `class="schem-comp" data-comp-id="${c.id}" style="cursor:pointer"`}>`;
    if (!noSel) {
      s += `<rect x="${x + 1}" y="0" width="${segW - 2}" height="${h}" rx="5" fill="${isSel ? pal.selFill : 'transparent'}" stroke="${isSel ? pal.selStroke : 'none'}" stroke-width="1" pointer-events="all"/>`;
    }

    if (isMono) {
      if (isSub) {
        const lines = showVals ? subgroupValueLines(c) : [];
        if (c.mount === 'shunt') {
          const nEls = Math.min(3, (c.elements || []).length);
          const legGap = nEls === 3 ? 22 : 24;
          const rightEdge = isShuntParSub ? (mx + ((nEls - 1) * legGap) / 2 + 9) : (mx + 10);
          const allLines = [
            ...(desId ? [{ txt: desId, fw: '700', fs: 7.4, op: 0.88 }] : []),
            ...lines.map(t => ({ txt: t, fw: '400', fs: 6.7, op: 1 }))
          ];
          const lineH = 8.8;
          const y0 = cyMid - ((allLines.length - 1) * lineH) / 2 + 2.5;
          allLines.forEach((ln, li) => {
            s += `<text x="${rightEdge}" y="${(y0 + li * lineH).toFixed(1)}" text-anchor="start" fill="${col}" opacity="${ln.op}" font-size="${ln.fs}" font-weight="${ln.fw}" font-family="monospace" pointer-events="none">${escSvg(ln.txt)}</text>`;
          });
        } else {
          const nEls = Math.min(3, (c.elements || []).length);
          const aboveY = (c.groupType === 'parallel' && nEls >= 3) ? topY - 22 : (c.groupType === 'parallel' && nEls === 2 ? topY - 17 : topY - 12);
          const belowY = (c.groupType === 'parallel' && nEls >= 3) ? topY + 28 : (c.groupType === 'parallel' && nEls === 2 ? topY + 23 : topY + 18);
          if (desId) {
            s += `<text x="${mx}" y="${aboveY}" text-anchor="middle" fill="${col}" opacity="0.86" font-size="7.4" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
          }
          if (lines.length === 1) {
            s += `<text x="${mx}" y="${belowY}" text-anchor="middle" fill="${col}" font-size="7.0" font-family="monospace" pointer-events="none">${escSvg(lines[0])}</text>`;
          } else if (lines.length >= 2) {
            s += `<text x="${mx}" y="${belowY - 2}" text-anchor="middle" fill="${col}" font-size="6.5" font-family="monospace" pointer-events="none">${escSvg(lines[0])}</text>`;
            s += `<text x="${mx}" y="${belowY + 6.5}" text-anchor="middle" fill="${col}" font-size="6.5" font-family="monospace" pointer-events="none">${escSvg(lines[1])}</text>`;
          }
        }
      } else if (c.type === 'touchstone') {
        const isCustomSym = c.symbolType && c.symbolType !== 'square' && !isShuntComp;
        const custom = (c.customName || '').trim();
        const flipMark = c.flipped && c.tsData && c.tsData.ports === 2 ? ' ⇄' : '';
        const nameLbl = custom ? `${custom}${flipMark}` : (flipMark ? 'P2⇄P1' : '');
        if (isShuntComp) {
          const lx = mx + 14;
          const allLines = [
            ...(desId ? [{ txt: desId, fw: '700', fs: 7.5, op: 0.88 }] : []),
            ...(nameLbl ? [{ txt: nameLbl, fw: '400', fs: 7.4, op: 1 }] : [])
          ];
          const lineH = 9.5;
          const y0 = cyMid - ((allLines.length - 1) * lineH) / 2 + 2.5;
          allLines.forEach((ln, li) => {
            s += `<text x="${lx}" y="${(y0 + li * lineH).toFixed(1)}" text-anchor="start" fill="${col}" opacity="${ln.op}" font-size="${ln.fs}" font-weight="${ln.fw}" font-family="monospace" pointer-events="none">${escSvg(ln.txt)}</text>`;
          });
        } else {
          if (desId) {
            s += `<text x="${mx}" y="${topY - 12}" text-anchor="middle" fill="${col}" opacity="0.86" font-size="7.4" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
          }
          if (nameLbl) {
            s += `<text x="${mx}" y="${topY + (isCustomSym ? 19 : 17.5)}" text-anchor="middle" fill="${col}" font-size="7.6" font-family="monospace" pointer-events="none">${escSvg(nameLbl)}</text>`;
          } else if (isCustomSym) {
            s += `<text x="${mx}" y="${topY + 18.5}" text-anchor="middle" fill="${col}" font-size="7.2" font-weight="600" opacity="0.88" font-family="sans-serif" pointer-events="none">SnP</text>`;
          }
        }
      } else {
        const lbl = showVals ? compShortLbl(c) : '';
        if (isShuntComp) {
          const lx = mx + (c.type === 'parC' ? 10 : (c.type === 'openShuntStub' || c.type === 'shortShuntStub' ? 8.5 : 9.5));
          if (desId && lbl) {
            s += `<text x="${lx}" y="${cyMid - 1.5}" text-anchor="start" fill="${col}" opacity="0.88" font-size="7.4" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
            s += `<text x="${lx}" y="${cyMid + 8.5}" text-anchor="start" fill="${col}" font-size="7.8" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
          } else if (desId) {
            s += `<text x="${lx}" y="${cyMid + 2.5}" text-anchor="start" fill="${col}" opacity="0.88" font-size="7.5" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
          } else if (lbl) {
            s += `<text x="${lx}" y="${cyMid + 2.5}" text-anchor="start" fill="${col}" font-size="7.8" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
          }
        } else if (isHangStub) {
          const lx = mx + 9;
          if (desId && lbl) {
            s += `<text x="${lx}" y="${topY + 9}" text-anchor="start" fill="${col}" opacity="0.88" font-size="7.4" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
            s += `<text x="${lx}" y="${topY + 18.5}" text-anchor="start" fill="${col}" font-size="7.6" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
          } else if (desId) {
            s += `<text x="${lx}" y="${topY + 13}" text-anchor="start" fill="${col}" opacity="0.88" font-size="7.5" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
          } else if (lbl) {
            s += `<text x="${lx}" y="${topY + 13}" text-anchor="start" fill="${col}" font-size="7.6" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
          }
        } else {
          if (desId) {
            s += `<text x="${mx}" y="${topY - 11.5}" text-anchor="middle" fill="${col}" opacity="0.88" font-size="7.5" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
          }
          if (lbl) {
            s += `<text x="${mx}" y="${topY + 17.5}" text-anchor="middle" fill="${col}" font-size="8.0" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
          }
        }
      }
    } else {
      if (desId) {
        s += `<text x="${x + 4}" y="${h - 4}" text-anchor="start" fill="${col}" opacity="0.82" font-size="7.5" font-weight="700" font-family="monospace" pointer-events="none">${escSvg(desId)}</text>`;
      }

      if (c.type === 'subgroup') {
        if (showVals) {
          const lines = subgroupValueLines(c);
          if (lines.length === 1) {
            s += `<text x="${mx}" y="11" text-anchor="middle" fill="${col}" font-size="7.2" font-family="monospace" pointer-events="none">${escSvg(lines[0])}</text>`;
          } else {
            s += `<text x="${mx}" y="8.5" text-anchor="middle" fill="${col}" font-size="6.7" font-family="monospace" pointer-events="none">${escSvg(lines[0])}</text>`;
            s += `<text x="${mx}" y="16" text-anchor="middle" fill="${col}" font-size="6.7" font-family="monospace" pointer-events="none">${escSvg(lines[1])}</text>`;
          }
        }
      } else if (c.type === 'touchstone') {
        const isCustomSym = c.symbolType && c.symbolType !== 'square' && !isShuntComp;
        const custom = (c.customName || '').trim();
        const flipMark = c.flipped && c.tsData && c.tsData.ports === 2 ? ' ⇄' : '';
        let topLbl = '';
        if (custom) {
          topLbl = `${custom}${flipMark}`;
        } else if (flipMark) {
          topLbl = 'P2⇄P1';
        }
        if (topLbl) {
          s += `<text x="${mx}" y="12" text-anchor="middle" fill="${col}" font-size="8" font-family="monospace" pointer-events="none">${escSvg(topLbl)}</text>`;
        }
        if (isCustomSym) {
          // Place "SnP" indicator cleanly on the opposite side (below symbol) from the component name (top)
          s += `<text x="${mx}" y="${topY + 18.5}" text-anchor="middle" fill="${col}" font-size="7.2" font-weight="600" opacity="0.88" font-family="sans-serif" pointer-events="none">SnP</text>`;
        }
      } else {
        const lbl = showVals ? compShortLbl(c) : '';
        if (lbl) {
          s += `<text x="${mx}" y="12" text-anchor="middle" fill="${col}" font-size="8.5" font-family="monospace" pointer-events="none">${escSvg(lbl)}</text>`;
        }
      }
    }

    if (c.type === 'subgroup') {
      const els = (c.elements || []).slice(0, 3);
      const n = els.length;
      if (c.mount === 'shunt') {
        s += `<line x1="${x}" y1="${topY}" x2="${x + segW}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
        s += `<circle cx="${mx}" cy="${topY}" r="2.3" fill="${col}"/>`;
        if (c.groupType === 'parallel' && n > 1) {
          // Parallel branches side-by-side between top & bottom bus bars in shunt column
          const busTopY = topY + 6;
          const busBotY = gndY - 6;
          const legGap = n === 3 ? 22 : 24;
          const x0Leg = mx - ((n - 1) * legGap) / 2;
          const xLastLeg = x0Leg + (n - 1) * legGap;
          s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${busTopY}" stroke="${col}" stroke-width="1.6"/>`;
          s += `<line x1="${x0Leg}" y1="${busTopY}" x2="${xLastLeg}" y2="${busTopY}" stroke="${col}" stroke-width="1.6"/>`;
          s += `<line x1="${x0Leg}" y1="${busBotY}" x2="${xLastLeg}" y2="${busBotY}" stroke="${col}" stroke-width="1.6"/>`;
          s += `<line x1="${mx}" y1="${busBotY}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.6"/>`;
          s += drawGnd(mx, gndY, col);
          els.forEach((el, i) => {
            const lx = x0Leg + i * legGap;
            const eSel = isSel && state.selectedElemId === el.id;
            const eOp = el.enabled === false ? 0.35 : 1;
            const eCol = el.enabled === false ? pal.disabled : col;
            s += `<g opacity="${eOp}" ${noSel ? '' : `class="schem-sub-elem" data-comp-id="${c.id}" data-elem-id="${el.id}" style="cursor:pointer"`}>`;
            if (!noSel) {
              s += `<rect x="${lx - 10}" y="${busTopY + 1}" width="20" height="${busBotY - busTopY - 2}" rx="3" fill="${eSel ? pal.subSelFill : 'transparent'}" stroke="${eSel ? pal.subSelStroke : 'none'}" stroke-width="1" pointer-events="all"/>`;
            }
            s += drawMiniElemV(el.kind || el.type, lx, busTopY, busBotY, eCol, pal.bodyFill, isIEC);
            s += `</g>`;
          });
        } else {
          // Series stack vertically down shunt leg to ground
          const yStart = topY + 2;
          const yEnd = gndY - 2;
          const stepH = (yEnd - yStart) / Math.max(1, n);
          s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${yStart}" stroke="${col}" stroke-width="1.5"/>`;
          s += `<line x1="${mx}" y1="${yEnd}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.5"/>`;
          s += drawGnd(mx, gndY, col);
          els.forEach((el, i) => {
            const yA = yStart + i * stepH;
            const yB = yA + stepH;
            const eSel = isSel && state.selectedElemId === el.id;
            const eOp = el.enabled === false ? 0.35 : 1;
            const eCol = el.enabled === false ? pal.disabled : col;
            s += `<g opacity="${eOp}" ${noSel ? '' : `class="schem-sub-elem" data-comp-id="${c.id}" data-elem-id="${el.id}" style="cursor:pointer"`}>`;
            if (!noSel) {
              s += `<rect x="${mx - 14}" y="${yA + 0.5}" width="28" height="${stepH - 1}" rx="3" fill="${eSel ? pal.subSelFill : 'transparent'}" stroke="${eSel ? pal.subSelStroke : 'none'}" stroke-width="1" pointer-events="all"/>`;
            }
            s += drawMiniElemV(el.kind || el.type, mx, yA, yB, eCol, pal.bodyFill, isIEC);
            s += `</g>`;
          });
        }
      } else {
        // Series mount subgroup
        if (c.groupType === 'parallel' && n > 1) {
          // Parallel horizontal branches between left/right vertical bus bars
          const busL = mx - 20;
          const busR = mx + 20;
          const rowGap = n === 3 ? 13.5 : 17;
          const y0Br = topY - ((n - 1) * rowGap) / 2;
          const yLastBr = y0Br + (n - 1) * rowGap;
          s += `<line x1="${x}" y1="${topY}" x2="${busL}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
          s += `<line x1="${busR}" y1="${topY}" x2="${x + segW}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
          s += `<circle cx="${busL}" cy="${topY}" r="2.1" fill="${col}"/>`;
          s += `<circle cx="${busR}" cy="${topY}" r="2.1" fill="${col}"/>`;
          s += `<line x1="${busL}" y1="${y0Br}" x2="${busL}" y2="${yLastBr}" stroke="${col}" stroke-width="1.6"/>`;
          s += `<line x1="${busR}" y1="${y0Br}" x2="${busR}" y2="${yLastBr}" stroke="${col}" stroke-width="1.6"/>`;
          els.forEach((el, i) => {
            const by = y0Br + i * rowGap;
            const eSel = isSel && state.selectedElemId === el.id;
            const eOp = el.enabled === false ? 0.35 : 1;
            const eCol = el.enabled === false ? pal.disabled : col;
            s += `<g opacity="${eOp}" ${noSel ? '' : `class="schem-sub-elem" data-comp-id="${c.id}" data-elem-id="${el.id}" style="cursor:pointer"`}>`;
            if (!noSel) {
              s += `<rect x="${busL + 1}" y="${by - 6.5}" width="${busR - busL - 2}" height="13" rx="3" fill="${eSel ? pal.subSelFill : 'transparent'}" stroke="${eSel ? pal.subSelStroke : 'none'}" stroke-width="1" pointer-events="all"/>`;
            }
            s += drawMiniElemH(el.kind || el.type, busL, busR, by, eCol, pal.bodyFill, isIEC);
            s += `</g>`;
          });
        } else {
          // Series inline horizontal elements along main rail
          const leadL = x + 9;
          const leadR = x + segW - 9;
          const stepW = (leadR - leadL) / Math.max(1, n);
          s += `<line x1="${x}" y1="${topY}" x2="${leadL}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
          s += `<line x1="${leadR}" y1="${topY}" x2="${x + segW}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
          s += `<circle cx="${leadL}" cy="${topY}" r="2" fill="${col}"/>`;
          s += `<circle cx="${leadR}" cy="${topY}" r="2" fill="${col}"/>`;
          els.forEach((el, i) => {
            const xA = leadL + i * stepW;
            const xB = xA + stepW;
            const eSel = isSel && state.selectedElemId === el.id;
            const eOp = el.enabled === false ? 0.35 : 1;
            const eCol = el.enabled === false ? pal.disabled : col;
            s += `<g opacity="${eOp}" ${noSel ? '' : `class="schem-sub-elem" data-comp-id="${c.id}" data-elem-id="${el.id}" style="cursor:pointer"`}>`;
            if (!noSel) {
              s += `<rect x="${xA + 0.5}" y="${topY - 11}" width="${stepW - 1}" height="22" rx="3" fill="${eSel ? pal.subSelFill : 'transparent'}" stroke="${eSel ? pal.subSelStroke : 'none'}" stroke-width="1" pointer-events="all"/>`;
            }
            s += drawMiniElemH(el.kind || el.type, xA, xB, topY, eCol, pal.bodyFill, isIEC);
            s += `</g>`;
          });
        }
      }
    } else if (isShunt(c)) {
      s += `<line x1="${x}" y1="${topY}" x2="${x + segW}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
      s += `<circle cx="${mx}" cy="${topY}" r="2.3" fill="${col}"/>`;
      const cy = (topY + gndY) / 2;
      if (c.type === 'parR') {
        s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${cy - 8.5}" stroke="${col}" stroke-width="1.7"/>`;
        s += isIEC
          ? `<rect x="${mx - 4.5}" y="${cy - 8.5}" width="9" height="17" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`
          : `<path d="M${mx} ${cy - 8.5} L${mx - 4} ${cy - 5.5} L${mx + 4} ${cy - 2} L${mx - 4} ${cy + 1.5} L${mx + 4} ${cy + 5} L${mx} ${cy + 8.5}" fill="none" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx}" y1="${cy + 8.5}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.7"/>`;
        s += drawGnd(mx, gndY, col);
      } else if (c.type === 'parC') {
        s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${cy - 2.4}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx - 7}" y1="${cy - 2.4}" x2="${mx + 7}" y2="${cy - 2.4}" stroke="${col}" stroke-width="1.8"/>`;
        s += `<line x1="${mx - 7}" y1="${cy + 2.4}" x2="${mx + 7}" y2="${cy + 2.4}" stroke="${col}" stroke-width="1.8"/>`;
        s += `<line x1="${mx}" y1="${cy + 2.4}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.7"/>`;
        s += drawGnd(mx, gndY, col);
      } else if (c.type === 'parL') {
        s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${cy - 8.2}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<path d="M${mx} ${cy - 8.2} c5 0 5 5.5 0 5.5 c5 0 5 5.5 0 5.5 c5 0 5 5.5 0 5.5" fill="none" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx}" y1="${cy + 8.3}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.7"/>`;
        s += drawGnd(mx, gndY, col);
      } else if (c.type === 'openShuntStub' || c.type === 'shortShuntStub') {
        s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${cy - 8.5}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<rect x="${mx - 4.5}" y="${cy - 8.5}" width="9" height="17" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`;
        if (c.type === 'openShuntStub') {
          s += `<circle cx="${mx}" cy="${cy + 11.5}" r="2.1" fill="none" stroke="${col}" stroke-width="1.5"/>`;
        } else {
          s += `<line x1="${mx}" y1="${cy + 8.5}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.7"/>`;
          s += drawGnd(mx, gndY, col);
        }
      } else {
        s += `<line x1="${mx}" y1="${topY}" x2="${mx}" y2="${cy - 8.5}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<rect x="${mx - 11}" y="${cy - 8.5}" width="22" height="17" rx="3.5" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<text x="${mx}" y="${cy + 2.5}" text-anchor="middle" fill="${col}" font-size="7.5" font-weight="600" font-family="sans-serif">SnP</text>`;
        s += `<line x1="${mx}" y1="${cy + 8.5}" x2="${mx}" y2="${gndY}" stroke="${col}" stroke-width="1.7"/>`;
        s += drawGnd(mx, gndY, col);
      }
    } else {
      const sym = c.type === 'touchstone' ? c.symbolType : c.type;
      const leadL = mx - 19;
      const leadR = mx + 19;
      s += `<line x1="${x}" y1="${topY}" x2="${leadL}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
      s += `<line x1="${leadR}" y1="${topY}" x2="${x + segW}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>`;
      s += `<circle cx="${leadL}" cy="${topY}" r="2" fill="${col}"/>`;
      s += `<circle cx="${leadR}" cy="${topY}" r="2" fill="${col}"/>`;
      s += `<line x1="${leadL}" y1="${topY}" x2="${mx - 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
      s += `<line x1="${mx + 15}" y1="${topY}" x2="${leadR}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;

      if (sym === 'serR' || sym === 'resistor') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 11}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx + 11}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += isIEC
          ? `<rect x="${mx - 11}" y="${topY - 5}" width="22" height="10" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`
          : `<path d="M${mx - 11} ${topY} L${mx - 8.5} ${topY - 5} L${mx - 4.2} ${topY + 5} L${mx} ${topY - 5} L${mx + 4.2} ${topY + 5} L${mx + 8.5} ${topY - 5} L${mx + 11} ${topY}" fill="none" stroke="${col}" stroke-width="1.7"/>`;
      } else if (sym === 'serL' || sym === 'inductor') {
        s += `<path d="M${mx - 15} ${topY} c0 -7 7.5 -7 7.5 0 c0 -7 7.5 -7 7.5 0 c0 -7 7.5 -7 7.5 0 c0 -7 7.5 -7 7.5 0" fill="none" stroke="${col}" stroke-width="1.7"/>`;
      } else if (sym === 'serC' || sym === 'capacitor') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 3}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx - 3}" y1="${topY - 7.5}" x2="${mx - 3}" y2="${topY + 7.5}" stroke="${col}" stroke-width="1.8"/>`;
        s += `<line x1="${mx + 3}" y1="${topY - 7.5}" x2="${mx + 3}" y2="${topY + 7.5}" stroke="${col}" stroke-width="1.8"/>`;
        s += `<line x1="${mx + 3}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
      } else if (sym === 'seriesTL' || sym === 'qwave' || sym === 'tline') {
        s += `<rect x="${mx - 15}" y="${topY - 6}" width="30" height="12" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<ellipse cx="${mx - 15}" cy="${topY}" rx="2.2" ry="6" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.4"/>`;
        s += `<ellipse cx="${mx + 15}" cy="${topY}" rx="2.2" ry="6" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.4"/>`;
        if (sym === 'qwave') {
          s += `<text x="${mx}" y="${topY + 3}" text-anchor="middle" fill="${col}" font-size="8" font-weight="600" font-family="sans-serif">λ/4</text>`;
        }
      } else if (sym === 'openSeriesStub' || sym === 'shortSeriesStub') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 4}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx + 4}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx - 4}" y1="${topY}" x2="${mx - 4}" y2="${topY + 19}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx + 4}" y1="${topY}" x2="${mx + 4}" y2="${topY + 19}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<rect x="${mx - 4}" y="${topY + 3}" width="8" height="13" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.3"/>`;
        if (sym === 'openSeriesStub') {
          s += `<circle cx="${mx - 4}" cy="${topY + 21}" r="1.8" fill="none" stroke="${col}" stroke-width="1.4"/>`;
          s += `<circle cx="${mx + 4}" cy="${topY + 21}" r="1.8" fill="none" stroke="${col}" stroke-width="1.4"/>`;
        } else {
          s += `<line x1="${mx - 4}" y1="${topY + 19}" x2="${mx + 4}" y2="${topY + 19}" stroke="${col}" stroke-width="2.2"/>`;
        }
      } else if (sym === 'transformer') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 6.5}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx + 6.5}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<path d="M${mx - 6.5} ${topY - 6.5} c4 0 4 6.5 0 6.5 c4 0 4 6.5 0 6.5" fill="none" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx - 1.5}" y1="${topY - 6.5}" x2="${mx - 1.5}" y2="${topY + 6.5}" stroke="${col}" stroke-width="1.3"/>`;
        s += `<line x1="${mx + 1.5}" y1="${topY - 6.5}" x2="${mx + 1.5}" y2="${topY + 6.5}" stroke="${col}" stroke-width="1.3"/>`;
        s += `<path d="M${mx + 6.5} ${topY - 6.5} c-4 0 -4 6.5 0 6.5 c-4 0 -4 6.5 0 6.5" fill="none" stroke="${col}" stroke-width="1.7"/>`;
      } else if (c.type === 'amp') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 10}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<polygon points="${mx - 10},${topY - 9.5} ${mx - 10},${topY + 9.5} ${mx + 10.5},${topY}" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7" stroke-linejoin="round"/>`;
        s += `<line x1="${mx + 10.5}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<text x="${mx - 3.5}" y="${topY + 2.8}" text-anchor="middle" fill="${col}" font-size="6.8" font-weight="700" font-family="sans-serif">${c.nlEnabled ? 'NL' : 'RF'}</text>`;
      } else if (c.type === 'atten') {
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 11.5}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<rect x="${mx - 11.5}" y="${topY - 8}" width="23" height="16" rx="2.5" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<path d="M${mx - 7.5} ${topY + 3.5} L${mx - 3.5} ${topY - 3.5} L${mx} ${topY + 3.5} L${mx + 3.5} ${topY - 3.5} L${mx + 7.5} ${topY + 3.5}" fill="none" stroke="${col}" stroke-width="1.35" stroke-linejoin="round" opacity="0.5"/>`;
        s += `<text x="${mx}" y="${topY + 2.8}" text-anchor="middle" fill="${col}" font-size="6.8" font-weight="700" font-family="sans-serif">dB</text>`;
        s += `<line x1="${mx + 11.5}" y1="${topY}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.7"/>`;
      } else if (c.type === 'mutualL') {
        const dot2Y = c.dotInvert ? (topY + 6.5) : (topY - 6.5);
        s += `<line x1="${mx - 15}" y1="${topY}" x2="${mx - 6.5}" y2="${topY - 6.5}" stroke="${col}" stroke-width="1.5"/>`;
        s += `<path d="M${mx - 6.5} ${topY - 6.5} c4 0 4 6.5 0 6.5 c4 0 4 6.5 0 6.5" fill="none" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx - 6.5}" y1="${topY + 6.5}" x2="${mx - 12}" y2="${topY + 6.5}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>`;
        s += `<line x1="${mx - 12}" y1="${topY + 6.5}" x2="${mx - 12}" y2="${topY + 12}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>`;
        s += `<line x1="${mx - 1.5}" y1="${topY - 7.5}" x2="${mx - 1.5}" y2="${topY + 7.5}" stroke="${col}" stroke-width="1.15" stroke-dasharray="2 1.8"/>`;
        s += `<line x1="${mx + 1.5}" y1="${topY - 7.5}" x2="${mx + 1.5}" y2="${topY + 7.5}" stroke="${col}" stroke-width="1.15" stroke-dasharray="2 1.8"/>`;
        s += `<path d="M${mx + 6.5} ${topY - 6.5} c-4 0 -4 6.5 0 6.5 c-4 0 -4 6.5 0 6.5" fill="none" stroke="${col}" stroke-width="1.7"/>`;
        s += `<line x1="${mx + 6.5}" y1="${topY - 6.5}" x2="${mx + 15}" y2="${topY}" stroke="${col}" stroke-width="1.5"/>`;
        s += `<line x1="${mx + 6.5}" y1="${topY + 6.5}" x2="${mx + 12}" y2="${topY + 6.5}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>`;
        s += `<line x1="${mx + 12}" y1="${topY + 6.5}" x2="${mx + 12}" y2="${topY + 12}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>`;
        s += `<circle cx="${mx - 9.2}" cy="${topY - 6.5}" r="1.65" fill="${col}"/>`;
        s += `<circle cx="${mx + 9.2}" cy="${dot2Y}" r="1.65" fill="${col}"/>`;
      } else {
        s += `<rect x="${mx - 15}" y="${topY - 9.5}" width="30" height="19" rx="4" fill="${pal.bodyFill}" stroke="${col}" stroke-width="1.7"/>`;
        s += `<text x="${mx}" y="${topY + 3}" text-anchor="middle" fill="${col}" font-size="8" font-weight="600" font-family="sans-serif">SnP</text>`;
      }
    }

    s += `</g>`;
    x += segW;
    if (!noSel && cIdx < ordered.length - 1) {
      // Between ordered[cIdx] (closer to source) and ordered[cIdx+1] (closer to load)
      // In original comps array (load->source), that wire node index is (ordered.length - 1 - cIdx)
      probeJunctions.push({ x, nodeIdx: ordered.length - 1 - cIdx });
    }
  });

  // Interactive Circuit Probe Nodes between adjacent components (optional, off by default)
  if (!noSel && state.showSchemProbes && probeJunctions.length) {
    for (const pj of probeJunctions) {
      const isP = state.selectedProbeIdx === pj.nodeIdx;
      s += `<g class="schem-probe-node ${isP ? 'active' : ''}" data-probe-idx="${pj.nodeIdx}" style="cursor:pointer">
        <title>Probe complex impedance at this node</title>
        <circle cx="${pj.x}" cy="${topY}" r="9" fill="transparent" pointer-events="all"/>
        ${isP ? `<circle cx="${pj.x}" cy="${topY}" r="5.8" fill="rgba(232,137,72,0.22)" stroke="#e88948" stroke-width="1.3"/>` : ''}
        <circle cx="${pj.x}" cy="${topY}" r="${isP ? 3.2 : 2.6}" fill="${isP ? '#e88948' : pal.bodyFill}" stroke="${isP ? '#ffffff' : '#e88948'}" stroke-width="1.25"/>
        ${isP ? `<text x="${pj.x}" y="${topY - 8.5}" text-anchor="middle" fill="#e88948" font-size="7.5" font-weight="700" font-family="sans-serif" pointer-events="none">P</text>` : ''}
      </g>`;
    }
  }

  // Zout Output-Plane Arrow Indicator (visible whenever any active plot shows S22 / Out RL)
  if (showZout) {
    const zoutX = x + 13;
    s += `<g pointer-events="none">
      <line x1="${zoutX - 4.5}" y1="${topY - 7.5}" x2="${zoutX + 3}" y2="${topY - 7.5}" stroke="${pal.s22}" stroke-width="1.4"/>
      <polyline points="${zoutX - 1.5},${topY - 10} ${zoutX - 4.5},${topY - 7.5} ${zoutX - 1.5},${topY - 5}" fill="none" stroke="${pal.s22}" stroke-width="1.4"/>
      <text x="${zoutX}" y="11.5" text-anchor="middle" fill="${pal.s22}" font-size="9" font-weight="600" font-family="sans-serif">Z<tspan dy="2" font-size="6.4">out</tspan></text>
    </g>`;
  }

  // Load Port (Z_L or SnP Load) — Clickable
  const loadX = x + (showZout ? 32 : 20);
  const loadCy = (topY + gndY) / 2;
  const isS1PLoad = portSt.loadMode === 's1p' && portSt.loadS1P && portSt.loadS1P.tsData;
  const loadBox = isS1PLoad
    ? `<rect x="${loadX - 11}" y="${loadCy - 8.5}" width="22" height="17" rx="3.5" fill="${pal.bodyFill}" stroke="${pal.wire}" stroke-width="1.6"/>
       <text x="${loadX}" y="${loadCy + 2.5}" text-anchor="middle" fill="${pal.portTxt}" font-size="7" font-weight="700" font-family="sans-serif">SnP</text>`
    : `<rect x="${loadX - 4.5}" y="${loadCy - 8.5}" width="9" height="17" fill="${pal.bodyFill}" stroke="${pal.wire}" stroke-width="1.6"/>`;
  s += `<g ${noSel ? '' : `class="schem-port" data-port="ZL" style="cursor:pointer"`}>
    ${noSel ? '' : `<rect x="${x + 2}" y="0" width="${totalW - x - 4}" height="${h}" rx="5" fill="transparent" pointer-events="all"/>`}
    <line x1="${x}" y1="${topY}" x2="${loadX}" y2="${topY}" stroke="${pal.wire}" stroke-width="1.5"/>
    <line x1="${loadX}" y1="${topY}" x2="${loadX}" y2="${loadCy - 8.5}" stroke="${pal.wire}" stroke-width="1.6"/>
    ${loadBox}
    <line x1="${loadX}" y1="${loadCy + 8.5}" x2="${loadX}" y2="${gndY}" stroke="${pal.wire}" stroke-width="1.6"/>
    ${drawGnd(loadX, gndY, pal.wire)}
    <text x="${loadX}" y="11.5" text-anchor="middle" fill="${pal.portTxt}" font-size="9.5" font-weight="600" font-family="sans-serif" pointer-events="none">Z<tspan dy="2" font-size="6.8">L</tspan></text>
    ${showPorts ? drawPortVal(loadX + 10, loadCy, 'start', isS1PLoad ? ['SnP'] : fmtPortLines(portSt.ZL)) : ''}
  </g>`;

  s += `</svg>`;
  return s;
}

// // Crisp schematic SVG icons (40×30) for Add Component & Switch Component buttons
export function buildMiniCompIcon(type, isIEC = state.schematicStd === 'IEC') {
  const s = 'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"';
  const gnd = (x, y = 23.5) =>
    `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 2.5}" ${s}/>` +
    `<line x1="${x - 4.5}" y1="${y + 2.5}" x2="${x + 4.5}" y2="${y + 2.5}" ${s}/>` +
    `<line x1="${x - 2.6}" y1="${y + 4.8}" x2="${x + 2.6}" y2="${y + 4.8}" ${s}/>`;
  let body = '';
  switch (type) {
    case 'serR':
      body = isIEC
        ? `<line x1="2" y1="15" x2="11" y2="15" ${s}/><rect x="11" y="10.5" width="18" height="9" ${s}/><line x1="29" y1="15" x2="38" y2="15" ${s}/>`
        : `<path d="M2 15 H10 L12 10.5 L15.2 19.5 L18.4 10.5 L21.6 19.5 L24.8 10.5 L28 19.5 L30 15 H38" ${s}/>`;
      break;
    case 'serL':
      body = `<line x1="2" y1="15" x2="9" y2="15" ${s}/><path d="M9 15 c0 -6.8 7.3 -6.8 7.3 0 c0 -6.8 7.3 -6.8 7.3 0 c0 -6.8 7.3 -6.8 7.3 0" ${s}/><line x1="30.9" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'serC':
      body = `<line x1="2" y1="15" x2="16.5" y2="15" ${s}/><line x1="16.5" y1="7.5" x2="16.5" y2="22.5" ${s}/><line x1="23.5" y1="7.5" x2="23.5" y2="22.5" ${s}/><line x1="23.5" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'seriesSubgroup':
      body = `<line x1="2" y1="15" x2="7.5" y2="15" ${s}/>` +
        `<rect x="7.5" y="4" width="25" height="22" rx="3" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-opacity="0.58" stroke-width="1.2"/>` +
        `<line x1="11" y1="9.5" x2="11" y2="20.5" ${s}/><line x1="29" y1="9.5" x2="29" y2="20.5" ${s}/>` +
        `<line x1="7.5" y1="15" x2="11" y2="15" ${s}/><line x1="29" y1="15" x2="32.5" y2="15" ${s}/>` +
        `<line x1="11" y1="9.5" x2="13.5" y2="9.5" ${s}/><path d="M13.5 9.5 c0 -4.2 4.3 -4.2 4.3 0 c0 -4.2 4.3 -4.2 4.3 0 c0 -4.2 4.3 -4.2 4.3 0" ${s}/><line x1="26.4" y1="9.5" x2="29" y2="9.5" ${s}/>` +
        `<line x1="11" y1="20.5" x2="18" y2="20.5" ${s}/><line x1="18" y1="16.8" x2="18" y2="24.2" ${s}/><line x1="22" y1="16.8" x2="22" y2="24.2" ${s}/><line x1="22" y1="20.5" x2="29" y2="20.5" ${s}/>` +
        `<line x1="32.5" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'parR':
      body = `<line x1="2" y1="5.5" x2="38" y2="5.5" ${s}/><circle cx="20" cy="5.5" r="1.8" fill="currentColor"/>` +
        (isIEC
          ? `<line x1="20" y1="5.5" x2="20" y2="9.5" ${s}/><rect x="16" y="9.5" width="8" height="12" ${s}/><line x1="20" y1="21.5" x2="20" y2="23.5" ${s}/>`
          : `<path d="M20 5.5 V8.5 L16.5 10.6 L23.5 13.4 L16.5 16.2 L23.5 19 L16.5 21.2 L20 22.8 V23.5" ${s}/>`) + gnd(20, 23.5);
      break;
    case 'parL':
      body = `<line x1="2" y1="5.5" x2="38" y2="5.5" ${s}/><circle cx="20" cy="5.5" r="1.8" fill="currentColor"/><line x1="20" y1="5.5" x2="20" y2="8.8" ${s}/><path d="M20 8.8 c5.4 0 5.4 4.5 0 4.5 c5.4 0 5.4 4.5 0 4.5 c5.4 0 5.4 4.5 0 4.5" ${s}/><line x1="20" y1="22.3" x2="20" y2="23.5" ${s}/>` + gnd(20, 23.5);
      break;
    case 'parC':
      body = `<line x1="2" y1="5.5" x2="38" y2="5.5" ${s}/><circle cx="20" cy="5.5" r="1.8" fill="currentColor"/><line x1="20" y1="5.5" x2="20" y2="12.5" ${s}/><line x1="13" y1="12.5" x2="27" y2="12.5" ${s}/><line x1="13" y1="17" x2="27" y2="17" ${s}/><line x1="20" y1="17" x2="20" y2="23.5" ${s}/>` + gnd(20, 23.5);
      break;
    case 'shuntSubgroup':
      body = `<line x1="2" y1="4.5" x2="38" y2="4.5" ${s}/><circle cx="20" cy="4.5" r="1.8" fill="currentColor"/>` +
        `<rect x="11" y="7.5" width="18" height="15.5" rx="2.5" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-opacity="0.58" stroke-width="1.2"/>` +
        `<line x1="20" y1="4.5" x2="20" y2="8.8" ${s}/>` +
        `<path d="M20 8.8 c4 0 4 3.2 0 3.2 c4 0 4 3.2 0 3.2" ${s}/>` +
        `<line x1="20" y1="15.2" x2="20" y2="17.2" ${s}/><line x1="14.5" y1="17.2" x2="25.5" y2="17.2" ${s}/><line x1="14.5" y1="20.2" x2="25.5" y2="20.2" ${s}/>` +
        `<line x1="20" y1="20.2" x2="20" y2="24" ${s}/>` + gnd(20, 24);
      break;
    case 'seriesTL':
      body = `<line x1="2" y1="15" x2="9" y2="15" ${s}/><rect x="9" y="9" width="22" height="12" rx="2.2" ${s}/><ellipse cx="10.8" cy="15" rx="2" ry="6" ${s}/><line x1="31" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'qwave':
      body = `<line x1="2" y1="15" x2="8" y2="15" ${s}/><rect x="8" y="8" width="24" height="14" rx="2.4" ${s}/><text x="20" y="18" text-anchor="middle" fill="currentColor" font-size="9" font-weight="700" font-family="sans-serif">λ/4</text><line x1="32" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'openShuntStub':
      body = `<line x1="2" y1="6" x2="38" y2="6" ${s}/><circle cx="20" cy="6" r="1.8" fill="currentColor"/><line x1="20" y1="6" x2="20" y2="10" ${s}/><rect x="16.5" y="10" width="7" height="11" ${s}/><circle cx="20" cy="24" r="2.3" ${s}/>`;
      break;
    case 'shortShuntStub':
      body = `<line x1="2" y1="6" x2="38" y2="6" ${s}/><circle cx="20" cy="6" r="1.8" fill="currentColor"/><line x1="20" y1="6" x2="20" y2="10" ${s}/><rect x="16.5" y="10" width="7" height="11" ${s}/><line x1="20" y1="21" x2="20" y2="23.5" ${s}/>` + gnd(20, 23.5);
      break;
    case 'openSeriesStub':
      body = `<line x1="2" y1="8" x2="15" y2="8" ${s}/><line x1="25" y1="8" x2="38" y2="8" ${s}/><line x1="15" y1="8" x2="15" y2="22" ${s}/><line x1="25" y1="8" x2="25" y2="22" ${s}/><rect x="15" y="11" width="10" height="8" stroke="currentColor" stroke-width="1.2" fill="none"/><circle cx="15" cy="24.2" r="1.8" ${s}/><circle cx="25" cy="24.2" r="1.8" ${s}/>`;
      break;
    case 'shortSeriesStub':
      body = `<line x1="2" y1="8" x2="15" y2="8" ${s}/><line x1="25" y1="8" x2="38" y2="8" ${s}/><line x1="15" y1="8" x2="15" y2="23" ${s}/><line x1="25" y1="8" x2="25" y2="23" ${s}/><rect x="15" y="11" width="10" height="8" stroke="currentColor" stroke-width="1.2" fill="none"/><line x1="15" y1="23" x2="25" y2="23" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;
      break;
    case 'transformer':
      body = `<line x1="2" y1="15" x2="11" y2="15" ${s}/><path d="M11 8 c4.8 0 4.8 7 0 7 c4.8 0 4.8 7 0 7" ${s}/><line x1="18.2" y1="8" x2="18.2" y2="22" ${s}/><line x1="21.8" y1="8" x2="21.8" y2="22" ${s}/><path d="M29 8 c-4.8 0 -4.8 7 0 7 c-4.8 0 -4.8 7 0 7" ${s}/><line x1="29" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'amp':
      body = `<line x1="2" y1="15" x2="10" y2="15" ${s}/><polygon points="10,6.5 10,23.5 29,15" ${s}/><line x1="29" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'atten':
      body = `<line x1="2" y1="15" x2="8.5" y2="15" ${s}/><rect x="8.5" y="7.5" width="23" height="15" rx="2.5" ${s}/><text x="20" y="18" text-anchor="middle" fill="currentColor" font-size="8.2" font-weight="700" font-family="sans-serif">dB</text><line x1="31.5" y1="15" x2="38" y2="15" ${s}/>`;
      break;
    case 'mutualL':
      body = `<line x1="2" y1="15" x2="11" y2="15" ${s}/><path d="M11 8 c4.8 0 4.8 7 0 7 c4.8 0 4.8 7 0 7" ${s}/><line x1="18.2" y1="8" x2="18.2" y2="22" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.8"/><line x1="21.8" y1="8" x2="21.8" y2="22" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.8"/><path d="M29 8 c-4.8 0 -4.8 7 0 7 c-4.8 0 -4.8 7 0 7" ${s}/><line x1="29" y1="15" x2="38" y2="15" ${s}/><circle cx="7.8" cy="8.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="32.2" cy="8.5" r="1.5" fill="currentColor" stroke="none"/>`;
      break;
    default:
      body = `<line x1="2" y1="15" x2="8.5" y2="15" ${s}/><rect x="8.5" y="7.5" width="23" height="15" rx="3" ${s}/><text x="20" y="18" text-anchor="middle" fill="currentColor" font-size="8.5" font-weight="700" font-family="sans-serif">SnP</text><line x1="31.5" y1="15" x2="38" y2="15" ${s}/>`;
      break;
  }
  return `<svg class="comp-btn-ico" width="40" height="30" viewBox="0 0 40 30" aria-hidden="true">${body}</svg>`;
}

// Mini topology preview SVG (76×30) for each RF Circuit Template (Source → Load, left → right)
export function buildTemplatePreviewSVG(tplId, isIEC = state.schematicStd === 'IEC') {
  const s = 'stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" fill="none"';
  const y = 10;
  const gY = 25;
  const gnd = (gx) =>
    `<line x1="${gx - 3.2}" y1="${gY}" x2="${gx + 3.2}" y2="${gY}" ${s}/><line x1="${gx - 1.8}" y1="${gY + 2}" x2="${gx + 1.8}" y2="${gY + 2}" ${s}/>`;

  const serL = (x1, x2) => {
    const mx = (x1 + x2) / 2;
    const lx = mx - 7.5;
    const rx = mx + 7.5;
    return `<line x1="${x1}" y1="${y}" x2="${lx}" y2="${y}" ${s}/><path d="M${lx} ${y} c0 -5.2 5 -5.2 5 0 c0 -5.2 5 -5.2 5 0 c0 -5.2 5 -5.2 5 0" ${s}/><line x1="${rx}" y1="${y}" x2="${x2}" y2="${y}" ${s}/>`;
  };
  const serC = (x1, x2) => {
    const mx = (x1 + x2) / 2;
    return `<line x1="${x1}" y1="${y}" x2="${mx - 2}" y2="${y}" ${s}/><line x1="${mx - 2}" y1="${y - 4.5}" x2="${mx - 2}" y2="${y + 4.5}" ${s}/><line x1="${mx + 2}" y1="${y - 4.5}" x2="${mx + 2}" y2="${y + 4.5}" ${s}/><line x1="${mx + 2}" y1="${y}" x2="${x2}" y2="${y}" ${s}/>`;
  };
  const serR = (x1, x2) => {
    const mx = (x1 + x2) / 2;
    const lx = mx - 6.5;
    const rx = mx + 6.5;
    return `<line x1="${x1}" y1="${y}" x2="${lx}" y2="${y}" ${s}/>` +
      (isIEC
        ? `<rect x="${lx}" y="${y - 3}" width="13" height="6" ${s}/>`
        : `<path d="M${lx} ${y} L${lx + 2} ${y - 3} L${lx + 5} ${y + 3} L${lx + 8} ${y - 3} L${lx + 11} ${y + 3} L${rx} ${y}" ${s}/>`) +
      `<line x1="${rx}" y1="${y}" x2="${x2}" y2="${y}" ${s}/>`;
  };
  const parC = (gx) =>
    `<circle cx="${gx}" cy="${y}" r="1.3" fill="currentColor"/><line x1="${gx}" y1="${y}" x2="${gx}" y2="15.8" ${s}/><line x1="${gx - 4.2}" y1="15.8" x2="${gx + 4.2}" y2="15.8" ${s}/><line x1="${gx - 4.2}" y1="19" x2="${gx + 4.2}" y2="19" ${s}/><line x1="${gx}" y1="19" x2="${gx}" y2="${gY}" ${s}/>${gnd(gx)}`;
  const parL = (gx) =>
    `<circle cx="${gx}" cy="${y}" r="1.3" fill="currentColor"/><line x1="${gx}" y1="${y}" x2="${gx}" y2="13" ${s}/><path d="M${gx} 13 c3.8 0 3.8 3.2 0 3.2 c3.8 0 3.8 3.2 0 3.2 c3.8 0 3.8 3.2 0 3.2" ${s}/><line x1="${gx}" y1="22.6" x2="${gx}" y2="${gY}" ${s}/>${gnd(gx)}`;
  const parR = (gx) =>
    `<circle cx="${gx}" cy="${y}" r="1.3" fill="currentColor"/><line x1="${gx}" y1="${y}" x2="${gx}" y2="13" ${s}/>` +
    (isIEC
      ? `<rect x="${gx - 2.8}" y="13" width="5.6" height="9.2" ${s}/>`
      : `<path d="M${gx} 13 L${gx - 2.6} 14.5 L${gx + 2.6} 16.8 L${gx - 2.6} 19.2 L${gx + 2.6} 21.2 L${gx} 22.2" ${s}/>`) +
    `<line x1="${gx}" y1="22.2" x2="${gx}" y2="${gY}" ${s}/>${gnd(gx)}`;

  const rail = (x1, x2) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" ${s}/>`;
  const ports = `<circle cx="4" cy="${y}" r="1.7" fill="currentColor"/><circle cx="72" cy="${y}" r="1.7" fill="currentColor"/>`;
  let body = '';

  switch (tplId) {
    case 'l-match-lp':
      body = serL(4, 48) + rail(48, 72) + parC(54);
      break;
    case 'l-match-lp-up':
      body = rail(4, 28) + parC(22) + serL(28, 72);
      break;
    case 'l-match-hp':
      body = serC(4, 48) + rail(48, 72) + parL(54);
      break;
    case 'l-match-hp-up':
      body = rail(4, 28) + parL(22) + serC(28, 72);
      break;
    case 'pi-match':
    case 'lpf-butterworth-3':
    case 'lpf-chebyshev-3':
    case 'lpf-bessel-3':
      body = rail(4, 21) + parC(17) + serL(21, 55) + rail(55, 72) + parC(59);
      break;
    case 'lpf-elliptic-3':
      // Pi Shunt C + Series Parallel L||C Tank + Shunt C
      body = rail(4, 24) + parC(14) +
        `<line x1="24" y1="5.5" x2="24" y2="14.5" ${s}/><line x1="52" y1="5.5" x2="52" y2="14.5" ${s}/>` +
        `<path d="M24 5.5 h6.5 c0 -3.8 5 -3.8 5 0 c0 -3.8 5 -3.8 5 0 c0 -3.8 5 -3.8 5 0 h6.5" ${s}/>` +
        `<line x1="24" y1="14.5" x2="36" y2="14.5" ${s}/><line x1="36" y1="11.5" x2="36" y2="17.5" ${s}/><line x1="40" y1="11.5" x2="40" y2="17.5" ${s}/><line x1="40" y1="14.5" x2="52" y2="14.5" ${s}/>` +
        rail(52, 72) + parC(62);
      break;
    case 't-match':
    case 'lpf-butterworth-3-t':
      body = serL(4, 34) + rail(34, 42) + parC(38) + serL(42, 72);
      break;
    case 'hpf-butterworth-3':
    case 'hpf-chebyshev-3':
      body = serC(4, 34) + rail(34, 42) + parL(38) + serC(42, 72);
      break;
    case 'hpf-butterworth-3-pi':
      body = rail(4, 21) + parL(17) + serC(21, 55) + rail(55, 72) + parL(59);
      break;
    case 'qwave-match':
      body = `<line x1="4" y1="${y}" x2="22" y2="${y}" ${s}/><rect x="22" y="4.5" width="32" height="11" rx="2" ${s}/><text x="38" y="12.5" text-anchor="middle" fill="currentColor" font-size="7.8" font-weight="700" font-family="sans-serif">λ/4</text><line x1="54" y1="${y}" x2="72" y2="${y}" ${s}/>`;
      break;
    case 'stub-match':
      body = rail(4, 32) + `<circle cx="20" cy="${y}" r="1.3" fill="currentColor"/><line x1="20" y1="${y}" x2="20" y2="21.5" ${s}/><circle cx="20" cy="23.5" r="1.8" ${s}/>` +
        `<rect x="32" y="5.5" width="26" height="9" rx="1.8" ${s}/>` + rail(58, 72);
      break;
    case 'stub-match-short':
      body = rail(4, 32) + `<circle cx="20" cy="${y}" r="1.3" fill="currentColor"/><line x1="20" y1="${y}" x2="20" y2="${gY}" ${s}/>${gnd(20)}` +
        `<rect x="32" y="5.5" width="26" height="9" rx="1.8" ${s}/>` + rail(58, 72);
      break;
    case 'bpf-resonator':
      // Series L+C (left), Shunt Parallel L||C (right)
      body = serL(4, 24) + serC(24, 42) + rail(42, 72) +
        `<circle cx="56" cy="${y}" r="1.3" fill="currentColor"/><line x1="56" y1="${y}" x2="56" y2="13" ${s}/><line x1="49" y1="13" x2="63" y2="13" ${s}/><line x1="49" y1="22" x2="63" y2="22" ${s}/>` +
        `<path d="M49 13 c3 0 3 3 0 3 c3 0 3 3 0 3 c3 0 3 3 0 3" ${s}/>` +
        `<line x1="63" y1="13" x2="63" y2="16.2" ${s}/><line x1="59.5" y1="16.2" x2="66.5" y2="16.2" ${s}/><line x1="59.5" y1="18.8" x2="66.5" y2="18.8" ${s}/><line x1="63" y1="18.8" x2="63" y2="22" ${s}/>` +
        `<line x1="56" y1="22" x2="56" y2="${gY}" ${s}/>${gnd(56)}`;
      break;
    case 'bpf-chebyshev-3': {
      // Shunt tank (left), Series L+C (middle), Shunt tank (right)
      const shTank = (gx) =>
        `<circle cx="${gx}" cy="${y}" r="1.3" fill="currentColor"/><line x1="${gx}" y1="${y}" x2="${gx}" y2="13" ${s}/><line x1="${gx - 5}" y1="13" x2="${gx + 5}" y2="13" ${s}/><line x1="${gx - 5}" y1="22" x2="${gx + 5}" y2="22" ${s}/>` +
        `<path d="M${gx - 5} 13 c2.6 0 2.6 3 0 3 c2.6 0 2.6 3 0 3 c2.6 0 2.6 3 0 3" ${s}/>` +
        `<line x1="${gx + 5}" y1="13" x2="${gx + 5}" y2="16.2" ${s}/><line x1="${gx + 2.2}" y1="16.2" x2="${gx + 7.8}" y2="16.2" ${s}/><line x1="${gx + 2.2}" y1="18.8" x2="${gx + 7.8}" y2="18.8" ${s}/><line x1="${gx + 5}" y1="18.8" x2="${gx + 5}" y2="22" ${s}/>` +
        `<line x1="${gx}" y1="22" x2="${gx}" y2="${gY}" ${s}/>${gnd(gx)}`;
      body = rail(4, 22) + shTank(14) + serL(22, 41) + serC(41, 54) + rail(54, 72) + shTank(62);
      break;
    }
    case 'notch-filter':
      // Series Parallel L||C (left), Shunt Series L+C (right)
      body = `<line x1="4" y1="${y}" x2="13" y2="${y}" ${s}/><line x1="13" y1="5.5" x2="13" y2="14.5" ${s}/><line x1="37" y1="5.5" x2="37" y2="14.5" ${s}/>` +
        `<path d="M13 5.5 h4 c0 -3.8 4.6 -3.8 4.6 0 c0 -3.8 4.6 -3.8 4.6 0 c0 -3.8 4.6 -3.8 4.6 0 h6.2" ${s}/>` +
        `<line x1="13" y1="14.5" x2="23" y2="14.5" ${s}/><line x1="23" y1="11.5" x2="23" y2="17.5" ${s}/><line x1="27" y1="11.5" x2="27" y2="17.5" ${s}/><line x1="27" y1="14.5" x2="37" y2="14.5" ${s}/>` +
        rail(37, 72) +
        `<circle cx="56" cy="${y}" r="1.3" fill="currentColor"/><line x1="56" y1="${y}" x2="56" y2="12" ${s}/><path d="M56 12 c3 0 3 2.5 0 2.5 c3 0 3 2.5 0 2.5" ${s}/><line x1="56" y1="17" x2="56" y2="19.2" ${s}/><line x1="52.5" y1="19.2" x2="59.5" y2="19.2" ${s}/><line x1="52.5" y1="21.8" x2="59.5" y2="21.8" ${s}/><line x1="56" y1="21.8" x2="56" y2="${gY}" ${s}/>${gnd(56)}`;
      break;
    case 'att-pi-6db':
      body = rail(4, 21) + parR(17) + serR(21, 55) + rail(55, 72) + parR(59);
      break;
    case 'att-t-10db':
      body = serR(4, 34) + rail(34, 42) + parR(38) + serR(42, 72);
      break;
    case 'rf-bias-tee':
      body = serC(4, 46) + rail(46, 72) + parL(53);
      break;
    default:
      body = rail(4, 72);
      break;
  }
  return `<svg class="tpl-prev-svg" width="76" height="30" viewBox="0 0 76 30" aria-hidden="true">${ports}${body}</svg>`;
}

// Mini Inspect Card ladder SVG for a single Touchstone (.s1p or .s2p) circuit
export function buildMiniInspectLadderSVG(comp, color = '#6fa8e8') {
  const isS1P = Boolean(comp && comp.tsData && comp.tsData.ports === 1);
  const tag = isS1P ? 'S1P' : 'S2P';
  const wire = '#94a3b8';
  if (isS1P) {
    return `<svg class="inspect-mini-svg" width="112" height="36" viewBox="0 0 112 36" aria-hidden="true">
      <line x1="8" y1="16" x2="56" y2="16" stroke="${wire}" stroke-width="1.5"/>
      <circle cx="14" cy="16" r="4.5" fill="none" stroke="${wire}" stroke-width="1.4"/>
      <text x="14" y="9" text-anchor="middle" fill="${wire}" font-size="7.2" font-family="sans-serif">P1</text>
      <rect x="56" y="7" width="38" height="18" rx="4" fill="rgba(53,61,72,0.85)" stroke="${color}" stroke-width="1.6"/>
      <text x="75" y="19" text-anchor="middle" fill="${color}" font-size="8.5" font-weight="700" font-family="sans-serif">${tag}</text>
      <line x1="75" y1="25" x2="75" y2="30" stroke="${color}" stroke-width="1.4"/>
      <line x1="69" y1="30" x2="81" y2="30" stroke="${color}" stroke-width="1.4"/>
      <line x1="72" y1="33" x2="78" y2="33" stroke="${color}" stroke-width="1.2"/>
    </svg>`;
  }
  return `<svg class="inspect-mini-svg" width="112" height="36" viewBox="0 0 112 36" aria-hidden="true">
    <line x1="16" y1="18" x2="36" y2="18" stroke="${wire}" stroke-width="1.5"/>
    <line x1="76" y1="18" x2="96" y2="18" stroke="${wire}" stroke-width="1.5"/>
    <circle cx="13" cy="18" r="4" fill="none" stroke="${wire}" stroke-width="1.4"/>
    <circle cx="99" cy="18" r="4" fill="none" stroke="${wire}" stroke-width="1.4"/>
    <text x="13" y="10" text-anchor="middle" fill="${wire}" font-size="7.2" font-family="sans-serif">P1</text>
    <text x="99" y="10" text-anchor="middle" fill="${wire}" font-size="7.2" font-family="sans-serif">P2</text>
    <rect x="36" y="8" width="40" height="20" rx="4" fill="rgba(53,61,72,0.85)" stroke="${color}" stroke-width="1.6"/>
    <text x="56" y="21" text-anchor="middle" fill="${color}" font-size="8.5" font-weight="700" font-family="sans-serif">${tag}</text>
  </svg>`;
}
