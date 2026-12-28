# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub:
on this repository, open **Security > Report a vulnerability**. Include what you found, how to
reproduce it, and the version or commit you tested.

Once a fix is ready, we publish an advisory and credit you unless you prefer otherwise.

## Supported versions

Only the latest code on `main` receives security fixes. No release has been tagged yet.

## Scope

In scope: the collector, worker, dashboard, browser SDK, database migrations and the deployment
files in this repository. Most valuable are:

- reading or writing another project's data in multi-project mode;
- sending backend events or webhooks without the right credential;
- the browser SDK breaking or changing a host page's requests;
- secrets or tokens exposed in logs, responses or the database in clear text.

Out of scope: problems that need an already compromised server or database owner account, and
denial of service by raw traffic volume.

## Hardening checklist for self-hosting

- Set `NODE_ENV=production`, long random tokens and `WEBHOOK_SECRETS_KEY`
  ([docs/CONFIGURATION.md](./docs/CONFIGURATION.md)).
- In multi-project mode, connect the services as `signaldoctor_app`, never as the database owner.
- Keep Postgres and Redis off the public network (the production compose file publishes neither).
- Keep the backend token and webhook secrets out of pages and client code.
