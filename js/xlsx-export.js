/**
 * Client-Side Live Excel Workbook (.xlsx) Exporter
 * Patches the embedded 10-sheet, 100% macro-free, protected Excel calculator template
 * directly in the browser (zero external libraries, works 100% offline & on Cloudflare).
 *
 * Preserves ALL formulas, charts, Conditional Formatting Heat Maps (Live SLD & GA),
 * Data Validations, Hyperlinks, Print Layouts, and Sheet Protection (only blue entry
 * cells selectable; formulas hidden; admin password: CEI).
 */

window.SGXlsxExport = (function () {
  'use strict';

  const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

  // --- Standard IEEE 802.3 CRC-32 ---
  const CRC_TABLE = (function () {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support native DecompressionStream for .xlsx export.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  function parseZip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find End of Central Directory (EOCD) signature 0x06054b50
    let eocdPos = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos < 0) throw new Error('Invalid .xlsx template archive (EOCD not found).');

    const totalEntries = view.getUint16(eocdPos + 10, true);
    const cdOffset = view.getUint32(eocdPos + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = [];

    let pos = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('Invalid ZIP central directory entry.');
      const flags = view.getUint16(pos + 8, true);
      const method = view.getUint16(pos + 10, true);
      const modTime = view.getUint16(pos + 12, true);
      const modDate = view.getUint16(pos + 14, true);
      const crc = view.getUint32(pos + 16, true);
      const compSize = view.getUint32(pos + 20, true);
      const uncompSize = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const extAttr = view.getUint32(pos + 38, true);
      const localOffset = view.getUint32(pos + 42, true);

      const nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen);
      const name = dec.decode(nameBytes);

      // Locate compressed payload from local file header
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);

      entries.push({
        name,
        nameBytes,
        flags: flags & ~0x08, // clear data descriptor bit when rebuilding
        method,
        modTime,
        modDate,
        crc,
        compSize,
        uncompSize,
        extAttr,
        compData,
      });

      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function buildZip(entries) {
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const nameLen = e.nameBytes.length;

      // Local File Header (30 bytes + name)
      const lh = new Uint8Array(30 + nameLen);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true); // version needed
      lv.setUint16(6, e.flags, true);
      lv.setUint16(8, e.method, true);
      lv.setUint16(10, e.modTime, true);
      lv.setUint16(12, e.modDate, true);
      lv.setUint32(14, e.crc, true);
      lv.setUint32(18, e.compSize, true);
      lv.setUint32(22, e.uncompSize, true);
      lv.setUint16(26, nameLen, true);
      lv.setUint16(28, 0, true);
      lh.set(e.nameBytes, 30);

      localParts.push(lh, e.compData);

      // Central Directory Entry (46 bytes + name)
      const cd = new Uint8Array(46 + nameLen);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true); // version made by
      cv.setUint16(6, 20, true); // version needed
      cv.setUint16(8, e.flags, true);
      cv.setUint16(10, e.method, true);
      cv.setUint16(12, e.modTime, true);
      cv.setUint16(14, e.modDate, true);
      cv.setUint32(16, e.crc, true);
      cv.setUint32(20, e.compSize, true);
      cv.setUint32(24, e.uncompSize, true);
      cv.setUint16(28, nameLen, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, e.extAttr, true);
      cv.setUint32(42, offset, true);
      cd.set(e.nameBytes, 46);
      cdParts.push(cd);

      offset += lh.length + e.compData.length;
    }

    const cdStart = offset;
    let cdSize = 0;
    cdParts.forEach((p) => (cdSize += p.length));

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdStart, true);
    ev.setUint16(20, 0, true);

    const totalLen = cdStart + cdSize + 22;
    const result = new Uint8Array(totalLen);
    let cursor = 0;
    for (const p of localParts) {
      result.set(p, cursor);
      cursor += p.length;
    }
    for (const p of cdParts) {
      result.set(p, cursor);
      cursor += p.length;
    }
    result.set(eocd, cursor);
    return result;
  }

  // --- XML Worksheet Cell Helpers (DOM-based, zero regex corruption) ---
  function indexCells(doc) {
    const map = new Map();
    const cells = doc.getElementsByTagNameNS(NS_MAIN, 'c');
    for (let i = 0; i < cells.length; i++) {
      const ref = cells[i].getAttribute('r');
      if (ref) map.set(ref, cells[i]);
    }
    return map;
  }

  function getCellText(cellEl) {
    if (!cellEl) return '';
    const tNodes = cellEl.getElementsByTagNameNS(NS_MAIN, 't');
    if (tNodes.length > 0) return tNodes[0].textContent || '';
    const vNodes = cellEl.getElementsByTagNameNS(NS_MAIN, 'v');
    if (vNodes.length > 0) return vNodes[0].textContent || '';
    return '';
  }

  function clearCellChildren(cellEl) {
    while (cellEl.firstChild) cellEl.removeChild(cellEl.firstChild);
    cellEl.removeAttribute('t');
  }

  function setCellValue(doc, cellMap, ref, val) {
    const c = cellMap.get(ref);
    if (!c) return;
    clearCellChildren(c);
    if (val === null || val === undefined || val === '') {
      return;
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      const v = doc.createElementNS(NS_MAIN, 'v');
      v.textContent = String(val);
      c.appendChild(v);
    } else {
      c.setAttribute('t', 'inlineStr');
      const isEl = doc.createElementNS(NS_MAIN, 'is');
      const tEl = doc.createElementNS(NS_MAIN, 't');
      const s = String(val);
      if (s.startsWith(' ') || s.endsWith(' ') || s.includes('\n')) {
        tEl.setAttribute('xml:space', 'preserve');
      }
      tEl.textContent = s;
      isEl.appendChild(tEl);
      c.appendChild(isEl);
    }
  }

  // --- Mappings between Web App state and Excel workbook dropdown strings ---
  const MATERIAL_TO_EXCEL = {
    cu_100: 'Copper (Cu 100% IACS)',
    cu_98: 'Copper (Cu 98% IACS)',
    al_61: 'Aluminium (Al 61% IACS)',
    al_55: 'Aluminium (Al 55% IACS)',
  };

  const SCENARIO_TO_EXCEL = {
    normal: 'Normal (N)',
    n1_transfer: 'N-1 Firm Transfer',
    normal_future: 'Normal + Future',
    worst_case: 'Worst-Case (N-1 + Future)',
  };

  const BB_PRESET_TO_EXCEL = {
    'bb-630': '630 A — 1×50×6 mm Cu (300 mm²)',
    'bb-800': '800 A — 1×60×8 mm Cu (480 mm²)',
    'bb-1000': '1000 A — 2×50×6 mm Cu (600 mm²)',
    'bb-1250': '1250 A — 2×75×6 mm Cu (900 mm²)',
    'bb-1600': '1600 A — 2×80×8 mm Cu (1280 mm²)',
    'bb-2000': '2000 A — 2×80×10 mm Cu (1600 mm²)',
    'bb-2500': '2500 A — 2×100×10 mm Cu (2000 mm²)',
    'bb-3200': '3200 A — 3×100×10 mm Cu (3000 mm²)',
    'bb-4000': '4000 A — 4×100×10 mm Cu (4000 mm²)',
  };

  const TOPO_TO_EXCEL = {
    single: 'Single Incomer',
    single_interconn: 'Single Incomer + Interconnector (A→B)',
    dual_coupler: 'Dual Incomer + Bus Coupler',
    dual_coupler_interconn: 'Single Incomer + Interconnector (A→B)',
  };

  const ROLE_TO_EXCEL = {
    incomer: 'Incomer',
    feeder: 'Feeder',
    interconnector: 'Interconnector',
    bus_coupler: 'Bus Coupler',
    spacer: 'Spare / Placeholder',
  };

  const STATUS_TO_EXCEL = {
    active: 'Active',
    future: 'Future',
    standby: 'Standby',
  };

  function stripWildcards(str) {
    return String(str || '').replace(/[~*?]/g, '');
  }

  function detectLossModel(tierOrTpl) {
    if (tierOrTpl.lossModel === 'vsd_efficiency') return 'vsd';
    if (Array.isArray(tierOrTpl.subComponents)) {
      if (tierOrTpl.subComponents.some((sc) => sc.lossModel === 'vsd_efficiency')) return 'vsd';
    }
    if (String(tierOrTpl.category || '').toLowerCase().includes('vsd')) return 'vsd';
    return 'quadratic';
  }

  function writeBusbarColumn(doc, map, colL, bb) {
    if (!bb) return;
    setCellValue(doc, map, `${colL}37`, bb.certRef || bb.label || 'Custom Busbar');
    setCellValue(doc, map, `${colL}38`, Number(bb.ratedCurrentA) || 1250);
    setCellValue(doc, map, `${colL}39`, MATERIAL_TO_EXCEL[bb.material] || 'Copper (Cu 100% IACS)');
    setCellValue(doc, map, `${colL}40`, Math.max(1, Number(bb.barsPerPhase) || 1));
    setCellValue(doc, map, `${colL}41`, Math.max(10, Number(bb.widthMm) || 60));
    setCellValue(doc, map, `${colL}42`, Math.max(3, Number(bb.thicknessMm) || 6));
    setCellValue(doc, map, `${colL}43`, Math.max(2, Number(bb.gapMm || bb.thicknessMm) || 6));
    setCellValue(doc, map, `${colL}44`, Math.max(30, Number(bb.phaseSpacingMm) || 120));
    setCellValue(doc, map, `${colL}45`, bb.orientation === 'flat' ? 'Flat' : 'Edge');
    setCellValue(doc, map, `${colL}46`, Number(bb.operatingTempC != null ? bb.operatingTempC : 70));
    setCellValue(doc, map, `${colL}47`, Number(bb.neutralSizeRatio != null ? bb.neutralSizeRatio : 0.5));
    setCellValue(doc, map, `${colL}48`, bb.acFactorMode === 'calculated' ? 'Calculated' : 'Manual');
    setCellValue(doc, map, `${colL}49`, Math.max(1, Number(bb.manualSFactor) || 1.2));
    setCellValue(doc, map, `${colL}50`, Math.max(0, Number(bb.enclosureEddyFactor != null ? bb.enclosureEddyFactor : 0.02)));
  }

  async function buildXlsxBytes(project) {
    if (!window.SGXlsxTemplateB64) {
      throw new Error('Embedded Excel template data (xlsx-template-data.js) is not loaded.');
    }

    const tplBytes = b64ToBytes(window.SGXlsxTemplateB64);
    const entries = parseZip(tplBytes);
    const entryMap = new Map(entries.map((e) => [e.name, e]));
    const dec = new TextDecoder('utf-8');
    const enc = new TextEncoder();
    const parser = new DOMParser();
    const serializer = new XMLSerializer();

    async function loadSheetDoc(path) {
      const e = entryMap.get(path);
      if (!e) throw new Error('Missing worksheet in Excel template: ' + path);
      const raw = e.method === 0 ? e.compData : await inflateRaw(e.compData);
      const xmlStr = dec.decode(raw);
      return parser.parseFromString(xmlStr, 'application/xml');
    }

    function saveSheetDoc(path, doc) {
      const e = entryMap.get(path);
      const xmlStr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serializer.serializeToString(doc);
      const bytes = enc.encode(xmlStr);
      e.method = 0; // STORE (100% standard PKZIP, zero browser compat risk)
      e.compData = bytes;
      e.compSize = bytes.length;
      e.uncompSize = bytes.length;
      e.crc = crc32(bytes);
    }

    // Load the 6 input/library worksheets
    const [docSmp, docSum, docBus, docFed, docLib, docRm] = await Promise.all([
      loadSheetDoc('xl/worksheets/sheet1.xml'),
      loadSheetDoc('xl/worksheets/sheet2.xml'),
      loadSheetDoc('xl/worksheets/sheet3.xml'),
      loadSheetDoc('xl/worksheets/sheet4.xml'),
      loadSheetDoc('xl/worksheets/sheet8.xml'),
      loadSheetDoc('xl/worksheets/sheet9.xml'),
    ]);

    const mapSmp = indexCells(docSmp);
    const mapSum = indexCells(docSum);
    const mapBus = indexCells(docBus);
    const mapFed = indexCells(docFed);
    const mapLib = indexCells(docLib);
    const mapRm  = indexCells(docRm);

    // 1. Read existing library catalog in sheet8 (06_Device_&_Fuse_Library, rows 5..225)
    const excelLib = new Map(); // name -> { inA, pnW, fixW, model }
    let nextCustomLibRow = 5;
    for (let r = 5; r <= 225; r++) {
      const name = getCellText(mapLib.get(`A${r}`)).trim();
      if (name) {
        excelLib.set(name, {
          inA: Number(getCellText(mapLib.get(`G${r}`))) || 0,
          pnW: Number(getCellText(mapLib.get(`H${r}`))) || 0,
          fixW: Number(getCellText(mapLib.get(`I${r}`))) || 0,
          model: getCellText(mapLib.get(`J${r}`)).trim() || 'quadratic',
        });
        nextCustomLibRow = r + 1;
      }
    }

    function ensureLibraryMatch(item, fallbackLabel) {
      const cleanName = stripWildcards(item.name || item.description || fallbackLabel || 'Custom Device');
      const wantIn = Math.max(1, Number(item.ratedCurrentA) || 1);
      // The workbook holds one I_n / P_n per device. When sub-components have
      // their own rated currents (e.g. MS165-73 + AF80), refer each one to the
      // device I_n: P_n,eq = Σ P_n,i·(I_n / I_n,i)², which is exact for I²R scaling.
      let pnRaw = Number(item.ratedLossW) || 0;
      const subsEq = Array.isArray(item.subComponents) ? item.subComponents : [];
      if (subsEq.length && !subsEq.some((sc) => sc.lossModel === 'vsd_efficiency')) {
        pnRaw = subsEq.reduce((acc, sc) => {
          const inI = Math.max(1, Number(sc.ratedCurrentA) || wantIn);
          return acc + (Number(sc.ratedLossW) || 0) * Math.pow(wantIn / inI, 2);
        }, 0);
      }
      const wantPn = Math.round(pnRaw * 10) / 10;
      const wantFix = Math.round((Number(item.fixedLossW) || 0) * 10) / 10;
      const wantMod = detectLossModel(item);

      // Check exact name match + matching thermal parameters
      const exact = excelLib.get(cleanName);
      if (
        exact &&
        Math.abs(exact.inA - wantIn) < 0.5 &&
        Math.abs(exact.pnW - wantPn) < 0.6 &&
        Math.abs(exact.fixW - wantFix) < 0.6 &&
        exact.model === wantMod
      ) {
        return cleanName;
      }

      // Also check by matching the web catalog template ID's canonical name
      if (item.templateId && project.deviceLibrary) {
        const tpl = project.deviceLibrary.find((t) => t.id === item.templateId);
        if (tpl) {
          const tplClean = stripWildcards(tpl.name);
          const exTpl = excelLib.get(tplClean);
          if (
            exTpl &&
            Math.abs(exTpl.inA - wantIn) < 0.5 &&
            Math.abs(exTpl.pnW - wantPn) < 0.6 &&
            Math.abs(exTpl.fixW - wantFix) < 0.6 &&
            exTpl.model === wantMod
          ) {
            return tplClean;
          }
        }
      }

      // Otherwise register a custom entry in the empty custom rows of 06_Device_&_Fuse_Library!
      let customKey = cleanName;
      if (excelLib.has(customKey)) {
        customKey = stripWildcards(`${item.tag || 'Custom'} — ${cleanName} (${wantIn}A, ${wantPn}W)`);
      }
      if (!excelLib.has(customKey) && nextCustomLibRow <= 225) {
        const rr = nextCustomLibRow++;
        setCellValue(docLib, mapLib, `A${rr}`, customKey);
        setCellValue(docLib, mapLib, `B${rr}`, item.category || 'Custom');
        setCellValue(docLib, mapLib, `C${rr}`, item.manufacturer || 'Web Export');
        setCellValue(docLib, mapLib, `D${rr}`, item.modelSeries || 'Custom Spec');
        setCellValue(docLib, mapLib, `E${rr}`, item.defaultKw ? `${item.defaultKw} kW` : `${wantIn} A`);
        setCellValue(docLib, mapLib, `F${rr}`, ROLE_TO_EXCEL[item.role] || 'Feeder');
        setCellValue(docLib, mapLib, `G${rr}`, wantIn);
        setCellValue(docLib, mapLib, `H${rr}`, wantPn);
        setCellValue(docLib, mapLib, `I${rr}`, wantFix);
        setCellValue(docLib, mapLib, `J${rr}`, wantMod);
        setCellValue(docLib, mapLib, `K${rr}`, Number(item.heightMm || item.defaultHeightMm) || 250);
        setCellValue(docLib, mapLib, `L${rr}`, item.sourceRef || 'Exported from Web App');
        setCellValue(docLib, mapLib, `M${rr}`, item.sourceUrl || '');
        excelLib.set(customKey, { inA: wantIn, pnW: wantPn, fixW: wantFix, model: wantMod });
      }
      return customKey;
    }

    // 2. Patch 00_Simple_Mode (sheet1.xml)
    const sm = project.simpleMode || {};
    const lib = project.deviceLibrary || [];
    const findTpl = (id) => lib.find((t) => t.id === id) || {};
    setCellValue(docSmp, mapSmp, 'B6', BB_PRESET_TO_EXCEL[sm.busbarPresetId] || '1250 A — 2×75×6 mm Cu (900 mm²)');
    setCellValue(docSmp, mapSmp, 'B7', TOPO_TO_EXCEL[sm.topology] || 'Single Incomer + Interconnector (A→B)');
    setCellValue(docSmp, mapSmp, 'B8', Math.max(1, Number(sm.columnCount) || 5));
    setCellValue(docSmp, mapSmp, 'B9', Math.max(1, Number(sm.manualSFactor) || 1.2));
    setCellValue(docSmp, mapSmp, 'B10', Math.max(0, Number(sm.dolCount) || 0));
    setCellValue(docSmp, mapSmp, 'B11', ensureLibraryMatch(findTpl(sm.dolTemplateId), 'DOL Starter 37 kW (100A frame)'));
    setCellValue(docSmp, mapSmp, 'B12', Math.max(0, Number(sm.vsdCount) || 0));
    setCellValue(docSmp, mapSmp, 'B13', ensureLibraryMatch(findTpl(sm.vsdTemplateId), 'VSD / Inverter Drive 45 kW (2.8% loss)'));
    setCellValue(docSmp, mapSmp, 'B14', Math.max(0, Number(sm.feederCount) || 0));
    setCellValue(docSmp, mapSmp, 'B15', ensureLibraryMatch(findTpl(sm.feederTemplateId), 'Eaton 250NHG1B — 250A NH1 gG HRC (19.0W/link)'));
    setCellValue(docSmp, mapSmp, 'B16', Math.max(0.05, Math.min(1.25, (Number(sm.avgLoadPct) || 75) / 100)));
    setCellValue(docSmp, mapSmp, 'B17', Math.max(0.2, Math.min(1.0, Number(sm.rdf) || 0.9)));
    setCellValue(docSmp, mapSmp, 'B18', Math.max(0, (Number(sm.futureGrowthPct) || 20) / 100));
    setCellValue(docSmp, mapSmp, 'B19', Math.max(0, Number(sm.n1TransferA) || 850));
    setCellValue(
      docSmp,
      mapSmp,
      'B20',
      sm.inputStyle === 'counts'
        ? 'Quick Counts'
        : sm.calcBasis === 'conservative'
        ? 'Tier Grid (Conservative 90°C)'
        : 'Tier Grid'
    );
    const smGrid = Array.isArray(sm.tierGrid) ? sm.tierGrid : [];
    const smColLetters = ['B', 'C', 'D', 'E', 'F', 'G'];
    for (let tIdx = 0; tIdx < 6; tIdx++) {
      for (let cIdx = 0; cIdx < 6; cIdx++) {
        const colL = smColLetters[cIdx];
        const gCol = smGrid[cIdx];
        const tplId = gCol && Array.isArray(gCol.tiers) ? gCol.tiers[tIdx] : '';
        if (tplId) {
          setCellValue(docSmp, mapSmp, `${colL}${49 + tIdx}`, ensureLibraryMatch(findTpl(tplId), ''));
        } else {
          setCellValue(docSmp, mapSmp, `${colL}${49 + tIdx}`, '');
        }
        const ovAmps = gCol && Array.isArray(gCol.loads) && gCol.loads[tIdx] !== '' && gCol.loads[tIdx] != null ? Number(gCol.loads[tIdx]) : '';
        const ovPhase = gCol && Array.isArray(gCol.phases) && gCol.phases[tIdx] ? gCol.phases[tIdx] : '';
        setCellValue(docSmp, mapSmp, `${colL}${59 + tIdx}`, ovAmps);
        setCellValue(docSmp, mapSmp, `${colL}${67 + tIdx}`, ovPhase);
      }
    }

    // 3. Patch 01_Summary (sheet2.xml)
    const isSimple = project.uiMode === 'simple';
    setCellValue(docSum, mapSum, 'C8', isSimple ? 'Simple Mode' : 'Detailed Mode');
    setCellValue(docSum, mapSum, 'C9', SCENARIO_TO_EXCEL[project.activeScenario] || 'Normal (N)');
    if (project.reportConfig) {
      setCellValue(docSum, mapSum, 'D52', project.reportConfig.checkedBy || '');
      setCellValue(docSum, mapSum, 'F52', project.reportConfig.approvedBy || '');
    }

    // 4. Patch 02_Board_&_Busbars (sheet3.xml)
    const m = project.meta || {};
    const cfg = project.config || {};
    setCellValue(docBus, mapBus, 'B5', m.projectName || 'LV Switchboard');
    setCellValue(docBus, mapBus, 'B6', m.projectNumber || 'CEI-TH-001');
    setCellValue(docBus, mapBus, 'B7', m.engineer || 'CE&I Engineering');
    setCellValue(docBus, mapBus, 'B8', `${m.revision || 'Rev A'}  |  ${m.date || new Date().toISOString().slice(0, 10)}`);
    // In Detailed Mode set Inherit = No so exact website busbar/RDF/growth values are preserved verbatim!
    setCellValue(docBus, mapBus, 'B9', isSimple ? 'Yes' : 'No');

    setCellValue(docBus, mapBus, 'B12', Number(cfg.voltageV) || 400);
    setCellValue(docBus, mapBus, 'B13', Number(cfg.frequencyHz) || 50);
    setCellValue(docBus, mapBus, 'B14', cfg.poles === '3P' ? '3P' : '3P+N');
    setCellValue(docBus, mapBus, 'B15', Number(cfg.neutralCurrentRatio != null ? cfg.neutralCurrentRatio : 0.1));
    setCellValue(docBus, mapBus, 'B16', Number(cfg.diversityFactorRDF != null ? cfg.diversityFactorRDF : 0.9));
    setCellValue(docBus, mapBus, 'B17', (Number(cfg.globalFutureGrowthPct != null ? cfg.globalFutureGrowthPct : 15)) / 100);
    setCellValue(docBus, mapBus, 'B18', Number(cfg.panelHeightMm) || 2200);
    setCellValue(docBus, mapBus, 'B19', Number(cfg.panelDepthMm) || 800);
    setCellValue(docBus, mapBus, 'B20', Number(cfg.hbbChamberHeightMm) || 350);
    setCellValue(docBus, mapBus, 'B21', cfg.hbbPosition === 'bottom' ? 'Bottom' : 'Top');
    setCellValue(docBus, mapBus, 'B22', Number(cfg.takeoffTailLengthM != null ? cfg.takeoffTailLengthM : 0.35));
    setCellValue(docBus, mapBus, 'B23', Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : 5));
    setCellValue(docBus, mapBus, 'B24', Number(cfg.auxiliaryLossesW != null ? cfg.auxiliaryLossesW : 120));
    setCellValue(docBus, mapBus, 'B25', cfg.installationType === 'wall_backed' ? 'Wall-Backed' : 'Freestanding');
    setCellValue(docBus, mapBus, 'B26', (Number(cfg.hvacSafetyMarginPct != null ? cfg.hvacSafetyMarginPct : 15)) / 100);

    // Main HBB (Col B), VBB-Std (Col C), VBB-Heavy (Col D)
    writeBusbarColumn(docBus, mapBus, 'B', project.mainBusbar);
    writeBusbarColumn(docBus, mapBus, 'C', project.defaultVerticalBusbar);
    const heavyCol = (project.columns || []).find(
      (c) => c.verticalBusbar && (c.tiers || []).some((t) => t.role === 'interconnector')
    );
    writeBusbarColumn(docBus, mapBus, 'D', (heavyCol && heavyCol.verticalBusbar) || project.mainBusbar);

    // 5. Patch 03_Feeder_Schedule (sheet4.xml) — Columns (Rows 6..13) + Tiers (Rows 17..51)
    const cols = (project.columns || []).slice(0, 8);
    const stdArea = (project.defaultVerticalBusbar.barsPerPhase || 1) * (project.defaultVerticalBusbar.widthMm || 60) * (project.defaultVerticalBusbar.thicknessMm || 6);

    for (let ci = 0; ci < 8; ci++) {
      const r = 6 + ci;
      const col = cols[ci];
      if (!col) {
        setCellValue(docFed, mapFed, `B${r}`, '');
        setCellValue(docFed, mapFed, `C${r}`, 0);
        setCellValue(docFed, mapFed, `D${r}`, 'None');
      } else {
        setCellValue(docFed, mapFed, `B${r}`, col.name || `COL-0${ci + 1}`);
        setCellValue(docFed, mapFed, `C${r}`, Number(col.widthMm) || 800);
        const hasVbbLoad = (col.tiers || []).some((t) => t.role === 'feeder' || t.role === 'interconnector');
        let vbbType = 'None';
        if (hasVbbLoad) {
          const vb = col.verticalBusbar || project.defaultVerticalBusbar;
          const vArea = (vb.barsPerPhase || 1) * (vb.widthMm || 60) * (vb.thicknessMm || 6);
          const hasIc = (col.tiers || []).some((t) => t.role === 'interconnector');
          vbbType = hasIc || vArea > stdArea * 1.25 ? 'VBB-Heavy' : 'VBB-Std';
        }
        setCellValue(docFed, mapFed, `D${r}`, vbbType);
      }
    }

    // Flatten tiers into rows 17..51 (up to 35 compartments)
    const flatTiers = [];
    cols.forEach((col, ci) => {
      const colId = `COL-0${ci + 1}`;
      (col.tiers || []).forEach((tier, ti) => {
        if (flatTiers.length < 35) {
          flatTiers.push({ colId, tierNum: ti + 1, tier });
        }
      });
    });

    for (let idx = 0; idx < 35; idx++) {
      const r = 17 + idx;
      if (idx >= flatTiers.length) {
        for (const colL of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N']) {
          setCellValue(docFed, mapFed, `${colL}${r}`, '');
        }
        continue;
      }
      const { colId, tierNum, tier } = flatTiers[idx];
      const roleEx = ROLE_TO_EXCEL[tier.role] || 'Feeder';
      let statusEx = STATUS_TO_EXCEL[tier.status] || 'Active';
      if (tier.role === 'incomer' && tier.incomerState === 'open') statusEx = 'Standby';

      const tplNameEx = ensureLibraryMatch(tier, tier.description);
      const is1P = tier.phases === '1P';
      const is2P = tier.phases === '2P';
      const loadModeEx =
        tier.role === 'incomer' || tier.role === 'bus_coupler'
          ? 'Auto'
          : tier.role === 'interconnector'
          ? 'Amps'
          : tier.loadInputMode === 'kw'
          ? (is1P ? 'kW (1P)' : is2P ? 'kW (2P)' : 'kW')
          : (is1P ? 'Amps (1P)' : is2P ? 'Amps (2P)' : 'Amps');
      const baseLoad =
        tier.role === 'incomer' || tier.role === 'bus_coupler' || tier.role === 'spacer'
          ? 0
          : tier.role === 'interconnector'
          ? Number(tier.normalTransferCurrentA) || 0
          : tier.loadInputMode === 'kw'
          ? Number(tier.loadKw) || 0
          : Number(tier.operatingCurrentA) || 0;
      const n1Val = tier.role === 'interconnector' ? Number(tier.n1TransferCurrentA) || 0 : 0;

      setCellValue(docFed, mapFed, `A${r}`, colId);
      setCellValue(docFed, mapFed, `B${r}`, tierNum);
      setCellValue(docFed, mapFed, `C${r}`, tier.tag || `T-${idx + 1}`);
      setCellValue(docFed, mapFed, `D${r}`, tier.description || tplNameEx);
      setCellValue(docFed, mapFed, `E${r}`, roleEx);
      setCellValue(docFed, mapFed, `F${r}`, statusEx);
      setCellValue(docFed, mapFed, `G${r}`, tplNameEx);
      setCellValue(docFed, mapFed, `H${r}`, Math.max(120, Number(tier.heightMm) || 250));
      setCellValue(docFed, mapFed, `I${r}`, loadModeEx);
      setCellValue(docFed, mapFed, `J${r}`, baseLoad);
      setCellValue(docFed, mapFed, `K${r}`, n1Val);
      setCellValue(docFed, mapFed, `L${r}`, Number(tier.powerFactor) || 0.85);
      setCellValue(docFed, mapFed, `M${r}`, Number(tier.efficiency) || 0.93);
      // The workbook computes I = FLC (or Amps) × N linearly. For motor starters / VSDs and circuits with
      // starts or part-time running, export the equivalent factor I_eq / I_base so its currents match the app
      // (magnetising current, VSD harmonics, starting I²t and running-time RMS).
      let nFactor = tier.loadFactor != null ? Number(tier.loadFactor) : 1.0;
      if (tier.role === 'feeder' && window.SGPhysics.calcFeederCurrentDetail) {
        const det = window.SGPhysics.calcFeederCurrentDetail(tier, Number(cfg.voltageV) || 400);
        if ((det.kind || det.hasDutyAdjustment) && det.mode !== 'load_pct' && det.iBaseA > 0) {
          nFactor = Number((det.iEqA / det.iBaseA).toFixed(4));
        }
      }
      setCellValue(docFed, mapFed, `N${r}`, nFactor);
    }

    // 6. Patch 07_Room_Ventilation (sheet9.xml)
    const rm = project.room || {};
    setCellValue(docRm, mapRm, 'B6', Number(rm.lengthM) || 5.0);
    setCellValue(docRm, mapRm, 'B7', Number(rm.widthM) || 5.0);
    setCellValue(docRm, mapRm, 'B8', Number(rm.heightM) || 9.0);
    setCellValue(docRm, mapRm, 'B9', Number(rm.ambientTempC != null ? rm.ambientTempC : 25));
    setCellValue(docRm, mapRm, 'B10', Number(rm.maxRoomTempC != null ? rm.maxRoomTempC : 35));
    setCellValue(docRm, mapRm, 'B11', Number(rm.otherRoomHeatKW) || 0);
    setCellValue(docRm, mapRm, 'B12', Number(rm.louverFreeAreaM2) || 0.5);
    setCellValue(docRm, mapRm, 'B13', Number(rm.stackHeightM) || 6.0);
    setCellValue(docRm, mapRm, 'B14', Number(rm.dischargeCoeff) || 0.6);
    setCellValue(docRm, mapRm, 'B15', rm.useOverrideHeatKW ? 'Yes' : 'No');
    setCellValue(docRm, mapRm, 'B16', Number(rm.overrideHeatKW) || 6.0);
    // Patch Section C: Additional Switchroom Equipment (Distribution Fuseboards & Transformers, rows 33..38)
    const auxEq = Array.isArray(rm.auxEquipment) ? rm.auxEquipment : [];
    for (let i = 0; i < 6; i++) {
      const rr = 33 + i;
      const it = auxEq[i];
      if (!it) {
        setCellValue(docRm, mapRm, `A${rr}`, '');
        setCellValue(docRm, mapRm, `B${rr}`, 'Dist Board');
        setCellValue(docRm, mapRm, `C${rr}`, 0);
        setCellValue(docRm, mapRm, `D${rr}`, 0);
        setCellValue(docRm, mapRm, `E${rr}`, 0);
      } else if (it.type === 'transformer') {
        setCellValue(docRm, mapRm, `A${rr}`, it.name || 'Transformer');
        setCellValue(docRm, mapRm, `B${rr}`, 'Transformer');
        setCellValue(docRm, mapRm, `C${rr}`, Number(it.qty) || 0);
        setCellValue(docRm, mapRm, `D${rr}`, (Number(it.kva) || 0) * ((Number(it.loadPct != null ? it.loadPct : 100)) / 100));
        setCellValue(docRm, mapRm, `E${rr}`, Math.max(0, 100 - (Number(it.efficiencyPct != null ? it.efficiencyPct : 96))));
      } else {
        setCellValue(docRm, mapRm, `A${rr}`, it.name || 'Distribution Fuseboard');
        setCellValue(docRm, mapRm, `B${rr}`, 'Dist Board');
        setCellValue(docRm, mapRm, `C${rr}`, Number(it.qty) || 0);
        setCellValue(docRm, mapRm, `D${rr}`, (Number(it.ways) || 0) * (Number(it.polesPerWay) || 3));
        setCellValue(docRm, mapRm, `E${rr}`, Number(it.wPerFuse) || 0);
      }
    }

    // Save patched XML sheets back into ZIP entries
    saveSheetDoc('xl/worksheets/sheet1.xml', docSmp);
    saveSheetDoc('xl/worksheets/sheet2.xml', docSum);
    saveSheetDoc('xl/worksheets/sheet3.xml', docBus);
    saveSheetDoc('xl/worksheets/sheet4.xml', docFed);
    saveSheetDoc('xl/worksheets/sheet8.xml', docLib);
    saveSheetDoc('xl/worksheets/sheet9.xml', docRm);

    return buildZip(entries);
  }

  async function exportExcelWorkbook(project) {
    const bytes = await buildXlsxBytes(project);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (project.meta && project.meta.projectNumber ? project.meta.projectNumber : 'Switchgear').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `${base}_Heat_Loss_Calculator.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return bytes.length;
  }

  // =========================================================================
  // SIMPLIFIED EDITABLE AUDIT WORKBOOK (.xlsx) — 3 FREELY MODIFIABLE SHEETS
  //  1. 1_GA_&_Kirchhoff_Map       (Kirchhoff explanation + modifiable GA with unique busbar refs)
  //  2. 2_Busbar_Heat_Breakdown    (Unique HBB & VBB refs, I_op, R_ac, live 3*I^2*R*L formulas)
  //  3. 3_Devices_DOL_VSD_Breakdown (Formulas first -> every device, DOL & VSD live formula -> totals)
  // =========================================================================
  function xmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function colToLetter(colIdx1) {
    let n = colIdx1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function makeSheetXml(rowsMap, colWidths, merges, rowHeights) {
    let colsXml = '<cols>';
    colWidths.forEach((w, i) => {
      colsXml += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
    });
    colsXml += '</cols>';

    const rowNums = Array.from(rowsMap.keys()).sort((a, b) => a - b);
    let sheetData = '<sheetData>';
    rowNums.forEach((rNum) => {
      const cells = rowsMap.get(rNum);
      cells.sort((a, b) => a.c - b.c);
      const ht = rowHeights && rowHeights.get(rNum);
      sheetData += `<row r="${rNum}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>`;
      cells.forEach((cell) => {
        const ref = `${colToLetter(cell.c)}${rNum}`;
        const sAttr = cell.s != null ? ` s="${cell.s}"` : '';
        if (cell.f) {
          const fClean = String(cell.f).replace(/^=/, '');
          sheetData += `<c r="${ref}"${sAttr}><f>${xmlEsc(fClean)}</f></c>`;
        } else if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
          sheetData += `<c r="${ref}"${sAttr}><v>${cell.v}</v></c>`;
        } else {
          sheetData += `<c r="${ref}" t="inlineStr"${sAttr}><is><t>${xmlEsc(cell.v != null ? cell.v : '')}</t></is></c>`;
        }
      });
      sheetData += '</row>';
    });
    sheetData += '</sheetData>';

    let mergeXml = '';
    if (merges && merges.length) {
      mergeXml = `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
    }

    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheetViews><sheetView workbookViewId="0"/></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="19"/>` +
      colsXml +
      sheetData +
      mergeXml +
      `<pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>` +
      `</worksheet>`
    );
  }

  function buildSimplifiedStylesXml() {
    // Style indices (cellXfs):
    // 0: default | 1: title navy white bold | 2: section bar slate bold | 3: table header dark bold
    // 4: text normal bordered | 5: text bold bordered | 6: blue input text | 7: blue input num (0.00)
    // 8: num 1-dec (0.0) | 9: num 2-dec (0.00) | 10: num 3-dec (0.000) | 11: num int (#,##0)
    // 12: total row bold shaded (text) | 13: total row bold shaded (0.0 W) | 14: total row bold shaded (0.000 kW)
    // 15: note/info box (soft sky) | 16: HBB amber bar | 17: GA tier header | 18: GA tier body | 19: blue input int
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS_MAIN}">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="#,##0.0"/>
    <numFmt numFmtId="165" formatCode="#,##0.00"/>
    <numFmt numFmtId="166" formatCode="0.000"/>
    <numFmt numFmtId="167" formatCode="0.000 &quot;kW&quot;"/>
  </numFmts>
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font>
    <font><sz val="9.5"/><color rgb="FF334155"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFCBD5E1"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="thin"><color rgb="FF94A3B8"/></top>
      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FF0F172A"/></left>
      <right style="thin"><color rgb="FF0F172A"/></right>
      <top style="medium"><color rgb="FF0F172A"/></top>
      <bottom style="double"><color rgb="FF0F172A"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="20">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="7" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="167" fontId="6" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="3" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;
  }

  function buildSimplifiedAuditXlsxBytes(project) {
    const evalRes = window.SGPhysics.evaluateSwitchgear(project, project.activeScenario || 'normal');
    const cfg = project.config || {};
    const bb = project.mainBusbar || {};
    const hr = evalRes.hbbRes;
    const t = evalRes.totals;
    const cols = project.columns || [];
    const devLib = project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES || [];
    const marginDec = Number(cfg.hvacSafetyMarginPct || 0) / 100;
    const jointR_uOhm = Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : (cfg.boltedJointResistanceMicroOhm != null ? cfg.boltedJointResistanceMicroOhm : 5));
    const mat = hr && hr.material ? hr.material : window.SGPhysics.MATERIALS.cu_100;

    // Assign unique busbar references to every HBB span and VBB segment
    const hbbSegs = (evalRes.hbbSegments || []).map((s, idx) =>
      Object.assign({}, s, { busRef: `HBB-${String(idx + 1).padStart(2, '0')}` })
    );
    const vbbByColTier = new Map();
    const vbbSegs = (evalRes.vbbSegments || []).map((s, idx) => {
      const cr = evalRes.columns && evalRes.columns[s.colIndex];
      const vRac = cr && cr.vbbRes ? cr.vbbRes.rAcT_uOhmPerM : hr.rAcT_uOhmPerM;
      const busRef = `VBB-C${s.colIndex + 1}-${idx + 1}`;
      vbbByColTier.set(`${s.colIndex}:${s.toLabel}`, busRef);
      return Object.assign({}, s, { busRef, vRac });
    });

    function addCell(map, r, c, val, styleIdx, formula) {
      if (!map.has(r)) map.set(r, []);
      map.get(r).push(formula ? { c, f: formula, s: styleIdx } : { c, v: val, s: styleIdx });
    }

    // -------------------------------------------------------------------------
    // SHEET 2: 2_Busbar_Heat_Breakdown (build first so we know exact total row!)
    // -------------------------------------------------------------------------
    const s2 = new Map();
    const s2H = new Map();
    const s2M = ['A1:J1', 'A2:J2', 'A4:J4', 'E8:J8', 'A11:J11'];
    s2H.set(1, 28); s2H.set(2, 20); s2H.set(12, 26);
    addCell(s2, 1, 1, `${project.meta.projectName || 'Switchboard'} — BUSBAR SECTION-BY-SECTION HEAT BREAKDOWN (HBB & VBB)`, 1);
    addCell(s2, 2, 1, `Scenario: ${project.activeScenario || 'normal'} · Every busbar section matches its unique reference on Sheet 1 (1_GA_&_Kirchhoff_Map). Blue cells are freely editable.`, 15);
    addCell(s2, 4, 1, 'A. EDITABLE BUSBAR ELECTRICAL PARAMETERS & RESISTANCE DERIVATION', 2);

    const pRows = [
      [5, 'Copper / Aluminium Resistivity ρ20 (Ω·mm²/m)', Number(mat.rho20 || 0.017241), 7, 'R_dc at 20°C (µΩ/m)', '=(B5/B8)*1000000', 9],
      [6, 'Temperature Coefficient α20 (1/K)', Number(mat.alpha20 || 0.00393), 7, 'R_dc at Operating Temp T (µΩ/m)', '=(B5*(1+B6*(B7-20))/B8)*1000000', 9],
      [7, 'Busbar Operating Temperature T (°C)', Number(hr.tempC || 70), 7, 'Main HBB R_ac at T (°C) (µΩ/m)', '=F6*B9', 9],
      [8, 'Main HBB Cross-Sectional Area A (mm²/ph)', Number(hr.areaMm2 || 900), 19, 'Governing Formula: P_bus = 3 × I_seg² × (R_ac × 10⁻⁶) × L_seg   |   P_joint = 3 × I_seg² × (R_joint × 10⁻⁶)', null, 15],
      [9, 'AC Skin & Proximity Factor (k_AC)', Number(hr.kAcUsed || 1.2), 7, '', null, 0],
      [10, 'Bolted Splice Joint Resistance R_joint (µΩ/ph)', jointR_uOhm, 7, '', null, 0],
    ];
    pRows.forEach(([r, lblA, valB, stB, lblE, fF, stF]) => {
      addCell(s2, r, 1, lblA, 5);
      addCell(s2, r, 2, valB, stB);
      if (r === 8) {
        addCell(s2, r, 5, lblE, 15);
      } else if (lblE) {
        addCell(s2, r, 5, lblE, 5);
        if (fF) addCell(s2, r, 6, null, stF, fF);
      }
    });

    addCell(s2, 11, 1, 'B. UNIQUE BUSBAR SECTION BREAKDOWN (HORIZONTAL SPANS HBB-01..N & VERTICAL DROPPERS VBB-Cx-y)', 2);
    ['Busbar Ref', 'Type', 'Location / Span', 'Length L (m)', 'Operating I_seg (A)', 'R_ac (µΩ/m)', '3-Phase W/m', 'Busbar Heat (W)', 'Splice Joint (W)', 'Section Total (W)'].forEach((h, i) => {
      addCell(s2, 12, i + 1, h, 3);
    });

    let r2 = 13;
    const s2FirstRow = r2;
    hbbSegs.forEach((seg) => {
      addCell(s2, r2, 1, seg.busRef, 5);
      addCell(s2, r2, 2, 'Main HBB', 4);
      addCell(s2, r2, 3, `${seg.fromColName} ${seg.direction === 'right' ? '→' : '←'} ${seg.toColName}`, 4);
      addCell(s2, r2, 4, Number(seg.lengthM.toFixed(3)), 7);
      addCell(s2, r2, 5, Number(seg.currentA.toFixed(1)), 7);
      addCell(s2, r2, 6, null, 9, '=$F$7');
      addCell(s2, r2, 7, null, 9, `=3*(E${r2}^2)*(F${r2}/1000000)`);
      addCell(s2, r2, 8, null, 8, `=G${r2}*D${r2}`);
      addCell(s2, r2, 9, null, 8, `=3*(E${r2}^2)*($B$10/1000000)`);
      addCell(s2, r2, 10, null, 8, `=H${r2}+I${r2}`);
      r2 += 1;
    });
    vbbSegs.forEach((seg) => {
      addCell(s2, r2, 1, seg.busRef, 5);
      addCell(s2, r2, 2, 'Vertical VBB', 4);
      addCell(s2, r2, 3, `${seg.colName}: ${seg.fromLabel} → ${seg.toLabel}`, 4);
      addCell(s2, r2, 4, Number(seg.lengthM.toFixed(3)), 7);
      addCell(s2, r2, 5, Number(seg.currentA.toFixed(1)), 7);
      addCell(s2, r2, 6, Number(seg.vRac.toFixed(2)), 7);
      addCell(s2, r2, 7, null, 9, `=3*(E${r2}^2)*(F${r2}/1000000)`);
      addCell(s2, r2, 8, null, 8, `=G${r2}*D${r2}`);
      addCell(s2, r2, 9, 0, 8);
      addCell(s2, r2, 10, null, 8, `=H${r2}+I${r2}`);
      r2 += 1;
    });
    const s2LastDataRow = Math.max(s2FirstRow, r2 - 1);
    if (r2 === s2FirstRow) {
      addCell(s2, r2, 1, 'HBB-01', 4); addCell(s2, r2, 2, 'Main HBB', 4); addCell(s2, r2, 3, 'No active spans', 4);
      for (let cc = 4; cc <= 10; cc++) addCell(s2, r2, cc, 0, 8);
      r2 += 1;
    }

    const rHbbSub = r2;
    addCell(s2, rHbbSub, 1, 'Subtotal — Main Horizontal Busbars (HBB)', 5);
    addCell(s2, rHbbSub, 4, null, 9, `=SUMIF(B${s2FirstRow}:B${s2LastDataRow},"Main HBB",D${s2FirstRow}:D${s2LastDataRow})`);
    addCell(s2, rHbbSub, 8, null, 8, `=SUMIF(B${s2FirstRow}:B${s2LastDataRow},"Main HBB",H${s2FirstRow}:H${s2LastDataRow})`);
    addCell(s2, rHbbSub, 9, null, 8, `=SUM(I${s2FirstRow}:I${s2LastDataRow})`);
    addCell(s2, rHbbSub, 10, null, 8, `=H${rHbbSub}+I${rHbbSub}`);
    s2M.push(`A${rHbbSub}:C${rHbbSub}`);

    const rVbbSub = rHbbSub + 1;
    addCell(s2, rVbbSub, 1, 'Subtotal — Vertical Dropper Busbars (VBB)', 5);
    addCell(s2, rVbbSub, 4, null, 9, `=SUMIF(B${s2FirstRow}:B${s2LastDataRow},"Vertical VBB",D${s2FirstRow}:D${s2LastDataRow})`);
    addCell(s2, rVbbSub, 8, null, 8, `=SUMIF(B${s2FirstRow}:B${s2LastDataRow},"Vertical VBB",H${s2FirstRow}:H${s2LastDataRow})`);
    addCell(s2, rVbbSub, 9, 0, 8);
    addCell(s2, rVbbSub, 10, null, 8, `=H${rVbbSub}+I${rVbbSub}`);
    s2M.push(`A${rVbbSub}:C${rVbbSub}`);

    const s2TotalRow = rVbbSub + 1;
    s2H.set(s2TotalRow, 24);
    addCell(s2, s2TotalRow, 1, 'TOTAL BUSBARS & SPLICES (W / kW)', 12);
    addCell(s2, s2TotalRow, 4, null, 13, `=SUM(D${s2FirstRow}:D${s2LastDataRow})`);
    addCell(s2, s2TotalRow, 8, null, 13, `=SUM(H${s2FirstRow}:H${s2LastDataRow})`);
    addCell(s2, s2TotalRow, 9, null, 13, `=SUM(I${s2FirstRow}:I${s2LastDataRow})`);
    addCell(s2, s2TotalRow, 10, null, 13, `=SUM(J${s2FirstRow}:J${s2LastDataRow})`);
    s2M.push(`A${s2TotalRow}:C${s2TotalRow}`);

    const s2KwRow = s2TotalRow + 1;
    addCell(s2, s2KwRow, 1, 'TOTAL BUSBARS & SPLICES (kW)', 12);
    addCell(s2, s2KwRow, 10, null, 14, `=J${s2TotalRow}/1000`);
    s2M.push(`A${s2KwRow}:I${s2KwRow}`);

    // -------------------------------------------------------------------------
    // SHEET 3: 3_Devices_DOL_VSD_Breakdown (Formulas First -> Devices -> Totals)
    // -------------------------------------------------------------------------
    const s3 = new Map();
    const s3H = new Map();
    const s3M = ['A1:O1', 'A2:O2', 'A4:O4', 'A5:O5', 'A6:O6', 'A7:O7', 'A9:O9'];
    s3H.set(1, 28); s3H.set(2, 20); s3H.set(5, 22); s3H.set(6, 22); s3H.set(7, 20); s3H.set(10, 28);
    addCell(s3, 1, 1, `${project.meta.projectName || 'Switchboard'} — PROTECTIVE DEVICES, DOL STARTERS & VSDs HEAT BREAKDOWN`, 1);
    addCell(s3, 2, 1, `Scenario: ${project.activeScenario || 'normal'} · All device heat outputs are live Excel formulas driven by Operating Current I_op (A) and Rated Losses (blue cells editable).`, 15);
    addCell(s3, 4, 1, 'A. GOVERNING DEVICE HEAT OUTPUT FORMULAS (IEC TR 60890 & IEC 61800-9-2)', 2);
    addCell(s3, 5, 1, '1) Resistive Devices (Fuses, Breakers, Contactors, DOL / Star-Delta / Soft Starters):   P_op = P_fixed + P_var,rated × (Active Poles / Native Poles) × (I_op / I_n)²', 15);
    addCell(s3, 6, 1, '2) Variable Speed Drives (VSDs / Inverters — IEC 61800-9-2 IGBT Model):   P_op = P_fixed + P_var,rated × [0.25 + 0.75 × (I_op / I_n)]', 15);
    addCell(s3, 7, 1, '3) Total Circuit Heat = Device Heat Output (W) + Take-Off Tails, Termination Joints & Interconnector Cable (W)', 15);

    addCell(s3, 9, 1, 'B. CIRCUIT-BY-CIRCUIT DEVICE, DOL STARTER & VSD HEAT OUTPUT SCHEDULE', 2);
    [
      'Column', 'Tag', 'Device / DOL Starter / VSD Description', 'Category', 'Active Poles', 'Native Poles',
      'Rated In (A)', 'Operating I_op (A)', 'Fixed P_fix (W)', 'Rated Var P_var (W)', 'Loss Model',
      'Scaling Factor', 'Device Heat (W)', 'Take-Off / Cable (W)', 'Total Circuit (W)'
    ].forEach((h, i) => addCell(s3, 10, i + 1, h, 3));

    const activeRows = (evalRes.deviceRows || []).filter((r) => r.isActive && r.role !== 'spacer');
    let r3 = 11;
    const s3FirstRow = r3;
    activeRows.forEach((r) => {
      let tier = {};
      try { tier = cols[r.colIndex].tiers[r.tierIndex] || {}; } catch (e) {}
      const tpl = devLib.find((x) => x.id === tier.templateId) || null;
      const cLow = String(r.category || '').toLowerCase();
      const dLow = String(r.description || '').toLowerCase();
      const isVsd = cLow.includes('vsd') || cLow.includes('drive') || cLow.includes('inverter') || dLow.includes('vsd');
      const isStarter = !isVsd && (cLow.includes('starter') || cLow.includes('motor') || dLow.includes('dol') || dLow.includes('soft starter') || dLow.includes('star-delta'));
      const isInc = r.role === 'incomer' || r.role === 'bus_coupler' || r.role === 'coupler' || r.role === 'interconnector';
      const catBucket = isInc ? 'Incomer / Coupler' : isVsd ? 'VSD / Inverter' : isStarter ? 'DOL / Motor Starter' : 'Outgoing Fuse / Breaker';

      const phStr = tier.phases || (tpl && tpl.phases) || '3P';
      const actPoles = phStr === '1P' ? 1 : phStr === '2P' ? 2 : 3;
      const natStr = (tpl && tpl.phases) || '3P';
      const natPoles = natStr === '1P' ? 1 : natStr === '2P' ? 2 : 3;
      const ratedIn = Math.max(1, Number(r.ratedCurrentA || 1));
      // Split the device the same way the physics engine does: rated losses are VARIABLE losses
      // (fixed coil/electronics losses are separate), and only VSD power stages follow the IGBT curve.
      const subsA = Array.isArray(tier.subComponents) && tier.subComponents.length > 0 ? tier.subComponents : null;
      const fixedW = Number(r.fixedLossW || 0); // includes coils, electronics, fans & soft-start SCR allowance
      const linkW = (r.takeoffLossW || 0) + (r.cableLossW || 0);
      // One row per (loss model, component rated current): datasheet components such as MPCBs, contactors
      // and star-delta contactors (I/√3) each scale on their own rated current, exactly as the engine does.
      const groups = new Map();
      const addGroup = (model, inA, w) => {
        const key = `${model}|${inA}`;
        const g = groups.get(key) || { model, inA, varW: 0 };
        g.varW += w;
        groups.set(key, g);
      };
      if (subsA) {
        subsA.forEach((sc) => {
          const w = Math.max(0, Number(sc.ratedLossW) || 0);
          const inA = Math.max(1, Number(sc.ratedCurrentA) || ratedIn);
          addGroup(sc.lossModel === 'vsd_efficiency' ? 'igbt' : 'quad', inA, w);
        });
      } else if (tier.lossModel === 'vsd_efficiency') {
        addGroup('igbt', ratedIn, Math.max(0, Number(tier.ratedLossW) || 0));
      } else {
        addGroup('quad', ratedIn, Math.max(0, Number(tier.ratedLossW != null ? tier.ratedLossW : r.ratedLossW) || 0));
      }
      const parts = [];
      Array.from(groups.values())
        .sort((a, b) => (a.model === b.model ? b.inA - a.inA : a.model === 'quad' ? -1 : 1))
        .forEach((g, i) => {
          if (g.model === 'quad' && g.varW === 0 && i > 0) return;
          parts.push({
            lbl: g.model === 'igbt' ? 'VSD (IGBT)' : 'Quadratic (I²R)',
            inA: g.inA,
            fixed: 0,
            varW: g.varW,
            link: 0,
            suffix: g.model === 'igbt' ? ' — power stage' : groups.size > 1 ? ` — components rated ${Math.round(g.inA * 10) / 10} A` : '',
          });
        });
      if (!parts.length) parts.push({ lbl: 'Quadratic (I²R)', inA: ratedIn, fixed: 0, varW: 0, link: 0, suffix: '' });
      parts[0].fixed = fixedW;
      parts[0].link = linkW;

      parts.forEach((pt) => {
        addCell(s3, r3, 1, r.colName, 4);
        addCell(s3, r3, 2, r.tag, 5);
        addCell(s3, r3, 3, r.description + pt.suffix, 4);
        addCell(s3, r3, 4, catBucket, 4);
        addCell(s3, r3, 5, actPoles, 19);
        addCell(s3, r3, 6, natPoles, 19);
        addCell(s3, r3, 7, Number(pt.inA.toFixed(2)), 19);
        addCell(s3, r3, 8, Number(r.iOp.toFixed(1)), 7);
        addCell(s3, r3, 9, Number(pt.fixed.toFixed(1)), 7);
        addCell(s3, r3, 10, Number(pt.varW.toFixed(1)), 7);
        addCell(s3, r3, 11, pt.lbl, 4);
        addCell(s3, r3, 12, null, 10, `=IF(K${r3}="VSD (IGBT)",0.25+0.75*(H${r3}/MAX(1,G${r3})),((H${r3}/MAX(1,G${r3}))^2)*(E${r3}/MAX(1,F${r3})))`);
        addCell(s3, r3, 13, null, 8, `=I${r3}+J${r3}*L${r3}`);
        addCell(s3, r3, 14, Number(pt.link.toFixed(1)), 7);
        addCell(s3, r3, 15, null, 8, `=M${r3}+N${r3}`);
        r3 += 1;
      });
    });
    const s3LastDataRow = Math.max(s3FirstRow, r3 - 1);
    if (r3 === s3FirstRow) {
      addCell(s3, r3, 1, 'None', 4); addCell(s3, r3, 3, 'No active devices', 4);
      for (let cc = 5; cc <= 15; cc++) addCell(s3, r3, cc, 0, 8);
      r3 += 1;
    }

    const rDevTot = r3;
    s3H.set(rDevTot, 22);
    addCell(s3, rDevTot, 1, `TOTAL ACTIVE DEVICES & CIRCUITS (${activeRows.length} circuits)`, 12);
    addCell(s3, rDevTot, 13, null, 13, `=SUM(M${s3FirstRow}:M${s3LastDataRow})`);
    addCell(s3, rDevTot, 14, null, 13, `=SUM(N${s3FirstRow}:N${s3LastDataRow})`);
    addCell(s3, rDevTot, 15, null, 13, `=SUM(O${s3FirstRow}:O${s3LastDataRow})`);
    s3M.push(`A${rDevTot}:L${rDevTot}`);

    // Section C: Switchboard Summary Totals (including DOL, VSD, Busbars, Aux, Margin)
    const rSumHdr = rDevTot + 2;
    addCell(s3, rSumHdr, 1, 'C. SWITCHBOARD HEAT OUTPUT SUMMARY BY CATEGORY (W & kW)', 2);
    s3M.push(`A${rSumHdr}:O${rSumHdr}`);

    const sumItems = [
      ['Incomers & Bus-Section Couplers (W)', `=SUMIF(D${s3FirstRow}:D${s3LastDataRow},"Incomer / Coupler",M${s3FirstRow}:M${s3LastDataRow})`, 8],
      ['Outgoing Fuses & Circuit Breakers (W)', `=SUMIF(D${s3FirstRow}:D${s3LastDataRow},"Outgoing Fuse / Breaker",M${s3FirstRow}:M${s3LastDataRow})`, 8],
      ['DOL / Motor Starters (W)', `=SUMIF(D${s3FirstRow}:D${s3LastDataRow},"DOL / Motor Starter",M${s3FirstRow}:M${s3LastDataRow})`, 8],
      ['Variable Speed Drives — VSDs (W)', `=SUMIF(D${s3FirstRow}:D${s3LastDataRow},"VSD / Inverter",M${s3FirstRow}:M${s3LastDataRow})`, 8],
      ['Compartment Take-Off Tails, Joints & Interconnector Cables (W)', `=N${rDevTot}`, 8],
      ['Main Horizontal & Vertical Busbars + Splice Joints (from Sheet 2) (W)', `='2_Busbar_Heat_Breakdown'!J${s2TotalRow}`, 8],
      ['Panel Auxiliaries — Metering, Relays, PSU & Lighting (W)', null, 7, Number(t.totalAuxW || 120)],
    ];
    let rs = rSumHdr + 1;
    const sumStartRow = rs;
    sumItems.forEach(([lbl, form, st, numVal]) => {
      addCell(s3, rs, 1, lbl, 5);
      s3M.push(`A${rs}:L${rs}`);
      if (form) addCell(s3, rs, 13, null, st, form);
      else addCell(s3, rs, 13, numVal, st);
      addCell(s3, rs, 14, null, 10, `=M${rs}/1000`);
      addCell(s3, rs, 15, 'kW', 4);
      rs += 1;
    });
    const sumEndRow = rs - 1;

    const rGrand = rs;
    s3H.set(rGrand, 24);
    addCell(s3, rGrand, 1, 'GRAND TOTAL SWITCHBOARD HEAT OUTPUT (BASE)', 12);
    s3M.push(`A${rGrand}:L${rGrand}`);
    addCell(s3, rGrand, 13, null, 13, `=SUM(M${sumStartRow}:M${sumEndRow})`);
    addCell(s3, rGrand, 14, null, 14, `=M${rGrand}/1000`);
    addCell(s3, rGrand, 15, 'kW', 12);

    const rMargin = rGrand + 1;
    s3H.set(rMargin, 24);
    addCell(s3, rMargin, 1, `DESIGN HEAT LOAD WITH HVAC / FUTURE MARGIN (+${(marginDec * 100).toFixed(0)}%)`, 12);
    s3M.push(`A${rMargin}:L${rMargin}`);
    addCell(s3, rMargin, 13, null, 13, `=M${rGrand}*(1+${marginDec.toFixed(4)})`);
    addCell(s3, rMargin, 14, null, 14, `=M${rMargin}/1000`);
    addCell(s3, rMargin, 15, 'kW', 12);

    // -------------------------------------------------------------------------
    // SHEET 1: 1_GA_&_Kirchhoff_Map (Kirchhoff Explanation + Modifiable GA)
    // -------------------------------------------------------------------------
    const s1 = new Map();
    const s1H = new Map();
    const nCols = Math.max(1, cols.length);
    const lastGaCol = colToLetter(Math.max(8, nCols + 1));
    const s1M = [`A1:${lastGaCol}1`, `A2:${lastGaCol}2`, `A4:${lastGaCol}4`, `A5:${lastGaCol}5`, `A6:${lastGaCol}6`, `A7:${lastGaCol}7`, `A9:${lastGaCol}9`];
    s1H.set(1, 28); s1H.set(2, 20); s1H.set(5, 24); s1H.set(6, 24); s1H.set(7, 24); s1H.set(10, 28); s1H.set(11, 26);

    addCell(s1, 1, 1, `${project.meta.projectName || 'Switchboard'} — SIMPLIFIED GENERAL ARRANGEMENT & KIRCHHOFF BUSBAR MAP`, 1);
    addCell(s1, 2, 1, `Doc Ref: ${project.meta.projectNumber || 'CEI-TH-001'} · Scenario: ${project.activeScenario || 'normal'} · Freely modifiable in Excel (zero sheet locks).`, 15);

    addCell(s1, 4, 1, 'WHY BUSBAR HEAT IS LOWER — CURRENT TAPERING BY KIRCHHOFF\'S CURRENT LAW', 2);
    addCell(s1, 5, 1, '1. Horizontal Busbar (HBB) Tapering: The incomer feeds total diversified board current into the Main HBB. At each column, Kirchhoff\'s Current Law (∑I_in = ∑I_out) reduces the current flowing into the next bay span (HBB-01, HBB-02, …) by that column\'s diversified load.', 15);
    addCell(s1, 6, 1, '2. Vertical Dropper (VBB) Tapering: Inside each column, current similarly tapers down the Vertical Dropper (VBB-Cx-1, VBB-Cx-2, …) as each compartment branches off to its load.', 15);
    addCell(s1, 7, 1, '3. Squared Current Effect (P = 3·I²·R_ac·L): Because Joule heat scales with the square of current, halving current cuts heat loss to 25%. Each unique busbar reference below is itemized with its own operating current and resistance on Sheet 2 (2_Busbar_Heat_Breakdown).', 15);

    addCell(s1, 9, 1, 'SIMPLISTIC GENERAL ARRANGEMENT (MODIFIABLE IN EXCEL — UNIQUE BUSBAR SECTION REFERENCES SHOWN)', 2);
    addCell(s1, 10, 1, 'MAIN HBB SPINE', 16);
    addCell(s1, 11, 1, 'COLUMN / WIDTH', 3);

    cols.forEach((col, cIdx) => {
      const cc = cIdx + 2;
      const outSeg = hbbSegs.find((s) => s.fromColIndex === cIdx || s.toColIndex === cIdx);
      const exactSpan = hbbSegs.find((s) => s.fromColIndex === cIdx);
      const hbbLbl = exactSpan
        ? `${exactSpan.busRef} (${exactSpan.currentA.toFixed(0)} A · ${exactSpan.lengthM.toFixed(2)} m)`
        : outSeg
        ? `End of ${outSeg.busRef}`
        : `HBB (${bb.ratedCurrentA} A)`;
      addCell(s1, 10, cc, hbbLbl, 16);
      addCell(s1, 11, cc, `${col.name}\n(${col.widthMm || 800} mm)`, 3);
    });

    const maxTiers = Math.max(1, ...cols.map((c) => (c.tiers || []).length));
    for (let tIdx = 0; tIdx < maxTiers; tIdx++) {
      const rTop = 12 + tIdx * 3;
      s1H.set(rTop, 20);
      s1H.set(rTop + 1, 22);
      s1H.set(rTop + 2, 20);
      addCell(s1, rTop, 1, `Tier ${tIdx + 1} — Tag / VBB Ref`, 17);
      addCell(s1, rTop + 1, 1, `Tier ${tIdx + 1} — Device / Height`, 18);
      addCell(s1, rTop + 2, 1, `Tier ${tIdx + 1} — I_op / Heat`, 18);

      cols.forEach((col, cIdx) => {
        const cc = cIdx + 2;
        const tier = col.tiers && col.tiers[tIdx];
        if (!tier) {
          addCell(s1, rTop, cc, '—', 18);
          addCell(s1, rTop + 1, cc, '', 18);
          addCell(s1, rTop + 2, cc, '', 18);
          return;
        }
        const dr = (evalRes.deviceRows || []).find((x) => x.colIndex === cIdx && x.tierIndex === tIdx);
        const vRef = vbbByColTier.get(`${cIdx}:${tier.tag}`) || '';
        const iOpStr = dr ? `${dr.iOp.toFixed(1)} A` : '0.0 A';
        const wStr = dr ? `${dr.totalRowW.toFixed(1)} W` : '0.0 W';
        addCell(s1, rTop, cc, `${tier.tag}${vRef ? `  [${vRef}]` : ''} (${tier.status || 'active'})`, 17);
        addCell(s1, rTop + 1, cc, `${tier.description || tier.category} · ${tier.heightMm || 250}mm`, 6);
        addCell(s1, rTop + 2, cc, `${iOpStr}  |  ${wStr}`, 18);
      });
    }

    const rGaFoot = 12 + maxTiers * 3 + 1;
    s1H.set(rGaFoot, 24);
    addCell(s1, rGaFoot, 1, 'LINKED GRAND TOTAL HEAT OUTPUT', 12);
    addCell(s1, rGaFoot, 2, null, 13, `='3_Devices_DOL_VSD_Breakdown'!M${rGrand}`);
    addCell(s1, rGaFoot, 3, null, 14, `='3_Devices_DOL_VSD_Breakdown'!N${rGrand}`);
    addCell(s1, rGaFoot, 4, `Design (+${(marginDec * 100).toFixed(0)}%):`, 12);
    addCell(s1, rGaFoot, 5, null, 14, `='3_Devices_DOL_VSD_Breakdown'!N${rMargin}`);

    const s1Widths = [26, ...cols.map(() => 28)];
    const s2Widths = [15, 14, 34, 13, 18, 14, 14, 15, 15, 16];
    const s3Widths = [18, 11, 34, 22, 11, 11, 12, 15, 13, 15, 16, 13, 14, 15, 15];

    const sheet1Xml = makeSheetXml(s1, s1Widths, s1M, s1H);
    const sheet2Xml = makeSheetXml(s2, s2Widths, s2M, s2H);
    const sheet3Xml = makeSheetXml(s3, s3Widths, s3M, s3H);
    const stylesXml = buildSimplifiedStylesXml();

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="1_GA_&amp;_Kirchhoff_Map" sheetId="1" r:id="rId1"/>
    <sheet name="2_Busbar_Heat_Breakdown" sheetId="2" r:id="rId2"/>
    <sheet name="3_Devices_DOL_VSD_Breakdown" sheetId="3" r:id="rId3"/>
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const enc = new TextEncoder();
    const mkEntry = (name, str) => {
      const data = enc.encode(str);
      const nameBytes = enc.encode(name);
      return { name, nameBytes, flags: 0, method: 0, modTime: 0, modDate: 0x5421, crc: crc32(data), compSize: data.length, uncompSize: data.length, extAttr: 0, compData: data };
    };
    const entries = [
      mkEntry('[Content_Types].xml', contentTypesXml),
      mkEntry('_rels/.rels', rootRelsXml),
      mkEntry('xl/workbook.xml', workbookXml),
      mkEntry('xl/_rels/workbook.xml.rels', wbRelsXml),
      mkEntry('xl/styles.xml', stylesXml),
      mkEntry('xl/worksheets/sheet1.xml', sheet1Xml),
      mkEntry('xl/worksheets/sheet2.xml', sheet2Xml),
      mkEntry('xl/worksheets/sheet3.xml', sheet3Xml),
    ];
    return buildZip(entries);
  }

  function exportSimplifiedAuditExcel(project) {
    const bytes = buildSimplifiedAuditXlsxBytes(project);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (project.meta && project.meta.projectNumber ? project.meta.projectNumber : 'Switchgear').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `${base}_Simplified_Audit.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return bytes.length;
  }

  // =========================================================================
  // BASIC SINGLE-SHEET VERTICAL EXCEL OUTPUT (.xlsx) — TOP-TO-BOTTOM FLOW:
  //  1. High-Level Switchgear GA (tier width, description, busbar load, tier load, busbar loss, stacked devices)
  //  2. Busbar CSA, Temp, DC/AC Resistance & Busbar Section Resistance Calculation
  //  3. Device Dissipation by Category (Incomer/Coupler, Outgoing Fuses/Feeders, Starters w/ Star-Delta sub-components, VSDs)
  //  4. Switchroom Data Inputs, V_req, ACH, V_nat, Air Density, Specific Heat & Referenced Sources
  // =========================================================================
  function buildBasicHeatCalcXlsxBytes(project) {
    const evalRes = window.SGPhysics.evaluateSwitchgear(project, project.activeScenario || 'normal');
    const cfg = project.config || {};
    const bb = project.mainBusbar || {};
    const hr = evalRes.hbbRes;
    const t = evalRes.totals;
    const cols = project.columns || [];
    const devLib = project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES || [];
    const fuseCat = (window.SGCatalog && window.SGCatalog.HRC_FUSE_CATALOG) || [];
    const marginPct = Number(cfg.hvacSafetyMarginPct || 0);
    const marginDec = marginPct / 100;
    const jointR_uOhm = Number(cfg.jointResistanceUOhm != null ? cfg.jointResistanceUOhm : (cfg.boltedJointResistanceMicroOhm != null ? cfg.boltedJointResistanceMicroOhm : 5));
    const mat = hr && hr.material ? hr.material : window.SGPhysics.MATERIALS.cu_100;
    const rv = window.SGPhysics.calcRoomVentilation(project.room || {}, t.grandTotalKW, marginPct);

    const rows = new Map();
    const rowH = new Map();
    const merges = [];
    const maxColSpan = Math.max(14, cols.length + 1);
    const endL = colToLetter(maxColSpan);

    function cell(r, c, val, st, form) {
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(form ? { c, f: form, s: st } : { c, v: val, s: st });
    }
    function mergeRow(r, c1, c2) {
      if (c2 > c1) merges.push(`${colToLetter(c1)}${r}:${colToLetter(c2)}${r}`);
    }

    // Title Banner
    rowH.set(1, 28); rowH.set(2, 20);
    cell(1, 1, `${project.meta.projectName || 'LV Switchboard'} — BASIC SWITCHGEAR HEAT LOSS & SWITCHROOM VENTILATION CALCULATION`, 1);
    mergeRow(1, 1, maxColSpan);
    cell(2, 1, `Doc Ref: ${project.meta.projectNumber || 'CEI-TH-001'} · Rev: ${project.meta.revision || 'Rev A'} · Engineer: ${project.meta.engineer || 'CE&I'} · Scenario: ${project.activeScenario || 'normal'} · ${cfg.voltageV || 400}V ${cfg.frequencyHz || 50}Hz ${cfg.poles || '3P+N'} (RDF ${((cfg.diversityFactorRDF || 0.9) * 100).toFixed(0)}%)`, 15);
    mergeRow(2, 1, maxColSpan);

    // =========================================================================
    // SECTION 1: HIGH-LEVEL GENERAL ARRANGEMENT (GA) OF SWITCHGEAR
    // =========================================================================
    let r = 4;
    rowH.set(r, 24);
    cell(r, 1, '1. HIGH-LEVEL GENERAL ARRANGEMENT (GA) OF THE SWITCHGEAR', 2);
    mergeRow(r, 1, maxColSpan);
    r += 1;

    const rGaColHdr = r;
    const rGaWidth = r + 1;
    const rGaDesc = r + 2;
    const rGaBusLoad = r + 3;
    const rGaTierLoad = r + 4;
    const rGaBusLoss = r + 5;
    rowH.set(rGaColHdr, 24);

    cell(rGaColHdr, 1, 'Switchgear Bay / Column', 3);
    cell(rGaWidth, 1, 'Tier / Bay Width (mm)', 5);
    cell(rGaDesc, 1, 'Tier / Bay Description', 5);
    cell(rGaBusLoad, 1, 'Horizontal Busbar Load (A)', 5);
    cell(rGaTierLoad, 1, 'Tier / Column Operating Load (A)', 5);
    cell(rGaBusLoss, 1, 'Busbar Segment Heat Loss in Bay (W)', 5);

    const hbbSegs = (evalRes.hbbSegments || []).map((s, idx) =>
      Object.assign({}, s, { busRef: `HBB-${String(idx + 1).padStart(2, '0')}` })
    );
    const vbbSegs = (evalRes.vbbSegments || []).map((s, idx) => {
      const cr = evalRes.columns && evalRes.columns[s.colIndex];
      const vRac = cr && cr.vbbRes ? cr.vbbRes.rAcT_uOhmPerM : hr.rAcT_uOhmPerM;
      return Object.assign({}, s, { busRef: `VBB-C${s.colIndex + 1}-${idx + 1}`, vRac });
    });

    cols.forEach((col, cIdx) => {
      const cc = cIdx + 2;
      const cr = evalRes.columns[cIdx];
      // HBB segment associated with this column (outgoing span from cIdx, or incoming span to last col)
      const spanOut = hbbSegs.find((s) => s.fromColIndex === cIdx);
      const spanIn = hbbSegs.find((s) => s.toColIndex === cIdx);
      const hbbAmps = spanOut ? spanOut.currentA : (spanIn ? spanIn.currentA : 0);
      const hbbSpanW = spanOut ? spanOut.totalSegW : 0;
      const vbbColW = cr ? (cr.vbbTotalLossW || 0) : 0;
      const bayBusLossW = hbbSpanW + vbbColW;
      const roleSummary = cr && cr.hasIncomer ? 'Main Incomer Bay' : cr && cr.hasCoupler ? 'Bus Coupler Bay' : (col.tiers || []).some((x) => x.role === 'interconnector') ? 'Interconnector Bay' : 'Outgoing Feeder / MCC Tier';
      const tierLoadA = cr && cr.hasIncomer ? cr.incomerSupplyA : (cr ? cr.colTotalLoadA : 0);

      cell(rGaColHdr, cc, `COL-0${cIdx + 1}`, 3);
      cell(rGaWidth, cc, Number(col.widthMm || 800), 19);
      cell(rGaDesc, cc, `${col.name} (${roleSummary})`, 6);
      cell(rGaBusLoad, cc, Number(hbbAmps.toFixed(1)), 16);
      cell(rGaTierLoad, cc, Number(tierLoadA.toFixed(1)), 8);
      cell(rGaBusLoss, cc, Number(bayBusLossW.toFixed(1)), 8);
    });

    r = rGaBusLoss + 1;
    const maxTiers = Math.max(1, ...cols.map((c) => (c.tiers || []).length));
    for (let tIdx = 0; tIdx < maxTiers; tIdx++) {
      const rT1 = r;
      const rT2 = r + 1;
      const rT3 = r + 2;
      rowH.set(rT1, 20); rowH.set(rT2, 22); rowH.set(rT3, 20);
      cell(rT1, 1, `Compartment ${tIdx + 1} — Tag & Device Type`, 17);
      cell(rT2, 1, `Compartment ${tIdx + 1} — Operating / Rated Current`, 18);
      cell(rT3, 1, `Compartment ${tIdx + 1} — Duty / Standby / Future`, 18);

      cols.forEach((col, cIdx) => {
        const cc = cIdx + 2;
        const tier = col.tiers && col.tiers[tIdx];
        if (!tier) {
          cell(rT1, cc, '— Empty —', 18);
          cell(rT2, cc, '', 18);
          cell(rT3, cc, '', 18);
          return;
        }
        const dr = (evalRes.deviceRows || []).find((x) => x.colIndex === cIdx && x.tierIndex === tIdx);
        const fObj = fuseCat.find((f) => f.id === tier.fuseLinkId);
        const sizeBadge = `${fObj ? `${fObj.amps}A ${fObj.size} Fuse · ` : ''}${tier.switchFrameA ? `${tier.switchFrameA}A Frame · ` : ''}${tier.heightMm || 250}mm`;
        const statusLabel = tier.role === 'spacer' ? 'SPARE SPACE' : tier.status === 'standby' ? 'STANDBY (0 W)' : tier.status === 'future' ? 'FUTURE' : 'DUTY (Active)';
        const iOpVal = dr ? dr.iOp : 0;
        const devW = dr ? dr.totalRowW : 0;

        cell(rT1, cc, `${tier.tag}: ${tier.category} (${sizeBadge})`, 17);
        cell(rT2, cc, `I_op = ${iOpVal.toFixed(1)} A  |  I_n = ${tier.ratedCurrentA} A (${tier.phases || '3P'})`, 18);
        cell(rT3, cc, `${statusLabel}  ·  Loss = ${devW.toFixed(1)} W`, 6);
      });
      r += 3;
    }

    // =========================================================================
    // SECTION 2: BUSBAR CSA, DC/AC RESISTANCE & SECTION RESISTANCE CALCULATION
    // =========================================================================
    r += 1;
    rowH.set(r, 24);
    cell(r, 1, '2. BUSBAR CSA, TEMPERATURE, DC/AC RESISTANCE & SECTION HEAT LOSS CALCULATION', 2);
    mergeRow(r, 1, maxColSpan);
    r += 1;

    ['Parameter', 'Value', 'Units', 'Formula / Derivation', 'Reference / Standard'].forEach((h, idx) => {
      if (idx === 0) { cell(r, 1, h, 3); mergeRow(r, 1, 2); }
      else if (idx === 1) cell(r, 3, h, 3);
      else if (idx === 2) cell(r, 4, h, 3);
      else if (idx === 3) { cell(r, 5, h, 3); mergeRow(r, 5, 8); }
      else { cell(r, 9, h, 3); mergeRow(r, 9, 14); }
    });
    r += 1;

    const rBars = r;
    const rBarW = r + 1;
    const rBarT = r + 2;
    const rCsa = r + 3;
    const rRho20 = r + 4;
    const rAlpha = r + 5;
    const rBusT = r + 6;
    const rDc20 = r + 7;
    const rDcT = r + 8;
    const rKac = r + 9;
    const rAcT = r + 10;
    const rJnt = r + 11;

    const bbParamDefs = [
      [rBars, 'Conductors / Bars per Phase (n_bars)', Number(bb.barsPerPhase || 2), 19, 'bars/ph', 'Input from switchboard busbar arrangement', bb.certRef || 'IEC 61439-1 Type-Tested Busbar Spec'],
      [rBarW, 'Individual Bar Width (w)', Number(bb.widthMm || 75), 7, 'mm', 'Input bar width', bb.certRef || 'IEC 61439-1 Busbar Geometry'],
      [rBarT, 'Individual Bar Thickness (t)', Number(bb.thicknessMm || 6), 7, 'mm', 'Input bar thickness', bb.certRef || 'IEC 61439-1 Busbar Geometry'],
      [rCsa, 'Busbar Cross-Sectional Area per Phase (CSA)', null, 9, 'mm²', 'A = n_bars × w × t', 'Cross-sectional copper area per phase', `=C${rBars}*C${rBarW}*C${rBarT}`],
      [rRho20, 'Conductor Resistivity at 20 °C (ρ_20)', Number(mat.rho20 || 0.017241), 10, 'Ω·mm²/m', 'Reference conductor resistivity at 20 °C', `${mat.name} — IEC 60028 / Copper Development Assoc. Pub 22`],
      [rAlpha, 'Temperature Coefficient of Resistance (α_20)', Number(mat.alpha20 || 0.00393), 10, '1/K', 'Linear resistance temperature coefficient at 20 °C', 'IEC 60028 / IEC TR 60890 Conductor Properties'],
      [rBusT, 'Busbar Operating Temperature (T_bus)', Number(hr.tempC || 70), 7, '°C', 'Steady-state operating conductor temperature', 'IEC 61439-1 Enclosed Busbar Thermal Basis'],
      [rDc20, 'DC Resistance per Metre at 20 °C (R_dc,20)', null, 9, 'µΩ/m', 'R_dc,20 = (ρ_20 / CSA) × 10⁶', 'Fundamental Ohm\'s / Pouillet\'s Law', `=(C${rRho20}/MAX(1,C${rCsa}))*1000000`],
      [rDcT, 'DC Resistance at Operating Temp (R_dc,T)', null, 9, 'µΩ/m', 'R_dc(T) = R_dc,20 × [1 + α_20 × (T_bus − 20)]', 'IEC 60439 / CDA Temperature Correction Formula', `=C${rDc20}*(1+C${rAlpha}*(C${rBusT}-20))`],
      [rKac, 'AC Skin & Proximity Conversion Factor (k_AC)', Number(hr.kAcUsed || 1.2), 10, '-', 'k_AC = R_ac / R_dc (50 Hz skin & proximity effect)', 'Schneider Cahier Technique No. 83 / CDA Pub 22'],
      [rAcT, 'Overall AC Resistance per Metre (R_ac)', null, 9, 'µΩ/m', 'R_ac(T) = k_AC × R_dc(T)', 'Governing 50 Hz AC Phase Resistance per Metre', `=C${rDcT}*C${rKac}`],
      [rJnt, 'Bolted Splice Joint Contact Resistance (R_joint)', jointR_uOhm, 7, 'µΩ/ph', 'Per-phase bolted fishplate splice resistance', 'IEC TR 60890 Typical Torqued Busbar Joint'],
    ];

    bbParamDefs.forEach(([rr, pName, pVal, pSt, pUnit, pEq, pRef, pForm]) => {
      cell(rr, 1, pName, 5); mergeRow(rr, 1, 2);
      if (pForm) cell(rr, 3, null, pSt, pForm);
      else cell(rr, 3, pVal, pSt);
      cell(rr, 4, pUnit, 4);
      cell(rr, 5, pEq, 4); mergeRow(rr, 5, 8);
      cell(rr, 9, pRef, 4); mergeRow(rr, 9, 14);
    });
    r = rJnt + 2;

    // 2B: Busbar Section Resistance & Heat Loss Table
    rowH.set(r, 22);
    cell(r, 1, '2B. BUSBAR SECTION RESISTANCE & HEAT LOSS BREAKDOWN (P_section = 3 × I_seg² × R_total × 10⁻⁶)', 2);
    mergeRow(r, 1, maxColSpan);
    r += 1;
    rowH.set(r, 26);
    [
      'Section Ref', 'Busbar Type', 'Span / Location', 'Length L (m)', 'Unit R_ac (µΩ/m)',
      'Section R_sec = R_ac×L (µΩ)', 'Joint R_j (µΩ)', 'Total R_tot (µΩ)', 'Operating I_seg (A)', 'Section 3-Ph Heat Loss (W)'
    ].forEach((h, i) => cell(r, i + 1, h, 3));
    cell(r, 11, 'Notes / Kirchhoff Tapering Basis', 3); mergeRow(r, 11, 14);
    r += 1;

    const rBusStart = r;
    hbbSegs.forEach((seg) => {
      cell(r, 1, seg.busRef, 5);
      cell(r, 2, 'Main HBB', 4);
      cell(r, 3, `${seg.fromColName} ${seg.direction === 'right' ? '→' : '←'} ${seg.toColName}`, 4);
      cell(r, 4, Number(seg.lengthM.toFixed(3)), 7);
      cell(r, 5, null, 9, `=$C$${rAcT}`);
      cell(r, 6, null, 9, `=D${r}*E${r}`);
      cell(r, 7, null, 9, `=$C$${rJnt}`);
      cell(r, 8, null, 9, `=F${r}+G${r}`);
      cell(r, 9, Number(seg.currentA.toFixed(1)), 7);
      cell(r, 10, null, 8, `=3*(I${r}^2)*(H${r}/1000000)`);
      cell(r, 11, 'Kirchhoff tapered horizontal bay current + bolted bay splice', 4); mergeRow(r, 11, 14);
      r += 1;
    });
    vbbSegs.forEach((seg) => {
      cell(r, 1, seg.busRef, 5);
      cell(r, 2, 'Vertical VBB', 4);
      cell(r, 3, `${seg.colName}: ${seg.fromLabel} → ${seg.toLabel}`, 4);
      cell(r, 4, Number(seg.lengthM.toFixed(3)), 7);
      cell(r, 5, Number(seg.vRac.toFixed(2)), 7);
      cell(r, 6, null, 9, `=D${r}*E${r}`);
      cell(r, 7, 0, 9);
      cell(r, 8, null, 9, `=F${r}+G${r}`);
      cell(r, 9, Number(seg.currentA.toFixed(1)), 7);
      cell(r, 10, null, 8, `=3*(I${r}^2)*(H${r}/1000000)`);
      cell(r, 11, `Dropper span driven by compartment heights (EL +${seg.takeoffElevationMm}mm)`, 4); mergeRow(r, 11, 14);
      r += 1;
    });
    if (r === rBusStart) {
      cell(r, 1, 'HBB-01', 4); cell(r, 2, 'Main HBB', 4); cell(r, 3, 'No active current', 4);
      for (let cc = 4; cc <= 10; cc++) cell(r, cc, 0, 8);
      cell(r, 11, 'De-energised / 0 A', 4); mergeRow(r, 11, 14);
      r += 1;
    }
    const rBusEnd = r - 1;
    const rBusTot = r;
    rowH.set(rBusTot, 23);
    cell(rBusTot, 1, 'TOTAL MAIN HBB, VERTICAL VBB & SPLICE JOINT LOSSES', 12); mergeRow(rBusTot, 1, 3);
    cell(rBusTot, 4, null, 13, `=SUM(D${rBusStart}:D${rBusEnd})`);
    cell(rBusTot, 5, '', 12); cell(rBusTot, 6, null, 13, `=SUM(F${rBusStart}:F${rBusEnd})`);
    cell(rBusTot, 7, '', 12); cell(rBusTot, 8, '', 12); cell(rBusTot, 9, '', 12);
    cell(rBusTot, 10, null, 13, `=SUM(J${rBusStart}:J${rBusEnd})`);
    cell(rBusTot, 11, 'Sum of all tapered horizontal & vertical busbar sections (W)', 12); mergeRow(rBusTot, 11, 14);
    r += 2;

    // =========================================================================
    // SECTION 3: DEVICE DISSIPATION BY CATEGORY (3.1 INCOMER, 3.2 FUSES/FEEDERS, 3.3 STARTERS/STAR-DELTA, 3.4 VSD)
    // =========================================================================
    rowH.set(r, 24);
    cell(r, 1, '3. PROTECTIVE DEVICES, FUSES, MOTOR STARTERS (INCL. STAR-DELTA BREAKDOWN) & VSD DISSIPATION', 2);
    mergeRow(r, 1, maxColSpan);
    r += 1;
    cell(r, 1, 'Resistive Formula (IEC TR 60890): P_op = P_fix + P_var,rated × (Active Poles / Native Poles) × (I_op / I_n)²   |   VSD IGBT Formula (IEC 61800-9-2): P_op = P_fix + P_var,rated × [0.25 + 0.75 × (I_op / I_n)]', 15);
    mergeRow(r, 1, maxColSpan);
    r += 1;

    function writeDeviceTableHeader(rr) {
      rowH.set(rr, 28);
      [
        'Col / Tag', 'Device / Component Breakdown', 'Fuse / Frame / Comp Size', 'Reference Device & Source',
        'Status', 'Active Poles', 'Native Poles', 'Operating I_op (A)', 'Rated I_n (A)',
        'Mfr Fixed W', 'Mfr Rated Var W', 'Curve', 'Per-Item Loss (W)', 'Frame Link / Cable (W)'
      ].forEach((h, i) => cell(rr, i + 1, h, 3));
    }

    const nonSpacerRows = (evalRes.deviceRows || []).filter((dr) => dr.role !== 'spacer');
    function getTierAndTpl(dr) {
      let tier = {};
      try { tier = cols[dr.colIndex].tiers[dr.tierIndex] || {}; } catch (e) {}
      const tpl = devLib.find((x) => x.id === tier.templateId) || null;
      return { tier, tpl };
    }
    function classifyRow(dr) {
      const c = String(dr.category || '').toLowerCase();
      const d = String(dr.description || '').toLowerCase();
      if (dr.role === 'incomer' || dr.role === 'bus_coupler' || dr.role === 'coupler' || dr.role === 'interconnector') return 'incomer';
      if (c.includes('vsd') || c.includes('drive') || c.includes('inverter') || d.includes('vsd')) return 'vsd';
      if (c.includes('starter') || c.includes('motor') || d.includes('dol') || d.includes('star-delta') || d.includes('soft starter')) return 'starter';
      return 'feeder';
    }

    function emitCategorySection(secTitle, rowsList, expandSubComponents) {
      rowH.set(r, 22);
      cell(r, 1, secTitle, 2); mergeRow(r, 1, maxColSpan);
      r += 1;
      writeDeviceTableHeader(r);
      r += 1;
      const startR = r;

      if (rowsList.length === 0) {
        cell(r, 1, '—', 4); cell(r, 2, 'No devices in this category on current design', 4);
        for (let cc = 3; cc <= 11; cc++) cell(r, cc, cc >= 6 ? 0 : '—', cc >= 6 ? 8 : 4);
        cell(r, 12, 'I²R', 4); cell(r, 13, 0, 8); cell(r, 14, 0, 8);
        r += 1;
      }

      rowsList.forEach((dr) => {
        const { tier, tpl } = getTierAndTpl(dr);
        const fObj = fuseCat.find((f) => f.id === tier.fuseLinkId);
        const frSpec = window.SGCatalog.getSwitchFrameSpec
          ? window.SGCatalog.getSwitchFrameSpec(tier.switchFrameA || tier.ratedCurrentA || dr.ratedCurrentA)
          : { frameA: dr.ratedCurrentA, csaMm2: 70 };
        const sizeInfo = `${fObj ? `${fObj.amps}A ${fObj.size} Fuse` : 'Unfused'} / ${tier.switchFrameA || frSpec.frameA}A Frame (${frSpec.csaMm2}mm² Cu) / ${tier.heightMm || 250}mm`;
        const refInfo = `${tpl ? tpl.name : dr.description} (${tier.sourceRef || (tpl && tpl.sourceRef) || 'IEC TR 60890'})`;
        const stLbl = tier.status === 'standby' ? 'Standby' : tier.status === 'future' ? 'Future' : !dr.isActive ? 'Standby (N-1)' : 'Duty';
        const phStr = tier.phases || (tpl && tpl.phases) || '3P';
        const actP = phStr === '1P' ? 1 : phStr === '2P' ? 2 : 3;
        const natStr = (tpl && tpl.phases) || '3P';
        const natP = natStr === '1P' ? 1 : natStr === '2P' ? 2 : 3;
        const linkCableW = Number(((dr.takeoffLossW || 0) + (dr.cableLossW || 0)).toFixed(2));
        const iOpEffective = dr.isActive ? Number(dr.iOp.toFixed(1)) : 0;

        const subs = Array.isArray(tier.subComponents) && tier.subComponents.length > 0 ? tier.subComponents : null;
        const shouldExpand = subs && (expandSubComponents || subs.length > 1);

        if (shouldExpand) {
          const isStarDelta = /star-delta/i.test(dr.category || '') || /star-delta/i.test(dr.description || '');
          subs.forEach((sc, sIdx) => {
            const isVsdCurve = sc.lossModel === 'vsd_efficiency' || (!sc.lossModel && tier.lossModel === 'vsd_efficiency' && Number(sc.ratedLossW) > 0);
            const curveLbl = isVsdCurve ? 'IGBT' : 'I²R';
            const sdNote = isStarDelta ? `[Star-Delta Comp ${sIdx + 1}/${subs.length}] ` : `[Comp ${sIdx + 1}/${subs.length}] `;
            cell(r, 1, `${dr.colName} · ${dr.tag}`, 5);
            cell(r, 2, `${dr.description} — ${sdNote}${sc.name}`, 4);
            cell(r, 3, sizeInfo, 4);
            cell(r, 4, refInfo, 4);
            cell(r, 5, stLbl, 4);
            cell(r, 6, actP, 19);
            cell(r, 7, natP, 19);
            cell(r, 8, iOpEffective, 7);
            cell(r, 9, Math.max(1, Number(sc.ratedCurrentA || dr.ratedCurrentA || 1)), 19);
            cell(r, 10, Number((sc.fixedLossW || 0).toFixed(2)), 7);
            cell(r, 11, Number((sc.ratedLossW || 0).toFixed(2)), 7);
            cell(r, 12, curveLbl, 4);
            cell(
              r,
              13,
              null,
              8,
              `=IF(H${r}<=0,0,J${r}+K${r}*IF(L${r}="IGBT",0.25+0.75*(H${r}/MAX(1,I${r})),((H${r}/MAX(1,I${r}))^2)*(F${r}/MAX(1,G${r}))))`
            );
            cell(r, 14, sIdx === 0 ? linkCableW : 0, sIdx === 0 ? 7 : 8);
            r += 1;
          });
          if (dr.isActive && dr.scrStartW > 0) {
            // Soft-starter thyristor conduction during starts (3 × V_T × I_start × n·t/3600), booked as fixed W
            cell(r, 1, `${dr.colName} · ${dr.tag}`, 5);
            cell(r, 2, `${dr.description} — Soft-start SCR conduction during starts (hourly average)`, 4);
            cell(r, 3, sizeInfo, 4);
            cell(r, 4, refInfo, 4);
            cell(r, 5, stLbl, 4);
            cell(r, 6, actP, 19);
            cell(r, 7, natP, 19);
            cell(r, 8, iOpEffective, 7);
            cell(r, 9, Math.max(1, Number(dr.ratedCurrentA || 1)), 19);
            cell(r, 10, Number(dr.scrStartW.toFixed(2)), 7);
            cell(r, 11, 0, 7);
            cell(r, 12, 'I²R', 4);
            cell(r, 13, null, 8, `=IF(H${r}<=0,0,J${r}+K${r}*((H${r}/MAX(1,I${r}))^2)*(F${r}/MAX(1,G${r})))`);
            cell(r, 14, 0, 8);
            r += 1;
          }
        } else {
          const isVsd = classifyRow(dr) === 'vsd' || tier.lossModel === 'vsd_efficiency';
          const curveLbl = isVsd ? 'IGBT' : 'I²R';
          const fixedW = Number((dr.fixedLossW || tier.fixedLossW || 0).toFixed(2));
          // Note: tier.ratedLossW is variable rated loss when fixedLossW is stored separately!
          const varRatedW = subs
            ? Number((subs[0].ratedLossW || 0).toFixed(2))
            : Number((tier.ratedLossW != null ? tier.ratedLossW : Math.max(0, dr.ratedLossW - fixedW)).toFixed(2));

          cell(r, 1, `${dr.colName} · ${dr.tag}`, 5);
          cell(r, 2, dr.description, 4);
          cell(r, 3, sizeInfo, 4);
          cell(r, 4, refInfo, 4);
          cell(r, 5, stLbl, 4);
          cell(r, 6, actP, 19);
          cell(r, 7, natP, 19);
          cell(r, 8, iOpEffective, 7);
          cell(r, 9, Math.max(1, Number(dr.ratedCurrentA || 1)), 19);
          cell(r, 10, fixedW, 7);
          cell(r, 11, varRatedW, 7);
          cell(r, 12, curveLbl, 4);
          cell(
            r,
            13,
            null,
            8,
            `=IF(H${r}<=0,0,J${r}+K${r}*IF(L${r}="IGBT",0.25+0.75*(H${r}/MAX(1,I${r})),((H${r}/MAX(1,I${r}))^2)*(F${r}/MAX(1,G${r}))))`
          );
          cell(r, 14, linkCableW, 7);
          r += 1;
        }
      });

      const endR = r - 1;
      const subR = r;
      rowH.set(subR, 22);
      cell(subR, 1, `SUBTOTAL — ${secTitle}`, 12); mergeRow(subR, 1, 12);
      cell(subR, 13, null, 13, `=SUM(M${startR}:M${endR})`);
      cell(subR, 14, null, 13, `=SUM(N${startR}:N${endR})`);
      r += 2;
      return subR;
    }

    const incList = nonSpacerRows.filter((x) => classifyRow(x) === 'incomer');
    const fdrList = nonSpacerRows.filter((x) => classifyRow(x) === 'feeder');
    const stList = nonSpacerRows.filter((x) => classifyRow(x) === 'starter');
    const vsdList = nonSpacerRows.filter((x) => classifyRow(x) === 'vsd');

    const rSubInc = emitCategorySection('3.1 INCOMERS, BUS COUPLERS & INTERCONNECTORS', incList, true);
    const rSubFdr = emitCategorySection('3.2 OUTGOING FUSES & CIRCUIT BREAKER FEEDERS (FUSE LINKS VS. SWITCH FRAME CONTACTS)', fdrList, true);
    const rSubSt = emitCategorySection('3.3 MOTOR STARTERS (DOL, STAR-DELTA COMPONENT-BY-COMPONENT BREAKDOWN & SOFT STARTERS)', stList, true);
    const rSubVsd = emitCategorySection('3.4 VARIABLE SPEED DRIVES (VSDs — REFERENCED IEC 61800-9-2 CDM & IGBT PART-LOAD CALCULATION)', vsdList, true);

    // 3.5 Switchboard Grand Summary
    rowH.set(r, 23);
    cell(r, 1, '3.5 SWITCHBOARD TOTAL HEAT DISSIPATION SUMMARY', 2); mergeRow(r, 1, maxColSpan);
    r += 1;
    const rAuxRow = r;
    cell(rAuxRow, 1, 'Panel Auxiliaries (Metering, Protection Relays, Control PSUs, Cabinet Lighting)', 5); mergeRow(rAuxRow, 1, 12);
    cell(rAuxRow, 13, Number((t.totalAuxW || 120).toFixed(1)), 7);
    cell(rAuxRow, 14, 0, 8);
    r += 1;

    const rLinksRow = r;
    cell(rLinksRow, 1, 'Total Compartment Frame Take-Off Copper Links, Termination Joints & Interconnector Cables', 5); mergeRow(rLinksRow, 1, 12);
    cell(rLinksRow, 13, null, 8, `=N${rSubInc}+N${rSubFdr}+N${rSubSt}+N${rSubVsd}`);
    cell(rLinksRow, 14, 0, 8);
    r += 1;

    const rSwgBase = r;
    rowH.set(rSwgBase, 24);
    cell(rSwgBase, 1, 'TOTAL SWITCHBOARD BASE HEAT DISSIPATION (BUSBARS + ALL DEVICES + FRAME LINKS + AUX)', 12); mergeRow(rSwgBase, 1, 11);
    cell(rSwgBase, 12, 'Base Total:', 12);
    cell(rSwgBase, 13, null, 13, `=J${rBusTot}+M${rSubInc}+M${rSubFdr}+M${rSubSt}+M${rSubVsd}+M${rAuxRow}+M${rLinksRow}`);
    cell(rSwgBase, 14, null, 14, `=M${rSwgBase}/1000`);
    r += 1;

    const rSwgMargin = r;
    rowH.set(rSwgMargin, 22);
    cell(rSwgMargin, 1, 'HVAC / Future Safety Margin (%)', 5); mergeRow(rSwgMargin, 1, 11);
    cell(rSwgMargin, 12, 'Margin %:', 5);
    cell(rSwgMargin, 13, marginPct, 7);
    cell(rSwgMargin, 14, '%', 4);
    r += 1;

    const rSwgDesign = r;
    rowH.set(rSwgDesign, 24);
    cell(rSwgDesign, 1, 'SWITCHBOARD DESIGN HEAT OUTPUT (INCLUDING SAFETY / FUTURE MARGIN)', 12); mergeRow(rSwgDesign, 1, 11);
    cell(rSwgDesign, 12, 'Design Total:', 12);
    cell(rSwgDesign, 13, null, 13, `=M${rSwgBase}*(1+M${rSwgMargin}/100)`);
    cell(rSwgDesign, 14, null, 14, `=M${rSwgDesign}/1000`);
    r += 2;

    // =========================================================================
    // SECTION 4: SWITCHROOM DATA INPUTS, V_req, ACH, V_nat, RHO, CP & SOURCES
    // =========================================================================
    rowH.set(r, 24);
    cell(r, 1, '4. SWITCHROOM COOLING & VENTILATION INPUTS, STEP-BY-STEP CALCULATIONS & REFERENCED SOURCES', 2);
    mergeRow(r, 1, maxColSpan);
    r += 1;
    rowH.set(r, 24);
    cell(r, 1, 'Parameter / Calculation Step', 3); mergeRow(r, 1, 3);
    cell(r, 4, 'Value / Formula', 3);
    cell(r, 5, 'Units', 3);
    cell(r, 6, 'Governing Equation & Explanation', 3); mergeRow(r, 6, 9);
    cell(r, 10, 'Reference / Where Information Came From', 3); mergeRow(r, 10, 14);
    r += 1;

    const rm = project.room || {};
    const rRmL = r;
    const rRmW = r + 1;
    const rRmH = r + 2;
    const rTamb = r + 3;
    const rTmax = r + 4;
    const rAlouv = r + 5;
    const rHstk = r + 6;
    const rCd = r + 7;
    const rGrav = r + 8;
    const rCp = r + 9;
    const rAuxRm = r + 10;
    const rVol = r + 11;
    const rDt = r + 12;
    const rTmean = r + 13;
    const rRho = r + 14;
    const rQdes = r + 15;
    const rVm3s = r + 16;
    const rVls = r + 17;
    const rVm3h = r + 18;
    const rVcfm = r + 19;
    const rAch = r + 20;
    const rAeff = r + 21;
    const rVnats = r + 22;
    const rVnath = r + 23;
    const rQnat = r + 24;
    const rTnat = r + 25;
    const rVerd = r + 26;

    const auxTotalKW = Number(((rv.auxEquipKW || 0) + (rv.otherHeatKW || 0)).toFixed(3));
    const roomRows = [
      [rRmL, 'Switchroom Internal Length (L)', Number(rm.lengthM || 5), 7, 'm', 'Switchroom clear internal length', 'Project Architectural / Switchroom GA Drawing'],
      [rRmW, 'Switchroom Internal Width (W)', Number(rm.widthM || 5), 7, 'm', 'Switchroom clear internal width', 'Project Architectural / Switchroom GA Drawing'],
      [rRmH, 'Switchroom Internal Height (H)', Number(rm.heightM || 3.5), 7, 'm', 'Switchroom floor-to-ceiling clear height', 'Project Architectural / Switchroom GA Drawing'],
      [rTamb, 'External / Supply Air Temperature (T_amb)', Number(rm.ambientTempC != null ? rm.ambientTempC : 25), 7, '°C', 'Design summer outside / supply air inlet temperature', 'CIBSE Guide A Table 2.5 External Summer Design Temp / Site Basis'],
      [rTmax, 'Maximum Allowable Switchroom Temperature (T_max)', Number(rm.maxRoomTempC != null ? rm.maxRoomTempC : 35), 7, '°C', 'Maximum room ambient before switchgear derating applies', 'BS EN / IEC 61439-1 §7.1.1 (35 °C 24h mean / 40 °C peak)'],
      [rAlouv, 'Natural Ventilation Louver Free Area — Each Low & High (A_louver)', Number(rm.louverFreeAreaM2 != null ? rm.louverFreeAreaM2 : 0.5), 7, 'm²', 'Net aerodynamic free area of inlet and exhaust louver banks', 'Louver Manufacturer Schedule (~50% of gross weather-louver face area)'],
      [rHstk, 'Vertical Stack Height Between Inlet & Exhaust Louvers (H_stack)', Number(rm.stackHeightM != null ? rm.stackHeightM : 2.5), 7, 'm', 'Centre-to-centre vertical distance between low inlet & high outlet', 'Switchroom Elevation Drawing / CIBSE AM10 §4.3'],
      [rCd, 'Louver Orifice Discharge Coefficient (C_d)', Number(rm.dischargeCoeff != null ? rm.dischargeCoeff : 0.6), 7, '-', 'Aerodynamic pressure-loss discharge coefficient across louver', 'CIBSE AM10 Natural Ventilation §4.3 (Standard sharp-edged orifice = 0.60)'],
      [rGrav, 'Standard Gravitational Acceleration (g)', 9.81, 9, 'm/s²', 'Physical constant driving thermal stack buoyancy', 'SI Standard Acceleration of Gravity (9.80665 m/s²)'],
      [rCp, 'Specific Heat Capacity of Dry Air (c_p)', 1.005, 10, 'kJ/(kg·K)', 'Isobaric specific heat capacity of dry air at 20–40 °C', 'CIBSE Guide A Table 4.1 / ASHRAE Fundamentals (1.005 kJ/kg·K)'],
      [rAuxRm, 'Additional Switchroom Heat Gains (Dist Fuseboards, Transformers, Lighting)', auxTotalKW, 10, 'kW', 'Other sensible heat dissipated inside the same switchroom envelope', 'Switchroom Equipment Schedule (Dist Boards / Tx / UPS / Lighting)'],
      [rVol, 'Switchroom Air Volume (V_room)', null, 8, 'm³', 'V_room = L × W × H', 'Geometric Room Volume', `=D${rRmL}*D${rRmW}*D${rRmH}`],
      [rDt, 'Allowable Air Temperature Rise (ΔT)', null, 8, 'K (°C)', 'ΔT = T_max − T_amb', 'Permissible cooling air temperature pick-up across switchroom', `=D${rTmax}-D${rTamb}`],
      [rTmean, 'Mean Switchroom Air Temperature (T_mean)', null, 8, '°C', 'T_mean = (T_amb + T_max) / 2', 'Average air temperature for psychrometric density evaluation', `=(D${rTamb}+D${rTmax})/2`],
      [rRho, 'Air Density at Mean Temperature (ρ_air)', null, 10, 'kg/m³', 'ρ_air = 353 / (T_mean + 273.15)  [from P / (R_specific · T_K)]', 'Ideal Gas Law at 101.325 kPa, R_air = 287.05 J/(kg·K) (CIBSE Guide A)', `=353/(D${rTmean}+273.15)`],
      [rQdes, 'Total Switchroom Design Heat Load (Q_design)', null, 10, 'kW', 'Q_design = Switchboard Design kW (Sec 3.5) + Additional Room Heat', 'Total sensible heat load to be rejected by ventilation/cooling', `=(M${rSwgDesign}/1000)+D${rAuxRm}`],
      [rVm3s, 'Required Cooling Airflow Rate (V_req — m³/s)', null, 10, 'm³/s', 'V_req = Q_design / (ρ_air × c_p × ΔT)', 'CIBSE Guide A Sensible Steady-State Heat Balance Equation', `=IF(D${rDt}>0.5,D${rQdes}/(D${rRho}*D${rCp}*D${rDt}),0)`],
      [rVls, 'Required Cooling Airflow Rate (V_req — L/s)', null, 11, 'L/s', 'V_req (L/s) = V_req (m³/s) × 1,000', 'UK HVAC Fan Sizing Standard Unit (Litres per Second)', `=D${rVm3s}*1000`],
      [rVm3h, 'Required Cooling Airflow Rate (V_req — m³/h)', null, 11, 'm³/h', 'V_req (m³/h) = V_req (m³/s) × 3,600', 'Hourly Volumetric Airflow for ACH & Extract Fan Curves', `=D${rVm3s}*3600`],
      [rVcfm, 'Required Cooling Airflow Rate (V_req — CFM)', null, 11, 'CFM', 'V_req (CFM) = V_req (m³/h) × 0.58858', 'ASHRAE Imperial Airflow Equivalent (Cubic Feet per Minute)', `=D${rVm3h}*0.58858`],
      [rAch, 'Required Air Change Rate per Hour (ACH)', null, 9, '1/h (ACH)', 'ACH = V_req (m³/h) / V_room (m³)', 'CIBSE Guide B2 Switchroom Ventilation Benchmarks (≤6 Nat, ≤20 Mech)', `=IF(D${rVol}>0,D${rVm3h}/D${rVol},0)`],
      [rAeff, 'Effective Series Stack Louver Area (A_eff)', null, 10, 'm²', 'A_eff = A_louver / √2  [for two equal openings A_1 = A_2 in series]', 'CIBSE AM10 §4.3 Series Orifice Combination: 1/A_eff² = 1/A_1² + 1/A_2²', `=D${rAlouv}/SQRT(2)`],
      [rVnats, 'Natural Stack Buoyancy Airflow (V_nat — m³/s)', null, 10, 'm³/s', 'V_nat = C_d × A_eff × √[ 2 · g · H_stack · ΔT / (T_amb + 273.15) ]', 'CIBSE AM10 Eq. 4.7 Thermal Buoyancy Stack-Effect Equation', `=IF(D${rDt}>0.5,D${rCd}*D${rAeff}*SQRT(2*D${rGrav}*D${rHstk}*D${rDt}/(D${rTamb}+273.15)),0)`],
      [rVnath, 'Natural Stack Buoyancy Airflow (V_nat — m³/h)', null, 11, 'm³/h', 'V_nat (m³/h) = V_nat (m³/s) × 3,600', 'CIBSE AM10 Hourly Natural Stack Airflow', `=D${rVnats}*3600`],
      [rQnat, 'Natural Ventilation Heat Rejection Capacity (Q_nat)', null, 9, 'kW', 'Q_nat = V_nat (m³/s) × ρ_air × c_p × ΔT', 'Maximum sensible heat rejectable by natural louvers alone at T_max', `=D${rVnats}*D${rRho}*D${rCp}*D${rDt}`],
      [rTnat, 'Est. Steady Room Temp Under Natural Louvers Alone (T_nat)', null, 8, '°C', 'T_nat = T_amb + [ Q_design / (C_d·A_eff·ρ·c_p·√(2·g·H/(T_amb+273.15))) ]^(2/3)', 'CIBSE AM10 Equilibrium Room Temperature without Mechanical Fans', `=IF(AND(D${rQdes}>0,D${rAeff}>0,D${rHstk}>0),D${rTamb}+(D${rQdes}/(D${rCd}*D${rAeff}*D${rRho}*D${rCp}*SQRT(2*D${rGrav}*D${rHstk}/(D${rTamb}+273.15))))^(2/3),D${rTamb})`],
    ];

    roomRows.forEach(([rr, pLbl, pVal, pSt, pUnit, pEq, pRef, pForm]) => {
      const isHighlight = rr === rQdes || rr === rVls || rr === rAch || rr === rQnat;
      cell(rr, 1, pLbl, isHighlight ? 12 : 5); mergeRow(rr, 1, 3);
      if (pForm) cell(rr, 4, null, isHighlight ? 13 : pSt, pForm);
      else cell(rr, 4, pVal, pSt);
      cell(rr, 5, pUnit, isHighlight ? 12 : 4);
      cell(rr, 6, pEq, 4); mergeRow(rr, 6, 9);
      cell(rr, 10, pRef, 4); mergeRow(rr, 10, 14);
    });

    rowH.set(rVerd, 26);
    cell(rVerd, 1, 'ENGINEERING VENTILATION & COOLING VERDICT', 12); mergeRow(rVerd, 1, 3);
    cell(
      rVerd,
      4,
      null,
      16,
      `=IF(D${rDt}<=2,"ACTIVE COOLING (DX / CHILLED WATER AC) REQUIRED — Ambient too close to T_max",IF(AND(D${rVnath}>=D${rVm3h},D${rAch}<=6),"NATURAL VENTILATION SUFFICIENT (Verify louver free area & dampers)",IF(AND(D${rAch}<=20,D${rDt}>=5),"MECHANICAL VENTILATION (FORCED EXTRACT / SUPPLY FANS) REQUIRED","ACTIVE COOLING (AIR CONDITIONING) RECOMMENDED — High ACH / Narrow ΔT")))`
    );
    mergeRow(rVerd, 4, 9);
    cell(rVerd, 10, 'CIBSE Guide A & Guide B2 Switchroom Cooling Decision Criteria', 12); mergeRow(rVerd, 10, 14);

    const widths = [24, 34, 26, 28, 12, 12, 12, 15, 13, 13, 14, 10, 16, 16];
    while (widths.length < maxColSpan) widths.push(24);

    const sheetXml = makeSheetXml(rows, widths, merges, rowH);
    const stylesXml = buildSimplifiedStylesXml();

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Basic_Heat_Loss_Calc" sheetId="1" r:id="rId1"/>
  </sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const enc = new TextEncoder();
    const mkEntry = (name, str) => {
      const data = enc.encode(str);
      const nameBytes = enc.encode(name);
      return { name, nameBytes, flags: 0, method: 0, modTime: 0, modDate: 0x5421, crc: crc32(data), compSize: data.length, uncompSize: data.length, extAttr: 0, compData: data };
    };
    return buildZip([
      mkEntry('[Content_Types].xml', contentTypesXml),
      mkEntry('_rels/.rels', rootRelsXml),
      mkEntry('xl/workbook.xml', workbookXml),
      mkEntry('xl/_rels/workbook.xml.rels', wbRelsXml),
      mkEntry('xl/styles.xml', stylesXml),
      mkEntry('xl/worksheets/sheet1.xml', sheetXml),
    ]);
  }

  function exportBasicHeatCalcExcel(project) {
    const bytes = buildBasicHeatCalcXlsxBytes(project);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (project.meta && project.meta.projectNumber ? project.meta.projectNumber : 'Switchgear').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `${base}_Basic_Heat_Calc.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return bytes.length;
  }

  // =========================================================================
  // CRUDE (~500 W) SINGLE-SHEET EXCEL OUTPUT (.xlsx)
  //  - Busbar Power (Horizontal & simple Vertical, ignoring take-off links & joints)
  //  - Devices (1 row per active device, no sub-component clutter)
  //  - Nearest-500 W (0.5 kW) Rounding
  //  - Thermal Calcs (Room Cooling: Q_design, V_req, ACH, V_nat & Verdict)
  // =========================================================================
  function buildCrude500WXlsxBytes(project) {
    const evalRes = window.SGPhysics.evaluateSwitchgear(project, project.activeScenario || 'normal');
    const cfg = project.config || {};
    const bb = project.mainBusbar || {};
    const hr = evalRes.hbbRes;
    const t = evalRes.totals;
    const cols = project.columns || [];
    const devLib = project.deviceLibrary || window.SGCatalog.DEFAULT_DEVICE_TEMPLATES || [];
    const marginPct = Number(cfg.hvacSafetyMarginPct || 0);
    const rv = window.SGPhysics.calcRoomVentilation(project.room || {}, t.grandTotalKW, marginPct);

    const rows = new Map();
    const rowH = new Map();
    const merges = [];
    const maxCol = 8;

    function cell(r, c, val, st, form) {
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(form ? { c, f: form, s: st } : { c, v: val, s: st });
    }
    function mergeRow(r, c1, c2) {
      if (c2 > c1) merges.push(`${colToLetter(c1)}${r}:${colToLetter(c2)}${r}`);
    }

    rowH.set(1, 28); rowH.set(2, 20);
    cell(1, 1, `${project.meta.projectName || 'LV Switchboard'} — CRUDE (~500 W) HEAT LOSS & THERMAL CALC`, 1);
    mergeRow(1, 1, maxCol);
    cell(2, 1, `Scenario: ${project.activeScenario || 'normal'} · High-level screening to nearest 500 W (0.5 kW). Internal links & bolted joints omitted.`, 15);
    mergeRow(2, 1, maxCol);

    // 1. BUSBAR POWER (HORIZONTAL & VERTICAL — NO LINKS/JOINTS)
    let r = 4;
    rowH.set(r, 22);
    cell(r, 1, '1. BUSBAR POWER (HORIZONTAL & VERTICAL — LINKS & JOINTS OMITTED)', 2);
    mergeRow(r, 1, maxCol);
    r += 1;
    rowH.set(r, 24);
    ['Busbar Section', 'Construction / Spec', 'R_ac (µΩ/m)', 'Length (m)', 'Effective I (A)', 'Heat Loss (W)', 'Basis / Formula', ''].forEach((h, i) => {
      if (i < 6) cell(r, i + 1, h, 3);
    });
    cell(r, 7, 'Basis / Formula', 3); mergeRow(r, 7, 8);
    r += 1;

    const rHbb = r;
    const hbbLenM = Number((t.totalHbbLenM || cols.length * 0.8).toFixed(2));
    const hbbAvgA = evalRes.hbbSegments && evalRes.hbbSegments.length
      ? Math.sqrt(evalRes.hbbSegments.reduce((s, x) => s + x.currentA * x.currentA * x.lengthM, 0) / Math.max(0.1, t.totalHbbLenM || 1))
      : t.totalIncomerCurrentA;
    cell(rHbb, 1, 'Main Horizontal Busbar (HBB)', 5);
    cell(rHbb, 2, `${bb.barsPerPhase || 2}×${bb.widthMm || 75}×${bb.thicknessMm || 6}mm (${hr.areaMm2}mm²) @ ${hr.tempC}°C`, 4);
    cell(rHbb, 3, Number(hr.rAcT_uOhmPerM.toFixed(2)), 7);
    cell(rHbb, 4, hbbLenM, 7);
    cell(rHbb, 5, Number(hbbAvgA.toFixed(1)), 7);
    cell(rHbb, 6, null, 8, `=3*(E${rHbb}^2)*(C${rHbb}/1000000)*D${rHbb}`);
    cell(rHbb, 7, 'P = 3 × I_rms² × R_ac × L_HBB', 4); mergeRow(rHbb, 7, 8);
    r += 1;

    const rVbb = r;
    const vbbLenM = Number((t.totalVbbLenM || 0).toFixed(2));
    const vbbAvgRac = evalRes.vbbSegments && evalRes.vbbSegments.length ? evalRes.vbbSegments[0].vRac || hr.rAcT_uOhmPerM : hr.rAcT_uOhmPerM;
    const vbbRmsA = evalRes.vbbSegments && evalRes.vbbSegments.length && vbbLenM > 0
      ? Math.sqrt(evalRes.vbbSegments.reduce((s, x) => s + x.currentA * x.currentA * x.lengthM, 0) / vbbLenM)
      : 0;
    cell(rVbb, 1, 'Vertical Dropper Busbars (VBB)', 5);
    cell(rVbb, 2, 'Vertical risers across feeder columns', 4);
    cell(rVbb, 3, Number(vbbAvgRac.toFixed(2)), 7);
    cell(rVbb, 4, vbbLenM, 7);
    cell(rVbb, 5, Number(vbbRmsA.toFixed(1)), 7);
    cell(rVbb, 6, null, 8, `=3*(E${rVbb}^2)*(C${rVbb}/1000000)*D${rVbb}`);
    cell(rVbb, 7, 'P = 3 × I_rms² × R_ac × L_VBB (optional)', 4); mergeRow(rVbb, 7, 8);
    r += 1;

    const rBusTot = r;
    rowH.set(rBusTot, 22);
    cell(rBusTot, 1, 'TOTAL BUSBAR POWER (W)', 12); mergeRow(rBusTot, 1, 5);
    cell(rBusTot, 6, null, 13, `=F${rHbb}+F${rVbb}`);
    cell(rBusTot, 7, 'Horizontal + Vertical Busbars', 12); mergeRow(rBusTot, 7, 8);
    r += 2;

    // 2. DEVICES (1 ROW PER ACTIVE DEVICE)
    rowH.set(r, 22);
    cell(r, 1, '2. DEVICES (INCOMERS, FUSES, BREAKERS, DOL STARTERS & VSDs)', 2);
    mergeRow(r, 1, maxCol);
    r += 1;
    rowH.set(r, 24);
    ['Tag', 'Device Description', 'Curve', 'Operating I_op (A)', 'Rated I_n (A)', 'Rated Loss P_n (W)', 'Fixed W', 'Device Heat (W)'].forEach((h, i) => {
      cell(r, i + 1, h, 3);
    });
    r += 1;

    const activeRows = (evalRes.deviceRows || []).filter((dr) => dr.isActive && dr.role !== 'spacer');
    const rDevStart = r;
    activeRows.forEach((dr) => {
      let tier = {};
      try { tier = cols[dr.colIndex].tiers[dr.tierIndex] || {}; } catch (e) {}
      const tpl = devLib.find((x) => x.id === tier.templateId) || null;
      const cLow = String(dr.category || '').toLowerCase();
      const dLow = String(dr.description || '').toLowerCase();
      const isVsd = cLow.includes('vsd') || cLow.includes('drive') || cLow.includes('inverter') || dLow.includes('vsd') || tier.lossModel === 'vsd_efficiency';
      const fixW = Number((dr.fixedLossW || 0).toFixed(1));
      const varW = Math.max(0, Number((dr.ratedLossW - fixW).toFixed(1)));
      const phStr = tier.phases || (tpl && tpl.phases) || '3P';
      const actP = phStr === '1P' ? 1 : phStr === '2P' ? 2 : 3;
      const natP = (tpl && tpl.phases === '1P') ? 1 : (tpl && tpl.phases === '2P') ? 2 : 3;

      cell(r, 1, dr.tag, 5);
      cell(r, 2, `${dr.description} (${phStr})`, 4);
      cell(r, 3, isVsd ? 'IGBT' : 'I²R', 4);
      cell(r, 4, Number(dr.iOp.toFixed(1)), 7);
      cell(r, 5, Math.max(1, Number(dr.ratedCurrentA || 1)), 19);
      cell(r, 6, Number((varW * (actP / natP)).toFixed(1)), 7);
      cell(r, 7, fixW, 7);
      cell(r, 8, null, 8, `=IF(C${r}="IGBT",G${r}+F${r}*(0.25+0.75*(D${r}/MAX(1,E${r}))),G${r}+F${r}*((D${r}/MAX(1,E${r}))^2))`);
      r += 1;
    });
    if (r === rDevStart) {
      cell(r, 1, '—', 4); cell(r, 2, 'No active devices', 4); cell(r, 3, 'I²R', 4);
      for (let cc = 4; cc <= 8; cc++) cell(r, cc, 0, 8);
      r += 1;
    }
    const rDevEnd = r - 1;
    const rDevTot = r;
    rowH.set(rDevTot, 22);
    cell(rDevTot, 1, `TOTAL DEVICES (${activeRows.length} active)`, 12); mergeRow(rDevTot, 1, 7);
    cell(rDevTot, 8, null, 13, `=SUM(H${rDevStart}:H${rDevEnd})`);
    r += 2;

    // 3. CRUDE SWITCHBOARD TOTAL (ROUNDED TO NEAREST 500 W)
    rowH.set(r, 22);
    cell(r, 1, '3. CRUDE SWITCHBOARD TOTAL (NEAREST 500 W)', 2); mergeRow(r, 1, maxCol);
    r += 1;
    const rAux = r;
    cell(rAux, 1, 'Panel Auxiliaries Allowance (W)', 5); mergeRow(rAux, 1, 7);
    cell(rAux, 8, Number((t.totalAuxW || 120).toFixed(0)), 7);
    r += 1;
    const rRaw = r;
    cell(rRaw, 1, 'Unrounded Switchboard Total (Busbars + Devices + Aux) (W)', 5); mergeRow(rRaw, 1, 7);
    cell(rRaw, 8, null, 8, `=F${rBusTot}+H${rDevTot}+H${rAux}`);
    r += 1;
    const rCrude = r;
    rowH.set(rCrude, 24);
    cell(rCrude, 1, 'CRUDE SWITCHBOARD HEAT OUTPUT (ROUNDED TO NEAREST 500 W)', 12); mergeRow(rCrude, 1, 6);
    cell(rCrude, 7, null, 13, `=MAX(500,ROUND(H${rRaw}/500,0)*500)`);
    cell(rCrude, 8, null, 14, `=G${rCrude}/1000`);
    r += 2;

    // 4. THERMAL CALCS (ROOM COOLING)
    rowH.set(r, 22);
    cell(r, 1, '4. THERMAL CALCS (SWITCHROOM VENTILATION & COOLING)', 2); mergeRow(r, 1, maxCol);
    r += 1;
    const rm = project.room || {};
    const rSafety = r;
    const rRmAux = r + 1;
    const rQdes = r + 2;
    const rRmVol = r + 3;
    const rDt = r + 4;
    const rRho = r + 5;
    const rVreqLs = r + 6;
    const rVreqM3h = r + 7;
    const rAch = r + 8;
    const rVnat = r + 9;
    const rVerd = r + 10;

    const auxRoomKW = Number(((rv.auxEquipKW || 0) + (rv.otherHeatKW || 0)).toFixed(2));
    const thermRows = [
      [rSafety, 'HVAC / Future Margin (%)', marginPct, 7, '%', 'Applied to Crude Switchboard kW'],
      [rRmAux, 'Other Switchroom Heat (Dist Boards / Tx / Lighting)', auxRoomKW, 7, 'kW', 'Optional additional room heat'],
      [rQdes, 'Total Room Design Heat Load (Q_design)', null, 14, 'kW', `=H${rCrude}*(1+C${rSafety}/100)+C${rRmAux}`],
      [rRmVol, 'Switchroom Volume (L × W × H)', Number((rv.volumeM3 || 100).toFixed(1)), 7, 'm³', `${rv.L}m × ${rv.W}m × ${rv.H}m`],
      [rDt, 'Allowable Temperature Rise (ΔT = T_max − T_amb)', Number((rv.deltaT || 10).toFixed(1)), 7, 'K', `${rv.tMax}°C − ${rv.tAmb}°C`],
      [rRho, 'Air Density × Specific Heat (ρ · c_p)', Number((rv.rhoAir * 1.005).toFixed(3)), 9, 'kJ/(m³·K)', 'CIBSE Guide A (ρ ≈ 1.16 kg/m³, c_p = 1.005)'],
      [rVreqLs, 'Required Cooling Airflow (V_req — L/s)', null, 13, 'L/s', `=IF(C${rDt}>0.5,(C${rQdes}/(C${rRho}*C${rDt}))*1000,0)`],
      [rVreqM3h, 'Required Cooling Airflow (V_req — m³/h)', null, 11, 'm³/h', `=C${rVreqLs}*3.6`],
      [rAch, 'Required Air Change Rate (ACH)', null, 9, 'ACH', `=IF(C${rRmVol}>0,C${rVreqM3h}/C${rRmVol},0)`],
      [rVnat, 'Natural Louver Stack Airflow (V_nat — CIBSE AM10)', Number(Math.round(rv.natFlowM3h || 0)), 11, 'm³/h', `Free area ${rv.louverAreaM2}m², H_stack ${rv.stackHeightM}m`],
    ];
    thermRows.forEach(([rr, lbl, val, st, unit, noteOrForm]) => {
      cell(rr, 1, lbl, 5); mergeRow(rr, 1, 2);
      if (String(noteOrForm).startsWith('=')) {
        cell(rr, 3, null, st, noteOrForm);
        cell(rr, 5, 'Formula-driven thermal calculation', 4); mergeRow(rr, 5, 8);
      } else {
        cell(rr, 3, val, st);
        cell(rr, 5, noteOrForm, 4); mergeRow(rr, 5, 8);
      }
      cell(rr, 4, unit, 4);
    });

    rowH.set(rVerd, 25);
    cell(rVerd, 1, 'VENTILATION VERDICT', 12); mergeRow(rVerd, 1, 2);
    cell(
      rVerd,
      3,
      null,
      16,
      `=IF(C${rDt}<=2,"ACTIVE AC REQUIRED (ΔT ≤ 2K)",IF(AND(C${rVnat}>=C${rVreqM3h},C${rAch}<=6),"NATURAL VENTILATION SUFFICIENT",IF(AND(C${rAch}<=20,C${rDt}>=5),"MECHANICAL VENTILATION (FANS) REQUIRED","ACTIVE AC RECOMMENDED (High ACH)")))`
    );
    mergeRow(rVerd, 3, 8);

    const widths = [28, 36, 13, 15, 13, 15, 14, 16];
    const sheetXml = makeSheetXml(rows, widths, merges, rowH);
    const stylesXml = buildSimplifiedStylesXml();

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;
    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Crude_500W_Calc" sheetId="1" r:id="rId1"/></sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;
    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const enc = new TextEncoder();
    const mkEntry = (name, str) => {
      const data = enc.encode(str);
      const nameBytes = enc.encode(name);
      return { name, nameBytes, flags: 0, method: 0, modTime: 0, modDate: 0x5421, crc: crc32(data), compSize: data.length, uncompSize: data.length, extAttr: 0, compData: data };
    };
    return buildZip([
      mkEntry('[Content_Types].xml', contentTypesXml),
      mkEntry('_rels/.rels', rootRelsXml),
      mkEntry('xl/workbook.xml', workbookXml),
      mkEntry('xl/_rels/workbook.xml.rels', wbRelsXml),
      mkEntry('xl/styles.xml', stylesXml),
      mkEntry('xl/worksheets/sheet1.xml', sheetXml),
    ]);
  }

  function exportCrude500WExcel(project) {
    const bytes = buildCrude500WXlsxBytes(project);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (project.meta && project.meta.projectNumber ? project.meta.projectNumber : 'Switchgear').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `${base}_Crude_500W_Calc.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return bytes.length;
  }

  function buildCoolingStylesXml() {
    // Simplified styles + 20: input 0.000000 · 21: input 0.000 · 22: result 0.0000
    return buildSimplifiedStylesXml()
      .replace('<numFmts count="4">', '<numFmts count="6"><numFmt numFmtId="168" formatCode="0.000000"/><numFmt numFmtId="169" formatCode="0.0000"/>')
      .replace('<cellXfs count="20">', '<cellXfs count="23">')
      .replace('</cellXfs>',
        '<xf numFmtId="168" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
        '<xf numFmtId="166" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
        '<xf numFmtId="169" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
        '</cellXfs>');
  }

  // =========================================================================
  // SWITCHROOM COOLING ESTIMATE (.xlsx) — two sheets, live formulas
  //  Sheet 1 "Cooling_Estimate": heat by source, room inputs, cooling calc, result, references
  //  Sheet 2 "Calc_Register": every calculated value (C1, C2 …) with equation, inputs and
  //           live formulas; sheet 1 heat figures are formulas pointing here.
  // =========================================================================
  function buildCoolingEstimateXlsxBytes(project, scenario) {
    const m = window.SGCoolingEstimate.buildModel(project, scenario);
    const rv = m.room;
    const W = m.work;
    const REFS = (window.SGCalcStatement && window.SGCalcStatement.REFS) || {};
    const meta = project.meta || {};
    const RS = 'Calc_Register';
    const X = (ref) => `'${RS}'!${ref}`;
    const r1 = (v, d) => Number(Number(v || 0).toFixed(d));
    const mkSheet = () => {
      const rows = new Map();
      const rowH = new Map();
      const merges = [];
      return {
        rows, rowH, merges,
        cell(r, c, val, st, form) {
          if (!rows.has(r)) rows.set(r, []);
          rows.get(r).push(form ? { c, f: form, s: st } : { c, v: val, s: st });
        },
        merge(r, c1, c2) { if (c2 > c1) merges.push(`${colToLetter(c1)}${r}:${colToLetter(c2)}${r}`); },
      };
    };
    const calcById = new Map(m.calcs.map((c) => [c.id, c]));

    // ---------------- Sheet 2: register, heat part ----------------
    const R = mkSheet();
    const RC = 12; // columns A..L
    let q = 1;
    R.rowH.set(q, 28);
    R.cell(q, 1, `${meta.projectName || 'LV Switchboard'} — CALCULATION REGISTER`, 1); R.merge(q, 1, RC);
    q += 1;
    R.rowH.set(q, 32);
    R.cell(q, 1, 'Every calculated value in the Cooling Estimate, numbered C1, C2 …: the equation, the input values (blue, editable) and the result as a live formula. The heat figures on the Cooling_Estimate sheet are taken from here, so changing an input here updates the whole estimate.', 15); R.merge(q, 1, RC);
    q += 2;
    const entryHead = (c) => {
      R.rowH.set(q, 22);
      R.cell(q, 1, `${c.id} — ${c.title}${c.refs && c.refs.length ? `   [${c.refs.join(', ')}]` : ''}`, 2); R.merge(q, 1, RC);
      q += 1;
      R.rowH.set(q, c.eq.length > 110 ? 30 : 19);
      R.cell(q, 1, `Equation: ${c.eq}`, 15); R.merge(q, 1, RC);
      q += 1;
    };
    const header = (cols) => {
      R.rowH.set(q, 30);
      cols.forEach((h, i) => { if (h != null) R.cell(q, i + 1, h, 3); });
      q += 1;
    };
    const resultCell = {}; // calc id -> cell on sheet 2 holding the result
    const resRacCell = [];

    m.calcs.forEach((c) => {
      if (c.kind === 'res') {
        const b = W.busRes[c.idx];
        entryHead(c);
        header(['Busbar', 'ρ20 (Ω·mm²/m)', 'A (mm²)', 'α20 (1/K)', 'T (°C)', 'k_ac', 'R_dc,20 (µΩ/m)', 'R_dc,T (µΩ/m)', 'R_ac (µΩ/m)', null, null, 'Formula']);
        R.cell(q, 1, b.label, 5);
        R.cell(q, 2, b.rho20, 20); R.cell(q, 3, r1(b.areaMm2, 2), 7); R.cell(q, 4, b.alpha20, 20); R.cell(q, 5, r1(b.tempC, 1), 7); R.cell(q, 6, r1(b.kAc, 4), 21);
        R.cell(q, 7, null, 10, `=B${q}/C${q}*1000000`);
        R.cell(q, 8, null, 10, `=G${q}*(1+D${q}*(E${q}-20))`);
        R.cell(q, 9, null, 13, `=H${q}*F${q}`);
        R.cell(q, 12, 'G = ρ20/A; H = G·(1+α20·(T−20)); I = k_ac·H', 4);
        resRacCell[c.idx] = `I${q}`;
        resultCell[c.id] = `I${q}`;
        q += 2;
      } else if (c.kind === 'hbb') {
        entryHead(c);
        header(['Segment', 'I (A)', 'L (m)', `R_ac (µΩ/m) = from ${m.ids.res[0]}`, 'n conductors', 'Neutral W/m', 'W/m', 'Conductor W', 'R_joint (µΩ)', 'Joint W', 'Total W', 'Formula']);
        const s0 = q;
        W.hbbSegs.forEach((s) => {
          R.cell(q, 1, s.label, 4);
          R.cell(q, 2, r1(s.I, 3), 7); R.cell(q, 3, r1(s.L, 3), 21);
          R.cell(q, 4, null, 9, `=${resRacCell[0]}`);
          R.cell(q, 5, s.n, 19); R.cell(q, 6, r1(s.neutralWPerM, 4), 7);
          R.cell(q, 7, null, 9, `=E${q}*B${q}^2*D${q}/1000000+F${q}`);
          R.cell(q, 8, null, 9, `=G${q}*C${q}`);
          R.cell(q, 9, r1(s.jointR * 1e6, 3), 7);
          R.cell(q, 10, null, 9, `=3*B${q}^2*I${q}/1000000`);
          R.cell(q, 11, null, 9, `=H${q}+J${q}`);
          R.cell(q, 12, 'G = n·I²·R_ac + N; H = G·L; J = 3·I²·R_joint', 4);
          q += 1;
        });
        R.cell(q, 1, `Total ${c.id}`, 12);
        R.cell(q, 11, null, 13, W.hbbSegs.length ? `=SUM(K${s0}:K${q - 1})` : '=0');
        resultCell[c.id] = `K${q}`;
        q += 2;
      } else if (c.kind === 'vbb') {
        entryHead(c);
        header(['Section', 'I (A)', 'L (m)', 'R_ac (µΩ/m)', 'n conductors', 'Neutral W/m', 'W/m', 'Heat W', null, null, null, 'Formula']);
        const s0 = q;
        W.vbbSecs.forEach((v) => {
          R.cell(q, 1, v.label, 4);
          R.cell(q, 2, r1(v.I, 3), 7); R.cell(q, 3, r1(v.L, 3), 21);
          const rc = resRacCell[v.resIdx];
          if (rc) R.cell(q, 4, null, 9, `=${rc}`); else R.cell(q, 4, r1(v.rAc * 1e6, 3), 7);
          R.cell(q, 5, v.n, 19); R.cell(q, 6, r1(v.neutralWPerM, 4), 7);
          R.cell(q, 7, null, 9, `=E${q}*B${q}^2*D${q}/1000000+F${q}`);
          R.cell(q, 8, null, 9, `=G${q}*C${q}`);
          R.cell(q, 12, `R_ac from ${v.resIdx != null ? m.ids.res[v.resIdx] : 'entered'}; H = (n·I²·R_ac + N)·L`, 4);
          q += 1;
        });
        R.cell(q, 1, `Total ${c.id}`, 12);
        R.cell(q, 8, null, 13, W.vbbSecs.length ? `=SUM(H${s0}:H${q - 1})` : '=0');
        resultCell[c.id] = `H${q}`;
        q += 2;
      } else if (c.kind === 'links') {
        entryHead(c);
        header(['Ref / type', 'I (A)', 'L (m)', 'R_ac (µΩ/m)', 'n conductors', 'Other W/m (neutral or cable)', 'W/m', 'Conductor W', 'N joints', 'R_joint (µΩ)', 'Total W', 'Formula']);
        const s0 = q;
        W.links.forEach((l) => {
          const extra = l.cable ? l.wPerM : l.wPerM - l.n * l.I * l.I * l.rAc;
          R.cell(q, 1, `${l.tag} — ${l.type}${l.area ? ` (${r1(l.area, 0)} mm²)` : ''}`, 4);
          R.cell(q, 2, r1(l.I, 3), 7); R.cell(q, 3, r1(l.L, 3), 21);
          R.cell(q, 4, r1(l.cable ? 0 : l.rAc * 1e6, 3), 7);
          R.cell(q, 5, l.cable ? 0 : l.n, 19);
          R.cell(q, 6, r1(Math.abs(extra) < 1e-9 ? 0 : extra, 4), 7);
          R.cell(q, 7, null, 9, `=E${q}*B${q}^2*D${q}/1000000+F${q}`);
          R.cell(q, 8, null, 9, `=G${q}*C${q}`);
          R.cell(q, 9, l.jointN, 19);
          R.cell(q, 10, r1(l.jointR * 1e6, 3), 7);
          R.cell(q, 11, null, 9, `=H${q}+I${q}*B${q}^2*J${q}/1000000`);
          R.cell(q, 12, 'K = (n·I²·R_ac + other)·L + N_joints·I²·R_joint', 4);
          q += 1;
        });
        R.cell(q, 1, `Total ${c.id}`, 12);
        R.cell(q, 11, null, 13, W.links.length ? `=SUM(K${s0}:K${q - 1})` : '=0');
        resultCell[c.id] = `K${q}`;
        q += 2;
      } else if (c.kind === 'group') {
        const g = W.deviceGroups[c.idx];
        entryHead(c);
        header(['Device / component', 'I_op (A)', 'I_n (A)', 'P_n (W)', 'P_fixed (W)', 'Model', 'Pole scale', 'I_op / I_n', 'Factor', 'Heat (W)', 'Evidence', 'Source / basis']);
        const subs = [];
        g.devices.forEach((d) => {
          const dr = q;
          R.rowH.set(q, d.iBasis.length > 120 ? 44 : 30);
          R.cell(q, 1, `${d.tag} — ${d.desc}`, 5);
          R.cell(q, 2, r1(d.iOp, 3), 7);
          R.cell(q, 3, d.iBasis, 15); R.merge(q, 3, RC);
          q += 1;
          const c0 = q;
          d.comps.forEach((cp) => {
            R.cell(q, 1, cp.name, 4);
            R.cell(q, 2, null, 9, `=B${dr}`);
            R.cell(q, 3, r1(cp.In, 3), 7); R.cell(q, 4, r1(cp.Pn, 3), 7); R.cell(q, 5, r1(cp.Pfix, 3), 7);
            R.cell(q, 6, cp.model, 6);
            R.cell(q, 7, r1(cp.poleScale, 4), 7);
            R.cell(q, 8, null, 10, `=IF(C${q}>0,B${q}/C${q},0)`);
            R.cell(q, 9, null, 10, `=IF(F${q}="vsd",0.25+0.75*H${q},IF(F${q}="quad",H${q}^2*G${q},0))`);
            R.cell(q, 10, null, 9, `=E${q}+D${q}*I${q}`);
            R.cell(q, 11, `${cp.grade} [${cp.refs.join(', ')}]`, 4);
            R.cell(q, 12, cp.basis || '', 4);
            q += 1;
          });
          R.cell(q, 1, `Subtotal ${d.tag}`, 12);
          R.cell(q, 10, null, 13, d.comps.length ? `=SUM(J${c0}:J${q - 1})` : '=0');
          subs.push(`J${q}`);
          q += 1;
        });
        R.rowH.set(q, 30);
        R.cell(q, 1, 'Model: quad → factor = (I_op/I_n)² × pole scale; vsd → 0.25 + 0.75·I_op/I_n; fixed / scr → 0. Heat = P_fixed + P_n × factor.', 15); R.merge(q, 1, RC);
        q += 1;
        R.cell(q, 1, `Total ${c.id}`, 12);
        R.cell(q, 10, null, 13, subs.length ? `=${subs.join('+')}` : '=0');
        resultCell[c.id] = `J${q}`;
        q += 2;
      } else if (c.kind === 'aux') {
        entryHead(c);
        header(['Item', 'Heat (W)', null, null, null, null, null, null, null, null, null, 'Basis']);
        const s0 = q;
        R.cell(q, 1, 'Panel auxiliaries allowance (metering, control supplies, lighting)', 4); R.cell(q, 2, r1(W.auxCfgW, 3), 7); R.cell(q, 12, 'Design allowance (C)', 4);
        q += 1;
        W.spacers.forEach((sp) => {
          R.cell(q, 1, `${sp.tag} — ${sp.desc}`, 4); R.cell(q, 2, r1(sp.W, 3), 7); R.cell(q, 12, 'Compartment allowance (C)', 4);
          q += 1;
        });
        R.cell(q, 1, `Total ${c.id}`, 12);
        R.cell(q, 2, null, 13, `=SUM(B${s0}:B${q - 1})`);
        resultCell[c.id] = `B${q}`;
        q += 2;
      }
    });
    // total heat
    const heatLines = m.lines.filter((l) => l.w >= 0.05 || l.key === 'hbb');
    {
      const c = calcById.get(m.ids.total);
      entryHead(c);
      R.cell(q, 1, 'P_swgr (W)', 12);
      R.cell(q, 2, null, 13, `=${heatLines.map((l) => resultCell[l.calc]).join('+')}`);
      R.cell(q, 3, `= ${heatLines.map((l) => l.calc).join(' + ')}`, 4); R.merge(q, 3, RC);
      resultCell[c.id] = `B${q}`;
      q += 2;
      const ce = calcById.get(m.ids.ev);
      entryHead(ce);
      R.cell(q, 1, 'Values (from the app)', 5);
      R.cell(q, 2, `${ce.subst}  →  ${ce.result}`, 4); R.merge(q, 2, RC);
      q += 2;
    }
    const coolStart = q; // cooling entries appended after sheet 1 is laid out

    // ---------------- Sheet 1 ----------------
    const S = mkSheet();
    const maxCol = 7;
    S.rowH.set(1, 28);
    S.cell(1, 1, `${meta.projectName || 'LV Switchboard'} — SWITCHROOM COOLING ESTIMATE`, 1); S.merge(1, 1, maxCol);
    S.rowH.set(2, 44);
    S.cell(2, 1, `Project ${meta.projectNumber || '—'} · Scenario: ${m.scenarioLabel} · Screening estimate: is natural ventilation enough, and if not, what cooling and how much. Blue cells are inputs. Every calculated value has a calculation number (Calc column): its equation, values and live formula are on the ${RS} sheet. Heat figures come from that sheet.`, 15); S.merge(2, 1, maxCol);

    let r = 4;
    S.cell(r, 1, '1. HEAT GENERATED BY THE SWITCHGEAR (BS EN IEC 61439-1 cl. 10.10, PD IEC TR 60890)', 2); S.merge(r, 1, maxCol);
    r += 1;
    S.rowH.set(r, 22);
    ['Heat source', 'How it is calculated', 'Heat (W)', 'Share', 'Evidence', 'Refs', 'Calc'].forEach((h, i) => S.cell(r, i + 1, h, 3));
    r += 1;
    const hStart = r;
    const rTot = hStart + heatLines.length;
    heatLines.forEach((l) => {
      S.rowH.set(r, l.method.length > 70 ? 30 : 19);
      S.cell(r, 1, l.name, 5);
      S.cell(r, 2, l.method, 4);
      S.cell(r, 3, null, 9, `=${X(resultCell[l.calc])}`);
      S.cell(r, 4, null, 9, `=IF($C$${rTot}>0,C${r}/$C$${rTot},0)`);
      S.cell(r, 5, l.evidence, 4);
      S.cell(r, 6, l.refs.join(', '), 4);
      S.cell(r, 7, l.calc, 5);
      r += 1;
    });
    S.rowH.set(rTot, 22);
    S.cell(rTot, 1, 'TOTAL SWITCHGEAR HEAT OUTPUT (W)', 12); S.merge(rTot, 1, 2);
    S.cell(rTot, 3, null, 13, `=SUM(C${hStart}:C${rTot - 1})`);
    S.cell(rTot, 4, null, 14, `=C${rTot}/1000`); S.merge(rTot, 4, 6);
    S.cell(rTot, 7, m.ids.total, 12);
    r = rTot + 1;
    const evTot = Object.values(m.evidence).reduce((a, b) => a + b, 0) || 1;
    const pc = (k) => Math.round((m.evidence[k] / evTot) * 100);
    S.rowH.set(r, 32);
    S.cell(r, 1, `Evidence by watts (${m.ids.ev}): ${pc('A')}% manufacturer datasheet (A) · ${pc('Calculated')}% calculated from conductor size and standard resistivity · ${pc('B')}% typical values for the product class (B) · ${pc('C')}% allowances (C). Treat the total as about ±20% until B and C items are replaced with the chosen products' declared losses.`, 15);
    S.merge(r, 1, maxCol);
    r += 2;

    S.cell(r, 1, '2. ROOM & DESIGN INPUTS', 2); S.merge(r, 1, maxCol);
    r += 1;
    ['Input', 'Note', 'Value', 'Unit'].forEach((h, i) => S.cell(r, i + 1, h, 3));
    r += 1;
    const I = {};
    const addIn = (key, label, note, val, unit, st) => {
      I[key] = `C${r}`;
      S.cell(r, 1, label, 5); S.cell(r, 2, note, 4);
      if (typeof val === 'string' && val.startsWith('=')) S.cell(r, 3, null, st || 9, val);
      else S.cell(r, 3, val, st || 7);
      S.cell(r, 4, unit, 4);
      r += 1;
    };
    addIn('swg', 'Switchgear heat used for the room', rv.useOverride ? 'Override value set in the app' : `From section 1 (${m.ids.total})`, rv.useOverride ? r1(rv.baseSwgKW, 3) : `=C${rTot}/1000`, 'kW', rv.useOverride ? 7 : 10);
    addIn('margin', 'Design / future margin on switchgear heat', 'Applied to switchgear heat only', r1(m.margin, 1), '%');
    addIn('other', 'Other room heat (transformers, UPS, lighting, other boards)', 'Enter if present', r1(rv.otherHeatKW + rv.auxEquipKW, 3), 'kW');
    addIn('L', 'Room length', '', r1(rv.L, 2), 'm');
    addIn('W', 'Room width', '', r1(rv.W, 2), 'm');
    addIn('H', 'Room height', '', r1(rv.H, 2), 'm');
    addIn('tOut', 'Outside design air temperature', 'Summer design (CIBSE Guide A)', r1(rv.tAmb, 1), '°C');
    addIn('tMax', 'Maximum allowed room temperature', 'Switchgear rated ambient, typically 35 °C (BS EN IEC 61439-1)', r1(rv.tMax, 1), '°C');
    addIn('A', 'Louvre free area, each of low inlet and high outlet', '', r1(rv.louverAreaM2, 3), 'm²');
    addIn('h', 'Vertical distance between louvre centres', '', r1(rv.stackHeightM, 2), 'm');
    addIn('cd', 'Louvre discharge coefficient C_d', '0.6 typical (CIBSE AM10)', r1(rv.cd, 2), '—');
    r += 1;

    S.cell(r, 1, '3. COOLING CALCULATION', 2); S.merge(r, 1, maxCol);
    r += 1;
    ['Step', 'Formula', 'Result', 'Unit', 'Reference', '', 'Calc'].forEach((h, i) => { if (h) S.cell(r, i + 1, h, 3); });
    r += 1;
    const k = {};
    const addCalc = (key, label, formulaText, form, unit, ref, st, calcId) => {
      k[key] = `C${r}`;
      S.cell(r, 1, label, 5); S.cell(r, 2, formulaText, 4);
      S.cell(r, 3, null, st || 9, form);
      S.cell(r, 4, unit, 4); S.cell(r, 5, ref || '', 4);
      if (calcId) S.cell(r, 7, calcId, 5);
      r += 1;
    };
    const id = m.ids;
    addCalc('Q', 'Room design heat load Q', 'Q = P_swgr × (1 + margin) + other heat', `=${I.swg}*(1+${I.margin}/100)+${I.other}`, 'kW', '', 14, id.Q);
    addCalc('dT', 'Allowed temperature rise ΔT', 'ΔT = T_room,max − T_outside', `=${I.tMax}-${I.tOut}`, 'K', 'BS 5925 (S11)', 8, id.dT);
    addCalc('rho', 'Air density ρ at mean temperature', 'ρ = 353 / T_mean (K)', `=353/(((${I.tOut}+MAX(${I.tOut}+1,${I.tMax}))/2)+273.15)`, 'kg/m³', 'S11', 10, id.rho);
    addCalc('rcp', 'ρ·c_p', 'c_p = 1.005 kJ/kg·K', `=${k.rho}*1.005`, 'kJ/m³·K', 'S11', 10, id.rho);
    addCalc('V', 'Air needed to remove Q', 'V = Q / (ρ·c_p·ΔT)', `=IF(${k.dT}>0.5,${k.Q}/(${k.rcp}*${k.dT}),0)`, 'm³/s', 'S11', 10, id.V);
    addCalc('Vls', 'Air needed', '× 1000', `=${k.V}*1000`, 'L/s', '', 11, id.V);
    addCalc('Vh', 'Air needed', '× 3600', `=${k.V}*3600`, 'm³/h', '', 11, id.V);
    addCalc('vol', 'Room volume', 'L × W × H', `=${I.L}*${I.W}*${I.H}`, 'm³', '', 8, id.ach);
    addCalc('ach', 'Air change rate', 'ACH = V (m³/h) / volume', `=IF(${k.vol}>0,${k.Vh}/${k.vol},0)`, '/h', '', 8, id.ach);
    const sq = `SQRT(2*9.81*${I.h}*${k.dT}/(${I.tOut}+273.15))`;
    addCalc('Vn', 'Natural (stack) ventilation flow', 'V_nat = C_d × (A/√2) × √(2·g·h·ΔT/T_out)', `=IF(${k.dT}>0.5,${I.cd}*(${I.A}/SQRT(2))*${sq},0)`, 'm³/s', 'CIBSE AM10 (S12), BS 5925', 10, id.nat);
    addCalc('Vnh', 'Natural ventilation flow', '× 3600', `=${k.Vn}*3600`, 'm³/h', '', 11, id.nat);
    addCalc('Pn', 'Natural ventilation cooling capacity', 'V_nat × ρ·c_p × ΔT', `=${k.Vn}*${k.rcp}*${k.dT}`, 'kW', '', 9, id.nat);
    addCalc('Areq', 'Louvre area for natural ventilation alone', 'A = V·√2 / (C_d·√(2·g·h·ΔT/T_out)), each', `=IF(${k.dT}>0.5,${k.V}*SQRT(2)/(${I.cd}*${sq}),0)`, 'm²', 'S12', 9, id.area);
    addCalc('K', 'Natural ventilation constant K', 'K = C_d·(A/√2)·ρc_p·√(2gh/T_out)', `=${I.cd}*(${I.A}/SQRT(2))*${k.rcp}*SQRT(2*9.81*${I.h}/(${I.tOut}+273.15))`, 'kW/K^1.5', 'S12', 22, id.tNat);
    addCalc('Tn', 'Room temperature on natural ventilation', 'T = T_out + (Q/K)^(2/3)', `=${I.tOut}+IF(AND(${k.Q}>0,${k.K}>0),(${k.Q}/${k.K})^(2/3),0)`, '°C', 'S12', 8, id.tNat);
    r += 1;

    S.cell(r, 1, '4. RESULT', 2); S.merge(r, 1, maxCol);
    r += 1;
    const vRow = r;
    S.rowH.set(r, 26);
    S.cell(r, 1, 'Cooling type needed', 12);
    S.cell(r, 2, null, 16, `=IF(${k.dT}<=2,"ACTIVE COOLING (air conditioning) REQUIRED",IF(AND(${k.Vnh}>=${k.Vh},${k.ach}<=6),"NATURAL VENTILATION SUFFICIENT",IF(AND(${k.ach}<=20,${k.dT}>=5),"MECHANICAL VENTILATION (fans) REQUIRED","ACTIVE COOLING (air conditioning) RECOMMENDED")))`);
    S.merge(r, 2, maxCol - 1);
    S.cell(r, maxCol, id.verdict, 5);
    r += 1;
    S.rowH.set(r, 26);
    S.cell(r, 1, 'How much', 12);
    S.cell(r, 2, null, 16, `=IF(LEFT(B${vRow},7)="NATURAL","Louvres of at least "&TEXT(${k.Areq},"0.00")&" m² free area each, low inlet and high outlet",IF(LEFT(B${vRow},10)="MECHANICAL","Duty/standby fans of about "&TEXT(${k.Vls},"0")&" L/s ("&TEXT(${k.Vh},"0")&" m³/h) with make-up air louvres — or enlarge louvres to "&TEXT(${k.Areq},"0.00")&" m² each","Active cooling of at least "&TEXT(${k.Q},"0.0")&" kW sensible ("&TEXT(${k.Q}*3412,"0")&" BTU/h), duty/standby"))`);
    S.merge(r, 2, maxCol);
    r += 1;
    S.rowH.set(r, 32);
    S.cell(r, 1, 'Decision rule: natural if V_nat ≥ V and ACH ≤ 6; mechanical if ACH ≤ 20 and ΔT ≥ 5 K; otherwise active cooling for the full design load. Not included: solar and fabric gains, and other equipment unless entered as other room heat.', 15);
    S.merge(r, 1, maxCol);
    r += 2;

    S.cell(r, 1, '5. REFERENCES', 2); S.merge(r, 1, maxCol);
    r += 1;
    ['Ref', 'Document', 'Link'].forEach((h, i) => S.cell(r, i + 1, h, 3));
    S.merge(r, 3, maxCol);
    r += 1;
    m.refIds.filter((x) => REFS[x]).forEach((x) => {
      const ref = REFS[x];
      S.rowH.set(r, 42);
      S.cell(r, 1, x, 5);
      S.cell(r, 2, `${ref.code} — ${ref.title}`, 4);
      S.cell(r, 3, ref.url, 4); S.merge(r, 3, maxCol);
      r += 1;
    });
    S.rowH.set(r, 30);
    S.cell(r, 1, `Evidence grades: A manufacturer datasheet for the named product · B typical value for the product class · C design allowance or assumption. Calculation register: see the ${RS} sheet.`, 15);
    S.merge(r, 1, maxCol);

    // ---------------- Sheet 2: register, cooling part (live, from sheet 1) ----------------
    const C1 = (ref) => `'Cooling_Estimate'!${ref}`;
    const T = (ref, fmt) => `TEXT(${C1(ref)},"${fmt}")`;
    q = coolStart;
    const coolVals = {
      Q: [`${T(I.swg, '0.000')}&" × (1 + "&${T(I.margin, '0.0')}&"/100) + "&${T(I.other, '0.000')}`, k.Q, 'kW'],
      dT: [`${T(I.tMax, '0.0')}&" − "&${T(I.tOut, '0.0')}`, k.dT, 'K'],
      rho: [`"ρ = 353 / (("&${T(I.tOut, '0.0')}&" + MAX("&${T(I.tOut, '0.0')}&" + 1, "&${T(I.tMax, '0.0')}&"))/2 + 273.15) = "&${T(k.rho, '0.0000')}&" kg/m³; × 1.005"`, k.rcp, 'kJ/m³·K'],
      V: [`${T(k.Q, '0.000')}&" / ("&${T(k.rcp, '0.0000')}&" × "&${T(k.dT, '0.0')}&") = "&${T(k.V, '0.0000')}&" m³/s = "&${T(k.Vls, '0')}&" L/s"`, k.Vh, 'm³/h'],
      ach: [`${T(k.Vh, '0.0')}&" / ("&${T(I.L, '0.00')}&" × "&${T(I.W, '0.00')}&" × "&${T(I.H, '0.00')}&" = "&${T(k.vol, '0.0')}&" m³)"`, k.ach, 'per hour'],
      nat: [`${T(I.cd, '0.00')}&" × ("&${T(I.A, '0.000')}&"/√2) × √(2 × 9.81 × "&${T(I.h, '0.00')}&" × "&${T(k.dT, '0.0')}&" / ("&${T(I.tOut, '0.0')}&" + 273.15)) = "&${T(k.Vnh, '0')}&" m³/h; capacity × ρc_p × ΔT"`, k.Pn, 'kW'],
      area: [`${T(k.V, '0.0000')}&" × 1.4142 / ("&${T(I.cd, '0.00')}&" × √(2 × 9.81 × "&${T(I.h, '0.00')}&" × "&${T(k.dT, '0.0')}&" / ("&${T(I.tOut, '0.0')}&" + 273.15)))"`, k.Areq, 'm²'],
      tNat: [`"K = "&${T(k.K, '0.0000')}&"; T = "&${T(I.tOut, '0.0')}&" + ("&${T(k.Q, '0.000')}&" / "&${T(k.K, '0.0000')}&")^(2/3)"`, k.Tn, '°C'],
      verdict: [`"ΔT "&${T(k.dT, '0.0')}&" K; V_nat "&${T(k.Vnh, '0')}&" vs V "&${T(k.Vh, '0')}&" m³/h; ACH "&${T(k.ach, '0.00')}`, null, ''],
    };
    m.calcs.filter((c) => c.kind === 'room').forEach((c) => {
      entryHead(c);
      const [txt, cellRef, unit] = coolVals[c.key];
      R.rowH.set(q, 30);
      R.cell(q, 1, 'Values (live from Cooling_Estimate)', 5);
      R.cell(q, 2, null, 4, `=${txt}`); R.merge(q, 2, 9);
      if (cellRef) R.cell(q, 10, null, c.key === 'Q' ? 14 : 22, `=${C1(cellRef)}`);
      else R.cell(q, 10, null, 5, `=${C1(`B${vRow}`)}`);
      if (!cellRef) R.merge(q, 10, RC);
      else R.cell(q, 11, unit, 4);
      q += 2;
    });

    // Print each sheet one page wide.
    const fitWide = (xml) => xml.replace('<sheetViews>', '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews>');
    const sheet1 = fitWide(makeSheetXml(S.rows, [44, 60, 14, 10, 22, 16, 8], S.merges, S.rowH));
    const sheet2 = fitWide(makeSheetXml(R.rows, [46, 12, 12, 13, 11, 13, 12, 12, 12, 12, 13, 48], R.merges, R.rowH));
    const enc = new TextEncoder();
    const mkEntry = (name, str) => {
      const data = enc.encode(str);
      return { name, nameBytes: enc.encode(name), flags: 0, method: 0, modTime: 0, modDate: 0x5421, crc: crc32(data), compSize: data.length, uncompSize: data.length, extAttr: 0, compData: data };
    };
    const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;
    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
    const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS_MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Cooling_Estimate" sheetId="1" r:id="rId1"/><sheet name="${RS}" sheetId="2" r:id="rId3"/></sheets>
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;
    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`;
    return buildZip([
      mkEntry('[Content_Types].xml', ct),
      mkEntry('_rels/.rels', rootRels),
      mkEntry('xl/workbook.xml', wb),
      mkEntry('xl/_rels/workbook.xml.rels', wbRels),
      mkEntry('xl/styles.xml', buildCoolingStylesXml()),
      mkEntry('xl/worksheets/sheet1.xml', sheet1),
      mkEntry('xl/worksheets/sheet2.xml', sheet2),
    ]);
  }

  function exportCoolingEstimateExcel(project, scenario) {
    const bytes = buildCoolingEstimateXlsxBytes(project, scenario);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (project.meta && project.meta.projectNumber ? project.meta.projectNumber : 'Switchgear').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `${base}_Cooling_Estimate.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return bytes.length;
  }

  return {
    buildCoolingEstimateXlsxBytes,
    exportCoolingEstimateExcel,
    buildXlsxBytes,
    exportExcelWorkbook,
    buildSimplifiedAuditXlsxBytes,
    exportSimplifiedAuditExcel,
    buildBasicHeatCalcXlsxBytes,
    exportBasicHeatCalcExcel,
    buildCrude500WXlsxBytes,
    exportCrude500WExcel,
  };
})();
