// =========================================================================
// STATE, PERSISTENCE, GROUPS, MARKERS, SUBSETS & PROJECT SERIALIZATION
// =========================================================================
import { parseTouchstone, ensureTouchstoneStepMeta, SAMPLE_S2P } from './touchstone.js';

export const STORAGE_KEY = 'rfplotter_v1_state';
const LEGACY_STORAGE_KEY = 'smithlab_b1_v2_state';
const SESSION_STATE_KEY = 'rfplotter_inst_state_v1';
const SESSION_ID_KEY = 'rfplotter_inst_id_v1';
const PREFS_STORAGE_KEY = 'rfplotter_prefs_v1';
const INSTANCES_KEY = 'rfplotter_live_instances_v1';

// Per-tab unique instance ID so simultaneous desktop instances keep independent caches
function ensureInstanceId() {
  try {
    let id = sessionStorage.getItem(SESSION_ID_KEY);
    if (!id) {
      id = `inst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(SESSION_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return 'inst_mem';
  }
}
export const INSTANCE_ID = ensureInstanceId();

export function detectDefaultUiMode() {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth || 1024;
  const h = window.innerHeight || 800;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return (Math.min(w, h) < 600 || (w < 768 && coarse)) ? 'mobile' : 'desktop';
}

// 12 maximally distinct, high-contrast hues evenly spaced around the wheel
export const SWATCHES = [
  '#6da6e6', '#4fc4ad', '#88c456', '#e5b84b', '#e88948', '#e06c6c',
  '#d978a8', '#b48ce0', '#818cf8', '#38bdf8', '#a3e635', '#d8dee9'
];

export const CIRCUIT_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

export function defaultPortCfg() {
  return {
    ZL: { rMin: 0, rMax: 500, rStep: 1, xMin: -500, xMax: 500, xStep: 1, adjOpen: false },
    ZS: { rMin: 1, rMax: 500, rStep: 1, xMin: -500, xMax: 500, xStep: 1, adjOpen: false }
  };
}

export function defaultPlotSlots() {
  return [
    { kind: 'smith', smithMode: 'Z', param: 'S11', rectMetric: 's11db', source: 'active', tableFmt: 'RI', showMarkers: true },
    { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22db', source: 'active', tableFmt: 'RI', showMarkers: true },
    { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', tableFmt: 'RI', showMarkers: true },
    { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's22db', source: 'active', tableFmt: 'RI', showMarkers: true },
    { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active', tableFmt: 'RI', showMarkers: true },
    { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 'vswr', source: 'active', tableFmt: 'RI', showMarkers: true }
  ];
}

export function defaultMarkerCols() {
  return { zin: true, gam: true, rl: true, vswr: true, s21: true, q: false };
}

export function defaultF0CfgForUnit(unit = 1e9) {
  const u = Number(unit) || 1e9;
  if (u <= 1) return { min: 10, max: 1000, step: 10, adjOpen: false };
  if (u <= 1e3) return { min: 10, max: 1000, step: 10, adjOpen: false };
  if (u <= 1e6) return { min: 1, max: 1000, step: 5, adjOpen: false };
  if (u <= 1e9) return { min: 0.1, max: 6.0, step: 0.05, adjOpen: false };
  return { min: 0.1, max: 3.0, step: 0.01, adjOpen: false };
}

export function defaultF0Cfg() {
  return defaultF0CfgForUnit(1e9);
}

export function defaultLocks() {
  return { Z0: true, ZS: true, ZL: true };
}

export function defaultCircuitPort(z0 = 50) {
  const r = Number.isFinite(Number(z0)) && Number(z0) > 0 ? Number(z0) : 50;
  return {
    ZS: { re: r, im: 0 },
    ZL: { re: r, im: 0 },
    sourceMode: 'fixed',
    sourceS1P: null,
    loadMode: 'fixed',
    loadS1P: null
  };
}

const WS_NAMES = ['inspect', 'generate', 'lab'];
const STATE_E_SERIES = ['E6', 'E12', 'E24', 'E48', 'E96'];

export function defaultGenConfig() {
  return {
    category: 'match',          // 'match' | 'filter' | 'block' | 'matchfilter' | 'tune'
    f0Val: 1.0,
    f0Unit: 1e9,
    Z0: 50,
    ZS: { re: 50, im: 0 },
    ZL: { re: 150, im: 0 },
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
    biasMode: 'any',            // 'any' | 'biastee' | 'dcblock' | 'choke'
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
    maxCompsEnabled: false,
    maxComps: 4,
    maxQEnabled: false,
    maxQ: 8,
    rangeEnabled: false,
    minLnH: 0.5,
    maxLnH: 200,
    minCpF: 0.2,
    maxCpF: 500,
    noInductors: false,
    noStubs: false,
    eSeries: 'off',             // 'off' | 'E6' | 'E12' | 'E24' | 'E48' | 'E96'
    tuneGoal: 'match_f0',       // 'match_f0' | 'match_bw' | 'lp_filter' | 'bp_filter'
    tuneSourceCircuit: 'A',
    tuneLockedIds: [],
    selectedSolId: null
  };
}

export function defaultModePresets() {
  const mk = (isInsp) => ({
    basic: {
      plotLayout: '1', splitDir: 'horizontal', gridDensity: 'normal',
      showTraces: false, showZYPivot: false, showMarkers: false,
      sweepEnabled: isInsp, schemShowVals: true, schemShowPorts: false,
      slot2Metric: 's21', slot3Metric: 's11db'
    },
    standard: {
      plotLayout: '3', splitDir: 'horizontal', gridDensity: 'normal',
      showTraces: false, showZYPivot: false, showMarkers: false,
      sweepEnabled: isInsp, schemShowVals: true, schemShowPorts: true,
      slot2Metric: 's21', slot3Metric: 's11db'
    },
    advanced: {
      plotLayout: '5', splitDir: 'horizontal', gridDensity: 'fine',
      showTraces: true, showZYPivot: true, showMarkers: false,
      sweepEnabled: true, schemShowVals: true, schemShowPorts: true,
      slot2Metric: 's11db', slot3Metric: 's22db', slot4Metric: 's21'
    }
  });
  const mkGen = () => ({
    basic: {
      plotLayout: '1', splitDir: 'horizontal', gridDensity: 'normal',
      showTraces: false, showZYPivot: false, showMarkers: false,
      sweepEnabled: true, schemShowVals: true, schemShowPorts: false,
      slot2Metric: 's21', slot3Metric: 's11db'
    },
    standard: {
      plotLayout: '3', splitDir: 'horizontal', gridDensity: 'normal',
      showTraces: false, showZYPivot: false, showMarkers: false,
      sweepEnabled: true, schemShowVals: true, schemShowPorts: true,
      slot2Metric: 's21', slot3Metric: 's11db'
    },
    advanced: {
      plotLayout: '5', splitDir: 'horizontal', gridDensity: 'fine',
      showTraces: false, showZYPivot: true, showMarkers: false,
      sweepEnabled: true, schemShowVals: true, schemShowPorts: true,
      slot2Metric: 's11db', slot3Metric: 's22db', slot4Metric: 's21'
    }
  });
  return { inspect: mk(true), generate: mkGen(), lab: mk(false) };
}

export function makeCircuitMeta(key, customName = null, visible = true, label = '') {
  const idx = Math.max(0, CIRCUIT_KEYS.indexOf(key));
  return {
    name: customName || `Circuit ${key}`,
    label: typeof label === 'string' ? label.trim().slice(0, 18) : '',
    visible: visible !== false,
    color: SWATCHES[idx % SWATCHES.length],
    locked: false,
    deltaMode: false
  };
}

export function createWorkspaceSnapshot(ws = 'lab') {
  const isInsp = ws === 'inspect';
  const isGen = ws === 'generate';
  return {
    chartMode: 'Z',
    gridDensity: 'normal',
    showTraces: false,
    showZYPivot: false,
    showTolerances: true,
    showBandLegend: true,
    showSmithGuide: false,
    showRectMetrics: false,
    showStabilityCircles: false,
    plotView: 'smith',
    plotLayout: '1',
    plotSlots: defaultPlotSlots(),
    splitDir: 'horizontal',
    rectMetric: 's21',
    Z0: 50,
    f0Val: 1.0,
    f0Unit: 1e9,
    f0Cfg: defaultF0Cfg(),
    bwVal: 200,
    bwUnit: 1e6,
    sweepInputMode: 'bw',
    sweepPts: 201,
    ZL: { re: 50, im: 0 },
    ZS: { re: 50, im: 0 },
    sourceMode: 'fixed',
    sourceS1P: null,
    loadMode: 'fixed',
    loadS1P: null,
    circuitPorts: { A: defaultCircuitPort(50) },
    portCfg: defaultPortCfg(),
    targets: { matchEnabled: false, matchMode: 'rl', matchVal: 20, qEnabled: false, qVal: 2.0, refEnabled: false, refRe: 50, refIm: 0, lMatchZones: false, lMatchZoneMode: 'yinyang', regions: [] },
    sweepEnabled: isInsp || isGen,
    compareMode: false,
    showBothCompare: true,
    compareViewMode: 'overlay',
    activeCircuit: 'A',
    circuitOrder: ['A'],
    circuitMeta: { A: makeCircuitMeta('A') },
    circuits: { A: [], B: [] },
    selectedCompId: null,
    selectedElemId: null,
    selectedProbeIdx: null,
    showMarkers: false,
    markerCols: defaultMarkerCols(),
    markers: [],
    activeMarkerId: null,
    traceSubsets: []
  };
}

const WS_FIELDS = [
  'chartMode', 'gridDensity', 'showTraces', 'showZYPivot', 'showTolerances', 'showBandLegend', 'showSmithGuide', 'showRectMetrics', 'showStabilityCircles', 'plotView', 'plotLayout',
  'plotSlots', 'splitDir', 'rectMetric', 'Z0', 'f0Val', 'f0Unit', 'f0Cfg',
  'bwVal', 'bwUnit', 'sweepInputMode', 'sweepPts', 'ZL', 'ZS', 'sourceMode', 'sourceS1P', 'loadMode', 'loadS1P', 'circuitPorts', 'portCfg',
  'targets', 'sweepEnabled', 'compareMode', 'showBothCompare', 'compareViewMode', 'activeCircuit',
  'circuitOrder', 'circuitMeta', 'circuits', 'selectedCompId', 'selectedElemId', 'selectedProbeIdx',
  'showMarkers', 'markerCols', 'markers', 'activeMarkerId', 'traceSubsets'
];

const MODE_PRESET_FIELDS = [
  'plotLayout', 'splitDir', 'gridDensity', 'showTraces', 'showZYPivot',
  'showMarkers', 'sweepEnabled', 'schemShowVals', 'schemShowPorts'
];

const initInspect = createWorkspaceSnapshot('inspect');
const initGenerate = createWorkspaceSnapshot('generate');
const initLab = createWorkspaceSnapshot('lab');

export const state = {
  activeWorkspace: 'inspect',   // 'inspect' (default) | 'generate' | 'lab'
  complexityMode: 'basic',      // 'basic' (default) | 'standard' | 'advanced'
  modePresets: defaultModePresets(),
  appMode: 'default',           // Legacy alias preserved for old project files
  ...JSON.parse(JSON.stringify(initInspect)),
  showBandLegend: true,
  showSmithGuide: false,
  showRectMetrics: false,
  showStabilityCircles: false,
  colorComponents: true,
  workspaces: {
    inspect: initInspect,
    generate: initGenerate,
    lab: initLab
  },
  dragLocked: true,             // Chart port-drag lock ACTIVE by default
  locks: defaultLocks(),        // Value locks for Z0, ZS, ZL
  eSeriesSnap: 'off',           // 'off' | 'E6' | 'E12' | 'E24' | 'E48' | 'E96'
  eSeriesLast: 'E24',
  genConfig: defaultGenConfig(),
  paneSizes: { markerH: null, schemH: null, plotColSplit: null, plotRowSplit: null },
  uiTheme: 'dark',
  uiMode: detectDefaultUiMode(),
  uiLayout: 'auto',
  _ignoreParasitics: false,
  _ignoreTolerances: false,
  _imgExportThemeUserSet: false,
  _userHidSchemPorts: false,
  unitSystem: 'metric',
  freqUnitPref: 'auto',         // 'auto' | 'si' | 'Hz' | 'kHz' | 'MHz' | 'GHz'
  zFormat: 'rx',                // 'rx' | 'gb' | 'magang' | 'norm'
  s11Format: 'ri',              // 'ri' (Re+jIm default) | 'ma' | 'db'
  schematicStd: 'IEC',
  schemShowVals: true,
  schemShowPorts: false,
  showSchemProbes: false,
  fsTitle: '',
  fsSubtitle: '',
  fsMonoComps: false,
  sweepAdjOpen: false,
  sweepBandsOpen: false,
  loadS1PPasteOpen: false,
  nextId: 1,
  hoveredCompId: null,
  markerAdjOpen: false,
  nextMarkerId: 1,
  nextSubsetId: 1,
  imgExportSize: 'medium',      // 'small' | 'medium' | 'large' | 'custom'
  imgExportTheme: 'dark',       // 'dark' | 'light'
  imgCustomW: 1600,
  imgCustomH: '',
  schemaVer: 4,
  setupOpen: { sim: false, ports: false, targets: false }
};

export const slotViews = [
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 },
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 },
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 },
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 },
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 },
  { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 }
];
const wsSlotViews = {
  inspect: slotViews.map(v => ({ ...v })),
  generate: slotViews.map(v => ({ ...v })),
  lab: slotViews.map(v => ({ ...v }))
};
export const view = slotViews[0];
export const rectView = slotViews[1];
export const hist = { past: [], future: [], max: 60 };
let histTimer = null;

export function syncActivePortsToCircuit() {
  if (!state.circuitPorts || typeof state.circuitPorts !== 'object') state.circuitPorts = {};
  const k = state.activeCircuit || 'A';
  state.circuitPorts[k] = {
    ZS: { re: state.ZS ? state.ZS.re : state.Z0, im: state.ZS ? state.ZS.im : 0 },
    ZL: { re: state.ZL ? state.ZL.re : state.Z0, im: state.ZL ? state.ZL.im : 0 },
    sourceMode: state.sourceMode === 's1p' ? 's1p' : 'fixed',
    sourceS1P: state.sourceS1P ? JSON.parse(JSON.stringify(state.sourceS1P)) : null,
    loadMode: state.loadMode === 's1p' ? 's1p' : 'fixed',
    loadS1P: state.loadS1P ? JSON.parse(JSON.stringify(state.loadS1P)) : null
  };
}

export function loadCircuitPortsToLive(key = state.activeCircuit) {
  if (!state.circuitPorts || typeof state.circuitPorts !== 'object') state.circuitPorts = {};
  const p = state.circuitPorts[key] || defaultCircuitPort(state.Z0);
  state.circuitPorts[key] = p;
  state.ZS = { re: p.ZS.re, im: p.ZS.im };
  state.ZL = { re: p.ZL.re, im: p.ZL.im };
  state.sourceMode = p.sourceMode === 's1p' && p.sourceS1P ? 's1p' : 'fixed';
  state.sourceS1P = p.sourceS1P ? JSON.parse(JSON.stringify(p.sourceS1P)) : null;
  state.loadMode = p.loadMode === 's1p' && p.loadS1P ? 's1p' : 'fixed';
  state.loadS1P = p.loadS1P ? JSON.parse(JSON.stringify(p.loadS1P)) : null;
}

export function getCircuitPorts(key = state.activeCircuit) {
  if (key === state.activeCircuit) {
    return {
      ZS: state.ZS,
      ZL: state.ZL,
      sourceMode: state.sourceMode,
      sourceS1P: state.sourceS1P,
      loadMode: state.loadMode,
      loadS1P: state.loadS1P
    };
  }
  if (!state.circuitPorts || !state.circuitPorts[key]) {
    return defaultCircuitPort(state.Z0);
  }
  return state.circuitPorts[key];
}

export function getCircuitPortState(key = state.activeCircuit) {
  if (key === state.activeCircuit) return state;
  const p = getCircuitPorts(key);
  return {
    ...state,
    ZS: p.ZS,
    ZL: p.ZL,
    sourceMode: p.sourceMode || 'fixed',
    sourceS1P: p.sourceS1P || null,
    loadMode: p.loadMode || 'fixed',
    loadS1P: p.loadS1P || null
  };
}

export function setActiveCircuit(key) {
  const keys = getCircuitKeys();
  const target = keys.includes(key) ? key : (keys[0] || 'A');
  syncActivePortsToCircuit();
  state.activeCircuit = target;
  loadCircuitPortsToLive(target);
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  return target;
}

function captureCurrentWorkspace() {
  syncActivePortsToCircuit();
  const out = {};
  for (const k of WS_FIELDS) {
    out[k] = JSON.parse(JSON.stringify(state[k]));
  }
  return out;
}

function applyWorkspaceToLive(wsSnap) {
  for (const k of WS_FIELDS) {
    if (wsSnap[k] !== undefined) {
      state[k] = JSON.parse(JSON.stringify(wsSnap[k]));
    }
  }
  loadCircuitPortsToLive(state.activeCircuit);
}

function captureLiveModePreset() {
  const out = {};
  for (const k of MODE_PRESET_FIELDS) out[k] = state[k];
  out.slot2Metric = (state.plotSlots && state.plotSlots[2] && state.plotSlots[2].rectMetric) || 's21';
  out.slot3Metric = (state.plotSlots && state.plotSlots[3] && state.plotSlots[3].rectMetric) || 's11db';
  return out;
}

function ensureModePresets() {
  const defs = defaultModePresets();
  if (!state.modePresets || typeof state.modePresets !== 'object') {
    state.modePresets = defs;
    return;
  }
  for (const ws of WS_NAMES) {
    if (!state.modePresets[ws] || typeof state.modePresets[ws] !== 'object') {
      state.modePresets[ws] = defs[ws];
    } else {
      for (const m of ['basic', 'standard', 'advanced']) {
        state.modePresets[ws][m] = { ...defs[ws][m], ...(state.modePresets[ws][m] || {}) };
      }
    }
  }
}

export function syncActiveWorkspaceCache() {
  if (!state.workspaces) {
    state.workspaces = {
      inspect: createWorkspaceSnapshot('inspect'),
      generate: createWorkspaceSnapshot('generate'),
      lab: createWorkspaceSnapshot('lab')
    };
  }
  for (const ws of WS_NAMES) {
    if (!state.workspaces[ws]) state.workspaces[ws] = createWorkspaceSnapshot(ws);
  }
  const actWs = WS_NAMES.includes(state.activeWorkspace) ? state.activeWorkspace : 'inspect';
  state.activeWorkspace = actWs;
  state.workspaces[actWs] = captureCurrentWorkspace();
  ensureModePresets();
  const cm = ['basic', 'standard', 'advanced'].includes(state.complexityMode) ? state.complexityMode : 'basic';
  state.modePresets[actWs][cm] = captureLiveModePreset();
}

export function switchMode(nextMode) {
  const target = ['basic', 'standard', 'advanced'].includes(nextMode) ? nextMode : 'basic';
  if (state.complexityMode === target) return false;
  ensureModePresets();
  const ws = WS_NAMES.includes(state.activeWorkspace) ? state.activeWorkspace : 'inspect';
  state.modePresets[ws][state.complexityMode] = captureLiveModePreset();
  state.complexityMode = target;
  const preset = state.modePresets[ws][target];
  if (preset) {
    for (const k of MODE_PRESET_FIELDS) {
      if (preset[k] !== undefined) state[k] = preset[k];
    }
    if (state.plotSlots && state.plotSlots[2] && preset.slot2Metric && state.plotSlots[2].kind === 'rect') {
      state.plotSlots[2].rectMetric = preset.slot2Metric;
    }
    if (state.plotSlots && state.plotSlots[3] && preset.slot3Metric && state.plotSlots[3].kind === 'rect') {
      state.plotSlots[3].rectMetric = preset.slot3Metric;
    }
  }
  syncActiveWorkspaceCache();
  return true;
}

export function switchWorkspace(nextWs) {
  const target = WS_NAMES.includes(nextWs) ? nextWs : 'inspect';
  if (state.activeWorkspace === target) return false;
  syncActiveWorkspaceCache();
  wsSlotViews[state.activeWorkspace] = slotViews.map(v => ({ ...v }));
  state.activeWorkspace = target;
  if (!state.workspaces[target]) state.workspaces[target] = createWorkspaceSnapshot(target);
  applyWorkspaceToLive(state.workspaces[target]);
  ensureModePresets();
  const cm = ['basic', 'standard', 'advanced'].includes(state.complexityMode) ? state.complexityMode : 'basic';
  const preset = state.modePresets[target][cm];
  if (preset) {
    for (const k of MODE_PRESET_FIELDS) {
      if (preset[k] !== undefined) state[k] = preset[k];
    }
    if (state.plotSlots && state.plotSlots[2] && preset.slot2Metric && state.plotSlots[2].kind === 'rect') {
      state.plotSlots[2].rectMetric = preset.slot2Metric;
    }
    if (state.plotSlots && state.plotSlots[3] && preset.slot3Metric && state.plotSlots[3].kind === 'rect') {
      state.plotSlots[3].rectMetric = preset.slot3Metric;
    }
  }
  const savedV = wsSlotViews[target] || [];
  for (let i = 0; i < 6; i++) {
    slotViews[i].zoom = savedV[i] ? savedV[i].zoom : 1;
    slotViews[i].zoomX = savedV[i] && savedV[i].zoomX ? savedV[i].zoomX : 1;
    slotViews[i].zoomY = savedV[i] && savedV[i].zoomY ? savedV[i].zoomY : 1;
    slotViews[i].panX = savedV[i] ? savedV[i].panX : 0;
    slotViews[i].panY = savedV[i] ? savedV[i].panY : 0;
  }
  state.hoveredCompId = null;
  state._userHidSchemPorts = false;
  return true;
}

function reletterCircuits(orderedOldKeys) {
  syncActivePortsToCircuit();
  const valid = orderedOldKeys.filter(k => CIRCUIT_KEYS.includes(k));
  if (!valid.length) return;
  const newOrder = [];
  const nextCircuits = { A: [], B: [] };
  const nextMeta = {};
  const nextPorts = {};
  const remap = {};

  valid.forEach((oldK, idx) => {
    const newK = CIRCUIT_KEYS[idx];
    remap[oldK] = newK;
    newOrder.push(newK);
    nextCircuits[newK] = state.circuits[oldK] || [];
    const oldM = getCircuitMeta(oldK);
    const isDefaultName = !oldM.name || oldM.name === `Circuit ${oldK}`;
    nextMeta[newK] = {
      name: isDefaultName ? `Circuit ${newK}` : oldM.name,
      label: oldM.label || '',
      visible: oldM.visible !== false,
      color: oldM.color || SWATCHES[idx % SWATCHES.length],
      locked: Boolean(oldM.locked),
      deltaMode: Boolean(oldM.deltaMode)
    };
    const oldP = (state.circuitPorts && state.circuitPorts[oldK]) || defaultCircuitPort(state.Z0);
    nextPorts[newK] = JSON.parse(JSON.stringify(oldP));
  });

  state.circuitOrder = newOrder;
  state.circuits = nextCircuits;
  state.circuitMeta = nextMeta;
  state.circuitPorts = nextPorts;
  state.activeCircuit = remap[state.activeCircuit] || newOrder[0] || 'A';
  (state.plotSlots || []).forEach(sl => {
    if (sl && sl.source && sl.source !== 'active') {
      sl.source = remap[sl.source] || 'active';
    }
  });
  loadCircuitPortsToLive(state.activeCircuit);
}

export function reorderCircuitOrder(fromKey, toKey) {
  const keys = getCircuitKeys();
  const fromIdx = keys.indexOf(fromKey);
  const toIdx = keys.indexOf(toKey);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return false;
  const next = [...keys];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  reletterCircuits(next);
  return true;
}

export function reorderCircuitToIndex(fromKey, rawDestIdx) {
  const keys = getCircuitKeys();
  const fromIdx = keys.indexOf(fromKey);
  if (fromIdx === -1) return false;
  let dest = Math.max(0, Math.min(keys.length, rawDestIdx));
  if (dest > fromIdx) dest -= 1;
  if (dest === fromIdx || dest < 0 || dest >= keys.length) return false;
  const next = [...keys];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(dest, 0, moved);
  reletterCircuits(next);
  return true;
}

export function getCircuitKeys() {
  const ord = Array.isArray(state.circuitOrder) && state.circuitOrder.length ? state.circuitOrder : ['A'];
  return ord.filter(k => CIRCUIT_KEYS.includes(k));
}

export function getCircuitMeta(key) {
  if (!state.circuitMeta) state.circuitMeta = {};
  if (!state.circuitMeta[key]) state.circuitMeta[key] = makeCircuitMeta(key);
  return state.circuitMeta[key];
}

export const getComps = (k = state.activeCircuit) => {
  if (!state.circuits[k]) state.circuits[k] = [];
  return state.circuits[k];
};

export function addCircuit(customName = null, comps = [], ports = null, label = '') {
  const keys = getCircuitKeys();
  if (keys.length >= CIRCUIT_KEYS.length) return null;
  const nextKey = CIRCUIT_KEYS.find(k => !keys.includes(k));
  if (!nextKey) return null;
  syncActivePortsToCircuit();
  state.circuitOrder = [...keys, nextKey];
  state.circuits[nextKey] = Array.isArray(comps) ? comps : [];
  if (!state.circuitMeta) state.circuitMeta = {};
  state.circuitMeta[nextKey] = makeCircuitMeta(nextKey, customName, true, label);
  if (!state.circuitPorts) state.circuitPorts = {};
  state.circuitPorts[nextKey] = ports
    ? JSON.parse(JSON.stringify(ports))
    : defaultCircuitPort(state.Z0);
  return nextKey;
}

export function cloneCircuit(srcKey, customName = null) {
  syncActivePortsToCircuit();
  const src = getComps(srcKey);
  const cloned = src.map(c => {
    const copy = JSON.parse(JSON.stringify(c));
    copy.id = state.nextId++;
    if (copy.type === 'subgroup' && Array.isArray(copy.elements)) {
      copy.elements.forEach(el => { el.id = state.nextId++; });
      copy.selectedElemId = copy.elements[0] ? copy.elements[0].id : null;
    }
    return copy;
  });
  const srcMeta = getCircuitMeta(srcKey);
  const srcPorts = getCircuitPorts(srcKey);
  const baseLabel = srcMeta.label ? `${srcMeta.label} copy`.slice(0, 18) : '';
  return addCircuit(customName, cloned, srcPorts, baseLabel);
}

export function cloneCircuitPorts(srcKey, customName = null) {
  syncActivePortsToCircuit();
  const srcMeta = getCircuitMeta(srcKey);
  const srcPorts = getCircuitPorts(srcKey);
  const baseLabel = srcMeta.label ? `${srcMeta.label} ports`.slice(0, 18) : '';
  return addCircuit(customName, [], srcPorts, baseLabel);
}

export function deleteCircuit(key) {
  const keys = getCircuitKeys();
  if (keys.length <= 1) {
    state.circuits[key] = [];
    state.circuitPorts = { [key]: defaultCircuitPort(state.Z0) };
    loadCircuitPortsToLive(key);
    return true;
  }
  const remaining = keys.filter(k => k !== key);
  if (state.activeCircuit === key) {
    state.activeCircuit = remaining[0] || 'A';
  }
  reletterCircuits(remaining);
  return true;
}

export function transferCircuitToLab(srcKey, targetLabKey = null, maxCircuits = CIRCUIT_KEYS.length) {
  syncActiveWorkspaceCache();
  const srcComps = getComps(srcKey);
  const tsComp = srcComps.find(c => c.type === 'touchstone' && c.tsData);
  if (!tsComp) return null;

  const lab = state.workspaces.lab || createWorkspaceSnapshot('lab');
  if (!Array.isArray(lab.circuitOrder) || !lab.circuitOrder.length) lab.circuitOrder = ['A'];
  if (!lab.circuits) lab.circuits = { A: [], B: [] };
  if (!lab.circuitMeta) lab.circuitMeta = { A: makeCircuitMeta('A') };
  if (!lab.circuitPorts) lab.circuitPorts = { A: defaultCircuitPort(lab.Z0 || 50) };

  const labEmpty = lab.circuitOrder.every(k => !(lab.circuits[k] && lab.circuits[k].length)) &&
    !(lab.loadMode === 's1p' && lab.loadS1P) &&
    !(lab.sourceMode === 's1p' && lab.sourceS1P);

  let destKey = targetLabKey;
  if (!destKey) {
    destKey = lab.activeCircuit || 'A';
    if (!lab.circuitOrder.includes(destKey)) destKey = lab.circuitOrder[0] || 'A';
    const cap = Math.max(1, Math.min(CIRCUIT_KEYS.length, maxCircuits));
    if (lab.circuits[destKey] && lab.circuits[destKey].length > 0 && lab.circuitOrder.length < cap) {
      const freeKey = CIRCUIT_KEYS.find(k => !lab.circuitOrder.includes(k));
      if (freeKey) {
        lab.circuitOrder.push(freeKey);
        lab.circuits[freeKey] = [];
        lab.circuitMeta[freeKey] = makeCircuitMeta(freeKey, tsComp.customName || tsComp.fileName || `Circuit ${freeKey}`, true);
        lab.circuitPorts[freeKey] = defaultCircuitPort(lab.Z0 || 50);
        destKey = freeKey;
      }
    }
  } else if (!lab.circuitOrder.includes(destKey) && CIRCUIT_KEYS.includes(destKey) && lab.circuitOrder.length < Math.max(1, Math.min(CIRCUIT_KEYS.length, maxCircuits))) {
    lab.circuitOrder.push(destKey);
    lab.circuits[destKey] = [];
    lab.circuitMeta[destKey] = makeCircuitMeta(destKey, tsComp.customName || tsComp.fileName || `Circuit ${destKey}`, true);
    lab.circuitPorts[destKey] = defaultCircuitPort(lab.Z0 || 50);
  }

  const copy = JSON.parse(JSON.stringify(tsComp));
  copy.id = state.nextId++;
  if (!lab.circuits[destKey]) lab.circuits[destKey] = [];
  lab.circuits[destKey].push(copy);
  lab.activeCircuit = destKey;

  // Sync shared frequency sweep & analysis settings from the active source workspace
  const syncCommonSettings = (dst, src) => {
    if (!dst || !src) return;
    if (Array.isArray(src.traceSubsets) && src.traceSubsets.length) {
      dst.traceSubsets = JSON.parse(JSON.stringify(src.traceSubsets));
    }
    if (Array.isArray(src.markers) && src.markers.length) {
      dst.markers = JSON.parse(JSON.stringify(src.markers));
      dst.activeMarkerId = src.activeMarkerId || dst.markers[0].id;
      dst.markerDeltaMode = Boolean(src.markerDeltaMode);
      dst.showMarkers = Boolean(src.showMarkers);
    }
    if (src.rectMetric) dst.rectMetric = src.rectMetric;
    if (src.smithMode) dst.smithMode = src.smithMode;
    if (src.zFormat) dst.zFormat = src.zFormat;
    if (src.reflFormat) dst.reflFormat = src.reflFormat;
    if (src.freqUnitPref) dst.freqUnitPref = src.freqUnitPref;
    if (typeof src.showSweepBands === 'boolean') dst.showSweepBands = src.showSweepBands;
    if (typeof src.showPlotMarkers === 'boolean') dst.showPlotMarkers = src.showPlotMarkers;
  };

  if (tsComp.tsData) {
    const p = ensureTouchstoneStepMeta(tsComp.tsData);
    const fileZ0 = Number.isFinite(p.rRef) && p.rRef > 0 ? p.rRef : 50;
    const srcHasCustomSweep = state.activeWorkspace === 'inspect' && state.sweepEnabled && Number.isFinite(Number(state.f0Val)) && Number(state.f0Val) > 0 && Number.isFinite(Number(state.bwVal)) && Number(state.bwVal) > 0 && (state.f0Val !== 1 || state.f0Unit !== 1e9 || state.bwVal !== 400 || state.bwUnit !== 1e6 || state.sweepPts !== 201);
    if (labEmpty) {
      const z0 = (Math.abs((Number(state.Z0) || 50) - 50) > 1e-6) ? Number(state.Z0) : fileZ0;
      lab.Z0 = z0;
      lab.ZS = { re: z0, im: 0 };
      lab.ZL = { re: z0, im: 0 };
      lab.circuitPorts[destKey] = defaultCircuitPort(z0);
    }
    if (srcHasCustomSweep) {
      lab.f0Unit = state.f0Unit;
      lab.f0Val = state.f0Val;
      if (state.f0Cfg) lab.f0Cfg = { ...state.f0Cfg };
      lab.bwUnit = state.bwUnit;
      lab.bwVal = state.bwVal;
      lab.sweepEnabled = true;
      lab.sweepPts = Math.max(11, Math.min(10001, Number(state.sweepPts) || 201));
    } else if (labEmpty || !lab.sweepEnabled) {
      const fMin = Math.max(1e-3, p.fMin || 1e6);
      const fMax = Math.max(fMin + 1e-3, p.fMax || fMin * 2);
      const fMid = (fMin + fMax) / 2;
      const span = Math.max(1e-3, fMax - fMin);
      const pickU = (hz) => (hz >= 1e9 ? 1e9 : (hz >= 1e6 ? 1e6 : (hz >= 1e3 ? 1e3 : 1)));
      const fu = pickU(fMid);
      const bwu = pickU(span);
      const fMinU = Math.max(1e-6, Number((fMin / fu).toPrecision(6)));
      const fMaxU = Math.max(fMinU + 1e-6, Number((fMax / fu).toPrecision(6)));
      const niceStep = Number(((fMaxU - fMinU) / 100).toPrecision(2)) || defaultF0CfgForUnit(fu).step;
      lab.f0Unit = fu;
      lab.f0Val = Number((fMid / fu).toPrecision(10));
      lab.f0Cfg = { min: fMinU, max: fMaxU, step: Math.max(1e-6, niceStep), adjOpen: false };
      lab.bwUnit = bwu;
      lab.bwVal = Number((span / bwu).toPrecision(10));
      lab.sweepEnabled = true;
      lab.sweepPts = Math.max(11, Math.min(10001, (Array.isArray(p.data) && p.data.length) || 201));
    }
    lab.sweepEnabled = true;
    syncCommonSettings(lab, state);
  }

  lab.sweepEnabled = true;
  ensureModePresets();
  if (state.modePresets.lab) {
    ['basic', 'standard', 'advanced'].forEach(m => {
      if (state.modePresets.lab[m]) state.modePresets.lab[m].sweepEnabled = true;
    });
  }
  state.workspaces.lab = lab;
  return { destKey, fileName: tsComp.fileName || 'Touchstone' };
}

export function copyGeneratedToLab(sol, maxCircuits = CIRCUIT_KEYS.length, replaceActive = false) {
  if (!sol || !Array.isArray(sol.comps)) return null;
  syncActiveWorkspaceCache();

  const clonedComps = sol.comps.map((c, idx) => {
    const copy = JSON.parse(JSON.stringify(c));
    const id = state.nextId++;
    copy.id = id;
    if (!copy.color) copy.color = SWATCHES[(id - 1) % SWATCHES.length] || SWATCHES[idx % SWATCHES.length];
    if (copy.type === 'subgroup' && Array.isArray(copy.elements)) {
      const oldSel = copy.selectedElemId;
      let newSel = null;
      copy.elements.forEach(el => {
        const wasSel = oldSel !== null && oldSel !== undefined && el.id === oldSel;
        el.id = state.nextId++;
        if (wasSel) newSel = el.id;
      });
      copy.selectedElemId = newSel !== null ? newSel : (copy.elements[0] ? copy.elements[0].id : null);
    }
    return copy;
  });

  const lab = state.workspaces.lab || createWorkspaceSnapshot('lab');
  if (!Array.isArray(lab.circuitOrder) || !lab.circuitOrder.length) lab.circuitOrder = ['A'];
  if (!lab.circuits || typeof lab.circuits !== 'object') lab.circuits = { A: [], B: [] };
  if (!lab.circuitMeta || typeof lab.circuitMeta !== 'object') lab.circuitMeta = { A: makeCircuitMeta('A') };
  if (!lab.circuitPorts || typeof lab.circuitPorts !== 'object') lab.circuitPorts = { A: defaultCircuitPort(lab.Z0 || 50) };

  const labEmpty = lab.circuitOrder.every(k => !(lab.circuits[k] && lab.circuits[k].length)) &&
    !(lab.loadMode === 's1p' && lab.loadS1P) &&
    !(lab.sourceMode === 's1p' && lab.sourceS1P);

  const cap = Math.max(1, Math.min(CIRCUIT_KEYS.length, maxCircuits));
  let destKey = lab.activeCircuit || 'A';
  if (!lab.circuitOrder.includes(destKey)) {
    destKey = lab.circuitOrder.includes('A') ? 'A' : (lab.circuitOrder[0] || 'A');
  }

  const actComps = Array.isArray(lab.circuits[destKey]) ? lab.circuits[destKey] : [];
  if (!replaceActive && actComps.length > 0) {
    if (lab.circuitOrder.length >= cap) {
      return { error: 'limit', max: cap };
    }
    const freeKey = CIRCUIT_KEYS.slice(0, cap).find(k => !lab.circuitOrder.includes(k));
    if (!freeKey) {
      return { error: 'limit', max: cap };
    }
    lab.circuitOrder.push(freeKey);
    lab.circuits[freeKey] = [];
    lab.circuitMeta[freeKey] = makeCircuitMeta(freeKey);
    lab.circuitPorts[freeKey] = defaultCircuitPort(lab.Z0 || 50);
    destKey = freeKey;
  }

  const z0 = Number.isFinite(Number(sol.Z0)) && Number(sol.Z0) > 0 ? Number(sol.Z0) : (lab.Z0 || 50);
  const zs = (sol.ZS && Number.isFinite(Number(sol.ZS.re)))
    ? { re: Number(sol.ZS.re), im: Number(sol.ZS.im) || 0 }
    : { re: z0, im: 0 };
  const zl = (sol.ZL && Number.isFinite(Number(sol.ZL.re)))
    ? { re: Number(sol.ZL.re), im: Number(sol.ZL.im) || 0 }
    : { re: z0, im: 0 };
  const pm = sol.portMeta || sol._portMeta || null;
  const srcMode = (pm && pm.sourceMode === 's1p' && pm.sourceS1P) ? 's1p' : 'fixed';
  const srcS1P = srcMode === 's1p' ? JSON.parse(JSON.stringify(pm.sourceS1P)) : null;
  const ldMode = (pm && pm.loadMode === 's1p' && pm.loadS1P) ? 's1p' : 'fixed';
  const ldS1P = ldMode === 's1p' ? JSON.parse(JSON.stringify(pm.loadS1P)) : null;

  lab.circuits[destKey] = clonedComps;
  lab.activeCircuit = destKey;
  lab.selectedCompId = null;
  lab.selectedElemId = null;
  lab.selectedProbeIdx = null;
  if (!lab.circuitMeta[destKey]) lab.circuitMeta[destKey] = makeCircuitMeta(destKey);
  if (!lab.circuitMeta[destKey].name) lab.circuitMeta[destKey].name = `Circuit ${destKey}`;
  lab.circuitMeta[destKey].label = String(sol.shortLabel || sol.name || '').trim().slice(0, 18);
  lab.circuitMeta[destKey].visible = true;
  lab.circuitPorts[destKey] = {
    ZS: { ...zs },
    ZL: { ...zl },
    sourceMode: srcMode,
    sourceS1P: srcS1P,
    loadMode: ldMode,
    loadS1P: ldS1P
  };

  if (destKey === lab.activeCircuit || labEmpty) {
    lab.Z0 = z0;
    lab.ZS = { ...zs };
    lab.ZL = { ...zl };
    lab.sourceMode = srcMode;
    lab.sourceS1P = srcS1P;
    lab.loadMode = ldMode;
    lab.loadS1P = ldS1P;
    if (Number.isFinite(Number(sol.f0Val)) && Number(sol.f0Val) > 0) lab.f0Val = Number(sol.f0Val);
    if (Number.isFinite(Number(sol.f0Unit)) && Number(sol.f0Unit) > 0) lab.f0Unit = Number(sol.f0Unit);
    if (Number.isFinite(Number(sol.bwVal)) && Number(sol.bwVal) > 0) lab.bwVal = Number(sol.bwVal);
    if (Number.isFinite(Number(sol.bwUnit)) && Number(sol.bwUnit) > 0) lab.bwUnit = Number(sol.bwUnit);
    if (state.f0Cfg && Number.isFinite(Number(state.f0Cfg.min)) && Number.isFinite(Number(state.f0Cfg.max))) {
      lab.f0Cfg = { ...state.f0Cfg };
    }
    lab.sweepEnabled = true;
    if (Number.isFinite(Number(state.sweepPts)) && Number(state.sweepPts) >= 11) {
      lab.sweepPts = Math.max(11, Math.min(10001, Number(state.sweepPts)));
    }
    if (Array.isArray(sol.highlightBands) && sol.highlightBands.length) {
      lab.traceSubsets = sol.highlightBands.map((b, i) => ({
        id: state.nextSubsetId++,
        name: b.name || `Band ${i + 1}`,
        fStartMHz: b.fStartMHz,
        fStopMHz: b.fStopMHz,
        color: b.color || SWATCHES[(i + 2) % SWATCHES.length],
        enabled: true
      }));
    } else if (Array.isArray(state.traceSubsets) && state.traceSubsets.length) {
      lab.traceSubsets = JSON.parse(JSON.stringify(state.traceSubsets));
    }
    if (Array.isArray(state.markers) && state.markers.length) {
      lab.markers = JSON.parse(JSON.stringify(state.markers));
      lab.activeMarkerId = state.activeMarkerId || lab.markers[0].id;
      lab.markerDeltaMode = Boolean(state.markerDeltaMode);
      lab.showMarkers = Boolean(state.showMarkers);
    }
    if (state.rectMetric) lab.rectMetric = state.rectMetric;
    if (state.smithMode) lab.smithMode = state.smithMode;
    if (state.zFormat) lab.zFormat = state.zFormat;
    if (state.reflFormat) lab.reflFormat = state.reflFormat;
    if (state.freqUnitPref) lab.freqUnitPref = state.freqUnitPref;
    if (typeof state.showSweepBands === 'boolean') lab.showSweepBands = state.showSweepBands;
    if (typeof state.showPlotMarkers === 'boolean') lab.showPlotMarkers = state.showPlotMarkers;
    if (labEmpty && sol.targets && typeof sol.targets === 'object' && ('qEnabled' in sol.targets || 'matchEnabled' in sol.targets)) {
      lab.targets = {
        ...(lab.targets || { matchEnabled: false, matchMode: 'rl', matchVal: 20, qEnabled: false, qVal: 2.0, refEnabled: false, refRe: 50, refIm: 0 }),
        ...sol.targets
      };
    }
  }

  lab.sweepEnabled = true;
  ensureModePresets();
  if (state.modePresets.lab) {
    ['basic', 'standard', 'advanced'].forEach(m => {
      if (state.modePresets.lab[m]) state.modePresets.lab[m].sweepEnabled = true;
    });
  }
  state.workspaces.lab = lab;
  if (state.activeWorkspace === 'lab') {
    applyWorkspaceToLive(lab);
  }
  return { destKey, name: sol.name || sol.shortLabel || 'Circuit' };
}

export function getSlotComps(slot) {
  const src = slot && slot.source ? slot.source : 'active';
  const keys = getCircuitKeys();
  const multiActive = state.activeWorkspace === 'inspect' ? keys.length > 1 : Boolean(state.compareMode);

  if (src !== 'active' && CIRCUIT_KEYS.includes(src) && multiActive) {
    const srcMeta = getCircuitMeta(src);
    const hidden = state.activeWorkspace === 'inspect' && srcMeta.visible === false;
    return {
      primary: hidden ? [] : getComps(src),
      primaryKey: src,
      primaryMeta: srcMeta,
      primaryState: getCircuitPortState(src),
      overlays: [],
      secondary: null,
      tag: src,
      pinned: true
    };
  }

  const actKey = state.activeCircuit || 'A';
  const actMeta = getCircuitMeta(actKey);
  const overlays = [];
  if (multiActive && state.showBothCompare !== false) {
    for (const k of keys) {
      if (k === actKey) continue;
      const meta = getCircuitMeta(k);
      if (meta.visible === false) continue;
      const comps = getComps(k);
      if (state.activeWorkspace === 'inspect' && !comps.length) continue;
      overlays.push({ key: k, comps, meta, portState: getCircuitPortState(k) });
    }
  }
  if (state.activeWorkspace === 'inspect' && actMeta.visible === false) {
    if (overlays.length > 0) {
      const promoted = overlays.shift();
      const nextOv = overlays[0] || null;
      return {
        primary: promoted.comps,
        primaryKey: promoted.key,
        primaryMeta: promoted.meta,
        primaryState: promoted.portState,
        overlays,
        secondary: nextOv ? nextOv.comps : null,
        tag: promoted.key,
        otherTag: nextOv ? nextOv.key : (promoted.key === 'A' ? 'B' : 'A'),
        pinned: false
      };
    }
    return {
      primary: [],
      primaryKey: actKey,
      primaryMeta: actMeta,
      primaryState: getCircuitPortState(actKey),
      overlays: [],
      secondary: null,
      tag: actKey,
      otherTag: actKey === 'A' ? 'B' : 'A',
      pinned: false
    };
  }
  const firstOverlay = overlays[0] || null;
  return {
    primary: getComps(actKey),
    primaryKey: actKey,
    primaryMeta: actMeta,
    primaryState: getCircuitPortState(actKey),
    overlays,
    secondary: firstOverlay ? firstOverlay.comps : null,
    tag: actKey,
    otherTag: firstOverlay ? firstOverlay.key : (actKey === 'A' ? 'B' : 'A'),
    pinned: false
  };
}

export const getFreqHz = () => Math.max(1e-3, state.f0Val * state.f0Unit);
export const getBwHz = () => Math.max(1e-3, state.bwVal * state.bwUnit);

export function getSpan() {
  const f0 = getFreqHz();
  const bw = state.sweepEnabled ? getBwHz() : f0 * 0.4;
  return { fS: Math.max(1e-3, f0 - bw / 2), f0, fE: f0 + bw / 2 };
}

export function hasAnyCircuitContent() {
  for (const k of getCircuitKeys()) {
    if ((state.circuits[k] || []).length > 0) return true;
  }
  if (state.loadMode === 's1p' && state.loadS1P && state.loadS1P.tsData) return true;
  if (state.sourceMode === 's1p' && state.sourceS1P && state.sourceS1P.tsData) return true;
  return false;
}

function wsHasWork(wsObj) {
  if (!wsObj) return false;
  if (wsObj.circuits) {
    for (const arr of Object.values(wsObj.circuits)) {
      if (Array.isArray(arr) && arr.length > 0) return true;
    }
  }
  if (wsObj.loadMode === 's1p' && wsObj.loadS1P && wsObj.loadS1P.tsData) return true;
  if (wsObj.sourceMode === 's1p' && wsObj.sourceS1P && wsObj.sourceS1P.tsData) return true;
  return false;
}

export function hasOngoingWork() {
  if (state.activeWorkspace === 'inspect') {
    return hasAnyCircuitContent() || wsHasWork(state.workspaces && state.workspaces.lab);
  }
  if (state.activeWorkspace === 'lab') {
    return hasAnyCircuitContent() || wsHasWork(state.workspaces && state.workspaces.inspect);
  }
  return wsHasWork(state.workspaces && state.workspaces.inspect) ||
    wsHasWork(state.workspaces && state.workspaces.lab);
}

export function getMarkerSweepBounds() {
  const { fS, fE } = getSpan();
  return { fS, fE };
}

export function getTargetRho() {
  if (state.targets.matchMode === 'rl') {
    return Math.pow(10, -Math.max(0.01, state.targets.matchVal) / 20);
  }
  const v = Math.max(1.01, state.targets.matchVal);
  return (v - 1) / (v + 1);
}

export const LUMPED_SINGLE_TYPES = ['serR', 'serL', 'serC', 'parR', 'parL', 'parC'];

export function isLumpedSingle(c) {
  return Boolean(c && LUMPED_SINGLE_TYPES.includes(c.type));
}

export function createSubElement(kind = 'L') {
  const id = state.nextId++;
  if (kind === 'R') {
    return { id, kind: 'R', enabled: true, val: 50, min: 0.1, max: 500, step: 1, unit: 1, lp: 0, cp: 0, tolVal: 0, tolMode: 'pct', tolOpen: false };
  }
  if (kind === 'C') {
    return { id, kind: 'C', enabled: true, val: 2.5, min: 0.1, max: 50, step: 0.1, unit: 1e-12, q: 0, esr: 0, esl: 0, tolVal: 0, tolMode: 'pct', tolOpen: false };
  }
  return { id, kind: 'L', enabled: true, val: 10, min: 0.1, max: 50, step: 0.1, unit: 1e-9, q: 0, esr: 0, srf: 0, tolVal: 0, tolMode: 'pct', tolOpen: false };
}

export function createGroupChild(type = 'L') {
  return createSubElement(type);
}

export function promoteToSubgroup(comp, addKind = 'C') {
  if (!isLumpedSingle(comp)) return comp;
  const mount = comp.type.startsWith('par') ? 'shunt' : 'series';
  const kind = comp.type.slice(-1); // 'R' | 'L' | 'C'
  const first = {
    ...createSubElement(kind),
    val: comp.val,
    min: comp.min,
    max: comp.max,
    step: comp.step,
    unit: comp.unit,
    q: comp.q || 0,
    esr: comp.esr || 0,
    srf: comp.srf || 0,
    esl: comp.esl || 0,
    lp: comp.lp || 0,
    cp: comp.cp || 0,
    tolVal: Number.isFinite(Number(comp.tolVal)) ? Number(comp.tolVal) : 0,
    tolMode: comp.tolMode === 'abs' ? 'abs' : 'pct',
    tolOpen: Boolean(comp.tolOpen)
  };
  const second = createSubElement(addKind);
  return {
    id: comp.id,
    type: 'subgroup',
    mount,
    groupType: mount === 'shunt' ? 'series' : 'parallel',
    elements: [first, second],
    selectedElemId: second.id,
    enabled: comp.enabled !== false,
    color: comp.color,
    expanded: true,
    adjustOpen: false,
    paraOpen: false,
    tolOpen: false
  };
}

export function simplifySubgroupIfSingle(comp) {
  if (!comp || comp.type !== 'subgroup' || !Array.isArray(comp.elements) || comp.elements.length !== 1) {
    return comp;
  }
  const el = comp.elements[0];
  const kind = el.kind || el.type || 'L';
  const prefix = comp.mount === 'shunt' ? 'par' : 'ser';
  const singleType = `${prefix}${kind}`;
  const single = createComp(singleType, comp.id);
  single.color = comp.color;
  single.enabled = comp.enabled !== false && el.enabled !== false;
  single.val = el.val;
  single.min = el.min;
  single.max = el.max;
  single.step = el.step;
  single.unit = el.unit;
  ['q', 'esr', 'srf', 'esl', 'lp', 'cp', 'tolVal', 'tolMode', 'tolOpen'].forEach(k => {
    if (single[k] !== undefined && el[k] !== undefined) single[k] = el[k];
  });
  return single;
}

export function createComp(type, fixedId = null) {
  const id = fixedId !== null ? fixedId : state.nextId++;
  const color = SWATCHES[(id - 1) % SWATCHES.length];
  const base = { id, type, enabled: true, color, adjustOpen: false, paraOpen: false, tolVal: 0, tolMode: 'pct', tolOpen: false };
  switch (type) {
    case 'serR': return { ...base, val: 25, min: 0, max: 500, step: 1, unit: 1, lp: 0, cp: 0 };
    case 'parR': return { ...base, val: 100, min: 1, max: 1000, step: 1, unit: 1, lp: 0, cp: 0 };
    case 'serL': return { ...base, val: 5.6, min: 0.1, max: 50, step: 0.1, unit: 1e-9, q: 0, esr: 0, srf: 0 };
    case 'parL': return { ...base, val: 10, min: 0.1, max: 50, step: 0.1, unit: 1e-9, q: 0, esr: 0, srf: 0 };
    case 'serC': return { ...base, val: 3.3, min: 0.1, max: 30, step: 0.1, unit: 1e-12, q: 0, esr: 0, esl: 0 };
    case 'parC': return { ...base, val: 2.2, min: 0.1, max: 30, step: 0.1, unit: 1e-12, q: 0, esr: 0, esl: 0 };
    case 'seriesTL':
    case 'openShuntStub':
    case 'shortShuntStub':
    case 'openSeriesStub':
    case 'shortSeriesStub':
      return {
        ...base,
        ztl: 50,
        lenMode: 'elec',
        val: type === 'seriesTL' ? 45 : 35,
        min: 0,
        max: 180,
        step: 1,
        lenUnit: 'deg',
        physLen: 20,
        physMin: 0,
        physMax: 100,
        physStep: 0.5,
        physUnit: state.unitSystem === 'metric' ? 'mm' : 'mil',
        erEff: 2.1,
        loss: 0
      };
    case 'qwave': return { ...base, val: 70.7, min: 10, max: 150, step: 0.5, loss: 0 };
    case 'transformer': return { ...base, val: 1.414, min: 0.2, max: 4, step: 0.05, ilDb: 0, lm: 0 };
    case 'amp':
      return {
        ...base,
        val: 15,
        min: -10,
        max: 40,
        step: 0.5,
        s12Db: -30,
        s11Db: -15,
        s11Deg: 0,
        s22Db: -15,
        s22Deg: 0,
        phaseDeg: 0,
        delayPs: 0,
        f3dbMHz: 0,
        nlEnabled: false,
        pinDbm: -20,
        op1dbDbm: 15,
        amPmDeg: 0
      };
    case 'atten':
      return {
        ...base,
        val: 3,
        min: 0,
        max: 40,
        step: 0.5,
        rlDb: 0
      };
    case 'mutualL':
      return {
        ...base,
        val: 10,
        unit: 1e-9,
        min: 0.1,
        max: 100,
        step: 0.5,
        l2: 10,
        l2Unit: 1e-9,
        k: 0.7,
        dotInvert: false
      };
    case 'touchstone':
      return {
        ...base,
        customName: '',
        fileName: 'Sample_4n7H.s2p',
        tsData: parseTouchstone(SAMPLE_S2P),
        s1pMode: 'series',
        symbolType: 'square',
        flipped: false,
        portExt1Ps: 0,
        portExt2Ps: 0,
        portExtMode: 'ps',
        portExtEr: 1,
        portExtLoss1: 0,
        portExtLoss2: 0,
        portExtLinked: false,
        portExtOpen: false,
        pasteOpen: false
      };
    case 'subgroup':
    case 'shuntSubgroup':
    case 'shuntGroup': {
      const e1 = createSubElement('L');
      const e2 = createSubElement('C');
      return {
        ...base,
        type: 'subgroup',
        mount: 'shunt',
        groupType: 'series',
        elements: [e1, e2],
        selectedElemId: e1.id,
        expanded: true
      };
    }
    case 'seriesSubgroup':
    case 'seriesGroup': {
      const e1 = createSubElement('L');
      const e2 = createSubElement('C');
      return {
        ...base,
        type: 'subgroup',
        mount: 'series',
        groupType: 'parallel',
        elements: [e1, e2],
        selectedElemId: e1.id,
        expanded: true
      };
    }
    default: return base;
  }
}

const TL_FAMILY = ['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'];
const familyOf = (t) => {
  if (t === 'serR' || t === 'parR') return 'R';
  if (t === 'serL' || t === 'parL') return 'L';
  if (t === 'serC' || t === 'parC') return 'C';
  if (TL_FAMILY.includes(t)) return 'TL';
  if (t === 'subgroup' || t === 'seriesSubgroup' || t === 'shuntSubgroup' || t === 'shuntGroup' || t === 'seriesGroup') return 'GRP';
  return t;
};

export function convertCompType(oldComp, newType) {
  if (oldComp.type === newType) return oldComp;
  if ((newType === 'subgroup' || newType === 'seriesSubgroup' || newType === 'shuntSubgroup') && isLumpedSingle(oldComp)) {
    const kind = oldComp.type.slice(-1);
    const secondKind = kind === 'L' ? 'C' : 'L';
    const promoted = promoteToSubgroup(oldComp, secondKind);
    if (newType === 'seriesSubgroup') { promoted.mount = 'series'; promoted.groupType = 'parallel'; }
    else if (newType === 'shuntSubgroup') { promoted.mount = 'shunt'; promoted.groupType = 'series'; }
    return promoted;
  }
  const fresh = createComp(newType, oldComp.id);
  fresh.color = oldComp.color;
  fresh.enabled = oldComp.enabled;
  fresh.adjustOpen = oldComp.adjustOpen;
  fresh.paraOpen = oldComp.paraOpen;
  fresh.tolOpen = oldComp.tolOpen;
  if (Number.isFinite(Number(oldComp.tolVal))) fresh.tolVal = Number(oldComp.tolVal);
  if (oldComp.tolMode === 'abs' || oldComp.tolMode === 'pct') fresh.tolMode = oldComp.tolMode;

  if (familyOf(oldComp.type) === familyOf(newType)) {
    if (familyOf(newType) === 'GRP' && Array.isArray(oldComp.elements)) {
      fresh.elements = JSON.parse(JSON.stringify(oldComp.elements));
      fresh.mount = newType === 'seriesSubgroup' ? 'series' : (newType === 'shuntSubgroup' ? 'shunt' : (oldComp.mount || 'shunt'));
      fresh.groupType = oldComp.groupType || 'series';
      fresh.expanded = oldComp.expanded !== false;
      fresh.selectedElemId = (oldComp.selectedElemId && fresh.elements.some(e => e.id === oldComp.selectedElemId))
        ? oldComp.selectedElemId
        : (fresh.elements[0] ? fresh.elements[0].id : null);
    } else {
      const keepKeys = ['val', 'min', 'max', 'step', 'unit', 'q', 'esr', 'srf', 'esl', 'lp', 'cp',
        'ztl', 'lenMode', 'lenUnit', 'physLen', 'physMin', 'physMax', 'physStep', 'physUnit', 'erEff', 'loss', 'tolVal', 'tolMode', 'tolOpen'];
      for (const k of keepKeys) {
        if (oldComp[k] !== undefined && fresh[k] !== undefined) fresh[k] = oldComp[k];
      }
    }
  }
  return fresh;
}

export function copyCircuitTo(srcKey, destKey) {
  if (!CIRCUIT_KEYS.includes(srcKey) || !CIRCUIT_KEYS.includes(destKey) || srcKey === destKey) return false;
  const src = getComps(srcKey);
  const cloned = src.map(c => {
    const copy = JSON.parse(JSON.stringify(c));
    copy.id = state.nextId++;
    if (copy.type === 'subgroup' && Array.isArray(copy.elements)) {
      copy.elements.forEach(el => { el.id = state.nextId++; });
      copy.selectedElemId = copy.elements[0] ? copy.elements[0].id : null;
    }
    return copy;
  });
  if (!getCircuitKeys().includes(destKey)) {
    state.circuitOrder = [...getCircuitKeys(), destKey];
  }
  state.circuits[destKey] = cloned;
  if (!state.circuitMeta) state.circuitMeta = {};
  if (!state.circuitMeta[destKey]) state.circuitMeta[destKey] = makeCircuitMeta(destKey);
  return true;
}

const STATE_VALID_COMP_TYPES = new Set([
  'serR', 'serL', 'serC', 'parR', 'parL', 'parC',
  'seriesTL', 'qwave',
  'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub',
  'transformer', 'amp', 'atten', 'mutualL',
  'touchstone', 'subgroup', 'shuntGroup', 'seriesGroup'
]);
const STATE_VALID_SUB_KINDS = new Set(['R', 'L', 'C']);
const STATE_ADV_ONLY_TYPES = new Set([
  'subgroup', 'shuntGroup', 'seriesGroup',
  'qwave', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub',
  'transformer', 'amp', 'atten', 'mutualL'
]);
const STATE_TRANSIENT_KEYS = new Set([
  '_idbKey', '_ignoreParasitics', '_ignoreTolerances', '_userHidSchemPorts', '_reverse'
]);
let _lastSkippedComps = 0;

function stripTransientKeys(val) {
  if (Array.isArray(val)) return val.map(stripTransientKeys);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (STATE_TRANSIENT_KEYS.has(k)) continue;
      out[k] = stripTransientKeys(v);
    }
    return out;
  }
  return val;
}

function clampPaneSizes(ps) {
  const clamp = (v, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.max(lo, Math.min(hi, n)) : null;
  };
  if (!ps || typeof ps !== 'object') {
    return { markerH: null, schemH: null, plotColSplit: null, plotRowSplit: null };
  }
  const out = {
    markerH: clamp(ps.markerH, 60, 240),
    schemH: clamp(ps.schemH, 56, 180),
    plotColSplit: clamp(ps.plotColSplit, 20, 80),
    plotRowSplit: clamp(ps.plotRowSplit, 20, 80)
  };
  if (ps.controlW !== undefined) {
    const cw = clamp(ps.controlW, 320, 560);
    if (cw !== null) out.controlW = cw;
  }
  return out;
}

function normalizeStage(c) {
  if (!c || typeof c !== 'object' || typeof c.type !== 'string') return null;
  if (!STATE_VALID_COMP_TYPES.has(c.type)) return null;
  if (c.type === 'shuntGroup' || c.type === 'seriesGroup') {
    const rawKids = Array.isArray(c.children) ? c.children : [];
    const els = rawKids
      .filter(ch => ch && typeof ch === 'object')
      .map(ch => {
        const k = ch.kind || ch.type || 'L';
        if (!STATE_VALID_SUB_KINDS.has(k)) return null;
        return { ...createSubElement(k), ...ch, kind: k };
      })
      .filter(Boolean)
      .slice(0, 3);
    if (!els.length) return null;
    const migrated = {
      id: c.id,
      type: 'subgroup',
      mount: c.type === 'shuntGroup' ? 'shunt' : 'series',
      groupType: c.type === 'shuntGroup' ? 'series' : 'parallel',
      elements: els,
      selectedElemId: els[0] ? els[0].id : null,
      enabled: c.enabled !== false,
      color: c.color || SWATCHES[0],
      expanded: c.expanded !== false,
      adjustOpen: false,
      paraOpen: false,
      tolOpen: false
    };
    return simplifySubgroupIfSingle(migrated);
  }
  if (c.type === 'subgroup') {
    const els = (Array.isArray(c.elements) ? c.elements : [])
      .filter(el => el && typeof el === 'object')
      .map(el => {
        const k = el.kind || el.type || 'L';
        if (!STATE_VALID_SUB_KINDS.has(k)) return null;
        return { ...createSubElement(k), ...el, kind: k };
      })
      .filter(Boolean)
      .slice(0, 3);
    if (!els.length) return null;
    c.mount = c.mount === 'shunt' ? 'shunt' : 'series';
    c.groupType = c.groupType === 'parallel' ? 'parallel' : 'series';
    c.elements = els;
    if (!c.selectedElemId || !c.elements.some(e => e.id === c.selectedElemId)) {
      c.selectedElemId = c.elements[0].id;
    }
    if (c.tolOpen === undefined) c.tolOpen = false;
    return simplifySubgroupIfSingle(c);
  }
  if (c.type === 'amp') {
    c.val = Number.isFinite(Number(c.val)) ? Number(c.val) : 15;
    c.min = Number.isFinite(Number(c.min)) ? Number(c.min) : -10;
    c.max = Number.isFinite(Number(c.max)) ? Number(c.max) : 40;
    c.step = Number(c.step) > 0 ? Number(c.step) : 0.5;
    c.s12Db = Number.isFinite(Number(c.s12Db)) ? Number(c.s12Db) : -30;
    c.s11Db = Number.isFinite(Number(c.s11Db)) ? Number(c.s11Db) : -15;
    c.s11Deg = Number.isFinite(Number(c.s11Deg)) ? Number(c.s11Deg) : 0;
    c.s22Db = Number.isFinite(Number(c.s22Db)) ? Number(c.s22Db) : -15;
    c.s22Deg = Number.isFinite(Number(c.s22Deg)) ? Number(c.s22Deg) : 0;
    c.phaseDeg = Number.isFinite(Number(c.phaseDeg)) ? Number(c.phaseDeg) : 0;
    c.delayPs = Number.isFinite(Number(c.delayPs)) ? Number(c.delayPs) : 0;
    c.f3dbMHz = Number(c.f3dbMHz) > 0 ? Number(c.f3dbMHz) : 0;
    c.nlEnabled = Boolean(c.nlEnabled);
    c.pinDbm = Number.isFinite(Number(c.pinDbm)) ? Number(c.pinDbm) : -20;
    c.op1dbDbm = Number.isFinite(Number(c.op1dbDbm)) ? Number(c.op1dbDbm) : 15;
    c.amPmDeg = Number.isFinite(Number(c.amPmDeg)) ? Number(c.amPmDeg) : 0;
  }
  if (c.type === 'atten') {
    c.val = Number.isFinite(Number(c.val)) ? Math.max(0, Number(c.val)) : 3;
    c.min = Number.isFinite(Number(c.min)) ? Math.max(0, Number(c.min)) : 0;
    c.max = Number.isFinite(Number(c.max)) ? Number(c.max) : 40;
    c.step = Number(c.step) > 0 ? Number(c.step) : 0.5;
    c.rlDb = Number.isFinite(Number(c.rlDb)) ? Math.max(0, Number(c.rlDb)) : 0;
  }
  if (c.type === 'mutualL') {
    c.val = Number.isFinite(Number(c.val)) ? Math.max(1e-6, Number(c.val)) : 10;
    c.unit = Number(c.unit) > 0 ? Number(c.unit) : 1e-9;
    c.min = Number.isFinite(Number(c.min)) ? Math.max(1e-6, Number(c.min)) : 0.1;
    c.max = Number.isFinite(Number(c.max)) ? Number(c.max) : 100;
    c.step = Number(c.step) > 0 ? Number(c.step) : 0.5;
    c.l2 = Number.isFinite(Number(c.l2)) ? Math.max(1e-6, Number(c.l2)) : 10;
    c.l2Unit = Number(c.l2Unit) > 0 ? Number(c.l2Unit) : 1e-9;
    const kn = Number(c.k);
    c.k = Number.isFinite(kn) ? Math.max(0, Math.min(0.999, kn)) : 0.7;
    c.dotInvert = Boolean(c.dotInvert);
  }
  if (c.type === 'touchstone') {
    if (c.tsData && Array.isArray(c.tsData.data) && c.tsData.data.length) ensureTouchstoneStepMeta(c.tsData);
    c.portExt1Ps = Number.isFinite(Number(c.portExt1Ps)) ? Number(c.portExt1Ps) : 0;
    c.portExt2Ps = Number.isFinite(Number(c.portExt2Ps)) ? Number(c.portExt2Ps) : 0;
    c.portExtMode = ['ps', 'mm', 'deg'].includes(c.portExtMode) ? c.portExtMode : 'ps';
    const erN = Number(c.portExtEr);
    c.portExtEr = (Number.isFinite(erN) && erN > 0) ? Math.max(1, Math.min(100, erN)) : 1;
    c.portExtLoss1 = Number.isFinite(Number(c.portExtLoss1)) ? Math.max(-40, Math.min(40, Number(c.portExtLoss1))) : 0;
    c.portExtLoss2 = Number.isFinite(Number(c.portExtLoss2)) ? Math.max(-40, Math.min(40, Number(c.portExtLoss2))) : 0;
    c.portExtLinked = Boolean(c.portExtLinked);
    c.portExtOpen = Boolean(c.portExtOpen);
  }
  if (c.tolVal === undefined) c.tolVal = 0;
  if (c.tolMode !== 'abs' && c.tolMode !== 'pct') c.tolMode = 'pct';
  if (c.tolOpen === undefined) c.tolOpen = false;
  return c;
}

function normalizePlotSlots(rawSlots, ws = 'lab') {
  const defs = defaultPlotSlots(ws);
  if (!Array.isArray(rawSlots)) return defs;
  return defs.map((def, i) => {
    const s = rawSlots[i] && typeof rawSlots[i] === 'object' ? rawSlots[i] : {};
    let kind = ['smith', 'polar', 'rect', 'table'].includes(s.kind) ? s.kind : def.kind;
    let smithMode = ['Z', 'Y', 'dual'].includes(s.smithMode) ? s.smithMode : def.smithMode;
    if (s.kind === 'smith' && s.smithMode === 'polar') {
      kind = 'polar';
      smithMode = 'Z';
    }
    return {
      kind,
      smithMode,
      param: s.param === 'S22' ? 'S22' : 'S11',
      rectMetric: ['s11db', 's22db', 'rl', 'vswr', 's21', 's12db', 's22', 'zin', 'phase', 's11phase', 'gain', 'stability'].includes(s.rectMetric) ? s.rectMetric : def.rectMetric,
      source: (s.source === 'active' || CIRCUIT_KEYS.includes(s.source)) ? s.source : 'active',
      tableFmt: ['RI', 'MA', 'DB'].includes(s.tableFmt) ? s.tableFmt : 'RI',
      showMarkers: s.showMarkers !== false
    };
  });
}

function normalizeWorkspace(raw, ws = 'lab') {
  const base = createWorkspaceSnapshot(ws);
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...JSON.parse(JSON.stringify(raw)) };

  if (!['Z', 'Y', 'dual', 'polar'].includes(out.chartMode)) out.chartMode = 'Z';
  if (out.gridDensity !== 'fine') out.gridDensity = 'normal';
  out.showTraces = Boolean(out.showTraces);
  out.showZYPivot = Boolean(out.showZYPivot);
  out.showTolerances = out.showTolerances !== false;
  out.showBandLegend = out.showBandLegend !== false;
  out.showSmithGuide = Boolean(out.showSmithGuide);
  out.showRectMetrics = Boolean(out.showRectMetrics);
  out.showStabilityCircles = Boolean(out.showStabilityCircles);
  if (out.splitDir !== 'horizontal' && out.splitDir !== 'vertical') out.splitDir = 'horizontal';
  out.sweepInputMode = out.sweepInputMode === 'span' ? 'span' : 'bw';

  // Circuits (supports up to 12 keys A..L)
  const rawCirc = raw.circuits && typeof raw.circuits === 'object' ? raw.circuits : {};
  const circuits = { A: [], B: [] };
  for (const k of CIRCUIT_KEYS) {
    if (Array.isArray(rawCirc[k])) {
      const normalized = rawCirc[k].map(normalizeStage);
      _lastSkippedComps += normalized.filter(x => x === null).length;
      let arr = normalized.filter(Boolean);
      if (ws === 'inspect') {
        arr = arr.filter(c => c && c.type === 'touchstone').slice(0, 1);
        if (arr[0] && arr[0].tsData && arr[0].tsData.ports === 1) arr[0].s1pMode = 'load';
      }
      circuits[k] = arr;
    }
  }
  out.circuits = circuits;

  let order = Array.isArray(raw.circuitOrder)
    ? raw.circuitOrder.filter((k, i, a) => CIRCUIT_KEYS.includes(k) && a.indexOf(k) === i)
    : [];
  if (!order.length) {
    order = ['A'];
    if (raw.compareMode || (circuits.B && circuits.B.length > 0)) order.push('B');
    for (const k of CIRCUIT_KEYS) {
      if (!order.includes(k) && circuits[k] && circuits[k].length > 0) order.push(k);
    }
  }
  for (const k of order) {
    if (!Array.isArray(out.circuits[k])) out.circuits[k] = [];
  }
  out.circuitOrder = order;
  if (!order.includes(out.activeCircuit)) out.activeCircuit = order[0] || 'A';

  // Upgrade legacy 201-point capped sweeps on hydrated Touchstone workspaces
  if (out.sweepPts === 201) {
    let maxTsPts = 0;
    for (const k of order) {
      for (const c of (out.circuits[k] || [])) {
        if (c && c.type === 'touchstone' && c.tsData && Array.isArray(c.tsData.data) && c.tsData.data.length > maxTsPts) {
          maxTsPts = c.tsData.data.length;
        }
      }
    }
    if (maxTsPts > 201) {
      out.sweepPts = Math.min(10001, maxTsPts);
    }
  }

  const meta = {};
  const rawMeta = raw.circuitMeta && typeof raw.circuitMeta === 'object' ? raw.circuitMeta : {};
  for (const k of order) {
    const m = rawMeta[k] && typeof rawMeta[k] === 'object' ? rawMeta[k] : {};
    const defM = makeCircuitMeta(k);
    meta[k] = {
      name: (typeof m.name === 'string' && m.name.trim()) ? m.name.trim() : defM.name,
      label: typeof m.label === 'string' ? m.label.trim().slice(0, 18) : '',
      visible: m.visible !== false,
      color: (typeof m.color === 'string' && m.color) ? m.color : defM.color,
      locked: Boolean(m.locked),
      deltaMode: Boolean(m.deltaMode)
    };
  }
  out.circuitMeta = meta;

  if (!out.ZL || typeof out.ZL.re !== 'number') out.ZL = { re: 50, im: 0 };
  if (!out.ZS || typeof out.ZS.re !== 'number') out.ZS = { re: 50, im: 0 };
  if (out.sourceMode !== 's1p') out.sourceMode = 'fixed';
  if (!out.sourceS1P || !out.sourceS1P.tsData) {
    out.sourceS1P = null;
    if (out.sourceMode === 's1p') out.sourceMode = 'fixed';
  } else {
    ensureTouchstoneStepMeta(out.sourceS1P.tsData);
  }
  if (out.loadMode !== 's1p') out.loadMode = 'fixed';
  if (!out.loadS1P || !out.loadS1P.tsData) {
    out.loadS1P = null;
    if (out.loadMode === 's1p') out.loadMode = 'fixed';
  } else {
    ensureTouchstoneStepMeta(out.loadS1P.tsData);
  }
  const portsMap = {};
  const rawPorts = raw.circuitPorts && typeof raw.circuitPorts === 'object' ? raw.circuitPorts : {};
  for (const k of order) {
    const rp = rawPorts[k] && typeof rawPorts[k] === 'object' ? rawPorts[k] : null;
    if (rp) {
      const hasSrcS1P = rp.sourceMode === 's1p' && rp.sourceS1P && rp.sourceS1P.tsData;
      const hasS1P = rp.loadMode === 's1p' && rp.loadS1P && rp.loadS1P.tsData;
      if (hasSrcS1P) ensureTouchstoneStepMeta(rp.sourceS1P.tsData);
      if (hasS1P) ensureTouchstoneStepMeta(rp.loadS1P.tsData);
      portsMap[k] = {
        ZS: (rp.ZS && typeof rp.ZS.re === 'number') ? { re: rp.ZS.re, im: rp.ZS.im || 0 } : { re: out.ZS.re, im: out.ZS.im },
        ZL: (rp.ZL && typeof rp.ZL.re === 'number') ? { re: rp.ZL.re, im: rp.ZL.im || 0 } : { re: out.ZL.re, im: out.ZL.im },
        sourceMode: hasSrcS1P ? 's1p' : 'fixed',
        sourceS1P: hasSrcS1P ? rp.sourceS1P : null,
        loadMode: hasS1P ? 's1p' : 'fixed',
        loadS1P: hasS1P ? rp.loadS1P : null
      };
    } else {
      portsMap[k] = {
        ZS: { re: out.ZS.re, im: out.ZS.im },
        ZL: { re: out.ZL.re, im: out.ZL.im },
        sourceMode: out.sourceMode,
        sourceS1P: out.sourceS1P ? JSON.parse(JSON.stringify(out.sourceS1P)) : null,
        loadMode: out.loadMode,
        loadS1P: out.loadS1P ? JSON.parse(JSON.stringify(out.loadS1P)) : null
      };
    }
  }
  out.circuitPorts = portsMap;
  const actP = portsMap[out.activeCircuit] || defaultCircuitPort(out.Z0);
  out.ZS = { re: actP.ZS.re, im: actP.ZS.im };
  out.ZL = { re: actP.ZL.re, im: actP.ZL.im };
  out.sourceMode = actP.sourceMode || 'fixed';
  out.sourceS1P = actP.sourceS1P ? JSON.parse(JSON.stringify(actP.sourceS1P)) : null;
  out.loadMode = actP.loadMode || 'fixed';
  out.loadS1P = actP.loadS1P ? JSON.parse(JSON.stringify(actP.loadS1P)) : null;

  if (!out.targets || typeof out.targets !== 'object') {
    out.targets = { matchEnabled: false, matchMode: 'rl', matchVal: 20, qEnabled: false, qVal: 2.0, refEnabled: false, refRe: 50, refIm: 0, lMatchZones: false, lMatchZoneMode: 'yinyang', regions: [] };
  } else {
    const rawRegs = Array.isArray(out.targets.regions) ? out.targets.regions : [];
    const cleanRegs = rawRegs.filter(r => r && typeof r === 'object').map((r, i) => ({
      id: Number.isFinite(Number(r.id)) ? Number(r.id) : (i + 1),
      kind: r.kind === 'forbidden' ? 'forbidden' : 'target',
      scope: r.scope === 'smith' ? 'smith' : 'rect',
      metric: ['s21', 's11db', 'rl', 'vswr', 's22db', 's12db'].includes(r.metric) ? r.metric : 's21',
      fStartMHz: Number.isFinite(Number(r.fStartMHz)) ? Math.max(1e-6, Number(r.fStartMHz)) : 900,
      fStopMHz: Number.isFinite(Number(r.fStopMHz)) ? Math.max(1e-6, Number(r.fStopMHz)) : 1100,
      op: r.op === 'le' ? 'le' : 'ge',
      val: Number.isFinite(Number(r.val)) ? Number(r.val) : (r.kind === 'forbidden' ? -30 : -3),
      smithType: ['rl', 'vswr', 'q'].includes(r.smithType) ? r.smithType : 'rl',
      enabled: r.enabled !== false,
      label: typeof r.label === 'string' ? r.label.slice(0, 24) : ''
    }));
    out.targets = {
      matchEnabled: Boolean(out.targets.matchEnabled),
      matchMode: out.targets.matchMode === 'vswr' ? 'vswr' : 'rl',
      matchVal: Number.isFinite(Number(out.targets.matchVal)) ? Number(out.targets.matchVal) : 20,
      qEnabled: Boolean(out.targets.qEnabled),
      qVal: Number.isFinite(Number(out.targets.qVal)) ? Number(out.targets.qVal) : 2.0,
      refEnabled: Boolean(out.targets.refEnabled),
      refRe: Number.isFinite(Number(out.targets.refRe)) ? Number(out.targets.refRe) : 50,
      refIm: Number.isFinite(Number(out.targets.refIm)) ? Number(out.targets.refIm) : 0,
      lMatchZones: Boolean(out.targets.lMatchZones),
      lMatchZoneMode: ['yinyang', 'rg', 'both'].includes(out.targets.lMatchZoneMode) ? out.targets.lMatchZoneMode : 'yinyang',
      regions: cleanRegs
    };
  }
  const defP = defaultPortCfg();
  out.portCfg = {
    ZL: { ...defP.ZL, ...(out.portCfg && out.portCfg.ZL ? out.portCfg.ZL : {}) },
    ZS: { ...defP.ZS, ...(out.portCfg && out.portCfg.ZS ? out.portCfg.ZS : {}) }
  };
  if (out.portCfg.ZS.rMin === 0.5 && out.portCfg.ZS.rStep === 1) out.portCfg.ZS.rMin = 1;
  out.f0Cfg = { ...defaultF0CfgForUnit(out.f0Unit), ...(out.f0Cfg && typeof out.f0Cfg === 'object' ? out.f0Cfg : {}) };

  if (!Array.isArray(raw.plotSlots)) {
    out.plotSlots = defaultPlotSlots();
    if (ws === 'lab') {
      if (out.chartMode === 'polar') out.plotSlots[0].kind = 'polar';
      else out.plotSlots[0].smithMode = out.chartMode;
      if (raw.rectMetric) out.plotSlots[2].rectMetric = raw.rectMetric;
      if (raw.plotView === 'rect') {
        out.plotLayout = '1';
        out.plotSlots[0].kind = 'rect';
        if (raw.rectMetric) out.plotSlots[0].rectMetric = raw.rectMetric;
      } else if (raw.plotView === 'split') {
        out.plotLayout = '2';
        out.plotSlots[1].kind = 'rect';
        if (raw.rectMetric) out.plotSlots[1].rectMetric = raw.rectMetric;
      } else if (!raw.plotLayout) {
        out.plotLayout = '1';
      }
    }
  } else {
    out.plotSlots = normalizePlotSlots(raw.plotSlots, ws);
  }
  if (!['1', '2', '3', '4', '5', '6'].includes(String(out.plotLayout))) out.plotLayout = '1';
  else out.plotLayout = String(out.plotLayout);

  const defMC = defaultMarkerCols();
  out.markerCols = { ...defMC, ...(out.markerCols && typeof out.markerCols === 'object' ? out.markerCols : {}) };
  out.showBothCompare = out.showBothCompare !== false;
  out.compareViewMode = out.compareViewMode === 'side' ? 'side' : 'overlay';
  out.compareMode = Boolean(out.compareMode);
  out.showMarkers = typeof raw.showMarkers === 'boolean' ? raw.showMarkers : false;
  out.markers = Array.isArray(out.markers)
    ? out.markers
        .filter(m => m && typeof m === 'object')
        .map(m => ({ id: m.id, fHz: m.fHz, pinned: m.pinned !== false, deltaRefId: Number.isInteger(m.deltaRefId) ? m.deltaRefId : null }))
    : [];
  if (!out.markers.some(m => m.id === out.activeMarkerId)) out.activeMarkerId = null;
  out.traceSubsets = Array.isArray(out.traceSubsets) ? out.traceSubsets : [];
  out.selectedProbeIdx = null;
  return out;
}

export function normalizeGenConfig(raw) {
  const def = defaultGenConfig();
  if (!raw || typeof raw !== 'object') return def;
  const out = { ...def };
  if (['match', 'filter', 'block', 'matchfilter', 'tune'].includes(raw.category)) out.category = raw.category;
  if (Number.isFinite(Number(raw.f0Val)) && Number(raw.f0Val) > 0) out.f0Val = Number(raw.f0Val);
  if (Number.isFinite(Number(raw.f0Unit)) && Number(raw.f0Unit) > 0) out.f0Unit = Number(raw.f0Unit);
  if (Number.isFinite(Number(raw.Z0)) && Number(raw.Z0) > 0) out.Z0 = Number(raw.Z0);
  if (raw.ZS && typeof raw.ZS === 'object') {
    const re = Number(raw.ZS.re);
    const im = Number(raw.ZS.im);
    out.ZS = {
      re: Number.isFinite(re) && re >= 0 ? re : def.ZS.re,
      im: Number.isFinite(im) ? im : def.ZS.im
    };
  }
  if (raw.ZL && typeof raw.ZL === 'object') {
    const re = Number(raw.ZL.re);
    const im = Number(raw.ZL.im);
    out.ZL = {
      re: Number.isFinite(re) && re >= 0 ? re : def.ZL.re,
      im: Number.isFinite(im) ? im : def.ZL.im
    };
  }
  if (raw.matchLoadMode === 'snp' || raw.matchLoadMode === 'fixed') out.matchLoadMode = raw.matchLoadMode;
  if (raw.matchLoadTS && typeof raw.matchLoadTS === 'object' && raw.matchLoadTS.tsData) {
    out.matchLoadTS = raw.matchLoadTS;
  }
  if (['f0', 'broadband', 'multiband'].includes(raw.matchScope)) out.matchScope = raw.matchScope;
  if (['balanced', 'max_rl', 'low_comp', 'low_q'].includes(raw.matchPref)) out.matchPref = raw.matchPref;
  if (Array.isArray(raw.matchBands) && raw.matchBands.length) {
    const cleanBands = raw.matchBands.slice(0, 3).map(b => {
      if (!b || typeof b !== 'object') return null;
      const fsV = Number(b.fStartVal), fsU = Number(b.fStartUnit);
      const feV = Number(b.fStopVal), feU = Number(b.fStopUnit);
      if (!(fsV > 0 && fsU > 0 && feV > 0 && feU > 0)) return null;
      return {
        fStartVal: fsV,
        fStartUnit: Math.min(1e9, fsU),
        fStopVal: feV,
        fStopUnit: Math.min(1e9, feU),
        weight: Number(b.weight) > 0 ? Number(b.weight) : 1
      };
    }).filter(Boolean);
    if (cleanBands.length) out.matchBands = cleanBands;
  }
  const rawFam = raw.matchFamily === 'all' ? 'any' : raw.matchFamily;
  if (['any', 'L', 'Pi', 'T', 'L2', 'qwave', 'stub'].includes(rawFam)) out.matchFamily = rawFam;
  if (Number.isFinite(Number(raw.loadedQ)) && Number(raw.loadedQ) > 0) out.loadedQ = Number(raw.loadedQ);
  if (Number.isFinite(Number(raw.tlZc)) && Number(raw.tlZc) > 0) out.tlZc = Number(raw.tlZc);
  if (['LP', 'HP', 'BP', 'BS'].includes(raw.filterType)) out.filterType = raw.filterType;
  if (['any', 'butterworth', 'chebyshev', 'bessel', 'mderived'].includes(raw.filterResp)) out.filterResp = raw.filterResp;
  if (Number.isFinite(Number(raw.mFactor))) out.mFactor = Math.max(0.2, Math.min(0.95, Number(raw.mFactor)));
  if (raw.filterOrder === 'any') {
    out.filterOrder = 'any';
  } else if (raw.filterOrder !== undefined && raw.filterOrder !== null && raw.filterOrder !== '' && typeof raw.filterOrder !== 'boolean') {
    const ord = Math.round(Number(raw.filterOrder));
    if (Number.isFinite(ord) && ord >= 2 && ord <= 7) out.filterOrder = ord;
  }
  if (['any', 'pi', 't'].includes(raw.filterTopo)) out.filterTopo = raw.filterTopo;
  if (Number.isFinite(Number(raw.rippleDb)) && Number(raw.rippleDb) > 0) out.rippleDb = Number(raw.rippleDb);
  if (Number.isFinite(Number(raw.filterBwVal)) && Number(raw.filterBwVal) > 0) out.filterBwVal = Number(raw.filterBwVal);
  if (Number.isFinite(Number(raw.filterBwUnit)) && Number(raw.filterBwUnit) > 0) out.filterBwUnit = Number(raw.filterBwUnit);
  if (typeof raw.stopbandEnabled === 'boolean') out.stopbandEnabled = raw.stopbandEnabled;
  if (Number.isFinite(Number(raw.stopFreqVal)) && Number(raw.stopFreqVal) > 0) out.stopFreqVal = Number(raw.stopFreqVal);
  if (Number.isFinite(Number(raw.stopFreqUnit)) && Number(raw.stopFreqUnit) > 0) out.stopFreqUnit = Number(raw.stopFreqUnit);
  if (Number.isFinite(Number(raw.stopAttenDb)) && Number(raw.stopAttenDb) > 0) out.stopAttenDb = Number(raw.stopAttenDb);
  if (raw.blockType === 'wilkinson') {
    out.blockType = 'splitter';
    out.splitterType = 'wilkinson';
  } else if (['atten', 'splitter', 'bias', 'phase'].includes(raw.blockType)) {
    out.blockType = raw.blockType;
  }
  if (Number.isFinite(Number(raw.attenDb)) && Number(raw.attenDb) >= 0) out.attenDb = Number(raw.attenDb);
  if (['any', 'pi', 't', 'minloss'].includes(raw.attenTopo)) out.attenTopo = raw.attenTopo;
  if (['any', 'wilkinson', 'resistive'].includes(raw.splitterType)) out.splitterType = raw.splitterType;
  if (['any', 'biastee', 'dcblock', 'choke'].includes(raw.biasMode)) out.biasMode = raw.biasMode;
  if (Number.isFinite(Number(raw.biasMaxIlDb)) && Number(raw.biasMaxIlDb) > 0) out.biasMaxIlDb = Number(raw.biasMaxIlDb);
  if (Number.isFinite(Number(raw.phaseDeg)) && Number(raw.phaseDeg) > 0 && Number(raw.phaseDeg) < 360) out.phaseDeg = Number(raw.phaseDeg);
  if (['any', 'lag', 'lead'].includes(raw.phaseDir)) out.phaseDir = raw.phaseDir;
  if (['any', 'pass', 'block', 'gnd'].includes(raw.dcGoal)) out.dcGoal = raw.dcGoal;
  if (['any', 'lp', 'hp'].includes(raw.responseGoal)) out.responseGoal = raw.responseGoal;
  if (['any', 'flat', 'steep', 'phase'].includes(raw.filterPriority)) out.filterPriority = raw.filterPriority;
  if (typeof raw.maxRippleEnabled === 'boolean') out.maxRippleEnabled = raw.maxRippleEnabled;
  if (Number.isFinite(Number(raw.maxRippleDb)) && Number(raw.maxRippleDb) >= 0) out.maxRippleDb = Number(raw.maxRippleDb);
  if (typeof raw.minRolloffEnabled === 'boolean') out.minRolloffEnabled = raw.minRolloffEnabled;
  if (Number.isFinite(Number(raw.minRolloffDbOct)) && Number(raw.minRolloffDbOct) > 0) out.minRolloffDbOct = Number(raw.minRolloffDbOct);
  if (typeof raw.maxIlEnabled === 'boolean') out.maxIlEnabled = raw.maxIlEnabled;
  if (Number.isFinite(Number(raw.maxIlDb)) && Number(raw.maxIlDb) >= 0) out.maxIlDb = Number(raw.maxIlDb);
  if (typeof raw.minRlEnabled === 'boolean') out.minRlEnabled = raw.minRlEnabled;
  if (Number.isFinite(Number(raw.minRlDb)) && Number(raw.minRlDb) >= 0) out.minRlDb = Number(raw.minRlDb);
  if (typeof raw.maxCompsEnabled === 'boolean') out.maxCompsEnabled = raw.maxCompsEnabled;
  if (raw.maxComps !== undefined && raw.maxComps !== null && raw.maxComps !== '' && typeof raw.maxComps !== 'boolean') {
    const mc = Math.round(Number(raw.maxComps));
    if (Number.isFinite(mc) && mc >= 1) out.maxComps = mc;
  }
  if (typeof raw.maxQEnabled === 'boolean') out.maxQEnabled = raw.maxQEnabled;
  if (Number.isFinite(Number(raw.maxQ)) && Number(raw.maxQ) > 0) out.maxQ = Number(raw.maxQ);
  if (typeof raw.rangeEnabled === 'boolean') out.rangeEnabled = raw.rangeEnabled;
  if (Number.isFinite(Number(raw.minLnH)) && Number(raw.minLnH) >= 0) out.minLnH = Number(raw.minLnH);
  if (Number.isFinite(Number(raw.maxLnH)) && Number(raw.maxLnH) > 0) out.maxLnH = Number(raw.maxLnH);
  if (Number.isFinite(Number(raw.minCpF)) && Number(raw.minCpF) >= 0) out.minCpF = Number(raw.minCpF);
  if (Number.isFinite(Number(raw.maxCpF)) && Number(raw.maxCpF) > 0) out.maxCpF = Number(raw.maxCpF);
  if (typeof raw.noInductors === 'boolean') out.noInductors = raw.noInductors;
  if (typeof raw.noStubs === 'boolean') out.noStubs = raw.noStubs;
  if (raw.eSeries === 'off' || STATE_E_SERIES.includes(raw.eSeries)) out.eSeries = raw.eSeries;
  if (['match_f0', 'match_bw', 'lp_filter', 'hp_filter', 'bp_filter', 'bs_filter'].includes(raw.tuneGoal)) out.tuneGoal = raw.tuneGoal;
  if (CIRCUIT_KEYS.includes(raw.tuneSourceCircuit)) out.tuneSourceCircuit = raw.tuneSourceCircuit;
  if (Array.isArray(raw.tuneLockedIds)) {
    out.tuneLockedIds = raw.tuneLockedIds.filter(id => (typeof id === 'number' && Number.isFinite(id)) || (typeof id === 'string' && id.trim() !== ''));
  }
  out.selectedSolId = (typeof raw.selectedSolId === 'string' && raw.selectedSolId) ? raw.selectedSolId : null;
  return out;
}

function buildSnapshotObj() {
  syncActiveWorkspaceCache();
  return {
    activeWorkspace: state.activeWorkspace,
    complexityMode: state.complexityMode,
    modePresets: state.modePresets,
    appMode: state.appMode,
    dragLocked: state.dragLocked,
    eSeriesSnap: state.eSeriesSnap,
    eSeriesLast: state.eSeriesLast,
    genConfig: state.genConfig,
    workspaces: state.workspaces,
    chartMode: state.chartMode,
    gridDensity: state.gridDensity,
    showTraces: state.showTraces,
    showZYPivot: state.showZYPivot,
    showTolerances: state.showTolerances,
    showBandLegend: state.showBandLegend,
    showSmithGuide: state.showSmithGuide,
    showRectMetrics: state.showRectMetrics,
    showStabilityCircles: state.showStabilityCircles,
    colorComponents: state.colorComponents,
    locks: state.locks,
    paneSizes: state.paneSizes,
    imgExportSize: state.imgExportSize,
    imgExportTheme: state.imgExportTheme,
    imgCustomW: state.imgCustomW,
    imgCustomH: state.imgCustomH,
    plotLayout: state.plotLayout,
    plotSlots: state.plotSlots,
    splitDir: state.splitDir,
    uiTheme: state.uiTheme,
    uiMode: state.uiMode,
    uiLayout: state.uiLayout,
    unitSystem: state.unitSystem,
    freqUnitPref: state.freqUnitPref,
    zFormat: state.zFormat,
    s11Format: state.s11Format,
    schematicStd: state.schematicStd,
    schemShowVals: state.schemShowVals,
    schemShowPorts: state.schemShowPorts,
    showSchemProbes: state.showSchemProbes,
    fsTitle: state.fsTitle,
    fsSubtitle: state.fsSubtitle,
    fsMonoComps: state.fsMonoComps,
    Z0: state.Z0,
    f0Val: state.f0Val,
    f0Unit: state.f0Unit,
    f0Cfg: state.f0Cfg,
    bwVal: state.bwVal,
    bwUnit: state.bwUnit,
    sweepInputMode: state.sweepInputMode,
    sweepPts: state.sweepPts,
    ZL: state.ZL,
    ZS: state.ZS,
    sourceMode: state.sourceMode,
    sourceS1P: state.sourceS1P,
    loadMode: state.loadMode,
    loadS1P: state.loadS1P,
    circuitPorts: state.circuitPorts,
    portCfg: state.portCfg,
    targets: state.targets,
    sweepEnabled: state.sweepEnabled,
    compareMode: state.compareMode,
    showBothCompare: state.showBothCompare,
    compareViewMode: state.compareViewMode,
    activeCircuit: state.activeCircuit,
    circuitOrder: state.circuitOrder,
    circuitMeta: state.circuitMeta,
    circuits: state.circuits,
    nextId: state.nextId,
    showMarkers: state.showMarkers,
    markerCols: state.markerCols,
    markers: state.markers,
    activeMarkerId: state.activeMarkerId,
    nextMarkerId: state.nextMarkerId,
    traceSubsets: state.traceSubsets,
    nextSubsetId: state.nextSubsetId
  };
}

export function snapshot() {
  return JSON.stringify(buildSnapshotObj());
}

function hydrateState(p, fromProjectImport = false, opts = {}) {
  if (!p || typeof p !== 'object') return false;
  const prevSchemaVer = Number(p.schemaVer) || 1;
  const preserveDeviceLayout = Boolean(opts && opts.preserveDeviceLayout);
  const keepUiMode = state.uiMode;
  const keepUiLayout = state.uiLayout;
  const keepPaneSizes = state.paneSizes ? { ...state.paneSizes } : { markerH: null, schemH: null, plotColSplit: null, plotRowSplit: null };
  _lastSkippedComps = 0;

  // Global non-workspace properties
  if (['basic', 'standard', 'advanced'].includes(p.complexityMode)) {
    state.complexityMode = p.complexityMode;
  } else {
    state.complexityMode = 'basic';
  }
  state.modePresets = p.modePresets && typeof p.modePresets === 'object'
    ? JSON.parse(JSON.stringify(p.modePresets))
    : defaultModePresets();
  ensureModePresets();

  if (['default', 'experiment', 'inspect'].includes(p.appMode)) state.appMode = p.appMode;
  else state.appMode = 'default';

  if (typeof p.dragLocked === 'boolean') state.dragLocked = p.dragLocked;
  if (!p.locks || typeof p.locks !== 'object') {
    state.locks = defaultLocks();
  } else {
    state.locks = {
      Z0: p.locks.Z0 !== false,
      ZS: p.locks.ZS !== false,
      ZL: p.locks.ZL !== false
    };
  }
  state.eSeriesSnap = (p.eSeriesSnap === 'off' || STATE_E_SERIES.includes(p.eSeriesSnap)) ? p.eSeriesSnap : 'off';
  state.eSeriesLast = STATE_E_SERIES.includes(p.eSeriesLast)
    ? p.eSeriesLast
    : (STATE_E_SERIES.includes(state.eSeriesSnap) ? state.eSeriesSnap : 'E24');
  state.genConfig = normalizeGenConfig(p.genConfig);

  if (preserveDeviceLayout) {
    state.paneSizes = clampPaneSizes(keepPaneSizes);
  } else {
    state.paneSizes = clampPaneSizes(p.paneSizes);
  }

  state.uiTheme = ['dark', 'light', 'system'].includes(p.uiTheme) ? p.uiTheme : 'dark';
  if (preserveDeviceLayout) {
    state.uiMode = ['mobile', 'desktop', 'advanced'].includes(keepUiMode) ? keepUiMode : detectDefaultUiMode();
    state.uiLayout = ['auto', 'mobile', 'full'].includes(keepUiLayout) ? keepUiLayout : 'auto';
  } else {
    state.uiMode = ['mobile', 'desktop', 'advanced'].includes(p.uiMode) ? p.uiMode : detectDefaultUiMode();
    state.uiLayout = ['auto', 'mobile', 'full'].includes(p.uiLayout) ? p.uiLayout : 'auto';
  }
  state.unitSystem = p.unitSystem === 'imperial' ? 'imperial' : 'metric';
  const rawFreqPref = p.freqUnitPref === 'THz' ? 'GHz' : p.freqUnitPref;
  if (['auto', 'si', 'Hz', 'kHz', 'MHz', 'GHz'].includes(rawFreqPref)) state.freqUnitPref = rawFreqPref;
  else state.freqUnitPref = 'auto';
  if (['rx', 'magang', 'gb', 'norm'].includes(p.zFormat)) state.zFormat = p.zFormat;
  else state.zFormat = 'rx';
  if (['ma', 'db', 'ri'].includes(p.s11Format)) state.s11Format = p.s11Format;
  else state.s11Format = 'ri';
  state.schematicStd = p.schematicStd === 'ANSI' ? 'ANSI' : 'IEC';
  state.schemShowVals = typeof p.schemShowVals === 'boolean' ? p.schemShowVals : true;
  if (prevSchemaVer < 2) {
    state.schemShowPorts = false;
  } else {
    state.schemShowPorts = typeof p.schemShowPorts === 'boolean' ? p.schemShowPorts : false;
  }
  state.showSchemProbes = typeof p.showSchemProbes === 'boolean' ? p.showSchemProbes : false;

  state.fsTitle = typeof p.fsTitle === 'string' ? p.fsTitle : '';
  state.fsSubtitle = typeof p.fsSubtitle === 'string' ? p.fsSubtitle : '';
  state.fsMonoComps = Boolean(p.fsMonoComps);
  state.colorComponents = typeof p.colorComponents === 'boolean' ? p.colorComponents : true;
  if (Number.isFinite(Number(p.nextId))) state.nextId = Math.max(1, Number(p.nextId));
  if (Number.isFinite(Number(p.nextMarkerId))) state.nextMarkerId = Math.max(1, Number(p.nextMarkerId));
  if (Number.isFinite(Number(p.nextSubsetId))) state.nextSubsetId = Math.max(1, Number(p.nextSubsetId));

  // Migrate legacy size keys to Small / Medium / Large / Custom
  const legacySizeMap = { mobile: 'small', tablet: 'medium', desktop: 'large', wide: 'large', xl: 'large' };
  let expSz = p.imgExportSize || state.imgExportSize || 'medium';
  if (legacySizeMap[expSz]) expSz = legacySizeMap[expSz];
  state.imgExportSize = ['small', 'medium', 'large', 'custom'].includes(expSz) ? expSz : 'medium';
  state.imgExportTheme = p.imgExportTheme === 'light' ? 'light' : 'dark';
  const cw = Number(p.imgCustomW);
  state.imgCustomW = Number.isFinite(cw) ? Math.max(400, Math.min(4000, Math.round(cw))) : 1600;
  if (p.imgCustomH === '' || p.imgCustomH === null || p.imgCustomH === undefined) {
    state.imgCustomH = '';
  } else {
    const ch = Number(p.imgCustomH);
    state.imgCustomH = (Number.isFinite(ch) && ch >= 300) ? Math.min(4000, Math.round(ch)) : '';
  }

  // Independent workspaces hydration vs legacy single-workspace migration
  if (p.workspaces && typeof p.workspaces === 'object') {
    const wsInspect = normalizeWorkspace(p.workspaces.inspect, 'inspect');
    const wsGenerate = normalizeWorkspace(p.workspaces.generate, 'generate');
    const wsLab = normalizeWorkspace(p.workspaces.lab, 'lab');
    const actWs = WS_NAMES.includes(p.activeWorkspace) ? p.activeWorkspace : 'inspect';
    state.workspaces = { inspect: wsInspect, generate: wsGenerate, lab: wsLab };
    state.activeWorkspace = actWs;
    applyWorkspaceToLive(state.workspaces[actWs]);
  } else {
    // Legacy v1/v2 payload (or unit-test project JSON)
    const labWs = normalizeWorkspace(p, 'lab');
    const inspWs = createWorkspaceSnapshot('inspect');
    const genWs = createWorkspaceSnapshot('generate');
    const legacyHasWork = labWs.circuitOrder.some(k => (labWs.circuits[k] || []).length > 0) ||
      Boolean(labWs.loadMode === 's1p' && labWs.loadS1P) ||
      Boolean(labWs.sourceMode === 's1p' && labWs.sourceS1P);
    state.workspaces = { inspect: inspWs, generate: genWs, lab: labWs };
    state.activeWorkspace = (fromProjectImport || legacyHasWork) ? 'lab' : 'inspect';
    applyWorkspaceToLive(state.workspaces[state.activeWorkspace]);
  }

  state.schemaVer = 4;
  return true;
}

function readLiveInstances() {
  try {
    const raw = localStorage.getItem(INSTANCES_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    const fresh = {};
    for (const [k, ts] of Object.entries(map || {})) {
      if (now - Number(ts) < 12000) fresh[k] = Number(ts);
    }
    return fresh;
  } catch (_) {
    return {};
  }
}

export function touchInstanceHeartbeat() {
  try {
    const fresh = readLiveInstances();
    fresh[INSTANCE_ID] = Date.now();
    localStorage.setItem(INSTANCES_KEY, JSON.stringify(fresh));
  } catch (_) {}
}

export function releaseInstanceHeartbeat() {
  try {
    const fresh = readLiveInstances();
    delete fresh[INSTANCE_ID];
    localStorage.setItem(INSTANCES_KEY, JSON.stringify(fresh));
  } catch (_) {}
}

// ==================== INDEXEDDB SPILLOVER & QUOTA GUARD ====================
const IDB_NAME = 'smithlab_blobs_v1';
const IDB_STORE = 'ts';
let _quotaWarnHandler = null;
let _quotaWarnedOnce = false;
let _idbRestoreHandler = null;

export function configureStorageHooks(hooks = {}) {
  if (typeof hooks.onQuotaWarning === 'function') _quotaWarnHandler = hooks.onQuotaWarning;
  if (typeof hooks.onIdbRestored === 'function') _idbRestoreHandler = hooks.onIdbRestored;
}

function idbOpenDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IDB')); return; }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB open error'));
    } catch (err) { reject(err); }
  });
}

async function idbPutBlob(key, value) {
  try {
    const db = await idbOpenDb();
    await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    return true;
  } catch (_) { return false; }
}

async function idbGetBlob(key) {
  try {
    const db = await idbOpenDb();
    const val = await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => rej(req.error);
    });
    db.close();
    return val;
  } catch (_) { return null; }
}

function makeTsBlobKey(comp, tsData) {
  const name = (comp && comp.fileName) || 'snp';
  const len = (tsData && Array.isArray(tsData.data)) ? tsData.data.length : 0;
  const fMin = (tsData && tsData.fMin) || 0;
  const fMax = (tsData && tsData.fMax) || 0;
  const rp = (tsData && tsData.rawPorts) || (tsData && tsData.ports) || 0;
  return `ts_${name}_${rp}_${len}_${Math.round(fMin)}_${Math.round(fMax)}`;
}

function externalizeLargeTouchstones(rawObj, stripAll = false) {
  const pendingWrites = [];
  const clone = JSON.parse(JSON.stringify(rawObj));
  const visitTsOwner = (obj) => {
    if (!obj || typeof obj !== 'object' || !obj.tsData || typeof obj.tsData !== 'object') return;
    const ts = obj.tsData;
    const isLarge = stripAll || (Array.isArray(ts.data) && ts.data.length > 400) || (Array.isArray(ts.rawMatrix) && ts.rawMatrix.length > 0);
    if (!isLarge || ts._idbKey) return;
    const key = makeTsBlobKey(obj, ts);
    if (!stripAll) pendingWrites.push([key, ts]);
    obj.tsData = {
      _idbKey: key,
      ports: ts.ports || 2,
      rawPorts: ts.rawPorts || ts.ports || 2,
      selectedPorts: ts.selectedPorts || null,
      rRef: ts.rRef || 50,
      paramType: ts.paramType || 'S',
      format: ts.format || 'RI',
      freqUnit: ts.freqUnit || 'GHz',
      fMin: ts.fMin || 0,
      fMax: ts.fMax || 0,
      comments: Array.isArray(ts.comments) ? ts.comments.slice(0, 10) : [],
      data: []
    };
  };
  const visitWs = (wsObj) => {
    if (!wsObj || typeof wsObj !== 'object') return;
    visitTsOwner(wsObj.sourceS1P);
    visitTsOwner(wsObj.loadS1P);
    if (wsObj.circuits && typeof wsObj.circuits === 'object') {
      for (const k of Object.keys(wsObj.circuits)) {
        const arr = wsObj.circuits[k];
        if (Array.isArray(arr)) arr.forEach(visitTsOwner);
      }
    }
    if (wsObj.circuitPorts && typeof wsObj.circuitPorts === 'object') {
      for (const k of Object.keys(wsObj.circuitPorts)) {
        const cp = wsObj.circuitPorts[k];
        if (cp) { visitTsOwner(cp.sourceS1P); visitTsOwner(cp.loadS1P); }
      }
    }
  };
  visitWs(clone);
  if (clone.workspaces && typeof clone.workspaces === 'object') {
    for (const wk of Object.keys(clone.workspaces)) visitWs(clone.workspaces[wk]);
  }
  return { payload: JSON.stringify(clone), pendingWrites };
}

function collectIdbStubs() {
  const stubs = [];
  const check = (obj) => {
    if (obj && obj.tsData && obj.tsData._idbKey && (!Array.isArray(obj.tsData.data) || !obj.tsData.data.length)) {
      stubs.push(obj);
    }
  };
  const checkWs = (wsObj) => {
    if (!wsObj || typeof wsObj !== 'object') return;
    check(wsObj.sourceS1P);
    check(wsObj.loadS1P);
    if (wsObj.circuits) Object.values(wsObj.circuits).forEach(arr => Array.isArray(arr) && arr.forEach(check));
    if (wsObj.circuitPorts) Object.values(wsObj.circuitPorts).forEach(cp => { if (cp) { check(cp.sourceS1P); check(cp.loadS1P); } });
  };
  checkWs(state);
  if (state.workspaces) Object.values(state.workspaces).forEach(checkWs);
  return stubs;
}

function scheduleRestoreIdbTouchstones() {
  const stubs = collectIdbStubs();
  if (!stubs.length) return;
  Promise.all(stubs.map(async (owner) => {
    const key = owner.tsData._idbKey;
    const blob = await idbGetBlob(key);
    if (blob && Array.isArray(blob.data) && blob.data.length) {
      owner.tsData = ensureTouchstoneStepMeta(blob);
      return true;
    }
    return false;
  })).then((results) => {
    if (results.some(Boolean) && typeof _idbRestoreHandler === 'function') {
      _idbRestoreHandler();
    }
  }).catch(() => {});
}

function notifyQuotaWarning(msg) {
  if (_quotaWarnedOnce) return;
  _quotaWarnedOnce = true;
  if (typeof _quotaWarnHandler === 'function') _quotaWarnHandler(msg);
}

function buildPersistObj() {
  return {
    ...buildSnapshotObj(),
    schemaVer: 4,
    dragLocked: state.dragLocked,
    locks: state.locks,
    showBandLegend: state.showBandLegend,
    showSmithGuide: state.showSmithGuide,
    showRectMetrics: state.showRectMetrics,
    showStabilityCircles: state.showStabilityCircles,
    colorComponents: state.colorComponents,
    plotView: state.plotView,
    rectMetric: state.rectMetric,
    paneSizes: state.paneSizes,
    imgExportSize: state.imgExportSize,
    imgExportTheme: state.imgExportTheme,
    imgCustomW: state.imgCustomW,
    imgCustomH: state.imgCustomH
  };
}

export function saveStorage() {
  const rawObj = buildPersistObj();
  let payload = JSON.stringify(rawObj);
  let spilled = false;

  if (payload.length > 2500000) {
    const ext = externalizeLargeTouchstones(rawObj, false);
    if (ext.pendingWrites.length) {
      payload = ext.payload;
      spilled = true;
      ext.pendingWrites.forEach(([k, v]) => { idbPutBlob(k, v); });
    }
  }

  let sessOk = true;
  try {
    sessionStorage.setItem(SESSION_STATE_KEY, payload);
  } catch (_) {
    sessOk = false;
  }

  // Persist global display preferences & last-active fallback in localStorage
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
      complexityMode: state.complexityMode,
      uiTheme: state.uiTheme,
      uiMode: state.uiMode,
      uiLayout: state.uiLayout,
      unitSystem: state.unitSystem,
      freqUnitPref: state.freqUnitPref,
      zFormat: state.zFormat,
      s11Format: state.s11Format,
      schematicStd: state.schematicStd,
      schemShowVals: state.schemShowVals,
      schemShowPorts: state.schemShowPorts,
      showSchemProbes: state.showSchemProbes,
      colorComponents: state.colorComponents,
      fsMonoComps: state.fsMonoComps,
      imgExportSize: state.imgExportSize,
      imgExportTheme: state.imgExportTheme,
      imgCustomW: state.imgCustomW,
      imgCustomH: state.imgCustomH
    }));
  } catch (_) {}

  const live = readLiveInstances();
  const otherLive = Object.keys(live).some(k => k !== INSTANCE_ID);
  if (otherLive && sessOk) return;

  try {
    if (!otherLive) localStorage.setItem(STORAGE_KEY, payload);
  } catch (_) {
    // Quota exceeded: spill large Touchstone files to IndexedDB and retry compact payload
    if (!spilled) {
      const ext = externalizeLargeTouchstones(rawObj, false);
      ext.pendingWrites.forEach(([k, v]) => { idbPutBlob(k, v); });
      try {
        sessionStorage.setItem(SESSION_STATE_KEY, ext.payload);
      } catch (_) {}
      try {
        if (!otherLive) localStorage.setItem(STORAGE_KEY, ext.payload);
        notifyQuotaWarning('Large Touchstone data stored via IndexedDB to stay within browser storage limits.');
        return;
      } catch (_) {}
    }
    // Final fallback: strip Touchstone arrays so settings/circuits still persist
    try {
      const stripped = externalizeLargeTouchstones(rawObj, true).payload;
      if (!otherLive) localStorage.setItem(STORAGE_KEY, stripped);
      try { sessionStorage.setItem(SESSION_STATE_KEY, stripped); } catch (_) {}
      notifyQuotaWarning('Storage limit reached — large Touchstone files stay loaded for this session. Save a Project File to keep them.');
    } catch (_) {
      notifyQuotaWarning('Browser storage is full — changes stay active for this session. Save a Project File to keep your work.');
    }
  }
}

export function hasSavedStorage() {
  try {
    if (sessionStorage.getItem(SESSION_STATE_KEY)) return true;
    const live = readLiveInstances();
    const otherLive = Object.keys(live).some(k => k !== INSTANCE_ID);
    if (otherLive) return false;
    return Boolean(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY));
  } catch (_) {
    return false;
  }
}

export function loadStorage() {
  // 1. Same-tab reload: always restore THIS instance's isolated sessionStorage cache first
  try {
    const sessRaw = sessionStorage.getItem(SESSION_STATE_KEY);
    if (sessRaw) {
      hydrateState(JSON.parse(sessRaw), false);
      touchInstanceHeartbeat();
      scheduleRestoreIdbTouchstones();
      return;
    }
  } catch (_) {}

  // 2. Brand-new tab: check if another instance is already running
  const live = readLiveInstances();
  const otherLive = Object.keys(live).some(k => k !== INSTANCE_ID);
  touchInstanceHeartbeat();

  try {
    if (otherLive) {
      // Secondary simultaneous instance: start fresh in Inspect, inheriting only global prefs
      const prefsRaw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (prefsRaw) {
        const prefs = JSON.parse(prefsRaw);
        if (prefs && typeof prefs === 'object') {
          Object.assign(state, prefs);
          if (state.freqUnitPref === 'THz') state.freqUnitPref = 'GHz';
        }
      }
      saveStorage();
      return;
    }
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return;
    hydrateState(JSON.parse(raw), false);
    scheduleRestoreIdbTouchstones();
    saveStorage();
  } catch (_) {}
}

function wsHasAnyCircuits(wsObj) {
  if (!wsObj || typeof wsObj !== 'object') return false;
  if (wsObj.loadMode === 's1p' && wsObj.loadS1P) return true;
  if (wsObj.sourceMode === 's1p' && wsObj.sourceS1P) return true;
  if (wsObj.circuits && typeof wsObj.circuits === 'object') {
    for (const k of Object.keys(wsObj.circuits)) {
      if (Array.isArray(wsObj.circuits[k]) && wsObj.circuits[k].length > 0) return true;
    }
  }
  return false;
}

function detectAdvFeaturesInState() {
  for (const wk of WS_NAMES) {
    const w = state.workspaces && state.workspaces[wk];
    if (!w || !w.circuits) continue;
    for (const k of (w.circuitOrder || [])) {
      const comps = w.circuits[k] || [];
      for (const c of comps) {
        if (!c) continue;
        if (STATE_ADV_ONLY_TYPES.has(c.type)) return true;
        if (Number(c.tolVal) > 0 || Number(c.esr) > 0 || Number(c.esl) > 0 || Number(c.cPar) > 0 || Number(c.rPar) > 0 || Number(c.srf) > 0) return true;
      }
    }
  }
  return false;
}

export function inspectProjectJSON(rawText) {
  try {
    const cleanText = String(rawText || '').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(cleanText);
    const data = (parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object')
      ? parsed.data
      : parsed;
    if (!data || typeof data !== 'object' || (!data.circuits && !data.workspaces)) {
      return { ok: false, isPresetOnly: false, hasCircuits: false };
    }
    const hasCircuits = data.workspaces && typeof data.workspaces === 'object'
      ? Object.values(data.workspaces).some(wsHasAnyCircuits)
      : wsHasAnyCircuits(data);
    const isPresetOnly = Boolean((parsed && parsed.presetOnly) || data.presetOnly || !hasCircuits);
    return {
      ok: true,
      isPresetOnly,
      hasCircuits,
      activeWorkspace: data.activeWorkspace || 'inspect'
    };
  } catch (_) {
    return { ok: false, isPresetOnly: false, hasCircuits: false };
  }
}

export function exportProjectJSON(opts = {}) {
  const presetOnly = Boolean(opts && opts.presetOnly);
  const snap = stripTransientKeys(JSON.parse(snapshot()));
  if (presetOnly) {
    const clearWs = (w) => {
      if (!w || typeof w !== 'object') return;
      w.circuits = { A: [], B: [] };
      w.circuitOrder = ['A'];
      w.activeCircuit = 'A';
      w.circuitMeta = { A: makeCircuitMeta('A') };
      w.circuitPorts = { A: defaultCircuitPort(w.Z0 || 50) };
      w.sourceMode = 'fixed'; w.sourceS1P = null;
      w.loadMode = 'fixed'; w.loadS1P = null;
      w.selectedCompId = null; w.selectedElemId = null; w.selectedProbeIdx = null;
      w.markers = []; w.activeMarkerId = null;
      w.traceSubsets = [];
    };
    clearWs(snap);
    if (snap.workspaces && typeof snap.workspaces === 'object') {
      Object.values(snap.workspaces).forEach(clearWs);
    }
  }
  const payload = {
    app: 'SmithLab',
    version: '0.1',
    schemaVersion: 4,
    presetOnly,
    exportedAt: new Date().toISOString(),
    data: stripTransientKeys({
      ...snap,
      presetOnly,
      schemaVer: 4,
      dragLocked: state.dragLocked,
      locks: state.locks,
      showBandLegend: state.showBandLegend,
      showSmithGuide: state.showSmithGuide,
      showRectMetrics: state.showRectMetrics,
      showStabilityCircles: state.showStabilityCircles,
      colorComponents: state.colorComponents,
      plotView: state.plotView,
      rectMetric: state.rectMetric,
      paneSizes: state.paneSizes
    })
  };
  return JSON.stringify(payload, null, 2);
}

export function importProjectJSON(rawText, opts = {}) {
  const settingsOnly = Boolean(opts && opts.settingsOnly);
  const cleanText = String(rawText || '').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(cleanText);
  const data = (parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object')
    ? parsed.data
    : parsed;
  if (!data || typeof data !== 'object' || (!data.circuits && !data.workspaces)) {
    throw new Error('Invalid SmithLab project file');
  }
  const isPresetOnly = Boolean((parsed && parsed.presetOnly) || data.presetOnly);
  if (settingsOnly) {
    syncActiveWorkspaceCache();
    const keepWsData = {};
    for (const wk of WS_NAMES) {
      const cur = state.workspaces[wk] || createWorkspaceSnapshot(wk);
      keepWsData[wk] = {
        circuits: JSON.parse(JSON.stringify(cur.circuits || { A: [], B: [] })),
        circuitOrder: Array.isArray(cur.circuitOrder) ? cur.circuitOrder.slice() : ['A'],
        activeCircuit: cur.activeCircuit || 'A',
        circuitMeta: JSON.parse(JSON.stringify(cur.circuitMeta || { A: makeCircuitMeta('A') })),
        circuitPorts: JSON.parse(JSON.stringify(cur.circuitPorts || { A: defaultCircuitPort(cur.Z0 || 50) })),
        sourceMode: cur.sourceMode || 'fixed',
        sourceS1P: cur.sourceS1P ? JSON.parse(JSON.stringify(cur.sourceS1P)) : null,
        loadMode: cur.loadMode || 'fixed',
        loadS1P: cur.loadS1P ? JSON.parse(JSON.stringify(cur.loadS1P)) : null,
        markers: JSON.parse(JSON.stringify(cur.markers || [])),
        activeMarkerId: cur.activeMarkerId || null,
        traceSubsets: JSON.parse(JSON.stringify(cur.traceSubsets || []))
      };
    }
    const keepNextId = state.nextId;
    const keepNextMkId = state.nextMarkerId;
    const keepNextSubId = state.nextSubsetId;
    const keepActiveWs = state.activeWorkspace;
    hydrateState(data, true, { preserveDeviceLayout: false });
    for (const wk of WS_NAMES) {
      if (!state.workspaces[wk]) state.workspaces[wk] = createWorkspaceSnapshot(wk);
      Object.assign(state.workspaces[wk], keepWsData[wk]);
    }
    state.activeWorkspace = keepActiveWs;
    applyWorkspaceToLive(state.workspaces[keepActiveWs]);
    state.nextId = keepNextId;
    state.nextMarkerId = keepNextMkId;
    state.nextSubsetId = keepNextSubId;
    state.selectedCompId = null;
    state.selectedElemId = null;
    state.selectedProbeIdx = null;
    saveStorage();
    return { ok: true, skippedComps: _lastSkippedComps, hasAdvFeatures: detectAdvFeaturesInState(), isPresetOnly: true };
  }
  hydrateState(data, true, { preserveDeviceLayout: !isPresetOnly });
  state.selectedCompId = null;
  state.selectedElemId = null;
  state.selectedProbeIdx = null;
  saveStorage();
  return { ok: true, skippedComps: _lastSkippedComps, hasAdvFeatures: detectAdvFeaturesInState(), isPresetOnly };
}

export function pushHistory(immediate = true, onHistoryChange = null) {
  const commit = () => {
    const s = snapshot();
    if (!hist.past.length || hist.past[hist.past.length - 1] !== s) {
      hist.past.push(s);
      if (hist.past.length > hist.max) hist.past.shift();
      hist.future = [];
      if (onHistoryChange) onHistoryChange();
    }
    saveStorage();
  };
  if (immediate) {
    clearTimeout(histTimer);
    commit();
  } else {
    clearTimeout(histTimer);
    histTimer = setTimeout(commit, 250);
    saveStorage();
  }
}

export function undoState() {
  if (hist.past.length <= 1) return false;
  hist.future.push(hist.past.pop());
  hydrateState(JSON.parse(hist.past[hist.past.length - 1]), false);
  saveStorage();
  return true;
}

export function redoState() {
  if (!hist.future.length) return false;
  const s = hist.future.pop();
  hist.past.push(s);
  hydrateState(JSON.parse(s), false);
  saveStorage();
  return true;
}

export function resetDataOnly() {
  syncActiveWorkspaceCache();
  const clearWsData = (wsObj) => {
    wsObj.Z0 = 50;
    wsObj.f0Val = 1.0;
    wsObj.f0Unit = 1e9;
    wsObj.f0Cfg = defaultF0Cfg();
    wsObj.bwVal = 200;
    wsObj.bwUnit = 1e6;
    wsObj.sweepPts = 201;
    wsObj.ZL = { re: 50, im: 0 };
    wsObj.ZS = { re: 50, im: 0 };
    wsObj.loadMode = 'fixed';
    wsObj.loadS1P = null;
    wsObj.sourceMode = 'fixed';
    wsObj.sourceS1P = null;
    wsObj.circuitPorts = { A: defaultCircuitPort(50) };
    wsObj.portCfg = defaultPortCfg();
    wsObj.targets = { matchEnabled: false, matchMode: 'rl', matchVal: 20, qEnabled: false, qVal: 2.0, refEnabled: false, refRe: 50, refIm: 0, lMatchZones: false, lMatchZoneMode: 'yinyang', regions: [] };
    wsObj.compareMode = false;
    wsObj.activeCircuit = 'A';
    wsObj.circuitOrder = ['A'];
    wsObj.circuitMeta = { A: makeCircuitMeta('A') };
    wsObj.circuits = { A: [], B: [] };
    wsObj.selectedCompId = null;
    wsObj.selectedElemId = null;
    wsObj.selectedProbeIdx = null;
    wsObj.markers = [];
    wsObj.activeMarkerId = null;
    wsObj.traceSubsets = [];
    (wsObj.plotSlots || []).forEach(sl => { if (sl) sl.source = 'active'; });
  };
  for (const ws of WS_NAMES) {
    if (!state.workspaces[ws]) state.workspaces[ws] = createWorkspaceSnapshot(ws);
    clearWsData(state.workspaces[ws]);
  }
  state.genConfig = defaultGenConfig();
  applyWorkspaceToLive(state.workspaces[state.activeWorkspace]);
  state.fsTitle = '';
  state.fsSubtitle = '';
  state.nextId = 1;
  state.nextMarkerId = 1;
  state.nextSubsetId = 1;
  state.loadS1PPasteOpen = false;
  state.hoveredCompId = null;
}

export function resetLayoutOnly() {
  syncActiveWorkspaceCache();
  state.complexityMode = 'basic';
  state.modePresets = defaultModePresets();
  const resetWsLayout = (wsObj, wsName) => {
    const def = createWorkspaceSnapshot(wsName);
    wsObj.chartMode = def.chartMode;
    wsObj.gridDensity = def.gridDensity;
    wsObj.showTraces = def.showTraces;
    wsObj.showZYPivot = def.showZYPivot;
    wsObj.showTolerances = def.showTolerances;
    wsObj.showBandLegend = def.showBandLegend;
    wsObj.showSmithGuide = def.showSmithGuide;
    wsObj.showRectMetrics = def.showRectMetrics;
    wsObj.showStabilityCircles = def.showStabilityCircles;
    wsObj.plotView = def.plotView;
    wsObj.plotLayout = def.plotLayout;
    wsObj.plotSlots = def.plotSlots;
    wsObj.splitDir = def.splitDir;
    wsObj.rectMetric = def.rectMetric;
    wsObj.showMarkers = def.showMarkers;
    wsObj.markerCols = def.markerCols;
  };
  for (const ws of WS_NAMES) {
    if (!state.workspaces[ws]) state.workspaces[ws] = createWorkspaceSnapshot(ws);
    resetWsLayout(state.workspaces[ws], ws);
  }
  applyWorkspaceToLive(state.workspaces[state.activeWorkspace]);
  state.paneSizes = { markerH: null, schemH: null, plotColSplit: null, plotRowSplit: null };
  state.dragLocked = true;
  state.schemShowVals = true;
  state.schemShowPorts = false;
  state.showSchemProbes = false;
  state.markerAdjOpen = false;
  for (let i = 0; i < 6; i++) {
    slotViews[i].zoom = 1;
    slotViews[i].zoomX = 1;
    slotViews[i].zoomY = 1;
    slotViews[i].panX = 0;
    slotViews[i].panY = 0;
    wsSlotViews.inspect[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
    wsSlotViews.generate[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
    wsSlotViews.lab[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
  }
}

export function resetState() {
  const detMode = detectDefaultUiMode();
  state.activeWorkspace = 'inspect';
  state.complexityMode = 'basic';
  state.modePresets = defaultModePresets();
  state.appMode = 'default';
  state.workspaces = {
    inspect: createWorkspaceSnapshot('inspect'),
    generate: createWorkspaceSnapshot('generate'),
    lab: createWorkspaceSnapshot('lab')
  };
  applyWorkspaceToLive(state.workspaces.inspect);
  state.showBandLegend = true;
  state.showSmithGuide = false;
  state.showRectMetrics = false;
  state.showStabilityCircles = false;
  state.colorComponents = true;
  state.dragLocked = true;
  state.locks = defaultLocks();
  state.eSeriesSnap = 'off';
  state.eSeriesLast = 'E24';
  state.genConfig = defaultGenConfig();
  state.paneSizes = { markerH: null, schemH: null, plotColSplit: null, plotRowSplit: null };
  state.uiTheme = 'dark';
  state.uiMode = detMode;
  state.uiLayout = 'auto';
  state._ignoreParasitics = false;
  state._ignoreTolerances = false;
  state._imgExportThemeUserSet = false;
  state._userHidSchemPorts = false;
  state.unitSystem = 'metric';
  state.freqUnitPref = 'auto';
  state.zFormat = 'rx';
  state.s11Format = 'ri';
  state.schematicStd = 'IEC';
  state.schemShowVals = true;
  state.schemShowPorts = false;
  state.showSchemProbes = false;
  state.fsTitle = '';
  state.fsSubtitle = '';
  state.fsMonoComps = false;
  state.imgExportSize = 'medium';
  state.imgExportTheme = 'dark';
  state.imgCustomW = 1600;
  state.imgCustomH = '';
  state.schemaVer = 4;
  state.loadS1PPasteOpen = false;
  state.nextId = 1;
  state.hoveredCompId = null;
  state.markerAdjOpen = false;
  state.nextMarkerId = 1;
  state.nextSubsetId = 1;
  for (let i = 0; i < 6; i++) {
    slotViews[i].zoom = 1;
    slotViews[i].zoomX = 1;
    slotViews[i].zoomY = 1;
    slotViews[i].panX = 0;
    slotViews[i].panY = 0;
    wsSlotViews.inspect[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
    wsSlotViews.generate[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
    wsSlotViews.lab[i] = { zoom: 1, zoomX: 1, zoomY: 1, panX: 0, panY: 0 };
  }
}
