// =========================================================================
// UI HELPERS — THEME, FORMATTING, EXPRESSION VALIDATION, MODALS & INFO DOCS
// =========================================================================
import {
  C, evalMathExpr, fmtFreq, fmtFreqSpan, fmtImpedance, fmtRefl, fmtSignedNum
} from './rf-math.js';
import { state, getComps } from './state.js';

const sysLightMQ = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: light)')
  : null;

export function getEffectiveTheme() {
  const pref = state.uiTheme || 'dark';
  if (pref === 'light') return 'soft-light';
  if (pref === 'system') return (sysLightMQ && sysLightMQ.matches) ? 'soft-light' : 'dark';
  return 'dark';
}

export function applyUITheme() {
  const eff = getEffectiveTheme();
  document.body.classList.toggle('theme-light', eff === 'soft-light');
  ['dark', 'light', 'system'].forEach(k => {
    const el = document.getElementById(`th-${k}`);
    if (el) el.classList.toggle('active', (state.uiTheme || 'dark') === k);
  });
  if (!state._imgExportThemeUserSet) {
    state.imgExportTheme = (eff === 'soft-light') ? 'light' : 'dark';
  }
}

export function initThemeWatcher(onThemeChange) {
  if (!sysLightMQ) return;
  const onSysThemeChange = () => {
    if (state.uiTheme === 'system') {
      applyUITheme();
      if (onThemeChange) onThemeChange();
    }
  };
  if (sysLightMQ.addEventListener) sysLightMQ.addEventListener('change', onSysThemeChange);
  else if (sysLightMQ.addListener) sysLightMQ.addListener(onSysThemeChange);
}

export function chooseNiceFreqUnit(fHz) {
  if (fHz >= 1e9) return 1e9;
  if (fHz >= 1e6) return 1e6;
  if (fHz >= 1e3) return 1e3;
  return 1;
}

export function escHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fmtRfRichHtml(str) {
  let out = escHtml(str);
  out = out.replace(/([A-Za-z0-9ετλΓΔΘθ])_\{([A-Za-z0-9,+−-]+)\}/g, '$1<sub>$2</sub>');
  out = out.replace(/([A-Za-zετλΓΔΘθ])_([A-Za-z0-9]{1,10})\*/g, '$1<sub>$2</sub>*');
  out = out.replace(/([A-Za-z0-9ετλΓΔΘθ])_([A-Za-z0-9]{1,10})/g, '$1<sub>$2</sub>');
  out = out.replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>');
  out = out.replace(/\^([+-]?\d+|[A-Za-z])/g, '<sup>$1</sup>');
  return out;
}

export function uiFmtDeltaZ(zM, zR, Z0 = 50, format = 'rx') {
  if (!zM || !zR || !Number.isFinite(zM.re) || !Number.isFinite(zM.im) || !Number.isFinite(zR.re) || !Number.isFinite(zR.im) || C.abs(zM) > 1e10 || C.abs(zR) > 1e10) {
    return '—';
  }
  if (format === 'magang') {
    const dMag = C.abs(zM) - C.abs(zR);
    let dAng = ((C.arg(zM) - C.arg(zR)) * 180) / Math.PI;
    while (dAng > 180) dAng -= 360;
    while (dAng < -180) dAng += 360;
    return `${fmtSignedNum(dMag, 1, 'Ω')} ∠${fmtSignedNum(dAng, 0)}°`;
  }
  if (format === 'gb') {
    const yM = C.abs(zM) < 1e-6 ? C.c(1e9, 0) : C.div(C.c(1), zM);
    const yR = C.abs(zR) < 1e-6 ? C.c(1e9, 0) : C.div(C.c(1), zR);
    if (!Number.isFinite(yM.re) || !Number.isFinite(yR.re) || C.abs(yM) > 1e6 || C.abs(yR) > 1e6) return '—';
    const dG = (yM.re - yR.re) * 1e3;
    const dB = (yM.im - yR.im) * 1e3;
    return `${fmtSignedNum(dG, 1)} ${dB <= -0.05 ? '−' : '+'} j${Math.abs(dB).toFixed(1)}\u00A0mS`;
  }
  if (format === 'norm') {
    const z0 = Math.max(1e-3, Z0 || 50);
    const dr = (zM.re - zR.re) / z0;
    const dx = (zM.im - zR.im) / z0;
    return `${fmtSignedNum(dr, 2)} ${dx <= -0.005 ? '−' : '+'} j${Math.abs(dx).toFixed(2)}`;
  }
  const dR = zM.re - zR.re;
  const dX = zM.im - zR.im;
  return `${fmtSignedNum(dR, 1)} ${dX <= -0.05 ? '−' : '+'} j${Math.abs(dX).toFixed(1)}\u00A0Ω`;
}

