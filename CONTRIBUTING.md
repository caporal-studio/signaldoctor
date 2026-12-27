# Contributing to SignalDoctor

Thanks for helping. This guide covers the development setup, the checks a change must pass, and
how to open a pull request.

## Setup

Requirements: Node.js 22 or newer, pnpm 11 (`corepack enable` picks the version pinned in
`package.json`), and Docker for the full stack.

```bash
pnpm install
pnpm build        # every package and app, through Turborepo
pnpm test         # unit tests (Vitest)
pnpm lint         # ESLint
pnpm typecheck    # TypeScript, no emit
```

To run the whole stack with live code, use `docker compose up -d --build` (see
[docs/INSTALL.md](./docs/INSTALL.md)).

## Where things live

See the repository layout in [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md#repository-layout).
Detection logic is written as pure functions (`classify*.ts`) with the database and timers in
separate files, so most changes can be tested without a database.

## Checks a change must pass

1. `pnpm build`, `pnpm test`, `pnpm lint` and `pnpm typecheck` all green. CI runs the same on
   every pull request.
2. A new behaviour comes with a unit test that fails without the change.
3. A change to the database adds a new numbered file in `db/init` (never edits an applied one),
   safe to run twice, and documents how to apply it to an existing install.
4. A change to multi-project code, row-level security or tokens also runs the end-to-end checks
   against a real, empty Postgres as the `signaldoctor_app` role:

   ```bash
   pnpm --filter @signaldoctor/schema --filter @signaldoctor/tracking-plan build
   cd apps/worker
   SETUP_DATABASE_URL=postgres://<owner>@<host>/<db> \
   DATABASE_URL=postgres://signaldoctor_app:<password>@<host>/<db> \
   WEBHOOK_SECRETS_KEY=$(openssl rand -base64 32) MULTI_PROJECT=true \
     node_modules/.bin/tsx ../../scripts/e2e-multi-project.mts
   ```

   Run `scripts/e2e-setup-features.mts` the same way (add `SLACK_ALLOW_ANY_HOST=true`) and, for
   detection changes, the synthetic gate in [docs/gates/](./docs/gates/).
5. Docs updated when behaviour, configuration or a command changes: the README, the guide in
   `docs/`, [docs/CONFIGURATION.md](./docs/CONFIGURATION.md) for a new variable, and
   [CHANGELOG.md](./CHANGELOG.md) under "Unreleased".

## Code style

- TypeScript, ES modules, formatted with Prettier.
- Comments explain why, not what.
- No secret, token or real customer data in code, tests, fixtures or logs. Scripts that generate
  credentials print them once and never write them to disk.
- The browser SDK must never throw into the host page or change the requests it observes.

## Pull requests

- Branch from `main`. Keep one subject per pull request.
- Commit messages in the imperative, with a scope when it helps:
  `fix(worker): ...`, `feat(dashboard): ...`, `docs: ...`.
- Describe what a user would see before and after, and how you tested it.
- Open the pull request as a draft until the checks pass.

## Reporting bugs and proposing features

Use the issue templates. For security problems, do not open a public issue; follow
[SECURITY.md](./SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the MIT license of this
repository.
