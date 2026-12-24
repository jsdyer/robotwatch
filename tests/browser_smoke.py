"""Exercise the actual build with external scripts stubbed and no visitor reports."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from functools import partial
import json,threading
from playwright.sync_api import sync_playwright,expect

root=Path(__file__).resolve().parents[1]
out=root/'browser-checks'
out.mkdir(exist_ok=True)
data=json.loads((root/'dist/data/archive.json').read_text())
with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root/'dist'))) as http,sync_playwright() as p:
    threading.Thread(target=http.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(http.server_port)
    b=p.chromium.launch()
    for w in (360,1350):
        page=b.new_page(viewport={'width':w,'height':930})
        page.route('**/assets/**',lambda r:r.fulfill(content_type='application/javascript',body=''))
        errors=[];requests=[]
        page.on('pageerror',lambda e:errors.append(e))
        page.on('request',lambda r:requests.append(r.url))
        page.goto(base+'/#case=2026-12-24-datadrawer-1')
        expect(page.locator('#name')).to_have_text('Data Drawer')
        expect(page.locator('#readings')).to_contain_text('316')
        expect(page.locator('.library')).to_have_count(len(json.loads((root/'dist/libraries.json').read_text())))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=str(out/('archive-'+str(w)+'.png')))
        page.select_option('#compare','2026-12-24-planetpapers-1')
        page.locator('#play').click()
        page.select_option('#filter','direct')
        expect(page.locator('#name')).to_be_visible()
        page.fill('#search','zzyzx')
        expect(page.locator('#no-matches')).to_be_visible()
        page.click('#clear')
        requests.clear()
        page.set_input_files('#load',{'name':'example.csv','mimeType':'text/csv','buffer':b'tool,minute,views,screened,flagged\nlocaltest,2026-01-01T00:03Z,104,96,78'})
        expect(page.locator('#name')).to_have_text('localtest')
        assert not requests and 'localtest' not in page.url
        page.click('#reset')
        page.goto(base+'/libraries/')
        expect(page.locator('h1')).to_be_visible()
        assert not errors,errors
        page.close()
    b.close()
