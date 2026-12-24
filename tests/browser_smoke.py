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
        expect(page.locator('#clue-text')).to_contain_text('20 times')
        page.click('#agent-jump')
        expect(page.locator('#software')).to_contain_text('No software breakdown')
        expect(page.locator('#agent-rows .row')).to_have_count(0)
        page.locator('#choices button').nth(1).click()
        expect(page.locator('#answer')).to_contain_text('Correct')
        expect(page.locator('#answer a')).to_have_attribute('href','https://api.slack.com/robots')
        page.click('#next-quiz')
        expect(page.locator('#answer')).to_be_empty()
        page.locator('#choices button').first.click()
        expect(page.locator('#answer')).to_contain_text('Answer · ChatGPT-User')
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
        expect(page.locator('#software')).to_be_hidden()
        assert not requests and 'localtest' not in page.url
        page.click('#reset')
        page.goto(base+'/libraries/')
        expect(page.locator('h1')).to_be_visible()
        page.set_viewport_size({'width':320,'height':800})
        page.goto(base+'/cases/2026-12-24-datadrawer-1/')
        expect(page.locator('main')).to_contain_text('95.3%')
        expect(page.locator('main')).to_contain_text('No software breakdown')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        sample=dict(data)
        # Inject an independent browser fixture. Keep historical data unchanged.
        example=dict(next(c for c in data['cases'] if c['id']=='2026-12-24-planetpapers-1'),
                     tool='sample',name='Example',id='2026-12-24-sample-1',flags=242,
                     agents=[dict(family='WebDriver',views=232),dict(family='Chrome',views=200)])
        sample['cases']=[example]+[c for c in data['cases'] if c['id'] in
                        ('2026-12-24-planetpapers-1','2026-12-22-planetpapers-1')]
        sample['coverage']=[{'day':f'2026-12-{d:02d}','minutes':1440} for d in range(11,25)]
        sample['bots']=[dict(day='2026-12-24',family='Googlebot',views=500)]
        page.route('**/data/archive.json', lambda r:r.fulfill(json=sample))
        page.goto(base+'/#ledger')
        expect(page.locator('#period-report')).to_contain_text('previously')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.select_option('#period','30')
        expect(page.locator('#period-report')).to_contain_text('14 of 60')
        page.select_option('#filter','agents')
        expect(page.locator('#cases button')).to_have_count(1)
        expect(page.locator('#agent-rows .row')).to_have_count(2)
        expect(page.locator('#agent-rows .flagged')).to_contain_text('WebDriver')
        expect(page.locator('#agent-rows')).to_contain_text('Chrome')
        expect(page.locator('#agent-coverage')).to_contain_text('10 views')
        page.check('#hide-flagged')
        expect(page.locator('#remaining')).to_have_text('200 views · 242 hidden')
        expect(page.locator('#readings')).to_contain_text('442')
        expect(page.locator('#bots')).to_contain_text('Googlebot')
        expect(page.locator('#software')).not_to_contain_text('Googlebot')
        page.select_option('#filter','all')
        page.locator('[data-case="2026-12-24-planetpapers-1"]').click()
        expect(page.locator('#agent-rows')).to_be_empty()
        expect(page.locator('#clue-text')).to_contain_text('116 views')
        expect(page.locator('#hide-flagged')).not_to_be_checked()
        page.check('#hide-flagged')
        expect(page.locator('#remaining')).to_have_text('0 views · 442 hidden')
        page.click('#compare-clue')
        expect(page.locator('#difference')).to_contain_text('Busiest minute')
        expect(page.locator('#compare')).to_have_value('2026-12-22-planetpapers-1')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors
        page.close()
    b.close()
