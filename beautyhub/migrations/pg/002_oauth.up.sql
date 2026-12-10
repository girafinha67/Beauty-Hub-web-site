-- 002_oauth: login com Google e Apple. Uma conta pode ter vários provedores ligados; (provedor, sub) é único.
CREATE TABLE IF NOT EXISTS identities(
  provider TEXT NOT NULL, sub TEXT NOT NULL,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  PRIMARY KEY(provider, sub)
);
CREATE INDEX IF NOT EXISTS identities_acc ON identities(account_id);
