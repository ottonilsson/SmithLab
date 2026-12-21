// =========================================================================
// SMITHLAB v0.1 — MAIN APPLICATION CONTROLLER
// =========================================================================
import {
  C, COMP_LABELS, zToG, gToZ, isKurokawa, calcRefl, computeNet, getLoadZ, getSourceZ,
  evalPointMetrics, calcPortS2P, calcActiveStability, computeOutputRefl, buildPlotFreqGrid, isOnePortNetwork, evalTargetsScoped, fmtFreq, fmtStepVal, fmtFreqInUnit, fmtFreqSpan, chooseAxisFreqUnit, fmtZ,
  fmtImpedance, fmtRefl, evalMathExpr, hasActiveTolerances,
  isESeriesCompType, snapToESeries, stepESeries, findNearestESeriesIdx, fmtESeriesVal,
  fmtEngSI, parseFreqExpr, fmtSignedFreq, fmtSignedNum
} from './rf-math.js';
import {
  parseTouchstone, parseTouchstoneFile, extractTouchstonePortPair, extractTouchstoneSinglePort, interpTS, buildS2PText, buildS1PText, generateSampleS2P, generateSampleS1P, generateSampleActiveS2P
} from './touchstone.js';
import {
  CIRCUIT_KEYS, SWATCHES, state, slotViews, hist, defaultF0CfgForUnit, detectDefaultUiMode,
  defaultGenConfig, normalizeGenConfig, hasAnyCircuitContent, hasOngoingWork, hasSavedStorage,
  touchInstanceHeartbeat, releaseInstanceHeartbeat,
  switchWorkspace, switchMode, getCircuitKeys, getCircuitMeta, getComps,
  setActiveCircuit, syncActivePortsToCircuit, getCircuitPortState,
  addCircuit, cloneCircuit, cloneCircuitPorts, deleteCircuit, reorderCircuitOrder, reorderCircuitToIndex,
  transferCircuitToLab, copyGeneratedToLab,
  getSlotComps, getFreqHz, getSpan, getMarkerSweepBounds, getTargetRho,
  createComp, convertCompType, saveStorage, loadStorage, configureStorageHooks,
  exportProjectJSON, importProjectJSON, inspectProjectJSON,
  pushHistory, undoState, redoState, resetDataOnly, resetLayoutOnly, resetState
} from './state.js';
import { CIRCUIT_TEMPLATES } from './templates.js';
import { DEFAULT_GEN_CONFIG, synthesizeCircuits, synthesizeTunedLabCircuit } from './generator.js';
import { clampSmithPan, renderSmithTo, computeSmithR0 } from './smith-canvas.js';
import { clampRectViewPan, renderRectTo } from './rect-canvas.js';
import { buildSchematicSVG, buildMiniCompIcon, buildTemplatePreviewSVG } from './schematic.js';
import { guardSlider, renderCompList, renderInspectGrid, attachHoldRepeat } from './ui-components.js';
import {
  formatSlotTitle, openFullscreen, closeFullscreen, toggleFsCustom,
  syncFsVisibility, renderFullscreen,
  openImageExportModal, refreshImageExportPreview, executeImageExport
} from './fullscreen.js';
import {
  getEffectiveTheme, applyUITheme, initThemeWatcher,
  escHtml, fmtRfRichHtml, uiFmtDeltaZ, uiFmtDeltaRefl, chooseNiceFreqUnit,
  parseDecNum, flashInvalidInput, commitExprInput, bindExprField,
  showToast, openModal, closeModal, saveTextWithPicker,
  openInfoModal, showTouchstoneMeta, openTouchstoneInfoModal
} from './ui-helpers.js';
import {
  configureMarkersUI, clampMarkerFreq, clampAllMarkersToSweep,
  markerInputUnit, syncActiveMarkerSlider, renderMarkerBar
} from './markers.js';
import { configureTemplatesUI, renderTemplatesModal, openTemplateInfoModal } from './templates-ui.js';
import { configureCompareBar, renderCompareBar } from './compare-bar.js';
import {
  configureResizers, isLand, getMinPlotHeightPx, getSchematicMaxFitH,
  enforceSplitterBounds, applyPaneSizeVars, initResizers
} from './resizers.js';
import { configureGeneratorUI, syncGenControls, initGenerateWorkspaceView, uiGetGenCfg, uiRunGeneratorSynthesis, uiHandleGenCopyAction } from './generator-ui.js';
import { initFeedbackUI, isFeedbackPickActive, uiStopFbPicker } from './feedback.js';

let colorId = null;
let isDirty = false;
let switchTypeId = null;
let activePaneIdx = null;
let pendingConfirm = null;
let pendingConfirmAlt = null;
let exportPorts = 2; // 2 (.s2p) or 1 (.s1p)
let exportCircuitKey = null;
let snpPortPickerCtx = null;
let deferredInstallPrompt = null;
const lockAutoTimers = { Z0: null, ZS: null, ZL: null };

function closeChartPopover() {
  const el = document.getElementById('chart-popover');
  if (el) el.classList.add('hidden');
}

function closePanePopover() {
  const el = document.getElementById('pane-popover');
  if (el) el.classList.add('hidden');
  activePaneIdx = null;
}

function closeReadoutPopover() {
  const el = document.getElementById('readout-popover');
  if (el) el.classList.add('hidden');
}

function closeSchemPopover() {
  const el = document.getElementById('schem-popover');
  if (el) el.classList.add('hidden');
}

function closeModePopover() {
  const el = document.getElementById('mode-popover');
  if (el) el.classList.add('hidden');
}

function closeNetMenuPopover() {
  const el = document.getElementById('net-menu-popover');
  if (el) el.classList.add('hidden');
}

function closeSplitMenus() {
  document.querySelectorAll('.split-menu').forEach(m => m.classList.add('hidden'));
}

function closeAllPopovers() {
  closeChartPopover();
  closePanePopover();
  closeReadoutPopover();
  closeSchemPopover();
  closeModePopover();
  closeNetMenuPopover();
  closeSplitMenus();
  const cp = document.getElementById('color-popover');
  const tp = document.getElementById('type-popover');
  const fs = document.getElementById('fs-custom-sheet');
  if (cp) cp.classList.add('hidden');
  if (tp) tp.classList.add('hidden');
  if (fs) fs.classList.add('hidden');
}

async function downloadProjectFile() {
  const txt = exportProjectJSON();
  const base = (state.fsTitle || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'smithlab_project';
  const res = await saveTextWithPicker(txt, `${base}.smithlab.json`, 'SmithLab Project File', 'application/json;charset=utf-8', ['.json']);
  if (res.saved) { isDirty = false; showToast(`Saved ${res.name}`); }
}

async function downloadPresetFile() {
  const txt = exportProjectJSON({ presetOnly: true });
  const res = await saveTextWithPicker(txt, 'smithlab_preset.smithlab.json', 'SmithLab Layout Preset', 'application/json;charset=utf-8', ['.json']);
  if (res.saved) showToast(`Saved preset ${res.name}`);
}

function applyLoadedProjectText(text, fileName, settingsOnly = false) {
  const impRes = importProjectJSON(text, { settingsOnly });
  syncViewportClass();
  applyUITheme();
  applyPaneSizeVars();
  syncGlobalTitleUI();
  syncValueLocksUI();
  syncInputs();
  if (state.activeWorkspace === 'generate') initGenerateWorkspaceView();
  else syncGenControls();
  commitHistory(true);
  if (!settingsOnly) isDirty = false;
  updateAll(true);
  setTimeout(resizeAll, 20);
  closeModal('modal-project');
  const notes = [];
  if (impRes && impRes.skippedComps > 0) notes.push(`skipped ${impRes.skippedComps} unsupported element${impRes.skippedComps === 1 ? '' : 's'}`);
  if (impRes && impRes.hasAdvFeatures && getEffectiveUiMode() !== 'advanced') notes.push('contains Advanced features');
  const baseMsg = settingsOnly ? `Applied preset ${fileName}` : `Loaded ${fileName}`;
  showToast(notes.length ? `${baseMsg} (${notes.join('; ')})` : baseMsg);
}

function loadProjectText(text, fileName = 'project') {
  try {
    const info = inspectProjectJSON(text);
    if (!info.ok) {
      showToast('Invalid project file');
      return;
    }
    if (info.isPresetOnly) {
      if (hasAnyCircuitContent()) {
        closeModal('modal-project');
        confirmAction(
          'Layout Preset Detected',
          `"${fileName}" contains layout & settings only (no circuits). Apply it as a preset while keeping your current circuits?`,
          () => applyLoadedProjectText(text, fileName, true),
          {
            okLabel: 'Apply as Preset',
            altLabel: 'Open Empty',
            onAlt: () => applyLoadedProjectText(text, fileName, false)
          }
        );
      } else {
        applyLoadedProjectText(text, fileName, true);
      }
      return;
    }
    applyLoadedProjectText(text, fileName, false);
  } catch (_) {
    showToast('Invalid project file');
  }
}

function confirmUnsavedIfNeeded(proceed) {
  if (!isDirty || !hasAnyCircuitContent()) { proceed(); return; }
  confirmAction(
    'Unsaved Project Changes',
    'You have unsaved changes. Save your current project before opening another file?',
    () => proceed(),
    {
      saveHint: false,
      altLabel: 'Save First',
      onAlt: async () => {
        await downloadProjectFile();
        if (!isDirty) proceed();
      }
    }
  );
}

async function openProjectFileWithPicker() {
  confirmUnsavedIfNeeded(async () => { await _doOpenProjectFileWithPicker(); });
}

async function _doOpenProjectFileWithPicker() {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'SmithLab Project File', accept: { 'application/json': ['.json'] } }]
      });
      if (!handle) return;
      const file = await handle.getFile();
      const text = await file.text();
      loadProjectText(text, file.name);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const inp = document.getElementById('inp-proj-file');
  if (inp) {
    inp.value = '';
    inp.click();
  }
}

function confirmAction(title, msg, onOk, opts = {}) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-msg').textContent = msg;
  const saveHint = document.getElementById('confirm-save-hint');
  if (saveHint) saveHint.classList.toggle('hidden', !opts.saveHint);
  const altBtn = document.getElementById('btn-confirm-alt');
  if (altBtn) {
    if (opts.altLabel && typeof opts.onAlt === 'function') {
      altBtn.textContent = opts.altLabel;
      altBtn.classList.remove('hidden');
      pendingConfirmAlt = opts.onAlt;
    } else {
      altBtn.classList.add('hidden');
      pendingConfirmAlt = null;
    }
  }
  const okBtn = document.getElementById('btn-confirm-ok');
  if (okBtn) okBtn.textContent = opts.okLabel || 'Confirm';
  pendingConfirm = onOk;
  openModal('modal-confirm');
}

// ==================== GLOBAL HEADING / SUBHEADING & MULTI-INSTANCE TITLE ====================
function syncGlobalTitleUI() {
  const t = (state.fsTitle || '').trim();
  const sub = (state.fsSubtitle || '').trim();
  const bTitle = document.getElementById('banner-title');
  const bSub = document.getElementById('banner-sub');
  if (bTitle) {
    bTitle.textContent = t || 'Untitled Project';
    bTitle.classList.toggle('is-placeholder', !t);
  }
  if (bSub) {
    bSub.textContent = sub;
    bSub.classList.toggle('hidden', !sub);
  }

  const gTitle = document.getElementById('inp-global-title');
  const gSub = document.getElementById('inp-global-sub');
  if (gTitle && document.activeElement !== gTitle) gTitle.value = state.fsTitle || '';
  if (gSub && document.activeElement !== gSub) gSub.value = state.fsSubtitle || '';

  // Reflect heading in browser window/tab title so simultaneous desktop instances are easy to tell apart
  document.title = t ? `${t} — SmithLab` : 'SmithLab — Interactive RF Smith Chart & Circuit Analyzer';
}

function openHeadingsModal() {
  closeAllPopovers();
  syncGlobalTitleUI();
  openModal('modal-headings');
  requestAnimationFrame(() => {
    const inp = document.getElementById('inp-global-title');
    if (inp) { inp.focus(); inp.select(); }
  });
}

// ==================== VALUE LOCKS (Z0, ZS, ZL — LOCKED BY DEFAULT + AUTO RE-LOCK) ====================
const LOCK_NAMES = { Z0: 'Reference Z₀', ZS: 'Source ZS', ZL: 'Load ZL' };
const LOCK_SVG_CLOSED = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const LOCK_SVG_OPEN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/></svg>';

const _rawPortTS = { ZS: null, ZL: null };

function autoEnableSchemPortsIfNeeded(zs = state.ZS, zl = state.ZL, srcMode = state.sourceMode, ldMode = state.loadMode, z0 = state.Z0) {
  if (state._userHidSchemPorts) return false;
  const complexOrCustom =
    srcMode === 's1p' ||
    ldMode === 's1p' ||
    Math.abs((zs && zs.im) || 0) > 1e-4 ||
    Math.abs((zl && zl.im) || 0) > 1e-4 ||
    Math.abs(((zs && zs.re) ?? z0) - z0) > 1e-3 ||
    Math.abs(((zl && zl.re) ?? z0) - z0) > 1e-3 ||
    Math.abs(((zs && zs.re) ?? z0) - 50) > 1e-3 ||
    Math.abs(((zl && zl.re) ?? z0) - 50) > 1e-3 ||
    Math.abs((Number(z0) || 50) - 50) > 1e-3;
  if (complexOrCustom && !state.schemShowPorts) {
    state.schemShowPorts = true;
    const chk = document.getElementById('chk-schem-ports');
    if (chk) chk.checked = true;
    return true;
  }
  return false;
}

function syncValueLocksUI() {
  const locks = state.locks || { Z0: true, ZS: true, ZL: true };
  ['Z0', 'ZS', 'ZL'].forEach(k => {
    const locked = locks[k] !== false;
    const scopeId = k === 'Z0' ? 'lock-scope-Z0' : `port-card-${k}`;
    const scopeEl = document.getElementById(scopeId);
    const btnEl = document.getElementById(`btn-lock-${k}`);
    if (scopeEl) scopeEl.classList.toggle('is-locked', locked);
    if (btnEl) {
      btnEl.classList.toggle('active', locked);
      btnEl.innerHTML = locked ? LOCK_SVG_CLOSED : LOCK_SVG_OPEN;
      btnEl.title = locked
        ? `${LOCK_NAMES[k]} locked — click to unlock for editing (auto re-locks when done)`
        : `${LOCK_NAMES[k]} unlocked — click to lock now (or auto re-locks when done)`;
    }
  });
}

function scheduleAutoRelock(key, delayMs = 12000) {
  clearTimeout(lockAutoTimers[key]);
  if (!state.locks || state.locks[key] !== false) return;
  lockAutoTimers[key] = setTimeout(() => {
    if (state.locks && state.locks[key] === false) {
      state.locks[key] = true;
      syncValueLocksUI();
    }
  }, delayMs);
}

function setValueLock(key, locked, silent = false) {
  if (!state.locks) state.locks = { Z0: true, ZS: true, ZL: true };
  state.locks[key] = locked;
  clearTimeout(lockAutoTimers[key]);
  syncValueLocksUI();
  if (!locked) {
    scheduleAutoRelock(key, 12000);
    if (!silent) showToast(`${LOCK_NAMES[key]} unlocked (auto re-locks when done)`);
  } else if (!silent) {
    showToast(`${LOCK_NAMES[key]} locked`);
  }
}

function promptUnlockHint(key) {
  const btn = document.getElementById(`btn-lock-${key}`);
  if (btn) {
    btn.classList.remove('lock-pulse');
    void btn.offsetWidth;
    btn.classList.add('lock-pulse');
  }
  showToast(`${LOCK_NAMES[key]} is locked — click 🔒 to unlock`);
}

function getEffectiveUiMode() {
  const pref = state.uiMode;
  if (pref === 'mobile' || pref === 'desktop' || pref === 'advanced') return pref;
  const det = detectDefaultUiMode();
  state.uiMode = det;
  return det;
}

function isPhoneUI() {
  return getEffectiveUiMode() === 'mobile';
}

function getMaxCircuitsForMode() {
  return getEffectiveUiMode() === 'mobile' ? 3 : CIRCUIT_KEYS.length;
}

function syncViewportClass() {
  const w = window.innerWidth || 1024;
  const eff = getEffectiveUiMode();
  const phone = eff === 'mobile';
  const adv = eff === 'advanced';
  state._ignoreParasitics = !adv;
  state._ignoreTolerances = !adv;
  const cls = phone ? 'vp-mobile' : (w < 1024 ? 'vp-tablet' : 'vp-desktop');
  document.body.classList.remove('vp-mobile', 'vp-tablet', 'vp-desktop', 'ui-mode-mobile', 'ui-mode-desktop', 'ui-mode-advanced');
  document.body.classList.add(cls, `ui-mode-${eff}`);
  document.body.classList.toggle('ui-phone', phone);
  document.body.classList.toggle('ui-full', !phone);
  document.body.classList.toggle('mono-comps', state.colorComponents === false);
  if (typeof uiClampGenCfgForUiMode === 'function') uiClampGenCfgForUiMode();
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('has-coarse-ptr', coarse);
  ['mobile', 'desktop', 'advanced'].forEach(k => {
    const el = document.getElementById(`uim-${k}`);
    if (el) el.classList.toggle('active', eff === k);
  });
  const wsEl = document.getElementById('ws-switcher');
  const modeLbl = phone ? 'Mobile' : (adv ? 'Advanced' : 'Desktop');
  if (wsEl) {
    wsEl.title = `Workbenches · UI Mode: ${modeLbl} (change in Settings)`;
  }
  applyPaneSizeVars();
}

function populateAddCompIcons() {
  const isIEC = state.schematicStd === 'IEC';
  document.querySelectorAll('#modal-add [data-add-comp]').forEach(btn => {
    const type = btn.dataset.addComp;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent.trim();
    btn.innerHTML = `${buildMiniCompIcon(type, isIEC)}<span>${escHtml(btn.dataset.label)}</span>`;
  });
}

// ==================== HISTORY ====================
function updateUndoRedo() {
  document.getElementById('btn-undo').disabled = hist.past.length <= 1;
  document.getElementById('btn-redo').disabled = hist.future.length === 0;
}

function commitHistory(immediate = true) {
  isDirty = true;
  pushHistory(immediate, updateUndoRedo);
}

function undo() {
  if (!undoState()) return;
  syncInputs();
  if (state.activeWorkspace === 'generate') { syncGenControls(); uiRunGeneratorSynthesis(false); }
  updateAll(true);
  updateUndoRedo();
}

function redo() {
  if (!redoState()) return;
  syncInputs();
  if (state.activeWorkspace === 'generate') { syncGenControls(); uiRunGeneratorSynthesis(false); }
  updateAll(true);
  updateUndoRedo();
}

// ==================== FREQUENCY UNIT PREF & f0 SLIDER ====================
function bwUnitLabel(u) {
  if (u >= 1e9) return 'GHz';
  if (u >= 1e6) return 'MHz';
  if (u >= 1e3) return 'kHz';
  return 'Hz';
}

function prefUnitDivisor() {
  if (state.freqUnitPref === 'Hz') return 1;
  if (state.freqUnitPref === 'kHz') return 1e3;
  if (state.freqUnitPref === 'MHz') return 1e6;
  if (state.freqUnitPref === 'GHz') return 1e9;
  return null;
}

function isSiFreqMode() {
  return state.freqUnitPref === 'si';
}

function syncF0Controls() {
  const cfg = state.f0Cfg || { min: 0.1, max: 6.0, step: 0.05, adjOpen: false };
  const sl = document.getElementById('slider-f0');
  const nm = document.getElementById('inp-f0');
  const si = isSiFreqMode();
  if (sl) {
    sl.min = cfg.min;
    sl.max = cfg.max;
    sl.step = cfg.step;
    sl.value = Math.max(cfg.min, Math.min(cfg.max, state.f0Val));
  }
  if (nm) {
    nm.step = cfg.step;
    nm.inputMode = si ? 'text' : 'decimal';
    nm.title = si ? 'Center frequency in Hz (e.g. 2.4e9, 2.4G)' : '';
    if (document.activeElement !== nm) {
      nm.value = si ? fmtEngSI(getFreqHz()) : Number(state.f0Val.toFixed(4));
    }
  }
  const fMin = document.getElementById('f0-min');
  const fMax = document.getElementById('f0-max');
  const fStep = document.getElementById('f0-step');
  if (fMin && document.activeElement !== fMin) fMin.value = cfg.min;
  if (fMax && document.activeElement !== fMax) fMax.value = cfg.max;
  if (fStep && document.activeElement !== fStep) fStep.value = cfg.step;
}

function syncSweepStepField() {
  const si = isSiFreqMode();
  document.getElementById('lbl-sw-step-unit').textContent = si ? 'Hz' : bwUnitLabel(state.bwUnit);
  const pts = Math.max(2, state.sweepPts || 201);
  const stepVal = state.bwVal / (pts - 1);
  const el = document.getElementById('inp-sw-step');
  if (el) el.inputMode = si ? 'text' : 'decimal';
  if (document.activeElement !== el) {
    el.value = si ? fmtEngSI((state.bwVal * state.bwUnit) / (pts - 1)) : Number(stepVal.toFixed(4));
  }
}

function renderBandsList() {
  const wrap = document.getElementById('bands-list');
  const bands = state.traceSubsets || [];
  if (!bands.length) {
    wrap.innerHTML = `<div class="mk-empty">No highlight bands. Add a band to highlight ranges &amp; scope targets.</div>`;
    return;
  }
  wrap.innerHTML = bands.map((b, idx) => `
    <div class="band-row" data-band-id="${b.id}">
      <div class="band-top">
        <input type="checkbox" class="chk-blue band-en" ${b.enabled !== false ? 'checked' : ''} title="Enable Band" />
        <button class="band-col-dot" data-bact="cycle-col" style="background:${b.color};" title="Cycle Highlight Color"></button>
        <input type="text" class="rf-input band-name-inp" placeholder="Band ${idx + 1} (optional)" value="${escHtml(b.name || '')}" />
        <button class="icon-btn btn-mini btn-del-dark" data-bact="del" title="Remove Band">×</button>
      </div>
      <div class="band-freq-row">
        <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr band-num band-fs" value="${b.fStartMHz}" />
        <span>–</span>
        <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr band-num band-fe" value="${b.fStopMHz}" />
        <span class="mono">MHz</span>
      </div>
    </div>
  `).join('');

  wrap.querySelectorAll('.band-row').forEach(row => {
    const id = parseInt(row.dataset.bandId, 10);
    const getB = () => (state.traceSubsets || []).find(x => x.id === id);

    row.querySelector('.band-en').addEventListener('change', (e) => {
      const b = getB();
      if (b) { b.enabled = e.target.checked; commitHistory(true); updateAll(false); }
    });
    row.querySelector('.band-name-inp').addEventListener('input', (e) => {
      const b = getB();
      if (b) { b.name = e.target.value; commitHistory(false); updateAll(false); }
    });
    bindExprField(row.querySelector('.band-fs'), {
      label: 'Band Start (MHz)',
      min: 0.000001,
      getPrev: () => { const b = getB(); return b ? b.fStartMHz : 1; },
      format: v => String(Number(v.toPrecision(6))),
      onPreview: (v) => { const b = getB(); if (b) { b.fStartMHz = v; commitHistory(false); updateAll(false); } },
      onValid: (v) => { const b = getB(); if (b) { b.fStartMHz = v; commitHistory(true); updateAll(false); } }
    });
    bindExprField(row.querySelector('.band-fe'), {
      label: 'Band Stop (MHz)',
      min: 0.000002,
      getPrev: () => { const b = getB(); return b ? b.fStopMHz : 2; },
      format: v => String(Number(v.toPrecision(6))),
      onPreview: (v) => { const b = getB(); if (b) { b.fStopMHz = v; commitHistory(false); updateAll(false); } },
      onValid: (v) => { const b = getB(); if (b) { b.fStopMHz = v; commitHistory(true); updateAll(false); } }
    });
    row.querySelector('[data-bact="cycle-col"]').addEventListener('click', () => {
      const b = getB();
      if (!b) return;
      const curIdx = SWATCHES.indexOf(b.color);
      b.color = SWATCHES[(curIdx + 1) % SWATCHES.length];
      commitHistory(true);
      renderBandsList();
      updateAll(false);
    });
    row.querySelector('[data-bact="del"]').addEventListener('click', () => {
      state.traceSubsets = (state.traceSubsets || []).filter(x => x.id !== id);
      commitHistory(true);
      renderBandsList();
      updateAll(false);
    });
  });
}

// ==================== MULTI-PLOT SLOT CONTROLLERS (0..5) ====================
let expandedSlotIdx = null;
const ICON_EXPAND_PLOT = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_SHRINK_PLOT = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

const slotRuntime = [0, 1, 2, 3, 4, 5].map(idx => {
  const canvas = document.getElementById(`plot-canvas-${idx}`);
  const ctx = canvas.getContext('2d');
  const hoverEl = document.getElementById(`plot-hover-${idx}`);
  return {
    idx,
    slotEl: document.getElementById(`plot-slot-${idx}`),
    hdrEl: document.getElementById(`slot-hdr-${idx}`),
    titleEl: document.getElementById(`slot-title-${idx}`),
    spanEl: document.getElementById(`slot-span-${idx}`),
    expandEl: document.getElementById(`slot-expand-${idx}`),
    canvas,
    ctx,
    hoverEl,
    geom: { w: 280, h: 240, cx: 140, cy: 120, R0: 100 },
    hoverX: null
  };
});

function getActiveSlotCount() {
  return Math.max(1, Math.min(6, parseInt(state.plotLayout, 10) || 1));
}

function getVisibleCompareKeys() {
  return getCircuitKeys().filter(k => getCircuitMeta(k).visible !== false);
}

function isSideCompareActive() {
  if (isPhoneUI()) return false;
  return Boolean(state.compareMode && state.compareViewMode === 'side' && getVisibleCompareKeys().length >= 2);
}

function getEffectiveSlotCount() {
  const eff = getEffectiveUiMode();
  if (eff === 'mobile') return Math.min(2, getActiveSlotCount());
  if (isSideCompareActive()) return Math.min(eff === 'advanced' ? 6 : 4, getVisibleCompareKeys().length);
  return Math.min(eff === 'advanced' ? 6 : 4, getActiveSlotCount());
}

function getDisplaySlotConfig(idx) {
  if (isSideCompareActive()) {
    const vis = getVisibleCompareKeys();
    const k = vis[idx];
    if (!k) return null;
    return { ...state.plotSlots[0], source: k, _sideKey: k, _noOverlay: true };
  }
  return state.plotSlots[idx] || null;
}

function resizeSlot(sr) {
  const wrap = sr.canvas.parentElement;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  if (r.width > 10 && r.height > 10) {
    const dpr = window.devicePixelRatio || 1;
    sr.canvas.width = Math.round(r.width * dpr);
    sr.canvas.height = Math.round(r.height * dpr);
    sr.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sr.geom.w = r.width;
    sr.geom.h = r.height;
    sr.geom.cx = r.width / 2;
    sr.geom.cy = r.height / 2;
    sr.geom.R0 = computeSmithR0(r.width, r.height);
    const cfg = getDisplaySlotConfig(sr.idx);
    if (cfg && (cfg.kind === 'smith' || cfg.kind === 'polar')) clampSmithPan(slotViews[sr.idx], sr.geom);
    else clampRectViewPan(slotViews[sr.idx]);
  }
}

function fmtSpCell(c, fmt) {
  if (fmt === 'RI') return `${c.re.toFixed(4)} ${c.im < 0 ? '−' : '+'} j${Math.abs(c.im).toFixed(4)}`;
  const m = Math.hypot(c.re, c.im);
  const a = Math.atan2(c.im, c.re) * 180 / Math.PI;
  if (fmt === 'MA') return `${m.toFixed(4)} ∠${a.toFixed(1)}°`;
  const db = m > 1e-9 ? 20 * Math.log10(m) : -180;
  return `${db.toFixed(2).replace('-', '−')} ∠${a.toFixed(1)}°`;
}

