// =========================================================================
// CURATED RF TEMPLATES MODAL & INFO VIEW
// =========================================================================
import { fmtFreq } from './rf-math.js';
import { state, getComps, getFreqHz, hasOngoingWork, syncActivePortsToCircuit } from './state.js';
import { CIRCUIT_TEMPLATES } from './templates.js';
import { buildTemplatePreviewSVG } from './schematic.js';
import { escHtml, fmtRfRichHtml, showToast, openModal, closeModal, chooseNiceFreqUnit } from './ui-helpers.js';

let _tplDeps = {};
export function configureTemplatesUI(deps) {
  _tplDeps = deps || {};
}

const TPL_ADV_ONLY_TYPES = new Set([
  'subgroup', 'shuntGroup', 'seriesGroup',
  'qwave', 'openShuntStub', 'shortShuntStub', 'openSeriesStub', 'shortSeriesStub',
  'transformer', 'amp', 'atten', 'mutualL'
]);

function isTemplateAllowedInCurrentMode(tpl, f0, Z0, isAdv) {
  if (isAdv) return true;
  try {
    const built = tpl.build(f0, Math.max(1, Z0));
    const comps = (built && Array.isArray(built.comps)) ? built.comps : [];
    return !comps.some(c => c && TPL_ADV_ONLY_TYPES.has(c.type));
  } catch (_) {
    return true;
  }
}

// ==================== CURATED RF TEMPLATES MODAL (WITH MINI TOPOLOGY PREVIEWS) ====================
export function renderTemplatesModal() {
  const f0 = getFreqHz();
  const Z0 = state.Z0;
  const isIEC = state.schematicStd === 'IEC';
  const isAdv = document.body.classList.contains('ui-mode-advanced') || state.uiMode === 'advanced';
  document.getElementById('tpl-subtitle').textContent = `Values are calculated for f₀ = ${fmtFreq(f0, state.freqUnitPref)} and Z₀ = ${Z0}\u00A0Ω (Circuit ${state.activeCircuit}).`;
  const host = document.getElementById('templates-list');
  const visibleTemplates = CIRCUIT_TEMPLATES.filter(t => isTemplateAllowedInCurrentMode(t, f0, Z0, isAdv));
  const cats = [...new Set(visibleTemplates.map(t => t.category))];
  host.innerHTML = cats.map(cat => {
    const items = visibleTemplates.filter(t => t.category === cat);
    return `<div>
      <div class="add-cat">${escHtml(cat)}</div>
      <div class="tpl-grid">
        ${items.map(t => `<div class="tpl-card" role="button" tabindex="0" data-tpl-id="${t.id}">
          <div class="tpl-card-head">
            <div class="tpl-card-title-row">
              <span class="tpl-name">${escHtml(t.name)}</span>
              <button type="button" class="info-btn tpl-info-btn" data-tpl-info="${t.id}" title="Template details &amp; design notes" aria-label="Info about ${escHtml(t.name)}">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/><line x1="12" y1="11" x2="12" y2="18"/></svg>
              </button>
            </div>
            <span class="tpl-desc">${escHtml(t.summary)}</span>
          </div>
          <div class="tpl-prev-wrap">${buildTemplatePreviewSVG(t.id, isIEC)}</div>
        </div>`).join('')}
      </div>
    </div>`;
  }).join('');

  host.querySelectorAll('.tpl-info-btn').forEach(ibtn => {
    ibtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTemplateInfoModal(ibtn.dataset.tplInfo);
    });
  });

  host.querySelectorAll('[data-tpl-id]').forEach(btn => {
    const trigger = (e) => {
      if (e && e.target && e.target.closest('.tpl-info-btn')) return;
      const tpl = CIRCUIT_TEMPLATES.find(x => x.id === btn.dataset.tplId);
      if (!tpl) return;
      const applyTemplate = () => {
        const built = tpl.build(getFreqHz(), Math.max(1, state.Z0));
        state.loadMode = 'fixed';
        state.loadS1P = null;
        state.sourceMode = 'fixed';
        state.sourceS1P = null;
        state.ZL = { ...built.ZL };
        state.ZS = { ...built.ZS };
        syncActivePortsToCircuit();
        state.circuits[state.activeCircuit] = built.comps;
        state.selectedCompId = null;
        state.selectedElemId = null;
        state.selectedProbeIdx = null;
        state.showTraces = Boolean(built.showTraces);
        if (built.sweepEnabled) {
          state.sweepEnabled = true;
          const bwHz = getFreqHz() * (built.bwFrac || 0.4);
          const div = _tplDeps.prefUnitDivisor() || chooseNiceFreqUnit(bwHz);
          state.bwUnit = div;
          state.bwVal = Number((bwHz / div).toPrecision(4));
        }
        _tplDeps.syncInputs();
        _tplDeps.commitHistory(true);
        _tplDeps.updateAll(true);
        showToast(`Loaded ${tpl.name}`);
      };
      closeModal('modal-templates');
      const curCount = getComps().length;
      if (curCount > 0 || (state.loadMode === 's1p' && state.loadS1P) || (state.sourceMode === 's1p' && state.sourceS1P)) {
        _tplDeps.confirmAction(
          'Overwrite Current Circuit?',
          `Loading "${tpl.name}" will replace the ${curCount} component${curCount === 1 ? '' : 's'} and port values in Circuit ${state.activeCircuit}. You can still undo with Ctrl+Z.`,
          applyTemplate,
          { saveHint: true, okLabel: 'Load Template' }
        );
      } else {
        applyTemplate();
      }
    };
    btn.addEventListener('click', trigger);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger(e); }
    });
  });
}

export function openTemplateInfoModal(tplId) {
  const tpl = CIRCUIT_TEMPLATES.find(x => x.id === tplId);
  if (!tpl) return;
  const inf = tpl.info || {};
  document.getElementById('info-title').innerHTML = fmtRfRichHtml(tpl.name);
  document.getElementById('info-body').innerHTML = `
    ${inf.overview ? `<p>${fmtRfRichHtml(inf.overview)}</p>` : ''}
    ${inf.specs ? `<div class="ref-section"><div class="ref-hdr">Topology &amp; Response</div><div class="ref-eq mono">${fmtRfRichHtml(inf.specs)}</div></div>` : ''}
    ${inf.usage ? `<div class="ref-section"><div class="ref-hdr">When to Use</div><p>${fmtRfRichHtml(inf.usage)}</p></div>` : ''}
  `;
  openModal('modal-info');
}

