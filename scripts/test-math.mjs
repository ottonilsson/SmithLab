#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  C, zToG, gToZ, calcRefl, isKurokawa, getSourceZ, calcMismatchCircle, renormS2P,
  computeNet, computeNetReverse, computeOutputRefl, cascadeS2P, calcPortS2P, getTLParams,
  compABCD, evalStep, lumpedZ,
  buildPlotFreqGrid, isOnePortNetwork,
  evalPointMetrics, evalTargetsScoped, subgroupValueLines, subElemTinyLbl, fmtFreq, fmtFreqSpan,
  fmtImpedance, fmtRefl, fmtZ, fmtStepVal,
  evalMathExpr, hasActiveTolerances, buildToleranceEnsemble, convexHull2D, evalToleranceAtF0, evalToleranceSweep,
  E_SERIES_NAMES, E_SERIES_VALUES, isESeriesCompType, snapToESeries, stepESeries,
  buildESeriesGrid, findNearestESeriesIdx, fmtESeriesVal,
  fmtEngSI, parseFreqExpr, fmtSignedFreq, fmtSignedNum,
  evalAttenS2P, evalMutualLS2P,
  portExtPsToDisplay, portExtDisplayToPs, evalPortExtLossLin, estimateAutoPortExtPs, evalTouchstonePt
} from '../js/rf-math.js';
import { parseTouchstone, parseTouchstoneFile, extractTouchstonePortPair, interpTS, buildS2PText, buildS1PText, SAMPLE_S2P, SAMPLE_ANTENNA_S1P } from '../js/touchstone.js';
import {
  CIRCUIT_KEYS, state, hist, createComp, createSubElement, convertCompType, promoteToSubgroup,
  defaultF0CfgForUnit, detectDefaultUiMode, defaultGenConfig, normalizeGenConfig, hasAnyCircuitContent, hasOngoingWork, hasSavedStorage,
  switchWorkspace, switchMode, getCircuitKeys, getCircuitMeta, getComps,
  setActiveCircuit, syncActivePortsToCircuit, getCircuitPortState,
  addCircuit, cloneCircuit, cloneCircuitPorts, deleteCircuit,
  reorderCircuitOrder, transferCircuitToLab, copyGeneratedToLab, getSlotComps,
  pushHistory, undoState,
  simplifySubgroupIfSingle, exportProjectJSON, importProjectJSON, inspectProjectJSON, resetDataOnly, resetLayoutOnly, resetState
} from '../js/state.js';
import { CIRCUIT_TEMPLATES } from '../js/templates.js';
import { DEFAULT_GEN_CONFIG, synthesizeCircuits, synthesizeTunedLabCircuit } from '../js/generator.js';
import { computeSmithR0 } from '../js/smith-canvas.js';
import { buildMiniCompIcon, buildTemplatePreviewSVG, buildMiniInspectLadderSVG } from '../js/schematic.js';

// 1. zToG / gToZ roundtrip
const zTest = C.c(25, -40);
const gTest = zToG(zTest, 50);
const zBack = gToZ(gTest, 50);
assert.ok(Math.abs(zBack.re - 25) < 1e-6 && Math.abs(zBack.im - (-40)) < 1e-6, 'zToG/gToZ roundtrip');

// 2. Kurokawa conjugate match: Zin = ZS* => s11 = 0
state.Z0 = 50;
state.ZS = { re: 30, im: 20 };
const s11Conj = calcRefl({ re: 30, im: -20 }, state);
assert.ok(C.abs(s11Conj) < 1e-9, 'Kurokawa s11 should be 0 at conjugate match');
state.ZS = { re: 50, im: 0 };

// 3. Quarter-wave transformer: Z0=50, ZL=100, Z_qw=sqrt(50*100)=70.7107 => Zin=50 at f0
state.ZL = { re: 100, im: 0 };
state.f0Val = 1.0;
state.f0Unit = 1e9;
const qw = createComp('qwave');
qw.val = Math.SQRT2 * 50;
const netQW = computeNet([qw], state, 1e9, 72, interpTS);
const zinQW = gToZ(netQW.gammaIn, 50);
assert.ok(Math.abs(zinQW.re - 50) < 0.05 && Math.abs(zinQW.im) < 0.05, `Quarter-wave match failed: ${JSON.stringify(zinQW)}`);

// 4. Mid-arc maxQ check
state.ZL = { re: 50, im: 0 };
const serL = createComp('serL');
serL.val = 20;
const serC = createComp('serC');
serC.val = 1.2665;
const netLC = computeNet([serL, serC], state, 1e9, 72, interpTS);
assert.ok(netLC.maxQ > 2.4, `Expected mid-path maxQ > 2.4, got ${netLC.maxQ}`);

// 5. Physical T-line electrical length
const tl = createComp('seriesTL');
tl.lenMode = 'phys';
tl.physLen = 75;
tl.physUnit = 'mm';
tl.erEff = 1;
const tlp = getTLParams(tl, 1e9, 1e9);
assert.ok(Math.abs(tlp.degF0 - 90.06) < 0.2, `Physical TL degF0 expected ~90, got ${tlp.degF0}`);

// 6. Touchstone .s2p export & re-import roundtrip + metadata
const sampleParsed = parseTouchstone(SAMPLE_S2P);
assert.equal(sampleParsed.ports, 2);
assert.equal(sampleParsed.format, 'RI');
assert.equal(sampleParsed.freqUnit, 'MHz');
assert.equal(sampleParsed.fMin, 100e6);
assert.equal(sampleParsed.fMax, 4000e6);
assert.ok(sampleParsed.comments.length >= 2, 'Expected parsed Touchstone comments');

const s2pTxt = buildS2PText([serL], state, 500, 1500, 11, 'RI');
assert.ok(s2pTxt.includes('! SmithLab'), 'Missing SmithLab header');
const parsed = parseTouchstone(s2pTxt);
assert.equal(parsed.ports, 2);
assert.equal(parsed.data.length, 11);
const sDirect = cascadeS2P([serL], state, 1e9, interpTS);
const sInterp = interpTS(parsed, 1e9);
assert.ok(C.abs(C.sub(sDirect.s11, sInterp.s11)) < 1e-4, 'S11 roundtrip mismatch');
assert.ok(C.abs(C.sub(sDirect.s21, sInterp.s21)) < 1e-4, 'S21 roundtrip mismatch');

// 7. 1-port .s1p parsing & series/shunt evaluation
const s1pSample = `# GHz S RI R 50\n1.0 0.5 0.0\n2.0 0.5 0.0`;
const p1 = parseTouchstone(s1pSample);
assert.equal(p1.ports, 1);
const tsComp = createComp('touchstone');
tsComp.tsData = p1;
tsComp.s1pMode = 'series';
state.ZL = { re: 50, im: 0 };
const netS1Ser = computeNet([tsComp], state, 1e9, 16, interpTS);
assert.ok(Math.abs(gToZ(netS1Ser.gammaIn, 50).re - 200) < 0.2, '1-port series expected 200 Ohm');
tsComp.s1pMode = 'shunt';
const netS1Sh = computeNet([tsComp], state, 1e9, 16, interpTS);
assert.ok(Math.abs(gToZ(netS1Sh.gammaIn, 50).re - 37.5) < 0.2, '1-port shunt expected 37.5 Ohm');

// 8. 1-Level Subgroup (Shunt + Series): series LC notch at 1 GHz => short to ground => |S21| deep notch & Zin ~ 0
const subShSer = createComp('subgroup');
subShSer.mount = 'shunt';
subShSer.groupType = 'series';
const eL = createSubElement('L'); eL.val = 10; eL.unit = 1e-9;
const eC = createSubElement('C'); eC.val = 2.53303; eC.unit = 1e-12; // f_res = 1.000 GHz
subShSer.elements = [eL, eC];
const netShSer = computeNet([subShSer], state, 1e9, 16, interpTS);
const zShSer = gToZ(netShSer.gammaIn, 50);
assert.ok(C.abs(zShSer) < 0.5, `Shunt+Series LC notch should short at 1 GHz, got |Z|=${C.abs(zShSer)}`);
const s21Notch = cascadeS2P([subShSer], state, 1e9, interpTS);
assert.ok(C.abs(s21Notch.s21) < 0.02, `Shunt+Series LC notch should have transmission zero, got |S21|=${C.abs(s21Notch.s21)}`);

// 9. 1-Level Subgroup (Series + Parallel): parallel LC trap + finite Q resistor (3-element RLC tank)
const subSerPar = createComp('subgroup');
subSerPar.mount = 'series';
subSerPar.groupType = 'parallel';
const tL = createSubElement('L'); tL.val = 10; tL.unit = 1e-9;
const tC = createSubElement('C'); tC.val = 2.53303; tC.unit = 1e-12;
const tR = createSubElement('R'); tR.val = 500; tR.unit = 1;
subSerPar.elements = [tL, tC, tR];
// At resonance 1 GHz, Y_L + Y_C = 0 => Z_tank = R = 500 Ohm; in series with 50 Ohm load => Zin = 550 Ohm!
const netSerPar = computeNet([subSerPar], state, 1e9, 16, interpTS);
const zSerPar = gToZ(netSerPar.gammaIn, 50);
assert.ok(Math.abs(zSerPar.re - 550) < 2 && Math.abs(zSerPar.im) < 5, `Series+Parallel RLC tank at f_res expected ~550+j0 Ohm, got ${JSON.stringify(zSerPar)}`);

// 10. 1-Level Subgroup (Shunt + Parallel) & (Series + Series)
const subShPar = createComp('subgroup');
subShPar.mount = 'shunt';
subShPar.groupType = 'parallel';
const sr1 = createSubElement('R'); sr1.val = 100;
const sr2 = createSubElement('R'); sr2.val = 100;
subShPar.elements = [sr1, sr2]; // 100 || 100 = 50 Ohm shunt with 50 Ohm load => 25 Ohm
const zShPar = gToZ(computeNet([subShPar], state, 1e9, 16, interpTS).gammaIn, 50);
assert.ok(Math.abs(zShPar.re - 25) < 0.1, `Shunt+Parallel R||R expected 25 Ohm, got ${zShPar.re}`);

const subSerSer = createComp('subgroup');
subSerSer.mount = 'series';
subSerSer.groupType = 'series';
const rr1 = createSubElement('R'); rr1.val = 20;
const rr2 = createSubElement('R'); rr2.val = 30;
subSerSer.elements = [rr1, rr2]; // 20 + 30 = 50 Ohm series with 50 Ohm load => 100 Ohm
const zSerSer = gToZ(computeNet([subSerSer], state, 1e9, 16, interpTS).gammaIn, 50);
assert.ok(Math.abs(zSerSer.re - 100) < 0.1, `Series+Series R+R expected 100 Ohm, got ${zSerSer.re}`);

// 11. Promote single lumped -> Subgroup & Auto-simplify back to single lumped when reduced to 1 element
const origParL = createComp('parL');
origParL.val = 12.5;
const promoted = promoteToSubgroup(origParL, 'C');
assert.equal(promoted.type, 'subgroup');
assert.equal(promoted.mount, 'shunt');
assert.equal(promoted.groupType, 'series');
assert.equal(promoted.elements.length, 2);
assert.equal(promoted.elements[0].val, 12.5);
promoted.elements.pop(); // Reduce to 1 element
const simplified = simplifySubgroupIfSingle(promoted);
assert.equal(simplified.type, 'parL');
assert.equal(simplified.val, 12.5);
assert.equal(simplified.id, origParL.id);

// 12. Marker metrics & Scoped highlight band target evaluation
const pm = evalPointMetrics([qw], { ...state, ZL: { re: 100, im: 0 } }, 1e9, interpTS);
assert.ok(pm.rl > 35, `Expected high RL at quarter-wave center, got ${pm.rl}`);
state.ZL = { re: 100, im: 0 };
state.sweepEnabled = true;
state.traceSubsets = [{ id: 1, name: 'Passband', fStartMHz: 950, fStopMHz: 1050, color: '#14b8a6', enabled: true }];
const scoped = evalTargetsScoped([qw], state, netQW, interpTS);
assert.equal(scoped.scoped, true);
assert.ok(scoped.minRL > 20, `Expected scoped minRL > 20 dB near f0, got ${scoped.minRL}`);

// 13. Project JSON export & import roundtrip + Legacy shuntGroup/seriesGroup migration
switchWorkspace('lab');
state.fsTitle = 'Subgroup Project';
state.circuits.A = [subShSer, subSerPar];
const projJson = exportProjectJSON();
state.circuits.A = [];
state.fsTitle = '';
importProjectJSON(projJson);
assert.equal(state.activeWorkspace, 'lab');
assert.equal(state.fsTitle, 'Subgroup Project');
assert.equal(state.circuits.A.length, 2);
assert.equal(state.circuits.A[1].elements.length, 3);

// Legacy shuntGroup migration check
const legacyJson = JSON.stringify({
  circuits: {
    A: [{ id: 99, type: 'shuntGroup', enabled: true, color: '#5ea2ff', children: [{ id: 100, type: 'L', val: 10, unit: 1e-9 }, { id: 101, type: 'C', val: 2.5, unit: 1e-12 }] }],
    B: []
  }
});
importProjectJSON(legacyJson);
assert.equal(state.circuits.A[0].type, 'subgroup');
assert.equal(state.circuits.A[0].mount, 'shunt');
assert.equal(state.circuits.A[0].groupType, 'series');
assert.equal(state.circuits.A[0].elements.length, 2);

// 14. Output reflection S22 (port 2 looking into network with port 1 terminated in ZS)
state.ZS = { re: 50, im: 0 };
state.ZL = { re: 50, im: 0 };
const asymL = createComp('serL'); asymL.val = 10;
const asymC = createComp('parC'); asymC.val = 3;
// Asymmetric L-network: S11 != S22!
const sAsym = cascadeS2P([asymL, asymC], state, 1e9, interpTS);
const gOutAsym = computeOutputRefl([asymL, asymC], state, 1e9, interpTS);
assert.ok(C.abs(C.sub(sAsym.s22, gOutAsym)) < 1e-4, 'computeOutputRefl should match cascadeS2P S22 when ZS=Z0');
assert.ok(C.abs(C.sub(sAsym.s11, gOutAsym)) > 0.05, 'Asymmetric L-network should have distinct S11 and S22');

// 15. Compact subgroup value lines (2 elements -> 1 line, 3 elements -> 2 lines)
const subSerNew = createComp('seriesSubgroup');
assert.equal(subSerNew.type, 'subgroup');
assert.equal(subSerNew.mount, 'series');
assert.equal(subSerNew.groupType, 'parallel');
const lines2 = subgroupValueLines(subSerNew);
assert.equal(lines2.length, 1);
assert.ok(lines2[0].includes('‖'), `Parallel subgroup line should use ‖, got ${lines2[0]}`);

const subShNew = createComp('shuntSubgroup');
assert.equal(subShNew.type, 'subgroup');
assert.equal(subShNew.mount, 'shunt');
assert.equal(subShNew.groupType, 'series');
subShNew.elements.push(createSubElement('R'));
const lines3 = subgroupValueLines(subShNew);
assert.equal(lines3.length, 2);
assert.ok(lines3[0].includes('+') && lines3[1].startsWith('+'), `3-element series subgroup lines unexpected: ${JSON.stringify(lines3)}`);

// 16. Marker Q metric & s22Rl present in evalPointMetrics
const pmAsym = evalPointMetrics([asymL, asymC], state, 1e9, interpTS);
assert.ok(Number.isFinite(pmAsym.q) && pmAsym.q >= 0, 'evalPointMetrics should return finite Q');
assert.ok(Number.isFinite(pmAsym.s22Rl), 'evalPointMetrics should return s22Rl');

// 17. Multi-plot layout (3-plot) & markerCols JSON roundtrip + legacy plotView migration
state.plotLayout = '3';
state.plotSlots[1] = { kind: 'smith', smithMode: 'Z', param: 'S22', rectMetric: 's22', source: 'active' };
state.plotSlots[2] = { kind: 'rect', smithMode: 'Z', param: 'S11', rectMetric: 's21', source: 'active' };
state.markerCols.q = true;
const mpJson = exportProjectJSON();
state.plotLayout = '1';
state.markerCols.q = false;
importProjectJSON(mpJson);
assert.equal(state.plotLayout, '3');
assert.equal(state.plotSlots[1].param, 'S22');
assert.equal(state.plotSlots[2].rectMetric, 's21');
assert.equal(state.markerCols.q, true);

// Legacy plotView='split' migration
importProjectJSON(JSON.stringify({ plotView: 'split', chartMode: 'Y', rectMetric: 's21', circuits: { A: [], B: [] } }));
assert.equal(state.plotLayout, '2');
assert.equal(state.plotSlots[0].smithMode, 'Y');
assert.equal(state.plotSlots[1].kind, 'rect');
assert.equal(state.plotSlots[1].rectMetric, 's21');

// 18. .s1p frequency-dependent Load Z_L(f) + .s1p export roundtrip
const antTs = parseTouchstone(SAMPLE_ANTENNA_S1P);
assert.equal(antTs.ports, 1);
state.loadMode = 's1p';
state.loadS1P = { fileName: 'Sample_Antenna.s1p', tsData: antTs };
state.Z0 = 50;
state.ZS = { re: 50, im: 0 };
const netS1pLoad = computeNet([], state, 1e9, 16, interpTS);
// At 1000 MHz, sample s11 = -0.24 - j0.22
assert.ok(Math.abs(netS1pLoad.gammaIn.re - (-0.24)) < 1e-4 && Math.abs(netS1pLoad.gammaIn.im - (-0.22)) < 1e-4, 'S1P load gammaIn mismatch');
const s1pOut = buildS1PText([], state, 500, 1500, 11, 'RI');
const pS1pOut = parseTouchstone(s1pOut);
assert.equal(pS1pOut.ports, 1);
assert.equal(pS1pOut.data.length, 11);
const s1pMid = interpTS(pS1pOut, 1e9);
assert.ok(Math.abs(s1pMid.s11.re - (-0.24)) < 1e-3 && Math.abs(s1pMid.s11.im - (-0.22)) < 1e-3, 'S1P export roundtrip mismatch');
state.loadMode = 'fixed';
state.loadS1P = null;

// 19. ISO 80000-1 frequency formatting & unified single-unit spans
assert.equal(fmtFreq(1e9, 'auto'), '1.00\u00A0GHz');
assert.equal(fmtFreq(1e9, 'MHz'), '1000.0\u00A0MHz');
assert.equal(fmtFreq(1e9, 'si'), '1.00 × 10⁹\u00A0Hz');
assert.equal(fmtFreqSpan(900e6, 1100e6, 'auto'), '0.9–1.1\u00A0GHz');
assert.equal(fmtFreqSpan(900e6, 1100e6, 'MHz'), '900–1100\u00A0MHz');