function renderSlotTable(sr, cfg) {
  const host = document.getElementById(`plot-table-${sr.idx}`);
  if (!host) return;
  const fmt = cfg.tableFmt || 'DB';
  const { fS, fE, f0 } = getSpan();
  const sc = getSlotComps(cfg);
  const stObj = sc.primaryState || state;
  const onePort = isOnePortNetwork(sc.primary);
  const rawGrid = buildPlotFreqGrid(sc.primary, stObj, fS, fE, Math.max(11, Math.min(10001, state.sweepPts || 201)));
  let freqs = rawGrid.length ? rawGrid : [fS, f0, fE];
  if (freqs.length > 301) {
    const sampled = [];
    for (let i = 0; i < 301; i++) {
      const pos = Math.round((i / 300) * (freqs.length - 1));
      sampled.push(freqs[pos]);
    }
    freqs = sampled;
  }
  const stepApprox = freqs.length > 1 ? (freqs[freqs.length - 1] - freqs[0]) / Math.max(1, (freqs.length - 1) * 2) : 0;
  const rows = [];
  for (let i = 0; i < freqs.length; i++) {
    const f = freqs[i];
    const sp = calcPortS2P(sc.primary, stObj, f, interpTS);
    const isF0 = Math.abs(f - f0) <= stepApprox;
    if (onePort) {
      rows.push(`<tr class="${isF0 ? 'f0-row' : ''}"><td>${fmtFreq(f, state.freqUnitPref)}</td><td>${fmtSpCell(sp.s11, fmt)}</td></tr>`);
    } else {
      rows.push(`<tr class="${isF0 ? 'f0-row' : ''}"><td>${fmtFreq(f, state.freqUnitPref)}</td><td>${fmtSpCell(sp.s11, fmt)}</td><td>${fmtSpCell(sp.s21, fmt)}</td><td>${fmtSpCell(sp.s12, fmt)}</td><td>${fmtSpCell(sp.s22, fmt)}</td></tr>`);
    }
  }
  const hdrCols = onePort
    ? '<th>f</th><th>S₁₁</th>'
    : '<th>f</th><th>S₁₁</th><th>S₂₁</th><th>S₁₂</th><th>S₂₂</th>';
  host.innerHTML = `<table class="slot-table"><thead><tr>${hdrCols}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function renderSlot(sr, fHz, cacheNet) {
  const cfg = getDisplaySlotConfig(sr.idx);
  if (!cfg) return;
  const vObj = slotViews[sr.idx];
  const slotOpts = { ...cfg, viewObj: vObj };
  const tblHost = document.getElementById(`plot-table-${sr.idx}`);
  const isTable = cfg.kind === 'table';
  sr.canvas.classList.toggle('hidden', isTable);
  if (tblHost) tblHost.classList.toggle('hidden', !isTable);
  const zp = document.getElementById(`slot-zoom-${sr.idx}`);
  if (zp) {
    if (cfg.kind === 'rect') {
      const zx = vObj.zoomX || 1;
      const zy = vObj.zoomY || 1;
      const any = zx > 1.01 || zy > 1.01;
      zp.classList.toggle('hidden', isTable || !any);
      if (zx > 1.01 && zy > 1.01) zp.textContent = `${zx.toFixed(1)}×·${zy.toFixed(1)}× ✕`;
      else if (zx > 1.01) zp.textContent = `X ${zx.toFixed(1)}× ✕`;
      else zp.textContent = `Y ${zy.toFixed(1)}× ✕`;
    } else {
      const z = vObj.zoom;
      zp.classList.toggle('hidden', isTable || z <= 1.01);
      zp.textContent = `${z.toFixed(1)}× ✕`;
    }
  }
  if (isTable) { renderSlotTable(sr, cfg); return; }
  if (cfg.kind === 'rect') {
    renderRectTo(sr.canvas, sr.ctx, sr.hoverX, sr.hoverEl, null, true, getEffectiveTheme(), slotOpts);
  } else {
    if (sr.geom.w <= 10 || sr.geom.h <= 10) resizeSlot(sr);
    const sc = getSlotComps(cfg);
    const keyP = sc.pinned ? sc.tag : `act_${sc.tag}`;
    if (!cacheNet[keyP]) cacheNet[keyP] = computeNet(sc.primary, sc.primaryState || state, fHz, 72, interpTS);
    let netSec = null;
    if (sc.secondary) {
      const keyS = `sec_${sc.otherTag}`;
      if (!cacheNet[keyS]) cacheNet[keyS] = computeNet(sc.secondary, sc.secondaryState || state, fHz, 72, interpTS);
      netSec = cacheNet[keyS];
    }
    renderSmithTo(sr.ctx, sr.geom, cacheNet[keyP], netSec, true, getEffectiveTheme(), slotOpts);
  }
}

function bindSlotInteraction(sr) {
  const { canvas, hoverEl, idx } = sr;

  const getRectPlotBox = () => {
    const r = canvas.getBoundingClientRect();
    const cfg = getDisplaySlotConfig(idx);
    const padL = canvas._lastPadL || 34;
    const padR = cfg && cfg.rectMetric === 'phase' ? 42 : 10;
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

  const zoomSlot = (factor, fx = null, fy = null, axis = 'both') => {
    const cfg = getDisplaySlotConfig(idx);
    const vObj = slotViews[idx];
    if (!cfg) return;
    if (cfg.kind === 'smith' || cfg.kind === 'polar') {
      const cx = fx !== null ? fx : sr.geom.cx;
      const cy = fy !== null ? fy : sr.geom.cy;
      const oz = vObj.zoom;
      const nz = Math.max(1, Math.min(10, oz * factor));
      const ratio = nz / oz;
      vObj.panX = cx - sr.geom.cx - (cx - sr.geom.cx - vObj.panX) * ratio;
      vObj.panY = cy - sr.geom.cy - (cy - sr.geom.cy - vObj.panY) * ratio;
      vObj.zoom = nz;
      clampSmithPan(vObj, sr.geom);
    } else {
      const { padL, padT, pw, ph } = getRectPlotBox();
      if (axis === 'x' || axis === 'both') {
        const ox = vObj.zoomX || 1;
        const nxZ = Math.max(1, Math.min(20, ox * factor));
        const nx = fx !== null ? Math.max(-0.5, Math.min(0.5, (fx - padL) / pw - 0.5)) : 0;
        vObj.panX += nx * (1 / ox - 1 / nxZ);
        vObj.zoomX = nxZ;
      }
      if (axis === 'y' || axis === 'both') {
        const oy = vObj.zoomY || 1;
        const nyZ = Math.max(1, Math.min(20, oy * factor));
        const ny = fy !== null ? Math.max(-0.5, Math.min(0.5, 0.5 - (fy - padT) / ph)) : 0;
        vObj.panY += ny * (1 / oy - 1 / nyZ);
        vObj.zoomY = nyZ;
      }
      vObj.zoom = Math.max(vObj.zoomX || 1, vObj.zoomY || 1);
      clampRectViewPan(vObj);
    }
    updateAll(false);
  };

  sr.zoomSlot = zoomSlot;

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const cfg = getDisplaySlotConfig(idx);
    const isRect = Boolean(cfg && cfg.kind === 'rect');
    const axis = isRect ? (e.shiftKey ? 'y' : 'x') : 'both';
    const delta = (isRect && e.shiftKey)
      ? (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX)
      : e.deltaY;
    if (Math.abs(delta) < 1e-6) return;
    const r = canvas.getBoundingClientRect();
    const f = isRect
      ? (delta < 0 ? 1.18 : 1 / 1.18)
      : (delta < 0 ? 1.15 : 1 / 1.15);
    zoomSlot(f, e.clientX - r.left, e.clientY - r.top, axis);
  }, { passive: false });

  const ptrs = new Map();
  let mode = null;
  let lastPan = null;
  let lastPinch = 0;
  let lastPinchX = 0;
  let lastPinchY = 0;
  let pinchAxis = null;

  const ptOf = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const g2cCur = (g) => {
    const vObj = slotViews[idx];
    return {
      x: sr.geom.cx + vObj.panX + g.re * sr.geom.R0 * vObj.zoom,
      y: sr.geom.cy + vObj.panY - g.im * sr.geom.R0 * vObj.zoom
    };
  };
  const c2gCur = (x, y) => {
    const vObj = slotViews[idx];
    return {
      re: (x - sr.geom.cx - vObj.panX) / (sr.geom.R0 * vObj.zoom),
      im: -(y - sr.geom.cy - vObj.panY) / (sr.geom.R0 * vObj.zoom)
    };
  };

  let markerDragCtx = null;
  let boxStart = null;
  const rectMeta = () => canvas._lastRectMeta || null;
  const markerPoint = (mk, cfg) => {
    if (cfg.kind === 'rect') {
      const m = rectMeta();
      if (!m || !(m.fE > m.fS)) return null;
      return { x: m.padL + (mk.fHz - m.fS) / (m.fE - m.fS) * m.pw, y: m.padT + m.ph / 2 };
    }
    const sc = getSlotComps(cfg);
    const stObj = sc.primaryState || state;
    if (cfg.kind === 'polar') {
      const sp = calcPortS2P(sc.primary, stObj, mk.fHz, interpTS);
      if (cfg.param === 'S22' && sp.isOnePort) return null;
      const g = cfg.param === 'S22' ? sp.s22 : sp.s11;
      return g2cCur(g);
    }
    const pm = evalPointMetrics(sc.primary, stObj, mk.fHz, interpTS);
    if (cfg.param === 'S22' && pm.isOnePort) return null;
    const g = cfg.param === 'S22' ? computeOutputRefl(sc.primary, stObj, mk.fHz, interpTS) : pm.rf;
    return g2cCur(g);
  };
  const hitTestMarker = (p, cfg) => {
    if (cfg && cfg.showMarkers === false) return null;
    let best = null, bd = cfg.kind === 'rect' ? 14 : 20;
    for (const mk of state.markers) {
      if (!state.showMarkers && mk.pinned === false) continue;
      const q = markerPoint(mk, cfg);
      if (!q) continue;
      const d = cfg.kind === 'rect' ? Math.abs(p.x - q.x) : Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bd) { bd = d; best = mk; }
    }
    return best;
  };
  const buildMarkerDragCtx = (cfg) => {
    if (cfg.kind === 'rect') return { rect: true };
    const { fS, fE } = getSpan();
    const sc = getSlotComps(cfg);
    const stObj = sc.primaryState || state;
    const freqs = buildPlotFreqGrid(sc.primary, stObj, fS, fE, Math.min(601, Math.max(121, state.sweepPts || 121)));
    const pts = [];
    for (const f of freqs) {
      let g;
      if (cfg.kind === 'polar') {
        const sp = calcPortS2P(sc.primary, stObj, f, interpTS);
        g = cfg.param === 'S22' ? sp.s22 : sp.s11;
      } else {
        g = cfg.param === 'S22'
          ? computeOutputRefl(sc.primary, stObj, f, interpTS)
          : evalPointMetrics(sc.primary, stObj, f, interpTS).rf;
      }
      pts.push({ f, q: g2cCur(g) });
    }
    return { pts };
  };
  const dragMarkerTo = (p, cfg) => {
    const mk = state.markers.find(x => x.id === state.activeMarkerId);
    if (!mk || !markerDragCtx) return;
    if (markerDragCtx.rect) {
      const m = rectMeta();
      if (!m) return;
      const fr = Math.max(0, Math.min(1, (p.x - m.padL) / m.pw));
      mk.fHz = clampMarkerFreq(m.fS + fr * (m.fE - m.fS), false);
    } else {
      let best = markerDragCtx.pts[0], bd = Infinity;
      for (const pt of markerDragCtx.pts) {
        const d = Math.hypot(p.x - pt.q.x, p.y - pt.q.y);
        if (d < bd) { bd = d; best = pt; }
      }
      mk.fHz = best.f;
    }
    updateAll(false, true);
  };

  canvas.addEventListener('pointerdown', (e) => {
    const cfg = getDisplaySlotConfig(idx);
    const vObj = slotViews[idx];
    const p = ptOf(e);
    ptrs.set(e.pointerId, p);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (ptrs.size === 2) {
      mode = 'pinch';
      const a = [...ptrs.values()];
      lastPinchX = Math.abs(a[1].x - a[0].x);
      lastPinchY = Math.abs(a[1].y - a[0].y);
      lastPinch = Math.hypot(lastPinchX, lastPinchY);
      pinchAxis = null;
      return;
    }
    const isZoomed = (cfg && cfg.kind === 'rect')
      ? Math.max(vObj.zoomX || 1, vObj.zoomY || 1) > 1.01
      : vObj.zoom > 1.01;
    if (cfg && cfg.kind !== 'table' && cfg.showMarkers !== false && state.markers && state.markers.length) {
      // 1. Click inside corner marker list box -> select that exact marker
      const boxRows = canvas._mkBoxRows || [];
      const rowHit = boxRows.find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
      if (rowHit) {
        state.activeMarkerId = rowHit.id;
        saveStorage();
        updateAll(false);
        return;
      }
      // 2. Grab V-marker on trace to drag
      const hit = hitTestMarker(p, cfg);
      if (hit) {
        mode = 'marker';
        state.activeMarkerId = hit.id;
        markerDragCtx = buildMarkerDragCtx(cfg);
        updateAll(false);
        return;
      }
      // 3. Clicking empty plot space deselects active marker
      if (state.activeMarkerId !== null && !e.shiftKey && !isZoomed) {
        state.activeMarkerId = null;
        saveStorage();
        updateAll(false);
      }
    }

    if (e.shiftKey && cfg && cfg.kind === 'rect') {
      mode = 'boxzoom';
      boxStart = p;
      return;
    }
    if (isZoomed) {
      mode = 'pan';
      lastPan = p;
    } else if (cfg && cfg.kind === 'rect') {
      sr.hoverX = p.x;
      renderRectTo(canvas, sr.ctx, sr.hoverX, hoverEl, null, true, getEffectiveTheme(), { ...cfg, viewObj: vObj });
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const cfg = getDisplaySlotConfig(idx);
    const vObj = slotViews[idx];
    const p = ptOf(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);

    if (mode === 'pinch' && ptrs.size === 2) {
      const a = [...ptrs.values()];
      const dx = Math.abs(a[1].x - a[0].x);
      const dy = Math.abs(a[1].y - a[0].y);
      const d = Math.hypot(dx, dy);
      const mx = (a[0].x + a[1].x) / 2;
      const my = (a[0].y + a[1].y) / 2;
      if (cfg && cfg.kind === 'rect') {
        if (!pinchAxis && d > 12) {
          pinchAxis = dx >= dy * 1.15 ? 'x' : (dy >= dx * 1.15 ? 'y' : 'both');
        }
        const ax = pinchAxis || 'both';
        if (ax === 'x') {
          if (lastPinchX > 8 && dx > 4) zoomSlot(dx / lastPinchX, mx, my, 'x');
        } else if (ax === 'y') {
          if (lastPinchY > 8 && dy > 4) zoomSlot(dy / lastPinchY, mx, my, 'y');
        } else if (lastPinch > 8) {
          zoomSlot(d / lastPinch, mx, my, 'both');
        }
      } else if (lastPinch > 5) {
        zoomSlot(d / lastPinch, mx, my, 'both');
      }
      lastPinch = d;
      lastPinchX = dx;
      lastPinchY = dy;
      return;
    }

    if (mode === 'pan' && lastPan) {
      if (cfg && (cfg.kind === 'smith' || cfg.kind === 'polar')) {
        vObj.panX += p.x - lastPan.x;
        vObj.panY += p.y - lastPan.y;
        clampSmithPan(vObj, sr.geom);
      } else {
        const { pw, ph } = getRectPlotBox();
        vObj.panX -= ((p.x - lastPan.x) / pw) / (vObj.zoomX || 1);
        vObj.panY += ((p.y - lastPan.y) / ph) / (vObj.zoomY || 1);
        clampRectViewPan(vObj);
      }
      lastPan = p;
      updateAll(false);
      return;
    }

    if (mode === 'boxzoom' && boxStart && cfg && cfg.kind === 'rect') {
      renderRectTo(canvas, sr.ctx, null, hoverEl, null, true, getEffectiveTheme(), {
        ...cfg, viewObj: vObj, boxZoom: { x1: boxStart.x, y1: boxStart.y, x2: p.x, y2: p.y }
      });
      return;
    }
    if (mode === 'marker') { dragMarkerTo(p, cfg); return; }



    if (cfg && cfg.kind === 'rect') {
      sr.hoverX = p.x;
      renderRectTo(canvas, sr.ctx, sr.hoverX, hoverEl, null, true, getEffectiveTheme(), { ...cfg, viewObj: vObj });
    } else if (e.pointerType === 'mouse' && hoverEl) {
      const g = c2gCur(p.x, p.y);
      if (C.abs(g) <= 1.02) {
        const gc = C.clampG(g);
        const zFmt = state.zFormat || 'rx';
        const sFmt = state.s11Format || 'ma';
        const isPolar = cfg && (cfg.kind === 'polar' || cfg.smithMode === 'polar');
        const pLbl = cfg && cfg.param === 'S22' ? 'S₂₂' : ((isPolar || sFmt !== 'ma') ? 'S₁₁' : 'Γ');
        hoverEl.classList.remove('hidden');
        if (isPolar) {
          const mg = C.abs(gc);
          const rlStr = mg < 1e-4 ? '∞\u00A0dB' : `${(-20 * Math.log10(mg)).toFixed(1)}\u00A0dB`;
          hoverEl.textContent = `${pLbl}: ${fmtRefl(gc, sFmt)} · RL: ${rlStr}`;
        } else {
          const Z = gToZ(gc, state.Z0);
          const zLbl = zFmt === 'gb' ? 'Y' : (zFmt === 'norm' ? 'z' : 'Z');
          hoverEl.textContent = `${zLbl}: ${fmtImpedance(Z, state.Z0, zFmt)} · ${pLbl}: ${fmtRefl(gc, sFmt)}`;
        }
      } else {
        hoverEl.classList.add('hidden');
      }
    }
  });

  const endPtr = (e) => {
    ptrs.delete(e.pointerId);
    const vObj = slotViews[idx];
    if (mode === 'boxzoom' && boxStart) {
      const m = rectMeta();
      const endP = ptOf(e);
      const dx = Math.abs(endP.x - boxStart.x), dy = Math.abs(endP.y - boxStart.y);
      if (m && dx > 10 && dy > 10) {
        const xMin = Math.max(m.padL, Math.min(boxStart.x, endP.x));
        const xMax = Math.min(m.padL + m.pw, Math.max(boxStart.x, endP.x));
        const yMinPx = Math.max(m.padT, Math.min(boxStart.y, endP.y));
        const yMaxPx = Math.min(m.padT + m.ph, Math.max(boxStart.y, endP.y));
        const fxFrac = Math.max(0.05, (xMax - xMin) / m.pw);
        const fyFrac = Math.max(0.05, (yMaxPx - yMinPx) / m.ph);
        const ox = vObj.zoomX || 1;
        const oy = vObj.zoomY || 1;
        const nxZ = Math.max(1, Math.min(20, ox / fxFrac));
        const nyZ = Math.max(1, Math.min(20, oy / fyFrac));
        const cxN = ((xMin + xMax) / 2 - m.padL) / m.pw - 0.5;
        const cyN = 0.5 - ((yMinPx + yMaxPx) / 2 - m.padT) / m.ph;
        vObj.panX += cxN / ox;
        vObj.panY += cyN / oy;
        vObj.zoomX = nxZ;
        vObj.zoomY = nyZ;
        vObj.zoom = Math.max(nxZ, nyZ);
        clampRectViewPan(vObj);
        updateAll(false);
      } else {
        updateAll(false);
      }
      boxStart = null;
    }
    if (mode === 'marker') commitHistory(true);
    if (!ptrs.size) {
      markerDragCtx = null;
      mode = null;
      lastPan = null;
      pinchAxis = null;
    }
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('pointerleave', () => {
    if (!mode) {
      const cfg = getDisplaySlotConfig(idx);
      if (cfg && cfg.kind === 'rect') {
        sr.hoverX = null;
        renderRectTo(canvas, sr.ctx, null, hoverEl, null, true, getEffectiveTheme(), { ...cfg, viewObj: slotViews[idx] });
      } else if (hoverEl) {
        hoverEl.classList.add('hidden');
      }
    }
  });
}

slotRuntime.forEach(bindSlotInteraction);
document.querySelectorAll('[data-reset-slot-zoom]').forEach(b => {
  b.addEventListener('click', () => {
    const i = parseInt(b.dataset.resetSlotZoom, 10);
    slotViews[i].zoom = 1; slotViews[i].zoomX = 1; slotViews[i].zoomY = 1; slotViews[i].panX = 0; slotViews[i].panY = 0;
    updateAll(false);
  });
});
slotRuntime.forEach(sr => sr.canvas.addEventListener('dblclick', () => {
  const v = slotViews[sr.idx];
  v.zoom = 1; v.zoomX = 1; v.zoomY = 1; v.panX = 0; v.panY = 0;
  updateAll(false);
}));

function zoomActive(factor) {
  const n = getEffectiveSlotCount();
  for (let i = 0; i < n; i++) slotRuntime[i].zoomSlot(factor);
}

function resetAllZoom() {
  for (let i = 0; i < 6; i++) {
    slotViews[i].zoom = 1;
    slotViews[i].zoomX = 1;
    slotViews[i].zoomY = 1;
    slotViews[i].panX = 0;
    slotViews[i].panY = 0;
  }
  updateAll(false);
}

function resizeAll() {
  enforceSplitterBounds();
  const n = getEffectiveSlotCount();
  for (let i = 0; i < n; i++) resizeSlot(slotRuntime[i]);
  updateAll(false);
}

let appReady = false;
const ro = new ResizeObserver(() => { if (appReady) resizeAll(); });
ro.observe(document.getElementById('viz-container'));
slotRuntime.forEach(sr => ro.observe(sr.slotEl));

// ==================== MULTI-PLOT PRESETS & PER-PANE POPOVER ====================
const LAYOUT_PRESETS = {
  '2': [
    {
      label: 'Smith + Rect',
      apply: () => {
        const sm = [0, 1].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: state.chartMode || 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'rect', smithMode: 'Z', param: 'S22', rectMetric: state.rectMetric || 'rl', source: 'active', showMarkers: sm[1] };
      }
    },
    {
      label: 'Dual Smith (A/B)',
      apply: () => {
        state.compareMode = true;
        if (!getCircuitKeys().includes('B')) addCircuit();
        const sm = [0, 1].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'A', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'B', showMarkers: sm[1] };
      }
    },
    {
      label: 'S11 + S22',
      apply: () => {
        const sm = [0, 1].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
      }
    }
  ],
  '3': [
    {
      label: 'S11 · S22 · RL',
      apply: () => {
        const sm = [0, 1, 2].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[2] };
      }
    },
    {
      label: 'S11 · S22 · |S21|',
      apply: () => {
        const sm = [0, 1, 2].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', showMarkers: sm[2] };
      }
    },
    {
      label: 'A · B · |S21|',
      apply: () => {
        state.compareMode = true;
        if (!getCircuitKeys().includes('B')) addCircuit();
        const sm = [0, 1, 2].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'A', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'B', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', showMarkers: sm[2] };
      }
    }
  ],
  '4': [
    {
      label: 'S11 · S22 · |S21| · RL',
      apply: () => {
        const sm = [0, 1, 2, 3].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', showMarkers: sm[2] };
        state.plotSlots[3] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 'rl', source: 'active', showMarkers: sm[3] };
      }
    }
  ],
  '5': [
    {
      label: '5-Plot Suite',
      apply: () => {
        const sm = [0, 1, 2, 3, 4].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 's11db', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's11db', source: 'active', showMarkers: sm[2] };
        state.plotSlots[3] = { kind: 'rect', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[3] };
        state.plotSlots[4] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', showMarkers: sm[4] };
      }
    }
  ],
  '6': [
    {
      label: '6-Plot Full Suite',
      apply: () => {
        const sm = [0, 1, 2, 3, 4, 5].map(i => state.plotSlots[i]?.showMarkers !== false);
        state.plotSlots[0] = { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 's11db', source: 'active', showMarkers: sm[0] };
        state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[1] };
        state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's11db', source: 'active', showMarkers: sm[2] };
        state.plotSlots[3] = { kind: 'rect', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active', showMarkers: sm[3] };
        state.plotSlots[4] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', showMarkers: sm[4] };
        state.plotSlots[5] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 'gd', source: 'active', showMarkers: sm[5] };
      }
    }
  ]
};

function renderPresetButtons() {
  const row = document.getElementById('pop-presets-row');
  const host = document.getElementById('pop-presets-btns');
  const list = LAYOUT_PRESETS[String(getEffectiveSlotCount())] || LAYOUT_PRESETS[state.plotLayout];
  if (!list || !list.length) {
    row.classList.add('hidden');
    return;
  }
  row.classList.remove('hidden');
  host.innerHTML = list.map((p, i) => `<button class="btn btn-xs" data-apply-preset="${i}">${p.label}</button>`).join('');
  host.querySelectorAll('[data-apply-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const pr = list[parseInt(btn.dataset.applyPreset, 10)];
      if (!pr) return;
      pr.apply();
      syncLegacyAliases();
      saveStorage();
      updateAll(true);
      setTimeout(resizeAll, 15);
    });
  });
}

function syncLegacyAliases() {
  const s0 = state.plotSlots[0];
  if (s0) {
    state.chartMode = s0.smithMode || 'Z';
    if (s0.kind === 'rect') state.rectMetric = s0.rectMetric || 'rl';
    else if (state.plotSlots[1] && state.plotSlots[1].kind === 'rect') state.rectMetric = state.plotSlots[1].rectMetric || 'rl';
  }
  const n = getActiveSlotCount();
  if (n === 1) state.plotView = s0 && s0.kind === 'rect' ? 'rect' : 'smith';
  else state.plotView = 'split';
}

function syncPanePopoverUI() {
  if (activePaneIdx === null) return;
  const s = state.plotSlots[activePaneIdx];
  if (!s) return;
  document.getElementById('pane-pop-title').textContent = `Plot ${activePaneIdx + 1}`;
  ['smith', 'polar', 'rect', 'table'].forEach(k => {
    const el = document.getElementById(`pp-kind-${k}`);
    if (el) el.classList.toggle('active', s.kind === k);
  });
  const circ = s.kind === 'smith' || s.kind === 'polar';
  document.getElementById('pp-smith-mode-row').classList.toggle('hidden', s.kind !== 'smith');
  document.getElementById('pp-param-row').classList.toggle('hidden', !circ);
  document.getElementById('pp-metric-row').classList.toggle('hidden', s.kind !== 'rect');
  const tfRow = document.getElementById('pp-table-fmt-row');
  if (tfRow) tfRow.classList.toggle('hidden', s.kind !== 'table');
  const mkRow = document.getElementById('pp-markers-row');
  if (mkRow) {
    mkRow.classList.toggle('hidden', s.kind === 'table');
    const mkShow = s.showMarkers !== false;
    const mkOff = document.getElementById('pp-mk-off');
    const mkOn = document.getElementById('pp-mk-on');
    if (mkOff) mkOff.classList.toggle('active', !mkShow);
    if (mkOn) mkOn.classList.toggle('active', mkShow);
  }
  ['RI', 'MA', 'DB'].forEach(f => {
    const el = document.getElementById(`pp-tf-${f}`);
    if (el) el.classList.toggle('active', (s.tableFmt || 'DB') === f);
  });
  ['Z', 'Y', 'dual', 'polar'].forEach(m => {
    const el = document.getElementById(`pp-sm-${m}`);
    if (el) el.classList.toggle('active', (s.smithMode || 'Z') === m);
  });
  ['S11', 'S22'].forEach(p => {
    const el = document.getElementById(`pp-pm-${p}`);
    if (el) el.classList.toggle('active', (s.param || 'S11') === p);
  });
  document.getElementById('pp-sel-metric').value = s.rectMetric || 's11db';

  // Circuit selector row: ONLY shown when Compare is ON
  const keys = getCircuitKeys();
  const showCircRow = Boolean(state.compareMode);
  const circRow = document.getElementById('pp-circuit-row');
  const circSeg = document.getElementById('pp-circuit-seg');
  if (circRow) circRow.classList.toggle('hidden', !showCircRow);
  if (showCircRow && circSeg) {
    const curSrc = s.source || 'active';
    const opts = [['active', 'Active'], ...keys.map(k => [k, k])];
    circSeg.innerHTML = opts.map(([val, lbl]) =>
      `<button class="${curSrc === val ? 'active' : ''}" data-pp-src="${val}">${escHtml(lbl)}</button>`
    ).join('');
    circSeg.querySelectorAll('[data-pp-src]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (activePaneIdx === null) return;
        state.plotSlots[activePaneIdx].source = btn.dataset.ppSrc;
        saveStorage();
        updateAll(false);
      });
    });
  }

  // Close View button: shown whenever more than 1 plot is open
  const closeRow = document.getElementById('pp-close-row');
  if (closeRow) closeRow.classList.toggle('hidden', getEffectiveSlotCount() <= 1);
}

function openPanePopover(e, idx) {
  e.stopPropagation();
  closeChartPopover();
  closeReadoutPopover();
  closeSchemPopover();
  closeModePopover();
  const pop = document.getElementById('pane-popover');
  if (activePaneIdx === idx && !pop.classList.contains('hidden')) {
    closePanePopover();
    return;
  }
  activePaneIdx = idx;
  syncPanePopoverUI();
  pop.classList.remove('hidden');
  const r = e.currentTarget.getBoundingClientRect();
  const pw = pop.offsetWidth || 256;
  const ph = pop.offsetHeight || 220;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left)) + 'px';
  pop.style.top = Math.max(8, Math.min(window.innerHeight - ph - 8, r.bottom + 5)) + 'px';
}

// ==================== READOUTS & UI SYNC ====================
function updateReadouts(netA, overlayNet, overlayKey = null, overlayMeta = null, overlayState = null) {
  const fHz = getFreqHz();
  const kuro = isKurokawa(state, fHz, interpTS);
  const complexLoad = (state.loadMode === 's1p' && Boolean(state.loadS1P)) || Math.abs((state.ZL && state.ZL.im) || 0) > 1e-3;
  const zFmt = state.zFormat || 'rx';
  const sFmt = state.s11Format || 'ma';
  const zLblHtml = zFmt === 'gb' ? 'Y<sub>in</sub>' : (zFmt === 'norm' ? 'z<sub>in</sub>' : 'Z<sub>in</sub>');
  const reflLblHtml = (kuro || sFmt !== 'ma') ? 'S<sub>11</sub>' : 'Γ';

  document.getElementById('ro-freq').textContent = `f₀ = ${fmtFreq(fHz, state.freqUnitPref)}`;
  const swCard = document.getElementById('ro-sweep-card');
  const swLbl = document.getElementById('ro-sweep');
  if (swCard) swCard.classList.toggle('active', Boolean(state.sweepEnabled));
  if (swLbl) {
    if (state.sweepEnabled) {
      const { fS: swS, fE: swE } = getSpan();
      swLbl.textContent = `Sweep ${fmtFreqSpan(swS, swE, state.freqUnitPref)}`;
    } else {
      swLbl.textContent = 'Sweep Off';
    }
  }
  document.getElementById('ro-z0').textContent = (kuro || complexLoad) ? `Smith ${state.Z0}\u00A0Ω` : `Z₀ = ${state.Z0}\u00A0Ω`;

  const kuroWrap = document.getElementById('ro-kuro-wrap');
  const kuroBadge = document.getElementById('ro-kuro-badge');
  if (kuroWrap && kuroBadge) {
    const showKuro = kuro || complexLoad;
    kuroWrap.classList.toggle('hidden', !showKuro);
    if (kuro && complexLoad) kuroBadge.innerHTML = 'Kurokawa S-params (Z<sub>S</sub>*, Z<sub>L</sub>*)';
    else if (kuro) kuroBadge.innerHTML = 'Kurokawa S-params (Z<sub>S</sub>*)';
    else if (complexLoad) kuroBadge.innerHTML = 'Kurokawa S<sub>22</sub>/S<sub>21</sub> (Z<sub>L</sub>)';
  }

  const zLblA = document.getElementById('ro-zin-lbl-a');
  const zLblB = document.getElementById('ro-zin-lbl-b');
  if (zLblA) zLblA.innerHTML = zLblHtml;
  if (zLblB) zLblB.innerHTML = zLblHtml;
  document.getElementById('ro-gam-lbl-a').innerHTML = reflLblHtml;
  document.getElementById('ro-gam-lbl-b').innerHTML = reflLblHtml;

  const fillRow = (net, suffix, portSt = state) => {
    const Zin = gToZ(net.gammaIn, portSt.Z0);
    const rf = calcRefl(Zin, portSt, fHz, interpTS);
    const mag = C.abs(rf);
    const isActRefl = mag > 1.0001;
    const rl = mag < 1e-4 ? Infinity : -20 * Math.log10(mag);
    const vswr = isActRefl ? NaN : (mag >= 0.9995 ? Infinity : (1 + mag) / (1 - mag));

    document.getElementById(`ro-zin-${suffix}`).textContent = fmtImpedance(Zin, portSt.Z0, zFmt);
    document.getElementById(`ro-gam-${suffix}`).textContent = fmtRefl(rf, sFmt);
    document.getElementById(`ro-rl-${suffix}`).textContent = !Number.isFinite(rl) ? '∞\u00A0dB' : `${rl.toFixed(1).replace('-', '−')}\u00A0dB`;
    document.getElementById(`ro-vswr-${suffix}`).textContent = isActRefl ? '—' : (!Number.isFinite(vswr) ? '∞' : vswr.toFixed(2));
    return { rl, vswr, maxQ: net.maxQ };
  };

  fillRow(netA, 'a', state);
  const rowA = document.getElementById('ro-row-a');
  const tagA = document.getElementById('ro-tag-a');
  const rowB = document.getElementById('ro-row-b');
  const tagB = document.getElementById('ro-tag-b');

  if (overlayNet && overlayKey) {
    const actMeta = getCircuitMeta(state.activeCircuit);
    rowA.classList.add('has-tag');
    tagA.classList.remove('hidden');
    tagA.textContent = state.activeCircuit;
    tagA.style.borderColor = actMeta.color;
    tagA.style.color = actMeta.color;
    rowB.classList.remove('hidden');
    if (tagB) {
      tagB.textContent = overlayKey;
      if (overlayMeta && overlayMeta.color) {
        tagB.style.borderColor = overlayMeta.color;
        tagB.style.color = overlayMeta.color;
      }
    }
    fillRow(overlayNet, 'b', overlayState || state);
  } else {
    rowA.classList.remove('has-tag');
    tagA.classList.add('hidden');
    rowB.classList.add('hidden');
  }

  // Circuit Node Probe Readout Bar (Lab Workspace)
  const probeRow = document.getElementById('ro-probe-row');
  const probeVal = document.getElementById('ro-probe-val');
  if (probeRow && probeVal) {
    const pIdx = state.selectedProbeIdx;
    const nodes = netA && netA.wireNodes;
    if (state.activeWorkspace !== 'inspect' && Number.isInteger(pIdx) && nodes && pIdx >= 0 && pIdx < nodes.length) {
      const wn = nodes[pIdx];
      const Zp = wn.Z || gToZ(wn.gamma, state.Z0);
      const qVal = Math.abs(Zp.re) > 1e-6 ? Math.abs(Zp.im) / Math.abs(Zp.re) : Infinity;
      const comps = getComps();
      const leftC = comps[pIdx];
      const rightC = comps[pIdx - 1];
      const nodeDesc = (leftC && rightC)
        ? `Node ${pIdx} (between #${pIdx} & #${pIdx + 1})`
        : (pIdx === 0 ? 'Load node' : 'Source node');
      const zName = zFmt === 'gb' ? 'Y' : (zFmt === 'norm' ? 'z' : 'Z');
      probeVal.textContent = `${nodeDesc} · ${zName} = ${fmtImpedance(Zp, state.Z0, zFmt)} · Γ = ${fmtRefl(wn.gamma, sFmt)} · Q = ${Number.isFinite(qVal) ? qVal.toFixed(2) : '∞'}`;
      probeRow.classList.remove('hidden');
    } else {
      probeRow.classList.add('hidden');
    }
  }

  // Independent Target Badges
  const scopedEval = (state.targets.matchEnabled || state.targets.qEnabled)
    ? evalTargetsScoped(getComps(), state, netA, interpTS)
    : null;

  const bMatch = document.getElementById('badge-match');
  if (state.targets.matchEnabled && scopedEval) {
    const ok = state.targets.matchMode === 'rl'
      ? scopedEval.minRL >= state.targets.matchVal
      : scopedEval.maxVSWR <= state.targets.matchVal;
    const tgtTxt = state.targets.matchMode === 'rl' ? `RL ≥ ${state.targets.matchVal}\u00A0dB` : `VSWR ≤ ${state.targets.matchVal}`;
    const scopeTxt = scopedEval.scoped ? 'across active Highlight Band(s)' : 'at f₀';
    if (scopedEval.tolActive) {
      const okTol = state.targets.matchMode === 'rl'
        ? scopedEval.tolMinRL >= state.targets.matchVal
        : scopedEval.tolMaxVSWR <= state.targets.matchVal;
      const wcTxt = state.targets.matchMode === 'rl'
        ? (Number.isFinite(scopedEval.tolMinRL) ? `${scopedEval.tolMinRL.toFixed(2)}\u00A0dB` : '∞')
        : (Number.isFinite(scopedEval.tolMaxVSWR) ? scopedEval.tolMaxVSWR.toFixed(2) : '∞');
      if (ok && okTol) {
        bMatch.textContent = `${tgtTxt} ✓ (±✓)`;
        bMatch.className = 'badge badge-ok';
      } else if (ok && !okTol) {
        bMatch.textContent = `${tgtTxt} ~ (±✗)`;
        bMatch.className = 'badge badge-warn';
      } else {
        bMatch.textContent = `${tgtTxt} ✗`;
        bMatch.className = 'badge badge-fail';
      }
      bMatch.title = `Evaluated ${scopeTxt} · Worst-case w/ tolerance: ${wcTxt}`;
    } else {
      bMatch.textContent = `${tgtTxt} ${ok ? '✓' : '✗'}`;
      bMatch.title = `Evaluated ${scopeTxt}`;
      bMatch.className = `badge ${ok ? 'badge-ok' : 'badge-fail'}`;
    }
  } else {
    bMatch.className = 'badge hidden';
  }

  const bQ = document.getElementById('badge-q');
  if (state.targets.qEnabled && scopedEval) {
    const okQ = scopedEval.maxQ <= state.targets.qVal;
    const qScope = scopedEval.scoped ? 'across active Highlight Band(s)' : 'across circuit trajectory at f₀';
    if (scopedEval.tolActive) {
      const okQTol = scopedEval.tolMaxQ <= state.targets.qVal;
      const wcQ = Number.isFinite(scopedEval.tolMaxQ) ? scopedEval.tolMaxQ.toFixed(2) : '∞';
      if (okQ && okQTol) {
        bQ.textContent = `Q ≤ ${state.targets.qVal} ✓ (±✓)`;
        bQ.className = 'badge badge-ok';
      } else if (okQ && !okQTol) {
        bQ.textContent = `Q ≤ ${state.targets.qVal} ~ (±✗)`;
        bQ.className = 'badge badge-warn';
      } else {
        bQ.textContent = `Q ≤ ${state.targets.qVal} ✗`;
        bQ.className = 'badge badge-fail';
      }
      bQ.title = `Max Q ${qScope} · Worst-case w/ tolerance: ${wcQ}`;
    } else {
      bQ.textContent = `Q ≤ ${state.targets.qVal} ${okQ ? '✓' : '✗'}`;
      bQ.title = `Max Q ${qScope}`;
      bQ.className = `badge ${okQ ? 'badge-ok' : 'badge-fail'}`;
    }
  } else {
    bQ.className = 'badge hidden';
  }

  // Active / Stability Status Badge (simple "Active" in Mobile/Desktop; K/μ stability in Advanced)
  const bAct = document.getElementById('badge-active');
  const bActInfo = document.getElementById('btn-active-info');
  if (bAct) {
    const compsNow = getComps();
    const pS = compsNow.length ? calcPortS2P(compsNow, state, fHz, interpTS) : null;
    const stab = (pS && !pS.isOnePort) ? calcActiveStability(pS) : null;
    const hasActRefl = Boolean(pS && (C.abs(pS.s11) > 1.005 || (!pS.isOnePort && C.abs(pS.s22) > 1.005)));
    const isActNet = hasActRefl || Boolean(stab && stab.isActive);
    if (!isActNet) {
      bAct.className = 'badge hidden';
      if (bActInfo) bActInfo.classList.add('hidden');
    } else {
      const effModeNow = getEffectiveUiMode();
      const s21Mag = pS && !pS.isOnePort ? C.abs(pS.s21) : 0;
      const s21Db = s21Mag > 1e-9 ? 20 * Math.log10(s21Mag) : -180;
      if (effModeNow !== 'advanced') {
        bAct.textContent = s21Db > 0.05 ? `Active (+${s21Db.toFixed(1)} dB)` : 'Active (|Γ| > 1)';
        bAct.className = 'badge badge-active';
        bAct.title = 'Active S-parameter network detected at f₀';
        if (bActInfo) bActInfo.classList.add('hidden');
      } else if (stab) {
        const kTxt = Number.isFinite(stab.K) ? stab.K.toFixed(2).replace('-', '−') : '—';
        const muTxt = Number.isFinite(stab.mu) ? stab.mu.toFixed(2).replace('-', '−') : '—';
        const gTxt = Number.isFinite(stab.gMaxDb) ? ` · ${stab.gMaxKind || 'Gmax'} ${stab.gMaxDb.toFixed(1).replace('-', '−')} dB` : '';
        if (stab.isUncondStable) {
          bAct.textContent = `Stable · K=${kTxt} μ=${muTxt}`;
          bAct.className = 'badge badge-ok';
          bAct.title = `Unconditionally stable at f₀ (K > 1, |Δ| = ${stab.absDelta.toFixed(2)} < 1, μ > 1)${gTxt}`;
        } else {
          bAct.textContent = `Cond. Unstable · K=${kTxt} μ=${muTxt}`;
          bAct.className = 'badge badge-warn';
          bAct.title = `Conditionally unstable at f₀ (|Δ| = ${stab.absDelta.toFixed(2)})${gTxt} — enable Stability Circles in Plot Options to inspect safe Γ regions`;
        }
        if (bActInfo) bActInfo.classList.remove('hidden');
      } else {
        bAct.textContent = 'Active (|Γ| > 1)';
        bAct.className = 'badge badge-active';
        bAct.title = 'Active 1-port reflection (|Γ| > 1, Re{Z} < 0) at f₀';
        if (bActInfo) bActInfo.classList.remove('hidden');
      }
    }
  }

  // Setup Accordion Summaries (3 Clean Groups!)
  const { fS, fE } = getSpan();
  const spanStr = fmtFreqSpan(fS, fE, state.freqUnitPref);
  const activeBandCount = (state.traceSubsets || []).filter(b => b.enabled !== false && b.fStopMHz > b.fStartMHz).length;
  document.getElementById('sweep-span-lbl').textContent = spanStr;

  const swSum = state.sweepEnabled
    ? `Sweep ${spanStr}${activeBandCount ? ` (${activeBandCount} band${activeBandCount > 1 ? 's' : ''})` : ''}`
    : 'Sweep Off';
  document.getElementById('sum-sim').textContent = `f₀ = ${fmtFreq(fHz, state.freqUnitPref)} · Z₀ = ${state.Z0}\u00A0Ω · ${swSum}`;

  const curZS = getSourceZ(state, fHz, interpTS);
  const srcRawP = (state.sourceS1P && state.sourceS1P.rawPorts) || 1;
  const srcSelP = (state.sourceS1P && state.sourceS1P.targetPort) || 1;
  const srcTag = srcRawP >= 2 ? `.s${srcRawP}p P${srcSelP}` : '.s1p';
  const zsLbl = (state.sourceMode === 's1p' && state.sourceS1P)
    ? `${srcTag} (${fmtZ(curZS)})`
    : fmtZ(state.ZS);
  const curZL = getLoadZ(state, fHz, interpTS);
  const ldRawP = (state.loadS1P && state.loadS1P.rawPorts) || 1;
  const ldSelP = (state.loadS1P && state.loadS1P.targetPort) || 1;
  const ldTag = ldRawP >= 2 ? `.s${ldRawP}p P${ldSelP}` : '.s1p';
  const zlLbl = (state.loadMode === 's1p' && state.loadS1P)
    ? `${ldTag} (${fmtZ(curZL)})`
    : fmtZ(state.ZL);
  document.getElementById('sum-ports').innerHTML = `Z<sub>S</sub>: ${zsLbl} · Z<sub>L</sub>: ${zlLbl}`;
  const syncPortSnpSel = (which, pObj, selId) => {
    const selEl = document.getElementById(selId);
    if (!selEl) return;
    const rawTS = _rawPortTS[which];
    const nPorts = pObj && pObj.rawPorts ? pObj.rawPorts : 1;
    const show = Boolean(rawTS && nPorts >= 2);
    selEl.classList.toggle('hidden', !show);
    if (!show) return;
    if (selEl.options.length !== nPorts) {
      selEl.innerHTML = '';
      for (let k = 1; k <= nPorts; k++) {
        const opt = document.createElement('option');
        opt.value = String(k);
        opt.textContent = `P${k}`;
        selEl.appendChild(opt);
      }
    }
    const want = String(pObj.targetPort || 1);
    if (selEl.value !== want) selEl.value = want;
  };
  if (state.sourceMode === 's1p') {
    const sValEl = document.getElementById('lbl-source-s1p-val');
    const sNameEl = document.getElementById('lbl-source-s1p-name');
    if (sValEl) sValEl.innerHTML = `Z<sub>S</sub>(f₀) = ${fmtZ(curZS)}`;
    if (sNameEl) {
      const base = (state.sourceS1P && state.sourceS1P.fileName) || 'No SnP loaded';
      sNameEl.textContent = (state.sourceS1P && srcRawP >= 2) ? `${base} · P${srcSelP}` : base;
    }
    syncPortSnpSel('ZS', state.sourceS1P, 'sel-source-s1p-port');
  }
  if (state.loadMode === 's1p') {
    const lValEl = document.getElementById('lbl-load-s1p-val');
    const lNameEl = document.getElementById('lbl-load-s1p-name');
    if (lValEl) lValEl.innerHTML = `Z<sub>L</sub>(f₀) = ${fmtZ(curZL)}`;
    if (lNameEl) {
      const base = (state.loadS1P && state.loadS1P.fileName) || 'No SnP loaded';
      lNameEl.textContent = (state.loadS1P && ldRawP >= 2) ? `${base} · P${ldSelP}` : base;
    }
    syncPortSnpSel('ZL', state.loadS1P, 'sel-load-s1p-port');
  }

  const tParts = [];
  if (state.targets.matchEnabled) {
    tParts.push(state.targets.matchMode === 'rl' ? `RL ≥ ${state.targets.matchVal}\u00A0dB` : `VSWR ≤ ${state.targets.matchVal}`);
  }
  if (state.targets.qEnabled) tParts.push(`Q ≤ ${state.targets.qVal}`);
  if (state.targets.refEnabled) tParts.push(`Ref ${state.targets.refRe}${state.targets.refIm < 0 ? '−' : '+'}j${Math.abs(state.targets.refIm)} Ω`);
  if (state.targets.lMatchZones) {
    const zm = state.targets.lMatchZoneMode || 'yinyang';
    tParts.push(zm === 'rg' ? 'r/g Zones' : (zm === 'both' ? '4-Zone Map' : 'L/C Zones'));
  }
  const activeRegCnt = Array.isArray(state.targets.regions) ? state.targets.regions.filter(r => r && r.enabled !== false).length : 0;
  if (activeRegCnt > 0) tParts.push(`${activeRegCnt} region${activeRegCnt > 1 ? 's' : ''}`);
  document.getElementById('sum-targets').textContent = tParts.length ? tParts.join(' · ') : 'Off';
  syncSweepStepField();
}

