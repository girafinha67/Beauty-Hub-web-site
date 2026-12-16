# HAS BEAUTY — site + backend

Site completo com servidor próprio. **Nada é simulado**: contas, perfis, agendamentos, mensagens, avaliações, anúncios, planos e painel admin ficam num banco de dados (SQLite) e passam pelo servidor.

## Rodar

Requer **Node 22.5 ou mais novo** (não precisa de `npm install`: não há dependências).

```bash
cp .env.example .env     # opcional
npm start                # http://localhost:3000
```

Primeira administradora: crie a conta pelo site e depois rode

```bash
npm run make-admin -- email@dominio.com
```

O link "Painel administrativo" aparece no menu dessa conta.

## O que o servidor faz

| Área | Como funciona |
|---|---|
| Conta | Cadastro com CPF/CNPJ validado no servidor, senha com scrypt, sessão em cookie HttpOnly, limite de tentativas de login, redefinição de senha por e-mail, exclusão da própria conta (LGPD) |
| Perfil | Endereço, serviços, horários, contatos; foto e galeria enviadas de verdade (JPG/PNG/WebP, conferidas pelo conteúdo do arquivo) |
| Busca | Só aparecem profissionais reais com perfil completo; filtros, favoritos e seguidores salvos por conta |
| Agendamento | Horários livres calculados no servidor (dias, expediente, duração do serviço, conflitos); a profissional confirma, recusa ou conclui; o cliente cancela |
| Avaliações | Só quem teve atendimento concluído avalia, uma vez; depende do plano da profissional; admin pode remover |
| Mensagens | Conversa entre contas, contador de não lidas, atualização automática |
| Notificações | Geradas pelos eventos reais (pedido de horário, confirmação, mensagem, aprovação, pagamento…) |
| Planos | Cadastro de divulgação → análise do admin → pagamento → recursos do plano liberados (selo, galeria, avaliações, link de agenda, prioridade). Planos e permissões são editáveis no admin |
| Anúncios | Cursos, eventos, campeonatos, lojas, marcas, tecnologia e meetups criados por quem tem cadastro aprovado do tipo certo; aprovados pelo admin |
| Publicações | A profissional publica texto, com foto opcional; aparecem na aba Publicações do perfil público (abas Publicações / Sobre / Avaliações, barra fixa com preço e botão de horário); admin pode excluir |
| Network | Grupos, conversas e respostas reais, com moderação |
| Admin | Visão geral, cadastros (aprovar, recusar, suspender, confirmar pagamento, verificar), conteúdo, planos, moderação — só para contas administradoras |

## Configurar (arquivo `.env`)

- `BASE_URL`, `NODE_ENV=production` (cookie Secure + HSTS; use HTTPS), `TRUST_PROXY=1` atrás de proxy.
- `DATA_DIR`: pasta do banco e das fotos. **Em hospedagem, aponte para um disco persistente** e faça backup dela.
- `RESEND_API_KEY` e `MAIL_FROM`: e-mails de redefinição de senha. Sem a chave, o link aparece só no log do servidor.
- `MP_ACCESS_TOKEN`: pagamento dos planos pelo Mercado Pago (Checkout Pro). O servidor cria o checkout, recebe o aviso em `/api/webhooks/mercadopago` e **confere o pagamento direto na API** antes de liberar o plano (valor e referência). Sem o token, o botão de pagar some e o admin confirma o pagamento manualmente.
- `CONTACT_EMAIL`: aparece na página Contato (sem ele, o link Contato some).
- Textos de **Termos de uso** e **Privacidade**: arquivos em `content/`. São rascunhos; peça revisão jurídica antes de publicar.

## Produção

- `GET /api/health` para monitoramento; `Dockerfile` e `render.yaml` prontos (disco persistente em `/data`).
- Rotinas automáticas (a cada hora): aviso de plano vencendo/vencido, lembrete de atendimento no dia anterior, backup diário do banco em `DATA_DIR/backups` (guarda 7) e limpeza.
- Respostas de texto comprimidas (gzip) e encerramento seguro do banco ao parar o servidor.

## Editar o site (front-end)

Os fontes ficam em `web/src`. Depois de mexer, gere os arquivos servidos:

```bash
npm run build     # escreve public/index.html, styles.css e app.js
```

## Testes

```bash
npm test                  # API no SQLite: 32 testes (6 de migração só rodam com PostgreSQL: npm run test:pg)
python3 test/e2e.py       # navegador de verdade (Playwright + Chromium): fluxo completo e erros de console/CSP
```

## Limites conhecidos

- Um único servidor em produção: banco (etapa 3), cache/limites (etapa 4) e imagens (etapa 5) já podem ser externos e compartilhados, mas o disco persistente do `render.yaml` e a validação por teste de carga em staging ainda impedem declarar várias instâncias prontas.
- Mensagens e contadores atualizam por consulta periódica (5 s / 30 s), não em tempo real.
- O pagamento pelo Mercado Pago foi testado contra um simulador local; faça uma compra de teste com as suas credenciais antes de abrir ao público.
- Endereço e CEP usam os serviços públicos Nominatim e ViaCEP direto do navegador.

## Etapa 0 — desempenho, segurança e observabilidade (sem serviços externos)

Mudanças compatíveis: nenhuma rota, tela ou formato de dados foi removido. Respostas de listas ganharam campos extras (`total`, `offset`, `limit`).

**Desempenho**
- Perfil `/api/pros/:id` consulta só os dados do próprio perfil (antes varria serviços, posts e avaliações de toda a base).
- Novos índices (criados sozinhos na próxima inicialização; `IF NOT EXISTS`, sem tocar nos dados): interesses, seguidores, conversas, mensagens não lidas, respostas, anúncios, grupos, agendamentos, cadastros e pagamentos.
- Cache de consultas preparadas com teto (antes crescia a cada perfil visitado).
- Planos em cache curto; escritas de chat/notificações não zeram mais o cache de leitura.
- Cache de respostas **públicas** (GET sem login) por 5 s em `/api/pros`, `/api/pros/:id`, `/api/radar`, `/api/listings`, `/api/network`, invalidado por qualquer escrita. Com várias instâncias, cada uma enxerga escritas das outras só após esses 5 s; o Redis (etapa 2) troca isso por invalidação compartilhada.
- Paginação opcional: `/api/pros?limit=&offset=` (máx. 200) e `/api/listings?limit=&offset=` (máx. 500). Sem parâmetros, o comportamento é o mesmo de antes. `/api/search` limita a 200 itens por tipo.
- Upload grava sem travar o servidor; 8 threads para scrypt/arquivos (`UV_THREADPOOL_SIZE`, só se você não definir).

**Segurança**
- IP do cliente: com `TRUST_PROXY=1`, usa o cabeçalho `True-Client-IP` (Cloudflare, na Render). O `X-Forwarded-For` só é reserva, porque a Render apenas acrescenta valores a ele e o cliente consegue forjá-lo. **Confira em staging** (ver abaixo).
- Limite de login por IP+e-mail (8/15 min) e teto por e-mail (40/15 min): ninguém trava a conta de outra pessoa.
- Webhook do Mercado Pago: limite próprio por IP e, se `MP_WEBHOOK_SECRET` estiver definido, exige assinatura `x-signature` válida (HMAC). Sem a variável, continua como antes (o pagamento é sempre reconferido na API do MP). A verificação foi testada com assinatura calculada por nós, **não** com um webhook real do Mercado Pago: valide com um pagamento de teste.
- Imagens: confere a estrutura do arquivo (JPG/PNG/WebP corrompido é rejeitado com 415) e remove EXIF/GPS, comentários e textos. O JPEG mantém só a orientação. Ainda **não** decodifica nem recodifica pixels (isso pede biblioteca nativa; fica para a etapa de arquivos).

