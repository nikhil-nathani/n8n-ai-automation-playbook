-- Fictional rows (example.com addresses) so workflows 04 and 05 have data on a fresh install.
-- Remove before real use: TRUNCATE orders, support_tickets RESTART IDENTITY;
\connect automation

INSERT INTO orders (order_number, customer_email, customer_name, status, total_amount, currency, carrier, tracking_number, created_at, shipped_at, delivered_at) VALUES
  ('ORD-10021', 'ana@example.com',  'Ana Putri',    'delivered', 450000.00,  'IDR', 'JNE',     'JNE000000001', now() - interval '6 days',  now() - interval '5 days',   now() - interval '3 days'),
  ('ORD-10022', 'budi@example.com', 'Budi Santoso', 'shipped',   1250000.00, 'IDR', 'SiCepat', 'SCP000000002', now() - interval '3 days',  now() - interval '2 days',   NULL),
  ('ORD-10023', 'chen@example.com', 'Chen Wei',     'paid',      320000.00,  'IDR', NULL,      NULL,           now() - interval '1 day',   NULL,                        NULL),
  ('ORD-10024', 'dina@example.com', 'Dina Rahma',   'refunded',  780000.00,  'IDR', 'JNE',     'JNE000000004', now() - interval '1 day',   now() - interval '20 hours', NULL),
  ('ORD-10025', 'eko@example.com',  'Eko Prasetyo', 'pending',   99000.00,   'IDR', NULL,      NULL,           now() - interval '2 hours', NULL,                        NULL)
ON CONFLICT (order_number) DO NOTHING;

INSERT INTO support_tickets (customer_email, order_number, category, priority, summary, status, created_at) VALUES
  ('budi@example.com', 'ORD-10022', 'shipping', 'normal', 'Asked for the delivery ETA to Bandung.', 'open', now() - interval '30 hours'),
  ('dina@example.com', 'ORD-10024', 'refund',   'high',   'Refund approved but not yet visible on the card statement.', 'pending', now() - interval '5 hours');
