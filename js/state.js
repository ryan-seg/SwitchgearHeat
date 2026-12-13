/**
 * Application State & Preset Switchboard Configurations
 * Single source of truth driving SLD, GA, Calculations, and Exports.
 */

window.SGState = (function () {
  'use strict';

  const STORAGE_KEY = 'sg_heat_calc_project_v1';

  let _uidCounter = 100;
  function uid(prefix) {
    _uidCounter += 1;
    return `${prefix || 'id'}-${Date.now().toString(36)}-${_uidCounter}`;
  }

  function makeTierFromTemplate(tplId, overrides, customLibrary) {
    const lib = customLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES;
    const tpl = lib.find((t) => t.id === tplId) || lib[0];
    const cloned = window.SGCatalog.cloneTemplate(tpl);
    return Object.assign(
      {
        id: uid('tier'),
        templateId: cloned.id,
        tag: 'F-NEW',
        description: cloned.name,
        role: cloned.role || 'feeder',
        category: cloned.category,
        manufacturer: cloned.manufacturer || 'Generic IEC',
        modelSeries: cloned.modelSeries || '',
        frameSize: cloned.frameSize || cloned.modelSeries || '',
        fuseLinkId: cloned.fuseLinkId || (cloned.category === 'HRC Fuse-Switch' ? cloned.id : 'none'),
        switchFrameA: cloned.switchFrameA || (window.SGCatalog.getSwitchFrameSpec ? window.SGCatalog.getSwitchFrameSpec(cloned.ratedCurrentA).frameA : cloned.ratedCurrentA),
        sourceRef: cloned.sourceRef || '',
        sourceUrl: cloned.sourceUrl || '',
        src: cloned.src || null,
        status: 'active', // 'active' | 'future' | 'standby'
        heightMm: cloned.defaultHeightMm || 250,
        ratedCurrentA: cloned.ratedCurrentA,
        ratedLossW: cloned.ratedLossW,
        fixedLossW: cloned.fixedLossW || 0,
        subComponents: cloned.subComponents || null,
        loadInputMode: cloned.defaultKw ? 'kw' : 'amps', // 'amps' | 'kw'
        operatingCurrentA: Math.round(cloned.ratedCurrentA * 0.65),
        loadKw: cloned.defaultKw || 0,
        powerFactor: 0.85,
        efficiency: 0.93,
        phases: cloned.phases || '3P',
        templatePoles: cloned.phases === '1P' ? 1 : cloned.phases === '2P' ? 2 : 3,
        loadFactor: 1.0,
        // Special fields for incomer / coupler / interconnector
        incomerState: 'closed', // 'closed' | 'open'
        couplerState: 'open', // 'open' | 'closed'
        normalTransferCurrentA: 0,
        n1TransferCurrentA: 950,
        remoteBoardName: 'MSB-B (Firm Supply)',
        cableSpec: {
          includeCableLoss: true,
          material: 'cu_100',
          cablesPerPhase: 3,
          csaMm2: 240,
          internalLengthM: 2.5,
          operatingTempC: 70,
        },
      },
      overrides || {}
    );
  }

  /**
   * Default industrial demo switchboard matching the user's exact specification:
   * - 400V 50Hz 3P+N LV Switchgear (IEC 60439 / 61439)
   * - Main Horizontal Busbar: 2 x 75 x 6 mm (900 mm²) Copper per phase, Type 439 Cert, S = 1.2
   * - Incomer + Multi-tier MCC (DOL, Star-Delta, VSD, Soft Starter) + Outgoing MCCBs + Future Spaces
   * - Interconnector Feeder supplying B-Side Firm Supply Switchgear
   */
  function createDefaultProject() {
    const lib = window.SGCatalog.DEFAULT_DEVICE_TEMPLATES.map((t) => window.SGCatalog.cloneTemplate(t));

    return {
      meta: {
        projectName: 'MSB-A — Main LV Switchboard (Firm Supply A)',
        projectNumber: 'CEI-TH-001',
        engineer: 'CE&I Engineering',
        revision: 'Rev A',
        date: new Date().toISOString().slice(0, 10),
        notes: 'Approximate switchgear heat output per IEC 60439 / 61439 & Joule loss model.',
      },
      activeScenario: 'normal', // 'normal' | 'n1_transfer' | 'normal_future' | 'worst_case'
      config: {
        voltageV: 400,
        frequencyHz: 50,
        poles: '3P+N',
        neutralCurrentRatio: 0.1, // 10% neutral current ratio for 3P+N
        diversityFactorRDF: 0.9, // IEC 61439-1 RDF applied to local feeders on busbars
        globalFutureGrowthPct: 15, // applied in future scenarios
        ambientTempC: 35,
        panelHeightMm: 2200,
        panelDepthMm: 800,
        hbbChamberHeightMm: 350,
        hbbPosition: 'top', // 'top' | 'bottom'
        takeoffTailLengthM: 0.35,
        jointResistanceUOhm: 5,
        auxiliaryLossesW: 120, // metering, panel lighting, control PSU, relay rack
        installationType: 'freestanding', // 'freestanding' | 'wall_backed'
        hvacSafetyMarginPct: 15,
      },
      mainBusbar: {
        label: 'Main Horizontal Busbar',
        ratedCurrentA: 1250,
        certRef: 'BS EN 60439-1 Type 439 Cert — 2×75×6mm (1250A)',
        material: 'cu_100',
        barsPerPhase: 2,
        widthMm: 75,
        thicknessMm: 6,
        gapMm: 6,
        phaseSpacingMm: 120,
        orientation: 'edge', // 'edge' | 'flat'
        operatingTempC: 70,
        acFactorMode: 'manual', // 'manual' | 'calculated'
        manualSFactor: 1.2,
        enclosureEddyFactor: 0.02,
        neutralSizeRatio: 0.5, // 50% neutral bar
      },
      defaultVerticalBusbar: {
        label: 'Vertical Dropper Busbar',
        ratedCurrentA: 800,
        certRef: 'Type 439 Vertical Riser — 1×60×6mm',
        material: 'cu_100',
        barsPerPhase: 1,
        widthMm: 60,
        thicknessMm: 6,
        gapMm: 6,
        phaseSpacingMm: 95,
        orientation: 'edge',
        operatingTempC: 70,
        acFactorMode: 'manual',
        manualSFactor: 1.15,
        enclosureEddyFactor: 0.02,
        neutralSizeRatio: 0.5,
      },
      columns: [
        {
          id: 'col-1',
          name: 'COL-01 Incomer',
          widthMm: 800,
          verticalBusbar: null, // Incomer connects directly to HBB via incomer riser
          tiers: [
            makeTierFromTemplate(
              'acb-2500',
              {
                id: 'tier-inc-1',
                tag: 'INC-A',
                description: 'Main Incomer ACB 2500A (Tx-A)',
                role: 'incomer',
                heightMm: 900,
                incomerState: 'closed',
              },
              lib
            ),
          ],
        },
        {
          id: 'col-2',
          name: 'COL-02 MCC Tier 1',
          widthMm: 800,
          verticalBusbar: {
            label: 'COL-02 Dropper',
            ratedCurrentA: 800,
            certRef: 'Type 439 Dropper — 1×60×6mm',
            material: 'cu_100',
            barsPerPhase: 1,
            widthMm: 60,
            thicknessMm: 6,
            gapMm: 6,
            phaseSpacingMm: 95,
            orientation: 'edge',
            operatingTempC: 70,
            acFactorMode: 'manual',
            manualSFactor: 1.15,
            enclosureEddyFactor: 0.02,
            neutralSizeRatio: 0.5,
          },
          tiers: [
            makeTierFromTemplate(
              'dol-55kw',
              {
                id: 'tier-2-1',
                tag: 'M-101',
                description: 'Cooling Water Pump 1 — 55 kW DOL',
                loadInputMode: 'kw',
                loadKw: 55,
                powerFactor: 0.87,
                efficiency: 0.94,
                loadFactor: 0.88,
                heightMm: 350,
              },
              lib
            ),
            makeTierFromTemplate(
              'dol-37kw',
              {
                id: 'tier-2-2',
                tag: 'M-102',
                description: 'Process Booster Pump — 37 kW DOL',
                loadInputMode: 'kw',
                loadKw: 37,
                powerFactor: 0.86,
                efficiency: 0.93,
                loadFactor: 0.85,
                heightMm: 300,
              },
              lib
            ),
            makeTierFromTemplate(
              'dol-22kw',
              {
                id: 'tier-2-3',
                tag: 'M-103',
                description: 'Extraction Fan 1 — 22 kW DOL',
                loadInputMode: 'kw',
                loadKw: 22,
                powerFactor: 0.85,
                efficiency: 0.92,
                loadFactor: 0.9,
                heightMm: 260,
              },
              lib
            ),
            makeTierFromTemplate(
              'dol-15kw',
              {
                id: 'tier-2-4',
                tag: 'M-104',
                description: 'Transfer Pump — 15 kW DOL',
                loadInputMode: 'kw',
                loadKw: 15,
                powerFactor: 0.84,
                efficiency: 0.91,
                loadFactor: 0.8,
                heightMm: 240,
              },
              lib
            ),
            makeTierFromTemplate(
              'dol-37kw',
              {
                id: 'tier-2-5',
                tag: 'M-105 (FUT)',
                description: 'Future Process Pump — 37 kW DOL',
                status: 'future',
                loadInputMode: 'kw',
                loadKw: 37,
                powerFactor: 0.86,
                efficiency: 0.93,
                loadFactor: 0.85,
                heightMm: 300,
              },
              lib
            ),
          ],
        },
        {
          id: 'col-3',
          name: 'COL-03 Drives & Starters',
          widthMm: 800,
          verticalBusbar: {
            label: 'COL-03 Dropper',
            ratedCurrentA: 800,
            certRef: 'Type 439 Dropper — 1×60×6mm',
            material: 'cu_100',
            barsPerPhase: 1,
            widthMm: 60,
            thicknessMm: 6,
            gapMm: 6,
            phaseSpacingMm: 95,
            orientation: 'edge',
            operatingTempC: 70,
            acFactorMode: 'manual',
            manualSFactor: 1.15,
            enclosureEddyFactor: 0.02,
            neutralSizeRatio: 0.5,
          },
          tiers: [
            makeTierFromTemplate(
              'sd-75kw',
              {
                id: 'tier-3-1',
                tag: 'M-201',
                description: 'Main Air Compressor — 75 kW Star-Delta',
                loadInputMode: 'kw',
                loadKw: 75,
                powerFactor: 0.88,
                efficiency: 0.94,
                loadFactor: 0.85,
                heightMm: 450,
              },
              lib
            ),
            makeTierFromTemplate(
              'vsd-45kw',
              {
                id: 'tier-3-2',
                tag: 'VSD-202',
                description: 'Variable Speed Blower — 45 kW VSD',
                loadInputMode: 'kw',
                loadKw: 45,
                powerFactor: 0.95,
                efficiency: 0.94,
                loadFactor: 0.82,
                heightMm: 600,
              },
              lib
            ),
            makeTierFromTemplate(
              'ss-30kw',
              {
                id: 'tier-3-3',
                tag: 'SS-203',
                description: 'Chilled Water Pump — 30 kW Soft Starter',
                loadInputMode: 'kw',
                loadKw: 30,
                powerFactor: 0.86,
                efficiency: 0.93,
                loadFactor: 0.85,
                heightMm: 350,
              },
              lib
            ),
            makeTierFromTemplate(
              'vsd-15kw',
              {
                id: 'tier-3-4',
                tag: 'VSD-204 (FUT)',
                description: 'Future Dosing Blower — 15 kW VSD',
                status: 'future',
                loadInputMode: 'kw',
                loadKw: 15,
                powerFactor: 0.95,
                efficiency: 0.93,
                loadFactor: 0.85,
                heightMm: 320,
              },
              lib
            ),
          ],
        },
        {
          id: 'col-4',
          name: 'COL-04 Outgoing Feeders',
          widthMm: 600,
          verticalBusbar: {
            label: 'COL-04 Dropper',
            ratedCurrentA: 800,
            certRef: 'Type 439 Dropper — 1×60×6mm',
            material: 'cu_100',
            barsPerPhase: 1,
            widthMm: 60,
            thicknessMm: 6,
            gapMm: 6,
            phaseSpacingMm: 95,
            orientation: 'edge',
            operatingTempC: 70,
            acFactorMode: 'manual',
            manualSFactor: 1.15,
            enclosureEddyFactor: 0.02,
            neutralSizeRatio: 0.5,
          },
          tiers: [
            makeTierFromTemplate(
              'mccb-400',
              {
                id: 'tier-4-1',
                tag: 'F-301',
                description: 'Sub-DB Process Area 1 (400A MCCB)',
                loadInputMode: 'amps',
                operatingCurrentA: 280,
                loadFactor: 1.0,
                heightMm: 350,
              },
              lib
            ),
            makeTierFromTemplate(
              'mccb-250',
              {
                id: 'tier-4-2',
                tag: 'F-302',
                description: 'HVAC & Switchroom Cooling (250A MCCB)',
                loadInputMode: 'amps',
                operatingCurrentA: 165,
                loadFactor: 1.0,
                heightMm: 300,
              },
              lib
            ),
            makeTierFromTemplate(
              'mccb-160',
              {
                id: 'tier-4-3',
                tag: 'F-303',
                description: 'Lighting & Small Power DB (160A MCCB)',
                loadInputMode: 'amps',
                operatingCurrentA: 95,
                loadFactor: 1.0,
                heightMm: 260,
              },
              lib
            ),
            makeTierFromTemplate(
              'fuse-250',
              {
                id: 'tier-4-4',
                tag: 'F-304',
                description: 'Workshop Sub-Feeder (250A Fuse-Switch)',
                loadInputMode: 'amps',
                operatingCurrentA: 140,
                loadFactor: 1.0,
                heightMm: 300,
              },
              lib
            ),
            makeTierFromTemplate(
              'mccb-250',
              {
                id: 'tier-4-5',
                tag: 'F-305 (FUT)',
                description: 'Future Sub-DB Expansion (250A MCCB)',
                status: 'future',
                loadInputMode: 'amps',
                operatingCurrentA: 180,
                loadFactor: 1.0,
                heightMm: 300,
              },
              lib
            ),
          ],
        },
        {
          id: 'col-5',
          name: 'COL-05 Interconnector',
          widthMm: 800,
          verticalBusbar: {
            label: 'COL-05 Interconnector Riser',
            ratedCurrentA: 1250,
            certRef: 'Type 439 Dropper — 2×75×6mm (1250A)',
            material: 'cu_100',
            barsPerPhase: 2,
            widthMm: 75,
            thicknessMm: 6,
            gapMm: 6,
            phaseSpacingMm: 120,
            orientation: 'edge',
            operatingTempC: 70,
            acFactorMode: 'manual',
            manualSFactor: 1.2,
            enclosureEddyFactor: 0.02,
            neutralSizeRatio: 0.5,
          },
          tiers: [
            makeTierFromTemplate(
              'interconn-1250',
              {
                id: 'tier-5-1',
                tag: 'IC-AB',
                description: 'Interconnector to MSB-B (1250A ACB Firm Supply)',
                role: 'interconnector',
                status: 'active',
                heightMm: 740,
                normalTransferCurrentA: 0,
                n1TransferCurrentA: 850,
                remoteBoardName: 'MSB-B (Firm Supply)',
              },
              lib
            ),
          ],
        },
      ],
      deviceLibrary: lib,
      uiMode: 'detailed',
      simpleMode: createDefaultSimpleMode(),
      room: createDefaultRoomConfig(),
      reportConfig: createDefaultReportConfig(),
    };
  }

  /**
   * Dual Incomer + Bus-Section Coupler preset (Section A + Coupler + Section B + Interconnector)
   */
  function createDualIncomerProject() {
    const p = createDefaultProject();
    const lib = p.deviceLibrary;
    p.meta.projectName = 'MSB-AB — Dual Incomer Switchboard w/ Bus Coupler & Interconnector';
    p.mainBusbar.ratedCurrentA = 2500;
    p.mainBusbar.barsPerPhase = 2;
    p.mainBusbar.widthMm = 100;
    p.mainBusbar.thicknessMm = 10;
    p.mainBusbar.certRef = 'IEC 61439-1 Type Tested — 2×100×10mm (2000mm²)';

    // Insert Bus Coupler between COL-03 and COL-04, and add Incomer B on far right
    const couplerCol = {
      id: 'col-coupler',
      name: 'COL-BC Bus Coupler',
      widthMm: 800,
      verticalBusbar: null,
      tiers: [
        makeTierFromTemplate(
          'coupler-2500',
          {
            id: 'tier-bc-1',
            tag: 'BC-1',
            description: 'Bus-Section Coupler ACB 2500A',
            role: 'bus_coupler',
            couplerState: 'open',
            heightMm: 850,
          },
          lib
        ),
      ],
    };

    const incomerBCol = {
      id: 'col-inc-b',
      name: 'COL-06 Incomer B',
      widthMm: 800,
      verticalBusbar: null,
      tiers: [
        makeTierFromTemplate(
          'acb-2500',
          {
            id: 'tier-inc-b',
            tag: 'INC-B',
            description: 'Main Incomer B ACB 2500A (Tx-B)',
            role: 'incomer',
            incomerState: 'closed',
            heightMm: 900,
          },
          lib
        ),
      ],
    };

    p.columns.splice(3, 0, couplerCol);
    p.columns.push(incomerBCol);
    return p;
  }

  function createBlankProject() {
    const p = createDefaultProject();
    const lib = p.deviceLibrary;
    p.meta.projectName = 'New LV Switchboard';
    p.columns = [
      {
        id: uid('col'),
        name: 'COL-01 Incomer',
        widthMm: 800,
        verticalBusbar: null,
        tiers: [
          makeTierFromTemplate(
            'acb-1600',
            {
              id: uid('tier'),
              tag: 'INC-1',
              description: 'Main Incomer ACB 1600A',
              role: 'incomer',
              heightMm: 800,
              incomerState: 'closed',
            },
            lib
          ),
        ],
      },
      {
        id: uid('col'),
        name: 'COL-02 Feeders',
        widthMm: 800,
        verticalBusbar: JSON.parse(JSON.stringify(p.defaultVerticalBusbar)),
        tiers: [
          makeTierFromTemplate(
            'dol-37kw',
            {
              id: uid('tier'),
              tag: 'M-01',
              description: 'Motor Starter 37 kW DOL',
              loadInputMode: 'kw',
              loadKw: 37,
            },
            lib
          ),
          makeTierFromTemplate(
            'mccb-250',
            {
              id: uid('tier'),
              tag: 'F-01',
              description: 'Outgoing Feeder 250A MCCB',
              loadInputMode: 'amps',
              operatingCurrentA: 160,
            },
            lib
          ),
        ],
      },
    ];
    return p;
  }

  function createDefaultSimpleTierGrid() {
    return [
      { name: 'COL-01 Incomer',      tiers: ['acb-2500', '', '', '', '', ''] },
      { name: 'COL-02 Starters',     tiers: ['dol-55kw', 'dol-37kw', 'dol-22kw', 'dol-15kw', '', ''] },
      { name: 'COL-03 Drives',       tiers: ['sd-75kw', 'vsd-45kw', 'ss-30kw', '', '', ''] },
      { name: 'COL-04 Feeders/HRC',  tiers: ['fuse-400', 'mccb-250', 'mccb-160', 'fuse-250', '', ''] },
      { name: 'COL-05 Interconn',    tiers: ['interconn-1250', '', '', '', '', ''] },
    ];
  }

  function createDefaultSimpleMode() {
    return {
      inputStyle: 'tier_grid', // 'tier_grid' | 'counts'
      calcBasis: 'iec', // 'iec' (tapered + part-load) | 'conservative' (90C busbar, 1% DOL, 6% VSD, 100% fuse W)
      tierRows: 6,
      previewDiagram: 'sld', // 'sld' | 'ga'
      tierGrid: createDefaultSimpleTierGrid(),
      busbarPresetId: 'bb-1250',
      material: 'cu_100',
      busbarTempC: 70,
      manualSFactor: 1.2,
      topology: 'single_interconn', // 'single' | 'single_interconn' | 'dual_coupler' | 'dual_coupler_interconn'
      columnCount: 5,
      dolCount: 4,
      dolTemplateId: 'dol-37kw',
      vsdCount: 1,
      vsdTemplateId: 'vsd-45kw',
      feederCount: 4,
      feederTemplateId: 'fuse-250',
      avgLoadPct: 75,
      rdf: 0.9,
      n1TransferA: 850,
      futureGrowthPct: 20,
    };
  }

  function createDefaultRoomConfig() {
    return {
      lengthM: 5.0,
      widthM: 5.0,
      heightM: 9.0,
      ambientTempC: 25,
      maxRoomTempC: 35,
      otherRoomHeatKW: 0.0,
      louverFreeAreaM2: 0.5,
      stackHeightM: 6.0,
      dischargeCoeff: 0.6,
      useOverrideHeatKW: false,
      overrideHeatKW: 6.0,
      auxEquipment: [], // Distribution Fuseboards (TP&N / DP) & Transformers in the same switchroom
    };
  }

  /**
   * Convert legacy / alias tier load fields into the canonical form the physics engine,
   * UI and reports all understand: loadInputMode 'kw' (loadKw × loadFactor) or 'amps'
   * (operatingCurrentA × loadFactor).
   */
  function normalizeTierLoad(tier) {
    if (!tier || typeof tier !== 'object') return tier;
    const pct = tier.loadPercent != null && tier.loadPercent !== '' && Number.isFinite(Number(tier.loadPercent))
      ? Number(tier.loadPercent) : null;
    if (tier.loadInputMode === 'motor_kw') {
      tier.loadInputMode = 'kw';
      if (Number(tier.motorKW) > 0) tier.loadKw = Number(tier.motorKW);
      if (pct != null) tier.loadFactor = pct / 100;
    } else if (tier.loadInputMode === 'load_pct') {
      tier.loadInputMode = 'amps';
      tier.operatingCurrentA = Math.round(Math.max(0, Number(tier.ratedCurrentA) || 0) * (pct != null ? pct : 75)) / 100;
      tier.loadFactor = 1.0;
    } else if (tier.loadInputMode === 'current_a') {
      tier.loadInputMode = 'amps';
    }
    delete tier.motorKW;
    delete tier.loadPercent;
    return tier;
  }

  /** Map legacy config key names onto the canonical keys read by the physics engine. */
  function normalizeConfig(cfg) {
    if (!cfg) return cfg;
    if (cfg.boltedJointResistanceMicroOhm != null) {
      if (cfg.jointResistanceUOhm == null) cfg.jointResistanceUOhm = Number(cfg.boltedJointResistanceMicroOhm);
      delete cfg.boltedJointResistanceMicroOhm;
    }
    if (cfg.hbbZoneHeightMm != null) {
      if (cfg.hbbChamberHeightMm == null) cfg.hbbChamberHeightMm = Number(cfg.hbbZoneHeightMm);
      delete cfg.hbbZoneHeightMm;
    }
    if (cfg.jointResistanceUOhm == null) cfg.jointResistanceUOhm = 5;
    if (cfg.hbbChamberHeightMm == null) cfg.hbbChamberHeightMm = 350;
    if (cfg.takeoffTailLengthM == null) cfg.takeoffTailLengthM = 0.35;
    if (cfg.neutralCurrentRatio == null) cfg.neutralCurrentRatio = 0.1;
    if (cfg.globalFutureGrowthPct == null) cfg.globalFutureGrowthPct = 0;
    return cfg;
  }

  function ensureExtras(project) {
    if (project.config) normalizeConfig(project.config);
    (project.columns || []).forEach((col) =>
      (col.tiers || []).forEach((t) => {
        normalizeTierLoad(t);
        if (window.SGPhysics && window.SGPhysics.syncVsdAccessories) window.SGPhysics.syncVsdAccessories(t);
      })
    );
    if (!project.uiMode) project.uiMode = 'detailed'; // 'simple' | 'detailed'
    project.simpleMode = Object.assign(createDefaultSimpleMode(), project.simpleMode || {});
    if (!Array.isArray(project.simpleMode.tierGrid) || project.simpleMode.tierGrid.length === 0) {
      project.simpleMode.tierGrid = createDefaultSimpleTierGrid();
    }
    project.room = Object.assign(createDefaultRoomConfig(), project.room || {});
    if (!Array.isArray(project.room.auxEquipment)) project.room.auxEquipment = [];
    ensureReportConfig(project);
    return project;
  }

  /**
   * Build Detailed Mode columns directly from Simple Mode's Tier-by-Tier Grid
   * using Simple Mode's rules of thumb (avgLoadPct, RDF, N-1 transfer, S factor).
   */
  function buildColumnsFromSimpleTierGrid(project) {
    const sm = project.simpleMode;
    const lib = project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES;
    const loadFactor = Math.min(1, Math.max(0.1, Number(sm.avgLoadPct || 75) / 100));
    const grid = Array.isArray(sm.tierGrid) && sm.tierGrid.length > 0 ? sm.tierGrid : createDefaultSimpleTierGrid();
    const nRows = Math.max(1, Math.min(8, Number(sm.tierRows) || 6));

    let fCount = 1;
    let incCount = 1;
    return grid.map((gCol, cIdx) => {
      const tiers = [];
      let hasIc = false;
      let hasFeeder = false;
      for (let tIdx = 0; tIdx < nRows; tIdx++) {
        const tplId = (gCol.tiers && gCol.tiers[tIdx]) || '';
        if (!tplId) continue;
        const tpl = lib.find((t) => t.id === tplId);
        if (!tpl) continue;
        const isInc = tpl.role === 'incomer';
        const isIc = tpl.role === 'interconnector';
        const isCpl = tpl.role === 'bus_coupler';
        const isSp = tpl.role === 'spacer';
        if (isIc) hasIc = true;
        if (tpl.role === 'feeder') hasFeeder = true;
        const tag = isInc
          ? `INC-${String.fromCharCode(64 + incCount++)}`
          : isIc
          ? 'IC-AB'
          : isCpl
          ? 'BC-1'
          : isSp
          ? `SP-${cIdx + 1}0${tIdx + 1}`
          : tpl.category === 'VSD / Inverter'
          ? `VSD-${(cIdx + 1) * 100 + tIdx + 1}`
          : tpl.defaultKw
          ? `M-${(cIdx + 1) * 100 + tIdx + 1}`
          : `F-${(cIdx + 1) * 100 + (fCount++)}`;

        const overrides = { tag };
        const cellPhase = (gCol.phases && gCol.phases[tIdx]) || tpl.phases || '3P';
        const rawLoad = gCol.loads && gCol.loads[tIdx];
        const hasManualAmps = rawLoad !== '' && rawLoad != null && Number.isFinite(Number(rawLoad));
        if (isInc) {
          overrides.incomerState = 'closed';
        } else if (isCpl) {
          overrides.couplerState = 'open';
        } else if (isIc) {
          overrides.normalTransferCurrentA = 0;
          overrides.n1TransferCurrentA = Number(sm.n1TransferA || 850);
        } else if (!isSp) {
          overrides.phases = cellPhase;
          if (hasManualAmps) {
            overrides.loadInputMode = 'amps';
            overrides.operatingCurrentA = Math.max(0, Number(rawLoad));
            overrides.loadFactor = 1.0;
          } else if (tpl.defaultKw) {
            overrides.loadInputMode = 'kw';
            overrides.loadKw = tpl.defaultKw;
            overrides.powerFactor = tpl.category === 'VSD / Inverter' ? 0.95 : 0.86;
            overrides.efficiency = tpl.category === 'VSD / Inverter' ? 0.94 : 0.93;
            overrides.loadFactor = loadFactor;
          } else {
            overrides.loadInputMode = 'amps';
            overrides.operatingCurrentA = Math.round(tpl.ratedCurrentA * loadFactor);
            overrides.loadFactor = 1.0;
          }
        }
        tiers.push(makeTierFromTemplate(tpl.id, overrides, lib));
      }
      const vbb = hasIc
        ? Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' })
        : hasFeeder
        ? JSON.parse(JSON.stringify(project.defaultVerticalBusbar))
        : null;
      return {
        id: uid('col'),
        name: gCol.name || `COL-0${cIdx + 1}`,
        widthMm: 800,
        verticalBusbar: vbb,
        tiers,
      };
    });
  }

  /**
   * Synthesize a complete Detailed Switchboard (columns, tiers, main busbar,
   * incomer/coupler/interconnector, starters, VSDs, feeders) directly from Simple Mode selections!
   */
  function applySimpleToDetailed(project) {
    ensureExtras(project);
    const sm = project.simpleMode;
    const lib = project.deviceLibrary;
    const presets = window.SGCatalog.BUSBAR_PRESETS;
    const bbPreset = presets.find((p) => p.id === sm.busbarPresetId) || presets[3];

    // 1. Update Main Busbar & Global Config from Simple Mode
    project.mainBusbar.ratedCurrentA = bbPreset.ratedCurrentA;
    project.mainBusbar.material = sm.material || 'cu_100';
    project.mainBusbar.barsPerPhase = bbPreset.barsPerPhase;
    project.mainBusbar.widthMm = bbPreset.widthMm;
    project.mainBusbar.thicknessMm = bbPreset.thicknessMm;
    project.mainBusbar.gapMm = bbPreset.gapMm;
    project.mainBusbar.phaseSpacingMm = bbPreset.phaseSpacingMm;
    project.mainBusbar.certRef = bbPreset.certRef;
    project.mainBusbar.operatingTempC = Number(sm.busbarTempC || 70);
    project.mainBusbar.acFactorMode = 'manual';
    project.mainBusbar.manualSFactor = Number(sm.manualSFactor || 1.2);

    project.config.diversityFactorRDF = Number(sm.rdf || 0.9);
    project.config.globalFutureGrowthPct = Number(sm.futureGrowthPct || 20);

    // If user arranged devices on the Tier-by-Tier Simple Grid, convert 1:1!
    if (sm.inputStyle !== 'counts' && Array.isArray(sm.tierGrid) && sm.tierGrid.length > 0) {
      project.columns = buildColumnsFromSimpleTierGrid(project);
      project.uiMode = 'detailed';
      return project;
    }

    // 2. Build Columns from Simple Mode Topology & Circuit Counts
    const cols = [];
    const incTplId =
      bbPreset.ratedCurrentA >= 3200 ? 'acb-3200' :
      bbPreset.ratedCurrentA >= 2500 ? 'acb-2500' :
      bbPreset.ratedCurrentA >= 2000 ? 'acb-2000' :
      bbPreset.ratedCurrentA >= 1600 ? 'acb-1600' :
      bbPreset.ratedCurrentA >= 1250 ? 'acb-1250' : 'acb-1000';
    const loadFactor = Math.min(1, Math.max(0.1, Number(sm.avgLoadPct || 75) / 100));

    // COL-01: Main Incomer A
    cols.push({
      id: uid('col'),
      name: 'COL-01 Incomer A',
      widthMm: 800,
      verticalBusbar: null,
      tiers: [
        makeTierFromTemplate(incTplId, {
          tag: 'INC-A',
          description: `Main Incomer ACB ${bbPreset.ratedCurrentA}A`,
          role: 'incomer',
          incomerState: 'closed',
        }, lib),
      ],
    });

    // Motor Starters Column(s) (up to 5 tiers per column)
    const nDol = Math.max(0, parseInt(sm.dolCount, 10) || 0);
    let mNum = 1;
    for (let i = 0; i < nDol; i += 5) {
      const batch = Math.min(5, nDol - i);
      const tiers = [];
      for (let k = 0; k < batch; k++) {
        tiers.push(
          makeTierFromTemplate(sm.dolTemplateId || 'dol-37kw', {
            tag: `M-${100 + mNum}`,
            description: `Motor Starter ${mNum} (from Simple Mode)`,
            loadFactor,
          }, lib)
        );
        mNum += 1;
      }
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} MCC Starters`,
        widthMm: 800,
        verticalBusbar: JSON.parse(JSON.stringify(project.defaultVerticalBusbar)),
        tiers,
      });
    }

    // VSD / Drives Column(s) (up to 3 drives per column)
    const nVsd = Math.max(0, parseInt(sm.vsdCount, 10) || 0);
    let vNum = 1;
    for (let i = 0; i < nVsd; i += 3) {
      const batch = Math.min(3, nVsd - i);
      const tiers = [];
      for (let k = 0; k < batch; k++) {
        tiers.push(
          makeTierFromTemplate(sm.vsdTemplateId || 'vsd-45kw', {
            tag: `VSD-${200 + vNum}`,
            description: `Variable Speed Drive ${vNum} (from Simple Mode)`,
            loadFactor,
          }, lib)
        );
        vNum += 1;
      }
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} VSD Drives`,
        widthMm: 800,
        verticalBusbar: JSON.parse(JSON.stringify(project.defaultVerticalBusbar)),
        tiers,
      });
    }

    // Optional Bus-Section Coupler in middle
    const isDual = sm.topology === 'dual_coupler' || sm.topology === 'dual_coupler_interconn';
    if (isDual) {
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} Bus Coupler`,
        widthMm: 800,
        verticalBusbar: null,
        tiers: [
          makeTierFromTemplate('coupler-2500', {
            tag: 'BC-1',
            description: 'Bus-Section Coupler ACB',
            role: 'bus_coupler',
            couplerState: 'open',
          }, lib),
        ],
      });
    }

    // Outgoing Feeders / HRC Fuses Column(s) (up to 5 per column)
    const nFdr = Math.max(0, parseInt(sm.feederCount, 10) || 0);
    let fNum = 1;
    for (let i = 0; i < nFdr; i += 5) {
      const batch = Math.min(5, nFdr - i);
      const tiers = [];
      for (let k = 0; k < batch; k++) {
        const tpl = lib.find((t) => t.id === (sm.feederTemplateId || 'fuse-250')) || lib[0];
        tiers.push(
          makeTierFromTemplate(tpl.id, {
            tag: `F-${300 + fNum}`,
            description: `Outgoing Feeder ${fNum} (${tpl.category})`,
            loadInputMode: 'amps',
            operatingCurrentA: Math.round(tpl.ratedCurrentA * loadFactor),
            loadFactor: 1.0,
          }, lib)
        );
        fNum += 1;
      }
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} Outgoing Feeders`,
        widthMm: 600,
        verticalBusbar: JSON.parse(JSON.stringify(project.defaultVerticalBusbar)),
        tiers,
      });
    }

    // Optional Firm Supply Interconnector Column
    const hasIC = sm.topology === 'single_interconn' || sm.topology === 'dual_coupler_interconn';
    if (hasIC) {
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} Interconnector`,
        widthMm: 800,
        verticalBusbar: Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' }),
        tiers: [
          makeTierFromTemplate('interconn-1600', {
            tag: 'IC-AB',
            description: 'Interconnector to MSB-B (Firm Supply Link)',
            role: 'interconnector',
            normalTransferCurrentA: 0,
            n1TransferCurrentA: Number(sm.n1TransferA || 850),
          }, lib),
        ],
      });
    }

    // Optional Incomer B if Dual Incomer topology
    if (isDual) {
      cols.push({
        id: uid('col'),
        name: `COL-0${cols.length + 1} Incomer B`,
        widthMm: 800,
        verticalBusbar: null,
        tiers: [
          makeTierFromTemplate(incTplId, {
            tag: 'INC-B',
            description: `Main Incomer B ACB ${bbPreset.ratedCurrentA}A`,
            role: 'incomer',
            incomerState: 'closed',
          }, lib),
        ],
      });
    }

    project.columns = cols;
    project.uiMode = 'detailed';
    return project;
  }

  /**
   * Reverse Sync: Summarize the current Detailed Mode switchboard cleanly back into
   * Simple Mode's Tier-by-Tier Grid (preserving exact devices, 3P/1P phases & operating Amps)
   * so engineers can view a simplified high-level summary & ventilation verdict without extra clutter.
   */
  function syncDetailedToSimple(project) {
    ensureExtras(project);
    const sm = project.simpleMode;
    const cfg = project.config || {};
    const bb = project.mainBusbar || {};
    const V = Number(cfg.voltageV || 400);
    const presets = window.SGCatalog.BUSBAR_PRESETS.filter((p) => !p.id.startsWith('bb-v'));

    // Match closest standard busbar preset by rated current
    const targetA = Number(bb.ratedCurrentA) || 1250;
    let bestPreset = presets[0];
    let bestDiff = Infinity;
    presets.forEach((p) => {
      const d = Math.abs(p.ratedCurrentA - targetA);
      if (d < bestDiff) {
        bestDiff = d;
        bestPreset = p;
      }
    });
    sm.busbarPresetId = bestPreset.id;
    sm.material = bb.material || 'cu_100';
    sm.busbarTempC = Number(bb.operatingTempC != null ? bb.operatingTempC : 70);
    sm.manualSFactor = Number(bb.manualSFactor || 1.2);
    sm.rdf = Number(cfg.diversityFactorRDF != null ? cfg.diversityFactorRDF : 0.9);
    sm.futureGrowthPct = Number(cfg.globalFutureGrowthPct != null ? cfg.globalFutureGrowthPct : 15);

    const srcCols = (project.columns || []).slice(0, 12);
    let maxTiers = 4;
    let dolCount = 0;
    let vsdCount = 0;
    let feederCount = 0;
    let incCount = 0;
    let hasCoupler = false;
    let hasIc = false;
    let icN1 = sm.n1TransferA || 850;

    const newGrid = srcCols.map((col, cIdx) => {
      const colTiers = (col.tiers || []).slice(0, 10);
      const slotCount = Math.max(6, colTiers.length);
      if (colTiers.length > maxTiers) maxTiers = Math.min(10, colTiers.length);
      const tiers = Array(slotCount).fill('');
      const loads = Array(slotCount).fill('');
      const phases = Array(slotCount).fill('');
      const roles = Array(slotCount).fill('');
      const statuses = Array(slotCount).fill('');
      const heights = Array(slotCount).fill('');
      const ratedAmps = Array(slotCount).fill('');
      const loadKws = Array(slotCount).fill('');
      const ratedLosses = Array(slotCount).fill('');
      const fixedLosses = Array(slotCount).fill('');
      const lossModels = Array(slotCount).fill('');
      const subComps = Array(slotCount).fill(null);
      const customNames = Array(slotCount).fill('');
      const customCats = Array(slotCount).fill('');

      colTiers.forEach((tier, tIdx) => {
        tiers[tIdx] = tier.templateId || '';
        phases[tIdx] = tier.phases || '3P';
        roles[tIdx] = tier.role || 'feeder';
        statuses[tIdx] = tier.status || 'active';
        heights[tIdx] = Number(tier.heightMm) || 250;
        ratedAmps[tIdx] = Number(tier.ratedCurrentA) || 0;
        loadKws[tIdx] = Number(tier.loadKw || tier.motorKW || 0);
        ratedLosses[tIdx] = Number(tier.ratedLossW || 0);
        fixedLosses[tIdx] = Number(tier.fixedLossW || 0);
        lossModels[tIdx] = tier.lossModel || '';
        subComps[tIdx] = tier.subComponents ? JSON.parse(JSON.stringify(tier.subComponents)) : null;
        customNames[tIdx] = tier.description || tier.tag || '';
        customCats[tIdx] = tier.category || '';
        if (tier.role === 'incomer') {
          incCount += 1;
        } else if (tier.role === 'bus_coupler') {
          hasCoupler = true;
        } else if (tier.role === 'interconnector') {
          hasIc = true;
          if (Number(tier.n1TransferCurrentA) > 0) icN1 = Number(tier.n1TransferCurrentA);
        } else if (tier.role === 'feeder') {
          if (tier.category === 'VSD / Inverter') vsdCount += 1;
          else if (tier.category && tier.category.includes('Starter')) dolCount += 1;
          else feederCount += 1;

          // Carry exact operating current (status array preserves Active / Future / Standby cleanly!)
          const iOp = window.SGPhysics.calcFeederCurrent(tier, V);
          loads[tIdx] = Math.round(iOp * 10) / 10;
        }
      });

      return {
        name: col.name || `COL-0${cIdx + 1}`,
        widthMm: Number(col.widthMm) || 800,
        vbbSpec: col.verticalBusbar ? JSON.parse(JSON.stringify(col.verticalBusbar)) : null,
        tiers,
        loads,
        phases,
        roles,
        statuses,
        heights,
        ratedAmps,
        loadKws,
        ratedLosses,
        fixedLosses,
        lossModels,
        subComps,
        customNames,
        customCats,
      };
    });

    sm.inputStyle = 'tier_grid';
    sm.tierRows = Math.max(4, Math.min(10, maxTiers));
    sm.tierGrid = newGrid.length >= 2 ? newGrid : createDefaultSimpleTierGrid();
    sm.columnCount = sm.tierGrid.length;
    sm.dolCount = dolCount;
    sm.vsdCount = vsdCount;
    sm.feederCount = feederCount;
    sm.n1TransferA = icN1;
    sm.topology =
      incCount >= 2 || hasCoupler
        ? hasIc
          ? 'dual_coupler_interconn'
          : 'dual_coupler'
        : hasIc
        ? 'single_interconn'
        : 'single';

    project.uiMode = 'simple';
    return project;
  }

  function createDefaultReportConfig() {
    return {
      preset: 'standard', // 'executive' | 'standard' | 'full_audit' | 'drawings_only' | 'custom'
      outputFormat: 'formatted', // 'formatted' | 'text' | 'markdown'
      orientation: 'landscape', // 'landscape' | 'portrait'
      unitsMode: 'both', // 'both' | 'kw' | 'w'
      kwDecimals: 3,
      includeBtuHvac: true,
      diagramTheme: 'light', // 'light' | 'active'
      scenarioScope: 'all', // 'all' | 'active'
      pageBreaks: true,
      includeInactiveRows: true,
      gaHeatmap: true,
      gaDims: true,
      gaBusbars: true,
      sections: {
        titleBlock: true,
        execSummary: true,
        categoryBreakdown: true,
        busbarBasis: true,
        workedBusbarSteps: false,
        sldDiagram: true,
        gaDiagram: true,
        hbbSchedule: true,
        vbbSchedule: true,
        columnSummary: true,
        deviceSchedule: true,
        deviceSubComponents: false,
        enclosureAdvisory: true,
        roomVentilation: true,
        methodologyAppendix: false,
        signOffBlock: true,
      },
      customNotes:
        'Approximate switchgear heat output based on IEC 60439 / 61439 Joule busbar calculations and IEC TR 60890 device scaling. For sealed enclosure temperature-rise certification, verify against vendor type-test limits.',
      checkedBy: '',
      approvedBy: '',
    };
  }

  function applyReportPreset(reportConfig, presetId) {
    const base = createDefaultReportConfig();
    const cfg = Object.assign(base, reportConfig || {});
    cfg.preset = presetId;
    if (presetId === 'executive') {
      cfg.orientation = 'portrait';
      cfg.scenarioScope = 'all';
      cfg.pageBreaks = false;
      cfg.includeInactiveRows = false;
      cfg.sections = {
        titleBlock: true,
        execSummary: true,
        categoryBreakdown: true,
        busbarBasis: false,
        workedBusbarSteps: false,
        sldDiagram: false,
        gaDiagram: false,
        hbbSchedule: false,
        vbbSchedule: false,
        columnSummary: true,
        deviceSchedule: false,
        deviceSubComponents: false,
        enclosureAdvisory: true,
        roomVentilation: true,
        methodologyAppendix: false,
        signOffBlock: true,
      };
    } else if (presetId === 'standard') {
      cfg.orientation = 'landscape';
      cfg.scenarioScope = 'all';
      cfg.pageBreaks = true;
      cfg.includeInactiveRows = true;
      cfg.sections = {
        titleBlock: true,
        execSummary: true,
        categoryBreakdown: true,
        busbarBasis: true,
        workedBusbarSteps: false,
        sldDiagram: true,
        gaDiagram: true,
        hbbSchedule: true,
        vbbSchedule: true,
        columnSummary: true,
        deviceSchedule: true,
        deviceSubComponents: false,
        enclosureAdvisory: true,
        roomVentilation: true,
        methodologyAppendix: false,
        signOffBlock: true,
      };
    } else if (presetId === 'full_audit') {
      cfg.orientation = 'landscape';
      cfg.scenarioScope = 'all';
      cfg.pageBreaks = true;
      cfg.includeInactiveRows = true;
      cfg.sections = {
        titleBlock: true,
        execSummary: true,
        categoryBreakdown: true,
        busbarBasis: true,
        workedBusbarSteps: true,
        sldDiagram: true,
        gaDiagram: true,
        hbbSchedule: true,
        vbbSchedule: true,
        columnSummary: true,
        deviceSchedule: true,
        deviceSubComponents: true,
        enclosureAdvisory: true,
        roomVentilation: true,
        methodologyAppendix: true,
        signOffBlock: true,
      };
    } else if (presetId === 'drawings_only') {
      cfg.orientation = 'landscape';
      cfg.scenarioScope = 'active';
      cfg.pageBreaks = true;
      cfg.includeInactiveRows = true;
      cfg.sections = {
        titleBlock: true,
        execSummary: true,
        categoryBreakdown: false,
        busbarBasis: false,
        workedBusbarSteps: false,
        sldDiagram: true,
        gaDiagram: true,
        hbbSchedule: false,
        vbbSchedule: false,
        columnSummary: false,
        deviceSchedule: true,
        deviceSubComponents: false,
        enclosureAdvisory: false,
        roomVentilation: false,
        methodologyAppendix: false,
        signOffBlock: false,
      };
    }
    return cfg;
  }

  function ensureReportConfig(project) {
    const def = createDefaultReportConfig();
    if (!project.reportConfig || typeof project.reportConfig !== 'object') {
      project.reportConfig = def;
    } else {
      Object.keys(def).forEach((k) => {
        if (k === 'sections') return;
        if (project.reportConfig[k] === undefined) {
          project.reportConfig[k] = def[k];
        }
      });
      if (!project.reportConfig.sections || typeof project.reportConfig.sections !== 'object') {
        project.reportConfig.sections = Object.assign({}, def.sections);
      } else {
        Object.keys(def.sections).forEach((sk) => {
          if (project.reportConfig.sections[sk] === undefined) {
            project.reportConfig.sections[sk] = def.sections[sk];
          }
        });
      }
    }
    return project.reportConfig;
  }

  function syncLibraryWithDefaults(deviceLibrary) {
    if (!Array.isArray(deviceLibrary)) {
      return window.SGCatalog.DEFAULT_DEVICE_TEMPLATES.map((t) => window.SGCatalog.cloneTemplate(t));
    }
    const byId = new Map(deviceLibrary.map((t) => [t.id, t]));
    window.SGCatalog.DEFAULT_DEVICE_TEMPLATES.forEach((tpl) => {
      const existing = byId.get(tpl.id);
      if (!existing) {
        deviceLibrary.push(window.SGCatalog.cloneTemplate(tpl));
      } else {
        // Upgrade legacy generic fuse templates to Eaton Bussmann NH gG specs
        if ((tpl.id === 'fuse-250' || tpl.id === 'fuse-400') && existing.category === 'Fuse-Switch') {
          Object.assign(existing, window.SGCatalog.cloneTemplate(tpl));
        } else if (tpl.manufacturer === 'ABB' && (!existing.manufacturer || existing.manufacturer === 'Generic IEC')) {
          // Upgrade generic MCCB / DOL / star-delta library entries to the ABB datasheet versions
          Object.keys(existing).forEach((k) => delete existing[k]);
          Object.assign(existing, window.SGCatalog.cloneTemplate(tpl));
        } else if (tpl.category === 'Soft Starter' && existing.category === 'Soft Starter' && !(existing.subComponents || []).some((x) => x.src)) {
          existing.subComponents = window.SGCatalog.cloneTemplate(tpl).subComponents;
          existing.ratedLossW = tpl.ratedLossW;
        } else {
          // Backfill structured sorting, height evidence & update legacy dead datasheet URLs
          if (!existing.manufacturer) existing.manufacturer = tpl.manufacturer || 'Generic IEC';
          if (!existing.modelSeries) existing.modelSeries = tpl.modelSeries || '';
          if (existing.sizeValue == null && tpl.sizeValue != null) existing.sizeValue = tpl.sizeValue;
          if (!existing.sizeLabel && tpl.sizeLabel) existing.sizeLabel = tpl.sizeLabel;
          if (!existing.sourceRef && tpl.sourceRef) existing.sourceRef = tpl.sourceRef;
          if (tpl.heightRef) existing.heightRef = tpl.heightRef;
          const isLegacyDeadUrl =
            !existing.sourceUrl ||
            /webstore\.iec\.ch\/en\/publication\/(59761|59854|60559|29909|62019)/.test(existing.sourceUrl) ||
            /bus-ele-ds-10164-nh-fuse-links-500vac\.pdf/.test(existing.sourceUrl);
          if (isLegacyDeadUrl && tpl.sourceUrl) existing.sourceUrl = tpl.sourceUrl;
          if (tpl.category === 'Spare / Placeholder' && (existing.category === 'Spare Space' || existing.category === 'Placeholder' || existing.category === 'Chamber / Aux')) {
            existing.category = tpl.category;
          }
        }
      }
    });
    return window.SGCatalog.sortDeviceLibrary(deviceLibrary);
  }

  function loadProject() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.columns && parsed.mainBusbar && parsed.config) {
          parsed.deviceLibrary = syncLibraryWithDefaults(parsed.deviceLibrary);
          ensureExtras(parsed);
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Could not load saved project from localStorage:', e);
    }
    return createDefaultProject();
  }

  function clearSavedData() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('sg_heat_calc_theme_v1');
    } catch (e) {}
  }

  function saveProject(project) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch (e) {
      console.warn('Could not save project to localStorage:', e);
    }
  }

  /**
   * Level 2 Essential Switchboard Preset — Matches User's Original Manual Calculation Baseline (~4.85 kW)
   * 1250A 2x75x6mm Cu (900 mm²), 8 columns (6.75 m total), 1x1250A HRC incomer,
   * 2x160A + 5x125A + 4x80A + 1x40A + 2x32A + 1x20A Eaton NH fuses, 2x75kW DOL, 1x11kW VSD,
   * +20% future capacity margin, plus 3 Switchroom Distribution Fuseboards (63A 8-Way TP&N, 32A 4-Way TP&N, 32A 6-Way DP).
   */
  function createLevel2EssentialProject() {
    const lib = window.SGCatalog.DEFAULT_DEVICE_TEMPLATES.map((t) => window.SGCatalog.cloneTemplate(t));
    const vbbStd = {
      label: 'Vertical Dropper (1250A)',
      ratedCurrentA: 1250,
      certRef: 'Type 439 Cert — 2×75×6mm (900 mm²)',
      material: 'cu_100',
      barsPerPhase: 2,
      widthMm: 75,
      thicknessMm: 6,
      gapMm: 6,
      phaseSpacingMm: 120,
      orientation: 'edge',
      operatingTempC: 70,
      acFactorMode: 'manual',
      manualSFactor: 1.2,
      enclosureEddyFactor: 0.02,
      neutralSizeRatio: 0.5,
    };
    const mkCol = (idx, name, tiers) => ({
      id: `l2-col-${idx}`,
      name,
      widthMm: 844, // 8 × 844 mm ≈ 6.75 m total switchboard length
      verticalBusbar: Object.assign({}, vbbStd),
      tiers,
    });

    const project = {
      schemaVersion: 2,
      uiMode: 'detailed',
      meta: {
        projectName: 'Level 2 Essential Switchboard',
        projectNumber: 'L2-ESS-TH-001',
        engineer: 'CE&I Engineering',
        date: new Date().toISOString().slice(0, 10),
        revision: 'Rev B (IEC Refined vs Original 4.85 kW Baseline)',
      },
      config: {
        voltageV: 400,
        frequencyHz: 50,
        poles: '3P+N',
        diversityFactorRDF: 0.85,
        ambientTempC: 30,
        hvacSafetyMarginPct: 20,
        boltedJointResistanceMicroOhm: 15,
        panelHeightMm: 2200,
        panelDepthMm: 800,
        hbbPosition: 'top',
        hbbZoneHeightMm: 400,
        cableZoneHeightMm: 300,
        installationType: 'freestanding',
        auxiliaryLossesW: 120,
        defaultColumnWidthMm: 844,
      },
      mainBusbar: {
        label: 'Main Horizontal Busbar (1250A Cu)',
        ratedCurrentA: 1250,
        certRef: 'Type 439 Cert — 2×75×6mm Cu (900 mm²)',
        material: 'cu_100',
        barsPerPhase: 2,
        widthMm: 75,
        thicknessMm: 6,
        gapMm: 6,
        phaseSpacingMm: 120,
        orientation: 'edge',
        operatingTempC: 70,
        acFactorMode: 'manual',
        manualSFactor: 1.2,
        enclosureEddyFactor: 0.02,
        neutralSizeRatio: 0.5,
      },
      defaultVerticalBusbar: Object.assign({}, vbbStd),
      columns: [
        mkCol(1, 'COL-01 Incomer', [
          makeTierFromTemplate('hrc-1250', { id: 'l2-inc-1', tag: 'INC-1', description: '1250A HRC Incomer Fuse (1250NHG4G)', role: 'incomer', status: 'active', heightMm: 700 }, lib),
        ]),
        mkCol(2, 'COL-02 Motor Starters', [
          makeTierFromTemplate('dol-55kw', { id: 'l2-dol-1', tag: 'M-101', description: '75 kW DOL Motor Starter #1', loadInputMode: 'motor_kw', motorKW: 75, ratedCurrentA: 160, loadPercent: 85, efficiency: 0.94, powerFactor: 0.85, heightMm: 420 }, lib),
          makeTierFromTemplate('dol-55kw', { id: 'l2-dol-2', tag: 'M-102', description: '75 kW DOL Motor Starter #2', loadInputMode: 'motor_kw', motorKW: 75, ratedCurrentA: 160, loadPercent: 85, efficiency: 0.94, powerFactor: 0.85, heightMm: 420 }, lib),
          makeTierFromTemplate('vsd-11kw', { id: 'l2-vsd-1', tag: 'VSD-103', description: '11 kW Variable Speed Drive', loadInputMode: 'motor_kw', motorKW: 11, loadPercent: 85, efficiency: 0.92, powerFactor: 0.95, heightMm: 420 }, lib),
        ]),
        mkCol(3, 'COL-03 160A Feeders', [
          makeTierFromTemplate('hrc-160-02', { id: 'l2-f160-1', tag: 'F-201', description: '160A Outgoing HRC Fuse #1 (160NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 320 }, lib),
          makeTierFromTemplate('hrc-160-02', { id: 'l2-f160-2', tag: 'F-202', description: '160A Outgoing HRC Fuse #2 (160NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 320 }, lib),
        ]),
        mkCol(4, 'COL-04 125A Feeders A', [
          makeTierFromTemplate('hrc-125-02', { id: 'l2-f125-1', tag: 'F-301', description: '125A Outgoing HRC Fuse #1 (125NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 280 }, lib),
          makeTierFromTemplate('hrc-125-02', { id: 'l2-f125-2', tag: 'F-302', description: '125A Outgoing HRC Fuse #2 (125NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 280 }, lib),
          makeTierFromTemplate('hrc-125-02', { id: 'l2-f125-3', tag: 'F-303', description: '125A Outgoing HRC Fuse #3 (125NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 280 }, lib),
        ]),
        mkCol(5, 'COL-05 125A Feeders B', [
          makeTierFromTemplate('hrc-125-02', { id: 'l2-f125-4', tag: 'F-401', description: '125A Outgoing HRC Fuse #4 (125NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 280 }, lib),
          makeTierFromTemplate('hrc-125-02', { id: 'l2-f125-5', tag: 'F-402', description: '125A Outgoing HRC Fuse #5 (125NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 280 }, lib),
        ]),
        mkCol(6, 'COL-06 80A Feeders', [
          makeTierFromTemplate('hrc-80-02', { id: 'l2-f80-1', tag: 'F-501', description: '80A Outgoing HRC Fuse #1 (80NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 260 }, lib),
          makeTierFromTemplate('hrc-80-02', { id: 'l2-f80-2', tag: 'F-502', description: '80A Outgoing HRC Fuse #2 (80NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 260 }, lib),
          makeTierFromTemplate('hrc-80-02', { id: 'l2-f80-3', tag: 'F-503', description: '80A Outgoing HRC Fuse #3 (80NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 260 }, lib),
          makeTierFromTemplate('hrc-80-02', { id: 'l2-f80-4', tag: 'F-504', description: '80A Outgoing HRC Fuse #4 (80NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 260 }, lib),
        ]),
        mkCol(7, 'COL-07 40A/32A/20A', [
          makeTierFromTemplate('hrc-40-02', { id: 'l2-f40-1', tag: 'F-601', description: '40A Outgoing HRC Fuse (40NHG02B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 240 }, lib),
          makeTierFromTemplate('hrc-32-0', { id: 'l2-f32-1', tag: 'F-602', description: '32A Outgoing HRC Fuse #1 (32NHG0B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 220 }, lib),
          makeTierFromTemplate('hrc-32-0', { id: 'l2-f32-2', tag: 'F-603', description: '32A Outgoing HRC Fuse #2 (32NHG0B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 220 }, lib),
          makeTierFromTemplate('hrc-20-0', { id: 'l2-f20-1', tag: 'F-604', description: '20A Outgoing HRC Fuse (20NHG0B)', loadInputMode: 'load_pct', loadPercent: 60, heightMm: 220 }, lib),
        ]),
        mkCol(8, 'COL-08 Spare / Interconn', [
          makeTierFromTemplate('spare-space', { id: 'l2-sp-1', tag: 'SPARE-1', description: 'Future Expansion / Spare Cubicle', heightMm: 600 }, lib),
        ]),
      ],
      deviceLibrary: lib,
      activeScenario: 'normal',
      simpleMode: createDefaultSimpleMode(),
      room: Object.assign(createDefaultRoomConfig(), {
        auxEquipment: [
          { id: 'l2-db-1', type: 'dist_board', name: '63A 8-Way TP&N Distribution Fuseboard', qty: 1, ways: 8, polesPerWay: 3, wPerFuse: 5.5, loadFactor: 1.0 },
          { id: 'l2-db-2', type: 'dist_board', name: '32A 4-Way TP&N Distribution Fuseboard', qty: 1, ways: 4, polesPerWay: 3, wPerFuse: 4.8, loadFactor: 1.0 },
          { id: 'l2-db-3', type: 'dist_board', name: '32A 6-Way DP Distribution Fuseboard', qty: 1, ways: 6, polesPerWay: 2, wPerFuse: 4.8, loadFactor: 1.0 },
        ],
      }),
      reportConfig: createDefaultReportConfig(),
      pinnedBaseline: null,
    };
    ensureExtras(project);
    syncDetailedToSimple(project);
    project.uiMode = 'detailed';
    return project;
  }

  return {
    normalizeTierLoad,
    normalizeConfig,
    uid,
    makeTierFromTemplate,
    createDefaultProject,
    createDualIncomerProject,
    createLevel2EssentialProject,
    createBlankProject,
    createDefaultSimpleMode,
    createDefaultRoomConfig,
    applySimpleToDetailed,
    syncDetailedToSimple,
    ensureExtras,
    createDefaultReportConfig,
    applyReportPreset,
    ensureReportConfig,
    syncLibraryWithDefaults,
    loadProject,
    saveProject,
    clearSavedData,
  };
})();
