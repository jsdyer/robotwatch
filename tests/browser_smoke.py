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
        expect(page.locator('#paper-copy')).to_have_attribute('href','./cases/2026-12-24-datadrawer-1/')
        page.select_option('#period','30')
        expect(page.locator('#period-report')).not_to_be_empty()
        page.select_option('#period','7')
        page.select_option('#history-metric','flagged')
        expect(page.locator('#history-note')).to_contain_text('screened burst views')
        page.select_option('#history-metric','medianMs')
        expect(page.locator('#history-note')).to_contain_text('milliseconds')
        expect(page.locator('.library')).to_have_count(len(json.loads((root/'dist/libraries.json').read_text())))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator('.library select').first.select_option('1')
        expect(page.locator('#library-list')).to_contain_text('+6.2%')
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
        expect(page.locator('#paper-copy')).to_be_hidden()
        assert not requests and 'localtest' not in page.url
        page.click('#reset')
        page.goto(base+'/libraries/')
        expect(page.locator('h1')).to_be_visible()
        page.set_viewport_size({'width':320,'height':800})
        page.goto(base+'/cases/2026-12-24-datadrawer-1/')
        expect(page.locator('main')).to_contain_text('95.3%')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        sample=dict(data)
        sample['coverage']=[{'day':f'2026-12-{d:02d}','minutes':1440} for d in range(11,25)]
        page.route('**/data/archive.json', lambda r:r.fulfill(json=sample))
        page.goto(base+'/#ledger')
        expect(page.locator('#period-report')).to_contain_text('previously')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.select_option('#period','30')
        expect(page.locator('#period-report')).to_contain_text('14 of 60')
        assert not errors,errors
        page.close()
    b.close()