function syncUIStates() {
  const ws = ['inspect', 'generate', 'lab'].includes(state.activeWorkspace) ? state.activeWorkspace : 'inspect';
  const cm = ['basic', 'standard', 'advanced'].includes(state.complexityMode) ? state.complexityMode : 'standard';

  // Workspace & Complexity Mode Body Classes
  document.body.classList.toggle('ws-inspect', ws === 'inspect');
  document.body.classList.toggle('ws-generate', ws === 'generate');
  document.body.classList.toggle('ws-lab', ws === 'lab');
  document.body.classList.toggle('mode-basic', cm === 'basic');
  document.body.classList.toggle('mode-standard', cm === 'standard');
  document.body.classList.toggle('mode-advanced', cm === 'advanced');

  // Workspace Switcher Buttons & Sections
  const wsInspBtn = document.getElementById('ws-inspect');
  const wsGenBtn = document.getElementById('ws-generate');
  const wsLabBtn = document.getElementById('ws-lab');
  if (wsInspBtn) wsInspBtn.classList.toggle('active', ws === 'inspect');
  if (wsGenBtn) wsGenBtn.classList.toggle('active', ws === 'generate');
  if (wsLabBtn) wsLabBtn.classList.toggle('active', ws === 'lab');

  const inspSec = document.getElementById('inspect-section');
  const genSec = document.getElementById('generate-section');
  const labSec = document.getElementById('lab-net-section');
  const setupCard = document.getElementById('setup-card');
  const schemBar = document.getElementById('schematic-bar');
  if (inspSec) inspSec.classList.toggle('hidden', ws !== 'inspect');
  if (genSec) genSec.classList.toggle('hidden', ws !== 'generate');
  if (labSec) labSec.classList.toggle('hidden', ws !== 'lab');
  if (setupCard) setupCard.classList.remove('hidden');
  if (schemBar) schemBar.classList.toggle('hidden', ws === 'inspect');

  const nCircuits = getCircuitKeys().length;
  const hasMultiBar = nCircuits >= 2 || Boolean(state.compareMode);
  const cmpBtnEl = document.getElementById('btn-compare');
  if (cmpBtnEl) cmpBtnEl.classList.toggle('hidden', ws !== 'lab' || nCircuits < 2);
  const inspViewSeg = document.getElementById('insp-view-seg');
  if (inspViewSeg) {
    const visTsCount = ws === 'inspect' ? getVisibleCompareKeys().length : 0;
    const isSide = Boolean(state.compareMode && state.compareViewMode === 'side');
    inspViewSeg.classList.toggle('hidden', ws !== 'inspect' || visTsCount < 2);
    const ovBtn = document.getElementById('insp-view-ov');
    const sdBtn = document.getElementById('insp-view-sd');
    if (ovBtn) ovBtn.classList.toggle('active', !isSide);
    if (sdBtn) sdBtn.classList.toggle('active', isSide);
  }
  const maxC = getMaxCircuitsForMode();
  const netAddCircBtn = document.getElementById('btn-net-add-circuit');
  if (netAddCircBtn) {
    netAddCircBtn.classList.toggle('hidden', ws !== 'lab' || hasMultiBar);
    netAddCircBtn.disabled = nCircuits >= maxC;
  }

  const netCloneSplit = document.getElementById('split-net-clone');
  const bannerCloneBtn = document.getElementById('btn-net-clone');
  const bannerCloneMenuBtn = document.getElementById('btn-net-clone-menu');
  if (netCloneSplit) netCloneSplit.classList.toggle('hidden', ws !== 'lab' || hasMultiBar);
  if (bannerCloneBtn) {
    bannerCloneBtn.classList.toggle('hidden', ws !== 'lab' || hasMultiBar);
    bannerCloneBtn.disabled = nCircuits >= maxC;
  }
  if (bannerCloneMenuBtn) bannerCloneMenuBtn.disabled = false;
  document.querySelectorAll('#menu-net-clone [data-clone-act="circuit"], #menu-net-clone [data-clone-act="ports"]').forEach(el => {
    el.disabled = nCircuits >= maxC;
  });
  const netCloneTuneItem = document.querySelector('#menu-net-clone [data-clone-act="tune"]');
  if (netCloneTuneItem) netCloneTuneItem.disabled = getComps().length === 0;

  const actMeta = getCircuitMeta(state.activeCircuit);
  const effMode = getEffectiveUiMode();
  const isCircLocked = Boolean(actMeta && actMeta.locked);
  const isDeltaMode = Boolean(actMeta && actMeta.deltaMode);
  const esActive = Boolean(state.eSeriesSnap && state.eSeriesSnap !== 'off');

  const deltaBar = document.getElementById('delta-bar');
  if (deltaBar) deltaBar.classList.toggle('hidden', ws !== 'lab' || effMode !== 'advanced' || !isDeltaMode);
  ['btn-open-add', 'btn-open-templates', 'btn-clear-comps'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = isCircLocked;
  });

  const pillEs = document.getElementById('pill-net-eseries');
  if (pillEs) {
    pillEs.classList.toggle('hidden', !esActive);
    pillEs.textContent = esActive ? state.eSeriesSnap : '';
  }
  const pillDelta = document.getElementById('pill-net-delta');
  if (pillDelta) pillDelta.classList.toggle('hidden', !(effMode === 'advanced' && isDeltaMode));
  const pillLock = document.getElementById('pill-net-lock');
  if (pillLock) pillLock.classList.toggle('hidden', !isCircLocked);

  const netMenuPop = document.getElementById('net-menu-popover');
  const netMenuBtn = document.getElementById('btn-net-menu');
  if (netMenuBtn) {
    netMenuBtn.classList.toggle('active', Boolean(
      (netMenuPop && !netMenuPop.classList.contains('hidden')) || esActive || (effMode === 'advanced' && isDeltaMode) || isCircLocked
    ));
  }
  const curEs = state.eSeriesSnap || 'off';
  document.querySelectorAll('[data-net-es]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.netEs === curEs);
  });
  const esSnapBtn = document.getElementById('btn-eseries-snap-all');
  if (esSnapBtn) {
    esSnapBtn.classList.toggle('hidden', !esActive);
    esSnapBtn.disabled = isCircLocked;
  }
  const ndOff = document.getElementById('net-delta-off');
  const ndOn = document.getElementById('net-delta-on');
  if (ndOff) ndOff.classList.toggle('active', !isDeltaMode);
  if (ndOn) ndOn.classList.toggle('active', isDeltaMode);
  const nlOff = document.getElementById('net-lock-off');
  const nlOn = document.getElementById('net-lock-on');
  if (nlOff) nlOff.classList.toggle('active', !isCircLocked);
  if (nlOn) nlOn.classList.toggle('active', isCircLocked);

  // Mode Pill & Popover Sync (Full mode name when space permits)
  const cmDot = document.getElementById('complexity-dot');
  const cmLbl = document.getElementById('complexity-lbl');
  if (cmDot) cmDot.className = `mode-dot dot-${cm}`;
  if (cmLbl) cmLbl.textContent = cm === 'basic' ? 'Basic' : (cm === 'advanced' ? 'Advanced' : 'Standard');
  document.querySelectorAll('[data-complexity]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.complexity === cm);
  });

  // Multi-Plot Layout & Split Drag Handles
  const n = getEffectiveSlotCount();
  if (n <= 1 || (expandedSlotIdx !== null && expandedSlotIdx >= n)) {
    expandedSlotIdx = null;
  }
  const isExpanded = expandedSlotIdx !== null;
  const isVert2 = n === 2 && state.splitDir === 'vertical';
  const viz = document.getElementById('viz-container');
  if (isExpanded) {
    viz.className = 'layout-1 slot-expanded';
  } else {
    viz.className = `layout-${n}`;
    if (n === 2) viz.classList.add(isVert2 ? 'split-vertical' : 'split-horizontal');
  }

  const colHandle = document.getElementById('plot-split-col');
  const rowHandle = document.getElementById('plot-split-row');
  if (colHandle) colHandle.classList.toggle('hidden', isExpanded || !((n === 2 && !isVert2) || n === 3 || n === 4));
  if (rowHandle) rowHandle.classList.toggle('hidden', isExpanded || !((n === 2 && isVert2) || n === 3 || n === 4));

  const { fS, fE } = getSpan();
  const spanStr = fmtFreqSpan(fS, fE, state.freqUnitPref);

  for (let i = 0; i < 6; i++) {
    const sr = slotRuntime[i];
    const cfg = getDisplaySlotConfig(i);
    const visible = isExpanded ? (i === expandedSlotIdx) : (i < n);
    sr.slotEl.classList.toggle('hidden', !visible);
    if (sr.expandEl) {
      if (n > 1 && visible) {
        sr.expandEl.classList.remove('hidden');
        sr.expandEl.classList.toggle('active', isExpanded);
        sr.expandEl.innerHTML = isExpanded ? ICON_SHRINK_PLOT : ICON_EXPAND_PLOT;
        sr.expandEl.title = isExpanded ? 'Restore multi-plot view' : 'Expand plot to fill view';
        sr.expandEl.setAttribute('aria-label', isExpanded ? 'Restore multi-plot view' : 'Expand plot');
      } else {
        sr.expandEl.classList.add('hidden');
        sr.expandEl.classList.remove('active');
      }
    }
    if (!visible || !cfg) continue;

    const slotW = sr.slotEl.clientWidth || sr.geom.w || 300;
    const compact = slotW < 215;
    sr.hdrEl.classList.remove('hidden');
    const srcKey = cfg._sideKey || (cfg.source && cfg.source !== 'active' ? cfg.source : null);
    if (srcKey) {
      const m = getCircuitMeta(srcKey);
      const lbl = m.label ? ` · ${escHtml(m.label)}` : '';
      sr.titleEl.innerHTML = `<span class="slot-circ-badge"><span class="slot-circ-dot" style="background:${m.color};"></span>${srcKey}${lbl}</span>${fmtRfRichHtml(formatSlotTitle({ ...cfg, source: 'active' }, compact))}`;
      sr.slotEl.style.borderTop = `2px solid ${m.color}`;
    } else {
      sr.titleEl.innerHTML = fmtRfRichHtml(formatSlotTitle(cfg, compact));
      sr.slotEl.style.borderTop = '';
    }
    sr.spanEl.textContent = (cfg.kind === 'rect' && !compact) ? spanStr : '';
  }

  applyUITheme();
  syncGlobalTitleUI();
  syncValueLocksUI();

  // Plot Options Popover Sync
  ['1', '2', '3', '4', '5', '6'].forEach(k => {
    const el = document.getElementById(`pl-${k}`);
    if (el) el.classList.toggle('active', state.plotLayout === k);
  });
  document.getElementById('pop-split-row').classList.toggle('hidden', n !== 2);
  document.getElementById('sp-horizontal').classList.toggle('active', state.splitDir !== 'vertical');
  document.getElementById('sp-vertical').classList.toggle('active', state.splitDir === 'vertical');
  renderPresetButtons();

  document.getElementById('gd-normal').classList.toggle('active', state.gridDensity === 'normal');
  document.getElementById('gd-fine').classList.toggle('active', state.gridDensity === 'fine');
  document.getElementById('tr-off').classList.toggle('active', !state.showTraces);
  document.getElementById('tr-on').classList.toggle('active', state.showTraces);
  const tolOff = document.getElementById('tol-off');
  const tolOn = document.getElementById('tol-on');
  if (tolOff) tolOff.classList.toggle('active', state.showTolerances === false);
  if (tolOn) tolOn.classList.toggle('active', state.showTolerances !== false);
  const zyOff = document.getElementById('zy-off');
  const zyOn = document.getElementById('zy-on');
  if (zyOff) zyOff.classList.toggle('active', !state.showZYPivot);
  if (zyOn) zyOn.classList.toggle('active', Boolean(state.showZYPivot));
  document.getElementById('mk-off').classList.toggle('active', !state.showMarkers);
  document.getElementById('mk-on').classList.toggle('active', state.showMarkers);
  const blOff = document.getElementById('bl-off');
  const blOn = document.getElementById('bl-on');
  const showBl = state.showBandLegend !== false;
  if (blOff) blOff.classList.toggle('active', !showBl);
  if (blOn) blOn.classList.toggle('active', showBl);
  const rmOff = document.getElementById('rm-off');
  const rmOn = document.getElementById('rm-on');
  const showRm = Boolean(state.showRectMetrics);
  if (rmOff) rmOff.classList.toggle('active', !showRm);
  if (rmOn) rmOn.classList.toggle('active', showRm);
  const scOff = document.getElementById('sc-off');
  const scOn = document.getElementById('sc-on');
  const showSc = Boolean(state.showStabilityCircles);
  if (scOff) scOff.classList.toggle('active', !showSc);
  if (scOn) scOn.classList.toggle('active', showSc);
  const guideBtn = document.getElementById('btn-smith-guide');
  if (guideBtn) guideBtn.classList.toggle('active', Boolean(state.showSmithGuide));
  const colOn = document.getElementById('set-col-on');
  const colMono = document.getElementById('set-col-mono');
  const isMono = state.colorComponents === false;
  if (colOn) colOn.classList.toggle('active', !isMono);
  if (colMono) colMono.classList.toggle('active', isMono);
  document.body.classList.toggle('mono-comps', isMono);

  const lockBtn = document.getElementById('btn-drag-lock');
  if (lockBtn) {
    lockBtn.classList.toggle('active', state.dragLocked);
    document.getElementById('lbl-drag-lock').textContent = state.dragLocked ? 'Port Drag Locked' : 'Port Drag Unlocked';
    document.getElementById('ico-drag-lock').innerHTML = state.dragLocked
      ? '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
      : '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/>';
  }

  let anyZoomed = false;
  for (let i = 0; i < n; i++) {
    const v = slotViews[i];
    if ((v.zoom || 1) > 1.02 || (v.zoomX || 1) > 1.02 || (v.zoomY || 1) > 1.02) { anyZoomed = true; break; }
  }
  document.getElementById('btn-zoom-reset-pill').classList.toggle('hidden', !anyZoomed);

  // Compare Button & Pinned Multi-Circuit Compare Bar
  document.getElementById('btn-compare').classList.toggle('active', Boolean(state.compareMode));
  renderCompareBar();

  // Global Settings, Readout Format Popover & Schematic Options Sync
  ['auto', 'si', 'Hz', 'kHz', 'MHz', 'GHz'].forEach(k => {
    const b = document.getElementById(`fu-${k}`);
    if (b) b.classList.toggle('active', state.freqUnitPref === k);
  });
  ['rx', 'magang', 'gb', 'norm'].forEach(k => {
    const b = document.getElementById(`zf-${k}`);
    if (b) b.classList.toggle('active', (state.zFormat || 'rx') === k);
  });
  ['ma', 'db', 'ri'].forEach(k => {
    const b = document.getElementById(`sf-${k}`);
    if (b) b.classList.toggle('active', (state.s11Format || 'ma') === k);
  });
  document.getElementById('set-u-metric').classList.toggle('active', state.unitSystem === 'metric');
  document.getElementById('set-u-imperial').classList.toggle('active', state.unitSystem === 'imperial');
  document.getElementById('set-s-iec').classList.toggle('active', state.schematicStd === 'IEC');
  document.getElementById('set-s-ansi').classList.toggle('active', state.schematicStd === 'ANSI');
  document.getElementById('chk-schem-vals').checked = state.schemShowVals !== false;
  document.getElementById('chk-schem-ports').checked = state.schemShowPorts !== false;
  const chkProbesEl = document.getElementById('chk-schem-probes');
  if (chkProbesEl) chkProbesEl.checked = Boolean(state.showSchemProbes);
  const chkMonoEl = document.getElementById('chk-schem-mono');
  if (chkMonoEl) chkMonoEl.checked = state.colorComponents === false;

  // Auto-collapse Simulation Setup sub-controls when their toggles are OFF
  const swSub = document.getElementById('sweep-sub-controls');
  if (swSub) swSub.classList.toggle('hidden', !state.sweepEnabled);
  const swSpanLbl = document.getElementById('sweep-span-lbl');
  if (swSpanLbl) swSpanLbl.classList.toggle('hidden', !state.sweepEnabled);
  const tMatchCtl = document.getElementById('target-match-controls');
  if (tMatchCtl) tMatchCtl.classList.toggle('hidden', !state.targets.matchEnabled);
  const tQCtl = document.getElementById('target-q-controls');
  if (tQCtl) tQCtl.classList.toggle('hidden', !state.targets.qEnabled);

  // Source Z_S Fixed vs .s1p Mode
  const isS1PSrc = state.sourceMode === 's1p';
  const zsFixBtn = document.getElementById('zs-mode-fixed');
  const zsS1pBtn = document.getElementById('zs-mode-s1p');
  const zsFixWrap = document.getElementById('zs-fixed-wrap');
  const zsS1pWrap = document.getElementById('zs-s1p-wrap');
  if (zsFixBtn) zsFixBtn.classList.toggle('active', !isS1PSrc);
  if (zsS1pBtn) zsS1pBtn.classList.toggle('active', isS1PSrc);
  if (zsFixWrap) zsFixWrap.classList.toggle('hidden', isS1PSrc);
  if (zsS1pWrap) zsS1pWrap.classList.toggle('hidden', !isS1PSrc);
  const zsAdjBtn = document.getElementById('btn-port-adj-ZS');
  if (zsAdjBtn) zsAdjBtn.classList.toggle('hidden', isS1PSrc);

  // Load Z_L Fixed vs .s1p Mode
  const isS1PLoad = state.loadMode === 's1p';
  document.getElementById('zl-mode-fixed').classList.toggle('active', !isS1PLoad);
  document.getElementById('zl-mode-s1p').classList.toggle('active', isS1PLoad);
  document.getElementById('zl-fixed-wrap').classList.toggle('hidden', isS1PLoad);
  document.getElementById('zl-s1p-wrap').classList.toggle('hidden', !isS1PLoad);
  const zlAdjBtn = document.getElementById('btn-port-adj-ZL');
  if (zlAdjBtn) zlAdjBtn.classList.toggle('hidden', isS1PLoad);

  // Drawers
  ['ZL', 'ZS'].forEach(which => {
    const open = Boolean(state.portCfg[which] && state.portCfg[which].adjOpen);
    document.getElementById(`port-adj-${which}`).classList.toggle('hidden', !open);
    document.getElementById(`btn-port-adj-${which}`).classList.toggle('active', open);
  });
  const f0Open = Boolean(state.f0Cfg && state.f0Cfg.adjOpen);
  document.getElementById('f0-adj-drawer').classList.toggle('hidden', !f0Open);
  document.getElementById('btn-f0-adj').classList.toggle('active', f0Open);

  document.getElementById('sweep-adj-drawer').classList.toggle('hidden', !state.sweepEnabled || !state.sweepAdjOpen);
  document.getElementById('btn-sweep-adj').classList.toggle('active', Boolean(state.sweepEnabled && state.sweepAdjOpen));

  syncPanePopoverUI();
}

function syncPortControls() {
  const applyAxis = (sliderId, numId, val, min, max, step) => {
    const sl = document.getElementById(sliderId);
    const nm = document.getElementById(numId);
    sl.min = min;
    sl.max = max;
    sl.step = step;
    sl.value = Math.max(min, Math.min(max, val));
    nm.step = step;
    if (document.activeElement !== nm) nm.value = Math.round(val * 100) / 100;
  };

  const cS = state.portCfg.ZS;
  applyAxis('slider-rs', 'num-rs', state.ZS.re, cS.rMin, cS.rMax, cS.rStep);
  applyAxis('slider-xs', 'num-xs', state.ZS.im, cS.xMin, cS.xMax, cS.xStep);

  const cL = state.portCfg.ZL;
  applyAxis('slider-rl', 'num-rl', state.ZL.re, cL.rMin, cL.rMax, cL.rStep);
  applyAxis('slider-xl', 'num-xl', state.ZL.im, cL.xMin, cL.xMax, cL.xStep);

  ['ZS', 'ZL'].forEach(w => {
    ['rMin', 'rMax', 'rStep', 'xMin', 'xMax', 'xStep'].forEach(k => {
      const el = document.getElementById(`pc-${w}-${k}`);
      if (el && document.activeElement !== el) el.value = state.portCfg[w][k];
    });
  });
}