**Observabilidade**
- `GET /api/admin/metrics` (só admin): latência p50/p95/p99, requisições, erros 5xx, 429, atraso do event loop, CPU, memória, falhas de upload e rotas mais lentas. É por processo e zera ao reiniciar. Não guarda IP, e-mail nem parâmetros.
- `GET /api/ready` responde 503 durante o desligamento (para o balanceador tirar a instância); `/api/health` segue como liveness.
- Logs em JSON de uma linha para requisições lentas (`SLOW_REQUEST_MS`, padrão 800) e erros 5xx, só com método, rota (padrão) e tempo.

**Variáveis novas (todas opcionais)**
| Variável | Para quê |
|---|---|
| `IP_HEADER` | Cabeçalho com o IP real (padrão `true-client-ip`) |
| `MP_WEBHOOK_SECRET` | Segredo de assinatura do webhook do Mercado Pago (painel do MP → Webhooks) |
| `SLOW_REQUEST_MS` | Limite para registrar requisição lenta (padrão 800) |

**Conferir o IP real na Render (staging)**: com `TRUST_PROXY=1`, envie mais de 30 tentativas de login com e-mails diferentes e um `X-Forwarded-For` aleatório em cada uma. Se começar a responder 429 por volta da 31ª, o limite está usando o IP real. Se nunca responder 429, o `True-Client-IP` não está chegando: ajuste `IP_HEADER`.

**Ainda não resolvido (próximas etapas)**: SQLite síncrono em um único processo, disco persistente (impede várias instâncias na Render), cache e limites por processo, imagens no disco local, CPF/CNPJ em texto puro, `/api/me` com muitas consultas por chamada. Nenhum resultado aqui comprova capacidade para 10.000 usuários simultâneos.

## Etapa 3 — Banco de dados: PostgreSQL opcional, SQLite continua padrão

O HAS BEAUTY agora fala com o banco por uma camada única e assíncrona (`lib/db.js`) com dois drivers. **Sem `DATABASE_URL` nada muda: segue em SQLite, no disco.** Com `DATABASE_URL=postgres://...` passa a usar PostgreSQL. As mesmas rotas, telas e regras valem nos dois (a suíte de testes roda inteira nos dois bancos).

**O que mudou no código**
- `lib/db.js` (`one`, `all`, `run`, `tx`, `lock`): tudo assíncrono. Dentro de `tx(async () => {...})` as chamadas usam sozinhas a conexão da transação.
- SQL portátil: colunas `"desc"` e `"end"` entre aspas, e-mail e nome de grupo comparados com `lower()`, aliases explícitos, `ON CONFLICT DO NOTHING` no lugar de `INSERT OR IGNORE`. Índice único em `lower(email)` nos dois bancos.
- Transações onde a consistência importa: **pagamento** (registro + extensão do plano + aviso, com trava por cadastro), **agendamento** (trava por profissional: dois pedidos no mesmo horário viram um só e o outro recebe 409), **mensagem** (inserir + atualizar a conversa). Mudança de status de agendamento só vale se o status ainda for o esperado. E-mail duplicado em cadastros simultâneos devolve a mensagem normal em vez de erro 500.
- Esquema do PostgreSQL versionado em `migrations/pg/` (`up` e `down`), aplicado sozinho ao subir (`AUTO_MIGRATE=0` desliga). Datas continuam texto ISO e flags 0/1: os dados passam sem conversão.
- `/api/admin/metrics` agora inclui o banco: consultas, consultas lentas (`SLOW_QUERY_MS`, padrão 250 ms), erros e, no PostgreSQL, conexões do pool (total, ociosas, esperando).
- `MAINTENANCE_MODE=1`: o site continua lendo, mas toda escrita responde 503 (use durante a troca de banco).
- Rotinas de aviso (plano vencendo, lembrete) marcam o que enviaram no banco: com várias instâncias, só uma envia cada aviso. O backup diário em arquivo só existe no SQLite; no PostgreSQL use os backups do serviço gerenciado.

**Variáveis novas (todas opcionais)**
| Variável | Para quê |
|---|---|
| `DATABASE_URL` | URL do PostgreSQL. Vazia = SQLite |
| `PG_POOL_MAX` | Conexões por instância (padrão 10) |
| `PG_SSL` | `require` (sem validar certificado), `verify` ou `disable`. Vazio = o que a URL indicar (`?sslmode=require`) |
| `PG_STATEMENT_TIMEOUT_MS` | Corta consulta que passa disso (padrão 15000) |
| `AUTO_MIGRATE` | `0` = não aplica migrações ao subir (rode `npm run db:migrate up`) |
| `SLOW_QUERY_MS` | Limite para registrar consulta lenta (padrão 250) |
| `MAINTENANCE_MODE` | `1` = só leitura |

**Comandos**
```
npm test                 # suíte no SQLite (os testes de migração são pulados)
npm run test:pg          # suíte no PostgreSQL: PG_ADMIN_URL=postgres://usuario:senha@host:5432/postgres (precisa criar bancos; use um servidor de teste, NUNCA o de produção)
npm run db:migrate status|up|down --yes
npm run db:copy sqlite-to-pg --sqlite data/beautyhub.db [--dry-run]
npm run db:copy verify --sqlite data/beautyhub.db
npm run db:copy pg-to-sqlite --out data/volta.db
```

### Migrar para PostgreSQL (roteiro)
Nada abaixo apaga o SQLite. As ferramentas só leem a origem e recusam destino que não esteja vazio.

1. **Crie o PostgreSQL** (na Render: *New → PostgreSQL*, mesma região do serviço) e copie a **URL interna**. Confirme no painel do plano o limite de conexões e os backups automáticos antes de contratar.
2. **Ensaio sem risco**, de uma máquina com acesso ao banco (ou pelo *Shell* da Render) e com uma **cópia** do `beautyhub.db` (pasta `backups` do disco):
   ```
   DATABASE_URL=postgres://... npm run db:migrate up
   DATABASE_URL=postgres://... npm run db:copy sqlite-to-pg --sqlite beautyhub.db --dry-run
   ```
   A simulação copia tudo, confere contagem e checksum de cada tabela e **desfaz**. Corrija o que ela apontar (registros órfãos, texto com caractere NUL, coluna a mais na origem). Meça quanto tempo levou: é a duração da janela de manutenção.
3. **Janela de manutenção:** defina `MAINTENANCE_MODE=1` no serviço atual e aguarde o redeploy. Tire uma cópia nova do banco.
4. **Migração real:** `npm run db:copy sqlite-to-pg --sqlite <cópia>` e depois `npm run db:copy verify --sqlite <cópia>` (deve dizer "Bancos idênticos").
5. **Virada:** defina `DATABASE_URL` (e `PG_SSL` se usar a URL externa), remova `MAINTENANCE_MODE`, redeploy. Confira `/api/health`, `/api/admin/metrics` (driver `postgres`), entrar numa conta, abrir um perfil, fazer um agendamento de teste.
6. **Rollback:** antes de aceitar escritas novas, basta **remover `DATABASE_URL`**: o app volta ao SQLite com os dados do passo 3. Se já houve escritas no PostgreSQL, gere o arquivo de volta com `npm run db:copy pg-to-sqlite --out volta.db` (confere antes de gravar), ponha-o como `beautyhub.db` no disco e remova `DATABASE_URL`.
7. Só apague o SQLite antigo depois de dias de operação estável e backup do PostgreSQL confirmado.

