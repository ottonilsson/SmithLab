// =========================================================================
// GENERATOR WORKBENCH CONTROLLER
// =========================================================================
import {
  C, COMP_LABELS, gToZ, fmtZ, fmtFreq, fmtFreqSpan, fmtEngSI, parseFreqExpr, fmtStepVal
} from './rf-math.js';
import {
  parseTouchstoneFile, extractTouchstoneSinglePort, generateSampleS1P, interpTS
} from './touchstone.js';
import {
  SWATCHES, state, normalizeGenConfig, switchWorkspace, syncActivePortsToCircuit,
  syncActiveWorkspaceCache, copyGeneratedToLab, defaultF0CfgForUnit, saveStorage
} from './state.js';
import { synthesizeCircuits, synthesizeTunedLabCircuit } from './generator.js';
import { escHtml, fmtRfRichHtml, showToast, bindExprField, openInfoModal } from './ui-helpers.js';

let _genDeps = {};
export function configureGeneratorUI(deps) {
  _genDeps = deps || {};
}

// ==================== GENERATOR WORKBENCH CONTROLLER ====================
let uiGenSolutions = [];
let uiGenLastWarning = null;
let uiGenSelectedSol = null;
let uiGenListenersReady = false;
let uiGenLastTunePorts = null;
let uiGenRawLoadTS = null;

function uiGetInspectTouchstoneSources() {
  const insp = state.workspaces && state.workspaces.inspect;
  if (!insp || !insp.circuits) return [];
  const order = Array.isArray(insp.circuitOrder) ? insp.circuitOrder : Object.keys(insp.circuits);
  const out = [];
  for (const k of order) {
    const comps = insp.circuits[k];
    if (!Array.isArray(comps)) continue;
    const tc = comps.find(c => c && c.type === 'touchstone' && c.tsData && Array.isArray(c.tsData.data) && c.tsData.data.length);
    if (!tc) continue;
    out.push({
      key: k,
      name: tc.customName || tc.fileName || `Inspector ${k}`,
      fileName: tc.fileName || `${k}.s1p`,
      tsData: tc.tsData
    });
  }
  return out;
}

function uiAutoSeedBandsFromTS(cfg, ts, force = false) {
  if (!cfg || !ts || !Number.isFinite(ts.fMin) || !Number.isFinite(ts.fMax) || !(ts.fMax > ts.fMin)) return;
  const f1 = ts.fMin;
  const f2 = ts.fMax;
  const pickUnit = (hz) => hz >= 1e9 ? 1e9 : (hz >= 1e6 ? 1e6 : (hz >= 1e3 ? 1e3 : 1));
  const span = f2 - f1;
  const lo = f1 + span * 0.12;
  const hi = f2 - span * 0.12;
  const u1 = pickUnit(hi);
  if (force || !Array.isArray(cfg.matchBands) || !cfg.matchBands.length) {
    if (cfg.matchScope === 'multiband') {
      const b1Lo = f1 + span * 0.12;
      const b1Hi = f1 + span * 0.34;
      const b2Lo = f1 + span * 0.66;
      const b2Hi = f1 + span * 0.88;
      const ub1 = pickUnit(b1Hi);
      const ub2 = pickUnit(b2Hi);
      cfg.matchBands = [
        { fStartVal: Number((b1Lo / ub1).toPrecision(4)), fStartUnit: ub1, fStopVal: Number((b1Hi / ub1).toPrecision(4)), fStopUnit: ub1, weight: 1 },
        { fStartVal: Number((b2Lo / ub2).toPrecision(4)), fStartUnit: ub2, fStopVal: Number((b2Hi / ub2).toPrecision(4)), fStopUnit: ub2, weight: 1 }
      ];
    } else {
      cfg.matchBands = [
        { fStartVal: Number((lo / u1).toPrecision(4)), fStartUnit: u1, fStopVal: Number((hi / u1).toPrecision(4)), fStopUnit: u1, weight: 1 }
      ];
    }
  }
}

function uiAttachGenLoadTS(cfg, rawParsed, fileName, portIdx = 1, autoSyncFreq = true) {
  if (!cfg || !rawParsed) return false;
  uiGenRawLoadTS = rawParsed;
  const nRaw = rawParsed.rawPorts || rawParsed.ports || 1;
  const p = Math.max(1, Math.min(nRaw, Math.round(Number(portIdx) || 1)));
  const singlePort = extractTouchstoneSinglePort(rawParsed, p);
  if (!singlePort || !singlePort.data || !singlePort.data.length) return false;
  cfg.matchLoadMode = 'snp';
  cfg.matchLoadTS = {
    fileName: fileName || 'Target.s1p',
    targetPort: p,
    rawPorts: nRaw,
    tsData: singlePort
  };
  if (autoSyncFreq && Number.isFinite(singlePort.fMin) && Number.isFinite(singlePort.fMax) && singlePort.fMax >= singlePort.fMin) {
    const fMid = (singlePort.fMin + singlePort.fMax) / 2;
    const u = fMid >= 1e9 ? 1e9 : (fMid >= 1e6 ? 1e6 : (fMid >= 1e3 ? 1e3 : 1));
    cfg.f0Unit = u;
    cfg.f0Val = Number((fMid / u).toPrecision(4));
    if (singlePort.rRef > 0) cfg.Z0 = singlePort.rRef;
    uiAutoSeedBandsFromTS(cfg, singlePort, true);
  }
  return true;
}

const uiNormalizedGenCfgs = new WeakSet();
export function uiGetGenCfg() {
  if (!state.genConfig || typeof state.genConfig !== 'object') {
    state.genConfig = normalizeGenConfig(null);
    uiNormalizedGenCfgs.add(state.genConfig);
  } else if (!uiNormalizedGenCfgs.has(state.genConfig)) {
    Object.assign(state.genConfig, normalizeGenConfig(state.genConfig));
    uiNormalizedGenCfgs.add(state.genConfig);
  }
  return state.genConfig;
}

function uiGetLabTuneSources() {
  const lab = state.workspaces && state.workspaces.lab;
  const order = (lab && Array.isArray(lab.circuitOrder) && lab.circuitOrder.length) ? lab.circuitOrder : ['A'];
  const circuitsMap = (lab && lab.circuits) || {};
  const metaMap = (lab && lab.circuitMeta) || {};
  const portsMap = (lab && lab.circuitPorts) || {};
  const list = order.map(k => ({
    key: k,
    comps: Array.isArray(circuitsMap[k]) ? circuitsMap[k] : [],
    meta: metaMap[k] || { name: `Circuit ${k}`, label: '' },
    ports: portsMap[k] || null
  }));
  const cfg = uiGetGenCfg();
  let chosen = list.find(x => x.key === cfg.tuneSourceCircuit && x.comps.length > 0)
    || list.find(x => x.comps.length > 0)
    || list.find(x => x.key === cfg.tuneSourceCircuit)
    || list[0];
  if (chosen && cfg.tuneSourceCircuit !== chosen.key) {
    cfg.tuneSourceCircuit = chosen.key;
  }
  const p = chosen && chosen.ports;
  const z0 = Math.max(0.1, Number((lab && lab.Z0) || state.Z0 || 50));
  const labPorts = {
    Z0: z0,
    ZS: (p && p.ZS) ? { ...p.ZS } : (lab && lab.ZS ? { ...lab.ZS } : { re: z0, im: 0 }),
    ZL: (p && p.ZL) ? { ...p.ZL } : (lab && lab.ZL ? { ...lab.ZL } : { re: z0, im: 0 }),
    sourceMode: (p && p.sourceMode) || 'fixed',
    sourceS1P: (p && p.sourceS1P) || null,
    loadMode: (p && p.loadMode) || 'fixed',
    loadS1P: (p && p.loadS1P) || null
  };
  return { list, chosen, labComps: chosen ? chosen.comps : [], labPorts };
}

function uiClampGenCfgForUiMode() {
  const cfg = uiGetGenCfg();
  const eff = _genDeps.getEffectiveUiMode();
  cfg.uiMode = eff;
  if (cfg.matchFamily === 'all') cfg.matchFamily = 'any';

  if (eff === 'mobile') {
    if (!['match', 'filter', 'tune'].includes(cfg.category)) cfg.category = 'match';
    if (!['any', 'L', 'Pi', 'T'].includes(cfg.matchFamily)) cfg.matchFamily = 'any';
    if (cfg.matchScope === 'multiband') cfg.matchScope = 'broadband';
    if (!['any', 'butterworth', 'chebyshev'].includes(cfg.filterResp)) cfg.filterResp = 'any';
    if (cfg.filterOrder !== 'any') {
      const ord = parseInt(cfg.filterOrder, 10);
      cfg.filterOrder = (Number.isFinite(ord) && ord >= 2) ? Math.min(5, ord) : 'any';
    }
    cfg.stopbandEnabled = false;
    if (cfg.filterPriority === 'phase') cfg.filterPriority = 'any';
    cfg.eSeries = 'off';
    cfg.rangeEnabled = false;
    cfg.noInductors = false;
    cfg.noStubs = false;
  } else if (eff === 'desktop') {
    if (!['match', 'filter', 'block', 'tune'].includes(cfg.category)) cfg.category = 'match';
    if (!['any', 'L', 'Pi', 'T'].includes(cfg.matchFamily)) cfg.matchFamily = 'any';
    if (!['any', 'butterworth', 'chebyshev', 'bessel'].includes(cfg.filterResp)) cfg.filterResp = 'any';
    cfg.eSeries = 'off';
    cfg.rangeEnabled = false;
    cfg.noInductors = false;
    cfg.noStubs = false;
  } else {
    if (!['match', 'filter', 'block', 'matchfilter', 'tune'].includes(cfg.category)) cfg.category = 'match';
  }
  return eff;
}

function uiFmtGenFreqOptions(selectedUnit) {
  const opts = [[1, 'Hz'], [1e3, 'kHz'], [1e6, 'MHz'], [1e9, 'GHz']];
  const u = Math.min(1e9, Number(selectedUnit) || 1e9);
  return opts.map(([v, lbl]) => `<option value="${v}" ${Math.abs(v - u) < 0.5 ? 'selected' : ''}>${lbl}</option>`).join('');
}

