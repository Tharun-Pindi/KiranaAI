# KiranaAI – Implementation Plan

**Version:** 1.1  
**Date:** 17 November 2026  
**Authority:** `prd.md`  
**Status:** Technical implementation plan

---

## 1. Overview & Goals

KiranaAI is an AI-powered inventory and business management system for small retail shops.

This implementation plan translates the authoritative `prd.md` into a practical development approach.

### Objectives

- Build a complete, production-minded full-stack application.
- Implement secure authentication and multi-shop data isolation.
- Support product, inventory, supplier, purchase and sales management.
- Provide accurate stock tracking and FEFO batch allocation.
- Implement analytics, demand forecasting and reorder suggestions.
- Integrate Google Gemini through a secure backend AI service.
- Build a responsive, premium light-themed user interface.
- Include automated tests, documentation and deployment readiness.

### Governing principles

1. `prd.md` is the single source of truth.
2. Do not remove or weaken PRD requirements.
3. Do not introduce TypeScript without explicit approval.
4. Do not introduce unnecessary dependencies.
5. Core business functionality must work even if the AI provider is unavailable.
6. All shop-scoped operations must enforce authorization.
7. Inventory-changing operations must be transactionally safe.
8. Implement and verify features incrementally.

---

## 2. High-Level Architecture

### Architecture

```text
React Frontend (Vite)
        |
        | HTTPS / REST API
        v
Node.js + Express Backend
        |
        +---- Supabase Auth
        |
        +---- Authorization & Validation
        |
        +---- Business Services
        |       |
        |       +---- Products
        |       +---- Inventory
        |       +---- Purchases
        |       +---- Sales
        |       +---- Analytics
        |       +---- Forecasting
        |       +---- AI Assistant
        |
        v
Supabase PostgreSQL
        |
        +---- Tables
        +---- Constraints
        +---- Indexes
        +---- RLS Policies
        +---- Transactional Database Functions
```

### Frontend

- React 18
- JavaScript ES6+
- Vite
- Tailwind CSS
- React Router
- Recharts
- Fetch API or Axios

### Backend

- Node.js 18+
- Express 4
- JavaScript ES6+
- Zod validation
- Supabase JavaScript client

### Database and authentication

- Supabase PostgreSQL
- Supabase Auth
- PostgreSQL Row Level Security
- Database functions for atomic business operations

### AI

- Google Gemini API
- Server-side integration only
- Controlled tool/function calling
- Provider-independent service structure where practical

### Testing

- Vitest
- React Testing Library
- Supertest

---

## 3. Folder Structure & Project Layout

### Existing project structure

The current workspace is:

```text
Kirana AI/
├── .git/
├── .env.example
├── .gitignore
├── IMPLEMENTATION_PLAN.md
├── package.json
├── prd.md
├── README.md
├── client/
│   ├── package.json
│   └── server/
│       └── package.json
├── server/
│   └── package.json
└── supabase/
    └── migrations/
        └── .gitkeep
```

This is the existing baseline. Preserve it.

### Important structural investigation

There are two server-related locations:

- Root `server/`
- Nested `client/server/`

Before implementing backend files, inspect `client/server/` and its `package.json` to establish whether it is intentional, accidental, or contains existing work.

Do not delete, move, rename, overwrite or merge either directory without inspecting its contents and obtaining a clear reason.

The intended architecture is a separate React client and Express server. Any structural correction must preserve existing work and be explicitly justified.

### Intended logical architecture

```text
Kirana AI/
├── client/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── validators/
│   │   ├── utils/
│   │   ├── ai/
│   │   ├── app.js
│   │   └── server.js
│   └── package.json
│
├── supabase/
│   └── migrations/
│
├── .env.example
├── .gitignore
├── package.json
├── README.md
├── prd.md
└── IMPLEMENTATION_PLAN.md
```

This is a target logical structure, not permission to replace the existing workspace structure blindly.

---

## 4. Database Design & Migrations

Use Supabase PostgreSQL as the primary database.

### Core tables

| Table | Purpose |
|---|---|
| profiles | User profile information |
| shops | Shop records |
| shop_members | User-to-shop membership and role |
| categories | Product categories |
| products | Product master data |
| suppliers | Supplier information |
| product_batches | Batch-level inventory and expiry |
| purchases | Purchase records |
| purchase_items | Purchased product details |
| sales | Sales transactions |
| sale_items | Sold product details |
| stock_movements | Inventory movement audit trail |
| forecasts | Demand forecasting results |
| ai_insights | AI-generated business insights |
| notifications | User notifications |

Additional tables may be introduced when justified by a concrete PRD requirement.

### Database design requirements

