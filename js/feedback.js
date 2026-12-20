// =========================================================================
// FEEDBACK & BUG REPORTER + INTERACTIVE ELEMENT PICKER
// =========================================================================
import { state } from './state.js';
import { showToast, openModal, closeModal, flashInvalidInput, getEffectiveTheme, escHtml, saveTextWithPicker } from './ui-helpers.js';

let _fbDeps = {};
let uiFbPickActive = false;

export function isFeedbackPickActive() {
  return uiFbPickActive;
}

export function initFeedbackUI(deps) {
  _fbDeps = deps || {};
}

// ==================== FEEDBACK & BUG REPORTER + INTERACTIVE PICKER ====================
const FEEDBACK_LOG_KEY = 'smithlab_feedback_log_v1';
const FEEDBACK_NAME_KEY = 'smithlab_feedback_name_v1';
let uiFbType = 'bug';
let uiFbPickedTarget = null;
let uiFbHoverEl = null;
let uiFbEditingId = null;

function uiGetReporterName() {
  try { return (localStorage.getItem(FEEDBACK_NAME_KEY) || '').trim(); } catch (_) { return ''; }
}

function uiSaveReporterName(name) {
  try {
    const clean = String(name || '').trim();
    if (clean) localStorage.setItem(FEEDBACK_NAME_KEY, clean);
    else localStorage.removeItem(FEEDBACK_NAME_KEY);
  } catch (_) {}
}

function uiGetFeedbackLog() {
  try {
    const raw = localStorage.getItem(FEEDBACK_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    // Migrate legacy markdown-string entries cleanly to structured objects
    return parsed.map((item, idx) => {
      if (item && typeof item === 'object' && typeof item.text === 'string') return item;
      const md = String(item || '').trim();
      return {
        id: `legacy_${idx}`,
        ts: new Date().toISOString(),
        type: 'bug',
        area: 'General / Layout',
        target: null,
        text: md,
        context: '',
        legacyMd: md
      };
    }).filter(x => x.text);
  } catch (_) {
    return [];
  }
}

function uiSaveFeedbackLog(entries) {
  try {
    localStorage.setItem(FEEDBACK_LOG_KEY, JSON.stringify(entries || []));
  } catch (_) {}
}

function uiBuildFeedbackMarkdown(entries, reporterName) {
  const hdr = [
    '# SmithLab v0.1 — Bug Reports & Feedback',
    ...(reporterName ? [`Reporter: ${reporterName}`] : []),
    `Exported: ${new Date().toISOString()}`,
    ''
  ];
  const body = (entries || []).map(e => {
    if (e.legacyMd) return `${e.legacyMd}\n`;
    const lines = [
      `## [${e.ts}] ${(e.type || 'bug').toUpperCase()} — ${e.area || 'General / Layout'}`,
      ...(e.context ? [`- ${e.context}`] : []),
      ...(e.target ? [`- Target: ${e.target}`] : []),
      `- Details: ${e.text}`,
      ''
    ];
    return lines.join('\n');
  }).join('\n');
  return `${hdr.join('\n')}\n${body}`.trimEnd() + '\n';
}

function uiRenderFeedbackEntries() {
  const wrap = document.getElementById('fb-entries-wrap');
  const list = document.getElementById('fb-entries-list');
  const cntLbl = document.getElementById('fb-count-lbl');
  const clrBtn = document.getElementById('btn-fb-clear');
  const saveBtn = document.getElementById('btn-fb-save');
  const entries = uiGetFeedbackLog();

  if (wrap) wrap.classList.toggle('hidden', entries.length === 0);
  if (cntLbl) cntLbl.textContent = `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} in list`;
  if (clrBtn) clrBtn.classList.toggle('hidden', entries.length === 0);
  if (saveBtn) saveBtn.textContent = entries.length ? `Save List (${entries.length}) to File` : 'Save List to File';
  if (!list) return;

  list.innerHTML = entries.map(e => {
    const isEdit = uiFbEditingId && uiFbEditingId === e.id;
    const typeLbl = (e.type || 'bug').toUpperCase();
    const tgtHtml = e.target ? `<div class="fb-entry-target mono">${escHtml(e.target)}</div>` : '';
    return `<div class="fb-entry-item ${isEdit ? 'editing' : ''}" data-fb-id="${escHtml(e.id)}">
      <div class="fb-entry-top">
        <span class="fb-entry-badge fb-badge-${escHtml(e.type || 'bug')}">${escHtml(typeLbl)}</span>
        <span class="fb-entry-area">${escHtml(e.area || 'General / Layout')}</span>
        <div class="fb-entry-acts">
          <button type="button" class="btn btn-xs" data-fb-edit="${escHtml(e.id)}">Edit</button>
          <button type="button" class="icon-btn btn-mini" data-fb-del="${escHtml(e.id)}" title="Delete entry">×</button>
        </div>
      </div>
      ${tgtHtml}
      <div class="fb-entry-text">${escHtml(e.text)}</div>
    </div>`;
  }).join('');

  list.querySelectorAll('[data-fb-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.fbEdit;
      const cur = uiGetFeedbackLog().find(x => x.id === id);
      if (!cur) return;
      uiFbEditingId = cur.id;
      uiFbType = cur.type || 'bug';
      uiFbPickedTarget = cur.target || null;
      const areaSel = document.getElementById('sel-fb-area');
      const txtEl = document.getElementById('inp-fb-text');
      if (areaSel && cur.area) areaSel.value = cur.area;
      if (txtEl) { txtEl.value = cur.text || ''; txtEl.focus(); }
      uiSyncFeedbackModalUI();
    });
  });

  list.querySelectorAll('[data-fb-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.fbDel;
      const next = uiGetFeedbackLog().filter(x => x.id !== id);
      if (uiFbEditingId === id) {
        uiFbEditingId = null;
        const txtEl = document.getElementById('inp-fb-text');
        if (txtEl) txtEl.value = '';
        uiFbPickedTarget = null;
      }
      uiSaveFeedbackLog(next);
      uiSyncFeedbackModalUI();
    });
  });
}

