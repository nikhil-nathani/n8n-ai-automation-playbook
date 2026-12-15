-- Runs once, when the Postgres volume is first created.
-- n8n keeps its own tables in the "n8n" database; the business data the workflows
-- read and write lives in "automation", so it can be backed up and permissioned separately.

CREATE DATABASE automation;
\connect automation

CREATE EXTENSION IF NOT EXISTS vector;

-- Leads from web forms (workflow 01) and WhatsApp (workflow 06).
-- contact_key lets one person be a single row whether they arrive by email or by phone.
CREATE TABLE IF NOT EXISTS leads (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        text,
  phone        text,
  contact_key  text GENERATED ALWAYS AS (COALESCE(lower(email), phone)) STORED UNIQUE,
  name         text,
  company      text,
  role         text,
  city         text,
  source       text,
  message      text,
  budget          numeric(16, 2),
  budget_currency char(3),
  score        integer CHECK (score BETWEEN 0 AND 100),
  tier         text NOT NULL DEFAULT 'needs_review'
               CHECK (tier IN ('hot', 'warm', 'cold', 'needs_review')),
  reasons      text,
  next_step    text,
  scored_by    text,
  received_at  timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS leads_received_at_idx ON leads (received_at);

-- Orders and tickets (workflows 04 and 05).
CREATE TABLE IF NOT EXISTS orders (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_number    text NOT NULL UNIQUE,
  customer_email  text NOT NULL,
  customer_name   text,
  status          text NOT NULL
                  CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled', 'refunded')),
  total_amount    numeric(14, 2) NOT NULL,
  currency        char(3) NOT NULL,
  carrier         text,
  tracking_number text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  shipped_at      timestamptz,
  delivered_at    timestamptz
);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at);
CREATE INDEX IF NOT EXISTS orders_lookup_idx ON orders (upper(order_number), lower(customer_email));

CREATE TABLE IF NOT EXISTS support_tickets (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_ref      text NOT NULL UNIQUE
                  DEFAULT ('TCK-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(md5(random()::text), 1, 6))),
  customer_email  text,
  order_number    text,
  category        text NOT NULL DEFAULT 'other'
                  CHECK (category IN ('shipping', 'refund', 'product', 'billing', 'account', 'other')),
  priority        text NOT NULL DEFAULT 'normal'
                  CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  summary         text NOT NULL,
  status          text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'pending', 'resolved', 'closed')),
  created_by      text NOT NULL DEFAULT 'ai-agent',
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz
);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets (status, created_at);

-- Supplier invoices (workflow 03). dedupe_key = supplier tax ID (VAT ID, GST no., ABN, TRN, NPWP, ...) or
-- normalised vendor name, plus invoice number. total_base is total_amount converted to base_currency.
CREATE TABLE IF NOT EXISTS ap_invoices (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dedupe_key      text NOT NULL UNIQUE,
  vendor_name     text NOT NULL,
  vendor_tax_id   text,
  invoice_number  text NOT NULL,
  invoice_date    date NOT NULL,
  due_date        date,
  currency        char(3) NOT NULL,
  total_amount    numeric(16, 2) NOT NULL,
  total_base      numeric(16, 2) NOT NULL,
  base_currency   char(3) NOT NULL,
  file_name       text,
  email_from      text,
  status          text NOT NULL DEFAULT 'pending_approval'
                  CHECK (status IN ('pending_approval', 'approved_for_payment', 'rejected', 'paid')),
  decided_by      text,
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ap_invoices_status_due_idx ON ap_invoices (status, due_date);

-- WhatsApp message IDs already answered (workflow 06). Meta retries webhooks.
CREATE TABLE IF NOT EXISTS wa_processed_messages (
  message_id   text PRIMARY KEY,
  wa_id        text,
  received_at  timestamptz NOT NULL DEFAULT now()
);

-- Created by n8n nodes on first use: n8n_chat_histories, whatsapp_chat_histories, faq_vectors.
