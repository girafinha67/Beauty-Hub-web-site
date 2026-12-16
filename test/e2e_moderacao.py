"""E2E da moderação no navegador, com um simulador local da Workers AI. Uso: python3 test/e2e_moderacao.py"""
import os, subprocess, tempfile, time, re, json, threading, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

class Fake(BaseHTTPRequestHandler):
    def do_POST(s):
        body = json.loads(s.rfile.read(int(s.headers['Content-Length'])))
        d = json.loads(body['messages'][1]['content'].replace('DADOS:\n', ''))
        c = d['conteudo_denunciado']
        if 'curso' in c: out = dict(decision='APPROVED', confidence=0.96, rule_id='spam', evidence_quote=c[:20], rationale='Propaganda fora de lugar.')
        else: out = dict(decision='NEEDS_REVIEW', confidence=0.5, rule_id='', evidence_quote='', rationale='Falta contexto para decidir.')
        r = json.dumps({'success': True, 'result': {'response': out, 'usage': {'prompt_tokens': 900, 'completion_tokens': 90}}}).encode()
        s.send_response(200); s.send_header('Content-Type', 'application/json'); s.end_headers(); s.wfile.write(r)
    def log_message(s, *a): pass

fake = ThreadingHTTPServer(('127.0.0.1', 0), Fake); threading.Thread(target=fake.serve_forever, daemon=True).start()
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = tempfile.mkdtemp(prefix='bh-mod-'); shots = os.path.join(data, 'shots'); os.makedirs(shots)
base = 'http://127.0.0.1:3112'
env = dict(os.environ, DATA_DIR=data, PORT='3112', BASE_URL=base, CLOUDFLARE_ACCOUNT_ID='conta', CLOUDFLARE_API_TOKEN='token-secreto', CF_AI_BASE=f'http://127.0.0.1:{fake.server_port}')
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server.js'], cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
for _ in range(50):
    try: urllib.request.urlopen(base + '/api/me'); break
    except Exception: time.sleep(0.1)
problems = []
def watch(pg, who):
    pg.on('pageerror', lambda e: problems.append(f'[{who}] {e}'))
    pg.on('console', lambda m: problems.append(f'[{who}] {m.text}') if m.type == 'error' and 'Failed to load' not in m.text and 'fonts.g' not in m.text else None)
api = lambda pg, m, u, b=None: pg.evaluate("async([m,u,b])=>{const r=await fetch(u,{method:m,headers:{'Content-Type':'application/json','X-BH':'1'},body:b?JSON.stringify(b):undefined});return {s:r.status,j:await r.json().catch(()=>null)}}", [m, u, b])
def step(m): print('•', m, flush=True)
def signup(pg, nome, doc, email, divulgar):
    pg.goto(base); pg.wait_for_url(re.compile(r'#entrar$')); pg.click('[data-auth=signup]')
    if divulgar: pg.click('[data-obj=divulgar]')
    for i, v in (('#s-nome', nome), ('#s-tel', '41999998888'), ('#s-doc', doc), ('#s-email', email), ('#s-senha', 'Senha@123')): pg.fill(i, v)
    pg.check('[data-au=aceite]'); pg.click('#signup-form button[type=submit]'); pg.wait_for_url(re.compile(r'#configurar-perfil$'))
    pg.fill('#x-rua', 'Rua A'); pg.fill('#x-num', '1'); pg.fill('#x-cidade', 'Curitiba'); pg.select_option('#x-uf', 'PR')
    if divulgar:
        pg.fill('#x-nomeProf', 'Helena Lash'); pg.select_option('#x-spec', 'Lash Designer'); pg.click('[data-xaddsvc]'); pg.fill('#sp0', '260')
    pg.click('[data-xfinish]'); pg.wait_for_url(re.compile(r'#home$'))
def no_overflow(pg, name):
    w = pg.evaluate('()=>[document.documentElement.scrollWidth-innerWidth, (s=>s?s.scrollWidth-s.clientWidth:0)(document.querySelector(".sheet"))]')
    if max(w) > 1: problems.append(f'rolagem lateral em {name}: {w}')
def shot(pg, name): pg.wait_for_timeout(700); no_overflow(pg, name); pg.screenshot(path=f'{shots}/{name}.png')

