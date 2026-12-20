# SmithLab

**Interactive RF Smith Chart, Touchstone Analyzer & Circuit Synthesizer.**

**[Launch SmithLab Live →](https://ottonilsson.github.io/SmithLab/)**

SmithLab is a lightweight, zero-dependency web application for RF and microwave engineering. Analyze `.s1p`/`.s2p` measurements, synthesize matching networks and filters, and design or tune cascaded 2-port RF circuits directly in the browser—on desktop or mobile, online or offline.

---

## Key Features

### Inspector
- **Touchstone Import & Comparison:** Load and compare `.s1p` and `.s2p` files via file picker, drag-and-drop, or paste.
- **Multi-View Plotting:** Switch seamlessly between **Smith Chart**, **Polar (`|Γ|`)**, **Rectangular** (zoomable/pannable), and **Split** views.
- **Markers & Readouts:** Track `Zin`, `Γ`, Return Loss, VSWR, `|S21|`, and custom frequency-range highlights with tabular readouts.

### Generator
- **Impedance Matching:** Synthesize L, Pi, T, multi-section, quarter-wave, and stub matching networks for single-frequency, broadband, or multiband targets—including fixed or Touchstone-defined loads.
- **Filter Synthesis:** Design Low-Pass, High-Pass, Band-Pass, and Band-Stop filters (Butterworth, Chebyshev, Bessel, and m-derived topologies).
- **RF Building Blocks:** Generate Pi/T/minimum-loss attenuators, Wilkinson and resistive splitters, DC blocks, RF chokes, bias tees, and phase shifters.
- **Circuit Tuning & E-Series Snapping:** Optimize existing Lab circuits against performance targets and snap component values to standard E-series values.

### Lab
- **Cascaded 2-Port ABCD Engine:** Simulate arbitrary series/shunt networks of resistors, inductors, capacitors, physical transmission lines, ideal transformers, and embedded Touchstone blocks.
- **Realistic Parasitics:** Model component `Q`, `ESR`, `ESL`, `SRF`, and transmission-line attenuation (`dB/m`) and effective permittivity (`ε_eff`).
- **Live Schematics & A/B Compare:** Interactive IEC and ANSI schematic rendering, Circuit A/B comparison, undo/redo, and ready-to-use circuit templates.
- **Import & Export:** Save/load full workspaces (`.smith.json`) and export simulated networks as Touchstone `.s2p` files.

### Cross-Platform & Offline Ready
- **Adaptive Interface:** Dedicated Mobile, Desktop, and Advanced layouts with touch-safe sliders and fullscreen chart mode.
- **PWA Support:** Installable as an offline-capable web app when served over HTTPS or `localhost`.
- **Single-File Distribution:** Optional zero-dependency standalone build (`dist/smithlab.html`).

---

## Getting Started

### Run Locally
SmithLab uses native ES modules and requires no build tools or runtime dependencies. Serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser.

### Standalone Single-File Build
To bundle the app into a single portable HTML file (`dist/smithlab.html`) using Node.js:

```bash
node scripts/bundle.mjs
```

### Run Verification Tests
Run the RF math and synthesis test suite with Node.js:

```bash
node scripts/test-math.mjs
```

---

## Project Structure

```text
├── index.html              # Application entry point
├── css/styles.css          # Theme and responsive layout
├── js/                     # Modular RF engine, plots, synthesizer, and UI
├── manifest.webmanifest    # PWA manifest
├── sw.js                   # Offline-first service worker
├── scripts/
│   ├── bundle.mjs          # Single-file HTML bundler
│   └── test-math.mjs       # RF math & synthesis test suite
└── dist/                   # Prebuilt standalone HTML bundle
```
