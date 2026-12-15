/**
 * Switchgear Heat Loss Physics & Electrical Calculation Engine
 * Standards basis: IEC 60439-1 / IEC 61439-1, IEC TR 60890, IEC 60287, CDA Pub 22
 */

window.SGPhysics = (function () {
  'use strict';

  const MU_0 = 4 * Math.PI * 1e-7; // H/m

  const MATERIALS = {
    cu_100: {
      id: 'cu_100',
      name: 'Copper (Cu-ETP 100% IACS)',
      shortName: 'Cu 100%',
      rho20: 0.017241, // Ohm·mm²/m
      alpha20: 0.00393, // 1/K
    },
    cu_98: {
      id: 'cu_98',
      name: 'Copper (Cu Busbar 98% IACS)',
      shortName: 'Cu 98%',
      rho20: 0.017593,
      alpha20: 0.00385,
    },
    al_61: {
      id: 'al_61',
      name: 'Aluminium (EC Grade 61% IACS)',
      shortName: 'Al 61%',
      rho20: 0.028264,
      alpha20: 0.00403,
    },
    al_55: {
      id: 'al_55',
      name: 'Aluminium (6101-T6 55% IACS)',
      shortName: 'Al 55%',
      rho20: 0.031347,
      alpha20: 0.00360,
    },
  };

  /**
   * Compute DC and AC resistance per metre (Ohm/m) and skin/proximity factors
   * for a rectangular laminated busbar per phase.
   */
  function calcBusbarResistance(spec, freqHz) {
    const mat = MATERIALS[spec.material] || MATERIALS.cu_100;
    const n = Math.max(1, Number(spec.barsPerPhase) || 1);
    const w = Math.max(1, Number(spec.widthMm) || 50);
    const t = Math.max(1, Number(spec.thicknessMm) || 6);
    const gap = spec.gapMm != null && spec.gapMm > 0 ? Number(spec.gapMm) : t;
    const phaseSpacing = Math.max(20, Number(spec.phaseSpacingMm) || 120);
    const tempC = Number(spec.operatingTempC != null ? spec.operatingTempC : 70);
    const f = Number(freqHz || 50);

    const areaMm2 = n * w * t;
    const tempFactor = 1 + mat.alpha20 * (tempC - 20);
    const rhoT_ohmMm2PerM = mat.rho20 * tempFactor;
    const rhoT_ohmM = rhoT_ohmMm2PerM * 1e-6;

    // DC resistance per metre (Ohm/m)
    const rDc20 = mat.rho20 / areaMm2;
    const rDcT = rhoT_ohmMm2PerM / areaMm2;

    // Skin depth (mm)
    const skinDepthM = Math.sqrt(rhoT_ohmM / (Math.PI * f * MU_0));
    const skinDepthMm = skinDepthM * 1000;

    // Calculated AC factor: k_AC = 1 + ys + yp + ye
    // 1. Skin effect (ys):
    // Combine classical slab skin formula across effective thickness + rectangular edge effect
    // + multi-lamination current sharing penalty (calibrated against CDA Pub 22 / Dwight rectangular bar curves)
    const totalMetalThick = n * t;
    // Effective depth parameter for laminated group: gaps reduce eddy-current coupling vs solid block
    const lamCoupling = n === 1 ? 1.0 : 1.0 + 0.55 * (n - 1) * Math.exp(-gap / (2.5 * t));
    const tEff = t * lamCoupling;
    const xi = tEff / (2 * skinDepthMm);

    let kSlab = 1.0;
    if (xi > 0.01) {
      const twoXi = 2 * xi;
      if (twoXi > 20) {
        kSlab = xi;
      } else {
        kSlab = xi * ((Math.sinh(twoXi) + Math.sin(twoXi)) / (Math.cosh(twoXi) - Math.cos(twoXi)));
      }
    }
    const ysSlab = Math.max(0, kSlab - 1);

    // Rectangular edge concentration (Dwight effect: wider bars relative to skin depth have edge crowding)
    const widthRatio = w / skinDepthMm;
    const aspectRatio = w / Math.max(1, totalMetalThick);
    const ysEdge = 0.0045 * Math.pow(Math.max(0, widthRatio - 1.5), 1.35) * Math.min(2.2, Math.sqrt(aspectRatio / 4));

    // Multi-bar outer-bar crowding factor (for 2, 3, 4 parallel bars per phase at 50/60 Hz)
    const ysMulti = n > 1 ? 0.028 * Math.pow(n - 1, 1.55) * Math.pow(totalMetalThick / (2 * skinDepthMm), 1.2) : 0;

    const ys = ysSlab + ysEdge + ysMulti;

    // 2. Proximity effect (yp) per IEC 60287 adapted for rectangular phase groups
    const dEqMm = Math.sqrt((4 * areaMm2) / Math.PI);
    const orientationFactor = spec.orientation === 'flat' ? 1.0 : 0.72; // edge-on has lower proximity than flat-on
    const xp2 = ((8 * Math.PI * f * 1e-7) / rDcT) * orientationFactor;
    const xp4 = xp2 * xp2;
    const fp = xp4 / (192 + 0.8 * xp4);
    const dOverS = Math.min(0.85, dEqMm / phaseSpacing);
    const yp = fp * (dOverS * dOverS) * (0.312 * dOverS * dOverS + 1.18 / (fp + 0.27));

    // 3. Enclosure eddy current allowance (ye)
    const ye = spec.enclosureEddyFactor != null ? Number(spec.enclosureEddyFactor) : 0.02;

    const kAcCalculated = 1 + ys + yp + ye;
    const manualS = Math.max(1.0, Number(spec.manualSFactor) || 1.2);
    const useCalculated = spec.acFactorMode === 'calculated';
    const kAcUsed = useCalculated ? kAcCalculated : manualS;

    const rAcT = rDcT * kAcUsed;

    // Neutral busbar resistance (if 3P+N)
    const neutralFactor = spec.neutralSizeRatio != null ? Number(spec.neutralSizeRatio) : 1.0;
    const rNeutralAcT = neutralFactor > 0 ? rAcT / neutralFactor : 0;

    return {
      material: mat,
      areaMm2,
      tempC,
      tempFactor,
      rDc20, // Ohm/m
      rDcT, // Ohm/m
      rAcT, // Ohm/m
      rNeutralAcT, // Ohm/m
      rDc20_uOhmPerM: rDc20 * 1e6,
      rDcT_uOhmPerM: rDcT * 1e6,
      rAcT_uOhmPerM: rAcT * 1e6,
      skinDepthMm,
      ys,
      yp,
      ye,
      kAcCalculated,
      manualS,
      kAcUsed,
      acFactorMode: useCalculated ? 'calculated' : 'manual',
    };
  }

  /**
   * Compute W/m heat loss for a busbar carrying current I (Amps)
   */
  function calcBusbarLossPerMetre(busRes, currentA, poles, neutralCurrentRatio) {
    const I = Math.max(0, Number(currentA) || 0);
    const wPerMPhase = I * I * busRes.rAcT;
    const phaseCount = poles === '1P' ? 2 : 3;
    let wPerMNeutral = 0;
    if (poles === '3P+N' && busRes.rNeutralAcT > 0 && neutralCurrentRatio > 0) {
      const iN = I * neutralCurrentRatio;
      wPerMNeutral = iN * iN * busRes.rNeutralAcT;
    }
    const wPerMTotal = wPerMPhase * phaseCount + wPerMNeutral;
    return {
      wPerMPhase,
      wPerMNeutral,
      wPerMTotal,
    };
  }

  /**
   * Compute operating current for a feeder/tier given either direct Amps or kW/PF/Efficiency
   */
  /**
   * Motor-control categories and their typical starting characteristics.
   *  k  = starting current as a multiple of motor full-load current (FLC)
   *  t  = typical acceleration time (s)
   * DOL: locked-rotor current 6–8 × FLC (IE3 motors at the top of that range).
   * Star-Delta: star connection draws ~1/3 of DOL current (≈ 2–2.7 × FLC) for longer.
   * Soft starter: current-limit ramp 3–4 × FLC.
   * VSD: current-limited ramp (≤ 1.5 × FLC) — no meaningful starting I²t; not modelled.
   */
  const STARTER_DEFAULTS = {
    'DOL Starter': { kind: 'starter', k: 7.0, t: 5 },
    'Star-Delta Starter': { kind: 'starter', k: 2.5, t: 10 },
    'Soft Starter': { kind: 'starter', k: 3.5, t: 12 },
    'VSD / Inverter': { kind: 'vsd', k: 1.0, t: 0 },
  };
  const DEFAULT_NO_LOAD_PCT = 35; // induction motor magnetising (no-load) current, % of FLC
  const DEFAULT_VSD_THDI_PCT = 35; // 6-pulse drive with DC-link choke

  function motorKindOf(tier) {
    const d = STARTER_DEFAULTS[tier && tier.category];
    return d ? d.kind : null;
  }

  function finiteOr(v, dflt) {
    if (v === '' || v == null) return dflt;
    const n = Number(v);
    return Number.isFinite(n) ? n : dflt;
  }

  /**
   * Full working of a feeder's current. Returns the running current and the
   * thermal-equivalent (RMS over the duty cycle) current used for all I²R heat.
   *
   *  Starters (kW mode): I_run = I_FLC · √(m² + (1 − m²)·p²)   (magnetising current floor m)
   *  VSDs (kW mode):     I_run = I_FLC · p · √(1 + THDi²)        (input current ∝ real power + harmonics)
   *  Other loads:        I_run = I_base · p
   *  Thermal equivalent: I_eq  = √( d·I_run² + (n·t/3600)·(k·I_FLC)² )
   *     d = running-time fraction, n = starts/hour, t = start time, k = start current multiple
   */
  function calcFeederCurrentDetail(tier, voltageV) {
    const V = Number(voltageV || 400);
    // Accept legacy / alias load modes ('motor_kw', 'load_pct', 'current_a') used by older saved
    // projects and presets so they are never silently ignored.
    const mode = tier.loadInputMode;
    const hasPct = tier.loadPercent != null && tier.loadPercent !== '' && Number.isFinite(Number(tier.loadPercent));
    let duty = tier.loadFactor != null ? Number(tier.loadFactor) : 1.0;
    if (mode === 'motor_kw' && hasPct) duty = Number(tier.loadPercent) / 100;
    if (!Number.isFinite(duty) || duty < 0) duty = 0;

    const kind = motorKindOf(tier);
    const defs = STARTER_DEFAULTS[tier.category] || null;
    const is1or2P = tier.phases === '1P' || tier.phases === '2P';
    const out = {
      mode: mode === 'motor_kw' ? 'kw' : mode === 'load_pct' ? 'load_pct' : mode === 'kw' ? 'kw' : 'amps',
      kind,
      is1or2P,
      loadFraction: duty,
      kw: 0,
      pf: 0,
      eff: 0,
      iFlcA: 0,
      iBaseA: 0,
      noLoadPct: null,
      magnetisingFactor: 1,
      thdiPct: null,
      harmonicFactor: 1,
      iRunA: 0,
      runFraction: 1,
      startsPerHour: 0,
      startMultiple: defs ? defs.k : 0,
      startTimeS: defs ? defs.t : 0,
      startDutyFrac: 0,
      iStartA: 0,
      iEqA: 0,
    };

    if (out.mode === 'load_pct') {
      const pct = hasPct ? Number(tier.loadPercent) : 75;
      out.iBaseA = Math.max(0, Number(tier.ratedCurrentA) || 0);
      out.loadFraction = Math.max(0, pct) / 100;
      out.iFlcA = out.iBaseA;
      out.iRunA = out.iBaseA * out.loadFraction;
    } else if (out.mode === 'kw') {
      const kw = Math.max(0, Number(mode === 'motor_kw' ? (tier.motorKW != null ? tier.motorKW : tier.loadKw) : tier.loadKw) || 0);
      const pf = Math.min(1, Math.max(0.1, Number(tier.powerFactor) || 0.85));
      const eff = Math.min(1, Math.max(0.1, Number(tier.efficiency) || 0.93));
      out.kw = kw;
      out.pf = pf;
      out.eff = eff;
      out.iFlcA = is1or2P ? (kw * 1000) / ((V / Math.sqrt(3)) * pf * eff) : (kw * 1000) / (Math.sqrt(3) * V * pf * eff);
      out.iBaseA = out.iFlcA;
      if (kind === 'starter') {
        // Direct-connected induction motor: reactive magnetising current does not fall with load.
        const m = Math.min(0.8, Math.max(0, finiteOr(tier.noLoadCurrentPct, DEFAULT_NO_LOAD_PCT) / 100));
        out.noLoadPct = m * 100;
        out.magnetisingFactor = duty > 0 ? Math.sqrt(m * m + (1 - m * m) * duty * duty) / duty : 0;
        out.iRunA = duty > 0 ? out.iFlcA * Math.sqrt(m * m + (1 - m * m) * duty * duty) : 0;
      } else if (kind === 'vsd') {
        // Drive input: real power only (magnetising current circulates in the DC link), plus
        // rectifier harmonic current which adds to the RMS value seen by fuses, busbars & incomers.
        const thd = Math.max(0, finiteOr(tier.vsdThdiPct, DEFAULT_VSD_THDI_PCT)) / 100;
        out.thdiPct = thd * 100;
        out.harmonicFactor = Math.sqrt(1 + thd * thd);
        out.iRunA = out.iFlcA * duty * out.harmonicFactor;
      } else {
        out.iRunA = out.iFlcA * duty;
      }
    } else {
      out.iBaseA = Math.max(0, Number(tier.operatingCurrentA) || 0);
      out.iFlcA = out.iBaseA;
      out.iRunA = out.iBaseA * duty;
    }

    // Time-based duty and starting I²t → thermal-equivalent current
    out.runFraction = Math.min(1, Math.max(0, finiteOr(tier.runTimePct, 100) / 100));
    if (kind === 'starter') {
      out.startsPerHour = Math.max(0, finiteOr(tier.startsPerHour, 0));
      out.startMultiple = Math.max(0, finiteOr(tier.startCurrentMultiple, defs.k));
      out.startTimeS = Math.max(0, finiteOr(tier.startTimeS, defs.t));
      out.startDutyFrac = Math.min(1, (out.startsPerHour * out.startTimeS) / 3600);
      out.iStartA = out.startMultiple * out.iFlcA;
    }
    out.iEqA = Math.sqrt(out.runFraction * out.iRunA * out.iRunA + out.startDutyFrac * out.iStartA * out.iStartA);
    out.hasDutyAdjustment = out.runFraction < 0.9999 || out.startDutyFrac > 0;
    return out;
  }

  /** Thermal-equivalent operating current (A) used for every I²R calculation. */
  function calcFeederCurrent(tier, voltageV) {
    return calcFeederCurrentDetail(tier, voltageV).iEqA;
  }

  /**
   * VSD accessories that sit inside the cubicle. Losses at drive rated current, as a % of motor kW
   * (typical manufacturer data), with a minimum per item. Modelled as I²R sub-components so every
   * report and spreadsheet picks them up automatically.
   */
  const VSD_ACCESSORIES = {
    input: {
      none: null,
      ac_reactor_3: { name: 'Input AC Line Reactor (3% Z)', pct: 0.4, minW: 15 },
      ac_reactor_5: { name: 'Input AC Line Reactor (5% Z)', pct: 0.55, minW: 20 },
    },
    output: {
      none: null,
      dvdt: { name: 'Output dV/dt Filter', pct: 0.4, minW: 15 },
      sine: { name: 'Output Sine-Wave Filter', pct: 1.2, minW: 40 },
    },
    emc: { name: 'External EMC / RFI Filter', pct: 0.15, minW: 5 },
  };

  /** Rebuild a VSD tier's accessory sub-components from its vsdInputReactor / vsdOutputFilter / vsdEmcFilter fields. */
  function syncVsdAccessories(tier) {
    if (!tier || motorKindOf(tier) !== 'vsd') return tier;
    const base = Array.isArray(tier.subComponents) ? tier.subComponents.filter((sc) => !sc.accessory) : [];
    const kw = Number(tier.loadKw) || Number(tier.defaultKw) || (Math.sqrt(3) * 400 * (Number(tier.ratedCurrentA) || 0) * 0.9) / 1000;
    const inA = Number(tier.ratedCurrentA) || 1;
    const mk = (key, spec) => ({
      name: spec.name,
      accessory: key,
      ratedCurrentA: inA,
      ratedLossW: Math.round(Math.max(spec.minW, (kw * 1000 * spec.pct) / 100) * 10) / 10,
      fixedLossW: 0,
    });
    const add = [];
    const inSpec = VSD_ACCESSORIES.input[tier.vsdInputReactor || 'none'];
    const outSpec = VSD_ACCESSORIES.output[tier.vsdOutputFilter || 'none'];
    if (inSpec) add.push(mk('input', inSpec));
    if (tier.vsdEmcFilter) add.push(mk('emc', VSD_ACCESSORIES.emc));
    if (outSpec) add.push(mk('output', outSpec));
    if (base.length === 0 && add.length === 0) return tier;
    if (base.length === 0) {
      // Single-line device: lift its own loss into a sub-component so accessories can sit alongside it.
      base.push({ name: tier.description || 'VSD', ratedCurrentA: inA, ratedLossW: Number(tier.ratedLossW) || 0, fixedLossW: Number(tier.fixedLossW) || 0, lossModel: tier.lossModel || 'vsd_efficiency' });
    }
    tier.subComponents = base.concat(add);
    return tier;
  }

  // Effective SCR forward drop per phase (threshold + slope at start current), V
  const SCR_START_VOLT_DROP = 1.5;

  /**
   * Compute heat loss of a protective device or starter at operating current Iop
   * P_op = P_fixed + P_var_rated * (Iop / In)^2 + (optional VSD linear % loss)
   */
  function calcDeviceLoss(device, operatingCurrentA, voltageV, isActive) {
    if (!isActive) {
      return {
        iOp: 0,
        iRated: Number(device.ratedCurrentA) || 1,
        loadRatio: 0,
        loadRatioSq: 0,
        pFixedW: 0,
        pVarW: 0,
        pTotalW: 0,
        breakdown: [],
      };
    }

    const iRated = Math.max(1, Number(device.ratedCurrentA) || 1);
    const iOp = Math.max(0, Number(operatingCurrentA) || 0);
    const loadRatio = iOp / iRated;
    const loadRatioSq = loadRatio * loadRatio;

    // Automatic pole / fuse-count scaling when switching a device between 1P, 2P (Double Pole), and 3P:
    // Resistive fuse links / breaker poles scale linearly with active poles (activePoles / nativePoles),
    // while fixed coils/electronics and VSD IGBT stages do not scale by fuse count.
    const activePoles = device.phases === '1P' ? 1 : device.phases === '2P' ? 2 : 3;
    const nativePoles = Number(device.templatePoles) || (String(device.templateId || '').includes('1p') ? 1 : 3);
    const poleScale = device.role === 'feeder' ? activePoles / nativePoles : 1;

    let pFixedW = 0;
    let pVarW = 0;
    const breakdown = [];

    if (Array.isArray(device.subComponents) && device.subComponents.length > 0) {
      device.subComponents.forEach((sc) => {
        const scRated = Math.max(1, Number(sc.ratedCurrentA) || iRated);
        const r = iOp / scRated;
        const rSq = r * r;
        const fixed = Math.max(0, Number(sc.fixedLossW) || 0);
        let variable = 0;

        if (sc.lossModel === 'vsd_efficiency') {
          // VSD power stage: losses scale ~linearly + slightly quadratically with output kW/current
          const pNom = Math.max(0, Number(sc.ratedLossW) || 0);
          variable = pNom * (0.25 + 0.75 * r); // realistic IGBT switching + conduction curve
        } else if (sc.lossModel === 'bypassed_soft_starter') {
          // Soft starter with internal bypass contactor: low running loss (bypass poles)
          variable = Math.max(0, Number(sc.ratedLossW) || 0) * rSq * poleScale;
        } else {
          // Standard Joule scaling (IEC TR 60890): P = P_n * (I_op / I_n)^2 * (activePoles / nativePoles)
          variable = Math.max(0, Number(sc.ratedLossW) || 0) * rSq * poleScale;
        }

        pFixedW += fixed;
        pVarW += variable;
        breakdown.push({
          name: sc.name,
          ratedCurrentA: scRated,
          loadRatio: r,
          lossModel: sc.lossModel,
          kind: sc.kind,
          src: sc.src,
          ratedLossW: Number(sc.ratedLossW) || 0,
          fixedLossW: fixed,
          opLossW: fixed + variable,
        });
      });
    } else {
      pFixedW = Math.max(0, Number(device.fixedLossW) || 0);
      if (device.lossModel === 'vsd_efficiency') {
        pVarW = Math.max(0, Number(device.ratedLossW) || 0) * (0.25 + 0.75 * loadRatio);
      } else {
        pVarW = Math.max(0, Number(device.ratedLossW) || 0) * loadRatioSq * poleScale;
      }
      breakdown.push({
        name: device.name || device.category,
        ratedCurrentA: iRated,
        loadRatio,
        lossModel: device.lossModel,
        src: device.src,
        ratedLossW: Number(device.ratedLossW) || 0,
        fixedLossW: pFixedW,
        opLossW: pFixedW + pVarW,
      });
    }

    // Soft starter with bypass: during each start the thyristors (not the bypass contacts) carry the
    // ramp current, dissipating ≈ 3 × V_T × I_start. Averaged over the hour and booked as a fixed allowance.
    let scrStartW = 0;
    if (
      device.role === 'feeder' &&
      device.category === 'Soft Starter' &&
      Array.isArray(device.subComponents) &&
      device.subComponents.some((sc) => sc.lossModel === 'bypassed_soft_starter')
    ) {
      const det = calcFeederCurrentDetail(device, voltageV);
      if (det.startDutyFrac > 0 && det.iStartA > 0) {
        scrStartW = Math.round(3 * SCR_START_VOLT_DROP * det.iStartA * det.startDutyFrac * 100) / 100;
        pFixedW += scrStartW;
        breakdown.push({
          name: `Soft-start SCR conduction (${det.startsPerHour}/h × ${det.startTimeS}s @ ${det.iStartA.toFixed(0)} A, averaged)`,
          ratedLossW: 0,
          fixedLossW: scrStartW,
          opLossW: scrStartW,
        });
      }
    }

    return {
      iOp,
      iRated,
      loadRatio,
      loadRatioSq,
      scrStartW,
      activePoles,
      nativePoles,
      poleScale,
      pFixedW,
      pVarW,
      pTotalW: pFixedW + pVarW,
      breakdown,
    };
  }

  /**
   * Compute interconnector cable internal/optional termination loss if configured
   */
  function calcCableLoss(cableSpec, currentA, isActive) {
    if (!isActive || !cableSpec || !cableSpec.includeCableLoss) {
      return { lengthM: 0, wPerM: 0, totalW: 0 };
    }
    const I = Math.max(0, Number(currentA) || 0);
    const nCables = Math.max(1, Number(cableSpec.cablesPerPhase) || 1);
    const csa = Math.max(10, Number(cableSpec.csaMm2) || 240);
    const lenM = Math.max(0, Number(cableSpec.internalLengthM) || 0);
    const mat = MATERIALS[cableSpec.material] || MATERIALS.cu_100;
    const tempC = Number(cableSpec.operatingTempC || 70);
    const rPerM = (mat.rho20 * (1 + mat.alpha20 * (tempC - 20))) / (nCables * csa);
    const kAc = 1.05; // typical stranded XLPE cable skin/proximity at 50Hz
    const wPerM = 3 * I * I * rPerM * kAc;
    return {
      lengthM: lenM,
      wPerM,
      totalW: wPerM * lenM,
    };
  }

  /**
   * Evaluate the complete switchgear thermal & electrical model for a given scenario.
   * Scenarios:
   *   'normal'          - Active local loads only (interconnector at normal transfer, typically 0)
   *   'n1_transfer'     - Active local loads + N-1 interconnector firm-supply transfer to B-side board
   *   'normal_future'   - Active + Future local loads (plus optional global future growth %)
   *   'worst_case'      - Active + Future local loads + N-1 interconnector transfer
   */
  function evaluateSwitchgear(project, scenarioId) {
    const scenario = scenarioId || project.activeScenario || 'normal';
    const includeFuture = scenario === 'normal_future' || scenario === 'worst_case';
    const isN1Transfer = scenario === 'n1_transfer' || scenario === 'worst_case';

    const cfg = project.config;
    const freqHz = Number(cfg.frequencyHz || 50);
    const voltageV = Number(cfg.voltageV || 400);
    const poles = cfg.poles || '3P+N';
    const neutralRatio = Number(cfg.neutralCurrentRatio || 0);
    const boardRdf = Math.min(1.0, Math.max(0.2, Number(cfg.diversityFactorRDF != null ? cfg.diversityFactorRDF : 1.0)));
    const futureGrowthPct = includeFuture ? Math.max(0, Number(cfg.globalFutureGrowthPct) || 0) / 100 : 0;

    // Main horizontal busbar physics
    const hbbRes = calcBusbarResistance(project.mainBusbar, freqHz);

    // Joint resistance (uOhm per bolted joint, 3 phases)
    const jointR_ohm = (Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5) * 1e-6);
    const takeoffTailM = Math.max(0, Number(cfg.takeoffTailLengthM != null ? cfg.takeoffTailLengthM : 0.35));

    // Step 1: Compute column geometry (x coordinates, horizontal busbar elevation)
    const panelHeightMm = Number(cfg.panelHeightMm || 2200);
    const hbbChamberMm = Number(cfg.hbbChamberHeightMm || 350);
    const hbbPosition = cfg.hbbPosition || 'top'; // 'top' or 'bottom'
    const hbbCenterYMm = hbbPosition === 'top' ? hbbChamberMm / 2 : panelHeightMm - hbbChamberMm / 2;

    let cursorX = 0;
    const columnResults = project.columns.map((col, colIndex) => {
      const widthMm = Math.max(300, Number(col.widthMm) || 800);
      const xStartMm = cursorX;
      const xCenterMm = cursorX + widthMm / 2;
      cursorX += widthMm;

      // Vertical busbar resistance for this column (falls back to default vertical busbar)
      const vbbSpec = col.verticalBusbar || project.defaultVerticalBusbar;
      const vbbRes = calcBusbarResistance(vbbSpec, freqHz);

      // Compute tier vertical positions (from top of functional zone downward)
      const usableTopMm = hbbPosition === 'top' ? hbbChamberMm : 100;
      const usableBottomMm = hbbPosition === 'top' ? panelHeightMm - 100 : panelHeightMm - hbbChamberMm;
      let cursorY = usableTopMm;

      const tierResults = (col.tiers || []).map((tier, tIndex) => {
        const tierHeightMm = Math.max(120, Number(tier.heightMm) || 300);
        const yTopMm = cursorY;
        const yCenterMm = cursorY + tierHeightMm / 2;
        cursorY += tierHeightMm;

        // Determine if tier is active in this scenario
        let isActive = false;
        if (tier.status === 'active') isActive = true;
        else if (tier.status === 'future' && includeFuture) isActive = true;
        else if (tier.status === 'standby') isActive = false;

        // Special handling for Interconnector feeder & Spacer/Placeholder bays
        let iOp = 0;
        let currentDetail = null;
        if (tier.role === 'spacer') {
          isActive = tier.status !== 'standby' && (Number(tier.fixedLossW) || 0) > 0;
          iOp = 0;
        } else if (tier.role === 'interconnector') {
          if (isN1Transfer) {
            isActive = true;
            iOp = Math.max(0, Number(tier.n1TransferCurrentA) || 0);
          } else {
            const normI = Math.max(0, Number(tier.normalTransferCurrentA) || 0);
            isActive = tier.status === 'active' && normI > 0;
            iOp = isActive ? normI : 0;
          }
        } else if (tier.role === 'incomer' || tier.role === 'bus_coupler') {
          // Currents for incomers and bus couplers are solved after summing loads!
          isActive = tier.status !== 'standby';
          iOp = 0;
        } else {
          // Standard outgoing feeder / starter
          if (isActive) {
            currentDetail = calcFeederCurrentDetail(tier, voltageV);
            iOp = currentDetail.iEqA;
          }
          if (isActive && tier.status === 'active' && futureGrowthPct > 0 && tier.role === 'feeder') {
            iOp = iOp * (1 + futureGrowthPct);
            if (currentDetail) currentDetail = Object.assign({}, currentDetail, { futureFactor: 1 + futureGrowthPct, iRunA: currentDetail.iRunA * (1 + futureGrowthPct) });
          }
        }

        const deviceLoss = (tier.role === 'incomer' || tier.role === 'bus_coupler')
          ? null
          : calcDeviceLoss(tier, iOp, voltageV, isActive);

        // Take-off tail + bolted joint loss for outgoing feeders & interconnectors
        // If switchFrameA is explicitly chosen on the tier (e.g. 250A Frame for a 125A fuse),
        // the compartment internal copper links / tails use that frame's copper cross-section!
        let takeoffLossW = 0;
        let takeoffDetail = null;
        if (isActive && iOp > 0 && tier.role !== 'incomer' && tier.role !== 'bus_coupler' && tier.role !== 'spacer') {
          let linkBusSpec = tier.takeoffBusbar || null;
          if (!linkBusSpec && tier.switchFrameA && window.SGCatalog && window.SGCatalog.getSwitchFrameSpec) {
            const fSpec = window.SGCatalog.getSwitchFrameSpec(tier.switchFrameA);
            linkBusSpec = {
              material: (vbbSpec && vbbSpec.material) || 'cu_100',
              barsPerPhase: fSpec.bars,
              widthMm: fSpec.wMm,
              thicknessMm: fSpec.tMm,
              operatingTempC: (vbbSpec && vbbSpec.operatingTempC) || 70,
              acFactorMode: 'manual',
              manualSFactor: 1.05,
            };
          }
          const takeoffRes = calcBusbarResistance(linkBusSpec || vbbSpec, freqHz);
          if (tier.phases === '1P' || tier.phases === '2P') {
            const tailLoss = 2 * iOp * iOp * takeoffRes.rAcT * takeoffTailM;
            const jointLoss = 2 * iOp * iOp * jointR_ohm; // 2-wire L+N (1P or 2P DP) joints
            takeoffLossW = tailLoss + jointLoss;
            takeoffDetail = { type: 'tail', currentA: iOp, lengthM: takeoffTailM, rAcT: takeoffRes.rAcT, areaMm2: takeoffRes.areaMm2, conductors: 2, wPerM: 2 * iOp * iOp * takeoffRes.rAcT, conductorW: tailLoss, jointSets: 1, jointConductors: 2, jointR: jointR_ohm, jointW: jointLoss };
          } else {
            const lpm = calcBusbarLossPerMetre(takeoffRes, iOp, poles, neutralRatio);
            const tailLoss = lpm.wPerMTotal * takeoffTailM;
            const jointLoss = 3 * iOp * iOp * jointR_ohm; // 1 joint set (3 phases) at dropper tap-off
            takeoffLossW = tailLoss + jointLoss;
            takeoffDetail = { type: 'tail', currentA: iOp, lengthM: takeoffTailM, rAcT: takeoffRes.rAcT, areaMm2: takeoffRes.areaMm2, conductors: 3, wPerM: lpm.wPerMTotal, wPerMNeutral: lpm.wPerMNeutral, conductorW: tailLoss, jointSets: 1, jointConductors: 3, jointR: jointR_ohm, jointW: jointLoss };
          }
        }

        // Optional interconnector cable internal loss
        let cableLoss = { lengthM: 0, wPerM: 0, totalW: 0 };
        if (tier.role === 'interconnector') {
          cableLoss = calcCableLoss(tier.cableSpec, iOp, isActive && iOp > 0);
        }

        return {
          tier,
          tierIndex: tIndex,
          yTopMm,
          yCenterMm,
          heightMm: tierHeightMm,
          distanceFromHbbMm: Math.abs(yCenterMm - hbbCenterYMm),
          isActive,
          iOp,
          deviceLoss,
          takeoffLossW,
          takeoffDetail,
          cableLoss,
          currentDetail,
        };
      });

      // Column net outgoing load current (with board RDF applied to local feeders, NOT interconnector)
      // Single-phase (1P) circuits contribute I_1P / 3 equivalent per-phase current to the 3-phase busbars & incomer (exact kVA conservation)
      let colLocalRawA = 0;
      let colInterconnectorA = 0;
      tierResults.forEach((tr) => {
        if (tr.tier.role === 'feeder' && tr.isActive) {
          colLocalRawA += (tr.tier.phases === '1P' || tr.tier.phases === '2P') ? tr.iOp / 3 : tr.iOp;
        } else if (tr.tier.role === 'interconnector' && tr.isActive) {
          colInterconnectorA += tr.iOp;
        }
      });

      const colLocalDiversifiedA = colLocalRawA * boardRdf;
      const colTotalLoadA = colLocalDiversifiedA + colInterconnectorA;

      // Determine column type
      const hasIncomer = tierResults.some((tr) => tr.tier.role === 'incomer');
      const hasCoupler = tierResults.some((tr) => tr.tier.role === 'bus_coupler');

      return {
        col,
        colIndex,
        widthMm,
        xStartMm,
        xCenterMm,
        xEndMm: cursorX,
        usableTopMm,
        usableBottomMm,
        vbbSpec,
        vbbRes,
        tiers: tierResults,
        colLocalRawA,
        colLocalDiversifiedA,
        colInterconnectorA,
        colTotalLoadA,
        hasIncomer,
        hasCoupler,
        incomerSupplyA: 0, // populated in Step 2
        vbbSegments: [], // populated in Step 3
        vbbTotalLossW: 0,
        vbbTotalLengthM: 0,
        vbbMaxWPerM: 0,
      };
    });

    const totalWidthMm = cursorX;

    // Step 2: Solve Electrical Sections, Incomer Currents & Horizontal Busbar Segment Currents
    // Find bus couplers that are OPEN to split the board into electrical sections
    const openCouplerIndices = [];
    columnResults.forEach((cr, idx) => {
      const couplerTier = cr.tiers.find((t) => t.tier.role === 'bus_coupler');
      if (couplerTier && couplerTier.tier.couplerState === 'open') {
        openCouplerIndices.push(idx);
      }
    });

    // Build contiguous electrical sections
    const sections = [];
    let startIdx = 0;
    openCouplerIndices.forEach((cIdx) => {
      sections.push({ start: startIdx, end: cIdx }); // includes coupler boundary
      startIdx = cIdx + 1;
    });
    if (startIdx < columnResults.length) {
      sections.push({ start: startIdx, end: columnResults.length - 1 });
    }

    // Solve each electrical section: sum all load columns, distribute across active incomer tiers in section
    const hbbSegments = [];
    const warnings = [];
    let totalIncomerCurrentA = 0;

    sections.forEach((sec, secIdx) => {
      const secCols = columnResults.slice(sec.start, sec.end + 1);
      const potentialSecLoadA = secCols.reduce((sum, c) => sum + c.colTotalLoadA, 0);

      // Find all active closed incomer tiers in this electrical section (supports multiple incomers even in same column)
      const activeIncomerTiers = [];
      secCols.forEach((c) => {
        c.tiers.forEach((t) => {
          if (t.tier.role === 'incomer' && t.tier.status !== 'standby' && t.tier.incomerState !== 'open') {
            activeIncomerTiers.push({ colRes: c, tierRes: t });
          } else if (t.tier.role === 'incomer') {
            t.iOp = 0;
            t.isActive = false;
            t.deviceLoss = calcDeviceLoss(t.tier, 0, voltageV, false);
            t.takeoffLossW = 0;
          }
        });
      });

      // If NO active closed incomer feeds this section, the section busbar is de-energised (0 V, 0 A, 0 W)!
      if (activeIncomerTiers.length === 0) {
        if (potentialSecLoadA > 0.1) {
          let incTarget = { type: 'column', colIndex: secCols[0].colIndex, tab: 'sld', focusId: 'col-name' };
          secCols.forEach((c) => {
            c.tiers.forEach((t) => {
              if (t.tier.role === 'incomer') {
                incTarget = { type: 'tier', colIndex: c.colIndex, tierIndex: t.tierIndex, tab: 'sld', focusId: 't-status' };
              }
            });
          });
          const wText = `Busbar Section ${secIdx + 1} (${secCols[0].col.name} → ${secCols[secCols.length - 1].col.name}) has ${Math.round(potentialSecLoadA)} A of connected load but NO active closed Incomer — section is de-energised (0 A, 0 W).`;
          warnings.push({ text: wText, target: incTarget, toString() { return this.text; } });
        }
        secCols.forEach((c) => {
          c.colLocalRawA = 0;
          c.colLocalDiversifiedA = 0;
          c.colInterconnectorA = 0;
          c.colTotalLoadA = 0;
          c.incomerSupplyA = 0;
          c.tiers.forEach((t) => {
            if (t.tier.role !== 'spacer') {
              t.isActive = false;
              t.iOp = 0;
              t.deviceLoss = calcDeviceLoss(t.tier, 0, voltageV, false);
              t.takeoffLossW = 0;
              if (t.cableLoss) t.cableLoss = { lengthM: 0, wPerM: 0, totalW: 0 };
            }
          });
        });
      } else {
        const perIncomerA = potentialSecLoadA / activeIncomerTiers.length;
        activeIncomerTiers.forEach(({ colRes, tierRes }) => {
          colRes.incomerSupplyA += perIncomerA;
          totalIncomerCurrentA += perIncomerA;
          tierRes.iOp = perIncomerA;
          tierRes.isActive = true;
          tierRes.deviceLoss = calcDeviceLoss(tierRes.tier, perIncomerA, voltageV, true);
          const riserLenM = Math.max(0.3, Math.abs(tierRes.yCenterMm - hbbCenterYMm) / 1000);
          const riserLoss = calcBusbarLossPerMetre(hbbRes, perIncomerA, poles, neutralRatio).wPerMTotal * riserLenM;
          const jointLoss = 3 * perIncomerA * perIncomerA * jointR_ohm * 2; // breaker terminals + HBB tee
          tierRes.takeoffLossW = riserLoss + jointLoss;
          tierRes.takeoffDetail = { type: 'riser', currentA: perIncomerA, lengthM: riserLenM, rAcT: hbbRes.rAcT, areaMm2: hbbRes.areaMm2, conductors: 3, wPerM: riserLoss / riserLenM, conductorW: riserLoss, jointSets: 2, jointConductors: 3, jointR: jointR_ohm, jointW: jointLoss };
        });
      }

      // Compute Horizontal Busbar current flowing between column i and i+1 inside this section
      // Net current injected into HBB at column k is: (incomerSupplyA - colTotalLoadA)
      // Current flowing right from k to k+1 is running prefix sum!
      let runningCurrentRightA = 0;
      for (let i = sec.start; i <= sec.end; i++) {
        const cr = columnResults[i];
        runningCurrentRightA += cr.incomerSupplyA - cr.colTotalLoadA;

        // If this column is a CLOSED bus coupler, its current is the through-current
        const couplerTier = cr.tiers.find((t) => t.tier.role === 'bus_coupler');
        if (couplerTier) {
          if (couplerTier.tier.couplerState === 'closed') {
            const cCurrent = Math.abs(runningCurrentRightA);
            couplerTier.iOp = cCurrent;
            couplerTier.isActive = true;
            couplerTier.deviceLoss = calcDeviceLoss(couplerTier.tier, cCurrent, voltageV, true);
            couplerTier.takeoffLossW = 3 * cCurrent * cCurrent * jointR_ohm * 2;
            couplerTier.takeoffDetail = { type: 'coupler', currentA: cCurrent, lengthM: 0, rAcT: 0, conductors: 3, wPerM: 0, conductorW: 0, jointSets: 2, jointConductors: 3, jointR: jointR_ohm, jointW: couplerTier.takeoffLossW };
          } else {
            couplerTier.iOp = 0;
            couplerTier.isActive = false;
            couplerTier.deviceLoss = calcDeviceLoss(couplerTier.tier, 0, voltageV, false);
            couplerTier.takeoffLossW = 0;
          }
        }

        if (i < sec.end) {
          const nextCr = columnResults[i + 1];
          const segCurrentA = Math.abs(runningCurrentRightA);
          const direction = runningCurrentRightA >= 0 ? 'right' : 'left';
          const lengthMm = nextCr.xCenterMm - cr.xCenterMm;
          const lengthM = lengthMm / 1000;
          const lossInfo = calcBusbarLossPerMetre(hbbRes, segCurrentA, poles, neutralRatio);
          const lossW = lossInfo.wPerMTotal * lengthM;
          const jointLossW = 3 * segCurrentA * segCurrentA * jointR_ohm; // 1 splice joint per panel boundary
          const ratingA = Number(project.mainBusbar.ratedCurrentA) || 2500;

          hbbSegments.push({
            id: `hbb-${i}-${i + 1}`,
            sectionIndex: secIdx,
            fromColIndex: i,
            toColIndex: i + 1,
            fromColName: cr.col.name,
            toColName: nextCr.col.name,
            x1Mm: cr.xCenterMm,
            x2Mm: nextCr.xCenterMm,
            yMm: hbbCenterYMm,
            lengthM,
            currentA: segCurrentA,
            direction,
            utilizationPct: (segCurrentA / ratingA) * 100,
            wPerMPhase: lossInfo.wPerMPhase,
            wPerMTotal: lossInfo.wPerMTotal,
            lossW,
            jointLossW,
            totalSegW: lossW + jointLossW,
          });
        }
      }
    });

    // Step 3: Compute Vertical Dropper Busbar Segments for each column
    // Sort active load tiers in order of distance from HBB (nearest to farthest)
    const allVbbSegments = [];
    columnResults.forEach((cr) => {
      const loadTiers = cr.tiers
        .filter((tr) => tr.tier.role === 'feeder' || tr.tier.role === 'interconnector')
        .sort((a, b) => a.distanceFromHbbMm - b.distanceFromHbbMm);

      if (loadTiers.length === 0) return;

      // Remaining downstream current at each tap-off point (1P circuits contribute I_1P / 3 per phase on 3P VBB)
      const tierEffectiveAmps = loadTiers.map((tr) => {
        if (!tr.isActive) return 0;
        if (tr.tier.role === 'interconnector') return tr.iOp;
        const busEquivA = (tr.tier.phases === '1P' || tr.tier.phases === '2P') ? tr.iOp / 3 : tr.iOp;
        return busEquivA * boardRdf;
      });

      let prevYMm = hbbCenterYMm;
      let colVbbLossW = 0;
      let colVbbLenM = 0;
      let colVbbMaxWPerM = 0;
      const vbbRatingA = Number(cr.vbbSpec.ratedCurrentA) || 800;

      for (let idx = 0; idx < loadTiers.length; idx++) {
        const tr = loadTiers[idx];
        // Current flowing in the vertical segment from prevYMm to tr.yCenterMm
        // equals the sum of currents of tier idx and all tiers further away from HBB
        let segCurrentA = 0;
        for (let k = idx; k < loadTiers.length; k++) {
          segCurrentA += tierEffectiveAmps[k];
        }

        const segLenMm = Math.abs(tr.yCenterMm - prevYMm);
        const segLenM = segLenMm / 1000;
        const lossInfo = calcBusbarLossPerMetre(cr.vbbRes, segCurrentA, poles, neutralRatio);
        const lossW = lossInfo.wPerMTotal * segLenM;

        const vSeg = {
          id: `vbb-${cr.colIndex}-${idx}`,
          colIndex: cr.colIndex,
          colName: cr.col.name,
          fromLabel: idx === 0 ? 'Main HBB' : loadTiers[idx - 1].tier.tag,
          toLabel: tr.tier.tag,
          y1Mm: prevYMm,
          y2Mm: tr.yCenterMm,
          takeoffElevationMm: Math.round(panelHeightMm - tr.yCenterMm), // height from floor
          lengthM: segLenM,
          currentA: segCurrentA,
          utilizationPct: (segCurrentA / vbbRatingA) * 100,
          wPerMPhase: lossInfo.wPerMPhase,
          wPerMTotal: lossInfo.wPerMTotal,
          lossW,
        };

        cr.vbbSegments.push(vSeg);
        allVbbSegments.push(vSeg);
        colVbbLossW += lossW;
        colVbbLenM += segLenM;
        if (lossInfo.wPerMTotal > colVbbMaxWPerM) colVbbMaxWPerM = lossInfo.wPerMTotal;

        prevYMm = tr.yCenterMm;
      }

      cr.vbbTotalLossW = colVbbLossW;
      cr.vbbTotalLengthM = colVbbLenM;
      cr.vbbMaxWPerM = colVbbMaxWPerM;
    });

    // Step 4: Aggregate All Heat Losses
    let totalHbbLossW = 0;
    let totalHbbJointW = 0;
    let totalHbbLenM = 0;
    let maxHbbWPerM = 0;
    let maxHbbCurrentA = 0;
    hbbSegments.forEach((s) => {
      totalHbbLossW += s.lossW;
      totalHbbJointW += s.jointLossW;
      totalHbbLenM += s.lengthM;
      if (s.wPerMTotal > maxHbbWPerM) maxHbbWPerM = s.wPerMTotal;
      if (s.currentA > maxHbbCurrentA) maxHbbCurrentA = s.currentA;
    });

    let totalVbbLossW = 0;
    let totalVbbLenM = 0;
    let maxVbbWPerM = 0;
    allVbbSegments.forEach((s) => {
      totalVbbLossW += s.lossW;
      totalVbbLenM += s.lengthM;
      if (s.wPerMTotal > maxVbbWPerM) maxVbbWPerM = s.wPerMTotal;
    });

    let totalTakeoffAndJointW = totalHbbJointW;
    let totalIncomerDevicesW = 0;
    let totalFeederDevicesW = 0;
    let totalStarterDevicesW = 0;
    let totalInterconnectorDeviceW = 0;
    let totalInterconnectorCableW = 0;
    let totalSpacerAuxW = 0;
    let totalLocalLoadA = 0;
    let totalInterconnectorLoadA = 0;

    // Automated Engineering Rating & Geometry Checks (with clickable jump-to-fix targets)
    hbbSegments.forEach((s) => {
      if (s.utilizationPct > 100.1) {
        const wText = `Main HBB span (${s.fromColName} → ${s.toColName}) carries ${Math.round(s.currentA)} A (${s.utilizationPct.toFixed(0)}% of ${project.mainBusbar.ratedCurrentA} A rating).`;
        warnings.push({ text: wText, target: { type: 'mainBusbar', tab: 'sld', focusId: 'bb-rating' }, toString() { return this.text; } });
      }
    });
    allVbbSegments.forEach((s) => {
      if (s.utilizationPct > 100.1) {
        const wText = `Vertical Busbar in ${s.colName} (${s.fromLabel} → ${s.toLabel}) carries ${Math.round(s.currentA)} A (${s.utilizationPct.toFixed(0)}% of rating).`;
        warnings.push({ text: wText, target: { type: 'column', colIndex: s.colIndex, tab: 'sld', focusId: 'col-vbb-rating' }, toString() { return this.text; } });
      }
    });

    const deviceRows = [];

    columnResults.forEach((cr) => {
      let colDevicesW = 0;
      let colTakeoffW = 0;
      let colCableW = 0;
      const usableColHeightMm = cr.usableBottomMm - cr.usableTopMm;
      const stackedHeightMm = cr.tiers.reduce((sum, t) => sum + t.heightMm, 0);
      if (stackedHeightMm > usableColHeightMm + 1) {
        const wText = `${cr.col.name}: Stacked compartment height (${stackedHeightMm} mm) exceeds usable cubicle zone (${usableColHeightMm} mm).`;
        warnings.push({ text: wText, target: { type: 'column', colIndex: cr.colIndex, tab: 'ga', focusId: 'col-autofit-heights' }, toString() { return this.text; } });
      }

      totalLocalLoadA += cr.colLocalDiversifiedA;
      totalInterconnectorLoadA += cr.colInterconnectorA;

      cr.tiers.forEach((tr) => {
        const devW = tr.deviceLoss ? tr.deviceLoss.pTotalW : 0;
        colDevicesW += devW;
        colTakeoffW += tr.takeoffLossW || 0;
        colCableW += tr.cableLoss ? tr.cableLoss.totalW : 0;
        totalTakeoffAndJointW += tr.takeoffLossW || 0;

        const ratedA = Number(tr.tier.ratedCurrentA) || 1;
        const runA = tr.currentDetail ? tr.currentDetail.iRunA : tr.iOp;
        if (tr.isActive && tr.tier.role !== 'spacer' && runA > ratedA * 1.002) {
          const wText = `${tr.tier.tag} (${cr.col.name}): Operating current ${runA.toFixed(0)} A exceeds device rating ${tr.tier.ratedCurrentA} A.`;
          warnings.push({ text: wText, target: { type: 'tier', colIndex: cr.colIndex, tierIndex: tr.tierIndex, tab: 'sld', focusId: 't-rated-a' }, toString() { return this.text; } });
        } else if (tr.isActive && tr.currentDetail && tr.currentDetail.startDutyFrac > 0 && tr.iOp > ratedA * 1.002) {
          const d = tr.currentDetail;
          const wText = `${tr.tier.tag} (${cr.col.name}): ${d.startsPerHour} starts/h × ${d.startTimeS}s at ${d.startMultiple}×FLC gives a thermal-equivalent current of ${tr.iOp.toFixed(0)} A, above the ${tr.tier.ratedCurrentA} A rating — check the starter's permitted starts per hour (IEC 60947-4-1 intermittent duty class).`;
          warnings.push({ text: wText, target: { type: 'tier', colIndex: cr.colIndex, tierIndex: tr.tierIndex, tab: 'sld', focusId: 't-starts' }, toString() { return this.text; } });
        }

        if (tr.tier.role === 'spacer') {
          totalSpacerAuxW += devW;
        } else if (tr.tier.role === 'incomer' || tr.tier.role === 'bus_coupler') {
          totalIncomerDevicesW += devW;
        } else if (tr.tier.role === 'interconnector') {
          totalInterconnectorDeviceW += devW;
          totalInterconnectorCableW += tr.cableLoss ? tr.cableLoss.totalW : 0;
        } else if (
          tr.tier.category === 'DOL Starter' ||
          tr.tier.category === 'Star-Delta Starter' ||
          tr.tier.category === 'Soft Starter' ||
          tr.tier.category === 'VSD / Inverter'
        ) {
          totalStarterDevicesW += devW;
        } else {
          totalFeederDevicesW += devW;
        }

        deviceRows.push({
          colIndex: cr.colIndex,
          colName: cr.col.name,
          tierIndex: tr.tierIndex,
          tierId: tr.tier.id,
          tag: tr.tier.tag,
          description: tr.tier.description,
          role: tr.tier.role,
          category: tr.tier.category,
          status: tr.tier.status,
          isActive: tr.isActive,
          ratedCurrentA: tr.tier.ratedCurrentA,
          iOp: tr.iOp,
          loadRatio: tr.deviceLoss ? tr.deviceLoss.loadRatio : 0,
          ratedLossW: tr.tier.subComponents
            ? tr.tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0)
            : Number(tr.tier.ratedLossW) || 0,
          fixedLossW: tr.deviceLoss ? tr.deviceLoss.pFixedW : 0,
          varLossW: tr.deviceLoss ? tr.deviceLoss.pVarW : 0,
          deviceLossW: devW,
          takeoffLossW: tr.takeoffLossW || 0,
          cableLossW: tr.cableLoss ? tr.cableLoss.totalW : 0,
          totalRowW: devW + (tr.takeoffLossW || 0) + (tr.cableLoss ? tr.cableLoss.totalW : 0),
          takeoffElevationMm: Math.round(panelHeightMm - tr.yCenterMm),
          breakdown: tr.deviceLoss ? tr.deviceLoss.breakdown : [],
          scrStartW: tr.deviceLoss ? tr.deviceLoss.scrStartW || 0 : 0,
          currentDetail: tr.currentDetail || null,
        });
      });

      cr.colDevicesW = colDevicesW;
      cr.colTakeoffW = colTakeoffW;
      cr.colCableW = colCableW;
      cr.colTotalLossW = colDevicesW + colTakeoffW + colCableW + cr.vbbTotalLossW;
    });

    const totalAuxW = Math.max(0, Number(cfg.auxiliaryLossesW) || 0) + totalSpacerAuxW; // metering, panel lights, PLC, reserve aux chambers
    const totalBusbarW = totalHbbLossW + totalVbbLossW + totalTakeoffAndJointW;
    const totalDevicesW =
      totalIncomerDevicesW + totalFeederDevicesW + totalStarterDevicesW + totalInterconnectorDeviceW;
    const grandTotalW = totalBusbarW + totalDevicesW + totalInterconnectorCableW + totalAuxW;
    const grandTotalKW = grandTotalW / 1000;

    // Enclosure surface area estimate (IEC 60890 simplified effective cooling area for freestanding front/back/top/ends)
    const widthM = totalWidthMm / 1000;
    const heightM = panelHeightMm / 1000;
    const depthM = (Number(cfg.panelDepthMm) || 800) / 1000;
    // IEC 60890 Table 1 approximate effective cooling surface Ae (wall-mounted vs freestanding)
    const installationType = cfg.installationType || 'freestanding';
    let effectiveAreaM2 = 0;
    if (installationType === 'wall_backed') {
      // Front (0.9) + Rear covered by wall (0.5) + Top (1.4) + 2 Sides (0.9 each) — IEC TR 60890 Table III
      effectiveAreaM2 = 0.9 * (widthM * heightM) + 0.5 * (widthM * heightM) + 1.4 * (widthM * depthM) + 2 * 0.9 * (depthM * heightM);
    } else {
      // Freestanding: Front (0.9) + Rear (0.9) + Top (1.4) + 2 Sides (0.9 each)
      effectiveAreaM2 = 2 * 0.9 * (widthM * heightM) + 1.4 * (widthM * depthM) + 2 * 0.9 * (depthM * heightM);
    }
    const heatFluxWPerM2 = effectiveAreaM2 > 0 ? grandTotalW / effectiveAreaM2 : 0;

    // HVAC equivalent
    const btuPerHr = grandTotalW * 3.41214;
    const hvacMarginPct = Number(cfg.hvacSafetyMarginPct != null ? cfg.hvacSafetyMarginPct : 15);
    const recommendedCoolingKW = grandTotalKW * (1 + hvacMarginPct / 100);

    // Reference rated-current W/m for main busbar
    const hbbRatedLoss = calcBusbarLossPerMetre(hbbRes, project.mainBusbar.ratedCurrentA, poles, neutralRatio);

    return {
      scenario,
      includeFuture,
      isN1Transfer,
      totalWidthMm,
      panelHeightMm,
      hbbCenterYMm,
      hbbChamberMm,
      hbbPosition,
      hbbRes,
      hbbRatedWPerM: hbbRatedLoss.wPerMTotal,
      hbbSegments,
      vbbSegments: allVbbSegments,
      columns: columnResults,
      deviceRows,
      warnings,
      totals: {
        totalIncomerCurrentA,
        totalLocalLoadA,
        totalInterconnectorLoadA,
        totalHbbLossW,
        totalHbbLenM,
        maxHbbWPerM,
        maxHbbCurrentA,
        totalVbbLossW,
        totalVbbLenM,
        maxVbbWPerM,
        totalTakeoffAndJointW,
        totalBusbarW,
        totalIncomerDevicesW,
        totalFeederDevicesW,
        totalStarterDevicesW,
        totalInterconnectorDeviceW,
        totalInterconnectorCableW,
        totalDevicesW,
        totalAuxW,
        grandTotalW,
        grandTotalKW,
        btuPerHr,
        recommendedCoolingKW,
        effectiveAreaM2,
        heatFluxWPerM2,
      },
    };
  }

  /**
   * Evaluate all 4 operating scenarios for comparison
   */
  function evaluateAllScenarios(project) {
    const scenarios = [
      { id: 'normal', label: 'Normal (N)', subtitle: 'Local active loads only' },
      { id: 'n1_transfer', label: 'N-1 Firm Transfer', subtitle: 'Supplying B-Side via interconnector' },
      { id: 'normal_future', label: 'Normal + Future', subtitle: 'Includes future/spare loads & growth' },
      { id: 'worst_case', label: 'Worst-Case (N-1 + Future)', subtitle: 'Full transfer + future capacity' },
    ];
    return scenarios.map((sc) => ({
      ...sc,
      result: evaluateSwitchgear(project, sc.id),
    }));
  }

  function calcAuxEquipmentSummary(list) {
    const items = (Array.isArray(list) ? list : []).map((it) => {
      const qty = Math.max(0, Number(it.qty) || 0);
      let unitW = 0;
      if (it.type === 'transformer') {
        const kva = Math.max(0, Number(it.kva) || 0);
        const loadPct = Math.max(0, Number(it.loadPct != null ? it.loadPct : 100));
        const effPct = Math.min(99.9, Math.max(50, Number(it.efficiencyPct != null ? it.efficiencyPct : 96)));
        unitW = kva * 1000 * (loadPct / 100) * (1 - effPct / 100);
      } else {
        // Distribution Fuseboard (TP&N = 3 poles/way, DP = 2 poles/way, SP = 1 pole/way)
        const ways = Math.max(1, Number(it.ways) || 1);
        const polesPerWay = Math.max(1, Number(it.polesPerWay) || 3);
        const wPerFuse = Math.max(0, Number(it.wPerFuse) || 0);
        const lf = Math.max(0, Number(it.loadFactor != null ? it.loadFactor : 1.0));
        unitW = ways * polesPerWay * wPerFuse * (lf * lf);
      }
      return Object.assign({}, it, { unitW, totalW: qty * unitW });
    });
    const totalW = items.reduce((s, x) => s + x.totalW, 0);
    return { items, totalW, totalKW: totalW / 1000 };
  }

  /**
   * Switchroom Cooling, Airflow, Air Change Rate (ACH) & Natural vs Mechanical Ventilation Engine
   * Basis: Sensible heat balance Q = V_dot * rho * cp * dT and CIBSE Guide A / AM10 stack buoyancy.
   */
  function calcRoomVentilation(room, switchgearKW, hvacMarginPct) {
    const L = Math.max(1, Number(room.lengthM) || 5);
    const W = Math.max(1, Number(room.widthM) || 5);
    const H = Math.max(2, Number(room.heightM) || 9);
    const volumeM3 = L * W * H;
    const floorAreaM2 = L * W;

    const tAmb = Number(room.ambientTempC != null ? room.ambientTempC : 25);
    const tMax = Number(room.maxRoomTempC != null ? room.maxRoomTempC : 35);
    const deltaT = tMax - tAmb;

    const otherHeatKW = Math.max(0, Number(room.otherRoomHeatKW) || 0);
    const auxSummary = calcAuxEquipmentSummary(room.auxEquipment);
    const auxEquipKW = auxSummary.totalKW;
    const marginPct = Math.max(0, Number(hvacMarginPct != null ? hvacMarginPct : 15));
    const useOverride = Boolean(room.useOverrideHeatKW);
    const baseSwgKW = useOverride ? Math.max(0, Number(room.overrideHeatKW) || 0) : Math.max(0, Number(switchgearKW) || 0);
    const designHeatKW = baseSwgKW * (1 + marginPct / 100) + otherHeatKW + auxEquipKW;
    const designHeatW = designHeatKW * 1000;
    const designBtuHr = designHeatW * 3.41214;

    // Air properties at average room temperature
    const tAvgC = (tAmb + Math.max(tAmb + 1, tMax)) / 2;
    const rhoAir = 353 / (tAvgC + 273.15); // kg/m³ (~1.16–1.20 kg/m³)
    const cpAir = 1.005; // kJ/(kg·K)
    const rhoCp = rhoAir * cpAir; // kJ/(m³·K)

    // Required airflow (only valid when deltaT > 0)
    const canVentilate = deltaT > 0.5;
    const reqFlowM3s = canVentilate ? designHeatKW / (rhoCp * deltaT) : 0;
    const reqFlowLs = reqFlowM3s * 1000;
    const reqFlowM3h = reqFlowM3s * 3600;
    const reqFlowCfm = reqFlowM3h * 0.58858;
    const ach = volumeM3 > 0 ? reqFlowM3h / volumeM3 : 0;

    // Natural Stack-Effect Buoyancy Ventilation (CIBSE Guide A / AM10)
    // Equal low-level inlet and high-level exhaust louvers of free area A_louver each:
    // Effective combined area A_eff = A_louver / sqrt(2), discharge coeff Cd = 0.60
    const louverAreaM2 = Math.max(0.05, Number(room.louverFreeAreaM2) || 0.5);
    const stackHeightM = Math.max(0.5, Math.min(H, Number(room.stackHeightM) || Math.max(1.5, H - 1.5)));
    const cd = Math.min(0.8, Math.max(0.3, Number(room.dischargeCoeff) || 0.6));
    const g = 9.81;
    const aEff = louverAreaM2 / Math.SQRT2;

    const natFlowM3s =
      canVentilate
        ? cd * aEff * Math.sqrt((2 * g * stackHeightM * deltaT) / (tAmb + 273.15))
        : 0;
    const natFlowLs = natFlowM3s * 1000;
    const natFlowM3h = natFlowM3s * 3600;
    const natAch = volumeM3 > 0 ? natFlowM3h / volumeM3 : 0;
    const natCapacityKW = canVentilate ? natFlowM3s * rhoCp * deltaT : 0;

    // Required louver free area (each: inlet & exhaust) to achieve natural ventilation alone
    const reqLouverAreaM2 =
      canVentilate && stackHeightM > 0
        ? (reqFlowM3s * Math.SQRT2) / (cd * Math.sqrt((2 * g * stackHeightM * deltaT) / (tAmb + 273.15)))
        : 999;

    // Resulting steady-state room temperature under natural ventilation alone:
    // Q = Cd * A_eff * rhoCp * sqrt(2*g*H/(Tamb+273.15)) * dT^(3/2)  =>  dT_nat = (Q / K)^(2/3)
    const kNat = cd * aEff * rhoCp * Math.sqrt((2 * g * stackHeightM) / (tAmb + 273.15));
    const estNatDeltaT = kNat > 0 && designHeatKW > 0 ? Math.pow(designHeatKW / kNat, 2 / 3) : 0;
    const estNatRoomTempC = tAmb + estNatDeltaT;

    // Engineering Verdict: Natural vs Mechanical Ventilation vs Active Cooling (AC)
    let verdictCode = 'natural';
    let verdictTitle = 'Natural Ventilation Sufficient';
    let verdictColor = '#22c55e';
    let verdictDetail = '';

    if (deltaT <= 2.0) {
      verdictCode = 'active_ac';
      verdictTitle = 'Active Cooling (Air Conditioning / Chilled Water) Required';
      verdictColor = '#ef4444';
      verdictDetail = `Allowable temperature rise ΔT = ${deltaT.toFixed(1)} K is too narrow (ambient ${tAmb}°C vs max ${tMax}°C). Outside-air ventilation alone cannot cool the room; install DX air conditioning or chilled-water cooling sized for ≥ ${designHeatKW.toFixed(2)} kW sensible heat.`;
    } else if (natFlowM3s >= reqFlowM3s && ach <= 6.0) {
      verdictCode = 'natural';
      verdictTitle = 'Natural Ventilation Sufficient';
      verdictColor = '#22c55e';
      verdictDetail = `Stack-effect buoyancy through ${louverAreaM2.toFixed(2)} m² low/high louvers provides ${natFlowM3h.toFixed(0)} m³/h (${natCapacityKW.toFixed(2)} kW capacity), exceeding the ${reqFlowM3h.toFixed(0)} m³/h (${ach.toFixed(1)} ACH) needed to hold room temperature ≤ ${tMax}°C (est. ${estNatRoomTempC.toFixed(1)}°C).`;
    } else if (ach <= 20.0 && deltaT >= 5.0) {
      verdictCode = 'mechanical';
      verdictTitle = 'Mechanical Ventilation (Forced Extract / Supply Fans) Required';
      verdictColor = '#f59e0b';
      verdictDetail = `Natural ventilation capacity (${natCapacityKW.toFixed(2)} kW, est. room temp ${estNatRoomTempC.toFixed(1)}°C) is below the ${designHeatKW.toFixed(2)} kW heat load. Provide duty/standby mechanical ventilation fans rated for ${reqFlowLs.toFixed(0)} L/s (${reqFlowM3h.toFixed(0)} m³/h · ${ach.toFixed(1)} ACH)${ach > 12 ? ' — note >12 ACH may warrant noise/filtration checks or Active DX cooling.' : '.'}`;
    } else {
      verdictCode = 'active_ac';
      verdictTitle = 'Active Cooling (Air Conditioning) Recommended';
      verdictColor = '#ef4444';
      verdictDetail = `Required air change rate (${ach.toFixed(1)} ACH / ${reqFlowM3h.toFixed(0)} m³/h) or narrow ΔT (${deltaT.toFixed(1)} K) makes fresh-air mechanical ventilation impractical. Install active DX/chilled-water cooling rated for ≥ ${designHeatKW.toFixed(2)} kW sensible cooling.`;
    }

    return {
      L, W, H,
      volumeM3,
      floorAreaM2,
      tAmb,
      tMax,
      deltaT,
      baseSwgKW,
      useOverride,
      otherHeatKW,
      auxEquipKW,
      auxEquipItems: auxSummary.items,
      marginPct,
      designHeatKW,
      designHeatW,
      designBtuHr,
      heatDensityFloorWm2: floorAreaM2 > 0 ? designHeatW / floorAreaM2 : 0,
      heatDensityVolWm3: volumeM3 > 0 ? designHeatW / volumeM3 : 0,
      rhoAir,
      cpAir,
      rhoCp,
      reqFlowM3s,
      reqFlowLs,
      reqFlowM3h,
      reqFlowCfm,
      ach,
      louverAreaM2,
      stackHeightM,
      cd,
      natFlowM3s,
      natFlowLs,
      natFlowM3h,
      natAch,
      natCapacityKW,
      reqLouverAreaM2,
      estNatRoomTempC,
      verdictCode,
      verdictTitle,
      verdictColor,
      verdictDetail,
    };
  }

  /**
   * Rapid Crude Assessment Engine for Simple Mode
   * Uses a handful of high-level entries and produces live 4-scenario kW estimates
   * consistent with the Detailed Mode physics.
   */
  function evaluateSimpleMode(project) {
    const sm = project.simpleMode;
    const cfg = project.config;
    const presets = window.SGCatalog.BUSBAR_PRESETS;
    const bbPreset = presets.find((p) => p.id === sm.busbarPresetId) || presets[3]; // default 1600A 2x75x6

    const hbbSpec = {
      material: sm.material || 'cu_100',
      barsPerPhase: bbPreset.barsPerPhase,
      widthMm: bbPreset.widthMm,
      thicknessMm: bbPreset.thicknessMm,
      gapMm: bbPreset.gapMm,
      phaseSpacingMm: bbPreset.phaseSpacingMm,
      orientation: 'edge',
      operatingTempC: Number(sm.busbarTempC || 70),
      acFactorMode: 'manual',
      manualSFactor: Number(sm.manualSFactor || 1.2),
      enclosureEddyFactor: 0.02,
      neutralSizeRatio: 0.5,
      ratedCurrentA: bbPreset.ratedCurrentA,
    };
    const hbbRes = calcBusbarResistance(hbbSpec, cfg.frequencyHz || 50);

    const vbbPreset = presets.find((p) => p.id === 'bb-v800') || presets[0];
    const vbbSpec = {
      material: sm.material || 'cu_100',
      barsPerPhase: vbbPreset.barsPerPhase,
      widthMm: vbbPreset.widthMm,
      thicknessMm: vbbPreset.thicknessMm,
      gapMm: vbbPreset.gapMm,
      phaseSpacingMm: vbbPreset.phaseSpacingMm,
      orientation: 'edge',
      operatingTempC: Number(sm.busbarTempC || 70),
      acFactorMode: 'manual',
      manualSFactor: 1.15,
      enclosureEddyFactor: 0.02,
      neutralSizeRatio: 0.5,
      ratedCurrentA: 800,
    };
    const vbbRes = calcBusbarResistance(vbbSpec, cfg.frequencyHz || 50);

    const V = Number(cfg.voltageV || 400);
    const rdf = Math.min(1, Math.max(0.3, Number(sm.rdf != null ? sm.rdf : 0.9)));
    const futurePct = Math.max(0, Number(sm.futureGrowthPct || 0)) / 100;
    const loadPct = Math.min(1.0, Math.max(0.1, Number(sm.avgLoadPct || 75) / 100));

    // Look up representative starter / VSD / feeder templates from catalog
    const lib = project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES;
    const findTpl = (id) => lib.find((t) => t.id === id) || lib[0];

    // --- NEW: Tier-by-Tier Simple Mode (Rules-of-Thumb Board Assessment + Live SLD/GA!) ---
    if (sm.inputStyle !== 'counts' && Array.isArray(sm.tierGrid) && sm.tierGrid.length > 0) {
      const nRows = Math.max(1, Math.min(10, Number(sm.tierRows) || 6));
      let fCount = 1;
      let incCount = 1;
      const tempCols = sm.tierGrid.map((gCol, cIdx) => {
        const tiers = [];
        let hasIc = false;
        let hasFeeder = false;
        for (let tIdx = 0; tIdx < nRows; tIdx++) {
          const tplId = (gCol.tiers && gCol.tiers[tIdx]) || '';
          const tpl = tplId ? lib.find((t) => t.id === tplId) : null;
          const hasCustom = !tpl && gCol.customNames && gCol.customNames[tIdx];
          if (!tpl && !hasCustom) continue;
          const cellRole = (gCol.roles && gCol.roles[tIdx]) || (tpl && tpl.role) || 'feeder';
          const cellStatus = (gCol.statuses && gCol.statuses[tIdx]) || 'active';
          const cellHeight = (gCol.heights && Number(gCol.heights[tIdx])) || (tpl && tpl.defaultHeightMm) || 250;
          const cellRatedA = (gCol.ratedAmps && Number(gCol.ratedAmps[tIdx])) || (tpl && tpl.ratedCurrentA) || 100;
          const cellKw = (gCol.loadKws && Number(gCol.loadKws[tIdx])) || (tpl && tpl.defaultKw) || 0;
          const cellCat = (gCol.customCats && gCol.customCats[tIdx]) || (tpl && tpl.category) || 'Feeder';
          const cellName = (gCol.customNames && gCol.customNames[tIdx]) || (tpl && tpl.name) || 'Custom Circuit';
          const cellRatedW = (gCol.ratedLosses && gCol.ratedLosses[tIdx] !== '' && gCol.ratedLosses[tIdx] != null) ? Number(gCol.ratedLosses[tIdx]) : (tpl ? Number(tpl.ratedLossW || 0) : 0);
          const cellFixedW = (gCol.fixedLosses && gCol.fixedLosses[tIdx] !== '' && gCol.fixedLosses[tIdx] != null) ? Number(gCol.fixedLosses[tIdx]) : (tpl ? Number(tpl.fixedLossW || 0) : 0);
          const cellLossModel = (gCol.lossModels && gCol.lossModels[tIdx]) || (tpl && tpl.lossModel) || 'quadratic';
          const cellSubComps = (gCol.subComps && gCol.subComps[tIdx])
            ? JSON.parse(JSON.stringify(gCol.subComps[tIdx]))
            : (tpl && tpl.subComponents ? JSON.parse(JSON.stringify(tpl.subComponents)) : null);
          const isInc = cellRole === 'incomer';
          const isIc = cellRole === 'interconnector';
          const isCpl = cellRole === 'bus_coupler';
          const isSp = cellRole === 'spacer';
          if (isIc) hasIc = true;
          if (cellRole === 'feeder') hasFeeder = true;
          const tag = isInc
            ? `INC-${String.fromCharCode(64 + incCount++)}`
            : isIc
            ? 'IC-AB'
            : isCpl
            ? 'BC-1'
            : isSp
            ? `SP-${cIdx + 1}0${tIdx + 1}`
            : cellCat === 'VSD / Inverter'
            ? `VSD-${(cIdx + 1) * 100 + tIdx + 1}`
            : cellKw
            ? `M-${(cIdx + 1) * 100 + tIdx + 1}`
            : `F-${(cIdx + 1) * 100 + fCount++}`;

          const cellPhase = (gCol.phases && gCol.phases[tIdx]) || (tpl && tpl.phases) || '3P';
          const rawLoad = gCol.loads && gCol.loads[tIdx];
          const hasManualAmps = !isInc && !isIc && !isCpl && !isSp && rawLoad !== '' && rawLoad != null && Number.isFinite(Number(rawLoad));

          tiers.push({
            id: `sm-${cIdx}-${tIdx}`,
            gridCol: cIdx,
            gridTier: tIdx,
            templateId: tpl ? tpl.id : '',
            tag,
            description: cellName,
            role: cellRole,
            category: cellCat,
            frameSize: (tpl && (tpl.frameSize || tpl.modelSeries)) || '',
            status: cellStatus,
            heightMm: cellHeight,
            ratedCurrentA: cellRatedA,
            ratedLossW: cellRatedW,
            fixedLossW: cellFixedW,
            lossModel: cellLossModel,
            subComponents: cellSubComps,
            phases: cellPhase,
            templatePoles: (tpl && tpl.phases === '1P') ? 1 : (tpl && tpl.phases === '2P') ? 2 : 3,
            loadInputMode: hasManualAmps ? 'amps' : (cellKw ? 'kw' : 'amps'),
            loadKw: cellKw,
            operatingCurrentA: hasManualAmps ? Math.max(0, Number(rawLoad)) : Math.round(cellRatedA * loadPct),
            powerFactor: cellCat === 'VSD / Inverter' ? 0.95 : 0.86,
            efficiency: cellCat === 'VSD / Inverter' ? 0.94 : 0.93,
            loadFactor: hasManualAmps ? 1.0 : (cellKw ? loadPct : 1.0),
            incomerState: 'closed',
            couplerState: 'open',
            normalTransferCurrentA: 0,
            n1TransferCurrentA: Math.max(0, Number(sm.n1TransferA) || 0),
            remoteBoardName: 'MSB-B (Firm Supply)',
            cableSpec: { includeCableLoss: true, material: 'cu_100', cablesPerPhase: 3, csaMm2: 240, internalLengthM: 2.5, operatingTempC: 70 },
          });
        }
        return {
          id: `sm-col-${cIdx}`,
          name: gCol.name || `COL-0${cIdx + 1}`,
          widthMm: Number(gCol.widthMm) || 800,
          verticalBusbar: gCol.vbbSpec
            ? JSON.parse(JSON.stringify(gCol.vbbSpec))
            : (hasIc ? Object.assign({}, hbbSpec, { label: 'Interconnector Riser' }) : hasFeeder ? Object.assign({}, vbbSpec) : null),
          tiers,
        };
      });

      const tempProject = {
        meta: project.meta || { projectName: 'Simple Mode Switchboard', projectNumber: 'SM-001' },
        activeScenario: project.activeScenario || 'normal',
        config: Object.assign({}, cfg, {
          diversityFactorRDF: rdf,
          globalFutureGrowthPct: futurePct * 100,
        }),
        mainBusbar: hbbSpec,
        defaultVerticalBusbar: vbbSpec,
        columns: tempCols,
      };

      function mapEvalToSimple(ev) {
        const t = ev.totals;
        let vsdLoss = 0, dolLoss = 0, fdrLoss = 0, incLoss = 0, icLoss = 0;
        ev.columns.forEach((cr) => {
          cr.tiers.forEach((tr) => {
            const w = tr.deviceLoss ? tr.deviceLoss.pTotalW : 0;
            if (tr.tier.role === 'incomer') incLoss += w;
            else if (tr.tier.role === 'interconnector') icLoss += w;
            else if (tr.tier.category === 'VSD / Inverter') vsdLoss += w;
            else if (tr.tier.category && tr.tier.category.includes('Starter')) dolLoss += w;
            else fdrLoss += w;
          });
        });
        return {
          totalBoardA: t.totalIncomerCurrentA,
          localDivA: Math.max(0, t.totalIncomerCurrentA - (ev.isN1Transfer ? Number(sm.n1TransferA || 0) : 0)),
          icA: ev.isN1Transfer ? Number(sm.n1TransferA || 0) : 0,
          hbbPeakWPerM: t.maxHbbWPerM,
          busbarW: t.totalBusbarW,
          hbbLossW: t.totalHbbLossW || 0,
          vbbLossW: t.totalVbbLossW || 0,
          jointsW: t.totalTakeoffAndJointW || 0,
          devicesW: t.totalDevicesW,
          dolLoss,
          vsdLoss,
          fdrLoss,
          incLoss,
          icLoss,
          icCableW: t.totalInterconnectorCableW || 0,
          auxW: t.totalAuxW,
          totalW: t.grandTotalW,
          totalKW: t.grandTotalKW,
          evalRes: ev,
        };
      }

      const evNormal = evaluateSwitchgear(tempProject, 'normal');
      const evN1 = evaluateSwitchgear(tempProject, 'n1_transfer');
      const evFut = evaluateSwitchgear(tempProject, 'normal_future');
      const evWorst = evaluateSwitchgear(tempProject, 'worst_case');

      const iecScenarios = {
        normal: mapEvalToSimple(evNormal),
        n1_transfer: mapEvalToSimple(evN1),
        normal_future: mapEvalToSimple(evFut),
        worst_case: mapEvalToSimple(evWorst),
      };

      // Conservative Screening Engine (90°C busbar, 1% DOL/Starter kW, 6% VSD kW, 100% rated fuse/breaker W)
      const hbbSpec90 = Object.assign({}, hbbSpec, { operatingTempC: 90 });
      const hbbRes90 = calcBusbarResistance(hbbSpec90, cfg.frequencyHz || 50);
      const boardLenM_cons = Math.max(1.2, tempCols.length * 0.8);
      const vbbDropperCols = Math.max(1, tempCols.filter((c) => c.tiers.some((t) => t.role === 'feeder' || t.role === 'interconnector')).length);

      function solveConservative(baseSc, includeFuture, isN1) {
        const mul = includeFuture ? 1 + futurePct : 1;
        const I_bus = baseSc.totalBoardA;
        const wPerM90 = calcBusbarLossPerMetre(hbbRes90, I_bus, cfg.poles || '3P+N', cfg.neutralCurrentRatio || 0.1).wPerMTotal;
        const hbbLossW = wPerM90 * boardLenM_cons;
        const vbbLossW = wPerM90 * 0.35 * vbbDropperCols * 1.8; // conservative non-tapered VBB allowance
        const jointsW = baseSc.jointsW;
        let dolLoss = 0, vsdLoss = 0, fdrLoss = 0, incLoss = 0, icLoss = 0;
        tempCols.forEach((c) => {
          c.tiers.forEach((t) => {
            if (t.role === 'spacer') return;
            const activeP = t.phases === '1P' ? 1 : t.phases === '2P' ? 2 : 3;
            const natP = Number(t.templatePoles) || 3;
            const pScale = t.role === 'feeder' ? activeP / natP : 1;
            if (t.role === 'incomer') {
              incLoss += (Number(t.ratedLossW) || 0) + (Number(t.fixedLossW) || 0);
            } else if (t.role === 'interconnector') {
              if (isN1 && Number(t.n1TransferCurrentA) > 0) icLoss += (Number(t.ratedLossW) || 0) + (Number(t.fixedLossW) || 0);
            } else if (t.category === 'VSD / Inverter' && t.loadKw > 0) {
              vsdLoss += t.loadKw * 1000 * 0.06; // 6% of kW rating (Appendix A rule of thumb)
            } else if (t.category && t.category.includes('Starter') && t.loadKw > 0) {
              dolLoss += t.loadKw * 1000 * 0.01; // 1% of kW rating (Appendix A rule of thumb)
            } else {
              fdrLoss += (Number(t.fixedLossW) || 0) + (Number(t.ratedLossW) || 0) * pScale; // 100% rated fuse/breaker W
            }
          });
        });
        const compSum = (dolLoss + vsdLoss + fdrLoss + incLoss + icLoss) * mul;
        const busbarW = hbbLossW + vbbLossW + jointsW;
        const auxW = Number(cfg.auxiliaryLossesW || 120);
        const totalW = busbarW + compSum + auxW;
        return {
          totalBoardA: I_bus,
          localDivA: baseSc.localDivA,
          icA: baseSc.icA,
          hbbPeakWPerM: wPerM90,
          busbarW,
          hbbLossW,
          vbbLossW,
          jointsW,
          devicesW: compSum,
          dolLoss: dolLoss * mul,
          vsdLoss: vsdLoss * mul,
          fdrLoss: fdrLoss * mul,
          incLoss: incLoss * mul,
          icLoss: icLoss * mul,
          icCableW: 0,
          auxW,
          totalW,
          totalKW: totalW / 1000,
          evalRes: baseSc.evalRes,
        };
      }

      const consScenarios = {
        normal: solveConservative(iecScenarios.normal, false, false),
        n1_transfer: solveConservative(iecScenarios.n1_transfer, false, true),
        normal_future: solveConservative(iecScenarios.normal_future, true, false),
        worst_case: solveConservative(iecScenarios.worst_case, true, true),
      };

      // Crude (~500 W) Screening Engine:
      // Horizontal Busbar (no take-off links or bolted joints) + simple Vertical Busbar + Devices -> rounded to nearest 500 W
      function solveCrude(baseSc) {
        const hbbW = baseSc.hbbLossW || 0;
        const vbbW = baseSc.vbbLossW || 0;
        const busbarW = hbbW + vbbW; // No links or joints!
        const devicesW = baseSc.devicesW || 0;
        const auxW = Number(cfg.auxiliaryLossesW || 120);
        const rawW = busbarW + devicesW + auxW;
        const rounded500W = Math.max(500, Math.round(rawW / 500) * 500);
        return {
          totalBoardA: baseSc.totalBoardA,
          localDivA: baseSc.localDivA,
          icA: baseSc.icA,
          hbbPeakWPerM: baseSc.hbbPeakWPerM,
          busbarW,
          hbbLossW: hbbW,
          vbbLossW: vbbW,
          jointsW: 0,
          devicesW,
          dolLoss: baseSc.dolLoss,
          vsdLoss: baseSc.vsdLoss,
          fdrLoss: baseSc.fdrLoss,
          incLoss: baseSc.incLoss,
          icLoss: baseSc.icLoss,
          icCableW: 0,
          auxW,
          rawTotalW: rawW,
          totalW: rounded500W,
          totalKW: rounded500W / 1000,
          evalRes: baseSc.evalRes,
        };
      }

      const crudeScenarios = {
        normal: solveCrude(iecScenarios.normal, false),
        n1_transfer: solveCrude(iecScenarios.n1_transfer, false),
        normal_future: solveCrude(iecScenarios.normal_future, true),
        worst_case: solveCrude(iecScenarios.worst_case, true),
      };

      const isCons = sm.calcBasis === 'conservative';
      const isCrude = sm.calcBasis === 'crude';
      const scenarios = isCons ? consScenarios : isCrude ? crudeScenarios : iecScenarios;
      const active = scenarios[project.activeScenario] || scenarios.normal;
      const iecActive = iecScenarios[project.activeScenario] || iecScenarios.normal;
      const consActive = consScenarios[project.activeScenario] || consScenarios.normal;
      const crudeActive = crudeScenarios[project.activeScenario] || crudeScenarios.normal;

      // Map (col, tier) -> live { iOp, totalW } for instant cell badges
      const cellMap = {};
      active.evalRes.columns.forEach((cr) => {
        cr.tiers.forEach((tr) => {
          const w = (tr.deviceLoss ? tr.deviceLoss.pTotalW : 0) + (tr.takeoffLossW || 0) + (tr.cableLoss ? tr.cableLoss.totalW : 0);
          cellMap[`${tr.tier.gridCol}:${tr.tier.gridTier}`] = { iOp: tr.iOp, totalW: w, isActive: tr.isActive };
        });
      });

      return {
        bbPreset,
        hbbRes: isCons ? hbbRes90 : hbbRes,
        boardLenM: boardLenM_cons,
        scenarios,
        active,
        iecActiveKW: iecActive.totalKW,
        consActiveKW: consActive.totalKW,
        crudeActiveKW: crudeActive.totalKW,
        crudeRawW: crudeActive.rawTotalW,
        tempProject,
        activeEvalRes: active.evalRes,
        cellMap,
      };
    }

    const dolTpl = findTpl(sm.dolTemplateId || 'dol-37kw');
    const vsdTpl = findTpl(sm.vsdTemplateId || 'vsd-45kw');
    const fdrTpl = findTpl(sm.feederTemplateId || 'mccb-250');
    const incTpl = findTpl(bbPreset.ratedCurrentA >= 2500 ? 'acb-2500' : bbPreset.ratedCurrentA >= 1600 ? 'acb-1600' : 'acb-1250');
    const icTpl  = findTpl(bbPreset.ratedCurrentA <= 1250 ? 'interconn-1250' : 'interconn-1600');

    const nDol = Math.max(0, parseInt(sm.dolCount, 10) || 0);
    const nVsd = Math.max(0, parseInt(sm.vsdCount, 10) || 0);
    const nFdr = Math.max(0, parseInt(sm.feederCount, 10) || 0);
    const hasInterconn = sm.topology === 'single_interconn' || sm.topology === 'dual_coupler_interconn';
    const nIncomers = sm.topology === 'dual_coupler' || sm.topology === 'dual_coupler_interconn' ? 2 : 1;
    const n1TransferA = hasInterconn ? Math.max(0, Number(sm.n1TransferA) || 0) : 0;

    // Per-unit operating currents
    // Same motor current model as Detailed Mode (magnetising floor for starters, harmonics for VSDs)
    const iDolBase = dolTpl.defaultKw
      ? calcFeederCurrent({ category: dolTpl.category, phases: '3P', loadInputMode: 'kw', loadKw: dolTpl.defaultKw, powerFactor: 0.86, efficiency: 0.93, loadFactor: loadPct }, V)
      : dolTpl.ratedCurrentA * loadPct;
    const iVsdBase = vsdTpl.defaultKw
      ? calcFeederCurrent({ category: vsdTpl.category, phases: '3P', loadInputMode: 'kw', loadKw: vsdTpl.defaultKw, powerFactor: 0.95, efficiency: 0.94, loadFactor: loadPct }, V)
      : vsdTpl.ratedCurrentA * loadPct;
    const iFdrBase = fdrTpl.ratedCurrentA * loadPct;

    const boardLenM = Math.max(1.2, (Number(sm.columnCount) || 5) * 0.78);
    const vbbLenTotalM = Math.max(1.0, ((Number(sm.columnCount) || 5) - nIncomers) * 1.35);

    function solveOne(includeFuture, isN1) {
      const mul = includeFuture ? 1 + futurePct : 1;
      const iDol = iDolBase * mul;
      const iVsd = iVsdBase * mul;
      const iFdr = iFdrBase * mul;

      const dolLoss = calcDeviceLoss(dolTpl, iDol, V, nDol > 0).pTotalW * nDol;
      const vsdLoss = calcDeviceLoss(vsdTpl, iVsd, V, nVsd > 0).pTotalW * nVsd;
      const fdrLoss = calcDeviceLoss(fdrTpl, iFdr, V, nFdr > 0).pTotalW * nFdr;

      const localDivA = (nDol * iDol + nVsd * iVsd + nFdr * iFdr) * rdf;
      const icA = isN1 ? n1TransferA : 0;
      const totalBoardA = localDivA + icA;
      const perIncA = totalBoardA / nIncomers;

      const incLoss = calcDeviceLoss(incTpl, perIncA, V, true).pTotalW * nIncomers;
      const icLoss = icA > 0 ? calcDeviceLoss(icTpl, icA, V, true).pTotalW : 0;

      // Tapered effective HBB current: local loads taper linearly (~1/sqrt(3) RMS average along board)
      // while N-1 interconnector carries full icA across the board length!
      const hbbRmsA = Math.sqrt((localDivA * localDivA) / 3 + icA * icA + localDivA * icA);
      const hbbLossW = calcBusbarLossPerMetre(hbbRes, hbbRmsA, cfg.poles || '3P+N', cfg.neutralCurrentRatio || 0.1).wPerMTotal * boardLenM;
      const hbbPeakWPerM = calcBusbarLossPerMetre(hbbRes, totalBoardA, cfg.poles || '3P+N', cfg.neutralCurrentRatio || 0.1).wPerMTotal;

      // Tapering VBB loss across load columns
      const loadCols = Math.max(1, (Number(sm.columnCount) || 5) - nIncomers);
      const avgColA = localDivA / loadCols;
      const vbbLossW = calcBusbarLossPerMetre(vbbRes, avgColA * 0.65, cfg.poles || '3P+N', cfg.neutralCurrentRatio || 0.1).wPerMTotal * vbbLenTotalM;

      // Bolted joints + take-off tails + optional interconnector cable allowance
      const jointR = (Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5)) * 1e-6;
      const jointsW = 3 * (hbbRmsA * hbbRmsA) * jointR * Math.max(1, (Number(sm.columnCount) || 5) - 1) + 6 * (perIncA * perIncA) * jointR * nIncomers;
      const icCableW = icA > 0 ? 3 * icA * icA * (0.017241 * 1.1965 / (3 * 240)) * 1.05 * 2.5 : 0;
      const auxW = Number(cfg.auxiliaryLossesW || 120);

      const busbarW = hbbLossW + vbbLossW + jointsW;
      const devicesW = dolLoss + vsdLoss + fdrLoss + incLoss + icLoss;
      const totalW = busbarW + devicesW + icCableW + auxW;

      return {
        totalBoardA,
        localDivA,
        icA,
        hbbPeakWPerM,
        busbarW,
        hbbLossW,
        vbbLossW,
        jointsW,
        devicesW,
        dolLoss,
        vsdLoss,
        fdrLoss,
        incLoss,
        icLoss,
        icCableW,
        auxW,
        totalW,
        totalKW: totalW / 1000,
      };
    }

    const scenarios = {
      normal: solveOne(false, false),
      n1_transfer: solveOne(false, true),
      normal_future: solveOne(true, false),
      worst_case: solveOne(true, true),
    };
    const active = scenarios[project.activeScenario] || scenarios.normal;

    return {
      bbPreset,
      hbbRes,
      boardLenM,
      scenarios,
      active,
    };
  }

  /**
   * Compare the EXACT same active switchboard under:
   *  (A) Previous Method — Conservative Manual Screening (90°C uniform non-tapered busbar across HBB + all VBBs,
   *      100% rated fuse/breaker watts, 1% of motor kW for DOL/starters, 6% of motor kW for VSDs)
   *  (B) New Method — Refined IEC 60439 / 61439 / TR 60890 Calculation (evalRes)
   * Returns a category-by-category delta waterfall + room cooling impact for UI & Word Calc Note.
   */
  function evaluatePreviousMethodComparison(project, evalRes) {
    const cfg = project.config || {};
    const bb = project.mainBusbar || {};
    const t = evalRes.totals;
    const hr = evalRes.hbbRes;
    const cols = project.columns || [];
    const marginPct = Number(cfg.hvacSafetyMarginPct || 0);
    const marginMult = 1 + marginPct / 100;

    // 1. Busbar (Previous: 90°C uniform non-tapered HBB + all feeder VBBs @ 1.8m each)
    const mat = MATERIALS[bb.material] || MATERIALS.cu_100;
    const areaMm2 = hr ? hr.areaMm2 : Math.max(1, Number(bb.barsPerPhase || 1) * Number(bb.widthMm || 75) * Number(bb.thicknessMm || 6));
    const rho90_ohmMm2 = mat.rho20 * (1 + mat.alpha20 * (90 - 20));
    const rDc90_uOhm = (rho90_ohmMm2 / areaMm2) * 1e6;
    const kAcPrev = Number(bb.manualSFactor || (hr ? hr.kAcUsed : 1.2) || 1.2);
    const rAc90_uOhm = rDc90_uOhm * kAcPrev;

    const iDesignPrev = Math.max(0, t.totalIncomerCurrentA || 0);
    const wPerMPhasePrev = iDesignPrev * iDesignPrev * (rAc90_uOhm * 1e-6);
    const wPerM3PhPrev = wPerMPhasePrev * 3;
    const totalBoardWidthM = cols.reduce((s, c) => s + (Number(c.widthMm) || 800) / 1000, 0) || 4.0;
    const vbbDropperCols = Math.max(1, cols.filter((c) => (c.tiers || []).some((tr) => tr.role === 'feeder' || tr.role === 'interconnector')).length || cols.length);
    const vbbLenEachM = 1.8;
    const prevHbbW = wPerM3PhPrev * totalBoardWidthM;
    const prevVbbW = wPerM3PhPrev * vbbDropperCols * vbbLenEachM;
    const prevBusbarW = prevHbbW + prevVbbW;
    const newBusbarW = t.totalBusbarW;

    // 2. Active Device Categories (Previous vs New)
    const activeRows = (evalRes.deviceRows || []).filter((r) => r.isActive && r.role !== 'spacer');
    const devLib = project.deviceLibrary || (window.SGCatalog && window.SGCatalog.DEFAULT_DEVICE_TEMPLATES) || [];

    let prevIncW = 0;
    let newIncW = 0;
    let prevOutW = 0;
    let newOutW = 0;
    let prevStarterW = 0;
    let newStarterW = 0;
    let prevVsdW = 0;
    let newVsdW = 0;

    activeRows.forEach((r) => {
      let tier = {};
      try { tier = cols[r.colIndex].tiers[r.tierIndex] || {}; } catch (e) {}
      const tpl = devLib.find((x) => x.id === tier.templateId) || null;
      const c = String(r.category || '').toLowerCase();
      const d = String(r.description || '').toLowerCase();
      const isVsd = c.includes('vsd') || c.includes('drive') || c.includes('inverter') || d.includes('vsd');
      const isStarter = !isVsd && (c.includes('starter') || c.includes('motor') || d.includes('dol') || d.includes('soft starter') || d.includes('star-delta'));
      const isInc = r.role === 'incomer' || r.role === 'bus_coupler' || r.role === 'coupler' || r.role === 'interconnector';

      const phasesStr = tier.phases || (tpl && tpl.phases) || '3P';
      const activePoles = phasesStr === '1P' ? 1 : phasesStr === '2P' ? 2 : 3;
      const nativePhases = (tpl && tpl.phases) || '3P';
      const nativePoles = nativePhases === '1P' ? 1 : nativePhases === '2P' ? 2 : 3;
      const poleScale = activePoles / nativePoles;

      if (isInc) {
        prevIncW += Number(r.ratedLossW || 0) * poleScale;
        newIncW += Number(r.deviceLossW || 0) + Number(r.cableLossW || 0);
      } else if (isVsd) {
        const kw = Number(tier.loadKw || tier.motorKW || (tpl && tpl.defaultKw) || 15);
        prevVsdW += kw * 1000 * 0.06;
        newVsdW += Number(r.deviceLossW || 0);
      } else if (isStarter) {
        const kw = Number(tier.loadKw || tier.motorKW || (tpl && tpl.defaultKw) || 15);
        prevStarterW += kw * 1000 * 0.01;
        newStarterW += Number(r.deviceLossW || 0);
      } else {
        prevOutW += Number(r.ratedLossW || 0) * poleScale;
        newOutW += Number(r.deviceLossW || 0);
      }
    });

    const prevAuxW = 0; // Previous manual screening typically omitted panel aux or folded into margin
    const newAuxW = t.totalAuxW || 0;

    // Previous method applied future/margin % to components (or overall); show both Base & Design (+margin%)
    const prevBaseW = prevBusbarW + prevIncW + prevOutW + prevStarterW + prevVsdW + prevAuxW;
    const newBaseW = newBusbarW + newIncW + newOutW + newStarterW + newVsdW + newAuxW;

    // Match user's formula: Busbar + (Components) * (1 + margin) vs New: (Busbar + Components) * (1 + margin)
    const prevDesignKW = (prevBusbarW + (prevIncW + prevOutW + prevStarterW + prevVsdW) * marginMult) / 1000;
    const newDesignKW = (newBaseW * marginMult) / 1000;

    function mkRow(id, label, prevW, newW, prevBasis, newBasis, reason) {
      const deltaW = newW - prevW;
      const deltaPct = prevW > 0.01 ? (deltaW / prevW) * 100 : 0;
      return { id, label, prevW, newW, deltaW, deltaPct, prevBasis, newBasis, reason };
    }

    const rows = [
      mkRow(
        'busbar',
        'Busbars (HBB + VBB + Joints)',
        prevBusbarW,
        newBusbarW,
        `90°C (${rAc90_uOhm.toFixed(2)} µΩ/m), uniform ${iDesignPrev.toFixed(0)} A on ${totalBoardWidthM.toFixed(2)}m HBB + ${vbbDropperCols}×1.8m VBB`,
        `${hr ? hr.tempC : bb.operatingTempC}°C (${hr ? hr.rAcT_uOhmPerM.toFixed(2) : rAc90_uOhm.toFixed(2)} µΩ/m), Kirchhoff tapered segments + joints`,
        'Current tapers along HBB and down each VBB as circuits branch off (Kirchhoff\'s Law), and operating bar temperature is below the 90 °C thermal limit.'
      ),
      mkRow(
        'incomers',
        'Incomers, Couplers & Interconnectors',
        prevIncW,
        newIncW,
        '100% rated dissipation P_n at full rated current I_n',
        'IEC TR 60890 part-load scaling P_fix + P_var·(I_op / I_n)²',
        'Incomer carries diversified board current I_op < I_n; Joule heating in contacts and fuse links scales with (I_op / I_n)².'
      ),
      mkRow(
        'outgoing',
        'Outgoing Fuses & Circuit Breakers',
        prevOutW,
        newOutW,
        '100% rated dissipation P_n at I_n for every active feeder',
        'IEC TR 60890 (I_op / I_n)² scaling + 1P/2P/3P active pole scaling',
        'Outgoing protective devices operate below nominal fuse/breaker rating (e.g. 70% load produces only 49% of rated Joule heat).'
      ),
      mkRow(
        'starters',
        'Motor Starters (DOL / Star-Delta / Soft)',
        prevStarterW,
        newStarterW,
        '1% of motor kW rule of thumb (e.g. 750 W for a 75 kW DOL)',
        'Manufacturer contactor + overload + isolator losses scaled to I_op',
        'The 1% kW screening rule heavily overstates passive electromechanical starters whose actual contact + coil losses are ~30–100 W.'
      ),
      mkRow(
        'vsds',
        'Variable Speed Drives (VSDs)',
        prevVsdW,
        newVsdW,
        '6% of running motor kW screening rule',
        'IEC 61800-9-2 IGBT datasheet curve: P_fix + P_var·(0.25 + 0.75·I_op/I_n)',
        'Modern IGBT drives achieve 96.5–98% efficiency (typically 2–3.5% loss) rather than the conservative 6% screening allowance.'
      ),
      mkRow(
        'aux',
        'Panel Auxiliaries (Metering / Relays / Lighting)',
        prevAuxW,
        newAuxW,
        'Not itemized separately (folded into margin)',
        'Explicitly itemized panel control & auxiliary dissipation',
        'Added explicitly in the new IEC model for full thermal completeness.'
      ),
    ];

    const prevRoomVent = calcRoomVentilation(project.room || {}, prevBaseW / 1000, marginPct);
    const newRoomVent = calcRoomVentilation(project.room || {}, newBaseW / 1000, marginPct);

    const deltaBaseW = newBaseW - prevBaseW;
    const deltaBasePct = prevBaseW > 0.01 ? (deltaBaseW / prevBaseW) * 100 : 0;
    const deltaDesignKW = newDesignKW - prevDesignKW;
    const deltaDesignPct = prevDesignKW > 0.001 ? (deltaDesignKW / prevDesignKW) * 100 : 0;

    return {
      rAc90_uOhm,
      iDesignPrev,
      totalBoardWidthM,
      vbbDropperCols,
      prevHbbW,
      prevVbbW,
      marginPct,
      rows,
      totals: {
        prevBaseW,
        prevBaseKW: prevBaseW / 1000,
        newBaseW,
        newBaseKW: newBaseW / 1000,
        prevDesignKW,
        newDesignKW,
        deltaBaseW,
        deltaBasePct,
        deltaDesignKW,
        deltaDesignPct,
        prevRoomVent,
        newRoomVent,
      },
    };
  }

  return {
    MATERIALS,
    calcBusbarResistance,
    calcBusbarLossPerMetre,
    calcFeederCurrent,
    calcFeederCurrentDetail,
    syncVsdAccessories,
    STARTER_DEFAULTS,
    VSD_ACCESSORIES,
    DEFAULT_NO_LOAD_PCT,
    DEFAULT_VSD_THDI_PCT,
    calcDeviceLoss,
    calcCableLoss,
    calcRoomVentilation,
    evaluateSimpleMode,
    evaluateSwitchgear,
    evaluateAllScenarios,
    evaluatePreviousMethodComparison,
  };
})();
