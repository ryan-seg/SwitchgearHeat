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
   * Build Formal Engineering Calculation Note (Section 6.1 / 6.2 / 6.3 / Appendix A & Appendix B)
   * Every single calculated value is backed by its governing equation and substituted step-by-step arithmetic.
   * Updates dynamically from Detailed Mode or Simple Mode (IEC Realistic or Conservative 90°C Screening).
   */
  function buildEngineeringCalcNoteHTML(project, evalRes, allScenarios, simpleResult) {
    const isSimple = project.appMode === 'simple' && simpleResult;
    const sm = project.simpleMode || {};
    const isCons = isSimple && sm.calcBasis === 'conservative';
    const actSim = isSimple ? simpleResult.active : null;
    const activeProject = isSimple && simpleResult.tempProject ? simpleResult.tempProject : project;
    const activeEval = isSimple && simpleResult.tempEval ? simpleResult.tempEval : evalRes;
    const cfg = activeProject.config || project.config;
    const bb = activeProject.mainBusbar || project.mainBusbar;
    const hr = activeEval ? activeEval.hbbRes : evalRes.hbbRes;
    const t = activeEval ? activeEval.totals : evalRes.totals;
    const marginPct = Number(project.config.hvacSafetyMarginPct || 0);
    const marginMult = 1 + marginPct / 100;
    const scenLabel = scenarioLabelOf(project.activeScenario || evalRes.scenario, allScenarios);
    const voltageLL = Number(cfg.voltageV || 400);
    const voltagePh = voltageLL / Math.sqrt(3);
    const boardRdf = Number(cfg.diversityFactorRDF || 0.9);
    const jointR_uOhm = Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : (cfg.boltedJointResistanceMicroOhm != null ? cfg.boltedJointResistanceMicroOhm : 5));

    // Busbar physics for narrative (Conservative 90°C vs IEC configured temp)
    const busTempC = isCons ? 90 : (hr ? hr.tempC : bb.operatingTempC);
    const busMat = hr && hr.material ? hr.material : (window.SGPhysics.MATERIALS[bb.material] || window.SGPhysics.MATERIALS.cu_100);
    const alpha20 = Number(busMat.alpha20 != null ? busMat.alpha20 : 0.00393);
    const rho20_ohmMm2 = Number(busMat.rho20 != null ? busMat.rho20 : 0.017241);
    const tempFactor = 1 + alpha20 * (busTempC - 20);
    const rhoT_ohmMm2 = rho20_ohmMm2 * tempFactor;
    const rhoT = rhoT_ohmMm2 * 1e-6; // Ohm*m
    const areaMm2 = hr ? hr.areaMm2 : bb.barsPerPhase * bb.widthMm * bb.thicknessMm;
    const rDc20_uOhm = (rho20_ohmMm2 / areaMm2) * 1e6;
    const rDcT_uOhm = isCons ? (rhoT_ohmMm2 / areaMm2) * 1e6 : (hr ? hr.rDcT_uOhmPerM : (rhoT_ohmMm2 / areaMm2) * 1e6);
    const kAcUsed = isCons ? Number(sm.manualSFactor || 1.2) : (hr ? hr.kAcUsed : 1.2);
    const rAcT_uOhm = isCons ? rDcT_uOhm * kAcUsed : (hr ? hr.rAcT_uOhmPerM : rDcT_uOhm * kAcUsed);

    // Busbar Step 5 & 6 (HBB & VBB Detailed Breakdown)
    let hbbLossW = 0;
    let hbbJointW = 0;
    let vbbLossW = 0;
    let takeoffOnlyW = 0;
    let jointsLossW = 0;
    let totalBusbarW = 0;
    let busbarMathBlock = '';

    const activeHbbSegs = (activeEval.hbbSegments || []).filter((s) => s.currentA > 0.05 || s.totalSegW > 0.05);
    const activeVbbSegs = (activeEval.vbbSegments || []).filter((s) => s.currentA > 0.05 || s.lossW > 0.05);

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
        <h4>Step 5 — Busbar Power Dissipation (Conservative Screening Mode @ 90&nbsp;°C)</h4>
        <p>In Conservative Screening Mode, the full diversified board current <strong>I<sub>design</sub> = ${iDesign.toFixed(1)}&nbsp;A</strong> (Board RDF&nbsp;${(Number(sm.rdf || 0.9) * 100).toFixed(0)}%) is applied uniformly across the full horizontal busbar length (<strong>${colCount} columns × ${colW.toFixed(2)}&nbsp;m = ${hbbLenM.toFixed(2)}&nbsp;m</strong>) and all <strong>${vbbCols}</strong> vertical feeder droppers (<strong>${vbbLenEachM.toFixed(1)}&nbsp;m</strong> each) without current tapering:</p>
        <div class="cn-eq">
          <div><em>P<sub>phase/m</sub> = I<sub>design</sub>² × R<sub>ac</sub> = ${iDesign.toFixed(1)}² × ${rAcT_uOhm.toFixed(2)} × 10<sup>−6</sup> = <strong>${wPerMPhase.toFixed(2)}&nbsp;W/m per phase</strong></em></div>
          <div><em>P<sub>3-phase/m</sub> = 3 × ${wPerMPhase.toFixed(2)} = <strong>${wPerM3Ph.toFixed(2)}&nbsp;W/m</strong></em></div>
          <div style="margin-top:6px;"><em>Horizontal Busbar = ${wPerM3Ph.toFixed(2)}&nbsp;W/m × ${hbbLenM.toFixed(2)}&nbsp;m = <strong>${hbbLossW.toFixed(1)}&nbsp;W</strong></em></div>
          <div><em>Vertical Busbars = ${wPerM3Ph.toFixed(2)}&nbsp;W/m × ${vbbCols} droppers × ${vbbLenEachM.toFixed(1)}&nbsp;m = <strong>${vbbLossW.toFixed(1)}&nbsp;W</strong></em></div>
          <div><strong><em>Total Busbar Heat Loss = ${hbbLossW.toFixed(1)} + ${vbbLossW.toFixed(1)} = ${totalBusbarW.toFixed(1)}&nbsp;W (${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW)</em></strong></div>
        </div>
      `;
    } else {
      hbbLossW = t.totalHbbLossW;
      hbbJointW = activeHbbSegs.reduce((sum, s) => sum + (s.jointLossW || 0), 0);
      vbbLossW = t.totalVbbLossW;
      jointsLossW = t.totalTakeoffAndJointW;
      takeoffOnlyW = Math.max(0, jointsLossW - hbbJointW);
      totalBusbarW = t.totalBusbarW;

      const hbbRowsHtml = activeHbbSegs.length
        ? activeHbbSegs
            .map((s) => {
              const dirSym = s.direction === 'right' ? '→' : '←';
              return `
              <tr>
                <td>${esc(s.fromColName)} ${dirSym} ${esc(s.toColName)}</td>
                <td class="num">${s.lengthM.toFixed(2)}</td>
                <td class="num">${s.currentA.toFixed(1)}</td>
                <td><code>3 × ${s.currentA.toFixed(1)}² × ${rAcT_uOhm.toFixed(2)}×10⁻⁶ × ${s.lengthM.toFixed(2)}</code></td>
                <td class="num">${s.lossW.toFixed(1)}</td>
                <td class="num">${(s.jointLossW || 0).toFixed(1)}</td>
                <td class="num"><strong>${s.totalSegW.toFixed(1)}</strong></td>
              </tr>`;
            })
            .join('')
        : `<tr><td colspan="7" class="cn-note">No active horizontal busbar current in selected scenario (0.0 W).</td></tr>`;

      busbarMathBlock = `
        <h4>Step 5 — Horizontal Busbar (HBB) Segment-by-Segment Power Dissipation</h4>
        <p>By Kirchhoff's Current Law, current tapers along the Main Horizontal Busbar as load is drawn off at each column. Each active span between adjacent columns carries the sum of all downstream diversified column currents (Board RDF = <strong>${(boardRdf * 100).toFixed(0)}%</strong>; single-phase loads contribute <em>I<sub>1P</sub> / 3</em> equivalent 3-phase current). For each span of length <em>L<sub>seg</sub></em> carrying <em>I<sub>seg</sub></em>, the 3-phase Joule dissipation and bolted fishplate splice joint loss (<em>R<sub>joint</sub> = ${jointR_uOhm}&nbsp;µΩ/phase</em>) are:</p>
        <div class="cn-eq">
          <div><em>P<sub>HBB,seg</sub> = 3 × I<sub>seg</sub>² × R<sub>ac</sub> × L<sub>seg</sub> &nbsp;&nbsp;|&nbsp;&nbsp; P<sub>splice</sub> = 3 × I<sub>seg</sub>² × R<sub>joint</sub></em></div>
        </div>
        <table class="cn-table cn-table-sm">
          <thead>
            <tr>
              <th>HBB Span</th>
              <th class="num">L (m)</th>
              <th class="num">I<sub>seg</sub> (A)</th>
              <th>Substituted Busbar Formula (3 × I² × R<sub>ac</sub> × L)</th>
              <th class="num">Bar (W)</th>
              <th class="num">Joint (W)</th>
              <th class="num">Span (W)</th>
            </tr>
          </thead>
          <tbody>${hbbRowsHtml}</tbody>
          <tfoot>
            <tr>
              <td><strong>HBB Total</strong></td>
              <td class="num"><strong>${t.totalHbbLenM.toFixed(2)}</strong></td>
              <td class="num"><strong>Peak ${t.maxHbbCurrentA.toFixed(1)}</strong></td>
              <td>Peak linear density: <strong>${t.maxHbbWPerM.toFixed(1)} W/m</strong></td>
              <td class="num"><strong>${hbbLossW.toFixed(1)}</strong></td>
              <td class="num"><strong>${hbbJointW.toFixed(1)}</strong></td>
              <td class="num"><strong>${(hbbLossW + hbbJointW).toFixed(1)}</strong></td>
            </tr>
          </tfoot>
        </table>

        <h4>Step 6 — Vertical Dropper Busbars (VBB), Take-Off Links &amp; Total Busbar Summary</h4>
        <p>Each column's Vertical Dropper Busbar carries the tapered current from the Main HBB down to each compartment take-off (calculated span-by-span in <strong>Appendix B, Table B.1</strong>). Each active compartment also incurs take-off tail copper loss (<em>P<sub>tail</sub> = n<sub>cond</sub> × I<sub>op</sub>² × R<sub>tail</sub> × L<sub>tail</sub></em>, where <em>n<sub>cond</sub> = 3</em> for 3P and <em>2</em> for 1P/2P L+N) plus bolted termination joint loss (<em>n<sub>cond</sub> × I<sub>op</sub>² × ${jointR_uOhm}&nbsp;µΩ</em>), itemized per circuit in <strong>Appendix B, Table B.2</strong>:</p>
        <div class="cn-eq">
          <div><em>Horizontal Busbar Bars (${t.totalHbbLenM.toFixed(2)}&nbsp;m) = <strong>${hbbLossW.toFixed(1)}&nbsp;W</strong></em></div>
          <div><em>Vertical Dropper Busbars (${t.totalVbbLenM.toFixed(2)}&nbsp;m, see Appendix B Table B.1) = <strong>${vbbLossW.toFixed(1)}&nbsp;W</strong></em></div>
          <div><em>HBB Splice Joints (${hbbJointW.toFixed(1)}&nbsp;W) + Compartment Take-Off Tails &amp; Bolted Joints (${takeoffOnlyW.toFixed(1)}&nbsp;W, see Table B.2) = <strong>${jointsLossW.toFixed(1)}&nbsp;W</strong></em></div>
          <div><strong><em>Total Busbars, Droppers &amp; Links = ${hbbLossW.toFixed(1)} + ${vbbLossW.toFixed(1)} + ${jointsLossW.toFixed(1)} = ${totalBusbarW.toFixed(1)}&nbsp;W (${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW)</em></strong></div>
        </div>
      `;
    }

    // Helper: Look up original tier object & device template so NO metadata is ever lost
    const devLib = activeProject.deviceLibrary || project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES || [];
    function findTemplate(tplId) {
      if (!tplId) return null;
      return devLib.find((x) => x.id === tplId) || null;
    }
    function getOrigTier(r) {
      try {
        return activeProject.columns[r.colIndex].tiers[r.tierIndex] || null;
      } catch (e) {
        return null;
      }
    }
    function isVsdRow(r) {
      const c = String(r.category || '').toLowerCase();
      const d = String(r.description || '').toLowerCase();
      return c.includes('vsd') || c.includes('drive') || c.includes('inverter') || d.includes('vsd');
    }
    function isStarterRow(r) {
      const c = String(r.category || '').toLowerCase();
      const d = String(r.description || '').toLowerCase();
      return isVsdRow(r) || c.includes('starter') || c.includes('motor') || d.includes('dol') || d.includes('soft starter') || d.includes('star-delta');
    }

    // Build complete Appendix A & Appendix B Table B.2 data from ALL active device rows
    const activeRows = (activeEval.deviceRows || []).filter((r) => r.isActive && r.role !== 'spacer');
    const appendixMap = new Map();
    const circuitAuditRows = [];

    function addAppendixEntry(key, itemDesc, ratedSpec, powerStr, modelStr) {
      if (!appendixMap.has(key)) {
        appendixMap.set(key, { itemDesc, ratedSpec, powerStr, modelStr });
      }
    }

    function enrichRow(r) {
      const tier = getOrigTier(r) || {};
      const tpl = findTemplate(tier.templateId || r.templateId);
      const phasesStr = tier.phases || (tpl && tpl.phases) || '3P';
      const activePoles = phasesStr === '1P' ? 1 : phasesStr === '2P' ? 2 : 3;
      const nativePhases = (tpl && tpl.phases) || '3P';
      const nativePoles = nativePhases === '1P' ? 1 : nativePhases === '2P' ? 2 : 3;
      const poleScale = activePoles / nativePoles;
      const ratedIn = Math.max(1, Number(r.ratedCurrentA || tier.ratedCurrentA || 1));
      const ratedPn = Number(r.ratedLossW || 0);
      const fixedW = Number(r.fixedLossW || 0);
      const ratedVarW = Math.max(0, ratedPn - fixedW);
      const ratio = r.iOp / ratedIn;
      const ratioSq = ratio * ratio;

      // Explain how I_op was achieved
      let iOpExplain = '';
      if (r.role === 'incomer' || r.role === 'bus_coupler' || r.role === 'coupler') {
        iOpExplain = `Σ downstream diversified loads = ${r.iOp.toFixed(1)} A`;
      } else if (r.role === 'interconnector') {
        iOpExplain = `N-1 transfer = ${r.iOp.toFixed(1)} A`;
      } else {
        const d = r.currentDetail || window.SGPhysics.calcFeederCurrentDetail(tier, voltageLL);
        let txt;
        if (d.mode === 'kw') {
          txt = activePoles === 1
            ? `${d.kw}kW / (${voltagePh.toFixed(0)}V × ${d.eff} × ${d.pf}) = ${d.iFlcA.toFixed(1)} A`
            : `${d.kw}kW / (√3 × ${voltageLL}V × ${d.eff} × ${d.pf}) = ${d.iFlcA.toFixed(1)} A`;
          if (d.kind === 'starter') txt += ` × √(${(d.noLoadPct / 100).toFixed(2)}² + (1−${(d.noLoadPct / 100).toFixed(2)}²)·${d.loadFraction.toFixed(2)}²) [motor at ${(d.loadFraction * 100).toFixed(0)}% load incl. magnetising current]`;
          else if (d.kind === 'vsd') txt += ` × ${(d.loadFraction * 100).toFixed(0)}% × √(1+${(d.thdiPct / 100).toFixed(2)}²) [harmonics]`;
          else txt += ` × ${(d.loadFraction * 100).toFixed(0)}%`;
        } else if (d.mode === 'load_pct') {
          txt = `${ratedIn}A × ${(d.loadFraction * 100).toFixed(0)}%`;
        } else {
          txt = Math.abs(d.loadFraction - 1) > 1e-6 ? `Entered ${d.iBaseA.toFixed(1)} A × ${d.loadFraction.toFixed(2)}` : `Entered load ${d.iBaseA.toFixed(1)} A`;
        }
        if (d.futureFactor) txt += ` × ${d.futureFactor.toFixed(2)} future`;
        txt += ` = ${d.iRunA.toFixed(1)} A`;
        if (d.hasDutyAdjustment) {
          txt += `; thermal-equivalent √(${d.runFraction.toFixed(2)}·I²${d.startDutyFrac > 0 ? ` + ${d.startsPerHour} starts/h × ${d.startTimeS}s at ${d.startMultiple}×FLC` : ''}) = ${r.iOp.toFixed(1)} A`;
        }
        iOpExplain = txt;
      }

      // Compute display loss & exact substituted formula
      let unitW = r.deviceLossW;
      let scaleFormula = '';
      let shortCalcNote = '';
      let scaleSummary = '';

      if (isCons) {
        if (isVsdRow(r)) {
          const kw = Number(tier.loadKw || tier.motorKW || (tpl && tpl.defaultKw) || 15);
          unitW = kw * 1000 * 0.06;
          scaleSummary = '6% of kW';
          scaleFormula = `${kw} kW × 1000 × 6% = <strong>${unitW.toFixed(1)} W</strong>`;
          shortCalcNote = `6% of ${kw} kW = ${unitW.toFixed(0)} W`;
        } else if (isStarterRow(r)) {
          const kw = Number(tier.loadKw || tier.motorKW || (tpl && tpl.defaultKw) || 15);
          unitW = kw * 1000 * 0.01;
          scaleSummary = '1% of kW';
          scaleFormula = `${kw} kW × 1000 × 1% = <strong>${unitW.toFixed(1)} W</strong>`;
          shortCalcNote = `1% of ${kw} kW = ${unitW.toFixed(0)} W`;
        } else {
          unitW = ratedPn * poleScale;
          scaleSummary = `100% × (${activePoles}/${nativePoles}P)`;
          scaleFormula = `${ratedPn.toFixed(1)} W × (${activePoles}/${nativePoles}) = <strong>${unitW.toFixed(1)} W</strong>`;
          shortCalcNote = `100% rated (${phasesStr}) = ${unitW.toFixed(1)} W`;
        }
      } else if (isVsdRow(r)) {
        const igbtFactor = 0.25 + 0.75 * ratio;
        scaleSummary = `IGBT ×${igbtFactor.toFixed(3)}`;
        scaleFormula = `${fixedW.toFixed(1)} + ${ratedVarW.toFixed(1)} × [0.25 + 0.75×(${r.iOp.toFixed(1)}/${ratedIn})] = <strong>${unitW.toFixed(1)} W</strong>`;
        shortCalcNote = `I_op=${r.iOp.toFixed(1)}A (IGBT ×${igbtFactor.toFixed(2)}) = ${unitW.toFixed(1)} W`;
      } else {
        scaleSummary = `(I/I_n)²=${ratioSq.toFixed(3)}${Math.abs(poleScale - 1) > 0.01 ? ` ×${activePoles}/${nativePoles}P` : ''}`;
        const polePart = Math.abs(poleScale - 1) > 0.01 ? ` × (${activePoles}/${nativePoles})` : '';
        scaleFormula = `${fixedW > 0.05 ? `${fixedW.toFixed(1)} + ` : ''}${ratedVarW.toFixed(1)}${polePart} × (${r.iOp.toFixed(1)}/${ratedIn})² = <strong>${unitW.toFixed(1)} W</strong>`;
        shortCalcNote = `I_op=${r.iOp.toFixed(1)}A / ${ratedIn}A (${phasesStr}, ×${ratioSq.toFixed(2)}) = ${unitW.toFixed(1)} W`;
      }

      // Register in Appendix A with a UNIQUE key per device/rating so ZERO devices are ever dropped!
      const modelName = (tpl && tpl.name) ? tpl.name : r.description;
      const mfr = (tpl && tpl.manufacturer) ? tpl.manufacturer : 'Manufacturer / IEC Data';
      const ref = (tpl && tpl.sourceRef) ? tpl.sourceRef : 'IEC TR 60890';
      const appKey = `${tier.templateId || r.description}|${ratedIn}|${ratedPn.toFixed(1)}|${r.category}`;

      let ratedPowerText = '';
      if (isVsdRow(r)) {
        ratedPowerText = isCons
          ? `6% of running kW (Datasheet rated: ${ratedPn.toFixed(0)} W)`
          : `${ratedPn.toFixed(1)} W rated at ${ratedIn} A (Fixed ${fixedW.toFixed(1)} W + Var ${ratedVarW.toFixed(1)} W · IEC 61800-9-2 IGBT)`;
      } else if (isStarterRow(r)) {
        ratedPowerText = isCons
          ? `1% of motor kW (Datasheet rated: ${ratedPn.toFixed(1)} W)`
          : `${ratedPn.toFixed(1)} W rated at ${ratedIn} A (Fixed coil/aux ${fixedW.toFixed(1)} W + Var ${ratedVarW.toFixed(1)} W)`;
      } else if (nativePoles === 3) {
        const perPh = ratedPn / 3;
        ratedPowerText = `${perPh.toFixed(1)} W/phase = ${ratedPn.toFixed(1)} W (3P at ${ratedIn} A)${fixedW > 0.05 ? ` [incl. ${fixedW.toFixed(1)} W fixed]` : ''}`;
      } else {
        ratedPowerText = `${ratedPn.toFixed(1)} W (${nativePhases} at ${ratedIn} A)${fixedW > 0.05 ? ` [incl. ${fixedW.toFixed(1)} W fixed]` : ''}`;
      }

      addAppendixEntry(
        appKey,
        `${r.category} — ${r.description}`,
        `${ratedIn} A (${nativePhases})`,
        ratedPowerText,
        `${modelName} (${mfr} · ${ref})`
      );

      circuitAuditRows.push({
        colName: r.colName,
        tag: r.tag,
        description: r.description,
        phasesStr,
        ratedIn,
        ratedPn,
        iOp: r.iOp,
        iOpExplain,
        scaleSummary,
        scaleFormula,
        unitW,
        takeoffAndCableW: (r.takeoffLossW || 0) + (r.cableLossW || 0),
        totalW: unitW + (r.takeoffLossW || 0) + (r.cableLossW || 0),
      });

      return {
        r,
        tier,
        tpl,
        phasesStr,
        activePoles,
        ratedIn,
        ratedPn,
        unitW,
        shortCalcNote,
      };
    }

    function groupDeviceRows(rows) {
      const map = new Map();
      rows.forEach((r) => {
        const e = enrichRow(r);
        const key = `${e.tier.templateId || r.description}|${e.phasesStr}|${e.unitW.toFixed(1)}|${e.tier.loadKw || 0}`;
        if (!map.has(key)) {
          map.set(key, {
            label: `${e.ratedIn}A ${r.description} (${e.phasesStr})`,
            qty: 0,
            unitW: e.unitW,
            totalW: 0,
            calcNote: e.shortCalcNote,
          });
        }
        const g = map.get(key);
        g.qty += 1;
        g.totalW += e.unitW;
      });
      return Array.from(map.values());
    }

    const incRows = activeRows.filter((r) => r.role === 'incomer' || r.role === 'bus_coupler' || r.role === 'coupler' || r.role === 'interconnector');
    const stRows = activeRows.filter((r) => r.role !== 'incomer' && r.role !== 'bus_coupler' && r.role !== 'coupler' && r.role !== 'interconnector' && isStarterRow(r));
    const outRows = activeRows.filter((r) => r.role !== 'incomer' && r.role !== 'bus_coupler' && r.role !== 'coupler' && r.role !== 'interconnector' && !isStarterRow(r));

    const incomerGroups = groupDeviceRows(incRows);
    const outgoingGroups = groupDeviceRows(outRows);
    const starterGroups = groupDeviceRows(stRows);

    const allCompGroups = [...incomerGroups, ...outgoingGroups, ...starterGroups];
    const compTerms = allCompGroups.map((g) => `(${g.unitW.toFixed(1)}W × ${g.qty})`);
    const auxPanelW = isSimple ? (actSim.auxW || 0) : t.totalAuxW;
    const baseCfgAuxW = Math.max(0, Number(cfg.auxiliaryLossesW || 0));
    const spacerAuxW = Math.max(0, auxPanelW - baseCfgAuxW);
    if (auxPanelW > 0.1) compTerms.push(`(${auxPanelW.toFixed(0)}W Aux)`);

    const interconnCableW = isSimple ? 0 : (t.totalInterconnectorCableW || 0);
    if (interconnCableW > 0.1) compTerms.push(`(${interconnCableW.toFixed(1)}W Interconn Cable)`);

    const swgBaseKW = isSimple ? actSim.totalKW : t.grandTotalKW;
    const swgDesignKW = swgBaseKW * marginMult;

    // Section 6.2: Distribution Fuseboards & Switchroom Transformers
    const rv = window.SGPhysics.calcRoomVentilation(project.room || {}, swgBaseKW, marginPct);
    const auxItems = rv.auxEquipItems || [];
    auxItems.forEach((it) => {
      if (it.type === 'transformer') {
        const effVal = Number(it.efficiencyPct != null ? it.efficiencyPct : (it.effPct != null ? it.effPct : 96));
        addAppendixEntry(
          `aux_tx_${it.kva}_${effVal}`,
          'Switchroom Transformer',
          `${it.kva} kVA`,
          `Assume ${effVal.toFixed(1)}% efficiency, hence thermal loss = ${(100 - effVal).toFixed(1)}% of operating kVA`,
          `${it.name} (Appendix A)`
        );
      } else {
        addAppendixEntry(
          `aux_db_${it.wPerFuse}_${it.polesPerWay}`,
          `Distribution Fuseboard Fuse Link`,
          `${it.ways}-Way (${it.polesPerWay}P/way)`,
          `${Number(it.wPerFuse || 0).toFixed(1)} W per fuse link`,
          `${it.name} (Appendix A)`
        );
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
              const loadPct = Number(it.loadPct != null ? it.loadPct : 80);
              const loadKva = Number(it.kva || 0) * (loadPct / 100);
              return `
                <h4>6.2.${idx + 1} &nbsp; ${esc(it.name)}</h4>
                <p>Operating load = ${it.kva}&nbsp;kVA × ${loadPct}% = <strong>${loadKva.toFixed(1)}&nbsp;kVA</strong>. At <strong>${effVal.toFixed(1)}%</strong> efficiency, thermal loss factor = 100% − ${effVal.toFixed(1)}% = <strong>${lossPct.toFixed(1)}%</strong> [Appendix A]:</p>
                <div class="cn-eq"><strong>${it.qty > 1 ? `${it.qty} × ` : ''}${loadKva.toFixed(1)}&nbsp;kVA × 1,000 × (${lossPct.toFixed(1)} / 100) = ${it.totalW.toFixed(1)}&nbsp;W (${(it.totalW / 1000).toFixed(3)}&nbsp;kW)</strong></div>
              `;
            }
            const totalFuses = Number(it.ways || 0) * Number(it.polesPerWay || 3);
            const lf = Number(it.loadFactor != null ? it.loadFactor : 1);
            return `
              <h4>6.2.${idx + 1} &nbsp; ${esc(it.name)}</h4>
              <p>Total fuse links = ${it.ways} ways × ${it.polesPerWay} poles/way = <strong>${totalFuses} fuses</strong>, at <strong>${Number(it.wPerFuse || 0).toFixed(1)}&nbsp;W/fuse</strong> [Appendix A]${lf < 0.999 ? ` scaled by load factor ${(lf * 100).toFixed(0)}% (×${(lf * lf).toFixed(2)})` : ''}:</p>
              <div class="cn-eq"><strong>${it.qty > 1 ? `${it.qty} × ` : ''}${totalFuses} × ${Number(it.wPerFuse || 0).toFixed(1)}&nbsp;W${lf < 0.999 ? ` × ${lf.toFixed(2)}²` : ''} = ${it.totalW.toFixed(1)}&nbsp;W</strong></div>
            `;
          })
          .join('')}
        <p style="margin-top:8px;"><strong>Total Additional Switchroom Equipment Heat Loss: ${(rv.auxEquipKW * 1000).toFixed(1)}&nbsp;W (${rv.auxEquipKW.toFixed(3)}&nbsp;kW)</strong></p>
      `
      : `<p class="cn-note">No additional Distribution Fuseboards or Transformers are currently added. You can add them under <em>Switchroom Cooling &amp; Airflow → Additional Switchroom Equipment</em> and they will automatically appear here as Sections 6.2.1, 6.2.2, etc.</p>`;

    // Appendix B Table B.1: Vertical Dropper Busbar (VBB) Segments
    const vbbTableRowsHtml = activeVbbSegs.length
      ? activeVbbSegs
          .map((s) => {
            const cr = activeEval.columnResults && activeEval.columnResults[s.colIndex];
            const vbbSpec = cr && cr.vbbSpec;
            const vbbRes = cr && cr.vbbRes;
            const vRac = vbbRes ? vbbRes.rAcT_uOhmPerM : rAcT_uOhm;
            const vDesc = vbbSpec ? `${vbbSpec.barsPerPhase}×${vbbSpec.widthMm}×${vbbSpec.thicknessMm}mm (${vRac.toFixed(2)} µΩ/m)` : `${vRac.toFixed(2)} µΩ/m`;
            return `
            <tr>
              <td>${esc(s.colName)}</td>
              <td>${esc(s.fromLabel)} → ${esc(s.toLabel)}</td>
              <td>${esc(vDesc)}</td>
              <td class="num">${s.lengthM.toFixed(2)}</td>
              <td class="num">${s.currentA.toFixed(1)}</td>
              <td><code>3 × ${s.currentA.toFixed(1)}² × ${vRac.toFixed(2)}×10⁻⁶ × ${s.lengthM.toFixed(2)}</code></td>
              <td class="num"><strong>${s.lossW.toFixed(1)}</strong></td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="7" class="cn-note">${isCons ? 'Uniform Conservative 90°C VBB screening applied in Section 6.1 Step 5.' : 'No active vertical busbar segments.'}</td></tr>`;

    // Appendix B Table B.2: Circuit-by-Circuit Scaled Operating Losses
    const devAuditRowsHtml = circuitAuditRows
      .map(
        (c) => `
      <tr>
        <td><strong>${esc(c.colName)}</strong> · ${esc(c.tag)}<br><span class="cn-note">${esc(c.description)}</span></td>
        <td>${esc(c.phasesStr)}</td>
        <td class="num">${c.ratedIn} A<br>${c.ratedPn.toFixed(1)} W</td>
        <td><strong>${c.iOp.toFixed(1)} A</strong><br><span class="cn-note">${esc(c.iOpExplain)}</span></td>
        <td>${c.scaleFormula}</td>
        <td class="num"><strong>${c.unitW.toFixed(1)}</strong></td>
        <td class="num">${c.takeoffAndCableW.toFixed(1)}</td>
        <td class="num"><strong>${c.totalW.toFixed(1)}</strong></td>
      </tr>`
      )
      .join('');

    const totalCircDevW = circuitAuditRows.reduce((s, c) => s + c.unitW, 0);
    const totalCircTakeoffW = circuitAuditRows.reduce((s, c) => s + c.takeoffAndCableW, 0);
    const avgAirTempC = (rv.tAmb + rv.tMax) / 2;

    // Executive Comparison: Previous Method (Conservative 90°C Screening) vs New IEC 60439/61439 Method
    const cmp = window.SGPhysics.evaluatePreviousMethodComparison(activeProject, activeEval);
    const ct = cmp.totals;
    const pinned = project.pinnedBaseline || null;
    const pinnedBannerHtml = pinned
      ? `<div class="cn-eq" style="text-align:left;border-left-color:#0f766e;background:#f0fdfa;">
          <strong>Pinned Design Baseline Comparison (${esc(pinned.label)} · saved ${esc(pinned.savedAt)}):</strong><br/>
          Pinned Baseline Switchboard Base: <strong>${Number(pinned.baseKW || 0).toFixed(3)}&nbsp;kW</strong> (Design +${pinned.marginPct}%: <strong>${Number(pinned.designKW || 0).toFixed(3)}&nbsp;kW</strong>) →
          Current Design Base: <strong>${swgBaseKW.toFixed(3)}&nbsp;kW</strong> (Design +${marginPct}%: <strong>${swgDesignKW.toFixed(3)}&nbsp;kW</strong>) ·
          Net Change: <strong>${(swgDesignKW - Number(pinned.designKW || 0)) >= 0 ? '+' : ''}${(swgDesignKW - Number(pinned.designKW || 0)).toFixed(3)}&nbsp;kW (${Number(pinned.designKW || 0) > 0.001 ? (((swgDesignKW - Number(pinned.designKW || 0)) / Number(pinned.designKW || 0)) * 100).toFixed(1) : '0.0'}%)</strong>.
        </div>`
      : '';

    const comparisonSectionHtml = `
      <h2>6.0 &nbsp; Executive Comparison — Previous Screening Method vs. New IEC 60439 / 61439 Method</h2>
      <p>To transparently justify the reduction in calculated heat dissipation compared with the previous conservative manual screening method, the table below evaluates the <strong>exact same switchboard configuration</strong> under both methodologies and explains the engineering basis for every change:</p>
      ${pinnedBannerHtml}
      <table class="cn-table cn-table-sm">
        <thead>
          <tr>
            <th style="width:17%;">Heat Loss Category</th>
            <th class="num" style="width:11%;">Previous Method (W)</th>
            <th class="num" style="width:11%;">New IEC Method (W)</th>
            <th class="num" style="width:13%;">Change (W / %)</th>
            <th style="width:48%;">What Changed &amp; Engineering Justification</th>
          </tr>
        </thead>
        <tbody>
          ${cmp.rows
            .map(
              (row) => `
            <tr>
              <td><strong>${esc(row.label)}</strong></td>
              <td class="num">${row.prevW.toFixed(1)}</td>
              <td class="num">${row.newW.toFixed(1)}</td>
              <td class="num"><strong>${row.deltaW >= 0 ? '+' : ''}${row.deltaW.toFixed(1)} W</strong><br><span class="cn-note">(${row.prevW > 0.1 ? `${row.deltaPct >= 0 ? '+' : ''}${row.deltaPct.toFixed(1)}%` : 'New item'})</span></td>
              <td><strong>Previous:</strong> ${esc(row.prevBasis)}.<br><strong>New IEC:</strong> ${esc(row.newBasis)}.<br><em>Reason:</em> ${esc(row.reason)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
        <tfoot>
          <tr>
            <td><strong>Switchboard Base Total</strong></td>
            <td class="num"><strong>${ct.prevBaseW.toFixed(0)} W (${ct.prevBaseKW.toFixed(3)} kW)</strong></td>
            <td class="num"><strong>${ct.newBaseW.toFixed(0)} W (${ct.newBaseKW.toFixed(3)} kW)</strong></td>
            <td class="num"><strong>${ct.deltaBaseW >= 0 ? '+' : ''}${(ct.deltaBaseW / 1000).toFixed(3)} kW (${ct.deltaBasePct.toFixed(1)}%)</strong></td>
            <td>Direct methodology refinement on identical switchboard hardware &amp; loads</td>
          </tr>
          <tr>
            <td><strong>Switchboard Design (+${marginPct}% Margin)</strong></td>
            <td class="num"><strong>${ct.prevDesignKW.toFixed(3)} kW</strong></td>
            <td class="num"><strong>${ct.newDesignKW.toFixed(3)} kW</strong></td>
            <td class="num"><strong>${ct.deltaDesignKW >= 0 ? '+' : ''}${ct.deltaDesignKW.toFixed(3)} kW (${ct.deltaDesignPct.toFixed(1)}%)</strong></td>
            <td>Previous: Busbar + Components×${marginMult.toFixed(2)} · New: Total Base×${marginMult.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>

      <h4>Impact on Switchroom Cooling &amp; Ventilation Sizing</h4>
      <table class="cn-table cn-table-sm">
        <thead>
          <tr>
            <th>Cooling Parameter</th>
            <th class="num">Previous Method</th>
            <th class="num">New IEC Method</th>
            <th>Engineering Impact</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Total Room Design Heat Load (Q<sub>design</sub>)</strong></td>
            <td class="num">${ct.prevRoomVent.designHeatKW.toFixed(3)} kW</td>
            <td class="num"><strong>${ct.newRoomVent.designHeatKW.toFixed(3)} kW</strong></td>
            <td>Includes Switchboard (+${marginPct}%) + Dist Fuseboards/Tx (${rv.auxEquipKW.toFixed(3)} kW) + Other (${rv.otherHeatKW.toFixed(2)} kW)</td>
          </tr>
          <tr>
            <td><strong>Required Cooling Airflow &amp; ACH</strong></td>
            <td class="num">${ct.prevRoomVent.reqFlowLs.toFixed(0)} L/s (${ct.prevRoomVent.ach.toFixed(1)} ACH)</td>
            <td class="num"><strong>${ct.newRoomVent.reqFlowLs.toFixed(0)} L/s (${ct.newRoomVent.ach.toFixed(1)} ACH)</strong></td>
            <td>Airflow change: <strong>${(ct.newRoomVent.reqFlowLs - ct.prevRoomVent.reqFlowLs).toFixed(0)} L/s</strong> (${(ct.newRoomVent.reqFlowM3h - ct.prevRoomVent.reqFlowM3h).toFixed(0)} m³/h)</td>
          </tr>
          <tr>
            <td><strong>Ventilation Verdict</strong></td>
            <td>${esc(ct.prevRoomVent.verdictTitle)}</td>
            <td><strong>${esc(ct.newRoomVent.verdictTitle)}</strong></td>
            <td>Natural stack capacity: ${ct.newRoomVent.natCapacityKW.toFixed(2)} kW (Est. temp ${ct.prevRoomVent.estNatRoomTempC.toFixed(1)}°C → <strong>${ct.newRoomVent.estNatRoomTempC.toFixed(1)}°C</strong>)</td>
          </tr>
        </tbody>
      </table>
    `;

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

        ${comparisonSectionHtml}

        <h2>6.1 &nbsp; ${esc(project.meta.projectName)}</h2>
        <p>The switchboard heat dissipation is based upon the busbar construction, protective device/fuse selections, and motor loads defined in the Single Line Diagram (${voltageLL}&nbsp;V L-L / ${voltagePh.toFixed(0)}&nbsp;V L-N, ${cfg.frequencyHz}&nbsp;Hz, ${cfg.poles}, Board Rated Diversity Factor RDF&nbsp;=&nbsp;${(boardRdf * 100).toFixed(0)}%).</p>
        <p>Heat dissipation from resistive conductors, joints, and protective devices is governed by Joule's Law:</p>

        <div class="cn-eq"><strong><em>P<sub>loss</sub> = I²R</em></strong></div>

        <p>Where:</p>
        <table class="cn-table cn-where-table">
          <tbody>
            <tr><td style="width:90px;"><em>P<sub>loss</sub></em></td><td>Power lost as heat in conductors, contacts, and protective devices due to electrical resistance (W)</td></tr>
            <tr><td><em>I</em></td><td>Electrical operating current flowing through the conductor or device (A)</td></tr>
            <tr><td><em>R</em></td><td>Electrical AC resistance of the conductor(s) and/or interconnection(s) (Ω)</td></tr>
          </tbody>
        </table>

        <p>Total thermal dissipation of the switchboard comprises:</p>
        <ol class="cn-list">
          <li><strong>Main horizontal busbars, vertical droppers &amp; copper links</strong> — derived step-by-step below and in <strong>Appendix B (Table B.1)</strong>.</li>
          <li><strong>Components</strong> — rated datasheet values in <strong>Appendix A</strong>, scaled to actual operating current <em>I<sub>op</sub></em> and active pole count in <strong>Appendix B (Table B.2)</strong>:
            <ol type="a" class="cn-sublist">
              <li>Incomer / Bus-Section Coupler / Interconnector</li>
              <li>Outgoing Fuses &amp; Circuit Breakers (scaled by 1P / 2P / 3P pole count and <em>(I<sub>op</sub>/I<sub>n</sub>)²</em>)</li>
              <li>Motor Starters &amp; Variable Speed Drives (VSDs)</li>
            </ol>
          </li>
          <li><strong>Panel Auxiliaries</strong> — metering, relays, control power supplies, and cabinet lighting.</li>
        </ol>

        <h3>Busbar — Step-by-Step Resistance &amp; Power Dissipation Derivation</h3>
        <p>The main horizontal busbar is specified as a <strong>${bb.ratedCurrentA}A ${esc(busMat.name)}</strong> busbar (${esc(bb.certRef || 'IEC 61439')}) operating at <strong>T = ${busTempC}&nbsp;°C</strong>.</p>

        <h4>Step 1 — Busbar Cross-Sectional Area per Phase</h4>
        <div class="cn-eq">
          <div><em>Area A = n<sub>bars</sub> × width × thickness = ${bb.barsPerPhase} × ${bb.widthMm}&nbsp;mm × ${bb.thicknessMm}&nbsp;mm = <strong>${areaMm2}&nbsp;mm²</strong> (${areaMm2} × 10<sup>−6</sup>&nbsp;m²) per phase</em></div>
        </div>

        <h4>Step 2 — Temperature-Corrected Electrical Resistivity at ${busTempC}&nbsp;°C</h4>
        <p>Using ${esc(busMat.name)} reference resistivity <em>ρ<sub>20</sub> = ${rho20_ohmMm2.toFixed(6)}&nbsp;Ω·mm²/m</em> and temperature coefficient <em>α<sub>20</sub> = ${alpha20.toFixed(5)}&nbsp;K<sup>−1</sup></em>:</p>
        <div class="cn-eq">
          <div><em>ρ(${busTempC}°C) = ρ<sub>20</sub> × [1 + α<sub>20</sub> × (T − 20)] = ${rho20_ohmMm2.toFixed(6)} × [1 + ${alpha20.toFixed(5)} × (${busTempC} − 20)]</em></div>
          <div><em>ρ(${busTempC}°C) = ${rho20_ohmMm2.toFixed(6)} × ${tempFactor.toFixed(4)} = <strong>${rhoT_ohmMm2.toFixed(5)}&nbsp;Ω·mm²/m</strong> = <strong>${(rhoT * 1e8).toFixed(3)} × 10<sup>−8</sup>&nbsp;Ω·m</strong></em></div>
        </div>

        <h4>Step 3 — DC Resistance per Metre at ${busTempC}&nbsp;°C</h4>
        <div class="cn-eq">
          <div><em>Resistance [dc, 20°C] = ${rho20_ohmMm2.toFixed(6)} / ${areaMm2} = ${rDc20_uOhm.toFixed(2)}&nbsp;µΩ/m</em></div>
          <div><em>Resistance [dc, ${busTempC}°C] = ρ(${busTempC}°C) × (Length / Area) = (${(rhoT * 1e8).toFixed(3)} × 10<sup>−8</sup>) × (1 / (${areaMm2} × 10<sup>−6</sup>)) = <strong>${rDcT_uOhm.toFixed(2)}&nbsp;µΩ/m</strong></em></div>
        </div>

        <h4>Step 4 — AC Skin &amp; Proximity Conversion (${cfg.frequencyHz}&nbsp;Hz)</h4>
        <p class="cn-note">A combined skin, proximity &amp; eddy-current factor of <strong>k<sub>AC</sub> = ${kAcUsed.toFixed(3)}</strong> (${((kAcUsed - 1) * 100).toFixed(1)}% additional AC losses${!isCons && hr && hr.acFactorMode === 'calculated' ? `, calculated as 1 + y<sub>s</sub>(${hr.ys.toFixed(3)}) + y<sub>p</sub>(${hr.yp.toFixed(3)}) + y<sub>e</sub>(${hr.ye.toFixed(2)})` : ', adopted per Schneider/CDA design basis'}) converts DC resistance to AC resistance:</p>
        <div class="cn-eq">
          <div><strong><em>Resistance [ac] = k<sub>AC</sub> × Resistance [dc] = ${kAcUsed.toFixed(3)} × ${rDcT_uOhm.toFixed(2)}&nbsp;µΩ/m = ${rAcT_uOhm.toFixed(2)}&nbsp;µΩ/m</em></strong></div>
        </div>

        ${busbarMathBlock}

        <h3>Components — Operating Current &amp; Scaled Loss Methodology</h3>
        <p>Manufacturer datasheet losses (<strong>Appendix A</strong>) are published at rated current <em>I<sub>n</sub></em>. Actual operating dissipation is scaled to each circuit's operating current <em>I<sub>op</sub></em> and active pole count (full circuit-by-circuit arithmetic is given in <strong>Appendix B, Table B.2</strong>):</p>
        <div class="cn-eq">
          <div><em>3-Phase Motor I<sub>op</sub> = (P<sub>kW</sub> × 1,000) / (√3 × ${voltageLL}&nbsp;V × η × PF) × Load% &nbsp;|&nbsp; 1-Phase I<sub>op</sub> = (P<sub>kW</sub> × 1,000) / (${voltagePh.toFixed(0)}&nbsp;V × η × PF) × Load%</em></div>
          ${
            isCons
              ? `<div style="margin-top:4px;"><em>Conservative Screening Rules: Fuses/Breakers = 100% × P<sub>n</sub> × (Active Poles / Native Poles) &nbsp;|&nbsp; DOL = 1% × Motor kW &nbsp;|&nbsp; VSD = 6% × Motor kW</em></div>`
              : `<div style="margin-top:4px;"><em>Resistive Devices (IEC TR 60890): P<sub>op</sub> = P<sub>fixed</sub> + P<sub>var,rated</sub> × (Active Poles / Native Poles) × (I<sub>op</sub> / I<sub>n</sub>)²</em></div>
                 <div><em>Variable Speed Drives (IEC 61800-9-2 IGBT): P<sub>op</sub> = P<sub>fixed</sub> + P<sub>var,rated</sub> × [0.25 + 0.75 × (I<sub>op</sub> / I<sub>n</sub>)]</em></div>`
          }
        </div>

        <div class="cn-comp-block">
          <div class="cn-comp-head">Incomer / Coupler</div>
          ${incomerGroups.length ? incomerGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}

          <div class="cn-comp-head">Outgoing Fuses &amp; Feeders</div>
          ${outgoingGroups.length ? outgoingGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}

          <div class="cn-comp-head">Motor Starters &amp; Variable Speed Drives</div>
          ${starterGroups.length ? starterGroups.map((g) => `<div>${esc(g.label)} — <strong>${g.qty} No.</strong> (${esc(g.calcNote)})</div>`).join('') : '<div class="cn-note">None active in selected scenario.</div>'}

          ${
            auxPanelW > 0.1
              ? `<div class="cn-comp-head">Panel Auxiliaries</div>
                 <div>Control metering, protection relays, PSUs &amp; cabinet lighting = <strong>${baseCfgAuxW.toFixed(0)} W</strong>${spacerAuxW > 0.1 ? ` + Spacer/Aux chambers <strong>${spacerAuxW.toFixed(0)} W</strong>` : ''} = <strong>${auxPanelW.toFixed(0)} W</strong></div>`
              : ''
          }
        </div>

        <h3>Calculation Summary</h3>
        <p>Summing the total busbar/link losses and all scaled component losses, then applying the <strong>+${marginPct}%</strong> HVAC / Future Capacity margin:</p>
        <div class="cn-eq cn-eq-final">
          <div><em>P<sub>loss</sub> [Switchboard Base] = ${(totalBusbarW / 1000).toFixed(3)}&nbsp;kW (Busbars &amp; Links) + (${compTerms.length ? compTerms.join(' + ') : '0 W'}) = <strong>${swgBaseKW.toFixed(3)}&nbsp;kW (${(swgBaseKW * 1000).toFixed(0)}&nbsp;W)</strong></em></div>
          <div style="margin-top:4px;"><em>P<sub>loss</sub> [Switchboard Design (+${marginPct}% Margin)] = ${swgBaseKW.toFixed(3)}&nbsp;kW × ${marginMult.toFixed(2)} = <strong>${swgDesignKW.toFixed(3)}&nbsp;kW</strong></em></div>
        </div>

        <h2>6.2 &nbsp; Distribution Fuseboards &amp; Additional Switchroom Equipment</h2>
        ${sec62Html}

        <h2>6.3 &nbsp; Switchroom Cooling, Airflow &amp; Ventilation Assessment</h2>
        <p>All sensible heat sources inside the switchroom are summed and evaluated against the CIBSE Guide A sensible heat balance and CIBSE AM10 natural stack-effect buoyancy model:</p>
        <div class="cn-eq">
          <div><em>Q<sub>design</sub> = ${swgDesignKW.toFixed(3)}&nbsp;kW (Switchboard) + ${rv.auxEquipKW.toFixed(3)}&nbsp;kW (Dist Boards / Tx) + ${rv.otherHeatKW.toFixed(2)}&nbsp;kW (Other) = <strong>${rv.designHeatKW.toFixed(3)}&nbsp;kW</strong> (${rv.designHeatKW.toFixed(3)} × 3,412.14 = <strong>${Math.round(rv.designHeatKW * 3412.14).toLocaleString()}&nbsp;BTU/hr</strong>)</em></div>
          <div style="margin-top:4px;"><em>Room Volume V = ${rv.L}&nbsp;m × ${rv.W}&nbsp;m × ${rv.H}&nbsp;m = <strong>${rv.volumeM3.toFixed(1)}&nbsp;m³</strong> &nbsp;·&nbsp; ΔT = ${rv.tMax}°C − ${rv.tAmb}°C = <strong>${rv.deltaT.toFixed(1)}&nbsp;K</strong></em></div>
          <div><em>Air Density ρ = 353 / (${avgAirTempC.toFixed(1)} + 273.15) = <strong>${rv.rhoAir.toFixed(3)}&nbsp;kg/m³</strong> &nbsp;·&nbsp; c<sub>p</sub> = 1.005&nbsp;kJ/(kg·K)</em></div>
          <div style="margin-top:4px;"><em>V̇<sub>req</sub> = Q<sub>design</sub> / (ρ · c<sub>p</sub> · ΔT) = ${rv.designHeatKW.toFixed(3)} / (${rv.rhoAir.toFixed(3)} × 1.005 × ${rv.deltaT.toFixed(1)}) = <strong>${rv.reqFlowM3s.toFixed(3)}&nbsp;m³/s = ${rv.reqFlowLs.toFixed(0)}&nbsp;L/s = ${rv.reqFlowM3h.toFixed(0)}&nbsp;m³/h (${rv.reqFlowCfm.toFixed(0)}&nbsp;CFM)</strong></em></div>
          <div><em>Air Change Rate ACH = ${rv.reqFlowM3h.toFixed(0)}&nbsp;m³/h / ${rv.volumeM3.toFixed(1)}&nbsp;m³ = <strong>${rv.ach.toFixed(2)}&nbsp;ACH</strong></em></div>
          <div style="margin-top:4px;"><em>Natural Stack Flow V̇<sub>nat</sub> = C<sub>d</sub>(${rv.cd.toFixed(2)}) × (A<sub>louver</sub> ${rv.louverAreaM2.toFixed(2)} / √2) × √(2 × 9.81 × ${rv.stackHeightM} × ${rv.deltaT.toFixed(1)} / ${(rv.tAmb + 273.15).toFixed(2)}) × 3600 = <strong>${rv.natFlowM3h.toFixed(0)}&nbsp;m³/h</strong></em></div>
          <div><em>Natural Stack Heat Capacity Q<sub>nat</sub> = (${rv.natFlowM3h.toFixed(0)} / 3600) × ${rv.rhoAir.toFixed(3)} × 1.005 × ${rv.deltaT.toFixed(1)} = <strong>${rv.natCapacityKW.toFixed(2)}&nbsp;kW</strong> (Est. Equilibrium Temp = <strong>${rv.estNatRoomTempC.toFixed(1)}°C</strong>)</em></div>
        </div>
        <p><strong>Ventilation Verdict:</strong> ${esc(rv.verdictTitle)} — ${esc(rv.verdictDetail)}</p>

        <div class="cn-page-break"></div>
        <h2>Appendices</h2>
        <h3>Appendix A — Typical Rated Power Dissipation (Watts) of Electrical Equipment</h3>
        <p class="cn-note">Complete manufacturer datasheet / IEC TR 60890 rated dissipation reference for every unique device, fuse, starter, VSD, distribution fuseboard, and transformer included in this calculation.</p>
        <table class="cn-table cn-table-sm">
          <thead>
            <tr>
              <th style="width:28%;">Item Description</th>
              <th style="width:14%;">Rating &amp; Poles</th>
              <th style="width:30%;">Rated Power Dissipation at I<sub>n</sub> (W)</th>
              <th style="width:28%;">Based on Model / Reference</th>
            </tr>
          </thead>
          <tbody>
            ${Array.from(appendixMap.values())
              .map(
                (row) => `
              <tr>
                <td>${esc(row.itemDesc)}</td>
                <td>${esc(row.ratedSpec)}</td>
                <td>${esc(row.powerStr)}</td>
                <td>${esc(row.modelStr)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>

        <h4>Appendix A.2 — Reference Thermal &amp; Conductor Constants Used</h4>
        <table class="cn-table cn-table-sm">
          <tbody>
            <tr><td style="width:34%;"><strong>Busbar Material &amp; Resistivity</strong></td><td>${esc(busMat.name)}: ρ<sub>20</sub> = ${rho20_ohmMm2.toFixed(6)} Ω·mm²/m, α<sub>20</sub> = ${alpha20.toFixed(5)} K⁻¹ (IEC 60439 / CDA Pub 22)</td></tr>
            <tr><td><strong>Bolted Joint Contact Resistance</strong></td><td>R<sub>joint</sub> = ${jointR_uOhm} µΩ per phase bolted splice / termination (IEC TR 60890 / Copper Development Association)</td></tr>
            <tr><td><strong>Specific Heat Capacity of Air &amp; Louver C<sub>d</sub></strong></td><td>c<sub>p</sub> = 1.005 kJ/(kg·K), Discharge Coefficient C<sub>d</sub> = ${rv.cd.toFixed(2)} (CIBSE Guide A &amp; AM10)</td></tr>
          </tbody>
        </table>

        <div class="cn-page-break"></div>
        <h3>Appendix B — Detailed Segment-by-Segment &amp; Circuit-by-Circuit Calculations</h3>
        <h4>Table B.1 — Vertical Dropper Busbar (VBB) Segment Calculations</h4>
        <table class="cn-table cn-table-sm">
          <thead>
            <tr>
              <th>Col</th>
              <th>Dropper Span</th>
              <th>VBB Spec &amp; R<sub>ac</sub></th>
              <th class="num">L (m)</th>
              <th class="num">I<sub>seg</sub> (A)</th>
              <th>Substituted Formula (3 × I² × R<sub>ac</sub> × L)</th>
              <th class="num">Loss (W)</th>
            </tr>
          </thead>
          <tbody>${vbbTableRowsHtml}</tbody>
          ${
            activeVbbSegs.length
              ? `<tfoot><tr><td colspan="3"><strong>Total Vertical Droppers</strong></td><td class="num"><strong>${t.totalVbbLenM.toFixed(2)}</strong></td><td></td><td></td><td class="num"><strong>${vbbLossW.toFixed(1)}</strong></td></tr></tfoot>`
              : ''
          }
        </table>

        <h4>Table B.2 — Device, Fuse &amp; Starter Scaled Operating Loss Calculations (All Active Circuits)</h4>
        <table class="cn-table cn-table-sm">
          <thead>
            <tr>
              <th style="width:19%;">Column / Circuit</th>
              <th style="width:6%;">Ph</th>
              <th class="num" style="width:10%;">Rated I<sub>n</sub> / P<sub>n</sub></th>
              <th style="width:19%;">Operating Current I<sub>op</sub> Derivation</th>
              <th style="width:27%;">Scaled Power Loss Calculation</th>
              <th class="num" style="width:6%;">Dev (W)</th>
              <th class="num" style="width:6%;">Link (W)</th>
              <th class="num" style="width:7%;">Tot (W)</th>
            </tr>
          </thead>
          <tbody>${devAuditRowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="5"><strong>Total Active Circuits (${circuitAuditRows.length} circuits)</strong></td>
              <td class="num"><strong>${totalCircDevW.toFixed(1)}</strong></td>
              <td class="num"><strong>${totalCircTakeoffW.toFixed(1)}</strong></td>
              <td class="num"><strong>${(totalCircDevW + totalCircTakeoffW).toFixed(1)}</strong></td>
            </tr>
          </tfoot>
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
  @page { size: A4 portrait; margin: 16mm 14mm; }
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 10pt; color: #111827; line-height: 1.42; }
  h1.cn-doc-title { font-size: 14.5pt; margin: 2px 0 6px; color: #0f172a; }
  .cn-doc-kicker { font-size: 8.5pt; font-weight: bold; color: #1d4ed8; letter-spacing: 0.5px; }
  .cn-doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
  h2 { font-size: 12pt; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin: 14px 0 7px; }
  h3 { font-size: 10.5pt; color: #1e293b; margin: 11px 0 4px; }
  h4 { font-size: 9.8pt; color: #1e293b; margin: 9px 0 3px; }
  p { margin: 4px 0; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 8pt; }
  .cn-note { font-size: 8.5pt; color: #334155; }
  .cn-eq { text-align: center; margin: 8px 10px; padding: 7px 10px; background: #f8fafc; border-left: 3px solid #1d4ed8; font-family: Cambria, Georgia, serif; font-size: 9.8pt; }
  .cn-eq-final { border: 1px solid #94a3b8; border-left: 4px solid #0f172a; background: #f1f5f9; }
  .cn-table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; font-size: 9pt; }
  .cn-table th, .cn-table td { border: 1px solid #475569; padding: 4px 6px; text-align: left; vertical-align: top; }
  .cn-table th { background: #e2e8f0; font-weight: bold; }
  .cn-table tfoot td { background: #f1f5f9; font-weight: bold; }
  .cn-table td.num, .cn-table th.num { text-align: right; white-space: nowrap; }
  .cn-table-sm { font-size: 8pt; }
  .cn-table-sm th, .cn-table-sm td { padding: 3px 4px; }
  .cn-meta-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 8.8pt; }
  .cn-meta-table td { border: 1px solid #cbd5e1; padding: 3px 6px; }
  .cn-where-table { width: 88%; margin-left: 14px; }
  .cn-list { margin: 4px 0 7px 20px; }
  .cn-sublist { margin: 2px 0 2px 18px; }
  .cn-comp-block { margin: 5px 0 9px 8px; font-size: 9.5pt; }
  .cn-comp-head { font-weight: bold; text-decoration: underline; margin-top: 7px; margin-bottom: 2px; }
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
