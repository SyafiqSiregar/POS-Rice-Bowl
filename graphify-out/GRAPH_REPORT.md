# Graph Report - POS Ricebol  (2026-12-22)

## Corpus Check
- 31 files · ~65,375 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 443 nodes · 1829 edges · 25 communities (14 shown, 11 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 26 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- BOM Inventory & Raw Materials
- UI Helpers, Checkout & Expenses
- Core Unit Tests
- IndexedDB Storage & Shift Math
- Dashboard & Interactive SVG Charts
- App Shell, Routing & Theme
- Excel & PDF Report Exports
- Store Settings, Printer & Backup
- Package & Capacitor Manifest
- Design System, Anti-Slop & Roadmap
- Cashier Cart & Stock Validation
- Sales Reports & Analytics
- Android Starter Tests
- Business & Recipe Calculations
- Vercel Hosting Configuration
- Local Dev Preview Server
- Android MainActivity Entrypoint
- Build & Config Fragment 24

## God Nodes (most connected - your core abstractions)
1. `el()` - 85 edges
2. `svgIcon()` - 65 edges
3. `formatRupiah()` - 56 edges
4. `toast()` - 55 edges
5. `clear()` - 48 edges
6. `getUser()` - 45 edges
7. `openModal()` - 42 edges
8. `mountKasir()` - 41 edges
9. `mountPengaturan()` - 36 edges
10. `mountBahanBaku()` - 31 edges

## Surprising Connections (you probably didn't know these)
- `Google Apps Script Client Bridge (google.script.run.simpanTransaksi)` --semantically_similar_to--> `Apps Script Backend (apps-script/Code.gs)`  [INFERRED] [semantically similar]
  Index.html → docs/ROADMAP-FASE3.md
- `Single-File Legacy POS Prototype (Index.html)` --semantically_similar_to--> `Offline-First POS App Shell (www/index.html)`  [INFERRED] [semantically similar]
  Index.html → www/index.html
- `umamiIngByKey` --calls--> `normalizeIngredient()`  [EXTRACTED]
  test/core.test.mjs → www/js/inventory.js
- `ES Module Entry (./js/app.js)` --calls--> `boot()`  [EXTRACTED]
  www/index.html → www/js/app.js
- `HMAC-SHA256 Sync Security & CSP` --references--> `Strict Self-Only Content Security Policy`  [INFERRED]
  docs/ROADMAP-FASE3.md → www/index.html

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Fase 3 Remote Monitoring & Sync Pipeline** — docs_roadmap_fase3_outbox_sync, docs_roadmap_fase3_apps_script_backend, docs_roadmap_fase3_sync_security, docs_roadmap_fase3_auto_alerts [EXTRACTED 1.00]
- **Legacy Single-File POS Checkout Flow** — index_mock_menu_catalog, index_cart_state_manager, index_payment_modal_submit, index_apps_script_bridge [EXTRACTED 1.00]

## Communities (25 total, 11 thin omitted)

### Community 0 - "BOM Inventory & Raw Materials"
Cohesion: 0.14
Nodes (51): getStockLogs(), calculateItemsIngredientUsage(), calculateRecipeCost(), defaultPresetsForUnit(), estimateIngredientPortions(), evaluateMenuAvailability(), INGREDIENT_CATEGORIES, INGREDIENT_UNITS (+43 more)

### Community 1 - "UI Helpers, Checkout & Expenses"
Cohesion: 0.14
Nodes (39): calculatePayment(), getAuditLogs(), getMeta(), finalize(), updateChangeUI(), EXPENSE_CATEGORIES, mountPengeluaran(), buildExportParams() (+31 more)

### Community 2 - "Core Unit Tests"
Cohesion: 0.05
Nodes (42): activeCart, blockedIng, bpHealth, bpIngs, bpProds, c1, c2, c3 (+34 more)

### Community 3 - "IndexedDB Storage & Shift Math"
Cohesion: 0.23
Nodes (38): calculateShiftExpected(), generateInvoiceNo(), validateCartStock(), addExpense(), adjustIngredientStock(), adjustStock(), applyIngredientRestock(), applyIngredientWasteOrOpname() (+30 more)

### Community 4 - "Dashboard & Interactive SVG Charts"
Cohesion: 0.14
Nodes (32): updateNavStockBadge(), buildMonotonePath(), buildTopRoundedBarPath(), CHART_TOKEN_VARS, createAreaChart(), focusIndex(), createBarChart(), focusBar() (+24 more)

### Community 5 - "App Shell, Routing & Theme"
Cohesion: 0.16
Nodes (28): applyTheme(), boot(), buildAccentUnderlineSvg(), buildBrandMark(), enterApp(), getInitials(), getPageMeta(), navigate() (+20 more)

### Community 6 - "Excel & PDF Report Exports"
Cohesion: 0.18
Nodes (31): buildExcelWorkbookXml(), buildExpenseExcelXml(), buildExpensePrintSheet(), buildExpensesSheetBody(), buildFormalReportSheet(), buildReportPrintSheet(), buildWorkbookStyles(), escapeXml() (+23 more)

### Community 7 - "Store Settings, Printer & Backup"
Cohesion: 0.21
Nodes (27): getUser(), exportBackup(), mountPengaturan(), buildBackupSection(), buildPasswordTools(), buildPrinterSection(), buildStoreSection(), buildUsersSection() (+19 more)

### Community 8 - "Package & Capacitor Manifest"
Cohesion: 0.11
Nodes (21): dependencies, @capacitor/android@^7.0.0, @capacitor/app@^7.0.0, @capacitor/core@^7.0.0, description, devDependencies, @capacitor/cli@^7.0.0, name (+13 more)

### Community 9 - "Design System, Anti-Slop & Roadmap"
Cohesion: 0.13
Nodes (18): Anti-Slop Audit #001 (Dark Mode & 60-30-10), Anti-Slop Follow-up #001 (6/6 Resolved), UMAMI Rice Bowl POS Design System (60-30-10), Apps Script Backend (apps-script/Code.gs), Automated Owner Alerts (Gmail / Telegram), Outbox Auto-Sync Batch (www/js/sync.js), Fase 1: Pondasi & Core Offline, Fase 2: Operasional Toko & Resto (+10 more)

### Community 10 - "Cashier Cart & Stock Validation"
Cohesion: 0.23
Nodes (20): calculateCart(), validateCartChange(), validateEntireCart(), mountKasir(), addToCart(), changeQty(), getCartQty(), getOrderMeta() (+12 more)

### Community 11 - "Sales Reports & Analytics"
Cohesion: 0.29
Nodes (14): calculateReport(), getShifts(), buildDailySvgChart(), formatShortDateID(), formatSummaryPeriodLabel(), getStartDateForPeriod(), isDrinkCategory(), mountLaporan() (+6 more)

### Community 13 - "Business & Recipe Calculations"
Cohesion: 0.24
Nodes (11): calculateDashboard(), calculateIngredientHealth(), calculateProductPortions(), calculateRecipeCost(), isDrinkCategory(), KASIR_MAX_DISC_PCT, KASIR_MAX_DISC_RP, PPN_RATE (+3 more)

### Community 14 - "Vercel Hosting Configuration"
Cohesion: 0.25
Nodes (7): buildCommand, framework, headers, installCommand, outputDirectory, rewrites, $schema

## Knowledge Gaps
- **7 isolated node(s):** `Automated Owner Alerts (Gmail / Telegram)`, `Fase 2: Operasional Toko & Resto`, `Fase 4: Security Hardening & APK/AAB Release`, `POS Shopping Cart App Icon (favicon.svg)`, `UMAMI Rice Bowl POS Design System (60-30-10)` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 93 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `formatRupiah()` connect `UI Helpers, Checkout & Expenses` to `BOM Inventory & Raw Materials`, `Core Unit Tests`, `Dashboard & Interactive SVG Charts`, `Excel & PDF Report Exports`, `Store Settings, Printer & Backup`, `Cashier Cart & Stock Validation`, `Sales Reports & Analytics`?**
  _High betweenness centrality (0.078) - this node is a cross-community bridge._
- **What connects `Automated Owner Alerts (Gmail / Telegram)`, `Fase 2: Operasional Toko & Resto`, `Fase 4: Security Hardening & APK/AAB Release` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `BOM Inventory & Raw Materials` be split into smaller, more focused modules?**
  _Cohesion score 0.1422077922077922 - nodes in this community are weakly interconnected._
- **Why does `boot()` connect `App Shell, Routing & Theme` to `Design System, Anti-Slop & Roadmap`, `IndexedDB Storage & Shift Math`, `UI Helpers, Checkout & Expenses`, `Store Settings, Printer & Backup`?**
  _High betweenness centrality (0.074) - this node is a cross-community bridge._
- **Should `UI Helpers, Checkout & Expenses` be split into smaller, more focused modules?**
  _Cohesion score 0.14396135265700483 - nodes in this community are weakly interconnected._
- **Why does `ES Module Entry (./js/app.js)` connect `Design System, Anti-Slop & Roadmap` to `App Shell, Routing & Theme`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._
- **Should `Core Unit Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.045454545454545456 - nodes in this community are weakly interconnected._