/**
 * Switchroom Cooling Estimate — a short, referenced screening output:
 * how much heat the switchgear gives off (grouped, with method and evidence),
 * the room heat balance, and whether natural ventilation is enough or
 * mechanical ventilation / active cooling is needed, and how much.
 *
 * buildModel() is the single source for both the printable page (PDF) here
 * and the one-sheet Excel version in xlsx-export.js.
 */
window.SGCoolingEstimate = (function () {
  'use strict';

  const SCENARIO_LABEL = {
    normal: 'Normal operation',
    n1_transfer: 'N-1 transfer (one incomer out)',
    normal_future: 'Normal + future loads',
    worst_case: 'Worst case',
  };

  // Reference IDs are those of the Calc Statement list; only the ones used are printed.
  function sortRefs(ids) {
    return Array.from(new Set(ids)).sort((a, b) => (a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] === 'S' ? -1 : 1));
  }

  function deviceGroup(dr) {
    const c = String(dr.category || '').toLowerCase();
    if (dr.role === 'incomer' || dr.role === 'bus_coupler') return 'Incomers & bus couplers';
    if (dr.role === 'interconnector') return 'Interconnector devices';
    if (/soft/.test(c)) return 'Soft starters';
    if (/star[\s-]*delta|y-d|wye/.test(c)) return 'Star-delta starters';
    if (/dol|direct/.test(c)) return 'DOL starters';
    if (/vsd|drive|inverter/.test(c)) return 'Variable speed drives (VSDs)';
    if (/fuse/.test(c)) return 'Fuse-switch feeders';
    if (/mccb|breaker|acb/.test(c)) return 'MCCB feeders';
    if (/mcb|rcbo/.test(c)) return 'MCB / RCBO ways';
    return 'Other devices';
  }

  const GROUP_ORDER = [
    'Incomers & bus couplers',
    'Fuse-switch feeders',
    'MCCB feeders',
    'MCB / RCBO ways',
    'DOL starters',
    'Star-delta starters',
    'Soft starters',
    'Variable speed drives (VSDs)',
    'Interconnector devices',
    'Other devices',
  ];

  function methodFor(group) {
    if (/VSD/.test(group)) return 'P = P_n·(0.25 + 0.75·I/I_n) + fixed losses (drive part-load curve); accessories I²R';
    if (/Soft/.test(group)) return 'Bypassed in run: P = P_fixed + P_n·(I/I_n)²; thyristor heat during starts averaged per hour';
    if (/Star-delta/.test(group)) return 'Per component P = P_fixed + P_n·(I/I_n)²; line & delta contactors carry I/√3 in run, star contactor open';
    if (/DOL/.test(group)) return 'Per component (breaker/MPCB, contactor, overload): P = P_fixed + P_n·(I/I_n)²';
    if (/Fuse/.test(group)) return 'Fuse-link watts loss × (I/I_n)² + switch contacts';
    return 'P = P_fixed + P_n·(I_op/I_n)² (declared loss at rated current, scaled to operating current)';
  }

  /**
   * @returns {object} model with heat groups, evidence mix, room balance and verdict.
   */
  function buildModel(project, scenarioOverride) {
    const P = window.SGPhysics;
    const CS = window.SGCalcStatement;
    const scenario = scenarioOverride || project.activeScenario || 'normal';
    const e = P.evaluateSwitchgear(project, scenario);
    const t = e.totals;
    const cfg = project.config || {};

    const hbbJointW = e.hbbSegments.reduce((a, s) => a + (s.jointLossW || 0), 0);
    const groups = new Map();
    const addGrade = (g, grade, w) => {
      g.grades[grade] = (g.grades[grade] || 0) + Math.max(0, w);
    };

    // Devices, by type
    let devicesW = 0;
    let rowLinksW = 0;
    e.columns.forEach((cr) => {
      cr.tiers.forEach((tr) => {
        const tier = tr.tier;
        rowLinksW += (tr.takeoffLossW || 0) + (tr.cableLoss ? tr.cableLoss.totalW : 0);
        if (!tr.isActive || tier.role === 'spacer') return;
        const dl = tr.deviceLoss;
        const w = dl ? dl.pTotalW : 0;
        devicesW += w;
        const name = deviceGroup({ role: tier.role, category: tier.category });
        if (!groups.has(name)) groups.set(name, { name, count: 0, w: 0, grades: {}, refs: new Set(), products: new Set(), tags: [] });
        const g = groups.get(name);
        g.count += 1;
        g.w += w;
        g.tags.push(tier.tag);
        if (tier.manufacturer && !/^generic/i.test(tier.manufacturer)) g.products.add(`${tier.manufacturer} ${tier.modelSeries || ''}`.trim());
        (dl ? dl.breakdown : []).forEach((b, i) => {
          const src = CS ? CS.componentSource(b, i, tier) : { grade: 'B', refs: ['S2'] };
          addGrade(g, src.grade, b.opLossW || 0);
          src.refs.forEach((r) => g.refs.add(r));
        });
      });
    });

    const deviceGroups = GROUP_ORDER.filter((n) => groups.has(n)).map((n) => {
      const g = groups.get(n);
      return { ...g, refs: sortRefs(g.refs), products: Array.from(g.products), method: methodFor(n) };
    });

    const linksW = t.totalTakeoffAndJointW - hbbJointW + t.totalInterconnectorCableW;
    const auxW = t.totalAuxW;
    const hbbRms =
      t.totalHbbLenM > 0
        ? Math.sqrt(e.hbbSegments.reduce((a, s) => a + s.currentA * s.currentA * s.lengthM, 0) / t.totalHbbLenM)
        : 0;

    const lines = [
      {
        key: 'hbb',
        name: 'Main horizontal busbar (conductors + splice joints)',
        w: t.totalHbbLossW + hbbJointW,
        method: `P = 3·I²·R_ac·L per segment; R_ac = ${e.hbbRes.rAcT_uOhmPerM.toFixed(1)} µΩ/m at ${e.hbbRes.tempC} °C, ${t.totalHbbLenM.toFixed(2)} m, I_rms ≈ ${hbbRms.toFixed(0)} A`,
        refs: ['S2', 'S3', 'S4'],
        evidence: 'Calculated',
      },
      {
        key: 'vbb',
        name: 'Vertical (dropper) busbars',
        w: t.totalVbbLossW,
        method: `P = 3·I²·R_ac·L per column section; ${t.totalVbbLenM.toFixed(2)} m in total`,
        refs: ['S2', 'S3', 'S4'],
        evidence: 'Calculated',
      },
      {
        key: 'links',
        name: 'Take-off links, risers, joints & internal cables',
        w: linksW,
        method: 'P = 3·I²·R·L for each link / cable + bolted joint resistance (assumed µΩ per joint)',
        refs: ['S2', 'S4'],
        evidence: 'C',
      },
    ];
    deviceGroups.forEach((g) => {
      const tot = Object.values(g.grades).reduce((a, b) => a + b, 0) || 1;
      const mix = ['A', 'B', 'C'].filter((k) => g.grades[k] > 0.005 * tot).map((k) => `${k} ${Math.round((g.grades[k] / tot) * 100)}%`).join(' · ');
      lines.push({
        key: 'dev',
        name: `${g.name} (${g.count}×)`,
        w: g.w,
        method: g.method + (g.products.length ? `. Basis: ${g.products.slice(0, 3).join('; ')}` : ''),
        refs: g.refs,
        evidence: mix || 'B',
        grades: g.grades,
      });
    });
    lines.push({
      key: 'aux',
      name: 'Panel auxiliaries & spare-compartment allowances',
      w: auxW,
      method: 'Fixed allowance (metering, control supplies, panel lighting, heaters off)',
      refs: ['S1'],
      evidence: 'C',
    });

    const totalW = lines.reduce((a, l) => a + l.w, 0);

    // Evidence mix across the whole board (by watts)
    const ev = { Calculated: 0, A: 0, B: 0, C: 0 };
    lines.forEach((l) => {
      if (l.grades) Object.keys(l.grades).forEach((k) => (ev[k] += l.grades[k]));
      else ev[l.evidence] = (ev[l.evidence] || 0) + l.w;
    });

    const margin = Number(cfg.hvacSafetyMarginPct != null ? cfg.hvacSafetyMarginPct : 15);
    const rv = P.calcRoomVentilation(project.room || {}, t.grandTotalKW, margin);

    let action;
    let amount;
    if (rv.verdictCode === 'natural') {
      amount = `Louvres ≥ ${rv.reqLouverAreaM2.toFixed(2)} m² free area, low inlet + high outlet`;
      action = `Natural ventilation is enough. Keep low-level inlet and high-level outlet louvres of at least ${rv.reqLouverAreaM2.toFixed(2)} m² free area each (${rv.louverAreaM2.toFixed(2)} m² specified), about ${rv.stackHeightM.toFixed(1)} m apart vertically.`;
    } else if (rv.verdictCode === 'mechanical') {
      amount = `Fans ${rv.reqFlowLs.toFixed(0)} L/s (${rv.reqFlowM3h.toFixed(0)} m³/h)`;
      action = `Natural ventilation is not enough with ${rv.louverAreaM2.toFixed(2)} m² louvres. Provide duty/standby extract (or supply) fans of about ${rv.reqFlowLs.toFixed(0)} L/s (${rv.reqFlowM3h.toFixed(0)} m³/h, ${rv.ach.toFixed(1)} air changes/h) with matching make-up air louvres.` +
        (rv.reqLouverAreaM2 < 900 ? ` Alternatively, natural ventilation works if both louvres are enlarged to about ${rv.reqLouverAreaM2.toFixed(2)} m² free area each.` : '');
    } else {
      amount = `Cooling ≥ ${rv.designHeatKW.toFixed(1)} kW sensible`;
      action = `Outside air cannot hold the room at ${rv.tMax} °C (ΔT = ${rv.deltaT.toFixed(1)} K${rv.deltaT > 2 ? `, ${rv.ach.toFixed(1)} air changes/h needed` : ''}). Provide active cooling (DX split / chilled water) of at least ${rv.designHeatKW.toFixed(1)} kW sensible capacity (${(rv.designHeatKW * 3412.14).toFixed(0)} BTU/h), duty/standby.`;
    }

    return {
      project,
      scenario,
      scenarioLabel: SCENARIO_LABEL[scenario] || scenario,
      evalRes: e,
      lines,
      totalW,
      grandTotalW: t.grandTotalW,
      evidence: ev,
      margin,
      room: rv,
      action,
      amount,
      refIds: sortRefs(lines.flatMap((l) => l.refs).concat(['S11', 'S12'])),
    };
  }

  // ---------------------------------------------------------------------------
  // Printable page (PDF)
  // ---------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }
  function f(v, d) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function buildBody(m) {
    const REFS = window.SGCalcStatement ? window.SGCalcStatement.REFS : {};
    const rv = m.room;
    const meta = m.project.meta || {};
    const ref = (ids) => ids.filter((id) => REFS[id]).map((id) => `<a class="ce-ref" href="#ref-${id}">[${id}]</a>`).join('');
    const vClass = rv.verdictCode === 'natural' ? 'ok' : rv.verdictCode === 'mechanical' ? 'warn' : 'bad';
    const evTot = Object.values(m.evidence).reduce((a, b) => a + b, 0) || 1;
    const pct = (k) => f((m.evidence[k] / evTot) * 100, 0);
    const h = [];

    h.push(`<div class="ce-head"><div class="ce-kicker">SWITCHROOM COOLING ESTIMATE</div>
      <h1>${esc(meta.projectName || 'LV Switchboard')}</h1>
      <table class="ce-meta"><tr><td>Project no.</td><td>${esc(meta.projectNumber || '—')}</td><td>Scenario</td><td>${esc(m.scenarioLabel)}</td></tr>
      <tr><td>Date</td><td>${esc(new Date().toISOString().slice(0, 10))}</td><td>Purpose</td><td>Screening estimate: is natural ventilation enough, and if not, what cooling and how much</td></tr></table></div>`);

    // Answer first
    h.push(`<div class="ce-verdict ce-${vClass}">
      <div class="ce-verdict-title">${esc(rv.verdictTitle)}</div>
      <div class="ce-kpis">
        <div><span>Switchgear heat</span><strong>${f(m.totalW / 1000, 2)} kW</strong></div>
        <div><span>Room design load</span><strong>${f(rv.designHeatKW, 2)} kW</strong></div>
        <div><span>Air needed</span><strong>${f(rv.reqFlowM3h, 0)} m³/h</strong></div>
        <div><span>Natural capacity</span><strong>${f(rv.natFlowM3h, 0)} m³/h</strong></div>
        <div><span>Cooling needed</span><strong>${esc(m.amount)}</strong></div>
      </div>
      <p>${esc(m.action)}</p></div>`);

    // 1. Heat
    h.push(`<h2>1. Heat generated by the switchgear</h2>`);
    h.push(`<p>Sum of the power losses of every busbar, link and device at its operating current, as BS EN IEC 61439-1 cl. 10.10 and PD IEC TR 60890 require ${ref(['S1', 'S2'])}. Resistive parts scale with (I<sub>op</sub>/I<sub>n</sub>)², so a device at 70 % load gives about half its rated loss.</p>`);
    h.push(`<table class="ce-table"><thead><tr><th>Heat source</th><th>How it is calculated</th><th class="num">Heat (W)</th><th class="num">Share</th><th>Evidence</th></tr></thead><tbody>`);
    m.lines.forEach((l) => {
      if (l.w < 0.05 && l.key !== 'hbb') return;
      h.push(`<tr><td>${esc(l.name)}</td><td>${esc(l.method)}</td><td class="num">${f(l.w, 0)}</td><td class="num">${f((l.w / (m.totalW || 1)) * 100, 0)} %</td><td>${esc(l.evidence)} ${ref(l.refs)}</td></tr>`);
    });
    h.push(`</tbody><tfoot><tr><td colspan="2">Total switchgear heat output</td><td class="num">${f(m.totalW, 0)} W</td><td class="num">${f(m.totalW / 1000, 2)} kW</td><td></td></tr></tfoot></table>`);
    h.push(`<p class="ce-note">Evidence by watts: <strong>${pct('A')} %</strong> manufacturer datasheet (A) · <strong>${pct('Calculated')} %</strong> calculated from conductor size and standard resistivity · <strong>${pct('B')} %</strong> typical values for the product class (B) · <strong>${pct('C')} %</strong> allowances (C). Treat the total as about ±20 % until grade B and C items are replaced with the chosen products' declared losses.</p>`);

    // 2. Room heat balance and cooling
    h.push(`<h2>2. Room heat balance and cooling</h2>`);
    h.push(`<table class="ce-table"><thead><tr><th>Step</th><th>Formula</th><th>Values</th><th class="num">Result</th><th>Ref</th></tr></thead><tbody>
      <tr><td>Design heat load</td><td>Q = P<sub>swgr</sub> × (1 + margin) + other room heat</td><td>${f(rv.baseSwgKW, 2)} × ${f(1 + m.margin / 100, 2)} + ${f(rv.otherHeatKW + rv.auxEquipKW, 2)} kW</td><td class="num"><strong>${f(rv.designHeatKW, 2)} kW</strong></td><td></td></tr>
      <tr><td>Allowed temperature rise</td><td>ΔT = T<sub>room,max</sub> − T<sub>outside</sub></td><td>${f(rv.tMax, 0)} − ${f(rv.tAmb, 0)} °C</td><td class="num">${f(rv.deltaT, 1)} K</td><td>${ref(['S11'])}</td></tr>
      <tr><td>Air needed to remove Q</td><td>V̇ = Q / (ρ·c<sub>p</sub>·ΔT), ρ = 353/T</td><td>${f(rv.designHeatKW, 2)} / (${f(rv.rhoCp, 3)} × ${f(rv.deltaT, 1)})</td><td class="num"><strong>${f(rv.reqFlowM3h, 0)} m³/h</strong><br/>${f(rv.reqFlowLs, 0)} L/s</td><td>${ref(['S11'])}</td></tr>
      <tr><td>Air change rate</td><td>ACH = V̇ / room volume</td><td>${f(rv.reqFlowM3h, 0)} / ${f(rv.volumeM3, 0)} m³ (${f(rv.L, 1)} × ${f(rv.W, 1)} × ${f(rv.H, 1)} m)</td><td class="num">${f(rv.ach, 1)} /h</td><td></td></tr>
      <tr><td>Natural (stack) ventilation</td><td>V̇<sub>nat</sub> = C<sub>d</sub>·(A/√2)·√(2·g·h·ΔT/T)</td><td>C<sub>d</sub> ${f(rv.cd, 2)}, A ${f(rv.louverAreaM2, 2)} m² each low + high, h ${f(rv.stackHeightM, 1)} m</td><td class="num"><strong>${f(rv.natFlowM3h, 0)} m³/h</strong><br/>= ${f(rv.natCapacityKW, 2)} kW</td><td>${ref(['S12', 'S11'])}</td></tr>
      <tr><td>Louvre area for natural ventilation alone</td><td>A = V̇·√2 / (C<sub>d</sub>·√(2·g·h·ΔT/T))</td><td>each of inlet and outlet</td><td class="num">${rv.reqLouverAreaM2 > 900 ? 'not possible' : f(rv.reqLouverAreaM2, 2) + ' m²'}</td><td>${ref(['S12'])}</td></tr>
      <tr><td>Room temperature on natural ventilation</td><td>T = T<sub>out</sub> + (Q/K)<sup>2/3</sup></td><td>with the specified louvres</td><td class="num">${f(rv.estNatRoomTempC, 1)} °C</td><td>${ref(['S12'])}</td></tr>
    </tbody></table>`);
    h.push(`<p class="ce-note"><strong>Decision rule:</strong> natural ventilation if V̇<sub>nat</sub> ≥ V̇ and ACH ≤ 6; mechanical ventilation if ACH ≤ 20 and ΔT ≥ 5 K; otherwise active cooling sized for the full design load. Not included: solar and fabric gains, and heat from other equipment unless entered as "other room heat".</p>`);

    // 3. References
    h.push(`<h2>3. References</h2><table class="ce-table ce-sm"><tbody>`);
    m.refIds.filter((id) => REFS[id]).forEach((id) => {
      const r = REFS[id];
      h.push(`<tr id="ref-${id}"><td><strong>${id}</strong></td><td><a href="${esc(r.url)}">${esc(r.code)}</a> — ${esc(r.title)}</td></tr>`);
    });
    h.push(`</tbody></table><p class="ce-note">Evidence grades: <strong>A</strong> manufacturer datasheet for the named product · <strong>B</strong> typical value for the product class · <strong>C</strong> design allowance or assumption. Full component-by-component working is in the Calc Statement export.</p>`);
    return h.join('\n');
  }

  const CSS = `
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 9.5pt; color: #111827; line-height: 1.35; margin: 0; }
    .ce-wrap { max-width: 980px; margin: 0 auto; padding: 16px; }
    .ce-kicker { font-size: 8.5pt; font-weight: bold; color: #1d4ed8; letter-spacing: .6px; }
    h1 { font-size: 15pt; margin: 2px 0 6px; }
    h2 { font-size: 11.5pt; border-bottom: 1px solid #94a3b8; padding-bottom: 2px; margin: 14px 0 6px; page-break-after: avoid; }
    p { margin: 4px 0; }
    .ce-meta { width: 100%; border-collapse: collapse; font-size: 8.8pt; }
    .ce-meta td { border: 1px solid #cbd5e1; padding: 3px 6px; }
    .ce-meta td:nth-child(odd) { background: #f1f5f9; font-weight: bold; width: 12%; }
    .ce-table { width: 100%; border-collapse: collapse; margin: 5px 0 8px; font-size: 8.8pt; }
    .ce-table th, .ce-table td { border: 1px solid #64748b; padding: 3px 5px; vertical-align: top; text-align: left; }
    .ce-table th { background: #e2e8f0; }
    .ce-table .num { text-align: right; white-space: nowrap; }
    .ce-table tfoot td { background: #f1f5f9; font-weight: bold; }
    .ce-sm { font-size: 8pt; }
    .ce-note { font-size: 8.5pt; color: #334155; }
    .ce-ref { color: #1d4ed8; text-decoration: none; font-size: 8pt; font-weight: bold; }
    .ce-verdict { border: 2px solid; padding: 8px 10px; margin: 10px 0; page-break-inside: avoid; }
    .ce-verdict-title { font-weight: bold; font-size: 12pt; margin-bottom: 6px; }
    .ce-kpis { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
    .ce-kpis div { flex: 1 1 120px; background: #fff; border: 1px solid #cbd5e1; padding: 4px 6px; }
    .ce-kpis span { display: block; font-size: 7.8pt; color: #475569; }
    .ce-kpis strong { font-size: 10.5pt; }
    .ce-ok { border-color: #16a34a; background: #f0fdf4; }
    .ce-warn { border-color: #d97706; background: #fffbeb; }
    .ce-bad { border-color: #dc2626; background: #fef2f2; }
    .ce-toolbar { position: sticky; top: 0; background: #0f172a; color: #fff; padding: 8px 16px; display: flex; gap: 10px; align-items: center; }
    .ce-toolbar button { background: #2563eb; color: #fff; border: 0; padding: 6px 12px; border-radius: 4px; cursor: pointer; }
    @media print { .ce-toolbar { display: none; } .ce-wrap { padding: 0; max-width: none; } }
  `;

  function buildHTMLDocument(project, scenario) {
    const m = buildModel(project, scenario);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${esc((project.meta && project.meta.projectName) || 'Switchboard')} — Cooling Estimate</title><style>${CSS}</style></head>
<body><div class="ce-toolbar"><strong>Switchroom Cooling Estimate</strong><button onclick="window.print()">Print / Save as PDF</button></div><div class="ce-wrap">${buildBody(m)}</div></body></html>`;
  }

  function openPrintable(project, scenario) {
    const html = buildHTMLDocument(project, scenario);
    const w = window.open('', '_blank');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      return true;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${String((project.meta && project.meta.projectNumber) || 'switchgear').replace(/[^a-z0-9_-]/gi, '_')}_Cooling_Estimate.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return false;
  }

  return { buildModel, buildBody, buildHTMLDocument, openPrintable };
})();