**Atenção**
- **Isto ainda não permite várias instâncias.** Enquanto as imagens forem para o disco local (etapa 5) e o disco persistente existir, o serviço continua em uma instância na Render. O PostgreSQL é o primeiro passo, não o último.
- **Uma instância no PostgreSQL não é mais rápida que no SQLite**: cada consulta vira uma ida e volta de rede. O ganho é poder escalar horizontalmente e não travar o servidor durante consultas. No sandbox de desenvolvimento (1 núcleo dividido com o banco) o `/api/me` fez ~270–370 req/s no PostgreSQL contra ~1.700–2.000 no SQLite; esses números **não representam a Render**, mas mostram que o próximo passo é reduzir consultas por requisição (e o cache compartilhado da etapa 4).
- Com `DATABASE_URL` definida e o PostgreSQL fora do ar, o servidor **não sobe** e encerra com erro (de propósito: cair silenciosamente para o SQLite serviria dados velhos). Já `DATABASE_URL` ausente é o modo SQLite normal.
- Atrás de um pooler (PgBouncer em modo *transaction*), rode as migrações por conexão direta: elas usam trava de sessão.
- Não validado: comportamento no PostgreSQL gerenciado da Render (SSL, latência, limites de conexão) e com os dados reais. Os testes usaram PostgreSQL 18 local e dados sintéticos.

## Etapa 4 — Redis opcional: cache e limites de acesso compartilhados

Com `REDIS_URL` definida, as instâncias passam a dividir o cache de respostas públicas e os contadores de limite de acesso. **Sem `REDIS_URL`, tudo funciona como antes, por processo.** O Redis nunca é obrigatório: se ele não existir, não subir ou cair, o app continua atendendo em modo local.

**O que o Redis faz**
- **Limites de acesso globais:** login, cadastro, "esqueci a senha", chat, publicações e o limite por IP de todas as rotas contam no Redis. Antes, cada instância contava sozinha (com 3 instâncias o limite real de login seria 3 vezes maior). Chaves guardam só um hash (nunca e-mail ou IP em claro).
- **Cache compartilhado de respostas públicas** (`/api/pros`, `/api/pros/:id`, `/api/radar`, `/api/listings`, `/api/network`; só visitante sem login): memória do processo + Redis. Uma escrita sobe um contador global e avisa as outras instâncias por pub/sub, então elas descartam o cache em milissegundos (medido: <1,5 s no teste de duas instâncias; sem Redis seria até 5 s). Quem escreve só recebe a resposta depois de a invalidação sair, então lê o dado novo.
- **Proteção contra avalanche:** pedidos idênticos simultâneos viram **um** cálculo por processo e, com Redis, um por todas as instâncias (trava `SET NX`; quem perde espera até ~300 ms pelo resultado e só calcula sozinho se ele não aparecer). Medido: 40 pedidos iguais em paralelo = 1 consulta ao banco.

**Quando o Redis falha (contingência)**
- Cada comando tem timeout de 150 ms (`REDIS_TIMEOUT_MS`); após 3 falhas seguidas o app para de tentar por 3 s (disjuntor) e usa o modo local, sem fila de espera. Reconecta sozinho e volta a usar o Redis.
- Limites passam a ser **por instância** enquanto o Redis estiver fora (continuam protegendo, só deixam de ser globais). Cache vira só memória local. Escritas, login, agendamento e pagamento não dependem do Redis.
- Se uma mensagem de invalidação se perder, o desvio é limitado: confirmação do contador global a cada 2 s, descarte total do cache ao reconectar e validade curta (5 s) das entradas.
- Se `REDIS_URL` estiver definida mas o Redis não responder ao subir, o servidor sobe em modo local (ao contrário do PostgreSQL, que é a fonte dos dados e por isso derruba o processo).

**Variáveis novas (opcionais)**
| Variável | Para quê |
|---|---|
| `REDIS_URL` | `redis://...` (interna da Render) ou `rediss://...` (TLS). Vazia = sem Redis |
| `REDIS_PREFIX` | Prefixo das chaves (padrão `bh:`). Use um por ambiente se dividir o mesmo Redis |
| `REDIS_TIMEOUT_MS` | Timeout por comando (padrão 150) |

**Na Render (conferido na documentação em nov/2026):** *New → Key Value* na **mesma região** do serviço (hoje roda Valkey 8, compatível com Redis); use a URL **interna** (`redis://...`), que só funciona entre serviços da mesma região e, por padrão, sem senha. A URL externa (`rediss://`) exige liberar acesso externo e faixas de IP. Política de memória: escolha `allkeys-lru` (é só cache e contadores; perder tudo é seguro, apenas zera os limites e o cache). Persistência não é necessária. No `render.yaml` há um bloco comentado com `fromService`.

**Observabilidade:** `/api/admin/metrics` mostra `redis` (ativo, status, comandos ok, erros, quantas vezes caiu para o modo local, contagens de limite em Redis vs local) e `cache` (acertos em memória, acertos no Redis, cálculos, pedidos juntados, esperas por trava). As métricas continuam **por instância**.

**Custo e limites do que foi medido**
- Cada requisição agora faz um comando ao Redis (limite por IP). No sandbox (1 núcleo dividido com o Redis) isso custou ~20% de vazão em `/api/health` (10,8 mil → 8,6 mil req/s) e na lista cacheada. Na Render o custo será a latência da rede privada por requisição (não medida).
- Testado com Redis 7.0.15 (local) e `ioredis` 6, incluindo: 2 instâncias reais com o mesmo PostgreSQL e Redis, queda e volta do Redis com as duas no ar, e subida simultânea das duas (migração do esquema sem conflito). **Não testado:** Valkey 8 / Key Value da Render, mais de 2 instâncias, Redis lento (não fora do ar) sob carga alta, TLS.
- Ainda **não** cacheado no Redis: sessões (cada requisição logada consulta o banco) e contadores de notificações. Cachear sessão exige invalidação cuidadosa (ex.: remover privilégio de admin) e fica para depois de medir.
- **Ainda não permite várias instâncias em produção:** as imagens continuam no disco local (etapa 5).

## Etapa 5 — Imagens: otimização, armazenamento externo (R2) e CDN

Sem nenhuma variável `S3_*`, **as imagens continuam no disco local, como sempre**. Com elas, passam a ir para um bucket S3-compatível (Cloudflare R2). O banco continua guardando `/uploads/<nome>`: nenhuma linha precisa ser reescrita e as imagens antigas seguem funcionando.

**Upload (todas as rotas de foto, banner, galeria e publicações)**
1. Confere o conteúdo real do arquivo (assinatura e estrutura de JPG/PNG/WebP; limite de 6 MB) e remove EXIF/GPS, comentários e textos.
2. **Otimiza, se o pacote opcional `sharp` estiver instalado** (vem no `npm ci`; se falhar a instalação o app segue sem ele): decodifica os pixels de verdade, aplica a orientação, limita o lado maior a 1600 px (`IMAGE_MAX_PX`), recomprime em WebP (`IMAGE_QUALITY`, padrão 82) e só usa o resultado se ficar menor. Imagem corrompida → 415. **Imagem com mais de 40 milhões de pixels → 413** (protege a memória contra "bomba de pixels": um PNG de 81 MP cabe em poucos KB). No máximo `IMAGE_CONCURRENCY` (2) imagens processadas ao mesmo tempo por instância. `IMAGE_OPTIMIZE=0` desliga.
3. Grava com nome aleatório (`<32 hex>.<ext>`), no disco ou no bucket (Content-Type correto, `Cache-Control: public, max-age=31536000, immutable`), e confere o ETag/MD5 devolvido. Se o bucket falhar, o usuário recebe 503 ("tente de novo") e nada fica pela metade.
4. Exclusão: ao apagar foto, publicação ou conta, o arquivo sai do bucket **e** do disco, depois de o banco confirmar. Falha ao apagar não derruba a requisição: vira log + contador (use `files-check` para achar sobras). *(Corrigido de passagem: ao excluir a conta, o banner nunca era apagado.)*

