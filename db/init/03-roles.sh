#!/usr/bin/env bash
# Least-privilege roles for the "automation" database.
#   automation_app     read/write on business tables; may create tables (n8n creates chat
#                      memory and vector tables on first use)
#   automation_reader  SELECT only, for the support agent's order lookup and the KPI digest
# The postgres image may source this file instead of executing it, so it avoids `exit` and `set -e`.

if [ -z "${AUTOMATION_APP_PASSWORD:-}" ] || [ -z "${AUTOMATION_READER_PASSWORD:-}" ]; then
  echo "03-roles.sh: AUTOMATION_APP_PASSWORD or AUTOMATION_READER_PASSWORD is empty; roles not created"
else
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname automation \
    -v app_pw="$AUTOMATION_APP_PASSWORD" \
    -v reader_pw="$AUTOMATION_READER_PASSWORD" \
    -v n8n_db="$POSTGRES_DB" <<'SQL'
CREATE ROLE automation_app LOGIN PASSWORD :'app_pw';
CREATE ROLE automation_reader LOGIN PASSWORD :'reader_pw';

REVOKE CONNECT ON DATABASE automation FROM PUBLIC;
REVOKE CONNECT ON DATABASE :"n8n_db" FROM PUBLIC;
GRANT CONNECT ON DATABASE automation TO automation_app, automation_reader;

GRANT USAGE, CREATE ON SCHEMA public TO automation_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO automation_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO automation_app;

GRANT USAGE ON SCHEMA public TO automation_reader;
GRANT SELECT ON orders, leads, support_tickets, ap_invoices TO automation_reader;
SQL
fi
