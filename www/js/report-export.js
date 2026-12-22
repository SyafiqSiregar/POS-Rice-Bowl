// Offline Executive Report Export: Formatted Excel (.xls SpreadsheetML XML, formula-injection safe)
// and Formal A4 Landscape Print-to-PDF for both Sales Recap (Laporan Omzet) and Expense Recap (Pengeluaran).
// ponytail: native SpreadsheetML XML + browser/Android Print-to-PDF = 0KB external deps, exact color/layout parity;
// swap to SheetJS/jsPDF only if .xlsx binary or silent background PDF save needed.

import { clear, el, formatDateTime, formatRupiah } from './utils.js';
import { openModal, svgIcon } from './ui.js';

const PERIOD_LABELS = {
  today: 'Hari Ini',
  '7d': '7 Hari Terakhir',
  '30d': '30 Hari Terakhir',
  all: 'Semua Periode',
};

export function getPeriodLabel(period) {
  return PERIOD_LABELS[period] || 'Semua Periode';
}

function formatDateSlashID(d) {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function formatPeriodWithDates(period, now = new Date()) {
  const lbl = getPeriodLabel(period);
  if (period === 'today') return `${lbl} (${formatDateSlashID(now)})`;
  if (period === '7d' || period === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - (period === '7d' ? 6 : 29));
    return `${lbl} (${formatDateSlashID(start)} – ${formatDateSlashID(now)})`;
  }
  return lbl;
}

