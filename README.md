# Switchgear Thermal & Heat Loss Calculator (IEC 60439 / 61439)

An interactive, 100% static web-hostable engineering application for estimating LV switchgear heat output in **kW** (and segment-by-segment **W/m** busbar losses), featuring synchronized **Single Line Diagram (SLD)** and **General Arrangement (GA)** front-elevation generation, typical-value engineering guidance on every input, and **click-to-analyse step-by-step worked calculations & commentary** on every computed result.

## Key Capabilities
- **Joule's Law Busbar Engine ($P = I^2 R_{\text{AC}}$):** Temperature-corrected DC resistance converted to AC via either a **Manual Factor $S$** (e.g. `1.20`) or **Calculated Skin, Proximity & Eddy Effects** ($k_{\text{AC}} = 1 + y_s + y_p + y_e$).
- **Protective Devices & Starters (IEC TR 60890):** Quadratic operating-vs-rated scaling $P_{\text{op}} = P_{\text{fixed}} + P_n (I_{\text{op}}/I_n)^2$ with multi-subcomponent DOL, Star-Delta, Soft Starter, and VSD templates.
- **Interactive SLD & Auto-Generated GA:** Column widths and tier heights drive exact horizontal centreline spans and tapering vertical dropper take-offs (`EL +mm`).
- **4 Live Scenarios:** Normal (N), N-1 Firm Supply Transfer (A-Side supplying B-Side board via Interconnector), Normal + Future Capacity, and Worst-Case (N-1 + Future).
- **Click-to-Analyse Every Calculated Value:** Click any KPI card, busbar resistance/W/m readout, segment row, or device loss to view the governing equation, substituted inputs, step-by-step intermediate arithmetic, engineering commentary, and one-click **Copy Worked Calc**.
- **Typical Values & Examples on Every Input:** Inline guidance across all busbar, cubicle, device, starter, interconnector, and board config fields.
- **Project menu:** save / open the project as JSON, or copy a share link (`#data=...`).
- **Export menu:** every report and spreadsheet in one place, grouped by purpose (see *Which output?* below). SLD/GA drawings export as SVG from their own tabs.

---

## Running Locally
- **Zero-Install:** Double-click `index.html` or `launch.bat` in any modern browser.
- **Local Web Server:** Run `python -m http.server 8080` inside this folder and browse to `http://localhost:8080`.

---

## Web Hosting Deployment (Zero Backend Required)
Because this application is 100% static HTML/CSS/JavaScript with zero external CDN dependencies, you can host it anywhere:

1. **Netlify (Fastest — 10 seconds):** Drag and drop this folder into Netlify Drop (`app.netlify.com/drop`) or connect your Git repo (`netlify.toml` is pre-configured).
2. **Cloudflare Pages:** Connect the Git repository with build command empty and publish directory `.` (root).
3. **GitHub Pages:** Push this folder to a GitHub repo and enable Pages on the `main` branch (`.nojekyll` is already included).
4. **Vercel:** Run `vercel` inside this folder or import from Git (`vercel.json` is pre-configured).
5. **Corporate Intranet / Docker (Nginx):**
   ```bash
   docker build -t switchgear-heat-calc .
   docker run -d -p 8080:80 switchgear-heat-calc
   ```
   Or copy the folder directly into any Apache, IIS, Nginx, or SharePoint/S3 static web root.

---

## Which output?
Everything is under **⬇ Export** in the top bar and uses the scenario selected in the scenario bar.

| Output | Use it for | Formats |
|---|---|---|
| **Cooling Estimate** | The quick answer: total heat, natural ventilation vs fans vs air-con and how much. Every figure is numbered in a calculation register. | PDF, Excel |
| **Calculation Statement** | Full referenced calculation for review or submission: front view, every busbar segment, every device by component, datasheet sources. | PDF, Word |
| **Engineering Report** | Formatted calculation note with the sections, scenarios and sign-off set in the Report tab. | PDF, Word |
| **Full Workbook** | The 10-sheet protected CEI-TH-001 Excel workbook with SLD and GA heat maps. | Excel |
| *More formats:* Simplified Audit, Basic calculation, Crude ~500 W, Data table | Older spreadsheet layouts kept for existing users, and a flat CSV of results. The Crude ~500 W sheet is superseded by the Cooling Estimate. | Excel, CSV |

