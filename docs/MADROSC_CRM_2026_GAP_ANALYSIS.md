# Madrosc CRM — 2026 Architectural Audit, Competitive Benchmark & Upgrade Blueprint

**Audit Date:** 29 December 2026 · **Mode:** Strictly Read-Only Codebase Audit & 2026 Market Benchmark  
**Target Repo:** `Madrosc02/Madrosc-CRM` (`main`) · **Business Model:** Chandigarh-based Monopoly PCD Pharma Franchise (Inside Sales via Phone, WhatsApp & Email)  
**Authoritative Boundary:** Marg ERP remains the single source of truth for GST invoicing, e-way bills, and statutory accounting. Madrosc CRM governs commercial intelligence, acquisition pipelines, partner lifecycle, Proforma Quotes (`Rate` & `MRP` only), Marg reconciliation, activity governance, and the isolated Super-Admin Purchase Vault.

> [!NOTE]
> **Plain-English Executive Summary:** Madrosc CRM is already far more specialized for an Indian inside-sales PCD pharma business than off-the-shelf CRMs (Zoho, HubSpot, LeadSquared, TradeONE). Roughly **40% of generic "2026 CRM gap lists" suggest rebuilding things Madrosc has already built** (such as `Ctrl+K` command bars, browser voice dictation, batch expiry ingestion, and party churn scoring). The highest-ROI wins now come from **fixing 4 real architectural bottlenecks** (IndiaMART/TradeIndia ingestion blocked by Meta HMAC, silent `1,000`-row query caps, flat `<=50` stock reorder thresholds, and advisory-only credit warnings) and upgrading existing modules rather than adding bloat.

---

## 0. Deep Codebase Inventory & Verification Against Live Files

### A. Live Module & Route Map