function syncInputs() {
  const si = isSiFreqMode();
  const selF0U = document.getElementById('sel-f0-unit');
  const lblF0Si = document.getElementById('lbl-f0-si-hz');
  if (selF0U) { selF0U.value = String(state.f0Unit); selF0U.classList.toggle('hidden', si); }
  if (lblF0Si) lblF0Si.classList.toggle('hidden', !si);
  syncF0Controls();
  document.getElementById('inp-z0').value = state.Z0;
  syncPortControls();
  document.getElementById('chk-target-match').checked = state.targets.matchEnabled;
  document.getElementById('sel-target-mode').value = state.targets.matchMode;
  document.getElementById('inp-target-val').value = Math.round(state.targets.matchVal * 100) / 100;
  document.getElementById('chk-target-q').checked = state.targets.qEnabled;
  document.getElementById('inp-target-q').value = state.targets.qVal;
  const refChk = document.getElementById('chk-target-ref');
  const refRe = document.getElementById('inp-target-ref-re');
  const refIm = document.getElementById('inp-target-ref-im');
  if (refChk) refChk.checked = Boolean(state.targets.refEnabled);
  if (refRe) refRe.value = Number.isFinite(state.targets.refRe) ? state.targets.refRe : 50;
  if (refIm) refIm.value = Number.isFinite(state.targets.refIm) ? state.targets.refIm : 0;
  const lzChk = document.getElementById('chk-target-lzones');
  if (lzChk) lzChk.checked = Boolean(state.targets.lMatchZones);
  const lzSel = document.getElementById('sel-target-lzone-mode');
  if (lzSel) {
    lzSel.value = ['yinyang', 'rg', 'both'].includes(state.targets.lMatchZoneMode) ? state.targets.lMatchZoneMode : 'yinyang';
    lzSel.style.opacity = state.targets.lMatchZones ? '1' : '0.6';
  }
  document.getElementById('chk-sweep').checked = state.sweepEnabled;
  const roSwCard = document.getElementById('ro-sweep-card');
  if (roSwCard) roSwCard.classList.toggle('active', Boolean(state.sweepEnabled));
  const inpBw = document.getElementById('inp-bw');
  const selBwU = document.getElementById('sel-bw-unit');
  const lblBwSi = document.getElementById('lbl-bw-si-hz');
  if (inpBw) {
    inpBw.inputMode = si ? 'text' : 'decimal';
    inpBw.title = si ? 'Sweep bandwidth in Hz (e.g. 200e6, 200M)' : '';
    if (document.activeElement !== inpBw) {
      inpBw.value = si ? fmtEngSI(state.bwVal * state.bwUnit) : state.bwVal;
    }
  }
  if (selBwU) { selBwU.value = String(state.bwUnit); selBwU.classList.toggle('hidden', si); }
  if (lblBwSi) lblBwSi.classList.toggle('hidden', !si);
  document.getElementById('inp-sw-pts').value = state.sweepPts;
  syncSweepSpanInputs();
  syncSweepStepField();
  renderBandsList();
  renderTargetRegions();
}

function addTargetRegion(kind = 'target') {
  if (!state.targets) state.targets = {};
  if (!Array.isArray(state.targets.regions)) state.targets.regions = [];
  const { fS, fE } = getSpan();
  const span = Math.max(1e3, fE - fS);
  const isForb = kind === 'forbidden';
  const nVis = getEffectiveSlotCount();
  let firstRect = null;
  for (let i = 0; i < nVis; i++) {
    if (expandedSlotIdx !== null && i !== expandedSlotIdx) continue;
    const cfg = getDisplaySlotConfig(i);
    if (cfg && cfg.kind === 'rect') { firstRect = cfg; break; }
  }
  const hasRect = Boolean(firstRect);
  let metric = 's21';
  if (firstRect && firstRect.rectMetric) {
    const rm = firstRect.rectMetric;
    if (rm === 'gain') metric = 's21';
    else if (rm === 's22') metric = 's22db';
    else if (['s21', 's11db', 'rl', 'vswr', 's22db', 's12db'].includes(rm)) metric = rm;
  }
  let op = 'ge';
  let val = -3;
  if (hasRect) {
    if (metric === 's21' || metric === 's12db') {
      op = 'ge';
      val = isForb ? -20 : -3;
    } else if (metric === 's11db' || metric === 's22db') {
      op = isForb ? 'ge' : 'le';
      val = -10;
    } else if (metric === 'rl') {
      op = isForb ? 'le' : 'ge';
      val = 10;
    } else if (metric === 'vswr') {
      op = isForb ? 'ge' : 'le';
      val = 2;
    }
  } else {
    op = isForb ? 'le' : 'ge';
    val = 10;
  }
  const rFS = isForb ? (fS + span * 0.65) : (fS + span * 0.25);
  const rFE = isForb ? fE : (fS + span * 0.75);
  const fStartMHz = Math.max(0.001, Number((rFS / 1e6).toPrecision(5)));
  const fStopMHz = Math.max(fStartMHz + 0.001, Number((rFE / 1e6).toPrecision(5)));
  const id = Date.now() + Math.floor(Math.random() * 1000);
  state.targets.regions.push({
    id,
    kind: isForb ? 'forbidden' : 'target',
    scope: hasRect ? 'rect' : 'smith',
    metric,
    fStartMHz,
    fStopMHz,
    op,
    val,
    smithType: 'rl',
    enabled: true,
    label: ''
  });
  renderTargetRegions();
  commitHistory(true);
  updateAll(false);
}

function renderTargetRegions() {
  const host = document.getElementById('target-regions-list');
  if (!host) return;
  const regs = Array.isArray(state.targets && state.targets.regions) ? state.targets.regions : [];
  if (!regs.length) {
    host.innerHTML = '';
    return;
  }
  host.innerHTML = regs.map((r, idx) => {
    const isForb = r.kind === 'forbidden';
    const isSmith = r.scope === 'smith';
    const kindCls = isForb ? 'region-badge-forbidden' : 'region-badge-target';
    const kindTxt = isForb ? 'Keep-out' : 'Target';
    const bodyHtml = isSmith
      ? `<select class="rf-select region-sel" data-reg-f="smithType" data-reg-i="${idx}">
          <option value="rl" ${r.smithType === 'rl' ? 'selected' : ''}>RL (dB)</option>
          <option value="vswr" ${r.smithType === 'vswr' ? 'selected' : ''}>VSWR</option>
          <option value="q" ${r.smithType === 'q' ? 'selected' : ''}>Max Q</option>
        </select>
        <span class="mono sub-lbl">${r.smithType === 'rl' ? (isForb ? '≤' : '≥') : (isForb ? '≥' : '≤')}</span>
        <input type="text" inputmode="decimal" class="rf-input rf-num-expr region-val-inp" data-reg-f="val" data-reg-i="${idx}" value="${Number(r.val)}" title="Threshold value" />`
      : `<select class="rf-select region-sel" data-reg-f="metric" data-reg-i="${idx}">
          <option value="s21" ${r.metric === 's21' ? 'selected' : ''}>|S₂₁| (dB)</option>
          <option value="s11db" ${r.metric === 's11db' ? 'selected' : ''}>|S₁₁| (dB)</option>
          <option value="rl" ${r.metric === 'rl' ? 'selected' : ''}>RL (dB)</option>
          <option value="vswr" ${r.metric === 'vswr' ? 'selected' : ''}>VSWR</option>
          <option value="s22db" ${r.metric === 's22db' ? 'selected' : ''}>|S₂₂| (dB)</option>
          <option value="s12db" ${r.metric === 's12db' ? 'selected' : ''}>|S₁₂| (dB)</option>
        </select>
        <select class="rf-select region-sel" data-reg-f="op" data-reg-i="${idx}">
          <option value="ge" ${r.op !== 'le' ? 'selected' : ''}>≥</option>
          <option value="le" ${r.op === 'le' ? 'selected' : ''}>≤</option>
        </select>
        <input type="text" inputmode="decimal" class="rf-input rf-num-expr region-val-inp" data-reg-f="val" data-reg-i="${idx}" value="${Number(r.val)}" title="Threshold value" />
        <span class="mono sub-lbl">MHz:</span>
        <input type="text" inputmode="decimal" class="rf-input rf-num-expr region-val-inp" data-reg-f="fStartMHz" data-reg-i="${idx}" value="${Number(r.fStartMHz)}" title="Start (MHz)" />
        <span class="mono sub-lbl">–</span>
        <input type="text" inputmode="decimal" class="rf-input rf-num-expr region-val-inp" data-reg-f="fStopMHz" data-reg-i="${idx}" value="${Number(r.fStopMHz)}" title="Stop (MHz)" />`;
    return `<div class="region-row ${r.enabled === false ? 'muted' : ''}">
      <div class="region-row-top">
        <input type="checkbox" class="chk-blue" data-reg-f="enabled" data-reg-i="${idx}" ${r.enabled !== false ? 'checked' : ''} title="Enable mask" />
        <button type="button" class="region-kind-btn ${kindCls}" data-reg-act="toggle-kind" data-reg-i="${idx}" title="Toggle Target / Keep-out">${kindTxt}</button>
        <select class="rf-select region-sel" data-reg-f="scope" data-reg-i="${idx}" style="margin-left:auto;" title="Plot target scope">
          <option value="rect" ${!isSmith ? 'selected' : ''}>Rect</option>
          <option value="smith" ${isSmith ? 'selected' : ''}>Smith</option>
        </select>
        <button type="button" class="icon-btn btn-mini btn-del-dark region-del-btn" data-reg-act="del" data-reg-i="${idx}" title="Remove mask">×</button>
      </div>
      <div class="region-row-bot">${bodyHtml}</div>
    </div>`;
  }).join('');

  host.querySelectorAll('[data-reg-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = parseInt(btn.dataset.regI, 10);
      if (!regs[i]) return;
      if (btn.dataset.regAct === 'del') {
        regs.splice(i, 1);
      } else if (btn.dataset.regAct === 'toggle-kind') {
        regs[i].kind = regs[i].kind === 'forbidden' ? 'target' : 'forbidden';
      }
      renderTargetRegions();
      commitHistory(true);
      updateAll(false);
    });
  });

  host.querySelectorAll('[data-reg-f]').forEach(el => {
    const f = el.dataset.regF;
    const i = parseInt(el.dataset.regI, 10);
    const apply = (commit) => {
      const r = regs[i];
      if (!r) return;
      if (f === 'enabled') {
        r.enabled = el.checked;
        renderTargetRegions();
      } else if (f === 'scope') {
        r.scope = el.value === 'smith' ? 'smith' : 'rect';
        if (r.scope === 'smith') {
          if (!['rl', 'vswr', 'q'].includes(r.smithType)) r.smithType = 'rl';
          if (!(Number(r.val) > 0)) r.val = r.smithType === 'rl' ? 10 : 2;
        }
        renderTargetRegions();
      } else if (f === 'smithType') {
        r.smithType = ['rl', 'vswr', 'q'].includes(el.value) ? el.value : 'rl';
        if (r.smithType === 'rl' && Number(r.val) < 3) r.val = 10;
        else if ((r.smithType === 'vswr' || r.smithType === 'q') && Number(r.val) > 6) r.val = 2;
        renderTargetRegions();
      } else if (f === 'metric' || f === 'op') {
        r[f] = el.value;
      } else {
        const ev = evalMathExpr(el.value);
        if (!ev.ok) return;
        if ((f === 'fStartMHz' || f === 'fStopMHz') && ev.value <= 0) return;
        r[f] = ev.value;
      }
      commitHistory(commit);
      updateAll(false);
    };
    el.addEventListener('change', () => apply(true));
    if (el.tagName === 'INPUT' && el.type === 'text') {
      el.addEventListener('input', () => apply(false));
    }
  });
}

function syncSweepSpanInputs(skipFields = false) {
  const si = isSiFreqMode();
  const spanMode = state.sweepInputMode === 'span';
  const swmBw = document.getElementById('swm-bw');
  const swmSpan = document.getElementById('swm-span');
  if (swmBw) swmBw.classList.toggle('active', !spanMode);
  if (swmSpan) swmSpan.classList.toggle('active', spanMode);
  const bwRow = document.getElementById('sweep-bw-row');
  const spRow = document.getElementById('sweep-span-row');
  if (bwRow) bwRow.classList.toggle('hidden', spanMode);
  if (spRow) spRow.classList.toggle('hidden', !spanMode);
  const selU = document.getElementById('sel-sw-span-unit');
  const lblSpanSi = document.getElementById('lbl-span-si-hz');
  if (selU) selU.classList.toggle('hidden', si);
  if (lblSpanSi) lblSpanSi.classList.toggle('hidden', !si);
  const iS = document.getElementById('inp-sw-fstart');
  const iE = document.getElementById('inp-sw-fstop');
  if (iS) iS.inputMode = si ? 'text' : 'decimal';
  if (iE) iE.inputMode = si ? 'text' : 'decimal';
  if (!spanMode || skipFields) return;
  const { fS, fE } = getSpan();
  if (selU && !selU._userSet) selU.value = String(state.bwUnit);
  const div = parseFloat(selU ? selU.value : state.bwUnit) || state.bwUnit;
  if (iS && document.activeElement !== iS) iS.value = si ? fmtEngSI(fS) : Number((fS / div).toPrecision(6));
  if (iE && document.activeElement !== iE) iE.value = si ? fmtEngSI(fE) : Number((fE / div).toPrecision(6));
}

function applySpanFromFields(strict = false) {
  const si = isSiFreqMode();
  const selU = document.getElementById('sel-sw-span-unit');
  const iS = document.getElementById('inp-sw-fstart');
  const iE = document.getElementById('inp-sw-fstop');
  if (!selU || !iS || !iE) return false;
  const div = si ? 1 : (parseFloat(selU.value) || 1e6);
  const evA = parseFreqExpr(iS.value, div);
  const evB = parseFreqExpr(iE.value, div);
  if (!evA.ok || !(evA.hz > 0)) {
    if (strict) {
      const { fS } = getSpan();
      iS.value = si ? fmtEngSI(fS) : String(Number((fS / div).toPrecision(6)));
      flashInvalidInput(iS, `Start frequency: ${evA.ok ? 'must be > 0' : evA.error}`);
    }
    return false;
  }
  if (!evB.ok || !(evB.hz > evA.hz)) {
    if (strict) {
      const { fE } = getSpan();
      iE.value = si ? fmtEngSI(fE) : String(Number((fE / div).toPrecision(6)));
      flashInvalidInput(iE, evB.ok ? 'Stop frequency must be greater than Start' : `Stop frequency: ${evB.error}`);
    }
    return false;
  }
  const fa = evA.hz, fb = evB.hz;
  state.f0Val = Number((((fa + fb) / 2) / state.f0Unit).toPrecision(8));
  if (!si) state.bwUnit = div;
  state.bwVal = Number(((fb - fa) / (state.bwUnit || 1)).toPrecision(8));
  if (strict) {
    iS.classList.remove('input-invalid');
    iE.classList.remove('input-invalid');
    iS.value = si ? fmtEngSI(fa) : String(Number((fa / div).toPrecision(6)));
    iE.value = si ? fmtEngSI(fb) : String(Number((fb / div).toPrecision(6)));
  }
  return true;
}
['inp-sw-fstart', 'inp-sw-fstop'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  let skipChg = false;
  el.addEventListener('input', () => {
    if (!applySpanFromFields(false)) return;
    el.classList.remove('input-invalid');
    syncInputs();
    syncSweepSpanInputs(true);
    commitHistory(false);
    updateAll(false);
  });
  const onStrictSpan = () => {
    if (!applySpanFromFields(true)) return;
    syncInputs();
    syncSweepSpanInputs(true);
    commitHistory(true);
    updateAll(false);
  };
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); skipChg = true; onStrictSpan(); }
  });
  el.addEventListener('change', () => {
    if (skipChg) { skipChg = false; return; }
    onStrictSpan();
  });
});
document.getElementById('sel-sw-span-unit').addEventListener('change', (e) => {
  e.target._userSet = true;
  syncSweepSpanInputs();
});
[['swm-bw', 'bw'], ['swm-span', 'span']].forEach(([id, m]) => {
  document.getElementById(id).addEventListener('click', () => {
    state.sweepInputMode = m;
    document.getElementById('sel-sw-span-unit')._userSet = false;
    syncSweepSpanInputs();
    commitHistory(true);
  });
});

// ==================== COMPONENT CALLBACKS & TYPE SWITCHER ====================
const ADV_ONLY_COMP_TYPES = new Set([
  'seriesSubgroup', 'shuntSubgroup', 'qwave',
  'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub',
  'transformer', 'mutualL', 'amp'
]);

const SWITCH_ITEMS = [
  ['serR', COMP_LABELS.serR],
  ['serL', COMP_LABELS.serL],
  ['serC', COMP_LABELS.serC],
  ['seriesSubgroup', 'Series Subgroup'],
  ['parR', COMP_LABELS.parR],
  ['parL', COMP_LABELS.parL],
  ['parC', COMP_LABELS.parC],
  ['shuntSubgroup', 'Shunt Subgroup'],
  ['seriesTL', COMP_LABELS.seriesTL],
  ['qwave', COMP_LABELS.qwave],
  ['openShuntStub', COMP_LABELS.openShuntStub],
  ['shortShuntStub', COMP_LABELS.shortShuntStub],
  ['openSeriesStub', COMP_LABELS.openSeriesStub],
  ['shortSeriesStub', COMP_LABELS.shortSeriesStub],
  ['transformer', COMP_LABELS.transformer],
  ['mutualL', COMP_LABELS.mutualL],
  ['atten', COMP_LABELS.atten],
  ['amp', COMP_LABELS.amp],
  ['touchstone', COMP_LABELS.touchstone]
];

function scrollCardIntoView(cardEl) {
  if (!cardEl) return;
  const pane = document.getElementById('control-pane');
  if (!pane) return;
  if (!isLand()) {
    const paneRect = pane.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const targetTop = Math.max(0, pane.scrollTop + (cardRect.top - paneRect.top) - 8);
    pane.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    const paneRect = pane.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    if (cardRect.top < paneRect.top + 6 || cardRect.bottom > paneRect.bottom - 6) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

const compCallbacks = {
  onSelect: (id) => {
    let selectedId = null;
    state.selectedProbeIdx = null;
    if (state.selectedCompId === id) {
      state.selectedCompId = null;
      state.selectedElemId = null;
    } else {
      state.selectedCompId = id;
      selectedId = id;
      const c = getComps().find(x => x.id === id);
      state.selectedElemId = (c && c.type === 'subgroup') ? (c.selectedElemId || (c.elements[0] && c.elements[0].id) || null) : null;
    }
    updateAll(true);
    if (selectedId !== null) {
      requestAnimationFrame(() => scrollCardIntoView(document.getElementById(`card-${selectedId}`)));
    }
  },
  onActivateComp: (id) => {
    if (state.selectedCompId === id && state.selectedProbeIdx === null) return;
    state.selectedCompId = id;
    state.selectedProbeIdx = null;
    const c = getComps().find(x => x.id === id);
    state.selectedElemId = (c && c.type === 'subgroup')
      ? (c.selectedElemId || (c.elements[0] && c.elements[0].id) || null)
      : null;
    document.querySelectorAll('#component-list .comp-card').forEach(el => {
      el.classList.toggle('selected', parseInt(el.dataset.compId, 10) === id);
    });
    updateAll(false);
  },
  onUpdateComp: (id, k, v, rebuild, skipHistory = false) => {
    const c = getComps().find(x => x.id === id);
    if (!c) return null;
    c[k] = v;
    if (!skipHistory) commitHistory(Boolean(rebuild));
    updateAll(Boolean(rebuild));
    return c;
  },
  onPushHistory: (imm) => commitHistory(imm),
  onToggleDrawer: (id, k) => {
    const c = getComps().find(x => x.id === id);
    if (!c) return;
    c[k] = c[k] === false ? true : !c[k];
    updateAll(true);
  },
  onToggleComp: (id) => {
    const c = getComps().find(x => x.id === id);
    if (!c) return;
    c.enabled = !c.enabled;
    commitHistory(true);
    updateAll(true);
  },
  onDeleteComp: (id) => {
    const comps = getComps();
    const idx = comps.findIndex(x => x.id === id);
    if (idx !== -1) comps.splice(idx, 1);
    if (state.selectedCompId === id) {
      state.selectedCompId = null;
      state.selectedElemId = null;
    }
    state.selectedProbeIdx = null;
    commitHistory(true);
    updateAll(true);
  },
  onNudgeComp: (id, k, dir, sk, rebuild = true) => {
    const meta = getCircuitMeta(state.activeCircuit);
    if (meta && meta.locked) { showToast('Circuit is locked — click 🔒 to unlock'); return; }
    const c = getComps().find(x => x.id === id);
    if (!c) return;
    const isDelta = Boolean(meta && meta.deltaMode && !state._ignoreParasitics);
    const step = c[sk] || 0.1;
    const esSnap = (!isDelta && !state._ignoreParasitics && k === 'val' && state.eSeriesSnap && state.eSeriesSnap !== 'off' && isESeriesCompType(c.type))
      ? state.eSeriesSnap
      : null;
    c[k] = esSnap
      ? Math.max(0.0001, stepESeries(c[k], esSnap, dir))
      : Math.max(0.0001, Math.round((c[k] + dir * step) * 1e6) / 1e6);
    const cardEl = document.getElementById(`card-${id}`);
    if (cardEl && !rebuild) {
      const disp = isDelta ? (c[k] - (Number.isFinite(c.baseVal) ? c.baseVal : c[k])) : c[k];
      const numEl = cardEl.querySelector('.comp-val-num');
      const rngEl = cardEl.querySelector('.comp-val-range');
      if (numEl) numEl.value = esSnap ? fmtESeriesVal(disp, esSnap) : fmtStepVal(disp, step);
      if (rngEl) {
        if (rngEl.dataset.esGrid === '1' && Array.isArray(rngEl._esGrid)) {
          rngEl.value = String(findNearestESeriesIdx(rngEl._esGrid, c[k]));
        } else {
          rngEl.value = Math.max(parseFloat(rngEl.min), Math.min(parseFloat(rngEl.max), disp));
        }
      }
    }
    if (rebuild) commitHistory(true);
    updateAll(Boolean(rebuild));
  },
  onOpenColorPop: (e, id) => {
    e.stopPropagation();
    document.getElementById('type-popover').classList.add('hidden');
    colorId = id;
    const c = getComps().find(x => x.id === id);
    const curCol = c ? c.color : '#5ea2ff';
    const pop = document.getElementById('color-popover');
    const swatchesEl = document.getElementById('color-swatches');
    swatchesEl.innerHTML = SWATCHES.map(col =>
      `<button class="color-swatch-btn" data-swatch="${col}" style="background:${col};"></button>`
    ).join('');
    swatchesEl.querySelectorAll('[data-swatch]').forEach(btn => {
      btn.addEventListener('click', () => setCompCol(btn.dataset.swatch));
    });
    document.getElementById('color-hex-inp').value = curCol;
    document.getElementById('color-hex-preview').style.background = curCol;
    const r = e.currentTarget.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 218, r.left)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - 135, r.bottom + 6)) + 'px';
    pop.classList.remove('hidden');
  },
  onOpenTypePop: (e, id) => {
    e.stopPropagation();
    document.getElementById('color-popover').classList.add('hidden');
    switchTypeId = id;
    const c = getComps().find(x => x.id === id);
    if (!c) return;
    const curKey = c.type === 'subgroup' ? (c.mount === 'series' ? 'seriesSubgroup' : 'shuntSubgroup') : c.type;
    const pop = document.getElementById('type-popover');
    const grid = document.getElementById('type-pop-grid');
    const isIEC = state.schematicStd === 'IEC';
    const isAdv = getEffectiveUiMode() === 'advanced';
    const items = SWITCH_ITEMS.filter(([t]) => isAdv || !ADV_ONLY_COMP_TYPES.has(t) || curKey === t);
    grid.innerHTML = items.map(([t, lbl]) =>
      `<button class="type-pop-btn ${curKey === t ? 'active' : ''}" data-new-type="${t}" title="${escHtml(lbl)}">${buildMiniCompIcon(t, isIEC)}</button>`
    ).join('');
    grid.querySelectorAll('[data-new-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        const comps = getComps();
        const idx = comps.findIndex(x => x.id === switchTypeId);
        if (idx !== -1) {
          comps[idx] = convertCompType(comps[idx], btn.dataset.newType);
          commitHistory(true);
          updateAll(true);
        }
        pop.classList.add('hidden');
      });
    });
    pop.classList.remove('hidden');
    const r = e.currentTarget.getBoundingClientRect();
    const pw = pop.offsetWidth || 268;
    const ph = pop.offsetHeight || 240;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - ph - 8, r.bottom + 6)) + 'px';
  },
  onOpenTSInfo: openTouchstoneInfoModal,
  onOpenInfo: (k) => openInfoModal(k),
  onReorder: () => {
    state.selectedProbeIdx = null;
    commitHistory(true);
    updateAll(true);
  },
  onShowToast: showToast,
  onUpdateAll: (rebuild) => updateAll(rebuild),
  onDropFileOnComp: (id, file) => {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const chk = parseTouchstoneFile(file.name, rd.result);
      if (!chk.ok) {
        showToast(chk.error);
        return;
      }
      const parsed = chk.parsed;
      const comps = getComps();
      const idx = comps.findIndex(x => x.id === id);
      if (idx === -1) return;
      const target = comps[idx];
      if (target.type === 'touchstone') {
        target.fileName = file.name;
        target.tsData = parsed;
        target.flipped = false;
        if (parsed.ports === 1 && !target.s1pMode) target.s1pMode = 'series';
        state.selectedCompId = target.id;
        commitHistory(true);
        updateAll(true);
        if (parsed.rawPorts > 2) {
          openSnpPortModal(parsed, file.name, (ext) => {
            target.tsData = ext;
            target.flipped = false;
            commitHistory(true);
            updateAll(true);
            showToast(`Loaded ${file.name} (P${ext.selectedPortA}${ext.ports === 2 ? `–P${ext.selectedPortB}` : ' 1P'})`);
          });
        } else {
          showToast(`Loaded ${file.name}`);
        }
      } else {
        const tsComp = convertCompType(target, 'touchstone');
        tsComp.fileName = file.name;
        tsComp.tsData = parsed;
        tsComp.flipped = false;
        if (parsed.ports === 1) {
          tsComp.s1pMode = target.type.startsWith('par') || target.mount === 'shunt' ? 'shunt' : 'series';
        }
        comps[idx] = tsComp;
        state.selectedCompId = tsComp.id;
        state.selectedElemId = null;
        commitHistory(true);
        updateAll(true);
        if (parsed.rawPorts > 2) {
          openSnpPortModal(parsed, file.name, (ext) => {
            tsComp.tsData = ext;
            tsComp.flipped = false;
            commitHistory(true);
            updateAll(true);
            showToast(`Replaced with ${file.name} (P${ext.selectedPortA}${ext.ports === 2 ? `–P${ext.selectedPortB}` : ' 1P'})`);
          });
        } else {
          showToast(`Replaced with ${file.name} (Ctrl+Z to undo)`);
        }
      }
    };
    rd.readAsText(file);
  },
  onOpenSnpPortPicker: (id) => {
    const comp = getComps().find(x => x.id === id);
    if (!comp || !comp.tsData || !(comp.tsData.rawPorts > 2)) return;
    openSnpPortModal(comp.tsData, comp.fileName || 'Touchstone', (ext) => {
      comp.tsData = ext;
      comp.flipped = false;
      if (ext.ports === 1 && !comp.s1pMode) comp.s1pMode = 'series';
      commitHistory(true);
      updateAll(true);
      showToast(`Using P${ext.selectedPortA}${ext.ports === 2 ? `–P${ext.selectedPortB}` : ' (1-Port)'} from ${comp.fileName || 'file'}`);
    });
  }
};

function syncSnpPortModalMode(mode) {
  const is1P = mode === 1;
  const b2 = document.getElementById('snp-mode-2p');
  const b1 = document.getElementById('snp-mode-1p');
  const p2Wrap = document.getElementById('snp-p2-wrap');
  if (b2) b2.classList.toggle('active', !is1P);
  if (b1) b1.classList.toggle('active', is1P);
  if (p2Wrap) p2Wrap.classList.toggle('hidden', is1P);
  if (snpPortPickerCtx) snpPortPickerCtx.mode = is1P ? 1 : 2;
}

function openSnpPortModal(tsData, fileName, onApply) {
  const nPorts = (tsData && tsData.rawPorts) || 0;
  if (!(nPorts > 2)) return;
  const fileEl = document.getElementById('snp-ports-file');
  const p1El = document.getElementById('sel-snp-p1');
  const p2El = document.getElementById('sel-snp-p2');
  if (!p1El || !p2El) return;
  if (fileEl) fileEl.textContent = `${fileName || 'Touchstone'} (${nPorts}-port)`;
  const opts = Array.from({ length: nPorts }, (_, i) => `<option value="${i + 1}">Port ${i + 1}</option>`).join('');
  p1El.innerHTML = opts;
  p2El.innerHTML = opts;
  const curA = Math.max(1, Math.min(nPorts, tsData.selectedPortA || 1));
  const curMode = tsData.ports === 1 ? 1 : 2;
  let curB = Math.max(1, Math.min(nPorts, tsData.selectedPortB || 2));
  if (curB === curA) curB = curA === 1 ? 2 : 1;
  p1El.value = String(curA);
  p2El.value = String(curB);
  snpPortPickerCtx = { tsData, fileName, onApply, mode: curMode };
  syncSnpPortModalMode(curMode);
  openModal('modal-snp-ports');
}

function setCompCol(col) {
  const c = getComps().find(x => x.id === colorId);
  if (c) {
    c.color = col;
    commitHistory(true);
    updateAll(true);
  }
  document.getElementById('color-popover').classList.add('hidden');
}

// ==================== INSPECT WORKSPACE TOUCHSTONE LOADER & GRID CALLBACKS ====================

function autoConfigSweepFromTS(parsed, fileName, forceZ0 = true) {
  const z0 = Number.isFinite(parsed.rRef) && parsed.rRef > 0 ? parsed.rRef : 50;
  const fMin = Math.max(1e-3, parsed.fMin || 1e6);
  const fMax = Math.max(fMin + 1e-3, parsed.fMax || fMin * 2);
  const fMid = (fMin + fMax) / 2;
  const span = Math.max(1e-3, fMax - fMin);

  if (forceZ0) {
    state.Z0 = z0;
    state.ZS = { re: z0, im: 0 };
    state.ZL = { re: z0, im: 0 };
    state.sourceMode = 'fixed';
    state.sourceS1P = null;
    syncActivePortsToCircuit();
  }

  const fUnit = chooseNiceFreqUnit(fMid);
  state.f0Unit = fUnit;
  state.f0Val = Number((fMid / fUnit).toPrecision(10));
  const fMinU = Math.max(1e-6, Number((fMin / fUnit).toPrecision(6)));
  const fMaxU = Math.max(fMinU + 1e-6, Number((fMax / fUnit).toPrecision(6)));
  const niceStep = Number(((fMaxU - fMinU) / 100).toPrecision(2)) || defaultF0CfgForUnit(fUnit).step;
  state.f0Cfg = { min: fMinU, max: fMaxU, step: Math.max(1e-6, niceStep), adjOpen: false };

  const bwUnit = chooseNiceFreqUnit(span);
  state.bwUnit = bwUnit;
  state.bwVal = Number((span / bwUnit).toPrecision(10));
  state.sweepEnabled = true;
  state.sweepPts = Math.max(11, Math.min(10001, parsed.data.length));
  if (!state.fsTitle.trim() && fileName) {
    state.fsTitle = fileName;
  }
  return { z0, fMid };
}

function addParsedTouchstoneToInspect(fileName, parsed, replaceSlotKey = null) {
  const wasEmpty = !hasAnyCircuitContent();
  let targetKey = replaceSlotKey;

  if (!targetKey) {
    const keys = getCircuitKeys();
    const emptyExisting = keys.find(k => !(getComps(k) || []).some(c => c.type === 'touchstone' && c.tsData));
    if (emptyExisting) {
      targetKey = emptyExisting;
    } else {
      const maxC = getMaxCircuitsForMode();
      if (keys.length >= maxC) {
        showToast(isPhoneUI() ? 'Mobile mode supports up to 3 files (use Desktop/Advanced in Settings for up to 12)' : 'Maximum 12 Touchstone files reached in Inspector');
        return null;
      }
      targetKey = addCircuit(fileName, []);
      if (!targetKey) {
        showToast('Maximum 12 Touchstone files reached in Inspector');
        return null;
      }
    }
  }

  const tsComp = createComp('touchstone');
  tsComp.fileName = fileName;
  tsComp.tsData = parsed;
  tsComp.flipped = false;
  if (parsed.ports === 1) tsComp.s1pMode = 'load';

  state.circuits[targetKey] = [tsComp];
  const meta = getCircuitMeta(targetKey);
  meta.name = fileName;
  meta.visible = true;
  setActiveCircuit(targetKey);

  const populatedComps = getCircuitKeys()
    .map(k => (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData))
    .filter(Boolean);
  if (wasEmpty || populatedComps.length <= 1) {
    autoConfigSweepFromTS(parsed, fileName, true);
  } else {
    let fLo = Infinity;
    let fHi = -Infinity;
    let maxPts = state.sweepPts || 201;
    for (const c of populatedComps) {
      const td = c.tsData;
      if (Number.isFinite(td.fMin) && td.fMin < fLo) fLo = td.fMin;
      if (Number.isFinite(td.fMax) && td.fMax > fHi) fHi = td.fMax;
      if (Array.isArray(td.data) && td.data.length > maxPts) maxPts = td.data.length;
    }
    if (Number.isFinite(fLo) && Number.isFinite(fHi) && fHi > fLo) {
      const fMid = (fLo + fHi) / 2;
      const span = Math.max(1e-3, fHi - fLo);
      const fUnit = chooseNiceFreqUnit(fMid);
      const bwUnit = chooseNiceFreqUnit(span);
      state.f0Unit = fUnit;
      state.f0Val = Number((fMid / fUnit).toPrecision(10));
      const fMinU = Math.max(1e-6, Number((fLo / fUnit).toPrecision(6)));
      const fMaxU = Math.max(fMinU + 1e-6, Number((fHi / fUnit).toPrecision(6)));
      const niceStep = Number(((fMaxU - fMinU) / 100).toPrecision(2)) || defaultF0CfgForUnit(fUnit).step;
      state.f0Cfg = { min: fMinU, max: fMaxU, step: Math.max(1e-6, niceStep), adjOpen: false };
      state.bwUnit = bwUnit;
      state.bwVal = Number((span / bwUnit).toPrecision(10));
      state.sweepEnabled = true;
      state.sweepPts = Math.max(11, Math.min(10001, maxPts));
    }
  }
  return targetKey;
}

