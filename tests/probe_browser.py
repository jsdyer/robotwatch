"""Exercise Probe Watch from the actual 100-square HTTP error comparison."""
from playwright.sync_api import expect


def check_probe_watch(page, lens):
    date = lens.locator('select')
    picker = page.locator('#pw-day')
    count = page.locator('#pw-count')
    lens.locator('button[data-mode="errors"]').click()
    expect(lens.locator('#omit-checks')).to_be_hidden()
    for day, total, selected, squares, settings in [
            ('2026-12-26', '2,779', '852', '31', '603'),
            ('2026-12-30', '20,357', '826', '4', '519')]:
        date.select_option(day)
        expect(lens.locator('.tl-legend')).to_contain_text(total + ' HTTP errors')
        expect(lens.locator('.tl-group[aria-pressed=true] b')).to_have_text(selected)
        expect(lens.locator('.tl-score strong')).to_have_text(squares)
        expect(lens.locator('.tl-grid i')).to_have_count(100)
        expect(lens.locator('.tl-note a[download]')).to_have_attribute('href', './data/probe-watch.csv')
        lens.locator('.tl-fact a[href="#probe-watch"]').click()
        expect(picker).to_have_value(day)
        expect(count).to_have_text(settings)
        expect(page.locator('#pw-choices [data-kind=config]')).to_have_attribute('aria-pressed', 'true')

    expect(page.locator('#pw-intro')).to_contain_text('236 of 921 matches (25.6%')
    expect(page.locator('#pw-near b')).to_have_text(['—','0','0','236','0','0','0'])
    page.locator('#pw-near button').nth(2).click()
    expect(page.locator('#pw-point')).to_contain_text('15:15–15:20 UTC · 0 matches')
    page.locator('#pw-peak').click()
    expect(page.locator('#pw-point')).to_contain_text('236 matches')
    page.locator('#pw-window').select_option('2026-12-30')
    expect(page.locator('#pw-port-result b')).to_have_text(['16','9','1'])

    # The illustration can change the number of devices without changing the total.
    page.locator('#pw-many').click()
    expect(page.locator('#pw-many')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#pw-machines .pw-pc')).to_have_text(['173', '173', '173'])
    expect(page.locator('#pw-machines strong')).to_have_text('519 requests')
    page.locator('#pw-one').click()
    expect(page.locator('#pw-machines .pw-pc')).to_have_text('519')

    # A suppressed or absent category must not become a zero on a different date.
    page.locator('#pw-choices [data-kind=backup]').click()
    expect(count).to_have_text('—')
    expect(page.locator('#pw-label')).to_contain_text('No published count')
    expect(page.locator('#pw-demo')).to_be_hidden()
    page.locator('#pw-bars button[aria-label^="26 Dec 2026"]').click()
    expect(picker).to_have_value('2026-12-26')
    expect(count).to_have_text('73')
    picker.select_option('2026-12-29')
    expect(count).to_have_text('—')
    expect(page.locator('#pw-demo')).to_be_hidden()
    picker.select_option('2026-12-30')
    page.locator('#pw-choices [data-kind=config]').click()
    expect(count).to_have_text('519')
    expect(page.locator('#pw-sum')).to_contain_text('1,585')
    expect(page.locator('#pw-demo')).to_be_visible()
    lens.locator('button[data-mode="requests"]').click()
    expect(date).to_have_value('2026-12-30')
    expect(lens.locator('.tl-score strong')).to_have_text('75')