function uiGenFreqFieldHtml(inpId, unitId, labelHtml, val, unit, full = false, titleStr = '') {
  const si = _genDeps.isSiFreqMode();
  const u = Math.min(1e9, Number(unit) || 1e9);
  const hz = (Number(val) || 1) * u;
  const dispVal = si ? fmtEngSI(hz) : String(Number((Number(val) || 1).toPrecision(6)));
  return `<div class="gen-field ${full ? 'gen-field-full' : ''}">
    <span class="gen-field-lbl">${labelHtml}</span>
    <div class="inline-grp">
      <input id="${inpId}" class="rf-input rf-num-expr" type="text" inputmode="${si ? 'text' : 'decimal'}" autocomplete="off" spellcheck="false" value="${escHtml(dispVal)}" title="${escHtml(si ? 'Frequency in Hz (e.g. 2.4e9, 2.4G)' : (titleStr || 'Frequency'))}" />
      ${si
        ? `<span class="mono sub-lbl">Hz</span>`
        : `<select id="${unitId}" class="rf-select">${uiFmtGenFreqOptions(u)}</select>`}
    </div>
  </div>`;
}

function uiUpdateGenGoalsSummary() {
  const cfg = uiGetGenCfg();
  const sumEl = document.getElementById('sum-gen-goals');
  if (!sumEl) return;
  const parts = [];
  parts.push(cfg.eSeries && cfg.eSeries !== 'off' ? cfg.eSeries : 'Ideal');
  if (cfg.dcGoal === 'pass') parts.push('Pass DC');
  else if (cfg.dcGoal === 'block') parts.push('Block DC');
  else if (cfg.dcGoal === 'gnd') parts.push('DC → GND');
  if ((cfg.category === 'match' || cfg.category === 'matchfilter') && cfg.responseGoal === 'lp') parts.push('LP');
  else if ((cfg.category === 'match' || cfg.category === 'matchfilter') && cfg.responseGoal === 'hp') parts.push('HP');
  const isFlt = cfg.category === 'filter' || cfg.category === 'matchfilter';
  if (isFlt && cfg.filterPriority === 'flat') parts.push('Max Flat');
  else if (isFlt && cfg.filterPriority === 'steep') parts.push('Steepest');
  else if (isFlt && cfg.filterPriority === 'phase') parts.push('Lin Phase');
  if (isFlt && cfg.maxRippleEnabled) parts.push(`Rip ≤ ${cfg.maxRippleDb} dB`);
  if (isFlt && cfg.minRolloffEnabled) parts.push(`RO ≥ ${cfg.minRolloffDbOct} dB/oct`);
  if (cfg.minRlEnabled) parts.push(`RL ≥ ${cfg.minRlDb} dB`);
  if (cfg.maxIlEnabled && !(cfg.category === 'block' && (cfg.blockType === 'atten' || cfg.blockType === 'splitter'))) {
    parts.push(`IL ≤ ${cfg.maxIlDb} dB`);
  }
  if (cfg.maxCompsEnabled) parts.push(`N ≤ ${cfg.maxComps}`);
  if (cfg.maxQEnabled) parts.push(`Q ≤ ${cfg.maxQ}`);
  if (cfg.rangeEnabled) parts.push('L/C Range');
  if (cfg.noInductors) parts.push('No L');
  if (cfg.noStubs) parts.push('No Stubs');
  if (parts.length === 1) parts.push('No constraints');
  sumEl.textContent = parts.join(' · ');
}

function uiSyncGenGoalsControls() {
  const cfg = uiGetGenCfg();
  const isFlt = cfg.category === 'filter' || cfg.category === 'matchfilter';
  const showIl = !(cfg.category === 'block' && (cfg.blockType === 'atten' || cfg.blockType === 'splitter'));
  document.querySelectorAll('[data-gen-cat]').forEach(b => {
    b.classList.toggle('active', b.dataset.genCat === cfg.category);
  });
  document.querySelectorAll('[data-gen-dc]').forEach(b => {
    b.classList.toggle('active', b.dataset.genDc === (cfg.dcGoal || 'any'));
  });
  const respRow = document.getElementById('gen-resp-row');
  if (respRow) respRow.classList.toggle('hidden', cfg.category !== 'match' && cfg.category !== 'matchfilter');
  document.querySelectorAll('[data-gen-resp]').forEach(b => {
    b.classList.toggle('active', b.dataset.genResp === (cfg.responseGoal || 'any'));
  });
  const fprioRow = document.getElementById('gen-fprio-row');
  if (fprioRow) fprioRow.classList.toggle('hidden', !isFlt);
  document.querySelectorAll('[data-gen-fprio]').forEach(b => {
    b.classList.toggle('active', b.dataset.genFprio === (cfg.filterPriority || 'any'));
  });
  const maxRipRow = document.getElementById('gen-maxrip-row');
  if (maxRipRow) maxRipRow.classList.toggle('hidden', !isFlt);
  const chkRip = document.getElementById('chk-gen-maxrip');
  const inpRip = document.getElementById('inp-gen-maxrip');
  if (chkRip) chkRip.checked = Boolean(cfg.maxRippleEnabled);
  if (inpRip && document.activeElement !== inpRip) inpRip.value = cfg.maxRippleDb ?? 0.5;
  const minRoRow = document.getElementById('gen-minro-row');
  if (minRoRow) minRoRow.classList.toggle('hidden', !isFlt);
  const chkRo = document.getElementById('chk-gen-minro');
  const inpRo = document.getElementById('inp-gen-minro');
  if (chkRo) chkRo.checked = Boolean(cfg.minRolloffEnabled);
  if (inpRo && document.activeElement !== inpRo) inpRo.value = cfg.minRolloffDbOct ?? 18;
  const maxIlRow = document.getElementById('gen-maxil-row');
  if (maxIlRow) maxIlRow.classList.toggle('hidden', !showIl);
  const chkIl = document.getElementById('chk-gen-maxil');
  const inpIl = document.getElementById('inp-gen-maxil');
  if (chkIl) chkIl.checked = Boolean(cfg.maxIlEnabled);
  if (inpIl && document.activeElement !== inpIl) inpIl.value = cfg.maxIlDb ?? 0.5;
  const esSel = document.getElementById('gen-eseries');
  if (esSel) esSel.value = cfg.eSeries || 'off';
  const chkRl = document.getElementById('chk-gen-minrl');
  const inpRl = document.getElementById('inp-gen-minrl');
  if (chkRl) chkRl.checked = Boolean(cfg.minRlEnabled);
  if (inpRl && document.activeElement !== inpRl) inpRl.value = cfg.minRlDb ?? 15;
  const chkMc = document.getElementById('chk-gen-maxcomps');
  const inpMc = document.getElementById('inp-gen-maxcomps');
  if (chkMc) chkMc.checked = Boolean(cfg.maxCompsEnabled);
  if (inpMc && document.activeElement !== inpMc) inpMc.value = cfg.maxComps ?? 4;
  const chkQ = document.getElementById('chk-gen-maxq');
  const inpQ = document.getElementById('inp-gen-maxq');
  if (chkQ) chkQ.checked = Boolean(cfg.maxQEnabled);
  if (inpQ && document.activeElement !== inpQ) inpQ.value = cfg.maxQ;
  const chkR = document.getElementById('chk-gen-range');
  if (chkR) chkR.checked = Boolean(cfg.rangeEnabled);
  const rPairs = [
    ['inp-gen-lmin', cfg.minLnH],
    ['inp-gen-lmax', cfg.maxLnH],
    ['inp-gen-cmin', cfg.minCpF],
    ['inp-gen-cmax', cfg.maxCpF]
  ];
  rPairs.forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = val;
  });
  const chkNoL = document.getElementById('chk-gen-nol');
  const chkNoStub = document.getElementById('chk-gen-nostubs');
  if (chkNoL) chkNoL.checked = Boolean(cfg.noInductors);
  if (chkNoStub) chkNoStub.checked = Boolean(cfg.noStubs);
  uiUpdateGenGoalsSummary();
}

function uiApplyGenSolutionPreview(sol) {
  uiGenSelectedSol = sol || null;
  if (!sol) {
    if (state.activeWorkspace === 'generate') {
      state.circuits.A = [];
      if (state.circuitMeta && state.circuitMeta.A) state.circuitMeta.A.label = '';
      state.selectedProbeIdx = null;
      syncActiveWorkspaceCache();
    }
    return;
  }
  const cfg = uiGetGenCfg();
  cfg.selectedSolId = sol.id;
  if (state.activeWorkspace !== 'generate') return;

  const cloneGenComp = (c) => {
    const copy = JSON.parse(JSON.stringify(c));
    copy.id = state.nextId++;
    if (!copy.color) copy.color = SWATCHES[(copy.id - 1) % SWATCHES.length];
    if (Array.isArray(copy.elements)) {
      const oldSel = copy.selectedElemId;
      copy.elements.forEach(el => {
        const nextEid = state.nextId++;
        if (el.id === oldSel) copy.selectedElemId = nextEid;
        el.id = nextEid;
      });
      if (!copy.selectedElemId && copy.elements[0]) copy.selectedElemId = copy.elements[0].id;
    }
    return copy;
  };

  state.circuitOrder = ['A'];
  state.activeCircuit = 'A';
  state.compareMode = false;
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  state.circuits = { A: (sol.comps || []).map(cloneGenComp), B: [] };
  if (!state.circuitMeta || !state.circuitMeta.A) {
    state.circuitMeta = { A: { name: 'Circuit A', label: '', visible: true, color: SWATCHES[0], locked: false, deltaMode: false } };
  }
  state.circuitMeta.A.label = (sol.shortLabel || sol.name || '').slice(0, 18);

  state.Z0 = Number(sol.Z0) > 0 ? Number(sol.Z0) : 50;
  state.f0Val = Number(sol.f0Val) > 0 ? Number(sol.f0Val) : 1.0;
  state.f0Unit = Number(sol.f0Unit) > 0 ? Math.min(1e9, Number(sol.f0Unit)) : 1e9;
  state.bwVal = Number(sol.bwVal) > 0 ? Number(sol.bwVal) : 200;
  state.bwUnit = Number(sol.bwUnit) > 0 ? Math.min(1e9, Number(sol.bwUnit)) : 1e6;
  state.sweepEnabled = sol.sweepEnabled !== false;
  // Component traces stay OFF by default in Generator workspace (unless user enables them explicitly)
  state.ZS = { re: Number(sol.ZS?.re) || state.Z0, im: Number(sol.ZS?.im) || 0 };
  state.ZL = { re: Number(sol.ZL?.re) >= 0 ? Number(sol.ZL.re) : state.Z0, im: Number(sol.ZL?.im) || 0 };
  const pm = sol.portMeta || sol._portMeta || null;
  if (pm && (pm.loadMode || pm.sourceMode)) {
    state.sourceMode = pm.sourceMode || 'fixed';
    state.sourceS1P = pm.sourceS1P || null;
    state.loadMode = pm.loadMode || 'fixed';
    state.loadS1P = pm.loadS1P || null;
  } else if (cfg.category === 'tune' && uiGenLastTunePorts) {
    state.sourceMode = uiGenLastTunePorts.sourceMode || 'fixed';
    state.sourceS1P = uiGenLastTunePorts.sourceS1P || null;
    state.loadMode = uiGenLastTunePorts.loadMode || 'fixed';
    state.loadS1P = uiGenLastTunePorts.loadS1P || null;
  } else {
    state.sourceMode = 'fixed';
    state.sourceS1P = null;
    state.loadMode = 'fixed';
    state.loadS1P = null;
  }
  _genDeps.autoEnableSchemPortsIfNeeded(state.ZS, state.ZL, state.sourceMode, state.loadMode, state.Z0);
  syncActivePortsToCircuit();

  if (Array.isArray(sol.highlightBands) && sol.highlightBands.length) {
    state.traceSubsets = sol.highlightBands.map((b, i) => ({
      id: state.nextSubsetId++,
      enabled: true,
      name: b.name || `Band ${i + 1}`,
      fStartMHz: Number(b.fStartMHz) || 900,
      fStopMHz: Number(b.fStopMHz) || 1100,
      color: b.color || SWATCHES[(i + 2) % SWATCHES.length],
      _genAuto: true
    }));
  } else if (Array.isArray(state.traceSubsets) && state.traceSubsets.some(b => b && b._genAuto)) {
    state.traceSubsets = state.traceSubsets.filter(b => !b || !b._genAuto);
  }

  state.targets = {
    ...state.targets,
    qEnabled: Boolean(cfg.maxQEnabled || (sol.targets && sol.targets.qEnabled)),
    qVal: cfg.maxQEnabled ? Number(cfg.maxQ) || 8 : ((sol.targets && sol.targets.qVal) || 2.0),
    matchEnabled: Boolean(sol.targets && sol.targets.matchEnabled),
    matchMode: (sol.targets && sol.targets.matchMode) || 'rl',
    matchVal: (sol.targets && sol.targets.matchVal) || 20
  };
  syncActiveWorkspaceCache();
}