| Workspace | Route(s) & Entry Component | Core Capabilities Verified in Repo | Maturity |
| :--- | :--- | :--- | :--- |
| **Partner CRM** | `/dashboard` (`src/components/Dashboard.tsx`) | Executive cockpit, silent churn (`isSilentChurnRisk`, `avgReorderCycleDays`), receivables aging buckets, DL 20B/21B alerts, team pulse, governance persistence (`dashboardGovernanceApi.ts`) | **Enterprise-Grade** *(large monolith `~170 KB`)* |
| **Partner Analytics** | `/analytics` (`src/components/analytics/AnalyticsPage.tsx`) | DSO days, `ChurnRiskDashboard`, `ReorderCycleDriftRadar`, `PortfolioExpiryPushPulse`, period comparisons | **Solid** |
| **Partner Call Mode** | `/call-mode` (`src/components/CallMode.tsx` + `CallModeRightColumn.tsx`) | Stopwatch, browser voice `Dictate` (`en-IN`), AI remark polish, payment promise extraction, `PaymentProofModal`, `BiltyUploadModal`, client SKU velocity (`client_product_intelligence`), quick quotes | **Enterprise-Grade** |
| **Partner Lifecycle & Ledger** | `/clients`, `/ledger/:clientId` (`ClientsPage.tsx`, `PartyLedgerPage.tsx`), `/reports`, `/products` | Master partner directory, Marg-final vs. provisional PI ledger rows, bilty/LR attachments, DL 20B/21B compliance, Product Catalog (`Rate` & `MRP` only for reps; gated cost toggle for Super Admin) | **Enterprise-Grade** |
| **Marg Authority Sync** | `/marg-sync` (`src/pages/MargDailySyncPage.tsx`) | `SALE_REGISTER`, `ITEM_SALES`, `RECEIPT_REGISTER`, `STOCK_AND_BATCH` (`product_batches` + `nearest_expiry_date` + `10+2`/`10+3` expiry schemes), Phase 11E date-window soft-supersede, provisional PI clearing & 1-click rollback (`marg_sync_batches`) | **Enterprise-Grade** |
| **Dual-Workspace Proforma Engine** | `/proforma` (`workspaceMode="partner_crm"`) & `/leads/proforma` (`workspaceMode="acquisition"`) in `src/pages/PartnerProformaPage.tsx` | Workspace-strict `PI-` vs `LPI-` numbering, 4-mode Marg keyboard engine (`useMargProformaKeyboard.ts`), F3 schemes, F5 reverse net rate, `Convert PI to Sale` & `Lead Onboarding` atomic RPCs, server-side margin floor guardrails (`proformaGuardrailApi.ts`), advisory credit/DL checks | **Enterprise-Grade** *(needs Proforma Traffic-Light enforcement & modular split from `~194 KB`)* |
| **Purchase Vault (Trade-Secret Isolated)** | `/purchase`, `/purchase/vendors` (`PurchasePage.tsx`, `PurchaseVendorsPage.tsx`) | `PurchaseRoute` + RLS firewall, PO lifecycle & 60-day tracker, manufacturer approvals finder, `department_contacts`, GRN product cost sync, basic `Marg Low-Stock Reorder Queue` (`<=50` boxes) | **Solid** *(reorder logic needs velocity runway)* |
| **Growth & Acquisition** | `/leads/dashboard`, `/leads/call-mode`, `/leads/pipeline`, `/leads/sequences`, `/leads/territory`, `/leads/samples`, `/leads/vault`, `/leads/catalog`, `/leads/analytics` | Strict `new_uncalled` vs `scheduled` queues, Dead Leads Vault + explicit Reactivation gate, atomic Executive Lead Transfer + IST audit trail, controlled Dead taxonomy + `7x` streak detection, Smart Lead Sources + Excel dropdowns, 785-district monopoly conflict engine, DPDP opt-out protection, Sample & Collateral tracking | **Enterprise-Grade** *(AI `AcquisitionCallModePage` ~159 KB)* |
| **Super Admin Lead Intelligence** | `/leads/intelligence` (`SuperAdminLeadIntelligencePage.tsx`) | Locked to `mirmehrajahmad31@gmail.com`; server-side RPC (`get_super_admin_lead_intelligence`), exec/source ROAS, First-Bill bridge, `7x` unanswered streaks, dead-lead autopsy, vacant district demand, Gemini `AI Funnel Brief` | **Enterprise-Grade** |
| **Activity Governance & Tasks** | `/activity`, `/leads/activity`, `/tasks`, `/leads/tasks` | Immutable `crm_activity_events` telemetry ledger, IST work-window scoring, anti-gaming flags (`speed-click` / dwell checks), coaching logs, smart callback alarms (`GlobalNotificationCenter`) | **Enterprise-Grade** |
| **Supabase Edge Functions (`5`)** | `supabase/functions/*` | `ai-remark-parser` (Gemini server proxy for polish, chat, EOD/funnel briefs), `meta-lead-webhook` (Meta HMAC webhook + dedupe + round-robin), `crm-doc-parser` (GST invoice / payment screenshot / bilty OCR via Gemini 2.5 Flash + regex fallback), `area-pulse-connector` (weather/news cache), `admin-set-password` | **Solid** *(Meta webhook blocks IndiaMART/TradeIndia)* |

### B. Reality Check on "Already Built vs. Partially Built" Features
- **Global `Ctrl+K` Search:** Already implemented in both [`CommandPalette.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/command/CommandPalette.tsx) and [`GrowthCommandBar.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/leads/GrowthCommandBar.tsx) using `cmdk`. Missing only unified cross-entity indexing (Products, Salts, `PI-`/`LPI-` numbers, Invoices via PostgreSQL `pg_trgm`).
- **Voice-to-Remark (`Dictate`):** Already implemented in [`CallModeRightColumn.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/call-mode/CallModeRightColumn.tsx) and [`AcquisitionCallModePage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/leads/AcquisitionCallModePage.tsx) using browser `SpeechRecognition` (`en-IN`). Missing reliable Hinglish + molecule accuracy in non-Chromium browsers (Gemini Audio fallback).
- **DL 20B/21B & Credit Warnings:** Already flagged on [`Dashboard.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/Dashboard.tsx) and [`PartnerProformaPage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/PartnerProformaPage.tsx), **but advisory-only** (not a blocking gate incorporating overdue aging and broken payment commitments).
- **Churn & Stock Reorder:** Already built at party revenue level (`ChurnRiskDashboard`, `ReorderCycleDriftRadar`) and flat inventory (`stockQty <= 50` in `ProformaPosTab.tsx`). Missing **SKU-level reorder cadence**, **"Twin-Partner" basket gaps**, and **Days-of-Stock runway (`<=65 days`)**.