function uiSyncFeedbackModalUI() {
  const nameInp = document.getElementById('inp-fb-name');
  if (nameInp && document.activeElement !== nameInp) {
    nameInp.value = uiGetReporterName();
  }
  document.querySelectorAll('[data-fb-type]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.fbType === uiFbType);
  });
  const pill = document.getElementById('fb-picked-pill');
  const lbl = document.getElementById('fb-picked-lbl');
  if (pill && lbl) {
    pill.classList.toggle('hidden', !uiFbPickedTarget);
    lbl.textContent = uiFbPickedTarget ? `Target: ${uiFbPickedTarget}` : '';
  }
  const addBtn = document.getElementById('btn-fb-add');
  const cancelEditBtn = document.getElementById('btn-fb-cancel-edit');
  if (addBtn) addBtn.textContent = uiFbEditingId ? 'Update Entry' : 'Add to List';
  if (cancelEditBtn) cancelEditBtn.classList.toggle('hidden', !uiFbEditingId);
  uiRenderFeedbackEntries();
}

function uiCommitCurrentEntryToList(requireNonEmpty = true) {
  const txtEl = document.getElementById('inp-fb-text');
  const txt = (txtEl ? txtEl.value : '').trim();
  if (!txt) {
    if (requireNonEmpty) flashInvalidInput(txtEl, 'Enter feedback or bug details first');
    return false;
  }
  if (txtEl) txtEl.classList.remove('input-invalid');
  const nameInp = document.getElementById('inp-fb-name');
  if (nameInp) uiSaveReporterName(nameInp.value);

  const areaSel = document.getElementById('sel-fb-area');
  const area = (areaSel && areaSel.value) || 'General / Layout';
  const ctx = `App: SmithLab v0.1 | Workspace: ${state.activeWorkspace} | UI Mode: ${_fbDeps.getEffectiveUiMode ? _fbDeps.getEffectiveUiMode() : state.uiMode} | Theme: ${getEffectiveTheme()} | Viewport: ${window.innerWidth}×${window.innerHeight}`;
  const entries = uiGetFeedbackLog();

  if (uiFbEditingId) {
    const idx = entries.findIndex(x => x.id === uiFbEditingId);
    if (idx !== -1) {
      entries[idx] = {
        ...entries[idx],
        type: uiFbType,
        area,
        target: uiFbPickedTarget || null,
        text: txt,
        legacyMd: undefined
      };
    }
    uiFbEditingId = null;
    uiSaveFeedbackLog(entries);
    if (txtEl) txtEl.value = '';
    uiFbPickedTarget = null;
    uiSyncFeedbackModalUI();
    showToast('Updated entry in list');
    return true;
  }

  entries.push({
    id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    type: uiFbType,
    area,
    target: uiFbPickedTarget || null,
    text: txt,
    context: ctx
  });
  uiSaveFeedbackLog(entries);
  if (txtEl) txtEl.value = '';
  uiFbPickedTarget = null;
  uiSyncFeedbackModalUI();
  showToast(`Added to feedback list (${entries.length})`);
  return true;
}

