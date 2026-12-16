"""Monta o site: junta os arquivos de web/src em public/index.html, public/styles.css e public/app.js.
Sem scripts nem estilos dentro do HTML (o servidor usa uma política de segurança que bloqueia script inline)."""
import os, re, hashlib
d = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(d, '..', 'public')
os.makedirs(out, exist_ok=True)
r = lambda f: open(os.path.join(d, 'src', f), encoding='utf-8').read()

def min_css(t):
    t = re.sub(r'/\*.*?\*/', '', t, flags=re.S)
    parts = re.split(r'("(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\')', t)   # textos entre aspas ficam intactos
    for i in range(0, len(parts), 2):
        x = re.sub(r'\s+', ' ', parts[i])
        x = re.sub(r' ?([{};,]) ?', r'\1', x)
        x = x.replace(';}', '}')
        parts[i] = x
    return ''.join(parts).strip()

def min_js(t):   # só remove linhas que são apenas comentário (seguro: não mexe em strings, regex nem templates)
    out = []
    for ln in t.split('\n'):
        a = ln.strip()
        if a.startswith('//') or (a.startswith('/*') and a.endswith('*/') and a.count('/*') == 1):
            continue
        out.append(ln)
    return '\n'.join(out)

head = r('styles-head.html')
font = re.search(r'<link rel="stylesheet"[^>]*>', head).group(0)
css = min_css(re.search(r'<style>(.*)</style>', head, re.S).group(1) + '\n' + r('extra.css') + '\n' + r('fx.css') + '\n' + r('perf.css') + '\n' + r('brand.css') + '\n' + r('tabbar.css') + '\n' + r('auth2.css') + '\n' + r('weak.css') + '\n' + r('v3.css') + '\n' + r('mod.css'))


js = min_js('\n'.join(r(f) for f in ['data.js', 'api.js', 'media.js', 'app1.js', 'app2.js', 'app3.js', 'auth.js', 'app5.js', 'pubs.js', 'svc.js', 'tabbar.js', 'v3.js', 'mod.js', 'app4.js', 'fx.js']))
# fontes: liberadas depois da 1ª pintura (o link nasce com media=print e o app.js troca para all); <noscript> mantém o modo normal
js = "document.querySelectorAll('link[data-async]').forEach(function(l){l.media='all'});\n" + js
font_async = font.replace('rel="stylesheet"', 'rel="stylesheet" media="print" data-async')
ver = lambda t: hashlib.sha1(t.encode('utf-8')).hexdigest()[:10]
vcss, vjs = ver(css), ver(js)   # endereço muda quando o arquivo muda => o navegador guarda por 1 ano sem reconsultar

html = ('<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n'
 '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
 '<meta name="color-scheme" content="light">\n<meta name="theme-color" content="#381126">\n'
 '<meta name="application-name" content="HAS BEAUTY">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="HAS BEAUTY">\n<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
 '<meta property="og:type" content="website">\n<meta property="og:site_name" content="HAS BEAUTY">\n<meta property="og:locale" content="pt_BR">\n<meta property="og:title" content="HAS BEAUTY — para quem vive de beleza">\n<meta property="og:description" content="Profissionais, educadoras, lojas, marcas e eventos do mercado da beleza em um só lugar.">\n<meta property="og:image" content="/icon-512.png">\n'
 '<meta name="twitter:card" content="summary">\n<meta name="twitter:title" content="HAS BEAUTY — para quem vive de beleza">\n<meta name="twitter:description" content="Profissionais, educadoras, lojas, marcas e eventos do mercado da beleza em um só lugar.">\n'
 '<meta name="description" content="HAS BEAUTY — para quem vive de beleza. Uma marca que conecta, valoriza e dá visibilidade a quem movimenta o mercado da beleza.">\n'
 '<title>HAS BEAUTY</title>\n<link rel="icon" type="image/svg+xml" href="/favicon.svg">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">\n'
 '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
 '<link rel="stylesheet" href="/styles.css?v=' + vcss + '">\n' + font_async + '\n<noscript>' + font + '</noscript>\n'
 '<script src="/app.js?v=' + vjs + '" defer></script>\n'
 '</head>\n<body>\n' + r('logo-sprite.svg') + '\n<div id="app"><div class="boot" role="status" aria-label="Carregando"><b>HAS BEAUTY</b><i></i></div></div>\n'
 '<div id="ov" class="ov" hidden></div>\n<div id="toast" role="status" aria-live="polite"></div>\n'
 '<noscript><p style="text-align:center;padding:40px;font-family:sans-serif">O HAS BEAUTY precisa do JavaScript ligado para funcionar.</p></noscript>\n'
 '</body>\n</html>\n')
for name, text in (('index.html', html), ('styles.css', css), ('app.js', js)):
    open(os.path.join(out, name), 'w', encoding='utf-8').write(text)
print('ok', len(html), len(css), len(js), vcss, vjs)
