# SmithLab — Complete Technical & UX Specification

## 1. Visual Design & Mobile Ergonomics
- **Theme:** Clean Slate-Graphite Dark Instrument UI (`--bg-app: #222832`, `--bg-panel: #2b323f`, `--bg-card: #333c4b`, `--border: #434e61`, `--text-main: #f1f5f9`, `--text-muted: #94a3b8`, `--accent: #38bdf8`).
- **ISO 80000 Formatting:** Always include a non-breaking or standard space between numeric values and units (`50.0 Ω`, `1.00 GHz`, `14.2 dB`, `10.0 mm`).
- **Zero Horizontal Overflow:** Target minimum viewport width `360px` (Pixel / iPhone portrait). `overflow-x: hidden` globally; all flex rows use `min-width: 0` and tabular numerals (`font-variant-numeric: tabular-nums`).
- **Locked Responsive Layout:**
  - **Portrait (`aspect-ratio <= 1` or width < 768px):**
    1. Slim Top Header (`40px`): App title, Undo, Redo, Compare A/B toggle, Project Save/Load, Fullscreen.
    2. 2-Line RF Readout Strip (3 lines when Compare is active): Line 1 shows `f0`, `Z0`, `ZS`, `ZL`, sweep span; Line 2 shows `Zin`, `Γ`, `RL`, `VSWR`, and independent target badges (`Match ✓/✗`, `Q ✓/✗` only when active).
    3. Pinned Chart + Schematic Pane (resizable via draggable splitter bar with sensible min/max limits).
    4. Scrollable Control Pane (`flex: 1 1 0; min-height: 0; overflow-y: auto`) containing Circuit A/B bar (`flex-shrink: 0`), Component Cards, `+ Add Component` button, and collapsed `Simulation Setup` at the bottom.
  - **Landscape (`width >= 768px` and landscape):** Left pane holds Readout + Chart + Schematic; Right pane scrolls independently.
- **Mobile Touch Safeguards:**
  - **Thumb-Only Sliders:** Range inputs ignore track taps; dragging only initiates when pointer down occurs within `±22px` of the thumb center so vertical scrolling never alters values.
  - **Marker Lock:** Enabled (`true`) by default via monochrome padlock toggle in the Gear menu.
  - **Long-Press Reorder:** 320 ms hold on component header lifts card (`scale(1.02)`, elevated shadow), locks page `touchmove` (`e.preventDefault()`), and renders a clear insertion line between cards.

---

## 2. RF Mathematical Engine (`js/rf-math.js`)
- **System Reference Impedance:** Configurable `Z0` (default `50 Ω`).
- **Reflection Coefficient:**
  $$\Gamma = \frac{Z - Z_0}{Z + Z_0}, \quad Z = Z_0 \frac{1 + \Gamma}{1 - \Gamma}$$
- **Kurokawa Generalized Power-Wave Reflection (when $Z_S \neq Z_0$):**
  $$s_{11} = \frac{Z_{in} - Z_S^*}{Z_{in} + Z_S}$$
  Conjugate match target is $Z_{in} = Z_S^*$. When $Z_S = Z_0$, display standard $\Gamma$, Return Loss $\text{RL} = -20\log_{10}|\Gamma|$ (dB), and $\text{VSWR} = \frac{1 + |\Gamma|}{1 - |\Gamma|}$.
- **Cascaded 2-Port ABCD Analysis:**
  - Circuit elements cascade from Load ($Z_L$) toward Source ($Z_S$) via $2\times 2$ complex $ABCD$ matrices:
    - Series impedance $Z$: $\begin{bmatrix} 1 & Z \\ 0 & 1 \end{bmatrix}$
    - Shunt admittance $Y$: $\begin{bmatrix} 1 & 0 \\ Y & 1 \end{bmatrix}$
    - Transmission line ($Z_c, \gamma l = \alpha l + j\beta l$): $\begin{bmatrix} \cosh(\gamma l) & Z_c\sinh(\gamma l) \\ \frac{1}{Z_c}\sinh(\gamma l) & \cosh(\gamma l) \end{bmatrix}$
    - Ideal transformer ($N:1$): $\begin{bmatrix} N & 0 \\ 0 & 1/N \end{bmatrix}$
  - Convert total $ABCD$ to $S$-parameters ($S_{11}, S_{12}, S_{21}, S_{22}$) referenced to $Z_0$, and compute $Z_{in} = \frac{A Z_L + B}{C Z_L + D}$.
