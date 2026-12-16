-- 007_moderacao_ia (v3.1.0): casos, histórico, punições, contestações e consumo da Workers AI.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS mod_hidden BIGINT NOT NULL DEFAULT 0;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS mod_hidden BIGINT NOT NULL DEFAULT 0;
ALTER TABLE replies ADD COLUMN IF NOT EXISTS mod_hidden BIGINT NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS mod_hidden BIGINT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS mod_cases(
  id BIGSERIAL PRIMARY KEY,
  tipo TEXT NOT NULL, ref TEXT NOT NULL,
  target_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL, evidence TEXT NOT NULL, evidence_sig TEXT NOT NULL,
  motivo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'na_fila',
  decision TEXT NOT NULL DEFAULT '', decided_kind TEXT NOT NULL DEFAULT '', decided_by BIGINT,
  ai_decision TEXT NOT NULL DEFAULT '', ai_confidence DOUBLE PRECISION, ai_rule TEXT NOT NULL DEFAULT '', ai_rationale TEXT NOT NULL DEFAULT '',
  review_reason TEXT NOT NULL DEFAULT '', priority BIGINT NOT NULL DEFAULT 0, attempts BIGINT NOT NULL DEFAULT 0,
  next_at BIGINT NOT NULL DEFAULT 0, locked_at BIGINT NOT NULL DEFAULT 0, hidden_prev TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_at TEXT NOT NULL DEFAULT '',
  UNIQUE(tipo, ref, content_hash)
);
CREATE INDEX IF NOT EXISTS mod_cases_queue ON mod_cases(status, next_at);
CREATE INDEX IF NOT EXISTS mod_cases_target ON mod_cases(target_id);
CREATE TABLE IF NOT EXISTS mod_case_reports(
  case_id BIGINT NOT NULL REFERENCES mod_cases(id) ON DELETE CASCADE,
  report_id BIGINT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  PRIMARY KEY(case_id, report_id)
);
CREATE INDEX IF NOT EXISTS mod_case_reports_report ON mod_case_reports(report_id);
CREATE TABLE IF NOT EXISTS mod_events(
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES mod_cases(id) ON DELETE CASCADE,
  actor TEXT NOT NULL, actor_id BIGINT, action TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mod_events_case ON mod_events(case_id, id);
CREATE TABLE IF NOT EXISTS mod_sanctions(
  id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  case_id BIGINT REFERENCES mod_cases(id) ON DELETE SET NULL,
  kind TEXT NOT NULL, days BIGINT NOT NULL DEFAULT 0, rule_title TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
  ends_at TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, created_by BIGINT, created_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT '', revoked_by BIGINT
);
CREATE INDEX IF NOT EXISTS mod_sanctions_acc ON mod_sanctions(account_id, revoked_at);
CREATE UNIQUE INDEX IF NOT EXISTS mod_sanctions_once ON mod_sanctions(case_id, account_id) WHERE revoked_at='';
CREATE TABLE IF NOT EXISTS mod_appeals(
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES mod_cases(id) ON DELETE CASCADE,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  texto TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aberta', resposta TEXT NOT NULL DEFAULT '',
  decided_by BIGINT, decided_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  UNIQUE(case_id, account_id)
);
CREATE TABLE IF NOT EXISTS mod_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mod_usage(
  day TEXT PRIMARY KEY, neurons DOUBLE PRECISION NOT NULL DEFAULT 0, calls BIGINT NOT NULL DEFAULT 0,
  errors BIGINT NOT NULL DEFAULT 0, blocked_until BIGINT NOT NULL DEFAULT 0
);