**Entrega**
- **Com `MEDIA_BASE_URL`** (domínio público do bucket/CDN): as respostas da API já trazem a URL da CDN, e a CSP libera esse domínio em `img-src`. Pedidos antigos a `/uploads/...` recebem redirecionamento 302 para a CDN (ou são servidos do disco, se o arquivo ainda não migrou).
- **Sem `MEDIA_BASE_URL`**: o app entrega a imagem lendo do bucket (cache imutável, ETag, 304) e, se o objeto não existir lá, tenta o disco. Funciona sem CDN, mas toda imagem passa pelo servidor.
- Carregamento sob demanda: as imagens de galeria, publicações e cartões já usavam `loading="lazy"`; agora o avatar dos cartões também.

**Variáveis novas (todas opcionais)**
| Variável | Para quê |
|---|---|
| `S3_ENDPOINT` | R2: `https://<ID_DA_CONTA>.r2.cloudflarestorage.com` |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket e credenciais (os quatro `S3_*` obrigatórios precisam estar todos definidos, senão fica no disco e registra um erro) |
| `S3_REGION` | `auto` (padrão, o que o R2 pede) |
| `S3_PREFIX` | Pasta dentro do bucket (padrão `uploads/`; mantenha assim para a URL da CDN ficar igual à do app) |
| `S3_TIMEOUT_MS` | Timeout por operação (padrão 10000; há 2 novas tentativas em falha de rede ou erro 5xx) |
| `MEDIA_BASE_URL` | Domínio público do bucket/CDN |
| `IMAGE_OPTIMIZE`, `IMAGE_MAX_PX`, `IMAGE_QUALITY`, `IMAGE_CONCURRENCY` | Ver acima |

### Imagens no R2 (roteiro)
1. **Cloudflare → R2 → Create bucket** (privado). Anote o ID da conta e o endpoint `https://<ID>.r2.cloudflarestorage.com`.
2. **R2 → Manage API Tokens → Create API token**: permissão **Object Read & Write**, **restrita a esse bucket** (nunca Admin). Guarde o Access Key ID e o Secret (só aparece uma vez; nunca coloque em código, chat ou commit).
3. **Domínio público**: no bucket, *Settings → Custom Domains* e adicione um domínio que a sua conta Cloudflare já gerencia (ex.: `cdn.seudominio.com.br`). Não use o `r2.dev` em produção (a Cloudflare o oferece para teste e há relatos de limite de taxa).
4. **Verifique o bucket real** antes de confiar nele:
   ```
   S3_ENDPOINT=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... S3_REGION=auto node scripts/storage-smoke.js
   ```
   Cria, lê, lista, compara e apaga um objeto `__smoke/...`, e confirma que uma assinatura errada é recusada. Todos os passos precisam dar OK.
5. **Copie as imagens existentes** (de uma máquina com a pasta `uploads`, ou pelo *Shell* da Render) com as mesmas variáveis:
   ```
   node scripts/files-migrate.js --dry-run     # mostra o que seria copiado
   node scripts/files-migrate.js               # copia e confere (tamanho + MD5); pode repetir, pula o que já está certo
   node scripts/files-migrate.js --verify-only # deve terminar sem pendências
   ```
   Nada é apagado, nem no disco nem no bucket.
6. **Virada**: defina os `S3_*` no serviço e faça o deploy. Novas fotos vão para o bucket; as antigas continuam sendo entregues (do bucket ou, se faltar, do disco). Rode `files-migrate.js` de novo para copiar o que foi enviado entre os passos 5 e 6.
7. **CDN**: teste `https://cdn.seudominio.com.br/uploads/<alguma-imagem>.webp` no navegador. Só então defina `MEDIA_BASE_URL=https://cdn.seudominio.com.br` e faça o deploy.
8. **Conferência**: `node scripts/files-check.js` lista imagens que o banco usa mas não existem (ausentes) e arquivos que ninguém usa (órfãos). `--delete-orphans --yes` apaga só as órfãs com mais de 24 h (`--min-age-hours`).
9. **Rollback**: remova `MEDIA_BASE_URL` e depois os `S3_*`. Imagens enviadas **depois** da virada só existem no bucket: antes de desligar, traga-as de volta com `node scripts/files-migrate.js --pull` (baixa e confere, sem apagar). O disco antigo nunca foi apagado pelas ferramentas.
10. Só remova o disco persistente do serviço e as cópias locais depois de dias de operação estável, de `files-check` limpo e de um backup/versão do bucket que você tenha confirmado.

**O que foi validado e o que não foi**
- A assinatura SigV4 própria (sem dependências) reproduz **exatamente** o exemplo oficial da AWS e foi conferida contra o pacote `aws4`; os testes rodam contra um servidor S3 (`s3rver`) com um verificador na frente que recalcula toda assinatura com o `aws4` e devolve 403 se não bater (o `s3rver` sozinho **não** verifica assinaturas). Cobrem: bucket fora do ar (503, o app segue, volta sozinho), imagem antiga só no disco, modo CDN em processo separado, migração, conferência, rollback e o script de verificação.
- **Não validado:** o **R2 real** (rode o `storage-smoke.js` com as suas credenciais), a paginação contra um servidor real (testada só com servidor falso, porque o `s3rver` quebra ao paginar no Node 22), imagens HEIC (não aceitas, só JPG/PNG/WebP), desempenho do `sharp` na Render (CPU e memória sob upload simultâneo; reduza `IMAGE_CONCURRENCY` se o plano for pequeno) e custos (material de terceiros cita franquia gratuita de 10 GB e sem taxa de saída; confirme na página de preços da Cloudflare).
- **Não feito:** miniaturas/`srcset` (todas as telas usam a mesma imagem de até 1600 px), varredura antivírus, upload direto do navegador para o bucket por URL pré-assinada (hoje o arquivo passa pelo app, limite de 6 MB) e limpeza automática agendada de órfãs.
- Com PostgreSQL + (opcional) Redis + bucket, **os pré-requisitos de várias instâncias estão no código**, mas ainda faltam: tirar o disco persistente do `render.yaml`, o teste de carga em staging e o ajuste de infraestrutura (etapas seguintes). Nada aqui prova capacidade para 10.000 usuários simultâneos.

## Fases 7, 8 e 9 — Segurança, infraestrutura e testes de carga

