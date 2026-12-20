// =========================================================================
// DRAGGABLE PANE RESIZERS (SPLITTER, MARKER BAR, SCHEMATIC BAR & PLOT SPLIT)
// =========================================================================
import { state, saveStorage } from './state.js';
import { showToast } from './ui-helpers.js';

let _resDeps = {};
export function configureResizers(deps) {
  _resDeps = deps || {};
}

export const isLand = () => (window.innerWidth >= 1024) || (window.innerWidth >= 640 && window.innerWidth > window.innerHeight);

export function getMinPlotHeightPx() {
  const nSlots = _resDeps.getEffectiveSlotCount ? _resDeps.getEffectiveSlotCount() : 1;
  const stacked = nSlots >= 3 || (nSlots === 2 && ((_resDeps.isPhoneUI && _resDeps.isPhoneUI()) || state.splitDir === 'vertical'));
  return stacked ? 235 : 175;
}

export function getSchematicMaxFitH() {
  const host = document.getElementById('schematic-svg-host');
  const svg = host && host.querySelector('svg[data-vb-w][data-vb-h]');
  const vp = document.getElementById('visual-pane');
  const hostW = (host && host.clientWidth > 40) ? host.clientWidth : ((vp && vp.clientWidth > 80) ? vp.clientWidth - 46 : 340);
  if (!svg) return Math.max(96, Math.min(200, Math.round(hostW * 0.34)));
  const vbW = parseFloat(svg.getAttribute('data-vb-w')) || 280;
  const vbH = parseFloat(svg.getAttribute('data-vb-h')) || 86;
  const fitH = Math.floor((hostW - 4) * (vbH / vbW)) + 10;
  return Math.max(72, Math.min(220, fitH));
}

export function enforceSplitterBounds() {
  const viz = document.getElementById('viz-container');
  const minPlot = getMinPlotHeightPx();
  if (viz) viz.style.setProperty('--min-plot-h', `${minPlot}px`);
  if (isLand()) return;
  const curTop = document.documentElement.style.getPropertyValue('--top-pane-h');
  if (!curTop) return;
  const hdrEl = document.getElementById('app-header');
  const banEl = document.getElementById('project-banner');
  const topChromeH = (hdrEl ? hdrEl.offsetHeight : 38) + (banEl ? banEl.offsetHeight : 28);
  const roEl = document.getElementById('readout-strip');
  const roH = roEl ? roEl.offsetHeight : 64;
  const minTopPx = roH + minPlot;
  const availH = Math.max(minTopPx, window.innerHeight - topChromeH);
  const maxTopPx = Math.max(minTopPx, availH - 135);
  const pxMatch = curTop.match(/^([\d.]+)px$/);
  const curPx = pxMatch ? parseFloat(pxMatch[1]) : document.getElementById('visual-pane')?.offsetHeight;
  if (Number.isFinite(curPx) && (curPx < minTopPx - 1 || curPx > maxTopPx + 1)) {
    const clamped = Math.max(minTopPx, Math.min(maxTopPx, curPx));
    document.documentElement.style.setProperty('--top-pane-h', Math.round(clamped) + 'px');
  }
}