// 20. Curated RF Circuit Templates accuracy at f0 = 1 GHz, Z0 = 50 Ohm (all 23 templates, including S21 transducer gain & S22 RL!)
assert.equal(CIRCUIT_TEMPLATES.length, 23);
for (const tpl of CIRCUIT_TEMPLATES) {
  const b = tpl.build(1e9, 50);
  const st = { ...state, f0Val: 1.0, f0Unit: 1e9, Z0: 50, ZL: b.ZL, ZS: b.ZS, loadMode: 'fixed' };
  const pm = evalPointMetrics(b.comps, st, 1e9, interpTS);
  if (tpl.category === 'Matching Networks') {
    assert.ok(pm.rl > 35, `Template ${tpl.id} expected RL > 35 dB at f0, got ${pm.rl.toFixed(2)} dB`);
    assert.ok(pm.s22Rl > 35, `Template ${tpl.id} expected Port-2 S22 RL > 35 dB at f0, got ${pm.s22Rl.toFixed(2)} dB`);
    assert.ok(Math.abs(pm.s21Db) < 0.01, `Lossless matching template ${tpl.id} expected |S21| = 0.00 dB transducer gain, got ${pm.s21Db.toFixed(4)} dB`);
  } else if (tpl.id === 'att-pi-6db') {
    assert.ok(Math.abs(pm.s21Db - (-6.0)) < 0.1 && pm.rl > 35, `6 dB Pi pad mismatch: S21=${pm.s21Db}, RL=${pm.rl}`);
  } else if (tpl.id === 'att-t-10db') {
    assert.ok(Math.abs(pm.s21Db - (-10.0)) < 0.1 && pm.rl > 35, `10 dB T pad mismatch: S21=${pm.s21Db}, RL=${pm.rl}`);
  } else if (tpl.id === 'rf-bias-tee') {
    assert.ok(pm.s21Db > -0.1 && pm.rl > 20, `RF Bias-Tee expected low IL & good match at f0, got S21=${pm.s21Db.toFixed(2)} dB, RL=${pm.rl.toFixed(1)} dB`);
  } else if (tpl.id === 'notch-filter') {
    assert.ok(pm.s21Db < -35, `Notch filter expected deep stopband at f0, got ${pm.s21Db.toFixed(1)} dB`);
  } else if (tpl.id === 'bpf-resonator') {
    assert.ok(Math.abs(pm.s21Db) < 0.05 && pm.rl > 35, `BPF expected ~0 dB IL & >35 dB RL at f0, got S21=${pm.s21Db.toFixed(3)} dB, RL=${pm.rl.toFixed(1)} dB`);
  }
}

// 21. Impedance & S11 presentation formats (ISO non-breaking space everywhere)
const zDemo = C.c(50, 50);
assert.equal(fmtImpedance(zDemo, 50, 'rx'), '50.0 + j50.0\u00A0Ω');
assert.equal(fmtImpedance(zDemo, 50, 'magang'), '70.7\u00A0Ω ∠45°');
assert.equal(fmtImpedance(zDemo, 50, 'gb'), '10.0 − j10.0\u00A0mS');
assert.equal(fmtImpedance(zDemo, 50, 'norm'), '1.00 + j1.00');

const rfDemo = C.c(0.5, 0);
assert.equal(fmtRefl(rfDemo, 'ma'), '0.50 ∠0°');
assert.equal(fmtRefl(rfDemo, 'db'), '−6.0\u00A0dB ∠0°');
assert.equal(fmtRefl(rfDemo, 'ri'), '0.50 + j0.00');

// 22. ISO space in subgroup schematic labels & default port labels enabled
assert.equal(subElemTinyLbl({ kind: 'L', val: 10, unit: 1e-9 }), '10\u00A0nH');
assert.equal(subElemTinyLbl({ kind: 'C', val: 2.5, unit: 1e-12 }), '2.5\u00A0pF');
assert.equal(subElemTinyLbl({ kind: 'R', val: 50 }), '50\u00A0Ω');
resetState();
assert.equal(state.schemShowPorts, false);
assert.equal(state.zFormat, 'rx');
assert.equal(state.s11Format, 'ri');

// 23. Kurokawa (1965) / Frickey (1994) Unitarity & Reciprocity for Arbitrary Complex Z_S and Z_L
{
  const c1 = createComp('parC'); c1.val = 3.1; c1.unit = 1e-12;
  const c2 = createComp('serL'); c2.val = 8.4; c2.unit = 1e-9;
  const c3 = createComp('seriesTL'); c3.ztl = 65; c3.val = 37;
  const stComplex = {
    ...state,
    Z0: 50,
    f0Val: 1.0,
    f0Unit: 1e9,
    ZS: { re: 35, im: 22 },
    ZL: { re: 120, im: -45 },
    loadMode: 'fixed'
  };
  for (const fTest of [0.65e9, 1.0e9, 1.45e9]) {
    const sp = calcPortS2P([c1, c2, c3], stComplex, fTest, interpTS);
    const pwr1 = C.abs(sp.s11) ** 2 + C.abs(sp.s21) ** 2;
    const pwr2 = C.abs(sp.s22) ** 2 + C.abs(sp.s12) ** 2;
    assert.ok(Math.abs(pwr1 - 1) < 1e-11, `Port-1 lossless unitarity |S11|^2+|S21|^2=1 violated: ${pwr1}`);
    assert.ok(Math.abs(pwr2 - 1) < 1e-11, `Port-2 lossless unitarity |S22|^2+|S12|^2=1 violated: ${pwr2}`);
    assert.ok(C.abs(C.sub(sp.s21, sp.s12)) < 1e-11, `Reciprocity S21=S12 violated for complex ports`);
    assert.ok(Math.abs(C.abs(sp.s11) - C.abs(sp.s22)) < 1e-11, `Lossless |S11|=|S22| violated`);
    // Also verify exact agreement with computeNet + calcRefl
    const netCheck = computeNet([c1, c2, c3], stComplex, fTest, 8, interpTS);
    const rfCheck = calcRefl(gToZ(netCheck.gammaIn, 50), stComplex);
    assert.ok(C.abs(C.sub(sp.s11, rfCheck)) < 1e-10, `calcPortS2P.s11 must match calcRefl(Zin)`);
  }
}

// 24. Lossy Transformer Reciprocity (det = 1, S12 = S21), Exact Insertion Loss, and Constant-Q Trajectory
{
  const xf = createComp('transformer');
  xf.val = 2.0;   // 2:1 turns ratio -> 4:1 impedance transformation (12.5 Ω -> 50 Ω)
  xf.ilDb = 1.5;  // 1.5 dB dissipative insertion loss
  const mXf = compABCD(xf, 1e9, 1e9, null, 50);
  const detXf = C.sub(C.mul(mXf[0], mXf[3]), C.mul(mXf[1], mXf[2]));
  assert.ok(Math.abs(detXf.re - 1) < 1e-12 && Math.abs(detXf.im) < 1e-12, `Lossy transformer must be reciprocal (det=1), got ${detXf.re}+j${detXf.im}`);

  const stXf = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 12.5, im: 0 }, loadMode: 'fixed' };
  const spXf = calcPortS2P([xf], stXf, 1e9, null);
  assert.ok(Math.abs(20 * Math.log10(C.abs(spXf.s21)) - (-1.5)) < 1e-9, `Expected -1.5 dB transformer IL when matched`);
  assert.ok(C.abs(spXf.s11) < 1e-12, `Matched lossy transformer expected |S11|=0`);
  assert.ok(C.abs(C.sub(spXf.s12, spXf.s21)) < 1e-12, `Lossy transformer must satisfy S12 = S21`);

  // Short-circuit termination must reflect with 2 * 1.5 dB = 3.0 dB round-trip return loss (not 0 dB!)
  const stXfShort = { ...stXf, ZL: { re: 0, im: 0 } };
  const netXfShort = computeNet([xf], stXfShort, 1e9, 8, null);
  const rlShort = -20 * Math.log10(C.abs(netXfShort.gammaIn));
  assert.ok(Math.abs(rlShort - 3.0) < 1e-6, `Shorted 1.5 dB lossy transformer expected 3.0 dB return loss, got ${rlShort}`);

  // Ideal lossless transformer preserves node Q = |X|/R at EVERY point along evalStep trajectory
  const xfIdeal = createComp('transformer'); xfIdeal.val = 2.0; xfIdeal.ilDb = 0;
  const zStart = { re: 20, im: 30 }; // Q = 1.5
  const stepRes = evalStep(xfIdeal, zToG(zStart, 50), 1e9, 1e9, 50, 20, null);
  for (const gPt of stepRes.pts) {
    const zPt = gToZ(gPt, 50);
    assert.ok(Math.abs(Math.abs(zPt.im) / zPt.re - 1.5) < 1e-9, `Ideal transformer step must follow constant-Q locus`);
  }
}

// 25. Exact Analytical Transmission Group Delay τ_g = -(1 / 2π) d(∠S21)/df
{
  // Matched λ/4 line at f0 = 1 GHz has exact group delay T = 1 / (4 * f0) = 250.0 ps
  const qw50 = createComp('qwave'); qw50.val = 50;
  const st50 = { ...state, Z0: 50, f0Val: 1.0, f0Unit: 1e9, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, loadMode: 'fixed' };
  const df = 1e6;
  const sLo = calcPortS2P([qw50], st50, 1e9 - df, null).s21;
  const sHi = calcPortS2P([qw50], st50, 1e9 + df, null).s21;
  const tauQw = -(C.arg(sHi) - C.arg(sLo)) / (2 * df * 2 * Math.PI);
  assert.ok(Math.abs(tauQw - 250e-12) < 1e-15, `λ/4 line at 1 GHz must have 250 ps group delay, got ${tauQw * 1e12} ps`);

  // 3rd-order Butterworth LPF (fc = 1 GHz) low-frequency group delay: τ_g(0) = (g1 + g2 + g3)/(2 * ωc) = 4 / (4π * 1e9) = 1 / (π * 1e9) ≈ 318.31 ps
  const lpf3 = CIRCUIT_TEMPLATES.find(t => t.id === 'lpf-butterworth-3').build(1e9, 50);
  const sLpf1 = calcPortS2P(lpf3.comps, st50, 10e6, null).s21;
  const sLpf2 = calcPortS2P(lpf3.comps, st50, 12e6, null).s21;
  const tauLpfDc = -(C.arg(sLpf2) - C.arg(sLpf1)) / (2e6 * 2 * Math.PI);
  assert.ok(Math.abs(tauLpfDc - 1 / (Math.PI * 1e9)) < 2e-12, `3rd-order Butterworth DC group delay mismatch: ${tauLpfDc * 1e12} ps`);
}

// 26. Touchstone v1.1 Noise Table & Touchstone v2.0 ([Two-Port Data Order] 12_21) + Active Unilateral Device (S12=0, |S11|>1)
{
  const ts11WithNoise = `! RF Transistor with trailing 5-col Noise Parameters
# GHz S MA R 50
1.0  1.12 -45   4.50 130   0.00  0   0.62 -30
2.0  1.05 -85   3.80  95   0.00  0   0.55 -55
! Noise Parameters: Freq(GHz) NFmin(dB) |Gopt| Ang(Gopt) Rn/50
1.0  0.45  0.38  35  0.12
2.0  0.62  0.31  68  0.14`;
  const pNoise = parseTouchstone(ts11WithNoise);
  assert.ok(pNoise && pNoise.ports === 2 && pNoise.data.length === 2, 'Must parse 2-port S-params and stop before 5-col noise block');
  assert.ok(Math.abs(C.abs(pNoise.data[0].s11) - 1.12) < 1e-6, 'Active |S11| = 1.12 preserved');
  assert.ok(Math.abs(C.abs(pNoise.data[0].s21) - 4.50) < 1e-6, 'Active |S21| = 4.50 preserved');

  // Verify unilateral active block (S12 = 0, |S11| = 1.12 > 1) in computeNet preserves |Γ_in| = 1.12 > 1 (negative RL!)
  const tsComp = createComp('touchstone');
  tsComp.tsData = pNoise;
  const stAct = { ...state, Z0: 50, f0Val: 1.0, f0Unit: 1e9, ZS: { re: 50, im: 0 }, ZL: { re: 100, im: -25 }, loadMode: 'fixed' };
  const pmAct = evalPointMetrics([tsComp], stAct, 1e9, interpTS);
  assert.ok(Math.abs(pmAct.mag - 1.12) < 1e-5, `Unilateral S12=0 device must have |Γ_in|=|S11|=1.12 regardless of Z_L, got ${pmAct.mag}`);
  assert.ok(pmAct.rl < -0.9, `Active |S11|>1 must report negative Return Loss (reflection gain), got ${pmAct.rl}`);

  // Touchstone v2.0 with [Version] 2.0 and [Two-Port Data Order] 12_21
  const ts20 = `[Version] 2.0
# GHz S RI R 50
[Number of Ports] 2
[Two-Port Data Order] 12_21
[Number of Frequencies] 2
[Network Data]
1.0  0.1 0.2   0.02 0.01   3.5 -1.2   0.3 -0.1
2.0  0.2 0.1   0.03 0.02   2.8 -1.5   0.25 -0.2
[Noise Data]
1.0 0.5 0.3 40 5.0
[End]`;
  const p20 = parseTouchstone(ts20);
  assert.ok(p20 && p20.ports === 2 && p20.data.length === 2, 'Touchstone 2.0 must skip [Keyword] tokens and [Noise Data]');
  assert.ok(Math.abs(p20.data[0].s12.re - 0.02) < 1e-9 && Math.abs(p20.data[0].s21.re - 3.5) < 1e-9, 'Touchstone 2.0 12_21 column order must swap S12 and S21 properly');
}

// 27. Constant-Q Lumped Element Frequency Independence & >90° Open Shunt Stub Physical Trajectory
{
  const indQ = { kind: 'L', val: 10, unit: 1e-9, q: 40, esr: 0, srf: 0 };
  const capQ = { kind: 'C', val: 4.7, unit: 1e-12, q: 120, esr: 0, esl: 0 };
  for (const f of [50e6, 500e6, 2.5e9]) {
    const zL = lumpedZ(indQ, f);
    const zC = lumpedZ(capQ, f);
    assert.ok(Math.abs(Math.abs(zL.im) / zL.re - 40) < 1e-9, `Inductor Q must equal 40 at ${f} Hz`);
    assert.ok(Math.abs(Math.abs(zC.im) / zC.re - 120) < 1e-9, `Capacitor Q must equal 120 at ${f} Hz`);
  }

  // Open shunt stub of length 120° starting from 50 Ω:
  // At t=0.5 (60°): y = 1 + j√3 => Γ = -3/7 - j(2√3/7) (capacitive lower half!)
  // At t=1.0 (120°): y = 1 - j√3 => Γ = -3/7 + j(2√3/7) (inductive upper half!)
  const st120 = createComp('openShuntStub'); st120.ztl = 50; st120.val = 120;
  const r120 = evalStep(st120, C.c(0, 0), 1e9, 1e9, 50, 20, null);
  assert.ok(Math.abs(r120.pts[10].im - (-2 * Math.sqrt(3) / 7)) < 1e-12, `120° open shunt stub midpoint (60°) exact Im(Γ) mismatch: ${r120.pts[10].im}`);
  assert.ok(Math.abs(r120.end.im - (2 * Math.sqrt(3) / 7)) < 1e-12, `120° open shunt stub endpoint (120°) exact Im(Γ) mismatch: ${r120.end.im}`);
}

// 28. State Migration (Ports Default & Export Size Presets) + Smith R0 Margin Invariant
{
  resetState();
  assert.equal(state.schemShowPorts, false);
  assert.equal(state.imgExportSize, 'medium', 'Fresh resetState must default imgExportSize to medium');

  // Legacy project/localStorage without schemaVer (v1) with schemShowPorts:false and mobile size
  const legacyPayload = JSON.stringify({
    app: 'RF plotter',
    schemShowPorts: false,
    imgExportSize: 'mobile',
    Z0: 50,
    f0Val: 2.4,
    f0Unit: 1e9,
    circuits: { A: [], B: [] }
  });
  assert.equal(importProjectJSON(legacyPayload).ok, true, 'Legacy JSON import must succeed');
  assert.equal(state.schemShowPorts, false);
  assert.equal(state.schemaVer, 4, 'Migrated state must bump schemaVer to 4');
  assert.equal(state.imgExportSize, 'small', 'Legacy imgExportSize "mobile" must migrate to "small"');

  // Legacy desktop/tablet/wide mapping + explicit schemaVer: 2 keeping user opt-out
  assert.equal(importProjectJSON(JSON.stringify({ schemaVer: 2, schemShowPorts: false, imgExportSize: 'tablet', circuits: { A: [], B: [] } })).ok, true);
  assert.equal(state.schemShowPorts, false, 'schemaVer: 2 must respect explicit user choice schemShowPorts: false');
  assert.equal(state.imgExportSize, 'medium', 'Legacy imgExportSize "tablet" must migrate to "medium"');

  assert.equal(importProjectJSON(JSON.stringify({ schemaVer: 2, imgExportSize: 'wide', circuits: { A: [], B: [] } })).ok, true);
  assert.equal(state.imgExportSize, 'large', 'Legacy imgExportSize "wide" must migrate to "large"');

  // Smith chart R0 margin invariant so outer ±90° angle labels never clip asymmetrically
  for (const [w, h] of [[320, 160], [375, 220], [500, 260], [800, 420], [1200, 600]]) {
    const r0 = computeSmithR0(w, h);
    const minHalf = Math.min(w, h) / 2;
    assert.ok(r0 > 0 && (minHalf - r0) >= 17, `computeSmithR0(${w},${h})=${r0} must leave >=17px margin (got ${minHalf - r0})`);
  }
  resetState();
}

