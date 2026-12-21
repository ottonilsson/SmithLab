// =========================================================================
// COMPONENT LIST, INSPECT GRID, THUMB-ONLY SLIDER GUARD, LONG-PRESS DND & GROUPS
// =========================================================================
import { COMP_LABELS, getTLParams, evalAmpS2P, subElemShortLbl, subgroupTitle, fmtFreq, fmtFreqSpan, fmtStepVal, compShortLbl, evalMathExpr, isESeriesCompType, snapToESeries, stepESeries, buildESeriesGrid, findNearestESeriesIdx, fmtESeriesVal, getCompDesignator, portExtPsToDisplay, portExtDisplayToPs, estimateAutoPortExtPs } from './rf-math.js';
import { parseTouchstone, parseTouchstoneFile, generateSampleS2P, generateSampleS1P, generateSampleActiveS2P } from './touchstone.js';
import { buildMiniInspectLadderSVG } from './schematic.js';
import {
  state, CIRCUIT_KEYS, getComps, getCircuitKeys, getCircuitMeta, getFreqHz,
  isLumpedSingle, createSubElement, promoteToSubgroup, simplifySubgroupIfSingle
} from './state.js';

const R_UNIT_OPTS = [[1e-3, 'mΩ'], [1, 'Ω'], [1e3, 'kΩ'], [1e6, 'MΩ']];
const L_UNIT_OPTS = [[1e-12, 'pH'], [1e-9, 'nH'], [1e-6, 'µH'], [1e-3, 'mH'], [1, 'H']];
const C_UNIT_OPTS = [[1e-18, 'aF'], [1e-15, 'fF'], [1e-12, 'pF'], [1e-9, 'nF'], [1e-6, 'µF'], [1e-3, 'mF']];

function fmtPortExtDisp(ps, mode, er, f0Hz) {
  const raw = portExtPsToDisplay(Number(ps) || 0, mode, er, f0Hz);
  if (Math.abs(raw) < 1e-9) return '';
  return String(Number(raw.toPrecision(6)));
}

function buildPortExtHtml(c, is2Port, opts = {}) {
  const isInspect = Boolean(opts.isInspect);
  const kAttr = isInspect ? ` data-ikey="${escHtml(opts.key || '')}"` : '';
  const actAttr = isInspect ? 'data-iact' : 'data-act';
  const actPfx = isInspect ? 'ext-' : 'ts-ext-';
  const inpCls = isInspect ? 'inspect-ext-inp' : 'ts-ext-inp';
  const inpAttr = isInspect ? 'data-iext' : 'data-ts-ext';
  const mode = ['ps', 'mm', 'deg'].includes(c.portExtMode) ? c.portExtMode : 'ps';
  const er = (Number.isFinite(Number(c.portExtEr)) && Number(c.portExtEr) >= 1) ? Number(c.portExtEr) : 1;
  const f0Hz = getFreqHz();
  const ext1 = Number(c.portExt1Ps) || 0;
  const ext2 = Number(c.portExt2Ps) || 0;
  const loss1 = Number(c.portExtLoss1) || 0;
  const loss2 = Number(c.portExtLoss2) || 0;
  const linked = Boolean(is2Port && c.portExtLinked);
  const isOpen = Boolean(c.portExtOpen);
  const hasAny = ext1 !== 0 || loss1 !== 0 || (is2Port && (ext2 !== 0 || loss2 !== 0));
  const hasMoreCfg = loss1 !== 0 || (is2Port && loss2 !== 0) || er !== 1 || linked;
  const v1 = fmtPortExtDisp(ext1, mode, er, f0Hz);
  const v2 = fmtPortExtDisp(ext2, mode, er, f0Hz);
  const unitLabel = mode === 'deg' ? '°@f₀' : mode;
  return `<div class="ts-ext-wrap${isInspect ? ' inspect-ext-wrap' : ''}">
    <div class="ts-ext-row" title="Port Extension / De-embedding (+ removes fixture delay/loss toward DUT, − adds fixture delay/loss)">
      <span class="sub-lbl">${isInspect ? 'Ext' : 'Port Ext'}</span>
      <label class="ts-ext-fld"><span class="mono sub-lbl">P1</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr ${inpCls}" ${inpAttr}="1"${kAttr} value="${v1}" placeholder="0" /></label>
      ${is2Port ? `<label class="ts-ext-fld"><span class="mono sub-lbl">P2</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr ${inpCls}" ${inpAttr}="2"${kAttr} value="${v2}" placeholder="0" ${linked ? 'disabled title="Linked to P1"' : ''} /></label>` : ''}
      <select class="rf-select ts-ext-unit" ${isInspect ? 'data-iext-mode="1"' : 'data-ts-ext-mode="1"'}${kAttr} title="Extension unit (ps, physical length mm, or electrical degrees at f₀)">
        <option value="ps" ${mode === 'ps' ? 'selected' : ''}>ps</option>
        <option value="mm" ${mode === 'mm' ? 'selected' : ''}>mm</option>
        <option value="deg" ${mode === 'deg' ? 'selected' : ''}>°@f₀</option>
      </select>
      <div class="ts-ext-actions">
        ${(ext1 !== 0 || (is2Port && ext2 !== 0)) ? `<button type="button" class="btn btn-xs ts-ext-btn" ${actAttr}="${actPfx}neg"${kAttr} title="Flip extension sign (+ ↔ −)">±</button>` : ''}
        ${hasAny ? `<button type="button" class="btn btn-xs ts-ext-reset" ${actAttr}="${actPfx}reset"${kAttr} title="Clear port extensions &amp; loss">0</button>` : ''}
        <button type="button" class="btn btn-xs ts-ext-btn ${(isOpen || hasMoreCfg) ? 'active' : ''}" ${actAttr}="${actPfx}more"${kAttr} title="More port extension options (ε_eff, loss, link, auto)">⋯</button>
      </div>
    </div>
    ${isOpen ? `<div class="ts-ext-more">
      <label class="ts-ext-fld" title="Effective dielectric constant ε_eff (used for mm unit conversion)"><span class="mono sub-lbl">ε<sub>eff</sub></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr ts-ext-inp-sm" ${isInspect ? 'data-iext-opt="er"' : 'data-ts-ext-opt="er"'}${kAttr} value="${er}" /></label>
      <label class="ts-ext-fld" title="Fixture insertion loss at f₀ (+dB compensates/removes loss, scales as √(f/f₀))"><span class="mono sub-lbl">L1</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr ts-ext-inp-sm" ${isInspect ? 'data-iext-opt="loss1"' : 'data-ts-ext-opt="loss1"'}${kAttr} value="${loss1 !== 0 ? loss1 : ''}" placeholder="0" /><span class="mono sub-lbl">dB</span></label>
      ${is2Port ? `<label class="ts-ext-fld" title="Port 2 fixture insertion loss at f₀ (dB)"><span class="mono sub-lbl">L2</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" class="rf-input rf-num-expr ts-ext-inp-sm" ${isInspect ? 'data-iext-opt="loss2"' : 'data-ts-ext-opt="loss2"'}${kAttr} value="${loss2 !== 0 ? loss2 : ''}" placeholder="0" ${linked ? 'disabled' : ''} /><span class="mono sub-lbl">dB</span></label>` : ''}
      ${is2Port ? `<label class="ts-ext-link-lbl" title="Mirror P1 delay and loss to P2"><input type="checkbox" class="chk-blue" ${isInspect ? 'data-iext-link="1"' : 'data-ts-ext-link="1"'}${kAttr} ${linked ? 'checked' : ''} />Link P1=P2</label>` : ''}
      <button type="button" class="btn btn-xs ts-ext-btn" ${actAttr}="${actPfx}auto"${kAttr} title="Estimate electrical delay from Open/Short phase slope (${unitLabel})">Auto</button>
    </div>` : ''}
  </div>`;
}

function unitOptionsHtml(opts, curVal) {
  const v = Number(curVal) || opts[1][0];
  return opts.map(([u, lbl]) => {
    const sel = Math.abs(v - u) / Math.max(u, 1e-24) < 1e-3 ? 'selected' : '';
    return `<option value="${u}" ${sel}>${lbl}</option>`;
  }).join('');
}

function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function flashInvalid(el, msg, showToastFn) {
  if (el) {
    el.classList.remove('input-invalid');
    void el.offsetWidth;
    el.classList.add('input-invalid');
    clearTimeout(el._invTimer);
    el._invTimer = setTimeout(() => el.classList.remove('input-invalid'), 950);
  }
  if (showToastFn && msg) showToastFn(msg);
}

function evalFieldExpr(el, {
  getPrev,
  min = -Infinity,
  max = Infinity,
  minExclusive = false,
  allowEmpty = false,
  emptyVal = 0,
  format = v => String(v),
  label = 'Value',
  validate = null,
  showToastFn,
  onValid
}) {
  if (!el) return false;
  const raw = String(el.value ?? '').trim();
  if (!raw) {
    if (allowEmpty) {
      el.classList.remove('input-invalid');
      onValid(emptyVal, true);
      return true;
    }
    const prev = getPrev();
    el.value = format(prev);
    flashInvalid(el, `${label} cannot be empty`, showToastFn);
    return false;
  }
  const ev = evalMathExpr(raw);
  if (!ev.ok) {
    const prev = getPrev();
    el.value = format(prev);
    flashInvalid(el, `${label}: ${ev.error}`, showToastFn);
    return false;
  }
  const v = ev.value;
  if ((minExclusive ? !(v > min) : v < min) || v > max) {
    const prev = getPrev();
    el.value = format(prev);
    const rangeTxt = Number.isFinite(max) && Number.isFinite(min)
      ? `between ${min} and ${max}`
      : (Number.isFinite(min) ? `${minExclusive ? '>' : '≥'} ${min}` : `≤ ${max}`);
    flashInvalid(el, `${label} must be ${rangeTxt}`, showToastFn);
    return false;
  }
  if (validate) {
    const err = validate(v);
    if (err) {
      const prev = getPrev();
      el.value = format(prev);
      flashInvalid(el, `${label}: ${err}`, showToastFn);
      return false;
    }
  }
  el.classList.remove('input-invalid');
  el.value = format(v);
  onValid(v, false);
  return true;
}

function getCompUnitLabel(c) {
  if (!c) return '';
  if (c.type === 'serR' || c.type === 'parR') {
    const u = Number(c.unit) || 1;
    const hit = R_UNIT_OPTS.find(([val]) => Math.abs(val - u) / Math.max(val, 1e-18) < 1e-3);
    return hit ? hit[1] : 'Ω';
  }
  if (c.type === 'serL' || c.type === 'parL' || c.type === 'mutualL') {
    const u = Number(c.unit) || 1e-9;
    const hit = L_UNIT_OPTS.find(([val]) => Math.abs(val - u) / Math.max(val, 1e-18) < 1e-3);
    return hit ? hit[1] : 'nH';
  }
  if (c.type === 'serC' || c.type === 'parC') {
    const u = Number(c.unit) || 1e-12;
    const hit = C_UNIT_OPTS.find(([val]) => Math.abs(val - u) / Math.max(val, 1e-24) < 1e-3);
    return hit ? hit[1] : 'pF';
  }
  if (c.type === 'qwave') return 'Ω';
  if (c.type === 'transformer') return ':1';
  if (c.type === 'atten' || c.type === 'amp') return 'dB';
  if (['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'].includes(c.type)) {
    return c.lenMode === 'phys' ? (c.physUnit || (state.unitSystem === 'imperial' ? 'mil' : 'mm')) : (c.lenUnit === 'lam' ? 'λ' : '°');
  }
  return '';
}

function getSubElemUnitLabel(el) {
  if (!el) return '';
  const opts = el.kind === 'R' ? R_UNIT_OPTS : (el.kind === 'L' ? L_UNIT_OPTS : C_UNIT_OPTS);
  const def = el.kind === 'R' ? 1 : (el.kind === 'L' ? 1e-9 : 1e-12);
  const u = Number(el.unit) || def;
  const hit = opts.find(([val]) => Math.abs(val - u) / Math.max(val, 1e-24) < 1e-3);
  return hit ? hit[1] : opts[1][1];
}

function buildTolDrawerHtml(tolVal, tolMode, unitLbl, { eid = null } = {}) {
  const v = Number(tolVal) > 0 ? Number(tolVal) : 0;
  const mode = tolMode === 'abs' ? 'abs' : 'pct';
  const dataEid = eid !== null ? `data-eid="${eid}"` : '';
  const pctPresets = [1, 2, 5, 10];
  return `<div class="comp-tol-drawer adv-only" data-stop-card="1">
    <div class="tol-top-row">
      <span class="sub-lbl">Tolerance ±</span>
      <div class="tol-inp-grp">
        <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${v > 0 ? v : ''}" placeholder="0" class="rf-input rf-num-expr tol-val-inp" ${dataEid} />
        <div class="seg seg-mini tol-unit-seg">
          <button class="${mode === 'pct' ? 'active' : ''}" data-tol-mode="pct" ${dataEid}>%</button>
          <button class="${mode === 'abs' ? 'active' : ''}" data-tol-mode="abs" ${dataEid}>${escHtml(unitLbl || 'unit')}</button>
        </div>
      </div>
    </div>
    <div class="tol-chips">
      ${pctPresets.map(p => `<button class="tol-chip ${mode === 'pct' && Math.abs(v - p) < 1e-9 ? 'active' : ''}" data-tol-chip="${p}" ${dataEid}>±${p}%</button>`).join('')}
      <button class="tol-chip ${v === 0 ? 'active' : ''}" data-tol-chip="0" ${dataEid}>Off</button>
      ${mode === 'pct' && v > 0 ? `<button class="btn btn-xs tol-apply-all" data-tol-apply-all="1" title="Apply ±${v}% to all tunable components in this circuit">Apply to all</button>` : ''}
    </div>
  </div>`;
}

function uicSyncESGridSlider(rangeEl, v, minBound, maxBound, series) {
  if (!rangeEl || rangeEl.dataset.esGrid !== '1' || !series) return false;
  let grid = Array.isArray(rangeEl._esGrid) ? rangeEl._esGrid : [];
  const nVal = Number(v);
  const checkV = Number.isFinite(nVal) && nVal > 0 ? nVal : 1e-4;
  if (!grid.length || checkV < grid[0] || checkV > grid[grid.length - 1]) {
    const bLo = Number(minBound);
    const bHi = Number(maxBound);
    const lo = Math.min(Number.isFinite(bLo) && bLo > 0 ? bLo : checkV, checkV);
    const hi = Math.max(Number.isFinite(bHi) && bHi > 0 ? bHi : checkV, checkV);
    grid = buildESeriesGrid(lo, hi, series);
    rangeEl._esGrid = grid;
    rangeEl.min = '0';
    rangeEl.max = String(Math.max(0, grid.length - 1));
  }
  const idx = findNearestESeriesIdx(grid, checkV);
  if (idx >= 0) rangeEl.value = String(idx);
  return true;
}

function uicSubElemDeltaCue(el) {
  if (!el || !Number.isFinite(el.baseVal) || Math.abs(el.val - el.baseVal) <= 1e-6) return '';
  const dv = el.val - el.baseVal;
  const sign = dv < 0 ? '−' : '+';
  let magStr = fmtStepVal(Math.abs(dv), el.step || 0.1);
  if (parseFloat(magStr) === 0) magStr = String(Number(Math.abs(dv).toPrecision(3)));
  return `(Δ${sign}${magStr})`;
}

function uicSubElemTabHtml(el, isDelta) {
  const base = escHtml(subElemShortLbl(el));
  if (!isDelta) return base;
  const cue = uicSubElemDeltaCue(el);
  return cue ? `${base} <span style="color:var(--orange);">${escHtml(cue)}</span>` : base;
}

function uicSubElemSummary(el, isDelta) {
  const base = subElemShortLbl(el);
  if (!isDelta) return base;
  const cue = uicSubElemDeltaCue(el);
  return cue ? `${base} ${cue}` : base;
}

function uicApplySubNudge(cardEl, el, eid, dir, isDelta) {
  if (!el) return;
  const numP = cardEl.querySelector(`.grp-val-num[data-eid="${eid}"]`);
  const slP = cardEl.querySelector(`.grp-val-range[data-eid="${eid}"]`);
  const step = el.step || 0.1;
  if (isDelta) {
    if (!Number.isFinite(el.baseVal)) el.baseVal = el.val;
    const elBaseV = el.baseVal;
    el.val = Math.max(0.0001, Math.round((el.val + dir * step) * 1e6) / 1e6);
    const disp = el.val - elBaseV;
    if (numP) numP.value = fmtStepVal(disp, step);
    if (slP) {
      const sMin = parseFloat(slP.min);
      const sMax = parseFloat(slP.max);
      const lo = Number.isFinite(sMin) ? sMin : disp;
      const hi = Number.isFinite(sMax) ? sMax : disp;
      slP.value = Math.max(lo, Math.min(hi, disp));
    }
  } else {
    const esGrp = (state.eSeriesSnap && state.eSeriesSnap !== 'off' && isESeriesCompType(el.kind)) ? state.eSeriesSnap : null;
    el.val = esGrp
      ? Math.max(0.0001, stepESeries(el.val, esGrp, dir))
      : Math.max(0.0001, Math.round((el.val + dir * step) * 1e6) / 1e6);
    if (numP) numP.value = esGrp ? fmtESeriesVal(el.val, esGrp) : fmtStepVal(el.val, step);
    if (slP) {
      if (!uicSyncESGridSlider(slP, el.val, el.min, el.max, esGrp)) {
        slP.value = Math.max(el.min, Math.min(el.max, el.val));
      }
    }
  }
}

export function guardSlider(el) {
  if (!el || el._rfGuarded) return;
  el._rfGuarded = true;

  let blocked = false;
  let v0 = el.value;

  const nearThumb = (clientX) => {
    const r = el.getBoundingClientRect();
    const min = parseFloat(el.min);
    const max = parseFloat(el.max);
    const val = parseFloat(el.value);
    const lo = Number.isFinite(min) ? min : 0;
    const hi = Number.isFinite(max) ? max : 100;
    const cur = Number.isFinite(val) ? val : lo;
    const frac = hi > lo ? Math.max(0, Math.min(1, (cur - lo) / (hi - lo))) : 0;
    const thumbX = r.left + 9 + frac * Math.max(1, r.width - 18);
    return Math.abs(clientX - thumbX) <= 22;
  };

  el.addEventListener('pointerdown', (e) => {
    v0 = el.value;
    if (!nearThumb(e.clientX)) {
      blocked = true;
      e.preventDefault();
    } else {
      blocked = false;
    }
  });

  const resetBlock = () => { blocked = false; };
  el.addEventListener('pointerup', resetBlock);
  el.addEventListener('pointercancel', resetBlock);
  el.addEventListener('keydown', resetBlock);

  el.addEventListener('input', (e) => {
    if (blocked) {
      el.value = v0;
      e.stopImmediatePropagation();
    }
  }, true);
}

let dragState = null;
let lastDragEndTs = 0;

export function attachHoldRepeat(btn, onStep, onCommit = null, handleClick = true) {
  if (!btn || btn._holdBound) return;
  btn._holdBound = true;
  let holdTimer = null;
  let repTimer = null;

  const stop = () => {
    const did = Boolean(btn._holdRepeated);
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (repTimer) { clearInterval(repTimer); repTimer = null; }
    if (did && onCommit) onCommit();
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    btn._holdRepeated = false;
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (repTimer) { clearInterval(repTimer); repTimer = null; }
    holdTimer = setTimeout(() => {
      holdTimer = null;
      btn._holdRepeated = true;
      onStep(true);
      repTimer = setInterval(() => onStep(true), 65);
    }, 340);
  });

  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('pointerleave', stop);

  if (handleClick) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (btn._holdRepeated) {
        btn._holdRepeated = false;
        return;
      }
      onStep(false);
      if (onCommit) onCommit();
    });
  }
}