export function applyPaneSizeVars() {
  const ps = state.paneSizes || {};
  const schEl = document.getElementById('schematic-bar');
  const mkEl = document.getElementById('marker-bar');
  const cls = document.body.classList;
  const defSchH = cls.contains('vp-desktop') ? 126 : cls.contains('vp-tablet') ? 96 : 74;
  const maxSchH = getSchematicMaxFitH();
  const rawSchH = (Number.isFinite(ps.schemH) && ps.schemH >= 62 && ps.schemH <= 240) ? Math.round(ps.schemH) : defSchH;
  const effSchH = Math.max(62, Math.min(maxSchH, rawSchH));
  document.body.style.setProperty('--schem-h', `${effSchH}px`);
  if (schEl) schEl.style.height = `${effSchH}px`;

  if (Number.isFinite(ps.markerH) && ps.markerH >= 68 && ps.markerH <= 340) {
    const mh = Math.round(ps.markerH);
    document.documentElement.style.setProperty('--marker-h', `${mh}px`);
    if (mkEl) { mkEl.classList.add('has-custom-h'); mkEl.style.height = `${mh}px`; mkEl.style.maxHeight = `${mh}px`; }
  } else {
    document.documentElement.style.removeProperty('--marker-h');
    if (mkEl) { mkEl.classList.remove('has-custom-h'); mkEl.style.height = ''; mkEl.style.maxHeight = ''; }
  }
  const viz = document.getElementById('viz-container');
  if (viz) {
    if (Number.isFinite(ps.plotColSplit) && ps.plotColSplit >= 20 && ps.plotColSplit <= 80) {
      viz.style.setProperty('--viz-col-split', `${ps.plotColSplit.toFixed(1)}%`);
    } else {
      viz.style.removeProperty('--viz-col-split');
    }
    if (Number.isFinite(ps.plotRowSplit) && ps.plotRowSplit >= 20 && ps.plotRowSplit <= 80) {
      viz.style.setProperty('--viz-row-split', `${ps.plotRowSplit.toFixed(1)}%`);
    } else {
      viz.style.removeProperty('--viz-row-split');
    }
  }
  enforceSplitterBounds();
}