function loadTouchstoneFilesInInspect(fileList, replaceSlotKey = null) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  let loadedCount = 0;
  let lastKey = null;
  let lastName = '';
  let lastMeta = null;
  let lastError = '';
  let hitCap = false;
  let pending = files.length;

  files.forEach((file, idx) => {
    const rd = new FileReader();
    rd.onload = () => {
      const chk = parseTouchstoneFile(file.name, rd.result);
      if (chk.ok) {
        const parsed = chk.parsed;
        const key = addParsedTouchstoneToInspect(file.name, parsed, idx === 0 ? replaceSlotKey : null);
        if (key) {
          loadedCount++;
          lastKey = key;
          lastName = file.name;
          lastMeta = parsed;
        } else {
          hitCap = true;
        }
      } else {
        lastError = chk.error;
      }
      pending--;
      if (pending === 0) {
        if (loadedCount > 0) {
          resetAllZoom();
          syncInputs();
          commitHistory(true);
          updateAll(true);
          setTimeout(resizeAll, 25);
          if (loadedCount === 1 && lastMeta) {
            if (lastMeta.rawPorts > 2 && lastKey) {
              openSnpPortModal(lastMeta, lastName, (ext) => {
                const c = (getComps(lastKey) || []).find(x => x.type === 'touchstone' && x.tsData);
                if (!c) return;
                c.tsData = ext;
                c.flipped = false;
                if (ext.ports === 1) c.s1pMode = 'load';
                commitHistory(true);
                updateAll(true);
                showToast(`Loaded ${lastName} (P${ext.selectedPortA}${ext.ports === 2 ? `–P${ext.selectedPortB}` : ' 1P'})`);
              });
            } else {
              showToast(`Loaded ${lastName} (${lastMeta.ports}-port, ${lastMeta.data.length} pts, Z₀ = ${lastMeta.rRef}\u00A0Ω)`);
            }
          } else {
            showToast(`Loaded ${loadedCount} Touchstone files`);
          }
        } else if (!hitCap) {
          showToast(lastError || 'Unsupported file — only Touchstone (SnP) files are supported');
        }
      }
    };
    rd.readAsText(file);
  });
}

function openInspectFilePicker() {
  const inp = document.getElementById('inp-quick-snp');
  if (inp) {
    inp.value = '';
    inp.click();
  }
}

let tsTableState = { key: null, fmt: 'RI' };

function fmtTsPair(c, fmt) {
  if (!c) return '—';
  const fNum = (v, d = 4) => `${v < -1e-9 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
  if (fmt === 'MA') {
    const m = C.abs(c);
    const ang = (C.arg(c) * 180) / Math.PI;
    return `${m.toFixed(4)} ∠${fNum(ang, 1)}°`;
  }
  if (fmt === 'DB') {
    const m = C.abs(c);
    const db = m < 1e-9 ? -180 : 20 * Math.log10(m);
    const ang = (C.arg(c) * 180) / Math.PI;
    return `${fNum(db, 2)}\u00A0dB ∠${fNum(ang, 1)}°`;
  }
  const imSign = c.im < 0 ? '−' : '+';
  return `${fNum(c.re, 4)} ${imSign} j${Math.abs(c.im).toFixed(4)}`;
}

function renderTouchstoneTableModal() {
  const k = tsTableState.key;
  const fmt = tsTableState.fmt || 'RI';
  const comp = k && (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
  const titleEl = document.getElementById('ts-table-title');
  const metaEl = document.getElementById('ts-table-meta');
  const wrapEl = document.getElementById('ts-table-wrap');
  if (!comp || !comp.tsData || !wrapEl) return;

  const ts = comp.tsData;
  const rows = ts.data || [];
  const is2P = ts.ports === 2;
  const isFlipped = is2P && Boolean(comp.flipped);
  if (titleEl) titleEl.textContent = `${comp.customName || comp.fileName || `Slot ${k}`} — Raw Data`;
  if (metaEl) metaEl.textContent = `${is2P ? '2-Port (.s2p)' : '1-Port (.s1p)'}${isFlipped ? ' · Flipped P2⇄P1' : ''} · ${rows.length} pts · Z₀ = ${ts.rRef || 50}\u00A0Ω · ${fmtFreqSpan(ts.fMin, ts.fMax, state.freqUnitPref)}`;

  document.querySelectorAll('[data-ts-tbl-fmt]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tsTblFmt === fmt);
  });

  const headCells = is2P
    ? '<th>Frequency</th><th>S₁₁</th><th>S₂₁</th><th>S₁₂</th><th>S₂₂</th>'
    : '<th>Frequency</th><th>S₁₁</th>';

  const bodyHtml = rows.map(pt => {
    const fStr = fmtFreq(pt.f, state.freqUnitPref);
    if (is2P) {
      const s11 = isFlipped ? pt.s22 : pt.s11;
      const s21 = isFlipped ? pt.s12 : pt.s21;
      const s12 = isFlipped ? pt.s21 : pt.s12;
      const s22 = isFlipped ? pt.s11 : pt.s22;
      return `<tr><td>${escHtml(fStr)}</td><td>${escHtml(fmtTsPair(s11, fmt))}</td><td>${escHtml(fmtTsPair(s21, fmt))}</td><td>${escHtml(fmtTsPair(s12, fmt))}</td><td>${escHtml(fmtTsPair(s22, fmt))}</td></tr>`;
    }
    return `<tr><td>${escHtml(fStr)}</td><td>${escHtml(fmtTsPair(pt.s11, fmt))}</td></tr>`;
  }).join('');

  wrapEl.innerHTML = `<table class="ts-data-table mono"><thead><tr>${headCells}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
}

function openTouchstoneTableModal(k) {
  const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
  if (!comp || !comp.tsData) {
    showToast('No Touchstone data loaded');
    return;
  }
  tsTableState.key = k;
  renderTouchstoneTableModal();
  openModal('modal-ts-table');
}

const inspectCallbacks = {
  onSelectCircuit: (k) => {
    if (state.activeCircuit !== k) {
      setActiveCircuit(k);
      syncInputs();
      commitHistory(true);
      updateAll(true);
    }
  },
  onToggleVisible: (k) => {
    const meta = getCircuitMeta(k);
    meta.visible = meta.visible === false;
    commitHistory(true);
    updateAll(true);
  },
  onDeleteCircuit: (k) => {
    deleteCircuit(k);
    syncInputs();
    commitHistory(true);
    updateAll(true);
    showToast(`Removed Slot ${k}`);
  },
  onLoadFileIntoSlot: (k, file) => {
    loadTouchstoneFilesInInspect([file], k);
  },
  onOpenNewFile: () => {
    openInspectFilePicker();
  },
  onLoadSample: (kind) => {
    const gen = kind === 's1p'
      ? generateSampleS1P()
      : (kind === 'lna' ? generateSampleActiveS2P() : generateSampleS2P());
    const name = gen.fileName || gen.name;
    const parsed = gen.parsed || parseTouchstone(gen.text);
    if (!parsed) return;
    const key = addParsedTouchstoneToInspect(name, parsed, null);
    if (!key) return;
    resetAllZoom();
    syncInputs();
    commitHistory(true);
    updateAll(true);
    setTimeout(resizeAll, 25);
    showToast(`Loaded ${name} into Slot ${key}`);
  },
  onSendToLab: (k) => {
    const res = transferCircuitToLab(k, null, getMaxCircuitsForMode());
    if (!res) {
      showToast('No Touchstone data in this slot');
      return;
    }
    commitHistory(true);
    showToast(`Sent ${res.fileName} to Lab (Circuit ${res.destKey})`);
  },
  onOpenTSInfoByKey: (k) => {
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
    if (!comp || !comp.tsData) {
      showToast('No Touchstone data loaded');
      return;
    }
    showTouchstoneMeta(comp.customName || comp.fileName || `Slot ${k}`, comp.fileName, comp.customName, comp.tsData);
  },
  onOpenTSTableByKey: (k) => {
    openTouchstoneTableModal(k);
  },
  onFlipTouchstone: (k) => {
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData && c.tsData.ports === 2);
    if (!comp) return;
    comp.flipped = !comp.flipped;
    commitHistory(true);
    updateAll(true);
    showToast(comp.flipped ? `Slot ${k}: Ports flipped (P2 ⇄ P1)` : `Slot ${k}: Ports restored (P1 → P2)`);
  },
  onRenameCircuit: (k, newName) => {
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone');
    const clean = (newName || '').trim();
    if (comp) comp.customName = clean;
    const meta = getCircuitMeta(k);
    meta.name = clean || (comp && comp.fileName) || `Circuit ${k}`;
    commitHistory(true);
    updateAll(false);
  },
  onReorderCircuit: (fromKey, toKey) => {
    if (reorderCircuitOrder(fromKey, toKey)) {
      syncInputs();
      commitHistory(true);
      updateAll(true);
    }
  },
  onCycleColor: (k) => {
    const meta = getCircuitMeta(k);
    if (!meta) return;
    const cur = String(meta.color || '').toLowerCase();
    const idx = SWATCHES.findIndex(sw => String(sw).toLowerCase() === cur);
    meta.color = SWATCHES[(idx + 1) % SWATCHES.length];
    commitHistory(true);
    updateAll(true);
  },
  onExportTS: (k) => openExportTSModal(k),
  onOpenInspectPorts: (k) => {
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
    if (!comp || !comp.tsData || !(comp.tsData.rawPorts > 2)) return;
    openSnpPortModal(comp.tsData, comp.customName || comp.fileName || `Slot ${k}`, (ext) => {
      comp.tsData = ext;
      comp.flipped = false;
      if (ext.ports === 1) comp.s1pMode = 'load';
      commitHistory(true);
      updateAll(true);
      showToast(`Slot ${k}: Using P${ext.selectedPortA}${ext.ports === 2 ? `–P${ext.selectedPortB}` : ' (1-Port)'}`);
    });
  },
  onUpdateInspectPortExt: (k, pIdx, val, commit) => {
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
    if (!comp) return;
    if (pIdx === 'patch' && val && typeof val === 'object') {
      Object.assign(comp, val);
    } else {
      const pKey = pIdx === 2 ? 'portExt2Ps' : 'portExt1Ps';
      comp[pKey] = Number(val) || 0;
    }
    if (commit) {
      commitHistory(true);
      updateAll(true);
    } else {
      updateAll(false);
    }
  },
  onShowToast: showToast
};

// ==================== MAIN RENDER LOOP ====================
function updateAll(rebuildList = false, fastMarkerOnly = false) {
  clampAllMarkersToSweep();
  const fHz = getFreqHz();
  const compsAct = getComps();
  const netA = computeNet(compsAct, state, fHz, 72, interpTS);
  if (Number.isInteger(state.selectedProbeIdx)) {
    if (!netA.wireNodes || state.selectedProbeIdx < 0 || state.selectedProbeIdx >= netA.wireNodes.length) {
      state.selectedProbeIdx = null;
    }
  }
  const scAct = getSlotComps({ source: 'active' });
  const firstOv = scAct.overlays && scAct.overlays.length ? scAct.overlays[0] : null;
  const netOv = firstOv ? computeNet(firstOv.comps, firstOv.portState || state, fHz, 72, interpTS) : null;

  if (!fastMarkerOnly) syncUIStates();

  const cacheNet = {
    [`act_${state.activeCircuit}`]: netA,
    [state.activeCircuit]: netA
  };
  if (firstOv && netOv) {
    cacheNet[`sec_${firstOv.key}`] = netOv;
    cacheNet[firstOv.key] = netOv;
  }

  const n = getEffectiveSlotCount();
  for (let i = 0; i < n; i++) {
    if (expandedSlotIdx !== null && i !== expandedSlotIdx) continue;
    renderSlot(slotRuntime[i], fHz, cacheNet);
  }

  if (!fastMarkerOnly) {
    updateReadouts(netA, netOv, firstOv ? firstOv.key : null, firstOv ? firstOv.meta : null, firstOv ? firstOv.portState : null);
  }
  renderMarkerBar(fastMarkerOnly);

  if (!fastMarkerOnly) {
    if (state.activeWorkspace === 'inspect') {
      if (rebuildList) renderInspectGrid({ ...inspectCallbacks, maxCircuits: getMaxCircuitsForMode() });
    } else if (state.activeWorkspace === 'generate') {
      const schemHost = document.getElementById('schematic-svg-host');
      if (schemHost) schemHost.innerHTML = buildSchematicSVG(false, getEffectiveTheme());
      applyPaneSizeVars();
    } else {
      const schemHost = document.getElementById('schematic-svg-host');
      if (schemHost) schemHost.innerHTML = buildSchematicSVG(false, getEffectiveTheme());
      applyPaneSizeVars();
      if (rebuildList) renderCompList(compCallbacks);
    }
  }
  if (!document.getElementById('fs-overlay').classList.contains('hidden')) renderFullscreen();
}