### Revisão de segurança (fase 7): o que foi achado e corrigido
Revisão feita contra o código real, com um teste para cada ponto (`test/seguranca.test.js`). `npm audit` (produção): 0 vulnerabilidades.
| Achado | Correção |
|---|---|
| Hash de senha com scrypt N=2^14 e **sem parâmetros gravados no hash** (impossível subir o custo sem invalidar senhas) | Formato versionado `scrypt$ln=15,r=8,p=1$...`; hash antigo continua válido e é regravado no custo atual no próximo login correto. Padrão 2^15 (32 MiB, ~100 ms). `SCRYPT_LOG_N` ajusta. **Atenção:** o mínimo da OWASP para scrypt é 2^17 (128 MiB, ~370 ms); não é o padrão porque pode estourar a memória de instâncias pequenas: suba depois de medir |
| Hashing sem limite de concorrência (login em massa esgota memória/CPU) | No máximo `HASH_CONCURRENCY` (4) por instância; fila acima de `HASH_QUEUE_MAX` (100) responde 503. Hash adulterado com parâmetros absurdos é recusado sem gastar memória. Senha > 200 caracteres no login é recusada sem hash |
| CSRF só por cabeçalho `X-BH` + `SameSite` | Defesa em profundidade: escrita com `Origin` de outro site, `Origin: null` ou `Sec-Fetch-Site` diferente de same-origin é recusada (403). Webhook e clientes sem Origin continuam funcionando |
| **Log de erro vazava dado pessoal** (URL com a busca digitada e o objeto de erro com o `detail` do PostgreSQL, que traz o e-mail duplicado) | Log estruturado só com rota-padrão, código e mensagem; nunca URL, query ou `detail` |
| Corpo acima do limite derrubava a conexão: o usuário via "falha de rede" em vez do aviso (ex.: foto de 9 MB) | Responde 413 com a mensagem e só depois fecha a conexão |
| `/api/pros/%25` (e similares) virava erro 500 (decodificação dupla do caminho) | Decodificação segura |
| Exclusão de conta permitia tentar a senha sem limite (sessão sequestrada) | 5 tentativas / 15 min por conta |
| Banner nunca era apagado ao excluir a conta (etapa 5) | Corrigido |
| Faltavam cabeçalhos | `Cross-Origin-Opener-Policy`, `X-Permitted-Cross-Domain-Policies`, CSP com `object-src 'none'` e `upgrade-insecure-requests` em produção |
| Webhook sem assinatura obrigatória | Aviso no log em produção se `MP_ACCESS_TOKEN` estiver sem `MP_WEBHOOK_SECRET` (o pagamento continua sendo reconferido na API do Mercado Pago) |

**Confirmado sem problema** (com teste): reset de senha troca a senha, apaga o token e **todas** as sessões numa transação e vale uma vez; sessão nova a cada login (sem fixação); cookie `HttpOnly`/`SameSite=Lax`/`Secure` em produção; nenhuma rota esquecida (teste "negar por padrão" percorre as 71 rotas: as 17 públicas estão numa lista explícita, as 14 de admin exigem admin, as outras exigem login); nenhum endpoint público devolve senha, e-mail, CPF ou hash; sem CORS; caminhos maliciosos não entregam arquivos do servidor; sem injeção de SQL (todas as interpolações são fragmentos constantes); sem SSRF (o servidor só chama o Mercado Pago e o S3 configurados).

**Riscos que permanecem (decisão sua):** `style-src 'unsafe-inline'` (o front-end gera estilos inline); CPF/CNPJ em texto puro no banco e CPF completo na lista do admin (minimização de dados da LGPD: mascarar ou criptografar); cadastro revela se o e-mail já existe (escolha de experiência comum); cookie sem prefixo `__Host-` (trocar desloga todo mundo); sem varredura antivírus de imagens; senha mínima/regras de complexidade e verificação de e-mail não revisadas a fundo.

### Infraestrutura (fase 8)
**Comportamento novo do servidor**
- **Desligamento gracioso** (`SIGTERM`): `/api/ready` vira 503 e as respostas levam `Connection: close`; segue atendendo por `DRAIN_DELAY_MS` (5 s em produção); para de aceitar conexões; deixa as requisições em andamento terminarem até `SHUTDOWN_TIMEOUT_MS` (25 s sugerido); fecha Redis e banco; sai com código 0. Testado com um processo de verdade: requisição iniciada antes do `SIGTERM` termina **depois** de o servidor já ter parado de aceitar conexões, e uma requisição travada não prende o processo.
- **Health checks:** `/api/health` (vivo, consulta o banco) e `/api/ready` (pronto; 503 ao desligar). Use `/api/ready` como `healthCheckPath`.
- **Logs estruturados** (uma linha JSON): `svc`, `inst` (id da instância), `rid` (ID de requisição; devolvido em `X-Request-Id`, aproveita o que vier válido) e `cfRay` (cabeçalho do Cloudflare que a Render repassa e recomenda logar). Sem e-mail, IP, query ou senha.
- **`GET /metrics` (Prometheus):** só existe com `METRICS_TOKEN` (exige `Authorization: Bearer`). Por instância: requisições por classe, p50/p95/p99 (janela das últimas ~4000), req/s, atraso do event loop, CPU, memória, séries por **rota-padrão** (sem ids), consultas/lentas/erros do banco, pool do PostgreSQL (total/ocioso/esperando), Redis (ativo/erros/fallbacks), cache (memória/Redis/avalanche), armazenamento, falhas de upload, fila de hash de senha. Aponte o seu coletor (Grafana Agent, Datadog, Prometheus) para cada instância.
- **`render.multi.yaml`** (novo, **não substitui** o `render.yaml`): serviço sem disco, várias instâncias, `healthCheckPath: /api/ready`, `maxShutdownDelaySeconds`, `preDeployCommand` para migrar o esquema uma vez por deploy (`AUTO_MIGRATE=0`), PostgreSQL e Key Value. **Não foi validado contra a Render**: confira campos e planos no validador de Blueprint.

**O que a documentação da Render confirma (nov/2026) e o que isso significa para você**
- Serviço **com disco persistente é instância única e sem deploy sem downtime**: o `render.yaml` atual não pode escalar. Só o `render.multi.yaml` (sem disco) pode.
- **Escala manual** (`numInstances`, até 100) vale em todos os workspaces; **autoscaling exige workspace Pro ou superior**. Você precisa conferir qual é o seu plano antes de contar com autoscaling.
- Tipos de instância: Starter 512 MB / 0,5 CPU; Standard 2 GB / 1 CPU; Pro 4 GB / 2 CPU; Pro Plus 8 GB / 4 CPU; Pro Max 16 GB / 4 CPU; Pro Ultra 32 GB / 8 CPU. Preços: confirme na página da Render (fontes secundárias citam Starter US$ 7, Standard US$ 25, Pro US$ 85 por mês).
- Na troca de deploy a instância antiga recebe `SIGTERM` 60 s depois do desvio de tráfego; `maxShutdownDelaySeconds` vai de 1 a 300 (padrão 30).
- **Recomendação de partida (hipótese a validar nos testes de carga, não capacidade comprovada):** 2 instâncias Standard (2 GB / 1 CPU) para ter redundância, PostgreSQL gerenciado com backups, Key Value, bucket R2 com domínio próprio; subir para Pro/mais instâncias só quando `bh_process_cpu_percent`, `bh_event_loop_lag_ms` e `bh_db_pool_connections{state="waiting"}` mostrarem pressão sustentada. Regra de conexões: `instâncias × PG_POOL_MAX + folga` precisa caber no limite do plano do banco (veja no painel).
- **Restauração de backup do PostgreSQL:** a retenção e a restauração dependem do plano do banco da Render; **não verifiquei**. Antes de depender disso, faça um ensaio de restauração e confira a retenção do seu plano.
- **Rotinas agendadas** (avisos de plano, lembretes) rodam em toda instância, mas cada aviso é marcado no banco e só uma instância o envia.

**Troca para várias instâncias (sem apagar nada do atual):** (1) conclua e valide as etapas 3, 4 e 5; (2) crie o serviço novo com o `render.multi.yaml` e as variáveis; (3) no staging, rode o teste de carga; (4) migre os dados na janela de manutenção (roteiro da etapa 3) e as imagens (etapa 5); (5) troque o domínio; (6) mantenha o serviço antigo (com disco) parado, não apagado, por alguns dias.