function uiResolveFbPickTarget(rawEl) {
  if (!rawEl || rawEl === document.body || rawEl === document.documentElement) return null;
  if (rawEl.closest('#pick-overlay-bar, #pick-highlight-box')) return null;
  return rawEl.closest('button, a, input, select, textarea, canvas, .comp-card, .cmp-pill, .plot-slot, .setup-card, .ro-card, .ro-sweep-card, .schem-bar, .hdr, .net-hdr, [data-setup], [id]') || rawEl;
}

function uiInferFbArea(el) {
  if (!el || !el.closest) return 'General / Layout';
  if (el.closest('#top-hdr, #ws-switcher, .hdr')) return 'Header & Workspaces';
  if (el.closest('#viz-container, #plot-area, #marker-bar, #mobile-marker-strip, #readout-strip')) return 'Plots & Markers';
  if (el.closest('#schematic-bar')) return 'Schematic Bar';
  if (el.closest('#generate-section')) return 'Circuit Generator';
  if (el.closest('#lab-net-section, #compare-bar')) return 'Lab Circuit Network';
  if (el.closest('#setup-card')) return 'Simulation Setup';
  if (el.closest('#inspect-section')) return 'Inspector';
  if (el.closest('#fs-overlay, #modal-png')) return 'Fullscreen & Export';
  if (el.closest('.modal-backdrop, #net-menu-popover, #chart-popover, #pane-popover, #readout-popover, #schem-popover, #mode-popover')) return 'Settings & Modals';
  return 'General / Layout';
}

function uiDescribeFbElement(el) {
  if (!el) return '';
  const tag = (el.tagName || '').toLowerCase();
  const idPart = el.id ? `#${el.id}` : '';
  const txt = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || (el.textContent || '').replace(/\s+/g, ' ').trim();
  const shortTxt = txt ? `"${txt.slice(0, 38)}${txt.length > 38 ? '…' : ''}"` : '';
  return [tag || 'element', shortTxt, idPart].filter(Boolean).join(' ');
}

function uiOnFbPickMove(e) {
  if (!uiFbPickActive) return;
  const raw = document.elementFromPoint(e.clientX, e.clientY);
  const el = uiResolveFbPickTarget(raw);
  const box = document.getElementById('pick-highlight-box');
  uiFbHoverEl = el;
  if (!box || !el) {
    if (box) box.classList.add('hidden');
    return;
  }
  const r = el.getBoundingClientRect();
  box.classList.remove('hidden');
  box.style.left = `${Math.max(0, r.left - 2)}px`;
  box.style.top = `${Math.max(0, r.top - 2)}px`;
  box.style.width = `${Math.max(12, r.width + 4)}px`;
  box.style.height = `${Math.max(12, r.height + 4)}px`;
}

function uiOnFbPickPointerDown(e) {
  if (!uiFbPickActive) return;
  if (e.target && e.target.closest && e.target.closest('#btn-pick-cancel')) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
}

function uiOnFbPickClick(e) {
  if (!uiFbPickActive) return;
  if (e.target && e.target.closest && e.target.closest('#btn-pick-cancel')) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  const raw = document.elementFromPoint(e.clientX, e.clientY) || e.target;
  const picked = uiResolveFbPickTarget(raw) || uiFbHoverEl;
  if (picked) {
    uiFbPickedTarget = uiDescribeFbElement(picked);
    const areaSel = document.getElementById('sel-fb-area');
    if (areaSel) areaSel.value = uiInferFbArea(picked);
  }
  uiStopFbPicker(true);
}

export function uiStopFbPicker(reopenModal = true) {
  uiFbPickActive = false;
  uiFbHoverEl = null;
  document.removeEventListener('pointermove', uiOnFbPickMove, true);
  document.removeEventListener('pointerdown', uiOnFbPickPointerDown, true);
  document.removeEventListener('click', uiOnFbPickClick, true);
  const bar = document.getElementById('pick-overlay-bar');
  const box = document.getElementById('pick-highlight-box');
  if (bar) bar.classList.add('hidden');
  if (box) box.classList.add('hidden');
  uiSyncFeedbackModalUI();
  if (reopenModal) openModal('modal-feedback');
}

