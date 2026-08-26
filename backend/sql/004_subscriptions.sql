-- VoltAegis subscription entitlements (additive; does not alter existing tables).
CREATE SCHEMA IF NOT EXISTS project_nano_sandbox;

CREATE TABLE IF NOT EXISTS project_nano_sandbox.subscriptions (
  user_id TEXT PRIMARY KEY,
  email TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'free',
  price_id TEXT,
  current_period_end DOUBLE PRECISION,
  updated_at DOUBLE PRECISION NOT NULL
);