// 29. Unit-Scaled Frequency Steps, Default Value Locks, Z<->Y 180° Pivot, Ongoing Work Guard & Component Icons
{
  resetState();
  switchWorkspace('lab');
  assert.deepEqual(state.locks, { Z0: true, ZS: true, ZL: true }, 'Z0, ZS, ZL must be locked by default');
  assert.equal(state.showZYPivot, false, 'Z<->Y 180° center-flip guides must default to false in Default mode');
  assert.equal(hasOngoingWork(), false, 'Empty workspace must report hasOngoingWork() === false');

  // Unit-aware frequency steps differ sensibly across Hz / kHz / MHz / GHz / THz
  const sHz = defaultF0CfgForUnit(1);
  const sKHz = defaultF0CfgForUnit(1e3);
  const sMHz = defaultF0CfgForUnit(1e6);
  const sGHz = defaultF0CfgForUnit(1e9);
  const sTHz = defaultF0CfgForUnit(1e12);
  assert.ok(sGHz.step < sMHz.step && sMHz.step < sHz.step, 'Default step size must adapt across Hz, MHz, and GHz');
  assert.ok(sKHz.step > sGHz.step && sTHz.step > 0, 'kHz and THz step sizes must be sensible');

  // Z<->Y 180° pivot and appMode roundtrip via project JSON
  state.appMode = 'experiment';
  state.showTraces = true;
  state.showZYPivot = true;
  state.circuits.A.push(createComp('parC'));
  assert.equal(hasOngoingWork(), true, 'Populated circuit must report hasOngoingWork() === true');
  const saved = exportProjectJSON();
  resetState();
  assert.equal(state.showZYPivot, false);
  importProjectJSON(saved);
  assert.equal(state.activeWorkspace, 'lab', 'activeWorkspace must round-trip cleanly');
  assert.equal(state.appMode, 'experiment', 'appMode must round-trip cleanly');
  assert.equal(state.showZYPivot, true, 'showZYPivot must round-trip cleanly');

  // All 16 component types produce valid inline SVG icons in both IEC and ANSI
  const allTypes = [
    'serR', 'serL', 'serC', 'seriesSubgroup', 'parR', 'parL', 'parC', 'shuntSubgroup',
    'seriesTL', 'qwave', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub',
    'transformer', 'touchstone'
  ];
  for (const t of allTypes) {
    const svgIec = buildMiniCompIcon(t, true);
    const svgAnsi = buildMiniCompIcon(t, false);
    assert.ok(svgIec.startsWith('<svg') && svgIec.endsWith('</svg>'), `IEC icon for ${t} must be valid SVG`);
    assert.ok(svgAnsi.startsWith('<svg') && svgAnsi.endsWith('</svg>'), `ANSI icon for ${t} must be valid SVG`);
  }
  resetState();
}

// 30. Full SI Prefix Coverage (Hz..GHz, mΩ..MΩ, pH..H, aF..mF, µm..m, µS..S) & Extreme-Frequency Template Accuracy
{
  assert.equal(fmtFreq(50, 'auto'), '50\u00A0Hz');
  assert.equal(fmtFreq(1.5e12, 'auto'), '1500.0\u00A0GHz');
  assert.equal(fmtFreq(250e9, 'THz'), '250.0\u00A0GHz');
  assert.equal(fmtFreq(1000, 'Hz'), '1000\u00A0Hz');
  assert.equal(fmtFreqSpan(80e9, 120e9, 'auto'), '80–120\u00A0GHz');
  assert.ok(fmtFreqSpan(0.8e12, 1.2e12, 'auto').endsWith('GHz'), 'THz-scale span formats in GHz without THz option');

  // Auto-scaled impedance & admittance prefixes (mΩ..MΩ, µS..S)
  assert.ok(fmtZ({ re: 0.05, im: 0 }).includes('mΩ'), `Expected mΩ scaling, got ${fmtZ({ re: 0.05, im: 0 })}`);
  assert.ok(fmtZ({ re: 25000, im: 0 }).includes('kΩ'), `Expected kΩ scaling, got ${fmtZ({ re: 25000, im: 0 })}`);
  assert.ok(fmtZ({ re: 2.5e6, im: 0 }).includes('MΩ'), `Expected MΩ scaling, got ${fmtZ({ re: 2.5e6, im: 0 })}`);
  assert.ok(fmtImpedance({ re: 10000, im: 0 }, 50, 'gb').includes('µS'), `Expected µS admittance, got ${fmtImpedance({ re: 10000, im: 0 }, 50, 'gb')}`);

  // Touchstone THz option line parsing
  const tsThz = `# THz S RI R 50
0.30  0.10 -0.20  0.85  0.10  0.85  0.10  0.10 -0.20
0.60  0.20 -0.30  0.75  0.05  0.75  0.05  0.20 -0.30`;
  const pThz = parseTouchstone(tsThz);
  assert.ok(pThz && Math.abs(pThz.fMin - 3e11) < 1 && Math.abs(pThz.fMax - 6e11) < 1, 'THz Touchstone parsing failed');

  // Physical µm transmission line length calculation
  const tlUm = createComp('seriesTL');
  tlUm.lenMode = 'phys';
  tlUm.physLen = 500;
  tlUm.physUnit = 'um';
  tlUm.erEff = 1;
  const tpUm = getTLParams(tlUm, 150e9, 150e9); // λ ≈ 2 mm, 500 µm ≈ λ/4 = π/2 rad!
  assert.ok(Math.abs(tpUm.theta - Math.PI / 2) < 1e-2, `Expected 500 µm at 150 GHz to be ~π/2 rad, got ${tpUm.theta}`);

  // Template accuracy across audio/LF (1 kHz) and mmWave (100 GHz) with full SI auto-prefixes
  for (const fTest of [1e3, 100e9]) {
    const lMatch = CIRCUIT_TEMPLATES.find(t => t.id === 'l-match-lp').build(fTest, 50);
    const stT = { ...state, Z0: 50, ZL: lMatch.ZL, ZS: lMatch.ZS, loadMode: 'fixed' };
    const pmT = evalPointMetrics(lMatch.comps, stT, fTest, interpTS);
    assert.ok(pmT.rl > 35, `L-match at ${fTest} Hz expected RL > 35 dB, got ${pmT.rl.toFixed(2)} dB`);
    assert.ok(Math.abs(pmT.s21Db) < 0.01, `L-match at ${fTest} Hz expected ~0 dB IL, got ${pmT.s21Db}`);
  }
}

// 31. Dual Independent Workspaces (Inspect default vs Lab) & Transfer to Lab
{
  resetState();
  assert.equal(state.activeWorkspace, 'inspect', 'Default workspace must be Inspect');
  assert.equal(state.complexityMode, 'basic');
  assert.equal(state.plotLayout, '1');
  assert.equal(state.showMarkers, false);
  assert.equal(state.markers.length, 0, 'Inspect Marker Table must start empty');
  assert.equal(hasAnyCircuitContent(), false, 'Fresh Inspect must have no content');

  // Populate Inspect slot A with 2-port Touchstone (75 Ω ref)
  const ts2 = parseTouchstone(SAMPLE_S2P.replace('R 50', 'R 75'));
  const tsComp = createComp('touchstone');
  tsComp.fileName = 'Filter75.s2p';
  tsComp.tsData = ts2;
  state.circuits.A = [tsComp];
  assert.equal(hasAnyCircuitContent(), true, 'Inspect with loaded file must report hasAnyCircuitContent() === true');

  // Transfer Inspect slot A to Lab
  const xfer = transferCircuitToLab('A');
  assert.ok(xfer && xfer.destKey === 'A', 'Transfer into empty Lab must target Circuit A');

  // Switch to Lab -> verify unified default 3-plot layout & transferred component + auto-configured Z0 = 75 Ω
  assert.equal(switchWorkspace('lab'), true);
  assert.equal(state.activeWorkspace, 'lab');
  assert.equal(state.plotLayout, '1');
  assert.equal(state.plotSlots[0].param, 'S11');
  assert.equal(state.Z0, 75, 'Transferring into empty Lab must inherit Touchstone rRef (75 Ω)');
  assert.equal(getComps('A').length, 1);
  assert.equal(getComps('A')[0].fileName, 'Filter75.s2p');

  // Add a series inductor in Lab, switch back to Inspect -> Inspect must remain untouched!
  getComps('A').push(createComp('serL'));
  assert.equal(getComps('A').length, 2);
  switchWorkspace('inspect');
  assert.equal(state.plotLayout, '1');
  assert.equal(getComps('A').length, 1, 'Inspect Touchstone untouched by Lab edits');

  // Switch back to Lab -> Lab edits preserved!
  switchWorkspace('lab');
  assert.equal(getComps('A').length, 2, 'Lab circuit preserved across switch');
  resetState();
}

// 32. Multi-Circuit Comparison (Up to 12 Circuits A..L + Clone + Delete + Multi-Overlay)
{
  resetState();
  switchWorkspace('lab');
  state.compareMode = true;
  state.circuits.A.push(createComp('serL'));

  const added = [];
  for (let i = 0; i < 11; i++) {
    const k = addCircuit();
    assert.ok(k, `Should be able to add circuit #${i + 2}`);
    added.push(k);
    state.circuits[k].push(createComp('parC'));
  }
  assert.equal(getCircuitKeys().length, 12, 'Should support 12 simultaneous circuits (A..L)');
  assert.equal(addCircuit(), null, '13th circuit must be rejected cleanly');

  const scAll = getSlotComps({ source: 'active' });
  assert.equal(scAll.overlays.length, 11, 'Active slot should expose all 11 visible overlay circuits');

  // Hide one overlay circuit -> overlays count drops to 10
  getCircuitMeta('C').visible = false;
  assert.equal(getSlotComps({ source: 'active' }).overlays.length, 10);

  // Delete circuit L -> clone A into freed slot L
  deleteCircuit('L');
  assert.equal(getCircuitKeys().length, 11);
  const clonedKey = cloneCircuit('A');
  assert.equal(clonedKey, 'L');
  assert.equal(getComps('L').length, 1);
  assert.notEqual(getComps('L')[0].id, getComps('A')[0].id, 'Cloned component must have a fresh ID');
  resetState();
}

// 33. 3-Option Reset (resetDataOnly vs resetLayoutOnly vs resetState), Template SVG Previews & Subgroup Conversion
{
  resetState();
  switchWorkspace('lab');
  state.plotLayout = '2';
  state.complexityMode = 'advanced';
  state.fsTitle = 'My Filter';
  state.circuits.A.push(createComp('serL'));

  // resetDataOnly clears circuit data & headings, KEEPS layout & complexityMode!
  resetDataOnly();
  assert.equal(getComps('A').length, 0, 'resetDataOnly must clear circuits');
  assert.equal(state.fsTitle, '', 'resetDataOnly must clear headings');
  assert.equal(state.plotLayout, '2', 'resetDataOnly must preserve plotLayout');
  assert.equal(state.complexityMode, 'advanced', 'resetDataOnly must preserve complexityMode');

  // resetLayoutOnly resets plotLayout & paneSizes, KEEPS circuit data & headings!
  state.fsTitle = 'Keep Me';
  state.circuits.A.push(createComp('parC'));
  state.paneSizes = { markerH: 200, schemH: 150, plotColSplit: 35, plotRowSplit: 60 };
  resetLayoutOnly();
  assert.equal(state.plotLayout, '1', 'resetLayoutOnly must restore unified Standard 3-plot layout');
  assert.equal(state.paneSizes.markerH, null, 'resetLayoutOnly must clear custom paneSizes');
  assert.equal(state.paneSizes.plotColSplit, null, 'resetLayoutOnly must clear plotColSplit');
  assert.equal(getComps('A').length, 1, 'resetLayoutOnly must preserve circuits');
  assert.equal(state.fsTitle, 'Keep Me', 'resetLayoutOnly must preserve headings');

  // Subgroup mount conversion via convertCompType preserves selectedElemId & elements
  const sg = createComp('seriesSubgroup');
  sg.selectedElemId = sg.elements[1].id;
  const sgShunt = convertCompType(sg, 'shuntSubgroup');
  assert.equal(sgShunt.type, 'subgroup');
  assert.equal(sgShunt.mount, 'shunt');
  assert.equal(sgShunt.selectedElemId, sg.elements[1].id, 'convertCompType must preserve selectedElemId between subgroup mounts');

  // All 18 templates generate valid mini topology SVG previews in IEC & ANSI
  for (const tpl of CIRCUIT_TEMPLATES) {
    const svgI = buildTemplatePreviewSVG(tpl.id, true);
    const svgA = buildTemplatePreviewSVG(tpl.id, false);
    assert.ok(svgI.startsWith('<svg') && svgI.endsWith('</svg>'), `Template preview IEC SVG invalid for ${tpl.id}`);
    assert.ok(svgA.startsWith('<svg') && svgA.endsWith('</svg>'), `Template preview ANSI SVG invalid for ${tpl.id}`);
  }

  // Mini Inspect ladder SVG works for both 1-port (.s1p) and 2-port (.s2p)
  const c1p = createComp('touchstone');
  c1p.tsData = parseTouchstone(SAMPLE_ANTENNA_S1P);
  const c2p = createComp('touchstone');
  c2p.tsData = parseTouchstone(SAMPLE_S2P);
  const l1 = buildMiniInspectLadderSVG(c1p, '#6fa8e8');
  const l2 = buildMiniInspectLadderSVG(c2p, '#4fc4ad');
  assert.ok(l1.startsWith('<svg') && l1.includes('S1P'), 'Mini Inspect 1-port ladder SVG invalid');
  assert.ok(l2.startsWith('<svg') && l2.includes('S2P') && l2.includes('P2'), 'Mini Inspect 2-port ladder SVG invalid');

  resetState();
}

// 34. Defaults (Re+jIm, RL=20 dB), Non-Restrictive Mode Preset Memory & Alphabetical Re-Lettered Circuit Reordering
{
  resetState();
  assert.equal(state.s11Format, 'ri', 'Default S11/Γ format must be Re+jIm (ri)');
  assert.equal(state.targets.matchVal, 20, 'Default RL target must be 20 dB');
  assert.equal(CIRCUIT_KEYS.length, 12, 'CIRCUIT_KEYS must support 12 circuits (A..L)');

  // Mode switching remembers per-mode view settings without touching circuit components
  switchWorkspace('lab');
  state.circuits.A.push(createComp('serL'));
  state.plotLayout = '2';
  state.gridDensity = 'normal';
  assert.equal(switchMode('advanced'), true);
  assert.equal(state.complexityMode, 'advanced');
  assert.equal(state.gridDensity, 'fine', 'Advanced mode default must enable fine grid');
  assert.equal(state.showZYPivot, true, 'Advanced mode default must enable Z<->Y 180° guides');
  assert.equal(getComps('A').length, 1, 'Switching modes must never alter circuit data');

  // Customize Advanced mode and switch to Basic, then back to Standard and Advanced
  state.plotLayout = '4';
  assert.equal(switchMode('basic'), true);
  assert.equal(state.plotLayout, '2', 'Basic mode must restore previous tweak');
  assert.equal(switchMode('standard'), true);
  assert.equal(state.plotLayout, '3', 'Standard mode default 3-plot layout');
  assert.equal(switchMode('advanced'), true);
  assert.equal(state.plotLayout, '4', 'Advanced mode must restore previous 4-plot tweak');

  // Reorder circuits -> always re-lettered alphabetically (A, B, C) while moving circuit payloads & labels!
  getCircuitMeta('A').label = 'OrigA';
  addCircuit(); // B
  getCircuitMeta('B').label = 'OrigB';
  addCircuit(); // C
  getCircuitMeta('C').label = 'OrigC';
  assert.deepEqual(getCircuitKeys(), ['A', 'B', 'C']);
  assert.equal(reorderCircuitOrder('C', 'A'), true);
  assert.deepEqual(getCircuitKeys(), ['A', 'B', 'C'], 'Reordered circuits must remain alphabetically lettered A, B, C');
  assert.equal(getCircuitMeta('A').label, 'OrigC', 'Moved circuit C must now reside at slot A');
  assert.equal(getCircuitMeta('B').label, 'OrigA', 'Previous slot A must shift to slot B');
  assert.equal(getCircuitMeta('C').label, 'OrigB', 'Previous slot B must shift to slot C');
  resetState();
}

// 35. Flip .s2p (P1↔P2), Per-Circuit Port Impedances, Circuit Wire Probing, Unified Mode Layouts & Single-Step Undo Isolation
{
  resetState();

  // 35a. Asymmetric 2-port .s2p Flip (S11 <-> S22, S21 <-> S12)
  const asymS2pRaw = `# GHz S RI R 50
1.0  0.15 0.25   0.70 -0.20   0.30 0.10   -0.40 0.12
2.0  0.20 0.10   0.60 -0.30   0.25 0.05   -0.35 0.22`;
  const parsedAsym = parseTouchstone(asymS2pRaw);
  const tsC = createComp('touchstone');
  tsC.tsData = parsedAsym;
  tsC.flipped = false;
  const st50 = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, loadMode: 'fixed' };
  const spNorm = calcPortS2P([tsC], st50, 1e9, interpTS);
  tsC.flipped = true;
  const spFlip = calcPortS2P([tsC], st50, 1e9, interpTS);
  assert.ok(C.abs(C.sub(spFlip.s11, spNorm.s22)) < 1e-9, 'Flipped .s2p S11 must equal original S22');
  assert.ok(C.abs(C.sub(spFlip.s22, spNorm.s11)) < 1e-9, 'Flipped .s2p S22 must equal original S11');
  assert.ok(C.abs(C.sub(spFlip.s21, spNorm.s12)) < 1e-9, 'Flipped .s2p S21 must equal original S12');
  assert.ok(C.abs(C.sub(spFlip.s12, spNorm.s21)) < 1e-9, 'Flipped .s2p S12 must equal original S21');

  // 35b. Per-Circuit Port Impedances (independent across A & B, cloned, and preserved across alphabetical reorder)
  switchWorkspace('lab');
  state.ZL = { re: 100, im: -25 };
  state.ZS = { re: 35, im: 10 };
  syncActivePortsToCircuit();
  const keyB = cloneCircuit('A');
  assert.equal(keyB, 'B');
  setActiveCircuit('B');
  assert.equal(state.ZL.re, 100, 'Cloned circuit B must inherit ZL.re from A');
  assert.equal(state.ZS.re, 35, 'Cloned circuit B must inherit ZS.re from A');
  state.ZL = { re: 20, im: 15 };
  syncActivePortsToCircuit();
  setActiveCircuit('A');
  assert.equal(state.ZL.re, 100, 'Editing circuit B ports must not affect circuit A');
  assert.equal(getCircuitPortState('B').ZL.re, 20, 'getCircuitPortState(B) must return independent B port impedance');
  reorderCircuitOrder('B', 'A');
  assert.equal(getCircuitPortState('A').ZL.re, 20, 'Reordering B before A must move B ports into slot A');
  assert.equal(getCircuitPortState('B').ZL.re, 100, 'Previous slot A ports must shift into slot B');

  // 35c. Circuit Probing (computeNet.wireNodes intermediate complex impedance)
  resetState();
  switchWorkspace('lab');
  state.Z0 = 50;
  state.ZL = { re: 50, im: 0 };
  state.ZS = { re: 50, im: 0 };
  syncActivePortsToCircuit();
  const sR = createComp('serR'); sR.val = 25; sR.unit = 1;
  const sL = createComp('serL'); sL.val = 10; sL.unit = 1e-9; // j * 2*pi*1e9*10e-9 = j 62.8319 Ω
  const netProbe = computeNet([sR, sL], state, 1e9, 16, interpTS);
  assert.equal(netProbe.wireNodes.length, 3, '2 components must yield 3 wire nodes (load, middle, input)');
  assert.ok(Math.abs(netProbe.wireNodes[0].Z.re - 50) < 1e-6 && Math.abs(netProbe.wireNodes[0].Z.im) < 1e-6, 'Node 0 must equal ZL = 50 Ω');
  assert.ok(Math.abs(netProbe.wireNodes[1].Z.re - 75) < 1e-6 && Math.abs(netProbe.wireNodes[1].Z.im) < 1e-6, 'Middle probe node after 25 Ω series R must be 75 + j0 Ω');
  const expectedX = 2 * Math.PI * 1e9 * 10e-9;
  assert.ok(Math.abs(netProbe.wireNodes[2].Z.re - 75) < 1e-4 && Math.abs(netProbe.wireNodes[2].Z.im - expectedX) < 1e-3, 'Input node must be 75 + jωL');

  // 35d. Unified Mode Default Plot Layouts across BOTH Inspect and Lab
  resetState();
  for (const ws of ['inspect', 'lab']) {
    switchWorkspace(ws);
    switchMode('standard');
    assert.equal(state.plotLayout, '3', `${ws} Standard must default to 3 plots`);
    assert.equal(state.plotSlots[0].param, 'S11');
    assert.equal(state.plotSlots[1].param, 'S22');
    assert.equal(state.plotSlots[2].rectMetric, 's21');
    switchMode('basic');
    assert.equal(state.plotLayout, '1', `${ws} Basic must default to 1 Smith chart`);
    assert.equal(state.plotSlots[0].kind, 'smith');
    switchMode('advanced');
    assert.equal(state.plotLayout, '5', `${ws} Advanced must default to 5 plots`);
    switchMode('standard');
  }

  // 35e. Single-step Undo isolation (eye toggle + value change -> 1x undo reverts ONLY value change!)
  resetState();
  hist.past = [];
  hist.future = [];
  switchWorkspace('lab');
  const cUndo = createComp('serR'); cUndo.val = 10;
  state.circuits.A = [cUndo];
  state.compareMode = true;
  state.showBothCompare = true;
  pushHistory(true);

  state.showBothCompare = false;
  pushHistory(true);

  state.circuits.A[0].val = 42;
  pushHistory(true);

  assert.equal(undoState(), true, 'First undo must succeed');
  assert.equal(state.circuits.A[0].val, 10, 'First undo must revert component value back to 10');
  assert.equal(state.showBothCompare, false, 'First undo must NOT revert the earlier overlay eye toggle!');

  assert.equal(undoState(), true, 'Second undo must succeed');
  assert.equal(state.showBothCompare, true, 'Second undo must revert the overlay eye toggle');
  resetState();
}