function formatFullDateTimeWIB(iso = new Date().toISOString()) {
  const d = new Date(iso);
  const datePart = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} ${hh}.${mm} WIB`;
}

function formatActorLabel(actorName = 'Admin', actorRole = '') {
  const roleTag = String(actorRole || '').trim().toUpperCase();
  return roleTag ? `${actorName} (${roleTag})` : actorName;
}

function isDrinkCategory(cat) {
  const c = String(cat || '').toLowerCase();
  return c.includes('minum') || c.includes('kopi') || c.includes('teh') || c.includes('drink') || c.includes('coffee');
}

function summarizeSalesBreakdown(transactions = [], report = {}) {
  const completed = transactions.filter((t) => t.status !== 'void');
  let drinkRev = 0;
  let drinkQty = 0;
  let foodRev = 0;
  let foodQty = 0;

  for (const t of completed) {
    for (const item of t.items || []) {
      const qty = Number(item.qty) || 0;
      const line = Number(item.lineTotal) || (Number(item.price) || 0) * qty;
      if (isDrinkCategory(item.category)) {
        drinkRev += line;
        drinkQty += qty;
      } else {
        foodRev += line;
        foodQty += qty;
      }
    }
  }

  const txCount = report.txCount ?? completed.length;
  const grossSales = report.grossSales ?? completed.reduce((s, t) => s + (t.total_amount || 0), 0);
  const avgOrder = txCount > 0 ? Math.round(grossSales / txCount) : 0;
  return { txCount, grossSales, avgOrder, drinkRev, drinkQty, foodRev, foodQty };
}

function summarizeExpenseMetrics(expenses = []) {
  let totalAll = 0;
  let totalDrawer = 0;
  let drawerCount = 0;
  let totalNonCash = 0;
  let nonCashCount = 0;
  const byCategory = new Map();

  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    totalAll += amt;
    if (e.source === 'Kas Laci') {
      totalDrawer += amt;
      drawerCount += 1;
    } else {
      totalNonCash += amt;
      nonCashCount += 1;
    }
    const cat = e.category || 'Lainnya';
    byCategory.set(cat, (byCategory.get(cat) || 0) + amt);
  }

  let topCategory = null;
  for (const [name, amount] of byCategory.entries()) {
    if (!topCategory || amount > topCategory.amount) topCategory = { name, amount };
  }

  return { totalAll, totalDrawer, drawerCount, totalNonCash, nonCashCount, count: expenses.length, topCategory };
}

function formatTxRef(tx) {
  const parts = [];
  if (tx.table_no) parts.push(`Meja ${tx.table_no}`);
  if (tx.customer_name) parts.push(tx.customer_name);
  return parts.length ? parts.join(' · ') : '-';
}

function formatTxCategories(tx) {
  const cats = [...new Set((tx.items || []).map((i) => i.category).filter(Boolean))];
  return cats.length ? cats.join(', ') : '-';
}

function formatTxOrderDetail(tx) {
  const itemsStr = (tx.items || []).map((i) => `${i.qty}x ${i.name}`).join(', ');
  const parts = [];
  if (itemsStr) parts.push(itemsStr);
  if (tx.order_note) parts.push(`Catatan: ${tx.order_note}`);
  if (tx.status === 'void') parts.push(`VOID (${tx.voided_by || 'Admin'}): ${tx.void_reason || '-'}`);
  return parts.join(' · ') || '-';
}

// === SPREADSHEETML EXCEL BUILDERS ===

function escapeXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Neutralize Excel formula injection (=, +, -, @, tab, CR) on untrusted text cells (keep plain "-" placeholder clean).
function safeExcelText(val) {
  const s = String(val ?? '');
  if (s === '-') return s;
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function xmlCell(val, { type = 'String', style = 'txt', mergeAcross = 0, formula = '' } = {}) {
  const attrs = [];
  if (style) attrs.push(`ss:StyleID="${style}"`);
  if (mergeAcross > 0) attrs.push(`ss:MergeAcross="${mergeAcross}"`);
  if (formula) attrs.push(`ss:Formula="${escapeXml(formula)}"`);
  const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';

  if (type === 'Number') {
    const num = Number.isFinite(Number(val)) ? Math.round(Number(val)) : 0;
    return `<Cell${attrStr}><Data ss:Type="Number">${num}</Data></Cell>`;
  }
  return `<Cell${attrStr}><Data ss:Type="String">${escapeXml(safeExcelText(val))}</Data></Cell>`;
}

function xmlRow(cells, height = 22) {
  return `<Row ss:Height="${height}">${cells.join('')}</Row>`;
}

function xmlLetterheadBlock(storeInfo, docTitle, metaPairs, colCount) {
  const storeName = 'UMAMI Rice Bowl';
  const subParts = [storeInfo?.address, storeInfo?.phone ? `Telp: ${storeInfo.phone}` : '', 'Sistem Rekapitulasi Finansial Terpadu'].filter(Boolean);
  const merge = Math.max(0, colCount - 1);
  const metaText = metaPairs.map(([k, v]) => `${k}: ${v}`).join('   |   ');
  return [
    xmlRow([xmlCell(storeName, { style: 'brandTitle', mergeAcross: merge })], 28),
    xmlRow([xmlCell(docTitle, { style: 'docTitle', mergeAcross: merge })], 22),
    xmlRow([xmlCell(subParts.join(' · '), { style: 'subtitle', mergeAcross: merge })], 19),
    xmlRow([xmlCell(metaText, { style: 'metaBar', mergeAcross: merge })], 22),
    xmlRow([], 8),
  ].join('');
}

function xmlKpiStrip(kpis, colCount) {
  // Distribute 4 KPI boxes evenly across colCount (e.g. 8 cols => 2 cols each)
  const span = Math.max(1, Math.floor(colCount / 4));
  const labelCells = [];
  const valCells = [];
  const styles = [
    ['kpiRoseLbl', 'kpiRoseVal'],
    ['kpiEmLbl', 'kpiEmVal'],
    ['kpiBlueLbl', 'kpiBlueVal'],
    ['kpiAmbLbl', 'kpiAmbVal'],
  ];
  for (let i = 0; i < 4; i++) {
    const kpi = kpis[i] || { label: '', value: '' };
    const isLast = i === 3;
    const widthCols = isLast ? Math.max(1, colCount - span * 3) : span;
    const merge = widthCols - 1;
    const [lblSt, valSt] = styles[i];
    labelCells.push(xmlCell(kpi.label, { style: lblSt, mergeAcross: merge }));
    valCells.push(xmlCell(kpi.value, { style: valSt, mergeAcross: merge }));
  }
  return [xmlRow(labelCells, 19), xmlRow(valCells, 25), xmlRow([], 8)].join('');
}

function xmlSignatureBlock(actorLabel, storeName, colCount) {
  const leftSpan = Math.max(1, Math.floor(colCount / 2));
  const rightSpan = Math.max(1, colCount - leftSpan);
  const lm = leftSpan - 1;
  const rm = rightSpan - 1;
  return [
    xmlRow([], 14),
    xmlRow([
      xmlCell('Dibuat Oleh:', { style: 'sigHead', mergeAcross: lm }),
      xmlCell('Mengetahui / Menyetujui:', { style: 'sigHead', mergeAcross: rm }),
    ], 18),
    xmlRow([
      xmlCell('Kasir / Pelaksana Operasional', { style: 'sigSub', mergeAcross: lm }),
      xmlCell('Manager Operasional / Owner', { style: 'sigSub', mergeAcross: rm }),
    ], 17),
    xmlRow([], 36),
    xmlRow([
      xmlCell(`( ${actorLabel} )`, { style: 'sigName', mergeAcross: lm }),
      xmlCell(`( ${storeName} Management )`, { style: 'sigName', mergeAcross: rm }),
    ], 20),
    xmlRow([], 10),
    xmlRow([
      xmlCell(`Dokumen Rekapitulasi Resmi ${storeName} · Sifat: Dokumen Finansial Internal`, { style: 'docFoot', mergeAcross: colCount - 1 }),
    ], 18),
  ].join('');
}

function xmlWorksheet(name, widths, bodyXml, freezeRow = 0) {
  const safeName = escapeXml(String(name).slice(0, 31));
  const colsXml = widths.map((w) => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`).join('');
  const paneXml = freezeRow > 0
    ? `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><PageSetup><Layout x:Orientation="Landscape"/></PageSetup><FreezePanes/><FrozenNoSplit/><SplitHorizontal>${freezeRow}</SplitHorizontal><TopRowBottomPane>${freezeRow}</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>`
    : '<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><PageSetup><Layout x:Orientation="Landscape"/></PageSetup></WorksheetOptions>';
  return `<Worksheet ss:Name="${safeName}"><Table>${colsXml}${bodyXml}</Table>${paneXml}</Worksheet>`;
}

function makeStyle(id, { align = '', borders = '', font = '', interior = '', format = '' } = {}) {
  // Strict SpreadsheetML XSD order: Alignment -> Borders -> Font -> Interior -> NumberFormat
  return `<Style ss:ID="${id}">${align}${borders}${font}${interior}${format}</Style>`;
}

