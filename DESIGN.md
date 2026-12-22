# UMAMI Rice Bowl POS — Design System

Dial: `ENERGY 2 / RHYTHM 2 / MOTION 1`
Mode: `Operate` (F&B Offline-First Cashier & Inventory App)

## 60 · 30 · 10 Color Architecture

### Light Mode
- **60% Base Neutral:** Warm Ivory Canvas `#FAF7F2`, subtle `#F2ECE2`, hover `#EAE2D6`. Keeps long kitchen/counter shifts bright and calm without sterile blue-white glare.
- **30% Surface & Ink:** Crisp Card `#FFFFFF`, borders `#E8E0D5`, Espresso ink `#231A16`, muted `#6E6259`, grounded by signature Espresso navigation rail `#231A16`.
- **10% Brand Accent:** Dragon Crimson `#B00020` (hover `#8E001A`) reserved strictly for primary CTAs, active nav states, focus rings, and key totals.

### Dark Mode (Obsidian Neutral + UMAMI Crimson)
- **60% Base Neutral (Low-Glare Obsidian):** Canvas `#0D0F13`, sidebar rail `#111318`, subtle fields `#1B1F28`, hover `#242934`. Pure neutral obsidian charcoal eliminates muddy brownish casts.
- **30% Elevated Surface & High-Contrast Ink:** Cards & modals `#151820`, hairline borders `#2A313E`, strong borders `#3A4354`, primary ink `#F4F4F6` (`16.15:1` on surface), muted `#9CA3AF` (`6.99:1` on surface).
- **10% Deliberate Brand Accent:** UMAMI Crimson `#D11938` (`5.37:1` with white ink, hover `#E12545`), readable rose links/accents `#FB7185` (`6.59:1`), soft crimson highlight `rgba(209, 25, 56, 0.16)`. Never flooded across background blobs.

### Semantics & Elevation
- **Semantic Accents:** Success Emerald `#16795A` / `#34D399`, Warning Amber `#A15C07` / `#FBBF24`, Danger Crimson `#B81239` / `#FB7185`.
- **Typography:** Offline self-hosted `Plus Jakarta Sans` with `tabular-nums` (`.num`) for all prices, quantities, and shift totals.
- **Elevation:** Prefer `1px` crisp hairline borders over heavy dark drop shadows; reserve shadows solely for floating modals, toasts, and primary CTA lift.
