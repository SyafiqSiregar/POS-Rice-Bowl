/**
 * UMAMI Rice Bowl POS — Google Apps Script Remote Monitoring Backend (Fase 3)
 *
 * Setup:
 * 1. Buat Google Sheet baru (Private, hanya akun Owner).
 * 2. Buka Extensions -> Apps Script, tempel file ini ke Code.gs.
 * 3. Jalankan fungsi setupSheets() sekali untuk membuat 5 tab + rumus Dashboard.
 * 4. Di Project Settings -> Script Properties, tambahkan:
 *    - SYNC_SECRET = <token acak rahasia yang sama dengan di Pengaturan POS>
 * 5. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 * 6. Salin Web App URL + Secret Token ke menu Pengaturan & Backup di aplikasi POS.
 */

const TAB_NAMES = {
  dashboard: 'Dashboard',
  transactions: 'Transaksi',
  shifts: 'Shift_Kasir',
  expenses: 'Pengeluaran',
  audit: 'Audit_Log',
};

const MAX_SKEW_MS = 5 * 60 * 1000;

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function bytesToHex(bytes) {
  return bytes
    .map(function (b) {
      var v = b < 0 ? b + 256 : b;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

function verifyHmac(payloadText, timestamp, signature, secret) {
  var tsNum = Number(timestamp);
  if (!isFinite(tsNum) || Math.abs(Date.now() - tsNum) > MAX_SKEW_MS) {
    return false;
  }
  var mac = Utilities.computeHmacSha256Signature(timestamp + '.' + payloadText, secret);
  var expected = bytesToHex(mac);
  if (!signature || expected.length !== signature.length) return false;
  var diff = 0;
  for (var i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return diff === 0;
}

function ensureTab(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTab(ss, TAB_NAMES.transactions, [
    'ID',
    'No_Struk',
    'Tanggal',
    'Status',
    'Kasir',
    'Meja',
    'Pelanggan',
    'Metode',
    'Subtotal',
    'Diskon',
    'PPN',
    'Total',
    'Alasan_Void',
    'Updated_At',
  ]);
  ensureTab(ss, TAB_NAMES.shifts, [
    'ID',
    'Status',
    'Kasir',
    'Buka',
    'Tutup',
    'Kas_Awal',
    'Penjualan_Tunai',
    'Penjualan_NonTunai',
    'Pengeluaran_Laci',
    'Ekspektasi_Kas',
    'Kas_Fisik',
    'Selisih',
    'Catatan',
  ]);
  ensureTab(ss, TAB_NAMES.expenses, [
    'ID',
    'Tanggal',
    'Judul',
    'Kategori',
    'Sumber_Dana',
    'Nominal',
    'Kasir',
    'Aktif',
    'Catatan',
  ]);
  ensureTab(ss, TAB_NAMES.audit, [
    'ID',
    'Waktu',
    'Aksi',
    'Aktor',
    'Role',
    'Target_ID',
    'Detail',
  ]);

  var dash = ensureTab(ss, TAB_NAMES.dashboard, ['Metrik', 'Nilai']);
  if (dash.getLastRow() <= 1) {
    dash.getRange(2, 1, 6, 2).setValues([
      ['Omzet Hari Ini (Completed)', '=SUMIFS(Transaksi!L:L, Transaksi!D:D, "completed", Transaksi!C:C, TEXT(TODAY(),"yyyy-mm-dd")&"*")'],
      ['Transaksi Hari Ini', '=COUNTIFS(Transaksi!D:D, "completed", Transaksi!C:C, TEXT(TODAY(),"yyyy-mm-dd")&"*")'],
      ['Total Void Tercatat', '=COUNTIF(Transaksi!D:D, "void")'],
      ['Pengeluaran Aktif Hari Ini', '=SUMIFS(Pengeluaran!F:F, Pengeluaran!H:H, TRUE, Pengeluaran!B:B, TEXT(TODAY(),"yyyy-mm-dd")&"*")'],
      ['Shift Selisih Minus', '=COUNTIF(Shift_Kasir!L:L, "<0")'],
      ['Sync Terakhir', '=NOW()'],
    ]);
  }
}

function upsertRowsById(sheet, rows, mapRowFn) {
  if (!rows || !rows.length) return [];
  var lastRow = sheet.getLastRow();
  var idIndex = {};
  if (lastRow > 1) {
    var existingIds = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < existingIds.length; i++) {
      var existingId = String(existingIds[i][0] || '');
      if (existingId) idIndex[existingId] = i + 2;
    }
  }

  var syncedIds = [];
  for (var j = 0; j < rows.length; j++) {
    var rowObj = rows[j];
    if (!rowObj || !rowObj.id) continue;
    var values = mapRowFn(rowObj);
    var targetRow = idIndex[rowObj.id];
    if (targetRow) {
      sheet.getRange(targetRow, 1, 1, values.length).setValues([values]);
    } else {
      sheet.appendRow(values);
      idIndex[rowObj.id] = sheet.getLastRow();
    }
    syncedIds.push(rowObj.id);
  }
  return syncedIds;
}

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
    if (!secret) {
      return jsonResponse({ ok: false, error: 'SYNC_SECRET belum diatur di Script Properties.' });
    }
    var req = JSON.parse(e.postData.contents || '{}');
    var payloadText = JSON.stringify(req.payload || {});
    if (!verifyHmac(payloadText, req.timestamp, req.signature, secret)) {
      return jsonResponse({ ok: false, error: 'Tanda tangan HMAC tidak valid atau kedaluwarsa.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    setupSheets();
    var stores = (req.payload && req.payload.stores) || {};
    var syncedIds = {};

    syncedIds.transactions = upsertRowsById(ss.getSheetByName(TAB_NAMES.transactions), stores.transactions, function (t) {
      return [
        t.id,
        t.invoice_no || '',
        t.created_at || '',
        t.status || 'completed',
        t.cashier_name || '',
        t.table_no || '',
        t.customer_name || '',
        t.payment_method || '',
        t.subtotal || 0,
        t.discount_amount || 0,
        t.ppn_amount || 0,
        t.total_amount || 0,
        t.void_reason || '',
        t.updated_at || '',
      ];
    });

    syncedIds.shifts = upsertRowsById(ss.getSheetByName(TAB_NAMES.shifts), stores.shifts, function (s) {
      return [
        s.id,
        s.status || '',
        s.cashier_name || '',
        s.opened_at || '',
        s.closed_at || '',
        s.opening_cash || 0,
        s.cash_sales || 0,
        s.non_cash_sales || 0,
        s.cash_expenses || 0,
        s.expected_cash || 0,
        s.actual_cash === null || s.actual_cash === undefined ? '' : s.actual_cash,
        s.variance === null || s.variance === undefined ? '' : s.variance,
        s.notes || '',
      ];
    });

    syncedIds.expenses = upsertRowsById(ss.getSheetByName(TAB_NAMES.expenses), stores.expenses, function (ex) {
      return [
        ex.id,
        ex.created_at || '',
        ex.title || '',
        ex.category || '',
        ex.source || 'Kas Laci',
        ex.amount || 0,
        ex.actor_name || '',
        ex.active !== false,
        ex.notes || '',
      ];
    });

    syncedIds.audit_logs = upsertRowsById(ss.getSheetByName(TAB_NAMES.audit), stores.audit_logs, function (a) {
      return [
        a.id,
        a.created_at || '',
        a.action || '',
        a.actor_name || '',
        a.actor_role || '',
        a.target_id || '',
        a.detail || '',
      ];
    });

    // Acknowledge non-sheet master/log stores so client queue clears cleanly
    ['products', 'ingredients', 'stock_logs'].forEach(function (k) {
      syncedIds[k] = (stores[k] || []).map(function (r) {
        return r.id;
      });
    });

    return jsonResponse({ ok: true, syncedIds: syncedIds });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
