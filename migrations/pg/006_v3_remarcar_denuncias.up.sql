-- 006_v3_remarcar_denuncias (v3.0.0): remarcação de agendamento, resposta da profissional às avaliações, anúncio pausado e denúncias.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reschedules BIGINT NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_text TEXT NOT NULL DEFAULT '';
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reply_at TEXT NOT NULL DEFAULT '';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS paused BIGINT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS reports(
  id BIGSERIAL PRIMARY KEY,
  reporter_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, ref TEXT NOT NULL, motivo TEXT NOT NULL, detalhe TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aberta', created_at TEXT NOT NULL,
  handled_by BIGINT REFERENCES accounts(id) ON DELETE SET NULL, handled_at TEXT
);
CREATE INDEX IF NOT EXISTS reports_status ON reports(status, id);
CREATE INDEX IF NOT EXISTS reports_target ON reports(tipo, ref);