// ==================== SCHEMATIC CLICK DELEGATION (PROBES, COMPONENTS & CLICK-OUTSIDE DESELECT) ====================
function focusPortInSetup(which) {
  if (state.activeWorkspace === 'generate') return;
  if (!state.setupOpen.ports) {
    state.setupOpen.ports = true;
    document.getElementById('body-ports').classList.remove('hidden');
    document.getElementById('chev-ports').style.transform = 'rotate(90deg)';
  }
  const card = document.getElementById(`port-card-${which}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card.classList.add('port-flash');
    clearTimeout(card._flashTimer);
    card._flashTimer = setTimeout(() => card.classList.remove('port-flash'), 900);
  }
}

// Horizontal drag-to-reorder on components in the schematic circuit ladder (hold on touch)
let schemLastDragEndTs = 0;
(function initSchematicLadderDrag() {
  const bar = document.getElementById('schematic-bar');
  if (!bar) return;
  let holdTimer = null;
  let mouseArmed = false;
  let dragging = false;
  let isTouchDrag = false;
  let activePtrId = null;
  let startX = 0;
  let startY = 0;
  let dragCompId = null;
  let fromDomIdx = -1;
  let destSlotIdx = null;
  let draggedEl = null;
  let dropBarEl = null;
  let touchMoveFn = null;
  let touchEndFn = null;

  const clearHold = () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    mouseArmed = false;
  };
  const detachTouchListeners = () => {
    if (touchMoveFn) { document.removeEventListener('touchmove', touchMoveFn); touchMoveFn = null; }
    if (touchEndFn) {
      document.removeEventListener('touchend', touchEndFn);
      document.removeEventListener('touchcancel', touchEndFn);
      touchEndFn = null;
    }
  };
  const clearDragUI = () => {
    detachTouchListeners();
    if (draggedEl) { draggedEl.classList.remove('schem-dragging'); draggedEl = null; }
    if (dropBarEl && dropBarEl.parentNode) dropBarEl.parentNode.removeChild(dropBarEl);
    dropBarEl = null;
    document.body.style.userSelect = '';
  };

  const updateDropIndicator = (clientX) => {
    if (!dragging || !dropBarEl) return;
    const nodes = [...bar.querySelectorAll('.schem-comp')];
    if (!nodes.length) return;
    const br = bar.getBoundingClientRect();
    let bestIdx = nodes.length;
    let barX = null;
    for (let i = 0; i < nodes.length; i++) {
      const r = nodes[i].getBoundingClientRect();
      if (clientX < r.left + r.width / 2) {
        bestIdx = i;
        barX = r.left - br.left;
        break;
      }
    }
    if (barX === null) {
      const lastR = nodes[nodes.length - 1].getBoundingClientRect();
      barX = lastR.right - br.left;
    }
    destSlotIdx = bestIdx;
    dropBarEl.style.left = `${Math.max(4, Math.min(br.width - 6, barX))}px`;
    dropBarEl.style.opacity = '1';
  };

  const finishDrag = () => {
    clearHold();
    activePtrId = null;
    isTouchDrag = false;
    if (!dragging) { detachTouchListeners(); draggedEl = null; return; }
    dragging = false;
    const fDom = fromDomIdx;
    const tDom = destSlotIdx;
    clearDragUI();
    schemLastDragEndTs = Date.now();
    const comps = getComps();
    let destDom = tDom;
    if (destDom > fDom) destDom -= 1;
    if (destDom !== fDom && destDom >= 0 && destDom < comps.length) {
      const rev = [...comps].reverse();
      const [moved] = rev.splice(fDom, 1);
      rev.splice(destDom, 0, moved);
      rev.reverse();
      comps.splice(0, comps.length, ...rev);
      compCallbacks.onReorder();
    }
  };

  const beginDrag = (compEl, ptrId, x, fromTouch = false) => {
    const comps = getComps();
    if (state.activeWorkspace !== 'lab' || comps.length < 2) return;
    const meta = getCircuitMeta(state.activeCircuit);
    if (meta && meta.locked) return;
    const nodes = [...bar.querySelectorAll('.schem-comp')];
    const idx = nodes.indexOf(compEl);
    if (idx === -1) return;
    dragging = true;
    isTouchDrag = fromTouch;
    fromDomIdx = idx;
    destSlotIdx = idx;
    draggedEl = compEl;
    draggedEl.classList.add('schem-dragging');
    document.body.style.userSelect = 'none';
    if (navigator.vibrate) try { navigator.vibrate(14); } catch (_) {}
    dropBarEl = document.createElement('div');
    dropBarEl.className = 'schem-drop-bar';
    bar.appendChild(dropBarEl);
    if (fromTouch) {
      detachTouchListeners();
      touchMoveFn = (te) => {
        if (!dragging) return;
        if (te.cancelable) te.preventDefault();
        if (te.touches && te.touches.length) {
          updateDropIndicator(te.touches[0].clientX);
        }
      };
      touchEndFn = () => finishDrag();
      document.addEventListener('touchmove', touchMoveFn, { passive: false });
      document.addEventListener('touchend', touchEndFn, { passive: false });
      document.addEventListener('touchcancel', touchEndFn, { passive: false });
    } else {
      try { bar.setPointerCapture(ptrId); } catch (_) {}
    }
    updateDropIndicator(x);
  };

  bar.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.schem-comp') && state.activeWorkspace === 'lab') e.preventDefault();
  });

  bar.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (state.activeWorkspace !== 'lab') return;
    if (e.target.closest('#btn-schem-adj, #schem-resize-bar, .schem-probe-node, .schem-port')) return;
    const compEl = e.target.closest('.schem-comp');
    if (!compEl) return;
    const comps = getComps();
    const meta = getCircuitMeta(state.activeCircuit);
    if (comps.length < 2 || (meta && meta.locked)) return;
    dragCompId = parseInt(compEl.dataset.compId, 10);
    if (!Number.isFinite(dragCompId)) return;
    startX = e.clientX;
    startY = e.clientY;
    activePtrId = e.pointerId;
    clearHold();
    if (e.pointerType !== 'touch') {
      mouseArmed = true;
      draggedEl = compEl;
    } else {
      holdTimer = setTimeout(() => {
        holdTimer = null;
        beginDrag(compEl, activePtrId, startX, true);
      }, 240);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePtrId) return;
    if (mouseArmed && !dragging) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        mouseArmed = false;
        const targetEl = draggedEl;
        draggedEl = null;
        if (targetEl) beginDrag(targetEl, activePtrId, e.clientX, false);
      }
      return;
    }
    if (holdTimer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
      clearHold();
      return;
    }
    if (!dragging || isTouchDrag) return;
    e.preventDefault();
    updateDropIndicator(e.clientX);
  });

  const endDrag = (e) => {
    if (activePtrId !== null && e && e.pointerId !== undefined && e.pointerId !== activePtrId) return;
    finishDrag();
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', (e) => {
    if (isTouchDrag && dragging) return;
    endDrag(e);
  });
})();

document.getElementById('schematic-bar').addEventListener('click', (e) => {
  if (Date.now() - schemLastDragEndTs < 260) return;
  if (e.target.closest('#btn-schem-adj, #schem-resize-bar')) return;

  const probeG = e.target.closest('.schem-probe-node');
  if (probeG) {
    const pIdx = parseInt(probeG.dataset.probeIdx, 10);
    if (Number.isInteger(pIdx)) {
      state.selectedProbeIdx = state.selectedProbeIdx === pIdx ? null : pIdx;
      state.selectedCompId = null;
      state.selectedElemId = null;
      updateAll(true);
    }
    return;
  }

  if (state.activeWorkspace === 'generate') return;

  const emptyG = e.target.closest('.schem-empty');
  if (emptyG) {
    const pane = document.getElementById('control-pane');
    if (pane) pane.scrollTo({ top: 0, behavior: 'smooth' });
    const addBtn = document.getElementById('btn-open-add');
    if (addBtn) {
      addBtn.classList.remove('btn-add-pulse');
      void addBtn.offsetWidth;
      addBtn.classList.add('btn-add-pulse');
      clearTimeout(addBtn._pulseTimer);
      addBtn._pulseTimer = setTimeout(() => addBtn.classList.remove('btn-add-pulse'), 850);
    }
    return;
  }
  const portG = e.target.closest('.schem-port');
  if (portG && portG.dataset.port) {
    focusPortInSetup(portG.dataset.port);
    return;
  }
  const subG = e.target.closest('.schem-sub-elem');
  if (subG) {
    const compId = parseInt(subG.dataset.compId, 10);
    const elemId = parseInt(subG.dataset.elemId, 10);
    const c = getComps().find(x => x.id === compId);
    if (c && c.type === 'subgroup') {
      c.expanded = true;
      c.selectedElemId = elemId;
      state.selectedCompId = compId;
      state.selectedElemId = elemId;
      state.selectedProbeIdx = null;
      updateAll(true);
      requestAnimationFrame(() => scrollCardIntoView(document.getElementById(`card-${compId}`)));
    }
    return;
  }
  const g = e.target.closest('.schem-comp');
  if (g) {
    const id = parseInt(g.dataset.compId, 10);
    if (Number.isFinite(id)) {
      compCallbacks.onSelect(id);
    }
    return;
  }

  // Clicked empty space inside the circuit ladder bar -> de-select all components & active probe
  if (state.selectedCompId !== null || state.selectedElemId !== null || state.selectedProbeIdx !== null) {
    state.selectedCompId = null;
    state.selectedElemId = null;
    state.selectedProbeIdx = null;
    updateAll(true);
  }
});

// ==================== PROJECT FILE & PER-CIRCUIT TOUCHSTONE (.S1P / .S2P) EXPORT ====================
function getActiveExportKey() {
  return exportCircuitKey || state.activeCircuit;
}

function refreshExportPreview() {
  const dlBtn = document.getElementById('btn-dl-s2p');
  document.getElementById('exp-type-s2p').classList.toggle('active', exportPorts === 2);
  document.getElementById('exp-type-s1p').classList.toggle('active', exportPorts === 1);
  if (dlBtn) dlBtn.textContent = exportPorts === 1 ? 'Save .s1p' : 'Save .s2p';
  const k = getActiveExportKey();
  const comps = getComps(k);
  const hasContent = comps.length > 0;
  const hint = document.getElementById('exp-empty-hint');
  if (hint) hint.classList.toggle('hidden', hasContent);
  const portNote = document.getElementById('exp-port-note');
  if (portNote) {
    const ps = getCircuitPortState(k);
    const z0 = Number(state.Z0) || 50;
    const nonStd = ps.sourceMode === 's1p' || ps.loadMode === 's1p' ||
      Math.abs((ps.ZS?.im) || 0) > 1e-4 || Math.abs((ps.ZL?.im) || 0) > 1e-4 ||
      Math.abs(((ps.ZS?.re) ?? z0) - z0) > 1e-3 || Math.abs(((ps.ZL?.re) ?? z0) - z0) > 1e-3 ||
      Math.abs(z0 - 50) > 1e-3;
    portNote.classList.toggle('hidden', !(exportPorts === 2 && nonStd));
  }
  ['exp-type-s2p', 'exp-type-s1p', 'btn-dl-s2p'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = !hasContent;
  });
}

// Enter submits / closes simple dialogs
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  const t = e.target;
  if (!(t instanceof HTMLInputElement) || t.type === 'checkbox' || t.type === 'range') return;
  if (t.id === 'inp-global-title' || t.id === 'inp-global-sub') {
    e.preventDefault();
    t.dispatchEvent(new Event('change'));
    closeModal('modal-headings');
  } else if (t.id === 'color-hex-inp') {
    e.preventDefault();
    const b = document.getElementById('btn-apply-hex');
    if (b) b.click();
  }
});

function buildCurrentExportText() {
  const evS = evalMathExpr(document.getElementById('exp-fstart').value);
  const evE = evalMathExpr(document.getElementById('exp-fstop').value);
  const evP = evalMathExpr(document.getElementById('exp-pts').value);
  const { fS: spanS, fE: spanE } = getSpan();
  const fS = (evS.ok && evS.value > 0) ? evS.value : Number((spanS / 1e6).toPrecision(8));
  const fE = (evE.ok && evE.value > fS) ? evE.value : Math.max(fS + 1e-6, Number((spanE / 1e6).toPrecision(8)));
  const pts = (evP.ok && evP.value >= 2) ? Math.min(5001, Math.round(evP.value)) : 201;
  const fmt = document.getElementById('exp-fmt').value;
  const k = getActiveExportKey();
  const comps = getComps(k);
  const expSt = { ...state, ...getCircuitPortState(k) };
  return exportPorts === 1
    ? buildS1PText(comps, expSt, fS, fE, pts, fmt)
    : buildS2PText(comps, expSt, fS, fE, pts, fmt);
}

function syncExportStep(changed, strict = false) {
  const fSEl = document.getElementById('exp-fstart');
  const fEEl = document.getElementById('exp-fstop');
  const ptsEl = document.getElementById('exp-pts');
  const stepEl = document.getElementById('exp-step');
  const { fS: spanS, fE: spanE } = getSpan();
  const defFS = Number((spanS / 1e6).toPrecision(8));
  const defFE = Math.max(defFS + 1e-6, Number((spanE / 1e6).toPrecision(8)));

  const evS = evalMathExpr(fSEl.value);
  const fS = (evS.ok && evS.value > 0) ? evS.value : defFS;
  if (strict && (!evS.ok || !(evS.value > 0))) {
    fSEl.value = String(defFS);
    flashInvalidInput(fSEl, `Export Start: ${evS.ok ? 'must be > 0' : evS.error}`);
  } else if (evS.ok && evS.value > 0) {
    fSEl.classList.remove('input-invalid');
    if (strict) fSEl.value = String(Number(fS.toPrecision(8)));
  }

  const evE = evalMathExpr(fEEl.value);
  const fE = (evE.ok && evE.value > fS) ? evE.value : Math.max(fS + 1e-6, defFE);
  if (strict && (!evE.ok || !(evE.value > fS))) {
    fEEl.value = String(fE);
    flashInvalidInput(fEEl, evE.ok ? 'Export Stop must be greater than Start' : `Export Stop: ${evE.error}`);
  } else if (evE.ok && evE.value > fS) {
    fEEl.classList.remove('input-invalid');
    if (strict) fEEl.value = String(Number(fE.toPrecision(8)));
  }

  const span = Math.max(1e-6, fE - fS);
  if (changed === 'pts') {
    const evP = evalMathExpr(ptsEl.value);
    const pts = (evP.ok && evP.value >= 2 && evP.value <= 5001) ? Math.round(evP.value) : Math.max(2, Math.min(5001, Math.round(evP.ok ? evP.value : 201)));
    if (strict && (!evP.ok || evP.value < 2 || evP.value > 5001)) {
      ptsEl.value = String(pts);
      flashInvalidInput(ptsEl, evP.ok ? 'Export Points must be between 2 and 5001' : `Export Points: ${evP.error}`);
    } else if (evP.ok) {
      ptsEl.classList.remove('input-invalid');
      if (strict) ptsEl.value = String(pts);
    }
    stepEl.value = String(Number((span / (pts - 1)).toPrecision(6)));
  } else {
    const evSt = evalMathExpr(stepEl.value);
    const st = (evSt.ok && evSt.value > 0) ? Math.max(1e-6, evSt.value) : 1;
    if (strict && (!evSt.ok || !(evSt.value > 0))) {
      stepEl.value = String(st);
      flashInvalidInput(stepEl, `Export Step: ${evSt.ok ? 'must be > 0' : evSt.error}`);
    } else if (evSt.ok && evSt.value > 0) {
      stepEl.classList.remove('input-invalid');
      if (strict) stepEl.value = String(Number(st.toPrecision(6)));
    }
    ptsEl.value = Math.max(2, Math.min(5001, Math.round(span / st) + 1));
  }
  refreshExportPreview();
}

function openExportTSModal(circuitKey = state.activeCircuit) {
  exportCircuitKey = circuitKey || state.activeCircuit;
  const meta = getCircuitMeta(exportCircuitKey);
  const titleEl = document.getElementById('exp-ts-title');
  if (titleEl) {
    const nm = (meta && meta.name) ? meta.name : `Circuit ${exportCircuitKey}`;
    titleEl.textContent = `Export Touchstone — ${nm}`;
  }
  const comps = getComps(exportCircuitKey);
  if (comps.length === 1 && comps[0].type === 'touchstone' && comps[0].tsData && comps[0].tsData.ports === 1) {
    exportPorts = 1;
  } else {
    exportPorts = 2;
  }
  const { fS, fE } = getSpan();
  document.getElementById('exp-fstart').value = String(Number((fS / 1e6).toPrecision(8)));
  document.getElementById('exp-fstop').value = String(Number((fE / 1e6).toPrecision(8)));
  document.getElementById('exp-pts').value = String(Math.max(201, Math.min(5001, state.sweepPts || 201)));
  syncExportStep('pts');
  openModal('modal-export-ts');
}

function openProjectModal() {
  openModal('modal-project');
}

// ==================== WIRE ALL BUTTONS & CONTROLS ====================
document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);

// Independent Workspace Switcher: Inspect | Generate | Lab
document.querySelectorAll('[data-ws]').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.ws;
    if (switchWorkspace(target)) {
      expandedSlotIdx = null;
      closeAllPopovers();
      if (target === 'generate') {
        initGenerateWorkspaceView();
      } else {
        syncInputs();
        commitHistory(true);
      }
      updateAll(true);
      setTimeout(resizeAll, 20);
    }
  });
});

// UI Mode is controlled exclusively from Global Settings (read-only badge in header)
document.getElementById('btn-close-mode-pop').addEventListener('click', closeModePopover);
document.querySelectorAll('[data-complexity]').forEach(btn => {
  btn.addEventListener('click', () => {
    const cm = btn.dataset.complexity;
    closeModePopover();
    if (switchMode(cm)) {
      syncInputs();
      commitHistory(true);
      updateAll(true);
      setTimeout(resizeAll, 20);
    }
    const label = cm === 'basic' ? 'Basic' : (cm === 'advanced' ? 'Advanced' : 'Standard');
    showToast(`Mode: ${label}`);
  });
});

// Row 2 Banner Headings + Clone + Compare + Fullscreen
document.getElementById('btn-banner-headings').addEventListener('click', openHeadingsModal);
function cloneActiveAndCompare() {
  if (getCircuitKeys().length >= getMaxCircuitsForMode()) {
    showToast(isPhoneUI() ? 'Mobile mode supports up to 3 circuits (use Desktop/Advanced in Settings for up to 12)' : 'Maximum 12 circuits reached');
    return;
  }
  const srcKey = state.activeCircuit;
  const key = cloneCircuit(srcKey);
  if (!key) {
    showToast('Maximum 12 circuits reached');
    return;
  }
  state.compareMode = true;
  setActiveCircuit(key);
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  syncInputs();
  commitHistory(true);
  updateAll(true);
  setTimeout(resizeAll, 15);
  showToast(`Cloned Circuit ${srcKey} to ${key}`);
}
function cloneActivePorts() {
  if (getCircuitKeys().length >= getMaxCircuitsForMode()) {
    showToast(isPhoneUI() ? 'Mobile mode supports up to 3 circuits (use Desktop/Advanced in Settings for up to 12)' : 'Maximum 12 circuits reached');
    return;
  }
  const srcKey = state.activeCircuit;
  const key = cloneCircuitPorts(srcKey);
  if (!key) { showToast('Maximum 12 circuits reached'); return; }
  state.compareMode = true;
  setActiveCircuit(key);
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  syncInputs();
  commitHistory(true);
  updateAll(true);
  setTimeout(resizeAll, 15);
  showToast(`Cloned ports from Circuit ${srcKey} to ${key}`);
}
const bannerCloneEl = document.getElementById('btn-net-clone');
if (bannerCloneEl) bannerCloneEl.addEventListener('click', cloneActiveAndCompare);

function bindSplitMenu(caretId, menuId, attrName, onSelect) {
  const caret = document.getElementById(caretId);
  const menu = document.getElementById(menuId);
  if (!caret || !menu) return;
  caret.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = menu.classList.contains('hidden');
    closeAllPopovers();
    if (wasHidden) menu.classList.remove('hidden');
  });
  menu.querySelectorAll(`[${attrName}]`).forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.add('hidden');
      onSelect(btn.getAttribute(attrName), btn);
    });
  });
}

function openActiveCircuitInTuner() {
  syncUIStates();
  if (!getComps().length) {
    showToast('Add components first to tune in Generator');
    return;
  }
  const srcKey = state.activeCircuit || 'A';
  closeAllPopovers();
  switchWorkspace('generate');
  const cfg = uiGetGenCfg();
  cfg.category = 'tune';
  cfg.tuneSourceCircuit = srcKey;
  syncInputs();
  syncGenControls();
  uiRunGeneratorSynthesis(true);
  commitHistory(true);
  updateAll(true);
  setTimeout(resizeAll, 20);
}

bindSplitMenu('btn-net-clone-menu', 'menu-net-clone', 'data-clone-act', (act) => {
  if (act === 'ports') cloneActivePorts();
  else if (act === 'tune') openActiveCircuitInTuner();
  else cloneActiveAndCompare();
});
bindSplitMenu('btn-cmp-clone-menu', 'menu-cmp-clone', 'data-cmp-clone-act', (act) => {
  if (act === 'ports') cloneActivePorts();
  else if (act === 'tune') openActiveCircuitInTuner();
  else cloneActiveAndCompare();
});
bindSplitMenu('btn-gen-copy-menu', 'menu-gen-copy', 'data-gen-copy-act', (act) => {
  if (typeof uiHandleGenCopyAction === 'function') uiHandleGenCopyAction(act || 'open');
});

const getCompValKey = (c) => (['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'].includes(c.type) && c.lenMode === 'phys') ? 'physLen' : 'val';

function setActiveCircuitDeltaMode(enabled) {
  const meta = getCircuitMeta(state.activeCircuit);
  const next = Boolean(enabled);
  if (Boolean(meta.deltaMode) === next) {
    syncUIStates();
    return;
  }
  meta.deltaMode = next;
  const comps = getComps();
  comps.forEach(c => {
    if (!c) return;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      c.elements.forEach(el => {
        if (!el) return;
        if (next) {
          if (typeof el.val === 'number') el.baseVal = el.val;
        } else {
          delete el.baseVal;
        }
      });
    } else {
      const vk = getCompValKey(c);
      if (next) {
        if (typeof c[vk] === 'number') c.baseVal = c[vk];
      } else {
        delete c.baseVal;
      }
    }
  });
  showToast(next ? 'Δ mode ON — baseline values locked' : 'Δ mode OFF');
  commitHistory(true);
  updateAll(true);
}

const deltaResetEl = document.getElementById('btn-delta-reset');
if (deltaResetEl) deltaResetEl.addEventListener('click', () => {
  const meta = getCircuitMeta(state.activeCircuit);
  if (meta && meta.locked) { showToast('Circuit is locked — unlock in Network Menu'); return; }
  getComps().forEach(c => {
    if (!c) return;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      c.elements.forEach(el => {
        if (el && Number.isFinite(el.baseVal)) el.val = el.baseVal;
      });
    } else {
      const vk = getCompValKey(c);
      if (Number.isFinite(c.baseVal)) c[vk] = c.baseVal;
    }
  });
  commitHistory(true);
  updateAll(true);
  showToast('Δ offsets reset to baseline');
});
const deltaApplyEl = document.getElementById('btn-delta-apply');
if (deltaApplyEl) deltaApplyEl.addEventListener('click', () => {
  getComps().forEach(c => {
    if (!c) return;
    if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      c.elements.forEach(el => {
        if (el && typeof el.val === 'number') el.baseVal = el.val;
      });
    } else {
      const vk = getCompValKey(c);
      if (typeof c[vk] === 'number') c.baseVal = c[vk];
    }
  });
  commitHistory(true);
  updateAll(true);
  showToast('Applied Δ values to baseline');
});

function snapAllActiveCompsToESeries(series) {
  if (!series || series === 'off') return 0;
  const meta = getCircuitMeta(state.activeCircuit);
  if (meta && meta.locked) { showToast('Circuit is locked — unlock in Network Menu'); return 0; }
  let count = 0;
  getComps().forEach(c => {
    if (!c) return;
    if (isESeriesCompType(c.type)) {
      const next = Math.max(0.0001, snapToESeries(c.val, series));
      if (Number.isFinite(next) && next > 0) {
        c.val = next;
        if (c.min > c.val) c.min = Math.max(0.001, Number((c.val * 0.5).toPrecision(3)));
        if (c.max < c.val) c.max = Number((c.val * 2).toPrecision(3));
        count++;
      }
    } else if (c.type === 'subgroup' && Array.isArray(c.elements)) {
      c.elements.forEach(el => {
        if (el && isESeriesCompType(el.kind)) {
          const next = Math.max(0.0001, snapToESeries(el.val, series));
          if (Number.isFinite(next) && next > 0) {
            el.val = next;
            if (el.min > el.val) el.min = Math.max(0.001, Number((el.val * 0.5).toPrecision(3)));
            if (el.max < el.val) el.max = Number((el.val * 2).toPrecision(3));
            count++;
          }
        }
      });
    }
  });
  return count;
}

function toggleNetMenuPopover(e, anchorEl = null) {
  if (e) e.stopPropagation();
  const pop = document.getElementById('net-menu-popover');
  if (!pop) return;
  const wasOpen = !pop.classList.contains('hidden');
  closeAllPopovers();
  if (wasOpen) {
    syncUIStates();
    return;
  }
  pop.classList.remove('hidden');
  syncUIStates();
  const trigger = anchorEl || document.getElementById('btn-net-menu') || e?.currentTarget;
  if (trigger) {
    const r = trigger.getBoundingClientRect();
    const pw = pop.offsetWidth || 272;
    const ph = pop.offsetHeight || 220;
    const topBelow = r.bottom + 6;
    const topPos = (topBelow + ph <= window.innerHeight - 8)
      ? topBelow
      : Math.max(8, r.top - ph - 6);
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
    pop.style.top = topPos + 'px';
  }
}

const netMenuBtnEl = document.getElementById('btn-net-menu');
if (netMenuBtnEl) netMenuBtnEl.addEventListener('click', (e) => toggleNetMenuPopover(e, netMenuBtnEl));
const netMenuCloseEl = document.getElementById('btn-close-net-menu');
if (netMenuCloseEl) netMenuCloseEl.addEventListener('click', () => { closeNetMenuPopover(); syncUIStates(); });
['pill-net-eseries', 'pill-net-delta', 'pill-net-lock'].forEach(pid => {
  const pill = document.getElementById(pid);
  if (pill) pill.addEventListener('click', (e) => toggleNetMenuPopover(e, netMenuBtnEl || pill));
});

document.querySelectorAll('[data-net-es]').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.netEs || 'off';
    if (val === 'off') {
      state.eSeriesSnap = 'off';
      showToast('Standard value snapping OFF');
    } else {
      state.eSeriesLast = val;
      state.eSeriesSnap = val;
      showToast(`Standard values: ${val}`);
    }
    saveStorage();
    updateAll(true);
  });
});

const esSnapAllEl = document.getElementById('btn-eseries-snap-all');
if (esSnapAllEl) esSnapAllEl.addEventListener('click', () => {
  const s = (state.eSeriesSnap && state.eSeriesSnap !== 'off') ? state.eSeriesSnap : (state.eSeriesLast || 'E24');
  const n = snapAllActiveCompsToESeries(s);
  if (n > 0) {
    commitHistory(true);
    updateAll(true);
    showToast(`Snapped ${n} value${n > 1 ? 's' : ''} to ${s}`);
  } else {
    showToast('No lumped R/L/C components to snap');
  }
});

document.querySelectorAll('[data-net-delta]').forEach(btn => {
  btn.addEventListener('click', () => {
    setActiveCircuitDeltaMode(btn.dataset.netDelta === 'on');
  });
});

document.querySelectorAll('[data-net-lock]').forEach(btn => {
  btn.addEventListener('click', () => {
    const meta = getCircuitMeta(state.activeCircuit);
    const next = btn.dataset.netLock === 'on';
    if (Boolean(meta.locked) === next) { syncUIStates(); return; }
    meta.locked = next;
    commitHistory(true);
    updateAll(true);
    showToast(meta.locked ? `Circuit ${state.activeCircuit} locked` : `Circuit ${state.activeCircuit} unlocked`);
  });
});

const netMenuExportTsEl = document.getElementById('btn-net-menu-export-ts');
if (netMenuExportTsEl) netMenuExportTsEl.addEventListener('click', () => {
  closeNetMenuPopover();
  openExportTSModal(state.activeCircuit);
});

const cmpSplitDirEl = document.getElementById('btn-cmp-split-dir');
if (cmpSplitDirEl) cmpSplitDirEl.addEventListener('click', () => {
  state.splitDir = state.splitDir === 'vertical' ? 'horizontal' : 'vertical';
  saveStorage();
  updateAll(false);
  setTimeout(resizeAll, 20);
});
const netAddCircEl = document.getElementById('btn-net-add-circuit');
if (netAddCircEl) netAddCircEl.addEventListener('click', () => {
  if (getCircuitKeys().length >= getMaxCircuitsForMode()) {
    showToast(isPhoneUI() ? 'Mobile mode supports up to 3 circuits (use Desktop/Advanced in Settings for up to 12)' : 'Maximum 12 circuits reached');
    return;
  }
  const key = addCircuit();
  if (!key) { showToast('Maximum 12 circuits reached'); return; }
  setActiveCircuit(key);
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  syncInputs();
  commitHistory(true);
  updateAll(true);
  setTimeout(resizeAll, 15);
  showToast(`Added Circuit ${key}`);
});
document.querySelectorAll('[data-cmp-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.compareViewMode = btn.dataset.cmpView === 'side' ? 'side' : 'overlay';
    saveStorage();
    updateAll(true);
    setTimeout(resizeAll, 20);
  });
});
document.querySelectorAll('[data-insp-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    const v = btn.dataset.inspView === 'side' ? 'side' : 'overlay';
    state.compareViewMode = v;
    state.compareMode = (v === 'side');
    saveStorage();
    updateAll(true);
    setTimeout(resizeAll, 20);
  });
});

document.getElementById('btn-compare').addEventListener('click', () => {
  state.compareMode = !state.compareMode;
  if (state.compareMode) {
    if (state.activeWorkspace === 'lab' && getCircuitKeys().length < 2) {
      addCircuit();
    }
  } else {
    // Inactivating Compare always returns to Circuit A
    if (state.activeCircuit !== 'A') {
      setActiveCircuit('A');
      state.selectedCompId = null;
      state.selectedElemId = null;
      state.selectedProbeIdx = null;
      syncInputs();
    }
  }
  saveStorage();
  updateAll(true);
  setTimeout(resizeAll, 15);
});
document.getElementById('btn-project').addEventListener('click', () => openProjectModal());
document.getElementById('btn-fullscreen').addEventListener('click', openFullscreen);
document.getElementById('btn-settings').addEventListener('click', () => {
  closeAllPopovers();
  syncGlobalTitleUI();
  openModal('modal-settings');
});

// Prominent f0 chip -> jump directly to operating frequency input
const roFreqBtn = document.getElementById('ro-freq');
if (roFreqBtn) {
  roFreqBtn.addEventListener('click', () => {
    if (state.activeWorkspace === 'generate') {
      const gf0 = document.getElementById('gen-inp-f0');
      if (gf0) {
        gf0.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => { gf0.focus(); gf0.select(); }, 120);
      }
      return;
    }
    if (!state.setupOpen.sim) {
      state.setupOpen.sim = true;
      document.getElementById('body-sim').classList.remove('hidden');
      document.getElementById('chev-sim').style.transform = 'rotate(90deg)';
    }
    const f0Inp = document.getElementById('inp-f0');
    if (f0Inp) {
      f0Inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { f0Inp.focus(); f0Inp.select(); }, 180);
    }
  });
}

// Clear Probe button
const clearProbeBtn = document.getElementById('btn-clear-probe');
if (clearProbeBtn) {
  clearProbeBtn.addEventListener('click', () => {
    state.selectedProbeIdx = null;
    updateAll(true);
  });
}

// Readout Format Popover (Impedance & S11/Gamma formats right above plots)
const roFmtBtn = document.getElementById('btn-readout-fmt');
if (roFmtBtn) {
  roFmtBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeChartPopover();
    closePanePopover();
    closeSchemPopover();
    closeModePopover();
    const pop = document.getElementById('readout-popover');
    if (!pop) return;
    if (!pop.classList.contains('hidden')) {
      closeReadoutPopover();
      return;
    }
    pop.classList.remove('hidden');
    const r = e.currentTarget.getBoundingClientRect();
    const pw = pop.offsetWidth || 268;
    const ph = pop.offsetHeight || 130;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - ph - 8, r.bottom + 6)) + 'px';
  });
}
const closeRoPopBtn = document.getElementById('btn-close-readout-pop');
if (closeRoPopBtn) closeRoPopBtn.addEventListener('click', closeReadoutPopover);

document.querySelectorAll('[data-snp-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mode = parseInt(btn.dataset.snpMode, 10) === 1 ? 1 : 2;
    syncSnpPortModalMode(mode);
  });
});
const selSnpP1 = document.getElementById('sel-snp-p1');
const selSnpP2 = document.getElementById('sel-snp-p2');
if (selSnpP1 && selSnpP2) {
  selSnpP1.addEventListener('change', () => {
    if (snpPortPickerCtx && snpPortPickerCtx.mode === 2 && selSnpP1.value === selSnpP2.value) {
      const n = snpPortPickerCtx.tsData.rawPorts || 2;
      const p1 = parseInt(selSnpP1.value, 10) || 1;
      selSnpP2.value = String(p1 < n ? p1 + 1 : 1);
    }
  });
  selSnpP2.addEventListener('change', () => {
    if (snpPortPickerCtx && snpPortPickerCtx.mode === 2 && selSnpP1.value === selSnpP2.value) {
      const n = snpPortPickerCtx.tsData.rawPorts || 2;
      const p2 = parseInt(selSnpP2.value, 10) || 2;
      selSnpP1.value = String(p2 > 1 ? p2 - 1 : Math.min(n, 2));
    }
  });
}
const btnSnpApply = document.getElementById('btn-snp-ports-apply');
if (btnSnpApply) {
  btnSnpApply.addEventListener('click', () => {
    if (!snpPortPickerCtx || !snpPortPickerCtx.tsData) {
      closeModal('modal-snp-ports');
      return;
    }
    const { tsData, onApply, mode } = snpPortPickerCtx;
    const pA = parseInt((selSnpP1 && selSnpP1.value) || '1', 10) || 1;
    const pB = mode === 1 ? 0 : (parseInt((selSnpP2 && selSnpP2.value) || '2', 10) || 2);
    if (mode === 2 && pA === pB) {
      showToast('Select two distinct ports for 2-Port mode');
      return;
    }
    const extracted = extractTouchstonePortPair(tsData, pA, pB);
    if (!extracted) {
      showToast('Could not extract selected ports');
      return;
    }
    closeModal('modal-snp-ports');
    snpPortPickerCtx = null;
    if (onApply) onApply(extracted);
  });
}
document.querySelectorAll('[data-exp-ports]').forEach(btn => {
  btn.addEventListener('click', () => {
    exportPorts = parseInt(btn.dataset.expPorts, 10) === 1 ? 1 : 2;
    refreshExportPreview();
  });
});

document.querySelectorAll('[data-info]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openInfoModal(btn.dataset.info);
  });
});

// Plot Options, Per-Pane & Schematic Options Popovers
document.getElementById('btn-zoom-reset-pill').addEventListener('click', resetAllZoom);
document.getElementById('btn-chart-gear').addEventListener('click', (e) => {
  e.stopPropagation();
  closePanePopover();
  closeReadoutPopover();
  closeSchemPopover();
  closeModePopover();
  const pop = document.getElementById('chart-popover');
  if (!pop.classList.contains('hidden')) {
    pop.classList.add('hidden');
    return;
  }
  const r = e.currentTarget.getBoundingClientRect();
  pop.classList.remove('hidden');
  const pw = pop.offsetWidth || 278;
  const ph = pop.offsetHeight || 310;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
  pop.style.top = Math.max(8, Math.min(window.innerHeight - ph - 8, r.bottom + 6)) + 'px';
});

document.getElementById('btn-schem-adj').addEventListener('click', (e) => {
  e.stopPropagation();
  closeChartPopover();
  closePanePopover();
  closeReadoutPopover();
  closeModePopover();
  const pop = document.getElementById('schem-popover');
  if (!pop.classList.contains('hidden')) {
    closeSchemPopover();
    return;
  }
  pop.classList.remove('hidden');
  const r = e.currentTarget.getBoundingClientRect();
  const pw = pop.offsetWidth || 256;
  const ph = pop.offsetHeight || 132;
  const topAbove = r.top - ph - 6;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
  pop.style.top = (topAbove >= 8 ? topAbove : Math.max(8, Math.min(window.innerHeight - ph - 8, r.bottom + 6))) + 'px';
});
document.getElementById('btn-close-schem-pop').addEventListener('click', closeSchemPopover);

document.querySelectorAll('[data-open-pane]').forEach(btn => {
  btn.addEventListener('click', (e) => openPanePopover(e, parseInt(btn.dataset.openPane, 10)));
});
document.getElementById('btn-close-pane-pop').addEventListener('click', closePanePopover);

document.querySelectorAll('[data-pp-kind]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activePaneIdx === null) return;
    state.plotSlots[activePaneIdx].kind = btn.dataset.ppKind;
    slotViews[activePaneIdx] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
    syncLegacyAliases();
    saveStorage();
    updateAll(false);
    setTimeout(resizeAll, 15);
  });
});
document.querySelectorAll('[data-pp-tf]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activePaneIdx === null) return;
    state.plotSlots[activePaneIdx].tableFmt = btn.dataset.ppTf;
    saveStorage();
    updateAll(false);
    syncPanePopoverUI();
  });
});
document.querySelectorAll('[data-pp-mk]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activePaneIdx === null) return;
    state.plotSlots[activePaneIdx].showMarkers = btn.dataset.ppMk === 'on';
    saveStorage();
    updateAll(false);
    syncPanePopoverUI();
  });
});
document.querySelectorAll('[data-pp-sm]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activePaneIdx === null) return;
    state.plotSlots[activePaneIdx].smithMode = btn.dataset.ppSm;
    syncLegacyAliases();
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-pp-pm]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activePaneIdx === null) return;
    state.plotSlots[activePaneIdx].param = btn.dataset.ppPm;
    saveStorage();
    updateAll(false);
  });
});
document.getElementById('pp-sel-metric').addEventListener('change', (e) => {
  if (activePaneIdx === null) return;
  state.plotSlots[activePaneIdx].rectMetric = e.target.value;
  slotViews[activePaneIdx] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
  syncLegacyAliases();
  saveStorage();
  updateAll(false);
});
document.getElementById('btn-pp-close-view').addEventListener('click', () => {
  const n = getEffectiveSlotCount();
  if (activePaneIdx === null || n <= 1) return;
  const idx = activePaneIdx;
  const [removedSlot] = state.plotSlots.splice(idx, 1);
  state.plotSlots.push(removedSlot);
  const [removedView] = slotViews.splice(idx, 1);
  slotViews.push(removedView);
  state.plotLayout = String(n - 1);
  closePanePopover();
  syncLegacyAliases();
  saveStorage();
  updateAll(false);
  setTimeout(resizeAll, 20);
});

['chart-popover', 'pane-popover', 'readout-popover', 'schem-popover', 'mode-popover', 'net-menu-popover', 'color-popover', 'type-popover', 'fs-custom-sheet'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', (e) => e.stopPropagation());
});

window.addEventListener('click', closeAllPopovers);

// Global Headings (Synced live to Banner Row, Window Title, Fullscreen & Image Export)
document.getElementById('inp-global-title').addEventListener('input', (e) => {
  state.fsTitle = e.target.value;
  commitHistory(false);
  syncGlobalTitleUI();
  if (!document.getElementById('fs-overlay').classList.contains('hidden')) syncFsVisibility();
});
document.getElementById('inp-global-title').addEventListener('change', () => commitHistory(true));
document.getElementById('inp-global-sub').addEventListener('input', (e) => {
  state.fsSubtitle = e.target.value;
  commitHistory(false);
  syncGlobalTitleUI();
  if (!document.getElementById('fs-overlay').classList.contains('hidden')) syncFsVisibility();
});
document.getElementById('inp-global-sub').addEventListener('change', () => commitHistory(true));

// Lab Touchstone Auto-Configuration & Drag-and-Drop (.s1p / .s2p)
function applyTouchstoneToLab(fileName, parsed, replaceWork = true) {
  const { z0, fMid } = autoConfigSweepFromTS(parsed, fileName, replaceWork);

  if (parsed.ports === 1) {
    state.loadMode = 's1p';
    state.loadS1P = { fileName, tsData: parsed };
    syncActivePortsToCircuit();
    if (replaceWork) {
      state.circuits[state.activeCircuit] = [];
      state.selectedCompId = null;
      state.selectedElemId = null;
      state.selectedProbeIdx = null;
    }
  } else {
    const tsComp = createComp('touchstone');
    tsComp.fileName = fileName;
    tsComp.tsData = parsed;
    tsComp.flipped = false;
    if (replaceWork) {
      state.loadMode = 'fixed';
      state.loadS1P = null;
      syncActivePortsToCircuit();
      state.circuits[state.activeCircuit] = [tsComp];
    } else {
      state.circuits[state.activeCircuit].push(tsComp);
    }
    state.selectedCompId = tsComp.id;
    state.selectedElemId = null;
    state.selectedProbeIdx = null;
  }

  if (replaceWork && state.showMarkers && !state.markers.length) {
    const mkId = state.nextMarkerId++;
    state.markers = [{ id: mkId, fHz: fMid }];
    state.activeMarkerId = mkId;
  }

  syncLegacyAliases();
  resetAllZoom();
  syncInputs();
  commitHistory(true);
  updateAll(true);
  setTimeout(resizeAll, 25);
  showToast(`Plotted ${fileName} (${parsed.ports}-port, ${parsed.data.length} pts, Z₀ = ${z0}\u00A0Ω)`);
}

function handleTouchstoneFilesDrop(files) {
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) return;
  if (state.activeWorkspace === 'inspect') {
    loadTouchstoneFilesInInspect(list, null);
    return;
  }
  const file = list[0];
  const rd = new FileReader();
  rd.onload = () => {
    const chk = parseTouchstoneFile(file.name, rd.result);
    if (!chk.ok) {
      showToast(chk.error);
      return;
    }
    const parsed = chk.parsed;
    const finishLabDrop = (tsToUse) => {
      if (hasOngoingWork()) {
        const opts = {
          saveHint: true,
          okLabel: 'Replace & Plot'
        };
        if (tsToUse.ports === 2) {
          opts.altLabel = 'Add to Circuit';
          opts.onAlt = () => applyTouchstoneToLab(file.name, tsToUse, false);
        }
        confirmAction(
          `Plot "${file.name}"?`,
          `Auto-configuring for ${file.name} (${tsToUse.ports}-port, Z₀ = ${tsToUse.rRef}\u00A0Ω) will replace your current circuit and port setup.`,
          () => applyTouchstoneToLab(file.name, tsToUse, true),
          opts
        );
      } else {
        applyTouchstoneToLab(file.name, tsToUse, true);
      }
    };
    if (parsed.rawPorts > 2) {
      openSnpPortModal(parsed, file.name, (ext) => finishLabDrop(ext));
    } else {
      finishLabDrop(parsed);
    }
  };
  rd.readAsText(file);
}

const vizDropZone = document.getElementById('viz-container');
const tsDropOverlay = document.getElementById('ts-drop-overlay');
let dragDepth = 0;
const isFileDrag = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (isFileDrag(e)) {
    e.preventDefault();
    dragDepth = 0;
    if (tsDropOverlay) tsDropOverlay.classList.add('hidden');
  }
});
if (vizDropZone) {
  vizDropZone.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    if (tsDropOverlay) tsDropOverlay.classList.remove('hidden');
  });
  vizDropZone.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  vizDropZone.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && tsDropOverlay) tsDropOverlay.classList.add('hidden');
  });
  vizDropZone.addEventListener('drop', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    if (tsDropOverlay) tsDropOverlay.classList.add('hidden');
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      handleTouchstoneFilesDrop(e.dataTransfer.files);
    }
  });
}

// Allow dropping Touchstone files directly into the Lab Circuit Network section to append a Touchstone block
const labNetDropZone = document.getElementById('lab-net-section');
if (labNetDropZone) {
  labNetDropZone.addEventListener('dragover', (e) => {
    if (!isFileDrag(e) || state.activeWorkspace !== 'lab') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    labNetDropZone.classList.add('ts-file-drop');
  });
  labNetDropZone.addEventListener('dragleave', (e) => {
    if (!labNetDropZone.contains(e.relatedTarget)) labNetDropZone.classList.remove('ts-file-drop');
  });
  labNetDropZone.addEventListener('drop', (e) => {
    labNetDropZone.classList.remove('ts-file-drop');
    if (!isFileDrag(e) || state.activeWorkspace !== 'lab') return;
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    e.preventDefault();
    e.stopPropagation();
    const f = files[0];
    const rd = new FileReader();
    rd.onload = () => {
      const chk = parseTouchstoneFile(f.name, rd.result);
      if (!chk.ok) { showToast(chk.error); return; }
      const parsed = chk.parsed;
      const appendComp = (tsToUse) => {
        const tsComp = createComp('touchstone');
        tsComp.fileName = f.name;
        tsComp.tsData = tsToUse;
        tsComp.flipped = false;
        if (tsToUse.ports === 1) tsComp.s1pMode = 'series';
        getComps().push(tsComp);
        state.selectedCompId = tsComp.id;
        state.selectedElemId = null;
        commitHistory(true);
        updateAll(true);
        showToast(`Added ${f.name} to circuit`);
      };
      if (parsed.rawPorts > 2) {
        openSnpPortModal(parsed, f.name, (ext) => appendComp(ext));
      } else {
        appendComp(parsed);
      }
    };
    rd.readAsText(f);
  });
}

const quickSnpInp = document.getElementById('inp-quick-snp');
if (quickSnpInp) {
  quickSnpInp.addEventListener('click', (e) => { e.target.value = ''; });
  quickSnpInp.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length) {
      handleTouchstoneFilesDrop(e.target.files);
    }
  });
}

// Inspect Clear All Button
document.getElementById('btn-inspect-clear').addEventListener('click', () => {
  const count = getCircuitKeys().filter(k => (getComps(k) || []).length > 0).length;
  if (!count) return;
  confirmAction(
    'Clear Touchstone Files',
    `Remove all ${count} Touchstone file${count > 1 ? 's' : ''} from Inspector? You can still undo with Ctrl+Z.`,
    () => {
      state.circuitOrder = ['A'];
      state.circuits = { A: [] };
      state.circuitMeta = {};
      getCircuitMeta('A');
      state.activeCircuit = 'A';
      commitHistory(true);
      updateAll(true);
      showToast('Cleared Inspector files');
    },
    { saveHint: true, okLabel: 'Clear All' }
  );
});

// Value Locks (Z0, ZS, ZL — Locked by Default, Unlock Prompt & Auto Re-Lock When Done)
document.querySelectorAll('[data-lock-toggle]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const key = btn.dataset.lockToggle;
    const isLocked = !state.locks || state.locks[key] !== false;
    setValueLock(key, !isLocked, false);
  });
});

document.querySelectorAll('[data-lock-scope]').forEach(scope => {
  const key = scope.dataset.lockScope;
  const isExempt = (target) => Boolean(
    target.closest('[data-lock-toggle]') ||
    target.closest('[data-port-adj]') ||
    target.closest('.port-range-drawer') ||
    target.closest('#btn-load-s1p-info')
  );
  const blockIfLocked = (e) => {
    if (!state.locks || state.locks[key] !== false) {
      if (isExempt(e.target)) return;
      if (e.target.closest('input, button, select, label')) {
        e.preventDefault();
        e.stopPropagation();
        if (document.activeElement && scope.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        promptUnlockHint(key);
      }
    } else {
      // Keep auto-relock timer alive while actively interacting
      scheduleAutoRelock(key, 12000);
    }
  };
  scope.addEventListener('click', (e) => {
    if (!state.locks || state.locks[key] !== false) {
      if (isExempt(e.target)) return;
      if (e.target.closest('.lockable-body, input, button, select, label')) {
        e.preventDefault();
        e.stopPropagation();
        promptUnlockHint(key);
      }
    } else {
      scheduleAutoRelock(key, 12000);
    }
  }, true);
  scope.addEventListener('wheel', (e) => {
    if ((!state.locks || state.locks[key] !== false) && e.target.closest('input[type="range"], input[type="number"], input.rf-num-expr') && !isExempt(e.target)) {
      e.preventDefault();
    }
  }, { capture: true, passive: false });
  // Safety net: revert any value change that slips through while locked
  const lockSnap = new WeakMap();
  ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'focusin'].forEach(evt => {
    scope.addEventListener(evt, (e) => {
      if (e.target instanceof HTMLInputElement && (e.target.type === 'range' || e.target.classList.contains('rf-num-expr'))) {
        lockSnap.set(e.target, e.target.value);
      }
    }, true);
  });
  scope.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || (t.type !== 'range' && !t.classList.contains('rf-num-expr'))) return;
    if (state.locks && state.locks[key] === false) { lockSnap.set(t, t.value); return; }
    if (isExempt(t)) return;
    if (lockSnap.has(t) && lockSnap.get(t) !== t.value) {
      e.stopImmediatePropagation();
      t.value = lockSnap.get(t);
    }
  }, true);
  scope.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' || e.key === 'Escape') return;
    blockIfLocked(e);
  }, true);
  scope.addEventListener('input', () => {
    if (state.locks && state.locks[key] === false) scheduleAutoRelock(key, 12000);
  });
  scope.addEventListener('focusout', () => {
    if (!state.locks || state.locks[key] !== false) return;
    setTimeout(() => {
      if (state.locks && state.locks[key] === false && !scope.contains(document.activeElement)) {
        setValueLock(key, true, true);
      }
    }, 650);
  });
});

document.querySelectorAll('[data-plot-layout]').forEach(btn => {
  btn.addEventListener('click', () => {
    expandedSlotIdx = null;
    state.plotLayout = btn.dataset.plotLayout;
    syncLegacyAliases();
    saveStorage();
    updateAll(false);
    setTimeout(resizeAll, 20);
  });
});
document.querySelectorAll('[data-expand-slot]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const idx = parseInt(btn.dataset.expandSlot, 10);
    if (!Number.isFinite(idx)) return;
    expandedSlotIdx = (expandedSlotIdx === idx) ? null : idx;
    syncUIStates();
    resizeAll();
  });
});
document.querySelectorAll('[data-split-dir]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.splitDir = btn.dataset.splitDir;
    saveStorage();
    updateAll(false);
    setTimeout(resizeAll, 20);
  });
});
document.querySelectorAll('[data-grid]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.gridDensity = btn.dataset.grid;
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-traces]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showTraces = btn.dataset.traces === 'on';
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-tolerances]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showTolerances = btn.dataset.tolerances === 'on';
    saveStorage();
    syncUIStates();
    updateAll(false);
  });
});
document.querySelectorAll('[data-zy-pivot]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showZYPivot = btn.dataset.zyPivot === 'on';
    if (state.showZYPivot && !state.showTraces) {
      state.showTraces = true;
    }
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-band-legend]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showBandLegend = btn.dataset.bandLegend === 'on';
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-rect-metrics]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showRectMetrics = btn.dataset.rectMetrics === 'on';
    saveStorage();
    syncUIStates();
    updateAll(false);
  });
});
document.querySelectorAll('[data-stab-circles]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showStabilityCircles = btn.dataset.stabCircles === 'on';
    saveStorage();
    syncUIStates();
    updateAll(false);
  });
});
const smithGuideBtn = document.getElementById('btn-smith-guide');
if (smithGuideBtn) {
  smithGuideBtn.addEventListener('click', () => {
    state.showSmithGuide = !state.showSmithGuide;
    saveStorage();
    syncUIStates();
    updateAll(false);
  });
}
document.querySelectorAll('[data-markers]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.showMarkers = btn.dataset.markers === 'on';
    let created = false;
    if (state.showMarkers && !state.markers.length) {
      if (state.activeWorkspace !== 'inspect' && !state.sweepEnabled) {
        state.sweepEnabled = true;
      }
      const id = state.nextMarkerId++;
      state.markers.push({ id, fHz: clampMarkerFreq(getFreqHz(), false), deltaRefId: null });
      state.activeMarkerId = id;
      created = true;
    }
    if (created) commitHistory(true);
    else saveStorage();
    updateAll(false);
    setTimeout(resizeAll, 15);
  });
});

// Marker Bar Controls, Quick +M Button, Adjuster & Active Marker Sweep Slider
function addMarkerAndShow(ensureVisible = false) {
  let sweepAutoOn = false;
  if (state.activeWorkspace !== 'inspect' && !state.sweepEnabled) {
    state.sweepEnabled = true;
    sweepAutoOn = true;
  }
  const { fS, fE } = getMarkerSweepBounds();
  const f0 = getFreqHz();
  const count = state.markers.length;
  const fNew = count === 0 ? Math.max(fS, Math.min(fE, f0)) : (fS + ((count % 4 + 1) / 5) * (fE - fS));
  const id = state.nextMarkerId++;
  state.markers.push({ id, fHz: fNew, deltaRefId: null });
  state.activeMarkerId = id;
  if (ensureVisible) state.showMarkers = true;
  commitHistory(true);
  updateAll(false);
  setTimeout(resizeAll, 15);
  if (sweepAutoOn) showToast('Sweep enabled for markers');
}
document.getElementById('btn-add-marker').addEventListener('click', () => addMarkerAndShow(false));
const quickAddMarkerBtn = document.getElementById('btn-quick-add-marker');
if (quickAddMarkerBtn) quickAddMarkerBtn.addEventListener('click', () => addMarkerAndShow(false));
document.getElementById('btn-marker-adj').addEventListener('click', () => {
  state.markerAdjOpen = !state.markerAdjOpen;
  renderMarkerBar();
  setTimeout(resizeAll, 15);
});
document.querySelectorAll('[data-mk-col]').forEach(chk => {
  chk.addEventListener('change', () => {
    state.markerCols[chk.dataset.mkCol] = chk.checked;
    saveStorage();
    renderMarkerBar();
    if (!document.getElementById('fs-overlay').classList.contains('hidden')) renderFullscreen();
  });
});
document.getElementById('btn-clear-markers').addEventListener('click', () => {
  if (!state.markers.length) return;
  state.markers = [];
  state.activeMarkerId = null;
  commitHistory(true);
  updateAll(false);
  setTimeout(resizeAll, 15);
  showToast('Cleared all markers');
});
document.getElementById('btn-close-markers').addEventListener('click', () => {
  state.showMarkers = false;
  saveStorage();
  updateAll(false);
  setTimeout(resizeAll, 15);
});

const mkSliderEl = document.getElementById('slider-marker');
guardSlider(mkSliderEl);
mkSliderEl.addEventListener('input', () => {
  const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
  if (!mk) return;
  const { fS, fE } = getMarkerSweepBounds();
  const frac = Math.max(0, Math.min(1, parseFloat(mkSliderEl.value) / 1000));
  mk.fHz = Math.max(fS, Math.min(fE, fS + frac * (fE - fS)));
  updateAll(false, true);
});
mkSliderEl.addEventListener('change', () => commitHistory(true));

const nudgeActiveMarker = (dir, commit = true) => {
  const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
  if (!mk) return;
  const { fS, fE } = getMarkerSweepBounds();
  const span = Math.max(1, fE - fS);
  // Crisp 1 MHz step in typical RF MHz/GHz bands, scaling gracefully for sub-MHz or wide sweeps
  let step = 1e6;
  if (span < 10e6) step = Math.max(1, Math.pow(10, Math.floor(Math.log10(span / 100))));
  else if (span > 100e9) step = 100e6;
  mk.fHz = Math.max(fS, Math.min(fE, Math.round((mk.fHz + dir * step) / step) * step));
  if (commit) commitHistory(true);
  updateAll(false);
};
attachHoldRepeat(document.getElementById('btn-mk-nudge-dn'), () => nudgeActiveMarker(-1, false), () => commitHistory(true));
attachHoldRepeat(document.getElementById('btn-mk-nudge-up'), () => nudgeActiveMarker(1, false), () => commitHistory(true));
attachHoldRepeat(document.getElementById('btn-mob-mk-dn'), () => nudgeActiveMarker(-1, false), () => commitHistory(true));
attachHoldRepeat(document.getElementById('btn-mob-mk-up'), () => nudgeActiveMarker(1, false), () => commitHistory(true));
const mobMkDeltaSel = document.getElementById('sel-mob-mk-delta');
if (mobMkDeltaSel) {
  mobMkDeltaSel.addEventListener('change', () => {
    const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
    if (!mk) return;
    const val = mobMkDeltaSel.value ? parseInt(mobMkDeltaSel.value, 10) : null;
    mk.deltaRefId = (val && val !== mk.id) ? val : null;
    commitHistory(true);
    updateAll(false);
  });
}
const mobMkFreqInp = document.getElementById('inp-mob-mk-freq');
if (mobMkFreqInp) {
  let skipBlurCommit = false;
  const commitMobMkFreq = () => {
    mobMkFreqInp.dataset.editing = '';
    const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
    if (!mk) return;
    const u = markerInputUnit();
    const ev = parseFreqExpr(mobMkFreqInp.value, u.div);
    if (!ev.ok || !(ev.hz > 0)) {
      mobMkFreqInp.value = u.si ? fmtEngSI(mk.fHz) : String(Number((mk.fHz / u.div).toFixed(4)));
      flashInvalidInput(mobMkFreqInp, `Marker Freq: ${ev.ok ? 'must be > 0' : ev.error}`);
      return;
    }
    mobMkFreqInp.classList.remove('input-invalid');
    const clamped = clampMarkerFreq(ev.hz, true);
    if (Math.abs(clamped - mk.fHz) > 1e-6) {
      mk.fHz = clamped;
      commitHistory(true);
    }
    mobMkFreqInp.value = u.si ? fmtEngSI(mk.fHz) : String(Number((mk.fHz / u.div).toFixed(4)));
    updateAll(false);
  };
  mobMkFreqInp.addEventListener('click', (e) => e.stopPropagation());
  mobMkFreqInp.addEventListener('focus', () => {
    skipBlurCommit = false;
    mobMkFreqInp.dataset.editing = '';
    setTimeout(() => {
      if (document.activeElement !== mobMkFreqInp) return;
      try { mobMkFreqInp.select(); } catch (_) {}
    }, 0);
  });
  mobMkFreqInp.addEventListener('input', () => {
    mobMkFreqInp.dataset.editing = '1';
  });
  mobMkFreqInp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitMobMkFreq();
      skipBlurCommit = true;
      mobMkFreqInp.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      mobMkFreqInp.dataset.editing = '';
      const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
      const u = markerInputUnit();
      mobMkFreqInp.value = mk ? (u.si ? fmtEngSI(mk.fHz) : String(Number((mk.fHz / u.div).toFixed(4)))) : '';
      skipBlurCommit = true;
      mobMkFreqInp.blur();
    }
  });
  mobMkFreqInp.addEventListener('change', () => {
    if (skipBlurCommit) return;
    commitMobMkFreq();
  });
  mobMkFreqInp.addEventListener('blur', () => {
    mobMkFreqInp.dataset.editing = '';
    if (skipBlurCommit) { skipBlurCommit = false; return; }
    commitMobMkFreq();
  });
}
const mobMkClear = document.getElementById('btn-mob-mk-clear');
if (mobMkClear) mobMkClear.addEventListener('click', () => {
  if (!state.markers.length) return;
  state.markers = [];
  state.activeMarkerId = null;
  commitHistory(true);
  updateAll(false);
  setTimeout(resizeAll, 15);
  showToast('Cleared all markers');
});
const mobMkDel = document.getElementById('btn-mob-mk-del');
if (mobMkDel) mobMkDel.addEventListener('click', () => {
  if (state.activeMarkerId == null) return;
  const delId = state.activeMarkerId;
  state.markers = (state.markers || []).filter(m => m.id !== delId);
  state.markers.forEach(m => { if (m.deltaRefId === delId) m.deltaRefId = null; });
  state.activeMarkerId = state.markers.length ? state.markers[0].id : null;
  commitHistory(true);
  updateAll(false);
  setTimeout(resizeAll, 15);
});


document.getElementById('btn-zoom-out').addEventListener('click', () => zoomActive(1 / 1.35));
document.getElementById('btn-zoom-1x').addEventListener('click', resetAllZoom);
document.getElementById('btn-zoom-in').addEventListener('click', () => zoomActive(1.35));
document.getElementById('btn-close-pop').addEventListener('click', closeChartPopover);
const closeChartPopHdrBtn = document.getElementById('btn-close-chart-pop');
if (closeChartPopHdrBtn) closeChartPopHdrBtn.addEventListener('click', closeChartPopover);

// Compare Bar Controls (+ Add, Clone, Toggle Overlays)
document.getElementById('btn-cmp-add').addEventListener('click', () => {
  if (getCircuitKeys().length >= getMaxCircuitsForMode()) {
    showToast(isPhoneUI() ? 'Mobile mode supports up to 3 circuits (use Desktop/Advanced in Settings for up to 12)' : 'Maximum 12 circuits reached');
    return;
  }
  if (state.activeWorkspace === 'inspect') {
    openInspectFilePicker();
    return;
  }
  const key = addCircuit();
  if (!key) {
    showToast('Maximum 12 circuits reached');
    return;
  }
  setActiveCircuit(key);
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  syncInputs();
  commitHistory(true);
  updateAll(true);
  showToast(`Added Circuit ${key}`);
});
document.getElementById('btn-cmp-clone').addEventListener('click', cloneActiveAndCompare);
document.getElementById('btn-cmp-both').addEventListener('click', () => {
  state.showBothCompare = state.showBothCompare === false;
  saveStorage();
  updateAll(false);
  showToast(state.showBothCompare ? 'Showing overlay circuits' : 'Showing active circuit only');
});

// Add / Templates / Clear Components (Lab Workspace)
document.getElementById('btn-open-add').addEventListener('click', () => {
  populateAddCompIcons();
  openModal('modal-add');
});
document.getElementById('btn-open-templates').addEventListener('click', () => {
  renderTemplatesModal();
  openModal('modal-templates');
});
document.getElementById('btn-clear-comps').addEventListener('click', () => {
  const cnt = getComps().length;
  if (!cnt) return;
  confirmAction(
    'Clear Circuit Network',
    `Remove all ${cnt} component${cnt > 1 ? 's' : ''} from Circuit ${state.activeCircuit}? You can still undo with Ctrl+Z.`,
    () => {
      state.circuits[state.activeCircuit] = [];
      state.selectedCompId = null;
      state.selectedElemId = null;
      state.selectedProbeIdx = null;
      commitHistory(true);
      updateAll(true);
      showToast(`Cleared Circuit ${state.activeCircuit}`);
    },
    { saveHint: true, okLabel: 'Clear All' }
  );
});
document.getElementById('btn-confirm-save').addEventListener('click', () => {
  downloadProjectFile();
});
document.getElementById('btn-confirm-alt').addEventListener('click', () => {
  closeModal('modal-confirm');
  if (typeof pendingConfirmAlt === 'function') {
    const fn = pendingConfirmAlt;
    pendingConfirmAlt = null;
    pendingConfirm = null;
    fn();
  }
});
document.getElementById('btn-confirm-ok').addEventListener('click', () => {
  closeModal('modal-confirm');
  if (typeof pendingConfirm === 'function') {
    const fn = pendingConfirm;
    pendingConfirm = null;
    pendingConfirmAlt = null;
    fn();
  }
});

document.querySelectorAll('[data-add-comp]').forEach(btn => {
  btn.addEventListener('click', () => {
    const c = createComp(btn.dataset.addComp);
    getComps().push(c);
    state.selectedCompId = c.id;
    state.selectedElemId = c.type === 'subgroup' ? (c.selectedElemId || null) : null;
    state.selectedProbeIdx = null;
    closeModal('modal-add');
    commitHistory(true);
    updateAll(true);
  });
});

// Setup Accordion (3 Groups: sim, ports, targets)
document.querySelectorAll('[data-setup]').forEach(hdr => {
  hdr.addEventListener('click', () => {
    const k = hdr.dataset.setup;
    state.setupOpen[k] = !state.setupOpen[k];
    document.getElementById(`body-${k}`).classList.toggle('hidden', !state.setupOpen[k]);
    document.getElementById(`chev-${k}`).style.transform = state.setupOpen[k] ? 'rotate(90deg)' : '';
  });
});

// Source Z_S Fixed vs .s1p Mode Handlers
document.querySelectorAll('[data-source-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = btn.dataset.sourceMode;
    state.sourceMode = m;
    if (m === 's1p' && !state.sourceS1P) {
      const s1 = generateSampleS1P();
      state.sourceS1P = { fileName: (s1.fileName || s1.name), tsData: parseTouchstone(s1.text) };
      showToast('Loaded Sample .s1p source');
    }
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    commitHistory(true);
    updateAll(false);
  });
});
document.getElementById('btn-source-s1p-info').addEventListener('click', () => {
  if (!state.sourceS1P || !state.sourceS1P.tsData) {
    showToast('No .s1p source file loaded');
    return;
  }
  showTouchstoneMeta(state.sourceS1P.fileName || 'Source .s1p Info', state.sourceS1P.fileName, '', state.sourceS1P.tsData);
});
document.getElementById('inp-source-s1p-file').addEventListener('click', (e) => { e.target.value = ''; });
document.getElementById('inp-source-s1p-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    const chk = parseTouchstoneFile(f.name, rd.result);
    if (!chk.ok) { showToast(chk.error); return; }
    const p = chk.parsed;
    const rawPorts = p.rawPorts || p.ports || 1;
    const single = extractTouchstoneSinglePort(p, 1);
    if (!single) { showToast('Could not extract port 1'); return; }
    _rawPortTS.ZS = rawPorts >= 2 ? p : null;
    state.sourceMode = 's1p';
    state.sourceS1P = { fileName: f.name, tsData: single, rawPorts, targetPort: 1 };
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    commitHistory(true);
    updateAll(false);
    showToast(rawPorts >= 2 ? `Loaded ${f.name} (P1/${rawPorts}) as Source ZS` : `Loaded ${f.name} as Source ZS`);
  };
  rd.readAsText(f);
});
const selSrcPortEl = document.getElementById('sel-source-s1p-port');
if (selSrcPortEl) selSrcPortEl.addEventListener('change', () => {
  const raw = _rawPortTS.ZS;
  if (!raw || !state.sourceS1P) return;
  const portIdx = parseInt(selSrcPortEl.value, 10) || 1;
  const single = extractTouchstoneSinglePort(raw, portIdx);
  if (!single) { showToast(`Could not extract port ${portIdx}`); return; }
  state.sourceS1P.tsData = single;
  state.sourceS1P.targetPort = portIdx;
  syncActivePortsToCircuit();
  commitHistory(true);
  updateAll(false);
  showToast(`Source ZS switched to P${portIdx}`);
});
document.getElementById('btn-source-s1p-sample').addEventListener('click', () => {
  _rawPortTS.ZS = null;
  state.sourceMode = 's1p';
  const s1 = generateSampleS1P(); state.sourceS1P = { fileName: (s1.fileName || s1.name), tsData: parseTouchstone(s1.text), rawPorts: 1, targetPort: 1 };
  autoEnableSchemPortsIfNeeded();
  syncActivePortsToCircuit();
  commitHistory(true);
  updateAll(false);
  showToast('Loaded Sample .s1p source');
});

// Load Z_L Fixed vs .sNp Mode Handlers
document.querySelectorAll('[data-load-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const m = btn.dataset.loadMode;
    state.loadMode = m;
    if (m === 's1p' && !state.loadS1P) {
      _rawPortTS.ZL = null;
      const s1 = generateSampleS1P();
      state.loadS1P = { fileName: (s1.fileName || s1.name), tsData: parseTouchstone(s1.text), rawPorts: 1, targetPort: 1 };
      showToast('Loaded Sample Antenna .s1p load');
    }
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    commitHistory(true);
    updateAll(false);
  });
});
document.getElementById('btn-load-s1p-info').addEventListener('click', () => {
  if (!state.loadS1P || !state.loadS1P.tsData) {
    showToast('No .s1p load file loaded');
    return;
  }
  showTouchstoneMeta(state.loadS1P.fileName || 'Load .s1p Info', state.loadS1P.fileName, '', state.loadS1P.tsData);
});
document.getElementById('inp-load-s1p-file').addEventListener('click', (e) => { e.target.value = ''; });
document.getElementById('inp-load-s1p-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    const chk = parseTouchstoneFile(f.name, rd.result);
    if (!chk.ok) { showToast(chk.error); return; }
    const p = chk.parsed;
    const rawPorts = p.rawPorts || p.ports || 1;
    const single = extractTouchstoneSinglePort(p, 1);
    if (!single) { showToast('Could not extract port 1'); return; }
    _rawPortTS.ZL = rawPorts >= 2 ? p : null;
    state.loadMode = 's1p';
    state.loadS1P = { fileName: f.name, tsData: single, rawPorts, targetPort: 1 };
    state.loadS1PPasteOpen = false;
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    commitHistory(true);
    updateAll(false);
    showToast(rawPorts >= 2 ? `Loaded ${f.name} (P1/${rawPorts}) as Load ZL` : `Loaded ${f.name} as Load ZL`);
  };
  rd.readAsText(f);
});
const selLoadPortEl = document.getElementById('sel-load-s1p-port');
if (selLoadPortEl) selLoadPortEl.addEventListener('change', () => {
  const raw = _rawPortTS.ZL;
  if (!raw || !state.loadS1P) return;
  const portIdx = parseInt(selLoadPortEl.value, 10) || 1;
  const single = extractTouchstoneSinglePort(raw, portIdx);
  if (!single) { showToast(`Could not extract port ${portIdx}`); return; }
  state.loadS1P.tsData = single;
  state.loadS1P.targetPort = portIdx;
  syncActivePortsToCircuit();
  commitHistory(true);
  updateAll(false);
  showToast(`Load ZL switched to P${portIdx}`);
});
document.getElementById('btn-load-s1p-sample').addEventListener('click', () => {
  _rawPortTS.ZL = null;
  state.loadMode = 's1p';
  const s1 = generateSampleS1P(); state.loadS1P = { fileName: (s1.fileName || s1.name), tsData: parseTouchstone(s1.text), rawPorts: 1, targetPort: 1 };
  autoEnableSchemPortsIfNeeded();
  syncActivePortsToCircuit();
  commitHistory(true);
  updateAll(false);
  showToast('Loaded Sample Antenna .s1p');
});

// Unified Port Controls (Per-Circuit Synchronized)
document.querySelectorAll('[data-port-reset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const [which, axis] = btn.dataset.portReset.split(':');
    if (!state[which]) return;
    state[which][axis] = axis === 're' ? Math.max(which === 'ZS' ? 0.5 : 0, state.Z0 || 50) : 0;
    syncActivePortsToCircuit();
    syncPortControls();
    commitHistory(true);
    updateAll(false);
  });
});
document.querySelectorAll('[data-port-adj]').forEach(btn => {
  btn.addEventListener('click', () => {
    const w = btn.dataset.portAdj;
    state.portCfg[w].adjOpen = !state.portCfg[w].adjOpen;
    syncUIStates();
  });
});
document.querySelectorAll('[data-port-nudge]').forEach(btn => {
  const [which, axis, dirStr] = btn.dataset.portNudge.split(':');
  const dir = parseInt(dirStr, 10);
  attachHoldRepeat(btn, () => {
    const cfg = state.portCfg[which];
    const step = axis === 're' ? cfg.rStep : cfg.xStep;
    const minRe = which === 'ZS' ? 0.5 : 0;
    let next = Math.round((state[which][axis] + dir * step) * 1e6) / 1e6;
    if (axis === 're' && next < minRe) {
      next = minRe;
      showToast(`Minimum ${which === 'ZS' ? 'RS' : 'RL'} is ${minRe}\u00A0Ω`);
    }
    state[which][axis] = next;
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    syncPortControls();
    updateAll(false);
  }, () => commitHistory(true));
});
document.querySelectorAll('[data-pc]').forEach(inp => {
  const [which, key] = inp.dataset.pc.split(':');
  const getCfgVal = () => state.portCfg[which][key];
  bindExprField(inp, {
    label: `${which} ${key}`,
    min: key.endsWith('Step') ? 0.01 : (key === 'rMin' ? (which === 'ZS' ? 0.5 : 0) : -50000),
    max: 50000,
    getPrev: getCfgVal,
    onValid: (raw) => {
      const cfg = state.portCfg[which];
      if (key.endsWith('Step')) cfg[key] = Math.max(0.01, raw);
      else if (key === 'rMin') {
        cfg.rMin = Math.max(which === 'ZS' ? 0.5 : 0, raw);
        if (cfg.rMax <= cfg.rMin) cfg.rMax = cfg.rMin + 1;
      } else if (key === 'rMax') cfg.rMax = Math.max(cfg.rMin + 1, raw);
      else if (key === 'xMin') {
        cfg.xMin = raw;
        if (cfg.xMax <= cfg.xMin) cfg.xMax = cfg.xMin + 1;
      } else if (key === 'xMax') cfg.xMax = Math.max(cfg.xMin + 1, raw);
      syncPortControls();
      commitHistory(true);
    }
  });
});

const bindPortAxis = (sliderId, numId, which, axis) => {
  const sl = document.getElementById(sliderId);
  const nm = document.getElementById(numId);
  guardSlider(sl);
  const minRe = which === 'ZS' ? 0.5 : 0;
  sl.addEventListener('input', () => {
    let v = parseFloat(sl.value);
    if (!Number.isFinite(v)) return;
    if (axis === 're') v = Math.max(minRe, v);
    state[which][axis] = Math.round(v * 100) / 100;
    autoEnableSchemPortsIfNeeded();
    syncActivePortsToCircuit();
    nm.value = state[which][axis];
    updateAll(false);
  });
  sl.addEventListener('change', () => commitHistory(true));
  const lbl = `${which === 'ZS' ? 'Source' : 'Load'} ${axis === 're' ? 'R' : 'X'} (Ω)`;
  bindExprField(nm, {
    label: lbl,
    min: axis === 're' ? minRe : -1e6,
    max: 1e6,
    getPrev: () => state[which][axis],
    format: v => String(Math.round(v * 10000) / 10000),
    onPreview: (v) => {
      state[which][axis] = Math.round(v * 10000) / 10000;
      autoEnableSchemPortsIfNeeded();
      syncActivePortsToCircuit();
      const cfg = state.portCfg[which];
      const lo = axis === 're' ? cfg.rMin : cfg.xMin;
      const hi = axis === 're' ? cfg.rMax : cfg.xMax;
      sl.value = Math.max(lo, Math.min(hi, state[which][axis]));
      commitHistory(false);
      updateAll(false);
    },
    onValid: (v) => {
      state[which][axis] = Math.round(v * 10000) / 10000;
      autoEnableSchemPortsIfNeeded();
      syncActivePortsToCircuit();
      const cfg = state.portCfg[which];
      const lo = axis === 're' ? cfg.rMin : cfg.xMin;
      const hi = axis === 're' ? cfg.rMax : cfg.xMax;
      sl.value = Math.max(lo, Math.min(hi, state[which][axis]));
      commitHistory(true);
      updateAll(false);
    }
  });
};
bindPortAxis('slider-rs', 'num-rs', 'ZS', 're');
bindPortAxis('slider-xs', 'num-xs', 'ZS', 'im');
bindPortAxis('slider-rl', 'num-rl', 'ZL', 're');
bindPortAxis('slider-xl', 'num-xl', 'ZL', 'im');

// Settings & Modals (Separate About & References + Frequency/Impedance/S11 Formats + PWA Install)
document.querySelectorAll('[data-ui-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const prevEff = getEffectiveUiMode();
    state.uiMode = btn.dataset.uiMode;
    const eff = getEffectiveUiMode();
    const mapped = eff === 'mobile' ? 'basic' : (eff === 'advanced' ? 'advanced' : 'standard');
    switchMode(mapped);
    const rank = m => (m === 'advanced' ? 2 : (m === 'desktop' ? 1 : 0));
    let downgradeToast = null;
    if (rank(eff) < rank(prevEff)) {
      if (prevEff === 'advanced') {
        state.showStabilityCircles = false;
        state.deltaMode = false;
      }
      let hasAdvComps = false;
      let hasAttenInMob = false;
      let hasParasitics = false;
      let hasTolerances = false;
      const checkParasitic = (obj) => obj && (
        Number(obj.q) > 0 || Number(obj.esr) > 0 || Number(obj.srf) > 0 ||
        Number(obj.esl) > 0 || Number(obj.lp) > 0 || Number(obj.cp) > 0 ||
        Number(obj.loss) > 0 || Number(obj.ilDb) > 0 || Number(obj.lm) > 0 ||
        Boolean(obj.nlEnabled)
      );
      const keys = getCircuitKeys();
      for (const k of keys) {
        const list = (state.circuits && state.circuits[k]) || [];
        for (const c of list) {
          if (!c) continue;
          if (ADV_ONLY_COMP_TYPES.has(c.type) || c.type === 'subgroup') hasAdvComps = true;
          if (eff === 'mobile' && c.type === 'atten') hasAttenInMob = true;
          if (checkParasitic(c)) hasParasitics = true;
          if (Number(c.tolVal) > 0) hasTolerances = true;
          if (c.type === 'subgroup' && Array.isArray(c.elements)) {
            for (const el of c.elements) {
              if (checkParasitic(el)) hasParasitics = true;
              if (Number(el && el.tolVal) > 0) hasTolerances = true;
            }
          }
        }
      }
      const hasExtraCircuits = keys.length > getMaxCircuitsForMode();
      const kept = [];
      const paused = [];
      if (hasAdvComps) kept.push('advanced components');
      else if (hasAttenInMob) kept.push('attenuator');
      if (hasExtraCircuits) kept.push('extra circuits');
      if (hasParasitics) paused.push('parasitics');
      if (hasTolerances) paused.push('tolerances');
      if (kept.length > 0 || paused.length > 0) {
        const targetHint = (hasAdvComps || hasParasitics || hasTolerances)
          ? 'Advanced'
          : (eff === 'mobile' ? 'Desktop/Advanced' : 'Advanced');
        const lbl = eff === 'mobile' ? 'Mobile' : (eff === 'advanced' ? 'Advanced' : 'Desktop');
        const parts = [];
        if (kept.length) parts.push(`kept ${kept.join(', ')} intact`);
        if (paused.length) parts.push(`paused ${paused.join(', ')}`);
        downgradeToast = `UI Mode: ${lbl} — ${parts.join('; ')} (switch back to ${targetHint} to edit)`;
      }
    }
    syncViewportClass();
    saveStorage();
    syncInputs();
    if (state.activeWorkspace === 'generate') {
      syncGenControls();
      uiRunGeneratorSynthesis(false);
    }
    syncUIStates();
    updateAll(true);
    setTimeout(resizeAll, 25);
    const lbl = eff === 'mobile' ? 'Mobile' : (eff === 'advanced' ? 'Advanced' : 'Desktop');
    showToast(downgradeToast || `UI Mode: ${lbl}`);
  });
});
document.querySelectorAll('[data-ui-theme]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.uiTheme = btn.dataset.uiTheme;
    applyUITheme();
    saveStorage();
    updateAll(false);
    const lbl = state.uiTheme === 'light' ? 'Light' : (state.uiTheme === 'system' ? 'System' : 'Dark');
    showToast(`Theme: ${lbl}`);
  });
});
document.querySelectorAll('[data-freq-pref]').forEach(btn => {
  btn.addEventListener('click', () => {
    const pref = btn.dataset.freqPref;
    const oldFHz = getFreqHz();
    const oldBwHz = state.bwVal * state.bwUnit;
    state.freqUnitPref = pref;
    const fixedDiv = prefUnitDivisor();
    if (fixedDiv) {
      const ratio = state.f0Unit / fixedDiv;
      state.f0Unit = fixedDiv;
      state.f0Val = Number((oldFHz / fixedDiv).toFixed(4));
      state.f0Cfg.min = Number(Math.max(0.001, state.f0Cfg.min * ratio).toFixed(4));
      state.f0Cfg.max = Number(Math.max(state.f0Cfg.min + 0.1, state.f0Cfg.max * ratio).toFixed(4));
      state.f0Cfg.step = Number(Math.max(0.0001, state.f0Cfg.step * ratio).toFixed(4));
      state.bwUnit = fixedDiv;
      state.bwVal = Number((oldBwHz / fixedDiv).toFixed(4));
    }
    syncInputs();
    if (state.activeWorkspace === 'generate') syncGenControls();
    saveStorage();
    updateAll(false);
  });
});

document.querySelectorAll('[data-z-fmt]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.zFormat = btn.dataset.zFmt;
    saveStorage();
    updateAll(false);
  });
});

document.querySelectorAll('[data-s11-fmt]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.s11Format = btn.dataset.s11Fmt;
    saveStorage();
    updateAll(false);
  });
});

document.querySelectorAll('[data-unit-sys]').forEach(btn => {
  btn.addEventListener('click', () => {
    const u = btn.dataset.unitSys;
    state.unitSystem = u;
    const applyUnits = (circMap) => {
      if (!circMap) return;
      Object.values(circMap).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(c => {
          if (c && c.physUnit) c.physUnit = u === 'metric' ? 'mm' : 'mil';
        });
      });
    };
    applyUnits(state.circuits);
    if (state.workspaces) {
      if (state.workspaces.inspect) applyUnits(state.workspaces.inspect.circuits);
      if (state.workspaces.generate) applyUnits(state.workspaces.generate.circuits);
      if (state.workspaces.lab) applyUnits(state.workspaces.lab.circuits);
    }
    saveStorage();
    updateAll(true);
  });
});
document.querySelectorAll('[data-schem-std]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.schematicStd = btn.dataset.schemStd;
    populateAddCompIcons();
    saveStorage();
    updateAll(false);
  });
});
document.querySelectorAll('[data-color-comps]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.colorComponents = btn.dataset.colorComps !== 'off';
    document.body.classList.toggle('mono-comps', state.colorComponents === false);
    saveStorage();
    syncUIStates();
    updateAll(true);
  });
});
document.getElementById('chk-schem-vals').addEventListener('change', (e) => {
  state.schemShowVals = e.target.checked;
  saveStorage();
  updateAll(false);
});
document.getElementById('chk-schem-ports').addEventListener('change', (e) => {
  state.schemShowPorts = e.target.checked;
  state._userHidSchemPorts = !e.target.checked;
  saveStorage();
  updateAll(false);
});
const chkSchemProbesEl = document.getElementById('chk-schem-probes');
if (chkSchemProbesEl) chkSchemProbesEl.addEventListener('change', (e) => {
  state.showSchemProbes = e.target.checked;
  if (!e.target.checked) state.selectedProbeIdx = null;
  saveStorage();
  updateAll(true);
});
const chkSchemMonoEl = document.getElementById('chk-schem-mono');
if (chkSchemMonoEl) chkSchemMonoEl.addEventListener('change', (e) => {
  state.colorComponents = !e.target.checked;
  document.body.classList.toggle('mono-comps', state.colorComponents === false);
  saveStorage();
  updateAll(true);
});
const btnAddRegTargetEl = document.getElementById('btn-add-region-target');
if (btnAddRegTargetEl) btnAddRegTargetEl.addEventListener('click', () => addTargetRegion('target'));
const btnAddRegForbidEl = document.getElementById('btn-add-region-forbid');
if (btnAddRegForbidEl) btnAddRegForbidEl.addEventListener('click', () => addTargetRegion('forbidden'));
document.getElementById('btn-open-refs').addEventListener('click', () => {
  closeModal('modal-settings');
  openInfoModal('refs');
});
const openWelcomeBtnEl = document.getElementById('btn-open-welcome');
if (openWelcomeBtnEl) {
  openWelcomeBtnEl.addEventListener('click', () => {
    closeModal('modal-settings');
    openWelcomeModal(true);
  });
}
document.getElementById('btn-open-about').addEventListener('click', () => {
  closeModal('modal-settings');
  openInfoModal('about');
});
document.getElementById('btn-install-pwa').addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  try { await deferredInstallPrompt.userChoice; } catch (_) {}
  deferredInstallPrompt = null;
  document.getElementById('btn-install-pwa').classList.add('hidden');
});

// Inline Reset Buttons at Bottom of Global Settings (All guarded with confirmation popups!)
document.getElementById('btn-do-reset-data').addEventListener('click', () => {
  closeModal('modal-settings');
  confirmAction(
    'Reset Data?',
    'Clear all circuits, components, Touchstone files, markers, and project headings across workspaces? Global settings and plot layout are preserved.',
    () => {
      resetDataOnly(); isDirty = false;
      syncInputs();
      if (state.activeWorkspace === 'generate') initGenerateWorkspaceView();
      else syncGenControls();
      commitHistory(true);
      updateAll(true);
      setTimeout(resizeAll, 20);
      showToast('Reset circuit data & headings');
    },
    { saveHint: hasOngoingWork(), okLabel: 'Reset Data' }
  );
});
document.getElementById('btn-do-reset-layout').addEventListener('click', () => {
  closeModal('modal-settings');
  confirmAction(
    'Reset Layout?',
    'Reset plot layout, split ratios, zoom, and resizable pane sizes to defaults? Your circuits and Touchstone files are preserved.',
    () => {
      resetLayoutOnly();
      expandedSlotIdx = null;
      document.documentElement.style.removeProperty('--top-pane-h');
      document.documentElement.style.removeProperty('--left-pane-w');
      applyPaneSizeVars();
      resetAllZoom();
      syncInputs();
      saveStorage();
      updateAll(true);
      requestAnimationFrame(() => resizeAll());
      setTimeout(resizeAll, 60);
      showToast('Reset plot layout & pane sizes');
    },
    { saveHint: false, okLabel: 'Reset Layout' }
  );
});
document.getElementById('btn-do-reset-all').addEventListener('click', () => {
  closeModal('modal-settings');
  confirmAction(
    'Reset Everything?',
    'Reset all circuits, Touchstone files, plot layouts, and global settings back to factory defaults?',
    () => {
      resetState(); isDirty = false;
      expandedSlotIdx = null;
      try { localStorage.removeItem(WELCOME_SEEN_KEY); } catch (_) {}
      document.documentElement.style.removeProperty('--top-pane-h');
      document.documentElement.style.removeProperty('--left-pane-w');
      syncViewportClass();
      applyUITheme();
      const eff = getEffectiveUiMode();
      switchMode(eff === 'mobile' ? 'basic' : 'standard');
      syncViewportClass();
      applyPaneSizeVars();
      resetAllZoom();
      populateAddCompIcons();
      syncInputs();
      syncGenControls();
      syncUIStates();
      syncGlobalTitleUI();
      syncValueLocksUI();
      commitHistory(true);
      updateAll(true);
      requestAnimationFrame(() => resizeAll());
      setTimeout(resizeAll, 60);
      showToast('All settings & workspaces reset');
      setTimeout(() => openWelcomeModal(true), 80);
    },
    { saveHint: hasOngoingWork(), okLabel: 'Reset All' }
  );
});

// Touchstone Raw Data Table Format Switcher (RI / MA / DB)
document.querySelectorAll('[data-ts-tbl-fmt]').forEach(btn => {
  btn.addEventListener('click', () => {
    tsTableState.fmt = btn.dataset.tsTblFmt || 'RI';
    renderTouchstoneTableModal();
  });
});

document.querySelectorAll('[data-close-modal]').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
});
document.querySelectorAll('[data-backdrop]').forEach(bg => {
  bg.addEventListener('click', (e) => {
    if (e.target === bg) closeModal(bg.dataset.backdrop);
  });
});

// Project File Save / Open Handlers (Native Location Pickers with Fallback)
document.getElementById('btn-proj-dl').addEventListener('click', downloadProjectFile);
const btnProjPreset = document.getElementById('btn-proj-save-preset');
if (btnProjPreset) btnProjPreset.addEventListener('click', downloadPresetFile);
document.getElementById('btn-proj-open').addEventListener('click', openProjectFileWithPicker);
document.getElementById('inp-proj-file').addEventListener('click', (e) => { e.target.value = ''; });
document.getElementById('inp-proj-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => loadProjectText(rd.result, f.name);
  rd.readAsText(f);
});

// Export Touchstone (.s1p / .s2p) Inputs & Save Button
[
  ['exp-fstart', 'pts'],
  ['exp-fstop', 'pts'],
  ['exp-pts', 'pts'],
  ['exp-step', 'step']
].forEach(([id, mode]) => {
  const el = document.getElementById(id);
  if (!el) return;
  let skipChg = false;
  el.addEventListener('input', () => syncExportStep(mode, false));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); skipChg = true; syncExportStep(mode, true); }
  });
  el.addEventListener('change', () => {
    if (skipChg) { skipChg = false; return; }
    syncExportStep(mode, true);
  });
});
document.getElementById('exp-fmt').addEventListener('change', refreshExportPreview);

document.getElementById('btn-dl-s2p').addEventListener('click', async () => {
  const txt = buildCurrentExportText();
  const ext = exportPorts === 1 ? 's1p' : 's2p';
  const k = getActiveExportKey();
  const meta = getCircuitMeta(k);
  const rawName = (meta && meta.name && meta.name !== `Circuit ${k}`) ? meta.name.replace(/\.s\d+p$|\.ts$/i, '') : (state.fsTitle || '');
  const base = rawName.trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || `smithlab_${k}`;
  const res = await saveTextWithPicker(txt, `${base}.${ext}`, `Touchstone .${ext} File`, 'application/octet-stream', [`.${ext}`]);
  if (res.saved) {
    closeModal('modal-export-ts');
    showToast(`Saved ${res.name}`);
  }
});

// Color Hex Live Preview & Apply
const hexInp = document.getElementById('color-hex-inp');
const hexPreview = document.getElementById('color-hex-preview');
const parseHexColor = (raw) => {
  const s = (raw || '').trim();
  const norm = s.startsWith('#') ? s : `#${s}`;
  return /^#[0-9a-fA-F]{6}$/.test(norm) ? norm : null;
};
hexInp.addEventListener('input', () => {
  const valid = parseHexColor(hexInp.value);
  if (valid) {
    hexPreview.style.background = valid;
    hexPreview.style.borderColor = 'var(--blue)';
  } else {
    hexPreview.style.borderColor = 'var(--border)';
  }
});
document.getElementById('btn-apply-hex').addEventListener('click', () => {
  const valid = parseHexColor(hexInp.value);
  if (valid) setCompCol(valid);
  else showToast('Enter valid hex, e.g. #6fa8e8');
});

// Fullscreen Controls + Device-Profile Save / Share Image Modal
document.getElementById('btn-fs-custom').addEventListener('click', toggleFsCustom);
document.getElementById('btn-fs-save').addEventListener('click', () => openImageExportModal(openModal));
document.getElementById('btn-fs-exit').addEventListener('click', closeFullscreen);
const fsEditHeadingsBtn = document.getElementById('btn-fs-edit-headings');
if (fsEditHeadingsBtn) {
  fsEditHeadingsBtn.addEventListener('click', openHeadingsModal);
}
['fsc-brand', 'fsc-siminfo', 'fsc-zingam', 'fsc-rlvswr', 'fsc-targets', 'fsc-markers', 'fsc-schem', 'fsc-mono-comps', 'fsc-active-only', 'fsc-all-schems'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('change', syncFsVisibility);
});