export function wasRecentDrag() {
  return Date.now() - lastDragEndTs < 260;
}

function startCardDrag(compId, pointerId, clientY, onReorder) {
  const list = document.getElementById('component-list');
  const controlPane = document.getElementById('control-pane');
  const comps = getComps();
  const fromOrigIdx = comps.findIndex(c => c.id === compId);
  if (fromOrigIdx < 0) return;
  const fromDomIdx = comps.length - 1 - fromOrigIdx;

  const cardEl = document.getElementById(`card-${compId}`);
  if (!cardEl) return;

  if (navigator.vibrate) {
    try { navigator.vibrate(18); } catch (_) {}
  }
  cardEl.classList.add('dragging-card');
  document.body.style.userSelect = 'none';

  const indicator = document.createElement('div');
  indicator.className = 'drop-indicator';

  dragState = { compId, fromDomIdx, toDomIdx: fromDomIdx, cardEl, indicator, pointerId, lastY: clientY };

  let autoScrollRaf = null;
  const tickAutoScroll = () => {
    if (!dragState || !controlPane) return;
    const pr = controlPane.getBoundingClientRect();
    const edge = 48;
    const y = dragState.lastY;
    if (y < pr.top + edge) {
      controlPane.scrollTop -= Math.max(2, ((pr.top + edge - y) / edge) * 9);
      updateDropPos(y);
    } else if (y > pr.bottom - edge) {
      controlPane.scrollTop += Math.max(2, ((y - (pr.bottom - edge)) / edge) * 9);
      updateDropPos(y);
    }
    autoScrollRaf = requestAnimationFrame(tickAutoScroll);
  };

  const updateDropPos = (y) => {
    if (!dragState) return;
    dragState.lastY = y;
    const cards = [...list.querySelectorAll('.comp-card')];
    let targetIdx = cards.length;
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        targetIdx = i;
        break;
      }
    }
    dragState.toDomIdx = targetIdx;
    if (indicator.parentNode) indicator.parentNode.removeChild(indicator);
    if (targetIdx >= cards.length) list.appendChild(indicator);
    else list.insertBefore(indicator, cards[targetIdx]);
  };

  const onTouchMove = (e) => {
    if (!dragState) return;
    e.preventDefault();
    if (e.touches && e.touches.length) {
      updateDropPos(e.touches[0].clientY);
    }
  };

  const onPointerMove = (e) => {
    if (!dragState) return;
    if (e.pointerType === 'touch') return;
    updateDropPos(e.clientY);
  };

  const onEnd = () => {
    if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
    document.removeEventListener('touchmove', onTouchMove, { passive: false });
    document.removeEventListener('touchend', onEnd);
    document.removeEventListener('touchcancel', onEnd);
    document.body.style.userSelect = '';

    if (!dragState) return;
    const { fromDomIdx: fDom, toDomIdx: tDom, cardEl: ce, indicator: ind } = dragState;
    ce.classList.remove('dragging-card');
    if (ind.parentNode) ind.parentNode.removeChild(ind);
    dragState = null;
    lastDragEndTs = Date.now();

    let destDom = tDom;
    if (destDom > fDom) destDom -= 1;
    if (destDom !== fDom && destDom >= 0 && destDom < comps.length) {
      const rev = [...comps].reverse();
      const [moved] = rev.splice(fDom, 1);
      rev.splice(destDom, 0, moved);
      rev.reverse();
      comps.splice(0, comps.length, ...rev);
      onReorder();
    }
  };

  updateDropPos(clientY);
  autoScrollRaf = requestAnimationFrame(tickAutoScroll);
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onEnd);
  document.addEventListener('touchcancel', onEnd);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
}

function attachLongPressDrag(handleEl, compId, onReorder) {
  let timer = null;
  let mouseArmed = false;
  let startX = 0;
  let startY = 0;
  let activePtrId = null;

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    mouseArmed = false;
  };

  handleEl.addEventListener('contextmenu', (e) => e.preventDefault());

  handleEl.addEventListener('pointerdown', (e) => {
    if (getComps().length < 2) return;
    if (e.target.closest('button, input, select, label')) return;
    startX = e.clientX;
    startY = e.clientY;
    activePtrId = e.pointerId;
    clearTimer();
    if (e.pointerType !== 'touch') {
      mouseArmed = true;
    } else {
      timer = setTimeout(() => {
        timer = null;
        startCardDrag(compId, activePtrId, startY, onReorder);
      }, 240);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePtrId) return;
    if (mouseArmed) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 5) {
        mouseArmed = false;
        startCardDrag(compId, activePtrId, e.clientY, onReorder);
      }
      return;
    }
    if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
      clearTimer();
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerId === activePtrId) clearTimer();
  });
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerId === activePtrId) clearTimer();
  });
}