// 36. Complex Port Architecture Audit — All 7 Mathematical Invariants (< 1e-12) + Unilateral S2P + .s1p Source
{
  const abs2 = z => z.re * z.re + z.im * z.im;
  resetState();
  switchWorkspace('lab');
  const f0 = 1e9;
  const w0 = 2 * Math.PI * f0;
  state.f0Val = 1.0;
  state.f0Unit = 1e9;
  state.Z0 = 50;

  // Build reusable 2-element lossless LC network (shunt C at load, series L toward source)
  const c1 = createComp('parC'); c1.val = 3.183098861837907; c1.unit = 1e-12; // B = +0.02 S (X = -50 Ω)
  const l1 = createComp('serL'); l1.val = 7.957747154594767; l1.unit = 1e-9;  // X = +50 Ω
  const lcNet = [c1, l1];

  // 36a. Real-Port Baseline (Z_S = Z_L = 50 Ω => ||S_p - S_0||_inf < 1e-12)
  state.ZS = { re: 50, im: 0 };
  state.ZL = { re: 50, im: 0 };
  const pReal = calcPortS2P(lcNet, state, f0, interpTS);
  const s0Real = cascadeS2P(lcNet, state, f0, interpTS);
  for (const k of ['s11', 's12', 's21', 's22']) {
    assert.ok(C.abs(C.sub(pReal[k], s0Real[k])) < 1e-12, `36a real-port baseline ${k} diff`);
  }

  // 36b. Mode 1 — Complex Load Only (Z_S = 50 Ω, Z_L = 20 - j35 Ω)
  state.ZS = { re: 50, im: 0 };
  state.ZL = { re: 20, im: -35 };
  const pM1 = calcPortS2P(lcNet, state, f0, interpTS);
  const netM1 = computeNet(lcNet, state, f0, 8, interpTS);
  assert.ok(C.abs(C.sub(pM1.s11, netM1.gammaIn)) < 1e-12, '36b Mode 1: S_p11 must equal real-Z0 Gamma_in');
  const m1Circ = calcMismatchCircle(state.ZS, 50, 0.316227766);
  assert.ok(C.abs(m1Circ.center) < 1e-12 && Math.abs(m1Circ.radius - 0.316227766) < 1e-12, '36b Mode 1: S11 mismatch circle must be origin-centered');
  assert.ok(Math.abs(C.abs(pM1.s22) - C.abs(pM1.s11)) < 1e-12, '36b Mode 1 lossless: |S_p22| == |S_p11|');
  assert.ok(Math.abs(abs2(pM1.s11) + abs2(pM1.s21) - 1) < 1e-12, '36b Mode 1 lossless: |S_p11|^2 + |S_p21|^2 == 1');

  // 36c. Mode 2 — Complex Source Only (Z_S = 25 + j30 Ω, Z_L = 50 Ω)
  // Exact L-match from Z_L = 50 Ω to Z_in = Z_S* = 25 - j30 Ω:
  // Step 1: Shunt C across 50 Ω to reach Re(Z) = 25 Ω => B = +1/50 S => Z1 = 25 - j25 Ω
  // Step 2: Series C of -j5 Ω => Z_in = 25 - j30 Ω = Z_S*!
  state.ZS = { re: 25, im: 30 };
  state.ZL = { re: 50, im: 0 };
  const m2ShuntC = createComp('parC'); m2ShuntC.val = (1 / (50 * w0)) * 1e12; m2ShuntC.unit = 1e-12;
  const m2SerC = createComp('serC'); m2SerC.val = (1 / (5 * w0)) * 1e12; m2SerC.unit = 1e-12;
  const m2Comps = [m2ShuntC, m2SerC];
  const pM2 = calcPortS2P(m2Comps, state, f0, interpTS);
  const gOutM2 = computeOutputRefl(m2Comps, state, f0, interpTS);
  assert.ok(C.abs(C.sub(pM2.s22, gOutM2)) < 1e-12, '36c Mode 2: S_p22 must equal real-Z0 Gamma_out');
  assert.ok(C.abs(pM2.s11) < 1e-12 && C.abs(pM2.s22) < 1e-12, `36c Mode 2 match must zero S_p11 & S_p22, got ${C.abs(pM2.s11)}, ${C.abs(pM2.s22)}`);
  assert.ok(Math.abs(C.abs(pM2.s21) - 1) < 1e-12, '36c Mode 2 lossless match must yield |S_p21| = 1');
  // Forward Source -> Load trajectory (computeNetReverse) must transform Z_S -> 50 + j0 Ω!
  const revM2 = computeNetReverse(m2Comps, state, f0, 16, interpTS);
  const zOutRev = gToZ(revM2.gammaOut, 50);
  assert.ok(Math.abs(zOutRev.re - 50) < 1e-9 && Math.abs(zOutRev.im) < 1e-9, `36c Mode 2 computeNetReverse must land at 50+j0, got ${JSON.stringify(zOutRev)}`);

  // 36d. Mode 3 — Both Complex (Z_S = 20 + j15 Ω, Z_L = 80 - j45 Ω)
  state.ZS = { re: 20, im: 15 };
  state.ZL = { re: 80, im: -45 };
  // (i) Ideal Thru (0 components): exact closed-form Kurokawa check
  const pThru = calcPortS2P([], state, f0, interpTS);
  const zSum = C.add(state.ZS, state.ZL);
  const expThru11 = C.div(C.sub(state.ZL, C.conj(state.ZS)), zSum);
  const expThru22 = C.div(C.sub(state.ZS, C.conj(state.ZL)), zSum);
  const expThru21 = C.div(C.c(2 * Math.sqrt(state.ZS.re * state.ZL.re), 0), zSum);
  assert.ok(C.abs(C.sub(pThru.s11, expThru11)) < 1e-12, '36d(i) Thru S_p11 exact');
  assert.ok(C.abs(C.sub(pThru.s22, expThru22)) < 1e-12, '36d(i) Thru S_p22 exact');
  assert.ok(C.abs(C.sub(pThru.s21, expThru21)) < 1e-12 && C.abs(C.sub(pThru.s12, expThru21)) < 1e-12, '36d(i) Thru S_p21/S_p12 exact');

  // (ii) Lossless 2-element LC: Unitarity S_p^H S_p = I and Reciprocity S_p12 = S_p21
  const pM3Lossless = calcPortS2P(lcNet, state, f0, interpTS);
  assert.ok(C.abs(C.sub(pM3Lossless.s12, pM3Lossless.s21)) < 1e-12, '36d(ii) Lossless reciprocity');
  const u11 = abs2(pM3Lossless.s11) + abs2(pM3Lossless.s21);
  const u22 = abs2(pM3Lossless.s12) + abs2(pM3Lossless.s22);
  const u12 = C.add(C.mul(C.conj(pM3Lossless.s11), pM3Lossless.s12), C.mul(C.conj(pM3Lossless.s21), pM3Lossless.s22));
  assert.ok(Math.abs(u11 - 1) < 1e-12 && Math.abs(u22 - 1) < 1e-12 && C.abs(u12) < 1e-12, `36d(ii) Lossless unitarity failed: u11=${u11}, u22=${u22}, |u12|=${C.abs(u12)}`);

  // (iii) Lossy network: |S_p11| != |S_p22|, reciprocal, passive (I - S_p^H S_p > 0), exact transducer power gain |S_p21|^2 = P_L / P_avs
  const rLoss = createComp('serR'); rLoss.val = 15; rLoss.unit = 1;
  const shL = createComp('parL'); shL.val = 12; shL.unit = 1e-9;
  const srC = createComp('serC'); srC.val = 4; srC.unit = 1e-12;
  const lossyComps = [shL, rLoss, srC]; // Load -> shL -> rLoss -> srC -> Source
  const pM3Lossy = calcPortS2P(lossyComps, state, f0, interpTS);
  assert.ok(Math.abs(C.abs(pM3Lossy.s11) - C.abs(pM3Lossy.s22)) > 1e-3, '36d(iii) Lossy network must allow |S_p11| != |S_p22|');
  assert.ok(C.abs(C.sub(pM3Lossy.s12, pM3Lossy.s21)) < 1e-12, '36d(iii) Lossy reciprocal');
  const p11 = 1 - abs2(pM3Lossy.s11) - abs2(pM3Lossy.s21);
  const p22 = 1 - abs2(pM3Lossy.s12) - abs2(pM3Lossy.s22);
  const p12 = C.neg(C.add(C.mul(C.conj(pM3Lossy.s11), pM3Lossy.s12), C.mul(C.conj(pM3Lossy.s21), pM3Lossy.s22)));
  const detH = p11 * p22 - abs2(p12);
  assert.ok(p11 > 0 && p22 > 0 && detH > 0, `36d(iii) Passivity matrix I - S^H S must be positive definite: p11=${p11}, p22=${p22}, det=${detH}`);
  // Independent nodal transducer power gain verification: Vs = 1 V in series with Z_S
  const zC = C.c(0, -1 / (w0 * 4e-12));
  const zSh = C.c(0, w0 * 12e-9);
  const zParLoad = C.div(C.mul(zSh, state.ZL), C.add(zSh, state.ZL));
  const zTotalIn = C.add(C.add(zC, C.c(15, 0)), zParLoad);
  const iIn = C.div(C.c(1, 0), C.add(state.ZS, zTotalIn));
  const vLoad = C.mul(iIn, zParLoad);
  const iLoad = C.div(vLoad, state.ZL);
  const pLoad = 0.5 * abs2(iLoad) * state.ZL.re;
  const pAvs = 1 / (8 * state.ZS.re);
  const gtExact = pLoad / pAvs;
  assert.ok(Math.abs(abs2(pM3Lossy.s21) - gtExact) < 1e-12, `36d(iii) Transducer power gain |S_p21|^2=${abs2(pM3Lossy.s21)} vs nodal Gt=${gtExact}`);

  // (iv) Singularity-free unilateral (S12 = 0) and isolated (S21 = 0) 2-port Touchstones under Both Complex ports
  const unilatTxt = `# GHz S RI R 50\n1.0 0.2 -0.1 1.5 0.3 0.0 0.0 -0.15 0.25\n2.0 0.2 -0.1 1.5 0.3 0.0 0.0 -0.15 0.25`;
  const isoTxt = `# GHz S RI R 50\n1.0 0.3 0.1 0.0 0.0 0.0 0.0 0.4 -0.2\n2.0 0.3 0.1 0.0 0.0 0.0 0.0 0.4 -0.2`;
  for (const [label, txt] of [['unilateral S12=0', unilatTxt], ['isolated S21=0', isoTxt]]) {
    const tc = createComp('touchstone');
    tc.tsData = parseTouchstone(txt);
    const pU = calcPortS2P([c1, tc, l1], state, f0, interpTS);
    for (const k of ['s11', 's12', 's21', 's22']) {
      assert.ok(Number.isFinite(pU[k].re) && Number.isFinite(pU[k].im), `36d(iv) ${label} ${k} must be finite`);
    }
    assert.ok(C.abs(pU.s12) < 1e-12, `36d(iv) ${label} must preserve S12 = 0`);
  }

  // 36e. Passivity Boundary: Purely reactive Z = jX against complex Z_0 = 30 + j45 => |Gamma_p| = 1
  const stPass = { ...state, ZS: { re: 30, im: 45 }, sourceMode: 'fixed', sourceS1P: null };
  for (const x of [-45, 0, -100, 45, 250, -1e5, 1e5]) {
    const gp = calcRefl({ re: 0, im: x }, stPass, f0, interpTS);
    assert.ok(Math.abs(C.abs(gp) - 1) < 1e-11, `36e reactive load j${x} must give |Gamma_p|=1, got ${C.abs(gp)}`);
  }
  // Safe reactive port guard in renormS2P (R_S = 0 or R_L = 0 must never produce NaN)
  const spReact = renormS2P(s0Real, 50, { re: 0, im: 25 }, { re: 50, im: 0 });
  assert.ok(Number.isFinite(spReact.s11.re) && Number.isFinite(spReact.s22.re), '36e renormS2P reactive port guard');

  // 36f. Mismatch Circle Alignment across Modes 1, 2, 3 (16 boundary samples, < 1e-12)
  for (const Zport of [{ re: 50, im: 0 }, { re: 20, im: 35 }, { re: 80, im: -45 }]) {
    for (const rho of [0.1, 0.316227766, 0.5]) {
      const circ = calcMismatchCircle(Zport, 50, rho);
      for (let k = 0; k < 16; k++) {
        const ang = (2 * Math.PI * k) / 16;
        const gc = C.c(circ.center.re + circ.radius * Math.cos(ang), circ.center.im + circ.radius * Math.sin(ang));
        const Zpt = gToZ(gc, 50);
        const gp = C.div(C.sub(Zpt, C.conj(Zport)), C.add(Zpt, Zport));
        assert.ok(Math.abs(C.abs(gp) - rho) < 1e-12, `36f mismatch circle point mismatch: |gp|=${C.abs(gp)} vs rho=${rho}`);
      }
    }
  }

  // 36g. Touchstone .s2p Export Integrity across Modes 1, 2, 3 (always exports real-Z0 S_0, NEVER complex S_p)
  const portCases = [
    { name: 'Mode 1', ZS: { re: 50, im: 0 }, ZL: { re: 20, im: -35 } },
    { name: 'Mode 2', ZS: { re: 25, im: 30 }, ZL: { re: 50, im: 0 } },
    { name: 'Mode 3', ZS: { re: 20, im: 15 }, ZL: { re: 80, im: -45 } }
  ];
  for (const pc of portCases) {
    state.ZS = { ...pc.ZS };
    state.ZL = { ...pc.ZL };
    const expTxt = buildS2PText(lcNet, state, 500, 1500, 11, 'RI');
    const reImp = parseTouchstone(expTxt);
    const sAtF0 = interpTS(reImp, f0);
    for (const k of ['s11', 's12', 's21', 's22']) {
      assert.ok(C.abs(C.sub(sAtF0[k], s0Real[k])) < 1e-4, `36g ${pc.name} .s2p export ${k} must match real-Z0 S_0`);
    }
    const pCpx = calcPortS2P(lcNet, state, f0, interpTS);
    const diffFromSp = Math.max(
      C.abs(C.sub(sAtF0.s11, pCpx.s11)),
      C.abs(C.sub(sAtF0.s22, pCpx.s22))
    );
    assert.ok(diffFromSp > 0.05, `36g ${pc.name} .s2p export must NOT write complex-normalized S_p`);
  }

  // 36h. Frequency-Dependent .s1p Source Z_S(f) & Per-Circuit Isolation
  resetState();
  switchWorkspace('lab');
  state.Z0 = 50;
  state.f0Val = 1.0;
  state.f0Unit = 1e9;
  const parsedSrcS1P = parseTouchstone(SAMPLE_ANTENNA_S1P);
  state.sourceMode = 's1p';
  state.sourceS1P = { fileName: 'Sample_Source.s1p', tsData: parsedSrcS1P };
  syncActivePortsToCircuit();
  const zS1 = getSourceZ(state, 900e6, interpTS);
  const zS2 = getSourceZ(state, 1100e6, interpTS);
  assert.ok(Math.hypot(zS1.re - zS2.re, zS1.im - zS2.im) > 0.5, '36h .s1p source Z_S(f) must vary with frequency');
  assert.equal(isKurokawa(state, 900e6, interpTS), true, '36h .s1p source must activate Kurokawa mode');
  const pmSrc = evalPointMetrics([], state, 1000e6, interpTS);
  const expS11 = calcRefl(state.ZL, state, 1000e6, interpTS);
  assert.ok(C.abs(C.sub(pmSrc.rf, expS11)) < 1e-12, '36h evalPointMetrics must match .s1p source Kurokawa S11');

  // Circuit B stays isolated with Fixed 50 Ω source
  addCircuit('FixedSrc', []);
  setActiveCircuit('B');
  assert.equal(state.sourceMode, 'fixed', '36h Circuit B must default to fixed sourceMode');
  assert.equal(state.sourceS1P, null, '36h Circuit B must have null sourceS1P');
  setActiveCircuit('A');
  assert.equal(state.sourceMode, 's1p', '36h switching back to A must restore s1p sourceMode');
  assert.equal(state.sourceS1P.fileName, 'Sample_Source.s1p', '36h switching back to A must restore sourceS1P');

  resetState();
}


