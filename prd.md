# TASK: Create the Complete Product Requirements Document (PRD) for KiranaAI

You are acting as a Senior Product Manager, Solution Architect, and Full-Stack Technical Lead.

Your task is to create a comprehensive, professional Product Requirements Document named `prd.md` for the following product.

# 1. Product Identity

**Product Name:** KiranaAI

**Product Type:** AI-powered Inventory and Business Management System

**Target Users:** Small grocery stores, kirana shops, convenience stores, and independent retail businesses.

**Project Purpose:** Portfolio and resume-focused full-stack software engineering project demonstrating production-quality engineering practices, practical AI integration, business logic, database design, security, and modern frontend development.

This is a complete application development project, not a limited prototype or basic MVP.

# 2. Product Vision

Build an intelligent business management platform that helps small retail shop owners manage their complete business operations through one centralized application.

The system should combine inventory management, purchasing, sales, suppliers, financial analytics, demand forecasting, expiry tracking, notifications, and an AI business assistant.

The application should solve realistic retail business problems and provide meaningful AI-powered insights based on actual business data.

# 3. Technology Stack

Use the following stack:

**Frontend**
- React.js
- JavaScript ES6+
- Vite
- Tailwind CSS
- React Router
- Recharts
- Axios or Fetch API

**Backend**
- Node.js
- Express.js
- JavaScript ES6+
- Zod validation
- REST API architecture

**Database and Authentication**
- Supabase PostgreSQL
- Supabase Auth
- Supabase Row Level Security
- Supabase JavaScript client

**AI**
- Google Gemini API as the initial AI provider.
- Keep AI integration modular so another provider can be introduced later.
- Server-side API key management.
- Tool/function-based interaction with application business data.

**Testing**
- Vitest
- React Testing Library
- Supertest

**Development**
- Git
- GitHub
- Google Antigravity

Use JavaScript throughout the project. Do not introduce TypeScript unless explicitly approved.

# 4. User Roles and Access

Design the application to support:

- Shop Owner: Full access to their shop.
- Shop Staff: Restricted access based on assigned permissions.
- Authenticated User: Access only to authorized shops and their data.

Support secure multi-shop architecture so data belonging to one shop cannot be accessed by another shop.

# 5. Complete Functional Modules

Document requirements, workflows, validations, business rules, and acceptance criteria for every module.

## A. Authentication and User Management
- Registration
- Login and logout
- Supabase authentication
- User profiles
- Password recovery
- Protected routes
- Shop creation and onboarding
- Shop membership and roles
- Session management

## B. Dashboard
- Total products
- Inventory value
- Today's sales
- Revenue and profit summaries
- Low-stock alerts
- Expiring products
- Recent sales
- Recent purchases
- Sales charts
- Inventory overview
- AI-generated business insights

## C. Product Management
- Create, view, edit, and archive products
- Product name and description
- SKU and barcode
- Category
- Unit of measurement
- Selling price
- Purchase cost
- Minimum stock level
- Supplier association
- Product image
- Search, sorting, filtering, and pagination
- Product history

## D. Inventory Management
- Real-time stock tracking
- Stock adjustments
- Stock movement history
- Low-stock detection
- Inventory valuation
- Batch tracking
- Expiry date tracking
- Damaged and returned stock
- Stock reconciliation
- Prevention of negative stock

## E. Supplier Management
- Supplier profiles
- Contact information
- Supplier-product relationships
- Purchase history
- Outstanding payment tracking where supported
- Supplier performance summaries

## F. Purchase Management
- Create purchase orders
- Add multiple products
- Supplier selection
- Purchase quantities and costs
- Purchase status tracking
- Receive purchased stock
- Partial receiving
- Purchase history
- Purchase returns
- Atomic stock updates when goods are received

## G. Sales and Billing
- Create sales transactions
- Add multiple products
- Quantity and price calculations
- Discounts
- Tax configuration
- Payment methods
- Invoice generation
- Sales history
- Returns and cancellations
- Automatic inventory deduction
- Transaction-safe stock validation

