// Test całej aplikacji: npm run build && node tests/smoke.mjs <pusty katalog roboczy>
import assert from 'node:assert/strict'
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import electron from 'electron'
import sharp from 'sharp'

const dir = resolve(process.argv[2] ?? 'dist/smoke')
const [input, output, user, shots] = ['in', 'out', 'user', 'shots'].map((n) => join(dir, n))
for (const d of [input, output, user, shots]) await mkdir(d, { recursive: true })

const scene = (w, h, hue) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${hue} 60% 75%)"/><stop offset="1" stop-color="hsl(${hue + 40} 70% 45%)"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/><circle cx="70%" cy="30%" r="${h / 9}" fill="#fff6d8"/>
  <path d="M0 ${h} L${w * 0.3} ${h * 0.4} L${w * 0.55} ${h * 0.8} L${w * 0.75} ${h * 0.55} L${w} ${h}Z" fill="hsl(${hue + 70} 35% 25%)"/></svg>`)
await sharp(scene(3000, 2000, 200)).jpeg({ quality: 97 }).toFile(join(input, 'góry.jpg'))
await sharp(scene(1600, 2400, 10)).png().toFile(join(input, 'zachód.png'))
await sharp(scene(900, 600, 90)).tiff().toFile(join(input, 'mała.tiff'))
await writeFile(join(input, 'uszkodzony.jpg'), 'to nie jest obraz')

const args = ['.', `--user-data-dir=${user}`]
if (process.getuid?.() === 0) args.push('--no-sandbox')
const app = await _electron.launch({ executablePath: electron, args })
const problems = []
try {
  const page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) })
  const pick = (path) =>
    app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })
    }, path)
  const size = page.getByTestId('result-size')

  await page.getByText('Upuść zdjęcia lub folder').waitFor()
  await shot('1-start')

  await pick(input)
  await page.getByText('Upuść zdjęcia lub folder').click()
  await page.getByText('3 zdjęcia', { exact: true }).waitFor()
  await page.getByText(/Nie udało się odczytać: 1 plik/).waitFor()
  await size.waitFor()
  await shot('2-kadr')

  // Zmiana kadru myszą i klawiaturą.
  await page.getByRole('button', { name: /^góry\.jpg/ }).click()
  await size.waitFor()
  const crop = page.getByTestId('crop')
  const before = await crop.boundingBox()
  const corner = await page.locator('[data-corner=se]').boundingBox()
  await page.mouse.move(corner.x + 6, corner.y + 6)
  await page.mouse.down()
  await page.mouse.move(corner.x - 200, corner.y - 110, { steps: 5 })
  await page.mouse.up()
  const resized = await crop.boundingBox()
  assert(resized.width < before.width - 150, 'róg zmniejsza kadr')
  assert(Math.abs(resized.x - before.x) < 2 && Math.abs(resized.y - before.y) < 2, 'przeciwległy róg stoi')
  await page.mouse.move(resized.x + resized.width / 2, resized.y + resized.height / 2)
  await page.mouse.down()
  await page.mouse.move(resized.x + resized.width / 2 + 80, resized.y + resized.height / 2 + 30, { steps: 5 })
  await page.mouse.up()
  const moved = await crop.boundingBox()
  assert(Math.abs(moved.x - resized.x - 80) < 3, 'przeciąganie przesuwa kadr')
  await crop.focus()
  await page.keyboard.press('ArrowRight')
  assert((await crop.boundingBox()).x > moved.x, 'strzałka przesuwa kadr')
  await shot('3-kadr-zmieniony')

  await page.getByText('Przed i po', { exact: true }).click()
  await page.getByText('Przed', { exact: true }).waitFor()
  await page.waitForTimeout(1200)
  await shot('4-porownanie')

  await page.getByText('Limit wagi').click()
  await page.getByLabel('Najwyżej (KB)').fill('60')
  await page.emulateMedia({ colorScheme: 'dark' })
  await pick(output)
  await page.getByRole('button', { name: 'Konwertuj 3 zdjęcia' }).click()
  await page.getByText('Zapisano 3 zdjęcia').waitFor()
  await page.waitForTimeout(1500)
  await shot('5-gotowe-ciemny')

  const files = await readdir(output)
  assert.equal(files.length, 3)
  for (const file of files) {
    const meta = await sharp(join(output, file)).metadata()
    assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 1920, 1080])
    assert((await stat(join(output, file))).size <= 60_000, `${file} mieści się w limicie`)
  }

  // Tryb „Zmniejsz” i brak nadpisywania przy drugiej konwersji.
  await page.getByText('Zmniejsz', { exact: true }).click()
  await page.getByLabel('Wysokość (px)').fill('')
  await page.getByLabel('Szerokość (px)').fill('800')
  await page.getByRole('button', { name: 'Konwertuj 3 zdjęcia' }).click()
  await page.waitForFunction(() => /\(−\d+%\)/.test(document.querySelector('aside ul')?.textContent ?? ''))
  await page.getByRole('button', { name: 'Konwertuj 3 zdjęcia' }).waitFor()
  assert.equal((await readdir(output)).length, 6)

  await page.emulateMedia({ colorScheme: 'light' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(920, 600))
  await page.waitForTimeout(800)
  await shot('6-male-okno')
  assert.equal((await readdir(input)).length, 4, 'oryginały zostają')
  assert.deepEqual(problems, [])
  console.log('OK', files.join(', '))
} finally {
  if (problems.length) console.log('Błędy w oknie:', problems)
  await app.close()
}
