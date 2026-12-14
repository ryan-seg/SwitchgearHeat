/**
 * Main Application Controller
 * Features:
 * - Interactive SLD & GA with smooth vector Zoom (40%–250%), Fit, Ctrl+Wheel & Pan
 * - Pointer-based Drag-and-Drop to move/reorder tiers across columns & reorder columns
 * - Spare Spaces & Placeholders + One-click removal + Undo stack (Ctrl+Z)
 * - Rich Hover Help Tooltips (SGHelp) on every single entry label
 * - Click-to-Analyse Step-by-Step Calculation Breakdowns (SGExplain) on every calculated figure
 */

(function () {
  'use strict';

  const APP_VERSION = '4.4.0';

  function loadInitialProject() {
    try {
      const hash = window.location.hash || '';
      if (hash.startsWith('#data=')) {
        const b64 = decodeURIComponent(hash.slice(6));
        const json = decodeURIComponent(escape(atob(b64)));
        const parsed = JSON.parse(json);
        if (parsed && parsed.columns && parsed.mainBusbar && parsed.config) {
          parsed.deviceLibrary = window.SGState.syncLibraryWithDefaults(parsed.deviceLibrary);
          window.SGState.ensureExtras(parsed);
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Could not decode shared URL state:', e);
    }
    return window.SGState.ensureExtras(window.SGState.loadProject());
  }

  let project = loadInitialProject();
  let selection = { type: 'mainBusbar' };
  let multiSelection = null; // { type: 'tiers', items: [{colIndex, tierIndex}] } | { type: 'columns', items: [colIndex] }
  let activeTab = 'sld';
  let gaOptions = { showHeatmap: true, showDimensions: true, showBusbars: true };
  let lastEvalRes = null;
  let libFilterCategory = 'ALL';
  let libSearchQuery = '';

  // Workspace Layout Preferences (persisted in localStorage)
  const LAYOUT_KEY = 'sg_layout_prefs_v1';
  const DEFAULT_LAYOUT = {
    inspectorSide: 'right', // 'right' | 'left'
    inspectorWidthPx: 380,
    summaryPosition: 'top', // 'top' | 'bottom'
    layoutEditMode: false,
    scheduleCardOrder: null,
  };
  function loadLayoutPrefs() {
    try {
      const raw = localStorage.getItem(LAYOUT_KEY);
      if (raw) return Object.assign({}, DEFAULT_LAYOUT, JSON.parse(raw));
    } catch (e) {}
    return Object.assign({}, DEFAULT_LAYOUT);
  }
  let layoutPrefs = loadLayoutPrefs();
  function saveLayoutPrefs() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layoutPrefs)); } catch (e) {}
  }
  function applyLayoutPrefs() {
    const appEl = document.getElementById('app');
    const wsEl = document.getElementById('detailed-workspace');
    if (appEl) {
      appEl.classList.toggle('layout-summary-bottom', layoutPrefs.summaryPosition === 'bottom');
      appEl.classList.toggle('layout-edit-mode', !!layoutPrefs.layoutEditMode);
    }
    if (wsEl) {
      wsEl.classList.toggle('layout-inspector-left', layoutPrefs.inspectorSide === 'left');
      const w = Math.min(680, Math.max(260, Number(layoutPrefs.inspectorWidthPx) || 380));
      wsEl.style.setProperty('--inspector-w', `${w}px`);
    }
    const btnLayout = document.getElementById('btn-layout-menu');
    if (btnLayout) {
      btnLayout.classList.toggle('btn-primary', !!layoutPrefs.layoutEditMode);
      btnLayout.classList.toggle('btn-secondary', !layoutPrefs.layoutEditMode);
    }
  }

  function syncTiersFromLibrary(specificTierRefs, triggerBtn) {
    const lib = project.deviceLibrary || [];
    let updatedCount = 0;
    pushUndo();
    const applyOne = (colIdx, tierIdx) => {
      const col = project.columns[colIdx];
      const tier = col && col.tiers[tierIdx];
      if (!tier || !tier.templateId) return;
      const tpl = lib.find((x) => x.id === tier.templateId);
      if (!tpl) return;
      tier.category = tpl.category;
      tier.ratedCurrentA = Number(tpl.ratedCurrentA) || tier.ratedCurrentA;
      tier.ratedLossW = Number(tpl.ratedLossW) || 0;
      tier.fixedLossW = Number(tpl.fixedLossW) || 0;
      tier.lossModel = tpl.lossModel || tier.lossModel || 'quadratic';
      tier.heightMm = Number(tpl.defaultHeightMm) || tier.heightMm || 250;
      if (tpl.subComponents) {
        tier.subComponents = JSON.parse(JSON.stringify(tpl.subComponents));
      }
      if (tpl.sourceRef) tier.sourceRef = tpl.sourceRef;
      if (tpl.sourceUrl) tier.sourceUrl = tpl.sourceUrl;
      tier.src = tpl.src ? JSON.parse(JSON.stringify(tpl.src)) : null;
      if (tpl.manufacturer) tier.manufacturer = tpl.manufacturer;
      if (tpl.modelSeries) tier.modelSeries = tpl.modelSeries;
      updatedCount += 1;
    };

    if (Array.isArray(specificTierRefs) && specificTierRefs.length > 0) {
      specificTierRefs.forEach((ref) => applyOne(ref.colIndex, ref.tierIndex));
    } else {
      project.columns.forEach((col, cIdx) => {
        (col.tiers || []).forEach((_, tIdx) => applyOne(cIdx, tIdx));
      });
    }
    renderAll();
    if (triggerBtn) {
      const orig = triggerBtn.textContent;
      triggerBtn.textContent = updatedCount > 0 ? `✓ Synced ${updatedCount} items` : 'No matching templates';
      setTimeout(() => { triggerBtn.textContent = orig; }, 2200);
    }
    return updatedCount;
  }

  function resetDevicesToSuggestedDefaults(triggerBtn) {
    pushUndo();
    project.deviceLibrary = window.SGCatalog.DEFAULT_DEVICE_TEMPLATES.map((t) => window.SGCatalog.cloneTemplate(t));
    const lib = project.deviceLibrary;
    let updatedCount = 0;
    project.columns.forEach((col) => {
      (col.tiers || []).forEach((tier) => {
        if (!tier.templateId) return;
        const tpl = lib.find((x) => x.id === tier.templateId);
        if (!tpl) return;
        tier.category = tpl.category;
        tier.ratedCurrentA = Number(tpl.ratedCurrentA) || tier.ratedCurrentA;
        tier.ratedLossW = Number(tpl.ratedLossW) || 0;
        tier.fixedLossW = Number(tpl.fixedLossW) || 0;
        tier.lossModel = tpl.lossModel || 'quadratic';
        tier.heightMm = Number(tpl.defaultHeightMm) || 250;
        if (tpl.subComponents) {
          tier.subComponents = JSON.parse(JSON.stringify(tpl.subComponents));
        } else {
          delete tier.subComponents;
        }
        if (tpl.sourceRef) tier.sourceRef = tpl.sourceRef;
        if (tpl.sourceUrl) tier.sourceUrl = tpl.sourceUrl;
        tier.src = tpl.src ? JSON.parse(JSON.stringify(tpl.src)) : null;
        if (tpl.manufacturer) tier.manufacturer = tpl.manufacturer;
        if (tpl.modelSeries) tier.modelSeries = tpl.modelSeries;
        updatedCount += 1;
      });
    });
    renderAll();
    const liveBtn = triggerBtn && triggerBtn.id ? document.getElementById(triggerBtn.id) : triggerBtn;
    if (liveBtn) {
      const orig = liveBtn.textContent;
      liveBtn.textContent = `✓ Reset Library & ${updatedCount} items`;
      setTimeout(() => { liveBtn.textContent = orig; }, 2400);
    }
    return updatedCount;
  }

  function jumpToWarningTarget(target) {
    if (!target) return;
    multiSelection = null;
    if (project.uiMode === 'simple') {
      project.uiMode = 'detailed';
    }
    if (target.tab) {
      activeTab = target.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + activeTab));
    }
    if (target.type === 'mainBusbar') {
      selection = { type: 'mainBusbar' };
    } else if (target.type === 'column' && target.colIndex != null) {
      selection = { type: 'column', colIndex: target.colIndex };
    } else if (target.type === 'tier' && target.colIndex != null && target.tierIndex != null) {
      selection = { type: 'tier', colIndex: target.colIndex, tierIndex: target.tierIndex };
    }
    renderAll(true);

    // Open mobile inspector drawer if on narrow viewport
    const inspPanel = document.getElementById('inspector-panel');
    const inspBackdrop = document.getElementById('mobile-inspector-backdrop');
    if (window.innerWidth <= 960 && inspPanel && inspBackdrop) {
      inspPanel.classList.add('mobile-open');
      inspBackdrop.classList.add('active');
    }

    if (target.focusId) {
      requestAnimationFrame(() => {
        const el = document.getElementById(target.focusId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.focus();
          el.classList.remove('fix-pulse');
          void el.offsetWidth;
          el.classList.add('fix-pulse');
          setTimeout(() => el.classList.remove('fix-pulse'), 1800);
        }
      });
    }
  }

  // Zoom state per diagram
  let sldZoom = 1.0;
  let gaZoom = 1.0;

  // Undo history stack (stores JSON snapshots)
  const undoStack = [];
  const MAX_UNDO = 40;

  function pushUndo() {
    undoStack.push(JSON.stringify(project));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    updateUndoBtn();
  }

  function performUndo() {
    if (undoStack.length === 0) return;
    try {
      project = JSON.parse(undoStack.pop());
      selection = { type: 'mainBusbar' };
      updateUndoBtn();
      renderAll();
    } catch (e) {
      console.warn('Undo failed:', e);
    }
  }

  function updateUndoBtn() {
    const btn = document.getElementById('btn-undo');
    if (btn) {
      btn.disabled = undoStack.length === 0;
      btn.textContent = undoStack.length > 0 ? `↶ Undo (${undoStack.length})` : '↶ Undo';
    }
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Helper to create hover-documented labels effortlessly
  function lbl(text, helpKey) {
    if (!helpKey) return `<label>${esc(text)}</label>`;
    return `<label class="help-label" data-help="${esc(helpKey)}" tabindex="0">${esc(text)}</label>`;
  }

  function openExplain(key, ctx) {
    if (!lastEvalRes || !window.SGExplain) return;
    window.SGExplain.openModal(key, ctx || {}, project, lastEvalRes, (applyFn) => {
      pushUndo();
      if (typeof applyFn === 'function') applyFn();
      renderAll();
      return lastEvalRes;
    });
  }

  function renderAll(skipInspectorRebuild) {
    window.SGState.ensureExtras(project);
    window.SGState.saveProject(project);
    const allScenarios = window.SGPhysics.evaluateAllScenarios(project);
    const activeScObj = allScenarios.find((s) => s.id === project.activeScenario) || allScenarios[0];
    const evalRes = activeScObj.result;
    lastEvalRes = evalRes;

    const isSimple = project.uiMode === 'simple';
    const simpleWs = document.getElementById('simple-workspace');
    const detailedWs = document.getElementById('detailed-workspace');
    const summaryStrip = document.querySelector('.summary-strip');
    const btnSimple = document.getElementById('mode-btn-simple');
    const btnDetailed = document.getElementById('mode-btn-detailed');

    if (btnSimple && btnDetailed) {
      btnSimple.classList.toggle('active', isSimple);
      btnDetailed.classList.toggle('active', !isSimple);
    }
    if (simpleWs && detailedWs) {
      simpleWs.style.display = isSimple ? 'block' : 'none';
      detailedWs.style.display = isSimple ? 'none' : 'flex';
    }
    if (summaryStrip) {
      summaryStrip.style.display = isSimple ? 'none' : 'flex';
    }

    if (isSimple) {
      renderSimpleWorkspace();
      updateUndoBtn();
      return;
    }

    renderScenarioBar(allScenarios);
    renderKPIs(evalRes);
    renderSLDView(evalRes);
    renderGAView(evalRes);
    if (activeTab === 'schedules') renderSchedulesView(evalRes, allScenarios);
    if (activeTab === 'library') renderLibraryView();
    if (activeTab === 'config') renderConfigView();
    if (activeTab === 'room') renderRoomView(evalRes);
    if (activeTab === 'report') renderReportBuilderView(evalRes, allScenarios);
    if (!skipInspectorRebuild) renderInspector(evalRes);
    updateUndoBtn();
  }

  // --- Scenario Pills ---
  function renderScenarioBar(allScenarios) {
    const bar = document.getElementById('scenario-bar');
    bar.innerHTML =
      `<span class="scenario-label">Scenario:</span>` +
      allScenarios
        .map((sc) => {
          const isActive = sc.id === project.activeScenario;
          return `
            <button class="scenario-pill ${isActive ? 'active' : ''}" data-scenario="${sc.id}" title="${esc(sc.subtitle)}">
              <span>${esc(sc.label)}</span>
              <span class="sc-kw">${sc.result.totals.grandTotalKW.toFixed(2)} kW</span>
            </button>
          `;
        })
        .join('') +
      `<span class="toolbar-hint" style="margin-left:auto;">Hover any <b>label ?</b> for plain-English help · Drag components to move · Click any calculated value to analyse.</span>`;

    bar.querySelectorAll('.scenario-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        project.activeScenario = btn.dataset.scenario;
        renderAll();
      });
    });
  }

  // --- KPI Cards ---
  function renderKPIs(evalRes) {
    const t = evalRes.totals;
    const totalW = Math.max(0.001, t.grandTotalW);
    const busPct = ((t.totalBusbarW / totalW) * 100).toFixed(0);
    const devPct = ((t.totalDevicesW / totalW) * 100).toFixed(0);

    const grid = document.getElementById('kpi-grid');
    grid.innerHTML = `
      <div class="kpi-card hero explainable" data-explain="kpi.grandTotal" title="Click to inspect full kW heat loss breakdown">
        <span class="kpi-explain-cue">Analyse ↗</span>
        <span class="kpi-label">Total Switchgear Heat Loss</span>
        <span class="kpi-value">${t.grandTotalKW.toFixed(3)} kW</span>
        <span class="kpi-sub">${t.grandTotalW.toFixed(0)} W · ${Math.round(t.btuPerHr).toLocaleString()} BTU/hr</span>
      </div>
      <div class="kpi-card explainable" data-explain="kpi.busbars" title="Click to inspect busbar & joint I²R_AC breakdown">
        <span class="kpi-explain-cue">Analyse ↗</span>
        <span class="kpi-label">Busbar &amp; Joint Losses</span>
        <span class="kpi-value">${(t.totalBusbarW / 1000).toFixed(3)} kW</span>
        <span class="kpi-sub">${t.totalBusbarW.toFixed(0)} W (${busPct}%) · HBB ${t.totalHbbLossW.toFixed(0)}W / VBB ${t.totalVbbLossW.toFixed(0)}W</span>
      </div>
      <div class="kpi-card explainable" data-explain="kpi.devices" title="Click to inspect IEC TR 60890 device & starter loss breakdown">
        <span class="kpi-explain-cue">Analyse ↗</span>
        <span class="kpi-label">Devices &amp; Starters</span>
        <span class="kpi-value">${(t.totalDevicesW / 1000).toFixed(3)} kW</span>
        <span class="kpi-sub">${t.totalDevicesW.toFixed(0)} W (${devPct}%) · Starters/VSD ${t.totalStarterDevicesW.toFixed(0)}W</span>
      </div>
      <div class="kpi-card explainable" data-explain="kpi.incomer" title="Click to inspect incomer load summation & peak W/m">
        <span class="kpi-explain-cue">Analyse ↗</span>
        <span class="kpi-label">Incomer Load / Peak W/m</span>
        <span class="kpi-value">${Math.round(t.totalIncomerCurrentA)} A</span>
        <span class="kpi-sub">Max HBB: ${t.maxHbbWPerM.toFixed(1)} W/m · Max VBB: ${t.maxVbbWPerM.toFixed(1)} W/m</span>
      </div>
      <div class="kpi-card explainable" data-explain="kpi.hvac" title="Click to inspect HVAC cooling margin & IEC 60890 surface flux">
        <span class="kpi-explain-cue">Analyse ↗</span>
        <span class="kpi-label">HVAC Cooling (+${project.config.hvacSafetyMarginPct}%)</span>
        <span class="kpi-value">${t.recommendedCoolingKW.toFixed(2)} kW</span>
        <span class="kpi-sub">Flux: ${t.heatFluxWPerM2.toFixed(0)} W/m² (Ae ${t.effectiveAreaM2.toFixed(1)} m²)</span>
      </div>
    `;

    grid.querySelectorAll('[data-explain]').forEach((card) => {
      card.addEventListener('click', () => openExplain(card.dataset.explain));
    });

    const warnBar = document.getElementById('design-warnings-bar');
    if (warnBar) {
      const warns = evalRes.warnings || [];
      if (warns.length === 0) {
        warnBar.style.display = 'none';
        warnBar.innerHTML = '';
      } else {
        warnBar.style.display = 'flex';
        warnBar.innerHTML =
          `<strong style="color:var(--warm);">⚠️ Engineering Checks (${warns.length}):</strong>` +
          warns
            .map((w, idx) => {
              const txt = typeof w === 'string' ? w : w.text;
              const hasTarget = typeof w === 'object' && w && w.target;
              return `<button type="button" class="warn-chip ${hasTarget ? 'warn-chip-clickable' : ''}" data-warn-idx="${idx}" title="${hasTarget ? 'Click to jump directly to the input to fix this issue' : ''}">${esc(txt)}${hasTarget ? ' <span class="warn-fix-cue">Fix ↗</span>' : ''}</button>`;
            })
            .join('');
        warnBar.querySelectorAll('[data-warn-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const w = warns[Number(btn.dataset.warnIdx)];
            if (w && w.target) jumpToWarningTarget(w.target);
          });
        });
      }
    }
  }

  // --- Zoom & Pan Helpers (Cursor-Centered Mouse-Wheel Zoom + Drag Pan) ---
  function setZoom(which, newZoom, wheelEvent) {
    const clamped = Math.min(3.0, Math.max(0.35, Math.round(newZoom * 100) / 100));
    const oldZoom = which === 'sld' ? sldZoom : gaZoom;
    if (Math.abs(clamped - oldZoom) < 0.001) return;

    const container = document.getElementById(which === 'sld' ? 'sld-container' : 'ga-container');
    let anchorRatioX = null;
    let anchorRatioY = null;
    let mouseOffsetX = 0;
    let mouseOffsetY = 0;

    if (wheelEvent && container) {
      const rect = container.getBoundingClientRect();
      mouseOffsetX = wheelEvent.clientX - rect.left;
      mouseOffsetY = wheelEvent.clientY - rect.top;
      anchorRatioX = (container.scrollLeft + mouseOffsetX) / oldZoom;
      anchorRatioY = (container.scrollTop + mouseOffsetY) / oldZoom;
    }

    if (which === 'sld') {
      sldZoom = clamped;
      document.getElementById('sld-zoom-pct').textContent = Math.round(sldZoom * 100) + '%';
      applySvgZoom('sld-svg', sldZoom);
    } else {
      gaZoom = clamped;
      document.getElementById('ga-zoom-pct').textContent = Math.round(gaZoom * 100) + '%';
      applySvgZoom('ga-svg', gaZoom);
    }

    if (wheelEvent && container && anchorRatioX !== null) {
      container.scrollLeft = Math.max(0, anchorRatioX * clamped - mouseOffsetX);
      container.scrollTop = Math.max(0, anchorRatioY * clamped - mouseOffsetY);
    }
  }

  function applySvgZoom(svgId, z) {
    const svg = document.getElementById(svgId);
    if (!svg) return;
    const bw = Number(svg.dataset.baseWidth) || 960;
    const bh = Number(svg.dataset.baseHeight) || 560;
    svg.setAttribute('width', Math.round(bw * z));
    svg.setAttribute('height', Math.round(bh * z));
  }

  function fitZoom(which) {
    const container = document.getElementById(which === 'sld' ? 'sld-container' : 'ga-container');
    const svg = document.getElementById(which === 'sld' ? 'sld-svg' : 'ga-svg');
    if (!container || !svg) return;
    const bw = Number(svg.dataset.baseWidth) || 960;
    const bh = Number(svg.dataset.baseHeight) || 560;
    const availW = Math.max(300, container.clientWidth - 28);
    const availH = Math.max(250, container.clientHeight - 28);
    const z = Math.min(availW / bw, availH / bh, 1.5);
    setZoom(which, z);
    container.scrollLeft = 0;
    container.scrollTop = 0;
  }

  function bindCanvasPanAndZoom(containerId, which) {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Direct mouse-wheel zoom centered on cursor (no Ctrl key required)
    container.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const cur = which === 'sld' ? sldZoom : gaZoom;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        setZoom(which, cur * factor, e);
      },
      { passive: false }
    );

    // Click-and-drag pan on empty canvas background OR middle-mouse drag anywhere
    let isPanning = false;
    let panStartX = 0;
    let panStartY = 0;
    let panScrollL = 0;
    let panScrollT = 0;

    container.addEventListener('pointerdown', (e) => {
      const isMiddle = e.button === 1;
      const isInteractive = e.target.closest(
        '[data-drag-tier], [data-drag-col], [data-quick-del-tier], [data-quick-del-col], [data-select-type], [data-action], [data-explain], button, input, select'
      );
      if (!isMiddle && (e.button !== 0 || isInteractive)) return;

      e.preventDefault();
      isPanning = true;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panScrollL = container.scrollLeft;
      panScrollT = container.scrollTop;
      container.classList.add('is-panning');
      try { container.setPointerCapture(e.pointerId); } catch (_) {}
    });

    container.addEventListener('pointermove', (e) => {
      if (!isPanning) return;
      container.scrollLeft = panScrollL - (e.clientX - panStartX);
      container.scrollTop = panScrollT - (e.clientY - panStartY);
    });

    const endPan = (e) => {
      if (!isPanning) return;
      isPanning = false;
      container.classList.remove('is-panning');
      try { container.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    container.addEventListener('pointerup', endPan);
    container.addEventListener('pointercancel', endPan);

    // Double-click empty canvas background to fit diagram cleanly
    container.addEventListener('dblclick', (e) => {
      const isInteractive = e.target.closest('[data-select-type], [data-action], [data-quick-del-tier], [data-quick-del-col]');
      if (!isInteractive) fitZoom(which);
    });

    // Touch pinch-to-zoom on mobile / tablets
    let pinchDist = 0;
    let pinchStartZoom = 1;
    container.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          pinchDist = Math.hypot(dx, dy);
          pinchStartZoom = which === 'sld' ? sldZoom : gaZoom;
        }
      },
      { passive: true }
    );
    container.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 2 && pinchDist > 10) {
          e.preventDefault();
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          setZoom(which, pinchStartZoom * (dist / pinchDist));
        }
      },
      { passive: false }
    );
  }

  // --- SLD & GA Views ---
  function applyMultiSelectionVisuals(container) {
    if (!multiSelection || !multiSelection.items || multiSelection.items.length < 2) return;
    if (multiSelection.type === 'tiers') {
      multiSelection.items.forEach(({ colIndex, tierIndex }) => {
        const el = container.querySelector(`[data-select-type="tier"][data-col-index="${colIndex}"][data-tier-index="${tierIndex}"]`);
        if (el) el.classList.add('multi-selected-el');
      });
    } else if (multiSelection.type === 'columns') {
      multiSelection.items.forEach((colIndex) => {
        const el = container.querySelector(`[data-select-type="column"][data-col-index="${colIndex}"]`);
        if (el) el.classList.add('multi-selected-el');
      });
    }
  }

  function renderSLDView(evalRes) {
    const container = document.getElementById('sld-container');
    container.innerHTML = window.SGSLD.renderSLD(project, evalRes, selection, sldZoom);
    document.getElementById('sld-zoom-pct').textContent = Math.round(sldZoom * 100) + '%';
    applyMultiSelectionVisuals(container);
    bindDiagramEvents(container);
  }

  function renderGAView(evalRes) {
    const container = document.getElementById('ga-container');
    container.innerHTML = window.SGGA.renderGA(project, evalRes, selection, gaOptions, gaZoom);
    document.getElementById('ga-zoom-pct').textContent = Math.round(gaZoom * 100) + '%';
    applyMultiSelectionVisuals(container);
    bindDiagramEvents(container);
  }

  // --- Floating Drag Ghost & Drop Line ---
  let dragGhostEl = null;
  let dropLineEl = null;

  function ensureDragOverlays() {
    if (!dragGhostEl) {
      dragGhostEl = document.createElement('div');
      dragGhostEl.className = 'drag-ghost';
      document.body.appendChild(dragGhostEl);
    }
    if (!dropLineEl) {
      dropLineEl = document.createElement('div');
      dropLineEl.className = 'drop-insert-line';
      document.body.appendChild(dropLineEl);
    }
  }

  function bindDiagramEvents(container) {
    ensureDragOverlays();

    // 1. One-click Quick Delete buttons (stop propagation so they don't select or drag)
    container.querySelectorAll('[data-quick-del-tier]').forEach((el) => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const [cIdx, tIdx] = el.dataset.quickDelTier.split(':').map(Number);
        const col = project.columns[cIdx];
        if (!col || !col.tiers[tIdx]) return;
        pushUndo();
        col.tiers.splice(tIdx, 1);
        selection = { type: 'column', colIndex: cIdx };
        renderAll();
      });
    });

    container.querySelectorAll('[data-quick-del-col]').forEach((el) => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const cIdx = Number(el.dataset.quickDelCol);
        if (project.columns.length <= 1) return;
        pushUndo();
        project.columns.splice(cIdx, 1);
        selection = { type: 'mainBusbar' };
        renderAll();
      });
    });

    // 2. Quick-Add Actions
    container.querySelectorAll('[data-action="add-tier"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        addTierToColumn(Number(el.dataset.colIndex), 'dol-22kw');
      });
    });

    container.querySelectorAll('[data-action="add-spare"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        addTierToColumn(Number(el.dataset.colIndex), 'spare-space');
      });
    });

    container.querySelectorAll('[data-action="add-interconn-tier"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        addTierToColumn(Number(el.dataset.colIndex), 'interconn-1250');
      });
    });

    container.querySelectorAll('[data-action="add-column"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        addNewColumn('feeders');
      });
    });

    // 3. Pointer Drag-and-Drop (Tiers & Columns) + Click-to-Select + Canvas Pan
    container.onpointerdown = (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('[data-quick-del-tier], [data-quick-del-col], [data-action]')) return;

      const dragTierEl = e.target.closest('[data-drag-tier]');
      const dragColEl = !dragTierEl ? e.target.closest('[data-drag-col]') : null;
      const selectEl = e.target.closest('[data-select-type]');

      // Background Pan
      if (!dragTierEl && !dragColEl && !selectEl) {
        const startX = e.clientX;
        const startY = e.clientY;
        const startScrollL = container.scrollLeft;
        const startScrollT = container.scrollTop;
        container.classList.add('panning');

        const onMovePan = (me) => {
          container.scrollLeft = startScrollL - (me.clientX - startX);
          container.scrollTop = startScrollT - (me.clientY - startY);
        };
        const onUpPan = () => {
          container.classList.remove('panning');
          window.removeEventListener('pointermove', onMovePan);
          window.removeEventListener('pointerup', onUpPan);
        };
        window.addEventListener('pointermove', onMovePan);
        window.addEventListener('pointerup', onUpPan);
        return;
      }

      // Click-only non-draggable elements (e.g. Main Busbar)
      if (!dragTierEl && !dragColEl) {
        if (selectEl) handleSelectElement(selectEl);
        return;
      }

      // Draggable Tier or Column (prevent native text selection so click-hold-drag is rock-solid)
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      let isDragging = false;
      let dropTarget = null;
      const sourceDragEl = dragTierEl || dragColEl;

      let dragInfo = null;
      if (dragTierEl) {
        const [cIdx, tIdx] = dragTierEl.dataset.dragTier.split(':').map(Number);
        const tierObj = project.columns[cIdx] && project.columns[cIdx].tiers[tIdx];
        if (!tierObj) return;
        dragInfo = { kind: 'tier', fromCol: cIdx, fromTier: tIdx, label: `Moving ${tierObj.tag} (${tierObj.category})` };
      } else if (dragColEl) {
        const cIdx = Number(dragColEl.dataset.dragCol);
        const colObj = project.columns[cIdx];
        if (!colObj) return;
        dragInfo = { kind: 'column', fromCol: cIdx, label: `Moving Column: ${colObj.name}` };
      }

      const clearHighlights = () => {
        container.querySelectorAll('.drop-hover').forEach((n) => n.classList.remove('drop-hover'));
        dropLineEl.classList.remove('active', 'vertical');
        dropLineEl.style.height = '';
        dropLineEl.style.width = '';
      };

      const onMove = (me) => {
        const dx = me.clientX - startX;
        const dy = me.clientY - startY;
        if (!isDragging && Math.hypot(dx, dy) > 5) {
          isDragging = true;
          dragGhostEl.textContent = dragInfo.label;
          dragGhostEl.classList.add('active');
          if (sourceDragEl) sourceDragEl.style.opacity = '0.45';
        }
        if (!isDragging) return;

        dragGhostEl.style.left = `${me.clientX}px`;
        dragGhostEl.style.top = `${me.clientY}px`;
        clearHighlights();

        const under = document.elementFromPoint(me.clientX, me.clientY);
        if (!under) {
          dropTarget = null;
          return;
        }

        const tierHit = under.closest('[data-drop-tier]');
        const colZoneHit = under.closest('[data-drop-col]');
        if (!tierHit && !colZoneHit) {
          dropTarget = null;
          return;
        }

        const targetColIdx = tierHit
          ? Number(tierHit.dataset.dropTier.split(':')[0])
          : Number(colZoneHit.dataset.dropCol);
        const colZone = container.querySelector(`[data-drop-col="${targetColIdx}"]`);
        if (colZone) colZone.classList.add('drop-hover');

        if (dragInfo.kind === 'column') {
          dropTarget = { kind: 'column', toCol: targetColIdx };
          if (colZone) {
            const cr = colZone.getBoundingClientRect();
            const isRight = targetColIdx > dragInfo.fromCol;
            dropLineEl.classList.add('active', 'vertical');
            dropLineEl.style.left = `${Math.round(isRight ? cr.right - 2 : cr.left - 2)}px`;
            dropLineEl.style.top = `${Math.round(cr.top)}px`;
            dropLineEl.style.height = `${Math.round(cr.height)}px`;
            dropLineEl.style.width = '4px';
          }
        } else if (tierHit) {
          const [tc, tt] = tierHit.dataset.dropTier.split(':').map(Number);
          const r = tierHit.getBoundingClientRect();
          const insertAfter = me.clientY > r.top + r.height / 2;
          dropTarget = { kind: 'tier', toCol: tc, toIndex: insertAfter ? tt + 1 : tt };
          dropLineEl.style.left = `${Math.round(r.left)}px`;
          dropLineEl.style.width = `${Math.round(r.width)}px`;
          dropLineEl.style.height = '3px';
          dropLineEl.style.top = `${Math.round(insertAfter ? r.bottom + 2 : r.top - 2)}px`;
          dropLineEl.classList.add('active');
        } else {
          const targetCol = project.columns[targetColIdx];
          dropTarget = { kind: 'tier', toCol: targetColIdx, toIndex: targetCol ? targetCol.tiers.length : 0 };
        }
      };

      const onUp = (upEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        dragGhostEl.classList.remove('active');
        if (sourceDragEl) sourceDragEl.style.opacity = '';
        clearHighlights();

        if (!isDragging) {
          if (selectEl) handleSelectElement(selectEl, upEvent);
          return;
        }

        if (!dropTarget) return;

        if (dragInfo.kind === 'column' && dropTarget.kind === 'column') {
          if (dragInfo.fromCol !== dropTarget.toCol) {
            pushUndo();
            const [movedCol] = project.columns.splice(dragInfo.fromCol, 1);
            project.columns.splice(dropTarget.toCol, 0, movedCol);
            selection = { type: 'column', colIndex: dropTarget.toCol };
            renderAll();
          }
        } else if (dragInfo.kind === 'tier' && dropTarget.kind === 'tier') {
          const srcCol = project.columns[dragInfo.fromCol];
          const dstCol = project.columns[dropTarget.toCol];
          if (!srcCol || !dstCol) return;

          let insertIdx = dropTarget.toIndex;
          if (dragInfo.fromCol === dropTarget.toCol) {
            if (insertIdx === dragInfo.fromTier || insertIdx === dragInfo.fromTier + 1) return;
            if (insertIdx > dragInfo.fromTier) insertIdx -= 1;
          }

          pushUndo();
          const [movedTier] = srcCol.tiers.splice(dragInfo.fromTier, 1);
          // Ensure destination column has a vertical busbar spec if it didn't have one
          if (!dstCol.verticalBusbar && (movedTier.role === 'feeder' || movedTier.role === 'interconnector')) {
            dstCol.verticalBusbar = JSON.parse(JSON.stringify(project.defaultVerticalBusbar));
          }
          dstCol.tiers.splice(insertIdx, 0, movedTier);
          selection = { type: 'tier', colIndex: dropTarget.toCol, tierIndex: insertIdx };
          renderAll();
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };
  }

  function handleSelectElement(el, evt) {
    const type = el.dataset.selectType;
    const isCtrl = !!(evt && (evt.ctrlKey || evt.metaKey));

    if (isCtrl && (type === 'tier' || type === 'column')) {
      if (type === 'tier') {
        const cIdx = Number(el.dataset.colIndex);
        const tIdx = Number(el.dataset.tierIndex);
        if (!multiSelection || multiSelection.type !== 'tiers') {
          const seed = [];
          if (selection && selection.type === 'tier') {
            seed.push({ colIndex: selection.colIndex, tierIndex: selection.tierIndex });
          }
          multiSelection = { type: 'tiers', items: seed };
        }
        const existsIdx = multiSelection.items.findIndex((x) => x.colIndex === cIdx && x.tierIndex === tIdx);
        if (existsIdx >= 0) {
          multiSelection.items.splice(existsIdx, 1);
        } else {
          multiSelection.items.push({ colIndex: cIdx, tierIndex: tIdx });
        }
        if (multiSelection.items.length === 1) {
          selection = { type: 'tier', colIndex: multiSelection.items[0].colIndex, tierIndex: multiSelection.items[0].tierIndex };
          multiSelection = null;
        } else if (multiSelection.items.length === 0) {
          multiSelection = null;
        } else {
          selection = { type: 'tier', colIndex: cIdx, tierIndex: tIdx };
        }
      } else if (type === 'column') {
        const cIdx = Number(el.dataset.colIndex);
        if (!multiSelection || multiSelection.type !== 'columns') {
          const seed = [];
          if (selection && selection.type === 'column') seed.push(selection.colIndex);
          multiSelection = { type: 'columns', items: seed };
        }
        const existsIdx = multiSelection.items.indexOf(cIdx);
        if (existsIdx >= 0) {
          multiSelection.items.splice(existsIdx, 1);
        } else {
          multiSelection.items.push(cIdx);
        }
        if (multiSelection.items.length === 1) {
          selection = { type: 'column', colIndex: multiSelection.items[0] };
          multiSelection = null;
        } else if (multiSelection.items.length === 0) {
          multiSelection = null;
        } else {
          selection = { type: 'column', colIndex: cIdx };
        }
      }
      renderAll(true);
      return;
    }

    multiSelection = null;
    if (type === 'mainBusbar') {
      selection = { type: 'mainBusbar' };
    } else if (type === 'column') {
      selection = { type: 'column', colIndex: Number(el.dataset.colIndex) };
    } else if (type === 'tier') {
      selection = {
        type: 'tier',
        colIndex: Number(el.dataset.colIndex),
        tierIndex: Number(el.dataset.tierIndex),
      };
    }
    renderAll();
  }

  function getSortedDeviceCategories() {
    const sorted = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary);
    return Array.from(new Set(sorted.map((t) => t.category || 'Other')));
  }

  function getFrameSizesForType(typeFilter) {
    const sorted = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary || []);
    const filtered = typeFilter && typeFilter !== 'ALL'
      ? sorted.filter((t) => (t.category || 'Other') === typeFilter)
      : sorted;
    const seen = new Set();
    const frames = [];
    filtered.forEach((t) => {
      const f = t.frameSize || t.modelSeries || 'Standard';
      if (!seen.has(f)) {
        seen.add(f);
        frames.push(f);
      }
    });
    return frames;
  }

  function renderFrameSizeOptions(typeFilter, selectedFrame) {
    const frames = getFrameSizesForType(typeFilter);
    let html = `<option value="ALL" ${!selectedFrame || selectedFrame === 'ALL' ? 'selected' : ''}>All Frames (${frames.length})</option>`;
    frames.forEach((f) => {
      html += `<option value="${esc(f)}" ${selectedFrame === f ? 'selected' : ''}>${esc(f)}</option>`;
    });
    return html;
  }

  function renderFilteredTemplateOptions(typeFilter, selectedId, includeKeepCustom, frameFilter) {
    const sorted = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary || []);
    let filtered = typeFilter && typeFilter !== 'ALL'
      ? sorted.filter((t) => (t.category || 'Other') === typeFilter)
      : sorted;
    if (frameFilter && frameFilter !== 'ALL') {
      filtered = filtered.filter((t) => (t.frameSize || t.modelSeries || 'Standard') === frameFilter);
    }
    const groups = new Map();
    filtered.forEach((t) => {
      const grpKey = typeFilter && typeFilter !== 'ALL'
        ? `${t.manufacturer || 'Generic IEC'}${t.modelSeries ? ' — ' + t.modelSeries : ''}`
        : `${t.category || 'Other'} — ${t.manufacturer || 'Generic IEC'}${t.modelSeries ? ' (' + t.modelSeries + ')' : ''}`;
      if (!groups.has(grpKey)) groups.set(grpKey, []);
      groups.get(grpKey).push(t);
    });
    let html = includeKeepCustom ? '<option value="">— Select Rating / Model to Apply —</option>' : '';
    if (groups.size <= 1) {
      filtered.forEach((t) => {
        html += `<option value="${esc(t.id)}" ${selectedId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`;
      });
    } else {
      groups.forEach((items, label) => {
        html += `<optgroup label="${esc(label)}">`;
        items.forEach((t) => {
          html += `<option value="${esc(t.id)}" ${selectedId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`;
        });
        html += `</optgroup>`;
      });
    }
    return html;
  }

  function addTierToColumn(colIndex, templateId) {
    const col = project.columns[colIndex];
    if (!col) return;
    pushUndo();
    const nextNum = col.tiers.length + 1;
    const isSpare = templateId === 'spare-space';
    const isPlaceholder = templateId === 'placeholder-bay';
    const isAux = templateId === 'aux-chamber';
    const isInterconn = String(templateId || '').startsWith('interconn-');
    const defaultTag = isSpare
      ? `SP-${colIndex + 1}0${nextNum}`
      : isPlaceholder
      ? `PH-${colIndex + 1}0${nextNum}`
      : isAux
      ? `AUX-${colIndex + 1}0${nextNum}`
      : isInterconn
      ? `IC-AB`
      : `F-${colIndex + 1}0${nextNum}`;
    const newTier = window.SGState.makeTierFromTemplate(
      templateId || 'mccb-250',
      { tag: defaultTag },
      project.deviceLibrary
    );
    if (!col.verticalBusbar && (newTier.role === 'feeder' || newTier.role === 'interconnector')) {
      col.verticalBusbar = newTier.role === 'interconnector'
        ? Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' })
        : JSON.parse(JSON.stringify(project.defaultVerticalBusbar));
    }
    col.tiers.push(newTier);
    selection = { type: 'tier', colIndex, tierIndex: col.tiers.length - 1 };
    renderAll();
  }

  function relocateInterconnector(colIdx, tierIdx, mode) {
    const srcCol = project.columns[colIdx];
    const tier = srcCol && srcCol.tiers[tierIdx];
    if (!tier) return;
    const incColIdx = project.columns.findIndex((c) => c.tiers.some((t) => t.role === 'incomer'));
    pushUndo();

    if (mode === 'stack_incomer') {
      if (incColIdx < 0 || incColIdx === colIdx) return;
      const [moved] = srcCol.tiers.splice(tierIdx, 1);
      const targetCol = project.columns[incColIdx];
      if (!targetCol.verticalBusbar) {
        targetCol.verticalBusbar = Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' });
      }
      targetCol.tiers.push(moved);
      let newIncIdx = incColIdx;
      if (srcCol.tiers.length === 0 && project.columns.length > 1) {
        project.columns.splice(colIdx, 1);
        if (colIdx < incColIdx) newIncIdx -= 1;
      }
      selection = { type: 'tier', colIndex: newIncIdx, tierIndex: targetCol.tiers.length - 1 };
      renderAll();
      return;
    }

    // Move to dedicated column on LEFT (other side) or RIGHT of the Incomer
    const isOwnCol = srcCol.tiers.length === 1;
    let movingCol;
    let removedSrcColAt = -1;
    if (isOwnCol) {
      [movingCol] = project.columns.splice(colIdx, 1);
      removedSrcColAt = colIdx;
    } else {
      const [moved] = srcCol.tiers.splice(tierIdx, 1);
      movingCol = {
        id: window.SGState.uid('col'),
        name: `COL Interconnector`,
        widthMm: 800,
        verticalBusbar: Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' }),
        tiers: [moved],
      };
    }

    let curIncIdx = project.columns.findIndex((c) => c.tiers.some((t) => t.role === 'incomer'));
    if (curIncIdx < 0) curIncIdx = 0;
    const insertAt = mode === 'left_of_incomer' ? curIncIdx : project.columns.length;
    project.columns.splice(insertAt, 0, movingCol);
    selection = { type: 'tier', colIndex: insertAt, tierIndex: 0 };
    renderAll();
  }

  function addNewColumn(kind) {
    pushUndo();
    const num = project.columns.length + 1;
    const titleSuffix =
      kind === 'incomer'
        ? 'Incomer'
        : kind === 'coupler'
        ? 'Bus Coupler'
        : kind === 'interconnector'
        ? 'Interconnector'
        : kind === 'spare'
        ? 'Spare / Future Bay'
        : 'MCC / Feeders';

    const col = {
      id: window.SGState.uid('col'),
      name: `COL-0${num} ${titleSuffix}`,
      widthMm: kind === 'spare' ? 600 : 800,
      verticalBusbar: kind === 'incomer' || kind === 'coupler' ? null : JSON.parse(JSON.stringify(project.defaultVerticalBusbar)),
      tiers: [],
    };
    if (kind === 'incomer') {
      col.tiers.push(window.SGState.makeTierFromTemplate('acb-2500', { tag: `INC-${num}`, role: 'incomer' }, project.deviceLibrary));
    } else if (kind === 'coupler') {
      col.tiers.push(window.SGState.makeTierFromTemplate('coupler-2500', { tag: `BC-${num}`, role: 'bus_coupler', couplerState: 'open' }, project.deviceLibrary));
    } else if (kind === 'interconnector') {
      col.verticalBusbar = Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' });
      col.tiers.push(window.SGState.makeTierFromTemplate('interconn-1250', { tag: `IC-${num}`, role: 'interconnector' }, project.deviceLibrary));
    } else if (kind === 'spare') {
      col.tiers.push(window.SGState.makeTierFromTemplate('spare-space', { tag: `SP-${num}01`, heightMm: 500 }, project.deviceLibrary));
      col.tiers.push(window.SGState.makeTierFromTemplate('placeholder-bay', { tag: `PH-${num}02`, heightMm: 500 }, project.deviceLibrary));
    } else {
      col.tiers.push(window.SGState.makeTierFromTemplate('dol-22kw', { tag: `M-${num}01` }, project.deviceLibrary));
      col.tiers.push(window.SGState.makeTierFromTemplate('mccb-250', { tag: `F-${num}02`, operatingCurrentA: 150 }, project.deviceLibrary));
    }
    project.columns.push(col);
    selection = { type: 'column', colIndex: project.columns.length - 1 };
    renderAll();
  }

  // --- Multi-Select Bulk Editor Inspector (Ctrl+Click multiple compartments or columns) ---
  function renderMultiSelectInspector(bodyEl, titleEl, badgeEl) {
    const isTiers = multiSelection.type === 'tiers';
    const count = multiSelection.items.length;
    titleEl.textContent = isTiers ? `${count} Compartments Selected` : `${count} Columns Selected`;
    badgeEl.textContent = 'Bulk Edit';

    if (isTiers) {
      const selectedList = multiSelection.items
        .map(({ colIndex, tierIndex }) => {
          const col = project.columns[colIndex];
          const tr = col && col.tiers[tierIndex];
          return tr ? `${col.name}: ${tr.tag}` : null;
        })
        .filter(Boolean);

      bodyEl.innerHTML = `
        <div class="insp-section">
          <div class="insp-section-title">Selected Compartments (Ctrl+Click to toggle)</div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;">
            ${selectedList.map((s) => `<span class="pill-badge">${esc(s)}</span>`).join('')}
          </div>
          <div class="action-row">
            <button id="ms-sync-lib" class="btn btn-sm btn-primary">🔄 Sync Selected from Library</button>
            <button id="ms-clear" class="btn btn-sm btn-secondary">Clear Multi-Select</button>
          </div>
        </div>

        <div class="insp-section">
          <div class="insp-section-title">Bulk Update Properties (Leave blank to keep existing)</div>
          <div class="form-grid">
            <div class="field">
              <label>Compartment Height (mm)</label>
              <input type="number" id="ms-height" placeholder="e.g. 250" min="100" max="1800" step="25" />
            </div>
            <div class="field">
              <label>Status</label>
              <select id="ms-status">
                <option value="">— No change —</option>
                <option value="active">Active</option>
                <option value="future">Future</option>
                <option value="standby">Standby</option>
              </select>
            </div>
            <div class="field">
              <label>Phases / Poles</label>
              <select id="ms-phases">
                <option value="">— No change —</option>
                <option value="3P">3-Phase (3P)</option>
                <option value="2P">Double Pole (2P)</option>
                <option value="1P">Single Phase (1P)</option>
              </select>
            </div>
            <div class="field">
              <label>Load Factor / Load %</label>
              <input type="number" id="ms-load-pct" placeholder="e.g. 75" min="0" max="125" step="5" />
            </div>
            <div class="field">
              <label>Operating Current (A)</label>
              <input type="number" id="ms-amps" placeholder="e.g. 100" min="0" max="4000" step="5" />
            </div>
            <div class="field">
              <label>Power Factor (PF)</label>
              <input type="number" id="ms-pf" placeholder="e.g. 0.85" min="0.4" max="1.0" step="0.01" />
            </div>
          </div>
          <div class="field" style="margin-top:8px;">
            <label>Apply Device / Fuse Template to All Selected</label>
            <select id="ms-tpl">
              <option value="">— Keep existing devices —</option>
              ${renderFilteredTemplateOptions('ALL', '', false, 'ALL')}
            </select>
          </div>
          <div class="action-row" style="margin-top:10px;">
            <button id="ms-apply-tiers" class="btn btn-sm btn-primary">✓ Apply to ${count} Compartments</button>
            <button id="ms-delete-tiers" class="btn btn-sm btn-danger">🗑 Delete ${count}</button>
          </div>
        </div>
      `;

      document.getElementById('ms-clear').addEventListener('click', () => {
        multiSelection = null;
        renderAll(true);
      });
      document.getElementById('ms-sync-lib').addEventListener('click', (e) => {
        syncTiersFromLibrary(multiSelection.items, e.currentTarget);
      });
      document.getElementById('ms-apply-tiers').addEventListener('click', () => {
        const hVal = document.getElementById('ms-height').value;
        const stVal = document.getElementById('ms-status').value;
        const phVal = document.getElementById('ms-phases').value;
        const lpVal = document.getElementById('ms-load-pct').value;
        const aVal = document.getElementById('ms-amps').value;
        const pfVal = document.getElementById('ms-pf').value;
        const tplVal = document.getElementById('ms-tpl').value;
        pushUndo();
        multiSelection.items.forEach(({ colIndex, tierIndex }) => {
          const col = project.columns[colIndex];
          const tr = col && col.tiers[tierIndex];
          if (!tr) return;
          if (tplVal) {
            const tpl = (project.deviceLibrary || []).find((x) => x.id === tplVal);
            if (tpl) {
              tr.templateId = tpl.id;
              tr.category = tpl.category;
              tr.description = tpl.name;
              tr.ratedCurrentA = Number(tpl.ratedCurrentA) || tr.ratedCurrentA;
              tr.ratedLossW = Number(tpl.ratedLossW) || 0;
              tr.fixedLossW = Number(tpl.fixedLossW) || 0;
              tr.lossModel = tpl.lossModel || 'quadratic';
              tr.heightMm = Number(tpl.defaultHeightMm) || tr.heightMm;
              if (tpl.subComponents) tr.subComponents = JSON.parse(JSON.stringify(tpl.subComponents));
              tr.src = tpl.src ? JSON.parse(JSON.stringify(tpl.src)) : null;
            }
          }
          if (hVal !== '') tr.heightMm = Math.max(100, Number(hVal) || tr.heightMm);
          if (stVal) tr.status = stVal;
          if (phVal) tr.phases = phVal;
          if (lpVal !== '') {
            // Load % applies to the canonical load model the physics engine reads:
            // kW mode -> load factor on motor FLC; Amps mode -> % of device rating.
            const pct = Math.max(0, Number(lpVal) || 0);
            if (tr.loadInputMode === 'kw') {
              tr.loadFactor = pct / 100;
            } else {
              tr.loadInputMode = 'amps';
              tr.operatingCurrentA = Math.round((Number(tr.ratedCurrentA) || 0) * pct) / 100;
              tr.loadFactor = 1.0;
            }
          }
          if (aVal !== '') {
            tr.loadInputMode = 'amps';
            tr.operatingCurrentA = Math.max(0, Number(aVal) || 0);
            tr.loadFactor = 1.0;
          }
          if (pfVal !== '') tr.powerFactor = Math.min(1, Math.max(0.4, Number(pfVal) || 0.85));
        });
        renderAll();
      });
      document.getElementById('ms-delete-tiers').addEventListener('click', () => {
        pushUndo();
        // Sort descending by colIndex, tierIndex so splices never shift remaining indices
        const sorted = [...multiSelection.items].sort((a, b) => (b.colIndex - a.colIndex) || (b.tierIndex - a.tierIndex));
        sorted.forEach(({ colIndex, tierIndex }) => {
          const col = project.columns[colIndex];
          if (col && col.tiers[tierIndex]) col.tiers.splice(tierIndex, 1);
        });
        multiSelection = null;
        selection = { type: 'mainBusbar' };
        renderAll();
      });
      return;
    }

    // Multiple Columns Selected
    const colNames = multiSelection.items.map((cIdx) => (project.columns[cIdx] ? project.columns[cIdx].name : null)).filter(Boolean);
    bodyEl.innerHTML = `
      <div class="insp-section">
        <div class="insp-section-title">Selected Columns (Ctrl+Click to toggle)</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;">
          ${colNames.map((s) => `<span class="pill-badge">${esc(s)}</span>`).join('')}
        </div>
        <button id="ms-clear-col" class="btn btn-sm btn-secondary">Clear Multi-Select</button>
      </div>
      <div class="insp-section">
        <div class="insp-section-title">Bulk Update Column Properties</div>
        <div class="form-grid">
          <div class="field">
            <label>Column Width (mm)</label>
            <input type="number" id="ms-col-width" placeholder="e.g. 800" min="400" max="1600" step="50" />
          </div>
          <div class="field">
            <label>VBB Rating (A)</label>
            <input type="number" id="ms-vbb-rating" placeholder="e.g. 800" min="250" max="4000" step="50" />
          </div>
          <div class="field">
            <label>VBB Operating Temp (°C)</label>
            <input type="number" id="ms-vbb-temp" placeholder="e.g. 70" min="30" max="110" step="5" />
          </div>
          <div class="field">
            <label>VBB AC Factor (S)</label>
            <input type="number" id="ms-vbb-s" placeholder="e.g. 1.20" min="1.0" max="2.0" step="0.05" />
          </div>
        </div>
        <div class="action-row" style="margin-top:10px;">
          <button id="ms-apply-cols" class="btn btn-sm btn-primary">✓ Apply to ${count} Columns</button>
          <button id="ms-autofit-cols" class="btn btn-sm btn-secondary">↕ Auto-Fit Heights</button>
        </div>
      </div>
    `;
    document.getElementById('ms-clear-col').addEventListener('click', () => {
      multiSelection = null;
      renderAll(true);
    });
    document.getElementById('ms-apply-cols').addEventListener('click', () => {
      const wVal = document.getElementById('ms-col-width').value;
      const rVal = document.getElementById('ms-vbb-rating').value;
      const tVal = document.getElementById('ms-vbb-temp').value;
      const sVal = document.getElementById('ms-vbb-s').value;
      pushUndo();
      multiSelection.items.forEach((cIdx) => {
        const col = project.columns[cIdx];
        if (!col) return;
        if (wVal !== '') col.widthMm = Math.max(400, Number(wVal) || col.widthMm);
        if (col.verticalBusbar) {
          if (rVal !== '') col.verticalBusbar.ratedCurrentA = Math.max(100, Number(rVal) || col.verticalBusbar.ratedCurrentA);
          if (tVal !== '') col.verticalBusbar.operatingTempC = Math.max(25, Number(tVal) || 70);
          if (sVal !== '') col.verticalBusbar.manualSFactor = Math.max(1.0, Number(sVal) || 1.2);
        }
      });
      renderAll();
    });
    document.getElementById('ms-autofit-cols').addEventListener('click', () => {
      const usableH = Math.max(800, Number(project.config.panelHeightMm || 2200) - Number(project.config.hbbChamberHeightMm || 350) - 100); // matches physics usable cubicle zone (100 mm base plinth)
      pushUndo();
      multiSelection.items.forEach((cIdx) => {
        const col = project.columns[cIdx];
        if (!col || !col.tiers.length) return;
        const sumH = col.tiers.reduce((s, tr) => s + (Number(tr.heightMm) || 250), 0);
        if (sumH > usableH) {
          const scale = usableH / sumH;
          col.tiers.forEach((tr) => { tr.heightMm = Math.max(120, Math.floor((Number(tr.heightMm) || 250) * scale)); });
        }
      });
      renderAll();
    });
  }

  // --- Right Context Inspector ---
  function renderInspector(evalRes) {
    const titleEl = document.getElementById('inspector-title');
    const badgeEl = document.getElementById('inspector-badge');
    const bodyEl = document.getElementById('inspector-body');

    if (multiSelection && multiSelection.items && multiSelection.items.length >= 2) {
      return renderMultiSelectInspector(bodyEl, titleEl, badgeEl);
    }

    if (selection.type === 'mainBusbar') {
      titleEl.textContent = 'Main Horizontal Busbar';
      badgeEl.textContent = 'HBB Physics';
      renderBusbarInspector(bodyEl, project.mainBusbar, evalRes.hbbRes, evalRes.hbbRatedWPerM, true, -1);
    } else if (selection.type === 'column') {
      const col = project.columns[selection.colIndex];
      const cr = evalRes.columns[selection.colIndex];
      if (!col || !cr) {
        selection = { type: 'mainBusbar' };
        return renderInspector(evalRes);
      }
      titleEl.textContent = col.name;
      badgeEl.textContent = `Column ${selection.colIndex + 1}`;
      renderColumnInspector(bodyEl, col, cr, selection.colIndex);
    } else if (selection.type === 'tier') {
      const col = project.columns[selection.colIndex];
      const cr = evalRes.columns[selection.colIndex];
      const tier = col && col.tiers[selection.tierIndex];
      const tr = cr && cr.tiers[selection.tierIndex];
      if (!tier || !tr) {
        selection = { type: 'mainBusbar' };
        return renderInspector(evalRes);
      }
      titleEl.textContent = `${tier.tag} — ${tier.category}`;
      badgeEl.textContent = tier.role.toUpperCase();
      renderTierInspector(bodyEl, col, tier, tr, selection.colIndex, selection.tierIndex);
    }
  }

  function renderBusbarInspector(container, bb, busRes, ratedWPerM, isMain, colIdx) {
    const presets = window.SGCatalog.BUSBAR_PRESETS;
    const matOpts = Object.values(window.SGPhysics.MATERIALS);

    container.innerHTML = `
      <div class="insp-section">
        <div class="insp-section-title">${isMain ? 'Main HBB' : 'Vertical Dropper'} Preset &amp; Type 439 Certificate</div>
        <div class="field">
          ${lbl('Quick Preset (Standard Construction)', 'bb.preset')}
          <select id="bb-preset">
            <option value="">— Custom Construction —</option>
            ${presets.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
          </select>
          <span class="field-hint">Ex: 1250A = 2×75×6mm (900mm²), 1600A = 2×80×8mm, 2500A = 2×100×10mm</span>
        </div>
        <div class="field">
          ${lbl('Type 439 / IEC 61439 Certificate Ref', 'bb.cert')}
          <input type="text" id="bb-cert" value="${esc(bb.certRef || '')}" placeholder="e.g. BS EN 60439-1 Cert #12345" />
          <span class="field-hint">Ex: BS EN 60439-1 Type 439 Cert — 2×75×6mm Cu</span>
        </div>
        <div class="form-grid">
          <div class="field">
            ${lbl('Rated Current In (A)', 'bb.rated')}
            <input type="number" id="bb-rated" value="${bb.ratedCurrentA}" min="100" step="50" placeholder="1600" />
            <span class="field-hint">Typ: 630–4000 A (HBB) / 400–1600 A (VBB)</span>
          </div>
          <div class="field">
            ${lbl('Conductor Material', 'bb.material')}
            <select id="bb-mat">
              ${matOpts.map((m) => `<option value="${m.id}" ${bb.material === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
            <span class="field-hint">Typ: Cu 100% IACS (ρ=0.01724)</span>
          </div>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">Conductor Dimensions (Per Phase)</div>
        <div class="form-grid-3">
          <div class="field">
            ${lbl('Bars / Ph', 'bb.bars')}
            <input type="number" id="bb-bars" value="${bb.barsPerPhase}" min="1" max="8" step="1" placeholder="2" />
            <span class="field-hint">Typ: 1–4</span>
          </div>
          <div class="field">
            ${lbl('Width (mm)', 'bb.width')}
            <input type="number" id="bb-w" value="${bb.widthMm}" min="10" max="200" step="5" placeholder="75" />
            <span class="field-hint">Typ: 40–100</span>
          </div>
          <div class="field">
            ${lbl('Thick (mm)', 'bb.thickness')}
            <input type="number" id="bb-t" value="${bb.thicknessMm}" min="3" max="20" step="1" placeholder="6" />
            <span class="field-hint">Typ: 5,6,8,10</span>
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            ${lbl('Bar Gap', 'bb.gap')}
            <input type="number" id="bb-gap" value="${bb.gapMm || bb.thicknessMm}" min="2" max="30" placeholder="6" />
            <span class="field-hint">Typ: = thick</span>
          </div>
          <div class="field">
            ${lbl('Phase Ctr', 'bb.spacing')}
            <input type="number" id="bb-spacing" value="${bb.phaseSpacingMm || 120}" min="40" max="400" step="5" placeholder="120" />
            <span class="field-hint">Typ: 90–160</span>
          </div>
          <div class="field">
            ${lbl('Op Temp °C', 'bb.temp')}
            <input type="number" id="bb-temp" value="${bb.operatingTempC}" min="20" max="125" step="5" placeholder="70" />
            <span class="field-hint">Typ: 70–85°C</span>
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            ${lbl('Bar Orientation', 'bb.orient')}
            <select id="bb-orient">
              <option value="edge" ${bb.orientation !== 'flat' ? 'selected' : ''}>Edge-on (Standard)</option>
              <option value="flat" ${bb.orientation === 'flat' ? 'selected' : ''}>Flat-on</option>
            </select>
            <span class="field-hint">Edge-on gives lower prox &amp; better cooling</span>
          </div>
          <div class="field">
            ${lbl('Neutral Bar Sizing', 'bb.neutral')}
            <select id="bb-neutral">
              <option value="1" ${bb.neutralSizeRatio === 1 ? 'selected' : ''}>100% of Phase</option>
              <option value="0.5" ${bb.neutralSizeRatio === 0.5 ? 'selected' : ''}>50% of Phase</option>
              <option value="0" ${bb.neutralSizeRatio === 0 ? 'selected' : ''}>No Neutral (3P)</option>
            </select>
            <span class="field-hint">Typ: 50% (motors) or 100% (harmonics)</span>
          </div>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">DC → AC Conversion (Skin &amp; Proximity)</div>
        <div class="form-grid">
          <div class="field">
            ${lbl('AC Factor Method', 'bb.acmode')}
            <select id="bb-acmode">
              <option value="manual" ${bb.acFactorMode !== 'calculated' ? 'selected' : ''}>Manual Factor (S)</option>
              <option value="calculated" ${bb.acFactorMode === 'calculated' ? 'selected' : ''}>Calculated Skin/Prox</option>
            </select>
            <span class="field-hint">Manual S or calculated skin/prox</span>
          </div>
          <div class="field">
            ${bb.acFactorMode === 'calculated' ? lbl('Enclosure Eddy (ye)', 'bb.ye') : lbl('Manual Factor S', 'bb.manualS')}
            ${
              bb.acFactorMode === 'calculated'
                ? `<input type="number" id="bb-ye" value="${bb.enclosureEddyFactor != null ? bb.enclosureEddyFactor : 0.02}" min="0" max="0.2" step="0.01" placeholder="0.02" />
                   <span class="field-hint">Typ: 0.02–0.05 (steel) / 0 (Al)</span>`
                : `<input type="number" id="bb-manual-s" value="${bb.manualSFactor || 1.2}" min="1.0" max="2.5" step="0.02" placeholder="1.20" />
                   <span class="field-hint">Typ: 1.05 (1-bar), 1.20 (2-bar), 1.40 (3-bar)</span>`
            }
          </div>
        </div>

        <div class="calc-readout explainable" id="bb-calc-readout" title="Click to inspect step-by-step DC→AC busbar derivation">
          <div class="calc-row"><span class="lbl">Cross-Section / Phase:</span><span class="val">${bb.barsPerPhase}×${bb.widthMm}×${bb.thicknessMm} = ${busRes.areaMm2} mm²</span></div>
          <div class="calc-row"><span class="lbl">R_DC (20°C):</span><span class="val">${busRes.rDc20_uOhmPerM.toFixed(2)} µΩ/m</span></div>
          <div class="calc-row"><span class="lbl">R_DC (${busRes.tempC}°C):</span><span class="val">${busRes.rDcT_uOhmPerM.toFixed(2)} µΩ/m</span></div>
          <div class="calc-row"><span class="lbl">Skin Depth δ (${project.config.frequencyHz}Hz):</span><span class="val">${busRes.skinDepthMm.toFixed(2)} mm</span></div>
          <div class="calc-row"><span class="lbl">Calc Skin/Prox/Eddy:</span><span class="val">ys=${busRes.ys.toFixed(3)} · yp=${busRes.yp.toFixed(3)} → ${busRes.kAcCalculated.toFixed(3)}</span></div>
          <div class="calc-row highlight"><span class="lbl">Active k_AC &amp; R_AC:</span><span class="val">×${busRes.kAcUsed.toFixed(3)} → ${busRes.rAcT_uOhmPerM.toFixed(2)} µΩ/m</span></div>
          <div class="calc-row highlight"><span class="lbl">Loss @ Rated ${bb.ratedCurrentA}A (3P):</span><span class="val">${ratedWPerM.toFixed(1)} W/m</span></div>
          <div class="calc-explain-footer"><span>Click to inspect worked steps &amp; commentary</span><span>Analyse ↗</span></div>
        </div>
      </div>
    `;

    document.getElementById('bb-calc-readout').addEventListener('click', () => {
      openExplain('busbar.physics', { scope: isMain ? 'main' : 'column', colIndex: colIdx });
    });

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => { pushUndo(); fn(el.value); renderAll(); });
    };

    bind('bb-preset', (val) => {
      const p = presets.find((x) => x.id === val);
      if (!p) return;
      bb.ratedCurrentA = p.ratedCurrentA;
      bb.material = p.material;
      bb.barsPerPhase = p.barsPerPhase;
      bb.widthMm = p.widthMm;
      bb.thicknessMm = p.thicknessMm;
      bb.gapMm = p.gapMm;
      bb.phaseSpacingMm = p.phaseSpacingMm;
      bb.certRef = p.certRef;
    });
    bind('bb-cert', (v) => (bb.certRef = v));
    bind('bb-rated', (v) => (bb.ratedCurrentA = Number(v) || 1000));
    bind('bb-mat', (v) => (bb.material = v));
    bind('bb-bars', (v) => (bb.barsPerPhase = Math.max(1, parseInt(v, 10) || 1)));
    bind('bb-w', (v) => (bb.widthMm = Math.max(10, Number(v) || 50)));
    bind('bb-t', (v) => (bb.thicknessMm = Math.max(3, Number(v) || 6)));
    bind('bb-gap', (v) => (bb.gapMm = Math.max(2, Number(v) || 6)));
    bind('bb-spacing', (v) => (bb.phaseSpacingMm = Math.max(30, Number(v) || 100)));
    bind('bb-temp', (v) => (bb.operatingTempC = Number(v) || 70));
    bind('bb-orient', (v) => (bb.orientation = v));
    bind('bb-neutral', (v) => (bb.neutralSizeRatio = Number(v)));
    bind('bb-acmode', (v) => (bb.acFactorMode = v));
    bind('bb-manual-s', (v) => (bb.manualSFactor = Math.max(1, Number(v) || 1.2)));
    bind('bb-ye', (v) => (bb.enclosureEddyFactor = Math.max(0, Number(v) || 0)));
  }

  function renderColumnInspector(container, col, cr, colIdx) {
    const vbb = col.verticalBusbar || project.defaultVerticalBusbar;
    const ratedVbbWPerM = window.SGPhysics.calcBusbarLossPerMetre(
      cr.vbbRes,
      vbb.ratedCurrentA,
      project.config.poles,
      project.config.neutralCurrentRatio
    ).wPerMTotal;

    container.innerHTML = `
      <div class="insp-section">
        <div class="insp-section-title">Cubicle / Column Geometry</div>
        <div class="field">
          ${lbl('Column Name', 'col.name')}
          <input type="text" id="col-name" value="${esc(col.name)}" placeholder="e.g. COL-02 MCC Tier 1" />
          <span class="field-hint">Ex: COL-01 Incomer, COL-02 MCC, COL-05 Interconnector</span>
        </div>
        <div class="form-grid">
          <div class="field">
            ${lbl('Cubicle Width (mm)', 'col.width')}
            <input type="number" id="col-width" value="${col.widthMm}" min="300" max="2000" step="50" placeholder="800" />
            <span class="field-hint">Typ: 600, 800, 1000 mm</span>
          </div>
          <div class="field">
            ${lbl('X Centreline (mm)', 'col.xcenter')}
            <input type="text" value="${Math.round(cr.xCenterMm)} mm" disabled />
            <span class="field-hint">Drives HBB segment spans</span>
          </div>
        </div>
        <div class="calc-readout explainable" id="col-calc-readout" title="Click to inspect column thermal breakdown">
          <div class="calc-row"><span class="lbl">Column Total Load:</span><span class="val">${cr.hasIncomer ? 'Incomer ' + cr.incomerSupplyA.toFixed(0) + ' A' : cr.colTotalLoadA.toFixed(1) + ' A'}</span></div>
          <div class="calc-row"><span class="lbl">Vertical Dropper Length:</span><span class="val">${cr.vbbTotalLengthM.toFixed(2)} m</span></div>
          <div class="calc-row"><span class="lbl">Vertical Busbar Loss:</span><span class="val">${cr.vbbTotalLossW.toFixed(1)} W (Peak ${cr.vbbMaxWPerM.toFixed(1)} W/m)</span></div>
          <div class="calc-row highlight"><span class="lbl">Column Total Heat:</span><span class="val">${cr.colTotalLossW.toFixed(1)} W</span></div>
          <div class="calc-explain-footer"><span>Click to analyse column heat breakdown</span><span>Analyse ↗</span></div>
        </div>
        <div class="action-row">
          <button id="col-move-left" class="btn btn-sm btn-secondary" ${colIdx === 0 ? 'disabled' : ''}>← Move Left</button>
          <button id="col-move-right" class="btn btn-sm btn-secondary" ${colIdx === project.columns.length - 1 ? 'disabled' : ''}>Move Right →</button>
          <button id="col-delete" class="btn btn-sm btn-danger" ${project.columns.length <= 1 ? 'disabled' : ''}>Delete Column</button>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">Add Compartment / Interconnector / Spare</div>
        <div class="form-grid">
          <div class="field">
            ${lbl('1. Component Type', 'tier.template')}
            <select id="col-add-type">
              ${getSortedDeviceCategories().map((cat) => `<option value="${esc(cat)}" ${cat === 'DOL Starter' ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            ${lbl('2. Frame Size / Series', 'tier.template')}
            <select id="col-add-frame">
              ${renderFrameSizeOptions('DOL Starter', 'ALL')}
            </select>
          </div>
        </div>
        <div class="field">
          ${lbl('3. Rating & Model (Filtered)', 'tier.template')}
          <select id="col-add-tpl">
            ${renderFilteredTemplateOptions('DOL Starter', 'dol-22kw', false, 'ALL')}
          </select>
          <span class="field-hint">Includes 3P (400V) &amp; 1P (230V) devices, Eaton NH000–NH4 HRC fuses &amp; starters</span>
        </div>
        <div class="action-row">
          <button id="col-add-tier-btn" class="btn btn-sm btn-primary">+ Add Selected</button>
          <button id="col-add-ic-btn" class="btn btn-sm btn-secondary" title="Add 1250A Interconnector ACB tier to this column">+ 1250A IC Tier</button>
          <button id="col-add-spare-btn" class="btn btn-sm btn-secondary">+ Spare</button>
          <button id="col-add-ph-btn" class="btn btn-sm btn-secondary">+ Placeholder</button>
        </div>
      </div>

      <div id="col-vbb-slot"></div>
    `;

    document.getElementById('col-calc-readout').addEventListener('click', () => {
      openExplain('column.total', { colIndex: colIdx });
    });

    if (!col.verticalBusbar) {
      col.verticalBusbar = JSON.parse(JSON.stringify(project.defaultVerticalBusbar));
    }
    const vbbSlot = document.getElementById('col-vbb-slot');
    renderBusbarInspector(vbbSlot, col.verticalBusbar, cr.vbbRes, ratedVbbWPerM, false, colIdx);

    document.getElementById('col-name').addEventListener('change', (e) => {
      pushUndo();
      col.name = e.target.value;
      renderAll();
    });
    document.getElementById('col-width').addEventListener('change', (e) => {
      pushUndo();
      col.widthMm = Math.max(300, Number(e.target.value) || 800);
      renderAll();
    });
    document.getElementById('col-move-left').addEventListener('click', () => {
      if (colIdx <= 0) return;
      pushUndo();
      const tmp = project.columns[colIdx - 1];
      project.columns[colIdx - 1] = project.columns[colIdx];
      project.columns[colIdx] = tmp;
      selection = { type: 'column', colIndex: colIdx - 1 };
      renderAll();
    });
    document.getElementById('col-move-right').addEventListener('click', () => {
      if (colIdx >= project.columns.length - 1) return;
      pushUndo();
      const tmp = project.columns[colIdx + 1];
      project.columns[colIdx + 1] = project.columns[colIdx];
      project.columns[colIdx] = tmp;
      selection = { type: 'column', colIndex: colIdx + 1 };
      renderAll();
    });
    document.getElementById('col-delete').addEventListener('click', () => {
      if (project.columns.length <= 1) return;
      pushUndo();
      project.columns.splice(colIdx, 1);
      selection = { type: 'mainBusbar' };
      renderAll();
    });
    document.getElementById('col-add-type').addEventListener('change', (e) => {
      const frameSel = document.getElementById('col-add-frame');
      const tplSel = document.getElementById('col-add-tpl');
      if (frameSel) frameSel.innerHTML = renderFrameSizeOptions(e.target.value, 'ALL');
      if (tplSel) tplSel.innerHTML = renderFilteredTemplateOptions(e.target.value, null, false, 'ALL');
    });
    document.getElementById('col-add-frame').addEventListener('change', (e) => {
      const typeSel = document.getElementById('col-add-type');
      const tplSel = document.getElementById('col-add-tpl');
      if (tplSel && typeSel) tplSel.innerHTML = renderFilteredTemplateOptions(typeSel.value, null, false, e.target.value);
    });
    document.getElementById('col-add-tier-btn').addEventListener('click', () => {
      addTierToColumn(colIdx, document.getElementById('col-add-tpl').value);
    });
    document.getElementById('col-add-ic-btn').addEventListener('click', () => addTierToColumn(colIdx, 'interconn-1250'));
    document.getElementById('col-add-spare-btn').addEventListener('click', () => addTierToColumn(colIdx, 'spare-space'));
    document.getElementById('col-add-ph-btn').addEventListener('click', () => addTierToColumn(colIdx, 'placeholder-bay'));
  }

  function renderTierInspector(container, col, tier, tr, colIdx, tierIdx) {
    const dl = tr.deviceLoss || { iOp: 0, iRated: tier.ratedCurrentA, loadRatio: 0, loadRatioSq: 0, pFixedW: 0, pVarW: 0, pTotalW: 0, breakdown: [] };
    const isInterconn = tier.role === 'interconnector';
    const isIncomer = tier.role === 'incomer';
    const isCoupler = tier.role === 'bus_coupler';
    const isFeeder = tier.role === 'feeder';
    const isSpacer = tier.role === 'spacer';

    container.innerHTML = `
      <div class="insp-section">
        <div class="insp-section-title">Compartment Identity &amp; GA Position</div>
        <div class="form-grid">
          <div class="field">
            ${lbl('Tag / Circuit ID', 'tier.tag')}
            <input type="text" id="t-tag" value="${esc(tier.tag)}" placeholder="e.g. M-101 or SP-01" />
            <span class="field-hint">Ex: INC-A, M-101, SP-01</span>
          </div>
          <div class="field">
            ${lbl('Status', 'tier.status')}
            <select id="t-status">
              <option value="active" ${tier.status === 'active' ? 'selected' : ''}>Active (Running / Duty)</option>
              <option value="future" ${tier.status === 'future' ? 'selected' : ''}>Future Capacity</option>
              <option value="standby" ${tier.status === 'standby' ? 'selected' : ''}>Standby / Off (Duty-Standby Spare)</option>
            </select>
            <span class="field-hint">Use Standby for 1oo2 / 3oo4 spare pumps (0 W)</span>
          </div>
          <div class="field full">
            ${lbl('Description', 'tier.desc')}
            <input type="text" id="t-desc" value="${esc(tier.description)}" placeholder="e.g. Cooling Water Pump 1 — 55 kW DOL" />
            <span class="field-hint">Shown on schedules &amp; PDF report</span>
          </div>
          <div class="field">
            ${lbl('Role', 'tier.role')}
            <select id="t-role">
              <option value="feeder" ${isFeeder ? 'selected' : ''}>Outgoing Feeder / Starter</option>
              <option value="incomer" ${isIncomer ? 'selected' : ''}>Main Incomer</option>
              <option value="bus_coupler" ${isCoupler ? 'selected' : ''}>Bus-Section Coupler</option>
              <option value="interconnector" ${isInterconn ? 'selected' : ''}>Interconnector (Firm Supply)</option>
              <option value="spacer" ${isSpacer ? 'selected' : ''}>Spare Space / Placeholder</option>
            </select>
            <span class="field-hint">Electrical role on busbar</span>
          </div>
          <div class="field">
            ${lbl('Tier Height (mm)', 'tier.height')}
            <input type="number" id="t-height" value="${tier.heightMm}" min="120" max="1600" step="20" placeholder="300" />
            <span class="field-hint">Typ: 200–350 DOL, 600 VSD</span>
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            ${lbl('1. Component Type', 'tier.template')}
            <select id="t-tpl-type">
              ${getSortedDeviceCategories().map((cat) => `<option value="${esc(cat)}" ${(tier.category || 'DOL Starter') === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            ${lbl('2. Frame Size / Series', 'tier.template')}
            <select id="t-tpl-frame">
              ${renderFrameSizeOptions(getSortedDeviceCategories().includes(tier.category) ? tier.category : getSortedDeviceCategories()[0], tier.frameSize || 'ALL')}
            </select>
          </div>
        </div>
        <div class="field" style="margin-top:4px;">
          ${lbl('3. Rating & Model (Filtered)', 'tier.template')}
          <select id="t-template">
            ${renderFilteredTemplateOptions(getSortedDeviceCategories().includes(tier.category) ? tier.category : getSortedDeviceCategories()[0], tier.templateId, true, 'ALL')}
          </select>
        </div>
        <span class="field-hint">Pick Component Type → Frame Size (e.g. NH00 / 250A Frame / 1P DIN) → Rating. Your actual load below is preserved when changing device!</span>
        <div class="action-row">
          <button id="t-up" class="btn btn-sm btn-secondary" ${tierIdx === 0 ? 'disabled' : ''}>↑ Up</button>
          <button id="t-down" class="btn btn-sm btn-secondary" ${tierIdx === col.tiers.length - 1 ? 'disabled' : ''}>↓ Down</button>
          <button id="t-dup" class="btn btn-sm btn-secondary">Duplicate</button>
          <button id="t-del" class="btn btn-sm btn-danger">Delete</button>
        </div>
      </div>

      ${
        isSpacer
          ? `<div class="insp-section">
              <div class="insp-section-title">Spare Space / Placeholder Properties</div>
              <div class="field">
                ${lbl('Fixed Auxiliary Heat (W) — Optional', 'tier.pfix')}
                <input type="number" id="t-pfix" value="${tier.fixedLossW || 0}" min="0" step="5" placeholder="0" />
                <span class="field-hint">0 W for blank spare/placeholder; 10–25 W for metering/control chamber</span>
              </div>
              <div class="toolbar-hint">This bay occupies ${tier.heightMm} mm of physical vertical space on the GA so lower compartments maintain accurate busbar dropper lengths. You can drag it anywhere or convert it using the template dropdown above.</div>
            </div>`
          : ''
      }

      ${
        isIncomer
          ? `<div class="insp-section">
              <div class="insp-section-title">Incomer Switching State</div>
              <div class="field">
                ${lbl('Breaker Position', 'tier.incState')}
                <select id="t-inc-state">
                  <option value="closed" ${tier.incomerState !== 'open' ? 'selected' : ''}>CLOSED (Energized / Supplying Bus)</option>
                  <option value="open" ${tier.incomerState === 'open' ? 'selected' : ''}>OPEN (Isolated / Out of Service)</option>
                </select>
                <span class="field-hint">Typ: CLOSED normal; OPEN to simulate Tx outage</span>
              </div>
            </div>`
          : ''
      }

      ${
        isCoupler
          ? `<div class="insp-section">
              <div class="insp-section-title">Bus-Section Coupler State</div>
              <div class="field">
                ${lbl('Coupler Position', 'tier.couplerState')}
                <select id="t-coupler-state">
                  <option value="open" ${tier.couplerState !== 'closed' ? 'selected' : ''}>OPEN (Split Bus Sections)</option>
                  <option value="closed" ${tier.couplerState === 'closed' ? 'selected' : ''}>CLOSED (Coupled / Parallel or Single Incomer)</option>
                </select>
                <span class="field-hint">OPEN under normal dual-Tx; CLOSED for N-1 feed</span>
              </div>
            </div>`
          : ''
      }

      ${
        isInterconn
          ? `<div class="insp-section">
              <div class="insp-section-title">Firm Supply Interconnector (A → B Side)</div>
              <div class="field">
                ${lbl('Remote Switchboard Name', 'tier.remoteBoard')}
                <input type="text" id="t-remote-board" value="${esc(tier.remoteBoardName || 'MSB-B (Firm Supply)')}" placeholder="e.g. MSB-B (Firm Supply)" />
                <span class="field-hint">Ex: MSB-B, Switchboard B-Side</span>
              </div>
              <div class="form-grid">
                <div class="field">
                  ${lbl('Normal Transfer (A)', 'tier.normTransfer')}
                  <input type="number" id="t-norm-a" value="${tier.normalTransferCurrentA || 0}" min="0" step="10" placeholder="0" />
                  <span class="field-hint">Typ: 0 A when A &amp; B split</span>
                </div>
                <div class="field">
                  ${lbl('N-1 Transfer Load (A)', 'tier.n1Transfer')}
                  <input type="number" id="t-n1-a" value="${tier.n1TransferCurrentA || 850}" min="0" step="10" placeholder="850" />
                  <span class="field-hint">Typ: 600–1600 A (B-side load)</span>
                </div>
              </div>
              ${
                (project.activeScenario === 'normal' || project.activeScenario === 'normal_future') && !(Number(tier.normalTransferCurrentA) > 0)
                  ? `<div class="notice-box" style="padding:7px 9px;font-size:11px;margin:2px 0;">
                      <strong>Active in N-1 Scenarios:</strong> Normal Transfer is <code>0 A</code> in the current <em>${project.activeScenario === 'normal' ? 'Normal (N)' : 'Normal + Future'}</em> view. Enter a Normal Transfer current above if normally carrying load, or switch to <strong>N-1 Firm Transfer</strong> to see its <strong>${Math.round(tier.n1TransferCurrentA || 850)} A</strong> heat &amp; busbar flow!
                      <div style="margin-top:5px;"><button id="t-ic-switch-n1" class="btn btn-sm btn-primary">⚡ Switch to N-1 Firm Transfer</button></div>
                    </div>`
                  : ''
              }
              <div class="insp-section-title" style="margin-top:6px;">Placement Relative to Incomer</div>
              <div class="action-row" style="margin-bottom:6px;">
                <button id="t-ic-left" class="btn btn-sm btn-secondary" title="Place Interconnector in a column on the LEFT (other side) of the Incomer">← Left of Incomer</button>
                <button id="t-ic-stack" class="btn btn-sm btn-secondary" title="Stack Interconnector into a tier inside the Incomer column" ${col.tiers.some((x) => x.role === 'incomer') ? 'disabled' : ''}>⇅ Stack in Incomer Tier</button>
                <button id="t-ic-right" class="btn btn-sm btn-secondary" title="Place Interconnector in a column on the RIGHT end of the board">→ Right of Board</button>
              </div>
              ${col.tiers.some((x) => x.role === 'incomer') ? '<span class="field-hint" style="display:block;margin-bottom:6px;color:var(--accent);">Currently stacked in a tier inside the Incomer column! Use ↑/↓ above or drag on GA/SLD to reposition.</span>' : ''}
              <div class="insp-section-title" style="margin-top:6px;">Internal Interconnector Cable Entry Loss</div>
              <label class="toggle-chip"><input type="checkbox" id="t-cable-en" ${tier.cableSpec && tier.cableSpec.includeCableLoss ? 'checked' : ''} /> Include internal cable riser heat loss</label>
              <div class="form-grid-3">
                <div class="field">
                  ${lbl('Cables/Ph', 'tier.cableN')}
                  <input type="number" id="t-cable-n" value="${(tier.cableSpec && tier.cableSpec.cablesPerPhase) || 3}" min="1" max="8" placeholder="3" />
                  <span class="field-hint">Typ: 2–4×</span>
                </div>
                <div class="field">
                  ${lbl('CSA (mm²)', 'tier.cableCsa')}
                  <input type="number" id="t-cable-csa" value="${(tier.cableSpec && tier.cableSpec.csaMm2) || 240}" min="16" max="630" placeholder="240" />
                  <span class="field-hint">Typ: 185–300</span>
                </div>
                <div class="field">
                  ${lbl('Length (m)', 'tier.cableLen')}
                  <input type="number" id="t-cable-len" value="${(tier.cableSpec && tier.cableSpec.internalLengthM) || 2.5}" min="0" step="0.5" placeholder="2.5" />
                  <span class="field-hint">Typ: 1.5–3.5m</span>
                </div>
              </div>
            </div>`
          : ''
      }

      ${
        isFeeder
          ? `<div class="insp-section">
              <div class="insp-section-title">Actual Connected Load (Independent of Device Rating)</div>
              <div class="form-grid-3">
                <div class="field">
                  ${lbl('Supply Phases / Poles', 'tier.loadMode')}
                  <select id="t-phases">
                    <option value="3P" ${tier.phases !== '1P' && tier.phases !== '2P' ? 'selected' : ''}>3-Phase (3P · 3 Fuses)</option>
                    <option value="2P" ${tier.phases === '2P' ? 'selected' : ''}>Double Pole (2P · 2 Fuses)</option>
                    <option value="1P" ${tier.phases === '1P' ? 'selected' : ''}>1-Phase (1P · 1 Fuse)</option>
                  </select>
                  <span class="field-hint">Auto-scales fuse/pole loss</span>
                </div>
                <div class="field">
                  ${lbl('Load Entry', 'tier.loadMode')}
                  <select id="t-load-mode">
                    <option value="kw" ${tier.loadInputMode === 'kw' ? 'selected' : ''}>Motor / Load kW</option>
                    <option value="amps" ${tier.loadInputMode !== 'kw' ? 'selected' : ''}>Direct Amps (A)</option>
                  </select>
                  <span class="field-hint">kW or direct Amps</span>
                </div>
                <div class="field">
                  ${lbl('Load Factor (p)', 'tier.loadFactor')}
                  <input type="number" id="t-load-factor" value="${tier.loadFactor != null ? tier.loadFactor : 1.0}" min="0" max="1.25" step="0.05" placeholder="1.0" />
                  <span class="field-hint">Absorbed ÷ rated kW · 0.75–0.9 typ.</span>
                </div>
              </div>
              ${
                tier.loadInputMode === 'kw'
                  ? `<div class="form-grid-3">
                      <div class="field">
                        ${lbl('Actual Load (kW)', 'tier.kw')}
                        <input type="number" id="t-kw" value="${tier.loadKw || 0}" min="0" step="0.5" placeholder="75" />
                        <span class="field-hint">e.g. 75 kW on 160A fuse</span>
                      </div>
                      <div class="field">
                        ${lbl('PF (cosφ)', 'tier.pf')}
                        <input type="number" id="t-pf" value="${tier.powerFactor || 0.85}" min="0.2" max="1" step="0.01" placeholder="0.88" />
                        <span class="field-hint">Typ: 0.85–0.90</span>
                      </div>
                      <div class="field">
                        ${lbl('Eff (η)', 'tier.eff')}
                        <input type="number" id="t-eff" value="${tier.efficiency || 0.93}" min="0.2" max="1" step="0.01" placeholder="0.94" />
                        <span class="field-hint">Typ: 0.90–0.95</span>
                      </div>
                    </div>`
                  : `<div class="field">
                      ${lbl('Actual Operating Current (A)', 'tier.amps')}
                      <input type="number" id="t-amps" value="${tier.operatingCurrentA || 0}" min="0" step="5" placeholder="130" />
                      <span class="field-hint">Typ: 50%–85% of ${tier.ratedCurrentA} A (${Math.round(tier.ratedCurrentA * 0.5)}–${Math.round(tier.ratedCurrentA * 0.85)} A)</span>
                    </div>`
              }
              <div class="load-summary-strip ${tr.isActive && tr.iOp > tier.ratedCurrentA * 1.001 ? 'overload' : ''}">
                <span><strong>Actual I_op:</strong> ${tr.iOp.toFixed(1)} A (${(dl.loadRatio * 100).toFixed(1)}% of ${tier.ratedCurrentA} A ${tier.frameSize ? esc(tier.frameSize) : 'device'}) · ${tier.phases === '1P' ? '1P ' + Math.round(project.config.voltageV / Math.sqrt(3)) + 'V (1 fuse)' : tier.phases === '2P' ? '2P DP ' + Math.round(project.config.voltageV / Math.sqrt(3)) + 'V (2 fuses)' : '3P ' + project.config.voltageV + 'V (3 fuses)'}</span>
                ${(() => {
                  const d = tr.currentDetail || window.SGPhysics.calcFeederCurrentDetail(tier, project.config.voltageV);
                  const parts = [`Base ${d.mode === 'kw' ? 'FLC' : 'Amps'} ${d.iFlcA.toFixed(1)} A`];
                  if (d.kind === 'starter' && d.mode === 'kw' && d.noLoadPct != null) {
                    parts.push(`× √(m²+(1−m²)·p²) [p=${d.loadFraction.toFixed(2)}, m=${(d.noLoadPct / 100).toFixed(2)}]`);
                  } else if (Math.abs(d.loadFraction - 1) > 0.001) {
                    parts.push(`× Load ${d.loadFraction.toFixed(2)}`);
                  }
                  if (d.kind === 'vsd' && d.mode === 'kw' && d.harmonicFactor > 1.0001) parts.push(`× Harmonics √(1+${(d.thdiPct / 100).toFixed(2)}²)`);
                  if (d.futureFactor) parts.push(`× Future ${d.futureFactor.toFixed(2)}`);
                  let txt = `${parts.join(' ')} = I_run ${d.iRunA.toFixed(1)} A`;
                  if (d.hasDutyAdjustment) {
                    txt += ` → thermal-equivalent I_eq = √(${d.runFraction.toFixed(2)}·I_run²${d.startDutyFrac > 0 ? ` + ${d.startsPerHour}×${d.startTimeS}s/3600·(${d.startMultiple}×FLC)²` : ''}) = ${tr.iOp.toFixed(1)} A`;
                  }
                  return `<span style="color:var(--text-2);">${txt}</span>`;
                })()}
                ${(tier.phases === '1P' || tier.phases === '2P') ? `<span style="color:var(--text-2);">3P Busbar/Incomer equivalent: ${(tr.iOp / 3).toFixed(1)} A/ph · 2-wire L+N take-off${dl.poleScale && Math.abs(dl.poleScale - 1) > 0.01 ? ` · Fuse/Pole scale: ${dl.activePoles}/${dl.nativePoles}` : ''}</span>` : ''}
              </div>
              ${(() => {
                const dflt = window.SGPhysics.STARTER_DEFAULTS[tier.category];
                if (!dflt) return '';
                const v = (x, d) => (x === '' || x == null ? d : x);
                const runRow = `
                  <div class="field">
                    ${lbl('Running Time (%)', 'tier.runTimePct')}
                    <input type="number" id="t-run-pct" value="${v(tier.runTimePct, 100)}" min="0" max="100" step="5" placeholder="100" />
                    <span class="field-hint">Share of each hour running · continuous 100 · cycling 30–70</span>
                  </div>`;
                if (dflt.kind === 'vsd') {
                  return `<div class="insp-section-title" style="margin-top:10px;">VSD Harmonics &amp; In-Cubicle Accessories</div>
                    <div class="form-grid-3">
                      <div class="field">
                        ${lbl('Input THDi (%)', 'tier.vsdThdiPct')}
                        <input type="number" id="t-vsd-thdi" value="${v(tier.vsdThdiPct, window.SGPhysics.DEFAULT_VSD_THDI_PCT)}" min="0" max="150" step="5" placeholder="35" />
                        <span class="field-hint">6-pulse 80–100 no choke · 30–45 with choke · AFE ≤ 5</span>
                      </div>
                      <div class="field">
                        ${lbl('Input Reactor', 'tier.vsdAccessories')}
                        <select id="t-vsd-reactor">
                          <option value="none" ${!tier.vsdInputReactor || tier.vsdInputReactor === 'none' ? 'selected' : ''}>None / DC choke built in</option>
                          <option value="ac_reactor_3" ${tier.vsdInputReactor === 'ac_reactor_3' ? 'selected' : ''}>AC line reactor 3% Z (≈0.4% kW)</option>
                          <option value="ac_reactor_5" ${tier.vsdInputReactor === 'ac_reactor_5' ? 'selected' : ''}>AC line reactor 5% Z (≈0.55% kW)</option>
                        </select>
                        <span class="field-hint">Inside the cubicle</span>
                      </div>
                      <div class="field">
                        ${lbl('Output Filter', 'tier.vsdAccessories')}
                        <select id="t-vsd-output">
                          <option value="none" ${!tier.vsdOutputFilter || tier.vsdOutputFilter === 'none' ? 'selected' : ''}>None</option>
                          <option value="dvdt" ${tier.vsdOutputFilter === 'dvdt' ? 'selected' : ''}>dV/dt filter (≈0.4% kW)</option>
                          <option value="sine" ${tier.vsdOutputFilter === 'sine' ? 'selected' : ''}>Sine-wave filter (≈1.2% kW)</option>
                        </select>
                        <span class="field-hint">Long motor cables / older motors</span>
                      </div>
                    </div>
                    <div class="form-grid-3">
                      <div class="field">
                        ${lbl('External EMC Filter', 'tier.vsdAccessories')}
                        <select id="t-vsd-emc">
                          <option value="0" ${!tier.vsdEmcFilter ? 'selected' : ''}>No (internal filter only)</option>
                          <option value="1" ${tier.vsdEmcFilter ? 'selected' : ''}>Yes (≈0.15% kW)</option>
                        </select>
                        <span class="field-hint">C1/C2 EMC environments</span>
                      </div>
                      ${runRow}
                    </div>`;
                }
                return `<div class="insp-section-title" style="margin-top:10px;">Motor Starting &amp; Duty Heat</div>
                  <div class="form-grid-3">
                    <div class="field">
                      ${lbl('Starts per Hour', 'tier.startsPerHour')}
                      <input type="number" id="t-starts" value="${v(tier.startsPerHour, 0)}" min="0" max="60" step="1" placeholder="0" />
                      <span class="field-hint">0 = ignore · pumps 2–6 · compressors 6–12</span>
                    </div>
                    <div class="field">
                      ${lbl('Start Current (× FLC)', 'tier.startCurrentMultiple')}
                      <input type="number" id="t-start-k" value="${v(tier.startCurrentMultiple, dflt.k)}" min="1" max="10" step="0.1" placeholder="${dflt.k}" />
                      <span class="field-hint">DOL 6–8 · Y-Δ 2–2.7 · soft 3–4</span>
                    </div>
                    <div class="field">
                      ${lbl('Start Time (s)', 'tier.startTimeS')}
                      <input type="number" id="t-start-t" value="${v(tier.startTimeS, dflt.t)}" min="0" max="120" step="1" placeholder="${dflt.t}" />
                      <span class="field-hint">Pumps 2–5 · fans 10–30</span>
                    </div>
                  </div>
                  <div class="form-grid-3">
                    ${runRow}
                    <div class="field">
                      ${lbl('Motor No-Load Current (% FLC)', 'tier.noLoadCurrentPct')}
                      <input type="number" id="t-noload" value="${v(tier.noLoadCurrentPct, window.SGPhysics.DEFAULT_NO_LOAD_PCT)}" min="0" max="80" step="5" placeholder="35" />
                      <span class="field-hint">2-pole 20–30 · 4-pole 30–40 · small 40–60</span>
                    </div>
                  </div>`;
              })()}
            </div>`
          : ''
      }

      ${
        !isSpacer
          ? (() => {
              const fuseCatalog = window.SGCatalog.HRC_FUSE_CATALOG || [];
              const frameCatalog = window.SGCatalog.SWITCH_FRAME_SIZES || [];
              const compPresets = window.SGCatalog.COMPARTMENT_SIZE_PRESETS || [];
              const curFuseId = tier.fuseLinkId || (tier.category === 'HRC Fuse-Switch' ? tier.templateId : 'none');
              const curFuseObj = fuseCatalog.find((f) => f.id === curFuseId) || null;
              const curFrameSpec = window.SGCatalog.getSwitchFrameSpec
                ? window.SGCatalog.getSwitchFrameSpec(tier.switchFrameA || tier.ratedCurrentA)
                : { frameA: tier.ratedCurrentA, csaMm2: 70, wBase3P: 12 };
              const curFrameA = Number(tier.switchFrameA || curFrameSpec.frameA);
              const matchedCompPreset = compPresets.find((p) => p.heightMm === Number(tier.heightMm));

              return `<div class="insp-section">
              <div class="insp-section-title">Independent Fuse, Frame &amp; Compartment Sizing</div>
              <div class="field" style="margin-bottom:6px;">
                <label>1. Fuse Link Size (Drives Fuse Resistance &amp; I²R Loss)</label>
                <select id="t-fuse-size">
                  <option value="none" ${!curFuseObj ? 'selected' : ''}>None / Unfused (Circuit Breaker or Contactor Only)</option>
                  ${fuseCatalog
                    .map(
                      (f) =>
                        `<option value="${esc(f.id)}" ${curFuseObj && curFuseObj.id === f.id ? 'selected' : ''}>${f.amps}A — Eaton ${esc(f.part)} (${f.size} · ${f.wLink}W/link · R=${f.rFuseMilliOhm.toFixed(2)} mΩ)</option>`
                    )
                    .join('')}
                </select>
                <span class="field-hint">${curFuseObj ? `Active fuse: ${curFuseObj.part} (${curFuseObj.wLink} W/phase @ ${curFuseObj.amps}A, R_fuse = ${curFuseObj.rFuseMilliOhm.toFixed(2)} mΩ)` : 'Optional: add/change HRC fuse links independently of switch frame'}</span>
              </div>

              <div class="form-grid" style="margin-bottom:6px;">
                <div class="field">
                  <label>2. Switch / Device Frame Size</label>
                  <select id="t-switch-frame">
                    ${frameCatalog
                      .map(
                        (fr) =>
                          `<option value="${fr.frameA}" ${fr.frameA === curFrameA ? 'selected' : ''}>${esc(fr.label)}</option>`
                      )
                      .join('')}
                  </select>
                  <span class="field-hint">Drives Cu take-off links (${curFrameSpec.csaMm2} mm²) &amp; switch contacts</span>
                </div>
                <div class="field">
                  <label>3. Compartment Size (Form 4 T7)</label>
                  <select id="t-comp-preset">
                    ${!matchedCompPreset ? `<option value="${tier.heightMm}" selected>Custom — ${tier.heightMm} mm</option>` : ''}
                    ${compPresets
                      .map(
                        (cp) =>
                          `<option value="${cp.heightMm}" ${cp.heightMm === Number(tier.heightMm) ? 'selected' : ''}>${esc(cp.label)}</option>`
                      )
                      .join('')}
                  </select>
                  <span class="field-hint">Drives VBB busbar dropper length (${tier.heightMm} mm)</span>
                </div>
              </div>

              <div class="insp-section-title" style="margin-top:6px;">Device Rating &amp; Loss Data (P_op = P_fix + P_n·(Iop/In)²)</div>
              <div class="field" style="margin-bottom:6px;">
                <label>Frame / Series Label</label>
                <input type="text" id="t-frame-size" value="${esc(tier.frameSize || tier.modelSeries || '')}" placeholder="e.g. 250A Frame (125A NH02 Fuse)" />
                <span class="field-hint">Editable label shown on schedules &amp; reports</span>
              </div>`;
            })()
          : ''
      }
      ${
        !isSpacer
          ? `<div>
              <div class="form-grid-3">
                <div class="field">
                  ${lbl('Rated In (A)', 'tier.in')}
                  <input type="number" id="t-in" value="${tier.ratedCurrentA}" min="1" step="10" placeholder="160" />
                  <span class="field-hint">Fuse / Trip (A)</span>
                </div>
                <div class="field">
                  ${lbl('Rated Pn', 'tier.pn')}
                  <input type="number" id="t-pn" value="${tier.ratedLossW}" min="0" step="1" ${tier.subComponents ? 'disabled title="Summed from sub-components below"' : ''} placeholder="42" />
                  <span class="field-hint">${tier.phases === '1P' ? '1P' : '3P'} W @ In</span>
                </div>
                <div class="field">
                  ${lbl('Fixed W', 'tier.pfix')}
                  <input type="number" id="t-pfix" value="${tier.fixedLossW || 0}" min="0" step="1" ${tier.subComponents ? 'disabled title="Summed from sub-components below"' : ''} placeholder="12" />
                  <span class="field-hint">Coil/aux W</span>
                </div>
              </div>

              ${
                tier.subComponents && tier.subComponents.length
                  ? `<div style="margin-top:4px;">
                      <span class="field-hint" style="display:block;margin-bottom:4px;">Typ DOL: MCCB 15–32W, Contactor 10–35W + 8–15W coil, O/L 6–12W.</span>
                      <div class="subcomp-row" style="color:var(--text-2);font-weight:700;margin-bottom:3px;">
                        <span>Sub-Component</span><span>In(A)</span><span>Pn(W)</span><span>Fix(W)</span><span></span>
                      </div>
                      ${tier.subComponents
                        .map(
                          (sc, sIdx) => `
                        <div class="subcomp-row">
                          <input type="text" data-sc-idx="${sIdx}" data-sc-field="name" value="${esc(sc.name)}" />
                          <input type="number" data-sc-idx="${sIdx}" data-sc-field="ratedCurrentA" value="${sc.ratedCurrentA}" />
                          <input type="number" data-sc-idx="${sIdx}" data-sc-field="ratedLossW" value="${sc.ratedLossW}" />
                          <input type="number" data-sc-idx="${sIdx}" data-sc-field="fixedLossW" value="${sc.fixedLossW || 0}" />
                          <button class="btn btn-sm btn-danger" style="padding:2px 4px;" data-sc-del="${sIdx}">×</button>
                        </div>`
                        )
                        .join('')}
                      <button id="t-add-subcomp" class="btn btn-sm btn-secondary" style="margin-top:6px;">+ Add Sub-Component</button>
                    </div>`
                  : `<button id="t-convert-subcomp" class="btn btn-sm btn-secondary">Break into Sub-Components (Contactor/O/L/Coil)</button>`
              }

              <div class="calc-readout explainable" id="tier-calc-readout" title="Click to inspect step-by-step operating vs rated loss calculation">
                <div class="calc-row"><span class="lbl">Operating Current Iop:</span><span class="val">${tr.iOp.toFixed(1)} A (${(dl.loadRatio * 100).toFixed(0)}% of ${tier.ratedCurrentA}A)</span></div>
                <div class="calc-row"><span class="lbl">Joule Scaling (Iop/In)²:</span><span class="val">${dl.loadRatioSq.toFixed(3)}${dl.poleScale && Math.abs(dl.poleScale - 1) > 0.01 ? ` × ${dl.activePoles}/${dl.nativePoles}P` : ''}</span></div>
                <div class="calc-row"><span class="lbl">Device Variable + Fixed:</span><span class="val">${dl.pVarW.toFixed(1)} W + ${dl.pFixedW.toFixed(1)} W = ${dl.pTotalW.toFixed(1)} W</span></div>
                <div class="calc-row"><span class="lbl">Take-off Tail &amp; Joint:</span><span class="val">${(tr.takeoffLossW || 0).toFixed(1)} W (EL +${Math.round(project.config.panelHeightMm - tr.yCenterMm)} mm)</span></div>
                ${tr.cableLoss && tr.cableLoss.totalW > 0 ? `<div class="calc-row"><span class="lbl">Interconn Cable Loss:</span><span class="val">${tr.cableLoss.totalW.toFixed(1)} W (${tr.cableLoss.wPerM.toFixed(1)} W/m)</span></div>` : ''}
                <div class="calc-row highlight"><span class="lbl">Compartment Total Loss:</span><span class="val">${(dl.pTotalW + (tr.takeoffLossW || 0) + (tr.cableLoss ? tr.cableLoss.totalW : 0)).toFixed(1)} W</span></div>
                <div class="calc-explain-footer"><span>Click for full worked steps &amp; commentary</span><span>Analyse ↗</span></div>
              </div>

              <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
                <div class="insp-section-title">Datasheet / Evidence Link (Optional)</div>
                <div class="field">
                  <label>Manufacturer / Source Ref</label>
                  <input type="text" id="t-source-ref" value="${esc(tier.sourceRef || '')}" placeholder="e.g. Eaton DS 10164 or Vendor Catalogue" />
                </div>
                <div class="field">
                  <label>Datasheet / Evidence URL (Optional)</label>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <input type="url" id="t-source-url" value="${esc(tier.sourceUrl || '')}" placeholder="https://… (optional)" style="flex:1;" />
                    ${tier.sourceUrl ? `<a href="${esc(tier.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary" style="text-decoration:none;white-space:nowrap;">🔗 Open ↗</a>` : ''}
                  </div>
                </div>
              </div>
            </div></div>`
          : ''
      }
    `;

    const readoutEl = document.getElementById('tier-calc-readout');
    if (readoutEl) {
      readoutEl.addEventListener('click', () => openExplain('tier.loss', { colIndex: colIdx, tierIndex: tierIdx }));
    }

    const on = (id, ev, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('t-tag', 'change', (e) => { pushUndo(); tier.tag = e.target.value; renderAll(); });
    on('t-status', 'change', (e) => { pushUndo(); tier.status = e.target.value; renderAll(); });
    on('t-desc', 'change', (e) => { pushUndo(); tier.description = e.target.value; renderAll(); });
    on('t-role', 'change', (e) => {
      pushUndo();
      tier.role = e.target.value;
      if (tier.role === 'interconnector') {
        if (tier.n1TransferCurrentA == null) tier.n1TransferCurrentA = 850;
        if (!col.verticalBusbar) {
          col.verticalBusbar = Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' });
        }
      }
      renderAll();
    });
    on('t-height', 'change', (e) => { pushUndo(); tier.heightMm = Math.max(120, Number(e.target.value) || 250); renderAll(); });
    on('t-comp-preset', 'change', (e) => {
      pushUndo();
      tier.heightMm = Math.max(120, Number(e.target.value) || 250);
      renderAll();
    });
    on('t-fuse-size', 'change', (e) => {
      const fVal = e.target.value;
      const fuseCat = window.SGCatalog.HRC_FUSE_CATALOG || [];
      pushUndo();
      if (fVal === 'none') {
        tier.fuseLinkId = 'none';
        if (Array.isArray(tier.subComponents)) {
          tier.subComponents = tier.subComponents.filter(
            (sc) => sc.kind !== 'fuse_links' && !/HRC Links/i.test(sc.name || '')
          );
          if (tier.subComponents.length === 0) tier.subComponents = null;
          else {
            tier.ratedLossW = Math.round(tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0) * 10) / 10;
            tier.fixedLossW = Math.round(tier.subComponents.reduce((a, b) => a + (Number(b.fixedLossW) || 0), 0) * 10) / 10;
          }
        }
      } else {
        const f = fuseCat.find((x) => x.id === fVal);
        if (f) {
          tier.fuseLinkId = f.id;
          const is1P = tier.phases === '1P';
          const nLinks = is1P ? 1 : 3;
          const linksW = Math.round(f.wLink * nLinks * 10) / 10;
          if (!Array.isArray(tier.subComponents) || tier.subComponents.length === 0) {
            // Convert single-block device into sub-components + added HRC fuse links
            tier.subComponents = [
              { kind: 'fuse_links', name: `${nLinks}× Eaton ${f.part} HRC Links (${f.wLink}W ea)`, ratedCurrentA: f.amps, ratedLossW: linksW, fixedLossW: 0 },
              { kind: 'main_device', name: `${tier.category || 'Device'} Main Poles / Contacts`, ratedCurrentA: tier.switchFrameA || tier.ratedCurrentA, ratedLossW: tier.ratedLossW || 0, fixedLossW: tier.fixedLossW || 0, lossModel: tier.lossModel },
            ];
          } else {
            const idx = tier.subComponents.findIndex((sc) => sc.kind === 'fuse_links' || /HRC Links/i.test(sc.name || ''));
            const fuseSc = { kind: 'fuse_links', name: `${nLinks}× Eaton ${f.part} HRC Links (${f.wLink}W ea)`, ratedCurrentA: f.amps, ratedLossW: linksW, fixedLossW: 0 };
            if (idx >= 0) tier.subComponents[idx] = fuseSc;
            else tier.subComponents.unshift(fuseSc);
          }
          if (tier.category === 'HRC Fuse-Switch') {
            tier.ratedCurrentA = f.amps;
          }
          tier.ratedLossW = Math.round(tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0) * 10) / 10;
          tier.fixedLossW = Math.round(tier.subComponents.reduce((a, b) => a + (Number(b.fixedLossW) || 0), 0) * 10) / 10;
          const frA = tier.switchFrameA || (window.SGCatalog.getSwitchFrameSpec ? window.SGCatalog.getSwitchFrameSpec(Math.max(f.amps, tier.ratedCurrentA)).frameA : tier.ratedCurrentA);
          tier.frameSize = `${frA}A Frame (${f.amps}A ${f.size} Fuse)`;
        }
      }
      renderAll();
    });
    on('t-switch-frame', 'change', (e) => {
      const frA = Math.max(16, Number(e.target.value) || 160);
      const frSpec = window.SGCatalog.getSwitchFrameSpec ? window.SGCatalog.getSwitchFrameSpec(frA) : { frameA: frA, wBase3P: 12 };
      pushUndo();
      tier.switchFrameA = frSpec.frameA;
      if (Array.isArray(tier.subComponents)) {
        const swIdx = tier.subComponents.findIndex(
          (sc) => sc.kind === 'switch_frame' || /Fuse-Switch|Base Contacts/i.test(sc.name || '')
        );
        if (swIdx >= 0) {
          tier.subComponents[swIdx].name = `${frSpec.frameA}A Fuse-Switch Frame Contacts (3P)`;
          tier.subComponents[swIdx].ratedCurrentA = frSpec.frameA;
          tier.subComponents[swIdx].ratedLossW = frSpec.wBase3P;
          tier.ratedLossW = Math.round(tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0) * 10) / 10;
        }
      }
      const fuseCat = window.SGCatalog.HRC_FUSE_CATALOG || [];
      const curF = fuseCat.find((x) => x.id === tier.fuseLinkId);
      tier.frameSize = curF ? `${frSpec.frameA}A Frame (${curF.amps}A ${curF.size} Fuse)` : `${frSpec.frameA}A Frame`;
      renderAll();
    });
    on('t-frame-size', 'change', (e) => { pushUndo(); tier.frameSize = e.target.value.trim(); renderAll(); });
    on('t-in', 'change', (e) => { pushUndo(); tier.ratedCurrentA = Math.max(1, Number(e.target.value) || 100); window.SGPhysics.syncVsdAccessories(tier); renderAll(); });
    on('t-pn', 'change', (e) => { pushUndo(); tier.ratedLossW = Math.max(0, Number(e.target.value) || 0); renderAll(); });
    on('t-pfix', 'change', (e) => { pushUndo(); tier.fixedLossW = Math.max(0, Number(e.target.value) || 0); renderAll(); });

    on('t-inc-state', 'change', (e) => { pushUndo(); tier.incomerState = e.target.value; renderAll(); });
    on('t-coupler-state', 'change', (e) => { pushUndo(); tier.couplerState = e.target.value; renderAll(); });
    on('t-remote-board', 'change', (e) => { pushUndo(); tier.remoteBoardName = e.target.value; renderAll(); });
    on('t-norm-a', 'change', (e) => { pushUndo(); tier.normalTransferCurrentA = Math.max(0, Number(e.target.value) || 0); renderAll(); });
    on('t-n1-a', 'change', (e) => { pushUndo(); tier.n1TransferCurrentA = Math.max(0, Number(e.target.value) || 0); renderAll(); });
    on('t-ic-left', 'click', () => relocateInterconnector(colIdx, tierIdx, 'left_of_incomer'));
    on('t-ic-stack', 'click', () => relocateInterconnector(colIdx, tierIdx, 'stack_incomer'));
    on('t-ic-right', 'click', () => relocateInterconnector(colIdx, tierIdx, 'right_of_board'));
    on('t-ic-switch-n1', 'click', () => { project.activeScenario = 'n1_transfer'; renderAll(); });
    on('t-tpl-type', 'change', (e) => {
      const frameSel = document.getElementById('t-tpl-frame');
      const tplSel = document.getElementById('t-template');
      if (frameSel) frameSel.innerHTML = renderFrameSizeOptions(e.target.value, 'ALL');
      if (tplSel) tplSel.innerHTML = renderFilteredTemplateOptions(e.target.value, tier.templateId, true, 'ALL');
    });
    on('t-tpl-frame', 'change', (e) => {
      const typeSel = document.getElementById('t-tpl-type');
      const tplSel = document.getElementById('t-template');
      if (tplSel && typeSel) tplSel.innerHTML = renderFilteredTemplateOptions(typeSel.value, tier.templateId, true, e.target.value);
    });
    on('t-source-ref', 'change', (e) => { pushUndo(); tier.sourceRef = e.target.value; window.SGState.saveProject(project); });
    on('t-source-url', 'change', (e) => { pushUndo(); tier.sourceUrl = e.target.value.trim(); renderAll(true); });
    on('t-cable-en', 'change', (e) => {
      pushUndo();
      tier.cableSpec = tier.cableSpec || { material: 'cu_100', cablesPerPhase: 3, csaMm2: 240, internalLengthM: 2.5, operatingTempC: 70 };
      tier.cableSpec.includeCableLoss = e.target.checked;
      renderAll();
    });
    on('t-cable-n', 'change', (e) => { pushUndo(); tier.cableSpec.cablesPerPhase = Math.max(1, Number(e.target.value) || 1); renderAll(); });
    on('t-cable-csa', 'change', (e) => { pushUndo(); tier.cableSpec.csaMm2 = Math.max(10, Number(e.target.value) || 240); renderAll(); });
    on('t-cable-len', 'change', (e) => { pushUndo(); tier.cableSpec.internalLengthM = Math.max(0, Number(e.target.value) || 0); renderAll(); });

    on('t-phases', 'change', (e) => { pushUndo(); tier.phases = e.target.value; renderAll(); });
    on('t-load-mode', 'change', (e) => { pushUndo(); tier.loadInputMode = e.target.value; renderAll(); });
    on('t-load-factor', 'change', (e) => { pushUndo(); tier.loadFactor = Math.max(0, Number(e.target.value)); renderAll(); });
    on('t-kw', 'change', (e) => { pushUndo(); tier.loadKw = Math.max(0, Number(e.target.value) || 0); window.SGPhysics.syncVsdAccessories(tier); renderAll(); });
    const numOrBlank = (x, lo, hi) => (x === '' ? undefined : Math.min(hi, Math.max(lo, Number(x) || 0)));
    on('t-run-pct', 'change', (e) => { pushUndo(); tier.runTimePct = numOrBlank(e.target.value, 0, 100); renderAll(); });
    on('t-starts', 'change', (e) => { pushUndo(); tier.startsPerHour = numOrBlank(e.target.value, 0, 60); renderAll(); });
    on('t-start-k', 'change', (e) => { pushUndo(); tier.startCurrentMultiple = numOrBlank(e.target.value, 1, 10); renderAll(); });
    on('t-start-t', 'change', (e) => { pushUndo(); tier.startTimeS = numOrBlank(e.target.value, 0, 120); renderAll(); });
    on('t-noload', 'change', (e) => { pushUndo(); tier.noLoadCurrentPct = numOrBlank(e.target.value, 0, 80); renderAll(); });
    on('t-vsd-thdi', 'change', (e) => { pushUndo(); tier.vsdThdiPct = numOrBlank(e.target.value, 0, 150); renderAll(); });
    on('t-vsd-reactor', 'change', (e) => { pushUndo(); tier.vsdInputReactor = e.target.value; window.SGPhysics.syncVsdAccessories(tier); renderAll(); });
    on('t-vsd-output', 'change', (e) => { pushUndo(); tier.vsdOutputFilter = e.target.value; window.SGPhysics.syncVsdAccessories(tier); renderAll(); });
    on('t-vsd-emc', 'change', (e) => { pushUndo(); tier.vsdEmcFilter = e.target.value === '1'; window.SGPhysics.syncVsdAccessories(tier); renderAll(); });
    on('t-pf', 'change', (e) => { pushUndo(); tier.powerFactor = Math.min(1, Math.max(0.1, Number(e.target.value) || 0.85)); renderAll(); });
    on('t-eff', 'change', (e) => { pushUndo(); tier.efficiency = Math.min(1, Math.max(0.1, Number(e.target.value) || 0.93)); renderAll(); });
    on('t-amps', 'change', (e) => { pushUndo(); tier.operatingCurrentA = Math.max(0, Number(e.target.value) || 0); renderAll(); });

    on('t-template', 'change', (e) => {
      const tpl = project.deviceLibrary.find((x) => x.id === e.target.value);
      if (!tpl) return;
      pushUndo();
      const c = window.SGCatalog.cloneTemplate(tpl);
      const hadExistingLoad =
        (tier.loadInputMode === 'kw' && Number(tier.loadKw) > 0) ||
        (tier.loadInputMode !== 'kw' && Number(tier.operatingCurrentA) > 0);
      tier.templateId = c.id;
      tier.category = c.category;
      tier.manufacturer = c.manufacturer || 'Generic IEC';
      tier.modelSeries = c.modelSeries || '';
      tier.frameSize = c.frameSize || c.modelSeries || '';
      tier.fuseLinkId = c.fuseLinkId || (c.category === 'HRC Fuse-Switch' ? c.id : 'none');
      tier.switchFrameA = c.switchFrameA || (window.SGCatalog.getSwitchFrameSpec ? window.SGCatalog.getSwitchFrameSpec(c.ratedCurrentA).frameA : c.ratedCurrentA);
      tier.sourceRef = c.sourceRef || '';
      tier.sourceUrl = c.sourceUrl || '';
      tier.role = c.role || 'feeder';
      tier.description = c.name;
      tier.ratedCurrentA = c.ratedCurrentA;
      tier.ratedLossW = c.ratedLossW;
      tier.fixedLossW = c.fixedLossW || 0;
      tier.subComponents = c.subComponents || null;
      tier.heightMm = c.defaultHeightMm || tier.heightMm;
      if (c.phases) {
        tier.phases = c.phases;
      }
      tier.templatePoles = c.phases === '1P' ? 1 : c.phases === '2P' ? 2 : 3;
      // Preserve user's entered actual load (e.g. 75 kW motor when swapping to a 160A HRC fuse);
      // only populate defaultKw if no actual load has been entered yet.
      if (c.defaultKw && !hadExistingLoad) {
        tier.loadInputMode = 'kw';
        tier.loadKw = c.defaultKw;
      }
      window.SGPhysics.syncVsdAccessories(tier);
      if (tier.role === 'interconnector') {
        if (tier.n1TransferCurrentA == null) tier.n1TransferCurrentA = 850;
        if (!col.verticalBusbar) {
          col.verticalBusbar = Object.assign(JSON.parse(JSON.stringify(project.mainBusbar)), { label: 'Interconnector Riser' });
        }
      }
      renderAll();
    });

    on('t-up', 'click', () => {
      if (tierIdx <= 0) return;
      pushUndo();
      const tmp = col.tiers[tierIdx - 1];
      col.tiers[tierIdx - 1] = col.tiers[tierIdx];
      col.tiers[tierIdx] = tmp;
      selection = { type: 'tier', colIndex: colIdx, tierIndex: tierIdx - 1 };
      renderAll();
    });
    on('t-down', 'click', () => {
      if (tierIdx >= col.tiers.length - 1) return;
      pushUndo();
      const tmp = col.tiers[tierIdx + 1];
      col.tiers[tierIdx + 1] = col.tiers[tierIdx];
      col.tiers[tierIdx] = tmp;
      selection = { type: 'tier', colIndex: colIdx, tierIndex: tierIdx + 1 };
      renderAll();
    });
    on('t-dup', 'click', () => {
      pushUndo();
      const copy = JSON.parse(JSON.stringify(tier));
      copy.id = window.SGState.uid('tier');
      copy.tag = tier.tag + '-B';
      col.tiers.splice(tierIdx + 1, 0, copy);
      selection = { type: 'tier', colIndex: colIdx, tierIndex: tierIdx + 1 };
      renderAll();
    });
    on('t-del', 'click', () => {
      pushUndo();
      col.tiers.splice(tierIdx, 1);
      selection = { type: 'column', colIndex: colIdx };
      renderAll();
    });

    container.querySelectorAll('[data-sc-field]').forEach((inp) => {
      inp.addEventListener('change', () => {
        pushUndo();
        const sIdx = Number(inp.dataset.scIdx);
        const field = inp.dataset.scField;
        const sc = tier.subComponents[sIdx];
        if (!sc) return;
        sc[field] = field === 'name' ? inp.value : Number(inp.value) || 0;
        tier.ratedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0);
        tier.fixedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.fixedLossW) || 0), 0);
        renderAll();
      });
    });

    container.querySelectorAll('[data-sc-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushUndo();
        tier.subComponents.splice(Number(btn.dataset.scDel), 1);
        if (tier.subComponents.length === 0) {
          tier.subComponents = null;
        } else {
          tier.ratedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0);
          tier.fixedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.fixedLossW) || 0), 0);
        }
        renderAll();
      });
    });

    on('t-add-subcomp', 'click', () => {
      pushUndo();
      tier.subComponents.push({ name: 'Aux / Component', ratedCurrentA: tier.ratedCurrentA, ratedLossW: 10, fixedLossW: 2 });
      tier.ratedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.ratedLossW) || 0), 0);
      tier.fixedLossW = tier.subComponents.reduce((a, b) => a + (Number(b.fixedLossW) || 0), 0);
      renderAll();
    });

    on('t-convert-subcomp', 'click', () => {
      pushUndo();
      tier.subComponents = [
        { name: tier.category + ' Main Poles', ratedCurrentA: tier.ratedCurrentA, ratedLossW: tier.ratedLossW, fixedLossW: 0 },
        { name: 'Control / Aux Coil', ratedCurrentA: tier.ratedCurrentA, ratedLossW: 0, fixedLossW: tier.fixedLossW || 5 },
      ];
      renderAll();
    });
  }

  // --- TAB 3: Schedules & Audit View ---
  function renderSchedulesView(evalRes, allScenarios) {
    const el = document.getElementById('schedules-container');
    const hr = evalRes.hbbRes;
    const bb = project.mainBusbar;
    const maxScenarioW = Math.max(100, ...allScenarios.map((s) => s.result.totals.grandTotalW));
    const cmp = window.SGPhysics.evaluatePreviousMethodComparison(project, evalRes);
    const ct = cmp.totals;
    const pinned = project.pinnedBaseline || null;

    el.innerHTML = `
      <div class="card">
        <h3>
          Previous Screening Method vs. New IEC 60439 / 61439 Method — Comparison &amp; Justification
          <div class="action-row">
            <button class="btn btn-sm btn-secondary" id="sched-pin-baseline" title="Pin current switchboard totals as your custom baseline before making physical changes">📌 ${pinned ? 'Update Pinned Baseline' : 'Pin Current Board as Baseline'}</button>
            ${pinned ? `<button class="btn btn-sm btn-secondary" id="sched-clear-pin" title="Clear pinned custom baseline">✕ Clear Pin</button>` : ''}
            <button class="btn btn-sm btn-primary" id="sched-export-word" title="Download Word Calc Note (.doc) including this Comparison & Justification Bridge">📝 Export Comparison Word (.doc)</button>
          </div>
        </h3>
        ${
          pinned
            ? `<div class="notice-box" style="margin-bottom:8px;border-left:3px solid var(--accent);">
                <strong>📌 Pinned Baseline (${esc(pinned.label)} · ${esc(pinned.savedAt)}):</strong>
                Base <strong>${Number(pinned.baseKW || 0).toFixed(3)} kW</strong> (Design +${pinned.marginPct}%: <strong>${Number(pinned.designKW || 0).toFixed(3)} kW</strong>) →
                Current Base <strong>${evalRes.totals.grandTotalKW.toFixed(3)} kW</strong> (Design: <strong>${ct.newDesignKW.toFixed(3)} kW</strong>) ·
                Net Change: <strong style="color:${ct.newDesignKW <= Number(pinned.designKW || 0) ? '#4ade80' : 'var(--warm)'};">${(ct.newDesignKW - Number(pinned.designKW || 0)) >= 0 ? '+' : ''}${(ct.newDesignKW - Number(pinned.designKW || 0)).toFixed(3)} kW</strong>
              </div>`
            : ''
        }
        <table class="data-table" style="font-size:11.5px;">
          <thead>
            <tr>
              <th>Category</th>
              <th class="num">Previous Method (W)</th>
              <th class="num">New IEC Method (W)</th>
              <th class="num">Change (W / %)</th>
              <th>What Changed &amp; Engineering Justification</th>
            </tr>
          </thead>
          <tbody>
            ${cmp.rows
              .map(
                (r) => `
              <tr>
                <td><strong>${esc(r.label)}</strong></td>
                <td class="num">${r.prevW.toFixed(1)}</td>
                <td class="num"><strong>${r.newW.toFixed(1)}</strong></td>
                <td class="num" style="color:${r.deltaW <= 0 ? '#4ade80' : 'var(--warm)'};font-weight:700;">${r.deltaW >= 0 ? '+' : ''}${r.deltaW.toFixed(1)} W${r.prevW > 0.1 ? ` (${r.deltaPct >= 0 ? '+' : ''}${r.deltaPct.toFixed(0)}%)` : ''}</td>
                <td style="font-size:11px;color:var(--text-1);">${esc(r.reason)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td>Switchboard Base / Design (+${cmp.marginPct}%)</td>
              <td class="num">${ct.prevBaseKW.toFixed(3)} / ${ct.prevDesignKW.toFixed(3)} kW</td>
              <td class="num">${ct.newBaseKW.toFixed(3)} / ${ct.newDesignKW.toFixed(3)} kW</td>
              <td class="num" style="color:${ct.deltaDesignKW <= 0 ? '#4ade80' : 'var(--warm)'};">${ct.deltaDesignKW >= 0 ? '+' : ''}${ct.deltaDesignKW.toFixed(3)} kW (${ct.deltaDesignPct.toFixed(1)}%)</td>
              <td style="font-size:11px;">Room Airflow: ${ct.prevRoomVent.reqFlowLs.toFixed(0)} → <strong>${ct.newRoomVent.reqFlowLs.toFixed(0)} L/s</strong> (${ct.prevRoomVent.ach.toFixed(1)} → <strong>${ct.newRoomVent.ach.toFixed(1)} ACH</strong>)</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="card">
        <h3>
          4-Scenario Heat Output Comparison (kW)
          <button class="explain-chip" data-explain-direct="kpi.grandTotal">Analyse Active Scenario ↗</button>
        </h3>
        <div class="bar-chart">
          ${allScenarios
            .map((sc) => {
              const t = sc.result.totals;
              const pct = (w) => ((w / maxScenarioW) * 100).toFixed(2);
              const activeStyle = sc.id === evalRes.scenario ? 'color:var(--accent);font-weight:700;' : '';
              return `
                <div class="bar-row clickable" data-switch-and-explain="${sc.id}" title="Click to switch to ${esc(sc.label)} and analyse">
                  <div style="${activeStyle}">${esc(sc.label)}</div>
                  <div class="bar-track" title="Total: ${t.grandTotalKW.toFixed(3)} kW">
                    <div class="bar-seg-busbar" style="width:${pct(t.totalBusbarW)}%" title="Busbars & Joints: ${t.totalBusbarW.toFixed(0)} W"></div>
                    <div class="bar-seg-incomer" style="width:${pct(t.totalIncomerDevicesW)}%" title="Incomers/Couplers: ${t.totalIncomerDevicesW.toFixed(0)} W"></div>
                    <div class="bar-seg-starter" style="width:${pct(t.totalStarterDevicesW)}%" title="Starters/VSDs: ${t.totalStarterDevicesW.toFixed(0)} W"></div>
                    <div class="bar-seg-feeder" style="width:${pct(t.totalFeederDevicesW)}%" title="MCCB/Fuse Feeders: ${t.totalFeederDevicesW.toFixed(0)} W"></div>
                    <div class="bar-seg-interconn" style="width:${pct(t.totalInterconnectorDeviceW + t.totalInterconnectorCableW)}%" title="Interconnector: ${(t.totalInterconnectorDeviceW + t.totalInterconnectorCableW).toFixed(0)} W"></div>
                    <div class="bar-seg-aux" style="width:${pct(t.totalAuxW)}%" title="Auxiliaries: ${t.totalAuxW.toFixed(0)} W"></div>
                  </div>
                  <div style="text-align:right;font-family:var(--font-mono);font-weight:700;color:var(--warm);">${t.grandTotalKW.toFixed(3)} kW</div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-swatch bar-seg-busbar"></span>Busbars &amp; Joints</span>
          <span class="legend-item"><span class="legend-swatch bar-seg-incomer"></span>Incomers / Couplers</span>
          <span class="legend-item"><span class="legend-swatch bar-seg-starter"></span>Motor Starters &amp; VSDs</span>
          <span class="legend-item"><span class="legend-swatch bar-seg-feeder"></span>Outgoing MCCBs/Fuses</span>
          <span class="legend-item"><span class="legend-swatch bar-seg-interconn"></span>Interconnector (Device + Cable)</span>
          <span class="legend-item"><span class="legend-swatch bar-seg-aux"></span>Auxiliaries</span>
        </div>
      </div>

      <div class="card">
        <h3>
          Main Horizontal Busbar Physics Audit <span class="card-subtitle">${esc(bb.certRef)}</span>
          <button class="explain-chip" data-explain-hbb="1">Step-by-Step Derivation ↗</button>
        </h3>
        <div class="physics-grid">
          <div class="physics-box explainable" data-explain-hbb="1">
            <div class="p-lbl">Construction / Area</div>
            <div class="p-val">${bb.barsPerPhase} × ${bb.widthMm} × ${bb.thicknessMm} mm</div>
            <div class="p-note">${hr.areaMm2} mm² / phase · ${hr.material.shortName} · Rated ${bb.ratedCurrentA}A</div>
          </div>
          <div class="physics-box explainable" data-explain-hbb="1">
            <div class="p-lbl">DC Resistance (20°C → ${hr.tempC}°C)</div>
            <div class="p-val">${hr.rDc20_uOhmPerM.toFixed(2)} → ${hr.rDcT_uOhmPerM.toFixed(2)} µΩ/m</div>
            <div class="p-note">Temp factor ×${hr.tempFactor.toFixed(3)} · Click to inspect ↗</div>
          </div>
          <div class="physics-box explainable" data-explain-hbb="1">
            <div class="p-lbl">AC Conversion Factor (${hr.acFactorMode})</div>
            <div class="p-val">k_AC = ${hr.kAcUsed.toFixed(3)}</div>
            <div class="p-note">Calc: 1 + ${hr.ys.toFixed(3)} + ${hr.yp.toFixed(3)} + ${hr.ye.toFixed(2)} = ${hr.kAcCalculated.toFixed(3)} (δ=${hr.skinDepthMm.toFixed(1)}mm)</div>
          </div>
          <div class="physics-box explainable" data-explain-hbb="1">
            <div class="p-lbl">AC Resistance &amp; Rated W/m</div>
            <div class="p-val">${hr.rAcT_uOhmPerM.toFixed(2)} µΩ/m</div>
            <div class="p-note">At ${bb.ratedCurrentA}A (3-Ph): ${evalRes.hbbRatedWPerM.toFixed(1)} W/m · Analyse ↗</div>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Horizontal Busbar Segments (W/m &amp; Segment Losses) <span class="card-subtitle">Click any row to analyse its span length, current &amp; W/m derivation</span></h3>
        <table class="data-table">
          <thead>
            <tr>
              <th>From Column</th>
              <th>To Column</th>
              <th class="num">Length (m)</th>
              <th class="num">Current (A)</th>
              <th class="num">% Rating</th>
              <th class="num">Per Phase (W/m)</th>
              <th class="num">3-Phase (W/m)</th>
              <th class="num">Busbar (W)</th>
              <th class="num">Splice Joint (W)</th>
              <th class="num">Total (W)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${evalRes.hbbSegments
              .map(
                (s, sIdx) => `
              <tr class="clickable" data-explain-hbb-seg="${sIdx}">
                <td>${esc(s.fromColName)}</td>
                <td>${esc(s.toColName)}</td>
                <td class="num">${s.lengthM.toFixed(2)}</td>
                <td class="num">${s.direction === 'right' ? '→ ' : '← '}${s.currentA.toFixed(1)}</td>
                <td class="num" style="color:${s.utilizationPct > 100 ? 'var(--danger)' : 'inherit'}">${s.utilizationPct.toFixed(1)}%</td>
                <td class="num">${s.wPerMPhase.toFixed(1)}</td>
                <td class="num">${s.wPerMTotal.toFixed(1)}</td>
                <td class="num">${s.lossW.toFixed(1)}</td>
                <td class="num">${s.jointLossW.toFixed(1)}</td>
                <td class="num"><strong>${s.totalSegW.toFixed(1)}</strong></td>
                <td><span class="explain-chip">Analyse</span></td>
              </tr>`
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">Total Horizontal Busbar</td>
              <td class="num">${evalRes.totals.totalHbbLenM.toFixed(2)}</td>
              <td class="num">Max ${evalRes.totals.maxHbbCurrentA.toFixed(0)}</td>
              <td></td>
              <td></td>
              <td class="num">Max ${evalRes.totals.maxHbbWPerM.toFixed(1)}</td>
              <td class="num">${evalRes.totals.totalHbbLossW.toFixed(1)}</td>
              <td class="num">${evalRes.hbbSegments.reduce((a, b) => a + b.jointLossW, 0).toFixed(1)}</td>
              <td class="num">${(evalRes.totals.totalHbbLossW + evalRes.hbbSegments.reduce((a, b) => a + b.jointLossW, 0)).toFixed(1)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="card">
        <h3>Vertical Dropper Busbar Segments (Multi-Tier Take-Offs) <span class="card-subtitle">Click any row to analyse tapering current &amp; take-off length</span></h3>
        <table class="data-table">
          <thead>
            <tr>
              <th>Column</th>
              <th>Span (From → To)</th>
              <th class="num">Take-off EL (mm)</th>
              <th class="num">Span Length (m)</th>
              <th class="num">Current (A)</th>
              <th class="num">% Rating</th>
              <th class="num">3-Phase (W/m)</th>
              <th class="num">Segment Loss (W)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${evalRes.vbbSegments
              .map(
                (s, vIdx) => `
              <tr class="clickable" data-explain-vbb-seg="${vIdx}">
                <td>${esc(s.colName)}</td>
                <td>${esc(s.fromLabel)} → ${esc(s.toLabel)}</td>
                <td class="num">+${s.takeoffElevationMm}</td>
                <td class="num">${s.lengthM.toFixed(2)}</td>
                <td class="num">${s.currentA.toFixed(1)}</td>
                <td class="num" style="color:${s.utilizationPct > 100 ? 'var(--danger)' : 'inherit'}">${s.utilizationPct.toFixed(1)}%</td>
                <td class="num">${s.wPerMTotal.toFixed(1)}</td>
                <td class="num"><strong>${s.lossW.toFixed(1)}</strong></td>
                <td><span class="explain-chip">Analyse</span></td>
              </tr>`
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="3">Total Vertical Droppers</td>
              <td class="num">${evalRes.totals.totalVbbLenM.toFixed(2)}</td>
              <td></td>
              <td></td>
              <td class="num">Max ${evalRes.totals.maxVbbWPerM.toFixed(1)}</td>
              <td class="num">${evalRes.totals.totalVbbLossW.toFixed(1)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="card">
        <h3>Protective Devices, Starters &amp; Interconnector Schedule <span class="card-subtitle">Click a row to edit in Inspector, or click "Analyse" for step-by-step calculation breakdown</span></h3>
        <table class="data-table">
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
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${evalRes.deviceRows
              .map((r) => {
                const badgeCls =
                  r.role === 'interconnector'
                    ? 'status-interconn'
                    : r.role === 'spacer'
                    ? 'status-standby'
                    : r.status === 'future'
                    ? 'status-future'
                    : r.isActive
                    ? 'status-active'
                    : 'status-standby';
                return `
                  <tr class="clickable" data-jump-tier="${r.colIndex}:${r.tierIndex}">
                    <td>${esc(r.colName.split(' ')[0])}</td>
                    <td><strong>${esc(r.tag)}</strong></td>
                    <td>${esc(r.description)}</td>
                    <td>${esc(r.category)}</td>
                    <td><span class="status-tag ${badgeCls}">${r.role === 'interconnector' ? (r.isActive ? 'N-1 TX' : 'IC IDLE') : r.role === 'spacer' ? 'SPARE' : r.status}</span></td>
                    <td class="num">${r.role === 'spacer' ? '—' : r.ratedCurrentA}</td>
                    <td class="num">${r.iOp.toFixed(1)}</td>
                    <td class="num">${r.role === 'spacer' ? '—' : (r.loadRatio * r.loadRatio).toFixed(2)}</td>
                    <td class="num">${r.fixedLossW.toFixed(1)}</td>
                    <td class="num">${r.varLossW.toFixed(1)}</td>
                    <td class="num">${(r.takeoffLossW + r.cableLossW).toFixed(1)}</td>
                    <td class="num"><strong>${r.totalRowW.toFixed(1)}</strong></td>
                    <td><button class="explain-chip" data-explain-tier="${r.colIndex}:${r.tierIndex}">Analyse</button></td>
                  </tr>`;
              })
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="8">Total Devices, Starters, Take-offs &amp; Interconnector Cable</td>
              <td class="num">${evalRes.deviceRows.reduce((a, b) => a + b.fixedLossW, 0).toFixed(1)}</td>
              <td class="num">${evalRes.deviceRows.reduce((a, b) => a + b.varLossW, 0).toFixed(1)}</td>
              <td class="num">${evalRes.deviceRows.reduce((a, b) => a + b.takeoffLossW + b.cableLossW, 0).toFixed(1)}</td>
              <td class="num">${evalRes.deviceRows.reduce((a, b) => a + b.totalRowW, 0).toFixed(1)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>

        <div class="notice-box">
          <strong>Engineering Basis Note:</strong> Device variable losses are scaled using IEC TR 60890 Joule scaling
          <code>P_op = P_fixed + P_n × (I_op / I_n)²</code> (and IGBT load-curve approximation for VSDs).
          Board-level Rated Diversity Factor (RDF = ${(project.config.diversityFactorRDF * 100).toFixed(0)}%) is applied when summing local feeder currents onto vertical and horizontal busbars; N-1 interconnector transfer current is applied at 100%.
        </div>
      </div>
    `;

    const pinBtn = document.getElementById('sched-pin-baseline');
    if (pinBtn) {
      pinBtn.addEventListener('click', () => {
        pushUndo();
        project.pinnedBaseline = {
          label: `${project.meta.projectName} (${evalRes.scenario})`,
          savedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
          baseKW: evalRes.totals.grandTotalKW,
          designKW: ct.newDesignKW,
          prevDesignKW: ct.prevDesignKW,
          marginPct: cmp.marginPct,
        };
        renderAll();
      });
    }
    const clearPinBtn = document.getElementById('sched-clear-pin');
    if (clearPinBtn) {
      clearPinBtn.addEventListener('click', () => {
        pushUndo();
        project.pinnedBaseline = null;
        renderAll();
      });
    }
    const schedWordBtn = document.getElementById('sched-export-word');
    if (schedWordBtn) {
      schedWordBtn.addEventListener('click', () => {
        window.SGReport.exportWordCalcNote(project, evalRes, allScenarios, null);
        const orig = schedWordBtn.textContent;
        schedWordBtn.textContent = '✓ Word Downloaded!';
        setTimeout(() => (schedWordBtn.textContent = orig), 1800);
      });
    }

    el.querySelectorAll('[data-explain-direct]').forEach((btn) => {
      btn.addEventListener('click', () => openExplain(btn.dataset.explainDirect));
    });
    el.querySelectorAll('[data-switch-and-explain]').forEach((row) => {
      row.addEventListener('click', () => {
        project.activeScenario = row.dataset.switchAndExplain;
        renderAll(true);
        openExplain('kpi.grandTotal');
      });
    });
    el.querySelectorAll('[data-explain-hbb]').forEach((box) => {
      box.addEventListener('click', () => openExplain('busbar.physics', { scope: 'main' }));
    });
    el.querySelectorAll('[data-explain-hbb-seg]').forEach((row) => {
      row.addEventListener('click', () => openExplain('hbb.segment', { segIndex: Number(row.dataset.explainHbbSeg) }));
    });
    el.querySelectorAll('[data-explain-vbb-seg]').forEach((row) => {
      row.addEventListener('click', () => openExplain('vbb.segment', { segIndex: Number(row.dataset.explainVbbSeg) }));
    });
    el.querySelectorAll('[data-explain-tier]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const [c, t] = btn.dataset.explainTier.split(':').map(Number);
        selection = { type: 'tier', colIndex: c, tierIndex: t };
        renderInspector(evalRes);
        openExplain('tier.loss', { colIndex: c, tierIndex: t });
      });
    });
    el.querySelectorAll('[data-jump-tier]').forEach((row) => {
      row.addEventListener('click', () => {
        const [c, t] = row.dataset.jumpTier.split(':').map(Number);
        selection = { type: 'tier', colIndex: c, tierIndex: t };
        renderInspector(evalRes);
      });
    });
    applyReorderableCards(el, 'scheduleCardOrder');
  }

  // --- TAB 4: Editable Device, Fuse & Starter Library (Sorted: Type -> Manufacturer -> Model -> Size) ---
  function renderLibraryView() {
    const el = document.getElementById('library-container');
    project.deviceLibrary = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary);
    const categories = ['ALL', ...Array.from(new Set(project.deviceLibrary.map((t) => t.category)))];
    const q = libSearchQuery.trim().toLowerCase();

    const filtered = project.deviceLibrary
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => {
        if (libFilterCategory !== 'ALL' && t.category !== libFilterCategory) return false;
        if (q && !`${t.category} ${t.manufacturer || ''} ${t.modelSeries || ''} ${t.name} ${t.ratedCurrentA} ${t.notes || ''} ${t.sourceRef || ''}`.toLowerCase().includes(q)) return false;
        return true;
      });

    const heightGuide = window.SGCatalog.COMPARTMENT_HEIGHT_GUIDE || [];
    const srcUrls = window.SGCatalog.SOURCE_URLS || {};

    el.innerHTML = `
      <div class="card">
        <h3>
          Typical UK Form 4 Type 7 Compartment Heights &amp; Thermal Derating Guide (BS EN 61439-2 / BEAMA)
          <div class="action-row">
            <a href="${esc(srcUrls.powellUk || 'https://www.powellind.com/products/low-voltage-switchgear')}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary" style="text-decoration:none;">Powell LV Switchgear ↗</a>
            <a href="${esc(srcUrls.actemiumUk || 'https://www.actemium.co.uk/')}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary" style="text-decoration:none;">Actemium UK ↗</a>
            <button id="lib-push-heights-btn" class="btn btn-sm btn-primary" title="Sync all matching compartments on your active board with your current library losses & heights">🔄 Sync Board from Library</button>
            <button id="lib-reset-defaults-btn" class="btn btn-sm btn-secondary" title="Return all library entries AND matching board compartments back to initially suggested Form 4 Type 7 heights, losses & specs (Undoable via Ctrl+Z)">↺ Reset All to Suggested Defaults</button>
          </div>
        </h3>
        <div class="notice-box" style="margin-bottom:8px;font-size:11.5px;">
          <strong>Form 4 Type 7 Busbar &amp; Thermal Derating Note:</strong> Under BS EN 61439-2 / BEAMA Form 4 Type 7 (e.g. Powell PowlCentre, Actemium UK), every functional unit has its own metallic-segregated terminal &amp; integral cable glanding chamber. Fuses are routinely housed one frame larger for heat dissipation (e.g. <strong>125A fuse in 160A / 300 mm compartment</strong>, <strong>160A fuse in 250A / 350 mm compartment</strong>), which directly governs stacked column heights and Vertical/Horizontal Busbar lengths.
        </div>
        <div style="overflow-x:auto;">
          <table class="data-table" style="font-size:11.5px;">
            <thead>
              <tr>
                <th>Device / Functional Unit Type</th>
                <th>Form 4 Type 7 Height</th>
                <th>Thermal-Upsized Frame / Module</th>
                <th>UK Panel-Builder Basis &amp; Evidence</th>
              </tr>
            </thead>
            <tbody>
              ${heightGuide
                .map(
                  (g) => `
                <tr>
                  <td><strong>${esc(g.type)}</strong></td>
                  <td style="font-family:var(--font-mono);color:var(--accent);font-weight:700;">${esc(g.heightMm)}</td>
                  <td>${esc(g.moduleSpec)}</td>
                  <td style="color:var(--text-2);">${esc(g.basis)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3>
          Editable IEC Protective Device, Eaton HRC Fuse &amp; Starter Library (${project.deviceLibrary.length} items · Sorted: Type → Manufacturer → Model → Size)
          <div class="action-row">
            <button id="lib-sync-btn" class="btn btn-sm btn-secondary" title="Ensure all latest ACBs (incl. 1250A IC), DOL, Star-Delta, Soft Starters, VSDs & Eaton 2A–1250A HRC fuses are loaded and sorted">↻ Sync &amp; Sort Library</button>
            <button id="lib-add-btn" class="btn btn-sm btn-primary">+ New Custom Device</button>
          </div>
        </h3>
        <div class="lib-typ-banner">
          <span><strong>Full Sorted Catalog:</strong></span>
          <span>ACBs 800–4000A (incl. 1250A IC)</span>
          <span>DOL 0.75–55 kW</span>
          <span>Star-Delta 11–160 kW</span>
          <span>Soft Starters 7.5–250 kW</span>
          <span>VSDs 0.75–250 kW</span>
          <span>Eaton NH gG HRC 2A–1250A</span>
        </div>
        <div class="lib-filter-bar">
          <input type="text" id="lib-search" value="${esc(libSearchQuery)}" placeholder="Search type, manufacturer, model or size (e.g. 1250A, 1250NHG4G, Star-Delta, Eaton)…" style="min-width:300px;" />
          ${categories
            .map(
              (cat) =>
                `<button class="btn btn-sm ${libFilterCategory === cat ? 'btn-primary' : 'btn-secondary'}" data-lib-cat="${esc(cat)}">${esc(cat)}</button>`
            )
            .join('')}
        </div>
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Manufacturer</th>
                <th>Model / Series</th>
                <th>Device Name &amp; Size</th>
                <th class="num"><span class="help-label" data-help="tier.in">In (A)</span></th>
                <th class="num"><span class="help-label" data-help="tier.pn">Pn (W)</span></th>
                <th class="num"><span class="help-label" data-help="tier.pfix">Fix (W)</span></th>
                <th class="num"><span class="help-label" data-help="tier.height">H (mm)</span></th>
                <th>Typical Height Basis</th>
                <th>Evidence / Datasheet Link (Optional)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  ({ t, idx }) => `
                <tr>
                  <td><input type="text" data-lib-idx="${idx}" data-lib-field="category" value="${esc(t.category)}" style="width:118px;" /></td>
                  <td><input type="text" data-lib-idx="${idx}" data-lib-field="manufacturer" value="${esc(t.manufacturer || 'Generic IEC')}" style="width:105px;" /></td>
                  <td><input type="text" data-lib-idx="${idx}" data-lib-field="modelSeries" value="${esc(t.modelSeries || '')}" style="width:140px;" /></td>
                  <td><input type="text" data-lib-idx="${idx}" data-lib-field="name" value="${esc(t.name)}" style="width:235px;" /></td>
                  <td class="num"><input type="number" data-lib-idx="${idx}" data-lib-field="ratedCurrentA" value="${t.ratedCurrentA}" style="width:88px;" /></td>
                  <td class="num"><input type="number" data-lib-idx="${idx}" data-lib-field="ratedLossW" value="${t.ratedLossW}" style="width:92px;" /></td>
                  <td class="num"><input type="number" data-lib-idx="${idx}" data-lib-field="fixedLossW" value="${t.fixedLossW || 0}" style="width:82px;" /></td>
                  <td class="num"><input type="number" data-lib-idx="${idx}" data-lib-field="defaultHeightMm" value="${t.defaultHeightMm || 250}" style="width:86px;" /></td>
                  <td style="font-size:10.5px;color:var(--text-2);min-width:170px;">${esc(t.heightRef || window.SGCatalog.getTypicalHeightEvidence(t))}</td>
                  <td>
                    <div style="display:flex;gap:4px;align-items:center;">
                      <input type="url" data-lib-idx="${idx}" data-lib-field="sourceUrl" value="${esc(t.sourceUrl || '')}" placeholder="https://… (optional)" title="${esc(t.sourceRef || 'Optional datasheet / standard evidence URL')}" style="width:145px;" />
                      ${t.sourceUrl ? `<a href="${esc(t.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary" style="padding:2px 6px;text-decoration:none;" title="${esc(t.sourceRef || t.sourceUrl)}">🔗</a>` : ''}
                    </div>
                  </td>
                  <td><button class="btn btn-sm btn-danger" data-lib-del="${idx}">×</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const pushLibBtn = document.getElementById('lib-push-heights-btn');
    if (pushLibBtn) {
      pushLibBtn.addEventListener('click', () => syncTiersFromLibrary(null, pushLibBtn));
    }
    const resetDefBtn = document.getElementById('lib-reset-defaults-btn');
    if (resetDefBtn) {
      resetDefBtn.addEventListener('click', () => resetDevicesToSuggestedDefaults(resetDefBtn));
    }

    document.getElementById('lib-search').addEventListener('input', (e) => {
      libSearchQuery = e.target.value;
      renderLibraryView();
      const s = document.getElementById('lib-search');
      if (s) {
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      }
    });

    el.querySelectorAll('[data-lib-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        libFilterCategory = btn.dataset.libCat;
        renderLibraryView();
      });
    });

    document.getElementById('lib-sync-btn').addEventListener('click', () => {
      pushUndo();
      project.deviceLibrary = window.SGState.syncLibraryWithDefaults(project.deviceLibrary);
      renderAll();
    });

    el.querySelectorAll('[data-lib-field]').forEach((inp) => {
      inp.addEventListener('change', () => {
        pushUndo();
        const idx = Number(inp.dataset.libIdx);
        const f = inp.dataset.libField;
        const item = project.deviceLibrary[idx];
        if (!item) return;
        const textFields = ['name', 'category', 'manufacturer', 'modelSeries', 'sourceUrl', 'sourceRef'];
        item[f] = textFields.includes(f) ? inp.value.trim() : Number(inp.value) || 0;
        if (f === 'ratedLossW' && item.subComponents) item.subComponents = null;
        if (f === 'category' || f === 'manufacturer' || f === 'modelSeries' || f === 'ratedCurrentA') {
          if (f === 'ratedCurrentA' && !item.defaultKw) item.sizeValue = item.ratedCurrentA;
          project.deviceLibrary = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary);
          renderAll();
        } else if (f === 'sourceUrl') {
          renderLibraryView();
          window.SGState.saveProject(project);
        } else {
          window.SGState.saveProject(project);
        }
      });
    });

    el.querySelectorAll('[data-lib-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (project.deviceLibrary.length <= 1) return;
        pushUndo();
        project.deviceLibrary.splice(Number(btn.dataset.libDel), 1);
        renderAll();
      });
    });

    document.getElementById('lib-add-btn').addEventListener('click', () => {
      pushUndo();
      project.deviceLibrary.push({
        id: window.SGState.uid('tpl'),
        category: 'MCCB',
        manufacturer: 'Custom Manufacturer',
        modelSeries: 'Custom Series',
        sizeValue: 250,
        sizeLabel: '250 A',
        name: 'Custom Device 250A (Manufacturer Data)',
        role: 'feeder',
        ratedCurrentA: 250,
        ratedLossW: 45,
        fixedLossW: 3,
        defaultHeightMm: 250,
        notes: 'Custom manufacturer entry',
        sourceRef: '',
        sourceUrl: '',
      });
      project.deviceLibrary = window.SGCatalog.sortDeviceLibrary(project.deviceLibrary);
      renderAll();
    });
  }

  // --- TAB 5: Global Board & Standards Config ---
  function renderConfigView() {
    const el = document.getElementById('config-container');
    const c = project.config;
    const m = project.meta;

    el.innerHTML = `
      <div class="card">
        <h3>Project Metadata</h3>
        <div class="form-grid">
          <div class="field">
            ${lbl('Project / Switchboard Name', 'cfg.projName')}
            <input type="text" id="cfg-proj-name" value="${esc(m.projectName)}" placeholder="e.g. MSB-A — Main LV Switchboard" />
            <span class="field-hint">Ex: MSB-A — Main LV Switchboard (Firm Supply A)</span>
          </div>
          <div class="field">
            ${lbl('Document / Calc Reference', 'cfg.projNum')}
            <input type="text" id="cfg-proj-num" value="${esc(m.projectNumber)}" placeholder="e.g. CEI-TH-001" />
            <span class="field-hint">Used in PDF header &amp; exported filenames</span>
          </div>
          <div class="field">
            ${lbl('Engineer', 'cfg.eng')}
            <input type="text" id="cfg-eng" value="${esc(m.engineer)}" placeholder="e.g. CE&I Engineering" />
            <span class="field-hint">Author shown on printed calculation sheet</span>
          </div>
          <div class="field">
            ${lbl('Revision', 'cfg.rev')}
            <input type="text" id="cfg-rev" value="${esc(m.revision)}" placeholder="e.g. Rev A / P01" />
            <span class="field-hint">Ex: Rev A (Preliminary), Rev C01 (Construction)</span>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Electrical System &amp; IEC 61439 Diversity Basis</h3>
        <div class="form-grid-3">
          <div class="field">
            ${lbl('System Voltage V_LL (V)', 'cfg.v')}
            <input type="number" id="cfg-v" value="${c.voltageV}" step="5" placeholder="400" />
            <span class="field-hint">Typ: 400 V (IEC/EU) or 415 V (UK)</span>
          </div>
          <div class="field">
            ${lbl('Frequency (Hz)', 'cfg.f')}
            <select id="cfg-f">
              <option value="50" ${c.frequencyHz === 50 ? 'selected' : ''}>50 Hz (IEC / UK / EU)</option>
              <option value="60" ${c.frequencyHz === 60 ? 'selected' : ''}>60 Hz</option>
            </select>
            <span class="field-hint">Drives AC skin depth δ (~10.2 mm @ 50Hz Cu)</span>
          </div>
          <div class="field">
            ${lbl('System Poles', 'cfg.poles')}
            <select id="cfg-poles">
              <option value="3P+N" ${c.poles === '3P+N' ? 'selected' : ''}>3P+N (4-Wire)</option>
              <option value="3P" ${c.poles === '3P' ? 'selected' : ''}>3P (3-Wire)</option>
            </select>
            <span class="field-hint">Typ: 3P+N for mixed sub-DB &amp; MCC boards</span>
          </div>
          <div class="field">
            ${lbl('Neutral Current Ratio (I_N / I_ph)', 'cfg.nratio')}
            <input type="number" id="cfg-nratio" value="${c.neutralCurrentRatio}" min="0" max="1" step="0.05" placeholder="0.10" />
            <span class="field-hint">Typ: 0.00 motors, 0.10–0.25 commercial/VSDs</span>
          </div>
          <div class="field">
            ${lbl('Board Diversity Factor (RDF)', 'cfg.rdf')}
            <input type="number" id="cfg-rdf" value="${c.diversityFactorRDF}" min="0.3" max="1.0" step="0.05" placeholder="0.90" />
            <span class="field-hint">IEC 61439 Table 101 typ: 0.8–0.9, 1.0 worst-case</span>
          </div>
          <div class="field">
            ${lbl('Global Future Load Growth (%)', 'cfg.growth')}
            <input type="number" id="cfg-growth" value="${c.globalFutureGrowthPct}" min="0" max="100" step="5" placeholder="15" />
            <span class="field-hint">Typ: 15–25% growth in Future scenarios</span>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>General Arrangement Dimensions, Joints &amp; Auxiliaries</h3>
        <div class="form-grid-3">
          <div class="field">
            ${lbl('Panel Height (mm)', 'cfg.h')}
            <input type="number" id="cfg-h" value="${c.panelHeightMm}" min="1400" max="2600" step="50" placeholder="2200" />
            <span class="field-hint">Typ: 2000–2200 mm LV switchboard</span>
          </div>
          <div class="field">
            ${lbl('Panel Depth (mm)', 'cfg.d')}
            <input type="number" id="cfg-d" value="${c.panelDepthMm}" min="400" max="1600" step="50" placeholder="800" />
            <span class="field-hint">Typ: 600–1000 mm (drives cooling Ae)</span>
          </div>
          <div class="field">
            ${lbl('HBB Chamber Height (mm)', 'cfg.hbbh')}
            <input type="number" id="cfg-hbbh" value="${c.hbbChamberHeightMm}" min="200" max="600" step="25" placeholder="350" />
            <span class="field-hint">Typ: 300–450 mm busbar chamber</span>
          </div>
          <div class="field">
            ${lbl('Horizontal Busbar Position', 'cfg.hbbpos')}
            <select id="cfg-hbbpos">
              <option value="top" ${c.hbbPosition === 'top' ? 'selected' : ''}>Top Busbar Chamber</option>
              <option value="bottom" ${c.hbbPosition === 'bottom' ? 'selected' : ''}>Bottom Busbar Chamber</option>
            </select>
            <span class="field-hint">Updates vertical dropper lengths to tiers</span>
          </div>
          <div class="field">
            ${lbl('Take-off Tail Length / Tier (m)', 'cfg.tail')}
            <input type="number" id="cfg-tail" value="${c.takeoffTailLengthM}" min="0" max="2" step="0.05" placeholder="0.35" />
            <span class="field-hint">Typ: 0.25–0.50 m copper link to breaker</span>
          </div>
          <div class="field">
            ${lbl('Bolted Joint Resistance (µΩ)', 'cfg.joint')}
            <input type="number" id="cfg-joint" value="${c.jointResistanceUOhm}" min="0" max="30" step="1" placeholder="5" />
            <span class="field-hint">Typ: 3–10 µΩ per torqued Cu-Cu joint</span>
          </div>
          <div class="field">
            ${lbl('Panel Auxiliary Losses (W)', 'cfg.aux')}
            <input type="number" id="cfg-aux" value="${c.auxiliaryLossesW}" min="0" step="10" placeholder="120" />
            <span class="field-hint">Typ: 80–250 W (meters, PSU, PLC, lamps)</span>
          </div>
          <div class="field">
            ${lbl('Installation Type (IEC 60890 Ae)', 'cfg.inst')}
            <select id="cfg-inst">
              <option value="freestanding" ${c.installationType !== 'wall_backed' ? 'selected' : ''}>Freestanding (Front + Rear exposed)</option>
              <option value="wall_backed" ${c.installationType === 'wall_backed' ? 'selected' : ''}>Wall-Backed (Rear blocked)</option>
            </select>
            <span class="field-hint">Sets effective enclosure surface area Ae</span>
          </div>
          <div class="field">
            ${lbl('HVAC Safety Margin (%)', 'cfg.hvac')}
            <input type="number" id="cfg-hvac" value="${c.hvacSafetyMarginPct}" min="0" max="50" step="5" placeholder="15" />
            <span class="field-hint">Typ: 15–25% contingency for HVAC cooling</span>
          </div>
        </div>
      </div>
    `;

    const bind = (id, fn) => {
      const inp = document.getElementById(id);
      if (inp) inp.addEventListener('change', () => { pushUndo(); fn(inp.value); renderAll(); });
    };

    bind('cfg-proj-name', (v) => (m.projectName = v));
    bind('cfg-proj-num', (v) => (m.projectNumber = v));
    bind('cfg-eng', (v) => (m.engineer = v));
    bind('cfg-rev', (v) => (m.revision = v));
    bind('cfg-v', (v) => (c.voltageV = Number(v) || 400));
    bind('cfg-f', (v) => (c.frequencyHz = Number(v) || 50));
    bind('cfg-poles', (v) => (c.poles = v));
    bind('cfg-nratio', (v) => (c.neutralCurrentRatio = Math.max(0, Number(v) || 0)));
    bind('cfg-rdf', (v) => (c.diversityFactorRDF = Math.min(1, Math.max(0.2, Number(v) || 1))));
    bind('cfg-growth', (v) => (c.globalFutureGrowthPct = Math.max(0, Number(v) || 0)));
    bind('cfg-h', (v) => (c.panelHeightMm = Math.max(1200, Number(v) || 2200)));
    bind('cfg-d', (v) => (c.panelDepthMm = Math.max(400, Number(v) || 800)));
    bind('cfg-hbbh', (v) => (c.hbbChamberHeightMm = Math.max(200, Number(v) || 350)));
    bind('cfg-hbbpos', (v) => (c.hbbPosition = v));
    bind('cfg-tail', (v) => (c.takeoffTailLengthM = Math.max(0, Number(v) || 0)));
    bind('cfg-joint', (v) => (c.jointResistanceUOhm = Math.max(0, Number(v) || 0)));
    bind('cfg-aux', (v) => (c.auxiliaryLossesW = Math.max(0, Number(v) || 0)));
    bind('cfg-inst', (v) => (c.installationType = v));
    bind('cfg-hvac', (v) => (c.hvacSafetyMarginPct = Math.max(0, Number(v) || 0)));
  }

  // --- TAB 6: Configurable Report & Output Builder ---
  /** Wire a Cooling Estimate PDF / Excel button pair (toolbar and report tab). */
  function bindCoolingButtons(pdfId, xlsxId) {
    const bPdf = document.getElementById(pdfId);
    if (bPdf) {
      bPdf.addEventListener('click', () => {
        try {
          window.SGCoolingEstimate.openPrintable(project, project.activeScenario);
        } catch (err) {
          console.error(err);
          alert('Cooling estimate failed: ' + err.message);
        }
      });
    }
    const bX = document.getElementById(xlsxId);
    if (bX) {
      bX.addEventListener('click', () => {
        try {
          window.SGXlsxExport.exportCoolingEstimateExcel(project, project.activeScenario);
          const orig = bX.textContent;
          bX.textContent = '✓ Exported';
          setTimeout(() => (bX.textContent = orig), 2000);
        } catch (err) {
          console.error(err);
          alert('Cooling estimate export failed: ' + err.message);
        }
      });
    }
  }

  async function triggerExcelWorkbookExport(btnEl) {
    const orig = btnEl ? btnEl.textContent : '';
    try {
      if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Building .xlsx…'; }
      await window.SGXlsxExport.exportExcelWorkbook(project);
      if (btnEl) {
        btnEl.textContent = '✓ Excel Exported!';
        setTimeout(() => { btnEl.textContent = orig; btnEl.disabled = false; }, 2200);
      }
    } catch (err) {
      console.error('Excel export failed:', err);
      alert('Excel workbook export failed: ' + err.message);
      if (btnEl) { btnEl.textContent = orig; btnEl.disabled = false; }
    }
  }

  function triggerConfiguredPrint(evalRes, allScenarios) {
    const rcfg = window.SGState.ensureReportConfig(project);
    const isCalcNote = rcfg.outputFormat === 'calc_note' || project.appMode === 'simple';
    let pageStyle = document.getElementById('dynamic-print-page-style');
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'dynamic-print-page-style';
      document.head.appendChild(pageStyle);
    }
    const orient = isCalcNote ? 'portrait' : (rcfg.orientation || 'landscape');
    pageStyle.textContent = `@media print { @page { size: A4 ${orient}; margin: 12mm 14mm; } }`;

    if (isCalcNote) {
      const simRes = project.appMode === 'simple' ? window.SGPhysics.evaluateSimpleMode(project) : null;
      document.getElementById('print-report').innerHTML = window.SGReport.buildEngineeringCalcNoteHTML(
        project,
        evalRes,
        allScenarios,
        simRes
      );
    } else {
      document.getElementById('print-report').innerHTML = window.SGReport.buildPrintReportHTML(
        project,
        evalRes,
        allScenarios,
        'print-'
      );
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.print());
    });
  }

  function renderReportBuilderView(evalRes, allScenarios) {
    const host = document.getElementById('report-builder-container');
    if (!host) return;
    const rcfg = window.SGState.ensureReportConfig(project);
    const sec = rcfg.sections;

    const sectionItems = [
      { key: 'titleBlock', label: 'Title Block & Project Metadata' },
      { key: 'execSummary', label: 'Executive kW & Scenario Summary' },
      { key: 'categoryBreakdown', label: 'Heat Loss Breakdown by Category' },
      { key: 'busbarBasis', label: 'Busbar Electrical & Thermal Basis' },
      { key: 'workedBusbarSteps', label: 'Worked Step-by-Step Busbar Math' },
      { key: 'sldDiagram', label: 'Single Line Diagram (SLD)' },
      { key: 'gaDiagram', label: 'General Arrangement (GA Elevation)' },
      { key: 'columnSummary', label: 'Column-by-Column Heat Summary' },
      { key: 'hbbSchedule', label: 'Horizontal Busbar (HBB) Segments' },
      { key: 'vbbSchedule', label: 'Vertical Dropper (VBB) Segments' },
      { key: 'deviceSchedule', label: 'Devices, Eaton Fuses & Starters Table' },
      { key: 'deviceSubComponents', label: 'Expand Device Sub-Components (DOL/HRC)' },
      { key: 'enclosureAdvisory', label: 'IEC 60890 Surface & Heat Flux Advisory' },
      { key: 'roomVentilation', label: 'Switchroom Cooling, Airflow & ACH Verdict' },
      { key: 'methodologyAppendix', label: 'Governing Equations Appendix' },
      { key: 'signOffBlock', label: 'Custom Notes & Sign-Off Table' },
    ];

    let previewHtml = '';
    let rawTextOut = '';
    if (rcfg.outputFormat === 'calc_note') {
      const noteInner = window.SGReport.buildEngineeringCalcNoteHTML(project, evalRes, allScenarios, null);
      previewHtml = `<div class="report-paper portrait-preview">${noteInner}</div>`;
    } else if (rcfg.outputFormat === 'formatted') {
      const reportInner = window.SGReport.buildPrintReportHTML(project, evalRes, allScenarios, 'prev-');
      previewHtml = `<div class="report-paper ${rcfg.orientation === 'portrait' ? 'portrait-preview' : ''}">${reportInner}</div>`;
    } else {
      rawTextOut = window.SGReport.buildTextOrMarkdownReport(project, evalRes, allScenarios, rcfg.outputFormat === 'markdown');
      previewHtml = `<pre class="report-text-preview">${esc(rawTextOut)}</pre>`;
    }

    host.innerHTML = `
      <aside class="report-config-sidebar">
        <div class="insp-section">
          <div class="insp-section-title">1. Level of Detail Presets</div>
          <div class="report-preset-grid">
            <button class="btn btn-sm ${rcfg.preset === 'executive' ? 'btn-primary' : 'btn-secondary'}" data-rep-preset="executive">Executive / HVAC</button>
            <button class="btn btn-sm ${rcfg.preset === 'standard' ? 'btn-primary' : 'btn-secondary'}" data-rep-preset="standard">Standard Calc</button>
            <button class="btn btn-sm ${rcfg.preset === 'full_audit' ? 'btn-primary' : 'btn-secondary'}" data-rep-preset="full_audit">Full Audit + Steps</button>
            <button class="btn btn-sm ${rcfg.preset === 'drawings_only' ? 'btn-primary' : 'btn-secondary'}" data-rep-preset="drawings_only">Diagrams Pack</button>
          </div>
          <span class="field-hint">Pick a preset, then customise any section or format below.</span>
        </div>

        <div class="insp-section">
          <div class="insp-section-title">2. Output Format &amp; Presentation</div>
          <div class="form-grid">
            <div class="field">
              <label>Preview Format</label>
              <select id="rep-format">
                <option value="formatted" ${rcfg.outputFormat === 'formatted' ? 'selected' : ''}>Formatted / PDF</option>
                <option value="calc_note" ${rcfg.outputFormat === 'calc_note' ? 'selected' : ''}>Calc Note (Sec 6.1 / 6.2 / App A)</option>
                <option value="text" ${rcfg.outputFormat === 'text' ? 'selected' : ''}>Plain Text / Email</option>
                <option value="markdown" ${rcfg.outputFormat === 'markdown' ? 'selected' : ''}>Markdown (.md)</option>
              </select>
            </div>
            <div class="field">
              <label>PDF Orientation</label>
              <select id="rep-orient">
                <option value="landscape" ${rcfg.orientation !== 'portrait' ? 'selected' : ''}>A4 Landscape</option>
                <option value="portrait" ${rcfg.orientation === 'portrait' ? 'selected' : ''}>A4 Portrait</option>
              </select>
            </div>
            <div class="field">
              <label>Power Units</label>
              <select id="rep-units">
                <option value="both" ${rcfg.unitsMode === 'both' ? 'selected' : ''}>kW &amp; W (Both)</option>
                <option value="kw" ${rcfg.unitsMode === 'kw' ? 'selected' : ''}>kW Only</option>
                <option value="w" ${rcfg.unitsMode === 'w' ? 'selected' : ''}>Watts Only</option>
              </select>
            </div>
            <div class="field">
              <label>kW Precision</label>
              <select id="rep-dp">
                <option value="1" ${Number(rcfg.kwDecimals) === 1 ? 'selected' : ''}>1 decimal (0.0)</option>
                <option value="2" ${Number(rcfg.kwDecimals) === 2 ? 'selected' : ''}>2 decimals (0.00)</option>
                <option value="3" ${Number(rcfg.kwDecimals) === 3 ? 'selected' : ''}>3 decimals (0.000)</option>
              </select>
            </div>
            <div class="field">
              <label>Scenarios Shown</label>
              <select id="rep-scenarios">
                <option value="all" ${rcfg.scenarioScope !== 'active' ? 'selected' : ''}>All 4 Scenarios</option>
                <option value="active" ${rcfg.scenarioScope === 'active' ? 'selected' : ''}>Active Scenario Only</option>
              </select>
            </div>
            <div class="field">
              <label>Diagram Colours</label>
              <select id="rep-diag-theme">
                <option value="light" ${rcfg.diagramTheme !== 'active' ? 'selected' : ''}>Light CAD (Print)</option>
                <option value="active" ${rcfg.diagramTheme === 'active' ? 'selected' : ''}>Match App Theme</option>
              </select>
            </div>
          </div>
          <div class="report-check-list" style="margin-top:4px;">
            <label class="report-check-item"><input type="checkbox" id="rep-btu" ${rcfg.includeBtuHvac ? 'checked' : ''} /> Include BTU/hr &amp; HVAC Cooling Margin</label>
            <label class="report-check-item"><input type="checkbox" id="rep-breaks" ${rcfg.pageBreaks ? 'checked' : ''} /> Page Breaks Before Diagrams &amp; Schedules</label>
            <label class="report-check-item"><input type="checkbox" id="rep-inactive" ${rcfg.includeInactiveRows ? 'checked' : ''} /> Include Inactive / Future (OFF) &amp; Spare Rows</label>
          </div>
        </div>

        <div class="insp-section">
          <div class="insp-section-title">3. Sections to Include</div>
          <div class="report-check-list">
            ${sectionItems
              .map(
                (it) =>
                  `<label class="report-check-item"><input type="checkbox" data-rep-sec="${it.key}" ${sec[it.key] ? 'checked' : ''} /> ${esc(it.label)}</label>`
              )
              .join('')}
          </div>
          ${
            sec.gaDiagram
              ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);">
                  <span class="field-hint" style="display:block;margin-bottom:4px;">General Arrangement (GA) Diagram Layers:</span>
                  <div class="action-row">
                    <label class="report-check-item"><input type="checkbox" id="rep-ga-heat" ${rcfg.gaHeatmap ? 'checked' : ''} /> Heatmap</label>
                    <label class="report-check-item"><input type="checkbox" id="rep-ga-dims" ${rcfg.gaDims ? 'checked' : ''} /> Dims</label>
                    <label class="report-check-item"><input type="checkbox" id="rep-ga-bus" ${rcfg.gaBusbars ? 'checked' : ''} /> Busbars</label>
                  </div>
                </div>`
              : ''
          }
        </div>

        <div class="insp-section">
          <div class="insp-section-title">4. Custom Notes &amp; Sign-Off</div>
          <div class="field">
            <label>Notes / Assumptions on Report</label>
            <textarea id="rep-notes" rows="3" placeholder="Enter design basis notes or HVAC assumptions…">${esc(rcfg.customNotes || '')}</textarea>
          </div>
          <div class="form-grid">
            <div class="field"><label>Checked By</label><input type="text" id="rep-checked" value="${esc(rcfg.checkedBy || '')}" placeholder="Name / Initials" /></div>
            <div class="field"><label>Approved By</label><input type="text" id="rep-approved" value="${esc(rcfg.approvedBy || '')}" placeholder="Name / Initials" /></div>
          </div>
        </div>
      </aside>

      <section class="report-preview-pane">
        <div class="canvas-toolbar">
          <div class="toolbar-group">
            <button id="rep-btn-print" class="btn btn-sm btn-primary">🖨 Print / Save PDF</button>
            <button id="rep-btn-dl-word" class="btn btn-sm btn-primary" title="Download formatted Engineering Calculation Note (.doc for Microsoft Word) matching Section 6.1 / 6.2 / Appendix A">📝 Download Word (.doc)</button>
            <button id="rep-btn-cooling-pdf" class="btn btn-sm btn-primary" title="Short Switchroom Cooling Estimate (PDF): heat by source, evidence, natural vs mechanical vs active cooling and how much">❄ Cooling Estimate (PDF)</button>
            <button id="rep-btn-cooling-xlsx" class="btn btn-sm btn-primary" title="Short Switchroom Cooling Estimate as one-sheet Excel with live formulas">❄ Cooling Estimate (.xlsx)</button>
            <button id="rep-btn-dl-xlsx" class="btn btn-sm btn-primary">📊 Download Excel (.xlsx)</button>
            <button id="rep-btn-dl-basic-xlsx" class="btn btn-sm btn-primary" title="Export Basic Single-Sheet Vertical Excel: GA -> Busbars -> Devices (incl. Star-Delta & VSD breakdown) -> Room Cooling & References">📋 Basic Excel (.xlsx)</button>
            <button id="rep-btn-dl-crude-xlsx" class="btn btn-sm btn-secondary" title="Export Crude (~500 W) Single-Sheet Excel: Busbar Power (HBB/VBB, no links) + Devices + Thermal Calcs rounded to nearest 500 W">⚡ Crude ~500W (.xlsx)</button>
            <button id="rep-btn-dl-simple-xlsx" class="btn btn-sm btn-secondary" title="Export freely editable 3-sheet Simplified Audit Excel (GA + Kirchhoff Map, Busbar Breakdown, Devices/DOL/VSD Breakdown)">📑 Simplified Audit (.xlsx)</button>
            <button id="rep-btn-copy" class="btn btn-sm btn-secondary">📋 Copy ${rcfg.outputFormat === 'markdown' ? 'Markdown' : 'Text Summary'}</button>
            <button id="rep-btn-dl-html" class="btn btn-sm btn-secondary">⬇ Download HTML</button>
            <button id="rep-btn-dl-txt" class="btn btn-sm btn-secondary">⬇ Download .txt</button>
            <button id="rep-btn-dl-md" class="btn btn-sm btn-secondary">⬇ Download .md</button>
          </div>
          <div class="toolbar-hint">Live WYSIWYG preview — prints 1:1 to ${rcfg.orientation.toUpperCase()} A4 PDF.</div>
        </div>
        <div class="report-preview-scroll">${previewHtml}</div>
      </section>
    `;

    // Bind Preset buttons
    host.querySelectorAll('[data-rep-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        project.reportConfig = window.SGState.applyReportPreset(rcfg, btn.dataset.repPreset);
        renderAll(true);
      });
    });

    // Bind Presentation & Format controls
    const bindRep = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => { fn(el); renderAll(true); });
    };
    bindRep('rep-format', (el) => (rcfg.outputFormat = el.value));
    bindRep('rep-orient', (el) => (rcfg.orientation = el.value));
    bindRep('rep-units', (el) => (rcfg.unitsMode = el.value));
    bindRep('rep-dp', (el) => (rcfg.kwDecimals = Number(el.value)));
    bindRep('rep-scenarios', (el) => (rcfg.scenarioScope = el.value));
    bindRep('rep-diag-theme', (el) => (rcfg.diagramTheme = el.value));
    bindRep('rep-btu', (el) => (rcfg.includeBtuHvac = el.checked));
    bindRep('rep-breaks', (el) => (rcfg.pageBreaks = el.checked));
    bindRep('rep-inactive', (el) => (rcfg.includeInactiveRows = el.checked));
    bindRep('rep-ga-heat', (el) => (rcfg.gaHeatmap = el.checked));
    bindRep('rep-ga-dims', (el) => (rcfg.gaDims = el.checked));
    bindRep('rep-ga-bus', (el) => (rcfg.gaBusbars = el.checked));
    bindRep('rep-notes', (el) => (rcfg.customNotes = el.value));
    bindRep('rep-checked', (el) => (rcfg.checkedBy = el.value));
    bindRep('rep-approved', (el) => (rcfg.approvedBy = el.value));

    host.querySelectorAll('[data-rep-sec]').forEach((cb) => {
      cb.addEventListener('change', () => {
        rcfg.sections[cb.dataset.repSec] = cb.checked;
        rcfg.preset = 'custom';
        renderAll(true);
      });
    });

    // Bind Export / Print / Copy Actions
    document.getElementById('rep-btn-print').addEventListener('click', () => triggerConfiguredPrint(evalRes, allScenarios));
    document.getElementById('rep-btn-dl-word').addEventListener('click', () => {
      const btn = document.getElementById('rep-btn-dl-word');
      window.SGReport.exportWordCalcNote(project, evalRes, allScenarios, null);
      const orig = btn.textContent;
      btn.textContent = '✓ Word Downloaded!';
      setTimeout(() => (btn.textContent = orig), 1800);
    });
    document.getElementById('rep-btn-dl-xlsx').addEventListener('click', () => triggerExcelWorkbookExport(document.getElementById('rep-btn-dl-xlsx')));
    bindCoolingButtons('rep-btn-cooling-pdf', 'rep-btn-cooling-xlsx');
    const repBasicXlsx = document.getElementById('rep-btn-dl-basic-xlsx');
    if (repBasicXlsx) {
      repBasicXlsx.addEventListener('click', () => {
        window.SGXlsxExport.exportBasicHeatCalcExcel(project);
        const orig = repBasicXlsx.textContent;
        repBasicXlsx.textContent = '✓ Basic Excel Exported!';
        setTimeout(() => (repBasicXlsx.textContent = orig), 2000);
      });
    }
    const repCrudeXlsx = document.getElementById('rep-btn-dl-crude-xlsx');
    if (repCrudeXlsx) {
      repCrudeXlsx.addEventListener('click', () => {
        window.SGXlsxExport.exportCrude500WExcel(project);
        const orig = repCrudeXlsx.textContent;
        repCrudeXlsx.textContent = '✓ Crude Excel Exported!';
        setTimeout(() => (repCrudeXlsx.textContent = orig), 2000);
      });
    }
    const repSimpXlsx = document.getElementById('rep-btn-dl-simple-xlsx');
    if (repSimpXlsx) {
      repSimpXlsx.addEventListener('click', () => {
        window.SGXlsxExport.exportSimplifiedAuditExcel(project);
        const orig = repSimpXlsx.textContent;
        repSimpXlsx.textContent = '✓ Audit Exported!';
        setTimeout(() => (repSimpXlsx.textContent = orig), 2000);
      });
    }
    document.getElementById('rep-btn-copy').addEventListener('click', () => {
      const btn = document.getElementById('rep-btn-copy');
      const txt = window.SGReport.buildTextOrMarkdownReport(project, evalRes, allScenarios, rcfg.outputFormat === 'markdown');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          const orig = btn.textContent;
          btn.textContent = '✓ Copied!';
          setTimeout(() => (btn.textContent = orig), 1800);
        });
      }
    });
    document.getElementById('rep-btn-dl-html').addEventListener('click', () => window.SGReport.exportStandaloneHTML(project, evalRes, allScenarios));
    document.getElementById('rep-btn-dl-txt').addEventListener('click', () => {
      const txt = window.SGReport.buildTextOrMarkdownReport(project, evalRes, allScenarios, false);
      window.SGReport.exportTextFile(txt, 'txt', 'text/plain;charset=utf-8', project, evalRes);
    });
    document.getElementById('rep-btn-dl-md').addEventListener('click', () => {
      const md = window.SGReport.buildTextOrMarkdownReport(project, evalRes, allScenarios, true);
      window.SGReport.exportTextFile(md, 'md', 'text/markdown;charset=utf-8', project, evalRes);
    });
  }

  // --- Reusable Switchroom Cooling & Ventilation Card (used in BOTH Simple Mode & Detailed Tab 6!) ---
  function renderRoomCoolingCardHTML(rv, rm, prefix) {
    return `
      <div class="card">
        <h3>
          Switchroom Size, Temperatures &amp; Cooling Assessment
          <button class="explain-chip" id="${prefix}-room-analyse">Analyse Airflow &amp; ACH ↗</button>
        </h3>
        <div class="form-grid-3">
          <div class="field">
            ${lbl('Room Length (m)', 'room.dims')}
            <input type="number" id="${prefix}-rm-l" value="${rm.lengthM}" min="1" max="100" step="0.5" placeholder="5" />
            <span class="field-hint">Ex: 5 m (L×W×H = ${rv.volumeM3.toFixed(0)} m³)</span>
          </div>
          <div class="field">
            ${lbl('Room Width (m)', 'room.dims')}
            <input type="number" id="${prefix}-rm-w" value="${rm.widthM}" min="1" max="100" step="0.5" placeholder="5" />
            <span class="field-hint">Ex: 5 m (Floor = ${rv.floorAreaM2.toFixed(0)} m²)</span>
          </div>
          <div class="field">
            ${lbl('Room Height (m)', 'room.dims')}
            <input type="number" id="${prefix}-rm-h" value="${rm.heightM}" min="2" max="30" step="0.5" placeholder="9" />
            <span class="field-hint">Ex: 3.5 m – 9 m</span>
          </div>
          <div class="field">
            ${lbl('Supply / Ambient Temp (°C)', 'room.tamb')}
            <input type="number" id="${prefix}-rm-tamb" value="${rm.ambientTempC}" min="-10" max="55" step="1" placeholder="25" />
            <span class="field-hint">Typ: 25–30 °C outdoor air</span>
          </div>
          <div class="field">
            ${lbl('Max Room Temp (°C)', 'room.tmax')}
            <input type="number" id="${prefix}-rm-tmax" value="${rm.maxRoomTempC}" min="15" max="60" step="1" placeholder="35" />
            <span class="field-hint">IEC 61439: 35°C avg / 40°C max</span>
          </div>
          <div class="field">
            ${lbl('Other Room Heat (kW)', 'room.other')}
            <input type="number" id="${prefix}-rm-other" value="${rm.otherRoomHeatKW}" min="0" max="500" step="0.25" placeholder="0" />
            <span class="field-hint">UPS, Tx, lighting, other boards</span>
          </div>
          <div class="field">
            ${lbl('Louver Free Area (m² ea)', 'room.louver')}
            <input type="number" id="${prefix}-rm-louver" value="${rm.louverFreeAreaM2}" min="0.05" max="20" step="0.1" placeholder="0.5" />
            <span class="field-hint">Typ: 0.3–1.5 m² (inlet &amp; exhaust)</span>
          </div>
          <div class="field">
            ${lbl('Stack Height H_stack (m)', 'room.stack')}
            <input type="number" id="${prefix}-rm-stack" value="${rm.stackHeightM}" min="0.5" max="25" step="0.5" placeholder="6" />
            <span class="field-hint">Vertical sep. between louvers</span>
          </div>
          <div class="field">
            ${lbl('Manual Heat Test Override', 'room.override')}
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="checkbox" id="${prefix}-rm-ov-en" ${rm.useOverrideHeatKW ? 'checked' : ''} style="width:16px;height:16px;flex:0 0 16px;margin:0;cursor:pointer;" title="Check to test any arbitrary kW (e.g. 6 kW)" />
              <input type="number" id="${prefix}-rm-ov-kw" value="${rm.overrideHeatKW}" min="0" step="0.5" style="flex:1;min-width:72px;" ${rm.useOverrideHeatKW ? '' : 'disabled'} placeholder="6.0" />
            </div>
            <span class="field-hint">${rm.useOverrideHeatKW ? 'Using manual test kW!' : 'Auto: ' + rv.baseSwgKW.toFixed(2) + ' kW switchgear'}</span>
          </div>
        </div>

        <div class="verdict-banner" style="margin-top:12px;border-left-color:${rv.verdictColor};">
          <div class="v-tag" style="color:${rv.verdictColor};">Ventilation &amp; Cooling Recommendation</div>
          <div class="v-title">${esc(rv.verdictTitle)}</div>
          <p class="v-detail">${esc(rv.verdictDetail)}</p>
        </div>

        <div class="room-metrics-grid">
          <div class="physics-box explainable" data-room-explain="1">
            <div class="p-lbl">Total Design Heat Load</div>
            <div class="p-val">${rv.designHeatKW.toFixed(2)} kW</div>
            <div class="p-note">${Math.round(rv.designBtuHr).toLocaleString()} BTU/hr · ${rv.heatDensityFloorWm2.toFixed(0)} W/m² floor</div>
          </div>
          <div class="physics-box explainable" data-room-explain="1">
            <div class="p-lbl">Required Airflow (ΔT = ${rv.deltaT.toFixed(1)} K)</div>
            <div class="p-val">${rv.deltaT > 0.5 ? rv.reqFlowLs.toFixed(0) + ' L/s' : 'N/A (AC Req)'}</div>
            <div class="p-note">${rv.reqFlowM3s.toFixed(3)} m³/s · ${rv.reqFlowM3h.toFixed(0)} m³/h · ${rv.reqFlowCfm.toFixed(0)} CFM</div>
          </div>
          <div class="physics-box explainable" data-room-explain="1">
            <div class="p-lbl">Air Change Rate (ACH)</div>
            <div class="p-val">${rv.deltaT > 0.5 ? rv.ach.toFixed(2) + ' ACH' : 'N/A'}</div>
            <div class="p-note">Room Volume: ${rv.volumeM3.toFixed(1)} m³ (Natural ≤6 ACH)</div>
          </div>
          <div class="physics-box explainable" data-room-explain="1">
            <div class="p-lbl">Natural Stack Capacity</div>
            <div class="p-val">${rv.natCapacityKW.toFixed(2)} kW</div>
            <div class="p-note">${rv.natFlowM3h.toFixed(0)} m³/h (${rv.natAch.toFixed(1)} ACH) · Est. Temp ${rv.estNatRoomTempC.toFixed(1)}°C</div>
          </div>
          <div class="physics-box explainable" data-room-explain="1">
            <div class="p-lbl">Louver Area Needed (Natural)</div>
            <div class="p-val">${rv.reqLouverAreaM2 < 100 ? rv.reqLouverAreaM2.toFixed(2) + ' m²' : 'Impractical'}</div>
            <div class="p-note">Free area each (inlet &amp; exhaust) · Current: ${rv.louverAreaM2.toFixed(2)} m²</div>
          </div>
        </div>

        <div style="margin-top:14px;padding-top:10px;border-top:1px dashed var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
            <div class="insp-section-title" style="margin:0;">Additional Switchroom Equipment — Distribution Fuseboards &amp; Transformers (+${(rv.auxEquipKW || 0).toFixed(3)} kW)</div>
            <div class="action-row">
              <button class="btn btn-sm btn-secondary" data-add-aux="${prefix}:db63">+ 63A 8-Way TP&amp;N (132W)</button>
              <button class="btn btn-sm btn-secondary" data-add-aux="${prefix}:db32tp">+ 32A 4-Way TP&amp;N (58W)</button>
              <button class="btn btn-sm btn-secondary" data-add-aux="${prefix}:db32dp">+ 32A 6-Way DP (58W)</button>
              <button class="btn btn-sm btn-secondary" data-add-aux="${prefix}:tx">+ Transformer (96% Eff)</button>
            </div>
          </div>
          ${
            rv.auxEquipItems && rv.auxEquipItems.length > 0
              ? `<table class="data-table" style="font-size:11px;">
                  <thead>
                    <tr><th>Equipment Description</th><th class="num" style="width:62px;">Qty</th><th style="width:170px;">Rating / Ways</th><th style="width:130px;">Loss Basis</th><th class="num" style="width:86px;">Heat (W)</th><th style="width:32px;"></th></tr>
                  </thead>
                  <tbody>
                    ${rv.auxEquipItems
                      .map((it, idx) =>
                        it.type === 'transformer'
                          ? `<tr>
                              <td><input type="text" data-aux-f="${prefix}:${idx}:name" value="${esc(it.name)}" style="width:100%;" /></td>
                              <td class="num"><input type="number" data-aux-f="${prefix}:${idx}:qty" value="${it.qty}" min="0" step="1" style="width:52px;" /></td>
                              <td><input type="number" data-aux-f="${prefix}:${idx}:kva" value="${it.kva}" min="1" step="10" style="width:76px;" /> kVA @ <input type="number" data-aux-f="${prefix}:${idx}:loadPct" value="${it.loadPct}" min="0" max="125" step="5" style="width:52px;" />%</td>
                              <td>Eff <input type="number" data-aux-f="${prefix}:${idx}:efficiencyPct" value="${it.efficiencyPct}" min="80" max="99.5" step="0.5" style="width:60px;" />% (${(100 - it.efficiencyPct).toFixed(1)}%)</td>
                              <td class="num"><strong>${it.totalW.toFixed(0)} W</strong></td>
                              <td><button class="btn btn-sm btn-danger" style="padding:2px 6px;" data-aux-del="${prefix}:${idx}">×</button></td>
                            </tr>`
                          : `<tr>
                              <td><input type="text" data-aux-f="${prefix}:${idx}:name" value="${esc(it.name)}" style="width:100%;" /></td>
                              <td class="num"><input type="number" data-aux-f="${prefix}:${idx}:qty" value="${it.qty}" min="0" step="1" style="width:52px;" /></td>
                              <td><input type="number" data-aux-f="${prefix}:${idx}:ways" value="${it.ways}" min="1" step="1" style="width:54px;" /> ways × <select data-aux-f="${prefix}:${idx}:polesPerWay" style="width:68px;"><option value="3" ${it.polesPerWay === 3 ? 'selected' : ''}>TP&amp;N (3)</option><option value="2" ${it.polesPerWay === 2 ? 'selected' : ''}>DP (2)</option><option value="1" ${it.polesPerWay === 1 ? 'selected' : ''}>SP (1)</option></select></td>
                              <td><input type="number" data-aux-f="${prefix}:${idx}:wPerFuse" value="${it.wPerFuse}" min="0" step="0.1" style="width:60px;" /> W/fuse</td>
                              <td class="num"><strong>${it.totalW.toFixed(1)} W</strong></td>
                              <td><button class="btn btn-sm btn-danger" style="padding:2px 6px;" data-aux-del="${prefix}:${idx}">×</button></td>
                            </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
              : `<div class="field-hint">Optional: add Distribution Fuseboards (e.g. 63A 8-Way TP&amp;N, 32A 6-Way DP) or Transformers (96% eff / 4% loss) located in the same switchroom to include them automatically in the room cooling load.</div>`
          }
        </div>
      </div>
    `;
  }

  function bindRoomCoolingEvents(container, prefix, swgKW) {
    const rm = project.room;
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => { pushUndo(); fn(el); renderAll(); });
    };
    on(`${prefix}-rm-l`, (el) => (rm.lengthM = Math.max(1, Number(el.value) || 5)));
    on(`${prefix}-rm-w`, (el) => (rm.widthM = Math.max(1, Number(el.value) || 5)));
    on(`${prefix}-rm-h`, (el) => (rm.heightM = Math.max(2, Number(el.value) || 9)));
    on(`${prefix}-rm-tamb`, (el) => (rm.ambientTempC = Number(el.value)));
    on(`${prefix}-rm-tmax`, (el) => (rm.maxRoomTempC = Number(el.value) || 35));
    on(`${prefix}-rm-other`, (el) => (rm.otherRoomHeatKW = Math.max(0, Number(el.value) || 0)));
    on(`${prefix}-rm-louver`, (el) => (rm.louverFreeAreaM2 = Math.max(0.05, Number(el.value) || 0.5)));
    on(`${prefix}-rm-stack`, (el) => (rm.stackHeightM = Math.max(0.5, Number(el.value) || 4)));
    on(`${prefix}-rm-ov-en`, (el) => (rm.useOverrideHeatKW = el.checked));
    on(`${prefix}-rm-ov-kw`, (el) => (rm.overrideHeatKW = Math.max(0, Number(el.value) || 0)));

    const openRoomExplain = () => openExplain('room.ventilation', { switchgearKW: swgKW });
    const btn = document.getElementById(`${prefix}-room-analyse`);
    if (btn) btn.addEventListener('click', openRoomExplain);
    container.querySelectorAll('[data-room-explain]').forEach((box) => box.addEventListener('click', openRoomExplain));

    // Additional Switchroom Equipment (Distribution Fuseboards & Transformers)
    if (!Array.isArray(rm.auxEquipment)) rm.auxEquipment = [];
    container.querySelectorAll(`[data-add-aux^="${prefix}:"]`).forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.addAux.split(':')[1];
        pushUndo();
        if (kind === 'db63') {
          rm.auxEquipment.push({ type: 'dist_board', name: '63A 8-Way TP&N Distribution Fuseboard', qty: 1, ways: 8, polesPerWay: 3, wPerFuse: 5.5, loadFactor: 1.0 });
        } else if (kind === 'db32tp') {
          rm.auxEquipment.push({ type: 'dist_board', name: '32A 4-Way TP&N Distribution Fuseboard', qty: 1, ways: 4, polesPerWay: 3, wPerFuse: 4.8, loadFactor: 1.0 });
        } else if (kind === 'db32dp') {
          rm.auxEquipment.push({ type: 'dist_board', name: '32A 6-Way DP Distribution Fuseboard', qty: 1, ways: 6, polesPerWay: 2, wPerFuse: 4.8, loadFactor: 1.0 });
        } else if (kind === 'tx') {
          rm.auxEquipment.push({ type: 'transformer', name: 'Switchroom Transformer (96% eff / 4% loss)', qty: 1, kva: 100, loadPct: 80, efficiencyPct: 96 });
        }
        renderAll();
      });
    });
    container.querySelectorAll(`[data-aux-f^="${prefix}:"]`).forEach((el) => {
      el.addEventListener('change', () => {
        const [, idxStr, field] = el.dataset.auxF.split(':');
        const item = rm.auxEquipment[Number(idxStr)];
        if (!item) return;
        pushUndo();
        item[field] = field === 'name' ? el.value : Number(el.value) || 0;
        renderAll();
      });
    });
    container.querySelectorAll(`[data-aux-del^="${prefix}:"]`).forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.auxDel.split(':')[1]);
        pushUndo();
        rm.auxEquipment.splice(idx, 1);
        renderAll();
      });
    });
  }

  // --- TAB 6 (Detailed Mode): Switchroom Cooling & Airflow ---
  function renderRoomView(evalRes) {
    const el = document.getElementById('room-container');
    if (!el) return;
    const swgKW = evalRes.totals.grandTotalKW;
    const rv = window.SGPhysics.calcRoomVentilation(project.room, swgKW, project.config.hvacSafetyMarginPct);
    el.innerHTML = renderRoomCoolingCardHTML(rv, project.room, 'det');
    bindRoomCoolingEvents(el, 'det', swgKW);
  }

  // --- SIMPLE MODE WORKSPACE (Tier-by-Tier Rules-of-Thumb Assessment + Live SLD/GA Preview) ---
  function renderSimpleTierOptions(selectedId) {
    const curatedGroups = [
      { label: 'Incomers, Interconnectors & Couplers', ids: ['acb-1250', 'acb-1600', 'acb-2500', 'interconn-1250', 'interconn-1600', 'coupler-1600'] },
      { label: 'DOL Starters (3P 400V)', ids: ['dol-7.5kw', 'dol-15kw', 'dol-22kw', 'dol-37kw', 'dol-55kw'] },
      { label: 'Star-Delta & Soft Starters (3P)', ids: ['sd-37kw', 'sd-75kw', 'sd-110kw', 'ss-30kw', 'ss-75kw'] },
      { label: 'VSD / Inverter Drives (High Heat!)', ids: ['vsd-7.5kw', 'vsd-15kw', 'vsd-30kw', 'vsd-45kw', 'vsd-75kw', 'vsd-110kw'] },
      { label: 'Eaton Bussmann HRC Fuses (3P)', ids: ['hrc-63', 'hrc-100', 'hrc-160', 'fuse-250', 'fuse-400', 'hrc-630'] },
      { label: 'MCCB & MCB Feeders (3P)', ids: ['mcb-32', 'mcb-63', 'mccb-100', 'mccb-160', 'mccb-250', 'mccb-400', 'mccb-630'] },
      { label: 'Single-Phase 1P (230V)', ids: ['mcb1p-16', 'mcb1p-32', 'rcbo1p-32', 'hrc1p-63', 'dol1p-2.2kw', 'htr1p-32'] },
      { label: 'Spare / Aux', ids: ['spare-space', 'aux-chamber'] },
    ];
    const lib = project.deviceLibrary || [];
    let html = `<option value="" ${!selectedId ? 'selected' : ''}>— Empty —</option>`;
    let foundSelected = !selectedId;
    curatedGroups.forEach((grp) => {
      html += `<optgroup label="${esc(grp.label)}">`;
      grp.ids.forEach((id) => {
        const t = lib.find((x) => x.id === id);
        if (!t) return;
        if (selectedId === t.id) foundSelected = true;
        const shortLabel = t.name
          .replace('Eaton ', '')
          .replace(' (Miniature Circuit Breaker)', '')
          .replace(' (230V Single-Phase)', ' 1P')
          .replace('Drawout (3P/4P)', '')
          .replace(' / Inverter Drive', '');
        html += `<option value="${esc(t.id)}" ${selectedId === t.id ? 'selected' : ''}>${esc(shortLabel)}</option>`;
      });
      html += `</optgroup>`;
    });
    if (!foundSelected) {
      const custom = lib.find((x) => x.id === selectedId);
      if (custom) html += `<option value="${esc(custom.id)}" selected>${esc(custom.name)}</option>`;
    }
    return html;
  }

  function renderSimpleWorkspace() {
    const ws = document.getElementById('simple-workspace');
    if (!ws) return;
    const sm = project.simpleMode;
    const sim = window.SGPhysics.evaluateSimpleMode(project);
    const act = sim.active;
    const detEval = window.SGPhysics.evaluateSwitchgear(project, project.activeScenario);
    const detKW = detEval && detEval.totals ? detEval.totals.grandTotalKW : act.totalKW;
    const kwDiff = Math.abs(detKW - act.totalKW);
    const showSyncAlert = kwDiff > 0.03;
    const rv = window.SGPhysics.calcRoomVentilation(project.room, act.totalKW, project.config.hvacSafetyMarginPct);
    const isTierGrid = sm.inputStyle !== 'counts';
    const nRows = Math.max(3, Math.min(10, Number(sm.tierRows) || 6));

    const bbPresets = window.SGCatalog.BUSBAR_PRESETS.filter((p) => !p.id.startsWith('bb-v'));
    const dolTemplates = project.deviceLibrary.filter((t) => t.category === 'DOL Starter' || t.category === 'Star-Delta Starter' || t.category === 'Soft Starter');
    const vsdTemplates = project.deviceLibrary.filter((t) => t.category === 'VSD / Inverter');
    const fdrTemplates = project.deviceLibrary.filter((t) => t.category === 'MCCB' || t.category === 'HRC Fuse-Switch' || t.category === 'MCB');

    const miniDiagramSvg =
      isTierGrid && sim.activeEvalRes && sim.tempProject
        ? sm.previewDiagram === 'ga'
          ? window.SGGA.renderGA(sim.tempProject, sim.activeEvalRes, null, { showHeatmap: true, showDimensions: true, showBusbars: true }, 0.62)
          : window.SGSLD.renderSLD(sim.tempProject, sim.activeEvalRes, null, 0.62)
        : '';

    ws.innerHTML = `
      <div class="simple-grid">
        <!-- LEFT COLUMN: Rules-of-Thumb Inputs & Tier-by-Tier Board Grid -->
        <div>
          <div class="card">
            <h3>
              ⚡ Simple Mode — Rules-of-Thumb Assessment
              <div class="action-row">
                <button id="sm-sync-from-det" class="btn btn-sm btn-secondary" title="Mirror your current Detailed Mode switchboard into this Simple Mode view">← Pull from Detailed</button>
                <button id="sm-open-help" class="btn btn-sm btn-secondary" title="Open live step-by-step worked calculation breakdown & data source references">📖 Calc Help &amp; Steps</button>
                <button class="btn btn-sm ${isTierGrid ? 'btn-primary' : 'btn-secondary'}" data-sm-style="tier_grid">Tier-by-Tier Grid</button>
                <button class="btn btn-sm ${!isTierGrid ? 'btn-primary' : 'btn-secondary'}" data-sm-style="counts">Quick Counts</button>
              </div>
            </h3>
            ${
              showSyncAlert
                ? `<div class="notice-box" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:7px 10px;margin-bottom:8px;border-left:3px solid var(--warm);background:rgba(245,158,11,0.12);font-size:11.5px;">
                    <div>
                      <strong>⚠ Simple Mode (${act.totalKW.toFixed(3)} kW) differs from Detailed Mode (${detKW.toFixed(3)} kW):</strong>
                      <span style="color:var(--text-1);margin-left:4px;">${sm.calcBasis === 'conservative' ? 'Conservative 90°C screening is active (higher than IEC Detailed).' : 'Simple Mode has not yet pulled your latest Detailed Mode circuits/loads.'}</span>
                    </div>
                    <button id="sm-sync-banner-btn" class="btn btn-sm btn-primary">↻ Pull Latest from Detailed</button>
                  </div>`
                : ''
            }
            ${
              isTierGrid
                ? `<div class="notice-box" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:7px 10px;margin-bottom:10px;font-size:11.5px;">
                    <div>
                      <strong>Calculation Basis:</strong>
                      <span style="color:var(--text-2);margin-left:4px;">IEC: <strong>${(sim.iecActiveKW != null ? sim.iecActiveKW : act.totalKW).toFixed(2)} kW</strong> · Crude (~500W): <strong>${(sim.crudeActiveKW != null ? sim.crudeActiveKW : act.totalKW).toFixed(1)} kW</strong>${sim.crudeRawW ? ` (raw ${Math.round(sim.crudeRawW)}W, no links)` : ''} · Conservative 90°C: <strong>${(sim.consActiveKW != null ? sim.consActiveKW : act.totalKW).toFixed(2)} kW</strong></span>
                    </div>
                    <div class="action-row">
                      <button class="btn btn-sm ${sm.calcBasis !== 'conservative' && sm.calcBasis !== 'crude' ? 'btn-primary' : 'btn-secondary'}" data-sm-basis="iec" title="Tapered HBB/VBB + IEC TR 60890 part-load scaling">IEC Realistic</button>
                      <button class="btn btn-sm ${sm.calcBasis === 'crude' ? 'btn-primary' : 'btn-secondary'}" data-sm-basis="crude" title="Crude screening to nearest 500W: Busbar power (no links/joints) + Devices -> rounded to 0.5 kW">Crude (~500W)</button>
                      <button class="btn btn-sm ${sm.calcBasis === 'conservative' ? 'btn-primary' : 'btn-secondary'}" data-sm-basis="conservative" title="Conservative screening: 90°C busbar, 1% DOL kW, 6% VSD kW, 100% rated fuse watts">Conservative 90°C</button>
                    </div>
                  </div>`
                : ''
            }
            <div class="form-grid-3">
              <div class="field" style="grid-column: span 2;">
                ${lbl('Main Busbar Rating & Construction', 'bb.preset')}
                <select id="sm-bb">
                  ${bbPresets.map((p) => `<option value="${p.id}" ${sm.busbarPresetId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                </select>
                <span class="field-hint">1250A = 2×75×6mm (900mm²), 1600A = 2×80×8mm, 2500A = 2×100×10mm</span>
              </div>
              <div class="field">
                ${lbl('AC Factor (S)', 'bb.manualS')}
                <input type="number" id="sm-s" value="${sm.manualSFactor}" min="1.0" max="2.0" step="0.05" />
                <span class="field-hint">Typ: 1.20</span>
              </div>
            </div>

            <div class="form-grid-3" style="margin-top:8px;">
              <div class="field">
                ${lbl('Rule-of-Thumb Load (%)', 'simple.loadPct')}
                <input type="number" id="sm-load" value="${sm.avgLoadPct}" min="10" max="100" step="5" />
                <span class="field-hint">Applied to all tiers (75% typ.)</span>
              </div>
              <div class="field">
                ${lbl('Board RDF', 'cfg.rdf')}
                <input type="number" id="sm-rdf" value="${sm.rdf}" min="0.4" max="1.0" step="0.05" />
                <span class="field-hint">Diversity: 0.80–0.90</span>
              </div>
              <div class="field">
                ${lbl('Future Growth (%)', 'cfg.growth')}
                <input type="number" id="sm-fut" value="${sm.futureGrowthPct}" min="0" max="100" step="5" />
                <span class="field-hint">Typ: 15–20%</span>
              </div>
            </div>

            <div class="form-grid" style="margin-top:8px;">
              <div class="field">
                ${lbl('N-1 Interconnector Transfer (A)', 'tier.n1Transfer')}
                <input type="number" id="sm-n1" value="${sm.n1TransferA}" min="0" max="4000" step="50" />
                <span class="field-hint">Used if an Interconnector tier is placed</span>
              </div>
              ${
                isTierGrid
                  ? `<div class="field">
                      <label>Grid Size (${sm.tierGrid.length} Cols × ${nRows} Tiers)</label>
                      <div class="action-row">
                        <button id="sm-grid-add-col" class="btn btn-sm btn-secondary" ${sm.tierGrid.length >= 8 ? 'disabled' : ''}>+ Col</button>
                        <button id="sm-grid-rem-col" class="btn btn-sm btn-secondary" ${sm.tierGrid.length <= 2 ? 'disabled' : ''}>− Col</button>
                        <select id="sm-tier-rows" style="width:88px;">
                          ${[4, 5, 6].map((n) => `<option value="${n}" ${nRows === n ? 'selected' : ''}>${n} Tiers</option>`).join('')}
                        </select>
                      </div>
                      <span class="field-hint">Place any device on any column &amp; tier</span>
                    </div>`
                  : `<div class="field">
                      ${lbl('Switchboard Topology', 'simple.topology')}
                      <select id="sm-topo">
                        <option value="single" ${sm.topology === 'single' ? 'selected' : ''}>Single Incomer</option>
                        <option value="single_interconn" ${sm.topology === 'single_interconn' ? 'selected' : ''}>Single Incomer + Interconnector (A→B)</option>
                        <option value="dual_coupler" ${sm.topology === 'dual_coupler' ? 'selected' : ''}>Dual Incomer + Bus Coupler</option>
                        <option value="dual_coupler_interconn" ${sm.topology === 'dual_coupler_interconn' ? 'selected' : ''}>Dual Incomer + Coupler + Interconnector</option>
                      </select>
                    </div>`
              }
            </div>

            ${
              isTierGrid
                ? `<div class="insp-section-title" style="margin-top:12px;">Tier-by-Tier Quick Device Arrangement (Rules of Thumb: PF 0.86, η 93%, Load ${sm.avgLoadPct}%)</div>
                   <div class="sm-tier-grid-wrap">
                     <table class="sm-tier-table">
                       <thead>
                         <tr>
                           <th style="width:42px;">Tier</th>
                           ${sm.tierGrid.map((gCol, cIdx) => `<th><input type="text" data-sm-col-name="${cIdx}" value="${esc(gCol.name || 'COL-0' + (cIdx + 1))}" /></th>`).join('')}
                         </tr>
                       </thead>
                       <tbody>
                         ${Array.from({ length: nRows }, (_, tIdx) => `
                           <tr>
                             <td style="text-align:center;font-weight:700;color:var(--text-2);background:var(--bg-2);">T${tIdx + 1}</td>
                             ${sm.tierGrid.map((gCol, cIdx) => {
                               const val = (gCol.tiers && gCol.tiers[tIdx]) || '';
                               const tplObj = val ? (project.deviceLibrary || []).find((x) => x.id === val) : null;
                               const isFeederCell = tplObj && (tplObj.role === 'feeder' || !tplObj.role);
                               const ovAmps = gCol.loads && gCol.loads[tIdx] !== '' && gCol.loads[tIdx] != null ? gCol.loads[tIdx] : '';
                               const ovPhase = (gCol.phases && gCol.phases[tIdx]) || (tplObj && tplObj.phases) || '3P';
                               const cellInfo = sim.cellMap && sim.cellMap[`${cIdx}:${tIdx}`];
                               return `<td class="sm-tier-cell">
                                 <select data-sm-cell="${cIdx}:${tIdx}">${renderSimpleTierOptions(val)}</select>
                                 ${
                                   isFeederCell
                                     ? `<div class="sm-cell-override" title="Optional actual operating current (A) — leave blank for automatic ${sm.avgLoadPct}% rule-of-thumb">
                                         <input type="number" data-sm-cell-amps="${cIdx}:${tIdx}" value="${ovAmps}" min="0" step="1" placeholder="Auto A" />
                                         <select data-sm-cell-phase="${cIdx}:${tIdx}" title="Supply poles/fuses (3P = 3 fuses, 2P = 2 fuses DP, 1P = 1 fuse)">
                                           <option value="3P" ${ovPhase !== '1P' && ovPhase !== '2P' ? 'selected' : ''}>3P</option>
                                           <option value="2P" ${ovPhase === '2P' ? 'selected' : ''}>2P</option>
                                           <option value="1P" ${ovPhase === '1P' ? 'selected' : ''}>1P</option>
                                         </select>
                                       </div>`
                                     : ''
                                 }
                                 ${cellInfo ? `<div class="sm-tier-badge"><span>${cellInfo.iOp.toFixed(0)} A${(ovPhase === '1P' || ovPhase === '2P') && isFeederCell ? ' ' + ovPhase : ''}</span><span class="w">${cellInfo.totalW.toFixed(0)} W</span></div>` : ''}
                               </td>`;
                             }).join('')}
                           </tr>
                         `).join('')}
                       </tbody>
                     </table>
                   </div>`
                : `<div class="insp-section-title" style="margin-top:12px;">Quick Circuit &amp; Starter Counts</div>
                   <div class="form-grid" style="margin-top:6px;">
                     <div class="field">
                       ${lbl('Estimated Columns', 'col.width')}
                       <input type="number" id="sm-cols" value="${sm.columnCount}" min="2" max="14" step="1" />
                     </div>
                     <div class="field"></div>
                     <div class="field">
                       ${lbl('Motor Starters (Qty)', 'tier.template')}
                       <input type="number" id="sm-dol-n" value="${sm.dolCount}" min="0" max="30" step="1" />
                     </div>
                     <div class="field">
                       ${lbl('Typical Starter Size', 'tier.template')}
                       <select id="sm-dol-tpl">
                         ${dolTemplates.map((t) => `<option value="${t.id}" ${sm.dolTemplateId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                       </select>
                     </div>
                     <div class="field">
                       ${lbl('VSD / Inverter Drives (Qty)', 'tier.template')}
                       <input type="number" id="sm-vsd-n" value="${sm.vsdCount}" min="0" max="20" step="1" />
                     </div>
                     <div class="field">
                       ${lbl('Typical VSD Size', 'tier.template')}
                       <select id="sm-vsd-tpl">
                         ${vsdTemplates.map((t) => `<option value="${t.id}" ${sm.vsdTemplateId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                       </select>
                     </div>
                     <div class="field">
                       ${lbl('Outgoing Feeders / Fuses (Qty)', 'tier.template')}
                       <input type="number" id="sm-fdr-n" value="${sm.feederCount}" min="0" max="30" step="1" />
                     </div>
                     <div class="field">
                       ${lbl('Typical Feeder / HRC Fuse', 'tier.template')}
                       <select id="sm-fdr-tpl">
                         ${fdrTemplates.map((t) => `<option value="${t.id}" ${sm.feederTemplateId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                       </select>
                     </div>
                   </div>`
            }
          </div>

          <div class="expand-cta-box">
            <div>
              <div style="font-weight:800;font-size:13.5px;color:var(--text-0);">Ready for full Detailed Mode refinement?</div>
              <div style="font-size:11.5px;color:var(--text-2);">Transfers your exact ${isTierGrid ? 'column-by-column tier layout' : 'Simple Mode counts'} &amp; busbar spec into Detailed Mode for custom kW, PF, cable losses &amp; reports.</div>
            </div>
            <button id="sm-expand-btn" class="btn btn-primary">→ Convert &amp; Open Detailed Mode</button>
          </div>
        </div>

        <!-- RIGHT COLUMN: Instant Live kW Results + Switchroom Cooling Assessment + Live SLD/GA Preview -->
        <div>
          <div class="card">
            <h3>
              Estimated Switchgear Heat Output (kW)
              <div class="action-row">
                ${[
                  ['normal', 'Normal'],
                  ['n1_transfer', 'N-1 Transfer'],
                  ['normal_future', 'Norm+Future'],
                  ['worst_case', 'Worst-Case'],
                ]
                  .map(
                    ([sid, slbl]) =>
                      `<button class="btn btn-sm ${project.activeScenario === sid ? 'btn-primary' : 'btn-secondary'}" data-sm-sc="${sid}">${slbl}</button>`
                  )
                  .join('')}
              </div>
            </h3>
            <div class="room-metrics-grid">
              <div class="kpi-card hero explainable" data-sm-help="1" title="Click for live step-by-step calculation breakdown & source references">
                <span class="kpi-explain-cue">Steps ↗</span>
                <span class="kpi-label">Active Simple Estimate</span>
                <span class="kpi-value">${act.totalKW.toFixed(2)} kW</span>
                <span class="kpi-sub">${act.totalW.toFixed(0)} W · ${Math.round(act.totalW * 3.41214).toLocaleString()} BTU/hr</span>
              </div>
              <div class="kpi-card explainable" data-sm-help="1" title="Click for busbar Joule I²R calculation steps & sources">
                <span class="kpi-explain-cue">Steps ↗</span>
                <span class="kpi-label">Busbars &amp; Joints</span>
                <span class="kpi-value">${(act.busbarW / 1000).toFixed(2)} kW</span>
                <span class="kpi-sub">${act.busbarW.toFixed(0)} W · Peak ${act.hbbPeakWPerM.toFixed(0)} W/m</span>
              </div>
              <div class="kpi-card explainable" data-sm-help="1" title="Click for IEC TR 60890 device & VSD loss steps & sources">
                <span class="kpi-explain-cue">Steps ↗</span>
                <span class="kpi-label">Devices &amp; Drives</span>
                <span class="kpi-value">${(act.devicesW / 1000).toFixed(2)} kW</span>
                <span class="kpi-sub">VSD ${act.vsdLoss.toFixed(0)}W · DOL ${act.dolLoss.toFixed(0)}W · Fdr ${act.fdrLoss.toFixed(0)}W</span>
              </div>
            </div>
            <table class="data-table">
              <thead>
                <tr><th>Scenario</th><th class="num">Total (kW)</th><th class="num">Busbars (W)</th><th class="num">Devices (W)</th><th class="num">Load (A)</th><th class="num">HVAC (+${project.config.hvacSafetyMarginPct}%)</th></tr>
              </thead>
              <tbody>
                ${[
                  ['normal', 'Normal (N)'],
                  ['n1_transfer', 'N-1 Firm Transfer'],
                  ['normal_future', 'Normal + Future'],
                  ['worst_case', 'Worst-Case (N-1 + Future)'],
                ]
                  .map(([sid, slbl]) => {
                    const r = sim.scenarios[sid];
                    const hl = sid === project.activeScenario ? 'font-weight:700;background:var(--accent-dim);' : '';
                    return `<tr style="${hl}">
                      <td>${slbl}</td>
                      <td class="num">${r.totalKW.toFixed(3)}</td>
                      <td class="num">${r.busbarW.toFixed(0)}</td>
                      <td class="num">${r.devicesW.toFixed(0)}</td>
                      <td class="num">${r.totalBoardA.toFixed(0)}</td>
                      <td class="num">${(r.totalKW * (1 + project.config.hvacSafetyMarginPct / 100)).toFixed(2)} kW</td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>

          ${renderRoomCoolingCardHTML(rv, project.room, 'sm')}

          ${
            miniDiagramSvg
              ? `<div class="card">
                  <h3>
                    Live Graphical Switchboard Preview (Heat Map)
                    <div class="action-row">
                      <button class="btn btn-sm ${sm.previewDiagram !== 'ga' ? 'btn-primary' : 'btn-secondary'}" data-sm-diag="sld">SLD View</button>
                      <button class="btn btn-sm ${sm.previewDiagram === 'ga' ? 'btn-primary' : 'btn-secondary'}" data-sm-diag="ga">GA Elevation</button>
                    </div>
                  </h3>
                  <div class="sm-mini-canvas">${miniDiagramSvg}</div>
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    // Bind Simple Mode inputs
    const onSm = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => { pushUndo(); fn(el.value); renderAll(); });
    };
    onSm('sm-bb', (v) => (sm.busbarPresetId = v));
    onSm('sm-topo', (v) => (sm.topology = v));
    onSm('sm-cols', (v) => (sm.columnCount = Math.max(2, parseInt(v, 10) || 5)));
    onSm('sm-s', (v) => (sm.manualSFactor = Math.max(1.0, Number(v) || 1.2)));
    onSm('sm-dol-n', (v) => (sm.dolCount = Math.max(0, parseInt(v, 10) || 0)));
    onSm('sm-dol-tpl', (v) => (sm.dolTemplateId = v));
    onSm('sm-vsd-n', (v) => (sm.vsdCount = Math.max(0, parseInt(v, 10) || 0)));
    onSm('sm-vsd-tpl', (v) => (sm.vsdTemplateId = v));
    onSm('sm-fdr-n', (v) => (sm.feederCount = Math.max(0, parseInt(v, 10) || 0)));
    onSm('sm-fdr-tpl', (v) => (sm.feederTemplateId = v));
    onSm('sm-load', (v) => (sm.avgLoadPct = Math.min(100, Math.max(10, Number(v) || 75))));
    onSm('sm-rdf', (v) => (sm.rdf = Math.min(1, Math.max(0.3, Number(v) || 0.9))));
    onSm('sm-fut', (v) => (sm.futureGrowthPct = Math.max(0, Number(v) || 0)));
    onSm('sm-n1', (v) => (sm.n1TransferA = Math.max(0, Number(v) || 0)));
    onSm('sm-tier-rows', (v) => (sm.tierRows = Math.max(3, Math.min(6, parseInt(v, 10) || 6))));

    ws.querySelectorAll('[data-sm-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushUndo();
        sm.inputStyle = btn.dataset.smStyle;
        renderAll();
      });
    });

    ws.querySelectorAll('[data-sm-basis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushUndo();
        sm.calcBasis = btn.dataset.smBasis;
        renderAll();
      });
    });

    ws.querySelectorAll('[data-sm-diag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sm.previewDiagram = btn.dataset.smDiag;
        renderAll(true);
      });
    });

    const addColBtn = document.getElementById('sm-grid-add-col');
    if (addColBtn) {
      addColBtn.addEventListener('click', () => {
        if (sm.tierGrid.length >= 8) return;
        pushUndo();
        sm.tierGrid.push({ name: `COL-0${sm.tierGrid.length + 1}`, tiers: ['', '', '', '', '', ''] });
        sm.columnCount = sm.tierGrid.length;
        renderAll();
      });
    }
    const remColBtn = document.getElementById('sm-grid-rem-col');
    if (remColBtn) {
      remColBtn.addEventListener('click', () => {
        if (sm.tierGrid.length <= 2) return;
        pushUndo();
        sm.tierGrid.pop();
        sm.columnCount = sm.tierGrid.length;
        renderAll();
      });
    }

    ws.querySelectorAll('[data-sm-col-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.smColName);
        if (sm.tierGrid[idx]) {
          pushUndo();
          sm.tierGrid[idx].name = inp.value;
          renderAll();
        }
      });
    });

    ws.querySelectorAll('[data-sm-cell]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const [cIdx, tIdx] = sel.dataset.smCell.split(':').map(Number);
        if (sm.tierGrid[cIdx]) {
          pushUndo();
          if (!Array.isArray(sm.tierGrid[cIdx].tiers)) sm.tierGrid[cIdx].tiers = ['', '', '', '', '', ''];
          sm.tierGrid[cIdx].tiers[tIdx] = sel.value;
          // Reset per-cell phase override to match newly selected template (preserve manual amps if user typed one)
          if (Array.isArray(sm.tierGrid[cIdx].phases)) sm.tierGrid[cIdx].phases[tIdx] = '';
          if (!sel.value && Array.isArray(sm.tierGrid[cIdx].loads)) sm.tierGrid[cIdx].loads[tIdx] = '';
          renderAll();
        }
      });
    });

    ws.querySelectorAll('[data-sm-cell-amps]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const [cIdx, tIdx] = inp.dataset.smCellAmps.split(':').map(Number);
        if (sm.tierGrid[cIdx]) {
          pushUndo();
          if (!Array.isArray(sm.tierGrid[cIdx].loads)) sm.tierGrid[cIdx].loads = ['', '', '', '', '', ''];
          const raw = inp.value.trim();
          sm.tierGrid[cIdx].loads[tIdx] = raw === '' ? '' : Math.max(0, Number(raw) || 0);
          renderAll();
        }
      });
    });

    ws.querySelectorAll('[data-sm-cell-phase]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const [cIdx, tIdx] = sel.dataset.smCellPhase.split(':').map(Number);
        if (sm.tierGrid[cIdx]) {
          pushUndo();
          if (!Array.isArray(sm.tierGrid[cIdx].phases)) sm.tierGrid[cIdx].phases = ['', '', '', '', '', ''];
          sm.tierGrid[cIdx].phases[tIdx] = sel.value;
          renderAll();
        }
      });
    });

    ws.querySelectorAll('[data-sm-sc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        project.activeScenario = btn.dataset.smSc;
        renderAll();
      });
    });

    const syncDetBtn = document.getElementById('sm-sync-from-det');
    const doPullFromDetailed = () => {
      pushUndo();
      window.SGState.syncDetailedToSimple(project);
      project.simpleMode.calcBasis = 'iec';
      renderAll();
    };
    if (syncDetBtn) syncDetBtn.addEventListener('click', doPullFromDetailed);
    const syncBannerBtn = document.getElementById('sm-sync-banner-btn');
    if (syncBannerBtn) syncBannerBtn.addEventListener('click', doPullFromDetailed);
    const smHelpBtn = document.getElementById('sm-open-help');
    if (smHelpBtn) smHelpBtn.addEventListener('click', openCalcHelpModal);
    ws.querySelectorAll('[data-sm-help]').forEach((el) => el.addEventListener('click', openCalcHelpModal));

    document.getElementById('sm-expand-btn').addEventListener('click', () => {
      pushUndo();
      window.SGState.applySimpleToDetailed(project);
      selection = { type: 'mainBusbar' };
      activeTab = 'sld';
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'sld'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-sld'));
      renderAll();
    });

    bindRoomCoolingEvents(ws, 'sm', act.totalKW);
  }

  // --- Theme Persistence & Switcher ---
  const THEME_KEY = 'sg_heat_calc_theme_v1';
  function applyTheme(themeId) {
    const t = themeId || 'dark';
    document.documentElement.dataset.theme = t;
    const sel = document.getElementById('theme-select');
    if (sel) sel.value = t;
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch (e) {}
  }

  function initWorkspaceSplitter() {
    const splitter = document.getElementById('workspace-splitter');
    const wsEl = document.getElementById('detailed-workspace');
    if (!splitter || !wsEl) return;
    let dragging = false;
    splitter.addEventListener('pointerdown', (e) => {
      if (window.innerWidth <= 960) return;
      dragging = true;
      splitter.classList.add('dragging');
      splitter.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    splitter.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = wsEl.getBoundingClientRect();
      const rawW = layoutPrefs.inspectorSide === 'left' ? e.clientX - rect.left : rect.right - e.clientX;
      const clamped = Math.round(Math.min(680, Math.max(260, rawW)));
      layoutPrefs.inspectorWidthPx = clamped;
      wsEl.style.setProperty('--inspector-w', `${clamped}px`);
    });
    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('dragging');
      saveLayoutPrefs();
    };
    splitter.addEventListener('pointerup', stopDrag);
    splitter.addEventListener('pointercancel', stopDrag);
  }

  function applyReorderableCards(container, keyName) {
    if (!container) return;
    const cards = Array.from(container.children).filter((c) => c.classList.contains('card'));
    cards.forEach((c, idx) => {
      if (!c.dataset.cardId) c.dataset.cardId = `${keyName}-${idx}`;
    });
    const savedOrder = layoutPrefs[keyName];
    if (Array.isArray(savedOrder) && savedOrder.length) {
      savedOrder.forEach((cid) => {
        const match = cards.find((c) => c.dataset.cardId === cid);
        if (match) container.appendChild(match);
      });
    }
    const orderedCards = Array.from(container.children).filter((c) => c.classList.contains('card'));
    orderedCards.forEach((c) => {
      let bar = c.querySelector('.card-reorder-controls');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'card-reorder-controls';
        bar.innerHTML = `<span class="card-drag-lbl">⋮⋮ Move Section</span><button type="button" class="btn btn-sm btn-secondary" data-move-card="-1" title="Move section up">↑</button><button type="button" class="btn btn-sm btn-secondary" data-move-card="1" title="Move section down">↓</button>`;
        c.insertBefore(bar, c.firstChild);
        bar.querySelectorAll('[data-move-card]').forEach((btn) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const dir = Number(btn.dataset.moveCard);
            const cur = Array.from(container.children).filter((x) => x.classList.contains('card'));
            const i = cur.indexOf(c);
            const targetIdx = i + dir;
            if (targetIdx < 0 || targetIdx >= cur.length) return;
            if (dir < 0) container.insertBefore(c, cur[targetIdx]);
            else container.insertBefore(cur[targetIdx], c);
            layoutPrefs[keyName] = Array.from(container.children)
              .filter((x) => x.classList.contains('card'))
              .map((x) => x.dataset.cardId);
            saveLayoutPrefs();
          });
        });
      }
    });
  }

  function openLayoutModal() {
    let overlay = document.getElementById('layout-modal-overlay');
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'layout-modal-overlay';
    overlay.className = 'modal-overlay open';
    overlay.style.zIndex = '2500';
    overlay.innerHTML = `
      <div class="modal-card" style="max-width:480px;">
        <div class="modal-header">
          <div>
            <h3>⊞ Workspace Layout &amp; Section Arrangement</h3>
            <div class="modal-sub">Resize panels, swap sides, or rearrange section cards (saved automatically).</div>
          </div>
          <button class="modal-close" id="layout-close" title="Close">×</button>
        </div>
        <div class="modal-body" style="gap:12px;">
          <div class="form-grid">
            <div class="field">
              <label>Inspector Panel Side</label>
              <select id="lay-insp-side">
                <option value="right" ${layoutPrefs.inspectorSide !== 'left' ? 'selected' : ''}>Right Side (Default)</option>
                <option value="left" ${layoutPrefs.inspectorSide === 'left' ? 'selected' : ''}>Left Side</option>
              </select>
            </div>
            <div class="field">
              <label>Scenario &amp; KPI Strip</label>
              <select id="lay-sum-pos">
                <option value="top" ${layoutPrefs.summaryPosition !== 'bottom' ? 'selected' : ''}>Top of Workspace (Default)</option>
                <option value="bottom" ${layoutPrefs.summaryPosition === 'bottom' ? 'selected' : ''}>Bottom of Workspace</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label>Inspector Panel Width: <strong id="lay-w-val">${layoutPrefs.inspectorWidthPx} px</strong> (or drag the splitter bar between panels)</label>
            <input type="range" id="lay-insp-w" min="260" max="680" step="10" value="${layoutPrefs.inspectorWidthPx}" />
          </div>
          <label class="report-check-item" style="padding:8px;background:var(--bg-2);border-radius:6px;">
            <input type="checkbox" id="lay-edit-cards" ${layoutPrefs.layoutEditMode ? 'checked' : ''} />
            <span><strong>Show ↑/↓ Section Rearrange Handles</strong> on Schedule &amp; Audit cards</span>
          </label>
          <div class="action-row" style="justify-content:space-between;margin-top:4px;">
            <button id="lay-reset" class="btn btn-sm btn-secondary">↺ Reset Default Layout</button>
            <button id="lay-done" class="btn btn-sm btn-primary">Done</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('#layout-close').addEventListener('click', close);
    overlay.querySelector('#lay-done').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    overlay.querySelector('#lay-insp-side').addEventListener('change', (e) => {
      layoutPrefs.inspectorSide = e.target.value;
      saveLayoutPrefs();
      applyLayoutPrefs();
    });
    overlay.querySelector('#lay-sum-pos').addEventListener('change', (e) => {
      layoutPrefs.summaryPosition = e.target.value;
      saveLayoutPrefs();
      applyLayoutPrefs();
    });
    overlay.querySelector('#lay-insp-w').addEventListener('input', (e) => {
      layoutPrefs.inspectorWidthPx = Number(e.target.value);
      overlay.querySelector('#lay-w-val').textContent = `${layoutPrefs.inspectorWidthPx} px`;
      saveLayoutPrefs();
      applyLayoutPrefs();
    });
    overlay.querySelector('#lay-edit-cards').addEventListener('change', (e) => {
      layoutPrefs.layoutEditMode = e.target.checked;
      saveLayoutPrefs();
      applyLayoutPrefs();
    });
    overlay.querySelector('#lay-reset').addEventListener('click', () => {
      layoutPrefs = Object.assign({}, DEFAULT_LAYOUT);
      saveLayoutPrefs();
      applyLayoutPrefs();
      renderAll(true);
      close();
    });
  }

  // --- Wire Static Shell Controls ---
  function initControls() {
    applyLayoutPrefs();
    initWorkspaceSplitter();
    const btnLayout = document.getElementById('btn-layout-menu');
    if (btnLayout) btnLayout.addEventListener('click', openLayoutModal);

    // Load saved theme
    let savedTheme = 'dark';
    try {
      savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
    } catch (e) {}
    applyTheme(savedTheme);

    document.getElementById('theme-select').addEventListener('change', (e) => {
      applyTheme(e.target.value);
      renderAll(true);
    });

    // Simple Mode vs Detailed Mode Toggle
    document.getElementById('mode-btn-simple').addEventListener('click', () => {
      project.uiMode = 'simple';
      renderAll();
    });
    document.getElementById('mode-btn-detailed').addEventListener('click', () => {
      project.uiMode = 'detailed';
      renderAll();
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + activeTab));
        renderAll(true);
      });
    });

    // Undo button, Ctrl+Z & Delete selected compartment shortcut
    document.getElementById('btn-undo').addEventListener('click', performUndo);
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        performUndo();
      } else if (e.key === 'Delete' && project.uiMode !== 'simple' && selection && selection.type === 'tier') {
        const col = project.columns[selection.colIndex];
        if (col && col.tiers[selection.tierIndex]) {
          e.preventDefault();
          pushUndo();
          col.tiers.splice(selection.tierIndex, 1);
          selection = { type: 'column', colIndex: selection.colIndex };
          renderAll();
        }
      }
    });

    document.getElementById('preset-select').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v) return;
      pushUndo();
      if (v === 'reset') {
        window.SGState.clearSavedData();
        project = window.SGState.createDefaultProject();
      } else if (v === 'default') project = window.SGState.createDefaultProject();
      else if (v === 'level2_essential') project = window.SGState.createLevel2EssentialProject();
      else if (v === 'dual') project = window.SGState.createDualIncomerProject();
      else if (v === 'blank') project = window.SGState.createBlankProject();
      selection = { type: 'mainBusbar' };
      e.target.value = '';
      renderAll();
    });

    // SLD toolbar buttons & zoom
    document.getElementById('sld-add-col').addEventListener('click', () => addNewColumn('feeders'));
    document.getElementById('sld-add-spare-col').addEventListener('click', () => addNewColumn('spare'));
    document.getElementById('sld-add-inc').addEventListener('click', () => addNewColumn('incomer'));
    document.getElementById('sld-add-coupler').addEventListener('click', () => addNewColumn('coupler'));
    document.getElementById('sld-add-interconn').addEventListener('click', () => addNewColumn('interconnector'));
    document.getElementById('sld-select-hbb').addEventListener('click', () => {
      selection = { type: 'mainBusbar' };
      renderAll();
    });
    const sldSimpBtn = document.getElementById('sld-simplify-btn');
    if (sldSimpBtn) {
      sldSimpBtn.addEventListener('click', () => {
        pushUndo();
        window.SGState.syncDetailedToSimple(project);
        renderAll();
      });
    }
    document.getElementById('sld-export-svg').addEventListener('click', () => {
      window.SGReport.exportSVG('sld-svg', `${project.meta.projectNumber || 'switchgear'}_SLD.svg`);
    });
    document.getElementById('sld-zoom-in').addEventListener('click', () => setZoom('sld', sldZoom * 1.15));
    document.getElementById('sld-zoom-out').addEventListener('click', () => setZoom('sld', sldZoom / 1.15));
    document.getElementById('sld-zoom-fit').addEventListener('click', () => fitZoom('sld'));
    document.getElementById('sld-zoom-reset').addEventListener('click', () => setZoom('sld', 1.0));
    bindCanvasPanAndZoom('sld-container', 'sld');

    // GA toolbar buttons & zoom
    document.getElementById('ga-opt-heatmap').addEventListener('change', (e) => {
      gaOptions.showHeatmap = e.target.checked;
      renderAll(true);
    });
    document.getElementById('ga-opt-dims').addEventListener('change', (e) => {
      gaOptions.showDimensions = e.target.checked;
      renderAll(true);
    });
    document.getElementById('ga-opt-busbars').addEventListener('change', (e) => {
      gaOptions.showBusbars = e.target.checked;
      renderAll(true);
    });
    const gaSyncBtn = document.getElementById('ga-sync-library');
    if (gaSyncBtn) {
      gaSyncBtn.addEventListener('click', () => syncTiersFromLibrary(null, gaSyncBtn));
    }
    const gaResetBtn = document.getElementById('ga-reset-defaults');
    if (gaResetBtn) {
      gaResetBtn.addEventListener('click', () => resetDevicesToSuggestedDefaults(gaResetBtn));
    }
    document.getElementById('ga-add-spare-col').addEventListener('click', () => addNewColumn('spare'));
    document.getElementById('ga-export-svg').addEventListener('click', () => {
      window.SGReport.exportSVG('ga-svg', `${project.meta.projectNumber || 'switchgear'}_GA.svg`);
    });
    document.getElementById('ga-zoom-in').addEventListener('click', () => setZoom('ga', gaZoom * 1.15));
    document.getElementById('ga-zoom-out').addEventListener('click', () => setZoom('ga', gaZoom / 1.15));
    document.getElementById('ga-zoom-fit').addEventListener('click', () => fitZoom('ga'));
    document.getElementById('ga-zoom-reset').addEventListener('click', () => setZoom('ga', 1.0));
    bindCanvasPanAndZoom('ga-container', 'ga');

    // File Save / Load / Share / Export / Print
    document.getElementById('btn-save-json').addEventListener('click', () => window.SGReport.exportJSON(project));
    document.getElementById('btn-load-json').addEventListener('click', () => document.getElementById('file-load-json').click());
    document.getElementById('file-load-json').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed && parsed.columns && parsed.mainBusbar) {
            pushUndo();
            parsed.deviceLibrary = window.SGState.syncLibraryWithDefaults(parsed.deviceLibrary);
            window.SGState.ensureExtras(parsed);
            project = parsed;
            selection = { type: 'mainBusbar' };
            renderAll();
          } else {
            alert('Invalid project JSON format.');
          }
        } catch (err) {
          alert('Failed to parse JSON: ' + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('btn-share-link').addEventListener('click', () => {
      const btn = document.getElementById('btn-share-link');
      try {
        const json = JSON.stringify(project);
        const b64 = btoa(unescape(encodeURIComponent(json)));
        const base = window.location.href.split('#')[0];
        const shareUrl = `${base}#data=${encodeURIComponent(b64)}`;
        window.history.replaceState(null, '', `#data=${encodeURIComponent(b64)}`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrl).then(() => {
            btn.textContent = '✓ Link Copied!';
            setTimeout(() => (btn.textContent = 'Share Link'), 2000);
          });
        } else {
          prompt('Copy shareable URL:', shareUrl);
        }
      } catch (err) {
        alert('Could not create share link: ' + err.message);
      }
    });

    const btnXlsx = document.getElementById('btn-export-xlsx');
    if (btnXlsx) btnXlsx.addEventListener('click', () => triggerExcelWorkbookExport(btnXlsx));

    const btnBasicXlsx = document.getElementById('btn-export-basic-xlsx');
    if (btnBasicXlsx) {
      btnBasicXlsx.addEventListener('click', () => {
        try {
          window.SGXlsxExport.exportBasicHeatCalcExcel(project);
          const orig = btnBasicXlsx.textContent;
          btnBasicXlsx.textContent = '✓ Basic Excel Exported!';
          setTimeout(() => (btnBasicXlsx.textContent = orig), 2000);
        } catch (err) {
          console.error('Basic Excel export failed:', err);
          alert('Basic Excel export failed: ' + err.message);
        }
      });
    }

    const btnCrudeXlsx = document.getElementById('btn-export-crude-xlsx');
    if (btnCrudeXlsx) {
      btnCrudeXlsx.addEventListener('click', () => {
        try {
          window.SGXlsxExport.exportCrude500WExcel(project);
          const orig = btnCrudeXlsx.textContent;
          btnCrudeXlsx.textContent = '✓ Crude Excel Exported!';
          setTimeout(() => (btnCrudeXlsx.textContent = orig), 2000);
        } catch (err) {
          console.error('Crude Excel export failed:', err);
          alert('Crude Excel export failed: ' + err.message);
        }
      });
    }

    const btnSimpXlsx = document.getElementById('btn-export-simple-xlsx');
    if (btnSimpXlsx) {
      btnSimpXlsx.addEventListener('click', () => {
        try {
          window.SGXlsxExport.exportSimplifiedAuditExcel(project);
          const orig = btnSimpXlsx.textContent;
          btnSimpXlsx.textContent = '✓ Audit Exported!';
          setTimeout(() => (btnSimpXlsx.textContent = orig), 2000);
        } catch (err) {
          console.error('Simplified Audit export failed:', err);
          alert('Simplified Audit Excel export failed: ' + err.message);
        }
      });
    }

    const csEval = () => {
      const allScenarios = window.SGPhysics.evaluateAllScenarios(project);
      const activeSc = allScenarios.find((s) => s.id === project.activeScenario) || allScenarios[0];
      return activeSc.result;
    };
    const btnCs = document.getElementById('btn-calc-statement');
    if (btnCs) {
      btnCs.addEventListener('click', () => {
        try {
          window.SGCalcStatement.openPrintable(project, csEval());
        } catch (err) {
          console.error(err);
          alert('Calculation statement failed: ' + err.message);
        }
      });
    }
    const btnCsDoc = document.getElementById('btn-calc-statement-doc');
    if (btnCsDoc) {
      btnCsDoc.addEventListener('click', async () => {
        try {
          await window.SGCalcStatement.exportWord(project, csEval());
          const orig = btnCsDoc.textContent;
          btnCsDoc.textContent = '✓ Downloaded';
          setTimeout(() => (btnCsDoc.textContent = orig), 2000);
        } catch (err) {
          console.error(err);
          alert('Calculation statement export failed: ' + err.message);
        }
      });
    }

    bindCoolingButtons('btn-cooling-pdf', 'btn-cooling-xlsx');

    const btnWord = document.getElementById('btn-export-word');
    if (btnWord) {
      btnWord.addEventListener('click', () => {
        const allScenarios = window.SGPhysics.evaluateAllScenarios(project);
        const activeSc = allScenarios.find((s) => s.id === project.activeScenario) || allScenarios[0];
        const simRes = project.appMode === 'simple' ? window.SGPhysics.evaluateSimpleMode(project) : null;
        window.SGReport.exportWordCalcNote(project, activeSc.result, allScenarios, simRes);
        const orig = btnWord.textContent;
        btnWord.textContent = '✓ Word Downloaded!';
        setTimeout(() => (btnWord.textContent = orig), 2000);
      });
    }

    document.getElementById('btn-export-csv').addEventListener('click', () => {
      const allScenarios = window.SGPhysics.evaluateAllScenarios(project);
      const activeSc = allScenarios.find((s) => s.id === project.activeScenario) || allScenarios[0];
      window.SGReport.exportCSV(project, activeSc.result, allScenarios);
    });

    document.getElementById('btn-print-report').addEventListener('click', () => {
      const allScenarios = window.SGPhysics.evaluateAllScenarios(project);
      const activeSc = allScenarios.find((s) => s.id === project.activeScenario) || allScenarios[0];
      triggerConfiguredPrint(activeSc.result, allScenarios);
    });

    // Mobile Menu & Slide-Over Inspector Drawer controls
    const btnMobMenu = document.getElementById('btn-mobile-menu');
    const topActions = document.querySelector('.topbar-actions');
    if (btnMobMenu && topActions) {
      btnMobMenu.addEventListener('click', () => {
        const isOpen = topActions.classList.toggle('mobile-open');
        btnMobMenu.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        btnMobMenu.textContent = isOpen ? '✕ Close' : '☰ Menu';
      });
    }
    const inspPanel = document.getElementById('inspector-panel');
    const inspBackdrop = document.getElementById('mobile-inspector-backdrop');
    const btnMobInsp = document.getElementById('btn-mobile-inspector');
    const btnCloseInsp = document.getElementById('btn-close-inspector');
    const setMobileInspOpen = (open) => {
      if (!inspPanel || !inspBackdrop) return;
      inspPanel.classList.toggle('mobile-open', open);
      inspBackdrop.classList.toggle('open', open);
    };
    if (btnMobInsp) btnMobInsp.addEventListener('click', () => setMobileInspOpen(true));
    if (btnCloseInsp) btnCloseInsp.addEventListener('click', () => setMobileInspOpen(false));
    if (inspBackdrop) inspBackdrop.addEventListener('click', () => setMobileInspOpen(false));

    // Calculation Help & Step-by-Step Breakdown Modal + Privacy Modal
    const btnCalcHelp = document.getElementById('btn-calc-help');
    if (btnCalcHelp) btnCalcHelp.addEventListener('click', openCalcHelpModal);
    document.getElementById('btn-privacy').addEventListener('click', openPrivacyModal);
    document.getElementById('btn-privacy-footer').addEventListener('click', openPrivacyModal);

    // Background Version Check (detects fresh GitHub/Cloudflare deployments automatically)
    checkForAppUpdate();
  }

  function openCalcHelpModal() {
    let overlay = document.getElementById('calc-help-modal-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'calc-help-modal-overlay';
      overlay.className = 'modal-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('open');
      });
    }

    const isSimple = project.uiMode === 'simple';
    const cfg = project.config || {};
    const rm = project.room || {};
    const sim = isSimple ? window.SGPhysics.evaluateSimpleMode(project) : null;
    const evalRes = isSimple
      ? (sim.activeEvalRes || window.SGPhysics.evaluateSwitchgear(project, project.activeScenario))
      : window.SGPhysics.evaluateSwitchgear(project, project.activeScenario);

    const hbbRes = isSimple ? sim.hbbRes : evalRes.hbbRes;
    const bbSpec = isSimple ? (sim.tempProject ? sim.tempProject.mainBusbar : project.mainBusbar) : project.mainBusbar;
    const totalKW = Number(isSimple ? sim.active.totalKW : evalRes.totals.grandTotalKW) || 0;
    const totalW = Number(isSimple ? sim.active.totalW : evalRes.totals.grandTotalW) || 0;
    const busbarW = Number(isSimple ? sim.active.busbarW : evalRes.totals.totalBusbarW) || 0;
    const hbbW = Number(isSimple ? sim.active.hbbLossW : evalRes.totals.totalHbbLossW) || 0;
    const vbbW = Number(isSimple ? sim.active.vbbLossW : evalRes.totals.totalVbbLossW) || 0;
    const jointsW = Number(isSimple ? sim.active.jointsW : evalRes.totals.totalTakeoffAndJointW) || 0;
    const devicesW = Number(isSimple ? sim.active.devicesW : evalRes.totals.totalDevicesW) || 0;
    const auxW = Number(isSimple ? sim.active.auxW : evalRes.totals.totalAuxW) || 0;
    const incA = Number(isSimple ? sim.active.totalBoardA : evalRes.totals.totalIncomerCurrentA) || 0;
    const peakWm = Number(isSimple ? sim.active.hbbPeakWPerM : evalRes.totals.maxHbbWPerM) || 0;
    const rv = window.SGPhysics.calcRoomVentilation(rm, totalKW, cfg.hvacSafetyMarginPct);

    // Collect unique source references from active board devices (respecting Simple Mode vs Detailed Mode)
    const srcMap = new Map();
    const srcCols = isSimple && sim && sim.tempProject ? sim.tempProject.columns : (project.columns || []);
    srcCols.forEach((c) => {
      (c.tiers || []).forEach((t) => {
        if (t.role === 'spacer') return;
        const tpl = (project.deviceLibrary || []).find((x) => x.id === t.templateId);
        const key = t.templateId || t.description;
        if (!srcMap.has(key)) {
          srcMap.set(key, {
            name: t.description || t.category,
            inA: t.ratedCurrentA,
            pnW: t.ratedLossW,
            fixW: t.fixedLossW || 0,
            ref: t.sourceRef || (tpl && tpl.sourceRef) || 'IEC 60947 / IEC TR 60890 Representative Data',
            url: t.sourceUrl || (tpl && tpl.sourceUrl) || '',
          });
        }
      });
    });

    overlay.innerHTML = `
      <div class="modal-card" style="max-width:860px;max-height:88vh;overflow-y:auto;">
        <div class="modal-header">
          <div>
            <h3>📖 Calculation Help, Step-by-Step Worked Breakdown &amp; Sources</h3>
            <div class="modal-sub">Live worked audit for <strong>${esc(project.meta.projectName)}</strong> · Mode: <strong>${isSimple ? 'Simple Mode' : 'Detailed Mode'}</strong> · Scenario: <strong>${esc(project.activeScenario)}</strong></div>
          </div>
          <button class="modal-close" id="calc-help-close" title="Close">×</button>
        </div>
        <div class="modal-body" style="gap:14px;">
          <div class="insp-section-title">1. Live Step-by-Step Calculation Breakdown (Using Your Actual Inputs)</div>
          <table class="data-table" style="font-size:11.5px;">
            <thead>
              <tr><th style="width:155px;">Step</th><th>Governing Equation &amp; Live Substituted Math</th><th class="num" style="width:115px;">Live Result</th><th style="width:150px;">Source / Standard</th></tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Step 1: Busbar R_AC(T)</strong></td>
                <td><code>A = ${bbSpec.barsPerPhase}×${bbSpec.widthMm}×${bbSpec.thicknessMm} = ${hbbRes.areaMm2} mm²</code> · <code>R_DC(20°) = ${hbbRes.rDc20_uOhmPerM.toFixed(2)} µΩ/m</code> → <code>R_DC(${bbSpec.operatingTempC}°C) = ${hbbRes.rDcT_uOhmPerM.toFixed(2)} µΩ/m</code> × <code>k_AC(${(hbbRes.kAcUsed || 1.2).toFixed(3)})</code></td>
                <td class="num"><strong>${hbbRes.rAcT_uOhmPerM.toFixed(2)} µΩ/m</strong></td>
                <td>IEC 60439 / CDA Pub 22 (${esc(bbSpec.material)})</td>
              </tr>
              <tr>
                <td><strong>Step 2: Busbars &amp; Joints</strong></td>
                <td><code>P = Σ(3·I²·R_AC·L) + Σ(3·I²·R_joint)</code> → HBB <strong>${hbbW.toFixed(1)} W</strong> (Peak ${peakWm.toFixed(1)} W/m @ ${Math.round(incA)} A) + VBB <strong>${vbbW.toFixed(1)} W</strong> + Joints/Take-offs <strong>${jointsW.toFixed(1)} W</strong></td>
                <td class="num"><strong>${busbarW.toFixed(1)} W</strong></td>
                <td>Joule's Law · Tab 3 / Sheet 04</td>
              </tr>
              <tr>
                <td><strong>Step 3: Devices &amp; Drives</strong></td>
                <td><code>P_op = P_fix + P_n·(I_op/I_n)²</code> (VSD/IGBT: <code>0.25 + 0.75·(I_op/I_n)</code>; 1P circuits use <code>V_ph = ${Math.round((cfg.voltageV || 400) / Math.sqrt(3))}V</code> &amp; <code>I_1P/3</code> on 3P bus). Motors: DOL/Y-Δ/soft-start current <code>I_FLC·√(m²+(1−m²)p²)</code>; VSD input <code>I_FLC·p·√(1+THDi²)</code>; starts &amp; running time via thermal-equivalent <code>I_eq = √(d·I_run² + (n·t/3600)·(k·I_FLC)²)</code>; VSD reactors/filters as I²R items; soft-start SCR <code>3·1.5V·I_start·n·t/3600</code></td>
                <td class="num"><strong>${devicesW.toFixed(1)} W</strong></td>
                <td>IEC TR 60890 · IEC 61800-9-2 · Eaton DS 10164</td>
              </tr>
              <tr>
                <td><strong>Step 4: Total Heat Output</strong></td>
                <td><code>P_total = ${busbarW.toFixed(1)} W (Busbars) + ${devicesW.toFixed(1)} W (Devices) + ${auxW.toFixed(1)} W (Panel Aux)</code> = <strong>${totalW.toFixed(0)} W</strong> (${Math.round(totalW * 3.41214).toLocaleString()} BTU/hr)</td>
                <td class="num"><strong>${totalKW.toFixed(3)} kW</strong></td>
                <td>IEC 61439-1 Thermal Balance</td>
              </tr>
              <tr>
                <td><strong>Step 5: HVAC &amp; Airflow</strong></td>
                <td><code>Q_design = ${totalKW.toFixed(2)} × (1 + ${cfg.hvacSafetyMarginPct}%) + ${rm.otherRoomHeatKW} kW = ${rv.designHeatKW.toFixed(2)} kW</code> · Room <code>${rm.lengthM}×${rm.widthM}×${rm.heightM}m = ${rv.volumeM3.toFixed(0)} m³</code> · <code>ΔT = ${rm.maxRoomTempC} − ${rm.ambientTempC} = ${rv.deltaT.toFixed(1)} K</code> → <code>V̇ = Q / (ρ·c_p·ΔT)</code></td>
                <td class="num"><strong>${rv.reqFlowLs.toFixed(0)} L/s<br>${rv.ach.toFixed(2)} ACH</strong></td>
                <td>CIBSE Guide A Sensible Heat Balance</td>
              </tr>
              <tr>
                <td><strong>Step 6: Ventilation Verdict</strong></td>
                <td>Natural stack capacity through <code>${rm.louverFreeAreaM2} m²</code> louvers (<code>H_stack = ${rm.stackHeightM} m</code>): <strong>${rv.natCapacityKW.toFixed(2)} kW</strong> (${rv.natFlowM3h.toFixed(0)} m³/h, est. room temp <strong>${rv.estNatRoomTempC.toFixed(1)}°C</strong>) → <strong>${esc(rv.verdictTitle)}</strong></td>
                <td class="num" style="color:${rv.verdictColor};"><strong>${String(rv.verdictCode || 'OK').replace('_', ' ').toUpperCase()}</strong></td>
                <td>CIBSE AM10 Natural Buoyancy</td>
              </tr>
            </tbody>
          </table>

          <div class="insp-section-title">2. Where Device &amp; Datasheet Values Come From (Audit References)</div>
          <table class="data-table" style="font-size:11px;">
            <thead>
              <tr><th>Device / Starter Model</th><th class="num">In (A)</th><th class="num">Pn (W)</th><th class="num">Fix (W)</th><th>Data Source / Evidence Link</th></tr>
            </thead>
            <tbody>
              ${Array.from(srcMap.values())
                .map(
                  (s) => `<tr>
                    <td>${esc(s.name)}</td>
                    <td class="num">${s.inA}</td>
                    <td class="num">${s.pnW}</td>
                    <td class="num">${s.fixW}</td>
                    <td>${esc(s.ref)}${s.url ? ` <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:600;">[Datasheet ↗]</a>` : ''}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div class="notice-box" style="font-size:11.5px;">
            <strong>Tip for Excel Export:</strong> Clicking <strong>📊 Export Excel (.xlsx)</strong> automatically embeds this exact live Step-by-Step Worked Calculation Breakdown and all cell/standard source references on Tab <strong><code>08_Calc_Help_&amp;_Method</code></strong>!
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button class="btn btn-primary" id="calc-help-ok">Close Help</button>
          </div>
        </div>
      </div>
    `;

    overlay.classList.add('open');
    document.getElementById('calc-help-close').addEventListener('click', () => overlay.classList.remove('open'));
    document.getElementById('calc-help-ok').addEventListener('click', () => overlay.classList.remove('open'));
  }

  function openPrivacyModal() {
    let overlay = document.getElementById('privacy-modal-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'privacy-modal-overlay';
      overlay.className = 'modal-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('open');
      });
    }

    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Data Privacy, Storage & Security Notice">
        <div class="modal-header">
          <div>
            <span class="pill-badge">Version ${APP_VERSION} · Client-Side Only</span>
            <h2 class="modal-title">🔒 Data Privacy, Storage &amp; Security Notice</h2>
          </div>
          <div class="modal-header-actions">
            <button id="privacy-close-btn" class="btn btn-sm btn-secondary">✕ Close</button>
          </div>
        </div>
        <div class="modal-body">
          <div class="privacy-callout">
            <strong>⚠️ Advisory on Sensitive Information:</strong> Do <strong>NOT</strong> enter confidential, security-classified, critical national infrastructure (CNI), defence, or client-restricted site details (such as real site names, confidential tag trees, or proprietary contract numbers). Use anonymised or generic labels (e.g. <code>MSB-A</code>, <code>Pump 1</code>, <code>Area 1</code>) instead.
          </div>
          <div class="privacy-list">
            <div class="privacy-item">
              <h4>1. Server Storage &amp; Network Transmission: NONE (0 Bytes)</h4>
              <p>This calculator is 100% static client-side HTML, CSS, and JavaScript. There is no backend database, no user account system, no third-party analytics/trackers, and no external CDN scripts. None of your switchboard parameters, circuit loads, or calculations are ever sent to Cloudflare, GitHub, or any remote server.</p>
            </div>
            <div class="privacy-item">
              <h4>2. How Auto-Save Works (Browser localStorage)</h4>
              <p>As you edit, your project state and selected colour theme are saved locally inside <strong>your browser's own <code>localStorage</code></strong> on this computer so work is not lost if you refresh. Data remains strictly on your local device unless you export or clear it.</p>
            </div>
            <div class="privacy-item">
              <h4>3. Manual File Exports (Excel .xlsx / JSON / CSV / SVG / Print PDF)</h4>
              <p>Clicking <strong>Export Excel (.xlsx)</strong>, <strong>Save JSON</strong>, <strong>CSV</strong>, <strong>Export SVG</strong>, or <strong>Print / PDF</strong> generates files locally in your browser's memory and saves them directly to your computer—nothing is uploaded.</p>
            </div>
            <div class="privacy-item">
              <h4>4. How "Share Link" Works (#data= URL Fragment)</h4>
              <p>Clicking <strong>Share Link</strong> encodes your project JSON into the browser URL hash (<code>#data=...</code>). Although URL hash fragments are not sent in standard HTTP requests to servers, <strong>anyone who receives that link can decode the project data inside it</strong>. Only share links containing non-sensitive, anonymised board data.</p>
            </div>
            <div class="privacy-item">
              <h4>5. Version Tracking &amp; Updates</h4>
              <p>When hosted on the web, the app checks <code>version.json</code> (a read-only static file containing only the release number) with cache disabled so you are alerted immediately whenever a newer GitHub/Cloudflare deployment goes live.</p>
            </div>
          </div>
          <div class="action-row" style="margin-top:8px;justify-content:space-between;align-items:center;">
            <span class="toolbar-hint">Using a shared workstation? Wipe your locally stored project below.</span>
            <button id="privacy-clear-btn" class="btn btn-sm btn-danger">Clear Browser Saved Data &amp; Reset</button>
          </div>
        </div>
      </div>
    `;

    overlay.classList.add('open');
    document.getElementById('privacy-close-btn').addEventListener('click', () => overlay.classList.remove('open'));
    document.getElementById('privacy-clear-btn').addEventListener('click', () => {
      window.SGState.clearSavedData();
      window.history.replaceState(null, '', window.location.pathname);
      project = window.SGState.createDefaultProject();
      selection = { type: 'mainBusbar' };
      undoStack.length = 0;
      applyTheme('dark');
      overlay.classList.remove('open');
      renderAll();
    });
  }

  function checkForAppUpdate() {
    if (window.location.protocol === 'file:') return;
    const statusEl = document.getElementById('update-status');
    const check = () => {
      fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || !data.version || !statusEl) return;
          if (data.version !== APP_VERSION) {
            statusEl.textContent = `🔄 New version v${data.version} live — Click to update`;
            statusEl.classList.add('has-update');
            statusEl.onclick = () => {
              const url = new URL(window.location.href);
              url.searchParams.set('v', data.version);
              window.location.href = url.toString();
            };
          } else {
            statusEl.textContent = `v${APP_VERSION} · Up to date`;
            statusEl.classList.remove('has-update');
          }
        })
        .catch(() => {});
    };
    check();
    setInterval(check, 60000);
  }

  initControls();
  renderAll();
})();