// 37. Step-Matched Decimal Precision, Clone Ports Only, Side-by-Side Compare & Reference Target
{
  assert.equal(fmtStepVal(2, 0.1), '2.0');
  assert.equal(fmtStepVal(2, 0.01), '2.00');
  assert.equal(fmtStepVal(50, 1), '50');

  resetState();
  switchWorkspace('lab');
  state.ZS = { re: 35, im: 12 };
  state.ZL = { re: 75, im: -18 };
  syncActivePortsToCircuit();
  state.circuits.A.push(createComp('serL'));

  const kP = cloneCircuitPorts('A');
  assert.equal(kP, 'B');
  setActiveCircuit('B');
  assert.equal(getComps('B').length, 0, 'cloneCircuitPorts must create empty component list');
  assert.equal(state.ZS.re, 35, 'cloneCircuitPorts must copy ZS');
  assert.equal(state.ZL.im, -18, 'cloneCircuitPorts must copy ZL');

  state.compareViewMode = 'side';
  state.uiTheme = 'light';
  state.targets.refEnabled = true;
  state.targets.refRe = 75;
  state.targets.refIm = -20;
  getCircuitMeta('A').locked = true;
  getCircuitMeta('A').deltaMode = true;
  const json = exportProjectJSON();
  resetState();
  assert.equal(state.uiTheme, 'dark', 'Default uiTheme must be dark');
  assert.equal(importProjectJSON(json).ok, true);
  assert.equal(state.compareViewMode, 'side', 'compareViewMode must round-trip in project JSON');
  assert.equal(state.uiTheme, 'light', 'uiTheme must round-trip in project JSON');
  assert.equal(state.targets.refEnabled, true, 'targets.refEnabled must round-trip');
  assert.equal(state.targets.refRe, 75, 'targets.refRe must round-trip');
  assert.equal(state.targets.refIm, -20, 'targets.refIm must round-trip');
  assert.equal(getCircuitMeta('A').locked, true, 'circuit locked state must round-trip');
  assert.equal(getCircuitMeta('A').deltaMode, true, 'circuit deltaMode must round-trip');
  resetState();
}


// 38. UI Mode (Mobile/Desktop/Advanced), Advanced-Only Parasitics Preservation, & Inspect->Lab Cap
{
  resetState();
  switchWorkspace('lab');
  const cL = createComp('serL');
  cL.val = 10; cL.unit = 1e-9; cL.q = 15; cL.esr = 5;
  state.circuits.A = [cL];

  // With parasitics active (Advanced), input resistance is > 50 + 5 Ω
  state._ignoreParasitics = false;
  const pmAdv = evalPointMetrics(state.circuits.A, state, 1e9, interpTS);
  assert.ok(pmAdv.Zin.re > 55, `Advanced mode must include ESR + Q loss (got Re=${pmAdv.Zin.re})`);

  // In Mobile/Desktop (_ignoreParasitics = true), parasitics are ignored but preserved on component
  state._ignoreParasitics = true;
  const pmMob = evalPointMetrics(state.circuits.A, state, 1e9, interpTS);
  assert.ok(Math.abs(pmMob.Zin.re - 50) < 1e-6, `Non-Advanced mode must ignore parasitics (got Re=${pmMob.Zin.re})`);
  assert.equal(cL.q, 15, 'Component Q must remain preserved on the component');
  assert.equal(cL.esr, 5, 'Component ESR must remain preserved on the component');
  state._ignoreParasitics = false;

  // transferCircuitToLab respects maxCircuits = 3 cap
  resetState();
  const tsParsed = parseTouchstone(SAMPLE_S2P);
  const mkTs = (nm) => { const c = createComp('touchstone'); c.fileName = nm; c.tsData = tsParsed; return c; };
  state.circuits.A = [mkTs('f1.s2p')];
  for (let i = 0; i < 5; i++) transferCircuitToLab('A', null, 3);
  switchWorkspace('lab');
  assert.equal(getCircuitKeys().length, 3, 'transferCircuitToLab must respect maxCircuits = 3 cap');

  state.uiMode = 'advanced';
  const js = exportProjectJSON({ presetOnly: true });
  resetState();
  assert.equal(importProjectJSON(js).ok, true);
  assert.equal(state.uiMode, 'advanced', 'uiMode must round-trip in layout preset JSON');
  resetState();
}

// 39. SmithLab Branding, Strict Touchstone Upload Validation & Classic Filter Templates
{
  resetState();
  const jsObj = JSON.parse(exportProjectJSON());
  assert.equal(jsObj.app, 'SmithLab', 'Project JSON export app name must be SmithLab');

  // Legacy 'RF plotter' project file still imports seamlessly
  const legacyJson = JSON.stringify({ app: 'RF plotter', version: '0.1', data: jsObj.data });
  assert.equal(importProjectJSON(legacyJson).ok, true, 'Legacy RF plotter JSON must still import');

  // Strict Touchstone file validation
  assert.equal(parseTouchstoneFile('ant.s1p', SAMPLE_ANTENNA_S1P).ok, true, 'Valid .s1p accepted');
  assert.equal(parseTouchstoneFile('dut.S2P', SAMPLE_S2P).ok, true, 'Valid uppercase .S2P accepted');
  const rCsv = parseTouchstoneFile('data.csv', '100,0.5,0.0\n200,0.4,0.1');
  assert.equal(rCsv.ok, false);
  assert.ok(rCsv.error.includes('SnP'), 'Invalid file error must mention SnP');

  const s3pTxt = '# GHz S RI R 50\n1.0 0.1 0 0.2 0 0.3 0\n 0.2 0 0.15 0 0.35 0\n 0.3 0 0.35 0 0.25 0';
  const rS3p = parseTouchstoneFile('three.s3p', s3pTxt);
  assert.equal(rS3p.ok, true, '.s3p extension must now be accepted');
  assert.equal(rS3p.parsed.rawPorts, 3, '.s3p must report rawPorts === 3');
  assert.equal(rS3p.parsed.ports, 2, 'default extraction must be 2-port');
  const s3p23 = extractTouchstonePortPair(rS3p.parsed, 2, 3);
  assert.ok(s3p23 && Math.abs(s3p23.data[0].s11.re - 0.15) < 1e-12 && Math.abs(s3p23.data[0].s22.re - 0.25) < 1e-12 && Math.abs(s3p23.data[0].s21.re - 0.35) < 1e-12, 'extractTouchstonePortPair(2,3) must extract S22/S33/S32');
  const s3p1p = extractTouchstonePortPair(rS3p.parsed, 3, 0);
  assert.ok(s3p1p && s3p1p.ports === 1 && Math.abs(s3p1p.data[0].s11.re - 0.25) < 1e-12, 'extractTouchstonePortPair(3,0) must extract 1-port S33');

  const s4pWrapped = '# GHz S RI R 50\n1.0 0.1 0 0.2 0 0.3 0 0.4 0\n0.2 0 0.1 0 0.3 0 0.4 0\n0.3 0 0.3 0 0.1 0 0.4 0\n0.4 0 0.4 0 0.4 0 0.1 0';
  const pS4p = parseTouchstone(s4pWrapped);
  assert.ok(pS4p && pS4p.rawPorts === 4 && pS4p.data.length === 1, '4-port 9+8 wrapped matrix must parse');

  const ts2FourPort = '[Version] 2.0\n[Number of Ports] 4\n# GHz S RI R 50\n1.0 0.1 0 0.2 0 0.3 0 0.4 0\n0.2 0 0.1 0 0.3 0 0.4 0\n0.3 0 0.3 0 0.1 0 0.4 0\n0.4 0 0.4 0 0.4 0 0.1 0';
  const pTs2Four = parseTouchstone(ts2FourPort);
  assert.ok(pTs2Four && pTs2Four.rawPorts === 4, 'v2.0 [Number of Ports] 4 must parse');
  assert.equal(parseTouchstoneFile('notes.s1p', 'hello world not touchstone').ok, false, 'Non-numeric prose inside .s1p must be rejected');

  // Verify classic filter templates (f0 = 1 GHz, Z0 = 50 Ohm)
  const evalTpl = (id, fHz) => {
    const tpl = CIRCUIT_TEMPLATES.find(t => t.id === id);
    assert.ok(tpl, `Missing template ${id}`);
    const svg = buildTemplatePreviewSVG(id, false);
    assert.ok(svg.includes('<svg') && svg.includes('tpl-prev-svg'), `Missing SVG preview for ${id}`);
    const b = tpl.build(1e9, 50);
    const st = { ...state, f0Val: 1.0, f0Unit: 1e9, Z0: 50, ZL: b.ZL, ZS: b.ZS, loadMode: 'fixed' };
    return evalPointMetrics(b.comps, st, fHz, interpTS);
  };

  // Chebyshev 0.5 dB LPF (Pi)
  const chevLpF0 = evalTpl('lpf-chebyshev-3', 1e9);
  const chevLpPeak = evalTpl('lpf-chebyshev-3', 0.866e9);
  const chevLpStop = evalTpl('lpf-chebyshev-3', 2.0e9);
  assert.ok(Math.abs(chevLpF0.s21Db - (-0.5)) < 0.05, `Chebyshev LPF |S21(f0)| expected -0.50 dB, got ${chevLpF0.s21Db}`);
  assert.ok(chevLpPeak.s21Db > -0.05, `Chebyshev LPF passband reflection zero peak expected ~0 dB, got ${chevLpPeak.s21Db}`);
  assert.ok(chevLpStop.s21Db < -18, `Chebyshev LPF 2*f0 expected < -18 dB, got ${chevLpStop.s21Db}`);

  // Chebyshev 0.5 dB HPF (T)
  const chevHpF0 = evalTpl('hpf-chebyshev-3', 1e9);
  const chevHpStop = evalTpl('hpf-chebyshev-3', 0.5e9);
  assert.ok(Math.abs(chevHpF0.s21Db - (-0.5)) < 0.05, `Chebyshev HPF |S21(f0)| expected -0.50 dB, got ${chevHpF0.s21Db}`);
  assert.ok(chevHpStop.s21Db < -18, `Chebyshev HPF 0.5*f0 expected < -18 dB, got ${chevHpStop.s21Db}`);

  // Bessel 3rd-Order LPF (-3.01 dB at f0)
  const besF0 = evalTpl('lpf-bessel-3', 1e9);
  const besDc = evalTpl('lpf-bessel-3', 0.1e9);
  assert.ok(besDc.s21Db > -0.1 && Math.abs(besF0.s21Db - (-3.01)) < 0.08, `Bessel LPF expected ~-3.01 dB at f0, got ${besF0.s21Db}`);

  // Elliptic (Cauer) 3rd-Order LPF (0.5 dB ripple at f0, deep transmission zero at 1.60*f0)
  const ellF0 = evalTpl('lpf-elliptic-3', 1e9);
  const ellNotch = evalTpl('lpf-elliptic-3', 1.60e9);
  assert.ok(Math.abs(ellF0.s21Db - (-0.5)) < 0.08, `Elliptic LPF |S21(f0)| expected ~-0.50 dB, got ${ellF0.s21Db}`);
  assert.ok(ellNotch.s21Db < -35, `Elliptic LPF notch at 1.60*f0 expected < -35 dB, got ${ellNotch.s21Db}`);

  // Chebyshev 3-Pole BPF (center f0 ~0 dB, strong out-of-band rejection)
  const bpfF0 = evalTpl('bpf-chebyshev-3', 1e9);
  const bpfLo = evalTpl('bpf-chebyshev-3', 0.6e9);
  const bpfHi = evalTpl('bpf-chebyshev-3', 1.4e9);
  assert.ok(Math.abs(bpfF0.s21Db) < 0.05 && bpfLo.s21Db < -25 && bpfHi.s21Db < -25,
    `Chebyshev BPF expected ~0 dB at f0 and <-25 dB stopband, got f0=${bpfF0.s21Db}, lo=${bpfLo.s21Db}, hi=${bpfHi.s21Db}`);

  assert.equal(typeof hasSavedStorage(), 'boolean', 'hasSavedStorage must safely return boolean');
  resetState();
}

// ==================== 40. EXPRESSION VALIDATION, COMPONENT TOLERANCES, TEMPLATES INFO & UI MODE ====================
{
  // 40a. Safe mathematical expression evaluator
  assert.ok(Math.abs(evalMathExpr('25 + 25').value - 50) < 1e-12, 'Addition expression');
  assert.ok(Math.abs(evalMathExpr('2 + 3 * 4^2').value - 50) < 1e-12, 'Operator precedence and power');
  assert.ok(Math.abs(evalMathExpr('(10 + 5) * 2 / 3').value - 10) < 1e-12, 'Parentheses and division');
  assert.ok(Math.abs(evalMathExpr('-3.5 + 1,5').value - (-2.0)) < 1e-12, 'Unary minus and comma decimal');
  assert.ok(Math.abs(evalMathExpr('2 × π ÷ pi').value - 2) < 1e-12, 'Unicode operators and pi constant');
  assert.ok(Math.abs(evalMathExpr('sqrt(9) + abs(-4) + log10(100) + cos(0)').value - 10) < 1e-12, 'Math functions');
  assert.ok(Math.abs(evalMathExpr('1.5e3 - 5e2').value - 1000) < 1e-12, 'Scientific notation');
  assert.equal(evalMathExpr('').ok, false, 'Empty rejected');
  assert.equal(evalMathExpr('abc + 1').ok, false, 'Unknown symbol rejected');
  assert.equal(evalMathExpr('1 / 0').ok, false, 'Division by zero rejected');
  assert.equal(evalMathExpr('2 + * 3').ok, false, 'Malformed syntax rejected');
  assert.equal(evalMathExpr('sqrt(-1)').ok, false, 'Non-real sqrt rejected');
  assert.equal(evalMathExpr('(2 + 3').ok, false, 'Unmatched parenthesis rejected');

  // 40b. Advanced Component Tolerances + Mode Gating + Target Evaluation
  resetState();
  state.f0Val = 1.0;
  state.f0Unit = 1e9;
  state.Z0 = 50;
  state.ZL = { re: 50, im: 0 };
  state.ZS = { re: 50, im: 0 };
  state.loadMode = 'fixed';
  state.sourceMode = 'fixed';

  // Build resonant L/C match on matched 50 Ohm line -> series L (tol 10%) + shunt C (tol 2 pF abs)
  const cL = createComp('serL');
  cL.val = 10; cL.unit = 1e-9; cL.tolMode = 'pct'; cL.tolVal = 20;
  const cC = createComp('parC');
  cC.val = 4; cC.unit = 1e-12; cC.tolMode = 'abs'; cC.tolVal = 1.0;

  assert.equal(hasActiveTolerances([cL], state), true, 'Tolerance active when _ignoreTolerances is false');
  state._ignoreTolerances = true;
  assert.equal(hasActiveTolerances([cL], state), false, 'Tolerance ignored in non-Advanced modes');
  state._ignoreTolerances = false;

  const ens1 = buildToleranceEnsemble([cL], state);
  assert.equal(ens1.length, 6, 'Single-axis ensemble must sample 6 offsets');
  const tolF0Single = evalToleranceAtF0([cL], state, 1e9, interpTS);
  assert.equal(tolF0Single.singleAxis, true, '1-component tolerance marks singleAxis=true');
  assert.equal(tolF0Single.s11Pts.length, 7, 'f0 evaluation includes nominal + 6 single-axis points');

  const ens2 = buildToleranceEnsemble([cL, cC], state);
  assert.ok(ens2.length >= 4, 'Multi-component ensemble must generate bounding corners/cardinals');
  const tolF0Multi = evalToleranceAtF0([cL, cC], state, 1e9, interpTS);
  assert.equal(tolF0Multi.singleAxis, false, '2-component tolerance marks singleAxis=false');
  const hull = convexHull2D([
    { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0.5 }, { x: 2, y: 2 }, { x: 0, y: 2 }
  ]);
  assert.equal(hull.length, 4, 'convexHull2D strips interior points cleanly');

  const tolSw = evalToleranceSweep([cL, cC], state, 0.8e9, 1.2e9, 15, interpTS);
  assert.equal(tolSw.length, 16, 'evalToleranceSweep returns nTol + 1 samples');
  assert.ok(tolSw.every(tb => tb.max.rl >= tb.min.rl && tb.max.s21 >= tb.min.s21 && tb.min.vswr <= tb.max.vswr),
    'Tolerance min <= max across swept RL, S21, VSWR');

  // Target check: small R perturbation that passes nominal target RL >= 15 dB but misses under ±30%
  const cSmallL = createComp('serL');
  cSmallL.val = 2.0; cSmallL.unit = 1e-9; cSmallL.tolMode = 'pct'; cSmallL.tolVal = 40;
  // At 1 GHz, X_L = 12.56 Ohm -> RL ~ 18.2 dB nominal; +40% -> X_L = 17.6 Ohm -> RL ~ 15.3 dB; +80% fails 16 dB!
  state.targets.matchEnabled = true;
  state.targets.matchMode = 'rl';
  state.targets.matchVal = 16.5;
  const netSmall = computeNet([cSmallL], state, 1e9, 8, interpTS);
  const tgtWarn = evalTargetsScoped([cSmallL], state, netSmall, interpTS);
  assert.equal(tgtWarn.tolActive, true);
  assert.ok(tgtWarn.minRL >= 16.5, `Nominal RL expected >= 16.5 dB, got ${tgtWarn.minRL}`);
  assert.ok(tgtWarn.tolMinRL < 16.5, `Worst-case tolerance RL expected < 16.5 dB, got ${tgtWarn.tolMinRL}`);

  // Subgroup tolerance extraction
  const grp = promoteToSubgroup(cL, 'C');
  grp.elements[0].tolMode = 'pct';
  grp.elements[0].tolVal = 5;
  grp.elements[1].tolMode = 'abs';
  grp.elements[1].tolVal = 0.25;
  assert.equal(hasActiveTolerances([grp], state), true, 'Subgroup element tolerances must be detected');
  const grpF0 = evalToleranceAtF0([grp], state, 1e9, interpTS);
  assert.ok(grpF0 && grpF0.s11Pts.length > 3, 'Subgroup element tolerances must evaluate cleanly');

  // 40c. Templates metadata & "Minimal ripple" wording
  assert.equal(CIRCUIT_TEMPLATES.length, 23, 'Expected 23 circuit templates');
  for (const tpl of CIRCUIT_TEMPLATES) {
    assert.ok(tpl.info && tpl.info.overview && tpl.info.specs && tpl.info.usage,
      `Template ${tpl.id} must have complete info { overview, specs, usage }`);
    assert.ok(!/0\.5\s*dB ripple/i.test(tpl.summary),
      `Template ${tpl.id} summary must not hardcode "0.5 dB ripple"`);
  }
  ['lpf-chebyshev-3', 'lpf-elliptic-3', 'hpf-chebyshev-3', 'bpf-chebyshev-3'].forEach(id => {
    const t = CIRCUIT_TEMPLATES.find(x => x.id === id);
    assert.ok(t.summary.includes('Minimal ripple'), `${id} summary should include "Minimal ripple"`);
  });

  // 40d. Legacy 'auto' uiMode migration + detected default
  const det = detectDefaultUiMode();
  assert.ok(det === 'mobile' || det === 'desktop', 'detectDefaultUiMode returns valid mobile or desktop');
  const legacyJson = JSON.stringify({ app: 'SmithLab', version: '0.1', data: { circuits: { A: [] }, uiMode: 'auto', f0Val: 1.5 } });
  importProjectJSON(legacyJson);
  assert.ok(state.uiMode === 'mobile' || state.uiMode === 'desktop', 'Legacy uiMode auto must migrate on import');
  resetState();
}

