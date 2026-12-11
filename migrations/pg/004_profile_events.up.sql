-- 004_profile_events: visualizações e cliques no perfil da profissional (estatísticas do "Meu perfil").
-- viewer: id da conta (quando logada) ou um hash do visitante; day: AAAA-MM-DD no fuso do negócio.
CREATE TABLE IF NOT EXISTS profile_events(
  id BIGSERIAL PRIMARY KEY,
  pro_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  viewer TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pev_pro ON profile_events(pro_id, day, kind);