## H. Analytics and Reporting
- Daily, weekly, monthly, and custom-period sales reports
- Revenue analysis
- Profit analysis
- Top-selling products
- Slow-moving products
- Category performance
- Inventory valuation
- Purchase analysis
- Sales trends
- Exportable reports where appropriate

## I. Expiry and Batch Management
- Product batch tracking
- Expiry date monitoring
- Near-expiry alerts
- Expired inventory identification
- First Expiry, First Out (FEFO) stock allocation
- Batch-level inventory history

## J. Notifications
- Low-stock notifications
- Expiry alerts
- Purchase status updates
- Sales-related notifications
- Important business alerts
- Read/unread status

# 6. AI Business Assistant

This is one of the most important differentiating features.

Build an AI assistant that understands natural-language questions and answers using actual authorized business data.

Example questions:

- Which products are running low?
- What were my sales today?
- Which products generated the most profit?
- Which products are expiring soon?
- How much inventory value do I currently have?
- Which products should I reorder?
- Predict demand for a particular product.
- Why have sales decreased this month?
- Give me a summary of my shop's performance.
- Which products are selling slowly?

## AI Architecture

Use a controlled tool/function-calling architecture.

The AI must obtain information through approved backend business functions, not unrestricted database access.

Initial tools should include:

- getLowStockProducts
- getSalesSummary
- getTopSellingProducts
- getExpiringProducts
- getInventorySummary
- getProductForecast
- suggestReorder
- getProfitSummary

Requirements:
- Authenticate every request.
- Authorize access to the selected shop.
- Validate tool arguments.
- Keep API keys on the backend.
- Prevent arbitrary SQL execution.
- Handle API quotas and failures.
- Display loading and error states.
- Provide clear, data-grounded answers.
- Ask for confirmation before executing sensitive business operations.

The AI assistant must not invent sales figures, inventory values, or forecasts.

# 7. Demand Forecasting and Reorder Intelligence

Implement practical forecasting using historical sales data.

Initial forecasting techniques:

- Simple Moving Average
- Weighted Moving Average
- Exponential Smoothing

Include:

- Historical sales analysis
- Daily demand estimates
- Forecast horizon selection
- Product-level demand forecasts
- Reorder recommendations
- Supplier lead-time consideration
- Safety stock calculation
- Forecast visualizations
- Forecast evaluation metrics

Use the following conceptual formulas:

Reorder Point = Average Daily Demand × Supplier Lead Time + Safety Stock

Suggested Reorder Quantity = Maximum(0, Forecast Demand + Safety Stock − Inventory Position)

Use MAE or WAPE to evaluate forecast performance where sufficient historical data exists.

Handle products with insufficient historical data transparently.

# 8. Premium User Interface and Design System

The application must have a polished, modern SaaS interface.

**Mandatory design direction: Premium Light Theme.**

Suggested palette:

- Background: #F7F8F6
- Surface: #FFFFFF
- Primary text: #17211D
- Secondary text: #748078
- Primary accent: #16845B
- Soft green: #E9F5EF
- Soft blue: #EDF3FA
- Borders: #E8ECE9
- Warning: #FFF5E6
- Danger: #FCEDEC

Typography:
- Inter, Geist, or Manrope.

Design characteristics:
- Modern dashboard layout
- Elegant sidebar navigation
- Clean top navigation
- Well-designed data tables
- Premium statistic cards
- Consistent spacing
- Subtle borders and shadows
- Clear charts and visualizations
- Responsive layouts
- Accessible forms and controls
- Useful empty, loading, and error states

Avoid:
- Dark default themes
- Excessive gradients
- Excessive animations
- Unnecessary glassmorphism
- Cluttered dashboards
- Inconsistent components

The UI should feel like a professionally designed commercial SaaS product.

# 9. Database Architecture

Design a relational PostgreSQL database with appropriate relationships, indexes, constraints, and RLS policies.