export function uiFmtDeltaRefl(pm, refPm, format = 'ma') {
  if (!pm || !refPm || !pm.rf || !refPm.rf) return '—';
  if (format === 'ri') {
    const dRe = pm.rf.re - refPm.rf.re;
    const dIm = pm.rf.im - refPm.rf.im;
    return `${fmtSignedNum(dRe, 2)} ${dIm <= -0.005 ? '−' : '+'} j${Math.abs(dIm).toFixed(2)}`;
  }
  let dAng = pm.ang - refPm.ang;
  while (dAng > 180) dAng -= 360;
  while (dAng < -180) dAng += 360;
  if (format === 'db') {
    const dbM = pm.mag < 1e-4 ? -80 : 20 * Math.log10(pm.mag);
    const dbR = refPm.mag < 1e-4 ? -80 : 20 * Math.log10(refPm.mag);
    return `${fmtSignedNum(dbM - dbR, 1, 'dB')} ∠${fmtSignedNum(dAng, 0)}°`;
  }
  return `${fmtSignedNum(pm.mag - refPm.mag, 2)} ∠${fmtSignedNum(dAng, 0)}°`;
}

export function parseDecNum(str) {
  return parseFloat(String(str ?? '').trim().replace(',', '.'));
}

export function flashInvalidInput(el, msg) {
  if (el) {
    el.classList.remove('input-invalid');
    void el.offsetWidth;
    el.classList.add('input-invalid');
    clearTimeout(el._invTimer);
    el._invTimer = setTimeout(() => el.classList.remove('input-invalid'), 950);
  }
  if (msg) showToast(msg);
}

export function commitExprInput(el, {
  getPrev,
  min = -Infinity,
  max = Infinity,
  minExclusive = false,
  allowEmpty = false,
  emptyVal = '',
  integer = false,
  label = 'Value',
  format = (v) => String(v),
  validate = null,
  onValid
}) {
  if (!el) return { ok: false };
  const raw = String(el.value ?? '').trim();
  if (!raw) {
    if (allowEmpty) {
      el.classList.remove('input-invalid');
      onValid(emptyVal, true);
      return { ok: true, value: emptyVal };
    }
    const prev = getPrev();
    el.value = format(prev);
    flashInvalidInput(el, `${label} cannot be empty`);
    return { ok: false };
  }
  const ev = evalMathExpr(raw);
  if (!ev.ok) {
    const prev = getPrev();
    el.value = format(prev);
    flashInvalidInput(el, `${label}: ${ev.error}`);
    return { ok: false };
  }
  let v = ev.value;
  if (integer) v = Math.round(v);
  if ((minExclusive ? !(v > min) : v < min) || v > max) {
    const prev = getPrev();
    el.value = format(prev);
    const rangeTxt = Number.isFinite(max) && Number.isFinite(min)
      ? `between ${min} and ${max}`
      : (Number.isFinite(min) ? `${minExclusive ? '>' : '≥'} ${min}` : `≤ ${max}`);
    flashInvalidInput(el, `${label} must be ${rangeTxt}`);
    return { ok: false };
  }
  if (validate) {
    const err = validate(v);
    if (err) {
      const prev = getPrev();
      el.value = format(prev);
      flashInvalidInput(el, `${label}: ${err}`);
      return { ok: false };
    }
  }
  el.classList.remove('input-invalid');
  el.value = format(v);
  onValid(v, false);
  return { ok: true, value: v };
}

