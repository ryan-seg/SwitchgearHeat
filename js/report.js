/**
 * Configurable Report & Export Generator
 * Supports:
 * - Formatted Multi-Page HTML / Print PDF Report (with configurable sections, detail level, orientation & units)
 * - Structured Plain-Text / Email Summary (.txt)
 * - Markdown Engineering Calculation Note (.md)
 * - Standalone Self-Contained HTML Export (.html)
 * - CSV (Excel) & JSON & SVG Exports
 */

window.SGReport = (function () {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function fmtPower(watts, rcfg) {
    const w = Number(watts || 0);
    const dp = Number(rcfg.kwDecimals != null ? rcfg.kwDecimals : 3);
    const kwStr = (w / 1000).toFixed(dp) + ' kW';
    const wStr = w.toFixed(0) + ' W';
    if (rcfg.unitsMode === 'kw') return kwStr;
    if (rcfg.unitsMode === 'w') return wStr;
    return `${kwStr} (${wStr})`;
  }

  function scenarioLabelOf(id, allScenarios) {
    const found = allScenarios.find((s) => s.id === id);
    return found ? `${found.label} — ${found.subtitle}` : id;
  }

  function getFilteredScenarios(evalRes, allScenarios, rcfg) {
    if (rcfg.scenarioScope === 'active') {
      return allScenarios.filter((s) => s.id === evalRes.scenario);
    }
    return allScenarios;
  }

  function getFilteredDeviceRows(evalRes, rcfg) {
    if (rcfg.includeInactiveRows) return evalRes.deviceRows;
    return evalRes.deviceRows.filter((r) => r.isActive && r.role !== 'spacer');
  }

  function getCategoryRows(t) {
    const grand = Math.max(0.001, t.grandTotalW);
    return [
      { name: 'Main Horizontal Busbar (HBB)', w: t.totalHbbLossW },
      { name: 'Vertical Dropper Busbars (VBB)', w: t.totalVbbLossW },
      { name: 'Take-off Tails, Risers & Bolted Joints', w: t.totalTakeoffAndJointW },
      { name: 'Incomers & Bus-Section Couplers (ACB)', w: t.totalIncomerDevicesW },
      { name: 'Motor Starters & Variable Speed Drives', w: t.totalStarterDevicesW },
      { name: 'Outgoing Protective Feeders & Eaton HRC Fuses', w: t.totalFeederDevicesW },
      { name: 'Interconnector Device & Internal Cable', w: t.totalInterconnectorDeviceW + t.totalInterconnectorCableW },
      { name: 'Panel Auxiliaries (Meters, PSU, PLC, Lighting)', w: t.totalAuxW },
    ].map((row) => ({
      ...row,
      pct: (row.w / grand) * 100,
    }));
  }

  /**
   * Build configurable Formatted HTML Report (used in BOTH Live Preview and Print/PDF!)
   * idPrefix should be 'prev-' for on-screen preview and 'print-' for hidden print container
   * so SVG pattern/marker IDs never collide!
   */
  function buildPrintReportHTML(project, evalRes, allScenarios, idPrefix) {
    const rcfg = window.SGState.ensureReportConfig(project);
    const s = rcfg.sections;
    const px = idPrefix || 'print-';
    const bb = project.mainBusbar;
    const hr = evalRes.hbbRes;
    const t = evalRes.totals;
    const scenarios = getFilteredScenarios(evalRes, allScenarios, rcfg);
    const devRows = getFilteredDeviceRows(evalRes, rcfg);
    const catRows = getCategoryRows(t);
    const pb = rcfg.pageBreaks ? ' print-page-break' : '';
    const diagTheme = rcfg.diagramTheme === 'active' ? undefined : 'light';

    const sections = [];

    // 1. Title Block
    if (s.titleBlock) {
      sections.push(`
        <div class="print-header">
          <div>
            <h1>Switchgear Heat Loss Calculation Report</h1>
            <div><strong>${esc(project.meta.projectName)}</strong> · Ref: ${esc(project.meta.projectNumber)} · ${esc(project.meta.revision)}</div>
            <div>Basis: IEC 60439 / 61439 · ${project.config.voltageV} V ${project.config.frequencyHz} Hz ${project.config.poles} · Board RDF ${(project.config.diversityFactorRDF * 100).toFixed(0)}%</div>
          </div>
          <div style="text-align:right; font-size:10.5px;">
            <div><strong>Date:</strong> ${esc(project.meta.date)}</div>
            <div><strong>Engineer:</strong> ${esc(project.meta.engineer)}</div>
            <div><strong>Active Scenario:</strong> ${esc(scenarioLabelOf(evalRes.scenario, allScenarios))}</div>
          </div>
        </div>
      `);
    }

    let secNum = 0;
    const nextNum = () => {
      secNum += 1;
      return secNum;
    };

    // 2. Executive Summary
    if (s.execSummary) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. Executive Heat Output Summary</h2>
          <div class="rep-kpi-strip">
            <div class="rep-kpi">
              <div class="rk-lbl">Active Scenario Total</div>
              <div class="rk-val">${esc(fmtPower(t.grandTotalW, rcfg))}</div>
              ${rcfg.includeBtuHvac ? `<div class="rk-sub">${Math.round(t.btuPerHr).toLocaleString()} BTU/hr</div>` : ''}
            </div>
            <div class="rep-kpi">
              <div class="rk-lbl">Busbars &amp; Joints</div>
              <div class="rk-val">${esc(fmtPower(t.totalBusbarW, rcfg))}</div>
              <div class="rk-sub">${((t.totalBusbarW / Math.max(1, t.grandTotalW)) * 100).toFixed(1)}% of total</div>
            </div>
            <div class="rep-kpi">
              <div class="rk-lbl">Devices, Fuses &amp; Starters</div>
              <div class="rk-val">${esc(fmtPower(t.totalDevicesW, rcfg))}</div>
              <div class="rk-sub">${((t.totalDevicesW / Math.max(1, t.grandTotalW)) * 100).toFixed(1)}% of total</div>
            </div>
            <div class="rep-kpi">
              <div class="rk-lbl">Incomer Load / Peak HBB</div>
              <div class="rk-val">${Math.round(t.totalIncomerCurrentA)} A</div>
              <div class="rk-sub">Peak ${t.maxHbbWPerM.toFixed(1)} W/m</div>
            </div>
            ${
              rcfg.includeBtuHvac
                ? `<div class="rep-kpi">
                    <div class="rk-lbl">HVAC Cooling (+${project.config.hvacSafetyMarginPct}%)</div>
                    <div class="rk-val">${t.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW</div>
                    <div class="rk-sub">${Math.round(t.recommendedCoolingKW * 3412.14).toLocaleString()} BTU/hr</div>
                  </div>`
                : ''
            }
          </div>

          <table class="print-table" style="margin-top:8px;">
            <thead>
              <tr>
                <th>Operating Scenario</th>
                <th class="num">Total Loss</th>
                <th class="num">Busbars &amp; Joints</th>
                <th class="num">Devices &amp; Starters</th>
                <th class="num">Incomer Load (A)</th>
                <th class="num">Peak HBB (W/m)</th>
                ${rcfg.includeBtuHvac ? `<th class="num">HVAC Cooling (+${project.config.hvacSafetyMarginPct}%)</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${scenarios
                .map((sc) => {
                  const st = sc.result.totals;
                  const bold = sc.id === evalRes.scenario ? 'font-weight:700;background:#f8fafc;' : '';
                  return `<tr style="${bold}">
                    <td>${esc(sc.label)} — <span style="color:#475569">${esc(sc.subtitle)}</span></td>
                    <td class="num">${esc(fmtPower(st.grandTotalW, rcfg))}</td>
                    <td class="num">${esc(fmtPower(st.totalBusbarW, rcfg))}</td>
                    <td class="num">${esc(fmtPower(st.totalDevicesW, rcfg))}</td>
                    <td class="num">${st.totalIncomerCurrentA.toFixed(0)}</td>
                    <td class="num">${st.maxHbbWPerM.toFixed(1)}</td>
                    ${rcfg.includeBtuHvac ? `<td class="num">${st.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW</td>` : ''}
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `);
    }

    // 3. Category Breakdown
    if (s.categoryBreakdown) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. Heat Loss Breakdown by Category (${esc(evalRes.scenario.toUpperCase())})</h2>
          <table class="print-table">
            <thead>
              <tr>
                <th>Heat Source Category</th>
                <th class="num">Power Dissipation</th>
                <th class="num">Share (%)</th>
              </tr>
            </thead>
            <tbody>
              ${catRows
                .map(
                  (r) => `<tr>
                    <td>${esc(r.name)}</td>
                    <td class="num">${esc(fmtPower(r.w, rcfg))}</td>
                    <td class="num">${r.pct.toFixed(1)}%</td>
                  </tr>`
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;background:#f1f5f9;">
                <td>Grand Total</td>
                <td class="num">${esc(fmtPower(t.grandTotalW, rcfg))}</td>
                <td class="num">100.0%</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `);
    }

    // 4. Busbar Electrical & Thermal Basis + Optional Worked Steps
    if (s.busbarBasis || s.workedBusbarSteps) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. Main Busbar Electrical &amp; Thermal Basis (Joule's Law)</h2>
          <p class="rep-p">
            <strong>Main Horizontal Busbar (HBB):</strong> ${bb.barsPerPhase} × ${bb.widthMm} × ${bb.thicknessMm} mm
            (${hr.areaMm2} mm²/phase) ${esc(hr.material.name)} · Rated ${bb.ratedCurrentA} A · Cert: ${esc(bb.certRef)}.
            R<sub>DC,20°C</sub> = ${hr.rDc20_uOhmPerM.toFixed(2)} µΩ/m →
            R<sub>DC,${hr.tempC}°C</sub> = ${hr.rDcT_uOhmPerM.toFixed(2)} µΩ/m × k<sub>AC</sub> (${hr.kAcUsed.toFixed(3)}, ${hr.acFactorMode}) =
            <strong>R<sub>AC</sub> = ${hr.rAcT_uOhmPerM.toFixed(2)} µΩ/m</strong>.
            At rated ${bb.ratedCurrentA} A (3-phase): <strong>${evalRes.hbbRatedWPerM.toFixed(1)} W/m</strong>.
          </p>
          ${
            s.workedBusbarSteps
              ? `<div class="rep-worked-box">
                  <div><strong>Step 1 — Area per Phase:</strong> A = ${bb.barsPerPhase} × ${bb.widthMm} × ${bb.thicknessMm} = ${hr.areaMm2} mm²</div>
                  <div><strong>Step 2 — DC Resistance @ 20 °C:</strong> R_DC,20 = ρ₂₀ / A = ${hr.material.rho20} / ${hr.areaMm2} = ${hr.rDc20_uOhmPerM.toFixed(3)} µΩ/m</div>
                  <div><strong>Step 3 — Temperature Correction (${hr.tempC} °C):</strong> R_DC(${hr.tempC}°C) = ${hr.rDc20_uOhmPerM.toFixed(3)} × [1 + ${hr.material.alpha20} × (${hr.tempC} − 20)] = ${hr.rDcT_uOhmPerM.toFixed(3)} µΩ/m</div>
                  <div><strong>Step 4 — AC Skin/Proximity Factor (${project.config.frequencyHz} Hz):</strong> δ = ${hr.skinDepthMm.toFixed(2)} mm · Calc k_AC = 1 + y_s(${hr.ys.toFixed(3)}) + y_p(${hr.yp.toFixed(3)}) + y_e(${hr.ye.toFixed(3)}) = ${hr.kAcCalculated.toFixed(3)} · Active k_AC = <strong>${hr.kAcUsed.toFixed(3)}</strong> (${hr.acFactorMode})</div>
                  <div><strong>Step 5 — AC Resistance per Metre:</strong> R_AC = ${hr.rDcT_uOhmPerM.toFixed(3)} × ${hr.kAcUsed.toFixed(3)} = <strong>${hr.rAcT_uOhmPerM.toFixed(3)} µΩ/m</strong></div>
                  <div><strong>Step 6 — Rated 3-Phase Heat Loss per Metre:</strong> P/L = 3 × (${bb.ratedCurrentA})² × ${hr.rAcT_uOhmPerM.toFixed(3)}×10⁻⁶ = <strong>${evalRes.hbbRatedWPerM.toFixed(1)} W/m</strong></div>
                </div>`
              : ''
          }
        </div>
      `);
    }

    // 5. Single Line Diagram (SLD)
    if (s.sldDiagram) {
      const n = nextNum();
      const sldSvg = window.SGSLD.renderSLD(project, evalRes, null, 1.0, diagTheme, px);
      sections.push(`
        <div class="print-section${pb} print-diagram-block">
          <h2>${n}. Single Line Diagram (SLD)</h2>
          <div class="print-svg-wrap">${sldSvg}</div>
        </div>
      `);
    }

    // 6. General Arrangement (GA)
    if (s.gaDiagram) {
      const n = nextNum();
      const gaSvg = window.SGGA.renderGA(
        project,
        evalRes,
        null,
        { showHeatmap: rcfg.gaHeatmap, showDimensions: rcfg.gaDims, showBusbars: rcfg.gaBusbars },
        1.0,
        diagTheme,
        px
      );
      sections.push(`
        <div class="print-section${pb} print-diagram-block">
          <h2>${n}. General Arrangement (GA Front Elevation &amp; Take-Off Positions)</h2>
          <div class="print-svg-wrap">${gaSvg}</div>
        </div>
      `);
    }

    // 7. Column Summary
    if (s.columnSummary) {
      const n = nextNum();
      sections.push(`
        <div class="print-section${pb}">
          <h2>${n}. Column-by-Column Heat Summary</h2>
          <table class="print-table">
            <thead>
              <tr>
                <th>Column / Cubicle</th>
                <th class="num">Width (mm)</th>
                <th class="num">Net Load / Supply (A)</th>
                <th class="num">Devices &amp; Starters (W)</th>
                <th class="num">Vertical Dropper (W)</th>
                <th class="num">Takeoffs &amp; Cable (W)</th>
                <th class="num">Column Total</th>
              </tr>
            </thead>
            <tbody>
              ${evalRes.columns
                .map(
                  (cr) => `<tr>
                    <td><strong>${esc(cr.col.name)}</strong></td>
                    <td class="num">${cr.widthMm}</td>
                    <td class="num">${cr.hasIncomer && cr.colInterconnectorA > 0 ? 'Inc ' + cr.incomerSupplyA.toFixed(0) + ' / IC ' + cr.colInterconnectorA.toFixed(0) : cr.hasIncomer ? 'Incomer ' + cr.incomerSupplyA.toFixed(0) : cr.colTotalLoadA.toFixed(1)}</td>
                    <td class="num">${cr.colDevicesW.toFixed(1)}</td>
                    <td class="num">${cr.vbbTotalLossW.toFixed(1)}</td>
                    <td class="num">${(cr.colTakeoffW + cr.colCableW).toFixed(1)}</td>
                    <td class="num"><strong>${esc(fmtPower(cr.colTotalLossW, rcfg))}</strong></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `);
    }

    // 8. Horizontal Busbar Segment Schedule
    if (s.hbbSchedule) {
      const n = nextNum();
      sections.push(`
        <div class="print-section${s.columnSummary ? '' : pb}">
          <h2>${n}. Main Horizontal Busbar (HBB) Segment Losses</h2>
          <table class="print-table">
            <thead>
              <tr>
                <th>From Column</th>
                <th>To Column</th>
                <th class="num">Length (m)</th>
                <th class="num">Current (A)</th>
                <th class="num">Util (%)</th>
                <th class="num">3-Ph (W/m)</th>
                <th class="num">Busbar (W)</th>
                <th class="num">Splice Joint (W)</th>
                <th class="num">Total (W)</th>
              </tr>
            </thead>
            <tbody>
              ${evalRes.hbbSegments
                .map(
                  (seg) => `<tr>
                    <td>${esc(seg.fromColName)}</td>
                    <td>${esc(seg.toColName)}</td>
                    <td class="num">${seg.lengthM.toFixed(2)}</td>
                    <td class="num">${seg.direction === 'right' ? '→ ' : '← '}${seg.currentA.toFixed(1)}</td>
                    <td class="num">${seg.utilizationPct.toFixed(1)}%</td>
                    <td class="num">${seg.wPerMTotal.toFixed(1)}</td>
                    <td class="num">${seg.lossW.toFixed(1)}</td>
                    <td class="num">${seg.jointLossW.toFixed(1)}</td>
                    <td class="num"><strong>${seg.totalSegW.toFixed(1)}</strong></td>
                  </tr>`
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;background:#f1f5f9;">
                <td colspan="2">Total Horizontal Busbar</td>
                <td class="num">${t.totalHbbLenM.toFixed(2)}</td>
                <td class="num">Max ${t.maxHbbCurrentA.toFixed(0)}</td>
                <td></td>
                <td class="num">Max ${t.maxHbbWPerM.toFixed(1)}</td>
                <td class="num">${t.totalHbbLossW.toFixed(1)}</td>
                <td class="num">${evalRes.hbbSegments.reduce((a, b) => a + b.jointLossW, 0).toFixed(1)}</td>
                <td class="num">${(t.totalHbbLossW + evalRes.hbbSegments.reduce((a, b) => a + b.jointLossW, 0)).toFixed(1)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `);
    }

    // 9. Vertical Dropper Busbar Segment Schedule
    if (s.vbbSchedule) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. Vertical Dropper Busbar (VBB) Segment Losses</h2>
          <table class="print-table">
            <thead>
              <tr>
                <th>Column</th>
                <th>Span (From → To)</th>
                <th class="num">Take-off EL (mm)</th>
                <th class="num">Span (m)</th>
                <th class="num">Current (A)</th>
                <th class="num">Util (%)</th>
                <th class="num">3-Ph (W/m)</th>
                <th class="num">Loss (W)</th>
              </tr>
            </thead>
            <tbody>
              ${evalRes.vbbSegments
                .map(
                  (seg) => `<tr>
                    <td>${esc(seg.colName)}</td>
                    <td>${esc(seg.fromLabel)} → ${esc(seg.toLabel)}</td>
                    <td class="num">+${seg.takeoffElevationMm}</td>
                    <td class="num">${seg.lengthM.toFixed(2)}</td>
                    <td class="num">${seg.currentA.toFixed(1)}</td>
                    <td class="num">${seg.utilizationPct.toFixed(1)}%</td>
                    <td class="num">${seg.wPerMTotal.toFixed(1)}</td>
                    <td class="num"><strong>${seg.lossW.toFixed(1)}</strong></td>
                  </tr>`
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;background:#f1f5f9;">
                <td colspan="3">Total Vertical Droppers</td>
                <td class="num">${t.totalVbbLenM.toFixed(2)}</td>
                <td></td>
                <td></td>
                <td class="num">Max ${t.maxVbbWPerM.toFixed(1)}</td>
                <td class="num">${t.totalVbbLossW.toFixed(1)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `);
    }

    // 10. Protective Devices, Eaton HRC Fuses & Starters Schedule
    if (s.deviceSchedule) {
      const n = nextNum();
      sections.push(`
        <div class="print-section${pb}">
          <h2>${n}. Protective Devices, Eaton HRC Fuses &amp; Starters Schedule</h2>
          <table class="print-table">
            <thead>
              <tr>
                <th>Col</th>
                <th>Tag</th>
                <th>Description</th>
                <th>Category</th>
                <th>Status</th>
                <th class="num">In (A)</th>
                <th class="num">Iop (A)</th>
                <th class="num">(Iop/In)²</th>
                <th class="num">Fixed (W)</th>
                <th class="num">Var (W)</th>
                <th class="num">Takeoff/Cable (W)</th>
                <th class="num">Total (W)</th>
              </tr>
            </thead>
            <tbody>
              ${devRows
                .map((r) => {
                  const mainRow = `<tr>
                    <td>${esc(r.colName.split(' ')[0])}</td>
                    <td><strong>${esc(r.tag)}</strong></td>
                    <td>${esc(r.description)}</td>
                    <td>${esc(r.category)}</td>
                    <td>${esc(r.role === 'spacer' ? 'spare' : r.status)}</td>
                    <td class="num">${r.role === 'spacer' ? '—' : r.ratedCurrentA}</td>
                    <td class="num">${r.iOp.toFixed(1)}</td>
                    <td class="num">${r.role === 'spacer' ? '—' : (r.loadRatio * r.loadRatio).toFixed(2)}</td>
                    <td class="num">${r.fixedLossW.toFixed(1)}</td>
                    <td class="num">${r.varLossW.toFixed(1)}</td>
                    <td class="num">${(r.takeoffLossW + r.cableLossW).toFixed(1)}</td>
                    <td class="num"><strong>${r.totalRowW.toFixed(1)}</strong></td>
                  </tr>`;
                  if (!s.deviceSubComponents || !r.breakdown || r.breakdown.length <= 1) return mainRow;
                  const subRows = r.breakdown
                    .map(
                      (b) => `<tr style="color:#475569;font-size:9px;background:#f8fafc;">
                        <td></td>
                        <td>↳</td>
                        <td colspan="6">${esc(b.name)} (Rated Pn = ${b.ratedLossW} W, Fixed = ${b.fixedLossW} W)</td>
                        <td class="num">${b.fixedLossW.toFixed(1)}</td>
                        <td class="num">${(b.opLossW - b.fixedLossW).toFixed(1)}</td>
                        <td class="num">—</td>
                        <td class="num">${b.opLossW.toFixed(1)}</td>
                      </tr>`
                    )
                    .join('');
                  return mainRow + subRows;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr style="font-weight:700;background:#f1f5f9;">
                <td colspan="8">Total Shown Compartments</td>
                <td class="num">${devRows.reduce((a, b) => a + b.fixedLossW, 0).toFixed(1)}</td>
                <td class="num">${devRows.reduce((a, b) => a + b.varLossW, 0).toFixed(1)}</td>
                <td class="num">${devRows.reduce((a, b) => a + b.takeoffLossW + b.cableLossW, 0).toFixed(1)}</td>
                <td class="num">${devRows.reduce((a, b) => a + b.totalRowW, 0).toFixed(1)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `);
    }

    // 11. IEC 60890 Enclosure Advisory
    if (s.enclosureAdvisory) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. IEC 60890 Enclosure Surface Area &amp; Heat Flux Advisory</h2>
          <p class="rep-p">
            Overall Assembly: <strong>${evalRes.totalWidthMm} mm (W) × ${evalRes.panelHeightMm} mm (H) × ${project.config.panelDepthMm} mm (D)</strong> ·
            Installation: <strong>${project.config.installationType === 'wall_backed' ? 'Wall-Backed (Rear Blocked)' : 'Freestanding (All Faces Exposed)'}</strong> ·
            Effective Cooling Surface A<sub>e</sub> ≈ <strong>${t.effectiveAreaM2.toFixed(2)} m²</strong> ·
            Average Enclosure Heat Flux: <strong>${t.heatFluxWPerM2.toFixed(1)} W/m²</strong>.
            ${rcfg.includeBtuHvac ? `Recommended Switchroom Sensible Cooling (+${project.config.hvacSafetyMarginPct}% margin): <strong>${t.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW (${Math.round(t.recommendedCoolingKW * 3412.14).toLocaleString()} BTU/hr)</strong>.` : ''}
          </p>
        </div>
      `);
    }

    // 11.5 Switchroom Cooling, Airflow & Ventilation Verdict
    if (s.roomVentilation && project.room) {
      const n = nextNum();
      const rv = window.SGPhysics.calcRoomVentilation(project.room, t.grandTotalKW, project.config.hvacSafetyMarginPct);
      sections.push(`
        <div class="print-section">
          <h2>${n}. Switchroom Cooling, Airflow &amp; Ventilation Assessment</h2>
          <p class="rep-p">
            <strong>Verdict: ${esc(rv.verdictTitle)}</strong> — ${esc(rv.verdictDetail)}
          </p>
          <table class="print-table">
            <thead>
              <tr>
                <th>Room Size (L×W×H)</th>
                <th class="num">Volume (m³)</th>
                <th class="num">Design Heat (kW)</th>
                <th class="num">T_amb → T_max (ΔT)</th>
                <th class="num">Required Airflow</th>
                <th class="num">Air Change Rate</th>
                <th class="num">Natural Stack Cap.</th>
                <th class="num">Est. Natural Temp</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${rv.L} × ${rv.W} × ${rv.H} m</td>
                <td class="num">${rv.volumeM3.toFixed(1)}</td>
                <td class="num">${rv.designHeatKW.toFixed(2)}</td>
                <td class="num">${rv.tAmb}°C → ${rv.tMax}°C (${rv.deltaT.toFixed(1)} K)</td>
                <td class="num">${rv.reqFlowLs.toFixed(0)} L/s (${rv.reqFlowM3h.toFixed(0)} m³/h)</td>
                <td class="num"><strong>${rv.ach.toFixed(1)} ACH</strong></td>
                <td class="num">${rv.natCapacityKW.toFixed(2)} kW (${rv.natFlowM3h.toFixed(0)} m³/h)</td>
                <td class="num">${rv.estNatRoomTempC.toFixed(1)} °C</td>
              </tr>
            </tbody>
          </table>
        </div>
      `);
    }

    // 12. Methodology & Equations Appendix
    if (s.methodologyAppendix) {
      const n = nextNum();
      sections.push(`
        <div class="print-section">
          <h2>${n}. Calculation Methodology &amp; Governing Equations</h2>
          <ul class="rep-list">
            <li><strong>Busbar Direct Current Resistance:</strong> R<sub>DC</sub>(T) = (ρ<sub>20</sub> / (n · w · t)) × [1 + α<sub>20</sub> · (T<sub>op</sub> − 20)]</li>
            <li><strong>AC Conversion:</strong> R<sub>AC</sub>(T) = R<sub>DC</sub>(T) × k<sub>AC</sub>, using either Manual Factor S or calculated skin/proximity/eddy factor k<sub>AC</sub> = 1 + y<sub>s</sub> + y<sub>p</sub> + y<sub>e</sub>.</li>
            <li><strong>3-Phase Busbar Joule Loss:</strong> P<sub>seg</sub> = [3 · I² · R<sub>AC</sub> + (k<sub>N</sub> · I)² · R<sub>N,AC</sub>] · L<sub>seg</sub> + 3 · I² · R<sub>joint</sub>.</li>
            <li><strong>Protective Devices, HRC Fuses &amp; Starters (IEC TR 60890):</strong> P<sub>op</sub> = P<sub>fixed</sub> + P<sub>n</sub> · (I<sub>op</sub> / I<sub>n</sub>)² (with IGBT conduction/switching load curve for VSDs).</li>
            <li><strong>Motor Operating Current:</strong> I<sub>op</sub> = [P<sub>kW</sub> × 1000 / (√3 · V<sub>LL</sub> · cos φ · η)] × Duty Factor.</li>
            <li><strong>Diversity (IEC 61439-1):</strong> Board RDF (${(project.config.diversityFactorRDF * 100).toFixed(0)}%) applied when summing local circuits onto vertical/horizontal busbars; N-1 interconnector transfer applied at 100%.</li>
          </ul>
        </div>
      `);
    }

    // 13. Notes & Sign-Off Block
    if (s.signOffBlock) {
      sections.push(`
        <div class="print-section">
          ${rcfg.customNotes ? `<h2>Notes &amp; Design Assumptions</h2><p class="rep-p">${esc(rcfg.customNotes)}</p>` : ''}
          <table class="print-table" style="margin-top:10px;">
            <thead>
              <tr><th>Prepared By</th><th>Checked By</th><th>Approved By</th><th>Date</th><th>Revision</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>${esc(project.meta.engineer)}</td>
                <td>${esc(rcfg.checkedBy || '________________')}</td>
                <td>${esc(rcfg.approvedBy || '________________')}</td>
                <td>${esc(project.meta.date)}</td>
                <td>${esc(project.meta.revision)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `);
    }

    return sections.join('\n');
  }

  /**
   * Build Configurable Plain-Text or Markdown Report matching the exact same checkboxes!
   */
  function buildTextOrMarkdownReport(project, evalRes, allScenarios, isMarkdown) {
    const rcfg = window.SGState.ensureReportConfig(project);
    const s = rcfg.sections;
    const bb = project.mainBusbar;
    const hr = evalRes.hbbRes;
    const t = evalRes.totals;
    const scenarios = getFilteredScenarios(evalRes, allScenarios, rcfg);
    const devRows = getFilteredDeviceRows(evalRes, rcfg);
    const catRows = getCategoryRows(t);
    const out = [];

    const h1 = (txt) => (isMarkdown ? `# ${txt}\n` : `${'='.repeat(72)}\n${txt.toUpperCase()}\n${'='.repeat(72)}`);
    const h2 = (txt) => (isMarkdown ? `\n## ${txt}\n` : `\n--- ${txt} ---`);
    let secNum = 0;
    const nextNum = () => {
      secNum += 1;
      return secNum;
    };

    if (s.titleBlock) {
      out.push(h1('Switchgear Heat Loss Calculation Report'));
      out.push(`Project:         ${project.meta.projectName}`);
      out.push(`Reference / Rev: ${project.meta.projectNumber} (${project.meta.revision}) · Date: ${project.meta.date}`);
      out.push(`Engineer:        ${project.meta.engineer}`);
      out.push(`System Basis:    IEC 60439 / 61439 · ${project.config.voltageV}V ${project.config.frequencyHz}Hz ${project.config.poles} · RDF ${(project.config.diversityFactorRDF * 100).toFixed(0)}%`);
      out.push(`Active Scenario: ${scenarioLabelOf(evalRes.scenario, allScenarios)}`);
    }

    if (s.execSummary) {
      out.push(h2(`${nextNum()}. Executive Heat Output Summary`));
      out.push(`Total Heat Output (${evalRes.scenario}): ${fmtPower(t.grandTotalW, rcfg)}${rcfg.includeBtuHvac ? ` | ${Math.round(t.btuPerHr).toLocaleString()} BTU/hr` : ''}`);
      if (rcfg.includeBtuHvac) {
        out.push(`Recommended HVAC Cooling (+${project.config.hvacSafetyMarginPct}% margin): ${t.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW (${Math.round(t.recommendedCoolingKW * 3412.14).toLocaleString()} BTU/hr)`);
      }
      out.push('');
      if (isMarkdown) {
        out.push(`| Scenario | Total Loss | Busbars & Joints | Devices & Starters | Incomer (A) | Peak HBB (W/m) |${rcfg.includeBtuHvac ? ' HVAC Cooling |' : ''}`);
        out.push(`| --- | ---: | ---: | ---: | ---: | ---: |${rcfg.includeBtuHvac ? ' ---: |' : ''}`);
        scenarios.forEach((sc) => {
          const st = sc.result.totals;
          out.push(
            `| ${sc.label} | ${fmtPower(st.grandTotalW, rcfg)} | ${fmtPower(st.totalBusbarW, rcfg)} | ${fmtPower(st.totalDevicesW, rcfg)} | ${st.totalIncomerCurrentA.toFixed(0)} | ${st.maxHbbWPerM.toFixed(1)} |${rcfg.includeBtuHvac ? ` ${st.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW |` : ''}`
          );
        });
      } else {
        scenarios.forEach((sc) => {
          const st = sc.result.totals;
          out.push(
            `  * ${sc.label.padEnd(28)} : ${fmtPower(st.grandTotalW, rcfg)}  [Busbars: ${st.totalBusbarW.toFixed(0)}W | Devices: ${st.totalDevicesW.toFixed(0)}W | Incomer: ${st.totalIncomerCurrentA.toFixed(0)}A | Peak HBB: ${st.maxHbbWPerM.toFixed(1)} W/m${rcfg.includeBtuHvac ? ` | HVAC: ${st.recommendedCoolingKW.toFixed(rcfg.kwDecimals)} kW` : ''}]`
          );
        });
      }
    }

    if (s.categoryBreakdown) {
      out.push(h2(`${nextNum()}. Heat Loss Breakdown by Category`));
      if (isMarkdown) {
        out.push('| Category | Heat Loss | Share |');
        out.push('| --- | ---: | ---: |');
        catRows.forEach((r) => out.push(`| ${r.name} | ${fmtPower(r.w, rcfg)} | ${r.pct.toFixed(1)}% |`));
        out.push(`| **Grand Total** | **${fmtPower(t.grandTotalW, rcfg)}** | **100.0%** |`);
      } else {
        catRows.forEach((r) => out.push(`  - ${r.name.padEnd(48)} : ${fmtPower(r.w, rcfg).padStart(18)} (${r.pct.toFixed(1)}%)`));
        out.push(`  = ${'GRAND TOTAL'.padEnd(48)} : ${fmtPower(t.grandTotalW, rcfg).padStart(18)} (100.0%)`);
      }
    }

    if (s.busbarBasis || s.workedBusbarSteps) {
      out.push(h2(`${nextNum()}. Main Horizontal Busbar Physics (Joule's Law)`));
      out.push(`Construction: ${bb.barsPerPhase} x ${bb.widthMm} x ${bb.thicknessMm} mm (${hr.areaMm2} mm2/phase) ${hr.material.name} · Rated ${bb.ratedCurrentA} A`);
      out.push(`Cert Ref:     ${bb.certRef}`);
      out.push(`Resistance:   R_DC(20C) = ${hr.rDc20_uOhmPerM.toFixed(2)} uOhm/m -> R_DC(${hr.tempC}C) = ${hr.rDcT_uOhmPerM.toFixed(2)} uOhm/m x k_AC(${hr.kAcUsed.toFixed(3)}, ${hr.acFactorMode}) = R_AC ${hr.rAcT_uOhmPerM.toFixed(2)} uOhm/m`);
      out.push(`Rated Loss:   ${evalRes.hbbRatedWPerM.toFixed(1)} W/m (3-phase @ ${bb.ratedCurrentA} A)`);
      if (s.workedBusbarSteps) {
        out.push('');
        out.push(`  Step 1 (Area):        A = ${bb.barsPerPhase} * ${bb.widthMm} * ${bb.thicknessMm} = ${hr.areaMm2} mm2`);
        out.push(`  Step 2 (R_DC 20C):    ${hr.material.rho20} / ${hr.areaMm2} = ${hr.rDc20_uOhmPerM.toFixed(3)} uOhm/m`);
        out.push(`  Step 3 (Temp ${hr.tempC}C):    ${hr.rDc20_uOhmPerM.toFixed(3)} * [1 + ${hr.material.alpha20}*(${hr.tempC}-20)] = ${hr.rDcT_uOhmPerM.toFixed(3)} uOhm/m`);
        out.push(`  Step 4 (AC Factor):   delta = ${hr.skinDepthMm.toFixed(2)} mm | calc k_AC = 1 + ${hr.ys.toFixed(3)} + ${hr.yp.toFixed(3)} + ${hr.ye.toFixed(3)} = ${hr.kAcCalculated.toFixed(3)} | used = ${hr.kAcUsed.toFixed(3)}`);
        out.push(`  Step 5 (R_AC):        ${hr.rDcT_uOhmPerM.toFixed(3)} * ${hr.kAcUsed.toFixed(3)} = ${hr.rAcT_uOhmPerM.toFixed(3)} uOhm/m`);
      }
    }

    if (s.columnSummary) {
      out.push(h2(`${nextNum()}. Column-by-Column Heat Summary`));
      evalRes.columns.forEach((cr) => {
        out.push(
          `  - ${cr.col.name.padEnd(26)} (${cr.widthMm}mm) : ${fmtPower(cr.colTotalLossW, rcfg)} [Devices ${cr.colDevicesW.toFixed(0)}W | VBB ${cr.vbbTotalLossW.toFixed(0)}W | Takeoffs/Cable ${(cr.colTakeoffW + cr.colCableW).toFixed(0)}W]`
        );
      });
    }

    if (s.hbbSchedule) {
      out.push(h2(`${nextNum()}. Horizontal Busbar (HBB) Segments`));
      evalRes.hbbSegments.forEach((seg) => {
        out.push(
          `  - ${seg.fromColName} -> ${seg.toColName}: L=${seg.lengthM.toFixed(2)}m | I=${seg.currentA.toFixed(1)}A (${seg.utilizationPct.toFixed(1)}%) | ${seg.wPerMTotal.toFixed(1)} W/m | Busbar ${seg.lossW.toFixed(1)}W + Joint ${seg.jointLossW.toFixed(1)}W = ${seg.totalSegW.toFixed(1)} W`
        );
      });
    }

    if (s.vbbSchedule) {
      out.push(h2(`${nextNum()}. Vertical Dropper Busbar (VBB) Segments`));
      evalRes.vbbSegments.forEach((seg) => {
        out.push(
          `  - ${seg.colName} (${seg.fromLabel} -> ${seg.toLabel}, EL +${seg.takeoffElevationMm}mm): L=${seg.lengthM.toFixed(2)}m | I=${seg.currentA.toFixed(1)}A | ${seg.wPerMTotal.toFixed(1)} W/m | ${seg.lossW.toFixed(1)} W`
        );
      });
    }

    if (s.deviceSchedule) {
      out.push(h2(`${nextNum()}. Protective Devices, Eaton HRC Fuses & Starters`));
      devRows.forEach((r) => {
        out.push(
          `  - [${r.colName.split(' ')[0]}] ${r.tag} (${r.category}, ${r.status}): In=${r.ratedCurrentA}A, Iop=${r.iOp.toFixed(1)}A -> Fixed ${r.fixedLossW.toFixed(1)}W + Var ${r.varLossW.toFixed(1)}W + Takeoff/Cable ${(r.takeoffLossW + r.cableLossW).toFixed(1)}W = ${r.totalRowW.toFixed(1)} W`
        );
        if (s.deviceSubComponents && r.breakdown && r.breakdown.length > 1) {
          r.breakdown.forEach((b) => {
            out.push(`      -> ${b.name}: ${b.opLossW.toFixed(1)} W (Pn=${b.ratedLossW}W, Fix=${b.fixedLossW}W)`);
          });
        }
      });
    }

    if (s.enclosureAdvisory) {
      out.push(h2(`${nextNum()}. IEC 60890 Enclosure Surface & Heat Flux Advisory`));
      out.push(`Overall Size: ${evalRes.totalWidthMm}W x ${evalRes.panelHeightMm}H x ${project.config.panelDepthMm}D mm (${project.config.installationType})`);
      out.push(`Effective Area Ae: ${t.effectiveAreaM2.toFixed(2)} m2 | Avg Heat Flux: ${t.heatFluxWPerM2.toFixed(1)} W/m2`);
    }

    if (s.roomVentilation && project.room) {
      const rv = window.SGPhysics.calcRoomVentilation(project.room, t.grandTotalKW, project.config.hvacSafetyMarginPct);
      out.push(h2(`${nextNum()}. Switchroom Cooling, Airflow & Ventilation Assessment`));
      out.push(`Verdict:          ${rv.verdictTitle}`);
      out.push(`Room Dimensions:  ${rv.L} x ${rv.W} x ${rv.H} m (Volume = ${rv.volumeM3.toFixed(1)} m3, Floor = ${rv.floorAreaM2.toFixed(1)} m2)`);
      out.push(`Design Heat Load: ${rv.designHeatKW.toFixed(3)} kW (${Math.round(rv.designBtuHr).toLocaleString()} BTU/hr) | T_amb=${rv.tAmb}C -> T_max=${rv.tMax}C (dT=${rv.deltaT.toFixed(1)} K)`);
      out.push(`Required Airflow: ${rv.reqFlowM3s.toFixed(3)} m3/s | ${rv.reqFlowLs.toFixed(0)} L/s | ${rv.reqFlowM3h.toFixed(0)} m3/h | ${rv.reqFlowCfm.toFixed(0)} CFM | ${rv.ach.toFixed(2)} ACH`);
      out.push(`Natural Stack:    ${rv.natCapacityKW.toFixed(2)} kW capacity (${rv.natFlowM3h.toFixed(0)} m3/h via ${rv.louverAreaM2} m2 louvers @ ${rv.stackHeightM} m stack) | Est Room Temp = ${rv.estNatRoomTempC.toFixed(1)} C`);
    }

    if (s.methodologyAppendix) {
      out.push(h2(`${nextNum()}. Governing Equations`));
      out.push('  * R_DC(T) = (rho_20 / (n*w*t)) * [1 + alpha_20 * (T_op - 20)]');
      out.push('  * R_AC(T) = R_DC(T) * k_AC');
      out.push('  * P_busbar = 3 * I^2 * R_AC * L + 3 * I^2 * R_joint');
      out.push('  * P_device = P_fixed + P_n * (I_op / I_n)^2   [IEC TR 60890]');
    }

    if (s.signOffBlock) {
      out.push('');
      if (rcfg.customNotes) out.push(`Notes: ${rcfg.customNotes}`);
      out.push(`Prepared By: ${project.meta.engineer} | Checked By: ${rcfg.checkedBy || 'TBD'} | Approved By: ${rcfg.approvedBy || 'TBD'} | Date: ${project.meta.date}`);
    }

    return out.join('\n');
  }

  function exportStandaloneHTML(project, evalRes, allScenarios) {
    const rcfg = window.SGState.ensureReportConfig(project);
    const bodyHtml = buildPrintReportHTML(project, evalRes, allScenarios, 'exp-');
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(project.meta.projectName)} — Heat Loss Report</title>
<style>
  @page { size: A4 ${rcfg.orientation}; margin: 10mm 12mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; background: #fff; margin: 20px; font-size: 11px; line-height: 1.45; }
  .print-header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; display: flex; justify-content: space-between; }
  .print-header h1 { margin: 0 0 4px 0; font-size: 18px; }
  .print-section { margin-bottom: 16px; }
  .print-section.print-page-break { page-break-before: always; break-before: page; }
  .print-section h2 { font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin: 0 0 8px 0; page-break-after: avoid; }
  .rep-kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin-bottom: 8px; }
  .rep-kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 9px; background: #f8fafc; }
  .rk-lbl { font-size: 9px; text-transform: uppercase; color: #475569; font-weight: 700; }
  .rk-val { font-size: 13px; font-weight: 800; font-family: Consolas, monospace; color: #0f172a; margin-top: 2px; }
  .rk-sub { font-size: 9.5px; color: #475569; }
  .rep-p { margin: 0 0 6px 0; font-size: 10.5px; }
  .rep-worked-box { background: #f8fafc; border: 1px solid #cbd5e1; border-left: 3px solid #0284c7; padding: 8px 10px; font-family: Consolas, monospace; font-size: 10px; display: flex; flex-direction: column; gap: 3px; }
  .rep-list { margin: 0; padding-left: 18px; font-size: 10.5px; }
  .print-table { width: 100%; border-collapse: collapse; font-size: 9.8px; }
  .print-table th, .print-table td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  .print-table th { background: #f1f5f9; }
  .print-table td.num, .print-table th.num { text-align: right; font-family: Consolas, monospace; }
  .print-svg-wrap svg { width: 100%; height: auto; border: 1px solid #94a3b8; border-radius: 4px; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
    const slug = (project.meta.projectNumber || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
    downloadBlob(html, `${slug}_report_${evalRes.scenario}.html`, 'text/html;charset=utf-8');
  }

  function exportTextFile(content, ext, mime, project, evalRes) {
    const slug = (project.meta.projectNumber || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
    downloadBlob(content, `${slug}_calc_${evalRes.scenario}.${ext}`, mime);
  }

  function exportCSV(project, evalRes, allScenarios) {
    const lines = [];
    const pushRow = (arr) => lines.push(arr.map(csvCell).join(','));

    pushRow(['SWITCHGEAR HEAT LOSS CALCULATION REPORT']);
    pushRow(['Project', project.meta.projectName, 'Project No', project.meta.projectNumber]);
    pushRow(['Active Scenario', evalRes.scenario, 'Date', project.meta.date]);
    pushRow(['System', `${project.config.voltageV}V ${project.config.frequencyHz}Hz ${project.config.poles}`, 'RDF', project.config.diversityFactorRDF]);
    pushRow([]);

    pushRow(['=== SCENARIO SUMMARY ===']);
    pushRow(['Scenario', 'Total Heat Loss (kW)', 'Total Heat Loss (W)', 'Busbars (W)', 'Devices & Starters (W)', 'Interconn Cable (W)', 'Auxiliaries (W)', 'Incomer Current (A)', 'Peak HBB (W/m)', 'HVAC Cooling w/ Margin (kW)']);
    allScenarios.forEach((sc) => {
      const t = sc.result.totals;
      pushRow([
        sc.label,
        t.grandTotalKW.toFixed(3),
        t.grandTotalW.toFixed(1),
        t.totalBusbarW.toFixed(1),
        t.totalDevicesW.toFixed(1),
        t.totalInterconnectorCableW.toFixed(1),
        t.totalAuxW.toFixed(1),
        t.totalIncomerCurrentA.toFixed(1),
        t.maxHbbWPerM.toFixed(1),
        t.recommendedCoolingKW.toFixed(3),
      ]);
    });
    pushRow([]);

    const bb = project.mainBusbar;
    const hr = evalRes.hbbRes;
    pushRow(['=== MAIN HORIZONTAL BUSBAR PARAMETERS ===']);
    pushRow(['Construction', `${bb.barsPerPhase} x ${bb.widthMm} x ${bb.thicknessMm} mm (${hr.areaMm2} mm2)`, 'Cert Ref', bb.certRef]);
    pushRow(['Material', hr.material.name, 'Operating Temp (C)', hr.tempC]);
    pushRow(['R_DC 20C (uOhm/m)', hr.rDc20_uOhmPerM.toFixed(3), 'R_DC OpTemp (uOhm/m)', hr.rDcT_uOhmPerM.toFixed(3)]);
    pushRow(['AC Factor Mode', hr.acFactorMode, 'k_AC Used', hr.kAcUsed.toFixed(4)]);
    pushRow(['R_AC OpTemp (uOhm/m)', hr.rAcT_uOhmPerM.toFixed(3), 'Rated W/m (3-ph)', evalRes.hbbRatedWPerM.toFixed(2)]);
    pushRow([]);

    pushRow(['=== HORIZONTAL BUSBAR SEGMENTS ===']);
    pushRow(['From Column', 'To Column', 'Length (m)', 'Current (A)', 'Direction', 'Utilization (%)', 'Loss/m 3-Ph (W/m)', 'Busbar Loss (W)', 'Joint Loss (W)', 'Total Segment (W)']);
    evalRes.hbbSegments.forEach((s) => {
      pushRow([s.fromColName, s.toColName, s.lengthM.toFixed(3), s.currentA.toFixed(1), s.direction, s.utilizationPct.toFixed(1), s.wPerMTotal.toFixed(2), s.lossW.toFixed(2), s.jointLossW.toFixed(2), s.totalSegW.toFixed(2)]);
    });
    pushRow([]);

    pushRow(['=== VERTICAL BUSBAR DROPPER SEGMENTS ===']);
    pushRow(['Column', 'From', 'To Take-off', 'Take-off EL (mm)', 'Length (m)', 'Current (A)', 'Utilization (%)', 'Loss/m 3-Ph (W/m)', 'Segment Loss (W)']);
    evalRes.vbbSegments.forEach((s) => {
      pushRow([s.colName, s.fromLabel, s.toLabel, s.takeoffElevationMm, s.lengthM.toFixed(3), s.currentA.toFixed(1), s.utilizationPct.toFixed(1), s.wPerMTotal.toFixed(2), s.lossW.toFixed(2)]);
    });
    pushRow([]);

    pushRow(['=== PROTECTIVE DEVICES, HRC FUSES & STARTERS SCHEDULE ===']);
    pushRow(['Column', 'Tag', 'Description', 'Category', 'Role', 'Status', 'Active', 'Rated In (A)', 'Op Current Iop (A)', '(Iop/In)^2', 'Rated Pn (W)', 'Fixed Loss (W)', 'Var Loss (W)', 'Device Total (W)', 'Takeoff/Joint (W)', 'Cable Loss (W)', 'Row Total (W)']);
    evalRes.deviceRows.forEach((r) => {
      pushRow([r.colName, r.tag, r.description, r.category, r.role, r.status, r.isActive ? 'YES' : 'NO', r.ratedCurrentA, r.iOp.toFixed(1), (r.loadRatio * r.loadRatio).toFixed(3), r.ratedLossW.toFixed(1), r.fixedLossW.toFixed(1), r.varLossW.toFixed(1), r.deviceLossW.toFixed(1), r.takeoffLossW.toFixed(1), r.cableLossW.toFixed(1), r.totalRowW.toFixed(1)]);
    });

    if (project.room) {
      const rv = window.SGPhysics.calcRoomVentilation(project.room, evalRes.totals.grandTotalKW, project.config.hvacSafetyMarginPct);
      pushRow([]);
      pushRow(['=== SWITCHROOM COOLING, AIRFLOW & VENTILATION ASSESSMENT ===']);
      pushRow(['Dimensions (m)', `${rv.L} x ${rv.W} x ${rv.H}`, 'Volume (m3)', rv.volumeM3.toFixed(1), 'Design Heat (kW)', rv.designHeatKW.toFixed(3)]);
      pushRow(['Ambient Temp (C)', rv.tAmb, 'Max Room Temp (C)', rv.tMax, 'Allowable Rise dT (K)', rv.deltaT.toFixed(1)]);
      pushRow(['Required Airflow (L/s)', rv.reqFlowLs.toFixed(0), 'Required Airflow (m3/h)', rv.reqFlowM3h.toFixed(0), 'Air Change Rate (ACH)', rv.ach.toFixed(2)]);
      pushRow(['Natural Stack Cap (kW)', rv.natCapacityKW.toFixed(2), 'Est Natural Room Temp (C)', rv.estNatRoomTempC.toFixed(1), 'Verdict', rv.verdictTitle]);
    }

    const slug = (project.meta.projectNumber || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
    downloadBlob(lines.join('\r\n'), `${slug}_heat_loss_${evalRes.scenario}.csv`, 'text/csv;charset=utf-8');
  }

  function exportJSON(project) {
    const slug = (project.meta.projectNumber || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
    downloadBlob(JSON.stringify(project, null, 2), `${slug}_project.json`, 'application/json');
  }

  function exportSVG(svgElementId, filename) {
    const el = document.getElementById(svgElementId);
    if (!el) return;
    const serializer = new XMLSerializer();
    const source = '<?xml version="1.0" encoding="UTF-8"?>\n' + serializer.serializeToString(el);
    downloadBlob(source, filename, 'image/svg+xml;charset=utf-8');
  }

  /**
   * Build Formal Engineering Calculation Note (Section 6.1 / 6.2 / 6.3 / Appendix A)
   * Mirrors the user's narrative + worked-equation Word report format and updates dynamically
   * from either Detailed Mode or Simple Mode (IEC Realistic or Conservative 90°C Screening).
   */
  function buildEngineeringCalcNoteHTML(project, evalRes, allScenarios, simpleResult) {
    const isSimple = project.appMode === 'simple' && simpleResult;
    const sm = project.simpleMode || {};
    const isCons = isSimple && sm.calcBasis === 'conservative';
    const actSim = isSimple ? simpleResult.active : null;
    const activeProject = isSimple && simpleResult.tempProject ? simpleResult.tempProject : project;
    const activeEval = isSimple && simpleResult.tempEval ? simpleResult.tempEval : evalRes;
    const bb = activeProject.mainBusbar || project.mainBusbar;
    const hr = activeEval ? activeEval.hbbRes : evalRes.hbbRes;
    const t = activeEval ? activeEval.totals : evalRes.totals;
    const marginPct = Number(project.config.hvacSafetyMarginPct || 0);
    const marginMult = 1 + marginPct / 100;
    const scenLabel = scenarioLabelOf(project.activeScenario || evalRes.scenario, allScenarios);

    // Busbar physics for narrative (Conservative 90°C vs IEC configured temp)
    const busTempC = isCons ? 90 : (hr ? hr.tempC : bb.operatingTempC);
    const busMat = hr && hr.material ? hr.material : (window.SGPhysics.MATERIALS[bb.material] || window.SGPhysics.MATERIALS.cu_100);
    const alpha20 = Number(busMat.alpha20 != null ? busMat.alpha20 : 0.00393);
    const rho20_ohmMm2 = Number(busMat.rho20 != null ? busMat.rho20 : 0.017241);
    const rhoT_ohmMm2 = rho20_ohmMm2 * (1 + alpha20 * (busTempC - 20));
    const rhoT = rhoT_ohmMm2 * 1e-6; // Ohm*m
    const areaMm2 = hr ? hr.areaMm2 : bb.barsPerPhase * bb.widthMm * bb.thicknessMm;
    const rDcT_uOhm = isCons ? (rhoT_ohmMm2 / areaMm2) * 1e6 : (hr ? hr.rDcT_uOhmPerM : (rhoT_ohmMm2 / areaMm2) * 1e6);
    const kAcUsed = isCons ? Number(sm.manualSFactor || 1.2) : (hr ? hr.kAcUsed : 1.2);
    const rAcT_uOhm = isCons ? rDcT_uOhm * kAcUsed : (hr ? hr.rAcT_uOhmPerM : rDcT_uOhm * kAcUsed);

    // Busbar losses breakdown
    let hbbLossW = 0;
    let vbbLossW = 0;
    let jointsLossW = 0;
    let totalBusbarW = 0;
    let busbarMathBlock = '';

    if (isCons && actSim) {
      const iDesign = actSim.totalBoardA || 0;
      const wPerMPhase = iDesign * iDesign * (rAcT_uOhm * 1e-6);
      const wPerM3Ph = wPerMPhase * 3;
      const colCount = (sm.inputStyle === 'grid' && sm.tierGrid ? sm.tierGrid.length : sm.columnCount) || 5;
      const colW = Number(project.config.defaultColumnWidthMm || 800) / 1000;
      const hbbLenM = Math.max(1.2, colCount * colW);
      const vbbCols = Math.max(1, colCount - 1);
      const vbbLenEachM = 1.8;
      hbbLossW = wPerM3Ph * hbbLenM;
      vbbLossW = wPerM3Ph * vbbCols * vbbLenEachM;
      totalBusbarW = actSim.busbarW;
      busbarMathBlock = `
        <p>The heat dissipation is evaluated in <strong>Conservative Screening Mode (90&nbsp;°C)</strong> based on the diversified board load of <strong>${iDesign.toFixed(1)}&nbsp;A</strong> (RDF&nbsp;${(Number(sm.rdf || 0.9) * 100).toFixed(0)}%).</p>
        <div class="cn-eq">
          <div><em>Heat Loss = I²R</em></div>
          <div><em>P<sub>loss</sub> [Busbar] = ${iDesign.toFixed(1)}² × ${rAcT_uOhm.toFixed(2)}&nbsp;µΩ/m = ${wPerMPhase.toFixed(1)}&nbsp;W/m per phase</em></div>
          <div><em>3 Phases = ${wPerM3Ph.toFixed(1)}&nbsp;W/m</em></div>
          <div style="margin-top:6px;"><em>Horizontal = ${wPerM3Ph.toFixed(1)}&nbsp;W/m × ${hbbLenM.toFixed(2)}&nbsp;m = ${hbbLossW.toFixed(1)}&nbsp;W</em></div>
          <div><em>Vertical = ${wPerM3Ph.toFixed(1)}&nbsp;W/m × ${vbbCols} (# of feeder tiers) × ${vbbLenEachM.toFixed(1)}&nbsp;m = ${vbbLossW.toFixed(1)}&nbsp;W</em></div>
          <div><strong><em>Total Busbar ≈ ${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW (${totalBusbarW.toFixed(0)}&nbsp;W)</em></strong></div>
        </div>
      `;
    } else {
      hbbLossW = t.totalHbbLossW;
      vbbLossW = t.totalVbbLossW;
      jointsLossW = t.totalTakeoffAndJointW;
      totalBusbarW = t.totalBusbarW;
      const hbbSegSummary = (activeEval.hbbSegments || [])
        .filter((s) => s.currentA > 0.1)
        .map((s) => `${esc(s.fromColName)}→${esc(s.toColName)}: ${s.currentA.toFixed(0)}A × ${s.lengthM.toFixed(2)}m = ${s.lossW.toFixed(1)}W`)
        .join(' &nbsp;|&nbsp; ');
      busbarMathBlock = `
        <p>The busbar heat dissipation is calculated using <strong>IEC 60439 / 61439 tapered segment currents</strong> across each horizontal bay span and vertical dropper section (Board Total Incomer Load: <strong>${t.totalIncomerCurrentA.toFixed(1)}&nbsp;A</strong>, Peak HBB: <strong>${t.maxHbbCurrentA.toFixed(1)}&nbsp;A</strong> / <strong>${t.maxHbbWPerM.toFixed(1)}&nbsp;W/m</strong>).</p>
        <div class="cn-eq">
          <div><em>Heat Loss = ∑ (3 × I<sub>seg</sub>² × R<sub>ac</sub> × L<sub>seg</sub>)</em></div>
          <div><em>Horizontal Busbar (${t.totalHbbLenM.toFixed(2)}&nbsp;m total) = ${hbbLossW.toFixed(1)}&nbsp;W</em></div>
          <div><em>Vertical Droppers (${t.totalVbbLenM.toFixed(2)}&nbsp;m total) = ${vbbLossW.toFixed(1)}&nbsp;W</em></div>
          <div><em>Take-off Tails, Risers &amp; Bolted Joints = ${jointsLossW.toFixed(1)}&nbsp;W</em></div>
          <div><strong><em>Total Busbars &amp; Links = ${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW (${totalBusbarW.toFixed(1)}&nbsp;W)</em></strong></div>
        </div>
        ${hbbSegSummary ? `<p class="cn-note"><strong>Active HBB Span Breakdown:</strong> ${hbbSegSummary}</p>` : ''}
      `;
    }

    // Group active components cleanly for Section 6.1 Components list & Equation
    const activeRows = (activeEval.deviceRows || []).filter((r) => r.isActive && r.role !== 'spacer');
    const incomerGroups = [];
    const outgoingGroups = [];
    const starterGroups = [];
    const appendixMap = new Map();

    function addAppendixEntry(key, itemDesc, powerStr, modelStr) {
      if (!appendixMap.has(key)) {
        appendixMap.set(key, { itemDesc, powerStr, modelStr });
      }
    }

    // Group rows by (role bucket, templateId, poleCount, unitW)
    const devLib = activeProject.deviceLibrary || project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_LIBRARY || [];
    function findTemplate(tplId) {
      return devLib.find((x) => x.id === tplId) || null;
    }

    function isVsdRow(r) {
      const c = String(r.category || '').toLowerCase();
      const d = String(r.description || '').toLowerCase();
      return c.includes('vsd') || c.includes('drive') || d.includes('vsd');
    }
    function isStarterRow(r) {
      const c = String(r.category || '').toLowerCase();
      const d = String(r.description || '').toLowerCase();
      return isVsdRow(r) || c.includes('starter') || c.includes('motor') || d.includes('dol') || d.includes('soft starter') || d.includes('star-delta');
    }

    function groupDeviceRows(rows, bucket) {
      const map = new Map();
      rows.forEach((r) => {
        const tpl = findTemplate(r.templateId);
        const poles = r.poleCount || (r.phaseType === '1P' ? 1 : r.phaseType === '2P' ? 2 : 3);
        const phaseLbl = poles === 1 ? '1P' : poles === 2 ? '2P' : '3P';
        let unitW = r.deviceLossW;
        let calcNote = '';

        if (isCons) {
          if (isVsdRow(r)) {
            const kw = Number(r.motorKW || (tpl && tpl.defaultMotorKW) || 15);
            unitW = kw * 1000 * 0.06;
            calcNote = `6% of ${kw} kW VSD = ${unitW.toFixed(0)} W`;
          } else if (isStarterRow(r)) {
            const kw = Number(r.motorKW || (tpl && tpl.defaultMotorKW) || 15);
            unitW = kw * 1000 * 0.01;
            calcNote = `1% of ${kw} kW motor = ${unitW.toFixed(0)} W`;
          } else {
            const nativeP = (tpl && tpl.phaseType === '1P') ? 1 : (tpl && tpl.phaseType === '2P') ? 2 : 3;
            const pScale = poles / nativeP;
            unitW = Number(r.ratedLossW || 0) * pScale;
            calcNote = `100% rated (${phaseLbl}) = ${unitW.toFixed(1)} W`;
          }
        } else {
          calcNote = `at I_op = ${r.iOp.toFixed(1)} A (${phaseLbl}) = ${unitW.toFixed(1)} W`;
        }

        const modelName = (tpl && tpl.name) ? tpl.name : r.description;
        const mfr = (tpl && tpl.manufacturer) ? tpl.manufacturer : 'Manufacturer Data';
        const ref = (tpl && tpl.sourceRef) ? tpl.sourceRef : 'IEC TR 60890';

        // Populate Appendix A entry
        if (isVsdRow(r)) {
          addAppendixEntry(`vsd_${r.templateId}`, `Variable Speed Drive (${r.ratedCurrentA}A / ${r.motorKW || (tpl && tpl.defaultMotorKW) || ''}kW)`, isCons ? '6% of running power' : `${r.ratedLossW.toFixed(0)} W rated (IEC / IGBT)`, `${modelName} (${mfr})`);
        } else if (isStarterRow(r)) {
          addAppendixEntry(`st_${r.templateId}`, `Motor Starter — ${r.description}`, isCons ? '1% of kW Rating' : `${r.ratedLossW.toFixed(1)} W rated`, `${modelName} (${mfr})`);
        } else {
          const nativeP = (tpl && tpl.phaseType === '1P') ? 1 : (tpl && tpl.phaseType === '2P') ? 2 : 3;
          const perPhW = r.ratedLossW / nativeP;
          addAppendixEntry(
            `dev_${r.templateId}`,
            `${r.ratedCurrentA}A ${String(r.category || '').toLowerCase().includes('hrc') ? 'HRC Fuse / Switch' : String(r.category || 'Device')}`,
            nativeP === 3
              ? `${perPhW.toFixed(1)} W per phase = ${r.ratedLossW.toFixed(1)} W (3P)`
              : `${r.ratedLossW.toFixed(1)} W (${nativeP}P)`,
            `${modelName} (${mfr} · ${ref})`
          );
        }

        const key = `${r.templateId || r.description}|${phaseLbl}|${unitW.toFixed(1)}|${r.motorKW || 0}`;
        if (!map.has(key)) {
          map.set(key, {
            label: `${r.ratedCurrentA}A ${r.description} (${phaseLbl})`,
            shortLabel: isVsdRow(r) ? `VSD ${r.motorKW || (tpl && tpl.defaultMotorKW) || ''}kW` : isStarterRow(r) ? `DOL ${r.motorKW || (tpl && tpl.defaultMotorKW) || ''}kW` : `${r.ratedCurrentA}A ${r.category} (${phaseLbl})`,
            qty: 0,
            unitW,
            totalW: 0,
            calcNote,
          });
        }
        const g = map.get(key);
        g.qty += 1;
        g.totalW += unitW;
      });
      return Array.from(map.values());
    }

    const incRows = activeRows.filter((r) => r.role === 'incomer' || r.role === 'coupler' || r.role === 'interconnector');
    const stRows = activeRows.filter((r) => r.role !== 'incomer' && r.role !== 'coupler' && r.role !== 'interconnector' && isStarterRow(r));
    const outRows = activeRows.filter((r) => r.role !== 'incomer' && r.role !== 'coupler' && r.role !== 'interconnector' && !isStarterRow(r));

    incomerGroups.push(...groupDeviceRows(incRows, 'inc'));
    outgoingGroups.push(...groupDeviceRows(outRows, 'out'));
    starterGroups.push(...groupDeviceRows(stRows, 'st'));

    const allCompGroups = [...incomerGroups, ...outgoingGroups, ...starterGroups];
    const compTerms = allCompGroups.map((g) => `(${g.unitW.toFixed(1)}W × ${g.qty})`);
    const auxPanelW = isSimple ? (actSim.auxW || 0) : t.totalAuxW;
    if (auxPanelW > 0.1) compTerms.push(`(${auxPanelW.toFixed(0)}W Aux)`);

    const totalCompW = isSimple ? (actSim.devicesW + auxPanelW) : (t.totalDevicesW + t.totalInterconnectorCableW + t.totalAuxW);
    const swgBaseKW = isSimple ? actSim.totalKW : t.grandTotalKW;
    const swgDesignKW = swgBaseKW * marginMult;

    // Section 6.2: Distribution Fuseboards & Switchroom Transformers
    const rv = window.SGPhysics.calcRoomVentilation(project.room || {}, swgBaseKW, marginPct);
    const auxItems = rv.auxEquipItems || [];
    auxItems.forEach((it) => {
      if (it.type === 'transformer') {
        const effVal = Number(it.efficiencyPct != null ? it.efficiencyPct : (it.effPct != null ? it.effPct : 96));
        addAppendixEntry('aux_tx', 'Switchroom Transformer', `Assume ${effVal.toFixed(1)}% efficiency, hence losses of ${(100 - effVal).toFixed(1)}%`, it.name);
      } else {
        addAppendixEntry(`aux_db_${it.wPerFuse}`, `Distribution Fuseboard Fuse Link`, `${Number(it.wPerFuse || 0).toFixed(1)} W per fuse link`, `${it.name} (Appendix A)`);
      }
    });

    const sec62Html = auxItems.length
      ? `
        <p>The switchroom includes the following additional distribution fuseboards and/or transformers:</p>
        <ul class="cn-list">
          ${auxItems.map((it) => `<li>${it.qty} No. ${esc(it.name)}</li>`).join('')}
        </ul>
        ${auxItems
          .map((it, idx) => {
            if (it.type === 'transformer') {
              const effVal = Number(it.efficiencyPct != null ? it.efficiencyPct : (it.effPct != null ? it.effPct : 96));
              const lossPct = Math.max(0, 100 - effVal);
              const loadKva = Number(it.kva || 0) * (Number(it.loadPct != null ? it.loadPct : 80) / 100);
              return `
                <h4>6.2.${idx + 1} &nbsp; ${esc(it.name)}</h4>
                <p>Based on ${it.qty} × ${it.kva}&nbsp;kVA rated transformer operating at ${it.loadPct}% load (${loadKva.toFixed(1)}&nbsp;kVA) with ${effVal.toFixed(1)}% efficiency (${lossPct.toFixed(1)}% thermal loss [Appendix A]):</p>
                <div class="cn-eq"><strong>${it.qty > 1 ? `${it.qty} × ` : ''}${loadKva.toFixed(1)}&nbsp;kVA × ${lossPct.toFixed(1)}% = ${it.totalW.toFixed(1)}&nbsp;W (${(it.totalW / 1000).toFixed(3)}&nbsp;kW)</strong></div>
              `;
            }
            const totalFuses = Number(it.ways || 0) * Number(it.polesPerWay || 3);
            const lf = Number(it.loadFactor || 1);
            return `
              <h4>6.2.${idx + 1} &nbsp; ${esc(it.name)}</h4>
              <p>Using typical power dissipation values for fuses, the fuseboard has a total of ${it.ways} ways × ${it.polesPerWay} poles = <strong>${totalFuses} fuse links</strong> with typical losses of <strong>${Number(it.wPerFuse || 0).toFixed(1)}&nbsp;W/fuse</strong> [Appendix A]${lf < 0.999 ? ` and load factor ${(lf * 100).toFixed(0)}% (×${(lf * lf).toFixed(2)})` : ''}:</p>
              <div class="cn-eq"><strong>${it.qty > 1 ? `${it.qty} × ` : ''}${totalFuses} × ${Number(it.wPerFuse || 0).toFixed(1)}&nbsp;W${lf < 0.999 ? ` × ${lf.toFixed(2)}²` : ''} = ${it.totalW.toFixed(1)}&nbsp;W</strong></div>
            `;
          })
          .join('')}
        <p style="margin-top:8px;"><strong>Total Additional Switchroom Equipment Heat Loss: ${(rv.auxEquipKW * 1000).toFixed(1)}&nbsp;W (${rv.auxEquipKW.toFixed(3)}&nbsp;kW)</strong></p>
      `
      : `<p class="cn-note">No additional Distribution Fuseboards or Transformers are currently added. You can add them under <em>Switchroom Cooling &amp; Airflow → Additional Switchroom Equipment</em> and they will automatically appear here as Sections 6.2.1, 6.2.2, etc.</p>`;

    return `
      <div class="calc-note-doc">
        <div class="cn-doc-header">
          <div>
            <div class="cn-doc-kicker">ELECTRICAL HEAT DISSIPATION &amp; SWITCHROOM COOLING CALCULATION</div>
            <h1 class="cn-doc-title">${esc(project.meta.projectName)}</h1>
          </div>
          <table class="cn-meta-table">
            <tr><td><strong>Doc Ref:</strong></td><td>${esc(project.meta.projectNumber)}</td><td><strong>Rev:</strong></td><td>${esc(project.meta.revision)}</td></tr>
            <tr><td><strong>Engineer:</strong></td><td>${esc(project.meta.engineer)}</td><td><strong>Date:</strong></td><td>${esc(project.meta.date)}</td></tr>
            <tr><td><strong>Scenario:</strong></td><td colspan="3">${esc(scenLabel)} · ${isCons ? 'Simple Conservative Screening (90°C)' : isSimple ? 'Simple Mode (IEC Realistic Tapered)' : 'Detailed Mode (IEC 60439 / 61439)'}</td></tr>
          </table>
        </div>

        <h2>6.1 &nbsp; ${esc(project.meta.projectName)}</h2>
        <p>The switchboard heat dissipation is based upon the busbar construction, protective device/fuse selections, and motor loads defined in the Single Line Diagram (${project.config.voltageV}&nbsp;V, ${project.config.frequencyHz}&nbsp;Hz, ${project.config.poles}, Board RDF&nbsp;${(project.config.diversityFactorRDF * 100).toFixed(0)}%).</p>
        <p>Heat dissipation from the switchboard has been estimated via the following fundamental Joule heating formula:</p>

        <div class="cn-eq"><strong><em>P<sub>loss</sub> = I²R</em></strong></div>

        <p>Where:</p>
        <table class="cn-table cn-where-table">
          <tbody>
            <tr><td style="width:90px;"><em>P<sub>loss</sub></em></td><td>Power lost as heat in conductors and resistive contacts due to electrical resistance (W)</td></tr>
            <tr><td><em>I</em></td><td>Electrical operating current flowing through the conductor or device (A)</td></tr>
            <tr><td><em>R</em></td><td>Electrical AC resistance of the conductor(s) and/or interconnection(s) (Ω)</td></tr>
          </tbody>
        </table>

        <p>Total thermal dissipation of the switchboard comprises:</p>
        <ol class="cn-list">
          <li><strong>Main busbar and copper links</strong> — calculated from conductor AC resistance and segment currents.</li>
          <li><strong>Components</strong> — taken from manufacturer's datasheet dissipation values (<strong>Appendix A</strong>):
            <ol type="a" class="cn-sublist">
              <li>Incomer Fuse / Circuit Breaker</li>
              <li>Outgoing Fuses / Feeders (scaled by 1P / 2P / 3P pole count)</li>
              <li>Motor Starters &amp; Variable Speed Drives (VSDs)</li>
            </ol>
          </li>
        </ol>

        <h3>Busbar</h3>
        <p>The main horizontal busbar is specified as a <strong>${bb.ratedCurrentA}A ${esc(busMat.name)}</strong> busbar with a construction of <strong>${bb.barsPerPhase} × ${bb.widthMm} × ${bb.thicknessMm}&nbsp;mm (${areaMm2}&nbsp;mm²) per phase</strong> (${esc(bb.certRef || 'IEC 61439')}). Resistance of the busbar is calculated at an operating temperature of <strong>${busTempC}&nbsp;°C</strong>:</p>

        <div class="cn-eq">
          <div><em>Resistance [dc] = Resistivity × (Length / Area)</em></div>
          <div><em>Resistance [dc] = ${(rhoT * 1e8).toFixed(2)} × 10<sup>−8</sup> (@ ${busTempC}°C) × (1 / (${areaMm2} × 10<sup>−6</sup>))</em></div>
          <div><strong><em>Resistance [dc] = ${rDcT_uOhm.toFixed(2)}&nbsp;µΩ/m</em></strong></div>
        </div>

        <p class="cn-note">Note: A combined skin and proximity factor of <strong>S = ${kAcUsed.toFixed(2)}</strong> (${((kAcUsed - 1) * 100).toFixed(0)}% additional AC losses) has been adopted to convert DC resistance to AC resistance at ${project.config.frequencyHz}&nbsp;Hz.</p>

        <div class="cn-eq">
          <div><strong><em>Resistance [ac] = ${kAcUsed.toFixed(2)} × ${rDcT_uOhm.toFixed(2)}&nbsp;µΩ/m = ${rAcT_uOhm.toFixed(2)}&nbsp;µΩ/m</em></strong></div>
        </div>

        ${busbarMathBlock}

        <h3>Components — Refer to Appendix A for Typical Power Dissipation Values</h3>
        <div class="cn-comp-block">
          <div class="cn-comp-head">Incomer / Coupler</div>
          ${incomerGroups.length ? incomerGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}

          <div class="cn-comp-head">Outgoing Fuses &amp; Feeders</div>
          ${outgoingGroups.length ? outgoingGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}

          <div class="cn-comp-head">Motor Starters &amp; Variable Speed Drives</div>
          ${starterGroups.length ? starterGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}
        </div>

        <h3>Calculation</h3>
        <p>Switchboard Heat Loss = Busbars + (Incomer + Outgoing Devices + Motor Starters${auxPanelW > 0.1 ? ' + Auxiliaries' : ''}) × Margin / Future Capacity [${marginPct}%]:</p>
        <div class="cn-eq cn-eq-final">
          <div><em>P<sub>loss</sub> [Switchboard Base] = ${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW + (${compTerms.length ? compTerms.join(' + ') : '0 W'}) = <strong>${swgBaseKW.toFixed(3)}&nbsp;kW</strong></em></div>
          <div style="margin-top:4px;"><em>P<sub>loss</sub> [Switchboard Design (+${marginPct}% Margin)] = ${swgBaseKW.toFixed(3)}&nbsp;kW × ${marginMult.toFixed(2)} = <strong>${swgDesignKW.toFixed(3)}&nbsp;kW</strong></em></div>
        </div>

        <h2>6.2 &nbsp; Distribution Fuseboards &amp; Additional Switchroom Equipment</h2>
        ${sec62Html}

        <h2>6.3 &nbsp; Switchroom Cooling, Airflow &amp; Ventilation Assessment</h2>
        <p>Combining the switchboard design heat load (<strong>${swgDesignKW.toFixed(3)}&nbsp;kW</strong>), additional distribution fuseboards &amp; transformers (<strong>${rv.auxEquipKW.toFixed(3)}&nbsp;kW</strong>), and other sensible room gains (<strong>${rv.otherHeatKW.toFixed(2)}&nbsp;kW</strong>) gives a total room cooling load of <strong>Q<sub>design</sub> = ${rv.designHeatKW.toFixed(3)}&nbsp;kW</strong> (${Math.round(rv.designHeatKW * 3412.14).toLocaleString()}&nbsp;BTU/hr).</p>
        <div class="cn-eq">
          <div><em>Room Volume = ${rv.L}&nbsp;m × ${rv.W}&nbsp;m × ${rv.H}&nbsp;m = ${rv.volumeM3.toFixed(1)}&nbsp;m³ &nbsp;·&nbsp; ΔT = ${rv.tMax}°C − ${rv.tAmb}°C = ${rv.deltaT.toFixed(1)}&nbsp;K</em></div>
          <div><em>V̇<sub>req</sub> = Q<sub>design</sub> / (ρ · c<sub>p</sub> · ΔT) = ${rv.designHeatKW.toFixed(3)} / (${rv.rhoAir.toFixed(3)} × 1.005 × ${rv.deltaT.toFixed(1)}) = <strong>${rv.reqFlowLs.toFixed(0)}&nbsp;L/s (${rv.reqFlowM3h.toFixed(0)}&nbsp;m³/h · ${rv.ach.toFixed(2)}&nbsp;ACH)</strong></em></div>
          <div><em>Natural Stack Capacity (CIBSE AM10, A<sub>louver</sub> = ${rv.louverAreaM2.toFixed(2)}&nbsp;m², H<sub>stack</sub> = ${rv.stackHeightM}&nbsp;m): <strong>${rv.natCapacityKW.toFixed(2)}&nbsp;kW</strong> (Est. Temp ${rv.estNatRoomTempC.toFixed(1)}°C)</em></div>
        </div>
        <p><strong>Ventilation Verdict:</strong> ${esc(rv.verdictTitle)} — ${esc(rv.verdictDetail)}</p>

        <div class="cn-page-break"></div>
        <h2>Appendices</h2>
        <h3>Appendix A — Typical Power Dissipation (Watts) of Electrical Equipment</h3>
        <table class="cn-table">
          <thead>
            <tr>
              <th style="width:32%;">Item description</th>
              <th style="width:34%;">Power dissipation (W)</th>
              <th style="width:34%;">Based on model / Reference</th>
            </tr>
          </thead>
          <tbody>
            ${Array.from(appendixMap.values())
              .map(
                (row) => `
              <tr>
                <td>${esc(row.itemDesc)}</td>
                <td>${esc(row.powerStr)}</td>
                <td>${esc(row.modelStr)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function exportWordCalcNote(project, evalRes, allScenarios, simpleResult) {
    const bodyHtml = buildEngineeringCalcNoteHTML(project, evalRes, allScenarios, simpleResult);
    const wordHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(project.meta.projectName)} — Heat Dissipation Calculation</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
  @page { size: A4 portrait; margin: 20mm 18mm; }
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 10.5pt; color: #111827; line-height: 1.45; }
  h1.cn-doc-title { font-size: 15pt; margin: 2px 0 6px; color: #0f172a; }
  .cn-doc-kicker { font-size: 8.5pt; font-weight: bold; color: #1d4ed8; letter-spacing: 0.5px; }
  .cn-doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; }
  h2 { font-size: 12.5pt; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin: 16px 0 8px; }
  h3 { font-size: 11pt; color: #1e293b; margin: 12px 0 5px; }
  h4 { font-size: 10.5pt; color: #1e293b; margin: 10px 0 4px; }
  p { margin: 5px 0; }
  .cn-note { font-size: 9.5pt; color: #334155; }
  .cn-eq { text-align: center; margin: 10px 14px; padding: 8px 12px; background: #f8fafc; border-left: 3px solid #1d4ed8; font-family: Cambria, Georgia, serif; font-size: 10.5pt; }
  .cn-eq-final { border: 1px solid #94a3b8; border-left: 4px solid #0f172a; background: #f1f5f9; }
  .cn-table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.5pt; }
  .cn-table th, .cn-table td { border: 1px solid #475569; padding: 5px 8px; text-align: left; vertical-align: top; }
  .cn-table th { background: #e2e8f0; font-weight: bold; }
  .cn-meta-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 9pt; }
  .cn-meta-table td { border: 1px solid #cbd5e1; padding: 3px 6px; }
  .cn-where-table { width: 85%; margin-left: 16px; }
  .cn-list { margin: 4px 0 8px 22px; }
  .cn-sublist { margin: 3px 0 3px 20px; }
  .cn-comp-block { margin: 6px 0 10px 8px; font-size: 10pt; }
  .cn-comp-head { font-weight: bold; text-decoration: underline; margin-top: 8px; margin-bottom: 2px; }
  .cn-page-break { page-break-before: always; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
    const slug = (project.meta.projectNumber || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
    downloadBlob('\ufeff' + wordHtml, `${slug}_Heat_Loss_Calc_Note.doc`, 'application/msword;charset=utf-8');
  }

  return {
    exportCSV,
    exportJSON,
    exportSVG,
    exportStandaloneHTML,
    exportTextFile,
    exportWordCalcNote,
    buildPrintReportHTML,
    buildEngineeringCalcNoteHTML,
    buildTextOrMarkdownReport,
  };
})();