- Use UUID primary keys where appropriate.
- Use foreign keys and appropriate deletion rules.
- Use `numeric` types for monetary values, not floating-point types.
- Add indexes for frequently queried columns.
- Add `created_at` and `updated_at` where appropriate.
- Use database constraints to protect business rules.
- Keep historical sales, purchases and stock movements auditable.
- Enforce shop ownership and membership relationships.
- Use composite foreign keys or equivalent constraints where needed to prevent cross-shop references.

### Migrations

All schema changes must be stored in version-controlled SQL migration files under:

`supabase/migrations/`

Migrations should be applied in a predictable order and tested against the intended Supabase environment.

Never edit an already-applied migration casually. Create a new migration for subsequent schema changes.

### Transactional database functions

Operations that modify multiple related records must be implemented as PostgreSQL functions and called through Supabase RPC.

Examples:

- `sales.create_multi_product_sale`
- `purchases.receive_purchase`

Supabase JavaScript does not provide a general-purpose `supabase.transaction()` API for wrapping arbitrary client requests in a PostgreSQL transaction.

Use database functions so related stock, sales, purchase and audit changes commit or roll back together.

---

## 5. Backend Implementation

Use Express to expose REST API endpoints.

### Backend responsibilities

- Verify authentication.
- Authorize shop membership and permissions.
- Validate request parameters and bodies.
- Execute business rules.
- Interact with Supabase.
- Handle database errors safely.
- Provide consistent API responses.
- Protect sensitive credentials.
- Log relevant application events without exposing secrets.

### Authentication

The backend must verify the Supabase access token using a trusted Supabase authentication mechanism.

For example, use the authenticated Supabase client to call `auth.getUser(accessToken)`.

Derive the authenticated user ID from the verified identity.

Never trust a user ID, role or shop ID supplied by the frontend as proof of identity or authorization.

### Shop authorization

For every shop-scoped request:

1. Verify the access token.
2. Obtain the authenticated user ID.
3. Identify the requested shop.
4. Check that the user belongs to that shop through `shop_members`.
5. Retrieve the user's actual role and permissions.
6. Enforce the permissions required by the operation.
7. Reject unauthorized requests.

Do not assume `auth.uid()` is the shop ID.

Do not assume a user belongs to only one shop.

### API modules

| Module | Responsibility |
|---|---|
| `/api/auth` | Authentication and profile |
| `/api/shops` | Shop management and membership |
| `/api/products` | Product CRUD |
| `/api/inventory` | Stock and batch management |
| `/api/suppliers` | Supplier management |
| `/api/purchases` | Purchase creation and receiving |
| `/api/sales` | Billing and sales |
| `/api/analytics` | Business analytics |
| `/api/forecasting` | Forecasting and reorder suggestions |
| `/api/ai` | AI assistant and approved tools |
| `/api/notifications` | Notifications |

### Request validation

Use Zod to validate incoming request data.

Validation must cover:

- Required fields.
- Data types.
- Numeric ranges.
- UUIDs.
- Dates.
- Pagination.
- Query parameters.
- Business-specific constraints.

### Error handling

Use a centralized error-handling middleware.

Return consistent error responses without exposing:

- Stack traces.
- Database credentials.
- Service-role keys.
- Internal SQL details.
- Private environment configuration.

### Service-role security

A Supabase service-role key bypasses RLS.

If the backend uses a service-role client, it must independently enforce user identity, shop membership and permissions on every relevant request.

Prefer user-scoped database access with the verified user's token when appropriate, so RLS also applies.

Never expose the service-role key to the frontend.

---

## 6. Frontend Implementation

Build a responsive React application using the PRD's premium light UI direction.

### Frontend structure

- Pages for major application modules.
- Reusable components.
- Shared layouts.
- API service functions.
- Authentication state.
- Shop selection and context.
- Form validation.
- Loading, empty and error states.
- Responsive navigation.

### Core UI components

- Sidebar navigation.
- Header and shop selector.
- Dashboard cards.
- Data tables.
- Search and filters.
- Forms and dialogs.
- Product and batch displays.
- Sales and purchase forms.
- Charts and analytics.
- Notification interface.
- AI assistant interface.

### UI design system

Use the palette defined in `prd.md`:

| Token | Color |
|---|---|
| Background | `#F7F8F6` |
| Surface | `#FFFFFF` |
| Primary text | `#17211D` |
| Secondary text | `#748078` |
| Accent | `#16845B` |
| Soft green | `#E9F5EF` |
| Soft blue | `#EDF3FA` |
| Borders | `#E8ECE9` |
| Warning | `#FFF5E6` |
| Danger | `#FCEDEC` |