### Testes de carga (fase 9)
Estrutura em `loadtest/` (autocannon). **Nenhum teste de carga real foi executado**: não há staging nem geradores de carga aqui. O que foi validado é o próprio executor, em escala mínima (20–50 conexões, gerador e servidor dividindo 1 núcleo: **esses números não medem capacidade**).
```
npm run loadtest:seed -- --pros 2000 --listings 1500 --i-know-this-is-staging      # com LOADTEST_CONFIRM=sim, em banco de STAGING vazio
LOADTEST_CONFIRM=sim LOADTEST_BLOCK=seudominio.com.br node loadtest/run.js --target https://staging.exemplo.com --stages 100,500,1000,2500,5000,10000 --duration 60 --metrics-token <METRICS_TOKEN>
```
- **Travas:** exige `LOADTEST_CONFIRM=sim`; recusa hosts em `LOADTEST_BLOCK`; recusa hosts sem cara de staging (a menos de `LOADTEST_ALLOW_ANY_HOST=sim`); o semeador recusa banco com contas; a rampa para sozinha com mais de 5% de erro.
- **Mistura de operações:** lista e busca de profissionais, perfil, anúncios, rede, e (com `LOADTEST_COOKIE` de uma conta de teste) `/api/me` e contadores. **Não cobre** login, cadastro, agendamento, upload e mensagens: esses precisam de contas de teste e de cenários próprios (próximo passo).
- **No staging, suba `RATE_LIMIT_READ`/`RATE_LIMIT_WRITE`:** muitas conexões saem do mesmo IP e o limite por IP (900 leituras/min) as barra com 429 (foi o que aconteceu no meu primeiro ensaio). Nunca faça isso em produção.
- O relatório (`.json` e `.md`) traz req/s, p50/p95/p99, erros e CPU/memória por etapa. Uma máquina não gera 10.000 conexões com confiança: use vários geradores e some.

### Estado final
Veja a seção "Estado final e o que falta" abaixo.

### Estado final e o que falta
**Comprovado por teste** (SQLite e PostgreSQL 18, Redis 7, S3 simulado; ver "Testes"): migração de dados com conferência e rollback; transações em pagamento, agendamento e mensagem (duplo agendamento impedido, com controle que prova a trava); duas instâncias reais com limite, cache e invalidação compartilhados e queda/volta do Redis; imagens no bucket com verificação independente de assinatura; desligamento gracioso; revisão de segurança com 13 testes.

**Gargalos e riscos que ainda existem:** cada requisição logada ainda consulta o banco (sessão, contadores a cada 30 s); no PostgreSQL uma instância é mais lenta por requisição que no SQLite (rede) e o `/api/me` faz várias consultas; a lista de profissionais é filtrada em memória (sem busca no banco); `/api/admin/metrics` e `/metrics` são por instância; a rampa de carga não cobre as operações de escrita.

**O que falta para comprovar 10.000 usuários simultâneos (nada disso foi feito):**
1. Staging real na Render com PostgreSQL gerenciado, Key Value, R2 e 2+ instâncias, com o `render.multi.yaml` validado.
2. Teste de carga progressivo (100 a 10.000) repetido, a partir de vários geradores, em mais de um horário, com cenários de login, cadastro, agendamento, mensagens e upload, e com os limites de conexões do banco observados.
3. Medição real de CPU/memória por instância e dimensionamento (e, se o plano permitir, autoscaling) a partir dela.
4. Validação do R2 real (`scripts/storage-smoke.js`), do Valkey da Render, da migração com o **seu** backup e do ensaio de restauração de backup do PostgreSQL.
5. Definição de metas (ex.: p95 abaixo de X ms, erros abaixo de Y%) e alertas sobre `/metrics`.
Até lá, a capacidade para 10.000 simultâneos é **desconhecida**: o que existe é uma arquitetura que deixa de impedir esse teste.

## v2.2 — estabilidade, login, fotos, publicações e serviços

- **Banco (SQLite):** `BEGIN` que falhava deixava o banco travado para sempre; transações agora têm tempo limite (`DB_TX_TIMEOUT_MS`, 20 s) e são desfeitas sozinhas; consultas de outras requisições não entram mais por engano numa transação aberta; backup e checkpoint esperam a vez.
- **Banco (PostgreSQL):** conexão derrubada é descartada (não volta ao pool), leituras são repetidas até 3 vezes, o app espera o banco acordar na partida e usa keep-alive.
- **Login:** só as tentativas ERRADAS contam no limite (antes o 9º login em 15 min era barrado mesmo com a senha certa); acertar zera as falhas da conta; espaço sobrando na senha (teclado do celular) é tolerado.
- **Fotos:** um só preparo no aparelho (corrige rotação, reduz, comprime) para perfil, banner, galeria e publicações; tempo limite de 120 s no envio; mensagens de erro claras.
- **Publicações:** texto vai no corpo (antes passava do limite do cabeçalho com acentos/emojis), sem duplicar em toque duplo ou rede ruim, editar texto/foto, prévia e contador, aviso às seguidoras em um INSERT só.
- **Serviços:** adicionar, editar e remover um a um (`/api/me/services`).

## v2.3 — interface: vidro líquido e animações

- Novo `web/src/fx.css` e `web/src/fx.js` (só aparência; a lógica não mudou). Entradas e saídas de tela, janelas e avisos; revelar ao rolar; imagens que aparecem suaves; onda ao toque; brilho de vidro que segue o dedo/mouse; cabeçalho que ganha profundidade ao rolar; cartão de perfil com entrada, capa em movimento e leve inclinação no mouse.
- Mais vidro líquido: ícones, cabeçalho, botões, painéis, abas (pílula), campos de texto, barra inferior do perfil e bordas iridescentes.
- Respeita "reduzir movimento" do aparelho e, em aparelhos simples, desliga o vidro mais pesado.

## Desempenho e página 404

**Fluidez (60 fps).** Só `transform` e `opacity` animam. Vidro (`backdrop-filter`) ficou só nas camadas fixas (cabeçalho, barra inferior, janelas) com raio menor; cartões que rolam são translúcidos sem blur. Animações infinitas que repintavam a tela (`mesh`, `heroFlow`, borda iridescente, luzes de fundo) foram paradas. Só os 12 primeiros itens de uma lista animam a entrada, e listas longas usam `content-visibility:auto`. `web/src/fx.js` mede os quadros após a abertura: se o aparelho não segura ~50 fps, liga sozinho o modo leve (`fx-lite`) e lembra a escolha (`localStorage: bh-fx`). Brilho que segue o ponteiro só existe com mouse. Tudo isso está em `web/src/perf.css` (carregado por último) e `fx.js`.

**Carregamento.** `npm run build` agora minifica o CSS, gera `styles.css?v=<hash>` e `app.js?v=<hash>` (cache de 1 ano, `immutable`; o endereço muda quando o arquivo muda), carrega o script com `defer`, libera as fontes depois da 1ª pintura e mostra uma tela de abertura já no primeiro quadro. O servidor entrega **Brotli** (gzip de reserva), guardado em memória por versão do arquivo.

**Página 404.** `public/404.html` (sem JavaScript, no padrão vinho e rosé) é servida com status 404 para qualquer caminho inexistente aberto no navegador; imagens/scripts inexistentes recebem só texto curto e a API continua devolvendo JSON. Endereços inválidos dentro do app (`#algo-que-nao-existe`) mostram a tela 404 do app (antes caíam silenciosamente no Início). `404.html` é um arquivo próprio: o `npm run build` não o sobrescreve.

## Barra inferior com vidro líquido e bolha (v2.8)
- Novo visual da barra do app (Home, Agendamentos, Mensagens, Perfil): vidro líquido com recorte curvo e bolha na aba ativa, ícones novos e nome embaixo de cada botão.
- Ao trocar de aba: a bolha afunda, a superfície da barra ondula, o recorte corre até a aba nova e abre de novo com a bolha saltando e o ícone girando.
- Arquivos: `web/src/tabbar.js` (formato e animação), `web/src/tabbar.css` (visual) e a função `tabbar()` em `web/src/app5.js`. Rode `npm run build` depois de editar (nunca edite `public/` direto).

