# TaskFlow 2.0 — Development Guide

This guide describes local development setup, coding standards, environment configuration, and verification commands for TaskFlow 2.0 on Windows PowerShell.

---

## 1. Prerequisites

- **Operating System**: Windows 10/11, macOS, or Linux.
- **Node.js**: `v22.19.0` (LTS) or higher.
- **npm**: `11.x` (or `10.x`).
- **PostgreSQL**: Version 14+ running locally on port `5432` (service `postgresql-x64-18` verified).
- **Git**: Installed.

---

## 2. Environment Variables

Copy the backend environment template:

```powershell
Copy-Item server/.env.example server/.env
```

### Server Configuration Keys (`server/.env`)

| Variable        | Type     | Default Value                 | Description                                                 |
| :-------------- | :------- | :---------------------------- | :---------------------------------------------------------- |
| `NODE_ENV`      | `enum`   | `development`                 | Runtime mode: `development`, `production`, or `test`.       |
| `PORT`          | `number` | `5000`                        | Port for the Express 5 HTTP server.                         |
| `DATABASE_URL`  | `string` | _(PostgreSQL connection URI)_ | Database connection string with `schema=public`.            |
| `CLIENT_ORIGIN` | `string` | `http://localhost:5173`       | Allowed frontend origin for CORS.                           |
| `LOG_LEVEL`     | `enum`   | `info`                        | Pino log level (`trace`, `debug`, `info`, `warn`, `error`). |

> [!CAUTION]
> Never commit actual passwords, secrets, or production connection strings to Git. Use placeholders only.

---

## 3. Development Workflow & Commands

All development commands are run from the repository root:

### Start Both Frontend and Backend Concurrently

```powershell
npm run dev
```

- **Frontend**: `http://localhost:5173` (Vite Hot Module Replacement)
- **Backend API**: `http://localhost:5000` (Node 22 native `--watch` reloading)

### Linting

```powershell
# Run ESLint across entire monorepo
npm run lint

# Automatically fix fixable issues
npm run lint:fix
```

### Code Formatting

```powershell
# Check formatting compliance
npm run format:check

# Format files using Prettier
npm run format
```

### Automated Testing

```powershell
# Run all tests (server + client)
npm test

# Run backend tests only
npm run test:server

# Run frontend tests only
npm run test:client
```

### Production Build

```powershell
npm run build
```

Compiles client assets using Vite into `client/dist`.

---

## 4. Coding Standards

1. **JavaScript & JSX Only**: Zero TypeScript `.ts` or `.tsx` files in application code.
2. **ES Modules Only**: All packages and files use `import` and `export`. CommonJS `require()` is forbidden.
3. **No Fake Functionality**: UI components display honest empty states rather than invented mock tasks.
4. **Accessible Elements**: All interactive controls must feature keyboard focus styles and ARIA attributes (`aria-label`, `aria-busy`, `aria-invalid`, `role="dialog"`).
5. **No Destructive Database Commands**: Do not run `prisma db push --force-reset` or migrations in Phase 1.