try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        mob = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
        A = b.new_context(**mob).new_page(); watch(A, 'pro')
        B = b.new_context(**mob).new_page(); watch(B, 'cliente')
        C = b.new_context(viewport={'width': 1280, 'height': 900}).new_page(); watch(C, 'admin')
        step('contas')
        signup(A, 'Helena Duarte', '52998224725', 'helena@x.com', True)
        signup(B, 'Ana Souza', '11144477735', 'ana@x.com', False)
        signup(C, 'Admin Geral', '39053344705', 'adm@x.com', False)
        subprocess.run(['node', '--disable-warning=ExperimentalWarning', 'scripts/make-admin.js', 'adm@x.com'], cwd=root, env=env, check=True, capture_output=True)
        t1 = api(A, 'POST', '/api/threads', {'q': 'Compre meu curso barato agora mesmo, promoção'})['j']['id']
        t2 = api(A, 'POST', '/api/threads', {'q': 'Algumas pessoas sabem do que estou falando'})['j']['id']
        step('cliente denuncia pela tela')
        B.goto(base + '/#network'); B.reload(); B.wait_for_selector(f'[data-report="thread:{t1}"], [data-thread="{t1}"], .row-card')
        for t, m in ((t1, 'spam'), (t2, 'ofensivo')):
            B.evaluate('([t])=>openReport("thread",t)', [t]); B.check(f'input[name=rp-m][value={m}]'); B.click('#report-form button[type=submit]'); B.wait_for_selector('#report-form', state='detached')
        step('fila processa sozinha')
        for _ in range(40):
            r = api(C, 'GET', '/api/admin/mod/cases?status=todos')['j']
            if r['counts']['fila'] == 0 and r['counts']['revisao'] + r['counts']['decididos'] == 2: break
            time.sleep(0.5)
        assert r['counts']['revisao'] == 1 and r['counts']['decididos'] == 1, r['counts']
        step('usuária advertida vê a punição e contesta')
        def open_me():
            A.goto(base + '/#home'); A.reload(); A.wait_for_selector('main'); A.wait_for_timeout(800); A.evaluate('()=>openSettings()'); A.click('[data-mod-me]'); A.wait_for_selector('.mod-me')
        open_me(); A.wait_for_selector('.mod-item:has-text("Advertência")'); assert 'Ana Souza' not in A.inner_text('.sheet'); shot(A, 'usuaria-punicao')
        A.click('[data-mappeal]'); A.fill('#ap-t', 'curto'); A.click('#appeal-form button[type=submit]'); A.wait_for_selector('#ap-err:has-text("10")')
        A.fill('#ap-t', 'Era uma resposta a uma dúvida, não era propaganda.'); shot(A, 'usuaria-contestar'); A.click('#appeal-form button[type=submit]'); A.wait_for_selector('.mod-ap:has-text("em análise")')
        step('painel: revisão humana')
        C.reload(); C.goto(base + '/#admin'); C.reload(); C.click('[data-atab=ia]'); C.wait_for_selector('.mod-usage'); shot(C, 'admin-lista')
        C.click('[data-mcase]'); C.wait_for_selector('#decide-form'); shot(C, 'admin-caso')
        C.click('#decide-form button[type=submit]'); C.wait_for_selector('#dc-err:has-text("Escolha")')
        C.select_option('#dc-d', 'APPROVED'); C.click('#decide-form button[type=submit]'); C.wait_for_selector('#dc-err:has-text("regra")')
        C.select_option('#dc-r', 'ofensa'); C.select_option('#dc-p', 'suspensao'); C.fill('#dc-n', '2'); C.click('#decide-form button[type=submit]'); C.wait_for_selector('#toast .toast:has-text("registrada")')
        step('conta suspensa é bloqueada e avisada')
        x = api(A, 'POST', '/api/threads', {'q': 'Posso publicar estando suspensa?'}); assert x['s'] == 403, x
        open_me(); A.wait_for_selector('.mod-warn:has-text("suspensa")'); shot(A, 'usuaria-suspensa')
        step('painel: aceita a contestação')
        C.click('[data-mview=contestacoes]'); C.wait_for_selector('[data-mappeal-answer]'); shot(C, 'admin-contestacao')
        C.fill('[data-mappeal-answer] textarea', 'Revisamos e você tem razão.'); C.click('[data-mappeal-answer] button[value=sim]'); C.wait_for_selector('.status:has-text("Aceita")')
        assert api(B, 'GET', f'/api/threads/{t1}')['s'] == 200, 'conteúdo não voltou'
        step('retirar punição e salvar regras')
        C.click('[data-mview=decididos]'); C.wait_for_selector('.rep:has-text("má-fé"), [data-mcase]'); C.locator('[data-mcase]').first.click(); C.wait_for_selector('#decide-form')
        C.click('[data-mrevoke] >> nth=0'); C.click('[data-mrevoke] >> nth=0'); C.wait_for_selector('#toast .toast:has-text("retirada")')
        assert api(A, 'POST', '/api/threads', {'q': 'Voltei a publicar normalmente'})['s'] == 200
        C.keyboard.press('Escape'); C.wait_for_selector('.sheet', state='detached'); C.click('[data-mview=config]'); C.wait_for_selector('#modcfg-form')
        C.fill('#mc-auto', '30'); C.click('#modcfg-form button[type=submit]'); 
        C.fill('#mc-auto', '1'); C.click('#modcfg-form button[type=submit]'); C.wait_for_selector('#toast .toast:has-text("salvas")'); shot(C, 'admin-regras')
        assert api(C, 'GET', '/api/admin/mod/settings')['j']['policy']['autoMaxDays'] == 1
        step('isolamento e celular no painel')
        assert api(B, 'GET', '/api/admin/mod/cases')['s'] == 403
        assert api(B, 'POST', '/api/me/appeals', {'case_id': 2, 'texto': 'caso que não é meu, teste'})['s'] == 404
        C.set_viewport_size({'width': 390, 'height': 844}); C.reload(); C.wait_for_selector('h1'); C.click('[data-atab=ia]'); C.wait_for_selector('.mod-usage'); shot(C, 'admin-celular')
        C.click('[data-mview=decididos]'); C.wait_for_selector('[data-mcase]'); C.locator('[data-mcase]').first.click(); C.wait_for_selector('#decide-form'); shot(C, 'admin-celular-caso')
        assert 'token-secreto' not in C.content()
        print('OK' if not problems else 'PROBLEMAS:\n' + '\n'.join(problems))
        b.close()
finally:
    srv.terminate(); fake.shutdown(); print('shots:', shots)