function uiStartFbPicker() {
  closeModal('modal-feedback');
  uiFbPickActive = true;
  const bar = document.getElementById('pick-overlay-bar');
  const box = document.getElementById('pick-highlight-box');
  if (bar) bar.classList.remove('hidden');
  if (box) box.classList.add('hidden');
  document.addEventListener('pointermove', uiOnFbPickMove, true);
  document.addEventListener('pointerdown', uiOnFbPickPointerDown, true);
  document.addEventListener('click', uiOnFbPickClick, true);
}

const fbOpenBtn = document.getElementById('btn-feedback');
if (fbOpenBtn) {
  fbOpenBtn.addEventListener('click', () => {
    if (_fbDeps.closeAllPopovers) _fbDeps.closeAllPopovers();
    uiSyncFeedbackModalUI();
    openModal('modal-feedback');
    setTimeout(() => {
      const inp = document.getElementById('inp-fb-text');
      if (inp) inp.focus();
    }, 30);
  });
}
const fbNameInp = document.getElementById('inp-fb-name');
if (fbNameInp) {
  fbNameInp.addEventListener('input', () => uiSaveReporterName(fbNameInp.value));
  fbNameInp.addEventListener('change', () => uiSaveReporterName(fbNameInp.value));
}
document.querySelectorAll('[data-fb-type]').forEach(btn => {
  btn.addEventListener('click', () => {
    uiFbType = btn.dataset.fbType || 'bug';
    uiSyncFeedbackModalUI();
  });
});
const fbPickBtn = document.getElementById('btn-fb-pick');
if (fbPickBtn) fbPickBtn.addEventListener('click', uiStartFbPicker);
const fbPickCancelBtn = document.getElementById('btn-pick-cancel');
if (fbPickCancelBtn) fbPickCancelBtn.addEventListener('click', () => uiStopFbPicker(true));
const fbClearPickBtn = document.getElementById('btn-fb-clear-pick');
if (fbClearPickBtn) fbClearPickBtn.addEventListener('click', () => {
  uiFbPickedTarget = null;
  uiSyncFeedbackModalUI();
});
const fbAddBtn = document.getElementById('btn-fb-add');
if (fbAddBtn) fbAddBtn.addEventListener('click', () => {
  uiCommitCurrentEntryToList(true);
});
const fbCancelEditBtn = document.getElementById('btn-fb-cancel-edit');
if (fbCancelEditBtn) fbCancelEditBtn.addEventListener('click', () => {
  uiFbEditingId = null;
  uiFbPickedTarget = null;
  const txtEl = document.getElementById('inp-fb-text');
  if (txtEl) txtEl.value = '';
  uiSyncFeedbackModalUI();
});
const fbClearBtn = document.getElementById('btn-fb-clear');
if (fbClearBtn) fbClearBtn.addEventListener('click', () => {
  try { localStorage.removeItem(FEEDBACK_LOG_KEY); } catch (_) {}
  uiFbEditingId = null;
  uiSyncFeedbackModalUI();
  showToast('Cleared feedback list');
});
const fbSaveBtn = document.getElementById('btn-fb-save');
if (fbSaveBtn) fbSaveBtn.addEventListener('click', async () => {
  const txtEl = document.getElementById('inp-fb-text');
  if (txtEl && txtEl.value.trim()) {
    uiCommitCurrentEntryToList(false);
  }
  const entries = uiGetFeedbackLog();
  if (!entries.length) {
    flashInvalidInput(txtEl, 'Add at least one entry before saving');
    return;
  }
  const nameInp = document.getElementById('inp-fb-name');
  const reporter = nameInp ? nameInp.value.trim() : uiGetReporterName();
  if (nameInp) uiSaveReporterName(reporter);

  const fullMd = uiBuildFeedbackMarkdown(entries, reporter);
  const slug = reporter ? `_${reporter.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24)}` : '';
  const suggested = `smithlab_feedback${slug}.md`;
  const res = await saveTextWithPicker(fullMd, suggested, 'Markdown Feedback Log', 'text/markdown', ['.md', '.txt']);
  if (res.saved) {
    showToast(`Saved ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} to ${res.name}`);
    closeModal('modal-feedback');
  }
});