// 41. IEC E-Series Snapping/Stepping, Closed-Form RF Generator Synthesis & 3-Workspace State
{
  resetState();

  // 41a. IEC 60063 E-Series tables, snapping, stepping, formatting
  assert.deepEqual(E_SERIES_NAMES, ['E6', 'E12', 'E24', 'E48', 'E96']);
  assert.equal(E_SERIES_VALUES.E6.length, 6);
  assert.equal(E_SERIES_VALUES.E12.length, 12);
  assert.equal(E_SERIES_VALUES.E24.length, 24);
  assert.equal(E_SERIES_VALUES.E48.length, 48);
  assert.equal(E_SERIES_VALUES.E96.length, 96);
  assert.equal(isESeriesCompType('serL'), true);
  assert.equal(isESeriesCompType('parC'), true);
  assert.equal(isESeriesCompType('seriesTL'), false);
  assert.equal(snapToESeries(9.9, 'E12'), 10, '9.9 snaps across upper decade boundary to 10');
  assert.equal(snapToESeries(0.99, 'E12'), 1, '0.99 snaps across lower decade boundary to 1');
  assert.equal(snapToESeries(49.9, 'E24'), 51, '49.9 snaps to nearest E24 standard (51)');
  assert.equal(snapToESeries(49.9, 'E96'), 49.9, '49.9 is exact E96 member');
  assert.equal(stepESeries(8.2, 'E12', 1), 10, 'E12 step up from 8.2 crosses decade to 10');
  assert.equal(stepESeries(1.0, 'E12', -1), 0.82, 'E12 step down from 1.0 crosses decade to 0.82');
  assert.equal(fmtESeriesVal(4.700000001), '4.7');
  assert.equal(fmtESeriesVal(10.0), '10');

  // 41b. Complex-to-Complex Matching (ZS = 35+j15, ZL = 120-j40) across L, Pi, T, L2, qwave, stub
  const baseMatchCfg = {
    ...DEFAULT_GEN_CONFIG,
    category: 'match',
    uiMode: 'advanced',
    f0Val: 1.0,
    f0Unit: 1e9,
    Z0: 50,
    ZS: { re: 35, im: 15 },
    ZL: { re: 120, im: -40 },
    loadedQ: 3.5,
    tlZc: 50,
    matchFamily: 'all'
  };
  const mRes = synthesizeCircuits(baseMatchCfg);
  assert.ok(mRes.solutions.length >= 6, `Expected >= 6 complex match solutions, got ${mRes.solutions.length}`);
  for (const fam of ['L', 'Pi', 'T', 'L2', 'qwave', 'stub']) {
    const famSols = mRes.solutions.filter(s => s.family === fam);
    assert.ok(famSols.length >= 1, `Expected at least 1 solution for match family ${fam}`);
    for (const sol of famSols) {
      const sp = calcPortS2P(sol.comps, { ...state, Z0: sol.Z0, ZS: sol.ZS, ZL: sol.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 1e9, null);
      assert.ok(C.abs(sp.s11) < 1e-4, `Match ${sol.id} expected Kurokawa |S11| < 1e-4, got ${C.abs(sp.s11)}`);
    }
  }

  // 41c. Filter Synthesizer (Butterworth, Chebyshev odd & even N, Bessel x LP/HP/BP/BS x Pi/T)
  const bwLP = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'filter', filterType: 'LP', filterResp: 'butterworth', filterOrder: 3, filterTopo: 'pi', f0Val: 1.0, f0Unit: 1e9, Z0: 50 });
  const bwS0 = bwLP.solutions[0];
  const spBwFc = calcPortS2P(bwS0.comps, { ...state, Z0: 50, ZS: bwS0.ZS, ZL: bwS0.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 1e9, null);
  assert.ok(Math.abs(20 * Math.log10(C.abs(spBwFc.s21)) - (-3.0103)) < 0.05, 'Butterworth LP cutoff must hit -3.01 dB');

  const besselHP = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'filter', filterType: 'HP', filterResp: 'bessel', filterOrder: 5, filterTopo: 't', f0Val: 1.0, f0Unit: 1e9, Z0: 50 });
  const besS0 = besselHP.solutions[0];
  const spBesFc = calcPortS2P(besS0.comps, { ...state, Z0: 50, ZS: besS0.ZS, ZL: besS0.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 1e9, null);
  assert.ok(Math.abs(20 * Math.log10(C.abs(spBesFc.s21)) - (-3.0103)) < 0.1, `Bessel N=5 HP cutoff expected -3.01 dB, got ${20 * Math.log10(C.abs(spBesFc.s21))}`);

  const chebEven = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'filter', filterType: 'LP', filterResp: 'chebyshev', filterOrder: 4, rippleDb: 0.5, filterTopo: 'pi', f0Val: 1.0, f0Unit: 1e9, Z0: 50 });
  const chS0 = chebEven.solutions[0];
  let maxPassS21 = -Infinity, minPassS21 = Infinity;
  for (let f = 0.05e9; f <= 1.0e9; f += 0.05e9) {
    const sp = calcPortS2P(chS0.comps, { ...state, Z0: 50, ZS: chS0.ZS, ZL: chS0.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, f, null);
    const db = 20 * Math.log10(Math.max(1e-12, C.abs(sp.s21)));
    if (db > maxPassS21) maxPassS21 = db;
    if (db < minPassS21) minPassS21 = db;
  }
  assert.ok(maxPassS21 > -0.02 && minPassS21 >= -0.55, `Even N=4 Chebyshev expected equal-ripple [0, -0.5 dB], got [${minPassS21.toFixed(3)}, ${maxPassS21.toFixed(3)}]`);

  const bpRes = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'filter', filterType: 'BP', filterResp: 'butterworth', filterOrder: 3, filterTopo: 'pi', f0Val: 2.0, f0Unit: 1e9, filterBwVal: 200, filterBwUnit: 1e6, Z0: 50 });
  const bpS0 = bpRes.solutions[0];
  const spBp = calcPortS2P(bpS0.comps, { ...state, Z0: 50, ZS: bpS0.ZS, ZL: bpS0.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 2.0e9, null);
  assert.ok(20 * Math.log10(C.abs(spBp.s21)) > -0.05, 'BP center transmission expected ~0 dB');

  const bsRes = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'filter', filterType: 'BS', filterResp: 'butterworth', filterOrder: 3, filterTopo: 'pi', f0Val: 2.0, f0Unit: 1e9, filterBwVal: 200, filterBwUnit: 1e6, Z0: 50 });
  const bsS0 = bsRes.solutions[0];
  const spBs = calcPortS2P(bsS0.comps, { ...state, Z0: 50, ZS: bsS0.ZS, ZL: bsS0.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 2.0e9, null);
  assert.ok(20 * Math.log10(Math.max(1e-12, C.abs(spBs.s21))) < -40, 'BS center notch expected < -40 dB');

  // 41d. RF Blocks (Sym/Asym Attenuators, Min-Loss L-Pad, Wilkinson, DC-Block/Choke/Bias-Tee)
  const attenAsym = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'atten', attenDb: 10, ZS: { re: 50, im: 0 }, ZL: { re: 75, im: 0 }, Z0: 50 });
  const piAtt = attenAsym.solutions.find(s => s.id.includes('pi'));
  assert.ok(piAtt, 'Expected Pi attenuator for 10 dB 50->75');
  const spAtt = calcPortS2P(piAtt.comps, { ...state, Z0: 50, ZS: piAtt.ZS, ZL: piAtt.ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 1e9, null);
  assert.ok(C.abs(spAtt.s11) < 1e-3 && Math.abs(20 * Math.log10(C.abs(spAtt.s21)) - (-10)) < 0.05, 'Asymmetric 10 dB Pi attenuator exact IL & match');
  const lPad = attenAsym.solutions.find(s => s.id.includes('minloss'));
  assert.ok(lPad && Math.abs(lPad.metrics.s21Db - (-5.72)) < 0.1, `50->75 Min-Loss L-Pad expected ~ -5.72 dB, got ${lPad && lPad.metrics.s21Db}`);

  const wilk = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'wilkinson', Z0: 50, f0Val: 2.4, f0Unit: 1e9 });
  assert.ok(wilk.solutions.length >= 2, 'Expected Wilkinson representations');
  assert.ok(Math.abs(wilk.solutions[0].metrics.s21Db - (-3.01)) < 0.05 && wilk.solutions[0].metrics.rlDb > 60, 'Wilkinson through branch expected -3.01 dB & matched');
  const wilkEven = wilk.solutions.find(s => s.id.includes('even'));
  assert.ok(wilkEven && Math.abs(wilkEven.metrics.s21Db) < 0.02 && wilkEven.metrics.rlDb > 60, 'Wilkinson even-mode half expected 0 dB & matched');

  const biasRes = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'block', blockType: 'bias', biasMode: 'biastee', biasMaxIlDb: 0.05, Z0: 50, f0Val: 100, f0Unit: 1e6 });
  assert.ok(biasRes.solutions.length >= 2 && biasRes.solutions[0].metrics.s21Db >= -0.05, 'Bias-Tee IL <= 0.05 dB at f0');

  // 41e. Goals, Keep-Outs & E24 Snapping
  const constrained = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'match',
    uiMode: 'advanced',
    ZS: { re: 50, im: 0 },
    ZL: { re: 150, im: 0 },
    matchFamily: 'all',
    dcGoal: 'pass',
    responseGoal: 'lp',
    maxQEnabled: true,
    maxQ: 2.0,
    noStubs: true,
    eSeries: 'E24'
  });
  const feas = constrained.solutions.filter(s => s.feasible);
  assert.ok(feas.some(s => s.family === 'L'), 'LP Step-Down L-Match passes DC + LP + Q<=2 + No Stubs');
  assert.ok(constrained.solutions.some(s => s.id.includes('stub') && s.violations.some(v => /stub/i.test(v))), 'Stub flagged under noStubs keep-out');
  for (const s of constrained.solutions) {
    for (const c of s.comps) {
      if (isESeriesCompType(c.type)) {
        assert.equal(snapToESeries(c.val, 'E24'), c.val, `Generator E24 snapped ${c.type} value ${c.val} cleanly`);
      }
    }
  }

  // 41f. 3-Workspace Switching, copyGeneratedToLab & Legacy JSON Import
  assert.equal(hasOngoingWork(), false);
  switchWorkspace('generate');
  assert.equal(state.activeWorkspace, 'generate');
  assert.equal(state.showTraces, false, 'Generator workspace defaults component traces OFF');
  state.circuits.A = [createComp('serL')];
  assert.equal(hasOngoingWork(), false, 'Transient Generate preview does not falsely trigger unsaved-work warning');

  const cpRes = copyGeneratedToLab(bwS0, 3);
  assert.equal(cpRes.destKey, 'A');
  switchWorkspace('lab');
  assert.equal(getComps('A').length, bwS0.comps.length, 'copyGeneratedToLab populated Lab Circuit A');
  assert.equal(hasOngoingWork(), true);

  // Copy 2 more into Mobile cap=3 -> D must hit limit error
  copyGeneratedToLab(mRes.solutions[0], 3);
  copyGeneratedToLab(mRes.solutions[1], 3);
  const limRes = copyGeneratedToLab(mRes.solutions[2], 3);
  assert.equal(limRes.error, 'limit');

  const roundTripJson = exportProjectJSON();
  resetState();
  importProjectJSON(roundTripJson);
  assert.ok(state.workspaces.generate, 'Export/Import JSON preserves generate workspace');

  // Legacy 2-workspace JSON (no generate key) still imports cleanly
  const legacyTwoWs = JSON.stringify({
    app: 'SmithLab',
    version: '0.1',
    data: {
      activeWorkspace: 'lab',
      workspaces: {
        inspect: { circuits: { A: [] }, circuitOrder: ['A'] },
        lab: { circuits: { A: [createComp('serL')] }, circuitOrder: ['A'] }
      }
    }
  });
  importProjectJSON(legacyTwoWs);
  assert.equal(state.activeWorkspace, 'lab');
  assert.ok(state.workspaces.generate, 'Legacy 2-workspace JSON synthesizes fresh generate workspace cleanly');

  resetState();
}