---

## 1. Where Madrosc CRM Is Already Ahead of 2026 Commercial CRMs

Benchmarking against **HubSpot Sales Hub**, **Salesforce Life Sciences Cloud (Agentforce)**, **Creatio**, **LeadSquared**, **Zoho CRM**, **Erino**, **FlowZo**, **TradeONE CRM**, and **Solvix Pharma CRM**:

1. **Keyboard-First Marg ERP Proforma Velocity:** Generic B2B CRMs require multi-click quote builders. Madrosc’s 4-mode keyboard engine (`useMargProformaKeyboard.ts` — initials-to-Item-Master, `Enter`/`Esc` matrix nav, `F3` scheme qty, `F5` reverse tax-inclusive rate, `Rate` & `MRP` isolation) matches desktop pharma billing speed directly in the browser.
2. **Deep PCD Monopoly & District Governance:** Neither Zoho, HubSpot, nor LeadSquared natively enforce 785-district Indian state/district canonicalization, 72-hour soft reservations, live duplicate-phone + GSTIN dedupe, or cross-check waiting acquisition leads against existing monopoly agreements.
3. **True Trade-Secret Isolation (`Purchase Vault` Firewall):** Standard CRMs lack a native inside-sales firewall separating manufacturer identity, purchase approvals, landing costs, and server-side floor-margin guardrails (`SECURITY DEFINER` RPCs) from rep views (`Rate` & `MRP` only).
4. **Anti-Gaming Activity Command Center:** Unlike simple dial counters in generic sales CRMs, Madrosc’s immutable `crm_activity_events` ledger flags speed-click bursts, tracks card dwell seconds, scores IST work windows, and isolates Dead/Lost leads strictly from calling queues and screen alarms.
5. **Non-Destructive Marg ERP Authority Engine:** Phase 11E (`marg_sync_batches`) treats Marg ERP as the final financial arbiter with date-window soft-superseding and 1-click rollback—preventing double-counting between CRM provisional conversions and GST bills without touching ERP accounting.

---

## 2. Critical Capability Gaps (2026 Benchmarks vs. Madrosc CRM)

