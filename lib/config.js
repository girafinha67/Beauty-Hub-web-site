'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

// Leitor mínimo de .env (sem dependências)
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* sem .env, tudo bem */ }

const e = process.env;
const prod = e.NODE_ENV === 'production';
const port = +e.PORT || 3000;

module.exports = {
  root,
  prod,
  port,
  baseUrl: (e.BASE_URL || (e.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + e.VERCEL_PROJECT_PRODUCTION_URL : `http://localhost:${port}`)).replace(/\/$/, ''),
  dataDir: path.resolve(root, e.DATA_DIR || 'data'),
  tz: e.APP_TZ || 'America/Sao_Paulo',
  trustProxy: e.TRUST_PROXY === '1',
  cookieSecure: e.COOKIE_SECURE ? e.COOKIE_SECURE === '1' : prod,
  resendKey: e.RESEND_API_KEY || '',
  mailFrom: e.MAIL_FROM || 'HAS BEAUTY <onboarding@resend.dev>',
  /* Confirmação de agendamento por WhatsApp/SMS (Twilio). Sem TWILIO_SID e TWILIO_TOKEN, a mensagem só aparece no log do servidor.
     NOTIFY_CHANNEL: whatsapp | sms | ambos | off. TWILIO_FROM = número SMS (+1...), TWILIO_WA_FROM = número WhatsApp aprovado (whatsapp:+1...). */
  twilioSid: e.TWILIO_SID || '', twilioToken: e.TWILIO_TOKEN || '', twilioFrom: e.TWILIO_FROM || '', twilioWaFrom: e.TWILIO_WA_FROM || '',
  notifyChannel: (e.NOTIFY_CHANNEL || 'whatsapp').toLowerCase(),
  mpToken: e.MP_ACCESS_TOKEN || '',
  mpApi: (e.MP_API_BASE || 'https://api.mercadopago.com').replace(/\/$/, ''),
  contactEmail: e.CONTACT_EMAIL || '',
  /* Cabeçalho com o IP real do cliente. Na Render, a Cloudflare define True-Client-IP e o X-Forwarded-For pode ser falsificado pelo cliente. */
  ipHeader: (e.IP_HEADER || 'true-client-ip').toLowerCase(),
  /* Banco: sem DATABASE_URL usa SQLite (arquivo em DATA_DIR). Com DATABASE_URL (postgres://...) usa PostgreSQL. */
  databaseUrl: e.DATABASE_URL || '',
  pgPoolMax: Math.max(2, +e.PG_POOL_MAX || 10),
  pgSsl: (e.PG_SSL || '').toLowerCase(),            // '', 'require', 'verify' ou 'disable' ('' = o que a URL indicar, ex.: ?sslmode=require)
  pgStatementMs: +e.PG_STATEMENT_TIMEOUT_MS || 15000,
  autoMigrate: e.AUTO_MIGRATE !== '0',               // aplica migrações pendentes ao subir (use 0 se preferir rodar scripts/db-migrate.js à mão)
  slowQueryMs: e.SLOW_QUERY_MS !== undefined && e.SLOW_QUERY_MS !== '' ? Math.max(0, +e.SLOW_QUERY_MS || 0) : 250,
  /* Redis (opcional): cache compartilhado e limites de acesso entre instâncias. Sem REDIS_URL tudo continua por processo, como antes. */
  redisUrl: e.REDIS_URL || '',                       // redis://... ou rediss://... (TLS)
  redisPrefix: e.REDIS_PREFIX || 'bh:',
  redisTimeoutMs: +e.REDIS_TIMEOUT_MS || 150,        // cada comando que passar disso é abandonado e o app segue em modo local
    /* Imagens: sem S3_* usa o disco local (DATA_DIR/uploads). Com S3_* (Cloudflare R2 ou compatível) guarda no bucket. */
  s3Endpoint: e.S3_ENDPOINT || '',                   // R2: https://<ID_DA_CONTA>.r2.cloudflarestorage.com
  s3Bucket: e.S3_BUCKET || '',
  s3AccessKeyId: e.S3_ACCESS_KEY_ID || '',
  s3SecretAccessKey: e.S3_SECRET_ACCESS_KEY || '',
  s3Region: e.S3_REGION || 'auto',
  s3Prefix: (e.S3_PREFIX === undefined ? 'uploads/' : e.S3_PREFIX.replace(/^\/+/, '').replace(/([^/])$/, '$1/')),
  s3TimeoutMs: +e.S3_TIMEOUT_MS || 10000,
  mediaBaseUrl: (e.MEDIA_BASE_URL || '').replace(/\/+$/, ''), // domínio público/CDN do bucket, ex.: https://cdn.seudominio.com.br
  imageOptimize: e.IMAGE_OPTIMIZE !== '0',           // recomprime e redimensiona (precisa do pacote opcional sharp)
  imageMaxPx: +e.IMAGE_MAX_PX || 1600,
  imageQuality: +e.IMAGE_QUALITY || 82,
  imageConcurrency: Math.max(1, +e.IMAGE_CONCURRENCY || 2),
    /* Senhas (scrypt). Cada hash usa 128*N*8 bytes de memória: 2^15 = 32 MiB (~100 ms), 2^17 = 128 MiB (~370 ms, mínimo da OWASP). Suba SCRYPT_LOG_N depois de medir a memória da instância:
     quem entrar a partir daí passa para o custo novo sozinho. HASH_CONCURRENCY limita quantos hashes rodam ao mesmo tempo (memória); acima de HASH_QUEUE_MAX na fila, responde 503. */
  scryptLogN: Math.min(20, Math.max(13, +e.SCRYPT_LOG_N || 15)),
  hashConcurrency: Math.max(1, +e.HASH_CONCURRENCY || 4),
  hashQueueMax: Math.max(1, +e.HASH_QUEUE_MAX || 100),
  /* Desligamento: ao receber SIGTERM a instância avisa o balanceador (/api/ready vira 503), segue atendendo por DRAIN_DELAY_MS, para de aceitar conexões,
     deixa as requisições em andamento terminarem (até SHUTDOWN_TIMEOUT_MS) e só então fecha banco/Redis. Na Render, mantenha DRAIN + TIMEOUT abaixo de maxShutdownDelaySeconds. */
  drainDelayMs: e.DRAIN_DELAY_MS !== undefined && e.DRAIN_DELAY_MS !== '' ? Math.max(0, +e.DRAIN_DELAY_MS) : (/^(production)$/.test(e.NODE_ENV || '') ? 5000 : 300),
  shutdownTimeoutMs: Math.max(1000, +e.SHUTDOWN_TIMEOUT_MS || 20000),
  /* /metrics (formato Prometheus) só existe se METRICS_TOKEN estiver definido; exige "Authorization: Bearer <token>". */
  metricsToken: e.METRICS_TOKEN || '',
  /* Limites por IP (requisições por minuto). Os padrões são folgados porque várias pessoas dividem um IP de operadora. SÓ aumente em STAGING para teste de carga
     (muitas conexões saem de um IP só): em produção, relaxar isto tira uma proteção. */
  rateRead: +e.RATE_LIMIT_READ || 900, rateWrite: +e.RATE_LIMIT_WRITE || 120, rateWebhook: +e.RATE_LIMIT_WEBHOOK || 600,
  /* Login com Google e Apple (OAuth 2.0 / OpenID Connect, fluxo no servidor). Cada provedor só liga quando todas as suas variáveis estão preenchidas. */
  oauthSecret: e.OAUTH_STATE_SECRET || '',            // assina o "state" do login; use um texto longo e fixo (várias instâncias precisam do mesmo)
  oauthLinkByEmail: e.OAUTH_LINK_BY_EMAIL === '1',    // 1 = quem entra com Google/Apple e já tem conta com o mesmo e-mail é ligado a ela (padrão 0: pede para entrar com a senha)
  google: {
    clientId: e.GOOGLE_CLIENT_ID || '', clientSecret: e.GOOGLE_CLIENT_SECRET || '',
    authUrl: e.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: e.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token', jwksUrl: e.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs'
  },
  apple: {
    clientId: e.APPLE_CLIENT_ID || '', teamId: e.APPLE_TEAM_ID || '', keyId: e.APPLE_KEY_ID || '',
    privateKey: (() => { const k = e.APPLE_PRIVATE_KEY || ''; if (!k) return ''; return /BEGIN/.test(k) ? k.replace(/\\n/g, '\n') : Buffer.from(k, 'base64').toString('utf8'); })(),
    authUrl: e.APPLE_AUTH_URL || 'https://appleid.apple.com/auth/authorize', tokenUrl: e.APPLE_TOKEN_URL || 'https://appleid.apple.com/auth/token', jwksUrl: e.APPLE_JWKS_URL || 'https://appleid.apple.com/auth/keys'
  },
  maintenance: e.MAINTENANCE_MODE === '1',           // 1 = só leitura (503 em qualquer escrita): use durante a troca de banco
  /* Segredo de assinatura do webhook do Mercado Pago (opcional). Com ele, avisos sem assinatura válida são ignorados. */
  mpWebhookSecret: e.MP_WEBHOOK_SECRET || '',
  slowMs: e.SLOW_REQUEST_MS !== undefined && e.SLOW_REQUEST_MS !== '' ? Math.max(0, +e.SLOW_REQUEST_MS || 0) : 800 /* 0 = registrar todas as requisições */
};