// 42. Round 22: Exact IEC E-Series Index Grid, Engineering SI Parsing, Delta Formatting, Generator Extensions & Replace Active
{
  resetState();

  // 42a. buildESeriesGrid & findNearestESeriesIdx
  const e24Grid = buildESeriesGrid(1.0, 100.0, 'E24');
  assert.equal(e24Grid.length, 49, 'E24 across [1.0, 100.0] has 24 + 24 + 1 = 49 exact values');
  for (let i = 1; i < e24Grid.length; i++) {
    assert.ok(e24Grid[i] > e24Grid[i - 1], `E24 grid strictly increasing at ${i}`);
  }
  assert.equal(e24Grid[findNearestESeriesIdx(e24Grid, 4.7)], 4.7);
  assert.equal(e24Grid[findNearestESeriesIdx(e24Grid, 50.0)], 51);
  assert.equal(fmtESeriesVal(4.7001, 'E24'), '4.7');
  assert.equal(fmtESeriesVal(10.0, 'E96'), '10');

  // 42b. Engineering SI Formatting & Frequency Expression Parsing (fmtEngSI, parseFreqExpr, fmtSignedFreq, fmtSignedNum)
  assert.equal(fmtEngSI(2.4e9), '2.4e9');
  assert.equal(fmtEngSI(500e6), '500e6');
  assert.equal(fmtEngSI(1.5e3), '1.5e3');
  const pG = parseFreqExpr('2.45 GHz', 1e6);
  assert.ok(pG.ok && Math.abs(pG.hz - 2.45e9) < 1 && pG.hadUnit === true, 'parseFreqExpr parses GHz suffix and overrides defaultDiv');
  const pSci = parseFreqExpr('2.45e9', 1);
  assert.ok(pSci.ok && Math.abs(pSci.hz - 2.45e9) < 1 && pSci.hadUnit === false, 'parseFreqExpr parses scientific SI notation with defaultDiv=1');
  const pDef = parseFreqExpr('2400', 1e6);
  assert.ok(pDef.ok && Math.abs(pDef.hz - 2.4e9) < 1 && pDef.hadUnit === false, 'parseFreqExpr uses defaultDiv without unit suffix');
  const pMath = parseFreqExpr('(100 + 50) M', 1);
  assert.ok(pMath.ok && Math.abs(pMath.hz - 150e6) < 1, 'parseFreqExpr supports math expression + compact unit suffix');
  assert.equal(parseFreqExpr('', 1e9).ok, false);
  assert.equal(parseFreqExpr('abc', 1e9).ok, false);

  assert.equal(fmtSignedFreq(2.5e8, 'auto'), '+250.0\u00A0MHz');
  assert.equal(fmtSignedFreq(-500e6, 'auto'), '−500.0\u00A0MHz');
  assert.equal(fmtSignedFreq(0, 'auto'), '0 Hz');
  assert.equal(fmtSignedNum(-3.24, 1, 'dB'), '−3.2\u00A0dB');
  assert.equal(fmtSignedNum(1.5, 2), '+1.50');

  // 42c. Generator UI-Mode Tiering (Mobile vs Desktop vs Advanced) & 2-Stage L Match
  const mobMatch = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', uiMode: 'mobile', matchFamily: 'any', ZS: { re: 50, im: 0 }, ZL: { re: 200, im: 0 } });
  assert.ok(mobMatch.solutions.every(s => !['L2', 'qwave', 'stub'].includes(s.family)), 'Mobile match excludes L2/qwave/stub');
  const deskMatch = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', uiMode: 'desktop', matchFamily: 'any', ZS: { re: 50, im: 0 }, ZL: { re: 200, im: 0 } });
  assert.ok(deskMatch.solutions.every(s => !['L2', 'qwave', 'stub'].includes(s.family)), 'Desktop match excludes L2/qwave/stub');
  const advMatch42 = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', uiMode: 'advanced', matchFamily: 'any', ZS: { re: 50, im: 0 }, ZL: { re: 200, im: 0 } });
  assert.ok(advMatch42.solutions.some(s => s.family === 'L2'), 'Advanced match includes 2-stage L');
  const l2Sol = advMatch42.solutions.find(s => s.family === 'L2');
  assert.ok(l2Sol && l2Sol.metrics.rlDb > 60, `2-Stage L matched 50->200 expected high RL, got ${l2Sol && l2Sol.metrics.rlDb}`);

  // 42d. Filter 'any' + Stopband Auto-Order Sizing & 6 dB Resistive Splitter & Match+Filter
  const sbFilter = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'filter',
    uiMode: 'advanced',
    filterType: 'LP',
    filterResp: 'any',
    filterOrder: 'any',
    filterTopo: 'any',
    f0Val: 1.0,
    f0Unit: 1e9,
    stopbandEnabled: true,
    stopFreqVal: 2.0,
    stopFreqUnit: 1e9,
    stopAttenDb: 28,
    Z0: 50
  });
  assert.ok(sbFilter.solutions.some(s => s.feasible && Number.isFinite(s.metrics.stopAttenDb) && s.metrics.stopAttenDb >= 28),
    'Stopband auto-order synthesizes filter meeting >= 28 dB stopband attenuation at 2 GHz');

  const resSplit = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'block',
    blockType: 'splitter',
    splitterType: 'resistive',
    Z0: 50,
    f0Val: 1.0,
    f0Unit: 1e9
  });
  assert.ok(resSplit.solutions.length >= 1 && Math.abs(resSplit.solutions[0].metrics.s21Db - (-6.02)) < 0.08 && resSplit.solutions[0].metrics.rlDb > 40,
    `6 dB Resistive splitter expected -6.02 dB IL and matched ports, got ${resSplit.solutions[0] && resSplit.solutions[0].metrics.s21Db}`);

  const mfLp = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'matchfilter',
    uiMode: 'advanced',
    ZS: { re: 50, im: 0 },
    ZL: { re: 150, im: 0 },
    filterType: 'LP',
    filterResp: 'any',
    filterOrder: 3,
    f0Val: 1.0,
    f0Unit: 1e9,
    Z0: 50
  });
  assert.ok(mfLp.solutions.length >= 1, 'LP Match+Filter returns solutions');
  const spMfStop = calcPortS2P(mfLp.solutions[0].comps, { ...state, Z0: 50, ZS: mfLp.solutions[0].ZS, ZL: mfLp.solutions[0].ZL, loadMode: 'fixed', sourceMode: 'fixed' }, 2.5e9, null);
  assert.ok(20 * Math.log10(Math.max(1e-12, C.abs(spMfStop.s21))) < -20, 'LP Match+Filter attenuates > 20 dB at 2.5*fc');

  const mfBp = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'matchfilter',
    uiMode: 'advanced',
    ZS: { re: 50, im: 0 },
    ZL: { re: 150, im: 0 },
    filterType: 'BP',
    filterResp: 'butterworth',
    filterOrder: 3,
    f0Val: 1.0,
    f0Unit: 1e9,
    filterBwVal: 200,
    filterBwUnit: 1e6,
    Z0: 50
  });
  assert.ok(mfBp.solutions.length >= 1 && mfBp.solutions[0].metrics.rlDb >= 40 && mfBp.solutions[0].metrics.s21Db > -0.1,
    `BP Match+Filter expected >= 40 dB match & ~0 dB IL at f0, got RL=${mfBp.solutions[0] && mfBp.solutions[0].metrics.rlDb}`);

  // 42e. Tune Lab Optimizer (with locked element preserved) & copyGeneratedToLab(..., replaceActive = true)
  const cShunt = createComp('parC');
  cShunt.val = 8.0; // Deliberately detuned from ~1.59 pF (Load=100 Ω side)
  const cSer = createComp('serL');
  cSer.val = 20; // Deliberately detuned from ~7.96 nH (Source=50 Ω side)
  const tuned = synthesizeTunedLabCircuit(
    [cShunt, cSer],
    { Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 100, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' },
    {
      ...DEFAULT_GEN_CONFIG,
      category: 'tune',
      uiMode: 'advanced',
      tuneGoal: 'match_f0',
      f0Val: 1.0,
      f0Unit: 1e9,
      tuneLockedIds: [cShunt.id]
    }
  );
  const optSol = tuned.solutions.find(s => s.id === 'gen-tune-exact');
  assert.ok(optSol && optSol.comps.length === 2, 'Tune Lab returns optimized 2-element candidate');
  assert.equal(optSol.comps[0].val, cShunt.val, 'Locked element value remains untouched during optimization');
  const baseSol = tuned.solutions.find(s => s.id === 'gen-tune-baseline');
  assert.ok(optSol.metrics.rlDb > baseSol.metrics.rlDb,
    `Tune Lab improves RL (${optSol.metrics.rlDb.toFixed(1)} dB > baseline ${baseSol.metrics.rlDb.toFixed(1)} dB)`);

  // Unlocked 2-element Tune Lab converges to deep conjugate match
  const tunedFree = synthesizeTunedLabCircuit(
    [cShunt, cSer],
    { Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 100, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' },
    { ...DEFAULT_GEN_CONFIG, category: 'tune', uiMode: 'advanced', tuneGoal: 'match_f0', f0Val: 1.0, f0Unit: 1e9, tuneLockedIds: [] }
  );
  const exactFree = tunedFree.solutions.find(s => s.id === 'gen-tune-exact');
  assert.ok(exactFree && exactFree.metrics.rlDb >= 40, `Unlocked Tune Lab expected >= 40 dB RL, got ${exactFree && exactFree.metrics.rlDb}`);

  // Verify copyGeneratedToLab replaceActive = true overwrites active Lab circuit without adding a new tab
  resetState();
  switchWorkspace('lab');
  state.circuits.A = [createComp('serR')];
  state.activeCircuit = 'A';
  const beforeLen = getCircuitKeys().length;
  const rep = copyGeneratedToLab(optSol, 12, true);
  assert.equal(rep.destKey, 'A');
  assert.equal(state.workspaces.lab.circuitOrder.length, beforeLen, 'Replace Active keeps same number of Lab circuits');
  assert.equal(state.workspaces.lab.circuits.A.length, optSol.comps.length, 'Replace Active overwrote Circuit A cleanly');

  // State migrations: THz freqUnitPref -> GHz on importProjectJSON, deltaRefId/showMarkers/showBandLegend preserved, normalizeGenConfig
  const normGen = normalizeGenConfig({ matchFamily: 'all', blockType: 'wilkinson' });
  assert.equal(normGen.matchFamily, 'any');
  assert.equal(normGen.blockType, 'splitter');
  assert.equal(normGen.splitterType, 'wilkinson');

  importProjectJSON(JSON.stringify({
    app: 'SmithLab',
    version: '0.1',
    data: {
      circuits: { A: [] },
      freqUnitPref: 'THz',
      showBandLegend: false,
      markers: [{ id: 1, fHz: 1e9 }, { id: 2, fHz: 1.2e9, deltaRefId: 1 }],
      plotSlots: [{ kind: 'smith', showMarkers: false }]
    }
  }));
  assert.equal(state.freqUnitPref, 'GHz', 'Legacy THz freqUnitPref migrates cleanly to GHz');
  assert.equal(state.showBandLegend, false);
  assert.equal(state.plotSlots[0].showMarkers, false);
  assert.equal(state.markers[1].deltaRefId, 1);

  resetState();
}

// 43. Touchstone Standard Compliance (Step Metadata, Polar Interp, BOM/Y/Z/TS2.0, 1-Port S1P) & Lossy Transformer Reverse Math
{
  resetState();
  switchWorkspace('lab');
  const f0 = 1e9;
  const st50 = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' };

  // 43a. Lossy & magnetizing transformer reverse evaluation matches calcPortS2P.Zout (< 1e-12)
  const tr = createComp('transformer');
  tr.val = 1.414;
  tr.ilDb = 0.5;
  tr.lm = 40;
  const stPort = { ...state, Z0: 50, ZS: { re: 35, im: 12 }, ZL: { re: 75, im: -20 }, sourceMode: 'fixed', loadMode: 'fixed' };
  const spTr = calcPortS2P([tr], stPort, f0, interpTS);
  const revTr = computeNetReverse([tr], stPort, f0, 16, interpTS);
  const zOutRevTr = gToZ(revTr.gammaOut, stPort.Z0);
  assert.ok(
    Math.hypot(zOutRevTr.re - spTr.Zout.re, zOutRevTr.im - spTr.Zout.im) < 1e-12,
    `43a Lossy/magnetizing transformer computeNetReverse.gammaOut (${zOutRevTr.re}+j${zOutRevTr.im}) must match calcPortS2P.Zout (${spTr.Zout.re}+j${spTr.Zout.im})`
  );

  // 43b. Polar-aware interpTS + low-magnitude zero-crossing guard
  const rotTxt = `# GHz S RI R 50
1.0  0 0  1 0  1 0  0 0
2.0  0 0  0 1  0 1  0 0`;
  const rotTs = parseTouchstone(rotTxt);
  const sMid = interpTS(rotTs, 1.5e9);
  assert.ok(Math.abs(C.abs(sMid.s21) - 1) < 1e-9, `43b Polar interpTS must preserve |S21|=1 on 0->90 deg rotation, got ${C.abs(sMid.s21)}`);
  const angMid = Math.atan2(sMid.s21.im, sMid.s21.re) * 180 / Math.PI;
  assert.ok(Math.abs(angMid - 45) < 1e-9, `43b Polar interpTS midpoint angle expected 45 deg, got ${angMid}`);

  const zeroCrossTxt = `# GHz S RI R 50
1.0  2e-5 0  0 0  0 0  0 0
2.0 -2e-5 0  0 0  0 0  0 0`;
  const zcTs = parseTouchstone(zeroCrossTxt);
  const sZc = interpTS(zcTs, 1.5e9);
  assert.ok(Number.isFinite(sZc.s11.re) && C.abs(sZc.s11) < 1e-7, `43b Zero-crossing Cartesian guard expected |S11|~0, got ${C.abs(sZc.s11)}`);

  // 43c. UTF-8 BOM + Touchstone v1 normalized Y/Z + Touchstone v2 unnormalized Y/Z + [Reference] 50 75
  const bomTxt = `\uFEFF# MHz S RI R 50\n1000 0.2 -0.1\n2000 0.1 -0.2`;
  const bomParsed = parseTouchstone(bomTxt, { portHint: 1 });
  assert.ok(bomParsed && bomParsed.ports === 1 && Math.abs(bomParsed.data[0].s11.re - 0.2) < 1e-12, '43c UTF-8 BOM must parse cleanly');

  const zV1 = parseTouchstone('# MHz Z RI R 50\n1000 2.0 0.0', { portHint: 1 });
  const yV1 = parseTouchstone('# MHz Y RI R 50\n1000 0.5 0.0', { portHint: 1 });
  assert.ok(zV1 && Math.abs(zV1.data[0].s11.re - 1 / 3) < 1e-12, '43c TS v1 normalized Z=2+j0 -> S11=1/3');
  assert.ok(yV1 && Math.abs(yV1.data[0].s11.re - 1 / 3) < 1e-12, '43c TS v1 normalized Y=0.5+j0 -> S11=1/3');

  const zV2 = parseTouchstone('[Version] 2.0\n[Number of Ports] 1\n[Reference] 50\n# MHz Z RI\n1000 100.0 0.0');
  const yV2 = parseTouchstone('[Version] 2.0\n[Number of Ports] 1\n[Reference] 50\n# MHz Y RI\n1000 0.01 0.0');
  assert.ok(zV2 && Math.abs(zV2.data[0].s11.re - 1 / 3) < 1e-12, '43c TS v2 unnormalized Z=100 -> S11=1/3');
  assert.ok(yV2 && Math.abs(yV2.data[0].s11.re - 1 / 3) < 1e-12, '43c TS v2 unnormalized Y=0.01 -> S11=1/3');

  // Touchstone 2.0 [Reference] 50 75 roundtrip against renormS2P
  const lcSample = [(() => { const c = createComp('serL'); c.val = 10; return c; })(), (() => { const c = createComp('parC'); c.val = 3.3; return c; })()];
  const s0Fifty = cascadeS2P(lcSample, st50, 1e9, interpTS);
  const s50_75 = renormS2P(s0Fifty, 50, { re: 50, im: 0 }, { re: 75, im: 0 });
  const ts2SplitRef = `[Version] 2.0
[Number of Ports] 2
[Reference] 50 75
# GHz S RI
1.0 ${s50_75.s11.re} ${s50_75.s11.im} ${s50_75.s21.re} ${s50_75.s21.im} ${s50_75.s12.re} ${s50_75.s12.im} ${s50_75.s22.re} ${s50_75.s22.im}`;
  const ts2Parsed = parseTouchstone(ts2SplitRef);
  assert.ok(ts2Parsed && ts2Parsed.ports === 2 && ts2Parsed.rRef === 50, '43c TS 2.0 [Reference] 50 75 must parse & renormalize to 50 Ω');
  const sBack = ts2Parsed.data[0];
  for (const k of ['s11', 's12', 's21', 's22']) {
    assert.ok(C.abs(C.sub(sBack[k], s0Fifty[k])) < 1e-9, `43c TS 2.0 [Reference] 50 75 roundtrip ${k} diff too large`);
  }

  // 43d. Misc_touchstones.zip real measurement validation (if present on VM)
  const zipPath = '/home/antigravity/upload/081f024e-2bab-45a5-aadf-f809138c60da/Misc_touchstones.zip';
  if (existsSync(zipPath)) {
    const rawJson = execFileSync('python3', [
      '-c',
      'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n: z.read(n).decode("utf-8","replace") for n in z.namelist() if not n.endswith("/")}))',
      zipPath
    ], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    const entries = JSON.parse(rawJson);

    const klKey = Object.keys(entries).find(n => n.includes('K&L_3TNF'));
    assert.ok(klKey, 'Misc_touchstones.zip contains K&L notch filter');
    const klParsed = parseTouchstoneFile(klKey, entries[klKey]).parsed;
    assert.equal(klParsed.ports, 2);
    assert.equal(klParsed.isUniformStep, true, 'K&L step must be recognized as uniform');
    assert.ok(Math.abs(klParsed.nominalStepHz - 600100) < 500, `K&L nominal step expected ~600.1 kHz, got ${klParsed.nominalStepHz}`);
    const klComp = createComp('touchstone');
    klComp.fileName = klKey;
    klComp.tsData = klParsed;
    const klGrid = buildPlotFreqGrid([klComp], st50, klParsed.fMin, klParsed.fMax, 201);
    let minKlS21Db = Infinity;
    for (const f of klGrid) {
      const m = C.abs(calcPortS2P([klComp], st50, f, interpTS).s21);
      const db = 20 * Math.log10(Math.max(1e-12, m));
      if (db < minKlS21Db) minKlS21Db = db;
    }
    assert.ok(minKlS21Db <= -57.5, `K&L 868.4 MHz notch must stay <= -57.5 dB on plot grid (got ${minKlS21Db.toFixed(2)} dB)`);

    const bKey = Object.keys(entries).find(n => n.includes('B7530_HD_WB'));
    assert.ok(bKey, 'Misc_touchstones.zip contains B7530_HD_WB');
    const bParsed = parseTouchstoneFile(bKey, entries[bKey]).parsed;
    assert.equal(bParsed.ports, 2);
    assert.equal(bParsed.isUniformStep, false, 'B7530 dual-rate sweep must be flagged non-uniform');
    assert.ok(Math.abs(bParsed.dfMin - 500e3) < 10, `B7530 dfMin expected 500 kHz, got ${bParsed.dfMin}`);
    assert.ok(Math.abs(bParsed.dfMax - 2496875) < 10, `B7530 dfMax expected 2.496875 MHz, got ${bParsed.dfMax}`);
    const bComp = createComp('touchstone');
    bComp.fileName = bKey;
    bComp.tsData = bParsed;
    const bGrid = buildPlotFreqGrid([bComp], st50, bParsed.fMin, bParsed.fMax, 201);
    let minBS21Db = Infinity;
    let minBS11Db = Infinity;
    for (const f of bGrid) {
      const sp = calcPortS2P([bComp], st50, f, interpTS);
      const s21db = 20 * Math.log10(Math.max(1e-12, C.abs(sp.s21)));
      const s11db = 20 * Math.log10(Math.max(1e-12, C.abs(sp.s11)));
      if (s21db < minBS21Db) minBS21Db = s21db;
      if (s11db < minBS11Db) minBS11Db = s11db;
    }
    assert.ok(minBS21Db < -120, `B7530 deep stopband must reach < -120 dB (got ${minBS21Db.toFixed(2)} dB)`);
    assert.ok(minBS11Db < -59, `B7530 S11 match dip must reach < -59 dB (got ${minBS11Db.toFixed(2)} dB)`);

    const lteKey = Object.keys(entries).find(n => n.includes('LTE_antenna_S11'));
    assert.ok(lteKey, 'Misc_touchstones.zip contains LTE_antenna_S11');
    const lteParsed = parseTouchstoneFile(lteKey, entries[lteKey]).parsed;
    assert.equal(lteParsed.ports, 1);
    const lteComp = createComp('touchstone');
    lteComp.fileName = lteKey;
    lteComp.tsData = lteParsed;
    lteComp.s1pMode = 'load';
    assert.equal(isOnePortNetwork([lteComp], st50), true, 'LTE .s1p (load mode) must be identified as 1-port network');
    const lteSp = calcPortS2P([lteComp], st50, lteParsed.fMin, interpTS);
    assert.equal(lteSp.isOnePort, true);
    assert.ok(lteSp.s22.re === 0 && lteSp.s22.im === 0, '1-port calcPortS2P must report zeroed S22 placeholder');
  }

  resetState();
}

// 44. Touchstone Export Round-Trip & .s2p.txt, Zobel m-Derived Notch, & Isolator/Limiter/RF Switch
{
  resetState();
  switchWorkspace('lab');
  assert.equal(state.sweepPts, 201, 'Default sweepPts must be 201 (1 MHz step for 200 MHz BW)');

  // 44a) Touchstone .s2p and .s1p round-trip across RI/MA/DB + .s2p.txt fallback
  const lC = createComp('serL'); lC.val = 15; lC.unit = 1e-9;
  const cC = createComp('parC'); cC.val = 4.7; cC.unit = 1e-12;
  const st = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed', f0Val: 1, f0Unit: 1e9 };
  for (const fmt of ['RI', 'MA', 'DB']) {
    const s2p = buildS2PText([lC, cC], st, 500, 1500, 21, fmt);
    const parsed = parseTouchstoneFile(`export_${fmt}.s2p.txt`, s2p);
    assert.equal(parsed.ok, true, `.s2p.txt (${fmt}) must parse cleanly`);
    const tsComp = { ...createComp('touchstone'), tsData: parsed.parsed };
    const orig = calcPortS2P([lC, cC], st, 1e9, interpTS);
    const back = calcPortS2P([tsComp], st, 1e9, interpTS);
    assert.ok(C.abs(C.sub(orig.s11, back.s11)) < 1e-5, `Export ${fmt} S11 round-trip mismatch`);
    assert.ok(C.abs(C.sub(orig.s21, back.s21)) < 1e-5, `Export ${fmt} S21 round-trip mismatch`);
    const s1p = buildS1PText([lC, cC], st, 500, 1500, 21, fmt);
    const p1 = parseTouchstoneFile(`export_${fmt}.s1p.txt`, s1p);
    assert.equal(p1.ok, true, `.s1p.txt (${fmt}) must parse cleanly`);
  }

  // 44b) Zobel m-Derived LPF & HPF finite transmission zero at f_inf (Advanced mode only)
  const mVal = 0.6;
  const fcHz = 1e9;
  const mLP = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'filter',
    uiMode: 'advanced',
    filterType: 'LP',
    filterResp: 'mderived',
    filterTopo: 'any',
    mFactor: mVal,
    f0Val: 1,
    f0Unit: 1e9,
    Z0: 50
  });
  assert.equal(mLP.solutions.length, 2, 'm-Derived LPF must generate both Pi and T sections');
  const fInfLP = fcHz / Math.sqrt(1 - mVal * mVal);
  for (const sol of mLP.solutions) {
    const sp = calcPortS2P(sol.comps, { ...st, f0Val: 1, f0Unit: 1e9 }, fInfLP, interpTS);
    const s21Db = 20 * Math.log10(Math.max(1e-12, C.abs(sp.s21)));
    assert.ok(s21Db < -60, `m-Derived LPF ${sol.shortLabel} must notch at f_inf=${(fInfLP / 1e9).toFixed(3)} GHz (got ${s21Db.toFixed(1)} dB)`);
  }
  const mHP = synthesizeCircuits({
    ...DEFAULT_GEN_CONFIG,
    category: 'filter',
    uiMode: 'advanced',
    filterType: 'HP',
    filterResp: 'mderived',
    filterTopo: 'any',
    mFactor: mVal,
    f0Val: 1,
    f0Unit: 1e9,
    Z0: 50
  });
  assert.equal(mHP.solutions.length, 2, 'm-Derived HPF must generate both Pi and T sections');
  const fInfHP = fcHz * Math.sqrt(1 - mVal * mVal);
  for (const sol of mHP.solutions) {
    const sp = calcPortS2P(sol.comps, { ...st, f0Val: 1, f0Unit: 1e9 }, fInfHP, interpTS);
    const s21Db = 20 * Math.log10(Math.max(1e-12, C.abs(sp.s21)));
    assert.ok(s21Db < -60, `m-Derived HPF ${sol.shortLabel} must notch at f_inf=${(fInfHP / 1e9).toFixed(3)} GHz (got ${s21Db.toFixed(1)} dB)`);
  }

  // 44c) L2 gated to Advanced mode only
  const dskMatch = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', uiMode: 'desktop', matchFamily: 'any', f0Val: 1, f0Unit: 1e9, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 150, im: 0 } });
  assert.equal(dskMatch.solutions.some(s => s.family === 'L2'), false, 'Desktop mode must not emit 2-Stage L (L2)');
  const advMatch = synthesizeCircuits({ ...DEFAULT_GEN_CONFIG, category: 'match', uiMode: 'advanced', matchFamily: 'L2', f0Val: 1, f0Unit: 1e9, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 150, im: 0 } });
  assert.ok(advMatch.solutions.length > 0 && advMatch.solutions.every(s => s.family === 'L2'), 'Advanced mode must emit 2-Stage L (L2)');

  // 44d) RF Attenuator and Coupled Inductors (mutualL) S-parameters
  const att = createComp('atten'); att.val = 3; att.rlDb = 0;
  const attS3 = evalAttenS2P(att);
  assert.ok(Math.abs(20 * Math.log10(C.abs(attS3.s21)) + 3) < 1e-6, 'Attenuator 3 dB |S21| must be exactly -3 dB');
  assert.ok(C.abs(attS3.s11) < 1e-9 && C.abs(attS3.s22) < 1e-9, 'Matched attenuator (rlDb=0) must have S11=S22=0');
  att.val = 10; att.rlDb = 20;
  const attS10 = evalAttenS2P(att);
  assert.ok(Math.abs(20 * Math.log10(C.abs(attS10.s21)) + 10) < 1e-6, 'Attenuator 10 dB |S21| must be exactly -10 dB');
  assert.ok(Math.abs(20 * Math.log10(C.abs(attS10.s11)) + 20) < 1e-6, 'Attenuator finite RL=20 dB must give |S11|=-20 dB');

  const ml = createComp('mutualL'); ml.val = 10; ml.unit = 1e-9; ml.l2 = 10; ml.l2Unit = 1e-9; ml.k = 0.7; ml.dotInvert = false;
  const mlS = evalMutualLS2P(ml, 1e9, 50);
  const mlPwr = C.abs(mlS.s11) ** 2 + C.abs(mlS.s21) ** 2;
  assert.ok(Math.abs(mlPwr - 1) < 1e-9, `Coupled inductors must be lossless unitary (|S11|^2+|S21|^2=${mlPwr})`);
  assert.ok(Math.abs(C.abs(mlS.s21) - C.abs(mlS.s12)) < 1e-9, 'Coupled inductors must be reciprocal');
  const mlInv = { ...ml, dotInvert: true };
  const mlSInv = evalMutualLS2P(mlInv, 1e9, 50);
  const phaseDiff = Math.abs(Math.atan2(mlSInv.s21.im, mlSInv.s21.re) - Math.atan2(mlS.s21.im, mlS.s21.re));
  const phaseDiffWrapped = Math.min(phaseDiff, Math.abs(2 * Math.PI - phaseDiff));
  assert.ok(Math.abs(phaseDiffWrapped - Math.PI) < 1e-6, 'dotInvert must invert S21 phase by 180°');
  const mlZero = { ...ml, k: 0 };
  const mlS0 = evalMutualLS2P(mlZero, 1e9, 50);
  assert.ok(C.abs(mlS0.s21) < 1e-9, 'Uncoupled inductors (k=0) must have S21=0');
  assert.ok(Math.abs(C.abs(mlS0.s11) - 1) < 1e-9, 'Uncoupled inductor (k=0) must be purely reactive |S11|=1');

  // 44e) Preset JSON preserves enabled/disabled toggles & regions while clearing circuits
  state.showSchemProbes = true;
  state.showRectMetrics = true;
  state.targets.regions = [{ id: 1, kind: 'forbidden', scope: 'rect', metric: 's21', fStartMHz: 800, fStopMHz: 1200, op: 'le', val: -25, smithType: 'rl', enabled: true, label: '' }];
  const presetJson = exportProjectJSON({ presetOnly: true });
  resetState();
  importProjectJSON(presetJson);
  assert.equal(state.showSchemProbes, true, 'Preset must preserve showSchemProbes');
  assert.equal(state.showRectMetrics, true, 'Preset must preserve showRectMetrics');
  assert.equal(state.targets.regions.length, 1, 'Preset must preserve targets.regions');
  assert.equal(state.circuits.A.length, 0, 'Preset must clear circuits');
  resetState();
}