export function bindExprField(el, opts) {
  if (!el) return;
  let handledOnEnter = false;
  if (opts.onPreview) {
    el.addEventListener('input', () => {
      const raw = String(el.value ?? '').trim();
      if (!raw) return;
      const ev = evalMathExpr(raw);
      if (!ev.ok) return;
      const v = opts.integer ? Math.round(ev.value) : ev.value;
      const min = opts.min ?? -Infinity;
      const max = opts.max ?? Infinity;
      if ((opts.minExclusive ? !(v > min) : v < min) || v > max) return;
      if (opts.validate && opts.validate(v)) return;
      el.classList.remove('input-invalid');
      opts.onPreview(v);
    });
  }
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handledOnEnter = true;
      commitExprInput(el, opts);
    }
  });
  el.addEventListener('change', () => {
    if (handledOnEnter) { handledOnEnter = false; return; }
    commitExprInput(el, opts);
  });
}


// ==================== TOAST, MODALS, POPOVERS & NATIVE FILE PICKERS ====================
export function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._id);
  t._id = setTimeout(() => t.classList.add('hidden'), 2600);
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
  if (id === 'modal-welcome') {
    try { localStorage.setItem('smithlab_welcome_seen_v1', '1'); } catch (_) {}
  }
}


export async function saveTextWithPicker(text, suggestedName, description, mimeType, extensions) {
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      // File System Access API strictly requires single-dot extensions (e.g. '.json', not '.smithlab.json')
      const cleanExts = [...new Set((extensions || []).map(ext => {
        const s = String(ext || '').trim();
        const dot = s.lastIndexOf('.');
        return dot >= 0 ? s.slice(dot) : (s ? `.${s}` : '');
      }).filter(ext => /^\.[a-zA-Z0-9]{1,16}$/.test(ext)))];
      const opts = { suggestedName };
      if (cleanExts.length) {
        opts.types = [{ description, accept: { [mimeType]: cleanExts } }];
      }
      const handle = await window.showSaveFilePicker(opts);
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      return { saved: true, name: handle.name || suggestedName };
    } catch (err) {
      if (err && err.name === 'AbortError') return { saved: false, canceled: true };
      // Fall through to standard browser download if picker is unavailable/blocked
    }
  }
  const blobType = /\.s\d+p$/i.test(String(suggestedName || '').trim()) ? 'application/octet-stream' : mimeType;
  const url = URL.createObjectURL(new Blob([text], { type: blobType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, name: suggestedName };
}


export const INFO_DOCS = {
  about: {
    title: 'About SmithLab',
    html: `<div class="about-card">
        <div class="about-title">SmithLab <span class="badge badge-kuro mono">v0.1</span></div>
        <div class="about-meta">© 2026 Otto Nilsson</div>
        <div class="about-meta"><a href="mailto:otto.nilsson@gmail.com" style="color:inherit;text-decoration:none;">otto.nilsson@gmail.com</a></div>
        <p>Interactive RF Smith Chart, multi-plot S-parameter viewer, analytical circuit generator, circuit designer, and Touchstone (SnP) analyzer.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Keyboard Shortcuts</div>
        <div class="mono er-table">
          <span>Undo / Redo</span><span>Ctrl+Z / Ctrl+Y</span>
          <span>Move Active Marker</span><span>← / → (Shift: coarse)</span>
          <span>Close Modal / Exit Fullscreen</span><span>Esc</span>
        </div>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Install as App (PWA)</div>
        <p>When served over HTTPS or localhost, install <strong>SmithLab</strong> via your browser's Install icon (Desktop/Android) or <em>Share → Add to Home Screen</em> (iPad/iPhone) for offline full-screen use.</p>
      </div>`
  },
  refs: {
    title: 'RF Engineering References',
    html: `<div class="ref-section">
        <div class="ref-hdr">Smith &amp; Polar Chart Guide</div>
        <p><strong>Normalized Trajectories (Z / Y):</strong> Smith Z and Y grids stay normalized to the real reference <strong>Z₀</strong> so lumped and line trajectories follow exact circles: <strong>series</strong> elements move along constant-resistance (R) circles, while <strong>shunt</strong> elements move along constant-conductance (G) circles (inductive toward upper +jX / −jB, capacitive toward lower −jX / +jB). Traces run from <strong>Load Z<sub>L</sub> → Z<sub>in</sub></strong> (S₁₁) or <strong>Source Z<sub>S</sub> → Z<sub>out</sub></strong> (S₂₂); Touchstone blocks render as dotted curves.</p>
        <p><strong>Polar Chart &amp; Complex Ports:</strong> Switch any pane to <strong>Polar</strong> (pane header pill) to plot raw reflection / Kurokawa power-wave S-parameters with concentric return-loss rings around the conjugate match origin (0, 0).</p>
        <p><strong>Multi-Plot &amp; Navigation:</strong> Select 1–6 plot layouts in <strong>Plot Options</strong> and configure each pane's chart type, S₁₁/S₂₂ parameter, rectangular metric, or circuit via its top-left badge. Pinch or scroll to zoom independently; keep <em>Port Lock</em> active when panning.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Reflection, Return Loss, VSWR &amp; Group Delay</div>
        <div class="ref-eq mono">Γ = (Z<sub>in</sub> − Z₀) / (Z<sub>in</sub> + Z₀) · Q = |X| / R</div>
        <div class="ref-eq mono">RL = −20 log₁₀|S₁₁| (dB) · VSWR = (1 + |S₁₁|) / (1 − |S₁₁|)</div>
        <div class="ref-eq mono">τ<sub>g</sub>(f) = −(1 / 2π) · d(∠S₂₁ (rad)) / df</div>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Kurokawa / Frickey Power-Wave S-Parameters (Complex Z<sub>S</sub>, Z<sub>L</sub>)</div>
        <div class="ref-eq mono">S₁₁ = (Z<sub>in</sub> − Z<sub>S</sub>*) / (Z<sub>in</sub> + Z<sub>S</sub>) · S₂₂ = (Z<sub>out</sub> − Z<sub>L</sub>*) / (Z<sub>out</sub> + Z<sub>L</sub>)</div>
        <div class="ref-eq mono">S₂₁ = 2√(R<sub>S</sub>·R<sub>L</sub>) / (A·Z<sub>L</sub> + B + C·Z<sub>S</sub>·Z<sub>L</sub> + D·Z<sub>S</sub>)</div>
        <p>Per Kurokawa (<em>IEEE Trans. MTT</em>, 1965) and Frickey (<em>IEEE Trans. MTT</em>, 1994), |S<sub>21</sub>|² equals exact transducer power gain G<sub>T</sub> = P<sub>L</sub> / P<sub>avs</sub>, preserving |S<sub>11</sub>|² + |S<sub>21</sub>|² = 1 for lossless networks across arbitrary complex port impedances.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">ABCD Cascade &amp; Z₀ Touchstone Export</div>
        <div class="ref-eq mono">Series Z: [1, Z; 0, 1] · Shunt Y: [1, 0; Y, 1]</div>
        <div class="ref-eq mono">T-Line: [cosh(γl), Z<sub>c</sub>·sinh(γl); sinh(γl)/Z<sub>c</sub>, cosh(γl)]</div>
        <p>Exported 2-port Touchstone (<code>.s2p</code>) files normalize S-parameters to the real reference impedance <code>R = Z₀</code> at both ports in accordance with the IBIS Touchstone v1.1/v2.0 specification.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Transmission Lines &amp; Substrates</div>
        <div class="ref-eq mono">λ<sub>g</sub> = c / (f₀ · √ε<sub>eff</sub>) · θ = 2π · l / λ<sub>g</sub></div>
        <div class="mono er-table">
          <span>Air / Coax</span><span>ε<sub>eff</sub> ≈ 1.0</span>
          <span>PTFE / Teflon</span><span>ε<sub>eff</sub> ≈ 2.1</span>
          <span>Rogers RO4350B</span><span>ε<sub>eff</sub> ≈ 2.7 – 3.5</span>
          <span>FR-4 Microstrip</span><span>ε<sub>eff</sub> ≈ 3.2 – 3.8</span>
          <span>Alumina (96%)</span><span>ε<sub>eff</sub> ≈ 6.5 – 9.8</span>
        </div>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Touchstone (SnP) Compatibility</div>
        <p>Supports Touchstone v1.0, v1.1 (including trailing 5-column noise tables), and v2.0 (<code>[Two-Port Data Order]</code>, <code>[Reference]</code>) in <code>RI</code>, <code>MA</code>, and <code>DB</code> formats across Hz–GHz, including multi-port SnP port-pair extraction and per-port time-delay extension / de-embedding.</p>
      </div>`
  },
  kurokawa: {
    title: 'Complex Port / Kurokawa Guide',
    html: `<p>Supports complex or <code>SnP</code> impedances on <strong>Load Z<sub>L</sub></strong>, <strong>Source Z<sub>S</sub></strong>, or both simultaneously.</p>
      <div class="ref-section">
        <div class="ref-hdr">Real-Z₀ Smith Chart &amp; Conjugate Targets</div>
        <p>Smith Z / Y charts remain normalized to the real reference <strong>Z<sub>0</sub></strong> so series and shunt element arcs stay exact.</p>
        <p><strong>S<sub>11</sub></strong> traces transform <strong>Z<sub>L</sub> → Z<sub>in</sub></strong> toward the conjugate match target <strong>Z<sub>S</sub>*</strong>. <strong>S<sub>22</sub></strong> traces transform <strong>Z<sub>S</sub> → Z<sub>out</sub></strong> toward <strong>Z<sub>L</sub>*</strong>. Constant RL / VSWR target circles automatically track the exact complex-port mismatch boundary.</p>
        <div class="ref-eq mono">S₁₁ = (Z<sub>in</sub> − Z<sub>S</sub>*) / (Z<sub>in</sub> + Z<sub>S</sub>)</div>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Polar Chart &amp; Touchstone Export</div>
        <p><strong>Polar mode</strong> plots Kurokawa power-wave <strong>S<sub>11</sub></strong> / <strong>S<sub>22</sub></strong> directly, placing exact conjugate match at the center (0, 0) with concentric mismatch circles.</p>
        <p>Exported <code>.s2p</code> Touchstone files always store standard real-<strong>Z<sub>0</sub></strong> S-parameters for full EDA compatibility.</p>
      </div>`
  },
  targets: {
    title: 'Visual Targets & Guides',
    html: `<p><strong>Match Target:</strong> Möbius constant-|S<sub>11</sub>| (or |S<sub>22</sub>|) circle for Return Loss (dB) or VSWR, centered around Z<sub>S</sub>* (or Z<sub>L</sub>*).</p>
      <p><strong>Max Q:</strong> Constant-Q arcs (Q = |X|/R) evaluated along the circuit trajectory.</p>
      <p><strong>Smith Ref Z:</strong> Adds an optional secondary constant-resistance/conductance reference circle on the Smith chart.</p>
      <p><strong>Smith L-Match Zones:</strong> Subtle <em>r = 1</em> and <em>g = 1</em> forbidden-region shading showing which single L-section topologies can match a load to Z<sub>0</sub>.</p>
      <p><strong>Rect Plot Masks:</strong> Shade Target (acceptable) or Keep-out (avoid) bands on rectangular magnitude plots.</p>
      <p><strong>Scoped Highlight Bands:</strong> When Frequency Sweep and one or more Highlight Bands are active, Match and Q pass/fail badges evaluate strictly across those highlighted band(s).</p>`
  },
  sweep: {
    title: 'Frequency Sweep & Highlight Bands',
    html: `<p>Sweeps the network across f₀ ± BW/2 on Smith/Polar and Rectangular plots (|S<sub>11</sub>|/RL, |S<sub>22</sub>|/Out RL, VSWR, |S<sub>21</sub>|, Z<sub>in</sub>, ∠S<sub>21</sub> &amp; Group Delay τ<sub>g</sub>, ∠S<sub>11</sub>).</p>
      <p>Open the <strong>Adjuster</strong> button next to BW to configure Points/Step and add <strong>Highlight Bands</strong> for scoped target checking.</p>`
  },
  er: {
    title: 'Effective Permittivity (ε_eff)',
    html: `<p>Guided wavelength: <strong>λ<sub>g</sub> = c / (f · √ε<sub>eff</sub>)</strong></p>
      <div class="mono er-table">
        <span>Air / Coax</span><span>1.0</span>
        <span>PTFE / Teflon</span><span>2.1</span>
        <span>Rogers RO4350B</span><span>2.7 – 3.5</span>
        <span>FR-4 Microstrip</span><span>3.2 – 3.8</span>
        <span>Alumina</span><span>6.5 – 9.8</span>
      </div>`
  },
  'tuner-goals': {
    title: 'Tuner Optimization Goals',
    html: `<div class="ref-section">
        <div class="ref-hdr">Matching Goals</div>
        <p><strong>Match @ f₀:</strong> Minimizes |S<sub>11</sub>| at f₀ (maximizes return loss) by tuning unlocked components.</p>
        <p><strong>Broadband Match:</strong> Minimizes worst-case reflection across f₀ ± BW/2 (geometric band edges).</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Filter Goals</div>
        <p><strong>LP Filter @ f₀:</strong> −3 dB cutoff at f₀, low insertion loss &amp; reflection below f₀, rejection above f₀.</p>
        <p><strong>HP Filter @ f₀:</strong> −3 dB cutoff at f₀, low insertion loss &amp; reflection above f₀, rejection below f₀.</p>
        <p><strong>BP Filter @ f₀:</strong> Passes f₀ ± BW/2 with −3 dB edges and rejects out-of-band frequencies.</p>
        <p><strong>BS Filter @ f₀:</strong> Rejects a notch band centered at f₀ with −3 dB edges at f₀ ± BW/2 while passing outer bands.</p>
      </div>
      <p>Lock any component to hold its value fixed during optimization. Touchstone, amplifier, attenuator, and coupled-inductor blocks remain fixed.</p>`
  },
  'filter-resp': {
    title: 'Filter Responses & Topologies',
    html: `<div class="ref-section">
        <div class="ref-hdr">Response Families</div>
        <p><strong>Butterworth (Maximally Flat):</strong> Smooth, ripple-free passband with −3.01 dB attenuation at cutoff f<sub>c</sub> and monotonic roll-off (20·N dB/decade). Good all-around default.</p>
        <p><strong>Chebyshev (Equiripple):</strong> Much steeper stopband roll-off for the same order N, trading controlled passband ripple (e.g. 0.1–0.5 dB) and higher group-delay variation. Even orders require unequal source/load resistances.</p>
        <p><strong>Bessel (Bessel-Thomson):</strong> Maximally flat group delay (linear phase) across the passband, preserving pulse/waveform shape with minimal ringing, at the cost of the gentlest stopband roll-off.</p>
        <p><strong>m-Derived (Zobel, Advanced):</strong> Adds a resonant LC arm to a constant-k T/Pi section to create a sharp finite transmission zero (notch) at f<sub>∞</sub>, controlled by parameter <em>m</em> (0.2–0.95; default 0.6). For LPF: f<sub>∞</sub> = f<sub>c</sub>/√(1−m<sup>2</sup>); for HPF: f<sub>∞</sub> = f<sub>c</sub>√(1−m<sup>2</sup>).</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Filter Types &amp; Topologies</div>
        <p><strong>LP / HP / BP / BS:</strong> Low-Pass, High-Pass, Band-Pass (passes f<sub>0</sub> ± BW/2), and Band-Stop / Notch (rejects f<sub>0</sub> ± BW/2).</p>
        <p><strong>Pi vs T Topology:</strong> <strong>Pi</strong> starts with a shunt element at the port (prefers low-impedance/capacitive shunt terminations); <strong>T</strong> starts with a series element (prefers high-impedance/inductive series terminations). Both yield the same |S<sub>21</sub>| response.</p>
      </div>`
  },
  'match-family': {
    title: 'Impedance Matching Topologies',
    html: `<div class="ref-section">
        <div class="ref-hdr">Lumped Matching Networks</div>
        <p><strong>L-Network (2 elements):</strong> Simplest lossless match with minimum component count and lowest insertion loss. Loaded Q (and thus bandwidth) is fixed by the impedance ratio.</p>
        <p><strong>2-Stage L (3–4 elements):</strong> Cascades two L-sections through a virtual intermediate resistance √(R<sub>S</sub>·R<sub>L</sub>) to reduce peak Q and achieve wider matching bandwidth.</p>
        <p><strong>Pi &amp; T Networks (3 elements):</strong> Add a third reactive element so you can choose the <strong>Loaded Q</strong> independently—higher Q narrows bandwidth and increases harmonic suppression. Pi is naturally low-pass (C–L–C) or high-pass (L–C–L); T is L–C–L or C–L–C.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Distributed Matching (Advanced)</div>
        <p><strong>λ/4 Transformer:</strong> A quarter-wave transmission line of impedance Z<sub>c</sub> = √(R<sub>S</sub>·R<sub>L</sub>) for real ports (or paired with reactance cancellation / rotation line for complex loads).</p>
        <p><strong>Single-Stub Match:</strong> A series transmission line plus an open- or short-circuited shunt stub—inductor-free and well suited to PCB microstrip at UHF/microwave frequencies.</p>
      </div>`
  },
  'rf-blocks': {
    title: 'RF Building Blocks',
    html: `<div class="ref-section">
        <div class="ref-hdr">Attenuators</div>
        <p><strong>Pi &amp; T Pads:</strong> Broadband resistive attenuators matched to both R<sub>S</sub> and R<sub>L</sub> from DC upward. Supports both equal (50 Ω ↔ 50 Ω) and unequal port impedances.</p>
        <p><strong>Min-Loss L-Pad:</strong> 2-resistor impedance-matching pad for unequal ports (R<sub>S</sub> ≠ R<sub>L</sub>) achieving the theoretical minimum passive resistive loss.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Power Splitters</div>
        <p><strong>Wilkinson (3 dB):</strong> Quarter-wave (Z<sub>c</sub> = √2·Z<sub>0</sub>) matched 2-way splitter with −3.01 dB per branch and high port-to-port isolation around f<sub>0</sub>.</p>
        <p><strong>6 dB Resistive:</strong> Broadband 3-resistor star splitter (Z<sub>0</sub>/3 series arms) matched from DC to high frequency with −6.02 dB loss per branch.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Bias &amp; DC Isolation</div>
        <p><strong>DC-Block / RF Choke / Bias-Tee:</strong> Series capacitor (blocks DC) and/or shunt inductor (injects DC bias) sized to keep RF insertion loss below your specified max IL at f<sub>0</sub>.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Phase Shifters &amp; Delay Lines</div>
        <p><strong>Lumped Pi / T Phase Shifter:</strong> Matched 3-element low-pass (phase lag −φ) or high-pass (phase lead +φ) network providing exact phase shift and |S<sub>11</sub>| = 0 at f<sub>0</sub> for 0° &lt; φ &lt; 180°.</p>
        <p><strong>T-Line Delay:</strong> Ideal Z<sub>0</sub> transmission line of electrical length φ° giving linear phase lag −φ across frequency.</p>
      </div>`
  },
  active: {
    title: 'Active & Non-Linear RF Analysis',
    html: `<div class="ref-section">
        <div class="ref-hdr">Active S-Parameters &amp; |Γ| &gt; 1</div>
        <p>Active circuits (LNAs, PAs, negative-resistance oscillators) can exhibit gain (|S<sub>21</sub>| &gt; 0 dB) or active reflections (|Γ| &gt; 1, Re{Z} &lt; 0). When |Γ| &gt; 1, the Smith chart automatically expands outside the unit circle (dashed red ring) and VSWR displays <strong>—</strong>.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">2-Port Stability Factors (Advanced)</div>
        <p><strong>Rollett Stability Factor (K) &amp; |Δ|:</strong> A 2-port is unconditionally stable if <strong>K &gt; 1</strong> and <strong>|Δ| &lt; 1</strong>, where Δ = S<sub>11</sub>S<sub>22</sub> − S<sub>12</sub>S<sub>21</sub>.</p>
        <p><strong>Edwards-Sinsky μ-Factor:</strong> Single necessary &amp; sufficient condition — unconditionally stable iff <strong>μ &gt; 1 (with |S<sub>11</sub>|, |S<sub>22</sub>| &lt; 1)</strong>. Larger μ means greater stability margin.</p>
        <p><strong>Stability Circles:</strong> Toggle <em>Stability Circles</em> in Plot Options to overlay Source (Γ<sub>S</sub> on S<sub>11</sub>) and Load (Γ<sub>L</sub> on S<sub>22</sub>) boundary circles on the Smith chart; the shaded region marks potentially unstable terminations.</p>
      </div>
      <div class="ref-section">
        <div class="ref-hdr">Maximum Gain (MSG / MAG) &amp; Compression</div>
        <p><strong>G<sub>max</sub>:</strong> Plots Maximum Available Gain (<strong>MAG</strong>) when unconditionally stable (K ≥ 1 and |Δ| &lt; 1), and Maximum Stable Gain (<strong>MSG</strong> = |S<sub>21</sub>/S<sub>12</sub>|) otherwise.</p>
        <p><strong>Non-Linear Compression (Rapp p = 2):</strong> Models amplifier gain compression vs. drive level P<sub>in</sub> relative to output 1 dB compression point <strong>OP1dB</strong>, plus optional AM-PM phase shift (°/dB).</p>
      </div>`
  }
};

export function openInfoModal(k) {
  const d = INFO_DOCS[k] || INFO_DOCS.about;
  document.getElementById('info-title').innerHTML = fmtRfRichHtml(d.title);
  document.getElementById('info-body').innerHTML = d.html;
  openModal('modal-info');
}

export function showTouchstoneMeta(title, fileName, customName, ts) {
  const fMin = ts.fMin || (ts.data[0] ? ts.data[0].f : 0);
  const fMax = ts.fMax || (ts.data[ts.data.length - 1] ? ts.data[ts.data.length - 1].f : 0);
  const cmts = Array.isArray(ts.comments) && ts.comments.length
    ? `<div class="ts-cmt-box mono">${escHtml(ts.comments.join('\n'))}</div>`
    : `<p style="opacity:0.7;">No header comments included in this file.</p>`;

  const stepTxt = (ts.isUniformStep && ts.nominalStepHz > 0)
    ? `${fmtFreq(ts.nominalStepHz, state.freqUnitPref)} (uniform)`
    : (ts.dfMin > 0 && ts.dfMax > ts.dfMin ? `${fmtFreqSpan(ts.dfMin, ts.dfMax, state.freqUnitPref)} (non-uniform)` : '—');

  document.getElementById('info-title').textContent = title;
  document.getElementById('info-body').innerHTML = `
    <div class="mono er-table">
      <span>File</span><span>${escHtml(fileName || '—')}</span>
      ${customName ? `<span>Custom Name</span><span>${escHtml(customName)}</span>` : ''}
      <span>Ports</span><span>${ts.ports}-Port (.s${ts.ports}p)</span>
      <span>Reference R₀</span><span>${ts.rRef}\u00A0Ω</span>
      <span>Format</span><span>${escHtml(ts.paramType || 'S')} · ${escHtml(ts.format || 'RI')} (${escHtml(ts.freqUnit || 'Hz')})</span>
      <span>Frequency Range</span><span>${fmtFreqSpan(fMin, fMax, state.freqUnitPref)}</span>
      <span>Step Size (Δf)</span><span>${escHtml(stepTxt)}</span>
      <span>Data Points</span><span>${ts.data.length}</span>
    </div>
    <div style="font-size:11px; font-weight:600; color:var(--txt); margin-top:2px;">File Comments</div>
    ${cmts}
  `;
  openModal('modal-info');
}

export function openTouchstoneInfoModal(id) {
  const c = getComps().find(x => x.id === id);
  if (!c || !c.tsData) {
    showToast('No Touchstone data loaded');
    return;
  }
  showTouchstoneMeta(c.customName || c.fileName || 'Touchstone Info', c.fileName, c.customName, c.tsData);
}