- **Non-Ideal Parasitics:**
  - **Inductor ($L$):** Series $R_s = \frac{\omega_0 L}{Q} + \text{ESR}$, parallel self-resonant capacitance $C_p = \frac{1}{(2\pi \cdot \text{SRF})^2 L}$.
  - **Capacitor ($C$):** Series $R_s = \frac{1}{\omega_0 C Q} + \text{ESR}$, series inductance $L_s = \text{ESL}$ (or derived from $\text{SRF}$).
  - **Resistor ($R$):** Series inductance $L_s$ and shunt capacitance $C_p$.
  - **Physical T-Line:** Electrical length $\theta = \frac{360^\circ \cdot f \cdot l \sqrt{\varepsilon_{\text{eff}}}}{c}$ plus conductor/dielectric loss $\alpha$ (dB/m).

---

## 3. Remaining Implementation Roadmap (3 Batches)

### Batch 1: Core Bug Fixes & Mobile Safeguards
1. Verify bottom pane vertical scrolling (`min-height: 0; overflow-y: auto`) and fixed-height Circuit A/B switcher (`flex-shrink: 0`, no redundant close button).
2. Enforce thumb-only slider dragging (`±22px` thumb hit radius) across all component and port sliders.
3. Monochrome padlock icon toggle for Marker Lock (**Locked by default**); remove floating `Traces` button and set Component Traces **Off by default** inside the Gear popover.
4. Keep Gear popover anchored at top-right across `Smith`, `Rect`, and `Split` views.
5. Add `env(safe-area-inset-bottom/left/right)` padding to Fullscreen bottom control bar so buttons clear rounded phone screen corners.
6. Ensure schematic renders ground symbols at $Z_S$, $Z_L$, and shunt legs, plus a dashed grey placeholder element when the circuit is empty.
7. Ensure touch long-press drag-and-drop reorder locks scrolling cleanly and Touchstone import/export supports file picker, paste modal, and direct download.

### Batch 2: Schematics, Component Cards & Grouping
1. **Industry-Standard RF Symbols:** IEC (default, European box resistor) and ANSI (zigzag resistor) modes; short colored leads matching each component's trace color + node connector dots; neutral grey port terminations for $Z_S$ and $Z_L$; $Z_{in}$ input-plane arrow; subscripted Smith markers (`Z_in`, `Z_L`, `Z_S`, `M_1`).
2. **Schematic Detail Toggles:** Checkboxes/icons in Simulation Setup to show/hide port impedances and component values on the schematic.
3. **Touchstone Schematic Badge:** Rounded rectangle box with `SnP` badge opposite the optional custom component name (empty by default).
4. **Component Card Controls:**
   - Swap **Eye (visibility)** and **Parasitics** button positions.
   - Dark delete button with red trash SVG icon.
   - **Switch / Change Type** button on each card to convert component type in place without losing order.
   - Hex color code input (`#RRGGBB`) alongside high-contrast color swatches.
5. **Unified Port Controls:** Give $Z_S$ and $Z_L$ the same thumb-safe slider + `Min/Max/Step` adjuster ergonomics as components, plus `Im = 0` quick reset.
6. **Series/Shunt Grouping:** Optional compact grouping wrapper allowing composite series branches in shunt or parallel branches in series with independent internal ordering.

### Batch 3: Polar Plot, Markers, Trace Highlighting & Project Files
1. **Polar Plot & Zoomable Rectangular Plot:** Toggle Smith chart to Polar `|Γ|` plot; enable pinch/wheel zoom & pan on Rectangular plot; sync `Normal`/`Fine` grid toggle across both charts (with finer baseline rectangular grid).
2. **Digital Marker Readout Bar:** Collapsible digital marker table below the chart/schematic (off by default) showing `f`, `Z`, `Γ`, `RL`, `VSWR`, `|S21|`.
3. **Trace Subset Highlighting & Scoped Targets:** Highlight one or more frequency ranges (non-highlighted trace rendered in faint readable grey), display legend with optional custom names, and evaluate Match/Q targets exclusively on active highlighted subsets.
4. **Complete Simulation Setup & Step-Size `.s2p` Export:** Linked `Points ↔ Frequency Step Size` inputs in Sweep Setup and `.s2p` Export modal.
5. **Save / Open Shareable Project File:** Export and import complete workspace JSON (`.smith.json`) containing Circuit A & B, ports, targets, markers, trace subsets, and settings.
