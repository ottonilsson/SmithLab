// =========================================================================
// DIGITAL MARKER BAR, COMPACT MARKER STRIP & SWEEP SLIDER
// =========================================================================
import {
  isKurokawa, evalPointMetrics, fmtFreq, fmtFreqInUnit, chooseAxisFreqUnit,
  fmtImpedance, fmtRefl, fmtEngSI, parseFreqExpr, fmtSignedFreq, fmtSignedNum
} from './rf-math.js';
import { interpTS } from './touchstone.js';
import { state, getComps, getFreqHz, getMarkerSweepBounds, saveStorage } from './state.js';
import { showToast, flashInvalidInput, uiFmtDeltaZ, uiFmtDeltaRefl } from './ui-helpers.js';

let _mkDeps = {};
export function configureMarkersUI(deps) {
  _mkDeps = deps || {};
}

export function clampMarkerFreq(fHz, notify = false) {
  const { fS, fE } = getMarkerSweepBounds();
  const clamped = Math.max(fS, Math.min(fE, fHz));
  if (notify && Math.abs(clamped - fHz) > Math.max(1e-3, (fE - fS) * 1e-6)) {
    const u = chooseAxisFreqUnit(fS, fE, state.freqUnitPref);
    showToast(`Marker limited to active sweep (${fmtFreqInUnit(fS, u)} – ${fmtFreqInUnit(fE, u)})`);
  }
  return clamped;
}

export function clampAllMarkersToSweep() {
  const markers = state.markers;
  if (!markers || !markers.length) return false;
  const { fS, fE } = getMarkerSweepBounds();
  let changed = false;
  for (const mk of markers) {
    const c = Math.max(fS, Math.min(fE, mk.fHz));
    if (c !== mk.fHz) {
      mk.fHz = c;
      changed = true;
    }
  }
  return changed;
}


// ==================== DIGITAL MARKER BAR + ACTIVE MARKER SWEEP SLIDER ====================
export function markerInputUnit() {
  if (_mkDeps.isSiFreqMode()) return { div: 1, lbl: 'Hz', si: true };
  if (state.freqUnitPref === 'Hz') return { div: 1, lbl: 'Hz' };
  if (state.freqUnitPref === 'kHz') return { div: 1e3, lbl: 'kHz' };
  if (state.freqUnitPref === 'MHz') return { div: 1e6, lbl: 'MHz' };
  if (state.freqUnitPref === 'GHz') return { div: 1e9, lbl: 'GHz' };
  const fRef = getFreqHz();
  if (fRef >= 1e9) return { div: 1e9, lbl: 'GHz' };
  if (fRef >= 1e6) return { div: 1e6, lbl: 'MHz' };
  if (fRef >= 1e3) return { div: 1e3, lbl: 'kHz' };
  return { div: 1, lbl: 'Hz' };
}

export function syncActiveMarkerSlider() {
  const row = document.getElementById('marker-slider-row');
  if (!row) return;
  const markers = state.markers || [];
  const idx = markers.findIndex(m => m.id === state.activeMarkerId);
  if (!state.showMarkers || idx < 0) {
    row.classList.add('hidden');
    return;
  }
  const mk = markers[idx];
  const { fS, fE } = getMarkerSweepBounds(getComps());
  const frac = fE > fS ? Math.max(0, Math.min(1, (mk.fHz - fS) / (fE - fS))) : 0.5;
  row.classList.remove('hidden');
  document.getElementById('lbl-marker-slider-tag').innerHTML = `M<sub>${idx + 1}</sub>`;
  const sl = document.getElementById('slider-marker');
  sl.value = Math.round(frac * 1000);
  const u = chooseAxisFreqUnit(fS, fE, state.freqUnitPref);
  document.getElementById('lbl-marker-slider-freq').textContent = fmtFreqInUnit(mk.fHz, u);
}