### A. Lead Capture & Speed-to-Lead
- **2026 Best-in-Class (Erino, LeadSquared, FlowZo):** Native out-of-the-box scheduled pullers & webhooks for **IndiaMART CRM API v2**, **TradeIndia API**, **JustDial**, **PharmaHopers**, and website forms with instant SLA assignment.
- **Madrosc Gap:** [`supabase/functions/meta-lead-webhook/index.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/supabase/functions/meta-lead-webhook/index.ts) requires Meta’s `x-hub-signature-256` HMAC header (`META_APP_SECRET`) on every `POST`, returning HTTP `401` to non-Meta sources—and IndiaMART/TradeIndia require **scheduled GET polling**, not push webhooks.

### B. Communication & Omnichannel
- **2026 Best-in-Class (FlowZo, Erino, Zoho WABA, Solvix):** Company-owned **Official WhatsApp Business Cloud API** shared team inbox embedded inside lead/partner timelines, automated instant welcome + rate-list PDFs, WhatsApp Flows capture, and automatic logging even if a rep leaves.
- **Madrosc Gap:** Currently uses click-to-open `wa.me` links (`buildWhatsAppUrl`) from personal/desktop WhatsApp Web. Madrosc loses inbound reply threads, cannot enforce company chat retention when reps turn over, and relies on manual message logs. *(Note: Avoid unofficial WhatsApp Web scrapers due to Meta ban risk.)*
- **Voice Capture & Call Intelligence (HubSpot Conversation Intelligence):** Browser `SpeechRecognition` (`Dictate`) misses Hinglish molecule names on non-Chromium browsers; upgrading to **`MediaRecorder` → Gemini multimodal audio transcription** closes this gap cleanly.

### C. Order-to-Cash & Fulfillment Lifecycle
- **2026 Best-in-Class (TradeONE CRM, Solvix):** End-to-end post-bill status tracking (`Order Confirmed -> Packed -> LR / Bilty Dispatched -> Delivered`) and structured **Breakage / Short-Expiry / Credit-Note Claims Registry**.
- **Madrosc Gap:** Currently captures PDF bilties and LR numbers (`BiltyUploadModal`) on remarks/invoices, and tracks Sample Kit AWBs (`SampleTrackerPage`), **but** lacks post-Marg invoice delivery milestones and a structured partner breakage/expiry claims log.

### D. Predictive AI & Working-Capital Intelligence
- **2026 Best-in-Class (Creatio, Salesforce Agentforce, HubSpot Predictive Scoring):** Automated SKU-level next-best-action triggers directly in rep workflows rather than passive dashboards.
- **Madrosc Gaps:**
  1. **Proforma Credit Traffic Light:** [`PartnerProformaPage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/PartnerProformaPage.tsx) shows passive credit alerts without blocking Amber/Red overdue + broken `payment_commitments` accounts or checking Marg upload freshness (`>48h`).
  2. **Days-of-Stock Runway (`PurchasePage` / `ProformaPosTab`):** Uses a flat `stockQty <= 50` filter instead of `Closing Stock / Avg Daily Sales <= 65 days` (aligned to 45–60 day WHO-GMP manufacturing & artwork lead times).
  3. **Near-Expiry Batch → Top Buyer Auto-Matcher:** `product_batches` captures expiry dates on upload (`STOCK_AND_BATCH`), but does not push *"Batch X enters 9-month zone — top 5 buyers of this salt"* cards straight into Partner Call Mode.
  4. **SKU-Level Cadence & Twin-Partner Basket Gaps:** Churn is computed at total monthly party revenue level, missing per-molecule reorder drift and peer-partner cross-sell gaps (`Twin Partners`).
  5. **Stockout / Lost-Order Rupee Attribution:** Missed demand due to zero-stock or rate gaps currently dies in free-text call remarks rather than quantifying monthly ₹ revenue lost per SKU.

### E. Compliance & Partner Governance
- **2026 Best-in-Class (Salesforce RCM, TradeONE):** Automated expiry compliance gates and promotional/sample accountability aligned with UCPMP expectations.
- **Madrosc Gap:** DL 20B/21B expiry banners exist, plus Lead `SampleTrackerPage`, **but** promotional visual aids/gifts sent to active Partner CRM franchisees and hard pre-PI compliance holds for expired Drug Licenses need unified enforcement. Also missing a **"Monopoly Seat-Warmer"** benchmark (prime district monopolists billing `<25%` of district tier potential while inbound leads sit waiting in the same district).

### F. Partner Self-Service & Mobile Experience
- **2026 Best-in-Class (TradeONE Stockist App):** B2B partner self-service PWA for viewing live available stock (`Rate` & `MRP` only), downloading GST bills/bilties/COAs, viewing FY gift slab progress, and submitting repeat draft orders.
- **Madrosc Gap:** Strictly internal CRM today; zero external partner login/portal layer exists yet. Mobile/tablet usability is supported responsively in newer layouts, though dense desktop tables (`PartnerProformaPage`, `PurchasePage`, `SuperAdminLeadIntelligencePage`) remain optimized for `>=1280px` laptops.

---

## 3. Technical & Architecture Debt Found in Repo Inspection

