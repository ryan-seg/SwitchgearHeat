/**
 * Generic IEC 60439 / 61439 Protective Device, Starter, Eaton HRC Fuse & Busbar Standard Library
 * Representative manufacturer power dissipation values at rated current In (3-pole, 400V 50Hz).
 * Sorted strictly by: Type (category) -> Manufacturer -> Model / Series -> Size (numeric rating).
 * Every device includes optional sourceRef & sourceUrl evidence links; all entries are editable.
 */

window.SGCatalog = (function () {
  'use strict';

  const SOURCE_URLS = {
    eatonNH: 'https://www.eaton.com/gb/en-gb/catalog/electrical-circuit-protection/nh-fuse-links.html',
    iec60947_2: 'https://webstore.iec.ch/en/publication/89874',
    iec60898_1: 'https://webstore.iec.ch/en/publication/21972',
    iec60947_4_1: 'https://webstore.iec.ch/en/publication/81571',
    iec61800_9: 'https://webstore.iec.ch/en/publication/75172',
    iec61439_1: 'https://webstore.iec.ch/en/publication/63351',
    powellUk: 'https://www.powellind.com/products/low-voltage-switchgear',
    actemiumUk: 'https://www.actemium.co.uk/',
    abbTmaxXt: 'https://search.abb.com/library/Download.aspx?DocumentID=1SDC210099D0206&LanguageCode=en&DocumentPartId=&Action=Launch',
    abbMotorCatalog: 'https://search.abb.com/library/Download.aspx?DocumentID=1SBC100214C0201&LanguageCode=en&DocumentPartId=&Action=Launch',
  };

  // ===========================================================================================
  // MANUFACTURER DATASHEET VALUES (ABB) — transcribed from the published tables, December 2026.
  // Every value below is copied from the cited page; nothing is interpolated. Losses are per pole
  // at the stated current; device loss = W/pole × 3 and scales with (I/I_rated)² (IEC TR 60890).
  // ===========================================================================================
  const ABB_DOCS = {
    xt: {
      ref: 'M7',
      doc: 'ABB SACE Tmax XT — Technical characteristics, IEC (1SDC210099D0206, 2024)',
      url: SOURCE_URLS.abbTmaxXt,
    },
    mpc: {
      ref: 'M8',
      doc: 'ABB Motor Protection and Control — Main Catalog 2025-2026 (1SBC100214C0201)',
      url: SOURCE_URLS.abbMotorCatalog,
    },
  };

  // Tmax XT power loss per pole at In [W/pole], fixed (F) and plug-in/withdrawable (P/W).
  // Source: 1SDC210099D0206 p. 1/8 (XT1–XT6) and p. 1/9 (XT7). Annex G of IEC 60947-2, free air.
  const ABB_XT_TM = {
    // Thermomagnetic or magnetic-only trip units (TMD / TMA / TMG / MF / MA)
    XT1: { 16: [1.5, 1.6], 20: [1.8, 2.0], 25: [2.0, 2.8], 32: [2.1, 3.2], 40: [2.6, 4.6], 50: [3.7, 5.0], 63: [4.3, 6.0], 80: [4.8, 7.2], 100: [7.0, 10.0], 125: [10.7, 14.7], 160: [15.0, null] },
    XT2: { 16: [1.3, 1.5], 20: [1.6, 1.9], 25: [2.0, 2.5], 32: [2.6, 3.0], 40: [3.7, 4.4], 50: [4.1, 4.7], 63: [4.8, 5.7], 80: [5.8, 6.8], 100: [8.1, 9.5], 125: [11.4, 14.0], 160: [16.1, 19.0] },
    XT4: { 63: [5.3, 5.7], 80: [5.5, 6.1], 100: [6.2, 7.2], 125: [7.4, 9.0], 160: [8.9, 10.8], 200: [11.9, 14.9], 250: [16.4, 21.1] },
    XT5: { 320: [16.9, 23], 400: [24.1, 33.6], 500: [33.5, 45.8], 630: [47.8, 67.3] },
    XT6: { 630: [34.4, 42.5], 800: [54.2, 67.7] },
  };
  const ABB_XT_EKIP = {
    // Electronic trip units (Ekip Dip / Ekip Touch)
    XT2: { 10: [0.1, 0.1], 25: [0.8, 0.9], 63: [1.7, 2.1], 100: [4.2, 5.2], 160: [10.8, 13.4] },
    XT4: { 40: [0.6, 0.7], 63: [1.4, 1.8], 100: [3.5, 4.5], 160: [8.9, 11.5], 250: [16.4, 22.7] },
    XT5: { 250: [8, 11.7], 320: [11.6, 17.7], 400: [19, 27.6], 500: [28.3, 40.6], 630: [45, 64.5] },
    XT6: { 630: [33.2, 41.5], 800: [53.4, 66.7], 1000: [83.5, null] },
    XT7: { 800: [24, 35], 1000: [37, 55], 1250: [57, 86], 1600: [94, 141] },
  };

  /** One Tmax XT breaker as a 3-pole I²R sub-component carrying grade-A source data. */
  function abbXt(frame, inA, trip, label) {
    const tbl = trip === 'ekip' ? ABB_XT_EKIP : ABB_XT_TM;
    const row = tbl[frame] && tbl[frame][inA];
    if (!row) throw new Error(`No Tmax XT data for ${frame} ${inA} A ${trip}`);
    const tripName = trip === 'ekip' ? 'Ekip Dip' : trip === 'ma' ? 'TM/MA' : 'TMD/TMA';
    const out = {
      name: `${label || 'MCCB'} — ABB Tmax ${frame} ${tripName} In ${inA} A (fixed)`,
      ratedCurrentA: inA,
      ratedLossW: Math.round(row[0] * 3 * 100) / 100,
      fixedLossW: 0,
      kind: 'mccb',
      src: {
        grade: 'A',
        ref: ABB_DOCS.xt.ref,
        doc: ABB_DOCS.xt.doc,
        url: ABB_DOCS.xt.url,
        page: frame === 'XT7' ? '1/9' : '1/8',
        part: `Tmax ${frame} ${tripName} In=${inA} A, 3P, F`,
        basis: `${row[0]} W/pole × 3 poles at In ${inA} A (fixed version${row[1] != null ? `; plug-in/withdrawable ${row[1]} W/pole` : ''})`,
      },
    };
    out.src.lossW = out.ratedLossW;
    out.src.fixW = out.fixedLossW;
    out.src.ratedA = out.ratedCurrentA;
    return out;
  }

  // AF contactors: Ie AC-3 at 380-400 V [A], power dissipation per pole at Ie AC-3 [W],
  // coil max. holding power for coil code 13 (100...250 V AC) [W].
  // Source: 1SBC100214C0201 — main-pole data p. 3/94 (AF09–AF38), 3/95 (AF40–AF96), 3/96 (AF116–AF370);
  // magnet-system data p. 3/108, 3/112, 3/114.
  const ABB_AF = {
    AF09: { ie: 9, w: 0.1, coil: 2, page: '3/94, 3/108' },
    AF12: { ie: 12, w: 0.2, coil: 2, page: '3/94, 3/108' },
    AF16: { ie: 18, w: 0.35, coil: 2, page: '3/94, 3/108' },
    AF26: { ie: 26, w: 0.6, coil: 2, page: '3/94, 3/108' },
    AF30: { ie: 32, w: 0.9, coil: 2, page: '3/94, 3/108' },
    AF38: { ie: 38, w: 1.3, coil: 2, page: '3/94, 3/108' },
    AF40: { ie: 40, w: 1, coil: 2, page: '3/95, 3/112' },
    AF52: { ie: 53, w: 1.7, coil: 2, page: '3/95, 3/112' },
    AF65: { ie: 65, w: 2.7, coil: 2, page: '3/95, 3/112' },
    AF80: { ie: 80, w: 3, coil: 2.1, page: '3/95, 3/112' },
    AF96: { ie: 105, w: 4.5, coil: 2.1, page: '3/95, 3/112' },
    AF116: { ie: 116, w: 2, coil: 2.8, page: '3/96, 3/114' },
    AF140: { ie: 140, w: 3, coil: 2.8, page: '3/96, 3/114' },
    AF146: { ie: 146, w: 3, coil: 2.8, page: '3/96, 3/114' },
    AF190: { ie: 190, w: 4, coil: 2.5, page: '3/96, 3/114' },
    AF205: { ie: 205, w: 5, coil: 2.5, page: '3/96, 3/114' },
    AF265: { ie: 265, w: 9, coil: 4.3, page: '3/96, 3/114' },
    AF305: { ie: 305, w: 12, coil: 4.3, page: '3/96, 3/114' },
    AF370: { ie: 370, w: 17, coil: 4.3, page: '3/96, 3/114' },
  };

  /**
   * AF contactor as a sub-component. currentShare = fraction of the starter's line current carried by
   * the contactor poles (1 for DOL/line, 1/√3 for the line and delta contactors of a star-delta in run).
   * Modelled with ratedCurrentA = Ie / currentShare so that P = 3·W·(I_line·share/Ie)².
   */
  function abbAf(type, label, currentShare, selectionNote) {
    const d = ABB_AF[type];
    if (!d) throw new Error(`No AF data for ${type}`);
    const share = currentShare || 1;
    const out = {
      name: `${label} — ABB ${type}-30 (Ie AC-3 ${d.ie} A, coil 100-250 V AC)`,
      ratedCurrentA: Math.round((d.ie / share) * 100) / 100,
      ratedLossW: Math.round(d.w * 3 * 100) / 100,
      fixedLossW: d.coil,
      kind: 'contactor',
      src: {
        grade: 'A',
        ref: ABB_DOCS.mpc.ref,
        doc: ABB_DOCS.mpc.doc,
        url: ABB_DOCS.mpc.url,
        page: d.page,
        part: `${type}-30-..-13`,
        basis:
          `${d.w} W/pole × 3 at Ie AC-3 ${d.ie} A (400 V) + coil holding ${d.coil} W` +
          (share !== 1 ? `; carries I/√3 in run, so modelled at line-equivalent ${Math.round((d.ie / share) * 10) / 10} A` : '') +
          (selectionNote ? `; ${selectionNote}` : ''),
      },
    };
    out.src.lossW = out.ratedLossW;
    out.src.fixW = out.fixedLossW;
    out.src.ratedA = out.ratedCurrentA;
    return out;
  }

  // MS132 / MS165 manual motor starters: setting range [A], power loss per pole at the upper setting [W].
  // Source: 1SBC100214C0201 p. 2/29 "Resistance and power loss per pole".
  const ABB_MS = {
    'MS132-2.5': { lo: 1.6, hi: 2.5, w: 1.8 },
    'MS132-4.0': { lo: 2.5, hi: 4.0, w: 1.8 },
    'MS132-6.3': { lo: 4.0, hi: 6.3, w: 1.8 },
    'MS132-10': { lo: 6.3, hi: 10, w: 2.0 },
    'MS132-12': { lo: 8, hi: 12, w: 2.3 },
    'MS132-16': { lo: 10, hi: 16, w: 2.8 },
    'MS132-25': { lo: 20, hi: 25, w: 2.8 },
    'MS132-32': { lo: 25, hi: 32, w: 3.1 },
    'MS165-42': { lo: 30, hi: 42, w: 5.47 },
    'MS165-54': { lo: 40, hi: 54, w: 6.99 },
    'MS165-65': { lo: 52, hi: 65, w: 8.03 },
    'MS165-73': { lo: 62, hi: 73, w: 9.59 },
    'MS165-80': { lo: 70, hi: 80, w: 10.88 },
  };

  function abbMs(type) {
    const d = ABB_MS[type];
    if (!d) throw new Error(`No MS data for ${type}`);
    const out = {
      name: `Manual motor starter (incl. thermal overload) — ABB ${type} (${d.lo}–${d.hi} A)`,
      ratedCurrentA: d.hi,
      ratedLossW: Math.round(d.w * 3 * 100) / 100,
      fixedLossW: 0,
      kind: 'mpcb',
      src: {
        grade: 'A',
        ref: ABB_DOCS.mpc.ref,
        doc: ABB_DOCS.mpc.doc,
        url: ABB_DOCS.mpc.url,
        page: '2/29',
        part: type,
        basis: `${d.w} W/pole × 3 at upper setting ${d.hi} A (P = I²R per pole; includes the thermal overload element)`,
      },
    };
    out.src.lossW = out.ratedLossW;
    out.src.fixW = out.fixedLossW;
    out.src.ratedA = out.ratedCurrentA;
    return out;
  }

  // DOL selection: ABB "DOL starters protected by MS manual motor starters, coordination type 2,
  // AC-3, 16 kA or 50 kA, 400 V" (1SBC100214C0201 p. 13/9); 55 kW from "DOL starters protected by
  // MCCB (magnetic only) and overload relays" (p. 13/28).
  const ABB_DOL_TYPE2 = {
    0.75: { flc: 1.9, ms: 'MS132-2.5', af: 'AF09' },
    1.5: { flc: 3.6, ms: 'MS132-4.0', af: 'AF26' },
    2.2: { flc: 4.9, ms: 'MS132-6.3', af: 'AF26' },
    4: { flc: 8.5, ms: 'MS132-10', af: 'AF26' },
    5.5: { flc: 11.5, ms: 'MS132-12', af: 'AF26' },
    7.5: { flc: 15.5, ms: 'MS132-16', af: 'AF30' },
    11: { flc: 22, ms: 'MS132-25', af: 'AF30' },
    15: { flc: 29, ms: 'MS132-32', af: 'AF30' },
    18.5: { flc: 35, ms: 'MS165-42', af: 'AF40' },
    22: { flc: 41, ms: 'MS165-54', af: 'AF52' },
    30: { flc: 55, ms: 'MS165-65', af: 'AF65' },
    37: { flc: 66, ms: 'MS165-73', af: 'AF80' },
    45: { flc: 80, ms: 'MS165-80', af: 'AF96' },
    55: { flc: 97, mccb: ['XT2', 160, 'ma'], af: 'AF116', olr: 'TF140DU' },
  };

  // Star-delta selection: ABB "Star-delta starters protected by thermal overload relays"
  // (1SBC100214C0201 p. 13/66–13/67): line KM1 / delta KM3 / star KM2 contactors and overload relay.
  const ABB_SD = {
    11: { flc: 22, line: 'AF12', star: 'AF09', olr: 'TF42-13' },
    15: { flc: 29, line: 'AF16', star: 'AF09', olr: 'TF42-20' },
    18.5: { flc: 35, line: 'AF26', star: 'AF26', olr: 'TF42-24' },
    22: { flc: 41, line: 'AF26', star: 'AF26', olr: 'TF42-24' },
    30: { flc: 55, ratingA: 66, line: 'AF40', star: 'AF40', olr: 'TF65-40', notListed: true },
    37: { flc: 66, line: 'AF40', star: 'AF40', olr: 'TF65-40' },
    45: { flc: 80, line: 'AF52', star: 'AF40', olr: 'TF65-47' },
    55: { flc: 97, line: 'AF65', star: 'AF40', olr: 'TF65-60' },
    75: { flc: 132, line: 'AF80', star: 'AF52', olr: 'TF96-78' },
    90: { flc: 160, line: 'AF96', star: 'AF65', olr: 'TF96-96' },
    110: { flc: 195, line: 'AF116', star: 'AF116', olr: 'TF140DU-135' },
    132: { flc: 230, line: 'AF140', star: 'AF116', olr: 'TF140DU-135' },
    160: { flc: 280, line: 'AF190', star: 'AF140', olr: 'TA200DU-175' },
  };

  /** Tmax XT thermomagnetic / magnetic-only frame for a given isolator rating (smallest listed In ≥ A). */
  function xtForRating(amps, trip) {
    // Feeder MCCBs (TMD/TMA): XT1 up to 160 A. Motor isolators ('ma'): XT2 / XT4 (MA available), then XT5.
    const order = trip === 'ekip' ? ['XT2', 'XT4', 'XT5', 'XT6', 'XT7'] : trip === 'ma' ? ['XT2', 'XT4', 'XT5', 'XT6'] : ['XT1', 'XT4', 'XT5', 'XT6'];
    const tbl = trip === 'ekip' ? ABB_XT_EKIP : ABB_XT_TM;
    let best = null;
    order.forEach((fr) => {
      Object.keys(tbl[fr] || {}).forEach((k) => {
        const inA = Number(k);
        if (inA >= amps && (!best || inA < best.inA)) best = { frame: fr, inA };
      });
    });
    return best;
  }

  /**
   * Typical UK Form 4 Type 7 LV Switchboard Compartment Heights (BS EN 61439-2 / BEAMA)
   * Representative of UK industrial panel builders (Powell UK PowlCentre, Actemium UK / Twyver).
   * Note: Form 4 Type 7 requires an individual metallic-segregated terminal & integral cable glanding chamber
   * per functional unit; fuse-switches are routinely stepped up 1 frame size for thermal derating (e.g. 125A fuse in 160A compartment).
   */
  const COMPARTMENT_HEIGHT_GUIDE = [
    { type: 'MCB / RCBO / Small 1P–3P Feeder (≤63 A)', heightMm: '200 mm', moduleSpec: '100A Frame · Form 4 Type 7 (Integral Gland Box)', basis: 'BS EN 61439-2 Form 4 Type 7 (Powell / Actemium) — DIN module + dedicated glanding zone' },
    { type: 'HRC Fuse-Switch 16 – 63 A (NH000 / NH0 / NH02)', heightMm: '200 – 250 mm', moduleSpec: 'Fitted in 100A / 160A Frame (Thermal Derating)', basis: 'Form 4 Type 7: upsized 1 frame for enclosed heat dissipation + individual cable box' },
    { type: 'HRC Fuse-Switch 80 – 125 A (NH00 / NH02)', heightMm: '300 mm', moduleSpec: '125A Fuse in 160A / 200A Compartment', basis: 'UK Form 4 Type 7 practice (Powell / Actemium): 125A fuse housed in 160A frame for heat' },
    { type: 'HRC Fuse-Switch 160 A (NH00 / NH02)', heightMm: '350 mm', moduleSpec: '160A Fuse in 250A Compartment', basis: 'Form 4 Type 7 thermal upsizing + 70–120 mm² cable bending & glanding clearance' },
    { type: 'HRC Fuse-Switch 200 – 250 A (NH1 / NH02)', heightMm: '400 mm', moduleSpec: '250A Fuse in 315A / 400A Compartment', basis: 'Form 4 Type 7 segregated rear/side cable chamber + thermal air gap' },
    { type: 'HRC Fuse-Switch 315 – 400 A (NH2)', heightMm: '450 mm', moduleSpec: '400A Frame (or 630A Thermal Frame)', basis: 'Form 4 Type 7 heavy copper risers + segregated gland plate' },
    { type: 'HRC Fuse-Switch 500 – 800 A (NH3 / NH4)', heightMm: '550 – 650 mm', moduleSpec: '630A – 800A Heavy Frame', basis: 'Form 4 Type 7 multi-core cable termination box + high-current thermal clearance' },
    { type: 'HRC Fuse-Switch 1000 – 1250 A (NH4)', heightMm: '700 – 750 mm', moduleSpec: '1250A Incomer / Heavy Feeder Cubicle', basis: 'Form 4 Type 7 full-width compartment + laminated copper busbar risers' },
    { type: 'MCCB Feeder (100 – 250 A / 400 – 630 A)', heightMm: '250 – 350 mm / 400 – 500 mm', moduleSpec: 'Form 4 Type 7 Modular Drawer / Fixed', basis: 'BS EN 61439-2 Form 4 Type 7 + IEC 60947-2 rotary handle & phase barriers' },
    { type: 'DOL Starter (0.75 – 15 kW / 18.5 – 55 kW)', heightMm: '200 – 250 mm / 300 – 400 mm', moduleSpec: 'Form 4 Type 7 MCC Tier (150/200/300/400mm)', basis: 'Powell / Actemium MCC drawer: MPCB + Contactor + Overload + control terminals' },
    { type: 'Star-Delta / Soft Starter (15 – 110 kW)', heightMm: '350 – 550 mm', moduleSpec: 'Form 4 Type 7 MCC Tier', basis: '3-contactor bank or thyristor heatsink + Form 4 Type 7 top/bottom ventilation' },
    { type: 'Variable Speed Drive (VSD 4 – 45 kW / 55 – 250 kW)', heightMm: '400 – 700 mm / 750 – 1350 mm', moduleSpec: 'Form 4 Type 7 Ventilated Drive Cubicle', basis: 'IGBT heatsink + mandatory 150–200 mm top/bottom cooling plenum & fan duct' },
    { type: 'Drawout ACB Incomer / Coupler (800 – 4000 A)', heightMm: '750 – 950 mm', moduleSpec: 'Full-Width 800–1000 mm Cubicle', basis: 'BS EN 61439-2 Form 4 Type 7: drawout cassette, arc chute vent & rear stabs' },
  ];

  function getTypicalHeightEvidence(tpl) {
    const h = Number(tpl.defaultHeightMm) || 250;
    const amps = Number(tpl.ratedCurrentA) || 0;
    const cat = String(tpl.category || '').toLowerCase();
    if (cat.includes('acb') || tpl.role === 'incomer' || tpl.role === 'bus_coupler' || tpl.role === 'interconnector') {
      return `Form 4 Type 7 (${h}mm) · Drawout ACB cassette + arc chute vent & rear stabs (Powell / Actemium)`;
    }
    if (cat.includes('vsd') || cat.includes('inverter')) {
      return `Form 4 Type 7 (${h}mm) · VSD chassis + ≥150mm top/bottom cooling plenum (BS EN 61439-2)`;
    }
    if (cat.includes('hrc') || cat.includes('fuse')) {
      const upsizedFrame =
        amps <= 63 ? '100A' : amps <= 125 ? '160A' : amps <= 160 ? '250A' : amps <= 250 ? '400A' : amps <= 400 ? '630A' : `${amps}A`;
      return `Form 4 Type 7 (${h}mm) · ${amps}A fuse in ${upsizedFrame} thermal-upsized compartment + integral gland box`;
    }
    if (cat.includes('starter') || cat.includes('dol')) {
      return `Form 4 Type 7 MCC (${h}mm) · Contactor + overload + segregated Type 7 cable box (Powell / Actemium)`;
    }
    if (cat.includes('mccb')) {
      return `Form 4 Type 7 (${h}mm) · IEC 60947-2 MCCB + dedicated Type 7 cable termination chamber`;
    }
    if (cat.includes('spare')) {
      return `Form 4 Type 7 modular spare compartment (${h}mm)`;
    }
    return `Form 4 Type 7 (${h}mm) · BS EN 61439-2 / BEAMA segregated compartment + integral gland plate`;
  }

  const BUSBAR_PRESETS = [
    {
      id: 'bb-630',
      name: '630 A — 1 × 50 × 6 mm Cu (300 mm²)',
      ratedCurrentA: 630,
      material: 'cu_100',
      barsPerPhase: 1,
      widthMm: 50,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 100,
      certRef: 'IEC 60439-1 / 61439-1 Type Tested 630A',
    },
    {
      id: 'bb-800',
      name: '800 A — 1 × 60 × 8 mm Cu (480 mm²)',
      ratedCurrentA: 800,
      material: 'cu_100',
      barsPerPhase: 1,
      widthMm: 60,
      thicknessMm: 8,
      gapMm: 8,
      phaseSpacingMm: 100,
      certRef: 'IEC 60439-1 / 61439-1 Type Tested 800A',
    },
    {
      id: 'bb-1000',
      name: '1000 A — 2 × 50 × 6 mm Cu (600 mm²)',
      ratedCurrentA: 1000,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 50,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 110,
      certRef: 'IEC 60439-1 / 61439-1 Type Tested 1000A',
    },
    {
      id: 'bb-1250',
      name: '1250 A — 2 × 75 × 6 mm Cu (900 mm²)',
      ratedCurrentA: 1250,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 75,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 120,
      certRef: 'BS EN 60439-1 Type 439 Cert — 2×75×6mm (1250A)',
    },
    {
      id: 'bb-1600',
      name: '1600 A — 2 × 80 × 8 mm Cu (1280 mm²)',
      ratedCurrentA: 1600,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 80,
      thicknessMm: 8,
      gapMm: 8,
      phaseSpacingMm: 125,
      certRef: 'IEC 61439-1 Type Tested 1600A — 2×80×8mm',
    },
    {
      id: 'bb-2000',
      name: '2000 A — 2 × 80 × 10 mm Cu (1600 mm²)',
      ratedCurrentA: 2000,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 80,
      thicknessMm: 10,
      gapMm: 10,
      phaseSpacingMm: 130,
      certRef: 'IEC 61439-1 Type Tested 2000A',
    },
    {
      id: 'bb-2500',
      name: '2500 A — 2 × 100 × 10 mm Cu (2000 mm²)',
      ratedCurrentA: 2500,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 100,
      thicknessMm: 10,
      gapMm: 10,
      phaseSpacingMm: 140,
      certRef: 'IEC 61439-1 Type Tested 2500A',
    },
    {
      id: 'bb-3200',
      name: '3200 A — 3 × 100 × 10 mm Cu (3000 mm²)',
      ratedCurrentA: 3200,
      material: 'cu_100',
      barsPerPhase: 3,
      widthMm: 100,
      thicknessMm: 10,
      gapMm: 10,
      phaseSpacingMm: 160,
      certRef: 'IEC 61439-1 Type Tested 3200A',
    },
    {
      id: 'bb-4000',
      name: '4000 A — 4 × 100 × 10 mm Cu (4000 mm²)',
      ratedCurrentA: 4000,
      material: 'cu_100',
      barsPerPhase: 4,
      widthMm: 100,
      thicknessMm: 10,
      gapMm: 10,
      phaseSpacingMm: 180,
      certRef: 'IEC 61439-1 Type Tested 4000A',
    },
    {
      id: 'bb-v400',
      name: '400 A Vertical — 1 × 30 × 6 mm Cu (180 mm²)',
      ratedCurrentA: 400,
      material: 'cu_100',
      barsPerPhase: 1,
      widthMm: 30,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 80,
      certRef: 'Vertical Dropper 400A',
    },
    {
      id: 'bb-v800',
      name: '800 A Vertical — 1 × 60 × 6 mm Cu (360 mm²)',
      ratedCurrentA: 800,
      material: 'cu_100',
      barsPerPhase: 1,
      widthMm: 60,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 95,
      certRef: 'Vertical Dropper 800A',
    },
    {
      id: 'bb-v1250',
      name: '1250 A Vertical — 2 × 75 × 6 mm Cu (900 mm²)',
      ratedCurrentA: 1250,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 75,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 120,
      certRef: 'Vertical Dropper 1250A — 2×75×6mm (900mm²)',
    },
    {
      id: 'bb-v1600',
      name: '1600 A Vertical — 2 × 80 × 8 mm Cu (1280 mm²)',
      ratedCurrentA: 1600,
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 80,
      thicknessMm: 8,
      gapMm: 8,
      phaseSpacingMm: 125,
      certRef: 'Vertical Dropper 1600A — 2×80×8mm',
    },
  ];

  // --- Helper builders for clean, consistent structured library items ---
  function makeAcb(id, role, modelSeries, labelPrefix, amps, pn, pfix, h, notes) {
    return {
      id,
      category: 'ACB',
      manufacturer: 'Generic IEC',
      modelSeries,
      frameSize: `${amps}A Frame (${modelSeries.replace('IEC 60947-2 ', '')})`,
      phases: '3P',
      sizeValue: amps,
      sizeLabel: `${amps} A`,
      name: `${labelPrefix} ${amps}A Drawout (3P/4P)`,
      role,
      ratedCurrentA: amps,
      ratedLossW: pn,
      fixedLossW: pfix,
      defaultHeightMm: h,
      notes,
      sourceRef: 'IEC 60947-2 / Representative Drawout ACB Catalogues (Emax / MasterPact / 3WA / IZMX)',
      sourceUrl: SOURCE_URLS.iec60947_2,
      subComponents: [
        { name: `${labelPrefix} Main Poles & Cradle Contacts (${amps}A)`, ratedCurrentA: amps, ratedLossW: pn, fixedLossW: 0 },
        { name: 'Electronic Trip Unit, Interlocks & Auxiliaries', ratedCurrentA: amps, ratedLossW: 0, fixedLossW: pfix },
      ],
    };
  }

  function makeMccb(id, amps, modelSeries, pn, pfix, h, notes) {
    // ABB Tmax XT datasheet values (grade A). Generic pn/pfix are retained only as a fallback.
    const trip = /Electronic/i.test(modelSeries) ? 'ekip' : 'tm';
    const pick = xtForRating(amps, trip);
    const xt = pick && pick.inA === amps ? abbXt(pick.frame, pick.inA, trip, 'MCCB') : null;
    const frameLabel = amps <= 125 ? '125A Frame (3P)' : `${amps}A Frame (3P)`;
    return {
      id,
      category: 'MCCB',
      manufacturer: xt ? 'ABB' : 'Generic IEC',
      modelSeries: xt ? `Tmax ${pick.frame} ${trip === 'ekip' ? 'Ekip Dip' : 'TMD/TMA'}` : modelSeries,
      frameSize: frameLabel,
      phases: '3P',
      sizeValue: amps,
      sizeLabel: `${amps} A`,
      name: xt ? `MCCB ${amps}A (ABB Tmax ${pick.frame}, ${trip === 'ekip' ? 'Ekip' : 'TM'})` : `MCCB ${amps}A (${modelSeries})`,
      role: 'feeder',
      ratedCurrentA: amps,
      ratedLossW: xt ? xt.ratedLossW : pn,
      fixedLossW: xt ? 0 : pfix,
      defaultHeightMm: h,
      notes: xt ? `${xt.src.basis}. Fixed version; plug-in/withdrawable losses are higher (see datasheet).` : notes,
      sourceRef: xt ? `${xt.src.doc}, p. ${xt.src.page}` : 'IEC 60947-2 / IEC TR 60890 Typical 3-Pole MCCB Losses',
      sourceUrl: xt ? xt.src.url : SOURCE_URLS.iec60947_2,
      src: xt ? xt.src : undefined,
    };
  }

  function makeMcb(id, amps, pn, h) {
    return {
      id,
      category: 'MCB',
      manufacturer: 'Generic IEC',
      modelSeries: 'IEC 60898-1 3P',
      frameSize: '3P DIN (400V)',
      phases: '3P',
      sizeValue: amps,
      sizeLabel: `${amps} A`,
      name: `MCB ${amps}A 3P (Miniature Circuit Breaker)`,
      role: 'feeder',
      ratedCurrentA: amps,
      ratedLossW: pn,
      fixedLossW: 0,
      defaultHeightMm: h,
      notes: `Generic ${amps}A 3-Pole Miniature Circuit Breaker (~${(pn / 3).toFixed(1)}W/pole at In)`,
      sourceRef: 'IEC 60898-1 Table 6 / IEC TR 60890 Typical 3P MCB Losses',
      sourceUrl: SOURCE_URLS.iec60898_1,
    };
  }

  function makeMcb1P(id, amps, pn, h) {
    return {
      id,
      category: 'MCB',
      manufacturer: 'Generic IEC',
      modelSeries: 'IEC 60898-1 1P (230V)',
      frameSize: '1P DIN (230V)',
      phases: '1P',
      sizeValue: amps,
      sizeLabel: `${amps} A (1P)`,
      name: `MCB ${amps}A 1P (230V Single-Phase)`,
      role: 'feeder',
      ratedCurrentA: amps,
      ratedLossW: pn,
      fixedLossW: 0,
      defaultHeightMm: h,
      notes: `Single-phase 230V ${amps}A 1-Pole MCB (${pn.toFixed(1)}W at In) for lighting, sockets, trace heating, or control supplies`,
      sourceRef: 'IEC 60898-1 Table 6 / IEC TR 60890 Typical 1P MCB Losses',
      sourceUrl: SOURCE_URLS.iec60898_1,
    };
  }

  function makeRcbo1P(id, amps, pn, pfix, h) {
    return {
      id,
      category: 'RCBO (1P+N)',
      manufacturer: 'Generic IEC',
      modelSeries: 'IEC 61009-1 1P+N (230V)',
      frameSize: '1P+N DIN (230V)',
      phases: '1P',
      sizeValue: amps,
      sizeLabel: `${amps} A (1P+N)`,
      name: `RCBO ${amps}A 1P+N 30mA (230V Single-Phase)`,
      role: 'feeder',
      ratedCurrentA: amps,
      ratedLossW: pn,
      fixedLossW: pfix,
      defaultHeightMm: h,
      notes: `Single-phase 230V ${amps}A 1P+N RCBO (${pn.toFixed(1)}W poles + ${pfix.toFixed(1)}W electronic sensing)`,
      sourceRef: 'IEC 61009-1 Typical 1P+N RCBO Power Loss Data',
      sourceUrl: SOURCE_URLS.iec60898_1,
    };
  }

  function makeHeater1P(id, amps, kw, mcbW, contW, coilW, h) {
    const totalVar = Math.round((mcbW + contW) * 10) / 10;
    return {
      id,
      category: '1P Control / Heater',
      manufacturer: 'Generic IEC',
      modelSeries: '1P+N Contactor Circuit (230V)',
      frameSize: '1P+N DIN / Contactor (230V)',
      phases: '1P',
      sizeValue: amps,
      sizeLabel: `${amps} A (${kw} kW 1P)`,
      name: `1P Contactor / Heater Circuit ${amps}A (${kw} kW, 230V)`,
      role: 'feeder',
      ratedCurrentA: amps,
      ratedLossW: totalVar,
      fixedLossW: coilW,
      defaultKw: kw,
      defaultHeightMm: h,
      notes: `Single-phase 230V ${amps}A circuit: 1P MCB + 2P Contactor + Holding Coil (lighting, trace heating, space heaters)`,
      sourceRef: 'IEC 60947-4-1 / IEC 60898-1 Single-Phase Contactor Circuit Losses',
      sourceUrl: SOURCE_URLS.iec60947_4_1,
      subComponents: [
        { name: `1P MCB Isolator (${amps}A)`, ratedCurrentA: amps, ratedLossW: mcbW, fixedLossW: 0 },
        { name: `2P AC-1 Contactor (${amps}A Poles + Coil)`, ratedCurrentA: amps, ratedLossW: contW, fixedLossW: coilW },
      ],
    };
  }

  function makeDol1P(id, kw, frameA, mcbW, contW, coilW, olW, h) {
    const totalVar = Math.round((mcbW + contW + olW) * 10) / 10;
    return {
      id,
      category: 'DOL Starter',
      manufacturer: 'Generic IEC',
      modelSeries: 'IEC 60947-4-1 1P DOL (230V)',
      frameSize: '1P DOL (230V)',
      phases: '1P',
      sizeValue: kw,
      sizeLabel: `${kw} kW 1P (${frameA}A)`,
      name: `DOL Starter 1P ${kw} kW (230V, ${frameA}A frame)`,
      role: 'feeder',
      ratedCurrentA: frameA,
      ratedLossW: totalVar,
      fixedLossW: coilW,
      defaultKw: kw,
      defaultHeightMm: h,
      notes: `Single-phase 230V ${kw} kW Direct-On-Line motor starter: 1P MCB + 2P Contactor + Overload + Coil`,
      sourceRef: 'IEC 60947-4-1 Single-Phase DOL Starter Dissipation',
      sourceUrl: SOURCE_URLS.iec60947_4_1,
      subComponents: [
        { name: `1P MCB / MPCB Isolator (${frameA}A)`, ratedCurrentA: frameA, ratedLossW: mcbW, fixedLossW: 0 },
        { name: `2P Contactor (${frameA}A Poles + Coil)`, ratedCurrentA: frameA, ratedLossW: contW, fixedLossW: coilW },
        { name: 'Thermal Overload Relay (1P)', ratedCurrentA: frameA, ratedLossW: olW, fixedLossW: 0 },
      ],
    };
  }

  function makeDol(id, kw, frameA, mpcbW, contW, coilW, olW, auxW, h) {
    const abb = ABB_DOL_TYPE2[kw];
    const aux = {
      name: 'Control circuit / pilot lamps / auxiliaries (allowance)',
      ratedCurrentA: frameA,
      ratedLossW: 0,
      fixedLossW: auxW,
      kind: 'aux',
      src: { grade: 'C', ref: 'S1', basis: 'Allowance for control transformer share, relays and indication' },
    };
    let subs;
    let ratedA = frameA;
    let series = 'IEC 60947-4-1 AC-3 DOL';
    let manufacturer = 'Generic IEC';
    let sourceRef = 'IEC 60947-4-1 / IEC TR 60890 Motor Starter Assembly Dissipation';
    let sourceUrl = SOURCE_URLS.iec60947_4_1;
    let notes = `Direct-On-Line ${kw} kW motor starter: MPCB/MCCB + AC-3 Contactor + Overload + Control Aux`;
    if (abb && abb.ms) {
      const ms = abbMs(abb.ms);
      const af = abbAf(abb.af, 'Line contactor KM1', 1, `ABB type 2 coordination table for ${kw} kW (p. 13/9)`);
      subs = [ms, af, aux];
      ratedA = Math.min(ABB_MS[abb.ms].hi, ABB_AF[abb.af].ie);
      series = `${abb.ms} + ${abb.af} (type 2)`;
      manufacturer = 'ABB';
      sourceRef = `${ABB_DOCS.mpc.doc}, p. 13/9 (DOL, coordination type 2, 400 V)`;
      sourceUrl = ABB_DOCS.mpc.url;
      notes = `ABB DOL ${kw} kW (motor ${abb.flc} A at 400 V): ${abb.ms} manual motor starter (short-circuit + thermal overload) + ${abb.af} contactor, coordination type 2. No separate overload relay.`;
    } else if (abb && abb.mccb) {
      const [fr, inA, trip] = abb.mccb;
      const mccb = abbXt(fr, inA, trip, 'Motor MCCB');
      const af = abbAf(abb.af, 'Line contactor KM1', 1, `ABB DOL table for ${kw} kW (p. 13/28)`);
      const olr = {
        name: `Thermal overload relay ABB ${abb.olr} (typical loss)`,
        ratedCurrentA: frameA,
        ratedLossW: olW,
        fixedLossW: 0,
        kind: 'olr',
        src: { grade: 'B', ref: 'S8', basis: 'ABB does not publish overload-relay loss in the main catalog; typical bimetal relay value' },
      };
      subs = [mccb, af, olr, aux];
      ratedA = Math.min(inA, ABB_AF[abb.af].ie);
      series = `Tmax ${fr} ${inA} MA + ${abb.af} + ${abb.olr}`;
      manufacturer = 'ABB';
      sourceRef = `${ABB_DOCS.mpc.doc}, p. 13/28 (DOL with MCCB magnetic only + overload relay)`;
      sourceUrl = ABB_DOCS.mpc.url;
      notes = `ABB DOL ${kw} kW (motor ${abb.flc} A at 400 V): Tmax ${fr} ${inA} A MA + ${abb.af} + ${abb.olr} overload relay.`;
    } else {
      subs = [
        { name: `MPCB / MCCB Isolator (${frameA}A)`, ratedCurrentA: frameA, ratedLossW: mpcbW, fixedLossW: 0 },
        { name: `Main AC-3 Contactor (${frameA}A Poles + Coil)`, ratedCurrentA: frameA, ratedLossW: contW, fixedLossW: coilW },
        { name: 'Thermal / Electronic Overload Relay', ratedCurrentA: frameA, ratedLossW: olW, fixedLossW: 0 },
        { name: 'Control Circuit / Pilot Lamps / Aux', ratedCurrentA: frameA, ratedLossW: 0, fixedLossW: auxW },
      ];
    }
    const sum = (k) => Math.round(subs.reduce((a, x) => a + (Number(x[k]) || 0), 0) * 10) / 10;
    return {
      id,
      category: 'DOL Starter',
      manufacturer,
      modelSeries: series,
      frameSize: '3P DOL (400V)',
      phases: '3P',
      sizeValue: kw,
      sizeLabel: `${kw} kW (${ratedA}A)`,
      name: `DOL Starter ${kw} kW (${manufacturer === 'ABB' ? 'ABB ' + series : frameA + 'A frame'})`,
      role: 'feeder',
      ratedCurrentA: ratedA,
      ratedLossW: sum('ratedLossW'),
      fixedLossW: sum('fixedLossW'),
      defaultKw: kw,
      defaultHeightMm: h,
      notes,
      sourceRef,
      sourceUrl,
      subComponents: subs,
    };
  }

  function makeStarDelta(id, kw, frameA, mccbW, contW, coilsW, olW, auxW, h) {
    const abb = ABB_SD[kw];
    const aux = {
      name: 'Control circuit & star-delta timer (allowance)',
      ratedCurrentA: frameA,
      ratedLossW: 0,
      fixedLossW: auxW,
      kind: 'aux',
      src: { grade: 'C', ref: 'S1', basis: 'Allowance for timer (e.g. CT-ERS.21S), relays and indication' },
    };
    let subs;
    let ratedA = frameA;
    let series = 'IEC 60947-4-1 Star-Delta';
    let manufacturer = 'Generic IEC';
    let sourceRef = 'IEC 60947-4-1 / IEC TR 60890 Star-Delta Run-Mode Losses';
    let sourceUrl = SOURCE_URLS.iec60947_4_1;
    let notes = `Star-Delta ${kw} kW: MCCB + Main & Delta Contactors in steady run (58% current each) + Overload + Timer`;
    if (abb) {
      const pick = xtForRating(frameA, 'ma');
      const mccb = abbXt(pick.frame, pick.inA, 'ma', 'Isolator / short-circuit MCCB');
      const sel = abb.notListed
        ? `${kw} kW is not listed by ABB; next listed selection (37 kW) used`
        : `ABB star-delta table for ${kw} kW (p. 13/66)`;
      const km1 = abbAf(abb.line, 'Line contactor KM1 (carries I/√3 in run)', 1 / Math.sqrt(3), sel);
      const km3 = abbAf(abb.line, 'Delta contactor KM3 (carries I/√3 in run)', 1 / Math.sqrt(3), sel);
      const km2 = {
        name: `Star contactor KM2 — ABB ${abb.star}-30 (open and de-energised in run)`,
        ratedCurrentA: frameA,
        ratedLossW: 0,
        fixedLossW: 0,
        kind: 'contactor',
        src: { grade: 'A', ref: ABB_DOCS.mpc.ref, doc: ABB_DOCS.mpc.doc, url: ABB_DOCS.mpc.url, page: '13/66', part: `${abb.star}-30`, basis: 'No current and coil off after changeover: 0 W' },
      };
      const olr = {
        name: `Thermal overload relay ABB ${abb.olr} in motor phase leg (typical loss)`,
        ratedCurrentA: frameA,
        ratedLossW: olW,
        fixedLossW: 0,
        kind: 'olr',
        src: { grade: 'B', ref: 'S8', basis: 'ABB does not publish overload-relay loss in the main catalog; typical bimetal relay value' },
      };
      subs = [mccb, km1, km3, km2, olr, aux];
      // Starter rating = the motor current ABB lists the combination for (p. 13/66)
      ratedA = abb.ratingA || abb.flc;
      series = `${abb.line}/${abb.line}/${abb.star} + ${abb.olr}`;
      manufacturer = 'ABB';
      sourceRef = `${ABB_DOCS.mpc.doc}, p. 13/66-13/67 (star-delta) + ${ABB_DOCS.xt.doc}`;
      sourceUrl = ABB_DOCS.mpc.url;
      notes = `ABB star-delta ${kw} kW (motor ${abb.flc} A at 400 V): KM1/KM3 ${abb.line}, KM2 ${abb.star}, ${abb.olr}; Tmax ${pick.frame} ${pick.inA} A isolator.${abb.notListed ? ' 30 kW not listed by ABB: 37 kW contactor selection used.' : ''}`;
    } else {
      subs = [
        { name: `MCCB Isolator (${frameA}A)`, ratedCurrentA: frameA, ratedLossW: mccbW, fixedLossW: 0 },
        { name: 'Main + Delta Contactors (Run Mode, 2 Coils)', ratedCurrentA: frameA, ratedLossW: contW, fixedLossW: coilsW },
        { name: 'Overload Relay (Phase-Leg)', ratedCurrentA: frameA, ratedLossW: olW, fixedLossW: 0 },
        { name: 'Control Circuit & Star-Delta Timer', ratedCurrentA: frameA, ratedLossW: 0, fixedLossW: auxW },
      ];
    }
    const sum = (k) => Math.round(subs.reduce((a, x) => a + (Number(x[k]) || 0), 0) * 10) / 10;
    return {
      id,
      category: 'Star-Delta Starter',
      manufacturer,
      modelSeries: series,
      frameSize: `${frameA}A Frame (3P)`,
      phases: '3P',
      sizeValue: kw,
      sizeLabel: `${kw} kW (${ratedA}A)`,
      name: `Star-Delta Starter ${kw} kW (${manufacturer === 'ABB' ? 'ABB ' + series : frameA + 'A frame'})`,
      role: 'feeder',
      ratedCurrentA: ratedA,
      ratedLossW: sum('ratedLossW'),
      fixedLossW: sum('fixedLossW'),
      defaultKw: kw,
      defaultHeightMm: h,
      notes,
      sourceRef,
      sourceUrl,
      subComponents: subs,
    };
  }

  function makeSoftStarter(id, kw, frameA, mccbW, bypassW, elecW, h, nonBypassed) {
    const modelSeries = nonBypassed ? 'IEC 60947-4-2 Non-Bypassed SCR' : 'IEC 60947-4-2 Bypassed Run';
    const suffix = nonBypassed ? 'Non-Bypassed SCR' : 'Bypassed Run';
    const totalVar = Math.round((mccbW + bypassW) * 10) / 10;
    const tpl = {
      id,
      category: 'Soft Starter',
      manufacturer: 'Generic IEC',
      modelSeries,
      frameSize: `${suffix} (${frameA}A)`,
      phases: '3P',
      sizeValue: kw,
      sizeLabel: `${kw} kW (${frameA}A)`,
      name: `Soft Starter ${kw} kW (${suffix}, ${frameA}A)`,
      role: 'feeder',
      ratedCurrentA: frameA,
      ratedLossW: totalVar,
      fixedLossW: elecW,
      defaultKw: kw,
      defaultHeightMm: h,
      notes: nonBypassed
        ? `Continuous SCR conduction (~3.5 W/A across 3 phases) + MCCB + cooling fan`
        : `MCCB + Soft Starter with internal bypass contactor closed in steady-state run`,
      sourceRef: 'IEC 60947-4-2 Semiconductor Motor Controller Thermal Data',
      sourceUrl: SOURCE_URLS.iec60947_4_1,
      subComponents: [
        (() => {
          const pick = xtForRating(frameA, 'ma');
          return pick ? abbXt(pick.frame, pick.inA, 'ma', 'Isolator MCCB') : { name: `MCCB Isolator (${frameA}A)`, ratedCurrentA: frameA, ratedLossW: mccbW, fixedLossW: 0 };
        })(),
        {
          name: nonBypassed ? 'Continuous SCR Thyristor Power Stage' : 'Soft Starter Internal Bypass Poles',
          ratedCurrentA: frameA,
          ratedLossW: bypassW,
          fixedLossW: 0,
          lossModel: nonBypassed ? 'vsd_efficiency' : 'bypassed_soft_starter',
        },
        { name: 'Soft Starter Control Electronics & Cooling Fan', ratedCurrentA: frameA, ratedLossW: 0, fixedLossW: elecW },
      ],
    };
    // Template summary = sum of sub-components (the isolator now uses ABB Tmax XT data)
    tpl.ratedLossW = Math.round(tpl.subComponents.filter((x) => !x.lossModel || x.lossModel !== 'vsd_efficiency').reduce((a, x) => a + (Number(x.ratedLossW) || 0), 0) * 10) / 10 +
      (nonBypassed ? bypassW : 0);
    return tpl;
  }

  function makeVsd(id, kw, frameA, pctLoss, mccbW, fanW, h) {
    const totalPowerStageW = Math.round(kw * 1000 * (pctLoss / 100));
    const totalVar = mccbW + totalPowerStageW;
    return {
      id,
      category: 'VSD / Inverter',
      manufacturer: 'Generic IEC',
      modelSeries: 'IEC 61800-9-2 VSD (IE2)',
      frameSize: `${frameA}A Frame (3P VSD)`,
      phases: '3P',
      sizeValue: kw,
      sizeLabel: `${kw} kW (${frameA}A)`,
      name: `VSD / Inverter Drive ${kw} kW (${pctLoss.toFixed(1)}% loss)`,
      role: 'feeder',
      ratedCurrentA: frameA,
      ratedLossW: totalVar,
      fixedLossW: fanW,
      defaultKw: kw,
      defaultHeightMm: h,
      notes: `High heat source! ${pctLoss.toFixed(1)}% of rated motor kW dissipated in rectifier/IGBT stage + input MCCB + cooling fans`,
      sourceRef: 'IEC 61800-9-2 Reference Complete Drive Module (CDM) Losses',
      sourceUrl: SOURCE_URLS.iec61800_9,
      subComponents: [
        { name: `Input MCCB / Fuse Isolator (${frameA}A)`, ratedCurrentA: frameA, ratedLossW: mccbW, fixedLossW: 0 },
        { name: `VSD Rectifier & IGBT Power Stage (${pctLoss.toFixed(1)}%)`, ratedCurrentA: frameA, ratedLossW: totalPowerStageW, fixedLossW: 0, lossModel: 'vsd_efficiency' },
        { name: 'VSD Control Board & Cooling Fans', ratedCurrentA: frameA, ratedLossW: 0, fixedLossW: fanW },
      ],
    };
  }

  /**
   * Switch / Device Frame Sizes — Determines internal copper link / tail cross-section (mm²)
   * and fuse-switch base contact dissipation (3P W at frame rating).
   * Fitting a smaller fuse into a larger switch frame (e.g. 125A fuse in 250A frame) reduces
   * both switch contact loss and compartment take-off copper link resistance.
   */
  const SWITCH_FRAME_SIZES = [
    { frameA: 32,   label: '32 A Frame (10 mm² Cu links)',    csaMm2: 10,   bars: 1, wMm: 10,  tMm: 1,  wBase3P: 2.4 },
    { frameA: 63,   label: '63 A Frame (16 mm² Cu links)',    csaMm2: 16,   bars: 1, wMm: 16,  tMm: 1,  wBase3P: 4.5 },
    { frameA: 100,  label: '100 A Frame (35 mm² Cu links)',   csaMm2: 35,   bars: 1, wMm: 15,  tMm: 2.5, wBase3P: 7.5 },
    { frameA: 160,  label: '160 A Frame (70 mm² Cu links)',   csaMm2: 70,   bars: 1, wMm: 20,  tMm: 3.5, wBase3P: 12.0 },
    { frameA: 250,  label: '250 A Frame (120 mm² Cu links)',  csaMm2: 120,  bars: 1, wMm: 25,  tMm: 5,   wBase3P: 18.0 },
    { frameA: 400,  label: '400 A Frame (240 mm² Cu bars)',   csaMm2: 240,  bars: 1, wMm: 40,  tMm: 6,   wBase3P: 25.0 },
    { frameA: 630,  label: '630 A Frame (300 mm² Cu bars)',   csaMm2: 300,  bars: 1, wMm: 50,  tMm: 6,   wBase3P: 36.0 },
    { frameA: 800,  label: '800 A Frame (480 mm² Cu bars)',   csaMm2: 480,  bars: 1, wMm: 60,  tMm: 8,   wBase3P: 48.0 },
    { frameA: 1250, label: '1250 A Frame (900 mm² Cu bars)',  csaMm2: 900,  bars: 2, wMm: 75,  tMm: 6,   wBase3P: 75.0 },
    { frameA: 1600, label: '1600 A Frame (1280 mm² Cu bars)', csaMm2: 1280, bars: 2, wMm: 80,  tMm: 8,   wBase3P: 95.0 },
    { frameA: 2000, label: '2000 A Frame (1600 mm² Cu bars)', csaMm2: 1600, bars: 2, wMm: 80,  tMm: 10,  wBase3P: 115.0 },
    { frameA: 2500, label: '2500 A Frame (2000 mm² Cu bars)', csaMm2: 2000, bars: 2, wMm: 100, tMm: 10,  wBase3P: 135.0 },
    { frameA: 3200, label: '3200 A Frame (3000 mm² Cu bars)', csaMm2: 3000, bars: 3, wMm: 100, tMm: 10,  wBase3P: 175.0 },
    { frameA: 4000, label: '4000 A Frame (4000 mm² Cu bars)', csaMm2: 4000, bars: 4, wMm: 100, tMm: 10,  wBase3P: 215.0 },
  ];

  function getSwitchFrameSpec(frameAmps) {
    const target = Math.max(16, Number(frameAmps) || 160);
    for (let i = 0; i < SWITCH_FRAME_SIZES.length; i++) {
      if (SWITCH_FRAME_SIZES[i].frameA >= target) return SWITCH_FRAME_SIZES[i];
    }
    return SWITCH_FRAME_SIZES[SWITCH_FRAME_SIZES.length - 1];
  }

  /**
   * Standard UK Form 4 Type 7 Compartment Height Presets (directly drives Vertical Busbar segment lengths)
   */
  const COMPARTMENT_SIZE_PRESETS = [
    { heightMm: 150, label: '150 mm — Compact MCB / Aux Tier' },
    { heightMm: 200, label: '200 mm — Form 4 T7 Small (≤32A / Small DOL)' },
    { heightMm: 250, label: '250 mm — Form 4 T7 100A Comp (40–63A Fuse / 15kW DOL)' },
    { heightMm: 300, label: '300 mm — Form 4 T7 160A Comp (80–125A Fuse / 37kW DOL)' },
    { heightMm: 350, label: '350 mm — Form 4 T7 250A Comp (160A Fuse / 55kW DOL)' },
    { heightMm: 400, label: '400 mm — Form 4 T7 400A Comp (200–250A Fuse / Small VSD)' },
    { heightMm: 450, label: '450 mm — Form 4 T7 630A Comp (315–400A Fuse / Star-Delta)' },
    { heightMm: 550, label: '550 mm — Form 4 T7 Heavy Feeder (500–630A Fuse / Large S-D)' },
    { heightMm: 650, label: '650 mm — Form 4 T7 800A / Mid-Range VSD' },
    { heightMm: 750, label: '750 mm — Form 4 T7 1250A Incomer / ACB Cubicle' },
    { heightMm: 900, label: '900 mm — Form 4 T7 2500–4000A ACB / High-Power VSD' },
  ];

  const HRC_FUSE_CATALOG = [
      { id: 'hrc-2',      part: '2NHG000B',   size: 'NH000', amps: 2,    wLink: 3.9,   wBase: 0.6,  h: 160 },
      { id: 'hrc-4',      part: '4NHG000B',   size: 'NH000', amps: 4,    wLink: 1.8,   wBase: 0.6,  h: 160 },
      { id: 'hrc-6',      part: '6NHG000B',   size: 'NH000', amps: 6,    wLink: 2.0,   wBase: 0.9,  h: 160 },
      { id: 'hrc-10',     part: '10NHG000B',  size: 'NH000', amps: 10,   wLink: 1.5,   wBase: 1.2,  h: 160 },
      { id: 'hrc-16-000', part: '16NHG000B',  size: 'NH000', amps: 16,   wLink: 2.3,   wBase: 1.5,  h: 160 },
      { id: 'hrc-16',     part: '16NHG0B',    size: 'NH0',   amps: 16,   wLink: 3.0,   wBase: 1.5,  h: 180 },
      { id: 'hrc-20',     part: '20NHG000B',  size: 'NH000', amps: 20,   wLink: 2.6,   wBase: 1.8,  h: 160 },
      { id: 'hrc-20-0',   part: '20NHG0B',    size: 'NH0',   amps: 20,   wLink: 3.5,   wBase: 1.8,  h: 200 },
      { id: 'hrc-25',     part: '25NHG000B',  size: 'NH000', amps: 25,   wLink: 3.1,   wBase: 2.1,  h: 200 },
      { id: 'hrc-32',     part: '32NHG000B',  size: 'NH000', amps: 32,   wLink: 3.4,   wBase: 2.4,  h: 200 },
      { id: 'hrc-32-0',   part: '32NHG0B',    size: 'NH0',   amps: 32,   wLink: 4.8,   wBase: 2.4,  h: 200 },
      { id: 'hrc-35',     part: '35NHG000B',  size: 'NH000', amps: 35,   wLink: 3.6,   wBase: 2.7,  h: 200 },
      { id: 'hrc-40',     part: '40NHG000B',  size: 'NH000', amps: 40,   wLink: 3.9,   wBase: 3.0,  h: 200 },
      { id: 'hrc-40-02',  part: '40NHG02B',   size: 'NH02',  amps: 40,   wLink: 5.0,   wBase: 3.0,  h: 250 },
      { id: 'hrc-50',     part: '50NHG000B',  size: 'NH000', amps: 50,   wLink: 4.2,   wBase: 3.6,  h: 250 },
      { id: 'hrc-63',     part: '63NHG000B',  size: 'NH000', amps: 63,   wLink: 4.6,   wBase: 4.5,  h: 250 },
      { id: 'hrc-63-02',  part: '63NHG02B',   size: 'NH02',  amps: 63,   wLink: 5.5,   wBase: 4.5,  h: 250 },
      { id: 'hrc-80',     part: '80NHG000B',  size: 'NH000', amps: 80,   wLink: 6.1,   wBase: 6.0,  h: 300 },
      { id: 'hrc-80-02',  part: '80NHG02B',   size: 'NH02',  amps: 80,   wLink: 7.1,   wBase: 6.0,  h: 300 },
      { id: 'hrc-100',    part: '100NHG000B', size: 'NH000', amps: 100,  wLink: 7.4,   wBase: 7.5,  h: 300 },
      { id: 'hrc-125',    part: '125NHG00B',  size: 'NH00',  amps: 125,  wLink: 8.8,   wBase: 9.0,  h: 300 },
      { id: 'hrc-125-02', part: '125NHG02B',  size: 'NH02',  amps: 125,  wLink: 12.0,  wBase: 9.0,  h: 300 },
      { id: 'hrc-160',    part: '160NHG00B',  size: 'NH00',  amps: 160,  wLink: 10.0,  wBase: 12.0, h: 350 },
      { id: 'hrc-160-02', part: '160NHG02B',  size: 'NH02',  amps: 160,  wLink: 12.3,  wBase: 12.0, h: 350 },
      { id: 'hrc-200',    part: '200NHG1B',   size: 'NH1',   amps: 200,  wLink: 15.5,  wBase: 15.0, h: 400 },
      { id: 'hrc-224',    part: '224NHG1B',   size: 'NH1',   amps: 224,  wLink: 17.5,  wBase: 16.5, h: 400 },
      { id: 'fuse-250',   part: '250NHG1B',   size: 'NH1',   amps: 250,  wLink: 19.0,  wBase: 18.0, h: 400 },
      { id: 'hrc-250-02', part: '250NHG02B',  size: 'NH02',  amps: 250,  wLink: 20.0,  wBase: 18.0, h: 400 },
      { id: 'hrc-300',    part: '300NHG2B',   size: 'NH2',   amps: 300,  wLink: 22.5,  wBase: 20.0, h: 450 },
      { id: 'hrc-315',    part: '315NHG2B',   size: 'NH2',   amps: 315,  wLink: 24.0,  wBase: 21.0, h: 450 },
      { id: 'hrc-355',    part: '355NHG2B',   size: 'NH2',   amps: 355,  wLink: 27.0,  wBase: 23.0, h: 450 },
      { id: 'fuse-400',   part: '400NHG2B',   size: 'NH2',   amps: 400,  wLink: 30.0,  wBase: 25.0, h: 450 },
      { id: 'hrc-425',    part: '425NHG3B',   size: 'NH3',   amps: 425,  wLink: 33.0,  wBase: 27.0, h: 500 },
      { id: 'hrc-500',    part: '500NHG3B',   size: 'NH3',   amps: 500,  wLink: 38.0,  wBase: 30.0, h: 550 },
      { id: 'hrc-630',    part: '630NHG3B',   size: 'NH3',   amps: 630,  wLink: 47.0,  wBase: 36.0, h: 550 },
      { id: 'hrc-710',    part: '710NHG4G',   size: 'NH4',   amps: 710,  wLink: 58.0,  wBase: 42.0, h: 600 },
      { id: 'hrc-800',    part: '800NHG4G',   size: 'NH4',   amps: 800,  wLink: 68.0,  wBase: 48.0, h: 650 },
      { id: 'hrc-1000',   part: '1000NHG4G',  size: 'NH4',   amps: 1000, wLink: 80.0,  wBase: 60.0, h: 700 },
      { id: 'hrc-1250',   part: '1250NHG4G',  size: 'NH4',   amps: 1250, wLink: 108.0, wBase: 75.0, h: 750 },
  ].map((f) => Object.assign({}, f, { rFuseMilliOhm: (f.wLink / (f.amps * f.amps)) * 1000 }));

  const RAW_DEVICE_TEMPLATES = [
    // =========================================================================
    // 1. ACBs — Air Circuit Breakers (Incomers, Interconnectors & Bus Couplers)
    //    Includes 800A, 1000A, 1250A, 1600A, 2000A, 2500A, 3200A, 4000A!
    // =========================================================================
    makeAcb('acb-800',  'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 800,  110, 12, 700, 'Representative 800A drawout Incomer ACB with electronic trip unit'),
    makeAcb('acb-1000', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 1000, 145, 13, 720, 'Representative 1000A drawout Incomer ACB with electronic trip unit'),
    makeAcb('acb-1250', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 1250, 195, 14, 740, 'Representative 1250A drawout Incomer ACB with electronic trip unit'),
    makeAcb('acb-1600', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 1600, 260, 15, 750, 'Representative 1600A drawout Incomer ACB (e.g., MasterPact / Emax / 3WA)'),
    makeAcb('acb-2000', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 2000, 360, 16, 780, 'Representative 2000A drawout Incomer ACB'),
    makeAcb('acb-2500', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 2500, 480, 18, 800, 'Representative 2500A drawout Incomer ACB'),
    makeAcb('acb-3200', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 3200, 680, 20, 900, 'Representative 3200A drawout Incomer ACB'),
    makeAcb('acb-4000', 'incomer', 'IEC 60947-2 Incomer ACB', 'ACB Incomer', 4000, 880, 22, 950, 'Representative 4000A drawout Incomer ACB'),

    makeAcb('interconn-800',  'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 800,  110, 12, 700, 'Outgoing 800A Interconnector ACB supplying remote firm-supply board'),
    makeAcb('interconn-1000', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 1000, 145, 13, 720, 'Outgoing 1000A Interconnector ACB supplying remote firm-supply board'),
    makeAcb('interconn-1250', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 1250, 195, 14, 740, 'Outgoing 1250A Interconnector ACB supplying remote B-Side firm-supply board'),
    makeAcb('interconn-1600', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 1600, 260, 15, 750, 'Outgoing 1600A Interconnector ACB supplying remote B-Side firm-supply board'),
    makeAcb('interconn-2000', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 2000, 360, 16, 780, 'Outgoing 2000A Interconnector ACB supplying remote B-Side firm-supply board'),
    makeAcb('interconn-2500', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 2500, 480, 18, 800, 'Outgoing 2500A Interconnector ACB supplying remote B-Side firm-supply board'),
    makeAcb('interconn-3200', 'interconnector', 'IEC 60947-2 Interconnector ACB', 'Interconnector ACB', 3200, 680, 20, 900, 'Outgoing 3200A Interconnector ACB supplying remote B-Side firm-supply board'),

    makeAcb('coupler-800',  'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 800,  100, 12, 700, '800A Bus-section coupler between Section A and Section B'),
    makeAcb('coupler-1250', 'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 1250, 180, 14, 740, '1250A Bus-section coupler between Section A and Section B'),
    makeAcb('coupler-1600', 'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 1600, 240, 15, 750, '1600A Bus-section coupler between Section A and Section B'),
    makeAcb('coupler-2000', 'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 2000, 330, 15, 780, '2000A Bus-section coupler between Section A and Section B'),
    makeAcb('coupler-2500', 'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 2500, 440, 15, 800, '2500A Bus-section coupler between Section A and Section B'),
    makeAcb('coupler-3200', 'bus_coupler', 'IEC 60947-2 Bus-Section Coupler ACB', 'Bus-Section Coupler ACB', 3200, 630, 18, 900, '3200A Bus-section coupler between Section A and Section B'),

    // =========================================================================
    // 2. DOL Starters — Complete IEC 400V 3-Phase Series (0.75 kW – 55 kW)
    // =========================================================================
    makeDol('dol-0.75kw', 0.75, 4,   4.0,  1.2,  3.5,  2.5, 2.0, 180),
    makeDol('dol-1.5kw',  1.5,  6,   4.5,  1.5,  3.5,  3.0, 2.0, 180),
    makeDol('dol-2.2kw',  2.2,  9,   5.0,  2.0,  4.0,  3.5, 2.0, 180),
    makeDol('dol-4kw',    4.0,  12,  5.5,  3.0,  4.5,  4.5, 2.5, 190),
    makeDol('dol-5.5kw',  5.5,  16,  6.2,  4.0,  5.0,  5.2, 2.5, 190),
    makeDol('dol-7.5kw',  7.5,  25,  7.0,  5.0,  6.0,  6.0, 3.0, 200),
    makeDol('dol-11kw',   11.0, 32,  9.0,  7.0,  7.0,  6.5, 3.5, 210),
    makeDol('dol-15kw',   15.0, 40,  11.0, 9.0,  8.0,  7.0, 4.0, 220),
    makeDol('dol-18.5kw', 18.5, 50,  13.0, 11.0, 9.0,  7.5, 4.5, 240),
    makeDol('dol-22kw',   22.0, 63,  15.0, 13.0, 10.0, 8.0, 5.0, 250),
    makeDol('dol-30kw',   30.0, 80,  19.0, 17.0, 11.0, 9.0, 5.0, 280),
    makeDol('dol-37kw',   37.0, 100, 24.0, 21.0, 12.0, 10.0, 6.0, 300),
    makeDol('dol-45kw',   45.0, 125, 28.0, 27.0, 13.5, 11.0, 6.5, 320),
    makeDol('dol-55kw',   55.0, 160, 32.0, 34.0, 15.0, 12.0, 7.0, 350),
    // Single-Phase 230V DOL Starters
    makeDol1P('dol1p-0.75kw', 0.75, 10, 1.8, 1.2, 4.0, 2.0, 170),
    makeDol1P('dol1p-1.5kw',  1.5,  16, 2.2, 1.8, 4.5, 2.5, 170),
    makeDol1P('dol1p-2.2kw',  2.2,  20, 2.5, 2.4, 5.0, 3.0, 180),
    makeDol1P('dol1p-3kw',    3.0,  25, 3.0, 3.0, 5.5, 3.5, 180),

    // =========================================================================
    // 2b. 1P Control, Lighting & Trace Heating Contactor Circuits (230V 1P+N)
    // =========================================================================
    makeHeater1P('htr1p-16', 16, 3.5, 2.2, 1.8, 4.5, 160),
    makeHeater1P('htr1p-32', 32, 7.0, 3.3, 3.4, 6.0, 170),
    makeHeater1P('htr1p-63', 63, 14.0, 5.4, 6.5, 8.0, 190),

    // =========================================================================
    // 3. HRC Fuse-Switches — Complete Eaton Bussmann NH gG Series (2A – 1250A)
    //    Source: Eaton Bussmann Data Sheet 10164 (500V AC gG)
    // =========================================================================
    ...HRC_FUSE_CATALOG.map((f) => {
      const links3P = Math.round(f.wLink * 3 * 10) / 10;
      const totalPn = Math.round((links3P + f.wBase) * 10) / 10;
      const defFrame = getSwitchFrameSpec(f.amps);
      return {
        id: f.id,
        category: 'HRC Fuse-Switch',
        manufacturer: 'Eaton Bussmann',
        modelSeries: `${f.size} gG HRC`,
        frameSize: `${f.size} (3P)`,
        fuseLinkId: f.id,
        switchFrameA: defFrame.frameA,
        phases: '3P',
        sizeValue: f.amps,
        sizeLabel: `${f.amps} A`,
        name: `Eaton ${f.part} — ${f.amps}A ${f.size} gG HRC (${f.wLink}W/link)`,
        role: 'feeder',
        ratedCurrentA: f.amps,
        ratedLossW: totalPn,
        fixedLossW: 0,
        defaultHeightMm: f.h,
        notes: `Eaton Bussmann Data Sheet 10164 (500V AC gG): 3×${f.part} (${f.wLink}W/link = ${links3P}W, R_fuse=${f.rFuseMilliOhm.toFixed(2)}mΩ) + Fuse-Switch/Base contacts (${f.wBase}W)`,
        sourceRef: `Eaton Bussmann Data Sheet 10164 — ${f.part} (${f.size} gG 500V AC)`,
        sourceUrl: SOURCE_URLS.eatonNH,
        subComponents: [
          { kind: 'fuse_links', name: `3× Eaton ${f.part} HRC Links (${f.wLink}W ea)`, ratedCurrentA: f.amps, ratedLossW: links3P, fixedLossW: 0 },
          { kind: 'switch_frame', name: `${defFrame.frameA}A (${f.size}) Fuse-Switch Contacts (3P)`, ratedCurrentA: defFrame.frameA, ratedLossW: f.wBase, fixedLossW: 0 },
        ],
      };
    }),
    // Single-Phase 230V Eaton Bussmann NH gG HRC Fuse-Switches (1 link + 1P base)
    ...[
      { id: 'hrc1p-16',  part: '16NHG000B',  size: 'NH000', amps: 16,  wLink: 2.3,  wBase1P: 0.6, h: 150 },
      { id: 'hrc1p-32',  part: '32NHG000B',  size: 'NH000', amps: 32,  wLink: 3.4,  wBase1P: 0.9, h: 150 },
      { id: 'hrc1p-63',  part: '63NHG000B',  size: 'NH000', amps: 63,  wLink: 4.6,  wBase1P: 1.6, h: 160 },
      { id: 'hrc1p-100', part: '100NHG000B', size: 'NH000', amps: 100, wLink: 7.4,  wBase1P: 2.6, h: 180 },
      { id: 'hrc1p-125', part: '125NHG00B',  size: 'NH00',  amps: 125, wLink: 8.8,  wBase1P: 3.2, h: 200 },
      { id: 'hrc1p-160', part: '160NHG00B',  size: 'NH00',  amps: 160, wLink: 10.0, wBase1P: 4.0, h: 220 },
    ].map((f) => {
      const totalPn = Math.round((f.wLink + f.wBase1P) * 10) / 10;
      return {
        id: f.id,
        category: 'HRC Fuse-Switch',
        manufacturer: 'Eaton Bussmann',
        modelSeries: `1P ${f.size} gG HRC (230V)`,
        frameSize: `${f.size} (1P 230V)`,
        phases: '1P',
        sizeValue: f.amps,
        sizeLabel: `${f.amps} A (1P)`,
        name: `Eaton ${f.part} 1P — ${f.amps}A ${f.size} gG HRC (230V, ${f.wLink}W/link)`,
        role: 'feeder',
        ratedCurrentA: f.amps,
        ratedLossW: totalPn,
        fixedLossW: 0,
        defaultHeightMm: f.h,
        notes: `Single-phase 230V Eaton Bussmann DS 10164: 1×${f.part} (${f.wLink}W) + 1P base contacts (${f.wBase1P}W)`,
        sourceRef: `Eaton Bussmann Data Sheet 10164 — ${f.part} (1P ${f.size} gG)`,
        sourceUrl: SOURCE_URLS.eatonNH,
        subComponents: [
          { name: `1× Eaton ${f.part} HRC Link (${f.wLink}W)`, ratedCurrentA: f.amps, ratedLossW: f.wLink, fixedLossW: 0 },
          { name: `${f.size} 1P Fuse-Base Contacts`, ratedCurrentA: f.amps, ratedLossW: f.wBase1P, fixedLossW: 0 },
        ],
      };
    }),

    // =========================================================================
    // 4. MCBs — Miniature Circuit Breakers (3P 6A–125A + 1P 230V 6A–63A)
    // =========================================================================
    makeMcb('mcb-6',   6,   4.5,  150),
    makeMcb('mcb-10',  10,  5.4,  150),
    makeMcb('mcb-16',  16,  6.6,  150),
    makeMcb('mcb-20',  20,  7.5,  150),
    makeMcb('mcb-32',  32,  9.9,  150),
    makeMcb('mcb-40',  40,  11.7, 150),
    makeMcb('mcb-63',  63,  16.0, 150),
    makeMcb('mcb-80',  80,  21.0, 160),
    makeMcb('mcb-100', 100, 25.5, 160),
    makeMcb('mcb-125', 125, 31.5, 170),
    makeMcb1P('mcb1p-6',  6,  1.5, 140),
    makeMcb1P('mcb1p-10', 10, 1.8, 140),
    makeMcb1P('mcb1p-16', 16, 2.2, 140),
    makeMcb1P('mcb1p-20', 20, 2.5, 140),
    makeMcb1P('mcb1p-25', 25, 2.9, 140),
    makeMcb1P('mcb1p-32', 32, 3.3, 140),
    makeMcb1P('mcb1p-40', 40, 3.9, 140),
    makeMcb1P('mcb1p-50', 50, 4.6, 150),
    makeMcb1P('mcb1p-63', 63, 5.4, 150),

    // =========================================================================
    // 4b. RCBOs — Single-Phase 1P+N Residual Current Breakers (230V 6A–40A)
    // =========================================================================
    makeRcbo1P('rcbo1p-6',  6,  2.4, 0.5, 150),
    makeRcbo1P('rcbo1p-10', 10, 2.8, 0.5, 150),
    makeRcbo1P('rcbo1p-16', 16, 3.4, 0.5, 150),
    makeRcbo1P('rcbo1p-20', 20, 3.9, 0.5, 150),
    makeRcbo1P('rcbo1p-32', 32, 5.1, 0.5, 150),
    makeRcbo1P('rcbo1p-40', 40, 6.2, 0.5, 150),

    // =========================================================================
    // 5. MCCBs — Moulded Case Circuit Breakers (16A – 1600A)
    // =========================================================================
    makeMccb('mccb-16',   16,   '3P Thermal-Mag', 9.0,   0, 180, 'Generic 16A MCCB (~3W/pole at In)'),
    makeMccb('mccb-25',   25,   '3P Thermal-Mag', 10.5,  0, 180, 'Generic 25A MCCB (~3.5W/pole at In)'),
    makeMccb('mccb-32',   32,   '3P Thermal-Mag', 12.0,  0, 180, 'Generic 32A MCCB (~4W/pole at In)'),
    makeMccb('mccb-40',   40,   '3P Thermal-Mag', 13.5,  0, 180, 'Generic 40A MCCB (~4.5W/pole at In)'),
    makeMccb('mccb-63',   63,   '3P Thermal-Mag', 18.0,  0, 190, 'Generic 63A MCCB (~6W/pole at In)'),
    makeMccb('mccb-100',  100,  '3P Thermal-Mag', 24.0,  0, 200, 'Generic 100A frame MCCB (~8W/pole at In)'),
    makeMccb('mccb-125',  125,  '3P Thermal-Mag', 27.0,  0, 200, 'Generic 125A frame MCCB (~9W/pole at In)'),
    makeMccb('mccb-160',  160,  '3P Electronic',  30.0,  2, 200, 'Generic 160A frame MCCB (~10W/pole at In)'),
    makeMccb('mccb-250',  250,  '3P Electronic',  42.0,  2, 250, 'Generic 250A frame MCCB (~14W/pole at In)'),
    makeMccb('mccb-400',  400,  '3P Electronic',  66.0,  3, 300, 'Generic 400A frame MCCB (~22W/pole at In)'),
    makeMccb('mccb-630',  630,  '3P Electronic',  114.0, 4, 400, 'Generic 630A frame MCCB (~38W/pole at In)'),
    makeMccb('mccb-800',  800,  '3P Electronic',  165.0, 5, 450, 'Generic 800A frame MCCB (~55W/pole at In)'),
    makeMccb('mccb-1000', 1000, '3P Electronic',  210.0, 6, 500, 'Generic 1000A frame MCCB (~70W/pole at In)'),
    makeMccb('mccb-1250', 1250, '3P Electronic',  270.0, 8, 550, 'Generic 1250A frame MCCB (~90W/pole at In)'),
    makeMccb('mccb-1600', 1600, '3P Electronic',  360.0, 10, 600, 'Generic 1600A frame MCCB (~120W/pole at In)'),

    // =========================================================================
    // 6. Soft Starters — Bypassed Run (7.5 kW – 250 kW) + Non-Bypassed SCR
    // =========================================================================
    makeSoftStarter('ss-7.5kw',   7.5,  25,  7,   6,   15, 260, false),
    makeSoftStarter('ss-11kw',    11.0, 32,  9,   7,   18, 280, false),
    makeSoftStarter('ss-15kw',    15.0, 40,  11,  8,   20, 300, false),
    makeSoftStarter('ss-18.5kw',  18.5, 50,  13,  10,  22, 310, false),
    makeSoftStarter('ss-22kw',    22.0, 63,  16,  11,  22, 320, false),
    makeSoftStarter('ss-30kw',    30.0, 80,  22,  14,  25, 350, false),
    makeSoftStarter('ss-37kw',    37.0, 100, 24,  17,  28, 360, false),
    makeSoftStarter('ss-45kw',    45.0, 125, 28,  20,  32, 380, false),
    makeSoftStarter('ss-55kw',    55.0, 160, 34,  25,  35, 420, false),
    makeSoftStarter('ss-75kw',    75.0, 200, 42,  32,  42, 460, false),
    makeSoftStarter('ss-90kw',    90.0, 250, 50,  38,  48, 500, false),
    makeSoftStarter('ss-110kw',   110,  250, 55,  45,  55, 540, false),
    makeSoftStarter('ss-132kw',   132,  315, 65,  54,  60, 580, false),
    makeSoftStarter('ss-160kw',   160,  400, 75,  64,  68, 620, false),
    makeSoftStarter('ss-200kw',   200,  400, 92,  80,  75, 680, false),
    makeSoftStarter('ss-250kw',   250,  630, 118, 102, 85, 740, false),
    makeSoftStarter('ss-nb-30kw', 30.0, 80,  22,  210, 35, 400, true),
    makeSoftStarter('ss-nb-75kw', 75.0, 200, 42,  520, 55, 520, true),

    // =========================================================================
    // 7. Spare Spaces, Placeholders & Auxiliary Chambers
    // =========================================================================
    {
      id: 'spare-space',
      category: 'Spare / Placeholder',
      manufacturer: 'Switchgear Enclosure',
      modelSeries: 'Blank Reserve Bay',
      sizeValue: 0,
      sizeLabel: '0 W',
      name: 'Spare Space / Blank Reserve Bay (0 W)',
      role: 'spacer',
      ratedCurrentA: 1,
      ratedLossW: 0,
      fixedLossW: 0,
      defaultHeightMm: 250,
      notes: 'Physical blank/equipped spare space occupying cubicle height on GA (0 A, 0 W)',
      sourceRef: 'IEC 61439-1 Physical Compartment Allocation',
      sourceUrl: SOURCE_URLS.iec61439_1,
    },
    {
      id: 'placeholder-bay',
      category: 'Spare / Placeholder',
      manufacturer: 'Switchgear Enclosure',
      modelSeries: 'Future Placeholder',
      sizeValue: 0,
      sizeLabel: '0 W',
      name: 'Equipment Placeholder Bay (0 W)',
      role: 'spacer',
      ratedCurrentA: 1,
      ratedLossW: 0,
      fixedLossW: 0,
      defaultHeightMm: 300,
      notes: 'Reserves physical space on GA for undefined future equipment or marshalling',
      sourceRef: 'IEC 61439-1 Physical Compartment Allocation',
      sourceUrl: SOURCE_URLS.iec61439_1,
    },
    {
      id: 'aux-chamber',
      category: 'Spare / Placeholder',
      manufacturer: 'Switchgear Enclosure',
      modelSeries: 'Metering / Control Aux',
      sizeValue: 15,
      sizeLabel: '15 W aux',
      name: 'Metering / Marshalling Chamber (15 W aux)',
      role: 'spacer',
      ratedCurrentA: 1,
      ratedLossW: 0,
      fixedLossW: 15,
      defaultHeightMm: 300,
      notes: 'Control, metering, or cable marshalling compartment with small fixed auxiliary heat',
      sourceRef: 'Typical Panel Metering / Control PSU Allowance',
      sourceUrl: SOURCE_URLS.iec61439_1,
    },

    // =========================================================================
    // 8. Star-Delta Starters — Complete IEC 400V Series (11 kW – 160 kW)
    // =========================================================================
    makeStarDelta('sd-11kw',   11.0, 32,  9,   14,  14, 6,  5,  300),
    makeStarDelta('sd-15kw',   15.0, 40,  11,  17,  15, 7,  5,  320),
    makeStarDelta('sd-18.5kw', 18.5, 50,  13,  20,  16, 8,  6,  340),
    makeStarDelta('sd-22kw',   22.0, 63,  16,  23,  17, 9,  6,  360),
    makeStarDelta('sd-30kw',   30.0, 80,  20,  28,  18, 10, 6,  380),
    makeStarDelta('sd-37kw',   37.0, 100, 24,  33,  20, 11, 7,  400),
    makeStarDelta('sd-45kw',   45.0, 125, 29,  39,  21, 13, 7,  420),
    makeStarDelta('sd-55kw',   55.0, 160, 34,  45,  22, 14, 8,  430),
    makeStarDelta('sd-75kw',   75.0, 200, 40,  52,  24, 16, 10, 450),
    makeStarDelta('sd-90kw',   90.0, 250, 48,  64,  26, 18, 10, 500),
    makeStarDelta('sd-110kw',  110,  250, 56,  76,  28, 21, 12, 540),
    makeStarDelta('sd-132kw',  132,  315, 66,  90,  30, 24, 12, 580),
    makeStarDelta('sd-160kw',  160,  400, 78,  108, 34, 28, 14, 620),

    // =========================================================================
    // 9. VSD / Variable Speed Drives — Complete Series (0.75 kW – 250 kW)
    // =========================================================================
    makeVsd('vsd-0.75kw', 0.75, 4,   4.5, 4,   12, 260),
    makeVsd('vsd-1.5kw',  1.5,  6,   4.2, 5,   15, 280),
    makeVsd('vsd-2.2kw',  2.2,  9,   4.0, 6,   18, 300),
    makeVsd('vsd-4kw',    4.0,  12,  3.8, 7,   22, 320),
    makeVsd('vsd-5.5kw',  5.5,  16,  3.5, 8,   25, 340),
    makeVsd('vsd-7.5kw',  7.5,  20,  3.3, 9,   28, 360),
    makeVsd('vsd-11kw',   11.0, 25,  3.1, 11,  32, 380),
    makeVsd('vsd-15kw',   15.0, 32,  3.0, 12,  35, 400),
    makeVsd('vsd-18.5kw', 18.5, 40,  2.9, 14,  40, 440),
    makeVsd('vsd-22kw',   22.0, 50,  2.9, 16,  45, 480),
    makeVsd('vsd-30kw',   30.0, 63,  2.8, 20,  52, 520),
    makeVsd('vsd-37kw',   37.0, 80,  2.8, 24,  58, 560),
    makeVsd('vsd-45kw',   45.0, 90,  2.8, 28,  65, 600),
    makeVsd('vsd-55kw',   55.0, 125, 2.7, 34,  75, 660),
    makeVsd('vsd-75kw',   75.0, 160, 2.6, 44,  90, 740),
    makeVsd('vsd-90kw',   90.0, 200, 2.6, 52,  105, 820),
    makeVsd('vsd-110kw',  110,  250, 2.5, 64,  120, 900),
    makeVsd('vsd-132kw',  132,  315, 2.5, 76,  135, 980),
    makeVsd('vsd-160kw',  160,  400, 2.4, 92,  155, 1080),
    makeVsd('vsd-200kw',  200,  400, 2.4, 115, 180, 1200),
    makeVsd('vsd-250kw',  250,  630, 2.3, 145, 210, 1320),
  ];

  function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
  }

  /**
   * Sort device library strictly by:
   *   1. Type (category)
   *   2. Manufacturer
   *   3. Model Type / Series
   *   4. Size (numeric kW or A ascending)
   */
  function sortDeviceLibrary(list) {
    return [...(list || [])].sort((a, b) => {
      const c1 = naturalCompare(a.category, b.category);
      if (c1 !== 0) return c1;
      const m1 = naturalCompare(a.manufacturer || 'Generic IEC', b.manufacturer || 'Generic IEC');
      if (m1 !== 0) return m1;
      const s1 = naturalCompare(a.modelSeries || '', b.modelSeries || '');
      if (s1 !== 0) return s1;
      const szA = Number(a.sizeValue != null ? a.sizeValue : a.defaultKw != null ? a.defaultKw : a.ratedCurrentA) || 0;
      const szB = Number(b.sizeValue != null ? b.sizeValue : b.defaultKw != null ? b.defaultKw : b.ratedCurrentA) || 0;
      if (szA !== szB) return szA - szB;
      return (Number(a.ratedCurrentA) || 0) - (Number(b.ratedCurrentA) || 0);
    });
  }

  const DEFAULT_DEVICE_TEMPLATES = sortDeviceLibrary(
    RAW_DEVICE_TEMPLATES.map((t) => Object.assign({}, t, { heightRef: t.heightRef || getTypicalHeightEvidence(t) }))
  );

  function cloneTemplate(tpl) {
    return JSON.parse(JSON.stringify(tpl));
  }

  return {
    SOURCE_URLS,
    COMPARTMENT_HEIGHT_GUIDE,
    COMPARTMENT_SIZE_PRESETS,
    SWITCH_FRAME_SIZES,
    HRC_FUSE_CATALOG,
    getSwitchFrameSpec,
    getTypicalHeightEvidence,
    BUSBAR_PRESETS,
    DEFAULT_DEVICE_TEMPLATES,
    sortDeviceLibrary,
    cloneTemplate,
    ABB_DOCS,
    ABB_XT_TM,
    ABB_XT_EKIP,
    ABB_AF,
    ABB_MS,
    ABB_DOL_TYPE2,
    ABB_SD,
  };
})();
