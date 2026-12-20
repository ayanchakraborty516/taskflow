# TaskFlow 2.0 — Database Architecture

## 1. Architectural Overview

TaskFlow 2.0 uses PostgreSQL as its foundational relational database, combined with **Prisma ORM 7** (`7.10.1`) running on Node.js (ES Modules).

```
+-----------------------------------------------------------------------------------+
|                              Express 5 Application                                |
+-----------------------------------------------------------------------------------+
       |                                      |                              |
       v                                      v                              v
+--------------------+               +------------------+         +-----------------+
| Module Repositories|               | Health / Ready   |         | Transaction     |
| (Domain Queries)   |               | Check Utilities  |         | Manager         |
+--------------------+               +------------------+         +-----------------+
       \                                      |                             /
        \                                     |                            /
         +------------------------------------+---------------------------+
                                              |
                                              v
                              +-------------------------------+
                              |    Centralized Prisma 7       |
                              |   (src/database/prisma.js)    |
                              +-------------------------------+
                                              |
                                              v
                              +-------------------------------+
                              |  @prisma/adapter-pg (Driver)  |
                              +-------------------------------+
                                              |
                                              v
                              +-------------------------------+
                              |    pg.Pool (10 dev / 4 test)  |
                              +-------------------------------+
                                              |
                                              v
                              +-------------------------------+
                              |  PostgreSQL 18 Database       |
                              |  (taskflow_v2_dev)            |
                              +-------------------------------+
```

---

## 2. Technology Stack & Driver Adapter Model

In Prisma 7, the traditional C++ query engine is replaced with the JavaScript/Wasm Query Compiler and explicit driver adapters. TaskFlow 2.0 leverages `@prisma/adapter-pg` to route all queries through a shared `pg.Pool` instance.

### Key Benefits

1. **Lightweight Runtime**: Zero native binary engine overhead for client execution.
2. **Unified Pool Management**: Connection pool sizing, idle timeouts, and connection timeouts are configured through standard `pg` driver mechanisms.
3. **Prepared Statements**: Parameterized SQL queries prevent SQL injection across all models.

---

## 3. Directory and Module Organization

```
server/
├── prisma.config.ts                 # Prisma 7 CLI configuration & migration URL
├── prisma/
│   ├── schema.prisma                # Canonical multi-tenant schema definition
│   ├── migrations/                  # Versioned SQL migration history
│   ├── rls.sql                      # Row-Level Security blueprint and runtime roles
│   └── seed.js                      # Idempotent development seed script
├── src/
│   ├── config/
│   │   ├── database.config.js       # Centralized pool, timeout, and retry settings
│   │   └── env.js                   # Validated environment configuration (Zod)
│   ├── database/
│   │   ├── prisma.js                # Centralized PrismaClient instance lifecycle
│   │   ├── transaction.js           # Interactive transaction & transient retry manager
│   │   ├── health.js                # Non-destructive database readiness checks
│   │   └── connection.js            # Graceful shutdown & pool management
│   ├── modules/
│   │   ├── users/user.repository.js         # User, session, token queries
│   │   ├── workspaces/workspace.repository.js# Workspace & membership queries
│   │   ├── projects/project.repository.js   # Project, membership, sequence counter
│   │   ├── tasks/task.repository.js         # Task, assignee, subtask queries
│   │   ├── comments/comment.repository.js   # Task comments & activities
│   │   └── notifications/notification.repository.js # In-app notification queries
│   └── utils/
│       ├── database-errors.js       # Sanitized Prisma/PostgreSQL error mapper
│       └── AppError.js              # Standard operational error class
└── tests/
    ├── helpers/
    │   └── db-test-client.js        # Dedicated test DB client & safe truncate helper
    └── integration/
        └── database/                # Comprehensive schema & constraint test suites
```

---

## 4. Connection Lifecycle & Graceful Shutdown

- **Single Client Instance**: PrismaClient is instantiated once per process lifecycle.
- **Connection Warm-Up**: `connectPrisma()` handles explicit pre-flight connectivity verification during application bootstrapping.
- **Graceful Termination**: On `SIGTERM` or `SIGINT`, the HTTP server stops accepting new connections, and `closeDatabaseConnection()` systematically flushes pending queries, calls `disconnectPrisma()`, and closes the underlying `pg.Pool`.

---

## 5. Interactive Transactions and Deadlock Resilience

The transaction utility (`src/database/transaction.js`) provides:

- **Configurable Isolation**: Supports `ReadCommitted`, `RepeatableRead`, and `Serializable`.
- **Transient Error Detection**: Automatically classifies PostgreSQL error codes `40001` (serialization failure), `40P01` (deadlock), and Prisma code `P2034`.
- **Safe Retries**: `executeIdempotentTransaction()` implements exponential backoff with random jitter for idempotent transactions, preventing retry storms. Non-idempotent operations fail fast.

---

## 6. Concurrency-Safe Sequential Task Numbering

To avoid the well-known concurrency flaws of `SELECT MAX(task_number) + 1`:

- Each `Project` maintains a `task_sequence` integer column.
- Task creation executes inside an interactive transaction that executes:
  ```sql
  UPDATE projects
  SET task_sequence = task_sequence + 1
  WHERE id = $1
  RETURNING task_sequence;
  ```
- This atomically locks the specific project row for the duration of the sequence increment, guaranteeing monotonic, collision-free numbering (`CORE-1`, `CORE-2`) under high concurrency.