export function renderCompList(callbacks) {
  const {
    onSelect,
    onActivateComp,
    onUpdateComp,
    onPushHistory,
    onToggleDrawer,
    onToggleComp,
    onDeleteComp,
    onNudgeComp,
    onOpenColorPop,
    onOpenTypePop,
    onOpenTSInfo,
    onOpenInfo,
    onReorder,
    onShowToast,
    onUpdateAll,
    onDropFileOnComp,
    onOpenSnpPortPicker
  } = callbacks;

  const comps = getComps();
  const circMeta = getCircuitMeta(state.activeCircuit);
  const isCircuitLocked = Boolean(circMeta && circMeta.locked);
  const isDelta = Boolean(circMeta && circMeta.deltaMode && !state._ignoreParasitics);
  const labSec = document.getElementById('lab-net-section');
  if (labSec) labSec.classList.toggle('net-locked', isCircuitLocked);
  const list = document.getElementById('component-list');
  document.getElementById('btn-clear-comps').classList.toggle('hidden', comps.length === 0);
  document.getElementById('reorder-hint').classList.toggle('hidden', comps.length < 2);
  if (!comps.length) {
    list.innerHTML = '';
    return;
  }

  const f0Hz = getFreqHz();
  const eSeries = (!state._ignoreParasitics && state.eSeriesSnap && state.eSeriesSnap !== 'off') ? state.eSeriesSnap : null;
  const esGridByCompId = new Map();
  const esGridByElemId = new Map();

  if (circMeta && !circMeta.deltaMode) {
    comps.forEach(c => {
      if (c && c.type === 'subgroup' && Array.isArray(c.elements)) {
        c.elements.forEach(el => {
          if (el && 'baseVal' in el) delete el.baseVal;
        });
      }
    });
  }

  list.innerHTML = comps.map((c, origIdx) => ({ c, origIdx })).reverse().map(({ c, origIdx }) => {
    const isSel = state.selectedCompId === c.id;
    const isGroup = c.type === 'subgroup';
    const isTS = c.type === 'touchstone';
    const isSlider = !isTS && !isGroup;
    const title = isTS
      ? (c.customName || 'Touchstone (SnP)')
      : (isGroup ? subgroupTitle(c) : COMP_LABELS[c.type]);

    let valK = 'val';
    let minK = 'min';
    let maxK = 'max';
    let stepK = 'step';
    let unitHtml = '';

    if (c.type === 'serR' || c.type === 'parR') {
      unitHtml = `<select class="rf-select comp-field" data-key="unit" data-type="float" data-rebuild="1">${unitOptionsHtml(R_UNIT_OPTS, c.unit || 1)}</select>`;
    } else if (c.type === 'serL' || c.type === 'parL' || c.type === 'mutualL') {
      unitHtml = `<select class="rf-select comp-field" data-key="unit" data-type="float" data-rebuild="1">${unitOptionsHtml(L_UNIT_OPTS, c.unit || 1e-9)}</select>`;
    } else if (c.type === 'serC' || c.type === 'parC') {
      unitHtml = `<select class="rf-select comp-field" data-key="unit" data-type="float" data-rebuild="1">${unitOptionsHtml(C_UNIT_OPTS, c.unit || 1e-12)}</select>`;
    } else if (c.type === 'qwave') {
      unitHtml = `<span class="mono comp-unit-txt">Ω</span>`;
    } else if (c.type === 'transformer') {
      unitHtml = `<span class="mono comp-unit-txt">:1</span>`;
    } else if (c.type === 'amp' || c.type === 'atten') {
      unitHtml = `<span class="mono comp-unit-txt">dB</span>`;
    } else if (['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'].includes(c.type)) {
      if (c.lenMode === 'phys') {
        valK = 'physLen';
        minK = 'physMin';
        maxK = 'physMax';
        stepK = 'physStep';
        const us = state.unitSystem === 'metric' ? ['µm', 'mm', 'cm', 'm'] : ['mil', 'in', 'ft'];
        unitHtml = `<select class="rf-select comp-field" data-key="physUnit" data-type="str" data-rebuild="1">${us.map(u => `<option value="${u}" ${c.physUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select>`;
      } else {
        unitHtml = `<select class="rf-select comp-field" data-key="lenUnit" data-type="str" data-rebuild="1">
          <option value="deg" ${c.lenUnit === 'deg' ? 'selected' : ''}>deg</option>
          <option value="lam" ${c.lenUnit === 'lam' ? 'selected' : ''}>λ</option>
        </select>`;
      }
    }

    // Touchstone card body
    let tsBody = '';
    if (isTS) {
      const is1Port = Boolean(c.tsData && c.tsData.ports === 1);
      const is2Port = Boolean(c.tsData && c.tsData.ports === 2);
      const isMultiPort = Boolean(c.tsData && c.tsData.rawPorts > 2);
      const hasData = Boolean(c.tsData);
      const pALbl = (c.tsData && c.tsData.selectedPortA) || 1;
      const pBLbl = (c.tsData && c.tsData.selectedPortB) || 2;
      const ext1 = Number(c.portExt1Ps) || 0;
      const ext2 = Number(c.portExt2Ps) || 0;
      const extLbl = isMultiPort
        ? `Ports P${pALbl}${is2Port ? `–P${pBLbl}` : ' (1P)'}`
        : '';
      tsBody = `<div class="ts-body" data-stop-card="1">
        <div class="ts-file-row">
          <div class="ts-file-left">
            <button class="info-btn" data-act="ts-info" title="Touchstone File Info">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/><line x1="12" y1="11" x2="12" y2="18"/></svg>
            </button>
            <span class="mono ts-file-name">${escHtml(c.fileName)}${is2Port && c.flipped ? ' (P2⇄P1)' : ''}</span>
          </div>
          <div class="ts-file-btns">
            ${isMultiPort ? `<button class="btn btn-xs" data-act="ts-ports" title="Select which port(s) to extract from ${c.tsData.rawPorts}-port file">${extLbl}</button>` : ''}
            ${is2Port ? `<button class="btn btn-xs btn-flip ${c.flipped ? 'active' : ''}" data-act="ts-flip" title="Swap Port 1 and Port 2 (S₁₁↔S₂₂, S₂₁↔S₁₂)">Flip</button>` : ''}
            ${hasData
              ? `<label class="icon-btn btn-mini" style="cursor:pointer;" title="Replace Touchstone File"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><input type="file" accept=".s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s8p,.s12p,.snp,.ts,text/plain,*/*" class="hidden ts-file-inp" /></label>`
              : `<label class="btn btn-xs" style="cursor:pointer;">Choose File<input type="file" accept=".s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s8p,.s12p,.snp,.ts,text/plain,*/*" class="hidden ts-file-inp" /></label>`}
            <button class="btn btn-xs" data-act="ts-sample">Sample .s2p</button>
            <button class="btn btn-xs" data-act="ts-sample-s1p">Sample .s1p</button>
            <button class="btn btn-xs adv-only" data-act="ts-sample-lna" title="Load Sample Active LNA (.s2p)">Sample LNA</button>
          </div>
        </div>
        ${is1Port ? `<div class="ts-s1p-row">
          <span>1-Port (.s1p)</span>
          <div class="seg">
            <button class="${c.s1pMode !== 'shunt' && c.s1pMode !== 'load' ? 'active' : ''}" data-act="set-key" data-key="s1pMode" data-val="series">Series</button>
            <button class="${c.s1pMode === 'shunt' ? 'active' : ''}" data-act="set-key" data-key="s1pMode" data-val="shunt">Shunt</button>
            <button class="${c.s1pMode === 'load' ? 'active' : ''}" data-act="set-key" data-key="s1pMode" data-val="load" title="Replace downstream load with this .s1p impedance">Load</button>
          </div>
        </div>` : ''}
        ${hasData ? buildPortExtHtml(c, is2Port, { isInspect: false }) : ''}
        <div class="ts-meta-grid">
          <input type="text" placeholder="Custom name" value="${escHtml(c.customName || '')}" class="rf-input ts-custom-name" />
          <label class="ts-style-wrap">
            <span class="sub-lbl">Visual style</span>
            <select class="rf-select comp-field flex-1" data-key="symbolType" data-type="str" data-rebuild="1">
              <option value="square" ${c.symbolType === 'square' ? 'selected' : ''}>SnP Box</option>
              <option value="resistor" ${c.symbolType === 'resistor' ? 'selected' : ''}>Resistor</option>
              <option value="inductor" ${c.symbolType === 'inductor' ? 'selected' : ''}>Inductor</option>
              <option value="capacitor" ${c.symbolType === 'capacitor' ? 'selected' : ''}>Capacitor</option>
              <option value="tline" ${c.symbolType === 'tline' ? 'selected' : ''}>T-Line</option>
            </select>
          </label>
        </div>
      </div>`;
    }

    // 1-Level Subgroup Card Body (Compact tabbed editor with inline Topology toggle — saves a full row!)
    let groupBody = '';
    if (isGroup && c.expanded !== false) {
      const els = c.elements || [];
      let activeEl = els.find(e => e.id === c.selectedElemId) || els[0];
      if (activeEl && c.selectedElemId !== activeEl.id) c.selectedElemId = activeEl.id;
      const activeIdx = els.indexOf(activeEl);

      let activeUnitHtml = '';
      if (activeEl && activeEl.kind === 'R') {
        activeUnitHtml = `<select class="rf-select grp-u-sel" data-eid="${activeEl.id}">${unitOptionsHtml(R_UNIT_OPTS, activeEl.unit || 1)}</select>`;
      } else if (activeEl && activeEl.kind === 'L') {
        activeUnitHtml = `<select class="rf-select grp-u-sel" data-eid="${activeEl.id}">${unitOptionsHtml(L_UNIT_OPTS, activeEl.unit || 1e-9)}</select>`;
      } else if (activeEl && activeEl.kind === 'C') {
        activeUnitHtml = `<select class="rf-select grp-u-sel" data-eid="${activeEl.id}">${unitOptionsHtml(C_UNIT_OPTS, activeEl.unit || 1e-12)}</select>`;
      }

      let subAdjHtml = '';
      if (activeEl && c.adjustOpen) {
        subAdjHtml = `<div class="comp-drawer-grid3 sub-inner-drawer std-plus">
          <label>Min<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.min}" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="min" data-stype="float" /></label>
          <label>Max<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.max}" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="max" data-stype="float" /></label>
          <label>Step<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.step}" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="step" data-stype="pos" /></label>
        </div>`;
      }

      let subParaHtml = '';
      if (activeEl && c.paraOpen) {
        let pflds = '';
        if (activeEl.kind === 'L') {
          pflds = `<label>Q<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.q || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="q" data-stype="nonneg" /></label>
            <label>ESR (Ω)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.esr || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="esr" data-stype="nonneg" /></label>
            <label>SRF (MHz)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.srf || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="srf" data-stype="nonneg" /></label>`;
        } else if (activeEl.kind === 'C') {
          pflds = `<label>Q<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.q || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="q" data-stype="nonneg" /></label>
            <label>ESR (Ω)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.esr || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="esr" data-stype="nonneg" /></label>
            <label>ESL (nH)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.esl || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="esl" data-stype="nonneg" /></label>`;
        } else {
          pflds = `<label>L<sub>p</sub> (nH)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.lp || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="lp" data-stype="nonneg" /></label>
            <label>C<sub>p</sub> (pF)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${activeEl.cp || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp sub-field" data-eid="${activeEl.id}" data-skey="cp" data-stype="nonneg" /></label>`;
        }
        subParaHtml = `<div class="comp-drawer-grid3 sub-inner-drawer std-plus">${pflds}</div>`;
      }

      let subTolHtml = '';
      if (activeEl && c.tolOpen) {
        subTolHtml = buildTolDrawerHtml(activeEl.tolVal, activeEl.tolMode, getSubElemUnitLabel(activeEl), { eid: activeEl.id });
      }

      const useSubESGrid = Boolean(activeEl && !isDelta && eSeries && isESeriesCompType(activeEl.kind));
      const subEsGrid = useSubESGrid ? buildESeriesGrid(activeEl.min, activeEl.max, eSeries) : null;
      const subEsIdx = (useSubESGrid && subEsGrid && subEsGrid.length) ? findNearestESeriesIdx(subEsGrid, activeEl.val) : 0;
      if (useSubESGrid && subEsGrid && activeEl) esGridByElemId.set(`${c.id}:${activeEl.id}`, subEsGrid);

      const elBaseV = (activeEl && isDelta) ? (Number.isFinite(activeEl.baseVal) ? activeEl.baseVal : activeEl.val) : 0;
      const elDispVal = activeEl ? (isDelta ? (activeEl.val - elBaseV) : activeEl.val) : 0;
      const elDSpan = activeEl ? Math.max((activeEl.max || 100) - (activeEl.min || 0), Math.abs(elBaseV) || 10) : 10;
      const elSlMin = activeEl ? (isDelta ? Math.max(-(elBaseV - 0.0001), -elDSpan) : activeEl.min) : 0;
      const elSlMax = activeEl ? (isDelta ? elDSpan : activeEl.max) : 10;
      const activeClamped = activeEl ? Math.max(elSlMin, Math.min(elSlMax, elDispVal)) : 0;

      groupBody = `<div class="grp-body" data-stop-card="1">
        <div class="sub-tabs-row">
          <div class="sub-tabs">
            ${els.map((el) => {
              const isAct = activeEl && el.id === activeEl.id;
              return `<button class="sub-tab-pill ${isAct ? 'active' : ''} ${el.enabled === false ? 'disabled' : ''}" data-gact="select-el" data-eid="${el.id}">
                <span class="mono sub-tab-k">${el.kind}</span>
                <span class="mono sub-tab-v">${uicSubElemTabHtml(el, isDelta)}</span>
              </button>`;
            }).join('')}
            ${els.length < 3 ? `<div class="sub-add-btns">
              <button class="btn btn-xs" data-gact="add" data-gtype="R" title="Add Resistor">+R</button>
              <button class="btn btn-xs" data-gact="add" data-gtype="L" title="Add Inductor">+L</button>
              <button class="btn btn-xs" data-gact="add" data-gtype="C" title="Add Capacitor">+C</button>
            </div>` : ''}
          </div>
          <div class="grp-topo-inline">
            <span class="sub-lbl">Topology</span>
            <div class="seg seg-mini">
              <button class="${c.groupType !== 'parallel' ? 'active' : ''}" data-gact="gtype" data-val="series">Series</button>
              <button class="${c.groupType === 'parallel' ? 'active' : ''}" data-gact="gtype" data-val="parallel">Parallel</button>
            </div>
          </div>
        </div>

        ${activeEl ? `<div class="grp-child ${activeEl.enabled === false ? 'disabled' : ''}" data-eid="${activeEl.id}">
          <div class="grp-child-top">
            <div class="seg seg-mini">
              <button class="${activeEl.kind === 'R' ? 'active' : ''}" data-gact="ekind" data-eid="${activeEl.id}" data-val="R">R</button>
              <button class="${activeEl.kind === 'L' ? 'active' : ''}" data-gact="ekind" data-eid="${activeEl.id}" data-val="L">L</button>
              <button class="${activeEl.kind === 'C' ? 'active' : ''}" data-gact="ekind" data-eid="${activeEl.id}" data-val="C">C</button>
            </div>
            ${isDelta ? `<span class="comp-delta-base mono" title="Locked baseline">${fmtStepVal(elBaseV, activeEl.step)} + Δ</span>` : ''}<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${isDelta ? fmtStepVal(elDispVal, activeEl.step) : (useSubESGrid ? fmtESeriesVal(activeEl.val, eSeries) : fmtStepVal(activeEl.val, activeEl.step))}" class="rf-input rf-num-expr grp-val-num" data-eid="${activeEl.id}" />
            ${activeUnitHtml}
            <div class="grp-child-acts">
              <button class="icon-btn btn-mini adv-only tol-btn ${c.tolOpen ? 'active' : ''} ${Number(activeEl.tolVal) > 0 ? 'has-tol' : ''}" data-act="drawer" data-key="tolOpen" title="Element Tolerance (±)">±</button>
              <button class="icon-btn btn-mini std-plus ${c.paraOpen ? 'active' : ''}" data-act="drawer" data-key="paraOpen" title="Element Parasitics"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12h3l2-6 4 12 3-8 2 2h6"/></svg></button>
              <button class="icon-btn btn-mini ${activeEl.enabled === false ? 'btn-bypassed' : ''}" data-gact="toggle-el" data-eid="${activeEl.id}" title="${activeEl.enabled === false ? 'Enable Element' : 'Hide / Bypass Element'}">
                ${activeEl.enabled !== false
                  ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
                  : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19C5.5 19 2 12 2 12a18.45 18.45 0 0 1 5.06-5.94"/><line x1="2" y1="2" x2="22" y2="22"/></svg>'}
              </button>
              <button class="icon-btn btn-mini btn-del-dark" data-gact="del" data-idx="${activeIdx}" title="Remove Element">×</button>
            </div>
          </div>
          <div class="comp-slider-row">
            <button class="icon-btn comp-nudge-btn" data-gact="nudge-el" data-eid="${activeEl.id}" data-dir="-1" title="Decrease"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
            ${useSubESGrid
              ? `<input type="range" min="0" max="${Math.max(0, subEsGrid.length - 1)}" step="1" value="${subEsIdx}" data-es-grid="1" class="rf-slider flex-1 grp-val-range" data-eid="${activeEl.id}" />`
              : `<input type="range" min="${elSlMin}" max="${elSlMax}" step="${activeEl.step}" value="${activeClamped}" class="rf-slider flex-1 grp-val-range" data-eid="${activeEl.id}" />`}
            <button class="icon-btn comp-nudge-btn" data-gact="nudge-el" data-eid="${activeEl.id}" data-dir="1" title="Increase"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
            <button class="icon-btn comp-nudge-btn std-plus ${c.adjustOpen ? 'active' : ''}" data-act="drawer" data-key="adjustOpen" title="Element Min / Max / Step"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="#323945"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2" fill="#323945"/></svg></button>
          </div>
          ${subAdjHtml}${subParaHtml}${subTolHtml}
        </div>` : ''}
      </div>`;
    }

    // Transmission line controls directly visible on T-line cards
    const isTL = ['seriesTL', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub'].includes(c.type);
    let tlBarHtml = '';
    if (isTL) {
      const erVal = Number(c.erEff || 2.1);
      const vf = (1 / Math.sqrt(Math.max(1, erVal))).toFixed(2);
      const degTxt = `${getTLParams(c, f0Hz, f0Hz).degF0.toFixed(1)}°`;
      tlBarHtml = `<div class="tl-quick-bar" data-stop-card="1">
        <div class="comp-tl-row">
          <div class="comp-tl-inline">
            <span class="sub-lbl">Z<sub>c</sub></span>
            <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.ztl}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="ztl" data-type="min1" data-max="500" data-fallback="50" data-rebuild="1" />
            <span class="mono sub-lbl">Ω</span>
          </div>
          <div class="seg seg-mini adv-only">
            <button class="${c.lenMode !== 'phys' ? 'active' : ''}" data-act="set-key" data-key="lenMode" data-val="elec">Elec</button>
            <button class="${c.lenMode === 'phys' ? 'active' : ''}" data-act="set-key" data-key="lenMode" data-val="phys">Phys</button>
          </div>
        </div>
        ${c.lenMode === 'phys' ? `<div class="comp-tl-row tl-phys-row adv-only">
          <select class="rf-select tl-sub-preset adv-only" title="Approximate transmission line substrate (sets εᵣ)">
            <option value="" selected>Substrate preset…</option>
            <option value="1.0">Air / Coax (εᵣ = 1.0)</option>
            <option value="2.1">PTFE Coax (εᵣ = 2.1)</option>
            <option value="2.8">RO4350B Microstrip (≈ 2.8)</option>
            <option value="3.4">FR-4 Microstrip (≈ 3.4)</option>
            <option value="3.5">RO4350B Stripline (3.5)</option>
            <option value="4.3">FR-4 Stripline (4.3)</option>
            <option value="6.8">Alumina Microstrip (≈ 6.8)</option>
          </select>
          <div class="comp-tl-inline">
            <span class="sub-lbl">ε<sub>eff</sub></span>
            <input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.erEff}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="erEff" data-type="min1" data-max="50" data-fallback="1" data-rebuild="1" />
            <button class="info-btn" data-act="info" data-info="er" title="Dielectric Reference"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/><line x1="12" y1="11" x2="12" y2="18"/></svg></button>
          </div>
          <span class="mono sub-lbl comp-phys-deg" title="Electrical length at f₀ and velocity factor vf">${degTxt} · v<sub>f</sub> ${vf}</span>
        </div>` : ''}
      </div>`;
    }

    // Active RF Amplifier quick S-parameter bar
    let ampBarHtml = '';
    if (c.type === 'amp') {
      ampBarHtml = `<div class="amp-quick-bar" data-stop-card="1">
        <label class="amp-fld"><span class="sub-lbl">S<sub>12</sub></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.s12Db ?? -25}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="s12Db" data-type="float" data-max="0" data-fallback="-25" data-rebuild="0" /><span class="mono sub-lbl">dB</span></label>
        <label class="amp-fld"><span class="sub-lbl">S<sub>11</sub></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.s11Db ?? -14}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="s11Db" data-type="float" data-max="0" data-fallback="-14" data-rebuild="0" /><span class="mono sub-lbl">dB</span></label>
        <label class="amp-fld"><span class="sub-lbl">S<sub>22</sub></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.s22Db ?? -14}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="s22Db" data-type="float" data-max="0" data-fallback="-14" data-rebuild="0" /><span class="mono sub-lbl">dB</span></label>
      </div>`;
    } else if (c.type === 'atten') {
      ampBarHtml = `<div class="amp-quick-bar" data-stop-card="1">
        <label class="amp-fld"><span class="sub-lbl">RL</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.rlDb ? c.rlDb : ''}" placeholder="∞" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="rlDb" data-type="nonneg" data-fallback="0" data-rebuild="0" /><span class="mono sub-lbl">dB</span></label>
      </div>`;
    } else if (c.type === 'mutualL') {
      const L1H = Math.max(1e-15, (Number(c.val) || 10) * (Number(c.unit) || 1e-9));
      const L2H = Math.max(1e-15, (Number(c.l2) || 10) * (Number(c.l2Unit) || 1e-9));
      const kV = Math.max(0, Math.min(0.999, Number.isFinite(Number(c.k)) ? Number(c.k) : 0.7));
      const mH = (c.dotInvert ? -1 : 1) * kV * Math.sqrt(L1H * L2H);
      const mStr = Math.abs(mH) >= 1e-3 ? `${(mH * 1e3).toFixed(2)}\u00A0mH` : (Math.abs(mH) >= 1e-6 ? `${(mH * 1e6).toFixed(2)}\u00A0µH` : (Math.abs(mH) >= 1e-9 ? `${(mH * 1e9).toFixed(2)}\u00A0nH` : `${(mH * 1e12).toFixed(1)}\u00A0pH`));
      ampBarHtml = `<div class="amp-quick-bar" data-stop-card="1">
        <label class="amp-fld"><span class="sub-lbl">L<sub>2</sub></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.l2 ?? 10}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="l2" data-type="pos" data-fallback="10" data-rebuild="1" /><select class="rf-select comp-field" data-key="l2Unit" data-type="float" data-rebuild="1">${unitOptionsHtml(L_UNIT_OPTS, c.l2Unit || 1e-9)}</select></label>
        <label class="amp-fld"><span class="sub-lbl">k</span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${kV}" class="rf-input rf-num-expr comp-tl-num comp-field" data-key="k" data-type="nonneg" data-max="0.999" data-fallback="0.7" data-rebuild="1" /></label>
        <button type="button" class="btn btn-xs ml-dot-btn ${c.dotInvert ? 'active' : ''}" title="Toggle winding dot polarity (${c.dotInvert ? 'inverting −M' : 'non-inverting +M'})">${c.dotInvert ? '−M' : '+M'}</button>
      </div>
      <div class="amp-nl-status mono">M = ${mStr.replace('-', '−')}</div>`;
    }

    let adjBody = '';
    if (c.adjustOpen && isSlider) {
      const canPromote = isLumpedSingle(c);
      adjBody = `<div class="comp-drawer std-plus${isTL ? ' tl-desktop-only' : ''}" data-stop-card="1">
        <div class="comp-drawer-grid3">
          <label>Min<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c[minK]}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="${minK}" data-type="float" data-rebuild="1" /></label>
          <label>Max<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c[maxK]}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="${maxK}" data-type="float" data-fallback="1" data-rebuild="1" /></label>
          <label>Step<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c[stepK]}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="${stepK}" data-type="pos" data-fallback="0.1" data-rebuild="1" /></label>
        </div>
        ${canPromote ? `<div class="sub-promote-row adv-only">
          <span class="sub-lbl">Add to stage subgroup (max 3)</span>
          <div class="sub-add-btns">
            <button class="btn btn-xs" data-act="promote-sub" data-gtype="R">+ R</button>
            <button class="btn btn-xs" data-act="promote-sub" data-gtype="L">+ L</button>
            <button class="btn btn-xs" data-act="promote-sub" data-gtype="C">+ C</button>
          </div>
        </div>` : ''}
      </div>`;
    }

    let paraBody = '';
    if (c.paraOpen && isSlider) {
      let flds = '';
      if (c.type === 'serL' || c.type === 'parL') {
        flds = `<label>Q<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.q || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="q" data-type="nonneg" data-rebuild="1" /></label>
          <label>ESR (Ω)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.esr || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="esr" data-type="nonneg" data-rebuild="1" /></label>
          <label>SRF (MHz)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.srf || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="srf" data-type="nonneg" data-rebuild="1" /></label>`;
      } else if (c.type === 'serC' || c.type === 'parC') {
        flds = `<label>Q<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.q || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="q" data-type="nonneg" data-rebuild="1" /></label>
          <label>ESR (Ω)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.esr || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="esr" data-type="nonneg" data-rebuild="1" /></label>
          <label>ESL (nH)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.esl || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="esl" data-type="nonneg" data-rebuild="1" /></label>`;
      } else if (c.type === 'serR' || c.type === 'parR') {
        flds = `<label>L<sub>p</sub> (nH)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.lp || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="lp" data-type="nonneg" data-rebuild="1" /></label>
          <label>C<sub>p</sub> (pF)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.cp || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="cp" data-type="nonneg" data-rebuild="1" /></label>`;
      } else if (c.type === 'transformer') {
        flds = `<label>Loss (dB)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.ilDb || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="ilDb" data-type="nonneg" data-rebuild="1" /></label>
          <label>L<sub>m</sub> (nH)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.lm || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="lm" data-type="nonneg" data-rebuild="1" /></label>`;
      } else if (c.type === 'qwave') {
        flds = `<label>Loss @ f₀ (dB)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.loss || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="loss" data-type="nonneg" data-rebuild="1" /></label>`;
      } else if (c.type === 'amp') {
        const ampEval = evalAmpS2P(c, f0Hz, f0Hz, false);
        const effGainDb = ampEval && ampEval.s21 ? (20 * Math.log10(Math.max(1e-9, Math.hypot(ampEval.s21.re, ampEval.s21.im)))) : (Number(c.val) || 0);
        const compDb = ampEval && Number.isFinite(ampEval.compressionDb) ? ampEval.compressionDb : 0;
        const pOutDbm = (Number(c.pinDbm) || -20) + effGainDb;
        paraBody = `<div class="comp-drawer adv-only" data-stop-card="1">
          <div class="comp-drawer-grid3">
            <label>f<sub>3dB</sub> (MHz)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.f3dbMHz || ''}" placeholder="∞" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="f3dbMHz" data-type="nonneg" data-rebuild="1" /></label>
            <label>Delay (ps)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.delayPs || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="delayPs" data-type="nonneg" data-rebuild="1" /></label>
            <label>∠S<sub>11</sub> (°)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.s11Deg ?? -45}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="s11Deg" data-type="float" data-fallback="-45" data-rebuild="0" /></label>
            <label>∠S<sub>22</sub> (°)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.s22Deg ?? -45}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="s22Deg" data-type="float" data-fallback="-45" data-rebuild="0" /></label>
          </div>
          <div class="amp-nl-row">
            <label class="chk-lbl chk-xs"><input type="checkbox" class="chk-blue amp-nl-chk" ${c.nlEnabled ? 'checked' : ''} /><span>Non-Linear Compression (OP1dB)</span></label>
            <button class="info-btn" data-act="info" data-info="active" title="Active &amp; Non-Linear Compression Guide"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/><line x1="12" y1="11" x2="12" y2="18"/></svg></button>
          </div>
          ${c.nlEnabled ? `<div class="comp-drawer-grid3 mt-3">
            <label>P<sub>in</sub> (dBm)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.pinDbm ?? -20}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="pinDbm" data-type="float" data-fallback="-20" data-rebuild="1" /></label>
            <label>OP1dB (dBm)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.op1dbDbm ?? 15}" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="op1dbDbm" data-type="float" data-fallback="15" data-rebuild="1" /></label>
            <label>AM-PM (°/dB)<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.amPmDeg || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="amPmDeg" data-type="float" data-fallback="0" data-rebuild="1" /></label>
          </div>
          <div class="amp-nl-status mono">G<sub>eff</sub> ${effGainDb >= 0 ? '+' : ''}${effGainDb.toFixed(2).replace('-', '−')} dB · P<sub>out</sub> ${pOutDbm.toFixed(1).replace('-', '−')} dBm · Comp −${compDb.toFixed(2)} dB</div>` : ''}
        </div>`;
      } else {
        const lossLbl = c.lenMode === 'phys' ? 'α (dB/m)' : 'α (dB/λ)';
        flds = `<label>${lossLbl}<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${c.loss || ''}" placeholder="0" class="rf-input rf-num-expr comp-drawer-inp comp-field" data-key="loss" data-type="nonneg" data-rebuild="1" /></label>`;
      }
      if (!paraBody) {
        paraBody = `<div class="comp-drawer comp-drawer-grid3 adv-only" data-stop-card="1">${flds}</div>`;
      }
    }

    let tolBody = '';
    if (c.tolOpen && isSlider) {
      tolBody = buildTolDrawerHtml(c.tolVal, c.tolMode, getCompUnitLabel(c));
    }

    const hasAnyTol = isGroup
      ? (c.elements || []).some(el => el.enabled !== false && Number(el.tolVal) > 0)
      : (isSlider && Number(c.tolVal) > 0);
    const tolBadgeTxt = hasAnyTol
      ? (isGroup
          ? '±'
          : `±${c.tolVal}${c.tolMode === 'abs' ? `\u00A0${getCompUnitLabel(c)}` : '%'}`)
      : '';

    const useCompESGrid = Boolean(isSlider && !isDelta && eSeries && isESeriesCompType(c.type));
    const compEsGrid = useCompESGrid ? buildESeriesGrid(c[minK], c[maxK], eSeries) : null;
    const compEsIdx = (useCompESGrid && compEsGrid && compEsGrid.length) ? findNearestESeriesIdx(compEsGrid, c[valK]) : 0;
    if (useCompESGrid && compEsGrid) esGridByCompId.set(c.id, compEsGrid);

    const baseV = isSlider && isDelta ? (Number.isFinite(c.baseVal) ? c.baseVal : c[valK]) : 0;
    const dispVal = isSlider ? (isDelta ? (c[valK] - baseV) : c[valK]) : 0;
    const dSpan = isSlider ? Math.max(c[maxK] - c[minK], Math.abs(baseV) || 10) : 10;
    const slMin = isSlider ? (isDelta ? Math.max(-(baseV - 0.0001), -dSpan) : c[minK]) : 0;
    const slMax = isSlider ? (isDelta ? dSpan : c[maxK]) : 10;
    const clampedSliderVal = isSlider
      ? Math.max(slMin, Math.min(slMax, dispVal))
      : 0;
    const isExpanded = isSel || (isTS && !c.tsData);
    const eyeIconSvg = c.enabled
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19C5.5 19 2 12 2 12a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

    const desId = getCompDesignator(comps, c.id) || '';
    if (!isExpanded) {
      let summaryVal = '';
      if (isTS) summaryVal = (c.fileName || 'SnP').replace(/\.s\d+p$|\.ts$/i, '').slice(0, 14);
      else if (isGroup) summaryVal = (c.elements || []).map(el => uicSubElemSummary(el, isDelta)).join(' + ');
      else if (isDelta) summaryVal = `${fmtStepVal(baseV, c[stepK])} ${dispVal < 0 ? '−' : '+'} Δ${fmtStepVal(Math.abs(dispVal), c[stepK])}`;
      else summaryVal = compShortLbl(c);

      return `<div id="card-${c.id}" class="comp-card comp-collapsed ${c.enabled ? '' : 'disabled'}" data-comp-id="${c.id}" data-val-key="${valK}" data-min-key="${minK}" data-max-key="${maxK}" data-step-key="${stepK}">
        <div class="comp-top-row">
          <div class="comp-drag-handle" data-comp-id="${c.id}">
            <span class="comp-num-badge mono">(${origIdx + 1})</span>
            <button class="comp-color-dot" data-act="color" title="Change Color" style="background:${c.color};"></button>
            <span class="comp-id-badge mono" title="Reference ID">${escHtml(desId)}</span>
            <span class="comp-title-txt">${escHtml(title)}</span>
          </div>
          <div class="comp-collapsed-right">
            ${tolBadgeTxt ? `<span class="comp-tol-badge adv-only mono">${escHtml(tolBadgeTxt)}</span>` : ''}
            <span class="comp-collapsed-val mono">${escHtml(summaryVal)}</span>
            <button class="icon-btn btn-mini ${c.enabled ? '' : 'btn-bypassed'}" data-act="toggle" title="${c.enabled ? 'Hide / Bypass' : 'Enable'}">${eyeIconSvg}</button>
            <button class="icon-btn btn-mini btn-del-dark" data-act="delete" title="Remove">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>
            </button>
          </div>
        </div>
      </div>`;
    }

    return `<div id="card-${c.id}" class="comp-card ${isSel ? 'selected' : ''} ${c.enabled ? '' : 'disabled'}" data-comp-id="${c.id}" data-val-key="${valK}" data-min-key="${minK}" data-max-key="${maxK}" data-step-key="${stepK}">
      <div class="comp-top-row">
        <div class="comp-drag-handle" data-comp-id="${c.id}">
          <span class="comp-num-badge mono">(${origIdx + 1})</span>
          <button class="comp-color-dot" data-act="color" title="Change Color" style="background:${c.color};"></button>
          <span class="comp-id-badge mono" title="Reference ID">${escHtml(desId)}</span>
          <span class="comp-title-txt">${escHtml(title)}</span>
        </div>
        <div class="comp-top-ctrl" data-stop-card="1">
          ${isSlider ? `${isDelta ? `<span class="comp-delta-base mono" title="Locked baseline">${fmtStepVal(baseV, c[stepK])} + Δ</span>` : ''}<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${useCompESGrid ? fmtESeriesVal(dispVal, eSeries) : fmtStepVal(dispVal, c[stepK])}" data-step="${c[stepK]}" class="rf-input rf-num-expr comp-val-num" />${unitHtml}` : ''}
          ${isGroup ? `<button class="icon-btn" data-act="drawer" data-key="expanded" title="${c.expanded === false ? 'Expand Subgroup' : 'Collapse Subgroup'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" style="transform:${c.expanded === false ? 'rotate(0deg)' : 'rotate(90deg)'}"><polyline points="9 18 15 12 9 6"/></svg></button>` : ''}
          ${isSlider ? `<button class="icon-btn adv-only tol-btn ${c.tolOpen ? 'active' : ''} ${Number(c.tolVal) > 0 ? 'has-tol' : ''}" data-act="drawer" data-key="tolOpen" title="Component Tolerance (±)">±</button>` : ''}
          ${isSlider ? `<button class="icon-btn adv-only ${c.paraOpen ? 'active' : ''}" data-act="drawer" data-key="paraOpen" title="${c.type === 'amp' ? 'Roll-off, Delay &amp; Non-Linear Compression' : 'Parasitics'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12h3l2-6 4 12 3-8 2 2h6"/></svg></button>` : ''}
          <button class="icon-btn ${c.enabled ? '' : 'btn-bypassed'}" data-act="toggle" title="${c.enabled ? 'Hide / Bypass' : 'Enable'}">${eyeIconSvg}</button>
          <button class="icon-btn" data-act="switch-type" title="Change Component Type">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
          </button>
          <button class="icon-btn btn-del-dark" data-act="delete" title="Remove">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>
          </button>
        </div>
      </div>
      ${isSlider ? `<div class="comp-slider-row" data-stop-card="1">
        <button class="icon-btn comp-nudge-btn" data-act="nudge" data-dir="-1" title="Decrease"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
        ${useCompESGrid
          ? `<input type="range" min="0" max="${Math.max(0, compEsGrid.length - 1)}" step="1" value="${compEsIdx}" data-es-grid="1" class="rf-slider flex-1 comp-val-range" />`
          : `<input type="range" min="${slMin}" max="${slMax}" step="${c[stepK]}" value="${clampedSliderVal}" class="rf-slider flex-1 comp-val-range" />`}
        <button class="icon-btn comp-nudge-btn" data-act="nudge" data-dir="1" title="Increase"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
        <button class="icon-btn comp-nudge-btn std-plus${isTL ? ' tl-desktop-only' : ''} ${c.adjustOpen ? 'active' : ''}" data-act="drawer" data-key="adjustOpen" title="Range &amp; Parameters"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="#323945"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2" fill="#323945"/></svg></button>
      </div>` : ''}
      ${tlBarHtml}${ampBarHtml}${tsBody}${groupBody}${adjBody}${paraBody}${tolBody}
    </div>`;
  }).join('');

  // Bind listeners cleanly per card
  list.querySelectorAll('.comp-card').forEach(cardEl => {
    const id = parseInt(cardEl.dataset.compId, 10);
    const valK = cardEl.dataset.valKey;
    const minK = cardEl.dataset.minKey;
    const maxK = cardEl.dataset.maxKey;
    const stepK = cardEl.dataset.stepKey;

    const activateIfNeeded = (e) => {
      if (!onActivateComp || state.selectedCompId === id) return;
      if (e.target.closest('[data-act="toggle"], [data-act="delete"]')) return;
      if (e.type === 'pointerdown' && !e.target.closest('button, input, select, label')) return;
      onActivateComp(id);
    };
    cardEl.addEventListener('pointerdown', activateIfNeeded, true);
    cardEl.addEventListener('focusin', activateIfNeeded);

    cardEl.addEventListener('click', (e) => {
      if (wasRecentDrag()) return;
      if (e.target.closest('[data-stop-card="1"]')) return;
      if (e.target.closest('button, input, select, label')) return;
      onSelect(id);
    });

    cardEl.addEventListener('dblclick', (e) => {
      if (wasRecentDrag()) return;
      if (e.target.closest('button, input, select, label')) return;
      const comp = getComps().find(x => x.id === id);
      if (!comp || comp.type !== 'subgroup') return;
      const isShown = state.selectedCompId === id && comp.expanded !== false;
      if (isShown) {
        comp.expanded = false;
      } else {
        comp.expanded = true;
        state.selectedCompId = id;
        state.selectedProbeIdx = null;
        state.selectedElemId = comp.selectedElemId || (comp.elements && comp.elements[0] && comp.elements[0].id) || null;
      }
      onUpdateAll(true);
    });

    if (!isCircuitLocked) attachLongPressDrag(cardEl, id, onReorder);

    const rangeEl = cardEl.querySelector('.comp-val-range');
    const numEl = cardEl.querySelector('.comp-val-num');
    const physDegEl = cardEl.querySelector('.comp-phys-deg');

    const updatePhysDegLive = (comp) => {
      if (physDegEl && comp) {
        const curF0 = getFreqHz();
        const deg = getTLParams(comp, curF0, curF0).degF0.toFixed(1);
        const vf = (1 / Math.sqrt(Math.max(1, comp.erEff || 1))).toFixed(2);
        physDegEl.innerHTML = `${deg}° · v<sub>f</sub> ${vf}`;
      }
    };

    if (rangeEl) {
      if (rangeEl.dataset.esGrid === '1') {
        rangeEl._esGrid = esGridByCompId.get(id) || [];
      }
      guardSlider(rangeEl);
      rangeEl.addEventListener('input', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const compObj = getComps().find(x => x.id === id);
        const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
        let v;
        if (rangeEl.dataset.esGrid === '1' && Array.isArray(rangeEl._esGrid) && rangeEl._esGrid.length) {
          const idx = Math.max(0, Math.min(rangeEl._esGrid.length - 1, parseInt(rangeEl.value, 10) || 0));
          v = rangeEl._esGrid[idx];
          if (!Number.isFinite(v)) return;
          if (numEl) numEl.value = fmtESeriesVal(v, curES || eSeries);
        } else {
          v = parseFloat(rangeEl.value);
          if (!Number.isFinite(v)) return;
          const snapES = Boolean(curES && compObj && isESeriesCompType(compObj.type) && !isDelta);
          if (snapES) v = snapToESeries(v, curES);
          if (numEl) numEl.value = snapES ? fmtESeriesVal(v, curES) : fmtStepVal(v, rangeEl.step);
        }
        if (isDelta && compObj && !Number.isFinite(compObj.baseVal)) compObj.baseVal = compObj[valK];
        const effV = (isDelta && compObj)
          ? Math.max(0.0001, Math.round(((Number.isFinite(compObj.baseVal) ? compObj.baseVal : compObj[valK]) + v) * 1e6) / 1e6)
          : v;
        const comp = onUpdateComp(id, valK, effV, false, true);
        updatePhysDegLive(comp);
      });
      rangeEl.addEventListener('change', () => { if (!isCircuitLocked) onPushHistory(true); });
    }

    if (numEl) {
      const getCompMin = () => {
        const compObj = getComps().find(x => x.id === id);
        if (compObj && compObj.type === 'amp') return -40;
        return (compObj && ['serR', 'parR', 'atten'].includes(compObj.type)) ? 0 : 0.0001;
      };
      const getDispCur = () => {
        const compObj = getComps().find(x => x.id === id);
        if (!compObj) return 0;
        const baseV = isDelta ? (Number.isFinite(compObj.baseVal) ? compObj.baseVal : compObj[valK]) : 0;
        return isDelta ? (compObj[valK] - baseV) : compObj[valK];
      };
      const applyCompVal = (v, commit) => {
        const compObj = getComps().find(x => x.id === id);
        if (isDelta && compObj && !Number.isFinite(compObj.baseVal)) compObj.baseVal = compObj[valK];
        const effV = (isDelta && compObj)
          ? Math.max(0.0001, Math.round(((Number.isFinite(compObj.baseVal) ? compObj.baseVal : compObj[valK]) + v) * 1e6) / 1e6)
          : v;
        const comp = onUpdateComp(id, valK, effV, false);
        if (rangeEl && comp) {
          const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
          if (rangeEl.dataset.esGrid === '1' && curES && !isDelta && isESeriesCompType(comp.type)) {
            uicSyncESGridSlider(rangeEl, effV, comp[minK], comp[maxK], curES);
          } else {
            const slMinV = parseFloat(rangeEl.min), slMaxV = parseFloat(rangeEl.max);
            rangeEl.value = Math.max(slMinV, Math.min(slMaxV, v));
          }
        }
        updatePhysDegLive(comp);
        if (commit && !isCircuitLocked) onPushHistory(true);
      };
      let skipNumChg = false;
      numEl.addEventListener('input', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const raw = numEl.value.trim();
        if (!raw) return;
        const ev = evalMathExpr(raw);
        if (!ev.ok) return;
        const compObj = getComps().find(x => x.id === id);
        const baseV = (isDelta && compObj) ? (Number.isFinite(compObj.baseVal) ? compObj.baseVal : compObj[valK]) : 0;
        if (isDelta ? (baseV + ev.value < 0.0001) : (ev.value < getCompMin())) return;
        numEl.classList.remove('input-invalid');
        applyCompVal(ev.value, false);
      });
      const commitNum = () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const compObj = getComps().find(x => x.id === id);
        const baseV = (isDelta && compObj) ? (Number.isFinite(compObj.baseVal) ? compObj.baseVal : compObj[valK]) : 0;
        const step = parseFloat(numEl.dataset.step) || (compObj ? compObj[stepK] : 0.1);
        const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
        const snapES = Boolean(curES && compObj && isESeriesCompType(compObj.type) && !isDelta);
        evalFieldExpr(numEl, {
          label: 'Value',
          min: isDelta ? -Infinity : getCompMin(),
          validate: isDelta ? (v => (baseV + v < 0.0001 ? 'effective value must stay > 0' : null)) : null,
          getPrev: getDispCur,
          format: v => snapES ? fmtESeriesVal(v, curES) : fmtStepVal(v, step),
          showToastFn: onShowToast,
          onValid: v => {
            const sv = snapES ? snapToESeries(v, curES) : v;
            if (snapES) numEl.value = fmtESeriesVal(sv, curES);
            applyCompVal(sv, true);
          }
        });
      };
      numEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipNumChg = true; commitNum(); }
      });
      numEl.addEventListener('change', () => {
        if (skipNumChg) { skipNumChg = false; return; }
        commitNum();
      });
    }

    cardEl.querySelectorAll('.comp-field').forEach(fld => {
      const key = fld.dataset.key;
      const type = fld.dataset.type;
      const rebuild = fld.dataset.rebuild === '1';
      if (fld.tagName === 'SELECT') {
        fld.addEventListener('change', () => {
          if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
          const v = type === 'float' ? (parseFloat(fld.value) || 1) : fld.value;
          onUpdateComp(id, key, v, rebuild);
        });
        return;
      }
      const dMax = fld.dataset.max !== undefined ? parseFloat(fld.dataset.max) : Infinity;
      let skipFldChg = false;
      const commitFld = () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const curComp = getComps().find(x => x.id === id);
        const minB = type === 'pos' ? 0.0001 : (type === 'min1' ? 1 : (type === 'nonneg' ? 0 : -Infinity));
        evalFieldExpr(fld, {
          label: key,
          min: minB,
          max: Number.isFinite(dMax) ? dMax : Infinity,
          allowEmpty: type === 'nonneg',
          emptyVal: 0,
          getPrev: () => {
            const pv = curComp ? curComp[key] : '';
            return type === 'nonneg' && !pv ? '' : (Number.isFinite(pv) ? pv : (parseFloat(fld.dataset.fallback) || 0));
          },
          format: v => (v === '' || (type === 'nonneg' && v === 0)) ? '' : String(v),
          showToastFn: onShowToast,
          onValid: v => onUpdateComp(id, key, v, rebuild)
        });
      };
      fld.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipFldChg = true; commitFld(); }
      });
      fld.addEventListener('change', () => {
        if (skipFldChg) { skipFldChg = false; return; }
        commitFld();
      });
    });

    const subPresetEl = cardEl.querySelector('.tl-sub-preset');
    if (subPresetEl) {
      subPresetEl.addEventListener('change', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const er = parseFloat(subPresetEl.value);
        if (Number.isFinite(er) && er >= 1) {
          onUpdateComp(id, 'erEff', er, true);
        }
      });
    }

    // Subgroup active element interactions (live two-way sync without DOM rebuild!)
    const updateSubTabVal = (eid, el) => {
      const tabV = cardEl.querySelector(`.sub-tab-pill[data-eid="${eid}"] .sub-tab-v`);
      if (tabV && el) tabV.innerHTML = uicSubElemTabHtml(el, isDelta);
    };

    cardEl.querySelectorAll('.grp-val-range').forEach(sl => {
      const eid = parseInt(sl.dataset.eid, 10);
      if (sl.dataset.esGrid === '1') {
        sl._esGrid = esGridByElemId.get(`${id}:${eid}`) || [];
      }
      guardSlider(sl);
      const numPeer = cardEl.querySelector(`.grp-val-num[data-eid="${eid}"]`);
      sl.addEventListener('input', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
        if (isDelta) {
          const v = parseFloat(sl.value);
          if (!Number.isFinite(v)) return;
          if (!Number.isFinite(el.baseVal)) el.baseVal = el.val;
          const elBaseV = el.baseVal;
          el.val = Math.max(0.0001, Math.round((elBaseV + v) * 1e6) / 1e6);
          if (numPeer) numPeer.value = fmtStepVal(el.val - elBaseV, el.step || 0.1);
        } else if (sl.dataset.esGrid === '1' && Array.isArray(sl._esGrid) && sl._esGrid.length) {
          const idx = Math.max(0, Math.min(sl._esGrid.length - 1, parseInt(sl.value, 10) || 0));
          const v = sl._esGrid[idx];
          if (!Number.isFinite(v)) return;
          el.val = v;
          if (numPeer) numPeer.value = fmtESeriesVal(v, curES || eSeries);
        } else {
          let v = parseFloat(sl.value);
          if (!Number.isFinite(v)) return;
          const snapES = Boolean(curES && isESeriesCompType(el.kind));
          if (snapES) v = snapToESeries(v, curES);
          el.val = v;
          if (numPeer) numPeer.value = snapES ? fmtESeriesVal(v, curES) : fmtStepVal(v, sl.step || el.step || 0.1);
        }
        updateSubTabVal(eid, el);
        onUpdateAll(false);
      });
      sl.addEventListener('change', () => { if (!isCircuitLocked) onPushHistory(true); });
    });

    cardEl.querySelectorAll('.grp-val-num').forEach(nm => {
      const eid = parseInt(nm.dataset.eid, 10);
      const slPeer = cardEl.querySelector(`.grp-val-range[data-eid="${eid}"]`);
      let skipGrpChg = false;
      nm.addEventListener('input', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        const ev = evalMathExpr(nm.value);
        if (!ev.ok) return;
        if (isDelta) {
          if (!Number.isFinite(el.baseVal)) el.baseVal = el.val;
          const elBaseV = el.baseVal;
          if (elBaseV + ev.value < 0.0001) return;
          nm.classList.remove('input-invalid');
          el.val = Math.max(0.0001, Math.round((elBaseV + ev.value) * 1e6) / 1e6);
          if (slPeer) {
            const sMin = parseFloat(slPeer.min), sMax = parseFloat(slPeer.max);
            slPeer.value = Math.max(sMin, Math.min(sMax, el.val - elBaseV));
          }
        } else {
          if (!(ev.value >= 0.0001)) return;
          nm.classList.remove('input-invalid');
          el.val = ev.value;
          const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
          if (slPeer && !uicSyncESGridSlider(slPeer, el.val, el.min, el.max, curES)) {
            slPeer.value = Math.max(el.min, Math.min(el.max, el.val));
          }
        }
        updateSubTabVal(eid, el);
        onPushHistory(false);
        onUpdateAll(false);
      });
      const commitGrpNum = () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        if (isDelta) {
          if (!Number.isFinite(el.baseVal)) el.baseVal = el.val;
          const elBaseV = el.baseVal;
          evalFieldExpr(nm, {
            label: `${el.kind} Value`,
            min: -Infinity,
            validate: v => (elBaseV + v < 0.0001 ? 'effective value must stay > 0' : null),
            getPrev: () => el.val - elBaseV,
            format: v => fmtStepVal(v, el.step),
            showToastFn: onShowToast,
            onValid: (v) => {
              el.val = Math.max(0.0001, Math.round((elBaseV + v) * 1e6) / 1e6);
              nm.value = fmtStepVal(el.val - elBaseV, el.step);
              if (slPeer) {
                const sMin = parseFloat(slPeer.min), sMax = parseFloat(slPeer.max);
                slPeer.value = Math.max(sMin, Math.min(sMax, el.val - elBaseV));
              }
              updateSubTabVal(eid, el);
              onPushHistory(true);
              onUpdateAll(false);
            }
          });
          return;
        }
        const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
        const snapES = Boolean(curES && isESeriesCompType(el.kind));
        evalFieldExpr(nm, {
          label: `${el.kind} Value`,
          min: 0.0001,
          getPrev: () => el.val,
          format: v => snapES ? fmtESeriesVal(v, curES) : fmtStepVal(v, el.step),
          showToastFn: onShowToast,
          onValid: (v) => {
            const sv = snapES ? snapToESeries(v, curES) : v;
            el.val = sv;
            if (snapES) nm.value = fmtESeriesVal(sv, curES);
            if (slPeer && !uicSyncESGridSlider(slPeer, el.val, el.min, el.max, curES)) {
              slPeer.value = Math.max(el.min, Math.min(el.max, el.val));
            }
            updateSubTabVal(eid, el);
            onPushHistory(true);
            onUpdateAll(false);
          }
        });
      };
      nm.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipGrpChg = true; commitGrpNum(); }
      });
      nm.addEventListener('change', () => {
        if (skipGrpChg) { skipGrpChg = false; return; }
        commitGrpNum();
      });
    });

    cardEl.querySelectorAll('.grp-u-sel').forEach(sel => {
      const eid = parseInt(sel.dataset.eid, 10);
      sel.addEventListener('change', () => {
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        el.unit = parseFloat(sel.value);
        onPushHistory(true);
        onUpdateAll(true);
      });
    });

    cardEl.querySelectorAll('.sub-field').forEach(fld => {
      const eid = parseInt(fld.dataset.eid, 10);
      const skey = fld.dataset.skey;
      const stype = fld.dataset.stype;
      let skipSubChg = false;
      const commitSubFld = () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        evalFieldExpr(fld, {
          label: `${el.kind} ${skey}`,
          min: stype === 'pos' ? 0.0001 : (stype === 'nonneg' ? 0 : -Infinity),
          allowEmpty: stype === 'nonneg',
          emptyVal: 0,
          getPrev: () => (stype === 'nonneg' && !el[skey] ? '' : el[skey]),
          format: v => (v === '' || (stype === 'nonneg' && v === 0)) ? '' : String(v),
          showToastFn: onShowToast,
          onValid: (v) => {
            el[skey] = v;
            onPushHistory(true);
            onUpdateAll(true);
          }
        });
      };
      fld.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipSubChg = true; commitSubFld(); }
      });
      fld.addEventListener('change', () => {
        if (skipSubChg) { skipSubChg = false; return; }
        commitSubFld();
      });
    });

    // Component Tolerance Drawer Bindings (Single Components & Subgroup Elements)
    const getTolTarget = (eidAttr) => {
      const comp = getComps().find(x => x.id === id);
      if (!comp) return null;
      if (eidAttr !== undefined && eidAttr !== '' && Array.isArray(comp.elements)) {
        return comp.elements.find(x => x.id === parseInt(eidAttr, 10)) || null;
      }
      return comp;
    };

    cardEl.querySelectorAll('.tol-val-inp').forEach(tinp => {
      let skipTolChg = false;
      tinp.addEventListener('input', () => {
        const tgt = getTolTarget(tinp.dataset.eid);
        if (!tgt) return;
        const raw = tinp.value.trim();
        if (!raw) {
          tgt.tolVal = 0;
          tinp.classList.remove('input-invalid');
          onPushHistory(false);
          onUpdateAll(false);
          return;
        }
        const ev = evalMathExpr(raw);
        if (!ev.ok || ev.value < 0 || (tgt.tolMode !== 'abs' && ev.value >= 100)) return;
        tinp.classList.remove('input-invalid');
        tgt.tolVal = ev.value;
        onPushHistory(false);
        onUpdateAll(false);
      });
      const commitTolInp = () => {
        const tgt = getTolTarget(tinp.dataset.eid);
        if (!tgt) return;
        evalFieldExpr(tinp, {
          label: 'Tolerance',
          min: 0,
          allowEmpty: true,
          emptyVal: 0,
          validate: v => (tgt.tolMode !== 'abs' && v >= 100) ? 'must be < 100%' : null,
          getPrev: () => (Number(tgt.tolVal) > 0 ? Number(tgt.tolVal) : ''),
          format: v => (Number(v) > 0 ? String(Math.round(Number(v) * 1e6) / 1e6) : ''),
          showToastFn: onShowToast,
          onValid: (v) => {
            tgt.tolVal = Number(v) || 0;
            onPushHistory(true);
            onUpdateAll(true);
          }
        });
      };
      tinp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipTolChg = true; commitTolInp(); }
      });
      tinp.addEventListener('change', () => {
        if (skipTolChg) { skipTolChg = false; return; }
        commitTolInp();
      });
    });

    cardEl.querySelectorAll('[data-tol-mode]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tgt = getTolTarget(btn.dataset.eid);
        if (!tgt) return;
        tgt.tolMode = btn.dataset.tolMode === 'abs' ? 'abs' : 'pct';
        if (tgt.tolMode === 'pct' && tgt.tolVal >= 100) tgt.tolVal = 99;
        onPushHistory(true);
        onUpdateAll(true);
      });
    });

    cardEl.querySelectorAll('[data-tol-chip]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tgt = getTolTarget(btn.dataset.eid);
        if (!tgt) return;
        tgt.tolMode = 'pct';
        tgt.tolVal = parseFloat(btn.dataset.tolChip) || 0;
        onPushHistory(true);
        onUpdateAll(true);
      });
    });

    cardEl.querySelectorAll('[data-tol-apply-all]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const comp = getComps().find(x => x.id === id);
        if (!comp) return;
        const src = (comp.type === 'subgroup' && Array.isArray(comp.elements))
          ? (comp.elements.find(x => x.id === comp.selectedElemId) || comp.elements[0])
          : comp;
        if (!src || src.tolMode === 'abs' || !(Number(src.tolVal) > 0)) return;
        const pct = Number(src.tolVal);
        getComps().forEach(cm => {
          if (!cm || cm.type === 'touchstone') return;
          if (cm.type === 'subgroup' && Array.isArray(cm.elements)) {
            cm.elements.forEach(el => { el.tolMode = 'pct'; el.tolVal = pct; });
          } else {
            cm.tolMode = 'pct';
            cm.tolVal = pct;
          }
        });
        onPushHistory(true);
        onUpdateAll(true);
        if (onShowToast) onShowToast(`Applied ±${pct}% tolerance to all components`);
      });
    });

    cardEl.querySelectorAll('[data-gact="nudge-el"]').forEach(btn => {
      const eid = parseInt(btn.dataset.eid, 10);
      const dir = parseInt(btn.dataset.dir, 10) || 1;
      attachHoldRepeat(btn, () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); return; }
        const comp = getComps().find(x => x.id === id);
        const el = comp && comp.elements && comp.elements.find(x => x.id === eid);
        if (!el) return;
        uicApplySubNudge(cardEl, el, eid, dir, isDelta);
        updateSubTabVal(eid, el);
        onUpdateAll(false);
      }, () => {
        if (!isCircuitLocked) onPushHistory(true);
      }, false);
    });

    cardEl.querySelectorAll('[data-gact]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.dataset.gact === 'nudge-el' && btn._holdRepeated) {
          btn._holdRepeated = false;
          return;
        }
        const compsArr = getComps();
        const cIdx = compsArr.findIndex(x => x.id === id);
        const comp = compsArr[cIdx];
        if (!comp || comp.type !== 'subgroup' || !Array.isArray(comp.elements)) return;
        const gact = btn.dataset.gact;
        const eid = parseInt(btn.dataset.eid, 10);

        if (isCircuitLocked && gact !== 'select-el') {
          onShowToast('Circuit is locked — click 🔒 to unlock');
          return;
        }

        if (gact === 'mount') {
          comp.mount = btn.dataset.val === 'shunt' ? 'shunt' : 'series';
        } else if (gact === 'gtype') {
          comp.groupType = btn.dataset.val === 'parallel' ? 'parallel' : 'series';
        } else if (gact === 'select-el') {
          comp.selectedElemId = eid;
          state.selectedCompId = id;
          state.selectedElemId = eid;
          onUpdateAll(true);
          return;
        } else if (gact === 'add') {
          if (comp.elements.length >= 3) {
            onShowToast('Maximum 3 elements per subgroup');
            return;
          }
          const created = createSubElement(btn.dataset.gtype);
          if (isDelta) created.baseVal = created.val;
          comp.elements.push(created);
          comp.selectedElemId = created.id;
          state.selectedCompId = id;
          state.selectedElemId = created.id;
        } else if (gact === 'ekind') {
          const elIdx = comp.elements.findIndex(x => x.id === eid);
          if (elIdx !== -1 && comp.elements[elIdx].kind !== btn.dataset.val) {
            const repl = createSubElement(btn.dataset.val);
            repl.id = comp.elements[elIdx].id;
            repl.enabled = comp.elements[elIdx].enabled;
            if (isDelta) repl.baseVal = repl.val;
            comp.elements[elIdx] = repl;
          }
        } else if (gact === 'toggle-el') {
          const el = comp.elements.find(x => x.id === eid);
          if (el) el.enabled = el.enabled === false ? true : false;
        } else if (gact === 'nudge-el') {
          const el = comp.elements.find(x => x.id === eid);
          const dir = parseInt(btn.dataset.dir, 10) || 1;
          if (el) {
            uicApplySubNudge(cardEl, el, eid, dir, isDelta);
            updateSubTabVal(eid, el);
          }
        } else if (gact === 'del') {
          const idx = parseInt(btn.dataset.idx, 10);
          if (idx >= 0 && idx < comp.elements.length) {
            comp.elements.splice(idx, 1);
          }
          if (comp.elements.length === 1) {
            // Auto-simplify back to single-element stage!
            const remEl = comp.elements[0];
            const simplified = simplifySubgroupIfSingle(comp);
            if (isDelta && remEl) {
              simplified.baseVal = Number.isFinite(remEl.baseVal) ? remEl.baseVal : remEl.val;
            }
            compsArr[cIdx] = simplified;
            state.selectedElemId = null;
          } else if (comp.elements.length === 0) {
            compsArr.splice(cIdx, 1);
            if (state.selectedCompId === id) state.selectedCompId = null;
            state.selectedElemId = null;
          } else {
            comp.selectedElemId = comp.elements[Math.min(idx, comp.elements.length - 1)].id;
            state.selectedElemId = comp.selectedElemId;
          }
        }
        onPushHistory(true);
        onUpdateAll(true);
      });
    });

    const tsNameEl = cardEl.querySelector('.ts-custom-name');
    if (tsNameEl) {
      tsNameEl.addEventListener('input', () => {
        onUpdateComp(id, 'customName', tsNameEl.value, false);
        const titleSpan = cardEl.querySelector('.comp-title-txt');
        if (titleSpan) titleSpan.textContent = tsNameEl.value || 'Touchstone (SnP)';
      });
      tsNameEl.addEventListener('change', () => {
        onPushHistory(true);
        onUpdateAll(true);
      });
    }

    cardEl.querySelectorAll('.ts-ext-inp').forEach(einp => {
      const pIdx = einp.dataset.tsExt === '2' ? 2 : 1;
      const pKey = pIdx === 2 ? 'portExt2Ps' : 'portExt1Ps';
      let skipExtChg = false;
      const applyPs = (c, ps) => {
        c[pKey] = ps;
        if (pIdx === 1 && c.portExtLinked && c.tsData && c.tsData.ports === 2) c.portExt2Ps = ps;
      };
      einp.addEventListener('input', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const c = getComps().find(x => x.id === id);
        if (!c) return;
        const raw = einp.value.trim();
        if (!raw) {
          applyPs(c, 0);
          einp.classList.remove('input-invalid');
          onUpdateAll(false);
          return;
        }
        const ev = evalMathExpr(raw);
        if (!ev.ok) return;
        const ps = portExtDisplayToPs(ev.value, c.portExtMode || 'ps', c.portExtEr || 1, getFreqHz());
        if (!Number.isFinite(ps) || Math.abs(ps) > 50000) return;
        einp.classList.remove('input-invalid');
        applyPs(c, ps);
        onUpdateAll(false);
      });
      const commitExt = () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const c = getComps().find(x => x.id === id);
        if (!c) return;
        const mode = c.portExtMode || 'ps';
        const er = c.portExtEr || 1;
        const f0Hz = getFreqHz();
        const uLbl = mode === 'deg' ? '°@f₀' : mode;
        const maxAbs = Math.max(50000, Math.abs(portExtPsToDisplay(50000, mode, er, f0Hz)));
        evalFieldExpr(einp, {
          label: `Port ${pIdx} Extension (${uLbl})`,
          min: -maxAbs,
          max: maxAbs,
          allowEmpty: true,
          emptyVal: 0,
          getPrev: () => fmtPortExtDisp(c[pKey], mode, er, f0Hz),
          format: v => (Number(v) ? String(Number(Number(v).toPrecision(6))) : ''),
          showToastFn: onShowToast,
          onValid: (v) => {
            const ps = portExtDisplayToPs(Number(v) || 0, mode, er, f0Hz);
            applyPs(c, Math.max(-50000, Math.min(50000, ps)));
            onPushHistory(true);
            onUpdateAll(true);
          }
        });
      };
      einp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); skipExtChg = true; commitExt(); }
      });
      einp.addEventListener('change', () => {
        if (skipExtChg) { skipExtChg = false; return; }
        commitExt();
      });
    });
    cardEl.querySelectorAll('[data-ts-ext-mode]').forEach(sel => {
      sel.addEventListener('change', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const c = getComps().find(x => x.id === id);
        if (!c) return;
        c.portExtMode = ['ps', 'mm', 'deg'].includes(sel.value) ? sel.value : 'ps';
        onPushHistory(true);
        onUpdateAll(true);
      });
    });
    cardEl.querySelectorAll('[data-ts-ext-link]').forEach(chk => {
      chk.addEventListener('change', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const c = getComps().find(x => x.id === id);
        if (!c) return;
        c.portExtLinked = chk.checked;
        if (c.portExtLinked) {
          c.portExt2Ps = c.portExt1Ps;
          c.portExtLoss2 = c.portExtLoss1;
        }
        onPushHistory(true);
        onUpdateAll(true);
      });
    });
    cardEl.querySelectorAll('[data-ts-ext-opt]').forEach(oinp => {
      const optKey = oinp.dataset.tsExtOpt;
      oinp.addEventListener('change', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const c = getComps().find(x => x.id === id);
        if (!c) return;
        const raw = oinp.value.trim();
        const ev = raw ? evalMathExpr(raw) : { ok: true, value: optKey === 'er' ? 1 : 0 };
        if (!ev.ok) { onUpdateAll(true); return; }
        if (optKey === 'er') c.portExtEr = Math.max(1, Math.min(100, ev.value));
        else if (optKey === 'loss1') {
          c.portExtLoss1 = Math.max(-40, Math.min(40, ev.value));
          if (c.portExtLinked && c.tsData && c.tsData.ports === 2) c.portExtLoss2 = c.portExtLoss1;
        } else if (optKey === 'loss2') {
          c.portExtLoss2 = Math.max(-40, Math.min(40, ev.value));
        }
        onPushHistory(true);
        onUpdateAll(true);
      });
    });

    const tsFileEl = cardEl.querySelector('.ts-file-inp');
    if (tsFileEl) {
      tsFileEl.addEventListener('click', () => { tsFileEl.value = ''; });
      tsFileEl.addEventListener('change', () => {
        const f = tsFileEl.files && tsFileEl.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          const chk = parseTouchstoneFile(f.name, rd.result);
          if (!chk.ok) { onShowToast(chk.error); return; }
          const p = chk.parsed;
          const c = getComps().find(x => x.id === id);
          if (c) {
            c.fileName = f.name;
            c.tsData = p;
            c.flipped = false;
            c.pasteOpen = false;
            onPushHistory(true);
            onUpdateAll(true);
            if (p.rawPorts > 2 && onOpenSnpPortPicker) {
              onOpenSnpPortPicker(id);
            } else {
              onShowToast(`Loaded ${f.name}`);
            }
          }
        };
        rd.readAsText(f);
      });
    }

    // Allow dragging and dropping Touchstone (.s1p/.s2p) files directly onto any Lab component card
    if (onDropFileOnComp) {
      cardEl.addEventListener('dragover', (e) => {
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        cardEl.classList.add('ts-file-drop');
      });
      cardEl.addEventListener('dragleave', (e) => {
        if (!cardEl.contains(e.relatedTarget)) cardEl.classList.remove('ts-file-drop');
      });
      cardEl.addEventListener('drop', (e) => {
        cardEl.classList.remove('ts-file-drop');
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        e.preventDefault();
        e.stopPropagation();
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); return; }
        onDropFileOnComp(id, files[0]);
      });
    }

    cardEl.querySelectorAll('[data-act="nudge"]').forEach(btn => {
      attachHoldRepeat(
        btn,
        () => {
          if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); return; }
          onNudgeComp(id, valK, parseInt(btn.dataset.dir, 10), stepK, false);
          if (!isDelta && rangeEl && rangeEl.dataset.esGrid === '1') {
            const compObj = getComps().find(x => x.id === id);
            const curES = state.eSeriesSnap && state.eSeriesSnap !== 'off' ? state.eSeriesSnap : null;
            if (compObj && curES && isESeriesCompType(compObj.type)) {
              uicSyncESGridSlider(rangeEl, compObj[valK], compObj[minK], compObj[maxK], curES);
              if (numEl) numEl.value = fmtESeriesVal(compObj[valK], curES);
            }
          }
        },
        () => { if (!isCircuitLocked) onPushHistory(true); }
      );
    });

    cardEl.querySelectorAll('[data-act]').forEach(btn => {
      if (btn.dataset.act === 'nudge') return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        const lockFreeActs = ['color', 'ts-info', 'drawer', 'info'];
        if (isCircuitLocked && !lockFreeActs.includes(act)) {
          onShowToast('Circuit is locked — click 🔒 to unlock');
          return;
        }
        if (act === 'color') onOpenColorPop(e, id);
        else if (act === 'switch-type') onOpenTypePop(e, id);
        else if (act === 'ts-info') onOpenTSInfo(id);
        else if (act === 'ts-ports') {
          if (onOpenSnpPortPicker) onOpenSnpPortPicker(id);
        } else if (act === 'ts-ext-reset') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            c.portExt1Ps = 0;
            c.portExt2Ps = 0;
            c.portExtLoss1 = 0;
            c.portExtLoss2 = 0;
            onPushHistory(true);
            onUpdateAll(true);
            onShowToast('Port extensions & loss reset');
          }
        } else if (act === 'ts-ext-neg') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            c.portExt1Ps = -(Number(c.portExt1Ps) || 0);
            c.portExt2Ps = -(Number(c.portExt2Ps) || 0);
            onPushHistory(true);
            onUpdateAll(true);
          }
        } else if (act === 'ts-ext-more') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            c.portExtOpen = !c.portExtOpen;
            onUpdateAll(true);
          }
        } else if (act === 'ts-ext-auto') {
          const c = getComps().find(x => x.id === id);
          if (c && c.tsData) {
            const p1 = estimateAutoPortExtPs(c.tsData, c.flipped ? 2 : 1);
            const p2 = c.tsData.ports === 2 ? estimateAutoPortExtPs(c.tsData, c.flipped ? 1 : 2) : null;
            if (p1 === null) {
              onShowToast('Auto-delay needs ≥2 valid reflection points');
            } else {
              c.portExt1Ps = p1;
              if (c.tsData.ports === 2) {
                c.portExt2Ps = c.portExtLinked ? p1 : (p2 !== null ? p2 : p1);
              }
              onPushHistory(true);
              onUpdateAll(true);
              onShowToast(`Auto delay: P1 ${p1} ps${c.tsData.ports === 2 ? `, P2 ${c.portExt2Ps} ps` : ''}`);
            }
          }
        }
        else if (act === 'drawer') onToggleDrawer(id, btn.dataset.key);
        else if (act === 'toggle') onToggleComp(id);
        else if (act === 'delete') onDeleteComp(id);
        else if (act === 'nudge') onNudgeComp(id, valK, parseInt(btn.dataset.dir, 10), stepK, true);
        else if (act === 'set-key') onUpdateComp(id, btn.dataset.key, btn.dataset.val, true);
        else if (act === 'info') onOpenInfo(btn.dataset.info);
        else if (act === 'ts-flip') {
          const c = getComps().find(x => x.id === id);
          if (c && c.tsData && c.tsData.ports === 2) {
            c.flipped = !c.flipped;
            onPushHistory(true);
            onUpdateAll(true);
            onShowToast(c.flipped ? 'Ports flipped (P2 ⇄ P1)' : 'Ports restored (P1 → P2)');
          }
        } else if (act === 'promote-sub') {
          const compsArr = getComps();
          const idx = compsArr.findIndex(x => x.id === id);
          if (idx !== -1 && isLumpedSingle(compsArr[idx])) {
            const origBase = compsArr[idx].baseVal;
            const promoted = promoteToSubgroup(compsArr[idx], btn.dataset.gtype || 'C');
            if (isDelta && Array.isArray(promoted.elements)) {
              if (promoted.elements[0]) promoted.elements[0].baseVal = Number.isFinite(origBase) ? origBase : promoted.elements[0].val;
              if (promoted.elements[1]) promoted.elements[1].baseVal = promoted.elements[1].val;
            }
            compsArr[idx] = promoted;
            state.selectedCompId = promoted.id;
            state.selectedElemId = promoted.selectedElemId;
            onPushHistory(true);
            onUpdateAll(true);
          }
        } else if (act === 'ts-sample-s1p') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            const s1 = generateSampleS1P();
            c.fileName = s1.fileName || s1.name;
            c.tsData = s1.parsed || parseTouchstone(s1.text);
            c.s1pMode = 'load';
            c.flipped = false;
            c.pasteOpen = false;
            onPushHistory(true);
            onUpdateAll(true);
            onShowToast(`Loaded ${c.fileName}`);
          }
        } else if (act === 'ts-sample-lna') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            const sl = generateSampleActiveS2P();
            c.fileName = sl.fileName || sl.name;
            c.tsData = sl.parsed || parseTouchstone(sl.text);
            c.flipped = false;
            onPushHistory(true);
            onUpdateAll(true);
            onShowToast(`Loaded ${c.fileName}`);
          }
        } else if (act === 'ts-sample') {
          const c = getComps().find(x => x.id === id);
          if (c) {
            const s2 = generateSampleS2P();
            c.fileName = s2.fileName || s2.name;
            c.tsData = s2.parsed || parseTouchstone(s2.text);
            c.flipped = false;
            onPushHistory(true);
            onUpdateAll(true);
            onShowToast(`Loaded ${c.fileName}`);
          }
        }
      });
    });

    const nlChk = cardEl.querySelector('.amp-nl-chk');
    if (nlChk) {
      nlChk.addEventListener('change', () => {
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        onUpdateComp(id, 'nlEnabled', nlChk.checked, true);
      });
    }
    cardEl.querySelectorAll('.ml-dot-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isCircuitLocked) { onShowToast('Circuit is locked — click 🔒 to unlock'); onUpdateAll(true); return; }
        const cur = getComps().find(x => x.id === id);
        if (!cur) return;
        onUpdateComp(id, 'dotInvert', !cur.dotInvert, true);
      });
    });
  });
}

// Inspect Workspace Touchstone Grid (up to 12 independent SnP circuits, 1 Touchstone per circuit)
export function renderInspectGrid(callbacks) {
  const {
    onSelectCircuit,
    onToggleVisible,
    onDeleteCircuit,
    onLoadFileIntoSlot,
    onOpenNewFile,
    onLoadSample,
    onSendToLab,
    onOpenTSInfoByKey,
    onFlipTouchstone,
    onRenameCircuit,
    onReorderCircuit,
    onCycleColor,
    onExportTS,
    onOpenInspectPorts,
    onUpdateInspectPortExt,
    onShowToast,
    maxCircuits = CIRCUIT_KEYS.length
  } = callbacks;

  const gridEl = document.getElementById('inspect-grid');
  const clearBtn = document.getElementById('btn-inspect-clear');
  if (!gridEl) return;

  const keys = getCircuitKeys();
  const populatedKeys = keys.filter(k => (getComps(k) || []).some(c => c.type === 'touchstone' && c.tsData));
  if (clearBtn) clearBtn.classList.toggle('hidden', populatedKeys.length === 0);

  let html = populatedKeys.map(k => {
    const meta = getCircuitMeta(k);
    const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
    if (!comp) return '';
    const ts = comp.tsData;
    const isAct = state.activeCircuit === k;
    const isVis = meta.visible !== false;
    const dispName = comp.customName || comp.fileName || meta.name;
    const is2P = ts.ports === 2;
    const isMultiP = Boolean(ts.rawPorts > 2);
    const pALbl = ts.selectedPortA || 1;
    const pBLbl = ts.selectedPortB || 2;
    const portTag = isMultiP
      ? `${ts.rawPorts}-Port → P${pALbl}${is2P ? `–P${pBLbl}` : ' (1P)'}${is2P && comp.flipped ? ' · Flip' : ''}`
      : (ts.ports === 1 ? '1-Port (.s1p)' : `2-Port (.s2p)${comp.flipped ? ' · P2⇄P1' : ''}`);
    const ext1 = Number(comp.portExt1Ps) || 0;
    const ext2 = Number(comp.portExt2Ps) || 0;
    const spanTxt = fmtFreqSpan(ts.fMin, ts.fMax, state.freqUnitPref);
    let stepBadge = '';
    if (ts.isUniformStep && ts.nominalStepHz > 0) stepBadge = ` · Δf ${fmtFreq(ts.nominalStepHz, state.freqUnitPref)}`;
    else if (ts.dfMin > 0 && ts.dfMax > ts.dfMin) stepBadge = ` · Δf ${fmtFreqSpan(ts.dfMin, ts.dfMax, state.freqUnitPref)}`;
    const ptsTxt = `${ts.data ? ts.data.length : 0} pts${stepBadge} · ${ts.rRef || 50}\u00A0Ω`;
    const activePillHtml = ts.isActive
      ? `<span class="inspect-active-pill mono">${Number.isFinite(ts.maxS21Db) && ts.maxS21Db > 0.05 ? `Active · +${ts.maxS21Db.toFixed(1)} dB` : 'Active'}</span>`
      : '';
    const miniSvg = buildMiniInspectLadderSVG(comp, meta.color || '#6fa8e8');

    return `<div class="inspect-card ${isAct ? 'active' : ''} ${isVis ? '' : 'muted'}" data-ikey="${k}" title="${populatedKeys.length >= 2 ? 'Drag to reorder' : ''}">
      <div class="inspect-card-top">
        <div class="inspect-card-id">
          <button type="button" class="inspect-dot" data-iact="color" data-ikey="${k}" style="background:${meta.color};" title="Click to change color" aria-label="Change color"></button>
          <span class="inspect-key mono">${k}</span>
          <input type="text" class="inspect-name-inp" value="${escHtml(dispName)}" data-ikey="${k}" title="Click to rename" />
        </div>
        <div class="inspect-card-btns">
          <button class="icon-btn btn-mini" data-iact="info" data-ikey="${k}" title="Touchstone File Info">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/><line x1="12" y1="11" x2="12" y2="18"/></svg>
          </button>
          <button class="icon-btn btn-mini ${isVis ? '' : 'btn-bypassed'}" data-iact="vis" data-ikey="${k}" title="${isVis ? 'Hide from plots' : 'Show on plots'}">
            ${isVis
              ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
              : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19C5.5 19 2 12 2 12a18.45 18.45 0 0 1 5.06-5.94"/><line x1="2" y1="2" x2="22" y2="22"/></svg>'}
          </button>
          <button class="icon-btn btn-mini btn-del-dark" data-iact="del" data-ikey="${k}" title="Remove">×</button>
        </div>
      </div>
      <div class="inspect-card-vis">${miniSvg}</div>
      <div class="inspect-card-meta mono">
        <span>${portTag}</span>
        ${activePillHtml}
        <span>${escHtml(spanTxt)}</span>
        <span class="muted">${ptsTxt}</span>
      </div>
      ${buildPortExtHtml(comp, is2P, { isInspect: true, key: k })}
      <div class="inspect-card-foot">
        <div class="inline-grp">
          <label class="icon-btn btn-mini" style="cursor:pointer;" title="Replace Touchstone File">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <input type="file" accept=".s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s8p,.s12p,.snp,.ts,text/plain,*/*" class="hidden inspect-repl-inp" data-ikey="${k}" />
          </label>
          ${isMultiP ? `<button class="btn btn-xs" data-iact="ports" data-ikey="${k}" title="Select which port(s) to extract from ${ts.rawPorts}-port file">Ports</button>` : ''}
          ${is2P ? `<button class="btn btn-xs btn-flip ${comp.flipped ? 'active' : ''}" data-iact="flip" data-ikey="${k}" title="Swap Port 1 and Port 2 (S₁₁↔S₂₂, S₂₁↔S₁₂)">Flip</button>` : ''}
          <button class="btn btn-xs" data-iact="export-ts" data-ikey="${k}" title="Export Touchstone (SnP)">Export</button>
        </div>
        <button class="btn btn-xs btn-lab-xfer" data-iact="send-lab" data-ikey="${k}" title="Copy this Touchstone block into Lab workbench">Copy to Lab</button>
      </div>
    </div>`;
  }).join('');

  if (populatedKeys.length < maxCircuits) {
    html += `<div class="inspect-card inspect-add-card">
      <button class="btn btn-primary btn-sm inspect-add-btn" id="btn-inspect-add-file">+ Load Touchstone</button>
      <div class="inspect-sample-row">
        <button class="btn btn-xs" data-isample="s2p">Sample .s2p</button>
        <button class="btn btn-xs" data-isample="s1p">Sample .s1p</button>
        <button class="btn btn-xs adv-only" data-isample="lna" title="Sample Active LNA (.s2p)">Sample LNA</button>
      </div>
    </div>`;
  }

  gridEl.innerHTML = html;

  let suppressCardClickUntil = 0;
  gridEl.querySelectorAll('.inspect-card[data-ikey]').forEach(card => {
    const k = card.dataset.ikey;
    card.addEventListener('click', (e) => {
      if (Date.now() < suppressCardClickUntil) return;
      if (e.target.closest('button, input, label')) return;
      onSelectCircuit(k);
    });

    if (populatedKeys.length >= 2 && onReorderCircuit) {
      let holdTimer = null;
      let mouseArmed = false;
      let dragging = false;
      let sx = 0, sy = 0;
      let destSlotIdx = null;
      let dropBarEl = null;

      const clearHold = () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        mouseArmed = false;
      };
      const clearDragUI = () => {
        card.classList.remove('is-dragging');
        if (dropBarEl && dropBarEl.parentNode) dropBarEl.parentNode.removeChild(dropBarEl);
        dropBarEl = null;
      };
      const beginDrag = (ptrId) => {
        dragging = true;
        destSlotIdx = null;
        card.classList.add('is-dragging');
        dropBarEl = document.createElement('div');
        dropBarEl.className = 'inspect-drop-indicator';
        gridEl.appendChild(dropBarEl);
        if (navigator.vibrate) { try { navigator.vibrate(14); } catch (_) {} }
        try { card.setPointerCapture(ptrId); } catch (_) {}
      };
      const updateDropIndicator = (cx, cy) => {
        if (!dropBarEl) return;
        const cards = [...gridEl.querySelectorAll('.inspect-card[data-ikey]')];
        if (!cards.length) return;
        const gr = gridEl.getBoundingClientRect();
        let bestIdx = 0;
        let bestDist = Infinity;
        let barRect = null;
        cards.forEach((cEl, idx) => {
          const r = cEl.getBoundingClientRect();
          const dBefore = Math.hypot(cx - r.left, cy - (r.top + r.height / 2));
          if (dBefore < bestDist) {
            bestDist = dBefore;
            bestIdx = idx;
            barRect = {
              x: Math.max(2, r.left - gr.left - 5),
              y: r.top - gr.top + 4,
              h: Math.max(24, r.height - 8)
            };
          }
          const dAfter = Math.hypot(cx - r.right, cy - (r.top + r.height / 2));
          if (dAfter < bestDist) {
            bestDist = dAfter;
            bestIdx = idx + 1;
            barRect = {
              x: r.right - gr.left + 2,
              y: r.top - gr.top + 4,
              h: Math.max(24, r.height - 8)
            };
          }
        });
        destSlotIdx = bestIdx;
        if (barRect) {
          dropBarEl.style.left = `${barRect.x}px`;
          dropBarEl.style.top = `${barRect.y}px`;
          dropBarEl.style.height = `${barRect.h}px`;
          dropBarEl.style.opacity = '1';
        }
      };

      card.addEventListener('pointerdown', (e) => {
        if (e.button && e.button !== 0) return;
        if (e.target.closest('button, input, label')) return;
        sx = e.clientX;
        sy = e.clientY;
        clearHold();
        if (e.pointerType !== 'touch') {
          mouseArmed = true;
          try { card.setPointerCapture(e.pointerId); } catch (_) {}
        } else {
          holdTimer = setTimeout(() => {
            holdTimer = null;
            beginDrag(e.pointerId);
            updateDropIndicator(sx, sy);
          }, 240);
        }
      });

      card.addEventListener('pointermove', (e) => {
        if (mouseArmed && !dragging) {
          if (Math.hypot(e.clientX - sx, e.clientY - sy) > 5) {
            mouseArmed = false;
            beginDrag(e.pointerId);
          } else {
            return;
          }
        }
        if (holdTimer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) {
          clearHold();
          return;
        }
        if (!dragging) return;
        e.preventDefault();
        updateDropIndicator(e.clientX, e.clientY);
      });

      const endDrag = () => {
        clearHold();
        if (!dragging) return;
        dragging = false;
        const slot = destSlotIdx;
        destSlotIdx = null;
        clearDragUI();
        suppressCardClickUntil = Date.now() + 260;
        const fromIdx = populatedKeys.indexOf(k);
        if (slot !== null && fromIdx !== -1) {
          let dest = slot;
          if (dest > fromIdx) dest -= 1;
          if (dest !== fromIdx && dest >= 0 && dest < populatedKeys.length) {
            onReorderCircuit(k, dest);
          }
        }
      };
      card.addEventListener('pointerup', endDrag);
      card.addEventListener('pointercancel', endDrag);
    }
  });

  gridEl.querySelectorAll('.inspect-name-inp').forEach(inp => {
    const k = inp.dataset.ikey;
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('change', () => onRenameCircuit(k, inp.value));
  });

  gridEl.querySelectorAll('.inspect-ext-inp').forEach(einp => {
    const k = einp.dataset.ikey;
    const pIdx = einp.dataset.iext === '2' ? 2 : 1;
    let skipExt = false;
    einp.addEventListener('click', (e) => e.stopPropagation());
    einp.addEventListener('pointerdown', (e) => e.stopPropagation());
    const makePatch = (comp, ps) => {
      const pKey = pIdx === 2 ? 'portExt2Ps' : 'portExt1Ps';
      const patch = { [pKey]: ps };
      if (pIdx === 1 && comp && comp.portExtLinked && comp.tsData && comp.tsData.ports === 2) {
        patch.portExt2Ps = ps;
      }
      return patch;
    };
    einp.addEventListener('input', () => {
      if (!onUpdateInspectPortExt) return;
      const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
      if (!comp) return;
      const raw = einp.value.trim();
      if (!raw) {
        einp.classList.remove('input-invalid');
        onUpdateInspectPortExt(k, 'patch', makePatch(comp, 0), false);
        return;
      }
      const ev = evalMathExpr(raw);
      if (!ev.ok) return;
      const ps = portExtDisplayToPs(ev.value, comp.portExtMode || 'ps', comp.portExtEr || 1, getFreqHz());
      if (!Number.isFinite(ps) || Math.abs(ps) > 50000) return;
      einp.classList.remove('input-invalid');
      onUpdateInspectPortExt(k, 'patch', makePatch(comp, ps), false);
    });
    const commitExt = () => {
      if (!onUpdateInspectPortExt) return;
      const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
      if (!comp) return;
      const pKey = pIdx === 2 ? 'portExt2Ps' : 'portExt1Ps';
      const mode = comp.portExtMode || 'ps';
      const er = comp.portExtEr || 1;
      const f0Hz = getFreqHz();
      const uLbl = mode === 'deg' ? '°@f₀' : mode;
      const maxAbs = Math.max(50000, Math.abs(portExtPsToDisplay(50000, mode, er, f0Hz)));
      evalFieldExpr(einp, {
        label: `Port ${pIdx} Extension (${uLbl})`,
        min: -maxAbs,
        max: maxAbs,
        allowEmpty: true,
        emptyVal: 0,
        getPrev: () => fmtPortExtDisp(comp[pKey], mode, er, f0Hz),
        format: v => (Number(v) ? String(Number(Number(v).toPrecision(6))) : ''),
        showToastFn: onShowToast,
        onValid: (v) => {
          const ps = Math.max(-50000, Math.min(50000, portExtDisplayToPs(Number(v) || 0, mode, er, f0Hz)));
          onUpdateInspectPortExt(k, 'patch', makePatch(comp, ps), true);
        }
      });
    };
    einp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); skipExt = true; commitExt(); }
    });
    einp.addEventListener('change', () => {
      if (skipExt) { skipExt = false; return; }
      commitExt();
    });
  });

  gridEl.querySelectorAll('[data-iext-mode]').forEach(sel => {
    const k = sel.dataset.ikey;
    sel.addEventListener('click', (e) => e.stopPropagation());
    sel.addEventListener('pointerdown', (e) => e.stopPropagation());
    sel.addEventListener('change', () => {
      if (!onUpdateInspectPortExt) return;
      const nextMode = ['ps', 'mm', 'deg'].includes(sel.value) ? sel.value : 'ps';
      onUpdateInspectPortExt(k, 'patch', { portExtMode: nextMode }, true);
    });
  });

  gridEl.querySelectorAll('[data-iext-link]').forEach(chk => {
    const k = chk.dataset.ikey;
    chk.addEventListener('click', (e) => e.stopPropagation());
    chk.addEventListener('pointerdown', (e) => e.stopPropagation());
    chk.addEventListener('change', () => {
      if (!onUpdateInspectPortExt) return;
      const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
      if (!comp) return;
      const patch = { portExtLinked: chk.checked };
      if (chk.checked) {
        patch.portExt2Ps = Number(comp.portExt1Ps) || 0;
        patch.portExtLoss2 = Number(comp.portExtLoss1) || 0;
      }
      onUpdateInspectPortExt(k, 'patch', patch, true);
    });
  });

  gridEl.querySelectorAll('[data-iext-opt]').forEach(oinp => {
    const k = oinp.dataset.ikey;
    const optKey = oinp.dataset.iextOpt;
    oinp.addEventListener('click', (e) => e.stopPropagation());
    oinp.addEventListener('pointerdown', (e) => e.stopPropagation());
    oinp.addEventListener('change', () => {
      if (!onUpdateInspectPortExt) return;
      const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
      if (!comp) return;
      const raw = oinp.value.trim();
      const ev = raw ? evalMathExpr(raw) : { ok: true, value: optKey === 'er' ? 1 : 0 };
      if (!ev.ok) { onUpdateInspectPortExt(k, 'patch', {}, true); return; }
      const patch = {};
      if (optKey === 'er') patch.portExtEr = Math.max(1, Math.min(100, ev.value));
      else if (optKey === 'loss1') {
        patch.portExtLoss1 = Math.max(-40, Math.min(40, ev.value));
        if (comp.portExtLinked && comp.tsData && comp.tsData.ports === 2) patch.portExtLoss2 = patch.portExtLoss1;
      } else if (optKey === 'loss2') {
        patch.portExtLoss2 = Math.max(-40, Math.min(40, ev.value));
      }
      onUpdateInspectPortExt(k, 'patch', patch, true);
    });
  });

  gridEl.querySelectorAll('[data-iact]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = btn.dataset.iact;
      const k = btn.dataset.ikey;
      if (act === 'vis') onToggleVisible(k);
      else if (act === 'color' && onCycleColor) onCycleColor(k);
      else if (act === 'del') onDeleteCircuit(k);
      else if (act === 'send-lab') onSendToLab(k);
      else if (act === 'info') onOpenTSInfoByKey(k);
      else if (act === 'flip' && onFlipTouchstone) onFlipTouchstone(k);
      else if (act === 'export-ts' && onExportTS) onExportTS(k);
      else if (act === 'ports' && onOpenInspectPorts) onOpenInspectPorts(k);
      else if (act === 'ext-reset' && onUpdateInspectPortExt) {
        onUpdateInspectPortExt(k, 'patch', { portExt1Ps: 0, portExt2Ps: 0, portExtLoss1: 0, portExtLoss2: 0 }, true);
        if (onShowToast) onShowToast(`Slot ${k}: Port extensions & loss reset`);
      } else if (act === 'ext-neg' && onUpdateInspectPortExt) {
        const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
        if (comp) {
          onUpdateInspectPortExt(k, 'patch', {
            portExt1Ps: -(Number(comp.portExt1Ps) || 0),
            portExt2Ps: -(Number(comp.portExt2Ps) || 0)
          }, true);
        }
      } else if (act === 'ext-more' && onUpdateInspectPortExt) {
        const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
        if (comp) onUpdateInspectPortExt(k, 'patch', { portExtOpen: !comp.portExtOpen }, true);
      } else if (act === 'ext-auto' && onUpdateInspectPortExt) {
        const comp = (getComps(k) || []).find(c => c.type === 'touchstone' && c.tsData);
        if (comp && comp.tsData) {
          const p1 = estimateAutoPortExtPs(comp.tsData, comp.flipped ? 2 : 1);
          const p2 = comp.tsData.ports === 2 ? estimateAutoPortExtPs(comp.tsData, comp.flipped ? 1 : 2) : null;
          if (p1 === null) {
            if (onShowToast) onShowToast('Auto-delay needs ≥2 valid reflection points');
          } else {
            const patch = { portExt1Ps: p1 };
            if (comp.tsData.ports === 2) {
              patch.portExt2Ps = comp.portExtLinked ? p1 : (p2 !== null ? p2 : p1);
            }
            onUpdateInspectPortExt(k, 'patch', patch, true);
            if (onShowToast) onShowToast(`Slot ${k} Auto delay: P1 ${p1} ps${comp.tsData.ports === 2 ? `, P2 ${patch.portExt2Ps} ps` : ''}`);
          }
        }
      }
    });
  });

  gridEl.querySelectorAll('.inspect-repl-inp').forEach(inp => {
    inp.addEventListener('click', (e) => { e.stopPropagation(); inp.value = ''; });
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (f) onLoadFileIntoSlot(inp.dataset.ikey, f);
    });
  });

  const addBtn = gridEl.querySelector('#btn-inspect-add-file');
  if (addBtn) {
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenNewFile();
    });
  }

  gridEl.querySelectorAll('[data-isample]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onLoadSample(btn.dataset.isample);
    });
  });
}
