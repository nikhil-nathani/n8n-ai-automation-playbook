-- Fictional rows (example.com addresses, made-up people) so workflows 04 and 05 have data on a
-- fresh install. Amounts are in USD, the currency of the default INTL preset; if you switch
-- region, change the currency column or the digest will count no revenue.
-- Remove before real use: TRUNCATE orders, support_tickets RESTART IDENTITY;
\connect automation

INSERT INTO orders (order_number, customer_email, customer_name, status, total_amount, currency, carrier, tracking_number, created_at, shipped_at, delivered_at) VALUES
  ('ORD-10021', 'maya@example.com',   'Maya Lindqvist', 'delivered', 129.00, 'USD', 'DHL',   'DHL0000000001', now() - interval '6 days',  now() - interval '5 days',   now() - interval '3 days'),
  ('ORD-10022', 'daniel@example.com', 'Daniel Okafor',  'shipped',   342.50, 'USD', 'UPS',   '1Z0000000002',  now() - interval '3 days',  now() - interval '2 days',   NULL),
  ('ORD-10023', 'chen@example.com',   'Chen Wei',       'paid',       88.90, 'USD', NULL,    NULL,            now() - interval '1 day',   NULL,                        NULL),
  ('ORD-10024', 'sofia@example.com',  'Sofia Rossi',    'refunded',  215.00, 'USD', 'FedEx', 'FDX0000000004', now() - interval '1 day',   now() - interval '20 hours', NULL),
  ('ORD-10025', 'omar@example.com',   'Omar Haddad',    'pending',    24.99, 'USD', NULL,    NULL,            now() - interval '2 hours', NULL,                        NULL)
ON CONFLICT (order_number) DO NOTHING;

INSERT INTO support_tickets (customer_email, order_number, category, priority, summary, status, created_at) VALUES
  ('daniel@example.com', 'ORD-10022', 'shipping', 'normal', 'Asked for the delivery ETA to Rotterdam.', 'open', now() - interval '30 hours'),
  ('sofia@example.com',  'ORD-10024', 'refund',   'high',   'Refund approved but not yet visible on the card statement.', 'pending', now() - interval '5 hours');