### Frontend requirements

- Mobile, tablet and desktop responsiveness.
- Accessible forms and controls.
- Clear loading and error feedback.
- Confirmation for destructive actions.
- No hardcoded production credentials.
- No business authorization based only on hidden frontend controls.

Optional dependencies such as React Query, React Hook Form or table libraries may be considered only when they solve a real requirement and are justified before adoption.

---

## 7. Authentication, Authorization & RLS

Security is a core requirement, not a final-stage enhancement.

### Roles

Follow the PRD:

- Shop Owner
- Shop Staff

Staff permissions must be configurable and enforced by the backend and database policies where applicable.

Do not introduce manager or read-only roles as default roles without a documented requirement and approval.

### Multi-shop isolation

A user may belong to multiple shops.

The active shop selected in the frontend is a request context, not proof of authorization.

Every shop-scoped operation must validate membership in `shop_members`.

### RLS requirements

Enable RLS on shop-scoped tables.

Policies must verify that the authenticated user is a member of the relevant shop.

Use `shop_members` membership checks or trusted database helper functions.

For example, a conceptual membership check is:

```sql
EXISTS (
  SELECT 1
  FROM public.shop_members sm
  WHERE sm.shop_id = target_shop_id
    AND sm.user_id = auth.uid()
)
```

The actual policy must use the correct table relationships and account for the operation's required role or permission.

Policies must include appropriate `USING` and `WITH CHECK` conditions.

Child records must not allow a user to attach data from another shop.

Protect membership management against unauthorized self-enrollment and privilege escalation.

### Security validation

Test that:

- A user cannot read another shop's data.
- A user cannot modify another shop's data.
- Staff cannot perform owner-only actions.
- Users cannot change their own role or permissions without authorization.
- A user cannot access a shop merely by changing a frontend shop ID.
- Database functions enforce the intended authorization boundary.

---

## 8. Core Business Modules

Implement the business modules in dependency order.

### 8.1 Authentication and shop setup

- Sign up and sign in.
- Session handling.
- Profile management.
- Shop creation.
- Shop membership.
- Shop switching.
- Staff invitation or membership management as defined by the PRD.

### 8.2 Dashboard

Display meaningful business metrics:

- Total products.
- Inventory value.
- Low-stock products.
- Sales summaries.
- Recent transactions.
- Expiring products.
- Relevant business alerts.

Metrics must come from real database data.

### 8.3 Products

- Create, view, update and archive products.
- Manage categories.
- Manage SKU or barcode information.
- Track selling price and purchase cost.
- Associate products with suppliers where applicable.

### 8.4 Inventory

- Track batch-level stock.
- Track stock movements.
- Track expiry dates.
- Track low-stock status.
- Prevent invalid stock changes.
- Maintain an auditable stock history.

### 8.5 Suppliers

- Supplier CRUD.
- Contact information.
- Supplier-product associations.
- Purchase history.

### 8.6 Purchases

- Create purchase records.
- Add multiple products.
- Record received quantities.
- Support partial receiving.
- Update batch inventory.
- Record stock movements.
- Preserve purchase history.

Purchase receiving must be atomic. A failed operation must not leave partially updated purchase, batch or stock records.

### 8.7 Sales and billing

- Create sales containing multiple products.
- Calculate totals.
- Apply permitted discounts and taxes.
- Allocate stock from eligible batches.
- Generate transaction records.
- Record stock movements.
- Prevent negative inventory.

Sales must be atomic and safe against concurrent requests.

### 8.8 FEFO batch allocation

Use First Expiry, First Out.

Requirements:

1. Select eligible batches for the product.
2. Exclude expired batches.
3. Order by expiry date ascending.
4. Use a stable secondary order such as batch ID.
5. Lock selected rows during allocation using appropriate row-level locking.
6. Update batch quantities atomically.
7. Record stock movements.
8. Fail safely when sufficient eligible stock is unavailable.

Process product IDs in a consistent order when allocating multiple products to reduce deadlock risk.

The exact expiry-day selling rule must follow the business rule defined in the PRD and be tested.

### 8.9 Idempotency

Inventory-changing requests must be protected against duplicate execution.

For sales and other applicable operations:

- Accept an idempotency key.
- Scope it to the shop, authenticated user and operation.
- Store the normalized request identity or a server-generated request hash.
- Return the original result for a valid retry.
- Reject reuse of the same key with a different request payload.

Enforce this using database constraints and transactional database functions.

---

## 9. AI Business Assistant Integration

Use Google Gemini through the backend.

The frontend must never call Gemini using a secret API key.

### AI architecture

