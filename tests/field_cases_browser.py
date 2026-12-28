"""Exercise each approved replay when it arrives in the public build."""
from playwright.sync_api import expect


def check_field_cases(page, base, cases):
    for case in cases:
        slug = case['id']
        page.goto(f'{base}/cases/{slug}/')
        frame = page.locator(f'[data-field-case="{slug}"]')
        frame.scroll_into_view_if_needed()
        expect(frame.locator('figure')).to_be_visible()
        for button in frame.locator('.fc-timeline button').all():
            assert button.evaluate("""el => {
                const range = document.createRange()
                range.selectNodeContents(el)
                return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1
            }""")
        bars = frame.locator('.fc-chart button')
        controls = {'airport-gap': 'Lake Profiles', 'ix-ledger': 'All site requests',
                    'sitemap-clock': 'AhrefsBot', 'browser-tasks': 'Data transfer'}
        if slug[11:] in controls:
            chart = frame.locator('figure.watch-chart')
            expect(chart).to_be_visible()
            switch = chart.get_by_role('button', name=controls[slug[11:]], exact=True)
            switch.press('Enter')
            expect(switch).to_have_attribute('aria-pressed', 'true')
            if slug.endswith('-browser-tasks'):
                chart.get_by_role('button', name='Time of day', exact=True).click()
            if slug.endswith(('-sitemap-clock', '-browser-tasks')):
                label = 'Sitemap pass' if slug.endswith('-sitemap-clock') else 'Browser task window'
                slider = chart.get_by_role('slider', name=label)
                slider.press('Home')
                expect(slider).to_have_value(slider.get_attribute('min'))
                slider.press('End')
                expect(slider).to_have_value(slider.get_attribute('max'))
        elif slug.endswith(('-seranking-errors', '-mj12bot', '-ahrefsbot', '-keenable-redirects')):
            chart = frame.locator('figure.study-chart')
            expect(chart).to_be_visible()
            buttons = chart.locator('.sc-choices button')
            readout = chart.locator('.sc-status')
            initial = readout.text_content()
            buttons.first.press('ArrowRight')
            expect(buttons.nth(1)).to_have_attribute('aria-pressed', 'true')
            expect(readout).not_to_have_text(initial)
            if slug.endswith('-ahrefsbot'):
                slider = chart.get_by_role('slider')
                slider.press('Home')
                expect(slider).to_have_value('1')
            else:
                label = ('Sitemap order' if slug.endswith('-seranking-errors') else
                         'Busiest path' if slug.endswith('-mj12bot') else 'Pair rate')
                mode = chart.get_by_role('button', name=label, exact=True)
                mode.click()
                expect(mode).to_have_attribute('aria-pressed', 'true')
        elif slug.endswith(('-meta-webindexer', '-seranking')):
            expect(frame.locator('figure.rhythm-chart')).to_be_visible()
            slider = frame.get_by_role('slider')
            slider.press('Home')
            expect(slider).to_have_value('0')
            frame.get_by_role('button', name='Zoom in').click()
            expect(frame.get_by_role('button', name='Zoom out')).to_be_visible()
            slider.press('End')
            expect(slider).to_have_value(str(len(case['ends']) - 1))
            scale = frame.get_by_role('button', name='Same scale')
            scale.click()
            expect(scale).to_have_attribute('aria-pressed', 'true')
        elif slug.endswith('-baiduspider'):
            counts = frame.get_by_role('button', name='Requests', exact=True)
            counts.click()
            expect(counts).to_have_attribute('aria-pressed', 'true')
            if any(line[k] is None for k in ('pages', 'json', 'scripts') for line in case['series']):
                expect(frame).to_contain_text('Hidden')
        elif slug.endswith('-perplexitybot'):
            expect(frame.locator('select option')).to_have_count(len(case['edges']))
            frame.locator('input[type=range]').press('Home')
            expect(frame.locator('.fc-seen')).to_have_count(0)
            frame.get_by_role('button', name='Long route').click()
            expect(frame.locator('.fc-path li').first).to_be_visible()
            frame.get_by_role('button', name='First record').click()
            expect(frame.locator('select')).to_have_value('0')
            frame.locator('.fc-lake-map span').last.click()
            expect(frame.locator('select')).to_have_value(str(len(case['edges']) - 1))
        else:
            if slug.endswith('-shapbot'):
                frame.get_by_role('button', name='New in each group').click()
                expect(bars).to_have_count(len(case['steps']))
            elif slug.endswith('-riverbot'):
                frame.get_by_role('button', name='Per minute', exact=True).click()
                expect(bars).to_have_count(len(case['waves']))
            elif slug.endswith('-planet-papers'):
                frame.get_by_role('button', name='Cumulative').click()
                expect(bars).to_have_count(len(case['series'][0]['minutes']))
                if any(d['distinct'] is None for d in case['series']):
                    expect(frame).to_contain_text('Count withheld')
            bars.last.press('Home')
            expect(bars.first).to_have_attribute('aria-pressed', 'true')
            bars.first.press('End')
            expect(bars.last).to_have_attribute('aria-pressed', 'true')
        assert frame.evaluate('r=>r.scrollWidth<=r.clientWidth+2')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