| Severity | Finding | Exact File Path(s) | Operational Risk |
| :--- | :--- | :--- | :--- |
| **High** | **Meta-Only HMAC Auth Rejects Non-Meta Portals** | [`supabase/functions/meta-lead-webhook/index.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/supabase/functions/meta-lead-webhook/index.ts#L129-L141) | Despite comments mentioning IndiaMART/TradeIndia/PharmaHopers, `POST` rejects any caller without Meta `x-hub-signature-256` (`401`), and pull-API portals require scheduled cron polling. |
| **High** | **Unbounded `.select()` & `.limit(2000)` PostgREST Truncation** | [`src/services/dashboardGovernanceApi.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/services/dashboardGovernanceApi.ts#L434-L446), [`src/services/leadsApi.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/services/leadsApi.ts#L950-L963), [`src/services/api.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/services/api.ts#L1530-L1535) | Dashboard Ops Pulse queries `leads`, `lead_proformas`, and `crm_activity_events` (`.limit(2000)` silently capped at Supabase's `1000` default max-rows); `fetchLeadProformasFromDb`, `fetchAcquisitionTasksFromDb`, `payment_commitments` also lack `.range()` chunking. |
| **High** | **Naive `<= 50` Stock Reorder Rule** | [`src/components/purchase/ProformaPosTab.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/purchase/ProformaPosTab.tsx#L941-L965) | Treats 50 boxes identically for a slow cream and a fast 2,000-box/mo cefixime SKU, masking true stockouts inside 60-day WHO-GMP manufacturing windows. |
| **Medium** | **Heavy Browser RAM Startup Fetch (`useCrmData` + `fetchAllPaginated`)** | [`src/hooks/useCrmData.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/hooks/useCrmData.ts), [`src/services/api.ts`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/services/api.ts#L218-L250) | Pulls entire non-superseded `invoices`, `invoice_line_items`, `payments`, `sales`, and `customers` into client memory on boot; works today, degrades as multi-year Marg history scales. Needs nightly PostgreSQL materialized summaries/RPCs. |
| **Medium** | **Giant UI Monoliths & Strict `tsc --noEmit` Drift** | [`src/pages/PartnerProformaPage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/PartnerProformaPage.tsx) (`193 KB`), [`src/components/Dashboard.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/Dashboard.tsx) (`170 KB`), [`src/pages/leads/AcquisitionCallModePage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/leads/AcquisitionCallModePage.tsx) (`159 KB`), [`src/pages/PurchasePage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/PurchasePage.tsx) (`112 KB`) | Vite builds cleanly locally/Cloudflare, while `tsc --noEmit` reports pre-existing type mismatches across older files (`CustomerTable.tsx`, `AuditLogsTab.tsx`, `Dashboard.tsx`, `MargDailySyncPage.tsx`, `CollateralShareViewerPage.tsx`, `LeadToPartnerOnboardingModal.tsx`, `LeadsContext.tsx`, `leadQueueRules.ts`). |
| **Medium** | **Legacy Uncast SQL Enum Checks** | [`supabase/migrations/phase2_leads_engine.sql`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/supabase/migrations/phase2_leads_engine.sql#L1457), [`supabase/migrations/phase2_workspace_isolation.sql`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/supabase/migrations/phase2_workspace_isolation.sql#L368) | Direct `ur.role = 'admin'` without `::text` in older policies (Phase 11+ migrations correctly use `::text` / `to_jsonb(ur)`). |
| **Low** | **Orphaned / Dead Legacy Files** | [`src/pages/leads/ProformaGeneratorPage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/leads/ProformaGeneratorPage.tsx) (`72.9 KB`), [`src/app/analytics/page.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/app/analytics/page.tsx) | Unimported legacy Next.js/pre-unification pages still sitting in repo; `ProformaGeneratorPage.tsx` still triggers type errors during full `tsc`. |

---

## 4. Top 10 High-ROI Upgrades Matrix

*(Synthesized across Gemini’s suggestions + 2026 CRM benchmarks + audited Madrosc repo realities — strictly respecting `Rate` & `MRP` rules and Trade-Secret Isolation.)*

| # | Feature | Business Impact (₹ / Time Saved) | Build Complexity | External API / Cost Needed? | Recommended Phase |
| :---: | :--- | :--- | :---: | :--- | :---: |
| **1** | **Proforma Credit Traffic Light + Promise Score** *(14d Shadow Mode + 48h Marg freshness guard)* | **Very High ₹ Saved** — stops shipping PIs to chronic >45–60d defaulters & broken payment commitments | Medium *(RPC + Proforma gate)* | **None** (`$0`) | **Phase 12A** |
| **2** | **Days-of-Stock Runway (`<=65d`) + Near-Expiry Batch → Top Buyer Matcher** | **Very High ₹ Rescued** — prevents zero-stock losses (60d mfg lead time) & liquidates <9–12m batches | Medium *(PostgreSQL view + Call Mode card)* | **None** (`$0`, uses existing `STOCK_AND_BATCH`) | **Phase 12A** |
| **3** | **Multi-Portal Lead Poller (IndiaMART / TradeIndia / Website) + Pagination & `tsc` Hardening** | **High Conversion Lift** — plugs missing portal leads currently rejected `401` by `meta-lead-webhook`, stops `1000`-row silent caps | Medium *(Edge Function cron + `.range()`)* | Portal API keys included in existing IndiaMART / TradeIndia plans (`$0` CRM add-on) | **Phase 12A** |
| **4** | **Twin-Partner Wallet-Share & SKU-Level Cadence Churn** | **High Revenue Lift (+15–25% AOV)** — pushes 3 missing peer-basket SKUs directly inside Partner Call Mode | Medium *(SQL basket comparison RPC)* | **None** (`$0`) | **Phase 12B** |
| **5** | **Monopoly "Seat-Warmer" Audit** *(Billing Yield % vs Waiting Inbound Leads)* | **High Territory ROI** — spots lazy monopoly holders (`<25%` tier potential) right next to fresh waiting leads in same district | Low–Medium *(District tier benchmarks + view)* | **None** (`$0`) | **Phase 12B** |
| **6** | **1-Click Stockout / Lost-Order Attribution** + **Invoice Dispatch & Expiry-Claim Ticket Log** | **Medium–High ₹ Clarity** — measures exact ₹ lost to out-of-stock/rate gaps & resolves "parcel/claim status" in 2s | Low–Medium *(Additive tables + Ledger/Call Mode tabs)* | **None** (`$0`) | **Phase 12B** |
| **7** | **Unified `Ctrl+K` (`pg_trgm` Fuzzy Search) + Hinglish Gemini Audio Dictation Upgrade** | **Medium Time Saved (~15–20 mins/rep/day)** — upgrades existing `CommandPalette` & `Dictate` across all browsers | Low–Medium | Uses existing `GEMINI_API_KEY` (`ai-remark-parser`) | **Phase 12B** |
| **8** | **Official WhatsApp Business Cloud API Shared Inbox + Auto-Templates** | **Very High Moat** — company-owned WhatsApp history, auto rate lists/bilties/payment receipts, zero rep walkout data loss | High *(Meta WABA webhook + Inbox UI + opt-out rules)* | **Yes** — Meta Cloud API / BSP per-conversation fees | **Phase 13** |
| **9** | **Super-Admin Net-Realization & Scheme Leakage Ledger** *(Owner-Only `SECURITY DEFINER`)* | **High Margin Protection** — exposes net rupee profit after `10+2` schemes, freight absorbed, gift slabs & credit days | Medium *(Strict server-side Super-Admin RPC)* | **None** (`$0`) | **Phase 13** |
| **10** | **8:45 AM SQL + On-Demand AI CEO Exception Brief** *(+ Later Partner Read-Only Portal PWA)* | **Medium Owner Leverage** — zero-click exception summary across Cash, Stock, Expiry, Monopoly & Rep Flags | Low *(SQL digest + existing AI drawer)* / High *(if external Portal added)* | Optional (`$0` SQL digest; minimal Gemini on click) | **Phase 13+** |

---

## 5. What NOT to Build (Anti-Bloat Guardrails)

1. **Do NOT build GST Invoicing, E-Way Bills, Ledger Posting, or Statutory Accounting:** Marg ERP remains the final system of record (`Phase 11E` authoritative supersede preserves this boundary cleanly).
2. **Do NOT build Field-MR GPS Check-Ins, Live Route Tracking, Daily Tour Plans, or TA/DA Expense Claims:** Built for field pharma forces (TradeONE SFA / Veeva), pure distraction for Madrosc’s Chandigarh inside-sales desk.
3. **Do NOT use Unofficial WhatsApp Web Scrapers / Chrome Bots:** High probability of getting the main Madrosc business number permanently banned by Meta. Use `wa.me` handoff until Official Meta WhatsApp Cloud API is ready.
4. **Do NOT rebuild Features Already Shipped:** Do not build a second `Ctrl+K` command modal, a second voice-dictation UI, or a second Proforma builder; upgrade existing components and archive orphaned [`ProformaGeneratorPage.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/pages/leads/ProformaGeneratorPage.tsx) & [`src/app/analytics/page.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/app/analytics/page.tsx).
5. **Do NOT expose Cost/Purchase Rate Calculations Inside Frontend Hooks:** Any Net-Realization or Stock-Runway query touching `purchase_orders`, `purchase_cost`, or `manufacturer_approvals` MUST compute server-side in `SECURITY DEFINER` SQL restricted strictly to Super Admin.
6. **Do NOT build Corporate Visual HTML Email Drip Studios:** Indian PCD buyers convert over phone calls, WhatsApp PDFs, and rapid sample/rate turnaround—not bulk HTML newsletters.

---

## 6. Recommended Next 3 Build Phases

### Phase 12A — Working Capital Defense & Architecture Hardening *(Zero External API Cost)*
- **Proforma Credit Traffic Light:** Score Partner DSO, overdue `>30/60d` aging, and broken `payment_commitments`; launch in **14-day Shadow Logging Mode** with a **48-hour Marg Sync Freshness Guard** before enabling soft/hard Owner approval locks inside `PartnerProformaPage`.
- **Days-of-Stock Runway & Expiry Rescue:** Replace hardcoded `stockQty <= 50` in [`ProformaPosTab.tsx`](file:///c:/Users/MIR%20MEHRAJ/OneDrive/Desktop/My%20CRM/src/components/purchase/ProformaPosTab.tsx) with 60-day sales-velocity runway (`<=65 days` WHO-GMP reorder trigger), and match `<9–12 month` batches in `product_batches` directly to top buyers of that salt inside Partner Call Mode.
- **Tech Debt Closure:** Fix unbounded `.select()` / `.limit(2000)` queries (`dashboardGovernanceApi.ts`, `leadsApi.ts`, `api.ts`), build clean IndiaMART/TradeIndia/Website portal ingestion separate from Meta HMAC (`meta-lead-webhook`), and remove orphaned files (`ProformaGeneratorPage.tsx`, `src/app/analytics/page.tsx`).

### Phase 12B — Zero-Ad-Spend Growth & Fulfillment Clarity *(Zero Extra Subscription)*
- **Twin-Partner Wallet-Share & SKU-Level Reorder Alerts:** Push 3 peer-recommended SKUs + missed molecule cadence alerts directly into Partner Call Mode.
- **Monopoly Seat-Warmer Radar:** Compare 3-month partner billing against district tier benchmarks and surface waiting acquisition leads in under-performing monopoly districts.
- **Lightweight Order Fulfillment + Claims + Loss Attribution:** Add invoice dispatch state (`Marg Billed -> LR Uploaded -> Delivered`), breakage/expiry credit-note claim tickets, 1-click Stockout/Lost-Order tagging (`Rate` / `MRP` only), unified `Ctrl+K` (`pg_trgm`) search across both workspaces, and Hinglish Gemini audio fallback inside `Dictate`.

### Phase 13 — Omnichannel Moat & Owner Intelligence *(Requires Meta WABA Setup)*
- **Official WhatsApp Business Cloud API Integration:** Shared company-owned inbox in Partner & Acquisition Call Modes, automated template triggers (instant segment rate list on new lead, bilty LR dispatch alert, payment confirmation), strict DPDP opt-out handling.
- **Super-Admin Net-Realization Ledger (`SECURITY DEFINER`) & Exception Digest:** True partner/executive rupee contribution (scheme dilution + freight + credit days + gift accruals) surfaced cleanly in an owner-only exception brief.
- **Optional Future Extension (`Phase 14`):** Read-only B2B Partner Self-Service Portal PWA (live stock availability with `Rate` & `MRP` only, Marg bill/bilty/COA downloads, gift-slab progress, and draft order submission directly into CRM Proforma Register).