document.querySelectorAll('[data-img-size]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.imgExportSize = btn.dataset.imgSize;
    saveStorage();
    refreshImageExportPreview();
  });
});
let imgCustomTimer = null;
const applyCustomImgDims = (strict = false) => {
  const wEl = document.getElementById('inp-img-w');
  const hEl = document.getElementById('inp-img-h');
  if (!wEl || !hEl) return;
  const evW = evalMathExpr(wEl.value);
  if (evW.ok && evW.value >= 400 && evW.value <= 5000) {
    state.imgCustomW = Math.round(evW.value);
    wEl.classList.remove('input-invalid');
    if (strict) wEl.value = String(state.imgCustomW);
  } else if (strict) {
    wEl.value = String(state.imgCustomW || 1600);
    flashInvalidInput(wEl, `Image Width: ${evW.ok ? 'must be 400–5000 px' : evW.error}`);
  }
  const hStr = hEl.value.trim();
  if (!hStr) {
    state.imgCustomH = '';
    hEl.classList.remove('input-invalid');
  } else {
    const evH = evalMathExpr(hStr);
    if (evH.ok && evH.value >= 300 && evH.value <= 5000) {
      state.imgCustomH = Math.round(evH.value);
      hEl.classList.remove('input-invalid');
      if (strict) hEl.value = String(state.imgCustomH);
    } else if (strict) {
      hEl.value = state.imgCustomH === '' ? '' : String(state.imgCustomH);
      flashInvalidInput(hEl, `Image Height: ${evH.ok ? 'must be 300–5000 px' : evH.error}`);
    }
  }
  saveStorage();
  refreshImageExportPreview();
};
['inp-img-w', 'inp-img-h'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  let skipChg = false;
  el.addEventListener('input', () => {
    if (imgCustomTimer) clearTimeout(imgCustomTimer);
    imgCustomTimer = setTimeout(() => applyCustomImgDims(false), 180);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      skipChg = true;
      if (imgCustomTimer) { clearTimeout(imgCustomTimer); imgCustomTimer = null; }
      applyCustomImgDims(true);
    }
  });
  el.addEventListener('change', () => {
    if (skipChg) { skipChg = false; return; }
    if (imgCustomTimer) { clearTimeout(imgCustomTimer); imgCustomTimer = null; }
    applyCustomImgDims(true);
  });
});
document.querySelectorAll('[data-img-theme]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.imgExportTheme = btn.dataset.imgTheme;
    state._imgExportThemeUserSet = true;
    saveStorage();
    refreshImageExportPreview();
  });
});
document.getElementById('btn-png-save').addEventListener('click', () => {
  const fnEl = document.getElementById('inp-png-filename');
  executeImageExport(false, showToast, fnEl ? fnEl.value : '');
});
document.getElementById('btn-png-share').addEventListener('click', () => executeImageExport(true, showToast));

