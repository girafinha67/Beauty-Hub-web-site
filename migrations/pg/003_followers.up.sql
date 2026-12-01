-- 003_followers: sistema de seguidores.
-- created_at: quando a pessoa começou a seguir (ordem da lista). follow_notes: guarda que o aviso "começou a seguir você" já foi
-- enviado para aquele par, para seguir e deixar de seguir várias vezes não gerar uma notificação nova a cada vez.
ALTER TABLE follows ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS follow_notes(
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pro_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  PRIMARY KEY(account_id, pro_id)
);
CREATE INDEX IF NOT EXISTS follows_acc ON follows(account_id);
-- limpa o spam que já existia: avisos de seguidor repetidos (mesmo texto, mesma conta) ficam só com o mais antigo
DELETE FROM notifications WHERE kind='follow' AND id NOT IN (SELECT MIN(id) FROM notifications WHERE kind='follow' GROUP BY account_id, text);