function uiRenderGenSolutionsList() {
  const host = document.getElementById('gen-solutions-list');
  const cntEl = document.getElementById('gen-sol-count');
  const statusEl = document.getElementById('gen-status');
  const copyBtn = document.getElementById('btn-gen-copy');
  const copyOpenBtn = document.getElementById('btn-gen-copy-open');
  const copyMenuBtn = document.getElementById('btn-gen-copy-menu');
  if (!host) return;

  const sols = uiGenSolutions || [];
  const feasCount = sols.filter(s => s.feasible).length;
  if (cntEl) cntEl.textContent = String(sols.length);
  if (statusEl) {
    statusEl.classList.remove('ok', 'warn');
    if (!sols.length) {
      statusEl.textContent = 'No solutions';
      statusEl.classList.add('warn');
    } else if (feasCount > 0) {
      statusEl.textContent = `${feasCount} match`;
      statusEl.classList.add('ok');
    } else {
      statusEl.textContent = 'Closest';
      statusEl.classList.add('warn');
    }
  }
  const hasActive = Boolean(uiGenSelectedSol);
  if (copyBtn) copyBtn.disabled = !hasActive;
  if (copyOpenBtn) copyOpenBtn.disabled = !hasActive;
  if (copyMenuBtn) copyMenuBtn.disabled = !hasActive;

  let html = '';
  if (uiGenLastWarning) {
    html += `<div class="gen-warn-banner">${fmtRfRichHtml(uiGenLastWarning)}</div>`;
  }
  if (!sols.length) {
    html += `<div class="gen-empty">Adjust target impedances or constraints to synthesize candidates.</div>`;
    host.innerHTML = html;
    return;
  }
  if (!uiGenSelectedSol) {
    html += `<div class="gen-pick-hint">Select a candidate below to preview it on the plots.</div>`;
  }

  html += sols.map(s => {
    const isAct = uiGenSelectedSol && uiGenSelectedSol.id === s.id;
    const isBandSol = Number.isFinite(s.metrics.worstRlDb);
    const rlVal = isBandSol ? s.metrics.worstRlDb : s.metrics.rlDb;
    const rlLbl = isBandSol ? 'Min RL' : 'RL';
    const rlTxt = rlVal >= 60 ? '>60 dB' : `${rlVal.toFixed(1)} dB`;
    const s21Txt = `${s.metrics.s21Db.toFixed(2)} dB`;
    const qTxt = Number.isFinite(s.metrics.maxQ) ? s.metrics.maxQ.toFixed(1) : '∞';
    const dcLbl = s.dcState === 'pass' ? 'DC ✓' : (s.dcState === 'block' ? 'DC Block' : 'DC → GND');
    const dcCls = s.dcState === 'pass' ? 'ok' : '';
    const sbHtml = Number.isFinite(s.metrics.stopAttenDb)
      ? `<span class="gen-badge mono">SB ${escHtml(s.metrics.stopAttenDb.toFixed(1))} dB</span>`
      : '';
    const roHtml = (uiGetGenCfg().minRolloffEnabled && Number.isFinite(s.metrics.rolloffDbOct))
      ? `<span class="gen-badge mono">RO ${escHtml(s.metrics.rolloffDbOct.toFixed(1))} dB/oct</span>`
      : '';
    const violHtml = (s.violations || []).map(v => `<span class="gen-badge warn">${fmtRfRichHtml(v)}</span>`).join('');
    return `<div class="gen-sol-card ${isAct ? 'active' : ''} ${!s.feasible ? 'has-warn' : ''}" role="button" tabindex="0" data-gen-sol="${escHtml(s.id)}">
      <div class="gen-sol-top">
        <span class="gen-sol-title">${fmtRfRichHtml(s.name)}</span>
        <div class="gen-sol-badges">
          <span class="gen-badge mono">${rlLbl} ${escHtml(rlTxt)}</span>
          <span class="gen-badge mono">|S₂₁| ${escHtml(s21Txt)}</span>
          <span class="gen-badge mono">Q ${escHtml(qTxt)}</span>
          ${roHtml}
          ${sbHtml}
          <span class="gen-badge ${dcCls}">${dcLbl}</span>
        </div>
      </div>
      <div class="gen-sol-summary mono">${fmtRfRichHtml(s.summary)}</div>
      ${violHtml ? `<div class="gen-sol-badges">${violHtml}</div>` : ''}
      ${s.note ? `<div class="gen-sol-note">${fmtRfRichHtml(s.note)}</div>` : ''}
    </div>`;
  }).join('');

  host.innerHTML = html;
  host.querySelectorAll('[data-gen-sol]').forEach(card => {
    const selectCard = () => {
      const target = uiGenSolutions.find(x => x.id === card.dataset.genSol);
      if (!target) return;
      uiApplyGenSolutionPreview(target);
      uiRenderGenSolutionsList();
      saveStorage();
      _genDeps.updateAll(false);
    };
    card.addEventListener('click', selectCard);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCard(); }
    });
  });
}

export function uiRunGeneratorSynthesis(applyToPreview = true) {
  uiClampGenCfgForUiMode();
  const cfg = uiGetGenCfg();
  let res;
  if (cfg.category === 'tune') {
    const { labComps, labPorts } = uiGetLabTuneSources();
    uiGenLastTunePorts = labPorts;
    res = synthesizeTunedLabCircuit(labComps, labPorts, cfg);
  } else {
    uiGenLastTunePorts = null;
    res = synthesizeCircuits(cfg);
  }
  uiGenSolutions = res.solutions || [];
  uiGenLastWarning = res.warning || null;
  const picked = cfg.selectedSolId ? (uiGenSolutions.find(s => s.id === cfg.selectedSolId) || null) : null;
  uiGenSelectedSol = picked;
  cfg.selectedSolId = picked ? picked.id : null;
  if (applyToPreview && state.activeWorkspace === 'generate') {
    uiApplyGenSolutionPreview(picked);
  }
  uiUpdateGenGoalsSummary();
  uiRenderGenSolutionsList();
  saveStorage();
  if (applyToPreview && state.activeWorkspace === 'generate') {
    _genDeps.updateAll(false);
  }
}