## Entrar e criar conta com Google e Apple (v2.9)

Telas novas de **Entrar**, **Criar conta** e **Complete seu cadastro** (`web/src/auth2.css` + `web/src/auth.js`): no celular, cartão com cabeçalho vinho e painel branco; no computador, painel da marca à esquerda e formulário à direita.

O login social é real: o navegador vai ao Google/Apple, volta com um código, e o **servidor** troca o código, confere a assinatura do `id_token` (chaves públicas do provedor), emissor, público, validade e nonce (`lib/oauth.js`, `routes/oauth.js`). O `state` é assinado e amarrado ao navegador por cookie. Sem dependências novas.

**Fluxo:** quem entra pela 1ª vez cria a conta sem senha e cai em "Complete seu cadastro" (objetivo, nome, telefone, CPF/CNPJ e aceite dos termos, as mesmas regras do cadastro normal). Depois segue para a configuração de perfil. Quem já tem conta com o mesmo e-mail **não é ligado sozinho** (evita sequestro de conta por quem cadastrou o e-mail alheio): o site pede para entrar com a senha. Para ligar automaticamente, use `OAUTH_LINK_BY_EMAIL=1`. Conta criada pelo Google/Apple pode definir senha depois em "Esqueci minha senha"; para excluir a conta sem senha, o site pede o e-mail.

**Banco:** tabela nova `identities` (SQLite cria sozinho; PostgreSQL: `migrations/pg/002_oauth.up.sql`).

### Google (passo a passo)
1. https://console.cloud.google.com → APIs e serviços → Tela de consentimento OAuth (externo; publique o app).
2. Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web.
3. **URI de redirecionamento autorizado:** `https://SEU-DOMINIO/api/auth/oauth/google/callback`
4. Coloque no `.env`: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.

### Apple (passo a passo; exige conta Apple Developer paga e HTTPS)
1. developer.apple.com → Identifiers → crie um **App ID** com "Sign in with Apple" e, depois, um **Services ID** (esse é o `APPLE_CLIENT_ID`, ex.: `br.com.seusite.web`).
2. No Services ID → Configure: domínio `SEU-DOMINIO` e **Return URL** `https://SEU-DOMINIO/api/auth/oauth/apple/callback` (a Apple não aceita localhost).
3. Keys → crie uma chave com "Sign in with Apple" e baixe o `.p8`. Anote o **Key ID** (`APPLE_KEY_ID`) e o **Team ID** (`APPLE_TEAM_ID`, canto superior direito da conta).
4. `APPLE_PRIVATE_KEY`: o conteúdo do `.p8` (pode ser em uma linha com `\n`, ou o arquivo em base64).

### Comum
- `BASE_URL` precisa ser o endereço público exato (com `https://`), pois dele sai o endereço de retorno.
- `OAUTH_STATE_SECRET`: texto longo e fixo (ex.: `openssl rand -hex 32`); com mais de uma instância, o mesmo em todas.
- Se um provedor não estiver configurado, o botão continua na tela e avisa que ainda não está ativado.
- Teste: `test/oauth.test.js` usa um provedor simulado e cobre criação de conta, reentrada, vínculo por e-mail, state/cookie/nonce/assinatura adulterados, Apple via POST de outro site e exclusão de conta sem senha.

## Hospedar na Vercel (v2.10) — estrutura nativa

- `public/` (páginas, CSS, JS, ícones e a página 404) é servido direto pela CDN da Vercel, com os cabeçalhos de segurança definidos em `vercel.json`.
- `api/index.js` é a única função: atende tudo que começa com `/api/` (login, cadastro, agenda...) com as mesmas rotas do servidor tradicional.
- `vercel.json` também liga a rotina diária (`/api/cron`). Não há reescrita de endereços nem build: o `public/` já vem pronto (se mexer em `web/src/`, rode `python3 web/build.py` antes de enviar).
- O servidor tradicional (Render/Docker, `server.js`) continua funcionando como antes.

### Passo a passo
1. **Envie o projeto à Vercel** com `package.json`, `api/`, `public/` e `vercel.json` na **raiz** (não dentro de uma subpasta; se for, ajuste *Root Directory*). Framework: *Other*.
2. **Banco (obrigatório): Supabase** → Project Settings → Database → Connection string → **Transaction pooler** (porta 6543; a Vercel só tem IPv4, não use a conexão direta). Troque `[YOUR-PASSWORD]` pela senha. É a `DATABASE_URL`. As tabelas são criadas sozinhas na primeira chamada.
3. **Fotos (obrigatório para enviar imagens): Supabase Storage** → crie um bucket **público** (ex.: `uploads`) → Storage → Settings → S3 Connection: gere a chave. Variáveis: `S3_ENDPOINT` (termina em `/storage/v1/s3`), `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` (região do projeto, ex.: `sa-east-1`) e `MEDIA_BASE_URL=https://SEU-PROJETO.supabase.co/storage/v1/object/public/uploads` (troque `uploads` pelo nome do bucket).
4. **Redis (recomendado): Upstash** → `REDIS_URL` (`rediss://...`). Em funções temporárias o limite de tentativas de login e o cache só valem entre instâncias com Redis.
5. **Outras variáveis (Settings → Environment Variables):** `OAUTH_STATE_SECRET`, `CRON_SECRET` (textos longos), e as do Google/Apple, e-mail (Resend) e Mercado Pago. `BASE_URL` é opcional: sem ela o site usa o domínio de produção da Vercel; defina se usar domínio próprio.
6. **Deploy** e abra `https://SEU-SITE/api/health` (deve mostrar `{"ok":true}`). Se aparecer `"Falha ao iniciar o servidor na Vercel."`, o campo `motivo` diz o que falta; depois que estiver tudo certo, defina `HIDE_BOOT_ERROR=1`.

Limites da Vercel: 4,5 MB por envio; rotina diária 1x por dia no plano grátis.

## Novidades da v2.11

- **Selo Lash Quality (dourado):** perfis verificados mostram o selo dourado na capa e o nome em dourado.
- **Categorias da home:** Profissionais, Lojas, Fornecedores, Eventos, Cursos e mentorias, Palestrantes, Marcas, Tecnologias e Campeonatos. Em *Profissionais* aparecem as qualificações: 5 estrelas, 4+ estrelas, selo verificado, a domicílio e no estúdio.
- **Estatísticas do perfil:** no *Meu perfil* da profissional (visualizações, pessoas alcançadas e cliques em WhatsApp, Instagram, agenda, pedidos de horário e mensagens; 7, 30 ou 90 dias). Nova tabela `profile_events` (migração `004` no PostgreSQL).
- **Confirmação de agendamento por WhatsApp/SMS:** enviada ao pedir o horário e quando a profissional confirma, recusa ou cancela. Precisa de conta no Twilio:

```
TWILIO_SID=...  TWILIO_TOKEN=...
TWILIO_WA_FROM=whatsapp:+14155238886   # número WhatsApp aprovado
TWILIO_FROM=+1...                      # número para SMS
NOTIFY_CHANNEL=whatsapp                # whatsapp | sms | ambos | off
```
Sem essas variáveis, a mensagem só aparece no log do servidor. Na tela *Agendamentos*, o botão "Confirmar por WhatsApp" abre o WhatsApp da cliente com a mensagem pronta.

## Novidades da v2.12