```text
React AI Interface
        |
        v
Express AI Endpoint
        |
        v
User + Shop Authorization
        |
        v
Gemini Provider Service
        |
        v
Approved Business Tools
        |
        v
Authorized Database Queries
```

### Approved tools

Implement the PRD-defined tools:

- `getLowStockProducts`
- `getSalesSummary`
- `getTopSellingProducts`
- `getExpiringProducts`
- `getInventorySummary`
- `getProductForecast`
- `suggestReorder`
- `getProfitSummary`

### AI security

- Verify the user before executing tools.
- Authorize access to the selected shop.
- Validate tool arguments.
- Restrict tools to approved operations.
- Never allow arbitrary SQL execution.
- Never expose private credentials.
- Never allow the model to choose an unauthorized shop.
- Require confirmation before sensitive actions.
- Treat AI output as untrusted input.
- Log relevant tool execution safely.

### Reliability

The application must remain usable when Gemini is unavailable.

Core operations such as sales, purchases, inventory and reporting must not depend on AI availability.

Provide clear fallback messages when the AI service is unavailable or rate-limited.

---

## 10. Analytics, Forecasting & Reporting

### Analytics

Implement real-data reports for:

- Sales.
- Revenue.
- Profit.
- Product performance.
- Inventory value.
- Stock movement.
- Low stock.
- Expiry.
- Purchase history.

Use Recharts for suitable visualizations.

### Forecasting methods

Follow the PRD:

- Simple Moving Average (SMA).
- Weighted Moving Average (WMA).
- Exponential Smoothing.

Use historical sales data and explain the assumptions behind generated forecasts.

### Reorder intelligence

Use the PRD formulas:

**Reorder Point**

```text
Average Daily Demand × Supplier Lead Time + Safety Stock
```

**Suggested Reorder Quantity**

```text
max(0, Forecast Demand + Safety Stock - Inventory Position)
```

The implementation must define and consistently use the inventory-position calculation, including relevant on-hand, reserved and incoming quantities where applicable.

### Forecast evaluation

When sufficient historical data exists, evaluate forecasting using MAE or WAPE.

Do not invent a guaranteed accuracy percentage or arbitrary pass threshold.

### Reporting

- Date-range filters.
- Shop-scoped data.
- Useful summary cards.
- Charts and tables.
- Clear empty states.
- Export functionality where required by the PRD.

---

## 11. Notifications System

Implement notifications for relevant business events.

Examples:

- Low-stock alerts.
- Expiring-product alerts.
- Purchase updates.
- Sales-related notifications.
- Forecasting and reorder insights.

### Requirements

- Notifications must be scoped to the correct shop and authorized recipients.
- Store notification history.
- Track read and unread status.
- Prevent unnecessary duplicate notifications.
- Support a clear notification interface.

Scheduled processing, if required, must use a suitable verified deployment mechanism. Do not assume a hosting provider supports persistent background workers or cron jobs for free.

---

## 12. Testing Strategy & Validation Checkpoints

Use the PRD testing stack.

### Frontend

- Vitest.
- React Testing Library.

Test:

- Component rendering.
- Form validation.
- User interactions.
- Loading and error states.
- Important navigation flows.

### Backend

- Vitest.
- Supertest.

Test:

- Authentication middleware.
- Authorization.
- Request validation.
- API behavior.
- Error handling.
- Business service behavior.

### Database and integration

Test:

- RLS policies.
- Multi-shop isolation.
- Database constraints.
- Purchase receiving.
- Multi-product sales.
- FEFO allocation.
- Concurrent inventory updates.
- Idempotency.
- Negative-stock prevention.

### Forecasting and AI

Test:

- SMA, WMA and exponential smoothing calculations.
- Reorder calculations.
- Tool argument validation.
- Authorization for every AI tool.
- Graceful AI-provider failure.

### Validation checkpoints

Before considering a phase complete:

1. Run relevant automated tests.
2. Verify the affected workflow manually.
3. Inspect application logs for errors.
4. Verify database changes.
5. Confirm no existing functionality has regressed.

Do not introduce arbitrary coverage percentages or accuracy thresholds that are not specified in the PRD.

---

## 13. Deployment Pipeline & Cost Considerations

Deployment choices must be verified when deployment begins.

### Deployment components

- Frontend hosting.
- Backend hosting.
- Supabase project.
- Gemini API configuration.
- Environment variables.
- Domain and HTTPS configuration where applicable.

### Deployment requirements

- Keep development, testing and production configuration separate.
- Never commit `.env` files containing secrets.
- Provide `.env.example` with variable names and safe placeholders.
- Configure CORS for approved frontend origins.
- Configure production API URLs.
- Apply database migrations deliberately.
- Verify authentication redirects and production URLs.
- Test shop isolation in the deployed environment.
- Confirm logging and error handling.

