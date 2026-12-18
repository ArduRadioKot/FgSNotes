import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'

const catalog = new URL('../dist/index.html', import.meta.url).href
let browser
before(async () => { browser = await chromium.launch() })
after(async () => { await browser?.close() })

async function openCatalog(t, options = {}) {
    const page = await browser.newPage({ offline: true, locale: 'ru-RU', ...options })
    page.setDefaultTimeout(8000)
    const issues = []
    page.on('pageerror', error => issues.push(error.message))
    page.on('request', request => {
        if (/^https?:/.test(request.url())) issues.push(request.url())
    })
    t.after(async () => {
        await page.close()
        assert.deepEqual(issues, [])
    })
    return page
}

test('the offline catalog opens all 21 live examples with matching source code', async t => {
    const page = await openCatalog(t)
    await page.goto(catalog)
    const links = page.locator('nav a')
    await links.first().waitFor()
    const names = await links.allTextContents()
    assert.equal(new Set(names).size, 21)
    for (const name of names) {
        await page.getByRole('link', { name, exact: true }).click()
        await page.locator(`[data-demo="${name}"]`).waitFor()
        assert.equal(await page.textContent('h1'), name)
        assert.ok((await page.textContent('pre code')).includes(`export function ${name}()`), name)
    }

    await page.getByRole('searchbox').fill('glassinput')
    assert.deepEqual(await links.allTextContents(), ['GlassInput'])
    await links.first().click()
    const input = page.getByRole('textbox', { name: 'Заголовок' })
    await input.fill('Поход')
    await page.getByRole('button', { name: 'Очистить', exact: true }).click()
    assert.equal(await input.inputValue(), '')
    await page.getByRole('button', { name: 'Светлая тема' }).click()
    await page.locator('html[data-theme="light"]').waitFor()
    await page.getByRole('button', { name: 'Закат' }).click()
    assert.equal(await page.getAttribute('.palette [aria-pressed=true]', 'aria-label'), 'Закат')
})

test('the narrow catalog paints and updates form controls without WebGL2', async t => {
    const page = await openCatalog(t, { viewport: { width: 390, height: 844 } })
    await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            return kind === 'webgl2' ? null : getContext.call(this, kind, ...args)
        }
    })
    await page.goto(catalog)
    for (const [name, role] of [['Switch', 'switch'], ['Checkbox', 'checkbox'], ['RangeSlider', 'slider']]) {
        await page.getByRole('combobox', { name: 'Компонент' }).selectOption(name)
        const demo = page.locator(`[data-demo="${name}"]`)
        await demo.waitFor()
        const canvas = await demo.locator('canvas').elementHandle()
        // A canvas with layout dimensions can still be completely blank.
        await page.waitForFunction(el => {
            const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
            return pixels.some((channel, i) => i % 4 === 3 && channel !== 0)
        }, canvas)
        const before = await canvas.evaluate(el => el.toDataURL())
        await demo.getByRole(role).press(role === 'slider' ? 'ArrowRight' : 'Space')
        await page.waitForFunction(([el, image]) => el.toDataURL() !== image, [canvas, before])
    }
})
