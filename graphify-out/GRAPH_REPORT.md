# Graph Report - POS Ricebol  (2026-12-20)

## Corpus Check
- Corpus is ~35,538 words - fits in a single context window. You may not need a graph.

## Summary
- 279 nodes · 1093 edges · 20 communities (10 shown, 10 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 12 edges (avg confidence: 0.83)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- App Shell & Auth Flow
- Store Settings, Stock & Expenses
- IndexedDB Storage & Shift Math
- Cashier Checkout & Cart Logic
- Sales Reports & Offline Exports
- Package & Capacitor Manifest
- Thermal Receipt & Bluetooth Printer
- Core Business Logic Tests
- Roadmap, Entry Pages & Brand
- Android Starter Tests
- Vercel Hosting Configuration
- Local Dev Preview Server
- Android MainActivity Entrypoint

## God Nodes (most connected - your core abstractions)
1. `el()` - 57 edges
2. `svgIcon()` - 42 edges
3. `toast()` - 42 edges
4. `formatRupiah()` - 36 edges
5. `mountKasir()` - 35 edges
6. `getUser()` - 34 edges
7. `clear()` - 34 edges
8. `mountPengaturan()` - 33 edges
9. `openModal()` - 30 edges
10. `mountLaporan()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `Google Apps Script Client Bridge (google.script.run.simpanTransaksi)` --semantically_similar_to--> `Apps Script Backend (apps-script/Code.gs)`  [INFERRED] [semantically similar]
  Index.html → docs/ROADMAP-FASE3.md
- `Single-File Legacy POS Prototype (Index.html)` --semantically_similar_to--> `Offline-First POS App Shell (www/index.html)`  [INFERRED] [semantically similar]
  Index.html → www/index.html
- `Offline-First POS App Shell (www/index.html)` --implements--> `Fase 1: Pondasi & Core Offline`  [INFERRED]
  www/index.html → docs/ROADMAP-FASE3.md
- `HMAC-SHA256 Sync Security & CSP` --references--> `Strict Self-Only Content Security Policy`  [INFERRED]
  docs/ROADMAP-FASE3.md → www/index.html
- `Offline-First POS App Shell (www/index.html)` --references--> `POS Shopping Cart App Icon (favicon.svg)`  [EXTRACTED]
  www/index.html → www/favicon.svg

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Fase 3 Remote Monitoring & Sync Pipeline** — docs_roadmap_fase3_outbox_sync, docs_roadmap_fase3_apps_script_backend, docs_roadmap_fase3_sync_security, docs_roadmap_fase3_auto_alerts [EXTRACTED 1.00]
- **Offline-First App Shell Composition** — www_index_app_shell, www_index_csp_policy, www_index_ui_containers, www_index_app_entry, www_favicon_app_icon [EXTRACTED 1.00]
- **Legacy Single-File POS Checkout Flow** — index_mock_menu_catalog, index_cart_state_manager, index_payment_modal_submit, index_apps_script_bridge [EXTRACTED 1.00]

## Communities (20 total, 10 thin omitted)

### Community 0 - "App Shell & Auth Flow"
Cohesion: 0.14
Nodes (33): applyTheme(), boot(), buildBrandMark(), enterApp(), getInitials(), getPageMeta(), navigate(), openMobileMoreMenu() (+25 more)

### Community 1 - "Store Settings, Stock & Expenses"
Cohesion: 0.25
Nodes (34): getUser(), getActiveProducts(), getMeta(), getOpenShift(), mountPengaturan(), buildBackupSection(), buildStoreSection(), renderLogoPreview() (+26 more)

### Community 2 - "IndexedDB Storage & Shift Math"
Cohesion: 0.26
Nodes (30): calculateShiftExpected(), generateInvoiceNo(), validateCartStock(), addExpense(), adjustStock(), BACKUP_STORES, closeShift(), createTransaction() (+22 more)

### Community 3 - "Cashier Checkout & Cart Logic"
Cohesion: 0.21
Nodes (25): calculateCart(), calculatePayment(), KASIR_MAX_DISC_PCT, KASIR_MAX_DISC_RP, PPN_RATE, mountKasir(), addToCart(), changeQty() (+17 more)

### Community 4 - "Sales Reports & Offline Exports"
Cohesion: 0.19
Nodes (25): calculateReport(), getActiveExpenses(), getAll(), getShifts(), buildDailySvgChart(), getStartDateForPeriod(), mountLaporan(), load() (+17 more)

### Community 5 - "Package & Capacitor Manifest"
Cohesion: 0.11
Nodes (21): dependencies, @capacitor/android@^7.0.0, @capacitor/app@^7.0.0, @capacitor/core@^7.0.0, description, devDependencies, @capacitor/cli@^7.0.0, name (+13 more)

### Community 6 - "Thermal Receipt & Bluetooth Printer"
Cohesion: 0.20
Nodes (19): buildPrinterSection(), ascii(), BLE_PRINTER_SERVICES, buildEscPosReceipt(), connectBluetoothPrinter(), disconnectBluetoothPrinter(), getPrinterStatus(), isBluetoothSupported() (+11 more)

### Community 7 - "Core Business Logic Tests"
Cohesion: 0.13
Nodes (16): c1, c2, c3, escBytes, pOk, pQris, prodMap, pShort (+8 more)

### Community 8 - "Roadmap, Entry Pages & Brand"
Cohesion: 0.15
Nodes (16): Apps Script Backend (apps-script/Code.gs), Automated Owner Alerts (Gmail / Telegram), Outbox Auto-Sync Batch (www/js/sync.js), Fase 1: Pondasi & Core Offline, Fase 2: Operasional Toko & Resto, Fase 4: Security Hardening & APK/AAB Release, Roadmap Kasir (Fase 1-4), Google Apps Script Client Bridge (google.script.run.simpanTransaksi) (+8 more)

### Community 10 - "Vercel Hosting Configuration"
Cohesion: 0.25
Nodes (7): buildCommand, framework, headers, installCommand, outputDirectory, rewrites, $schema

## Knowledge Gaps
- **6 isolated node(s):** `Fase 2: Operasional Toko & Resto`, `Automated Owner Alerts (Gmail / Telegram)`, `Fase 4: Security Hardening & APK/AAB Release`, `POS Shell DOM Containers`, `ES Module Entry (./js/app.js)` (+1 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 58 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `el()` connect `Store Settings, Stock & Expenses` to `App Shell & Auth Flow`, `Cashier Checkout & Cart Logic`, `Sales Reports & Offline Exports`, `Thermal Receipt & Bluetooth Printer`, `Core Business Logic Tests`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `mountKasir()` (e.g. with `onKeyDown()` and `openCheckoutModal()`) actually correct?**
  _`mountKasir()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Fase 2: Operasional Toko & Resto`, `Automated Owner Alerts (Gmail / Telegram)`, `Fase 4: Security Hardening & APK/AAB Release` to the rest of the system?**
  _6 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `App Shell & Auth Flow` be split into smaller, more focused modules?**
  _Cohesion score 0.14414414414414414 - nodes in this community are weakly interconnected._
- **Why does `formatRupiah()` connect `Cashier Checkout & Cart Logic` to `App Shell & Auth Flow`, `Store Settings, Stock & Expenses`, `Sales Reports & Offline Exports`, `Thermal Receipt & Bluetooth Printer`, `Core Business Logic Tests`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Should `Package & Capacitor Manifest` be split into smaller, more focused modules?**
  _Cohesion score 0.10822510822510822 - nodes in this community are weakly interconnected._
- **Why does `mountKasir()` connect `Cashier Checkout & Cart Logic` to `App Shell & Auth Flow`, `Store Settings, Stock & Expenses`, `IndexedDB Storage & Shift Math`, `Thermal Receipt & Bluetooth Printer`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._