function bindFreqField(el, { label = 'Frequency', getPrevHz, getUnitDiv, minHz = 1, onPreviewHz, onValidHz }) {
  if (!el) return;
  let skipChg = false;
  const parseEl = () => {
    const div = isSiFreqMode() ? 1 : (getUnitDiv() || 1);
    return parseFreqExpr(el.value, div);
  };
  const fmtVal = (hz) => {
    if (isSiFreqMode()) return fmtEngSI(hz);
    const div = getUnitDiv() || 1;
    return String(Math.round((hz / div) * 100000) / 100000);
  };
  el.addEventListener('input', () => {
    const ev = parseEl();
    if (!ev.ok || !(ev.hz >= minHz)) return;
    el.classList.remove('input-invalid');
    if (onPreviewHz) onPreviewHz(ev.hz, ev.hadUnit);
  });
  const commit = () => {
    const ev = parseEl();
    if (!ev.ok || !(ev.hz >= minHz)) {
      const prev = getPrevHz();
      el.value = fmtVal(prev);
      flashInvalidInput(el, `${label}: ${ev.ok ? 'value out of range' : ev.error}`);
      return;
    }
    el.classList.remove('input-invalid');
    if (onValidHz) onValidHz(ev.hz, ev.hadUnit);
    if (document.activeElement !== el || !isSiFreqMode()) {
      el.value = fmtVal(ev.hz);
    }
  };
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      skipChg = true;
      commit();
    }
  });
  el.addEventListener('change', () => {
    if (skipChg) { skipChg = false; return; }
    commit();
  });
}

// Frequency f0 (Input + Slider + Nudge + Adjuster), Z0, Targets & Sweep
const f0SliderEl = document.getElementById('slider-f0');
guardSlider(f0SliderEl);
f0SliderEl.addEventListener('input', () => {
  const v = parseFloat(f0SliderEl.value);
  if (!Number.isFinite(v)) return;
  state.f0Val = Math.max(0.001, Math.round(v * 10000) / 10000);
  document.getElementById('inp-f0').value = isSiFreqMode() ? fmtEngSI(getFreqHz()) : state.f0Val;
  updateAll(false);
});
f0SliderEl.addEventListener('change', () => commitHistory(true));

document.getElementById('btn-f0-nudge-dn').addEventListener('click', () => {
  const step = (state.f0Cfg && state.f0Cfg.step) || defaultF0CfgForUnit(state.f0Unit).step;
  state.f0Val = Math.max(0.001, Math.round((state.f0Val - step) * 10000) / 10000);
  syncF0Controls();
  commitHistory(true);
  updateAll(false);
});
document.getElementById('btn-f0-nudge-up').addEventListener('click', () => {
  const step = (state.f0Cfg && state.f0Cfg.step) || defaultF0CfgForUnit(state.f0Unit).step;
  state.f0Val = Math.max(0.001, Math.round((state.f0Val + step) * 10000) / 10000);
  syncF0Controls();
  commitHistory(true);
  updateAll(false);
});
document.getElementById('btn-f0-adj').addEventListener('click', () => {
  state.f0Cfg.adjOpen = !state.f0Cfg.adjOpen;
  syncUIStates();
});
['f0-min', 'f0-max', 'f0-step'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  bindExprField(el, {
    label: id === 'f0-min' ? 'f₀ Min' : (id === 'f0-max' ? 'f₀ Max' : 'f₀ Step'),
    min: id === 'f0-step' ? 0.0001 : 0.001,
    getPrev: () => (id === 'f0-min' ? state.f0Cfg.min : (id === 'f0-max' ? state.f0Cfg.max : state.f0Cfg.step)),
    validate: id === 'f0-max' ? (v => v <= state.f0Cfg.min ? 'must be > f₀ Min' : null) : null,
    onValid: (v) => {
      if (id === 'f0-min') {
        state.f0Cfg.min = Math.max(0.001, v);
        if (state.f0Cfg.max <= state.f0Cfg.min) state.f0Cfg.max = state.f0Cfg.min + 0.001;
      } else if (id === 'f0-max') {
        state.f0Cfg.max = Math.max(state.f0Cfg.min + 0.001, v);
      } else {
        state.f0Cfg.step = Math.max(0.0001, v);
      }
      syncF0Controls();
      commitHistory(true);
    }
  });
});

bindFreqField(document.getElementById('inp-f0'), {
  label: 'f₀',
  minHz: 1,
  getPrevHz: () => getFreqHz(),
  getUnitDiv: () => state.f0Unit,
  onPreviewHz: (hz) => {
    state.f0Val = Number((hz / state.f0Unit).toPrecision(8));
    syncF0Controls();
    commitHistory(false);
    updateAll(false);
  },
  onValidHz: (hz) => {
    state.f0Val = Number((hz / state.f0Unit).toPrecision(8));
    syncF0Controls();
    commitHistory(true);
    updateAll(false);
  }
});
document.getElementById('sel-f0-unit').addEventListener('change', (e) => {
  const newUnit = parseFloat(e.target.value);
  state.f0Unit = newUnit;
  const def = defaultF0CfgForUnit(newUnit);
  const wasAdjOpen = Boolean(state.f0Cfg && state.f0Cfg.adjOpen);
  state.f0Cfg = {
    min: Math.min(def.min, state.f0Val),
    max: Math.max(def.max, state.f0Val * 1.5),
    step: def.step,
    adjOpen: wasAdjOpen
  };
  syncF0Controls();
  commitHistory(true);
  updateAll(false);
});
bindExprField(document.getElementById('inp-z0'), {
  label: 'Z₀ (Ω)',
  min: 1,
  max: 1000,
  getPrev: () => state.Z0,
  format: v => String(Math.round(v * 10000) / 10000),
  onPreview: (v) => {
    state.Z0 = v;
    autoEnableSchemPortsIfNeeded();
    commitHistory(false);
    updateAll(false);
  },
  onValid: (v) => {
    state.Z0 = v;
    autoEnableSchemPortsIfNeeded();
    commitHistory(true);
    updateAll(false);
  }
});

document.getElementById('chk-target-match').addEventListener('change', (e) => {
  state.targets.matchEnabled = e.target.checked;
  commitHistory(true);
  updateAll(false);
});
document.getElementById('sel-target-mode').addEventListener('change', (e) => {
  const rho = getTargetRho();
  state.targets.matchMode = e.target.value;
  if (e.target.value === 'rl') {
    state.targets.matchVal = Math.round((-20 * Math.log10(Math.max(1e-4, rho))) * 10) / 10;
  } else {
    state.targets.matchVal = Math.round(((1 + rho) / Math.max(1e-4, 1 - rho)) * 100) / 100;
  }
  document.getElementById('inp-target-val').value = state.targets.matchVal;
  commitHistory(true);
  updateAll(false);
});
bindExprField(document.getElementById('inp-target-val'), {
  label: 'Match Target',
  min: 0.1,
  max: 100,
  validate: v => state.targets.matchMode === 'vswr' && v < 1.001 ? 'VSWR must be ≥ 1.001' : null,
  getPrev: () => state.targets.matchVal,
  format: v => String(Math.round(v * 1000) / 1000),
  onPreview: (v) => {
    state.targets.matchVal = v;
    commitHistory(false);
    updateAll(false);
  },
  onValid: (v) => {
    state.targets.matchVal = v;
    commitHistory(true);
    updateAll(false);
  }
});
document.getElementById('chk-target-q').addEventListener('change', (e) => {
  state.targets.qEnabled = e.target.checked;
  commitHistory(true);
  updateAll(false);
});
bindExprField(document.getElementById('inp-target-q'), {
  label: 'Max Q Target',
  min: 0.1,
  max: 100,
  getPrev: () => state.targets.qVal,
  format: v => String(Math.round(v * 1000) / 1000),
  onPreview: (v) => {
    state.targets.qVal = v;
    commitHistory(false);
    updateAll(false);
  },
  onValid: (v) => {
    state.targets.qVal = v;
    commitHistory(true);
    updateAll(false);
  }
});
const refChkEl = document.getElementById('chk-target-ref');
if (refChkEl) refChkEl.addEventListener('change', (e) => {
  state.targets.refEnabled = e.target.checked;
  commitHistory(true);
  updateAll(false);
});
const lzChkEl = document.getElementById('chk-target-lzones');
if (lzChkEl) lzChkEl.addEventListener('change', (e) => {
  state.targets.lMatchZones = e.target.checked;
  commitHistory(true);
  updateAll(false);
});
const lzSelEl = document.getElementById('sel-target-lzone-mode');
if (lzSelEl) lzSelEl.addEventListener('change', (e) => {
  state.targets.lMatchZoneMode = ['yinyang', 'rg', 'both'].includes(e.target.value) ? e.target.value : 'yinyang';
  state.targets.lMatchZones = true;
  syncInputs();
  commitHistory(true);
  updateAll(false);
});
bindExprField(document.getElementById('inp-target-ref-re'), {
  label: 'Ref R (Ω)',
  min: 0,
  max: 5000,
  getPrev: () => state.targets.refRe,
  format: v => String(Math.round(v * 1000) / 1000),
  onPreview: (v) => {
    state.targets.refRe = v;
    commitHistory(false);
    updateAll(false);
  },
  onValid: (v) => {
    state.targets.refRe = v;
    commitHistory(true);
    updateAll(false);
  }
});
bindExprField(document.getElementById('inp-target-ref-im'), {
  label: 'Ref X (Ω)',
  min: -5000,
  max: 5000,
  getPrev: () => state.targets.refIm,
  format: v => String(Math.round(v * 1000) / 1000),
  onPreview: (v) => {
    state.targets.refIm = v;
    commitHistory(false);
    updateAll(false);
  },
  onValid: (v) => {
    state.targets.refIm = v;
    commitHistory(true);
    updateAll(false);
  }
});
const roSweepToggle = document.getElementById('btn-ro-sweep-toggle');
if (roSweepToggle) roSweepToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  state.sweepEnabled = !state.sweepEnabled;
  syncInputs();
  commitHistory(true);
  updateAll(false);
});
const roSweepOpen = document.getElementById('btn-ro-sweep-open');
if (roSweepOpen) roSweepOpen.addEventListener('click', () => {
  if (state.activeWorkspace === 'generate') {
    const gf = document.getElementById('gen-inp-fbw') || document.getElementById('gen-inp-f0');
    if (gf) {
      gf.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { gf.focus(); gf.select(); }, 120);
    }
    return;
  }
  state.setupOpen.sim = true;
  const bSim = document.getElementById('body-sim');
  const cSim = document.getElementById('chev-sim');
  if (bSim) bSim.classList.remove('hidden');
  if (cSim) cSim.style.transform = 'rotate(90deg)';
  const swEl = document.getElementById('sweep-sub-controls') || document.getElementById('chk-sweep');
  if (swEl) swEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
});
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const mk = (state.markers || []).find(m => m.id === state.activeMarkerId);
  if (!mk) return;
  e.preventDefault();
  const { fS, fE } = getMarkerSweepBounds();
  const span = Math.max(1, fE - fS);
  const step = span * (e.shiftKey ? 0.04 : 0.005);
  mk.fHz = Math.max(fS, Math.min(fE, mk.fHz + (e.key === 'ArrowRight' ? 1 : -1) * step));
  commitHistory(false);
  updateAll(false);
});

document.getElementById('chk-sweep').addEventListener('change', (e) => {
  state.sweepEnabled = e.target.checked;
  commitHistory(true);
  updateAll(false);
});
bindFreqField(document.getElementById('inp-bw'), {
  label: 'Bandwidth',
  minHz: 1,
  getPrevHz: () => state.bwVal * state.bwUnit,
  getUnitDiv: () => state.bwUnit,
  onPreviewHz: (hz) => {
    state.bwVal = Number((hz / state.bwUnit).toPrecision(8));
    syncSweepStepField();
    commitHistory(false);
    updateAll(false);
  },
  onValidHz: (hz) => {
    state.bwVal = Number((hz / state.bwUnit).toPrecision(8));
    syncSweepStepField();
    commitHistory(true);
    updateAll(false);
  }
});
document.getElementById('sel-bw-unit').addEventListener('change', (e) => {
  state.bwUnit = parseFloat(e.target.value);
  const bwInp = document.getElementById('inp-bw');
  if (bwInp) bwInp.dataset.step = defaultF0CfgForUnit(state.bwUnit).step;
  syncSweepStepField();
  commitHistory(true);
  updateAll(false);
});
document.getElementById('btn-sweep-adj').addEventListener('click', () => {
  state.sweepAdjOpen = !state.sweepAdjOpen;
  syncUIStates();
});
bindExprField(document.getElementById('inp-sw-pts'), {
  label: 'Sweep Points',
  min: 11,
  max: 10001,
  integer: true,
  getPrev: () => state.sweepPts,
  onPreview: (pts) => {
    state.sweepPts = pts;
    syncSweepStepField();
    commitHistory(false);
    updateAll(false);
  },
  onValid: (pts) => {
    state.sweepPts = pts;
    syncSweepStepField();
    commitHistory(true);
    updateAll(false);
  }
});
bindFreqField(document.getElementById('inp-sw-step'), {
  label: 'Sweep Step',
  minHz: 0.1,
  getPrevHz: () => (state.bwVal * state.bwUnit) / Math.max(1, (state.sweepPts || 201) - 1),
  getUnitDiv: () => state.bwUnit,
  onPreviewHz: (stepHz) => {
    const bwHz = state.bwVal * state.bwUnit;
    const pts = Math.max(11, Math.min(10001, Math.round(bwHz / stepHz) + 1));
    state.sweepPts = pts;
    document.getElementById('inp-sw-pts').value = pts;
    commitHistory(false);
    updateAll(false);
  },
  onValidHz: (stepHz) => {
    const bwHz = state.bwVal * state.bwUnit;
    const pts = Math.max(11, Math.min(10001, Math.round(bwHz / stepHz) + 1));
    state.sweepPts = pts;
    document.getElementById('inp-sw-pts').value = pts;
    syncSweepStepField();
    commitHistory(true);
    updateAll(false);
  }
});
document.getElementById('btn-add-band').addEventListener('click', () => {
  const { fS, f0, fE } = getSpan();
  const spanMHz = (fE - fS) / 1e6;
  const f0MHz = f0 / 1e6;
  const id = state.nextSubsetId++;
  const color = SWATCHES[(id + 1) % SWATCHES.length];
  state.traceSubsets.push({
    id,
    name: '',
    fStartMHz: Number(Math.max(0.000001, f0MHz - spanMHz * 0.15).toPrecision(5)),
    fStopMHz: Number((f0MHz + spanMHz * 0.15).toPrecision(5)),
    color,
    enabled: true
  });
  if (!state.sweepEnabled) {
    state.sweepEnabled = true;
    document.getElementById('chk-sweep').checked = true;
  }
  commitHistory(true);
  renderBandsList();
  updateAll(false);
});

// ==================== PWA INITIALIZATION (MANIFEST, SW & iOS PNG ICON) ====================
function initPWA() {
  try {
    // Generate crisp 180x180 PNG apple-touch-icon in Graphite-Blue-Grey theme with thinner arcs & orange center dot
    const c = document.createElement('canvas');
    c.width = 180;
    c.height = 180;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#242a33';
    ctx.fillRect(0, 0, 180, 180);
    const cx = 90, cy = 90, r = 66;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = 'rgba(130,144,164,0.50)'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.stroke();
    [[0.5, 0.42], [1, 0.68], [2, 0.44]].forEach(([rv, al]) => {
      ctx.strokeStyle = `rgba(202,138,140,${al})`; ctx.lineWidth = rv === 1 ? 3.5 : 2.8;
      ctx.beginPath(); ctx.arc(cx + (rv / (rv + 1)) * r, cy, r / (rv + 1), 0, Math.PI * 2); ctx.stroke();
    });
    [[1, 0.62], [2, 0.40]].forEach(([xv, al]) => {
      const rad = r / xv;
      ctx.strokeStyle = `rgba(111,168,232,${al})`; ctx.lineWidth = xv === 1 ? 3.4 : 2.8;
      ctx.beginPath(); ctx.arc(cx + r, cy - rad, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + r, cy + rad, rad, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.restore();
    ctx.strokeStyle = '#8290a4'; ctx.lineWidth = 5.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#e88948';
    ctx.beginPath(); ctx.arc(cx, cy, 9.2, 0, Math.PI * 2); ctx.fill();
    const pngUrl = c.toDataURL('image/png');
    const appleLink = document.getElementById('apple-touch-icon-link');
    if (appleLink) appleLink.href = pngUrl;
  } catch (_) {}

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('btn-install-pwa');
    if (btn) btn.classList.remove('hidden');
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// ==================== KEYBOARD SHORTCUTS & INIT ====================
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  } else if (e.key === 'Escape') {
    if (isFeedbackPickActive()) {
      uiStopFbPicker(true);
      return;
    }
    const infoM = document.getElementById('modal-info');
    if (infoM && !infoM.classList.contains('hidden')) {
      closeModal('modal-info');
      return;
    }
    const welM = document.getElementById('modal-welcome');
    if (welM && !welM.classList.contains('hidden')) {
      closeModal('modal-welcome');
      return;
    }
    const fsEl = document.getElementById('fs-overlay');
    const anyModalOpen = ['modal-add', 'modal-templates', 'modal-settings', 'modal-headings', 'modal-ts-table', 'modal-project', 'modal-export-ts', 'modal-snp-ports', 'modal-confirm', 'modal-png', 'modal-feedback', 'modal-welcome', 'modal-info'].some(id => {
      const m = document.getElementById(id);
      return m && !m.classList.contains('hidden');
    });
    const anyPopOpen = ['chart-popover', 'pane-popover', 'readout-popover', 'schem-popover', 'mode-popover'].some(id => {
      const p = document.getElementById(id);
      return p && !p.classList.contains('hidden');
    });
    if (expandedSlotIdx !== null && (!fsEl || fsEl.classList.contains('hidden')) && !anyModalOpen && !anyPopOpen) {
      expandedSlotIdx = null;
      syncUIStates();
      resizeAll();
      return;
    }
    closeFullscreen();
    ['modal-add', 'modal-templates', 'modal-settings', 'modal-headings', 'modal-ts-table', 'modal-project', 'modal-export-ts', 'modal-snp-ports', 'modal-confirm', 'modal-png', 'modal-feedback', 'modal-welcome', 'modal-info'].forEach(closeModal);
    closeAllPopovers();
  }
});

// ==================== FIRST-RUN QUICK GUIDE MODAL ====================
const WELCOME_SEEN_KEY = 'smithlab_welcome_seen_v1';

function openWelcomeModal(force = false) {
  if (!force) {
    try {
      if (localStorage.getItem(WELCOME_SEEN_KEY)) return;
    } catch (_) {}
  }
  openModal('modal-welcome');
}

function closeWelcomeModal() {
  closeModal('modal-welcome');
}

const welcomeOkBtn = document.getElementById('btn-welcome-ok');
if (welcomeOkBtn) welcomeOkBtn.addEventListener('click', closeWelcomeModal);

function initApp() {
  initThemeWatcher(() => updateAll(false));
  configureMarkersUI({ updateAll, commitHistory, resizeAll, getEffectiveUiMode, isSiFreqMode });
  configureTemplatesUI({ updateAll, commitHistory, syncInputs, confirmAction, prefUnitDivisor });
  configureCompareBar({ updateAll, commitHistory, syncInputs, confirmAction, getMaxCircuitsForMode, isSideCompareActive, getVisibleCompareKeys });
  configureResizers({ getEffectiveSlotCount, isPhoneUI, resizeAll });
  initResizers();
  configureGeneratorUI({
    updateAll, commitHistory, syncInputs, resizeAll,
    getEffectiveUiMode, isPhoneUI, getMaxCircuitsForMode,
    isSiFreqMode, autoEnableSchemPortsIfNeeded, bindFreqField
  });
  initFeedbackUI({ closeAllPopovers, getEffectiveUiMode });
  configureStorageHooks({
    onQuotaWarning: (msg) => showToast(msg),
    onIdbRestored: () => {
      syncInputs();
      updateAll(true);
    }
  });
  appReady = true;

  syncViewportClass();
  window.addEventListener('resize', syncViewportClass);
  window.addEventListener('orientationchange', () => setTimeout(syncViewportClass, 60));

  const hadSaved = hasSavedStorage();
  loadStorage();
  syncViewportClass();
  if (!hadSaved) {
    const eff = getEffectiveUiMode();
    switchMode(eff === 'mobile' ? 'basic' : 'standard');
    syncViewportClass();
  }
  populateAddCompIcons();
  syncInputs();
  if (state.activeWorkspace === 'generate') initGenerateWorkspaceView();
  else syncGenControls();
  syncUIStates();
  applyUITheme();
  syncGlobalTitleUI();
  syncValueLocksUI();
  commitHistory(true);
  isDirty = false;
  resizeAll();
  updateAll(true);
  initPWA();
  openWelcomeModal(false);

  // Keep per-instance heartbeat alive for multi-instance isolation
  touchInstanceHeartbeat();
  setInterval(touchInstanceHeartbeat, 4000);
  window.addEventListener('beforeunload', (e) => {
    releaseInstanceHeartbeat();
    if (isDirty && hasAnyCircuitContent()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
