# SmithLab – Calculation Inventory (for review)

Paths relative to repo root. Line numbers are approximate (function start). Existing tests: `scripts/test-math.mjs` (43 sections). Run `node scripts/test-math.mjs`.
Review priority: **A** (core RF/Touchstone correctness) > **B** (synthesis/optimisation) > **C** (display/formatting/geometry).

## A1. Core RF math – `js/rf-math.js`
| Area | Functions (line) | What to verify |
|---|---|---|
| Γ ↔ Z/Y | zToG 105, gToZ 110, gToY 115, yToG 120, calcRefl 153 | Γ=(Z−Z0)/(Z+Z0), complex Z0/source, edge cases Z→∞/0 |
| Source/Kurokawa (complex ports) | getSourceZ 126, isKurokawa 139, isLoadKurokawa 149, calcMismatchCircle 163, getLoadZ 478 | Power-wave reflection for complex Zs/ZL, mismatch circles |
| Unit conversion | physToM 95, unitLabel* 71–86 | mm/mil/in/etc to metres |
| 2-port conversions | starS2P 179, renormS2P 191, s2pToABCD 258, abcdToS2P 270, abcdToPortS2P 285 | Standard S↔ABCD, renormalisation to arbitrary/complex refs, port impedances |
| Element impedances | lumpedZ 356 (L, C, R, ESR/ESL/Q parasitics), stageBranchImpedance 384, getTLParams 336, isShunt 328 | Series/shunt topology, Q models, TL (Z0, electrical length vs f/f0, loss) |
| ABCD per component | compABCD 421, evalTouchstonePt 411, compS2P 705 | Series/shunt/TL/stub/transformer(reverse)/Touchstone block/subgroup |
| Cascade | resolveEffectiveCascade 500, stripParasiticsIfNeeded 488, cascadeABCD 693, cascadeS2P 719, calcPortS2P 732, isOnePortNetwork 751 | ABCD multiplication order, 1-port handling |
| Smith trace stepping | evalStep 521, computeNet 618, computeNetReverse 667 | Impedance path along each element (arc subdivision), forward/reverse |
| Frequency grid | buildPlotFreqGrid 755 | Point density, inclusion of f0/markers/Touchstone points |
| Metrics | computeOutputRefl 833, evalPointMetrics 839 | S11/S22/S21/VSWR/RL/IL/delay formulae |
| Expression parser | evalMathExpr 857, parseFreqExpr 1484 | Safe arithmetic, SI suffixes, precedence |
| Tolerances | getToleranceSpecs 978, halton 1022, cloneCompsWithFactors 1034, buildToleranceEnsemble 1054, convexHull2D 1113, evalToleranceAtF0 1164, evalToleranceSweep 1206 | Quasi-MC sampling, distribution mapping, envelope/hull |
| Targets/goals | evalTargetsScoped 1305 | Pass/fail logic for RL/IL/gain targets over bands |
| E-series | snapToESeries 1744, stepESeries 1764, buildESeriesGrid 1792, findNearestESeriesIdx 1822, stepDecimals 1685, fmtStepVal 1697 | E3–E192 value tables, decade handling, steps |

## A2. Touchstone I/O – `js/touchstone.js`
- parseTouchstone 229: option line (Hz/kHz/MHz/GHz, S/Y/Z/G/H, RI/MA/DB, R ref), v1 vs v2 (`[Reference]`, `[Number of Ports]`), 2-port data order (S21 before S12), comments, BOM, multi-line N-port.
- convertYZToS 154, renormTwoPortPerPortRef 212: Y/Z→S, per-port reference renorm.
- interpTS 481 / interpComplexPolarAware 459: interpolation between points (magnitude/unwrapped phase).
- ensureTouchstoneStepMeta 415: step size / sweep metadata.
- buildS1PText 551, buildS2PText 531, fmtSParamPair 509, pickExportFreqUnit 523: export numeric formatting/round-trip.
- generateSampleS1P 123 / generateSampleS2P 44: synthetic data models.

