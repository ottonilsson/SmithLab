# SmithLab — Complete Chronological Development History

This document preserves every iteration, design decision, mobile testing observation, and requirement accumulated during prior development.

---

## Iteration 1: Initial Prototype (`smith_chart.html` v1)
- **Core Request:** Interactive Smith chart web app allowing users to add tunable RF components and visualize full colored arrow traces (not just endpoints), choose between Impedance-only (`Z`), Admittance-only (`Y`), and Dual (`Z+Y`) charts, and visualize series/shunt plane transitions with a dashed line through the center (`Γ = 0`) in single-chart modes.
- **Delivered:** High-DPI HTML5 canvas Smith chart, lumped elements (`R, L, C` series/shunt), transmission lines, stubs, ideal transformer, live SVG ladder schematic, draggable `Z_L`, VSWR/Q circles, and broadband frequency sweep.

## Iteration 2: Responsive Viewports, Complex Ports & BW Sweep (v2)
- **User Feedback:**
  - Smith chart was squeezed horizontally on iPad landscape.
  - Portrait mode needed the chart pinned at the top while controls scrolled.
  - Landscape mode needed both chart and circuit pinned on the left while only the right panel scrolled.
  - Needed arbitrary complex impedances for both Load (`Z_L`) and Source (`Z_S`).
  - Needed configurable Sweep Bandwidth (`BW`, disabled by default) and full phone usability.
- **Delivered:** `ResizeObserver` 1:1 scaling, locked responsive split panes, Kurokawa power-wave reflection coefficient `s11` against `Z_S*`, and BW sweep controls.

## Iteration 3: Lighter Slate Theme, Precision Tuning, Touchstone & Compare Mode (v3)
- **User Feedback:**
  - Darker theme felt too heavy/spacey; requested a lighter, cleaner slate-graphite dark theme and larger tap targets.
  - Added chart zoom/pan and `Normal` / `Fine` grid density toggle.
  - Full terminology: `"Series"` instead of `"Ser"`, `"Transformer"` instead of `"Xformer"`.
  - Custom `Min`, `Max`, `Step` inputs per component for fine tuning.
  - Drag-and-drop reordering instead of up/down arrow buttons.
  - Single horizontal RF readout row above the chart; hide Kurokawa readout when `Z_S = 50 Ω`.
  - Display Return Loss (`RL`) in addition to VSWR (removed `ML`).
  - Custom `Q` target and `VSWR`/`RL` target rings (all inactive by default); evaluate pass/fail against active targets instead of generic "good/poor match" labels.
  - Undo/Redo stack + `localStorage` auto-save.
  - Touchstone (`.s1p`/`.s2p`) component import (with selectable schematic icon and optional custom name) + full-network `.s2p` export.
  - Collapsible Load/Source settings (only `50 Ω` quick reset; removed `"drag on chart"` hint).
  - Physical transmission line length (`mm/cm/m` + `ε_eff`, manual input with dielectrics table in Info modal), Metric (default, IEC European resistor symbols) & Imperial (ANSI zigzag resistor) support, fixed gap in resistor SVG leads.
  - Empty component list on startup, `+ Add Component` modal, Circuit A/B comparison mode, consolidated Simulation Setup at bottom, inline `i` info modals, and ISO 80000 spacing (`50.0 Ω`, `1.00 GHz`).

## Iteration 4: Mobile Layout Overhaul, Gear Menu & Fullscreen Export (v4)
- **User Feedback (tested on Pixel 10 Pro portrait & mobile):**
  - Top RF readout row overflowed on narrow portrait screens and caused a horizontal scrollbar when port numbers changed (`360px` minimum phone width must never horizontally scroll).
  - Replaced full chart toolbar row with a floating **Gear** icon at top-right of the chart to save vertical space.
  - Set **Impedance Only (`Z`)** as default chart mode.
  - Two-line RF readout bar above chart (simulation info on line 1, trace metrics on line 2, optional line 3 when Compare mode is active).
  - Draggable horizontal splitter bar to resize the top pinned chart/schematic height with sensible min/max bounds.
  - Restored perimeter reactance/susceptance labels, axis `r`/`g` labels, and angle ticks around the Smith chart.
  - Fixed `<select>` unit dropdown visibility.
  - Default `Z_S = Z_L = 50 + j0 Ω` with quick `Im = 0` button.
  - Fullscreen mode with customizable metric overlays, full-width static circuit view, and high-DPI PNG Save/Share (with bottom controls excluded from exported image).

## Iteration 5: Regression & Motivation for Antigravity Migration (v5)
- **User Feedback & Bug Report:**
  - Bottom control pane stopped scrolling on mobile (`overflow-y` flex sizing issue).
  - Circuit A/B bar shrank vertically when dragging the top splitter (`flex-shrink` missing) and had a redundant close button.
  - Sliders changed values accidentally during vertical touch scrolling (needed thumb-only drag activation).
  - Rectangular plot needed zoom/pan + grid density sync; Smith chart needed an optional Polar plot mode.
  - Marker Lock needed a monochrome icon toggle (not a white checkbox) and **Locked** by default; Component Traces needed to default to **Off** (and remove floating `Traces` button).
  - Fullscreen bottom bar buttons were clipped by rounded phone screen corners (needed `env(safe-area-inset-*)`).
  - Schematic lost ground symbols at port ends and needed a dashed grey placeholder when empty.
  - Touch long-press drag-and-drop reorder scrolled the page instead of dragging; Touchstone file picker/download needed preview-safe fallbacks.
  - **Root Cause of Failure:** Attempting to apply 30+ changes to a single monolithic HTML file exceeded single-turn output limits and introduced a syntax/runtime break in v5. Moving to Antigravity with modular files resolves this permanently.