function uiRenderGenSpecForm() {
  const host = document.getElementById('gen-spec-form');
  if (!host) return;
  const eff = uiClampGenCfgForUiMode();
  const cfg = uiGetGenCfg();

  if (cfg.category === 'tune') {
    const { list, chosen, labComps } = uiGetLabTuneSources();
    const goal = cfg.tuneGoal || 'match_f0';
    const needBw = goal === 'match_bw' || goal === 'bp_filter' || goal === 'bs_filter';
    const lockedSet = new Set(Array.isArray(cfg.tuneLockedIds) ? cfg.tuneLockedIds : []);
    const compRows = [];
    labComps.forEach((c, idx) => {
      if (!c) return;
      if (c.type === 'subgroup' && Array.isArray(c.elements)) {
        const subLbl = c.elements.map(e => `${e.kind === 'L' ? 'L' : (e.kind === 'C' ? 'C' : 'R')}:${fmtStepVal(e.val, e.step)}`).join(', ');
        compRows.push(`<label class="chk-lbl chk-xs gen-tune-lock-item"><input type="checkbox" class="chk-blue" data-gen-tune-lock="${c.id}" ${lockedSet.has(c.id) ? 'checked' : ''} /><span>(${idx + 1}) ${escHtml(COMP_LABELS[c.type] || 'Sub')} [${escHtml(subLbl)}]</span></label>`);
      } else if (c.type === 'touchstone') {
        compRows.push(`<span class="gen-tune-fixed">(${idx + 1}) ${escHtml(c.customName || c.fileName || 'SnP')} (fixed)</span>`);
      } else if (c.type === 'amp' || c.type === 'atten' || c.type === 'mutualL') {
        compRows.push(`<span class="gen-tune-fixed">(${idx + 1}) ${escHtml(COMP_LABELS[c.type] || c.type)} (fixed)</span>`);
      } else {
        const lbl = COMP_LABELS[c.type] || c.type;
        compRows.push(`<label class="chk-lbl chk-xs gen-tune-lock-item"><input type="checkbox" class="chk-blue" data-gen-tune-lock="${c.id}" ${lockedSet.has(c.id) ? 'checked' : ''} /><span>(${idx + 1}) ${escHtml(lbl)} (${fmtStepVal(c.val, c.step)})</span></label>`);
      }
    });
    const circOpts = list.map(item => {
      const sub = (item.meta && item.meta.label) ? ` · ${item.meta.label}` : '';
      return `<option value="${item.key}" ${chosen && chosen.key === item.key ? 'selected' : ''}>Circuit ${item.key}${escHtml(sub)} (${item.comps.length})</option>`;
    }).join('');
    host.innerHTML = `<div class="gen-form-grid">
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Lab Circuit</span>
        <select id="gen-sel-tune-circ" class="rf-select">${circOpts}</select>
      </div>
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Optimization Goal <button type="button" class="info-btn gen-info-btn" data-info="tuner-goals" title="About Tuner optimization goals">?</button></span>
        <select id="gen-sel-tune-goal" class="rf-select">
          <option value="match_f0" ${goal === 'match_f0' ? 'selected' : ''}>Match @ f₀</option>
          <option value="match_bw" ${goal === 'match_bw' ? 'selected' : ''}>Broadband Match</option>
          <option value="lp_filter" ${goal === 'lp_filter' ? 'selected' : ''}>LP Filter @ f₀</option>
          <option value="hp_filter" ${goal === 'hp_filter' ? 'selected' : ''}>HP Filter @ f₀</option>
          <option value="bp_filter" ${goal === 'bp_filter' ? 'selected' : ''}>BP Filter @ f₀</option>
          <option value="bs_filter" ${goal === 'bs_filter' ? 'selected' : ''}>BS Filter @ f₀</option>
        </select>
      </div>
      ${uiGenFreqFieldHtml('gen-inp-f0', 'gen-sel-f0-unit', 'Target f<sub>0</sub>', cfg.f0Val, cfg.f0Unit, false, 'Target center or cutoff frequency')}
      ${needBw ? uiGenFreqFieldHtml('gen-inp-fbw', 'gen-sel-fbw-unit', 'Bandwidth', cfg.filterBwVal, cfg.filterBwUnit, false, 'Optimization passband width') : ''}
      ${labComps.length ? `<div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Lock Elements (keep value fixed)</span>
        <div class="gen-tune-locks-list">${compRows.join('')}</div>
      </div>` : `<div class="gen-field gen-field-full"><div class="gen-warn-banner">Add components in the Lab workbench first to optimize an existing topology.</div></div>`}
    </div>`;
  } else if (cfg.category === 'filter') {
    const isBpBs = cfg.filterType === 'BP' || cfg.filterType === 'BS';
    const resp = cfg.filterResp || 'any';
    const isMDer = resp === 'mderived' && eff === 'advanced';
    const showRipple = resp === 'chebyshev' || resp === 'any';
    const showMFactor = isMDer && !isBpBs;
    const mVal = Math.max(0.2, Math.min(0.95, Number(cfg.mFactor) || 0.6));
    const f0HzFilt = Math.max(1, (Number(cfg.f0Val) || 1) * (Number(cfg.f0Unit) || 1e9));
    const fInfHz = cfg.filterType === 'HP' ? f0HzFilt * Math.sqrt(Math.max(1e-4, 1 - mVal * mVal)) : f0HzFilt / Math.sqrt(Math.max(1e-4, 1 - mVal * mVal));
    const fInfTxt = fInfHz >= 1e9 ? `${(fInfHz / 1e9).toFixed(3)} GHz` : (fInfHz >= 1e6 ? `${(fInfHz / 1e6).toFixed(2)} MHz` : `${(fInfHz / 1e3).toFixed(1)} kHz`);
    const fLblHtml = isBpBs ? 'Center f<sub>0</sub>' : 'Cutoff f<sub>c</sub>';
    const maxOrd = eff === 'mobile' ? 5 : 7;
    const ordOpts = ['any', ...Array.from({ length: maxOrd - 1 }, (_, i) => i + 2)];
    const curOrd = cfg.filterOrder === 'any' ? 'any' : String(Math.max(2, Math.min(maxOrd, parseInt(cfg.filterOrder, 10) || 3)));
    host.innerHTML = `<div class="gen-form-grid">
      <div class="gen-field">
        <span class="gen-field-lbl">Response <button type="button" class="info-btn gen-info-btn" data-info="filter-resp" title="About Butterworth, Chebyshev, Bessel, m-Derived &amp; topologies">?</button></span>
        <select id="gen-sel-filter-resp" class="rf-select">
          <option value="any" ${resp === 'any' ? 'selected' : ''}>Any</option>
          <option value="butterworth" ${resp === 'butterworth' ? 'selected' : ''}>Butterworth</option>
          <option value="chebyshev" ${resp === 'chebyshev' ? 'selected' : ''}>Chebyshev</option>
          ${eff !== 'mobile' ? `<option value="bessel" ${resp === 'bessel' ? 'selected' : ''}>Bessel</option>` : ''}
          ${eff === 'advanced' ? `<option value="mderived" ${resp === 'mderived' ? 'selected' : ''}>m-Derived</option>` : ''}
        </select>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Filter Type</span>
        <div class="seg seg-mini" role="group">
          ${['LP', 'HP', 'BP', 'BS'].map(t => `<button type="button" class="${cfg.filterType === t ? 'active' : ''}" data-gen-ftype="${t}">${t}</button>`).join('')}
        </div>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Order (N)</span>
        <select id="gen-sel-filter-order" class="rf-select" ${isMDer ? 'disabled title="m-Derived builds a 3-element T/Pi section"' : ''}>
          ${ordOpts.map(n => `<option value="${n}" ${curOrd === String(n) ? 'selected' : ''}>${n === 'any' ? 'Any' : `${n}-Pole`}</option>`).join('')}
        </select>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Topology</span>
        <div class="seg seg-mini" role="group">
          <button type="button" class="${(cfg.filterTopo || 'any') === 'any' ? 'active' : ''}" data-gen-ftopo="any">Any</button>
          <button type="button" class="${cfg.filterTopo === 'pi' ? 'active' : ''}" data-gen-ftopo="pi">Pi</button>
          <button type="button" class="${cfg.filterTopo === 't' ? 'active' : ''}" data-gen-ftopo="t">T</button>
        </div>
      </div>
      ${uiGenFreqFieldHtml('gen-inp-f0', 'gen-sel-f0-unit', fLblHtml, cfg.f0Val, cfg.f0Unit, false, isBpBs ? 'Filter center frequency' : 'Filter cutoff frequency')}
      <div class="gen-field">
        <span class="gen-field-lbl">System Z<sub>0</sub> (Ω)</span>
        <input id="gen-inp-z0" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.Z0}" />
      </div>
      ${isBpBs ? uiGenFreqFieldHtml('gen-inp-fbw', 'gen-sel-fbw-unit', 'Bandwidth', cfg.filterBwVal, cfg.filterBwUnit, false, 'Passband or stopband bandwidth') : ''}
      ${showRipple ? `<div class="gen-field">
        <span class="gen-field-lbl">Passband Ripple (dB)</span>
        <input id="gen-inp-ripple" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.rippleDb}" />
      </div>` : ''}
      ${showMFactor ? `<div class="gen-field">
        <span class="gen-field-lbl">m Factor (f<sub>∞</sub> ≈ ${fInfTxt})</span>
        <input id="gen-inp-mfactor" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${mVal}" title="Zobel m parameter (0.20–0.95; default 0.60)" />
      </div>` : ''}
      ${eff !== 'mobile' ? `<div class="gen-field gen-field-full gen-stopband-box">
        <label class="chk-lbl chk-xs"><input id="chk-gen-stopband" type="checkbox" class="chk-blue" ${cfg.stopbandEnabled ? 'checked' : ''} /><span>Stopband Spec (auto-sizes Order)</span></label>
        <div id="gen-stopband-fields" class="gen-form-grid ${cfg.stopbandEnabled ? '' : 'hidden'}">
          ${uiGenFreqFieldHtml('gen-inp-stopf', 'gen-sel-stopf-unit', 'Stopband f<sub>s</sub>', cfg.stopFreqVal, cfg.stopFreqUnit, false, 'Stopband frequency')}
          <div class="gen-field">
            <span class="gen-field-lbl">Min Atten (dB)</span>
            <input id="gen-inp-stopatten" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.stopAttenDb}" />
          </div>
        </div>
      </div>` : ''}
    </div>`;
  } else if (cfg.category === 'matchfilter') {
    const isBpBs = cfg.filterType === 'BP' || cfg.filterType === 'BS';
    const resp = cfg.filterResp || 'any';
    const showRipple = resp === 'chebyshev' || resp === 'any';
    const fLblHtml = isBpBs ? 'Center f<sub>0</sub>' : 'Cutoff f<sub>c</sub>';
    const ordOpts = ['any', 2, 3, 4, 5];
    const curOrd = cfg.filterOrder === 'any' ? 'any' : String(Math.max(2, Math.min(5, parseInt(cfg.filterOrder, 10) || 3)));
    host.innerHTML = `<div class="gen-form-grid">
      <div class="gen-field">
        <span class="gen-field-lbl">Response <button type="button" class="info-btn gen-info-btn" data-info="filter-resp" title="About Butterworth, Chebyshev, Bessel & topologies">?</button></span>
        <select id="gen-sel-filter-resp" class="rf-select">
          <option value="any" ${resp === 'any' ? 'selected' : ''}>Any</option>
          <option value="butterworth" ${resp === 'butterworth' ? 'selected' : ''}>Butterworth</option>
          <option value="chebyshev" ${resp === 'chebyshev' ? 'selected' : ''}>Chebyshev</option>
          <option value="bessel" ${resp === 'bessel' ? 'selected' : ''}>Bessel</option>
        </select>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Filter Type</span>
        <div class="seg seg-mini" role="group">
          ${['LP', 'HP', 'BP', 'BS'].map(t => `<button type="button" class="${cfg.filterType === t ? 'active' : ''}" data-gen-ftype="${t}">${t}</button>`).join('')}
        </div>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Order (N)</span>
        <select id="gen-sel-filter-order" class="rf-select">
          ${ordOpts.map(n => `<option value="${n}" ${curOrd === String(n) ? 'selected' : ''}>${n === 'any' ? 'Any' : `${n}-Pole`}</option>`).join('')}
        </select>
      </div>
      <div class="gen-field">
        <span class="gen-field-lbl">Topology</span>
        <div class="seg seg-mini" role="group">
          <button type="button" class="${(cfg.filterTopo || 'any') === 'any' ? 'active' : ''}" data-gen-ftopo="any">Any</button>
          <button type="button" class="${cfg.filterTopo === 'pi' ? 'active' : ''}" data-gen-ftopo="pi">Pi</button>
          <button type="button" class="${cfg.filterTopo === 't' ? 'active' : ''}" data-gen-ftopo="t">T</button>
        </div>
      </div>
      ${uiGenFreqFieldHtml('gen-inp-f0', 'gen-sel-f0-unit', fLblHtml, cfg.f0Val, cfg.f0Unit, false, isBpBs ? 'Center frequency' : 'Cutoff frequency')}
      <div class="gen-field">
        <span class="gen-field-lbl">Chart Ref Z<sub>0</sub> (Ω)</span>
        <input id="gen-inp-z0" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.Z0}" />
      </div>
      ${isBpBs ? uiGenFreqFieldHtml('gen-inp-fbw', 'gen-sel-fbw-unit', 'Bandwidth', cfg.filterBwVal, cfg.filterBwUnit, false, 'Bandwidth') : ''}
      ${showRipple ? `<div class="gen-field">
        <span class="gen-field-lbl">Passband Ripple (dB)</span>
        <input id="gen-inp-ripple" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.rippleDb}" />
      </div>` : ''}
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Source Z<sub>S</sub> (R<sub>S</sub> + jX<sub>S</sub> Ω)</span>
        <div class="inline-grp">
          <input id="gen-inp-zs-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZS.re}" title="RS (Ω)" />
          <span class="mono sub-lbl">+ j</span>
          <input id="gen-inp-zs-im" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZS.im}" title="XS (Ω)" />
        </div>
      </div>
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Load Z<sub>L</sub> (R<sub>L</sub> + jX<sub>L</sub> Ω)</span>
        <div class="inline-grp">
          <input id="gen-inp-zl-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZL.re}" title="RL (Ω)" />
          <span class="mono sub-lbl">+ j</span>
          <input id="gen-inp-zl-im" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZL.im}" title="XL (Ω)" />
        </div>
      </div>
    </div>`;
  } else if (cfg.category === 'block') {
    const bt = cfg.blockType || 'atten';
    const at = cfg.attenTopo || 'any';
    const st = cfg.splitterType || 'any';
    const bm = cfg.biasMode || 'any';
    const pd = cfg.phaseDir || 'any';
    const btVal = bt === 'wilkinson' ? 'splitter' : bt;
    host.innerHTML = `<div class="gen-form-grid">
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">RF Block <button type="button" class="info-btn gen-info-btn" data-info="rf-blocks" title="About Attenuators, Splitters, Bias-Tees & Phase Shifters">?</button></span>
        <select id="gen-sel-block-type" class="rf-select">
          <option value="atten" ${btVal === 'atten' ? 'selected' : ''}>Attenuator (Pi / T / Min-Loss L-Pad)</option>
          <option value="splitter" ${btVal === 'splitter' ? 'selected' : ''}>Power Splitter (Wilkinson / 6 dB Resistive)</option>
          <option value="bias" ${btVal === 'bias' ? 'selected' : ''}>DC-Block / RF Choke / Bias-Tee</option>
          <option value="phase" ${btVal === 'phase' ? 'selected' : ''}>Phase Shifter / Delay (Pi / T / T-Line)</option>
        </select>
      </div>
      ${uiGenFreqFieldHtml('gen-inp-f0', 'gen-sel-f0-unit', btVal === 'bias' ? 'Min Freq f<sub>0</sub>' : 'Frequency f<sub>0</sub>', cfg.f0Val, cfg.f0Unit, false, 'Design frequency')}
      <div class="gen-field">
        <span class="gen-field-lbl">System Z<sub>0</sub> (Ω)</span>
        <input id="gen-inp-z0" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.Z0}" />
      </div>
      ${btVal === 'atten' ? `
        <div class="gen-field gen-field-full">
          <span class="gen-field-lbl">Topology</span>
          <div class="seg seg-mini" role="group">
            ${[['any', 'Any'], ['pi', 'Pi'], ['t', 'T'], ['minloss', 'Min-Loss']].map(([v, l]) =>
              `<button type="button" class="${at === v ? 'active' : ''}" data-gen-atopo="${v}">${l}</button>`
            ).join('')}
          </div>
        </div>
        <div class="gen-field">
          <span class="gen-field-lbl">Attenuation (dB)</span>
          <input id="gen-inp-atten" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.attenDb}" />
        </div>
        <div class="gen-field">
          <span class="gen-field-lbl">Ports R<sub>S</sub> / R<sub>L</sub> (Ω)</span>
          <div class="inline-grp">
            <input id="gen-inp-zs-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZS.re}" title="Source RS (Ω)" />
            <span class="mono sub-lbl">→</span>
            <input id="gen-inp-zl-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZL.re}" title="Load RL (Ω)" />
          </div>
        </div>` : ''}
      ${btVal === 'splitter' ? `
        <div class="gen-field gen-field-full">
          <span class="gen-field-lbl">Splitter Type</span>
          <div class="seg seg-mini" role="group">
            ${[['any', 'Any'], ['wilkinson', 'Wilkinson'], ['resistive', '6 dB Resistive']].map(([v, l]) =>
              `<button type="button" class="${st === v ? 'active' : ''}" data-gen-stopo="${v}">${l}</button>`
            ).join('')}
          </div>
        </div>` : ''}
      ${btVal === 'bias' ? `
        <div class="gen-field">
          <span class="gen-field-lbl">Mode</span>
          <select id="gen-sel-bias-mode" class="rf-select">
            <option value="any" ${bm === 'any' ? 'selected' : ''}>Any</option>
            <option value="biastee" ${bm === 'biastee' ? 'selected' : ''}>Bias-Tee (L + C)</option>
            <option value="dcblock" ${bm === 'dcblock' ? 'selected' : ''}>Series DC-Block (C)</option>
            <option value="choke" ${bm === 'choke' ? 'selected' : ''}>Shunt RF Choke (L)</option>
          </select>
        </div>
        <div class="gen-field">
          <span class="gen-field-lbl">Max IL @ f<sub>0</sub> (dB)</span>
          <input id="gen-inp-bias-il" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.biasMaxIlDb}" />
        </div>` : ''}
      ${btVal === 'phase' ? `
        <div class="gen-field">
          <span class="gen-field-lbl">Phase Shift (°)</span>
          <input id="gen-inp-phase-deg" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.phaseDeg ?? 90}" title="Phase shift magnitude in degrees (5–175° for lumped, 1–359° for T-Line)" />
        </div>
        <div class="gen-field">
          <span class="gen-field-lbl">Direction</span>
          <div class="seg seg-mini" role="group">
            ${[['any', 'Any'], ['lag', 'Lag (−)'], ['lead', 'Lead (+)']].map(([v, l]) =>
              `<button type="button" class="${pd === v ? 'active' : ''}" data-gen-pdir="${v}">${l}</button>`
            ).join('')}
          </div>
        </div>` : ''}
    </div>`;
  } else {
    const fam = cfg.matchFamily || 'any';
    const scope = cfg.matchScope || 'f0';
    const isBandMode = scope === 'broadband' || scope === 'multiband';
    const isSnpLoad = cfg.matchLoadMode === 'snp';
    const pref = cfg.matchPref || 'balanced';
    const famBtns = [['any', 'Any'], ['L', 'L'], ['Pi', 'Pi'], ['T', 'T']];
    if (eff === 'advanced') famBtns.push(['L2', '2-Stage L']);
    if (eff === 'advanced' && !isBandMode) famBtns.push(['qwave', 'λ/4'], ['stub', 'Stub']);
    const showQ = !isBandMode && (fam === 'any' || fam === 'Pi' || fam === 'T');
    const showZc = !isBandMode && eff === 'advanced' && (fam === 'any' || fam === 'qwave' || fam === 'stub');
    const f0Hz = Math.max(1, (Number(cfg.f0Val) || 1) * (Number(cfg.f0Unit) || 1e9));
    const inspSources = uiGetInspectTouchstoneSources();

    // Ensure matchBands array is populated cleanly for UI
    if (!Array.isArray(cfg.matchBands) || !cfg.matchBands.length) {
      const u = f0Hz >= 1e9 ? 1e9 : (f0Hz >= 1e6 ? 1e6 : (f0Hz >= 1e3 ? 1e3 : 1));
      cfg.matchBands = [{
        fStartVal: Number(((f0Hz * 0.85) / u).toPrecision(4)),
        fStartUnit: u,
        fStopVal: Number(((f0Hz * 1.15) / u).toPrecision(4)),
        fStopUnit: u,
        weight: 1
      }];
    }
    const visBands = scope === 'multiband' ? cfg.matchBands.slice(0, 3) : cfg.matchBands.slice(0, 1);

    // Build .s1p/.sNp target box when matchLoadMode === 'snp'
    let snpBoxHtml = '';
    if (isSnpLoad) {
      const lts = cfg.matchLoadTS;
      const hasData = Boolean(lts && lts.tsData && Array.isArray(lts.tsData.data) && lts.tsData.data.length);
      const rawPorts = (lts && (lts.rawPorts || (lts.tsData && lts.tsData.rawPorts))) || 1;
      const curPort = (lts && (lts.targetPort || (lts.tsData && lts.tsData.selectedPortA))) || 1;
      let metaLine = 'No Touchstone file loaded yet.';
      if (hasData) {
        const ts = lts.tsData;
        const pt0 = interpTS(ts, f0Hz);
        const zAtF0 = pt0 && pt0.s11 ? gToZ(pt0.s11, ts.rRef || cfg.Z0 || 50) : null;
        const spanStr = fmtFreqSpan(ts.fMin, ts.fMax, state.freqUnitPref);
        const pTag = rawPorts >= 2 ? ` · Port ${curPort}/${rawPorts}` : '';
        metaLine = `${escHtml(lts.fileName || 'Target.s1p')}${pTag} · ${escHtml(spanStr)}${zAtF0 ? ` · Z<sub>L</sub>(f₀) = ${fmtZ(zAtF0)}` : ''}`;
      }
      const canSwitchPort = hasData && rawPorts >= 2 && Boolean(uiGenRawLoadTS && (uiGenRawLoadTS.rawPorts || uiGenRawLoadTS.ports || 1) >= 2);
      const portOptsHtml = canSwitchPort
        ? `<label class="inline-grp gen-snp-port-wrap">
            <span class="sub-lbl">Target Port</span>
            <select id="gen-sel-snp-port" class="rf-select">
              ${Array.from({ length: rawPorts }, (_, i) => `<option value="${i + 1}" ${curPort === i + 1 ? 'selected' : ''}>Port ${i + 1}</option>`).join('')}
            </select>
          </label>`
        : '';
      const inspPickHtml = inspSources.length
        ? `<select id="gen-sel-snp-insp" class="rf-select gen-snp-insp-sel" title="Pick a Touchstone file already loaded in Inspector">
            <option value="">From Inspector…</option>
            ${inspSources.map(src => `<option value="${escHtml(src.key)}">${escHtml(src.key)}: ${escHtml(src.name)} (${src.tsData.rawPorts || src.tsData.ports}P)</option>`).join('')}
          </select>`
        : '';
      snpBoxHtml = `<div class="gen-snp-box">
        <div class="gen-snp-acts">
          <label class="btn btn-xs" style="cursor:pointer;">Choose SnP<input id="gen-inp-snp-file" type="file" accept=".s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s8p,.s12p,.snp,.ts,text/plain,*/*" class="hidden" /></label>
          <button type="button" id="btn-gen-snp-sample" class="btn btn-xs">Sample .s1p</button>
          ${inspPickHtml}
          ${portOptsHtml}
        </div>
        <div class="gen-snp-meta mono">${metaLine}</div>
      </div>`;
    }

    const bandsHtml = isBandMode ? `<div class="gen-field gen-field-full">
      <div class="gen-bands-hdr">
        <span class="gen-field-lbl">${scope === 'multiband' ? 'Target Bands (up to 3)' : 'Target Band'}</span>
        ${scope === 'multiband' && cfg.matchBands.length < 3 ? `<button type="button" id="btn-gen-add-band" class="btn btn-xs">+ Add Band</button>` : ''}
      </div>
      <div class="gen-bands-list">
        ${visBands.map((b, i) => `<div class="gen-band-row" data-gb-idx="${i}">
          ${scope === 'multiband' ? `<span class="mono sub-lbl">B${i + 1}</span>` : ''}
          <input class="rf-input rf-num-expr gen-band-inp" data-gb-idx="${i}" data-gb-key="fStartVal" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${b.fStartVal}" title="Band start frequency" />
          <select class="rf-select gen-band-unit" data-gb-idx="${i}" data-gb-ukey="fStartUnit">${uiFmtGenFreqOptions(b.fStartUnit)}</select>
          <span class="mono sub-lbl">–</span>
          <input class="rf-input rf-num-expr gen-band-inp" data-gb-idx="${i}" data-gb-key="fStopVal" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${b.fStopVal}" title="Band stop frequency" />
          <select class="rf-select gen-band-unit" data-gb-idx="${i}" data-gb-ukey="fStopUnit">${uiFmtGenFreqOptions(b.fStopUnit)}</select>
          ${scope === 'multiband' && visBands.length > 1 ? `<button type="button" class="icon-btn btn-mini btn-del-dark" data-gb-del="${i}" title="Remove Band">×</button>` : ''}
        </div>`).join('')}
      </div>
    </div>` : '';

    host.innerHTML = `<div class="gen-form-grid">
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Match Scope</span>
        <div class="seg seg-mini" role="group">
          <button type="button" class="${scope === 'f0' ? 'active' : ''}" data-gen-mscope="f0">f₀ (Single)</button>
          <button type="button" class="${scope === 'broadband' ? 'active' : ''}" data-gen-mscope="broadband">Broadband</button>
          ${eff !== 'mobile' ? `<button type="button" class="${scope === 'multiband' ? 'active' : ''}" data-gen-mscope="multiband">Multiband</button>` : ''}
        </div>
      </div>
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Topology Family <button type="button" class="info-btn gen-info-btn" data-info="match-family" title="About L, 2-Stage L, Pi, T, λ/4 & Stub matching">?</button></span>
        <div class="seg seg-mini" role="group">
          ${famBtns.map(([v, l]) =>
            `<button type="button" class="${fam === v ? 'active' : ''}" data-gen-mfam="${v}">${l}</button>`
          ).join('')}
        </div>
      </div>
      ${isBandMode ? `<div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Preference</span>
        <select id="gen-sel-mpref" class="rf-select">
          <option value="balanced" ${pref === 'balanced' ? 'selected' : ''}>Balanced (RL + Simplicity + Q)</option>
          <option value="max_rl" ${pref === 'max_rl' ? 'selected' : ''}>Max Return Loss</option>
          <option value="low_comp" ${pref === 'low_comp' ? 'selected' : ''}>Low Complexity (Fewest Parts)</option>
          <option value="low_q" ${pref === 'low_q' ? 'selected' : ''}>Low Q / Loss</option>
        </select>
      </div>` : ''}
      ${!isBandMode ? uiGenFreqFieldHtml('gen-inp-f0', 'gen-sel-f0-unit', 'Frequency f<sub>0</sub>', cfg.f0Val, cfg.f0Unit, false, 'Design frequency') : ''}
      ${bandsHtml}
      <div class="gen-field ${isBandMode ? 'gen-field-full' : ''}">
        <span class="gen-field-lbl">Chart Ref Z<sub>0</sub> (Ω)</span>
        <input id="gen-inp-z0" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.Z0}" />
      </div>
      <div class="gen-field gen-field-full">
        <span class="gen-field-lbl">Source Z<sub>S</sub> (R<sub>S</sub> + jX<sub>S</sub> Ω)</span>
        <div class="inline-grp">
          <input id="gen-inp-zs-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZS.re}" title="RS (Ω)" />
          <span class="mono sub-lbl">+ j</span>
          <input id="gen-inp-zs-im" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZS.im}" title="XS (Ω)" />
        </div>
      </div>
      <div class="gen-field gen-field-full">
        <div class="gen-load-hdr">
          <span class="gen-field-lbl">Load Target Z<sub>L</sub></span>
          <div class="seg seg-mini" role="group">
            <button type="button" class="${!isSnpLoad ? 'active' : ''}" data-gen-lmode="fixed">Fixed Z</button>
            <button type="button" class="${isSnpLoad ? 'active' : ''}" data-gen-lmode="snp">SnP</button>
          </div>
        </div>
        ${isSnpLoad ? snpBoxHtml : `<div class="inline-grp">
          <input id="gen-inp-zl-re" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZL.re}" title="RL (Ω)" />
          <span class="mono sub-lbl">+ j</span>
          <input id="gen-inp-zl-im" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.ZL.im}" title="XL (Ω)" />
        </div>`}
      </div>
      ${showQ ? `<div class="gen-field">
        <span class="gen-field-lbl">Loaded Q (Pi / T)</span>
        <input id="gen-inp-q" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.loadedQ}" />
      </div>` : ''}
      ${showZc ? `<div class="gen-field">
        <span class="gen-field-lbl">Line Z<sub>c</sub> (Ω)</span>
        <input id="gen-inp-zc" class="rf-input rf-num-expr" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${cfg.tlZc}" />
      </div>` : ''}
    </div>`;
  }

  // Bind spec form listeners cleanly
  const rebindNum = (id, label, min, max, minExcl, getPrev, setter) => {
    const el = document.getElementById(id);
    if (!el) return;
    bindExprField(el, {
      label, min, max, minExclusive: Boolean(minExcl),
      getPrev,
      format: v => String(Number(v.toPrecision(6))),
      onPreview: (v) => { setter(v); uiRunGeneratorSynthesis(true); },
      onValid: (v) => { setter(v); uiRunGeneratorSynthesis(true); }
    });
  };
  const rebindGenFreq = (id, label, valKey, unitKey) => {
    const el = document.getElementById(id);
    if (!el) return;
    _genDeps.bindFreqField(el, {
      label,
      minHz: 1,
      getPrevHz: () => (Number(cfg[valKey]) || 1) * (Number(cfg[unitKey]) || 1e9),
      getUnitDiv: () => Number(cfg[unitKey]) || 1e9,
      onPreviewHz: (hz) => {
        cfg[valKey] = Number((hz / (Number(cfg[unitKey]) || 1e9)).toPrecision(7));
        uiRunGeneratorSynthesis(true);
      },
      onValidHz: (hz) => {
        cfg[valKey] = Number((hz / (Number(cfg[unitKey]) || 1e9)).toPrecision(7));
        uiRunGeneratorSynthesis(true);
      }
    });
  };

  rebindGenFreq('gen-inp-f0', 'Frequency f₀', 'f0Val', 'f0Unit');
  rebindGenFreq('gen-inp-fbw', 'Bandwidth', 'filterBwVal', 'filterBwUnit');
  rebindGenFreq('gen-inp-stopf', 'Stopband Frequency', 'stopFreqVal', 'stopFreqUnit');
  rebindNum('gen-inp-z0', 'Reference Z₀', 1, 5000, false, () => cfg.Z0, v => { cfg.Z0 = v; });
  rebindNum('gen-inp-zs-re', 'Source RS', 0, 1e6, true, () => cfg.ZS.re, v => { cfg.ZS.re = v; });
  rebindNum('gen-inp-zs-im', 'Source XS', -1e6, 1e6, false, () => cfg.ZS.im, v => { cfg.ZS.im = v; });
  rebindNum('gen-inp-zl-re', 'Load RL', 0, 1e6, true, () => cfg.ZL.re, v => { cfg.ZL.re = v; });
  rebindNum('gen-inp-zl-im', 'Load XL', -1e6, 1e6, false, () => cfg.ZL.im, v => { cfg.ZL.im = v; });
  rebindNum('gen-inp-q', 'Loaded Q', 0.1, 200, false, () => cfg.loadedQ, v => { cfg.loadedQ = v; });
  rebindNum('gen-inp-zc', 'Line Zc', 5, 500, false, () => cfg.tlZc, v => { cfg.tlZc = v; });
  rebindNum('gen-inp-ripple', 'Passband Ripple', 0.01, 3, false, () => cfg.rippleDb, v => { cfg.rippleDb = v; });
  rebindNum('gen-inp-mfactor', 'm Factor', 0.2, 0.95, false, () => cfg.mFactor ?? 0.6, v => { cfg.mFactor = v; });
  rebindNum('gen-inp-stopatten', 'Stopband Atten', 3, 120, false, () => cfg.stopAttenDb, v => { cfg.stopAttenDb = v; });
  rebindNum('gen-inp-atten', 'Attenuation', 0.1, 80, false, () => cfg.attenDb, v => { cfg.attenDb = v; });
  rebindNum('gen-inp-bias-il', 'Max IL', 0.001, 3, false, () => cfg.biasMaxIlDb, v => { cfg.biasMaxIlDb = v; });

  const f0UnitSel = document.getElementById('gen-sel-f0-unit');
  if (f0UnitSel) f0UnitSel.addEventListener('change', () => { cfg.f0Unit = parseFloat(f0UnitSel.value) || 1e9; uiRunGeneratorSynthesis(true); });
  const fbwUnitSel = document.getElementById('gen-sel-fbw-unit');
  if (fbwUnitSel) fbwUnitSel.addEventListener('change', () => { cfg.filterBwUnit = parseFloat(fbwUnitSel.value) || 1e6; uiRunGeneratorSynthesis(true); });
  const stopUnitSel = document.getElementById('gen-sel-stopf-unit');
  if (stopUnitSel) stopUnitSel.addEventListener('change', () => { cfg.stopFreqUnit = parseFloat(stopUnitSel.value) || 1e9; uiRunGeneratorSynthesis(true); });

  const chkStop = document.getElementById('chk-gen-stopband');
  if (chkStop) chkStop.addEventListener('change', () => {
    cfg.stopbandEnabled = chkStop.checked;
    const flds = document.getElementById('gen-stopband-fields');
    if (flds) flds.classList.toggle('hidden', !cfg.stopbandEnabled);
    uiRunGeneratorSynthesis(true);
  });

  host.querySelectorAll('[data-gen-mscope]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.matchScope = btn.dataset.genMscope || 'f0';
      cfg.selectedSolId = null;
      if (cfg.matchScope === 'multiband' && (!Array.isArray(cfg.matchBands) || cfg.matchBands.length < 2)) {
        if (cfg.matchLoadMode === 'snp' && cfg.matchLoadTS && cfg.matchLoadTS.tsData) {
          uiAutoSeedBandsFromTS(cfg, cfg.matchLoadTS.tsData, true);
        } else {
          const b0 = (cfg.matchBands && cfg.matchBands[0]) || { fStartVal: 0.85, fStartUnit: 1e9, fStopVal: 0.95, fStopUnit: 1e9, weight: 1 };
          const b1u = b0.fStopUnit || 1e9;
          const baseF = (Number(b0.fStopVal) || 1) * b1u;
          cfg.matchBands = [
            b0,
            { fStartVal: Number(((baseF * 1.5) / b1u).toPrecision(4)), fStartUnit: b1u, fStopVal: Number(((baseF * 1.75) / b1u).toPrecision(4)), fStopUnit: b1u, weight: 1 }
          ];
        }
      }
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });

  const selMpref = document.getElementById('gen-sel-mpref');
  if (selMpref) selMpref.addEventListener('change', () => {
    cfg.matchPref = selMpref.value || 'balanced';
    uiRunGeneratorSynthesis(true);
  });

  host.querySelectorAll('[data-gen-lmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.matchLoadMode = btn.dataset.genLmode === 'snp' ? 'snp' : 'fixed';
      cfg.selectedSolId = null;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });

  const inpSnpFile = document.getElementById('gen-inp-snp-file');
  if (inpSnpFile) {
    inpSnpFile.addEventListener('click', () => { inpSnpFile.value = ''; });
    inpSnpFile.addEventListener('change', () => {
      const f = inpSnpFile.files && inpSnpFile.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        const chk = parseTouchstoneFile(f.name, rd.result);
        if (!chk.ok) { showToast(chk.error); return; }
        if (uiAttachGenLoadTS(cfg, chk.parsed, f.name, 1, true)) {
          cfg.selectedSolId = null;
          uiRenderGenSpecForm();
          uiRunGeneratorSynthesis(true);
          showToast(`Loaded target ${f.name}`);
        }
      };
      rd.readAsText(f);
    });
  }

  const btnSnpSample = document.getElementById('btn-gen-snp-sample');
  if (btnSnpSample) btnSnpSample.addEventListener('click', () => {
    const s1 = generateSampleS1P();
    if (s1 && s1.parsed && uiAttachGenLoadTS(cfg, s1.parsed, s1.fileName || s1.name, 1, true)) {
      cfg.selectedSolId = null;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
      showToast(`Loaded ${s1.fileName || s1.name}`);
    }
  });

  const selSnpInsp = document.getElementById('gen-sel-snp-insp');
  if (selSnpInsp) selSnpInsp.addEventListener('change', () => {
    const k = selSnpInsp.value;
    if (!k) return;
    const hit = uiGetInspectTouchstoneSources().find(x => x.key === k);
    if (hit && uiAttachGenLoadTS(cfg, hit.tsData, hit.fileName, hit.tsData.selectedPortA || 1, true)) {
      cfg.selectedSolId = null;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
      showToast(`Targeting ${hit.name} from Inspector`);
    }
  });

  const selSnpPort = document.getElementById('gen-sel-snp-port');
  if (selSnpPort) selSnpPort.addEventListener('change', () => {
    const p = parseInt(selSnpPort.value, 10) || 1;
    if (uiGenRawLoadTS && cfg.matchLoadTS) {
      uiAttachGenLoadTS(cfg, uiGenRawLoadTS, cfg.matchLoadTS.fileName, p, false);
      cfg.selectedSolId = null;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
      showToast(`Targeting Port ${p}`);
    }
  });

  const btnAddBand = document.getElementById('btn-gen-add-band');
  if (btnAddBand) btnAddBand.addEventListener('click', () => {
    if (!Array.isArray(cfg.matchBands)) cfg.matchBands = [];
    if (cfg.matchBands.length >= 3) return;
    const last = cfg.matchBands[cfg.matchBands.length - 1] || { fStartVal: 0.9, fStartUnit: 1e9, fStopVal: 1.1, fStopUnit: 1e9 };
    const u = last.fStopUnit || 1e9;
    const fRef = (Number(last.fStopVal) || 1) * u;
    cfg.matchBands.push({
      fStartVal: Number(((fRef * 1.35) / u).toPrecision(4)),
      fStartUnit: u,
      fStopVal: Number(((fRef * 1.55) / u).toPrecision(4)),
      fStopUnit: u,
      weight: 1
    });
    uiRenderGenSpecForm();
    uiRunGeneratorSynthesis(true);
  });

  host.querySelectorAll('[data-gb-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.gbDel, 10);
      if (Array.isArray(cfg.matchBands) && cfg.matchBands.length > 1 && idx >= 0 && idx < cfg.matchBands.length) {
        cfg.matchBands.splice(idx, 1);
        uiRenderGenSpecForm();
        uiRunGeneratorSynthesis(true);
      }
    });
  });

  host.querySelectorAll('.gen-band-inp').forEach(inp => {
    const idx = parseInt(inp.dataset.gbIdx, 10);
    const key = inp.dataset.gbKey;
    bindExprField(inp, {
      label: key === 'fStartVal' ? 'Band Start' : 'Band Stop',
      min: 1e-6,
      max: 1e9,
      getPrev: () => (cfg.matchBands && cfg.matchBands[idx] ? cfg.matchBands[idx][key] : 1),
      format: v => String(Number(v.toPrecision(5))),
      onPreview: (v) => { if (cfg.matchBands && cfg.matchBands[idx]) { cfg.matchBands[idx][key] = v; uiRunGeneratorSynthesis(true); } },
      onValid: (v) => { if (cfg.matchBands && cfg.matchBands[idx]) { cfg.matchBands[idx][key] = v; uiRunGeneratorSynthesis(true); } }
    });
  });

  host.querySelectorAll('.gen-band-unit').forEach(sel => {
    const idx = parseInt(sel.dataset.gbIdx, 10);
    const ukey = sel.dataset.gbUkey;
    sel.addEventListener('change', () => {
      if (cfg.matchBands && cfg.matchBands[idx]) {
        cfg.matchBands[idx][ukey] = parseFloat(sel.value) || 1e9;
        uiRunGeneratorSynthesis(true);
      }
    });
  });

  host.querySelectorAll('[data-gen-mfam]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.matchFamily = btn.dataset.genMfam;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-gen-ftype]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.filterType = btn.dataset.genFtype;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-gen-ftopo]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.filterTopo = btn.dataset.genFtopo;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-gen-atopo]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.attenTopo = btn.dataset.genAtopo;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-gen-stopo]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.splitterType = btn.dataset.genStopo;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-gen-pdir]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.phaseDir = btn.dataset.genPdir;
      uiRenderGenSpecForm();
      uiRunGeneratorSynthesis(true);
    });
  });
  const inpPhaseDeg = document.getElementById('gen-inp-phase-deg');
  if (inpPhaseDeg) bindExprField(inpPhaseDeg, {
    label: 'Phase Shift (°)', min: 1, max: 359,
    getPrev: () => cfg.phaseDeg ?? 90,
    onPreview: (v) => { cfg.phaseDeg = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { cfg.phaseDeg = v; uiRunGeneratorSynthesis(true); }
  });
  const selResp = document.getElementById('gen-sel-filter-resp');
  if (selResp) selResp.addEventListener('change', () => {
    cfg.filterResp = selResp.value;
    uiRenderGenSpecForm();
    uiRunGeneratorSynthesis(true);
  });
  const selOrd = document.getElementById('gen-sel-filter-order');
  if (selOrd) selOrd.addEventListener('change', () => {
    cfg.filterOrder = selOrd.value === 'any' ? 'any' : (parseInt(selOrd.value, 10) || 3);
    uiRunGeneratorSynthesis(true);
  });
  const selBt = document.getElementById('gen-sel-block-type');
  if (selBt) selBt.addEventListener('change', () => {
    cfg.blockType = selBt.value;
    uiRenderGenSpecForm();
    uiSyncGenGoalsControls();
    uiRunGeneratorSynthesis(true);
  });
  const selBm = document.getElementById('gen-sel-bias-mode');
  if (selBm) selBm.addEventListener('change', () => {
    cfg.biasMode = selBm.value;
    uiRunGeneratorSynthesis(true);
  });
  const selTuneCirc = document.getElementById('gen-sel-tune-circ');
  if (selTuneCirc) selTuneCirc.addEventListener('change', () => {
    cfg.tuneSourceCircuit = selTuneCirc.value || 'A';
    cfg.tuneLockedIds = [];
    uiRenderGenSpecForm();
    uiRunGeneratorSynthesis(true);
  });
  const selTuneGoal = document.getElementById('gen-sel-tune-goal');
  if (selTuneGoal) selTuneGoal.addEventListener('change', () => {
    cfg.tuneGoal = selTuneGoal.value || 'match_f0';
    uiRenderGenSpecForm();
    uiRunGeneratorSynthesis(true);
  });
  host.querySelectorAll('[data-gen-tune-lock]').forEach(chk => {
    chk.addEventListener('change', () => {
      const cid = parseInt(chk.dataset.genTuneLock, 10);
      const set = new Set(Array.isArray(cfg.tuneLockedIds) ? cfg.tuneLockedIds : []);
      if (chk.checked) set.add(cid);
      else set.delete(cid);
      cfg.tuneLockedIds = [...set];
      uiRunGeneratorSynthesis(true);
    });
  });
  host.querySelectorAll('[data-info]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openInfoModal(btn.dataset.info);
    });
  });
}