## B. Generator/synthesis – `js/generator.js`
- Rounding/E-series snapping: genRound 100, genSnapNumber 265, genStepNumber 275, genSnapCompsToESeries 323, genFallbackSnapVal 245, genApplyUnitAfterSnap 314.
- Reactance→component: genMakeReactanceComp 219, genMakeL/C/R/SubL/SubC/TL 120–175.
- Merge/analysis: genMergeAdjacentComps 355, genAnalyzeDc 406, genClassifyMatchResponse 436.
- Evaluation/checking: genEvalAndCheck 479 (spec pass/fail), genBuildSolution 605, genSortSolutions 2540.
- Matching: genSolveLSection 676, genSynthesizeL 731 / L2 779 (Q, 2-element L networks), Pi 848, T 897 (Q-based design), QWave 941 (λ/4, Z0=√(ZsZL)), Single/stub 1022/1079 (stub length/position), genSynthesizeMatchFilter 1714.
- Filters: genComputeFilterPrototype 1138 (Butterworth/Chebyshev/Bessel/etc. g-values), genBuildFilterComps 1187 (LP/HP/BP/BS transformations), genMakeSubgroupTank 1175, genStopbandOmega 1225, genCalcAutoOrder 1244, genSynthesizeFilters 1294.
- Other: genSynthesizeAtten 1432 (pi/T attenuator), genSynthesizeSplitter 1553 (Wilkinson/resistive), genSynthesizeBias 1621 (bias tee/RFC/DC block).
- Tuning/optimisation: genExtractTuneVars 1967, genBuildTuneCostFn 2068, genNelderMeadOptimize 2195, synthesizeTunedLabCircuit 2330.

## C. Other calculation sites
| File | Functions | Notes |
|---|---|---|
| `js/templates.js` | roundSig 6, makeL/C/R/SubL/SubC 25–69, template value formulas | Template component values from f0, Z0 |
| `js/state.js` | getTargetRho 946, getMarkerSweepBounds 941, copyGeneratedToLab 746, transferCircuitToLab 672 | Γ target, value transfer precision |
| `js/markers.js` | clampMarkerFreq 17, delta markers, marker readouts | Frequency clamping, Δ calc |
| `js/smith-canvas.js` | smInterpPt 15, computeSmithR0 65, renderSmithTo 89 (grid circles, VSWR/Q circles, pixel↔Γ maps, mismatch circles, tolerance hulls, band highlighting) | Geometry of constant R/X circles, hit-testing |
| `js/rect-canvas.js` | rcInterpY 8, rcEvalSamplePt 36, fmtDelay 63, niceTicks 90, renderRectTo 118 | dB/phase/unwrapped phase/group delay (−dφ/dω), VSWR, axes scaling |
| `js/ui-helpers.js` | uiFmtDeltaZ 65, uiFmtDeltaRefl 95, chooseNiceFreqUnit 44, commitExprInput 128 | Delta formatting, unit choice |
| `js/app.js` | Sweep/step handling, unit input conversion, sweep/point count logic, Touchstone sweep expansion, VSWR/RL derived readouts | grep `Math.`, `log10`, `Math.hypot`, `Math.atan2` for remaining sites |
| `js/ui-components.js`, `js/schematic.js` | Value stepping, unit scaling, SI display | Display-only |
| `js/generator-ui.js` | Parameter→config conversion (units, bandwidth %, Q) | |

## D. Formatting (display only, verify no precision loss)
rf-math.js: fmtFreq 1432, fmtEngSI 1467, fmtZ 1534, fmtImpedance 1563 (R+jX / polar / normalised), fmtRefl 1604 (MA/RI/dB), fmtESeriesVal 1841, fmtIsoNum 1383.

## E. Suggested review checklist
1. Sign/phase conventions (e^{jωt}, X>0 inductive), complex-port power-wave formulas.
2. Touchstone: RI/MA/DB conversion, S21/S12 order, Z/Y/H→S, renormalisation, interpolation of phase wrap.
3. ABCD of every element incl. TL with loss; transformer; shunt stub open/short.
4. Q/ESR models for L, C; tolerance distributions.
5. Filter prototype g-values and frequency/impedance scaling; auto-order formulas.
6. Group delay and unwrapping; VSWR near |Γ|→1.
7. E-series tables correctness (E24 vs E96 rounding values).
8. Optimiser cost function bounds/convergence.

## Review status (2026-12-19)
- Hand-checked against textbook formulas: Γ/Z/Y, Kurokawa power-wave renormalization, Frickey ABCD→S, Redheffer star product, S↔ABCD, element/TL/stub/transformer models, Touchstone parsing (RI/MA/DB, defaults, data order, Z/Y→S, per-port reference), interpolation, group delay, tolerance sampling, E-series tables (IEC 60063), L/Pi/T/λ/4/stub matching, Butterworth/Chebyshev/Bessel prototypes and LP/HP/BP/BS transforms, attenuator/splitter/bias formulas.
- `scripts/verify-math.mjs`: 414 independent numerical cross-checks (matrix-based Kurokawa reference, closed-form filter responses, all match candidates RL ≥ 30 dB, pads, round-trip export).
- Fixed: v2 Z/Y Touchstone with unequal per-port [Reference] was renormalized twice; expression parser now gives −2^2 = −4.
- Known approximations (by design): tolerance envelope uses corner/Halton sampling (not exhaustive for >4 toleranced parts); Touchstone interpolation is linear in magnitude/phase and holds edge values outside the file's range; VSWR display capped at 999; H/G-parameter files are rejected.