## Switchroom Cooling Estimate
**Export → Cooling Estimate** gives a short screening output for the active scenario, as a print-ready page (PDF) or a one-sheet Excel file:

1. **The answer first:** natural ventilation sufficient / mechanical ventilation required / active cooling required, plus how much (louvre free area, fan L/s and m³/h, or cooling kW).
2. **Heat generated:** grouped by source (busbars, links and joints, incomers, feeders, DOL, star-delta, soft starters, VSDs, auxiliaries). Each group shows how it is calculated, its watts and share, and its evidence (manufacturer datasheet %, typical %, allowance %).
3. **Room heat balance:** design load, required airflow and air changes (BS 5925), natural stack capacity and louvre area needed (CIBSE AM10), and room temperature on natural ventilation.
4. **References** with links.

Every calculated figure carries a calculation number (C1, C2 …) linking to **Appendix A — Calculation register** at the end. Each entry gives the equation, the values substituted and the result, with tables for busbar segments, vertical busbar sections, links and joints, and every device component (I_op derivation, I_n, P_n, P_fixed, scaling, heat, evidence grade and source).

In the Excel version the register is a second sheet, `Calc_Register`, whose rows hold the inputs (blue) and live formulas. The heat figures on the first sheet are formulas pointing to it. Room inputs are blue input cells on the first sheet. Every result, including the verdict and the "how much" line, is a live formula.

## Heat Loss Calculation Statement

**Export → Calculation Statement** produces one referenced calculation document (print/PDF or Word `.doc`) in this order:

1. Simplified front elevation: every compartment reference, tier heights, column widths, overall width / height / depth.
2. Busbar resistance per metre: ρ₂₀ → R<sub>DC</sub> → temperature correction → AC factor → R<sub>AC</sub> for the HBB and each vertical busbar size.
3. Main horizontal busbar segments: current (Kirchhoff), resistance, W/m, conductor and joint heat.
4. Vertical busbar sections for every column.
5. Every reference: operating current derivation, each component's P<sub>n</sub>, scaling and heat, source and manufacturer link.
6. Total switchgear heat, split by busbars / devices / auxiliaries.
7. Room cooling: required airflow, ACH, stack-effect capacity, louvre area, and the natural / mechanical / active cooling verdict with sizing.
8. References (BS EN / IEC / CIBSE and manufacturer documents) and evidence grades:
   **A** manufacturer datasheet for the named product, **B** typical value for the product class (replace with the selected product's declared loss), **C** engineering allowance.

### Manufacturer datasheet values (grade A)
The built-in MCCB, DOL and star-delta templates use ABB published losses, with the page cited on every line of the statement:
- **MCCBs:** ABB Tmax XT (1SDC210099D0206), fixed-version W/pole × 3 (pp. 1/8–1/9). Plug-in / withdrawable versions dissipate more.
- **Contactors:** ABB AF09…AF370, W/pole at AC-3 Ie and coil holding power (1SBC100214C0201, ch. 3).
- **Manual motor starters:** ABB MS132 / MS165, W/pole at the top of the setting range (same catalogue, p. 2/29).
- **Selections:** ABB type-2 coordination tables at 400 V for DOL (p. 13/9) and star-delta (pp. 13/66–67).
- In star-delta run mode, KM1 and KM3 carry I/√3, so they are scaled on Ie·√3. The open star contactor KM2 counts as 0 W.

Overload relays (TF/TA), control auxiliaries, and VSD / soft-starter power stages remain grade B or C. If you edit a datasheet value in the app, that line is shown as grade C "user-edited". Existing saved projects keep their old device data until the library is re-applied to their tiers.

## Tests
- `node tests/physics.test.js` — regression tests for the physics engine, load-input modes and every built-in preset.
- `python verify_physics.py` — independent Python cross-check of the busbar and IEC TR 60890 formulas.
