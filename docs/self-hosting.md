# Self-hosting and operations

This is the runbook for Backroom's `docker-compose.yml`: a queue-mode n8n install with Postgres, Redis, one or more workers and an optional Caddy reverse proxy. It targets n8n 3.6.4, the stable release when it was written.

```mermaid
flowchart LR
    U["Browser / editor"] -->|HTTPS + basic auth| C["Caddy (profile: proxy)"]
    X["External callers<br/>forms, Meta, Telegram buttons"] -->|"/webhook/*, /form/*"| C
    C --> M["n8n main<br/>UI, API, triggers"]
    M -->|enqueue execution| R[("Redis")]
    R --> W1["n8n worker"]
    R --> W2["n8n worker (scaled)"]
    M --> P[("Postgres<br/>n8n + automation DBs")]
    W1 --> P
    W2 --> P
```

## 1. First start

```bash
cp .env.example .env
# Fill in every CHANGE_ME. Generate secrets with: openssl rand -hex 32
docker compose up -d
docker compose ps          # postgres + redis should be "healthy", n8n "healthy" after ~30 s
```

Open http://localhost:5678 and create the owner account. Then import the workflows (see the main README).

The compose project is named `backroom`, so containers and volumes are prefixed with it (`backroom-n8n-1`, `backroom_postgres_data`), and every service carries the label `app=backroom`.

What runs where:

