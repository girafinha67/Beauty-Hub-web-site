-- 005_waitlist_portfolio: fila de espera da agenda e foto do portfólio ligada a um serviço.
ALTER TABLE photos ADD COLUMN IF NOT EXISTS service_id BIGINT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS waitlist(
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pro_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  service_id BIGINT NOT NULL DEFAULT 0,
  date_from TEXT NOT NULL, date_to TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ativa', notified_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS wl_pro ON waitlist(pro_id, status);
CREATE INDEX IF NOT EXISTS wl_client ON waitlist(client_id, status);
