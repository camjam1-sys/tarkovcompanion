"""README screenshots: python3 scripts/shots/shots.py  (needs Python Playwright with Chromium).
Serves renderer/ locally, swaps the backend for stub-supabase.js and the desktop side for stub-native.js,
fills in sample data, and writes docs/screenshots/*.jpg. Run it after any change to how the app looks."""
import base64, functools, http.server, json, os, socketserver, sys, threading, time
from io import BytesIO
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
APP, OUT = os.path.join(ROOT, 'renderer'), os.path.join(ROOT, 'docs', 'screenshots')
read = lambda f: open(os.path.join(HERE, f), encoding='utf-8').read()
socketserver.TCPServer.allow_reuse_address = True
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
H = functools.partial(Quiet, directory=APP)
srv = socketserver.TCPServer(('127.0.0.1', 0), H); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'

newest = json.load(open(os.path.join(APP, 'changelog.json'), encoding='utf-8'))[0]['id']  # don't show the What's new pop-up
scan = json.loads(read('stash-scan.json'))
scan['image'] = 'data:image/jpeg;base64,' + base64.b64encode(open(os.path.join(HERE, 'stash.jpg'), 'rb').read()).decode()
now = int(time.time() * 1000)

def init(items, extra=''):
    return (f"window.__items={read(items)};window.__scan={json.dumps(scan)};"
            f"localStorage.setItem('tsb-seen-change',JSON.stringify({json.dumps(newest)}));{extra}" + read('stub-native.js'))

def save(pg, name, full=False):
    if pg.locator('#wnOk').count(): pg.click('#wnOk')
    pg.wait_for_timeout(500)
    Image.open(BytesIO(pg.screenshot(full_page=full))).convert('RGB').save(os.path.join(OUT, name + '.jpg'), quality=85)
    print('saved', name)

with sync_playwright() as p:
    b = p.chromium.launch()
    def art(r):
        f = os.path.join(os.environ['SHOT_ART'], r.request.url.split('/images/')[-1].split('/')[2].rsplit('.', 1)[0] + '.jpg')
        r.fulfill(path=f) if os.path.exists(f) else r.abort()

    def page(items='items-sample.json', extra=''):
        pg = b.new_page(viewport={'width': 1400, 'height': 900}, device_scale_factor=1)
        pg.route('**/vendor/supabase.js', lambda r: r.fulfill(body=read('stub-supabase.js'), content_type='application/javascript'))
        pg.route('https://fonts.googleapis.com/**', lambda r: r.abort())
        # SHOT_ART: a folder of the wiki pictures (Customs_Banner.jpg ...) and rank.png, for machines that can't reach them
        if os.environ.get('SHOT_ART'):
            pg.route('https://static.wikia.nocookie.net/**', art)
            pg.route('https://assets.tarkov.dev/player-level**', lambda r: r.fulfill(path=os.path.join(os.environ['SHOT_ART'], 'rank.png')))
        pg.add_init_script(init(items, extra))
        # admin pages stay out of the README
        pg.add_init_script("addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='#navAdmin{display:none!important}@media(min-width:1371px){#nav a:not(.navadm)::before{display:inline-block!important}}';document.head.appendChild(st)})")
        return pg
    # Quests, with two quests tagged as started from the game log
    pg = page(); pg.goto(URL + '#quests'); pg.wait_for_timeout(3500)
    ids = pg.evaluate("[...document.querySelectorAll('[data-act=done]')].slice(0,3).map(b=>b.dataset.id)")
    if ids: pg.evaluate("q=>localStorage.setItem('tsb-qlog',JSON.stringify(q))", {ids[0]: {'started': now - 3 * 3600e3}, ids[-1]: {'started': now - 7200e3}})
    pg.reload(); pg.wait_for_timeout(3500); save(pg, 'quests'); pg.close()
    # Full-screen map with a squadmate and a quest marker pop-up
    pg = page(); pg.goto(URL + '#maps'); pg.wait_for_timeout(3500)
    if pg.locator('#wnOk').count(): pg.click('#wnOk')
    pg.click('[data-act=fs]'); pg.wait_for_timeout(600)
    mk = pg.locator('.mk[data-o]')
    if mk.count() > 3: mk.nth(3).evaluate('e=>e.click()'); pg.wait_for_timeout(400)
    save(pg, 'map'); pg.close()
    # Ammo
    pg = page(); pg.goto(URL + '#ammo'); pg.wait_for_timeout(3500)
    pg.evaluate("(()=>{const r=document.querySelector('tr[data-id=a3]');if(r)r.click()})()")
    save(pg, 'ammo', True); pg.close()
    # Item
    pg = page(extra="localStorage.setItem('tsb-itemhist',JSON.stringify([{id:'i0',at:%d},{id:'a2',at:%d},{id:'i3',at:%d}]));" % (now, now - 600000, now - 900000))
    pg.goto(URL + '#stash'); pg.wait_for_timeout(3500)
    if pg.locator('#wnOk').count(): pg.click('#wnOk')
    pg.click('[data-act=sbsub][data-v=items]'); pg.wait_for_timeout(300)
    pg.fill('#itemQ', 'chain'); pg.wait_for_timeout(400); pg.locator('[data-act=itemsel]').first.click(); pg.wait_for_timeout(500); save(pg, 'item'); pg.close()
    # Hideout
    pg = page(extra="localStorage.setItem('tsb-hideout',JSON.stringify({gen:1,sec:2}));localStorage.setItem('tsb-edition',JSON.stringify('eod'));")
    pg.goto(URL + '#hideout'); pg.wait_for_timeout(3500); save(pg, 'hideout'); pg.close()
    # Prices: every item, best place to sell
    pg = page(extra="localStorage.setItem('tsb-sbsub',JSON.stringify('prices'));localStorage.setItem('tsb-prview',JSON.stringify('list'));"); pg.goto(URL + '#stash'); pg.wait_for_timeout(3500)
    if pg.locator('#wnOk').count(): pg.click('#wnOk')
    pg.click('.chip[data-v="Barter items"]'); pg.wait_for_timeout(400); save(pg, 'prices'); pg.close()
    # Settings
    pg = page(); pg.goto(URL + '#setup'); pg.wait_for_timeout(3500); save(pg, 'settings'); pg.close()
    b.close()
srv.shutdown()