function buildWorkbookStyles() {
  const bdr = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/></Borders>';
  const bdrRule = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#5B1418"/></Borders>';
  const bdrSec = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#5B1418"/></Borders>';
  const bdrTot = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#5B1418"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#5B1418"/></Borders>';
  const bdrSig = '<Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#94A3B8"/></Borders>';
  const bdrFoot = '<Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6DBD2"/></Borders>';
  const kpiBdr = (col) => `<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${col}"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${col}"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${col}"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="${col}"/></Borders>`;
  const rpFmt = '<NumberFormat ss:Format="&quot;Rp &quot;#,##0;-&quot;Rp &quot;#,##0;&quot;Rp 0&quot;"/>';
  const numFmt = '<NumberFormat ss:Format="#,##0"/>';
  const fillAlt = '<Interior ss:Color="#FCF9F6" ss:Pattern="Solid"/>';

  return `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/></Style>
    ${makeStyle('brandTitle', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="15" ss:Bold="1" ss:Color="#5B1418"/>' })}
    ${makeStyle('docTitle', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="11.5" ss:Bold="1" ss:Color="#231A16"/>' })}
    ${makeStyle('subtitle', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdrRule, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#6E6259"/>' })}
    ${makeStyle('metaBar', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#231A16"/>', interior: '<Interior ss:Color="#FAF7F2" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiRoseLbl', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#F3C4CC'), font: '<Font ss:FontName="Calibri" ss:Size="8.5" ss:Bold="1" ss:Color="#9E0B24"/>', interior: '<Interior ss:Color="#FDF2F4" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiRoseVal', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#F3C4CC'), font: '<Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#5B1418"/>', interior: '<Interior ss:Color="#FDF2F4" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiEmLbl', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#A7F3D0'), font: '<Font ss:FontName="Calibri" ss:Size="8.5" ss:Bold="1" ss:Color="#0F6E4E"/>', interior: '<Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiEmVal', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#A7F3D0'), font: '<Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#065F46"/>', interior: '<Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiBlueLbl', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#BFDBFE'), font: '<Font ss:FontName="Calibri" ss:Size="8.5" ss:Bold="1" ss:Color="#1D4ED8"/>', interior: '<Interior ss:Color="#EFF6FF" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiBlueVal', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#BFDBFE'), font: '<Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#1E3A8A"/>', interior: '<Interior ss:Color="#EFF6FF" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiAmbLbl', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#FDE68A'), font: '<Font ss:FontName="Calibri" ss:Size="8.5" ss:Bold="1" ss:Color="#9A5B13"/>', interior: '<Interior ss:Color="#FFFBEB" ss:Pattern="Solid"/>' })}
    ${makeStyle('kpiAmbVal', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: kpiBdr('#FDE68A'), font: '<Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#78350F"/>', interior: '<Interior ss:Color="#FFFBEB" ss:Pattern="Solid"/>' })}
    ${makeStyle('sec', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdrSec, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#5B1418"/>', interior: '<Interior ss:Color="#F6EAEB" ss:Pattern="Solid"/>' })}
    ${makeStyle('hdr', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>', interior: '<Interior ss:Color="#4E1119" ss:Pattern="Solid"/>' })}
    ${makeStyle('hdrL', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>', interior: '<Interior ss:Color="#4E1119" ss:Pattern="Solid"/>' })}
    ${makeStyle('txt', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>' })}
    ${makeStyle('txtAlt', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', interior: fillAlt })}
    ${makeStyle('ctr', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>' })}
    ${makeStyle('ctrAlt', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', interior: fillAlt })}
    ${makeStyle('num', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', format: numFmt })}
    ${makeStyle('numAlt', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', interior: fillAlt, format: numFmt })}
    ${makeStyle('rp', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', format: rpFmt })}
    ${makeStyle('rpAlt', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Color="#231A16"/>', interior: fillAlt, format: rpFmt })}
    ${makeStyle('totLbl', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdrTot, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#4E1119"/>', interior: '<Interior ss:Color="#F6EAEB" ss:Pattern="Solid"/>' })}
    ${makeStyle('totRp', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdrTot, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#4E1119"/>', interior: '<Interior ss:Color="#F6EAEB" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpGood', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#0F6E4E"/>', interior: '<Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpBad', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#B81239"/>', interior: '<Interior ss:Color="#FDF2F4" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('rpWarn', { align: '<Alignment ss:Horizontal="Right" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#9A5B13"/>', interior: '<Interior ss:Color="#FFFBEB" ss:Pattern="Solid"/>', format: rpFmt })}
    ${makeStyle('badgeOk', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#0F6E4E"/>', interior: '<Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/>' })}
    ${makeStyle('badgeBad', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#B81239"/>', interior: '<Interior ss:Color="#FDF2F4" ss:Pattern="Solid"/>' })}
    ${makeStyle('badgeWarn', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#9A5B13"/>', interior: '<Interior ss:Color="#FFFBEB" ss:Pattern="Solid"/>' })}
    ${makeStyle('empty', { align: '<Alignment ss:Horizontal="Center" ss:Vertical="Center"/>', borders: bdr, font: '<Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#6E6259"/>' })}
    ${makeStyle('sigHead', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#231A16"/>' })}
    ${makeStyle('sigSub', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', font: '<Font ss:FontName="Calibri" ss:Size="9" ss:Color="#6E6259"/>' })}
    ${makeStyle('sigName', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdrSig, font: '<Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#231A16"/>' })}
    ${makeStyle('docFoot', { align: '<Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>', borders: bdrFoot, font: '<Font ss:FontName="Calibri" ss:Size="8.5" ss:Color="#6E6259"/>' })}
  </Styles>`;
}

function wrapWorkbookXml(sheetsXml) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    buildWorkbookStyles(),
    sheetsXml,
    '</Workbook>',
  ].join('\n');
}

