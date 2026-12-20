// =========================================================================
// DYNAMIC MULTI-CIRCUIT COMPARE BAR (A..L, REORDER & INLINE RENAME)
// =========================================================================
import {
  state, getCircuitKeys, getCircuitMeta, getComps,
  setActiveCircuit, deleteCircuit, reorderCircuitToIndex
} from './state.js';
import { escHtml, showToast } from './ui-helpers.js';

let _cmpDeps = {};
export function configureCompareBar(deps) {
  _cmpDeps = deps || {};
}

// ==================== DYNAMIC MULTI-CIRCUIT COMPARE BAR (A..L, UP TO 12, HOLD & DRAG REORDER + CUSTOM NAME) ====================
export function renderCompareBar() {
  const bar = document.getElementById('compare-bar');
  const host = document.getElementById('cmp-tabs-host');
  const addBtn = document.getElementById('btn-cmp-add');
  const cloneBtn = document.getElementById('btn-cmp-clone');
  const bothBtn = document.getElementById('btn-cmp-both');
  if (!bar || !host) return;
  if (host.querySelector('.cmp-pill-inp')) return;

  const isInspect = state.activeWorkspace === 'inspect';
  const keys = getCircuitKeys();
  if (keys.length < 2 && state.compareMode) state.compareMode = false;
  const showBar = state.activeWorkspace === 'lab' && (keys.length >= 2 || Boolean(state.compareMode));
  bar.classList.toggle('hidden', !showBar);
  if (!showBar) return;

  const viewSeg = document.getElementById('cmp-view-seg');
  if (viewSeg) viewSeg.classList.toggle('hidden', !state.compareMode || keys.length < 2);
  const ovBtn = document.getElementById('cmp-view-overlay');
  const sdBtn = document.getElementById('cmp-view-side');
  const sdDirBtn = document.getElementById('btn-cmp-split-dir');
  if (ovBtn) ovBtn.classList.toggle('active', state.compareViewMode !== 'side');
  if (sdBtn) sdBtn.classList.toggle('active', state.compareViewMode === 'side');
  if (sdDirBtn) {
    const showDir = _cmpDeps.isSideCompareActive() && _cmpDeps.getVisibleCompareKeys().length === 2;
    sdDirBtn.classList.toggle('hidden', !showDir);
    sdDirBtn.innerHTML = state.splitDir === 'vertical'
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="7" rx="1.4"/><rect x="4" y="14" width="16" height="7" rx="1.4"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7" height="16" rx="1.4"/><rect x="14" y="4" width="7" height="16" rx="1.4"/></svg>';
    sdDirBtn.title = state.splitDir === 'vertical' ? 'Stacked (click for Side-by-Side)' : 'Side-by-Side (click for Stacked)';
  }
  if (bothBtn) {
    bothBtn.classList.toggle('hidden', !state.compareMode || state.compareViewMode === 'side');
    bothBtn.classList.toggle('active', state.showBothCompare !== false);
    bothBtn.textContent = state.showBothCompare !== false ? 'Overlay: All' : 'Overlay: Active';
  }
  const maxC = _cmpDeps.getMaxCircuitsForMode();
  const eyeOnSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19C5.5 19 2 12 2 12a18.45 18.45 0 0 1 5.06-5.94"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
  const editSvg = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';

  host.innerHTML = keys.map(k => {
    const meta = getCircuitMeta(k);
    const comps = getComps(k);
    const isAct = state.activeCircuit === k;
    const isVis = meta.visible !== false;
    const subName = (meta.label || '').trim();
    const fullTip = `${meta.name}${subName ? ` · ${subName}` : ''}${keys.length > 1 ? ' (drag to re-order, double-click to rename)' : ' (double-click to rename)'}`;
    return `<div class="cmp-pill ${isAct ? 'active' : ''} ${isVis ? '' : 'muted'}" data-cmp-sel="${k}" title="${escHtml(fullTip)}">
      <div class="cmp-pill-top">
        <span class="cmp-pill-dot" style="background:${meta.color};"></span>
        <span class="mono">${k}</span>
        ${subName ? `<span class="cmp-pill-sub">${escHtml(subName)}</span>` : ''}
      </div>
      <div class="cmp-pill-acts">
        ${!isInspect ? `<button class="cmp-pill-ico" data-cmp-rename="${k}" title="Set custom name for Circuit ${k}">${editSvg}</button>` : ''}
        <button class="cmp-pill-ico" data-cmp-vis="${k}" title="${isVis ? 'Hide from plots' : 'Show on plots'}">${isVis ? eyeOnSvg : eyeOffSvg}</button>
        ${keys.length > 1 ? `<button class="cmp-pill-ico cmp-pill-del" data-cmp-del="${k}" title="Remove Circuit ${k}">×</button>` : ''}
      </div>
    </div>`;
  }).join('');

  const openInlineRename = (pillEl, k) => {
    if (!pillEl || pillEl.querySelector('.cmp-pill-inp')) return;
    const meta = getCircuitMeta(k);
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = 18;
    inp.placeholder = 'Name…';
    inp.value = meta.label || '';
    inp.className = 'cmp-pill-inp';
    const subSpan = pillEl.querySelector('.cmp-pill-sub');
    if (subSpan) subSpan.replaceWith(inp);
    else {
      const letterSpan = pillEl.querySelector('.mono');
      if (letterSpan) letterSpan.after(inp);
      else pillEl.appendChild(inp);
    }
    const openedAt = Date.now();
    requestAnimationFrame(() => { inp.focus(); inp.select(); });
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save) {
        meta.label = inp.value.trim().slice(0, 18);
        _cmpDeps.commitHistory(true);
      }
      inp.remove();
      renderCompareBar();
      _cmpDeps.updateAll(false);
    };
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    inp.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      else if (ev.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', () => {
      if (Date.now() - openedAt < 120) { inp.focus(); return; }
      finish(true);
    });
  };

  let suppressPillClickUntil = 0;
  host.querySelectorAll('[data-cmp-sel]').forEach(pill => {
    const k = pill.dataset.cmpSel;
    pill.addEventListener('click', (e) => {
      if (Date.now() < suppressPillClickUntil) return;
      if (e.target.closest('button, input')) return;
      if (state.activeCircuit !== k) {
        setActiveCircuit(k);
        state.selectedCompId = null;
        state.selectedElemId = null;
        state.selectedProbeIdx = null;
        _cmpDeps.syncInputs();
        _cmpDeps.commitHistory(true);
        _cmpDeps.updateAll(true);
      }
    });
    if (!isInspect) {
      pill.addEventListener('dblclick', (e) => {
        if (e.target.closest('button, input')) return;
        e.stopPropagation();
        openInlineRename(pill, k);
      });
    }

    if (keys.length >= 2) {
      let holdTimer = null;
      let dragging = false;
      let sx = 0, sy = 0;
      let destIdx = null;
      let isTouch = false;
      let ind = null;

      const clearHold = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } };
      const clearDragUI = () => {
        pill.classList.remove('is-dragging');
        if (ind) { ind.remove(); ind = null; }
      };
      const startDrag = (pid) => {
        dragging = true;
        destIdx = null;
        pill.classList.add('is-dragging');
        if (navigator.vibrate) { try { navigator.vibrate(14); } catch (_) {} }
        try { pill.setPointerCapture(pid); } catch (_) {}
        host.style.position = 'relative';
      };

      pill.addEventListener('contextmenu', (e) => { if (dragging || holdTimer) e.preventDefault(); });
      pill.addEventListener('touchmove', (e) => { if (dragging) e.preventDefault(); }, { passive: false });
      pill.addEventListener('pointerdown', (e) => {
        if (e.button && e.button !== 0) return;
        if (e.target.closest('button, input')) return;
        sx = e.clientX;
        sy = e.clientY;
        isTouch = e.pointerType === 'touch';
        clearHold();
        if (isTouch) {
          const pid = e.pointerId;
          holdTimer = setTimeout(() => { holdTimer = null; startDrag(pid); }, 160);
        }
      });

      pill.addEventListener('pointermove', (e) => {
        if (!dragging) {
          const moved = Math.hypot(e.clientX - sx, e.clientY - sy);
          if (isTouch) { if (holdTimer && moved > 8) clearHold(); return; }
          if ((e.buttons & 1) && moved > 5) startDrag(e.pointerId);
          else return;
        }
        e.preventDefault();
        const pills = [...host.querySelectorAll('.cmp-pill[data-cmp-sel]')];
        // Find the gap closest to the pointer
        let best = 0, bd = Infinity, bx = 0;
        const hr = host.getBoundingClientRect();
        for (let i = 0; i <= pills.length; i++) {
          const r = i < pills.length ? pills[i].getBoundingClientRect() : pills[pills.length - 1].getBoundingClientRect();
          const x = i < pills.length ? r.left - 3 : r.right + 3;
          const d = Math.abs(e.clientX - x);
          if (d < bd) { bd = d; best = i; bx = x; }
        }
        destIdx = best;
        if (!ind) {
          ind = document.createElement('div');
          ind.className = 'cmp-drop-indicator';
          host.appendChild(ind);
        }
        ind.style.left = `${bx - hr.left + host.scrollLeft - 1}px`;
        ind.style.top = '2px';
        ind.style.height = `${hr.height - 4}px`;
      });

      const endDrag = () => {
        clearHold();
        if (!dragging) return;
        dragging = false;
        const dest = destIdx;
        destIdx = null;
        clearDragUI();
        suppressPillClickUntil = Date.now() + 260;
        if (dest !== null && reorderCircuitToIndex(k, dest)) {
          _cmpDeps.syncInputs();
          _cmpDeps.commitHistory(true);
          _cmpDeps.updateAll(true);
        }
      };
      pill.addEventListener('pointerup', endDrag);
      pill.addEventListener('pointercancel', endDrag);
    }
  });

  host.querySelectorAll('[data-cmp-rename]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = btn.dataset.cmpRename;
      const pillEl = btn.closest('.cmp-pill');
      openInlineRename(pillEl, k);
    });
  });

  host.querySelectorAll('[data-cmp-vis]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = btn.dataset.cmpVis;
      const meta = getCircuitMeta(k);
      meta.visible = meta.visible === false;
      _cmpDeps.commitHistory(true);
      _cmpDeps.updateAll(true);
    });
  });

  host.querySelectorAll('[data-cmp-del]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = btn.dataset.cmpDel;
      const comps = getComps(k);
      const doRemove = () => {
        deleteCircuit(k);
        state.selectedCompId = null;
        state.selectedElemId = null;
        state.selectedProbeIdx = null;
        _cmpDeps.syncInputs();
        _cmpDeps.commitHistory(true);
        _cmpDeps.updateAll(true);
        showToast(`Removed Circuit ${k}`);
      };
      if (comps.length > 0) {
        _cmpDeps.confirmAction(
          `Remove Circuit ${k}?`,
          `Circuit ${k} has ${comps.length} item${comps.length > 1 ? 's' : ''}. Remove it from comparison? You can still undo with Ctrl+Z.`,
          doRemove,
          { saveHint: true, okLabel: 'Remove' }
        );
      } else {
        doRemove();
      }
    });
  });

  if (addBtn) {
    addBtn.classList.toggle('hidden', isInspect);
    addBtn.disabled = keys.length >= maxC;
    addBtn.textContent = '+ Add';
    addBtn.title = 'Add new circuit';
  }
  const cloneSplit = document.getElementById('split-cmp-clone');
  const cloneMenuBtn = document.getElementById('btn-cmp-clone-menu');
  const atMaxCircuits = keys.length >= maxC;
  const activeEmpty = getComps(state.activeCircuit).length === 0;
  if (cloneSplit) cloneSplit.classList.toggle('hidden', isInspect);
  if (cloneBtn) {
    cloneBtn.classList.toggle('hidden', isInspect);
    cloneBtn.disabled = atMaxCircuits;
  }
  if (cloneMenuBtn) cloneMenuBtn.disabled = false;
  document.querySelectorAll('#menu-cmp-clone [data-cmp-clone-act="circuit"], #menu-cmp-clone [data-cmp-clone-act="ports"]').forEach(el => {
    el.disabled = atMaxCircuits;
  });
  const cmpTuneItem = document.querySelector('#menu-cmp-clone [data-cmp-clone-act="tune"]');
  if (cmpTuneItem) cmpTuneItem.disabled = activeEmpty;
  if (bothBtn) {
    const showOv = state.showBothCompare !== false;
    bothBtn.classList.toggle('active', showOv);
    bothBtn.title = showOv ? 'Showing overlay circuits (click to show active only)' : 'Showing active circuit only (click to show overlays)';
    bothBtn.textContent = showOv ? 'Overlay: All' : 'Overlay: Active';
  }
}

