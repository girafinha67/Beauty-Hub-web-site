'use strict';
/* Verificação do bucket REAL (R2/S3) com as suas credenciais, antes de confiar nele em produção. Cria um objeto de teste, lê, lista, confere e apaga.
     S3_ENDPOINT=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... node scripts/storage-smoke.js
   Não mexe em nenhuma imagem do site: usa a chave "__smoke/<aleatório>.txt". Sai com erro se qualquer passo falhar. */
const crypto = require('node:crypto');
const storage = require('../lib/storage');

(async () => {
  if (!storage.isS3) throw new Error('Defina S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY.');
  const c = storage.client, key = `__smoke/${crypto.randomBytes(8).toString('hex')}.txt`, body = Buffer.from('beauty-hub smoke ' + new Date().toISOString() + ' ç ã 💅');
  const md5 = crypto.createHash('md5').update(body).digest('hex');
  let failed = 0;
  const step = async (nome, fn) => { const t = Date.now(); try { const r = await fn(); console.log(`  OK    ${nome} (${Date.now() - t} ms)${r ? ' ' + r : ''}`); } catch (e) { failed++; console.log(`  FALHA ${nome}: ${String(e.message).slice(0, 220)}`); } };
  console.log(`Bucket: ${storage.client.bucket} em ${storage.client.endpoint} (região ${storage.client.region})`);
  await step('gravar (PUT) com Content-Type e Cache-Control', async () => { const r = await c.put(key, body, { contentType: 'text/plain', cacheControl: 'public, max-age=31536000, immutable' }); if (/^[a-f0-9]{32}$/.test(r.etag) && r.etag !== md5) throw new Error('ETag diferente do MD5 enviado'); return 'etag ' + r.etag; });
  await step('consultar (HEAD): tamanho e tipo', async () => { const h = await c.head(key); if (!h || h.size !== body.length) throw new Error('tamanho diferente ou objeto ausente'); return `${h.size} bytes, ${h.type}`; });
  await step('ler (GET) e comparar o conteúdo', async () => { const r = await c.get(key); const got = Buffer.from(await r.arrayBuffer()); if (!got.equals(body)) throw new Error('conteúdo diferente'); });
  await step('listar (LIST) com prefixo', async () => { let n = 0; for await (const o of c.list('__smoke/')) if (o.key === key) n++; if (n !== 1) throw new Error('objeto não apareceu na listagem'); });
  await step('apagar (DELETE) e confirmar', async () => { await c.del(key); if (await c.head(key)) throw new Error('o objeto continua existindo'); });
  await step('assinatura errada é recusada (segurança do token)', async () => { const { S3 } = require('../lib/s3'); const bad = new S3({ endpoint: c.endpoint, bucket: c.bucket, accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey + 'x', region: c.region, retries: 0 }); try { await bad.put(key + '.x', body); } catch (e) { if (/HTTP 40[13]/.test(e.message)) return; throw e; } await c.del(key + '.x'); throw new Error('o servidor aceitou uma assinatura inválida'); });
  console.log(failed ? `\n${failed} passo(s) falharam: NÃO use este bucket em produção até resolver.` : '\nTudo certo: o bucket funciona com este app. Próximo passo: node scripts/files-migrate.js --dry-run');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
