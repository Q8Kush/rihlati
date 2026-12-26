"""اختبار شامل في متصفح حقيقي: المسافر ← الإدارة ← التذكرة ← المشرف (مع وبدون إنترنت) ← الشركة."""
import os, re, sys, json
import cv2, numpy as np
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('BASE', 'http://localhost:3920')
OUT = os.environ.get('OUT', '/tmp/rh-shots')
os.makedirs(OUT, exist_ok=True)
errors = []

def watch(page, name):
    page.on('console', lambda m: m.type == 'error' and errors.append(f'[{name}] console: {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'[{name}] pageerror: {e}'))

def shot(page, name, full=True):
    page.screenshot(path=f'{OUT}/{name}.png', full_page=full)

# صورة إيصال حقيقية
receipt = np.full((900, 600, 3), 245, np.uint8)
cv2.putText(receipt, 'BANK TRANSFER 175,000 SDG', (30, 200), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (40, 40, 40), 2)
cv2.imwrite('/tmp/receipt.jpg', receipt)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    mobile = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ar')

    # ---------- المسافر ----------
    pc = browser.new_context(**mobile)
    pg = pc.new_page(); watch(pg, 'passenger')
    pg.goto(BASE + '/')
    pg.wait_for_selector('#search')
    shot(pg, '01-search')
    pg.click('[data-date]:nth-child(2)')  # بكرة
    pg.click('#search button[type=submit]')
    pg.wait_for_selector('.trip-card')
    shot(pg, '02-trips')
    pg.click('a.trip-card >> nth=0')
    pg.wait_for_selector('.timeline')  # صفحة تفاصيل الرحلة: الوصول المتوقع والسياسات والتقييمات
    assert 'وصول متوقع' in pg.locator('.timeline').inner_text()
    shot(pg, '02b-trip-details')
    pg.click('.sticky-foot a.btn')
    pg.wait_for_selector('.seat-grid')
    assert pg.locator('.seat:disabled').count() >= 19, 'المقاعد المحجوزة لم تظهر'
    pg.click('.seat[data-seat="3"]')
    expect(pg.locator('[data-next]')).to_be_enabled()
    shot(pg, '03-seats')
    pg.click('[data-next]')
    pg.wait_for_selector('#book')
    pg.fill('[name=contactName]', 'مجاهد أحمد')
    pg.fill('[name=contactPhone]', '0912345600')
    pg.select_option('[name=idType0]', 'passport')
    pg.fill('[name=idNumber0]', 'p0123456')
    shot(pg, '04-book')
    pg.click('#book button[type=submit]')
    pg.wait_for_selector('[data-timer]')
    ref = re.search(r'#/order/([A-Z0-9]+)', pg.url).group(1)
    shot(pg, '05-pay')
    pg.set_input_files('input[type=file]', '/tmp/receipt.jpg')
    expect(pg.locator('[data-send]')).to_be_enabled()
    pg.click('[data-send]')
    pg.wait_for_selector('text=اكتب رقم العملية')
    pg.fill('[name=txn]', 'BK-20261214-777')
    shot(pg, '05b-pay-txn')
    pg.click('[data-send]')
    pg.wait_for_selector('text=استلمنا الإيصال')
    shot(pg, '06-pending')
    print('order ref', ref)

    # ---------- الإدارة ----------
    ac = browser.new_context(viewport={'width': 1280, 'height': 860}, locale='ar')
    ad = ac.new_page(); watch(ad, 'admin')
    ad.goto(BASE + '/admin')
    ad.fill('[name=phone]', '0900000000'); ad.fill('[name=password]', 'admin-demo-123')
    ad.click('button[type=submit]')
    ad.wait_for_selector('.kpi')
    shot(ad, '10-admin-home')
    ad.goto(BASE + '/admin#/review')
    ad.locator('[data-order]', has_text=ref).wait_for()
    shot(ad, '11-admin-review')

    # الشركة تراجع الإيصال ورقم العملية وتؤكد
    cr = browser.new_context(**mobile)
    crp = cr.new_page(); watch(crp, 'company-review')
    crp.goto(BASE + '/company')
    crp.fill('[name=phone]', '0911000001'); crp.fill('[name=password]', 'company-demo-123')
    crp.click('button[type=submit]'); crp.wait_for_selector('.tabbar')
    crp.goto(BASE + '/company#/orders')
    card = crp.locator('[data-order]', has_text=ref)
    card.wait_for()
    assert 'BK-20261214-777' in card.inner_text(), 'رقم العملية لا يظهر للشركة'
    assert 'P0123456' in card.inner_text(), 'الإثبات لا يظهر للشركة'
    card.locator('[data-show]').click()
    card.locator('img').wait_for()
    shot(crp, '17-company-review')
    # الشريط السفلي بدل القائمة الجانبية: «كل الأقسام» ثم الرجوع للحجوزات
    assert crp.locator('.side').count() == 0
    crp.click('.tabbar a[data-tab="more"]'); crp.wait_for_selector('.hub-item')
    shot(crp, '18-company-hub', full=False)
    crp.click('.hub-item[href="#/orders"]'); crp.wait_for_selector('[data-order]')
    card = crp.locator('[data-order]', has_text=ref)
    card.locator('[data-confirm]').click()
    crp.wait_for_selector('text=تم التأكيد')
    ad.goto(BASE + '/admin#/orders'); ad.wait_for_selector('[data-order]')
    shot(ad, '12-admin-orders')
    ad.goto(BASE + '/admin#/companies'); ad.wait_for_selector('table')
    shot(ad, '13-admin-companies')
    ad.goto(BASE + '/admin#/finance?tab=daily'); ad.wait_for_selector('.fin-tabs')
    shot(ad, '14-admin-settlements')
    ad.goto(BASE + '/admin#/settings'); ad.wait_for_selector('[data-city]')
    shot(ad, '15-admin-settings')

    # ---------- التذكرة ----------
    pg.wait_for_selector('.bticket', timeout=25000)  # الصفحة تتحدث تلقائياً
    shot(pg, '07-ticket')
    code = pg.locator('.bt-code b').first.inner_text().strip()
    assert re.fullmatch(r'[A-HJ-NP-Z]\d{4}', code), code
    pg.locator('.bt-qr').first.evaluate("e => e.scrollIntoView({block: 'center'})"); pg.wait_for_timeout(300)
    pg.locator('.bt-qr').first.screenshot(path=f'{OUT}/qr.png')
    img = cv2.imread(f'{OUT}/qr.png')
    qr_text, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    assert qr_text.startswith('RH1.'), f'QR غير مقروء: {qr_text!r}'
    print('ticket code', code, 'qr', qr_text)
    wa = pg.locator('.app-ticket a.btn.sun').first.get_attribute('href')
    assert wa.startswith('https://wa.me/249912345600') and code in __import__('urllib.parse').parse.unquote(wa)
    pg.goto(BASE + '/#/my'); pg.wait_for_selector('.trip-card')
    shot(pg, '08-my')
    # الشريط السفلي بدل القائمة الجانبية
    assert pg.locator('header [data-menu]').count() == 0
    pg.click('.tabbar a[data-tab="more"]'); pg.wait_for_selector('.more-list')
    shot(pg, '09-passenger-corner', full=False)
    pg.click('.tabbar a[data-tab="book"]')
    pg.wait_for_selector('#search')

    # ---------- المشرف ----------
    ic = browser.new_context(**mobile)
    ins = ic.new_page(); watch(ins, 'inspector')
    ins.goto(BASE + '/inspector')
    ins.fill('[name=phone]', '0911000101'); ins.fill('[name=password]', 'inspector-demo-123')
    shot(ins, '20-inspector-login')
    ins.click('button[type=submit]')
    ins.wait_for_selector('.tabbar')
    shot(ins, '21-inspector-trips')
    ins.click('.tabbar a[data-tab="account"]'); ins.wait_for_selector('[data-sync]')
    shot(ins, '25-inspector-account', full=False)
    ins.click('.tabbar a[data-tab="upcoming"]')  # رحلة بكرة في تبويب «القادمة»
    ins.wait_for_timeout(800)
    tomorrow_card = ins.locator('.trip-pick', has_text='بورتسودان').filter(has_text='صعد 0 من 20')
    tomorrow_card.first.click()
    ins.wait_for_selector('.code-input')
    ins.fill('.code-input', code.lower())
    ins.click('[data-code] button')
    ins.wait_for_selector('.result.ok')
    assert 'جواز سفر: P0123456' in ins.locator('.result').inner_text()
    shot(ins, '22-inspector-ok')
    ins.fill('.code-input', code)
    ins.click('[data-code] button')
    ins.wait_for_selector('.result.bad')
    assert 'مستخدمة' in ins.locator('.result').inner_text()
    shot(ins, '23-inspector-used')
    ins.fill('.code-input', 'Z0000')
    ins.click('[data-code] button')
    assert 'غير صحيح' in ins.locator('.result').inner_text()

    # بدون إنترنت: الصفحة تفتح من الحفظ والتحقق يعمل ويُرسل لاحقاً
    other_code = ins.evaluate("""() => { const k = Object.keys(localStorage).find(x => x.startsWith('rh_ins_m_'));
        return JSON.parse(localStorage.getItem(k)).tickets.find(t => !t.boardedAt).code; }""")
    ins.wait_for_timeout(1500)
    ic.set_offline(True)
    ins.reload()
    ins.wait_for_selector('.code-input', timeout=15000)
    assert 'بدون إنترنت' in ins.locator('.netbar').inner_text()
    ins.fill('.code-input', other_code)
    ins.click('[data-code] button')
    ins.wait_for_selector('.result.ok')
    assert '1 صعود في انتظار الإرسال' in ins.locator('.netbar').inner_text()
    shot(ins, '24-inspector-offline')
    ic.set_offline(False)
    ins.evaluate("() => window.dispatchEvent(new Event('online'))")
    ins.wait_for_function("() => document.querySelector('.netbar').innerText.includes('متزامن')", timeout=15000)
    print('offline boarding synced ✓')

    # ---------- الشركة ----------
    cc = browser.new_context(viewport={'width': 1280, 'height': 860}, locale='ar')
    co = cc.new_page(); watch(co, 'company')
    co.goto(BASE + '/company')
    co.fill('[name=phone]', '0911000001'); co.fill('[name=password]', 'company-demo-123')
    co.click('button[type=submit]')
    co.wait_for_selector('.kpi')  # لوحة القيادة
    shot(co, '29-company-dashboard')
    co.goto(BASE + '/company#/trips')
    co.wait_for_selector('.ctrip-card')
    shot(co, '30-company-trips')
    # الرحلة في قسم مدينة تحركها، وفيها 20 مؤكد، 2 صعدوا (أخضر)
    card = co.locator('.ctrip-card', has_text='20/49').first
    if not card.count():
        for tab in co.locator('.city-tabs .chip').all():
            tab.click(); co.wait_for_timeout(600)
            if co.locator('.ctrip-card', has_text='20/49').count(): break
        card = co.locator('.ctrip-card', has_text='20/49').first
    card.click()
    co.wait_for_selector('.bgrid .bseat')
    boarded = co.locator('.bseat.boarded').count()
    assert boarded == 2, f'المتوقع 2 صعدوا، وجدنا {boarded}'
    assert co.locator('.bseat.paid').count() == 18
    shot(co, '31-company-board', full=False)
    co.locator('.bseat.boarded').first.click(); co.wait_for_selector('.sheet .facts')
    assert 'صعد الباص' in co.locator('.sheet').inner_text()
    co.keyboard.press('Escape')
    co.goto(BASE + '/company#/new'); co.wait_for_selector('form')
    co.fill('[name=price]', '175000')
    co.click('button[type=submit]')
    co.wait_for_selector('text=البص عنده رحلة في نفس اليوم')
    shot(co, '32-company-new')
    for name in ['vehicles', 'prices', 'inspectors', 'payments']:
        co.goto(BASE + f'/company#/{name}'); co.wait_for_timeout(500)
        shot(co, f'33-company-{name}')
    cm = browser.new_context(**mobile).new_page(); watch(cm, 'company-mobile')
    cm.goto(BASE + '/company'); cm.fill('[name=phone]', '0911000001'); cm.fill('[name=password]', 'company-demo-123')
    cm.click('button[type=submit]'); cm.wait_for_selector('.kpi')
    shot(cm, '34-company-mobile')
    am = browser.new_context(**mobile).new_page(); watch(am, 'admin-mobile')
    am.goto(BASE + '/admin'); am.fill('[name=phone]', '0900000000'); am.fill('[name=password]', 'admin-demo-123')
    am.click('button[type=submit]'); am.wait_for_selector('.kpi')
    am.goto(BASE + '/admin#/review'); am.wait_for_timeout(800)
    shot(am, '16-admin-mobile-review')

    # تجاوز الشاشة أفقياً = خلل في التصميم
    for pgx, nm in [(pg, 'passenger'), (ins, 'inspector'), (cm, 'company-mobile'), (am, 'admin-mobile')]:
        w = pgx.evaluate('document.documentElement.scrollWidth')
        if w > 392: errors.append(f'[{nm}] عرض الصفحة {w}px أكبر من الشاشة')
    browser.close()

real = [e for e in errors if 'fonts.g' not in e and 'ERR_INTERNET_DISCONNECTED' not in e and 'net::ERR' not in e and '409' not in e]
print('\n'.join(real) if real else 'لا أخطاء في الصفحات ✓')
sys.exit(1 if real else 0)