export function uiHandleGenCopyAction(act = 'open') {
  if (!uiGenSelectedSol) {
    showToast('Select a synthesized circuit first');
    return;
  }
  const replaceActive = act === 'replace';
  const openLab = act === 'open' || replaceActive;
  const res = copyGeneratedToLab(uiGenSelectedSol, _genDeps.getMaxCircuitsForMode(), replaceActive);
  if (res && res.error === 'limit') {
    showToast(`Maximum ${res.max} circuits in Lab (${_genDeps.isPhoneUI() ? 'switch to Desktop/Advanced in Settings for up to 12' : 'remove one first'})`);
    return;
  }
  if (openLab) {
    switchWorkspace('lab');
    _genDeps.syncInputs();
    _genDeps.commitHistory(true);
    _genDeps.updateAll(true);
    setTimeout(resizeAll, 20);
  } else {
    _genDeps.commitHistory(true);
  }
  showToast(replaceActive
    ? `Replaced Lab Circuit ${res.destKey} with ${res.name}`
    : `Copied ${res.name} to Lab (Circuit ${res.destKey})`);
}

function uiEnsureGenerateListeners() {
  if (uiGenListenersReady) return;
  uiGenListenersReady = true;

  document.querySelectorAll('[data-gen-cat]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cfg = uiGetGenCfg();
      cfg.category = btn.dataset.genCat;
      cfg.selectedSolId = null;
      uiRenderGenSpecForm();
      uiSyncGenGoalsControls();
      uiRunGeneratorSynthesis(true);
    });
  });

  const goalsToggle = document.getElementById('btn-gen-goals-toggle');
  if (goalsToggle) {
    goalsToggle.addEventListener('click', () => {
      const body = document.getElementById('gen-goals-body');
      const chev = document.getElementById('chev-gen-goals');
      if (!body) return;
      const open = body.classList.contains('hidden');
      body.classList.toggle('hidden', !open);
      if (chev) chev.style.transform = open ? 'rotate(90deg)' : '';
    });
  }

  document.querySelectorAll('[data-gen-dc]').forEach(btn => {
    btn.addEventListener('click', () => {
      uiGetGenCfg().dcGoal = btn.dataset.genDc;
      uiSyncGenGoalsControls();
      uiRunGeneratorSynthesis(true);
    });
  });
  document.querySelectorAll('[data-gen-resp]').forEach(btn => {
    btn.addEventListener('click', () => {
      uiGetGenCfg().responseGoal = btn.dataset.genResp;
      uiSyncGenGoalsControls();
      uiRunGeneratorSynthesis(true);
    });
  });
  document.querySelectorAll('[data-gen-fprio]').forEach(btn => {
    btn.addEventListener('click', () => {
      uiGetGenCfg().filterPriority = btn.dataset.genFprio;
      uiSyncGenGoalsControls();
      uiRunGeneratorSynthesis(true);
    });
  });
  const chkRip = document.getElementById('chk-gen-maxrip');
  if (chkRip) chkRip.addEventListener('change', () => {
    uiGetGenCfg().maxRippleEnabled = chkRip.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpRip = document.getElementById('inp-gen-maxrip');
  if (inpRip) bindExprField(inpRip, {
    label: 'Max Ripple (dB)', min: 0, max: 6,
    getPrev: () => uiGetGenCfg().maxRippleDb ?? 0.5,
    onPreview: (v) => { uiGetGenCfg().maxRippleDb = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().maxRippleDb = v; uiRunGeneratorSynthesis(true); }
  });
  const chkRo = document.getElementById('chk-gen-minro');
  if (chkRo) chkRo.addEventListener('change', () => {
    uiGetGenCfg().minRolloffEnabled = chkRo.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpRo = document.getElementById('inp-gen-minro');
  if (inpRo) bindExprField(inpRo, {
    label: 'Min Roll-off (dB/oct)', min: 3, max: 120,
    getPrev: () => uiGetGenCfg().minRolloffDbOct ?? 18,
    onPreview: (v) => { uiGetGenCfg().minRolloffDbOct = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().minRolloffDbOct = v; uiRunGeneratorSynthesis(true); }
  });
  const chkIl = document.getElementById('chk-gen-maxil');
  if (chkIl) chkIl.addEventListener('change', () => {
    uiGetGenCfg().maxIlEnabled = chkIl.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpIl = document.getElementById('inp-gen-maxil');
  if (inpIl) bindExprField(inpIl, {
    label: 'Max IL (dB)', min: 0.01, max: 30,
    getPrev: () => uiGetGenCfg().maxIlDb ?? 0.5,
    onPreview: (v) => { uiGetGenCfg().maxIlDb = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().maxIlDb = v; uiRunGeneratorSynthesis(true); }
  });
  const gEs = document.getElementById('gen-eseries');
  if (gEs) gEs.addEventListener('change', () => {
    uiGetGenCfg().eSeries = gEs.value || 'off';
    uiRunGeneratorSynthesis(true);
  });
  const chkRl = document.getElementById('chk-gen-minrl');
  if (chkRl) chkRl.addEventListener('change', () => {
    uiGetGenCfg().minRlEnabled = chkRl.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpRl = document.getElementById('inp-gen-minrl');
  if (inpRl) bindExprField(inpRl, {
    label: 'Target RL (dB)', min: 1, max: 60,
    getPrev: () => uiGetGenCfg().minRlDb,
    onPreview: (v) => { uiGetGenCfg().minRlDb = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().minRlDb = v; uiRunGeneratorSynthesis(true); }
  });
  const chkMc = document.getElementById('chk-gen-maxcomps');
  if (chkMc) chkMc.addEventListener('change', () => {
    uiGetGenCfg().maxCompsEnabled = chkMc.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpMc = document.getElementById('inp-gen-maxcomps');
  if (inpMc) bindExprField(inpMc, {
    label: 'Max Elements', min: 1, max: 20, integer: true,
    getPrev: () => uiGetGenCfg().maxComps,
    onPreview: (v) => { uiGetGenCfg().maxComps = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().maxComps = v; uiRunGeneratorSynthesis(true); }
  });
  const chkQ = document.getElementById('chk-gen-maxq');
  if (chkQ) chkQ.addEventListener('change', () => {
    uiGetGenCfg().maxQEnabled = chkQ.checked;
    uiRunGeneratorSynthesis(true);
  });
  const inpQ = document.getElementById('inp-gen-maxq');
  if (inpQ) bindExprField(inpQ, {
    label: 'Max Q', min: 0.1, max: 500,
    getPrev: () => uiGetGenCfg().maxQ,
    onPreview: (v) => { uiGetGenCfg().maxQ = v; uiRunGeneratorSynthesis(true); },
    onValid: (v) => { uiGetGenCfg().maxQ = v; uiRunGeneratorSynthesis(true); }
  });
  const chkR = document.getElementById('chk-gen-range');
  if (chkR) chkR.addEventListener('change', () => {
    uiGetGenCfg().rangeEnabled = chkR.checked;
    uiRunGeneratorSynthesis(true);
  });
  [
    ['inp-gen-lmin', 'Min L (nH)', 'minLnH', 0.0001, 1e6],
    ['inp-gen-lmax', 'Max L (nH)', 'maxLnH', 0.001, 1e9],
    ['inp-gen-cmin', 'Min C (pF)', 'minCpF', 0.0001, 1e6],
    ['inp-gen-cmax', 'Max C (pF)', 'maxCpF', 0.001, 1e9]
  ].forEach(([id, lbl, key, mn, mx]) => {
    const el = document.getElementById(id);
    if (!el) return;
    bindExprField(el, {
      label: lbl, min: mn, max: mx,
      getPrev: () => uiGetGenCfg()[key],
      onPreview: (v) => { uiGetGenCfg()[key] = v; uiRunGeneratorSynthesis(true); },
      onValid: (v) => { uiGetGenCfg()[key] = v; uiRunGeneratorSynthesis(true); }
    });
  });
  const chkNoL = document.getElementById('chk-gen-nol');
  if (chkNoL) chkNoL.addEventListener('change', () => {
    uiGetGenCfg().noInductors = chkNoL.checked;
    uiRunGeneratorSynthesis(true);
  });
  const chkNoS = document.getElementById('chk-gen-nostubs');
  if (chkNoS) chkNoS.addEventListener('change', () => {
    uiGetGenCfg().noStubs = chkNoS.checked;
    uiRunGeneratorSynthesis(true);
  });

  const copyBtn = document.getElementById('btn-gen-copy');
  const copyOpenBtn = document.getElementById('btn-gen-copy-open');
  if (copyBtn) copyBtn.addEventListener('click', () => uiHandleGenCopyAction('copy'));
  if (copyOpenBtn) copyOpenBtn.addEventListener('click', () => uiHandleGenCopyAction('open'));
}

export function syncGenControls() {
  uiEnsureGenerateListeners();
  uiRenderGenSpecForm();
  uiSyncGenGoalsControls();
}

export function initGenerateWorkspaceView() {
  syncGenControls();
  uiRunGeneratorSynthesis(true);
}

