# Purpose: Development, validation, and build commands for Chartdesk.

default: check

# Install OpenChart dependencies and update its lockfile.
install *flags: tea-install
    bun install {{flags}}

# Build the vendored package before Bun copies its public JS/declarations.
tea-install:
    npm --prefix vendor/tea ci --ignore-scripts
    npm --prefix vendor/tea run build:package

# Exercise workspace authoring and the real workflow runtime.
workflow-test:
    npm exec vitest -- run server/agent/workflow server/workspace

# Measure Workspace I/O on a reproducible large temporary directory.
workspace-benchmark:
    WORKSPACE_BENCHMARK=1 npm exec vitest -- run server/workspace/benchmark.test.ts

# Build Chartdesk into platform/web/dist: `just build server`, `just build ui`, or both.
# Needs about 6 GB of free memory; GitHub builds it on every push.
build part="all":
    npm --prefix platform/web run build -- '{{part}}'

# Run the finished build away from the source code, and use it in a real browser.
smoke:
    npm --prefix platform/web run smoke

# Start the finished build.
start:
    node platform/web/dist/server/main.js

# Refresh bundled historical study examples; --verify checks provider history without writing.
indicator-examples *flags:
    app/node_modules/.bin/tsx server/indicators/capture-examples.ts {{flags}}

# Verify or select educational windows from the packaged historical captures.
indicator-study-windows *flags:
    app/node_modules/.bin/tsx server/indicators/select-study-windows.ts {{flags}}

# Run every OpenChart check once in parallel; every dependency must succeed.
[parallel]
check: check-static typecheck test

# Validate schema drift, lint, and formatting for OpenChart.
check-static:
    npm run check:static

# Migration generation contract:
#
# `name` is the descriptive suffix in `<timestamp>_<name>.ts`.
# Drizzle compares declarations in `server/agent/**/schema.ts`,
# `server/resources/**/schema.ts`, and `server/access/credential/schema.ts` with
# `server/db/schema.json`, which records the schema state after the latest
# generated migration.
#
# When a schema difference exists, this command writes one new migration under
# `server/db/migration/` and advances `server/db/schema.json`. It always rebuilds
# `server/db/schema.gen.ts` for fresh databases and `server/db/migration.gen.ts`
# for the ordered migration registry and source checksums.
#
# This command generates artifacts only; it does not open an application
# database or apply migrations. Schema DDL is generated rather than handwritten.
# Add required data backfills or persisted-JSON transformations to the newly
# generated migration before it can reach a durable database. Once a migration
# may have been applied, never edit, delete, rename, or reorder it; create a new
# forward migration instead. If a new migration receives a handwritten data
# step, rerun this command to refresh its registry checksum, then run
# `just check`.
#
# Generate one forward-only SQLite migration from the application schemas.
# `hints` answers drizzle-kit's rename prompts as JSON, e.g.
# '[{"type":"create","kind":"table","entity":["public","indicator"]}]'.
migration name hints="":
    npm --prefix server run db:generate -- --name {{name}} {{ if hints == "" { "" } else { "--hints " + quote(hints) } }}

# Lint every OpenChart source file.
lint:
    npm run lint

# Apply safe ESLint fixes to every OpenChart source file.
lint-fix:
    npm run lint:fix

# Check formatting with the one OpenChart Prettier policy.
format:
    npm run format

# Format selected OpenChart files, or all files when omitted.
format-fix *files=".":
    npm exec prettier -- --write {{files}}

# Apply lint fixes, then format.
fix:
    npm run fix

# Run all OpenChart tests with Vitest.
test:
    npm test

# Run selected app tests. Paths are relative to app/.
[working-directory: "app"]
test-app *files:
    npm exec vitest -- run {{files}}

# Run selected common/server tests without starting the app suites.
test-core *files:
    npm run test:core -- {{files}}

# The vendored Tea toolchain owns its independent test configuration.
tea-test *files:
    npm --prefix vendor/tea test -- {{files}}

# Type-check the independently packaged Tea runtime and compiler.
tea-typecheck:
    npm --prefix vendor/tea run typecheck

# Run Tea's standalone compiler/runtime/package/documentation gate.
tea-check:
    npm --prefix vendor/tea run check

# Build Tea's JavaScript and declaration package boundary.
tea-build:
    npm --prefix vendor/tea run build:package

# Preview Tea's documentation site with live reload and open it in the browser.
tea-docs:
    npm --prefix vendor/tea run docs:dev

# Refresh the committed Tea reference from its documented source declarations.
tea-docs-generate:
    npm --prefix vendor/tea run docs:generate

# Format selected files with Tea's independent formatting policy.
tea-format *files:
    cd vendor/tea && npm exec prettier -- --write {{files}}

# Type-check every OpenChart workspace.
typecheck:
    npm run typecheck
