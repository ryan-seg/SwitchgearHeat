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

  // ---------------------------------------------------------------------------
  // Number formatting shared by the register (plain text) and the page.
  // ---------------------------------------------------------------------------
  function f(v, d) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const uO = (ohm) => f(ohm * 1e6, 2); // Ω → µΩ text

  /** Plain-text derivation of a tier's operating current. */
  function currentBasis(tier, tr, cfg) {
    const d = tr.currentDetail;
    const I = f(tr.iOp, 1);
    if (tier.role === 'incomer') return `I_op = section load ÷ closed incomers = ${I} A`;
    if (tier.role === 'bus_coupler') return `I_op = through-current between sections = ${I} A`;
    if (tier.role === 'interconnector') return `I_op = transfer current to the other board = ${I} A`;
    if (!d) return `I_op = ${I} A`;
    const parts = [];
    if (d.mode === 'kw') {
      const uTxt = d.is1or2P ? `${f(cfg.voltageV / Math.sqrt(3), 0)} V` : `√3 × ${cfg.voltageV} V`;
      parts.push(`I_FLC = ${f(d.kw, 2)} kW × 1000 / (${uTxt} × PF ${d.pf} × η ${d.eff}) = ${f(d.iFlcA, 1)} A`);
      if (d.kind === 'starter') {
        const m = d.noLoadPct / 100;
        parts.push(`I_run = I_FLC × √(m² + (1 − m²)·p²), m = ${f(m, 2)}, p = ${f(d.loadFraction, 2)} → ${f(d.iFlcA * Math.sqrt(m * m + (1 - m * m) * d.loadFraction * d.loadFraction), 1)} A`);
      } else if (d.kind === 'vsd') {
        parts.push(`I_run = I_FLC × p × √(1 + THDi²) = ${f(d.iFlcA, 1)} × ${f(d.loadFraction, 2)} × √(1 + ${f(d.thdiPct / 100, 2)}²) = ${f(d.iFlcA * d.loadFraction * d.harmonicFactor, 1)} A`);
      } else {
        parts.push(`I_run = I_FLC × p = ${f(d.iFlcA, 1)} × ${f(d.loadFraction, 2)} = ${f(d.iFlcA * d.loadFraction, 1)} A`);
      }
    } else if (d.mode === 'load_pct') {
      parts.push(`I_run = ${f(d.iBaseA, 0)} A × ${f(d.loadFraction * 100, 0)} % = ${f(d.iRunA, 1)} A`);
    } else if (Math.abs(d.loadFraction - 1) > 1e-6) {
      parts.push(`I_run = ${f(d.iBaseA, 1)} A scheduled × ${f(d.loadFraction, 2)} = ${f(d.iBaseA * d.loadFraction, 1)} A`);
    } else if (!d.futureFactor && !d.hasDutyAdjustment) {
      return `I_op = ${I} A (scheduled load)`;
    } else {
      parts.push(`I_run = ${f(d.iBaseA, 1)} A scheduled`);
    }
    if (d.futureFactor) parts.push(`× future growth ${f(d.futureFactor, 2)} = ${f(d.iRunA, 1)} A`);
    if (d.hasDutyAdjustment) {
      parts.push(`thermal-equivalent I_op = √(d·I_run²${d.startDutyFrac > 0 ? ' + (n·t/3600)·(k·I_FLC)²' : ''}), d = ${f(d.runFraction, 2)}${d.startDutyFrac > 0 ? `, ${d.startsPerHour} starts/h × ${d.startTimeS} s at ${d.startMultiple} × FLC` : ''}`);
    }
    parts.push(`I_op = ${I} A`);
    return parts.join('; ');
  }

  /**
   * @returns {object} model with heat lines, structured working, calculation
   *   register (every calculated value with equation and values), room balance and verdict.
   */
  function buildModel(project, scenarioOverride) {
    const P = window.SGPhysics;
    const CS = window.SGCalcStatement;
    const scenario = scenarioOverride || project.activeScenario || 'normal';
    const e = P.evaluateSwitchgear(project, scenario);
    const t = e.totals;
    const cfg = project.config || {};
    const nCond = cfg.poles === '1P' ? 2 : 3;

    // ---------- structured working ----------
    const resOf = (label, r) => ({
      label,
      material: r.material ? r.material.name : 'Copper',
      rho20: r.material ? r.material.rho20 : 0.017241,
      alpha20: r.material ? r.material.alpha20 : 0.00393,
      areaMm2: r.areaMm2,
      tempC: r.tempC,
      tempFactor: r.tempFactor,
      rDc20: r.rDc20,
      rDcT: r.rDcT,
      kAc: r.kAcUsed,
      kAcMode: r.acFactorMode,
      rAc: r.rAcT,
    });
    const busRes = [resOf('Main horizontal busbar (HBB)', e.hbbRes)];
    const vbbResKey = new Map();
    e.columns.forEach((cr) => {
      if (!cr.vbbRes || !cr.vbbSegments || !cr.vbbSegments.length) return;
      const k = `${cr.vbbRes.areaMm2}|${cr.vbbRes.tempC}|${cr.vbbRes.kAcUsed}|${cr.vbbRes.rAcT}`;
      if (!vbbResKey.has(k)) {
        vbbResKey.set(k, busRes.length);
        busRes.push(resOf(`Vertical busbar ${cr.vbbRes.areaMm2} mm²`, cr.vbbRes));
      }
    });

    const hbbSegs = e.hbbSegments.map((s) => {
      const nW = s.wPerMTotal - nCond * s.wPerMPhase;
      return {
        label: `${s.fromColName} → ${s.toColName}`,
        I: s.currentA,
        L: s.lengthM,
        rAc: e.hbbRes.rAcT,
        n: nCond,
        neutralWPerM: Math.max(0, nW),
        wPerM: s.wPerMTotal,
        condW: s.lossW,
        jointR: s.currentA > 0 ? s.jointLossW / (3 * s.currentA * s.currentA) : (Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5) * 1e-6),
        jointW: s.jointLossW,
        W: s.lossW + s.jointLossW,
      };
    });
    const vbbSecs = [];
    e.columns.forEach((cr) => {
      (cr.vbbSegments || []).forEach((v) => {
        vbbSecs.push({
          label: `${cr.col.name}: ${v.fromLabel} → ${v.toLabel}`,
          resIdx: vbbResKey.get(`${cr.vbbRes.areaMm2}|${cr.vbbRes.tempC}|${cr.vbbRes.kAcUsed}|${cr.vbbRes.rAcT}`),
          I: v.currentA,
          L: v.lengthM,
          rAc: cr.vbbRes.rAcT,
          n: nCond,
          neutralWPerM: Math.max(0, v.wPerMTotal - nCond * v.wPerMPhase),
          wPerM: v.wPerMTotal,
          W: v.lossW,
        });
      });
    });

    const links = [];
    const groups = new Map();
    const spacers = [];
    e.columns.forEach((cr) => {
      cr.tiers.forEach((tr) => {
        const tier = tr.tier;
        const lw = tr.takeoffLossW || 0;
        if (lw > 1e-6) {
          const d = tr.takeoffDetail;
          if (d && Math.abs(d.conductorW + d.jointW - lw) < 0.01) {
            links.push({
              tag: tier.tag,
              type: d.type === 'riser' ? 'Incomer riser + 2 joint sets' : d.type === 'coupler' ? 'Bus-coupler joints (2 sets)' : 'Take-off link + 1 joint set',
              I: d.currentA, L: d.lengthM, rAc: d.rAcT, area: d.areaMm2, n: d.conductors, wPerM: d.wPerM, condW: d.conductorW,
              jointN: d.jointSets * d.jointConductors, jointR: d.jointR, jointW: d.jointW, W: lw,
            });
          } else {
            links.push({ tag: tier.tag, type: 'Link + joints', I: tr.iOp, L: 0, rAc: 0, n: 0, wPerM: 0, condW: 0, jointN: 0, jointR: 0, jointW: lw, W: lw });
          }
        }
        if (tr.cableLoss && tr.cableLoss.totalW > 1e-6) {
          links.push({ tag: tier.tag, type: 'Internal cable', I: tr.iOp, L: tr.cableLoss.lengthM, rAc: 0, n: 3, wPerM: tr.cableLoss.wPerM, condW: tr.cableLoss.totalW, jointN: 0, jointR: 0, jointW: 0, W: tr.cableLoss.totalW, cable: true });
        }
        if (tier.role === 'spacer') {
          const w = tr.deviceLoss ? tr.deviceLoss.pTotalW : 0;
          if (w > 1e-6) spacers.push({ tag: tier.tag, desc: tier.description || tier.category || 'Spare / auxiliary', W: w });
          return;
        }
        if (!tr.isActive) return;
        const dl = tr.deviceLoss;
        const w = dl ? dl.pTotalW : 0;
        const name = deviceGroup({ role: tier.role, category: tier.category });
        if (!groups.has(name)) groups.set(name, { name, count: 0, w: 0, grades: {}, refs: new Set(), products: new Set(), devices: [] });
        const g = groups.get(name);
        g.count += 1;
        g.w += w;
        if (tier.manufacturer && !/^generic/i.test(tier.manufacturer)) g.products.add(`${tier.manufacturer} ${tier.modelSeries || ''}`.trim());
        const comps = (dl ? dl.breakdown : []).map((b, i) => {
          const src = CS ? CS.componentSource(b, i, tier) : { grade: 'B', refs: ['S2'], basis: '' };
          g.grades[src.grade] = (g.grades[src.grade] || 0) + Math.max(0, b.opLossW || 0);
          src.refs.forEach((r) => g.refs.add(r));
          const scr = /SCR conduction/.test(b.name);
          const model = scr ? 'scr' : b.lossModel === 'vsd_efficiency' ? 'vsd' : Number(b.ratedLossW) > 0 ? 'quad' : 'fixed';
          const poleScale = model === 'quad' ? (dl.poleScale || 1) : 1;
          return {
            name: b.name, model,
            In: b.ratedCurrentA != null ? b.ratedCurrentA : dl.iRated,
            Pn: Number(b.ratedLossW) || 0,
            Pfix: Number(b.fixedLossW) || 0,
            poleScale,
            r: b.loadRatio != null ? b.loadRatio : dl.loadRatio,
            W: b.opLossW || 0,
            grade: src.grade, refs: src.refs, basis: src.basis,
          };
        });
        g.devices.push({ tag: tier.tag, desc: tier.description || tier.category, iOp: tr.iOp, iBasis: currentBasis(tier, tr, cfg), comps, W: w });
      });
    });

    const deviceGroups = GROUP_ORDER.filter((n) => groups.has(n)).map((n) => {
      const g = groups.get(n);
      return { ...g, refs: sortRefs(g.refs), products: Array.from(g.products), method: methodFor(n) };
    });

    const hbbW = hbbSegs.reduce((a, s) => a + s.W, 0);
    const vbbW = vbbSecs.reduce((a, s) => a + s.W, 0);
    const linksW = links.reduce((a, s) => a + s.W, 0);
    const auxCfgW = Math.max(0, Number(cfg.auxiliaryLossesW) || 0);
    const auxW = auxCfgW + spacers.reduce((a, s) => a + s.W, 0);
    const hbbRms = t.totalHbbLenM > 0 ? Math.sqrt(e.hbbSegments.reduce((a, s) => a + s.currentA * s.currentA * s.lengthM, 0) / t.totalHbbLenM) : 0;

    // ---------- calculation register ----------
    const calcs = [];
    const reg = (o) => {
      const id = `C${calcs.length + 1}`;
      calcs.push({ id, refs: [], ...o });
      return id;
    };
    const resIds = busRes.map((r, ri) =>
      reg({
        kind: 'res', idx: ri,
        title: `AC resistance per metre — ${r.label}`,
        eq: 'R_dc,20 = ρ20 / A;  R_dc,T = R_dc,20 × (1 + α20·(T − 20));  R_ac = k_ac × R_dc,T',
        subst: `ρ20 = ${r.rho20} Ω·mm²/m (${r.material}), A = ${f(r.areaMm2, 0)} mm² → R_dc,20 = ${uO(r.rDc20)} µΩ/m;  × (1 + ${r.alpha20} × (${r.tempC} − 20)) = × ${f(r.tempFactor, 4)} → R_dc,T = ${uO(r.rDcT)} µΩ/m;  × k_ac ${f(r.kAc, 3)} (${r.kAcMode === 'manual' ? 'entered' : 'calculated, IEC 60287-1-1'})`,
        result: uO(r.rAc), unit: 'µΩ/m per phase',
        refs: ['S3', 'S4', 'S5'],
      })
    );
    const condTxt = nCond === 2 ? '2' : '3';
    const hbbId = reg({
      kind: 'hbb',
      title: 'Main horizontal busbar — heat per segment',
      eq: `P = ${condTxt}·I²·R_ac·L (+ neutral (k_N·I)²·R_N·L)  +  joints 3·I²·R_joint (one splice per panel boundary)`,
      subst: `R_ac = ${uO(e.hbbRes.rAcT)} µΩ/m (${resIds[0]}), I from Kirchhoff current balance along the busbar; see table`,
      table: {
        head: ['Segment', 'I (A)', 'L (m)', 'W/m', 'Conductor W', 'R_joint (µΩ)', 'Joint W', 'Total W'],
        rows: hbbSegs.map((s) => [s.label, f(s.I, 1), f(s.L, 3), f(s.wPerM, 2), f(s.condW, 2), uO(s.jointR), f(s.jointW, 2), f(s.W, 2)]),
        foot: ['Total', '', f(t.totalHbbLenM, 2), '', f(hbbSegs.reduce((a, s) => a + s.condW, 0), 2), '', f(hbbSegs.reduce((a, s) => a + s.jointW, 0), 2), f(hbbW, 2)],
      },
      result: f(hbbW, 1), unit: 'W',
      refs: ['S2', 'S4'],
    });
    const vbbId = reg({
      kind: 'vbb',
      title: 'Vertical busbars — heat per section',
      eq: `P = ${condTxt}·I²·R_ac·L (+ neutral), I = sum of the loads below that section`,
      subst: busRes.length > 1 ? `R_ac = ${busRes.slice(1).map((r, i) => `${uO(r.rAc)} µΩ/m (${resIds[i + 1]})`).join(', ')}; see table` : 'see table',
      table: {
        head: ['Section', 'I (A)', 'L (m)', 'R_ac (µΩ/m)', 'W/m', 'Heat W'],
        rows: vbbSecs.map((v) => [v.label, f(v.I, 1), f(v.L, 3), uO(v.rAc), f(v.wPerM, 2), f(v.W, 2)]),
        foot: ['Total', '', f(t.totalVbbLenM, 2), '', '', f(vbbW, 2)],
      },
      result: f(vbbW, 1), unit: 'W',
      refs: ['S2', 'S4'],
    });
    const linksId = reg({
      kind: 'links',
      title: 'Take-off links, incomer risers, joints and internal cables',
      eq: 'P = n·I²·R_ac·L  +  N_joints·I²·R_joint;  cables P = W/m × L',
      subst: `R_ac of each link from its copper size by the method of ${resIds[0]}; take-off link length ${f(Number(cfg.takeoffTailLengthM != null ? cfg.takeoffTailLengthM : 0.35), 2)} m, R_joint = ${f(Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5), 1)} µΩ per bolted joint (design assumption)`,
      table: {
        head: ['Ref', 'Type', 'I (A)', 'L (m)', 'A (mm²)', 'R_ac (µΩ/m)', 'Conductor W', 'Joints × R_joint', 'Joint W', 'Total W'],
        rows: links.map((l) => [l.tag, l.type, f(l.I, 1), f(l.L, 2), l.area ? f(l.area, 0) : '—', l.cable ? '—' : uO(l.rAc), f(l.condW, 2), l.jointN ? `${l.jointN} × ${uO(l.jointR)} µΩ` : '—', f(l.jointW, 2), f(l.W, 2)]),
        foot: ['Total', '', '', '', '', '', '', '', '', f(linksW, 2)],
      },
      result: f(linksW, 1), unit: 'W',
      refs: ['S2', 'S4'],
    });
    const groupIds = deviceGroups.map((g, gi) => {
      const rows = [];
      g.devices.forEach((d) => {
        rows.push({ sub: true, cells: [`${d.tag} — ${d.desc}`, d.iBasis] });
        d.comps.forEach((c) => {
          let scal;
          if (c.model === 'scr') scal = 'starts averaged over 1 h';
          else if (c.model === 'vsd') scal = `P_n × (0.25 + 0.75 × ${f(c.r, 3)}) = P_n × ${f(0.25 + 0.75 * c.r, 3)}`;
          else if (c.model === 'quad') scal = `P_n × (${f(d.iOp, 1)} / ${f(c.In, 1)})² = P_n × ${f(c.r * c.r, 3)}${Math.abs(c.poleScale - 1) > 0.01 ? ` × ${f(c.poleScale, 2)} poles` : ''}`;
          else scal = 'fixed while energised';
          rows.push([c.name, f(c.In, 1), f(c.Pn, 2), f(c.Pfix, 2), scal, f(c.W, 2), `${c.grade} [${c.refs.join(', ')}]`]);
        });
        rows.push({ subtotal: true, cells: [`Subtotal ${d.tag}`, f(d.W, 2)] });
      });
      return reg({
        kind: 'group', idx: gi,
        title: `${g.name} — ${g.count} device${g.count > 1 ? 's' : ''}`,
        eq: `Per component P = P_fixed + P_n·(I_op/I_n)²${/VSD/.test(g.name) ? '; drive power stage P = P_n·(0.25 + 0.75·I_op/I_n)' : ''}${/Soft/.test(g.name) ? '; thyristors during starts 3 × 1.5 V × I_start × n·t/3600' : ''}`,
        subst: 'I_op for each device is derived on its first row; P_n, I_n and P_fixed are the declared values with their evidence grade and source',
        table: { head: ['Component', 'I_n (A)', 'P_n (W)', 'P_fixed (W)', 'Scaling', 'Heat (W)', 'Evidence'], rows, foot: ['Group total', '', '', '', '', f(g.w, 2), ''] },
        result: f(g.w, 1), unit: 'W',
        refs: g.refs,
      });
    });
    const auxId = reg({
      kind: 'aux',
      title: 'Panel auxiliaries and spare-compartment allowances',
      eq: 'P = auxiliary allowance + Σ spare / auxiliary compartment allowances',
      subst: `${f(auxCfgW, 1)} W${spacers.map((s) => ` + ${f(s.W, 1)} W (${s.tag})`).join('')}`,
      result: f(auxW, 1), unit: 'W',
      refs: ['S1'],
    });

    const lines = [
      { key: 'hbb', name: 'Main horizontal busbar (conductors + splice joints)', w: hbbW, calc: hbbId,
        method: `P = 3·I²·R_ac·L per segment; R_ac = ${e.hbbRes.rAcT_uOhmPerM.toFixed(1)} µΩ/m at ${e.hbbRes.tempC} °C, ${t.totalHbbLenM.toFixed(2)} m, I_rms ≈ ${hbbRms.toFixed(0)} A`,
        refs: ['S2', 'S3', 'S4'], evidence: 'Calculated' },
      { key: 'vbb', name: 'Vertical (dropper) busbars', w: vbbW, calc: vbbId,
        method: `P = 3·I²·R_ac·L per column section; ${t.totalVbbLenM.toFixed(2)} m in total`,
        refs: ['S2', 'S3', 'S4'], evidence: 'Calculated' },
      { key: 'links', name: 'Take-off links, risers, joints & internal cables', w: linksW, calc: linksId,
        method: 'P = 3·I²·R·L for each link / cable + bolted joint resistance (assumed µΩ per joint)',
        refs: ['S2', 'S4'], evidence: 'C' },
    ];
    deviceGroups.forEach((g, i) => {
      const tot = Object.values(g.grades).reduce((a, b) => a + b, 0) || 1;
      const mix = ['A', 'B', 'C'].filter((k) => g.grades[k] > 0.005 * tot).map((k) => `${k} ${Math.round((g.grades[k] / tot) * 100)}%`).join(' · ');
      lines.push({ key: 'dev', name: `${g.name} (${g.count}×)`, w: g.w, calc: groupIds[i],
        method: g.method + (g.products.length ? `. Basis: ${g.products.slice(0, 3).join('; ')}` : ''),
        refs: g.refs, evidence: mix || 'B', grades: g.grades });
    });
    lines.push({ key: 'aux', name: 'Panel auxiliaries & spare-compartment allowances', w: auxW, calc: auxId,
      method: 'Fixed allowance (metering, control supplies, panel lighting, heaters off)', refs: ['S1'], evidence: 'C' });

    const totalW = lines.reduce((a, l) => a + l.w, 0);
    const shown = lines.filter((l) => l.w >= 0.05 || l.key === 'hbb');
    const totalId = reg({
      kind: 'total',
      title: 'Total switchgear heat output',
      eq: 'P_swgr = Σ heat of every source',
      subst: shown.map((l) => `${f(l.w, 1)} (${l.calc})`).join(' + '),
      result: `${f(totalW, 1)} W = ${f(totalW / 1000, 3)}`, unit: 'kW',
      refs: ['S1', 'S2'],
    });

    const ev = { Calculated: 0, A: 0, B: 0, C: 0 };
    lines.forEach((l) => {
      if (l.grades) Object.keys(l.grades).forEach((k) => (ev[k] += l.grades[k]));
      else ev[l.evidence] = (ev[l.evidence] || 0) + l.w;
    });
    const evTot = Object.values(ev).reduce((a, b) => a + b, 0) || 1;
    const evId = reg({
      kind: 'ev',
      title: 'Evidence mix by watts',
      eq: 'share = Σ watts with that evidence grade / total watts',
      subst: ['A', 'Calculated', 'B', 'C'].map((k) => `${k}: ${f(ev[k], 1)} / ${f(evTot, 1)}`).join(';  '),
      result: ['A', 'Calculated', 'B', 'C'].map((k) => `${k} ${f((ev[k] / evTot) * 100, 0)} %`).join(' · '), unit: '',
    });

    // ---------- room heat balance ----------
    const margin = Number(cfg.hvacSafetyMarginPct != null ? cfg.hvacSafetyMarginPct : 15);
    const rv = P.calcRoomVentilation(project.room || {}, t.grandTotalKW, margin);
    const tMean = (rv.tAmb + Math.max(rv.tAmb + 1, rv.tMax)) / 2;
    const sqrtTerm = Math.sqrt((2 * 9.81 * rv.stackHeightM * rv.deltaT) / (rv.tAmb + 273.15));
    const kNat = rv.cd * (rv.louverAreaM2 / Math.SQRT2) * rv.rhoCp * Math.sqrt((2 * 9.81 * rv.stackHeightM) / (rv.tAmb + 273.15));
    const c = {};
    c.Q = reg({ kind: 'room', key: 'Q', title: 'Room design heat load', eq: 'Q = P_swgr × (1 + margin/100) + other room heat + auxiliary equipment',
      subst: `${f(rv.baseSwgKW, 3)} kW${rv.useOverride ? ' (override)' : ` (${totalId})`} × (1 + ${f(margin, 1)}/100) + ${f(rv.otherHeatKW, 3)} + ${f(rv.auxEquipKW, 3)}`,
      result: f(rv.designHeatKW, 3), unit: 'kW' });
    c.dT = reg({ kind: 'room', key: 'dT', title: 'Allowed temperature rise', eq: 'ΔT = T_room,max − T_outside', subst: `${f(rv.tMax, 1)} − ${f(rv.tAmb, 1)}`, result: f(rv.deltaT, 1), unit: 'K', refs: ['S11'] });
    c.rho = reg({ kind: 'room', key: 'rho', title: 'Air density and heat capacity', eq: 'ρ = 353 / (T_mean + 273.15);  ρ·c_p with c_p = 1.005 kJ/kg·K', subst: `T_mean = (${f(rv.tAmb, 1)} + ${f(Math.max(rv.tAmb + 1, rv.tMax), 1)}) / 2 = ${f(tMean, 1)} °C → ρ = 353 / ${f(tMean + 273.15, 2)} = ${f(rv.rhoAir, 4)} kg/m³;  × 1.005`, result: f(rv.rhoCp, 4), unit: 'kJ/m³·K', refs: ['S11'] });
    c.V = reg({ kind: 'room', key: 'V', title: 'Ventilation airflow needed to remove Q', eq: 'V = Q / (ρ·c_p·ΔT);  L/s = V × 1000;  m³/h = V × 3600', subst: `${f(rv.designHeatKW, 3)} / (${f(rv.rhoCp, 4)} × ${f(rv.deltaT, 1)}) = ${f(rv.reqFlowM3s, 4)} m³/s`, result: `${f(rv.reqFlowLs, 0)} L/s = ${f(rv.reqFlowM3h, 0)}`, unit: 'm³/h', refs: ['S11'] });
    c.ach = reg({ kind: 'room', key: 'ach', title: 'Air change rate', eq: 'ACH = V (m³/h) / (L × W × H)', subst: `${f(rv.reqFlowM3h, 1)} / (${f(rv.L, 2)} × ${f(rv.W, 2)} × ${f(rv.H, 2)} = ${f(rv.volumeM3, 1)} m³)`, result: f(rv.ach, 2), unit: 'per hour' });
    c.nat = reg({ kind: 'room', key: 'nat', title: 'Natural (stack-effect) ventilation through the louvres', eq: 'V_nat = C_d × (A/√2) × √(2·g·h·ΔT / (T_out + 273.15));  capacity = V_nat × ρ·c_p × ΔT', subst: `${f(rv.cd, 2)} × (${f(rv.louverAreaM2, 3)}/√2) × √(2 × 9.81 × ${f(rv.stackHeightM, 2)} × ${f(rv.deltaT, 1)} / ${f(rv.tAmb + 273.15, 2)}) = ${f(rv.cd, 2)} × ${f(rv.louverAreaM2 / Math.SQRT2, 4)} × ${f(sqrtTerm, 4)} = ${f(rv.natFlowM3s, 4)} m³/s = ${f(rv.natFlowM3h, 0)} m³/h;  × ${f(rv.rhoCp, 4)} × ${f(rv.deltaT, 1)}`, result: `${f(rv.natFlowM3h, 0)} m³/h = ${f(rv.natCapacityKW, 3)}`, unit: 'kW', refs: ['S12', 'S11'] });
    c.area = reg({ kind: 'room', key: 'area', title: 'Louvre free area for natural ventilation alone (each of inlet and outlet)', eq: 'A = V × √2 / (C_d × √(2·g·h·ΔT / (T_out + 273.15)))', subst: `${f(rv.reqFlowM3s, 4)} × 1.4142 / (${f(rv.cd, 2)} × ${f(sqrtTerm, 4)})`, result: rv.reqLouverAreaM2 > 900 ? 'not possible (ΔT ≤ 0.5 K)' : f(rv.reqLouverAreaM2, 3), unit: rv.reqLouverAreaM2 > 900 ? '' : 'm²', refs: ['S12'] });
    c.tNat = reg({ kind: 'room', key: 'tNat', title: 'Room temperature on natural ventilation with the specified louvres', eq: 'K = C_d × (A/√2) × ρ·c_p × √(2·g·h / (T_out + 273.15));  T = T_out + (Q/K)^(2/3)', subst: `K = ${f(rv.cd, 2)} × ${f(rv.louverAreaM2 / Math.SQRT2, 4)} × ${f(rv.rhoCp, 4)} × √(2 × 9.81 × ${f(rv.stackHeightM, 2)} / ${f(rv.tAmb + 273.15, 2)}) = ${f(kNat, 4)} kW/K^1.5;  T = ${f(rv.tAmb, 1)} + (${f(rv.designHeatKW, 3)} / ${f(kNat, 4)})^(2/3)`, result: f(rv.estNatRoomTempC, 2), unit: '°C', refs: ['S12'] });
    const yn = (b) => (b ? 'yes' : 'no');
    c.verdict = reg({ kind: 'room', key: 'verdict', title: 'Cooling type decision', eq: '1) ΔT ≤ 2 K → active cooling;  2) V_nat ≥ V and ACH ≤ 6 → natural;  3) ACH ≤ 20 and ΔT ≥ 5 K → mechanical;  else active cooling',
      subst: `1) ${f(rv.deltaT, 1)} ≤ 2? ${yn(rv.deltaT <= 2)};  2) ${f(rv.natFlowM3h, 0)} ≥ ${f(rv.reqFlowM3h, 0)}? ${yn(rv.natFlowM3s >= rv.reqFlowM3s)}, ${f(rv.ach, 2)} ≤ 6? ${yn(rv.ach <= 6)};  3) ${f(rv.ach, 2)} ≤ 20? ${yn(rv.ach <= 20)}, ${f(rv.deltaT, 1)} ≥ 5? ${yn(rv.deltaT >= 5)}`,
      result: rv.verdictTitle, unit: '' });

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
      calcs,
      ids: { total: totalId, ev: evId, res: resIds, ...c },
      work: { busRes, hbbSegs, vbbSecs, links, deviceGroups, auxCfgW, spacers, nCond },
      refIds: sortRefs(lines.flatMap((l) => l.refs).concat(['S5', 'S11', 'S12'])),
    };
  }

  // ---------------------------------------------------------------------------
  // Printable page (PDF)
  // ---------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  function buildBody(m) {
    const REFS = window.SGCalcStatement ? window.SGCalcStatement.REFS : {};
    const rv = m.room;
    const id = m.ids;
    const meta = m.project.meta || {};
    const ref = (ids) => ids.filter((x) => REFS[x]).map((x) => `<a class="ce-ref" href="#ref-${x}">[${x}]</a>`).join('');
    const cl = (x) => `<a class="ce-calc" href="#calc-${x}">${x}</a>`;
    const vClass = rv.verdictCode === 'natural' ? 'ok' : rv.verdictCode === 'mechanical' ? 'warn' : 'bad';
    const evTot = Object.values(m.evidence).reduce((a, b) => a + b, 0) || 1;
    const pct = (k) => f((m.evidence[k] / evTot) * 100, 0);
    const h = [];

    h.push(`<div class="ce-head"><div class="ce-kicker">SWITCHROOM COOLING ESTIMATE</div>
      <h1>${esc(meta.projectName || 'LV Switchboard')}</h1>
      <table class="ce-meta"><tr><td>Project no.</td><td>${esc(meta.projectNumber || '—')}</td><td>Scenario</td><td>${esc(m.scenarioLabel)}</td></tr>
      <tr><td>Date</td><td>${esc(new Date().toISOString().slice(0, 10))}</td><td>Purpose</td><td>Screening estimate: is natural ventilation enough, and if not, what cooling and how much</td></tr></table>
      <p class="ce-note">Every calculated figure carries a calculation number (e.g. ${cl('C1')}). The calculation register at the end gives its equation, the values substituted and the result.</p></div>`);

    const amountCalc = rv.verdictCode === 'natural' ? id.area : rv.verdictCode === 'mechanical' ? id.V : id.Q;
    h.push(`<div class="ce-verdict ce-${vClass}">
      <div class="ce-verdict-title">${esc(rv.verdictTitle)} ${cl(id.verdict)}</div>
      <div class="ce-kpis">
        <div><span>Switchgear heat ${cl(id.total)}</span><strong>${f(m.totalW / 1000, 2)} kW</strong></div>
        <div><span>Room design load ${cl(id.Q)}</span><strong>${f(rv.designHeatKW, 2)} kW</strong></div>
        <div><span>Air needed ${cl(id.V)}</span><strong>${f(rv.reqFlowM3h, 0)} m³/h</strong></div>
        <div><span>Natural capacity ${cl(id.nat)}</span><strong>${f(rv.natFlowM3h, 0)} m³/h</strong></div>
        <div><span>Cooling needed ${cl(amountCalc)}</span><strong>${esc(m.amount)}</strong></div>
      </div>
      <p>${esc(m.action)}</p></div>`);

    h.push(`<h2>1. Heat generated by the switchgear</h2>`);
    h.push(`<p>Sum of the power losses of every busbar, link and device at its operating current, as BS EN IEC 61439-1 cl. 10.10 and PD IEC TR 60890 require ${ref(['S1', 'S2'])}. Resistive parts scale with (I<sub>op</sub>/I<sub>n</sub>)², so a device at 70 % load gives about half its rated loss.</p>`);
    h.push(`<table class="ce-table"><thead><tr><th>Heat source</th><th>How it is calculated</th><th class="num">Heat (W)</th><th class="num">Share</th><th>Evidence</th><th>Calc</th></tr></thead><tbody>`);
    m.lines.forEach((l) => {
      if (l.w < 0.05 && l.key !== 'hbb') return;
      h.push(`<tr><td>${esc(l.name)}</td><td>${esc(l.method)}</td><td class="num">${f(l.w, 0)}</td><td class="num">${f((l.w / (m.totalW || 1)) * 100, 0)} %</td><td>${esc(l.evidence)} ${ref(l.refs)}</td><td>${cl(l.calc)}</td></tr>`);
    });
    h.push(`</tbody><tfoot><tr><td colspan="2">Total switchgear heat output</td><td class="num">${f(m.totalW, 0)} W</td><td class="num">${f(m.totalW / 1000, 2)} kW</td><td></td><td>${cl(id.total)}</td></tr></tfoot></table>`);
    h.push(`<p class="ce-note">Evidence by watts ${cl(id.ev)}: <strong>${pct('A')} %</strong> manufacturer datasheet (A) · <strong>${pct('Calculated')} %</strong> calculated from conductor size and standard resistivity · <strong>${pct('B')} %</strong> typical values for the product class (B) · <strong>${pct('C')} %</strong> allowances (C). Treat the total as about ±20 % until grade B and C items are replaced with the chosen products' declared losses.</p>`);

    h.push(`<h2>2. Room heat balance and cooling</h2>`);
    h.push(`<table class="ce-table"><thead><tr><th>Step</th><th>Formula</th><th>Values</th><th class="num">Result</th><th>Ref</th><th>Calc</th></tr></thead><tbody>
      <tr><td>Design heat load</td><td>Q = P<sub>swgr</sub> × (1 + margin) + other room heat</td><td>${f(rv.baseSwgKW, 2)} × ${f(1 + m.margin / 100, 2)} + ${f(rv.otherHeatKW + rv.auxEquipKW, 2)} kW</td><td class="num"><strong>${f(rv.designHeatKW, 2)} kW</strong></td><td></td><td>${cl(id.Q)}</td></tr>
      <tr><td>Allowed temperature rise</td><td>ΔT = T<sub>room,max</sub> − T<sub>outside</sub></td><td>${f(rv.tMax, 0)} − ${f(rv.tAmb, 0)} °C</td><td class="num">${f(rv.deltaT, 1)} K</td><td>${ref(['S11'])}</td><td>${cl(id.dT)}</td></tr>
      <tr><td>Air properties</td><td>ρ = 353/T; c<sub>p</sub> = 1.005 kJ/kg·K</td><td>T<sub>mean</sub> of outside and room air</td><td class="num">${f(rv.rhoCp, 3)} kJ/m³·K</td><td>${ref(['S11'])}</td><td>${cl(id.rho)}</td></tr>
      <tr><td>Air needed to remove Q</td><td>V̇ = Q / (ρ·c<sub>p</sub>·ΔT)</td><td>${f(rv.designHeatKW, 2)} / (${f(rv.rhoCp, 3)} × ${f(rv.deltaT, 1)})</td><td class="num"><strong>${f(rv.reqFlowM3h, 0)} m³/h</strong><br/>${f(rv.reqFlowLs, 0)} L/s</td><td>${ref(['S11'])}</td><td>${cl(id.V)}</td></tr>
      <tr><td>Air change rate</td><td>ACH = V̇ / room volume</td><td>${f(rv.reqFlowM3h, 0)} / ${f(rv.volumeM3, 0)} m³ (${f(rv.L, 1)} × ${f(rv.W, 1)} × ${f(rv.H, 1)} m)</td><td class="num">${f(rv.ach, 1)} /h</td><td></td><td>${cl(id.ach)}</td></tr>
      <tr><td>Natural (stack) ventilation</td><td>V̇<sub>nat</sub> = C<sub>d</sub>·(A/√2)·√(2·g·h·ΔT/T)</td><td>C<sub>d</sub> ${f(rv.cd, 2)}, A ${f(rv.louverAreaM2, 2)} m² each low + high, h ${f(rv.stackHeightM, 1)} m</td><td class="num"><strong>${f(rv.natFlowM3h, 0)} m³/h</strong><br/>= ${f(rv.natCapacityKW, 2)} kW</td><td>${ref(['S12', 'S11'])}</td><td>${cl(id.nat)}</td></tr>
      <tr><td>Louvre area for natural ventilation alone</td><td>A = V̇·√2 / (C<sub>d</sub>·√(2·g·h·ΔT/T))</td><td>each of inlet and outlet</td><td class="num">${rv.reqLouverAreaM2 > 900 ? 'not possible' : f(rv.reqLouverAreaM2, 2) + ' m²'}</td><td>${ref(['S12'])}</td><td>${cl(id.area)}</td></tr>
      <tr><td>Room temperature on natural ventilation</td><td>T = T<sub>out</sub> + (Q/K)<sup>2/3</sup></td><td>with the specified louvres</td><td class="num">${f(rv.estNatRoomTempC, 1)} °C</td><td>${ref(['S12'])}</td><td>${cl(id.tNat)}</td></tr>
      <tr><td><strong>Cooling type</strong></td><td colspan="2">Natural if V̇<sub>nat</sub> ≥ V̇ and ACH ≤ 6; mechanical if ACH ≤ 20 and ΔT ≥ 5 K; otherwise active cooling for the full design load</td><td class="num"><strong>${esc(rv.verdictCode === 'natural' ? 'Natural' : rv.verdictCode === 'mechanical' ? 'Mechanical' : 'Active')}</strong></td><td></td><td>${cl(id.verdict)}</td></tr>
    </tbody></table>`);
    h.push(`<p class="ce-note">Not included: solar and fabric gains, and heat from other equipment unless entered as "other room heat".</p>`);

    h.push(`<h2>3. References</h2><table class="ce-table ce-sm"><tbody>`);
    m.refIds.filter((x) => REFS[x]).forEach((x) => {
      const r = REFS[x];
      h.push(`<tr id="ref-${x}"><td><strong>${x}</strong></td><td><a href="${esc(r.url)}">${esc(r.code)}</a> — ${esc(r.title)}</td></tr>`);
    });
    h.push(`</tbody></table><p class="ce-note">Evidence grades: <strong>A</strong> manufacturer datasheet for the named product · <strong>B</strong> typical value for the product class · <strong>C</strong> design allowance or assumption.</p>`);

    // Calculation register
    h.push(`<h2 class="ce-pb">Appendix A — Calculation register</h2>`);
    h.push(`<p class="ce-note">Each entry: the equation, the values substituted, the result, and the source of the method. Values shown are rounded; the calculation uses full precision.</p>`);
    m.calcs.forEach((c) => {
      h.push(`<div class="ce-reg" id="calc-${c.id}"><div class="ce-reg-head"><span class="ce-reg-id">${c.id}</span> ${esc(c.title)}${c.refs && c.refs.length ? ' ' + ref(c.refs) : ''}<span class="ce-reg-res">${esc(c.result)} ${esc(c.unit)}</span></div>
        <div class="ce-reg-eq"><b>Equation:</b> ${esc(c.eq)}</div>
        <div class="ce-reg-sub"><b>Values:</b> ${esc(c.subst).replace(/\b(C\d+)\b/g, (x) => cl(x))}</div>`);
      if (c.table) {
        const tb = c.table;
        h.push(`<table class="ce-table ce-sm"><thead><tr>${tb.head.map((x, i) => `<th${i ? ' class="num"' : ''}>${esc(x)}</th>`).join('')}</tr></thead><tbody>`);
        tb.rows.forEach((r) => {
          if (r.sub) h.push(`<tr class="ce-sub"><td><strong>${esc(r.cells[0])}</strong></td><td colspan="${tb.head.length - 1}">${esc(r.cells[1])}</td></tr>`);
          else if (r.subtotal) h.push(`<tr class="ce-subt"><td colspan="${tb.head.length - 2}">${esc(r.cells[0])}</td><td class="num">${esc(r.cells[1])}</td><td></td></tr>`);
          else h.push(`<tr>${r.map((x) => `<td${/^[-\d.,—]+$/.test(String(x)) ? ' class="num"' : ''}>${esc(x)}</td>`).join('')}</tr>`);
        });
        if (tb.foot) h.push(`<tr class="ce-foot">${tb.foot.map((x, i) => `<td${i ? ' class="num"' : ''}>${esc(x)}</td>`).join('')}</tr>`);
        h.push(`</tbody></table>`);
      }
      h.push(`</div>`);
    });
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
    .ce-calc { display: inline-block; background: #eef2ff; border: 1px solid #6366f1; color: #3730a3; border-radius: 3px; padding: 0 3px; font-size: 7.6pt; font-weight: bold; text-decoration: none; }
    .ce-pb { page-break-before: always; }
    .ce-reg { border: 1px solid #cbd5e1; padding: 4px 7px; margin: 6px 0; page-break-inside: avoid; }
    .ce-reg-head { font-weight: bold; font-size: 9.4pt; }
    .ce-reg-id { background: #3730a3; color: #fff; border-radius: 3px; padding: 0 5px; margin-right: 3px; }
    .ce-reg-res { float: right; }
    .ce-reg-eq, .ce-reg-sub { font-size: 8.5pt; margin: 2px 0; font-family: Consolas, "Courier New", monospace; }
    .ce-reg-sub { color: #334155; }
    .ce-table tr.ce-sub td { background: #f8fafc; }
    .ce-table tr.ce-subt td, .ce-table tr.ce-foot td { font-weight: bold; background: #f1f5f9; }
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