| Service | Role |
|---|---|
| `n8n` | Editor UI, REST API, webhook and schedule triggers. In queue mode it **enqueues** executions instead of running them. |
| `n8n-worker` | Pulls executions from Redis and runs them. Add more with `--scale n8n-worker=N`. |
| `redis` | Bull queue. Password protected, AOF persistence on. |
| `postgres` | `n8n` database (n8n's own state) and `automation` database (leads, orders, tickets, vectors). Image includes `pgvector`. |
| `caddy` | Optional (`--profile proxy`). TLS, security headers, basic auth on the editor. |

Note that `db/init/*` only runs when the Postgres volume is created for the first time. To apply schema changes later, run them by hand with `docker compose exec -T postgres psql -U n8n -d automation < file.sql`.

## 2. Configuration that matters

- **`N8N_ENCRYPTION_KEY`**: encrypts every stored credential. Main and workers **must** share it. Back it up outside the server. If you lose it, all credentials have to be re-entered.
- **`N8N_WEBHOOK_URL`**: the public base URL. n8n builds webhook and OAuth callback URLs from it, so set it before you connect Google, LinkedIn or WhatsApp credentials. It replaces `WEBHOOK_URL`, which n8n 3.x reports as deprecated.
- **`N8N_VERSION`**: pinned to `3.6.4`. Change it only as part of an upgrade (section 5). Main and workers share the `x-n8n-common` anchor, so they always run the same image.
- **`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`**: workflows cannot read server env vars through `$env`. This is already the default; it is set explicitly so nobody turns it off by accident. Each workflow keeps its settings in a **Config** node instead.
- **`EXECUTIONS_DATA_PRUNE` / `EXECUTIONS_DATA_MAX_AGE`**: execution history is pruned after 14 days by default, so the database stays small.

In queue mode, n8n 3.x always sends manual test runs to workers, and task runners need no flag, so `OFFLOAD_MANUAL_EXECUTIONS_TO_WORKERS` and `N8N_RUNNERS_ENABLED` are no longer set.

## 3. Securing the instance

1. **Use n8n's user management.** Since n8n 1.0 the old `N8N_BASIC_AUTH_*` variables no longer exist. The owner account plus invited users (with 2FA turned on) protect the editor.
2. **Never expose port 5678 directly.** The compose file binds it to `127.0.0.1`. Put a TLS reverse proxy in front.
3. **Add basic auth at the proxy (defence in depth).** The bundled `deploy/Caddyfile`:
   - terminates TLS with automatic Let's Encrypt certificates,
   - puts the editor and `/rest` API behind HTTP basic auth,
   - leaves `/webhook/*`, `/webhook-waiting/*`, `/form/*`, `/form-waiting/*` and `/healthz` open, because Meta, form users and approval buttons have to reach them. Telegram approvals use `/webhook-waiting/...`: in-chat buttons (workflow 03) register the bot's callback there, and link buttons (workflow 02) open it in the approver's browser. In-chat approval needs public HTTPS; without it n8n falls back to link buttons.

   ```bash
   # 1. DNS: point n8n.example.com at the server; open ports 80 and 443
   # 2. Create the basic-auth hash
   docker run --rm caddy:2-alpine caddy hash-password --plaintext 'a-long-password'
   # 3. In .env set: N8N_HOST=n8n.example.com N8N_PROTOCOL=https N8N_WEBHOOK_URL=https://n8n.example.com/
   #                 N8N_SECURE_COOKIE=true N8N_PROXY_HOPS=1 BASIC_AUTH_HASH='<hash>'
   docker compose --profile proxy up -d
   ```
4. **Authenticate the webhooks themselves.** Public webhooks in this repo use header auth (lead intake) or basic auth (content form). The WhatsApp trigger is verified by Meta.
5. **Least privilege for the business database.** `db/init/03-roles.sh` creates `automation_app` (read and write on business tables) and `automation_reader` (read only), with passwords from `.env`. Use `automation_app` for the *Automation DB (Postgres)* credential and `automation_reader` for *Automation DB read-only (Postgres)*, which the support agent's order lookup and the KPI digest use. The `n8n` superuser is only for n8n's own database.
6. **Keep secrets out of workflow JSON.** Credentials live in n8n's encrypted store. `npm run validate` fails if a workflow contains an embedded key, token or a real credential ID.

## 4. Backups

`scripts/backup.sh` writes a timestamped folder under `./backups/` with:

- `n8n.dump` and `automation.dump` (`pg_dump -Fc`),
- every workflow and credential exported with the n8n CLI. Credentials stay encrypted, so the export can't be read without `N8N_ENCRYPTION_KEY`. Store the key somewhere other than the backups.

```bash
chmod +x scripts/backup.sh
./scripts/backup.sh
# cron, daily at 02:15:
15 2 * * * cd /opt/n8n-ai-automation-playbook && ./scripts/backup.sh >> backups/backup.log 2>&1
```

The `./backups` folder is mounted into the n8n container at `/backups`. If the export step fails with a permission error, give the container user write access: `sudo chown -R 1000:1000 backups`.

Copy backups off the server, for example with `aws s3 sync backups/ s3://your-bucket/n8n/ --storage-class STANDARD_IA`. If the disk fails, a backup on the same disk goes with it.

**Restore drill** (run one before you need it):

```bash
docker compose stop n8n n8n-worker
docker compose exec -T postgres pg_restore -U n8n -d n8n --clean --if-exists < backups/<stamp>/n8n.dump
docker compose exec -T postgres pg_restore -U n8n -d automation --clean --if-exists < backups/<stamp>/automation.dump
docker compose start n8n n8n-worker
```

## 5. Upgrading n8n

1. Read the release notes and breaking-changes page for every version between yours and the target.
2. Run `./scripts/backup.sh`.
3. Set the new `N8N_VERSION` in `.env`.
4. `docker compose pull n8n n8n-worker && docker compose up -d`. The main instance runs database migrations on start. Workers use the same image tag, so versions never drift.
5. Watch `docker compose logs -f n8n` until the editor is reachable. Then open the workflows that use AI and community nodes and run each one once.
6. Rollback: restore the backup from step 2 and set the old `N8N_VERSION`. Migrations are not always reversible, which is why step 2 is required.

## 6. Scaling and monitoring

- **More throughput:** `docker compose up -d --scale n8n-worker=3`, or raise `N8N_WORKER_CONCURRENCY`. LLM-heavy workflows spend most of their time waiting on the network, so concurrency of 10 to 20 per worker is usually fine.
- **Heavy webhook traffic:** n8n can also run dedicated webhook processors (`command: webhook`) behind a load balancer. They are left out to keep the stack small.
- **Health:** `GET /healthz` on main. Workers expose the same endpoint inside the network because `QUEUE_HEALTH_CHECK_ACTIVE=true`.
- **Failures:** import `workflows/00-global-error-handler.json` and select it as the *Error Workflow* in every workflow's settings, so failed executions alert the ops Telegram group.
- **Logs:** `docker compose logs -f n8n n8n-worker`. Set `N8N_LOG_LEVEL=debug` temporarily when troubleshooting.