export function initResizers() {
function bindLongHoldResize(el, { holdMs = 260, onStart, onMove, onEnd }) {
  if (!el) return;
  let holdTimer = null;
  let armed = false;
  let downX = 0;
  let downY = 0;
  let activePid = null;
  let movedEarly = false;

  const reset = () => {
    clearTimeout(holdTimer);
    holdTimer = null;
    if (armed && onEnd) onEnd();
    armed = false;
    activePid = null;
    movedEarly = false;
    el.classList.remove('resize-armed', 'dragging');
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    downX = e.clientX;
    downY = e.clientY;
    activePid = e.pointerId;
    movedEarly = false;
    clearTimeout(holdTimer);
    const arm = () => {
      armed = true;
      el.classList.add('resize-armed', 'dragging');
      try { el.setPointerCapture(activePid); } catch (_) {}
      if (onStart) onStart({ clientX: downX, clientY: downY });
    };
    if (e.pointerType === 'touch' && holdMs > 0) holdTimer = setTimeout(arm, holdMs);
    else { e.preventDefault(); arm(); }
  });

  el.addEventListener('pointermove', (e) => {
    if (activePid === null || e.pointerId !== activePid) return;
    if (!armed) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) {
        clearTimeout(holdTimer);
        holdTimer = null;
        movedEarly = true;
      }
      return;
    }
    e.preventDefault();
    if (onMove) onMove(e);
  });

  const end = (e) => {
    if (activePid === null || (e && e.pointerId !== activePid)) return;
    if (!armed && movedEarly) {
      showToast('Hold briefly (~0.3 s) before dragging to resize');
    }
    reset();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// // 1. Main Workspace Splitter (Top/Bottom in Portrait, Left/Right in Landscape)
const splitterEl = document.getElementById('splitter');
bindLongHoldResize(splitterEl, {
  onMove: (e) => {
    let snapped = false;
    if (isLand()) {
      const minPx = Math.max(280, window.innerWidth * 0.34);
      const maxPx = window.innerWidth * 0.72;
      const clampedPx = Math.max(minPx, Math.min(maxPx, e.clientX));
      let pct = (clampedPx / window.innerWidth) * 100;
      if (Math.abs(pct - 54) <= 2.0) {
        pct = 54;
        snapped = true;
        document.documentElement.style.removeProperty('--left-pane-w');
      } else {
        document.documentElement.style.setProperty('--left-pane-w', pct.toFixed(1) + 'vw');
      }
    } else {
      const hdrEl = document.getElementById('app-header');
      const banEl = document.getElementById('project-banner');
      const topChromeH = (hdrEl ? hdrEl.offsetHeight : 38) + (banEl ? banEl.offsetHeight : 28);
      const roEl = document.getElementById('readout-strip');
      const roH = roEl ? roEl.offsetHeight : 64;
      const minPlotPx = getMinPlotHeightPx();
      const viz = document.getElementById('viz-container');
      if (viz) viz.style.setProperty('--min-plot-h', `${minPlotPx}px`);
      const minTopPx = roH + minPlotPx;
      const availH = Math.max(minTopPx, window.innerHeight - topChromeH);
      const maxTopPx = Math.max(minTopPx, availH - 135);
      const defTopPx = Math.max(minTopPx, Math.min(maxTopPx, Math.round(window.innerHeight * 0.52)));
      let desiredPx = Math.max(minTopPx, Math.min(maxTopPx, e.clientY - topChromeH));
      if (Math.abs(desiredPx - defTopPx) <= 14) {
        desiredPx = defTopPx;
        snapped = true;
        document.documentElement.style.removeProperty('--top-pane-h');
      } else {
        document.documentElement.style.setProperty('--top-pane-h', Math.round(desiredPx) + 'px');
      }
    }
    if (splitterEl) splitterEl.classList.toggle('resize-snapped', snapped);
    _resDeps.resizeAll();
  },
  onEnd: () => { if (splitterEl) splitterEl.classList.remove('resize-snapped'); }
});
if (splitterEl) splitterEl.addEventListener('dblclick', () => {
  document.documentElement.style.removeProperty('--left-pane-w');
  document.documentElement.style.removeProperty('--top-pane-h');
  _resDeps.resizeAll();
});

// 2. Marker Table Hairline Resize Bar (Drag Up to Grow, Down to Shrink)
let mkStartY = 0;
let mkStartH = 136;
const mkResizeEl = document.getElementById('marker-resize-bar');
bindLongHoldResize(mkResizeEl, {
  holdMs: 220,
  onStart: (pt) => {
    mkStartY = pt.clientY;
    const mkEl = document.getElementById('marker-bar');
    mkStartH = mkEl ? mkEl.offsetHeight : 136;
  },
  onMove: (e) => {
    const dy = mkStartY - e.clientY;
    let nextH = Math.max(68, Math.min(340, Math.round(mkStartH + dy)));
    const snapped = Math.abs(nextH - 136) <= 12;
    if (!state.paneSizes) state.paneSizes = {};
    const mkBar = document.getElementById('marker-bar');
    if (snapped) {
      nextH = 136;
      state.paneSizes.markerH = null;
      document.documentElement.style.removeProperty('--marker-h');
      if (mkBar) { mkBar.classList.remove('has-custom-h'); mkBar.style.height = ''; mkBar.style.maxHeight = ''; }
    } else {
      state.paneSizes.markerH = nextH;
      document.documentElement.style.setProperty('--marker-h', `${nextH}px`);
      if (mkBar) { mkBar.classList.add('has-custom-h'); mkBar.style.height = `${nextH}px`; mkBar.style.maxHeight = `${nextH}px`; }
    }
    if (mkResizeEl) mkResizeEl.classList.toggle('resize-snapped', snapped);
    _resDeps.resizeAll();
  },
  onEnd: () => { if (mkResizeEl) mkResizeEl.classList.remove('resize-snapped'); saveStorage(); }
});
if (mkResizeEl) mkResizeEl.addEventListener('dblclick', () => {
  if (!state.paneSizes) state.paneSizes = {};
  state.paneSizes.markerH = null;
  applyPaneSizeVars();
  saveStorage();
  _resDeps.resizeAll();
});

// 3. Schematic Bar Hairline Resize Bar (Drag Up to Grow, Down to Shrink)
let schStartY = 0;
let schStartH = 110;
const schResizeEl = document.getElementById('schem-resize-bar');
bindLongHoldResize(schResizeEl, {
  holdMs: 220,
  onStart: (pt) => {
    schStartY = pt.clientY;
    const schEl = document.getElementById('schematic-bar');
    schStartH = schEl ? schEl.offsetHeight : 110;
  },
  onMove: (e) => {
    const dy = schStartY - e.clientY;
    const maxFitH = getSchematicMaxFitH();
    const cls = document.body.classList;
    const defSchH = cls.contains('vp-desktop') ? 126 : cls.contains('vp-tablet') ? 96 : 74;
    let nextH = Math.max(62, Math.min(maxFitH, Math.round(schStartH + dy)));
    const snapped = Math.abs(nextH - Math.min(maxFitH, defSchH)) <= 10;
    if (!state.paneSizes) state.paneSizes = {};
    if (snapped) {
      nextH = Math.max(62, Math.min(maxFitH, defSchH));
      state.paneSizes.schemH = null;
    } else {
      state.paneSizes.schemH = nextH;
    }
    document.body.style.setProperty('--schem-h', `${nextH}px`);
    const schEl = document.getElementById('schematic-bar');
    if (schEl) schEl.style.height = `${nextH}px`;
    if (schResizeEl) schResizeEl.classList.toggle('resize-snapped', snapped);
    _resDeps.resizeAll();
  },
  onEnd: () => { if (schResizeEl) schResizeEl.classList.remove('resize-snapped'); saveStorage(); }
});
if (schResizeEl) schResizeEl.addEventListener('dblclick', () => {
  if (!state.paneSizes) state.paneSizes = {};
  state.paneSizes.schemH = null;
  applyPaneSizeVars();
  saveStorage();
  _resDeps.resizeAll();
});

// 4. Split-Plot Column & Row Drag Handles (Resize individual plots inside #viz-container)
const colSplitEl = document.getElementById('plot-split-col');
bindLongHoldResize(colSplitEl, {
  holdMs: 180,
  onMove: (e) => {
    const viz = document.getElementById('viz-container');
    if (!viz) return;
    const r = viz.getBoundingClientRect();
    if (r.width <= 20) return;
    let pct = Math.max(22, Math.min(78, ((e.clientX - r.left) / r.width) * 100));
    const snapped = Math.abs(pct - 50) <= 2.5;
    if (snapped) pct = 50;
    if (!state.paneSizes) state.paneSizes = {};
    state.paneSizes.plotColSplit = snapped ? null : Number(pct.toFixed(1));
    if (snapped) viz.style.removeProperty('--viz-col-split');
    else viz.style.setProperty('--viz-col-split', `${state.paneSizes.plotColSplit}%`);
    if (colSplitEl) colSplitEl.classList.toggle('resize-snapped', snapped);
    _resDeps.resizeAll();
  },
  onEnd: () => { if (colSplitEl) colSplitEl.classList.remove('resize-snapped'); saveStorage(); }
});
if (colSplitEl) colSplitEl.addEventListener('dblclick', () => {
  if (!state.paneSizes) state.paneSizes = {};
  state.paneSizes.plotColSplit = null;
  applyPaneSizeVars();
  saveStorage();
  _resDeps.resizeAll();
});
const rowSplitEl = document.getElementById('plot-split-row');
bindLongHoldResize(rowSplitEl, {
  holdMs: 180,
  onMove: (e) => {
    const viz = document.getElementById('viz-container');
    if (!viz) return;
    const r = viz.getBoundingClientRect();
    if (r.height <= 20) return;
    let pct = Math.max(22, Math.min(78, ((e.clientY - r.top) / r.height) * 100));
    const snapped = Math.abs(pct - 50) <= 2.5;
    if (snapped) pct = 50;
    if (!state.paneSizes) state.paneSizes = {};
    state.paneSizes.plotRowSplit = snapped ? null : Number(pct.toFixed(1));
    if (snapped) viz.style.removeProperty('--viz-row-split');
    else viz.style.setProperty('--viz-row-split', `${state.paneSizes.plotRowSplit}%`);
    if (rowSplitEl) rowSplitEl.classList.toggle('resize-snapped', snapped);
    _resDeps.resizeAll();
  },
  onEnd: () => { if (rowSplitEl) rowSplitEl.classList.remove('resize-snapped'); saveStorage(); }
});
if (rowSplitEl) rowSplitEl.addEventListener('dblclick', () => {
  if (!state.paneSizes) state.paneSizes = {};
  state.paneSizes.plotRowSplit = null;
  applyPaneSizeVars();
  saveStorage();
  _resDeps.resizeAll();
});
}