- **Pedido de avaliação automático**: após o atendimento concluído (2h depois), a cliente recebe convite (app + WhatsApp/SMS) e um único lembrete em ~24h. Só para planos com avaliações.
- **Lembrete automático**: ~24h e ~2h antes do horário, para cliente e profissional (WhatsApp/SMS só para a cliente).
- **Fila de espera**: quando não há horário, a cliente entra na fila (período de até 30 dias). Ao abrir vaga (cancelamento ou nova agenda), ela é avisada. A vaga não fica reservada: vale quem agendar primeiro.
- **Portfólio ligado ao serviço**: cada foto da galeria pode ser marcada com um serviço; no perfil aparece "Agendar este estilo" com o serviço já escolhido.
- **Ranking explicado**: em Meu perfil, a profissional vê a posição na cidade, os 3 fatores da ordem (cidade, destaque do plano, nota) e um checklist do que melhora a visibilidade.
- Tarefas em segundo plano agora rodam a cada 10 min.
- PostgreSQL: rodar a migração `migrations/pg/005_waitlist_portfolio.up.sql`.
- Envio por WhatsApp/SMS exige as variáveis `TWILIO_*` (veja v2.11).

## v2.12.1

- Home: 9 categorias na ordem Profissionais, Lojas, Fornecedores, Eventos, Cursos e mentorias, Marcas, Palestrantes, Tecnologias, Campeonatos (3 por linha no celular).
- Botões que rolam para o lado (Perto de você, Favoritos…) não encolhem mais nem cortam o texto.
- Corrige a tela embaralhada/"fantasma" da busca e do cabeçalho em celulares fracos: no celular e no modo leve saem o desfoque de fundo, a borda com máscara, as luzes fixas e as animações de entrada (`web/src/weak.css`). Aparelhos com até 6 núcleos ou 4 GB passam a usar o modo leve automaticamente.

## v2.13 — Modo demonstração (administradora)

- Painel administrativo > aba **Demonstração**: um botão por categoria (Profissional, Loja, Fornecedor, Evento, Cursos e mentorias, Palestrante, Marca, Tecnologia, Campeonato). Cria uma conta de teste (cadastro aprovado, plano mais alto, isento) e entra nela. Uma barra "Demo: ...  Voltar ao administrador" fica na tela.
- Não existe senha "coringa": só quem já está logada como administradora cria e entra nas contas demo, e a conta demo tem senha aleatória que ninguém conhece. A sessão da administradora fica num cookie `bh_demo_back` (8 h, HttpOnly) só para o botão "Voltar".
- Contas demo (e-mail `demo-<categoria>-<id>@demo.hasbeauty.invalid`) não aparecem na busca nem nas listas públicas. O botão "Apagar contas de demonstração" remove todas (e as fotos).
- Teste: `test/demo.test.js`. O cliente de teste (`test/helpers.js`) agora guarda vários cookies, como o navegador.

## v2.13.1

- Abas em carrossel (painel administrativo, Meu perfil, perfil público): sem vidro, sombra nem animação enquanto rolam; os botões não encolhem nem se sobrepõem, e a aba escolhida fica centralizada na fileira.

## v2.13.2

- Regra geral para toda fileira de botões que rola para o lado (abas, ordenar, filtros): botões de tamanho fixo, sem encolher, sem sobrepor, sem vidro/animação/escala ao tocar (`web/src/weak.css`).

## v2.13.3

- Corrige "Rota não encontrada." no site da Vercel: `api/index.js` não carregava as rotas novas (`stats`, `waitlist`, `demo`). Agora as duas entradas (Vercel e servidor comum) carregam a mesma lista, e `test/rotas-entradas.test.js` falha se uma ficar diferente da outra.
- Vercel: as rotinas (lembretes, pedido de avaliação, fila de espera) só rodam quando `/api/cron` é chamado. O plano grátis da Vercel chama 1 vez por dia (09:00). Para rodar a cada 10 min, agende uma chamada externa (por exemplo cron-job.org) para `https://SEU-SITE/api/cron` com o cabeçalho `Authorization: Bearer <CRON_SECRET>` e defina `CRON_SECRET` na Vercel.

## v3.0.0

- **Carregamento com skeleton em todas as páginas**: ao abrir qualquer tela (início, busca, perfil, agendamentos, mensagens, módulos, admin) aparece um esqueleto com o formato do conteúdo, que só surge se a página demorar mais de 90 ms. Respeita "reduzir movimento".

Funções que estavam incompletas, agora prontas:
- Conta: editar nome e telefone, trocar senha (os outros aparelhos saem da conta) e criar senha para quem entrou com conta social. Em Perfil → Configurações.
- Agenda: remarcar horário (até 3 vezes, volta para confirmação da profissional) e "Adicionar à agenda" (arquivo .ics com lembrete de 1 dia antes).
- Avaliações: a profissional responde, edita ou apaga a resposta; quem avaliou é avisada.
- Anúncios: editar e pausar/reativar os próprios anúncios.
- Denúncias: botão "Denunciar" em perfis, anúncios, publicações, perguntas, respostas, avaliações e mensagens. No painel, nova aba "Denúncias" (resolver, descartar ou remover o conteúdo).
- Painel: exportar cadastros em planilha (CSV) e informar o motivo ao recusar ou suspender.
- Notificações: "Limpar lidas". Compartilhar perfil (menu do celular ou copiar link).
- Aplicativo: instalável (PWA), service worker e página "sem internet". Meta tags de compartilhamento.

Design: acabamento premium na mesma paleta (profundidade em camadas, botões e abas refinados, entrada suave das telas, perfil público nas cores da marca em vez de preto e laranja).

Técnico: migração `006` (SQLite e PostgreSQL), `routes/v3.js`, `test/v3.test.js`, `web/src/v3.js`, `web/src/v3.css`, `public/sw.js`, `public/offline.html`. O teste de ponta a ponta (`test/e2e.py`) agora cobre as funções novas.

## v3.1.0 — Moderação automática por IA (Cloudflare Workers AI)

**Fluxo:** denúncia → cópia da prova capturada e assinada pelo servidor → fila → IA recomenda (APPROVED, REJECTED, REPORTER_ABUSE, NEEDS_REVIEW) → regras no código decidem se aplica sozinho ou manda para revisão.

**Sempre vão para uma pessoa:** violação grave, suspensão acima do limite automático (padrão 3 dias), banimento, suspeita de má-fé, confiança baixa, imagem, perfil inteiro, conteúdo alterado ou apagado, tentativa de dar ordens à IA, conta administradora. Denúncia rejeitada não pune quem denunciou.

**Telas:** Configurações → Moderação e punições (usuária); Painel → Casos IA (casos, contestações, regras, consumo).

**Configurar:**
1. No painel da Cloudflare, abra Workers AI → Use REST API: copie o Account ID e crie o token pelo modelo "Workers AI" (permissões Read e Edit).
2. No servidor, defina `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN`. Defina `MOD_EVIDENCE_SECRET` (texto longo aleatório) antes do primeiro caso e não troque depois.
3. PostgreSQL: rode as migrações (`007_moderacao_ia`).
4. Reinicie e faça uma denúncia de teste; confira o consumo em Painel → Casos IA.

**Franquia:** o plano gratuito dá 10.000 Neurons por dia (zera às 00:00 UTC, 21h em Fortaleza), dividida com qualquer outro uso de Workers AI na conta. O app para em `CF_AI_DAILY_NEURONS` (padrão 9000; cerca de 80 casos, estimativa).

**Limites:** imagens não são analisadas; quem denuncia não anexa arquivos; na Vercel a fila roda na própria denúncia e no cron diário; "Remover conteúdo" na aba Denúncias continua apagando de vez; retirar uma punição não restaura o conteúdo oculto (aceitar a contestação restaura).

**Testes:** `node --test test/moderacao.test.js` e `python3 test/e2e_moderacao.py` (usam um simulador local da Workers AI).
