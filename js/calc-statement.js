/**
 * Heat Loss Calculation Statement
 * ------------------------------------------------------------------------------------------
 * A single, fully referenced calculation document in a fixed engineering order:
 *   1. Simplified front elevation (references, tier heights, column widths, overall size)
 *   2. Busbar resistance per metre — derivation for the main HBB and every vertical busbar spec
 *   3. Main horizontal busbar: current, resistance and heat per segment
 *   4. Vertical busbars: the same for every column
 *   5. Every compartment reference: device, components, heat and how it is calculated
 *   6. Total switchgear heat
 *   7. Switchroom cooling: natural ventilation vs mechanical ventilation vs active cooling
 *   8. References (standards & manufacturer documents, with links) and evidence grading
 *
 * Every value carries a reference tag [S#] (standard) or [M#] (manufacturer document) and an
 * evidence grade: A = manufacturer datasheet for the named product, B = typical value for the
 * product class taken from standards / representative manufacturer data (verify against the
 * selected product), C = engineering allowance / design assumption.
 */
window.SGCalcStatement = (function () {
  'use strict';

  // ---------------------------------------------------------------------------------------
  // Reference register — links checked December 2026
  // ---------------------------------------------------------------------------------------
  const REFS = {
    S1: {
      code: 'BS EN IEC 61439-1:2021',
      title: 'Low-voltage switchgear and controlgear assemblies — General rules',
      use: 'Cl. 5.4 rated diversity factor (RDF); cl. 10.10 verification of temperature rise (calculation method uses component power losses declared by the device manufacturer).',
      url: 'https://shop.standards.ie/en-ie/standards/bs-en-iec-61439-1-2021-1283178_saig_bsi_bsi_3197698/',
    },
    S2: {
      code: 'PD IEC TR 60890:2022',
      title: 'A method of temperature-rise verification of low-voltage switchgear and controlgear assemblies by calculation',
      use: 'Power loss of components at operating current P = P_n·(I_B/I_n)²; conductor losses; effective cooling surface factors for the enclosure.',
      url: 'https://knowledge.bsigroup.com/products/a-method-of-temperature-rise-verification-of-low-voltage-switchgear-and-controlgear-assemblies-by-calculation-1',
    },
    S3: {
      code: 'BS EN 13601:2021',
      title: 'Copper and copper alloys — Copper rod, bar and wire for general electrical purposes',
      use: 'Electrical conductivity / resistivity of busbar copper (Cu-ETP, 100 % IACS: ρ20 = 0.017241 Ω·mm²/m, α20 = 0.00393 /K — International Annealed Copper Standard).',
      url: 'https://infostore.saiglobal.com/en-gb/standards/bs-en-13601-2021-233919_saig_bsi_bsi_3089134/',
    },
    S4: {
      code: 'CDA Publication 22 (2014)',
      title: 'Copper for Busbars — Guidance for Design and Installation (Copper Development Association)',
      use: 'AC resistance of busbars (skin and proximity effect ratio R_AC/R_DC), busbar jointing.',
      url: 'https://www.thenbs.com/publicationindex/documents?Pub=CDA',
    },
    S5: {
      code: 'IEC 60287-1-1:2023',
      title: 'Electric cables — Calculation of the current rating — Current rating equations',
      use: 'Cl. 5.1 AC resistance: skin-effect factor y_s and proximity-effect factor y_p (used only when the AC factor is calculated rather than entered).',
      url: 'https://standards.iteh.ai/catalog/standards/iec/164f72dc-b67a-496b-af43-97e28a944a7b/iec-60287-1-1-2023',
    },
    S6: {
      code: 'BS HD 60269-2:2013+A2:2024',
      title: 'Low-voltage fuses — Supplementary requirements for fuses for use by authorized persons (NH system)',
      use: 'Rated power dissipation of gG fuse-links by size.',
      url: 'https://knowledge.bsigroup.com/products/low-voltage-fuses-supplementary-requirements-for-fuses-for-use-by-authorized-persons-fuses-mainly-for-industrial-application-examples-of-standardized-systems-of-fuses-a-to-k-5',
    },
    S7: {
      code: 'BS EN IEC 60947-2:2025',
      title: 'Low-voltage switchgear and controlgear — Circuit-breakers',
      use: 'Annex G: measurement of circuit-breaker power loss at rated current (MCCBs, ACBs, MPCBs).',
      url: 'https://knowledge.bsigroup.com/products/bs-en-iec-60947-2-low-voltage-switchgear-and-controlgear-part-2-circuit-breakers',
    },
    S8: {
      code: 'BS EN IEC 60947-4-1:2025',
      title: 'Low-voltage switchgear and controlgear — Contactors and motor-starters — Electromechanical contactors and motor-starters',
      use: 'DOL and star-delta starters: contactors, overload relays, starting duty and intermittent duty classes.',
      url: 'https://shop.standards.ie/en-ie/standards/bs-en-iec-60947-4-1-2025-1146466_saig_bsi_bsi_3676994',
    },
    S9: {
      code: 'BS EN IEC 60947-4-2:2023+A1:2024',
      title: 'Low-voltage switchgear and controlgear — Semiconductor motor controllers, starters and soft-starters',
      use: 'Soft starters: thyristor power stage, integral bypass, starting duty.',
      url: 'https://shop.standards.ie/en-ie/standards/bs-en-iec-60947-4-2-2023-a1-2024-1319994_saig_bsi_bsi_3512220/',
    },
    S10: {
      code: 'BS EN IEC 61800-9-2',
      title: 'Adjustable speed electrical power drive systems — Ecodesign for motor systems — Energy efficiency determination and classification',
      use: 'Losses of complete drive modules (CDM) at part-load operating points.',
      url: 'https://knowledge.bsigroup.com/products/adjustable-speed-electrical-power-drive-systems-pds-ecodesign-for-motor-systems-energy-efficiency-determination-and-classification-1',
    },
    S11: {
      code: 'BS 5925:1991',
      title: 'Code of practice for ventilation principles and designing for natural ventilation',
      use: 'Ventilation heat balance and stack-effect natural ventilation through openings.',
      url: 'https://knowledge.bsigroup.com/products/code-of-practice-for-ventilation-principles-and-designing-for-natural-ventilation',
    },
    S12: {
      code: 'CIBSE AM10 (2026)',
      title: 'Natural ventilation in non-domestic buildings',
      use: 'Stack-driven flow Q = C_d·A·√(2·g·h·ΔT/T), combined opening area, discharge coefficient.',
      url: 'https://www.cibse.org/knowledge-research/knowledge-portal/am10-natural-ventilation-in-non-domestic-buildings-2026-pdf/',
    },
    M1: {
      code: 'Eaton Bussmann Technical Data 10164',
      title: 'NH fuse-links 500 V AC gG/gL — ratings and watts loss per fuse-link (distributor-hosted copy, July 2020)',
      use: 'Watts loss of each NH gG fuse-link at rated current.',
      url: 'https://assets.rs-online.com/v1678200925/Datasheets/dc610e580c6e643342fe21fff4593502.pdf',
    },
    M2: {
      code: 'Schneider Electric FAQ FA408043',
      title: 'MCCB power loss per pole at In (measured to IEC 60947-2 Annex G)',
      use: 'Representative MCCB power-loss data and method (loss per pole × number of poles).',
      url: 'https://www.se.com/in/en/faqs/FA408043',
    },
    M3: {
      code: 'ABB SACE Tmax XT',
      title: 'Moulded-case circuit-breakers — technical data (power losses per frame / rating)',
      use: 'Representative MCCB / incomer power-loss data.',
      url: 'https://www.abb.com/global/en/areas/electrification/low-voltage/circuit-breakers/molded-case-circuit-breakers/tmax-xt',
    },
    M4: {
      code: 'Schneider Electric TeSys Giga installation guide',
      title: 'Contactors and thermal overload relays — thermal dissipation per pole (AC-1 / AC-3)',
      use: 'Representative contactor and overload-relay dissipation per pole.',
      url: 'https://www.productinfo.schneider-electric.com/tesysgigainstallationguide/tesys-giga-series-giga-contactors-and-giga-thermal-overload-relays-installation-guide/English/TeSys%E2%84%A2%20Giga%20Series%20Giga%20Contactors%20and%20Giga%20Thermal%20Overload%20Relays%20Installation%20Guide_0000447511.xml/$/PanGu_ThermalConsiderations_0000449880',
    },
    M5: {
      code: 'ABB Softstarters catalogue 1SFC132012C0201',
      title: 'PSR / PSE / PSTX softstarters — technical data incl. heat dissipation with bypass',
      use: 'Representative soft-starter running (bypassed) and electronics losses.',
      url: 'https://library.e.abb.com/public/b03845c780004c7db9dd4a7d5f839206/SoftstarterCatalog_1SFC132012C0201revI_lowres_1.pdf',
    },
    M7: {
      code: 'ABB 1SDC210099D0206 (2024)',
      title: 'SACE Tmax XT low voltage moulded-case circuit-breakers — Technical characteristics (IEC)',
      use: 'p. 1/8–1/9 "Power losses": dissipated power per pole at In for XT1–XT7, thermomagnetic / magnetic-only and Ekip trip units, fixed and plug-in/withdrawable (IEC 60947-2 Annex G, free air).',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=1SDC210099D0206&LanguageCode=en&DocumentPartId=&Action=Launch',
    },
    M8: {
      code: 'ABB 1SBC100214C0201 (2025-2026)',
      title: 'Motor Protection and Control — Main Catalog: manual motor starters, contactors and overload relays',
      use: 'p. 2/29 MS132/MS165 power loss per pole; p. 3/94–3/96 AF contactor power dissipation per pole at Ie AC-3; p. 3/108–3/114 coil holding power; p. 13/9 and 13/28 DOL coordination; p. 13/66–13/67 star-delta selection.',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=1SBC100214C0201&LanguageCode=en&DocumentPartId=&Action=Launch',
    },
    M6: {
      code: 'ABB ACS580-01 hardware manual',
      title: 'Technical data — losses, cooling data and noise (main circuit + control circuit, per frame and rating)',
      use: 'Representative VSD losses at nominal load and cooling air requirement.',
      url: 'https://library.e.abb.com/public/16c1a57244ef499b8e9a1895982771ac/ACS580_01drivesHW_revC_screen_A5.pdf',
    },
  };

  const GRADE_TEXT = {
    A: 'A — manufacturer datasheet value for the named product',
    B: 'B — typical value for the product class (standards / representative manufacturer data); confirm against the selected product datasheet',
    C: 'C — engineering allowance / design assumption; confirm at detailed design',
  };

  // ---------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function f(n, d) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return v.toLocaleString('en-GB', { minimumFractionDigits: d == null ? 1 : d, maximumFractionDigits: d == null ? 1 : d });
  }
  function ref(...ids) {
    return ids.map((id) => `<a class="cs-ref" href="#ref-${id}">[${id}]</a>`).join('');
  }
  function grade(g) {
    return `<span class="cs-grade cs-grade-${g}" title="${esc(GRADE_TEXT[g])}">${g}</span>`;
  }

  /** Classify a sub-component (or single device) into a source reference + evidence grade. */
  function sourceFor(name, kind, tier, lossModel) {
    const n = String(name || '').toLowerCase();
    const cat = String((tier && tier.category) || '').toLowerCase();
    if (kind === 'fuse_links' || /hrc link|nhg/.test(n)) return { refs: ['M1', 'S6'], grade: 'A', basis: 'Eaton TD 10164 watts loss per link × links' };
    if (kind === 'switch_frame' || /fuse-switch contacts|fuse-base|base contacts/.test(n)) return { refs: ['S2'], grade: 'B', basis: 'Typical switch-disconnector contact loss for the frame size' };
    if (/accessor|reactor|filter/.test(n)) return { refs: ['S2'], grade: 'C', basis: 'Allowance as % of motor kW (typical accessory data)' };
    if (/scr|thyristor|soft-start|soft starter|bypass/.test(n)) return { refs: ['S9', 'M5'], grade: 'B', basis: 'Typical soft-starter loss (bypassed run / thyristor conduction)' };
    if (/igbt|rectifier|vsd control|cooling fan|control board/.test(n) || lossModel === 'vsd_efficiency') {
      return { refs: ['S10', 'M6'], grade: 'B', basis: 'Typical drive loss as % of rated kW (IE2-class CDM)' };
    }
    if (/contactor/.test(n)) return { refs: ['S8', 'M4'], grade: 'B', basis: 'Typical AC-3 contactor pole loss + coil holding power' };
    if (/overload/.test(n)) return { refs: ['S8', 'M4'], grade: 'B', basis: 'Typical thermal overload relay loss at setting current' };
    if (/control circuit|pilot|timer|aux/.test(n)) return { refs: ['S1'], grade: 'C', basis: 'Allowance for control transformer, relays and indication' };
    if (/mpcb|motor protection|motor-protective/.test(n)) return { refs: ['S7', 'S8'], grade: 'B', basis: 'Typical motor-protective circuit-breaker loss at In (IEC 60947-2 Annex G method)' };
    if (/mccb|isolator|breaker|acb/.test(n) || /mccb|acb|breaker/.test(cat)) return { refs: ['S7', 'M2', 'M3'], grade: 'B', basis: 'Typical circuit-breaker loss at In (IEC 60947-2 Annex G method)' };
    if (/mcb|rcbo/.test(n) || /mcb|rcbo/.test(cat)) return { refs: ['S2'], grade: 'B', basis: 'Typical MCB/RCBO loss at In (BS EN 60898-1 / BS EN 61009-1 maximum values)' };
    if (/spare|placeholder|chamber|aux/.test(cat)) return { refs: ['S1'], grade: 'C', basis: 'Allowance' };
    return { refs: ['S2'], grade: 'B', basis: (tier && tier.sourceRef) || 'Typical device loss' };
  }

  /** Evidence source for breakdown entry b (index i) of a tier's device loss. */
  function componentSource(b, i, tier) {
    const subs = Array.isArray(tier.subComponents) && tier.subComponents.length ? tier.subComponents : null;
    const sc = subs ? subs[i] : null;
    if (/SCR conduction/.test(b.name)) return { refs: ['S9', 'M5'], grade: 'C', basis: '3 × 1.5 V × I_start × n·t/3600' };
    const ds = b.src || (sc && sc.src) || (!subs ? tier.src : null);
    if (ds) return datasheetSource(ds, b);
    return sourceFor(b.name, sc && sc.kind, tier, b.lossModel || (sc ? sc.lossModel : tier.lossModel));
  }

  /** Source line for a component carrying manufacturer datasheet data; downgraded if the user has edited it. */
  function datasheetSource(ds, b) {
    const refs = ds.ref ? [ds.ref] : ['S1'];
    const edited =
      ds.lossW != null &&
      (Math.abs((Number(b.ratedLossW) || 0) - ds.lossW) > 0.01 ||
        Math.abs((Number(b.fixedLossW) || 0) - (ds.fixW || 0)) > 0.01 ||
        (b.ratedCurrentA != null && ds.ratedA != null && Math.abs(b.ratedCurrentA - ds.ratedA) > 0.01));
    if (edited) {
      return { refs, grade: 'C', basis: `User-edited value (datasheet ${ds.part || ''}: ${ds.lossW} W at ${ds.ratedA} A${ds.fixW ? ` + ${ds.fixW} W fixed` : ''}${ds.page ? `, p. ${ds.page}` : ''})` };
    }
    return {
      refs,
      grade: ds.grade || 'B',
      basis: `${ds.part ? ds.part + ': ' : ''}${ds.basis || ''}${ds.page ? ` (p. ${ds.page})` : ''}`,
      pages: ds.page ? [ds.page] : [],
    };
  }

  function materialName(m) {
    return (m && m.name) || 'Copper';
  }

  // ---------------------------------------------------------------------------------------
  // 1. Simplified front elevation (SVG)
  // ---------------------------------------------------------------------------------------
  function buildFrontViewSVG(project, evalRes) {
    const cols = evalRes.columns;
    const W = Math.max(1, evalRes.totalWidthMm);
    const H = Math.max(1, evalRes.panelHeightMm);
    const pxW = 1100;
    const s = pxW / W;
    const padL = 70;
    const padT = 64;
    const padB = 92;
    const padR = 20;
    const boardH = H * s;
    const vbW = padL + pxW + padR;
    const vbH = padT + boardH + padB;
    const hbbTop = evalRes.hbbPosition === 'top';
    const ch = evalRes.hbbChamberMm;
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}" font-family="Arial, Helvetica, sans-serif">`);
    out.push(`<defs><marker id="csArr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#111"/></marker></defs>`);
    out.push(`<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="#ffffff"/>`);
    out.push(`<text x="${padL}" y="20" font-size="15" font-weight="bold" fill="#111">${esc(project.meta.projectName || 'Switchboard')} — simplified front elevation (proportional)</text>`);
    out.push(`<text x="${padL}" y="37" font-size="11" fill="#333">Overall ${f(W, 0)} mm wide × ${f(H, 0)} mm high × ${f(Number(project.config.panelDepthMm) || 800, 0)} mm deep · HBB chamber ${f(ch, 0)} mm at ${hbbTop ? 'top' : 'bottom'} · dimensions in mm</text>`);
    const X = (mm) => padL + mm * s;
    const Y = (mm) => padT + mm * s;

    cols.forEach((cr) => {
      const x0 = X(cr.xStartMm);
      const w = cr.widthMm * s;
      out.push(`<rect x="${x0}" y="${Y(0)}" width="${w}" height="${boardH}" fill="#f8fafc" stroke="#111" stroke-width="1.6"/>`);
      // HBB chamber band
      const cy = hbbTop ? 0 : H - ch;
      out.push(`<rect x="${x0}" y="${Y(cy)}" width="${w}" height="${ch * s}" fill="#e2e8f0" stroke="#475569" stroke-width="0.8"/>`);
      out.push(`<line x1="${x0 + 4}" y1="${Y(cy + ch / 2)}" x2="${x0 + w - 4}" y2="${Y(cy + ch / 2)}" stroke="#b45309" stroke-width="3"/>`);
      out.push(`<text x="${x0 + w / 2}" y="${Y(cy + ch / 2) - 6}" font-size="9" text-anchor="middle" fill="#334155">HBB chamber ${f(ch, 0)}</text>`);
      // Plinth / cable zone below functional units
      const zoneTop = cr.usableBottomMm;
      out.push(`<rect x="${x0}" y="${Y(zoneTop)}" width="${w}" height="${(H - zoneTop - (hbbTop ? 0 : ch)) * s}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="0.6" stroke-dasharray="3 2"/>`);
      // Column title
      out.push(`<text x="${x0 + w / 2}" y="${Y(0) - 5}" font-size="10" font-weight="bold" text-anchor="middle" fill="#111">${esc(truncate(cr.col.name, Math.max(8, Math.floor(w / 6))))}</text>`);
      // Tiers
      cr.tiers.forEach((tr) => {
        const ty = Y(tr.yTopMm);
        const th = tr.heightMm * s;
        const fill = tr.tier.role === 'spacer' ? '#ffffff' : tr.tier.status === 'future' ? '#fef9c3' : tr.tier.status === 'standby' ? '#f1f5f9' : '#dbeafe';
        out.push(`<rect x="${x0 + 3}" y="${ty + 1}" width="${w - 6}" height="${th - 2}" fill="${fill}" stroke="#1e293b" stroke-width="0.9"/>`);
        const fs = Math.max(7, Math.min(12, th / 3.2));
        const midY = ty + th / 2;
        out.push(`<text x="${x0 + w / 2}" y="${midY - (th > 34 ? fs * 0.35 : -fs * 0.35)}" font-size="${fs}" font-weight="bold" text-anchor="middle" fill="#0f172a">${esc(tr.tier.tag || '')}</text>`);
        if (th > 34) {
          out.push(`<text x="${x0 + w / 2}" y="${midY + fs * 0.95}" font-size="${Math.max(6.5, fs * 0.72)}" text-anchor="middle" fill="#334155">${esc(truncate(tr.tier.description || tr.tier.category || '', Math.floor(w / 4.6)))}</text>`);
        }
        // tier height dimension at right edge
        out.push(`<text x="${x0 + w - 6}" y="${ty + Math.min(th - 3, 11)}" font-size="8" text-anchor="end" fill="#475569">${f(tr.heightMm, 0)}</text>`);
      });
      // Column width dimension
      const dy = Y(H) + 18;
      out.push(`<line x1="${x0}" y1="${dy}" x2="${x0 + w}" y2="${dy}" stroke="#111" stroke-width="0.8" marker-start="url(#csArr)" marker-end="url(#csArr)"/>`);
      out.push(`<line x1="${x0}" y1="${Y(H)}" x2="${x0}" y2="${dy + 4}" stroke="#111" stroke-width="0.5"/>`);
      out.push(`<line x1="${x0 + w}" y1="${Y(H)}" x2="${x0 + w}" y2="${dy + 4}" stroke="#111" stroke-width="0.5"/>`);
      out.push(`<text x="${x0 + w / 2}" y="${dy - 4}" font-size="10" text-anchor="middle" fill="#111">${f(cr.widthMm, 0)}</text>`);
    });
    // Overall width
    const oy = Y(H) + 50;
    out.push(`<line x1="${X(0)}" y1="${oy}" x2="${X(W)}" y2="${oy}" stroke="#111" stroke-width="1" marker-start="url(#csArr)" marker-end="url(#csArr)"/>`);
    out.push(`<line x1="${X(0)}" y1="${Y(H) + 26}" x2="${X(0)}" y2="${oy + 4}" stroke="#111" stroke-width="0.5"/>`);
    out.push(`<line x1="${X(W)}" y1="${Y(H) + 26}" x2="${X(W)}" y2="${oy + 4}" stroke="#111" stroke-width="0.5"/>`);
    out.push(`<text x="${X(W / 2)}" y="${oy - 5}" font-size="12" font-weight="bold" text-anchor="middle" fill="#111">Overall width ${f(W, 0)} mm</text>`);
    // Overall height
    const ox = padL - 34;
    out.push(`<line x1="${ox}" y1="${Y(0)}" x2="${ox}" y2="${Y(H)}" stroke="#111" stroke-width="1" marker-start="url(#csArr)" marker-end="url(#csArr)"/>`);
    out.push(`<line x1="${ox - 4}" y1="${Y(0)}" x2="${X(0)}" y2="${Y(0)}" stroke="#111" stroke-width="0.5"/>`);
    out.push(`<line x1="${ox - 4}" y1="${Y(H)}" x2="${X(0)}" y2="${Y(H)}" stroke="#111" stroke-width="0.5"/>`);
    out.push(`<text x="${ox - 8}" y="${Y(H / 2)}" font-size="12" font-weight="bold" text-anchor="middle" fill="#111" transform="rotate(-90 ${ox - 8} ${Y(H / 2)})">Overall height ${f(H, 0)} mm</text>`);
    // Legend
    const ly = vbH - 14;
    const legend = [['#dbeafe', 'Active'], ['#fef9c3', 'Future'], ['#f1f5f9', 'Standby / cable zone'], ['#ffffff', 'Spare'], ['#e2e8f0', 'Busbar chamber']];
    legend.forEach(([c, t], i) => {
      const lx = padL + i * 160;
      out.push(`<rect x="${lx}" y="${ly - 9}" width="14" height="10" fill="${c}" stroke="#1e293b" stroke-width="0.6"/><text x="${lx + 19}" y="${ly}" font-size="10" fill="#111">${t}</text>`);
    });
    out.push('</svg>');
    return out.join('');
  }

  function truncate(str, max) {
    const s = String(str || '');
    return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s;
  }

  // ---------------------------------------------------------------------------------------
  // 2. Busbar resistance per metre
  // ---------------------------------------------------------------------------------------
  function resistanceBlock(label, spec, res, cfg, freqHz) {
    const m = res.material;
    const n = Math.max(1, Number(spec.barsPerPhase) || 1);
    const w = Number(spec.widthMm);
    const t = Number(spec.thicknessMm);
    const isCalc = res.acFactorMode === 'calculated';
    const neutralRatio = spec.neutralSizeRatio != null ? Number(spec.neutralSizeRatio) : 1;
    const poles = cfg.poles || '3P+N';
    return `
      <h3>${esc(label)} — ${n} × ${f(w, 0)} × ${f(t, 0)} mm ${esc(m.shortName)} per phase</h3>
      <table class="cs-table">
        <thead><tr><th>Step</th><th>Equation</th><th>Substitution</th><th class="num">Result</th><th>Source</th></tr></thead>
        <tbody>
          <tr><td>Cross-section</td><td>A = n · w · t</td><td>${n} × ${f(w, 0)} × ${f(t, 0)}</td><td class="num">${f(res.areaMm2, 0)} mm²</td><td>Busbar system data ${spec.certRef ? '(' + esc(spec.certRef) + ')' : ''} ${grade('A')}</td></tr>
          <tr><td>Resistivity at 20 °C</td><td>ρ₂₀ (${esc(materialName(m))})</td><td>—</td><td class="num">${m.rho20} Ω·mm²/m</td><td>${ref('S3')} ${grade('A')}</td></tr>
          <tr><td>DC resistance at 20 °C</td><td>R<sub>DC,20</sub> = ρ₂₀ / A</td><td>${m.rho20} / ${f(res.areaMm2, 0)}</td><td class="num">${f(res.rDc20_uOhmPerM, 3)} µΩ/m</td><td>${ref('S3', 'S4')}</td></tr>
          <tr><td>Temperature correction</td><td>k<sub>θ</sub> = 1 + α₂₀ (θ − 20)</td><td>1 + ${m.alpha20} × (${f(res.tempC, 0)} − 20)</td><td class="num">${f(res.tempFactor, 4)}</td><td>${ref('S3', 'S4')} · θ = design conductor temperature ${grade('C')}</td></tr>
          <tr><td>DC resistance at θ</td><td>R<sub>DC,θ</sub> = R<sub>DC,20</sub> · k<sub>θ</sub></td><td>${f(res.rDc20_uOhmPerM, 3)} × ${f(res.tempFactor, 4)}</td><td class="num">${f(res.rDcT_uOhmPerM, 3)} µΩ/m</td><td>${ref('S4')}</td></tr>
          <tr><td>AC resistance factor</td><td>${isCalc ? 'k<sub>AC</sub> = 1 + y<sub>s</sub> + y<sub>p</sub> + y<sub>e</sub>' : 'k<sub>AC</sub> = R<sub>AC</sub>/R<sub>DC</sub> (entered)'}</td><td>${isCalc ? `1 + ${f(res.ys, 4)} + ${f(res.yp, 4)} + ${f(res.ye, 3)} (skin depth δ = ${f(res.skinDepthMm, 2)} mm at ${freqHz} Hz)` : `S = ${f(res.manualS, 3)}`}</td><td class="num">${f(res.kAcUsed, 3)}</td><td>${isCalc ? ref('S5', 'S4') + ' ' + grade('B') : ref('S4') + ' ' + grade('C')}</td></tr>
          <tr class="cs-key"><td>AC resistance per phase</td><td>R<sub>AC</sub> = R<sub>DC,θ</sub> · k<sub>AC</sub></td><td>${f(res.rDcT_uOhmPerM, 3)} × ${f(res.kAcUsed, 3)}</td><td class="num"><strong>${f(res.rAcT_uOhmPerM, 3)} µΩ/m</strong></td><td>${ref('S4')}</td></tr>
          ${poles === '3P+N' ? `<tr><td>Neutral bar</td><td>R<sub>N</sub> = R<sub>AC</sub> / (neutral size ratio)</td><td>${f(res.rAcT_uOhmPerM, 3)} / ${f(neutralRatio, 2)}</td><td class="num">${f(res.rNeutralAcT * 1e6, 3)} µΩ/m</td><td>Busbar system data</td></tr>` : ''}
        </tbody>
      </table>
      <p class="cs-note">Heat per metre of the ${poles} busbar run carrying phase current I: <code>W/m = 3·I²·R<sub>AC</sub>${poles === '3P+N' ? ` + (k<sub>N</sub>·I)²·R<sub>N</sub>` : ''}</code>${poles === '3P+N' ? ` with neutral current ratio k<sub>N</sub> = ${f(Number(cfg.neutralCurrentRatio || 0), 2)} ${grade('C')}` : ''} ${ref('S2', 'S4')}.</p>`;
  }

  // ---------------------------------------------------------------------------------------
  // Main builder
  // ---------------------------------------------------------------------------------------
  function buildBody(project, evalRes, opts) {
    const o = opts || {};
    const cfg = project.config || {};
    const freqHz = Number(cfg.frequencyHz || 50);
    const t = evalRes.totals;
    const poles = cfg.poles || '3P+N';
    const jointUOhm = Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5);
    const tailM = Number(cfg.takeoffTailLengthM != null ? cfg.takeoffTailLengthM : 0.35);
    const rdf = Number(cfg.diversityFactorRDF != null ? cfg.diversityFactorRDF : 1);
    const scenarioLbl = { normal: 'Normal (N)', n1_transfer: 'N-1 firm transfer', normal_future: 'Normal + future', worst_case: 'Worst case (N-1 + future)' }[evalRes.scenario] || evalRes.scenario;
    const svg = o.frontViewImg || buildFrontViewSVG(project, evalRes);
    const h = [];

    // ---------- Header ----------
    h.push(`
      <div class="cs-header">
        <div class="cs-kicker">HEAT LOSS CALCULATION STATEMENT</div>
        <h1>${esc(project.meta.projectName || 'Switchboard')}</h1>
        <table class="cs-meta">
          <tr><td>Document</td><td>${esc(project.meta.projectNumber || '')}</td><td>Revision</td><td>${esc(project.meta.revision || 'A')}</td></tr>
          <tr><td>Engineer</td><td>${esc(project.meta.engineer || '')}</td><td>Date</td><td>${esc(project.meta.date || new Date().toISOString().slice(0, 10))}</td></tr>
          <tr><td>Supply</td><td>${cfg.voltageV} V ${freqHz} Hz ${esc(poles)}</td><td>Scenario</td><td>${esc(scenarioLbl)}</td></tr>
          <tr><td>Basis</td><td colspan="3">Joule heating of busbars and connections + manufacturer-declared component losses scaled to operating current, verified by calculation to ${ref('S1')} cl. 10.10 using the method of ${ref('S2')}. Each value is tagged with its source and an evidence grade ${grade('A')} ${grade('B')} ${grade('C')} (see section 8).</td></tr>
        </table>
      </div>`);

    // ---------- 1. Front view ----------
    h.push(`<h2>1. Switchboard Front Elevation</h2>`);
    h.push(`<div class="cs-fig">${svg}</div>`);
    h.push(`<table class="cs-table cs-sm"><thead><tr><th>Column</th><th class="num">Width (mm)</th><th>Reference</th><th>Compartment / device</th><th class="num">Tier height (mm)</th><th class="num">Take-off EL (mm)</th><th>Status</th></tr></thead><tbody>`);
    evalRes.columns.forEach((cr) => {
      cr.tiers.forEach((tr, i) => {
        h.push(`<tr>${i === 0 ? `<td rowspan="${cr.tiers.length}"><strong>${esc(cr.col.name)}</strong></td><td class="num" rowspan="${cr.tiers.length}">${f(cr.widthMm, 0)}</td>` : ''}<td><strong>${esc(tr.tier.tag)}</strong></td><td>${esc(tr.tier.description || tr.tier.category)}</td><td class="num">${f(tr.heightMm, 0)}</td><td class="num">${f(evalRes.panelHeightMm - tr.yCenterMm, 0)}</td><td>${esc(tr.tier.status)}</td></tr>`);
      });
      if (cr.tiers.length === 0) h.push(`<tr><td><strong>${esc(cr.col.name)}</strong></td><td class="num">${f(cr.widthMm, 0)}</td><td colspan="5">Empty column</td></tr>`);
    });
    h.push(`</tbody><tfoot><tr><td>Overall</td><td class="num">${f(evalRes.totalWidthMm, 0)}</td><td colspan="5">Height ${f(evalRes.panelHeightMm, 0)} mm · Depth ${f(Number(cfg.panelDepthMm) || 800, 0)} mm · ${evalRes.columns.length} columns</td></tr></tfoot></table>`);

    // ---------- 2. Resistance per metre ----------
    h.push(`<h2>2. Busbar Resistance per Metre</h2>`);
    h.push(`<p>The resistance of each busbar is derived from the conductor cross-section and the resistivity of the copper, corrected to the design conductor temperature and multiplied by an AC factor for skin and proximity effect ${ref('S3', 'S4')}. The same method applies to the main horizontal busbar (HBB) and every vertical (dropper) busbar specification.</p>`);
    h.push(resistanceBlock('2.1 Main horizontal busbar (HBB)', project.mainBusbar, evalRes.hbbRes, cfg, freqHz));
    const vbbSeen = new Map();
    evalRes.columns.forEach((cr) => {
      if (!cr.vbbSegments.length) return;
      const s = cr.vbbSpec;
      const key = JSON.stringify([s.material, s.barsPerPhase, s.widthMm, s.thicknessMm, s.operatingTempC, s.acFactorMode, s.manualSFactor]);
      if (!vbbSeen.has(key)) vbbSeen.set(key, { spec: s, res: cr.vbbRes, cols: [] });
      vbbSeen.get(key).cols.push(cr.col.name);
    });
    let vi = 2;
    vbbSeen.forEach((v) => {
      h.push(resistanceBlock(`2.${vi++} Vertical busbar — ${v.cols.join(', ')}`, v.spec, v.res, cfg, freqHz));
    });
    h.push(`<p class="cs-note">Bolted joints: each splice / tee-off joint is taken as R<sub>j</sub> = ${f(jointUOhm, 1)} µΩ per phase ${ref('S4')} ${grade('C')} — heat per joint set <code>P = 3·I²·R<sub>j</sub></code>. Take-off links from the vertical busbar to each device: ${f(tailM, 2)} m per circuit ${grade('C')}.</p>`);

    // ---------- 3. HBB segments ----------
    const hbbR = evalRes.hbbRes.rAcT;
    h.push(`<h2>3. Main Horizontal Busbar — Current, Resistance &amp; Heat per Segment</h2>`);
    h.push(`<p>The HBB is divided into segments between column centrelines. The current in each segment is found by Kirchhoff's current law: incomer supply minus the loads taken off upstream, with the rated diversity factor RDF = ${f(rdf, 2)} applied to local outgoing loads ${ref('S1')} (cl. 5.4). Segment heat = W/m × length; splice joint heat = 3·I²·R<sub>j</sub> per column boundary ${ref('S2', 'S4')}.</p>`);
    h.push(`<table class="cs-table cs-sm"><thead><tr><th>Segment</th><th>From → To</th><th class="num">Length (m)</th><th class="num">Current (A)</th><th class="num">R<sub>AC</sub> per phase (µΩ/m)</th><th class="num">R segment per phase (µΩ)</th><th class="num">Heat (W/m)</th><th class="num">Conductor heat (W)</th><th class="num">Splice joint (W)</th><th class="num">Total (W)</th></tr></thead><tbody>`);
    let hbbSum = 0;
    let hbbJ = 0;
    evalRes.hbbSegments.forEach((sg, i) => {
      hbbSum += sg.lossW;
      hbbJ += sg.jointLossW;
      h.push(`<tr><td>HBB-${String(i + 1).padStart(2, '0')}</td><td>${esc(sg.fromColName)} → ${esc(sg.toColName)}</td><td class="num">${f(sg.lengthM, 3)}</td><td class="num">${f(sg.currentA, 1)}</td><td class="num">${f(hbbR * 1e6, 3)}</td><td class="num">${f(hbbR * 1e6 * sg.lengthM, 3)}</td><td class="num">${f(sg.wPerMTotal, 2)}</td><td class="num">${f(sg.lossW, 2)}</td><td class="num">${f(sg.jointLossW, 2)}</td><td class="num">${f(sg.totalSegW, 2)}</td></tr>`);
    });
    if (!evalRes.hbbSegments.length) h.push(`<tr><td colspan="10">Single-column board — no HBB segments between columns.</td></tr>`);
    h.push(`</tbody><tfoot><tr><td colspan="7">Main horizontal busbar subtotal</td><td class="num">${f(hbbSum, 1)}</td><td class="num">${f(hbbJ, 1)}</td><td class="num">${f(hbbSum + hbbJ, 1)}</td></tr></tfoot></table>`);
    if (evalRes.hbbSegments[0]) {
      const sg = evalRes.hbbSegments[0];
      h.push(`<p class="cs-note">Worked example HBB-01: W/m = 3 × ${f(sg.currentA, 1)}² × ${f(hbbR * 1e6, 3)}×10⁻⁶${poles === '3P+N' ? ` + (${f(Number(cfg.neutralCurrentRatio || 0), 2)} × ${f(sg.currentA, 1)})² × ${f(evalRes.hbbRes.rNeutralAcT * 1e6, 3)}×10⁻⁶` : ''} = ${f(sg.wPerMTotal, 2)} W/m; × ${f(sg.lengthM, 3)} m = ${f(sg.lossW, 2)} W. Joint: 3 × ${f(sg.currentA, 1)}² × ${f(jointUOhm, 1)}×10⁻⁶ = ${f(sg.jointLossW, 2)} W.</p>`);
    }
    // incomer risers
    const incRows = [];
    evalRes.columns.forEach((cr) => cr.tiers.forEach((tr) => {
      if ((tr.tier.role === 'incomer' || tr.tier.role === 'bus_coupler') && tr.isActive) incRows.push({ cr, tr });
    }));
    if (incRows.length) {
      h.push(`<h3>3.1 Incomer / coupler connections to the HBB</h3><table class="cs-table cs-sm"><thead><tr><th>Ref</th><th>Column</th><th class="num">Current (A)</th><th>Basis</th><th class="num">Riser + joints (W)</th></tr></thead><tbody>`);
      incRows.forEach(({ cr, tr }) => {
        const riserM = Math.max(0.3, Math.abs(tr.yCenterMm - evalRes.hbbCenterYMm) / 1000);
        h.push(`<tr><td><strong>${esc(tr.tier.tag)}</strong></td><td>${esc(cr.col.name)}</td><td class="num">${f(tr.iOp, 1)}</td><td>${tr.tier.role === 'incomer' ? `Riser ${f(riserM, 2)} m of HBB section + 2 joint sets (device terminals, HBB tee)` : '2 joint sets (coupler terminals)'}</td><td class="num">${f(tr.takeoffLossW, 2)}</td></tr>`);
      });
      h.push(`</tbody></table>`);
    }

    // ---------- 4. VBB per column ----------
    h.push(`<h2>4. Vertical Busbars — Current, Resistance &amp; Heat per Column</h2>`);
    h.push(`<p>In each column the vertical busbar runs from the HBB tee to the furthest take-off. The current in each section is the sum of the (diversified) loads still to be taken off below it, so it tapers along the column ${ref('S1', 'S2')}.</p>`);
    let vbbTotal = 0;
    evalRes.columns.forEach((cr) => {
      if (!cr.vbbSegments.length) return;
      const r = cr.vbbRes.rAcT;
      h.push(`<h3>${esc(cr.col.name)} — ${cr.vbbSpec.barsPerPhase} × ${f(cr.vbbSpec.widthMm, 0)} × ${f(cr.vbbSpec.thicknessMm, 0)} mm, R<sub>AC</sub> = ${f(r * 1e6, 3)} µΩ/m, rating ${f(cr.vbbSpec.ratedCurrentA || 0, 0)} A</h3>`);
      h.push(`<table class="cs-table cs-sm"><thead><tr><th>Section</th><th class="num">Length (m)</th><th class="num">Current (A)</th><th class="num">Utilisation</th><th class="num">R section per phase (µΩ)</th><th class="num">Heat (W/m)</th><th class="num">Heat (W)</th></tr></thead><tbody>`);
      cr.vbbSegments.forEach((sg) => {
        h.push(`<tr><td>${esc(sg.fromLabel)} → ${esc(sg.toLabel)}</td><td class="num">${f(sg.lengthM, 3)}</td><td class="num">${f(sg.currentA, 1)}</td><td class="num">${f(sg.utilizationPct, 0)} %</td><td class="num">${f(r * 1e6 * sg.lengthM, 3)}</td><td class="num">${f(sg.wPerMTotal, 2)}</td><td class="num">${f(sg.lossW, 2)}</td></tr>`);
      });
      vbbTotal += cr.vbbTotalLossW;
      h.push(`</tbody><tfoot><tr><td>Column subtotal</td><td class="num">${f(cr.vbbTotalLengthM, 3)}</td><td colspan="4"></td><td class="num">${f(cr.vbbTotalLossW, 2)}</td></tr></tfoot></table>`);
    });
    h.push(`<p><strong>All vertical busbars: ${f(vbbTotal, 1)} W.</strong> Take-off links and joints for each circuit are reported with the device in section 5.</p>`);

    // ---------- 5. Devices per reference ----------
    h.push(`<h2>5. Compartment Devices — Heat per Reference</h2>`);
    h.push(`<p>Component losses are the manufacturer's declared loss P<sub>n</sub> at rated current I<sub>n</sub>, scaled to the operating current: <code>P = P<sub>fixed</sub> + P<sub>n</sub>·(I<sub>op</sub>/I<sub>n</sub>)²</code> for resistive parts (contacts, fuse-links, breaker poles, overloads) ${ref('S2', 'S1')}; drive power stages follow the part-load curve <code>P<sub>n</sub>·(0.25 + 0.75·I<sub>op</sub>/I<sub>n</sub>)</code> ${ref('S10')}. Coils, electronics and fans are fixed losses while energised.</p>`);
    const devTotals = { dev: 0, link: 0, cable: 0 };
    evalRes.columns.forEach((cr) => {
      cr.tiers.forEach((tr) => {
        const tier = tr.tier;
        const dl = tr.deviceLoss;
        const devW = dl ? dl.pTotalW : 0;
        const linkW = tr.takeoffLossW || 0;
        const cabW = tr.cableLoss ? tr.cableLoss.totalW : 0;
        devTotals.dev += devW;
        devTotals.link += linkW;
        devTotals.cable += cabW;
        const total = devW + linkW + cabW;
        const head = `<div class="cs-dev"><div class="cs-dev-head"><span class="cs-tag">${esc(tier.tag)}</span> ${esc(tier.description || tier.category)} <span class="cs-dev-sub">${esc(cr.col.name)} · ${esc(tier.category || tier.role)} · I<sub>n</sub> ${f(tier.ratedCurrentA, 0)} A · ${esc(tier.phases || '3P')} · ${esc(tier.status)}</span><span class="cs-dev-w">${f(total, 1)} W</span></div>`;
        if (!tr.isActive || tier.role === 'spacer' && devW === 0) {
          h.push(`${head}<p class="cs-note">${tier.role === 'spacer' ? 'Spare / blank compartment — no heat.' : `Not energised in this scenario (${esc(tier.status)}) — no heat.`}</p></div>`);
          return;
        }
        h.push(head);
        // operating current
        let iText = '';
        const d = tr.currentDetail;
        if (tier.role === 'incomer') iText = `I<sub>op</sub> = share of the section load = ${f(tr.iOp, 1)} A (sum of diversified loads ÷ closed incomers) ${ref('S1')}`;
        else if (tier.role === 'bus_coupler') iText = `I<sub>op</sub> = through-current between sections = ${f(tr.iOp, 1)} A`;
        else if (tier.role === 'interconnector') iText = `I<sub>op</sub> = transfer current = ${f(tr.iOp, 1)} A`;
        else if (d) {
          const parts = [];
          if (d.mode === 'kw') {
            parts.push(`I<sub>FLC</sub> = ${f(d.kw, 2)} kW × 1000 / (${d.is1or2P ? f(cfg.voltageV / Math.sqrt(3), 0) + ' V' : '√3 × ' + cfg.voltageV + ' V'} × PF ${d.pf} × η ${d.eff}) = ${f(d.iFlcA, 1)} A`);
            if (d.kind === 'starter') parts.push(`I<sub>run</sub> = I<sub>FLC</sub>·√(m² + (1−m²)·p²) with p = ${f(d.loadFraction, 2)}, m = ${f(d.noLoadPct / 100, 2)} (motor magnetising current) = ${f(d.iFlcA * Math.sqrt(Math.pow(d.noLoadPct / 100, 2) + (1 - Math.pow(d.noLoadPct / 100, 2)) * d.loadFraction * d.loadFraction), 1)} A`);
            else if (d.kind === 'vsd') parts.push(`I<sub>run</sub> = I<sub>FLC</sub> × p × √(1 + THDi²) = ${f(d.iFlcA, 1)} × ${f(d.loadFraction, 2)} × √(1 + ${f(d.thdiPct / 100, 2)}²) = ${f(d.iFlcA * d.loadFraction * d.harmonicFactor, 1)} A ${ref('S10')}`);
            else parts.push(`I<sub>run</sub> = I<sub>FLC</sub> × p = ${f(d.iFlcA * d.loadFraction, 1)} A`);
          } else if (d.mode === 'load_pct') {
            parts.push(`I<sub>run</sub> = ${f(d.iBaseA, 0)} A × ${f(d.loadFraction * 100, 0)} % = ${f(d.iRunA, 1)} A`);
          } else {
            parts.push(`I<sub>run</sub> = ${f(d.iBaseA, 1)} A${Math.abs(d.loadFraction - 1) > 1e-6 ? ' × ' + f(d.loadFraction, 2) : ''} (scheduled load) = ${f(d.iBaseA * d.loadFraction, 1)} A`);
          }
          if (d.futureFactor) parts.push(`× future growth ${f(d.futureFactor, 2)} = ${f(d.iRunA, 1)} A`);
          if (d.hasDutyAdjustment) parts.push(`thermal-equivalent I<sub>eq</sub> = √(d·I<sub>run</sub>²${d.startDutyFrac > 0 ? ' + (n·t/3600)·(k·I<sub>FLC</sub>)²' : ''}) with d = ${f(d.runFraction, 2)}${d.startDutyFrac > 0 ? `, ${d.startsPerHour} starts/h × ${d.startTimeS} s at ${d.startMultiple} × FLC` : ''} = ${f(tr.iOp, 1)} A ${ref('S8')}`);
          iText = parts.join('<br/>');
        }
        h.push(`<p class="cs-calc"><strong>Operating current:</strong> ${iText}<br/>I<sub>op</sub>/I<sub>n</sub> = ${f(tr.iOp, 1)} / ${f(dl.iRated, 0)} = ${f(dl.loadRatio, 3)}${dl.poleScale && Math.abs(dl.poleScale - 1) > 0.01 ? ` · pole scaling ${dl.activePoles}/${dl.nativePoles}` : ''}</p>`);
        // component table
        h.push(`<table class="cs-table cs-sm"><thead><tr><th>Component</th><th class="num">I<sub>n</sub> (A)</th><th class="num">P<sub>n</sub> at I<sub>n</sub> (W)</th><th class="num">Fixed (W)</th><th>Scaling</th><th class="num">Heat (W)</th><th>Source</th><th>Grade</th></tr></thead><tbody>`);
        const subs = Array.isArray(tier.subComponents) && tier.subComponents.length ? tier.subComponents : null;
        const rowsSrc = [];
        (dl.breakdown || []).forEach((b, i) => {
          const sc = subs ? subs[i] : null;
          const isScr = /SCR conduction/.test(b.name);
          const lm = b.lossModel || (sc ? sc.lossModel : tier.lossModel);
          const src = componentSource(b, i, tier);
          const inA = b.ratedCurrentA != null ? b.ratedCurrentA : dl.iRated;
          const r = b.loadRatio != null ? b.loadRatio : dl.loadRatio;
          let scaling;
          if (isScr) scaling = 'Starts averaged over 1 h';
          else if (lm === 'vsd_efficiency') scaling = `0.25 + 0.75 × ${f(r, 3)}`;
          else if (Number(b.ratedLossW) > 0) scaling = `(${f(tr.iOp, 1)} / ${f(inA, 1)})² = ${f(r * r, 3)}${dl.poleScale && Math.abs(dl.poleScale - 1) > 0.01 ? ` × ${f(dl.poleScale, 2)}` : ''}`;
          else scaling = 'Fixed while energised';
          rowsSrc.push(src);
          h.push(`<tr><td>${esc(b.name)}</td><td class="num">${isScr ? '—' : f(inA, 1)}</td><td class="num">${f(b.ratedLossW, 1)}</td><td class="num">${f(b.fixedLossW, 1)}</td><td>${scaling}</td><td class="num">${f(b.opLossW, 2)}</td><td>${ref(...src.refs)} <span class="cs-basis">${esc(src.basis)}</span></td><td>${grade(src.grade)}</td></tr>`);
        });
        if (linkW > 0) {
          h.push(`<tr><td>${tier.role === 'incomer' || tier.role === 'bus_coupler' ? 'Riser and bolted joints to HBB' : `Take-off link ${f(tailM, 2)} m + joint set`}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td>I²R (section 2)</td><td class="num">${f(linkW, 2)}</td><td>${ref('S2', 'S4')}</td><td>${grade('C')}</td></tr>`);
        }
        if (cabW > 0) {
          h.push(`<tr><td>Internal cable ${f(tr.cableLoss.lengthM, 1)} m (${tier.cableSpec ? tier.cableSpec.cablesPerPhase + ' × ' + tier.cableSpec.csaMm2 + ' mm²/phase' : ''})</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td>3·I²·R·L</td><td class="num">${f(cabW, 2)}</td><td>${ref('S5')}</td><td>${grade('C')}</td></tr>`);
        }
        h.push(`</tbody><tfoot><tr><td colspan="5">Total heat — ${esc(tier.tag)}</td><td class="num">${f(total, 2)}</td><td colspan="2"></td></tr></tfoot></table>`);
        const links = [];
        if (tier.sourceUrl && !/search\.abb\.com/.test(tier.sourceUrl)) links.push(`<a href="${esc(tier.sourceUrl)}">${esc(tier.sourceRef || 'Device data')}</a>`);
        const pages = {};
        rowsSrc.forEach((x) => (x.pages || []).forEach((pg) => ((pages[x.refs[0]] = pages[x.refs[0]] || new Set()).add(pg))));
        const mfrRefs = Array.from(new Set(rowsSrc.flatMap((x) => x.refs).filter((x) => x[0] === 'M')));
        mfrRefs.forEach((id) => links.push(`<a href="${esc(REFS[id].url)}">${esc(REFS[id].code)}</a>${pages[id] ? ` p. ${esc(Array.from(pages[id]).join('; '))}` : ''}`));
        if (links.length) h.push(`<p class="cs-note">Datasheet / manufacturer data: ${links.join(' · ')}${tier.manufacturer ? ` · Basis product: ${esc(tier.manufacturer)} ${esc(tier.modelSeries || '')}` : ''}</p>`);
        h.push(`</div>`);
      });
    });

    // ---------- 6. Totals ----------
    const auxCfgW = Math.max(0, Number(cfg.auxiliaryLossesW) || 0);
    h.push(`<h2>6. Total Switchgear Heat Output</h2>`);
    h.push(`<table class="cs-table"><thead><tr><th>Item</th><th>Section</th><th class="num">Heat (W)</th><th class="num">Share</th></tr></thead><tbody>`);
    const totRows = [
      ['Main horizontal busbar conductors', '3', t.totalHbbLossW],
      ['HBB splice joints', '3', evalRes.hbbSegments.reduce((a, s) => a + s.jointLossW, 0)],
      ['Vertical busbars', '4', t.totalVbbLossW],
      ['Take-off links, risers & device joints', '5', t.totalTakeoffAndJointW - evalRes.hbbSegments.reduce((a, s) => a + s.jointLossW, 0)],
      ['Incomers & bus couplers', '5', t.totalIncomerDevicesW],
      ['Outgoing fuse-switches, MCCBs & MCBs', '5', t.totalFeederDevicesW],
      ['Motor starters & drives (DOL, star-delta, soft start, VSD)', '5', t.totalStarterDevicesW],
      ['Interconnector devices & internal cable', '5', t.totalInterconnectorDeviceW + t.totalInterconnectorCableW],
      [`Panel auxiliaries (metering, control supplies, lighting) ${grade('C')}`, '—', auxCfgW],
      ['Auxiliary / spare compartment allowances', '5', Math.max(0, t.totalAuxW - auxCfgW)],
    ];
    totRows.forEach(([k, sec, w]) => {
      h.push(`<tr><td>${k}</td><td>${sec}</td><td class="num">${f(w, 1)}</td><td class="num">${t.grandTotalW > 0 ? f((w / t.grandTotalW) * 100, 1) : '0'} %</td></tr>`);
    });
    h.push(`</tbody><tfoot><tr><td colspan="2">TOTAL SWITCHGEAR HEAT OUTPUT</td><td class="num">${f(t.grandTotalW, 0)} W</td><td class="num">${f(t.grandTotalKW, 3)} kW</td></tr></tfoot></table>`);
    h.push(`<p class="cs-note">= ${f(t.btuPerHr, 0)} BTU/h. Enclosure effective cooling surface A<sub>e</sub> = ${f(t.effectiveAreaM2, 2)} m² (surface factors of ${ref('S2')}, ${esc(cfg.installationType === 'wall_backed' ? 'wall-backed' : 'free-standing')}), mean heat flux ${f(t.heatFluxWPerM2, 0)} W/m².</p>`);

    // ---------- 7. Cooling ----------
    const margin = Number(cfg.hvacSafetyMarginPct != null ? cfg.hvacSafetyMarginPct : 15);
    const rv = window.SGPhysics.calcRoomVentilation(project.room || {}, t.grandTotalKW, margin);
    h.push(`<h2>7. Switchroom Cooling &amp; Ventilation Assessment</h2>`);
    h.push(`<table class="cs-table"><thead><tr><th>Step</th><th>Equation</th><th>Substitution</th><th class="num">Result</th><th>Source</th></tr></thead><tbody>
      <tr><td>Room</td><td>V = L × W × H</td><td>${f(rv.L, 1)} × ${f(rv.W, 1)} × ${f(rv.H, 1)} m</td><td class="num">${f(rv.volumeM3, 0)} m³</td><td>Room data ${grade('C')}</td></tr>
      <tr><td>Design heat load</td><td>Q = P<sub>swgr</sub>·(1 + margin) + other + auxiliary equipment</td><td>${f(rv.baseSwgKW, 3)} × ${f(1 + margin / 100, 2)} + ${f(rv.otherHeatKW, 2)} + ${f(rv.auxEquipKW, 3)}</td><td class="num"><strong>${f(rv.designHeatKW, 2)} kW</strong></td><td>Section 6 ${rv.useOverride ? '(override value)' : ''}</td></tr>
      <tr><td>Allowable rise</td><td>ΔT = T<sub>max</sub> − T<sub>outside</sub></td><td>${f(rv.tMax, 0)} − ${f(rv.tAmb, 0)} °C</td><td class="num">${f(rv.deltaT, 1)} K</td><td>Design criteria ${grade('C')}</td></tr>
      <tr><td>Air properties</td><td>ρ = 353 / T; c<sub>p</sub> = 1.005 kJ/kg·K</td><td>T = ${f((rv.tAmb + Math.max(rv.tAmb + 1, rv.tMax)) / 2, 1)} °C mean</td><td class="num">ρ·c<sub>p</sub> = ${f(rv.rhoCp, 3)} kJ/m³·K</td><td>${ref('S11')}</td></tr>
      <tr><td>Required ventilation airflow</td><td>V̇ = Q / (ρ·c<sub>p</sub>·ΔT)</td><td>${f(rv.designHeatKW, 2)} / (${f(rv.rhoCp, 3)} × ${f(rv.deltaT, 1)})</td><td class="num"><strong>${f(rv.reqFlowM3s, 3)} m³/s</strong><br/>${f(rv.reqFlowLs, 0)} L/s · ${f(rv.reqFlowM3h, 0)} m³/h</td><td>${ref('S11')}</td></tr>
      <tr><td>Air change rate</td><td>ACH = V̇ (m³/h) / V</td><td>${f(rv.reqFlowM3h, 0)} / ${f(rv.volumeM3, 0)}</td><td class="num">${f(rv.ach, 1)} /h</td><td>${ref('S11')}</td></tr>
      <tr><td>Natural (stack) ventilation capacity</td><td>V̇<sub>nat</sub> = C<sub>d</sub>·A<sub>eff</sub>·√(2·g·h·ΔT / T); A<sub>eff</sub> = A/√2 for equal low and high openings</td><td>${f(rv.cd, 2)} × ${f(rv.louverAreaM2 / Math.SQRT2, 3)} × √(2 × 9.81 × ${f(rv.stackHeightM, 1)} × ${f(rv.deltaT, 1)} / ${f(rv.tAmb + 273.15, 1)})</td><td class="num">${f(rv.natFlowM3h, 0)} m³/h<br/>= ${f(rv.natCapacityKW, 2)} kW</td><td>${ref('S12', 'S11')}</td></tr>
      <tr><td>Free area needed for natural ventilation alone</td><td>A = V̇·√2 / (C<sub>d</sub>·√(2·g·h·ΔT/T))</td><td>each of low inlet and high outlet</td><td class="num">${rv.reqLouverAreaM2 > 900 ? 'n/a' : f(rv.reqLouverAreaM2, 2) + ' m²'}</td><td>${ref('S12')}</td></tr>
      <tr><td>Room temperature with natural ventilation only</td><td>T = T<sub>out</sub> + (Q / K)<sup>2/3</sup></td><td>K = C<sub>d</sub>·A<sub>eff</sub>·ρc<sub>p</sub>·√(2gh/T)</td><td class="num">${f(rv.estNatRoomTempC, 1)} °C</td><td>${ref('S12')}</td></tr>
    </tbody></table>`);
    const verdictClass = rv.verdictCode === 'natural' ? 'ok' : rv.verdictCode === 'mechanical' ? 'warn' : 'bad';
    let action;
    if (rv.verdictCode === 'natural') {
      action = `Provide low-level inlet and high-level outlet louvres of at least ${f(Math.max(rv.reqLouverAreaM2, 0), 2)} m² free area each (${f(rv.louverAreaM2, 2)} m² currently specified), ${f(rv.stackHeightM, 1)} m apart vertically.`;
    } else if (rv.verdictCode === 'mechanical') {
      action = `Provide duty/standby extract (or supply) fans rated <strong>${f(rv.reqFlowLs, 0)} L/s (${f(rv.reqFlowM3h, 0)} m³/h)</strong> against the system resistance, with make-up air inlet louvres, giving ${f(rv.ach, 1)} air changes per hour.${rv.reqLouverAreaM2 > 0 && rv.reqLouverAreaM2 < 900 ? ` <strong>Alternative:</strong> enlarge the low-level inlet and high-level outlet louvres to at least ${f(rv.reqLouverAreaM2, 2)} m² free area each (currently ${f(rv.louverAreaM2, 2)} m²), ${f(rv.stackHeightM, 1)} m apart, and natural ventilation becomes sufficient — check this is practical on the available external walls.` : ''}`;
    } else {
      action = `Provide active cooling (DX or chilled-water) with a sensible cooling capacity of at least <strong>${f(rv.designHeatKW, 2)} kW</strong> (${f(rv.designHeatKW * 3412.14, 0)} BTU/h), duty/standby, to hold the room at ≤ ${f(rv.tMax, 0)} °C.`;
    }
    h.push(`<div class="cs-verdict cs-${verdictClass}"><div class="cs-verdict-title">${esc(rv.verdictTitle)}</div><p>${esc(rv.verdictDetail)}</p><p><strong>Recommendation:</strong> ${action}</p></div>`);

    // ---------- 8. References ----------
    h.push(`<h2>8. References &amp; Evidence Grading</h2>`);
    h.push(`<table class="cs-table cs-sm"><thead><tr><th>Ref</th><th>Document</th><th>Used for</th></tr></thead><tbody>`);
    Object.keys(REFS).forEach((id) => {
      const r = REFS[id];
      h.push(`<tr id="ref-${id}"><td><strong>${id}</strong></td><td><a href="${esc(r.url)}">${esc(r.code)}</a> — ${esc(r.title)}</td><td>${esc(r.use)}</td></tr>`);
    });
    h.push(`</tbody></table>`);
    h.push(`<table class="cs-table cs-sm"><tbody>${['A', 'B', 'C'].map((g) => `<tr><td>${grade(g)}</td><td>${esc(GRADE_TEXT[g])}</td></tr>`).join('')}</tbody></table>`);
    h.push(`<p class="cs-note"><strong>Limitations.</strong> Standards are cited by clause; their full text is available from BSI. Grade B values are typical for the product class and must be replaced with the declared power loss of the actual products selected (BS EN IEC 61439-1 cl. 10.10 requires manufacturer data for verification by calculation). Grade C values are design assumptions (conductor temperature, joint resistance, link length, AC factor, allowances) to be confirmed by the assembly manufacturer. BS EN IEC 61439-1 limits verification of temperature rise by calculation to assemblies and circuits within its stated current limits; above these, verification by test or by comparison with a tested reference design is required.</p>`);
    return h.join('\n');
  }

  const CSS = `
    @page { size: A4 portrait; margin: 14mm 12mm; }
    body { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 9.5pt; color: #111827; line-height: 1.4; margin: 0; }
    .cs-wrap { max-width: 1100px; margin: 0 auto; padding: 18px; }
    .cs-header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .cs-kicker { font-size: 8.5pt; font-weight: bold; color: #1d4ed8; letter-spacing: 0.6px; }
    h1 { font-size: 15pt; margin: 2px 0 6px; }
    h2 { font-size: 12pt; border-bottom: 1px solid #94a3b8; padding-bottom: 2px; margin: 16px 0 6px; page-break-after: avoid; }
    h3 { font-size: 10.2pt; margin: 10px 0 4px; page-break-after: avoid; }
    p { margin: 4px 0; }
    code { font-family: Consolas, "Courier New", monospace; font-size: 8.5pt; }
    .cs-meta { width: 100%; border-collapse: collapse; font-size: 8.8pt; }
    .cs-meta td { border: 1px solid #cbd5e1; padding: 3px 6px; }
    .cs-meta td:nth-child(odd) { background: #f1f5f9; font-weight: bold; width: 12%; }
    .cs-table { width: 100%; border-collapse: collapse; margin: 5px 0 9px; font-size: 8.8pt; }
    .cs-table th, .cs-table td { border: 1px solid #64748b; padding: 3px 5px; vertical-align: top; text-align: left; }
    .cs-table th { background: #e2e8f0; }
    .cs-table td.num, .cs-table th.num { text-align: right; white-space: nowrap; }
    .cs-table tfoot td { background: #f1f5f9; font-weight: bold; }
    .cs-table tr.cs-key td { background: #eff6ff; }
    .cs-sm { font-size: 8pt; }
    .cs-note { font-size: 8.5pt; color: #334155; }
    .cs-calc { font-size: 8.6pt; background: #f8fafc; border-left: 3px solid #1d4ed8; padding: 4px 8px; margin: 4px 0; }
    .cs-ref { color: #1d4ed8; text-decoration: none; font-size: 8pt; font-weight: bold; }
    .cs-basis { color: #475569; font-size: 7.8pt; }
    .cs-grade { display: inline-block; min-width: 14px; text-align: center; font-weight: bold; font-size: 7.8pt; border-radius: 3px; padding: 0 3px; border: 1px solid #334155; }
    .cs-grade-A { background: #dcfce7; }
    .cs-grade-B { background: #fef9c3; }
    .cs-grade-C { background: #fee2e2; }
    .cs-fig { border: 1px solid #94a3b8; padding: 4px; margin: 4px 0 8px; }
    .cs-fig svg, .cs-fig img { width: 100%; height: auto; display: block; }
    .cs-dev { border: 1px solid #cbd5e1; margin: 8px 0; padding: 5px 7px; page-break-inside: avoid; }
    .cs-dev-head { font-weight: bold; font-size: 9.6pt; }
    .cs-dev-sub { font-weight: normal; color: #475569; font-size: 8.2pt; margin-left: 6px; }
    .cs-dev-w { float: right; }
    .cs-tag { background: #0f172a; color: #fff; padding: 0 5px; border-radius: 3px; }
    .cs-verdict { border: 2px solid; padding: 7px 10px; margin: 8px 0; }
    .cs-verdict-title { font-weight: bold; font-size: 11pt; }
    .cs-ok { border-color: #16a34a; background: #f0fdf4; }
    .cs-warn { border-color: #d97706; background: #fffbeb; }
    .cs-bad { border-color: #dc2626; background: #fef2f2; }
    .cs-toolbar { position: sticky; top: 0; background: #0f172a; color: #fff; padding: 8px 18px; display: flex; gap: 10px; align-items: center; }
    .cs-toolbar button { background: #2563eb; color: #fff; border: 0; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 10pt; }
    @media print { .cs-toolbar { display: none; } .cs-wrap { padding: 0; max-width: none; } }
  `;

  function buildHTMLDocument(project, evalRes) {
    const body = buildBody(project, evalRes);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${esc(project.meta.projectName || 'Switchboard')} — Heat Loss Calculation Statement</title><style>${CSS}</style></head>
<body><div class="cs-toolbar"><strong>Heat Loss Calculation Statement</strong><button onclick="window.print()">Print / Save as PDF</button></div><div class="cs-wrap">${body}</div></body></html>`;
  }

  /** Open the statement in a new window ready to print or save as PDF. */
  function openPrintable(project, evalRes) {
    const html = buildHTMLDocument(project, evalRes);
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
    a.download = `${slug(project)}_Heat_Calc_Statement.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return false;
  }

  function slug(project) {
    return String((project.meta && project.meta.projectNumber) || 'switchgear').replace(/[^a-z0-9_-]/gi, '_');
  }

  /** Render the SVG front view to a PNG data URI (Word cannot display inline SVG). */
  function svgToPngDataUri(svgText, scale) {
    return new Promise((resolve) => {
      try {
        const m = svgText.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
        const vw = m ? Number(m[1]) : 1200;
        const vh = m ? Number(m[2]) : 800;
        const k = scale || 1.6;
        const img = new Image();
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = Math.round(vw * k);
          c.height = Math.round(vh * k);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve({ uri: c.toDataURL('image/png'), w: vw, h: vh });
        };
        img.onerror = () => resolve(null);
        img.src = url;
      } catch (e) {
        resolve(null);
      }
    });
  }

  /** Download the statement as a Word document (.doc, HTML-based) with the front view as an image. */
  async function exportWord(project, evalRes) {
    const svg = buildFrontViewSVG(project, evalRes);
    const png = await svgToPngDataUri(svg, 1.6);
    const imgTag = png ? `<img src="${png.uri}" width="680" height="${Math.round((680 * png.h) / png.w)}" alt="Front elevation"/>` : svg;
    const body = buildBody(project, evalRes, { frontViewImg: imgTag })
      .replace(/<table class="cs-(table|meta)/g, '<table border="1" cellspacing="0" cellpadding="3" class="cs-$1');
    const doc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="en">
<head><meta charset="UTF-8"/><title>${esc(project.meta.projectName || 'Switchboard')} — Heat Loss Calculation Statement</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>${CSS}</style></head><body>${body}</body></html>`;
    const blob = new Blob(['﻿' + doc], { type: 'application/msword;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slug(project)}_Heat_Calc_Statement.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  return { REFS, GRADE_TEXT, buildFrontViewSVG, buildBody, buildHTMLDocument, openPrintable, exportWord, sourceFor, componentSource };
})();