Consider these tables:

- profiles
- shops
- shop_members
- categories
- products
- suppliers
- product_batches
- purchases
- purchase_items
- sales
- sale_items
- stock_movements
- forecasts
- ai_insights
- notifications

Add additional tables if required by the workflows.

Important requirements:
- UUID primary keys
- Foreign-key relationships
- Shop-level data isolation
- Appropriate numeric precision for money
- Timestamps
- Unique shop-level SKU constraints
- Transaction integrity
- Historical purchase and selling prices
- Inventory movement audit trail
- Supabase RLS policies

Document the schema and important database operations.

# 10. Backend API Architecture

Define REST endpoints for:

- Authentication and user profile
- Shop management
- Products
- Inventory
- Suppliers
- Purchases
- Sales
- Analytics
- Forecasting
- AI assistant
- Notifications

Specify request formats, response formats, validation, authorization, and error handling.

Use modular controllers, services, routes, middleware, and validation schemas.

# 11. Application Pages

Include requirements for:

1. Login
2. Registration
3. Shop onboarding
4. Dashboard
5. Products
6. Product details
7. Inventory
8. Suppliers
9. Purchases
10. Sales and billing
11. Sales history
12. Analytics
13. Forecasting
14. AI assistant
15. Notifications
16. Shop settings
17. User and staff management

# 12. Security and Reliability

Document:
- Supabase authentication
- Authorization and role-based access
- PostgreSQL RLS
- Input validation
- API security
- Secure environment variables
- Rate limiting
- CORS configuration
- Safe error responses
- Atomic purchase and sales operations
- Prevention of negative inventory
- Auditability of stock movements
- Data isolation between shops

# 13. Testing Requirements

Include:
- Frontend component tests
- API tests
- Authentication tests
- Authorization tests
- Database/business logic tests
- Inventory calculations
- Purchase and sales workflows
- Forecast calculations
- AI tool authorization
- Error handling

Prioritize tests for critical business operations.

# 14. Deployment and Cost Considerations

The project should initially be developed and deployed using suitable free-tier services where available.

Consider:
- Supabase free tier
- Eligible free hosting services
- GitHub
- Gemini API free quota where available

Verify current provider limitations when deployment is planned.

Do not assume free tiers are unlimited or permanently free.

The application should continue supporting core business operations even when the AI provider is unavailable or its quota is exhausted.

# 15. Project Quality and Portfolio Expectations

The finished project should demonstrate:

- Complete frontend and backend integration
- Practical database design
- Authentication and authorization
- Real business workflows
- AI integration
- Forecasting algorithms
- Reusable components
- Maintainable code
- Error handling
- Testing
- Documentation
- Deployment readiness

Do not claim production certification or capabilities that have not actually been implemented and tested.

# 16. Definition of Done

The product is complete when:

- All major modules are implemented.
- Core user workflows function end to end.
- Authentication and authorization work correctly.
- Shop-level data isolation is enforced.
- Purchases and sales update stock correctly.
- Inventory history is accurate.
- Analytics use real database records.
- Forecasting produces explainable results.
- AI assistant uses authorized business tools.
- The UI is responsive and polished.
- Critical tests pass.
- Frontend and backend builds succeed.
- Setup and deployment documentation exists.

# 17. Your Task

Create a complete, detailed, well-structured `prd.md` using all the requirements above.

The document must include:

1. Product overview and vision
2. Business objectives
3. User roles and permissions
4. Detailed functional requirements
5. User workflows
6. UI/UX requirements
7. Technical architecture
8. Database design
9. API design
10. AI architecture
11. Forecasting methodology
12. Security requirements
13. Testing strategy
14. Deployment considerations
15. Acceptance criteria
16. Definition of Done

Make reasonable technical decisions where details are unspecified.

Do not create application source code, package files, folders, or other project artifacts in this task.

Write the complete document directly to `prd.md` in the workspace.

After writing, report the file location and confirm that the document contains all 17 sections.