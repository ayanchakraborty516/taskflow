<!-- Preserved from upstream commit e5385cada9856a5b489332fe8c914befbed8d4e1 before reconciling the deployment branch. This describes a separate v2 foundation; see ../README.md for this application. -->

# TaskFlow 2.0 — Production-Grade SaaS Foundation

TaskFlow 2.0 is a multi-tenant workspace and project management platform designed for engineering, product, and operations teams to organize initiatives, tasks, collaboration, notifications, and velocity metrics.

---

## 1. Technology Stack

| Layer                  | Technology        | Version        | Purpose                                              |
| :--------------------- | :---------------- | :------------- | :--------------------------------------------------- |
| **Runtime**            | Node.js           | `22.x LTS`     | Enterprise ES Modules runtime                        |
| **Backend**            | Express           | `5.0.1`        | Modular HTTP server & middleware foundation          |
| **Database**           | PostgreSQL        | `18.x`         | Primary relational persistent data store             |
| **ORM (Planned)**      | Prisma ORM        | `5.22.0`       | Type-safe schema, migrations, and query generation   |
| **Frontend**           | React             | `18.3.1`       | Declarative user interface library                   |
| **Bundler**            | Vite              | `6.0.3`        | High-performance frontend build pipeline             |
| **Styling**            | Tailwind CSS      | `3.4.17`       | Utility-first design tokens & dark premium theme     |
| **Routing**            | React Router      | `6.28.0`       | Client-side routing with HTML5 history navigation    |
| **Icons**              | Lucide React      | `0.468.0`      | Accessible SVG icon system                           |
| **Testing**            | Vitest            | `2.1.8`        | Native ESM test runner for server and client         |
| **Linter / Formatter** | ESLint + Prettier | `9.16` / `3.4` | Code quality, flat config, and deterministic styling |

---

## 2. Monorepo Structure

```text
taskflow-v2/
├── client/                     # Frontend React SPA
│   ├── public/                 # Static assets & redirects
│   ├── src/
│   │   ├── app/                # App root & route providers
│   │   ├── components/         # UI Design System & Shell layout
│   │   │   ├── layout/         # AppShell, Sidebar, TopNav, MobileNav
│   │   │   └── ui/             # Button, Input, Card, Badge, Loading, EmptyState
│   │   ├── features/           # Feature-specific modules (future phases)
│   │   ├── hooks/              # Custom React hooks
│   │   ├── lib/                # Utility helpers & class merger
│   │   ├── routes/             # Foundation UI pages (Dashboard, Projects, Tasks, Settings, 404)
│   │   ├── styles/             # Global CSS & Tailwind directives
│   │   └── tests/              # Vitest + React Testing Library integration tests
│   ├── index.html
│   ├── package.json
│   ├── postcss.config.js
│   ├── tailwind.config.js
│   └── vite.config.js
├── server/                     # Backend Express 5 modular monolith
│   ├── prisma/
│   │   └── schema.prisma       # Prisma datasource & client configuration
│   ├── src/
│   │   ├── config/             # Environment validation, CORS, and Pino logging
│   │   ├── database/           # PostgreSQL connection lifecycle & readiness probe
│   │   ├── middleware/         # Centralized error handler & 404 interceptor
│   │   ├── modules/
│   │   │   └── health/         # GET /api/v1/health & GET /api/v1/ready
│   │   ├── realtime/           # Real-time event gateway (future phases)
│   │   ├── utils/              # AppError operational error model
│   │   ├── app.js              # Express application assembly & security chain
│   │   └── server.js           # HTTP listener & graceful shutdown orchestrator
│   ├── tests/                  # Vitest server integration test suites
│   ├── .env.example            # Environment configuration template
│   └── package.json
├── docs/                       # Architecture & engineering documentation
│   ├── architecture.md         # System architecture & layers
│   ├── development.md          # Local developer workflows & scripts
│   └── database-plan.md        # PostgreSQL & Prisma multi-tenant data model plan
├── .editorconfig               # Consistent cross-editor formatting rules
├── .gitignore                  # Git exclusions & secret isolation
├── .prettierrc                 # Deterministic code formatting configuration
├── eslint.config.js            # Flat ESLint configuration (browser + node)
├── package.json                # Root workspaces & task scripts
└── README.md
```

---

## 3. Quick Start (Windows PowerShell)

### Prerequisites

- **Node.js**: `v22.x` (LTS recommended)
- **npm**: `v10.x` or `v11.x`
- **PostgreSQL**: Installed and running on port `5432`

### 1. Install Monorepo Dependencies

```powershell
npm install
```

### 2. Configure Backend Environment

```powershell
Copy-Item server/.env.example server/.env
```

_(Optionally adjust `PORT` or `DATABASE_URL` in `server/.env` if your local PostgreSQL instance uses custom credentials)._

### 3. Run Quality Verification

```powershell
# Format check
npm run format:check

# ESLint validation
npm run lint

# Run all automated tests (client + server)
npm test

# Build client bundle
npm run build
```

### 4. Start Development Servers

```powershell
npm run dev
```

- **Frontend**: `http://localhost:5173`
- **Backend API**: `http://localhost:5000/api/v1/health`

---

## 4. Phase 1 Verification Summary

- **Frontend Suite**: 5/5 integration tests passing (shell, routing, 404 page, mobile drawer, design system).
- **Backend Suite**: 10/10 integration tests passing (health check, 404 handling, error sanitization, env validation, readiness failure/success).
- **Code Quality**: 0 ESLint errors, 0 ESLint warnings, 100% Prettier compliant.
- **Production Build**: Clean Vite build generating optimized assets in `client/dist`.
