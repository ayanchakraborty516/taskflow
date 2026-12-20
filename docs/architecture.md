# TaskFlow 2.0 — Architecture Specification

## 1. Architectural Philosophy

TaskFlow 2.0 is designed as a **production-oriented modular monolith**.

```text
┌─────────────────────────────────────────────────────────────────┐
│                    React 18 Single-Page App                     │
│   (Vite 6, Tailwind CSS Dark Premium Theme, React Router 6.28)  │
└────────────────────────────────┬────────────────────────────────┘
                                 │ HTTP / JSON (Fetch API)
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Express 5 API Server                       │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │   Security & Gateway Layer (Helmet, CORS, Body Limits)    │  │
│  └─────────────────────────────┬─────────────────────────────┘  │
│                                │                                │
│  ┌─────────────────────────────▼─────────────────────────────┐  │
│  │       Modules (Health, Readiness, Future Domain Units)     │  │
│  └─────────────────────────────┬─────────────────────────────┘  │
│                                │                                │
│  ┌─────────────────────────────▼─────────────────────────────┐  │
│  │ Centralized Error Layer (AppError, Sanitized Production) │  │
│  └─────────────────────────────┬─────────────────────────────┘  │
│                                │                                │
│  ┌─────────────────────────────▼─────────────────────────────┐  │
│  │       Database Layer (PostgreSQL Pool & Prisma 5.22)      │  │
│  └─────────────────────────────┬─────────────────────────────┘  │
└────────────────────────────────┼────────────────────────────────┘
                                 │ TCP / Port 5432
                                 ▼
                  ┌─────────────────────────────┐
                  │    PostgreSQL Database      │
                  └─────────────────────────────┘
```

### Core Tenets

1. **Explicit Over Magical**: Zero hidden abstractions. Every layer has a clear single responsibility.
2. **Strict Multi-Tenant Isolation**: Enforced at the architectural and database levels from the foundation up.
3. **Defense in Depth**: Robust validation at runtime via Zod, strict CORS allowlists, payload bounds, and security headers.
4. **Resilient Operational Lifecycle**: Graceful shutdown handles open sockets, database pools, and HTTP listeners without hanging or leaking resources.

---

## 2. Architectural Layers

### Layer A: Client Presentation Layer

- **Location**: `client/src/app/`, `client/src/routes/`
- **Responsibilities**:
  - Client-side routing with HTML5 history navigation (`/`, `/projects`, `/my-tasks`, `/settings`, `*`).
  - Layout composition via `AppShell`: responsive sidebar on desktop, collapsible sliding drawer for mobile devices, and sticky top navigation.
  - Meaningful empty states to guide users during initial workspace creation.

### Layer B: Design System & Theme Tokens

- **Location**: `client/src/components/ui/`, `client/src/styles/`
- **Palette Tokens**:
  - **Background**: `#0B0D12` (Deep Obsidian)
  - **Surface**: `#141720` (Dark Slate Surface)
  - **Elevated Surface**: `#1C202B` (Interactive Elements & Cards)
  - **Primary Accent**: `#8B5CF6` (Vibrant Violet) / Hover: `#7C3AED`
  - **Main Text**: `#F4F5F7` (High Contrast Readable White)
  - **Muted Text**: `#959BAA` (Neutral Secondary Labels)
  - **Borders**: `#272B38` (Subtle boundary delineation)
- **Components**:
  - `Button`: Multiple variants (`primary`, `secondary`, `outline`, `ghost`, `danger`) with accessible `aria-busy` loading indicators.
  - `Input`: Explicit labels, hints, and `aria-invalid` error associations.
  - `Card`: Structured container hierarchy (`Header`, `Title`, `Description`, `Content`, `Footer`).
  - `Badge`: Visual status tags with high-contrast pill styling.
  - `Loading`: Accessible `Spinner` and `Skeleton` placeholders.
  - `EmptyState`: Contextual illustration, headline, description, and action button.

### Layer C: API Gateway & Security Layer

- **Location**: `server/src/app.js`, `server/src/config/`
- **Responsibilities**:
  - **Helmet**: Configures strict Content Security Policy (CSP), prevents MIME sniffing, disables framing.
  - **CORS**: Enforces origin allowlisting from `CLIENT_ORIGIN` with credentialed support and forbids wildcard `*` with credentials.
  - **Payload Limiting**: Restricts JSON and urlencoded body payloads to `100kb` to protect against denial-of-service memory pressure.
  - **Structured Logging**: Pino HTTP request tracking with sensitive headers (authorization, cookies, tokens) redacted.

### Layer D: Domain Module Layer

- **Location**: `server/src/modules/`
- **Phase 1 Modules**:
  - `health`: Exposes `GET /api/v1/health` for uptime checks and `GET /api/v1/ready` for deep dependency probe against PostgreSQL.
- **Future Modules (Phase 2+)**:
  - `auth`: User registration, JWT issuing, password hashing.
  - `workspaces`: Tenant membership, roles (Owner, Admin, Member, Viewer).
  - `projects`: Project roster and metadata.
  - `tasks`: Task management, subtasks, contiguous Kanban order calculation.

### Layer E: Centralized Error Handling Layer

- **Location**: `server/src/middleware/errorHandler.js`, `server/src/utils/AppError.js`
- **Responsibilities**:
  - Unifies all errors into a deterministic JSON envelope: `{ success: false, error: { code, message, details } }`.
  - In `production`, catches all unexpected internal 500 errors and replaces error messages with generic, user-safe text to prevent leaking database names, SQL syntax, or server paths.

### Layer F: Database Abstraction Layer

- **Location**: `server/src/database/connection.js`, `server/prisma/`
- **Responsibilities**:
  - Manages the PostgreSQL connection lifecycle with automated recovery and idle timeouts.
  - Non-destructive dependency verification (`SELECT 1`).
  - Houses Prisma schema preparation for Phase 2 without generating migrations or running destructive push commands in Phase 1.