export function renderMarkerBar(skipTableRebuild = false) {
  const markers = state.markers || [];
  // Scrub any dangling self/missing delta references
  const validIds = new Set(markers.map(m => m.id));
  markers.forEach(m => {
    if (m.deltaRefId != null && (m.deltaRefId === m.id || !validIds.has(m.deltaRefId))) {
      m.deltaRefId = null;
    }
  });
  const showFullTable = _mkDeps.getEffectiveUiMode() === 'advanced' && Boolean(state.showMarkers);
  // Compact single-row Marker Strip (shown whenever markers exist and full Marker Table is not open)
  const mobStrip = document.getElementById('mobile-marker-strip');
  if (mobStrip) {
    const showMobStrip = markers.length > 0 && !showFullTable;
    mobStrip.classList.toggle('hidden', !showMobStrip);
    if (showMobStrip) {
      const actMk = markers.find(m => m.id === state.activeMarkerId) || null;
      const pillsEl = document.getElementById('mob-mk-pills');
      if (pillsEl) {
        pillsEl.innerHTML = markers.map((m, i) => {
          const rIdx = m.deltaRefId != null ? markers.findIndex(x => x.id === m.deltaRefId) : -1;
          const lblHtml = (rIdx >= 0 && rIdx !== i)
            ? `ΔM<sub>${i + 1}</sub>→M<sub>${rIdx + 1}</sub>`
            : `M<sub>${i + 1}</sub>`;
          return `<button class="mob-mk-pill mono ${actMk && m.id === actMk.id ? 'active' : ''}" data-mob-mk="${m.id}">${lblHtml}</button>`;
        }).join('');
        pillsEl.querySelectorAll('[data-mob-mk]').forEach(b => {
          b.addEventListener('click', () => {
            const bid = parseInt(b.dataset.mobMk, 10);
            state.activeMarkerId = state.activeMarkerId === bid ? null : bid;
            saveStorage();
            _mkDeps.updateAll(false);
          });
        });
      }
      const mobDeltaSel = document.getElementById('sel-mob-mk-delta');
      if (mobDeltaSel) {
        const showDeltaSel = Boolean(actMk && markers.length >= 2);
        mobDeltaSel.classList.toggle('hidden', !showDeltaSel);
        if (showDeltaSel) {
          const refOpts = markers
            .map((m, i) => ({ m, i }))
            .filter(({ m }) => m.id !== actMk.id)
            .map(({ m, i }) => `<option value="${m.id}" ${actMk.deltaRefId === m.id ? 'selected' : ''}>Δ→M${i + 1}</option>`)
            .join('');
          mobDeltaSel.innerHTML = `<option value="">Abs</option>${refOpts}`;
        }
      }
      const fInp = document.getElementById('inp-mob-mk-freq');
      const uLbl = document.getElementById('lbl-mob-mk-unit');
      const dnBtn = document.getElementById('btn-mob-mk-dn');
      const upBtn = document.getElementById('btn-mob-mk-up');
      const delBtn = document.getElementById('btn-mob-mk-del');
      const clrBtn = document.getElementById('btn-mob-mk-clear');
      const uMk = markerInputUnit();
      if (fInp && (document.activeElement !== fInp || fInp.dataset.editing !== '1')) {
        fInp.value = actMk ? (uMk.si ? fmtEngSI(actMk.fHz) : String(Number((actMk.fHz / uMk.div).toFixed(4)))) : '';
        fInp.inputMode = uMk.si ? 'text' : 'decimal';
        fInp.placeholder = actMk ? '' : 'Select M';
        fInp.disabled = !actMk;
        fInp.title = actMk ? (uMk.si ? 'Marker frequency in Hz (e.g. 2.4e9, 2.4G)' : `Marker frequency (${uMk.lbl})`) : 'Select a marker';
      }
      if (uLbl) {
        uLbl.textContent = uMk.lbl;
        uLbl.classList.toggle('hidden', !actMk);
      }
      if (dnBtn) dnBtn.disabled = !actMk;
      if (upBtn) upBtn.disabled = !actMk;
      if (delBtn) delBtn.disabled = !actMk;
      if (clrBtn) clrBtn.classList.toggle('hidden', markers.length < 2);
    }
  }
  const bar = document.getElementById('marker-bar');
  bar.classList.toggle('hidden', !showFullTable);
  if (!showFullTable) return;

  const adjDrawer = document.getElementById('marker-adj-drawer');
  const adjBtn = document.getElementById('btn-marker-adj');
  if (adjDrawer) adjDrawer.classList.toggle('hidden', !state.markerAdjOpen);
  if (adjBtn) adjBtn.classList.toggle('active', Boolean(state.markerAdjOpen));

  const mc = state.markerCols || { zin: true, gam: true, rl: true, vswr: true, s21: true, q: false };
  document.querySelectorAll('[data-mk-col]').forEach(chk => {
    chk.checked = Boolean(mc[chk.dataset.mkCol]);
  });

  const wrap = document.getElementById('marker-table-wrap');
  const clearBtn = document.getElementById('btn-clear-markers');
  if (clearBtn) clearBtn.classList.toggle('hidden', markers.length === 0);

  if (!markers.length) {
    state.activeMarkerId = null;
    wrap.innerHTML = '';
    const mkBarE = document.getElementById('marker-bar');
    if (mkBarE) mkBarE.classList.add('is-empty');
    syncActiveMarkerSlider();
    return;
  }

  const mkBarNE = document.getElementById('marker-bar');
  if (mkBarNE) mkBarNE.classList.remove('is-empty');
  const comps = getComps();
  const zFmt = state.zFormat || 'rx';
  const sFmt = state.s11Format || 'ma';
  const zHdr = zFmt === 'gb' ? 'Y<sub>in</sub>' : (zFmt === 'norm' ? 'z<sub>in</sub>' : 'Z<sub>in</sub>');
  const reflHdr = (isKurokawa(state, getFreqHz(), interpTS) || sFmt !== 'ma') ? 'S<sub>11</sub>' : 'Γ';
  const colDefs = [];
  if (mc.zin) colDefs.push({
    key: 'zin',
    hdr: zHdr,
    fmt: (pm, refPm) => refPm ? uiFmtDeltaZ(pm.Zin, refPm.Zin, state.Z0, zFmt) : fmtImpedance(pm.Zin, state.Z0, zFmt)
  });
  if (mc.gam) colDefs.push({
    key: 'gam',
    hdr: reflHdr,
    fmt: (pm, refPm) => refPm ? uiFmtDeltaRefl(pm, refPm, sFmt) : fmtRefl(pm.rf, sFmt)
  });
  if (mc.rl) colDefs.push({
    key: 'rl',
    hdr: 'RL',
    fmt: (pm, refPm) => refPm
      ? ((!Number.isFinite(pm.rl) || !Number.isFinite(refPm.rl)) ? '—' : fmtSignedNum(pm.rl - refPm.rl, 1, 'dB'))
      : (!Number.isFinite(pm.rl) ? '∞\u00A0dB' : `${pm.rl.toFixed(1)}\u00A0dB`)
  });
  if (mc.vswr) colDefs.push({
    key: 'vswr',
    hdr: 'VSWR',
    fmt: (pm, refPm) => refPm
      ? ((!Number.isFinite(pm.vswr) || !Number.isFinite(refPm.vswr)) ? '—' : fmtSignedNum(pm.vswr - refPm.vswr, 2))
      : ((pm.isActiveRefl || Number.isNaN(pm.vswr)) ? '—' : (!Number.isFinite(pm.vswr) ? '∞' : pm.vswr.toFixed(2)))
  });
  if (mc.s21) colDefs.push({
    key: 's21',
    hdr: '|S<sub>21</sub>|',
    fmt: (pm, refPm) => refPm
      ? ((!Number.isFinite(pm.s21Db) || !Number.isFinite(refPm.s21Db)) ? '—' : fmtSignedNum(pm.s21Db - refPm.s21Db, 1, 'dB'))
      : `${pm.s21Db.toFixed(1)}\u00A0dB`
  });
  if (mc.q) colDefs.push({
    key: 'q',
    hdr: 'Q',
    fmt: (pm, refPm) => refPm
      ? ((!Number.isFinite(pm.q) || !Number.isFinite(refPm.q)) ? '—' : fmtSignedNum(pm.q - refPm.q, 2))
      : (Number.isFinite(pm.q) ? pm.q.toFixed(2) : '∞')
  });

  const u = markerInputUnit();
  const showDeltaCol = markers.length >= 2;
  const pms = markers.map(mk => evalPointMetrics(comps, state, mk.fHz, interpTS));

  // Fast in-place cell update during marker slider drag so dragging is silky 60fps
  if (skipTableRebuild && wrap.querySelector('table.mk-table') && Boolean(wrap.querySelector('th.mk-delta-hdr')) === showDeltaCol) {
    markers.forEach((mk, idx) => {
      const tr = wrap.querySelector(`tr[data-mk-id="${mk.id}"]`);
      if (!tr) return;
      tr.classList.toggle('mk-row-active', mk.id === state.activeMarkerId);
      const pm = pms[idx];
      const refIdx = mk.deltaRefId != null ? markers.findIndex(x => x.id === mk.deltaRefId) : -1;
      const refMk = (refIdx >= 0 && refIdx !== idx) ? markers[refIdx] : null;
      const refPm = refMk ? pms[refIdx] : null;
      const inp = tr.querySelector('.mk-freq-inp');
      if (inp && document.activeElement !== inp) {
        inp.value = u.si ? fmtEngSI(mk.fHz) : Number((mk.fHz / u.div).toFixed(4));
      }
      const dfEl = tr.querySelector('.mk-delta-df');
      if (dfEl) dfEl.textContent = refMk ? `Δ${fmtSignedFreq(mk.fHz - refMk.fHz, state.freqUnitPref)}` : '';
      colDefs.forEach(cd => {
        const td = tr.querySelector(`td[data-mk-cell="${cd.key}"]`);
        if (td) td.textContent = cd.fmt(pm, refPm);
      });
    });
    syncActiveMarkerSlider();
    return;
  }

  const rows = markers.map((mk, idx) => {
    const pm = pms[idx];
    const refIdx = mk.deltaRefId != null ? markers.findIndex(x => x.id === mk.deltaRefId) : -1;
    const refMk = (refIdx >= 0 && refIdx !== idx) ? markers[refIdx] : null;
    const refPm = refMk ? pms[refIdx] : null;
    const fDisp = u.si ? fmtEngSI(mk.fHz) : Number((mk.fHz / u.div).toFixed(4));
    const isAct = mk.id === state.activeMarkerId;
    const mkLblHtml = refMk
      ? `ΔM<sub>${idx + 1}</sub>→M<sub>${refIdx + 1}</sub>`
      : `M<sub>${idx + 1}</sub>`;
    const refOpts = showDeltaCol
      ? markers.map((rm, rIdx) => rm.id !== mk.id ? `<option value="${rm.id}" ${mk.deltaRefId === rm.id ? 'selected' : ''}>M${rIdx + 1}</option>` : '').join('')
      : '';
    return `<tr data-mk-id="${mk.id}" class="mk-row ${isAct ? 'mk-row-active' : ''}">
      <td class="mono" style="color:#e8a848;font-weight:700;"><label class="mk-pin"><input type="checkbox" class="chk-blue mk-pin-chk" ${mk.pinned !== false ? 'checked' : ''} title="Show on plot" />${mkLblHtml}</label></td>
      <td><div class="mk-freq-cell"><input type="text" inputmode="${u.si ? 'text' : 'decimal'}" autocomplete="off" spellcheck="false" class="rf-input mk-freq-inp" value="${fDisp}" title="${u.si ? 'Frequency in Hz (e.g. 2.4e9, 2.4G)' : `Frequency (${u.lbl})`}" /><span class="mono sub-lbl">${u.lbl}</span>${refMk ? `<span class="mono mk-delta-df">Δ${fmtSignedFreq(mk.fHz - refMk.fHz, state.freqUnitPref)}</span>` : ''}</div></td>
      ${showDeltaCol ? `<td><select class="rf-select mk-delta-sel" title="Delta reference marker"><option value="">—</option>${refOpts}</select></td>` : ''}
      ${colDefs.map(cd => `<td class="mono num" data-mk-cell="${cd.key}">${cd.fmt(pm, refPm)}</td>`).join('')}
      <td><button class="icon-btn btn-mini btn-del-dark mk-del" title="Remove Marker">×</button></td>
    </tr>`;
  }).join('');

  wrap.innerHTML = `<table class="mk-table">
    <thead><tr><th>#</th><th>Freq</th>${showDeltaCol ? '<th class="mk-delta-hdr" title="Delta reference marker">Δ Ref</th>' : ''}${colDefs.map(cd => `<th class="num">${cd.hdr}</th>`).join('')}<th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;

  wrap.querySelectorAll('tr[data-mk-id]').forEach(tr => {
    const id = parseInt(tr.dataset.mkId, 10);
    tr.addEventListener('click', (e) => {
      if (e.target.closest('input, button, select')) return;
      state.activeMarkerId = state.activeMarkerId === id ? null : id;
      saveStorage();
      _mkDeps.updateAll(false);
      setTimeout(resizeAll, 15);
    });
    const pinChk = tr.querySelector('.mk-pin-chk');
    if (pinChk) pinChk.addEventListener('change', () => {
      const mk = state.markers.find(x => x.id === id);
      if (mk) { mk.pinned = pinChk.checked; saveStorage(); _mkDeps.updateAll(false); }
    });
    const deltaSel = tr.querySelector('.mk-delta-sel');
    if (deltaSel) {
      deltaSel.addEventListener('change', () => {
        const mk = state.markers.find(x => x.id === id);
        if (!mk) return;
        const val = deltaSel.value ? parseInt(deltaSel.value, 10) : null;
        mk.deltaRefId = (val && val !== id) ? val : null;
        _mkDeps.commitHistory(true);
        _mkDeps.updateAll(false);
      });
    }
    const mkInp = tr.querySelector('.mk-freq-inp');
    mkInp.classList.add('rf-num-expr');
    mkInp.addEventListener('focus', () => {
      if (state.activeMarkerId !== id) {
        state.activeMarkerId = id;
        wrap.querySelectorAll('tr.mk-row').forEach(r => r.classList.toggle('mk-row-active', parseInt(r.dataset.mkId, 10) === id));
        syncActiveMarkerSlider();
      }
    });
    const commitRowMkFreq = () => {
      const mk = state.markers.find(x => x.id === id);
      if (!mk) return;
      const ev = parseFreqExpr(mkInp.value, u.div);
      if (!ev.ok || !(ev.hz > 0)) {
        mkInp.value = u.si ? fmtEngSI(mk.fHz) : String(Number((mk.fHz / u.div).toFixed(4)));
        flashInvalidInput(mkInp, `Marker Freq: ${ev.ok ? 'must be > 0' : ev.error}`);
        return;
      }
      mkInp.classList.remove('input-invalid');
      mk.fHz = clampMarkerFreq(ev.hz, true);
      mkInp.value = u.si ? fmtEngSI(mk.fHz) : String(Number((mk.fHz / u.div).toFixed(4)));
      _mkDeps.commitHistory(true);
      _mkDeps.updateAll(false);
    };
    let skipMkChg = false;
    mkInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        skipMkChg = true;
        commitRowMkFreq();
      }
    });
    mkInp.addEventListener('change', () => {
      if (skipMkChg) { skipMkChg = false; return; }
      commitRowMkFreq();
    });
    tr.querySelector('.mk-del').addEventListener('click', (e) => {
      e.stopPropagation();
      state.markers = state.markers.filter(x => x.id !== id);
      state.markers.forEach(m => { if (m.deltaRefId === id) m.deltaRefId = null; });
      if (state.activeMarkerId === id) {
        state.activeMarkerId = state.markers.length ? state.markers[0].id : null;
      }
      _mkDeps.commitHistory(true);
      _mkDeps.updateAll(false);
      setTimeout(resizeAll, 15);
    });
  });

  syncActiveMarkerSlider();
}