### Cost considerations

Review current pricing and usage limits for each provider before selecting a deployment configuration.

Do not assume free-tier availability, permanent free hosting, unlimited database capacity or unlimited AI usage.

Document expected costs and relevant usage limits.

---

## 14. Implementation Phases & Milestones

Implement the system incrementally. The phases are ordered by dependency, not fixed calendar deadlines.

### Phase 1 – Project Foundations

**Scope**

- Inspect existing repository and package files.
- Resolve the purpose of the nested `client/server/` directory before structural changes.
- Verify root, client and server package configurations.
- Configure React and Vite.
- Configure Express.
- Configure Tailwind CSS.
- Establish environment configuration.
- Establish Supabase connectivity.
- Implement basic health checks.
- Establish the application layout and design tokens.

**Completion criteria**

- Existing project files are preserved.
- Frontend starts successfully.
- Backend starts successfully.
- Environment variables are documented.
- Supabase connectivity is verified.
- No secrets are committed.

### Phase 2 – Core Data Models & CRUD

**Scope**

- Create database migrations.
- Implement profiles, shops and shop memberships.
- Implement authentication.
- Implement membership authorization.
- Implement RLS policies.
- Implement categories and products.
- Implement suppliers.
- Build corresponding frontend pages and forms.

**Completion criteria**

- Users can authenticate.
- Shop membership is enforced.
- Multi-shop isolation is tested.
- Product and supplier CRUD works.
- Invalid requests are rejected.

### Phase 3 – Inventory, Purchases & Sales

**Scope**

- Implement product batches.
- Implement stock movements.
- Implement inventory management.
- Implement purchase creation.
- Implement partial purchase receiving.
- Implement atomic sales.
- Implement FEFO allocation.
- Implement idempotency.
- Implement negative-stock prevention.
- Build purchase, inventory and billing interfaces.

**Completion criteria**

- Purchase receiving updates inventory correctly.
- Sales update stock correctly.
- FEFO allocation is verified.
- Failed operations roll back completely.
- Duplicate requests do not duplicate transactions.
- Concurrent requests cannot create invalid stock.

### Phase 4 – AI Assistant, Forecasting & Notifications

**Scope**

- Implement forecasting calculations.
- Implement reorder suggestions.
- Implement analytics data services.
- Integrate Gemini through the backend.
- Implement approved AI tools.
- Implement authorization for AI tools.
- Implement notifications.
- Build AI assistant and forecasting interfaces.

**Completion criteria**

- Forecasting calculations are tested.
- Reorder suggestions use the PRD formulas.
- AI tools return only authorized shop data.
- Gemini failures do not break core operations.
- Notifications are stored and scoped correctly.

### Phase 5 – Analytics, Reporting, QA & Deployment

**Scope**

- Complete analytics dashboards.
- Complete reporting.
- Review responsive behavior.
- Perform end-to-end testing.
- Verify RLS and security.
- Fix critical bugs.
- Update README documentation.
- Prepare deployment configuration.
- Verify deployment provider capabilities and pricing.
- Perform production-readiness checks.

**Completion criteria**

- Major PRD modules are implemented.
- Core workflows work end to end.
- Shop isolation is verified.
- Critical automated tests pass.
- Production builds succeed.
- Setup and deployment documentation is accurate.

---

## 15. Technical Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Cross-shop data exposure | RLS, membership checks and authorization tests |
| Unauthorized staff actions | Configurable permissions enforced server-side |
| Incorrect stock quantities | Atomic database functions and stock movement audit |
| Duplicate sales | Database-backed idempotency |
| Concurrent stock allocation | Row locking and deterministic allocation order |
| Expired stock sold | FEFO eligibility checks |
| Partial purchase updates | Transactional purchase receiving |
| AI hallucinations | Approved tools, validation and grounded database results |
| Gemini downtime | Core business functionality independent of AI |
| Forecast inaccuracies | Explainable algorithms and MAE/WAPE evaluation |
| Secret leakage | Environment variables and server-side credentials |
| Deployment cost surprises | Verify current pricing and usage limits |
| Existing project files overwritten | Inspect before editing; preserve existing work |
| Dependency bloat | Justify optional dependencies before adoption |

### Final implementation rule

`prd.md` remains authoritative.

This implementation plan explains how to build the product. It does not replace, reduce or override the PRD.

Every phase must be implemented and verified before proceeding to dependent work. Existing files must be inspected before modification, and no existing project data or source files may be deleted merely to simplify implementation.

**End of Implementation Plan.**