// 45. Tuner HP/BS Goals, Active VSWR=NaN, Extended Parasitic Stripping & Cross-Platform Project Sharing
{
  resetState();
  // 45a) Active reflection (|S11| > 1) produces VSWR = NaN instead of Infinity
  const actTs = parseTouchstone(`# GHz S RI R 50
1.0  1.20 0.0   2.0 0.0   0.0 0.0   0.0 0.0
2.0  1.20 0.0   2.0 0.0   0.0 0.0   0.0 0.0`);
  const actComp = createComp('touchstone');
  actComp.tsData = actTs;
  const stAct = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, loadMode: 'fixed' };
  const pmAct = evalPointMetrics([actComp], stAct, 1e9, interpTS);
  assert.equal(pmAct.isActiveRefl, true, '45a active reflection flag must be true');
  assert.ok(Number.isNaN(pmAct.vswr), `45a active reflection VSWR must be NaN, got ${pmAct.vswr}`);

  // 45b) stripParasiticsIfNeeded zeroes srf, nlEnabled, f3dbMHz, delayPs
  const indSrf = createComp('serL'); indSrf.val = 10; indSrf.unit = 1e-9; indSrf.srf = 2000; // MHz (2.0 GHz)
  const stIdeal = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, _ignoreParasitics: true };
  const stPara = { ...state, Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, _ignoreParasitics: false };
  const pmIdeal = evalPointMetrics([indSrf], stIdeal, 1.5e9, interpTS);
  const pmPara = evalPointMetrics([indSrf], stPara, 1.5e9, interpTS);
  const expectedX = 2 * Math.PI * 1.5e9 * 10e-9;
  assert.ok(Math.abs(pmIdeal.Zin.im - expectedX) < 1e-2, `45b stripped SRF must match ideal jωL (${expectedX}), got ${pmIdeal.Zin.im}`);
  assert.ok(pmPara.Zin.im > pmIdeal.Zin.im * 1.2, '45b non-stripped SRF must noticeably shift reactance upward near SRF');

  const ampNl = createComp('amp'); ampNl.val = 20; ampNl.f3dbMHz = 500; ampNl.nlEnabled = true; ampNl.pinDbm = 5; ampNl.op1dbDbm = 10;
  const pmAmpIdeal = evalPointMetrics([ampNl], stIdeal, 1e9, interpTS);
  const pmAmpNl = evalPointMetrics([ampNl], stPara, 1e9, interpTS);
  assert.ok(Math.abs(pmAmpIdeal.s21Db - 20) < 0.05, `45b stripped amp must be flat ideal 20 dB, got ${pmAmpIdeal.s21Db}`);
  assert.ok(pmAmpNl.s21Db < pmAmpIdeal.s21Db - 2, `45b non-stripped amp must roll off/compress, got ${pmAmpNl.s21Db}`);

  // 45c) Tuner hp_filter optimizes a 3-element HP T-network (serC - parL - serC)
  const hpC1 = createComp('serC'); hpC1.val = 10; hpC1.unit = 1e-12;
  const hpL1 = createComp('parL'); hpL1.val = 20; hpL1.unit = 1e-9;
  const hpC2 = createComp('serC'); hpC2.val = 10; hpC2.unit = 1e-12;
  const hpCfg = {
    ...DEFAULT_GEN_CONFIG,
    category: 'tune',
    tuneGoal: 'hp_filter',
    f0Val: 1.0,
    f0Unit: 1e9,
    Z0: 50,
    ZS: { re: 50, im: 0 },
    ZL: { re: 50, im: 0 },
    eSeries: 'off',
    tuneLockedIds: []
  };
  const hpRes = synthesizeTunedLabCircuit([hpC1, hpL1, hpC2], { Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' }, hpCfg);
  const hpExact = hpRes.solutions.find(s => s.id === 'gen-tune-exact');
  assert.ok(hpExact && hpExact.responseKind === 'hp', '45c Tuner hp_filter must return hp exact solution');
  const hpPass = evalPointMetrics(hpExact.comps, stIdeal, 3.0e9, interpTS);
  const hpCut = evalPointMetrics(hpExact.comps, stIdeal, 1.0e9, interpTS);
  const hpStop = evalPointMetrics(hpExact.comps, stIdeal, 0.4e9, interpTS);
  assert.ok(hpPass.s21Db > -1.0, `45c HP passband @ 3 GHz should be near 0 dB, got ${hpPass.s21Db.toFixed(2)} dB`);
  assert.ok(hpCut.s21Db < -1.0 && hpCut.s21Db > -6.0, `45c HP cutoff @ 1 GHz should be near -3 dB, got ${hpCut.s21Db.toFixed(2)} dB`);
  assert.ok(hpStop.s21Db < -15.0, `45c HP stopband @ 0.4 GHz should attenuate >15 dB, got ${hpStop.s21Db.toFixed(2)} dB`);

  // 45d) Tuner bs_filter optimizes a 3-element BS Pi-network (par_LC / ser_LC)
  const bsSub = createComp('seriesSubgroup');
  bsSub.groupType = 'parallel';
  bsSub.elements = [createSubElement('L'), createSubElement('C')];
  bsSub.elements[0].val = 15; bsSub.elements[0].unit = 1e-9;
  bsSub.elements[1].val = 1.0; bsSub.elements[1].unit = 1e-12;
  const bsCfg = {
    ...DEFAULT_GEN_CONFIG,
    category: 'tune',
    tuneGoal: 'bs_filter',
    f0Val: 1.0,
    f0Unit: 1e9,
    filterBwVal: 200,
    filterBwUnit: 1e6,
    Z0: 50,
    ZS: { re: 50, im: 0 },
    ZL: { re: 50, im: 0 },
    eSeries: 'off',
    tuneLockedIds: []
  };
  const bsRes = synthesizeTunedLabCircuit([bsSub], { Z0: 50, ZS: { re: 50, im: 0 }, ZL: { re: 50, im: 0 }, sourceMode: 'fixed', loadMode: 'fixed' }, bsCfg);
  const bsExact = bsRes.solutions.find(s => s.id === 'gen-tune-exact');
  assert.ok(bsExact && bsExact.responseKind === 'bs', '45d Tuner bs_filter must return bs exact solution');
  const bsNotch = evalPointMetrics(bsExact.comps, stIdeal, 1.0e9, interpTS);
  const bsPassLo = evalPointMetrics(bsExact.comps, stIdeal, 0.55e9, interpTS);
  const bsPassHi = evalPointMetrics(bsExact.comps, stIdeal, 1.8e9, interpTS);
  assert.ok(bsNotch.s21Db < -15.0, `45d BS notch @ 1 GHz should reject >15 dB, got ${bsNotch.s21Db.toFixed(2)} dB`);
  assert.ok(bsPassLo.s21Db > -1.5 && bsPassHi.s21Db > -1.5, `45d BS outer passbands should transmit near 0 dB, got ${bsPassLo.s21Db.toFixed(2)} / ${bsPassHi.s21Db.toFixed(2)} dB`);

  // 45e) Cross-platform project sharing: BOM strip, legacy unknown comp skipped, receiver uiMode/paneSizes preserved, transient keys stripped on export
  resetState();
  state.uiMode = 'desktop';
  state.paneSizes = { markerH: 130, schemH: 92, plotColSplit: 48, plotRowSplit: 52 };
  const mobProj = {
    app: 'SmithLab',
    version: '0.1',
    schemaVersion: 4,
    presetOnly: false,
    data: {
      uiMode: 'mobile',
      uiLayout: 'mobile',
      paneSizes: { markerH: 80, schemH: 64, plotColSplit: 30, plotRowSplit: 30 },
      activeWorkspace: 'lab',
      workspaces: {
        lab: {
          circuitOrder: ['A'],
          activeCircuit: 'A',
          circuits: {
            A: [
              { id: 101, type: 'serL', val: 5, unit: 1e-9, enabled: true, _ignoreParasitics: true },
              { id: 102, type: 'isolator', val: 1, enabled: true }
            ]
          }
        }
      }
    }
  };
  const bomText = '\uFEFF' + JSON.stringify(mobProj);
  assert.equal(inspectProjectJSON(bomText).ok, true, '45e inspectProjectJSON must handle UTF-8 BOM');
  const imp = importProjectJSON(bomText);
  assert.equal(imp.ok, true, '45e importProjectJSON must handle UTF-8 BOM');
  assert.equal(imp.skippedComps, 1, '45e legacy unknown type "isolator" must be skipped cleanly');
  assert.equal(state.uiMode, 'desktop', '45e regular project import must preserve receiver uiMode');
  assert.equal(state.paneSizes.schemH, 92, '45e regular project import must preserve receiver paneSizes');
  assert.equal(getComps('A').length, 1, '45e valid component must survive alongside skipped unknown type');

  const exportedRaw = exportProjectJSON();
  assert.ok(!exportedRaw.includes('"_ignoreParasitics"'), '45e exportProjectJSON must strip transient _ignoreParasitics');
  assert.ok(!exportedRaw.includes('"_idbKey"'), '45e exportProjectJSON must strip transient _idbKey');
  assert.ok(!exportedRaw.includes('"_ignoreTolerances"'), '45e exportProjectJSON must strip transient _ignoreTolerances');
  resetState();
}

// 46. Expanded Port Extension: units (ps / mm / deg), skin-effect loss scaling & Open/Short auto-delay
{
  const psOrig = 125;
  const er = 4.0;
  const f0 = 2.4e9;
  const mm = portExtPsToDisplay(psOrig, 'mm', er, f0);
  const psFromMm = portExtDisplayToPs(mm, 'mm', er, f0);
  assert.ok(Math.abs(psFromMm - psOrig) < 1e-6, '46 mm/ps roundtrip with ε_eff=4');
  assert.ok(Math.abs(mm - (125 * 0.299792458) / 2) < 1e-6, '46 physical length value');

  const deg = portExtPsToDisplay(psOrig, 'deg', er, f0);
  const psFromDeg = portExtDisplayToPs(deg, 'deg', er, f0);
  assert.ok(Math.abs(psFromDeg - psOrig) < 1e-6, '46 deg/ps roundtrip at 2.4 GHz');
  assert.ok(Math.abs(deg - 108) < 1e-6, '46 125 ps at 2.4 GHz = 108°');

  // Skin-effect loss scaling: α(f) = L0 * √(f/f0)
  const kAtF0 = evalPortExtLossLin(1.5, 1e9, 1e9);
  assert.ok(Math.abs(20 * Math.log10(kAtF0) - 1.5) < 1e-6, '46 loss compensation at f0 equals +1.5 dB');
  const kAt4F0 = evalPortExtLossLin(1.5, 4e9, 1e9);
  assert.ok(Math.abs(20 * Math.log10(kAt4F0) - 3.0) < 1e-6, '46 loss compensation at 4*f0 scales by sqrt(4)=2');

  // evalTouchstonePt with delay + loss on synthetic 2-port thru (S21 = 1, S11 = 0.5)
  const thruTs = {
    ports: 2,
    rRef: 50,
    fMin: 0.5e9,
    fMax: 4e9,
    data: [
      { f: 1e9, s11: { re: 0.5, im: 0 }, s21: { re: 0.5, im: 0 }, s12: { re: 0.5, im: 0 }, s22: { re: 0.5, im: 0 } },
      { f: 2e9, s11: { re: 0.5, im: 0 }, s21: { re: 0.5, im: 0 }, s12: { re: 0.5, im: 0 }, s22: { re: 0.5, im: 0 } }
    ]
  };
  const cExt = { tsData: thruTs, portExt1Ps: 125, portExt2Ps: 0, portExtLoss1: 1.0, portExtLoss2: 0.5 };
  const ptOut = evalTouchstonePt(cExt, 1e9, interpTS, 1e9);
  assert.ok(Math.abs(20 * Math.log10(C.abs(ptOut.s11) / 0.5) - 2.0) < 1e-6, '46 S11 boosted by 2*L1 = +2 dB');
  assert.ok(Math.abs(20 * Math.log10(C.abs(ptOut.s21) / 0.5) - 1.5) < 1e-6, '46 S21 boosted by L1+L2 = +1.5 dB');
  assert.ok(Math.abs(20 * Math.log10(C.abs(ptOut.s22) / 0.5) - 1.0) < 1e-6, '46 S22 boosted by 2*L2 = +1.0 dB');
  const expectedS11Ang = 2 * Math.PI * 1e9 * 2 * 125e-12;
  assert.ok(Math.abs(Math.atan2(ptOut.s11.im, ptOut.s11.re) - expectedS11Ang) < 1e-6, '46 S11 phase rotated by 2*w*t1');

  // Auto port extension phase-slope estimator on synthetic delayed open (tau = 125 ps)
  const trueTauPs = 125;
  const openData = [];
  for (let i = 0; i <= 20; i++) {
    const f = 1e9 + i * 250e6;
    const ph = -2 * Math.PI * f * 2 * trueTauPs * 1e-12;
    openData.push({ f, s11: { re: Math.cos(ph), im: Math.sin(ph) } });
  }
  const est = estimateAutoPortExtPs({ ports: 1, fMin: 1e9, fMax: 6e9, data: openData }, 1);
  assert.ok(est !== null && Math.abs(est - trueTauPs) < 0.05, `46 auto-delay should recover ${trueTauPs} ps, got ${est}`);
}

console.log('ALL 46 RF MATH, EXPRESSION, TOLERANCE, TEMPLATES, TOUCHSTONE, KUROKAWA AUDIT, E-SERIES, GENERATOR, SI, TOUCHSTONE/PLOT AUDIT, UX/RF BLOCK, CROSS-PLATFORM & PORT EXT TESTS PASSED!');