function buildExpensesSheetBody({ storeInfo, filterLabel, expenses, actorName, actorRole, exportedAt, includeSignatures = true }) {
  const storeName = 'UMAMI Rice Bowl';
  const actorLabel = formatActorLabel(actorName, actorRole);
  const metrics = summarizeExpenseMetrics(expenses);

  const kpis = [
    { label: 'TOTAL PENGELUARAN', value: formatRupiah(metrics.totalAll) },
    { label: 'DARI KAS LACI', value: `${formatRupiah(metrics.totalDrawer)} (${metrics.drawerCount}x)` },
    { label: 'NON-TUNAI / BANK', value: `${formatRupiah(metrics.totalNonCash)} (${metrics.nonCashCount}x)` },
    {
      label: 'KATEGORI TERBESAR',
      value: metrics.topCategory ? `${metrics.topCategory.name} (${formatRupiah(metrics.topCategory.amount)})` : '-',
    },
  ];

  const expRowsXml = expenses.length
    ? expenses
        .map((e, idx) => {
          const alt = idx % 2 === 1;
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatDateTime(e.created_at), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.title, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(e.category, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.source, { style: e.source === 'Kas Laci' ? 'badgeWarn' : alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(e.actor_name || '-', { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(e.notes || '-', { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(e.amount || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
          ]);
        })
        .join('') +
      xmlRow([
        xmlCell('TOTAL PENGELUARAN OPERASIONAL', { style: 'totLbl', mergeAcross: 6 }),
        xmlCell(metrics.totalAll, { type: 'Number', style: 'totRp', formula: `=SUM(R[-${expenses.length}]C:R[-1]C)` }),
      ], 25)
    : xmlRow([xmlCell('Tidak ada catatan pengeluaran pada filter ini.', { style: 'empty', mergeAcross: 6 }), xmlCell(0, { type: 'Number', style: 'totRp' })], 26);

  return [
    xmlLetterheadBlock(
      storeInfo,
      'LAPORAN REKAPITULASI PENGELUARAN OPERASIONAL',
      [
        ['FILTER SUMBER', filterLabel],
        ['JUMLAH CATATAN', `${expenses.length} Catatan`],
        ['DICETAK PADA', formatFullDateTimeWIB(exportedAt)],
        ['OPERATOR', actorLabel],
      ],
      8
    ),
    xmlKpiStrip(kpis, 8),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Tanggal & Waktu', { style: 'hdr' }),
      xmlCell('Keterangan Pengeluaran', { style: 'hdrL' }),
      xmlCell('Kategori', { style: 'hdr' }),
      xmlCell('Sumber Dana', { style: 'hdr' }),
      xmlCell('Operator / Pencatat', { style: 'hdrL' }),
      xmlCell('Catatan', { style: 'hdrL' }),
      xmlCell('Nominal', { style: 'hdr' }),
    ], 26),
    expRowsXml,
    includeSignatures ? xmlSignatureBlock(actorLabel, storeName, 8) : '',
  ].join('');
}

// Pure formatted multi-sheet Excel 2003 SpreadsheetML XML builder (Sales + Finance).
export function buildExcelWorkbookXml({
  storeInfo,
  period,
  report,
  transactions = [],
  expenses = [],
  shifts = [],
  actorName = 'Admin',
  actorRole = 'admin',
  exportedAt = new Date().toISOString(),
}) {
  const storeName = 'UMAMI Rice Bowl';
  const actorLabel = formatActorLabel(actorName, actorRole);
  const periodLabel = formatPeriodWithDates(period);
  const sales = summarizeSalesBreakdown(transactions, report);

  const salesKpis = [
    { label: 'TOTAL OMSET PENJUALAN', value: formatRupiah(sales.grossSales) },
    { label: 'TOTAL TRANSAKSI (AOV)', value: `${sales.txCount} Trx (avg ${formatRupiah(sales.avgOrder)})` },
    { label: 'MINUMAN', value: `${formatRupiah(sales.drinkRev)} (${sales.drinkQty} item)` },
    { label: 'MAKANAN & PAKET', value: `${formatRupiah(sales.foodRev)} (${sales.foodQty} item)` },
  ];

  // --- SHEET 1: TRANSAKSI (Executive Primary Recap, mirrors PDF 1-to-1) ---
  const completedTx = transactions.filter((t) => t.status !== 'void');
  const sumTxTot = completedTx.reduce((s, t) => s + (t.total_amount || 0), 0);

  const txRowsXml = transactions.length
    ? transactions
        .map((t, idx) => {
          const alt = idx % 2 === 1;
          const isVoid = t.status === 'void';
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(t.invoice_no, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(`${formatDateTime(t.created_at)} · ${isVoid ? 'VOID' : 'Sukses'}`, { style: isVoid ? 'badgeBad' : alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatTxRef(t), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatTxCategories(t), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(formatTxOrderDetail(t), { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(t.payment_method, { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(isVoid ? 0 : t.total_amount || 0, { type: 'Number', style: isVoid ? 'rpBad' : alt ? 'rpAlt' : 'rp' }),
          ]);
        })
        .join('') +
      xmlRow([
        xmlCell('TOTAL OMSET PENJUALAN (SUKSES)', { style: 'totLbl', mergeAcross: 6 }),
        xmlCell(sumTxTot, { type: 'Number', style: 'totRp', formula: `=SUM(R[-${transactions.length}]C:R[-1]C)` }),
      ], 25)
    : xmlRow([xmlCell('Tidak ada transaksi pada filter periode ini.', { style: 'empty', mergeAcross: 6 }), xmlCell(0, { type: 'Number', style: 'totRp' })], 26);

  const txBody = [
    xmlLetterheadBlock(
      storeInfo,
      'LAPORAN REKAPITULASI PENJUALAN & OMSET',
      [
        ['KATEGORI MENU', 'Semua Menu (F&B)'],
        ['PERIODE REKAP', periodLabel],
        ['DICETAK PADA', formatFullDateTimeWIB(exportedAt)],
        ['OPERATOR / KASIR', actorLabel],
      ],
      8
    ),
    xmlKpiStrip(salesKpis, 8),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('ID Trx', { style: 'hdr' }),
      xmlCell('Waktu & Status', { style: 'hdr' }),
      xmlCell('No. Meja / Pelanggan', { style: 'hdr' }),
      xmlCell('Kategori Menu', { style: 'hdr' }),
      xmlCell('Rincian Pesanan Menu', { style: 'hdrL' }),
      xmlCell('Metode Bayar', { style: 'hdr' }),
      xmlCell('Subtotal Omset', { style: 'hdr' }),
    ], 26),
    txRowsXml,
    xmlSignatureBlock(actorLabel, storeName, 8),
  ].join('');

  // --- SHEET 2: RINGKASAN KEUANGAN ---
  const finRows = [
    ['Omzet Kotor (Semua Transaksi Sukses)', report.grossSales, 'rp'],
    ['Total Diskon Diberikan', report.totalDiscount, 'rp'],
    ['Total PPN 11%', report.totalPpn, 'rp'],
    ['Estimasi HPP / Harga Modal', report.totalCogs, 'rp'],
    ['Laba Kotor (Omzet ex-PPN - HPP)', report.grossProfit, 'totRp'],
    ['Total Pengeluaran Operasional', report.totalExpenses, 'rpBad'],
    ['Estimasi Laba Bersih', report.netProfit, report.netProfit < 0 ? 'rpBad' : 'rpGood'],
  ];
  const methodRows = [
    ['Transaksi Sukses', report.txCount, 'num'],
    ['Transaksi Dibatalkan (Void)', report.voidCount, 'num'],
    ['Pembayaran Tunai', report.byMethod?.Tunai || 0, 'rp'],
    ['Pembayaran QRIS', report.byMethod?.QRIS || 0, 'rp'],
    ['Pembayaran Debit', report.byMethod?.Debit || 0, 'rp'],
  ];
  const topProdXml = (report.topProducts || []).length
    ? report.topProducts
        .map((p, idx) => {
          const alt = idx % 2 === 1;
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(p.name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(p.qty, { type: 'Number', style: alt ? 'numAlt' : 'num' }),
            xmlCell(p.revenue, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
          ]);
        })
        .join('')
    : xmlRow([xmlCell('Belum ada penjualan produk pada periode ini.', { style: 'empty', mergeAcross: 3 })], 24);

  const summaryBody = [
    xmlLetterheadBlock(
      storeInfo,
      'RINGKASAN LAPORAN LABA RUGI & PERFORMA',
      [
        ['PERIODE REKAP', periodLabel],
        ['DICETAK PADA', formatFullDateTimeWIB(exportedAt)],
        ['OPERATOR', actorLabel],
      ],
      4
    ),
    xmlRow([xmlCell('1. RINGKASAN LABA RUGI', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([xmlCell('Indikator Keuangan', { style: 'hdrL', mergeAcross: 2 }), xmlCell('Nilai', { style: 'hdr' })], 24),
    ...finRows.map(([label, val, st], i) => {
      const alt = i % 2 === 1 && st === 'rp';
      const lblStyle = st === 'totRp' || st === 'rpGood' || st === 'rpBad' ? 'totLbl' : alt ? 'txtAlt' : 'txt';
      return xmlRow([xmlCell(label, { style: lblStyle, mergeAcross: 2 }), xmlCell(val, { type: 'Number', style: alt ? 'rpAlt' : st })], 22);
    }),
    xmlRow([], 10),
    xmlRow([xmlCell('2. TRANSAKSI & METODE PEMBAYARAN', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([xmlCell('Kategori', { style: 'hdrL', mergeAcross: 2 }), xmlCell('Jumlah / Nilai', { style: 'hdr' })], 24),
    ...methodRows.map(([label, val, st], i) => {
      const alt = i % 2 === 1;
      return xmlRow([
        xmlCell(label, { style: alt ? 'txtAlt' : 'txt', mergeAcross: 2 }),
        xmlCell(val, { type: 'Number', style: alt ? `${st}Alt` : st }),
      ]);
    }),
    xmlRow([], 10),
    xmlRow([xmlCell('3. TOP 5 PRODUK TERLARIS', { style: 'sec', mergeAcross: 3 })], 24),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Nama Produk', { style: 'hdrL' }),
      xmlCell('Qty Terjual', { style: 'hdr' }),
      xmlCell('Total Omzet', { style: 'hdr' }),
    ], 24),
    topProdXml,
  ].join('');

  // --- SHEET 3: PENGELUARAN ---
  const expBody = buildExpensesSheetBody({
    storeInfo,
    filterLabel: periodLabel,
    expenses,
    actorName,
    actorRole,
    exportedAt,
    includeSignatures: false,
  });

  // --- SHEET 4: SHIFT KASIR ---
  const shiftRowsXml = shifts.length
    ? shifts
        .map((s, idx) => {
          const alt = idx % 2 === 1;
          const isOpen = s.status === 'open';
          const varStyle = isOpen
            ? alt ? 'ctrAlt' : 'ctr'
            : s.variance === 0
              ? 'rpGood'
              : s.variance < 0
                ? 'rpBad'
                : 'rpWarn';
          return xmlRow([
            xmlCell(idx + 1, { type: 'Number', style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.cashier_name, { style: alt ? 'txtAlt' : 'txt' }),
            xmlCell(isOpen ? 'AKTIF' : 'TUTUP', { style: isOpen ? 'badgeWarn' : 'badgeOk' }),
            xmlCell(formatDateTime(s.opened_at), { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.closed_at ? formatDateTime(s.closed_at) : '-', { style: alt ? 'ctrAlt' : 'ctr' }),
            xmlCell(s.opening_cash || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.cash_sales || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.cash_expenses || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            xmlCell(s.expected_cash || 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            isOpen ? xmlCell('-', { style: alt ? 'ctrAlt' : 'ctr' }) : xmlCell(s.actual_cash ?? 0, { type: 'Number', style: alt ? 'rpAlt' : 'rp' }),
            isOpen ? xmlCell('-', { style: varStyle }) : xmlCell(s.variance ?? 0, { type: 'Number', style: varStyle }),
            xmlCell(s.notes || '-', { style: alt ? 'txtAlt' : 'txt' }),
          ]);
        })
        .join('')
    : xmlRow([xmlCell('Belum ada riwayat shift kasir pada periode ini.', { style: 'empty', mergeAcross: 11 })], 26);

  const shiftBody = [
    xmlLetterheadBlock(
      storeInfo,
      'REKAP SHIFT & SELISIH KAS LACI',
      [
        ['PERIODE REKAP', periodLabel],
        ['DICETAK PADA', formatFullDateTimeWIB(exportedAt)],
        ['OPERATOR', actorLabel],
      ],
      12
    ),
    xmlRow([
      xmlCell('No', { style: 'hdr' }),
      xmlCell('Kasir', { style: 'hdrL' }),
      xmlCell('Status', { style: 'hdr' }),
      xmlCell('Waktu Buka', { style: 'hdr' }),
      xmlCell('Waktu Tutup', { style: 'hdr' }),
      xmlCell('Kas Awal', { style: 'hdr' }),
      xmlCell('Jual Tunai', { style: 'hdr' }),
      xmlCell('Biaya Laci', { style: 'hdr' }),
      xmlCell('Ekspektasi', { style: 'hdr' }),
      xmlCell('Uang Fisik', { style: 'hdr' }),
      xmlCell('Selisih', { style: 'hdr' }),
      xmlCell('Catatan', { style: 'hdrL' }),
    ], 26),
    shiftRowsXml,
  ].join('');

  const sheets = [
    xmlWorksheet('Ringkasan', [42, 240, 100, 150], summaryBody, 0),
    xmlWorksheet('Transaksi', [34, 134, 134, 118, 108, 250, 82, 112], txBody, 9),
    xmlWorksheet('Pengeluaran', [34, 128, 190, 112, 92, 118, 165, 112], expBody, 9),
    xmlWorksheet('Shift Kasir', [34, 116, 68, 128, 128, 100, 100, 100, 105, 105, 105, 175], shiftBody, 6),
  ].join('\n');

  return wrapWorkbookXml(sheets);
}

export function downloadReportExcel(params) {
  const xml = buildExcelWorkbookXml(params);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan-penjualan-${params.period || 'all'}-${stamp}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Single-sheet Executive Expense Report Excel (.xls SpreadsheetML XML).
export function buildExpenseExcelXml({
  storeInfo,
  filterLabel = 'Semua Sumber',
  expenses = [],
  actorName = 'Admin',
  actorRole = '',
  exportedAt = new Date().toISOString(),
}) {
  const sheet = xmlWorksheet(
    'Pengeluaran',
    [34, 128, 195, 112, 92, 118, 165, 112],
    buildExpensesSheetBody({ storeInfo, filterLabel, expenses, actorName, actorRole, exportedAt, includeSignatures: true }),
    9
  );
  return wrapWorkbookXml(sheet);
}

export function downloadExpenseExcel(params) {
  const xml = buildExpenseExcelXml(params);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan-pengeluaran-${stamp}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// === FORMAL EXECUTIVE A4 LANDSCAPE PRINT-TO-PDF BUILDERS ===

function buildFormalReportSheet({
  storeInfo,
  docTitle,
  metaItems,
  kpis,
  tableHeaders,
  tableRows,
  emptyText,
  totalLabel,
  totalValue,
  extraSections = [],
  actorName = 'Admin',
  actorRole = '',
}) {
  const storeName = 'UMAMI Rice Bowl';
  const subParts = [storeInfo?.address, storeInfo?.phone ? `Telp: ${storeInfo.phone}` : '', 'Sistem Rekapitulasi Finansial Terpadu'].filter(Boolean);
  const actorLabel = formatActorLabel(actorName, actorRole);
  const colCount = tableHeaders.length;

  const tbodyRows = tableRows.length
    ? tableRows.map((cells) =>
        el(
          'tr',
          null,
          ...cells.map((cell) =>
            typeof cell === 'object' && cell !== null && 'text' in cell
              ? el('td', { class: cell.cls || '' }, cell.text)
              : el('td', null, cell)
          )
        )
      )
    : [
        el(
          'tr',
          { class: 'rpt-empty-row' },
          ...tableHeaders.map((_, idx) => {
            if (idx === Math.floor(colCount / 2) || (colCount === 8 && idx === 5)) {
              return el('td', { class: 'rpt-empty-msg' }, emptyText);
            }
            if (idx === colCount - 1) return el('td', { class: 'rpt-num-cell' }, 'Rp 0');
            return el('td', { class: 'rpt-ctr-cell' }, '-');
          })
        ),
      ];

  return el(
    'article',
    { class: 'report-print-sheet' },
    // 1. Formal Letterhead
    el(
      'header',
      { class: 'rpt-letterhead' },
      el('img', { src: './assets/umami-mark-dark.png', alt: storeName, class: 'rpt-print-logo' }),
      el(
        'div',
        { class: 'rpt-brand-copy' },
        el('h1', null, storeName.toUpperCase()),
        el('div', { class: 'rpt-doc-title' }, docTitle),
        el('p', { class: 'rpt-doc-sub' }, subParts.join(' · '))
      )
    ),
    el('div', { class: 'rpt-double-rule', 'aria-hidden': 'true' }),

    // 2. 4-Column Metadata Ribbon
    el(
      'section',
      { class: 'rpt-meta-bar' },
      ...metaItems.map(([label, value]) =>
        el('div', { class: 'rpt-meta-col' }, el('span', { class: 'rpt-meta-lbl' }, label), el('strong', { class: 'rpt-meta-val num' }, value))
      )
    ),

    // 3. 4 Semantic Tinted KPI Cards
    el(
      'section',
      { class: 'rpt-kpi-grid num' },
      ...kpis.map((k) =>
        el(
          'div',
          { class: `rpt-kpi-card is-${k.tone}` },
          el('span', { class: 'rpt-kpi-lbl' }, k.label),
          el('strong', { class: 'rpt-kpi-val' }, k.value),
          k.sub ? el('span', { class: 'rpt-kpi-sub' }, k.sub) : null
        )
      )
    ),

    // 4. Primary Data Table
    el(
      'section',
      { class: 'rpt-table-wrap' },
      el(
        'table',
        { class: 'rpt-exec-table num' },
        el(
          'thead',
          null,
          el(
            'tr',
            null,
            ...tableHeaders.map((h) =>
              typeof h === 'object' ? el('th', { class: h.cls || '' }, h.label) : el('th', null, h)
            )
          )
        ),
        el('tbody', null, ...tbodyRows),
        el(
          'tfoot',
          null,
          el(
            'tr',
            { class: 'rpt-total-row' },
            el('td', { colspan: String(colCount - 1), class: 'rpt-total-lbl' }, totalLabel),
            el('td', { class: 'rpt-total-val' }, totalValue)
          )
        )
      )
    ),

    ...extraSections,

    // 5. Dual Signature Block
    el(
      'section',
      { class: 'rpt-sign-grid' },
      el(
        'div',
        { class: 'rpt-sign-col' },
        el('strong', { class: 'rpt-sign-head' }, 'Dibuat Oleh:'),
        el('span', { class: 'rpt-sign-role' }, 'Kasir / Pelaksana Operasional'),
        el('div', { class: 'rpt-sign-line' }),
        el('strong', { class: 'rpt-sign-name' }, `( ${actorLabel} )`)
      ),
      el(
        'div',
        { class: 'rpt-sign-col' },
        el('strong', { class: 'rpt-sign-head' }, 'Mengetahui / Menyetujui:'),
        el('span', { class: 'rpt-sign-role' }, 'Manager Operasional / Owner'),
        el('div', { class: 'rpt-sign-line' }),
        el('strong', { class: 'rpt-sign-name' }, `( ${storeName} Management )`)
      )
    ),

    // 6. Official Footer
    el(
      'footer',
      { class: 'rpt-doc-footer' },
      el('span', null, `Dokumen Rekapitulasi Resmi ${storeName} · Sifat: Dokumen Finansial Internal`),
      el('span', null, 'Sistem Kasir Offline-First')
    )
  );
}

// Executive Sales & Revenue A4 Report Sheet
export function buildReportPrintSheet({
  storeInfo,
  period,
  report,
  transactions = [],
  expenses = [],
  actorName = 'Admin',
  actorRole = 'admin',
}) {
  const sales = summarizeSalesBreakdown(transactions, report);
  const nowIso = new Date().toISOString();

  const kpis = [
    {
      tone: 'rose',
      label: 'TOTAL OMSET PENJUALAN',
      value: formatRupiah(sales.grossSales),
      sub: `Est. Laba Bersih: ${formatRupiah(report.netProfit || 0)}`,
    },
    {
      tone: 'emerald',
      label: 'TOTAL TRANSAKSI (AOV)',
      value: `${sales.txCount} Trx (avg ${formatRupiah(sales.avgOrder)})`,
      sub: report.voidCount ? `${report.voidCount} transaksi void` : 'Semua transaksi sukses',
    },
    {
      tone: 'blue',
      label: 'MINUMAN',
      value: `${formatRupiah(sales.drinkRev)} (${sales.drinkQty} item)`,
    },
    {
      tone: 'amber',
      label: 'MAKANAN & PAKET',
      value: `${formatRupiah(sales.foodRev)} (${sales.foodQty} item)`,
    },
  ];

  const headers = [
    { label: 'No', cls: 'rpt-col-no' },
    { label: 'ID Trx', cls: 'rpt-col-id' },
    { label: 'Waktu & Status', cls: 'rpt-col-time' },
    { label: 'No. Meja / Pelanggan', cls: 'rpt-col-ref' },
    { label: 'Kategori Menu', cls: 'rpt-col-cat' },
    { label: 'Rincian Pesanan Menu', cls: 'rpt-col-detail' },
    { label: 'Metode Bayar', cls: 'rpt-col-pay' },
    { label: 'Subtotal Omset', cls: 'rpt-col-amt' },
  ];

  const rows = transactions.slice(0, 150).map((t, i) => {
    const isVoid = t.status === 'void';
    return [
      { text: String(i + 1), cls: 'rpt-ctr-cell' },
      { text: t.invoice_no, cls: 'rpt-ctr-cell rpt-mono' },
      { text: `${formatDateTime(t.created_at)} · ${isVoid ? 'VOID' : 'Sukses'}`, cls: isVoid ? 'rpt-void-text' : '' },
      { text: formatTxRef(t), cls: 'rpt-ctr-cell' },
      { text: formatTxCategories(t), cls: 'rpt-ctr-cell' },
      { text: formatTxOrderDetail(t), cls: '' },
      { text: t.payment_method, cls: 'rpt-ctr-cell' },
      { text: isVoid ? 'Rp 0 (VOID)' : formatRupiah(t.total_amount), cls: isVoid ? 'rpt-num-cell rpt-void-text' : 'rpt-num-cell' },
    ];
  });

  // Compact financial summary strip beneath the transaction table
  const finStrip = el(
    'section',
    { class: 'rpt-fin-strip num' },
    el('div', { class: 'rpt-fin-item' }, el('span', null, 'Diskon'), el('strong', null, formatRupiah(report.totalDiscount || 0))),
    el('div', { class: 'rpt-fin-item' }, el('span', null, 'PPN 11%'), el('strong', null, formatRupiah(report.totalPpn || 0))),
    el('div', { class: 'rpt-fin-item' }, el('span', null, 'Estimasi HPP'), el('strong', null, formatRupiah(report.totalCogs || 0))),
    el('div', { class: 'rpt-fin-item' }, el('span', null, `Biaya Operasional (${expenses.length})`), el('strong', null, formatRupiah(report.totalExpenses || 0))),
    el('div', { class: 'rpt-fin-item' }, el('span', null, 'Tunai / QRIS / Debit'), el('strong', null, `${formatRupiah(report.byMethod?.Tunai || 0)} · ${formatRupiah(report.byMethod?.QRIS || 0)} · ${formatRupiah(report.byMethod?.Debit || 0)}`))
  );

  return buildFormalReportSheet({
    storeInfo,
    docTitle: 'LAPORAN REKAPITULASI PENJUALAN & OMSET',
    metaItems: [
      ['KATEGORI MENU:', 'Semua Menu (F&B)'],
      ['PERIODE REKAP:', formatPeriodWithDates(period)],
      ['DICETAK PADA:', formatFullDateTimeWIB(nowIso)],
      ['OPERATOR / KASIR:', formatActorLabel(actorName, actorRole)],
    ],
    kpis,
    tableHeaders: headers,
    tableRows: rows,
    emptyText: 'Tidak ada transaksi pada filter periode ini.',
    totalLabel: 'TOTAL OMSET PENJUALAN',
    totalValue: formatRupiah(sales.grossSales),
    extraSections: [finStrip],
    actorName,
    actorRole,
  });
}

// Executive Expense A4 Report Sheet
export function buildExpensePrintSheet({
  storeInfo,
  filterLabel = 'Semua Sumber',
  expenses = [],
  actorName = 'Admin',
  actorRole = '',
}) {
  const metrics = summarizeExpenseMetrics(expenses);
  const nowIso = new Date().toISOString();

  const kpis = [
    {
      tone: 'rose',
      label: 'TOTAL PENGELUARAN',
      value: formatRupiah(metrics.totalAll),
      sub: `${metrics.count} catatan pengeluaran`,
    },
    {
      tone: 'emerald',
      label: 'DARI KAS LACI',
      value: formatRupiah(metrics.totalDrawer),
      sub: `${metrics.drawerCount} transaksi kas laci`,
    },
    {
      tone: 'blue',
      label: 'NON-TUNAI / BANK',
      value: formatRupiah(metrics.totalNonCash),
      sub: `${metrics.nonCashCount} transaksi non-tunai`,
    },
    {
      tone: 'amber',
      label: 'KATEGORI TERBESAR',
      value: metrics.topCategory ? metrics.topCategory.name : '-',
      sub: metrics.topCategory ? formatRupiah(metrics.topCategory.amount) : 'Belum ada data',
    },
  ];

  const headers = [
    { label: 'No', cls: 'rpt-col-no' },
    { label: 'Tanggal & Waktu', cls: 'rpt-col-time' },
    { label: 'Keterangan Pengeluaran', cls: 'rpt-col-detail' },
    { label: 'Kategori', cls: 'rpt-col-cat' },
    { label: 'Sumber Dana', cls: 'rpt-col-pay' },
    { label: 'Operator / Pencatat', cls: 'rpt-col-ref' },
    { label: 'Catatan', cls: 'rpt-col-note' },
    { label: 'Nominal', cls: 'rpt-col-amt' },
  ];

  const rows = expenses.slice(0, 200).map((e, i) => [
    { text: String(i + 1), cls: 'rpt-ctr-cell' },
    { text: formatDateTime(e.created_at), cls: 'rpt-ctr-cell' },
    { text: e.title, cls: '' },
    { text: e.category || '-', cls: 'rpt-ctr-cell' },
    { text: e.source || '-', cls: 'rpt-ctr-cell' },
    { text: e.actor_name || '-', cls: '' },
    { text: e.notes || '-', cls: '' },
    { text: formatRupiah(e.amount), cls: 'rpt-num-cell' },
  ]);

  return buildFormalReportSheet({
    storeInfo,
    docTitle: 'LAPORAN REKAPITULASI PENGELUARAN OPERASIONAL',
    metaItems: [
      ['FILTER SUMBER:', filterLabel],
      ['JUMLAH CATATAN:', `${metrics.count} Catatan Aktif`],
      ['DICETAK PADA:', formatFullDateTimeWIB(nowIso)],
      ['OPERATOR / KASIR:', formatActorLabel(actorName, actorRole)],
    ],
    kpis,
    tableHeaders: headers,
    tableRows: rows,
    emptyText: 'Tidak ada catatan pengeluaran pada filter ini.',
    totalLabel: 'TOTAL PENGELUARAN OPERASIONAL',
    totalValue: formatRupiah(metrics.totalAll),
    actorName,
    actorRole,
  });
}

function openReportPdfPreview({ title, sheetNode }) {
  const closeBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Tutup');
  const printBtn = el('button', { type: 'button', class: 'btn btn-primary' }, svgIcon('printer', 'icon-sm'), 'Cetak / Simpan PDF');

  const { dlg, close } = openModal({
    title,
    bodyNodes: [el('div', { class: 'rpt-preview-stage' }, sheetNode)],
    footerNodes: [closeBtn, printBtn],
  });
  dlg.classList.add('modal-wide');

  closeBtn.addEventListener('click', () => close());
  printBtn.addEventListener('click', () => {
    const frame = document.getElementById('printFrame');
    if (!frame) return;
    clear(frame);
    frame.appendChild(sheetNode.cloneNode(true));
    window.print();
  });
}

export function exportReportPdf(params) {
  openReportPdfPreview({
    title: 'Pratinjau Laporan Penjualan & Omset (A4)',
    sheetNode: buildReportPrintSheet(params),
  });
}

export function exportExpensePdf(params) {
  openReportPdfPreview({
    title: 'Pratinjau Laporan Pengeluaran Operasional (A4)',
    sheetNode: buildExpensePrintSheet(params),
  });
}
