import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { transformSync } from 'esbuild'

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8').trim()
const check = process.argv.includes('--check')

function publish(file, text) {
  const target = new URL('../' + file, import.meta.url)
  if (!check) writeFileSync(target, text)
  else if (readFileSync(target, 'utf8') !== text) throw new Error(file + ' is out of date. Run npm run build.')
}

function minify(source, loader) {
  return transformSync(source, {
    loader, minify: true, charset: 'utf8', target: loader === 'js' ? 'es2020' : ['safari14', 'chrome90'],
    format: loader === 'js' ? 'iife' : undefined
  }).code.trim()
}

function template(view, preview = false) {
  const owner = view !== 'requester'
  const notice = view === 'notice'
  const css = read('shared.css') + (owner ? '' : read('requester.css'))
  const js = notice ? '' : [preview ? read('preview.js') : '', read('common.js'), read(view + '.js')].join('\n')
  const parts = {
    title: notice ? '@noticeTitle' : owner ? '收到挪车请求' : '呼叫车主挪车',
    privacy: preview ? '演示模式' : owner ? '仅本次请求可见' : '无需提供手机号',
    view: preview ? read(view + '.html').replace('@map', '<p id="mapHint">对方未共享位置。</p>') : read(view + '.html'),
    location: read('location.html'),
    locHint: owner ? '仅在确认时分享一次' : '共享即发，否则延迟 30 秒',
    check: read('check.svg'),
    styles: minify(css, 'css'),
    script: minify(js, 'js')
  }
  const layout = read('page.html')
  const html = (notice ? layout.replace(/<noscript>.*<\/noscript>|<script>@script<\/script>/g, '') : layout)
    .replace(/@(title|privacy|view)\b/g, (_, key) => parts[key])
    .replace(/@(location|check)\b/g, (_, key) => parts[key])
    .replace(/@(locHint|styles|script)\b/g, (_, key) => parts[key])
  return html.replace(/\n\s*/g, '')
}

const requester = template('requester')
const owner = template('owner')
const notice = template('notice')
const worker = read('worker.js')
const palettes = { blue: minify(read('blue.css'), 'css'), pink: minify(read('pink.css'), 'css') }
const silver = readFileSync(new URL('../src/i6.webp', import.meta.url)).toString('base64')
const car = read('car.svg').replace('@silver', 'data:image/webp;base64,' + silver).replace(/\n\s*/g, '')

function renderPage(html, profile) {
  const pink = profile === 'her'
  return html.replace('@profile', profile).replace('@theme', pink ? '#b83280' : '#121a2f')
    .replace('@palette', pink ? palettes.pink : palettes.blue).replace('@car', car)
}

const pages = `const palettes = ${JSON.stringify(palettes)}
const car = ${JSON.stringify(car)}

${renderPage}

function page(profile, view) {
  const html = view === 'notice' ? ${JSON.stringify(notice)}
    : view === 'owner' ? ${JSON.stringify(owner)}
    : ${JSON.stringify(requester)}
  return renderPage(html, profile)
}`
const etags = Object.fromEntries(['him', 'her'].map(profile => {
  const digest = createHash('sha256').update(renderPage(requester, profile)).digest('hex')
  return [profile, `W/"${digest}"`]
}))
publish('movecar-dual.js', `const LANDING_ETAGS = ${JSON.stringify(etags)}\n\n${worker}\n\n${pages}\n`)

for (const view of ['requester', 'owner']) {
  const html = renderPage(template(view, true), 'him')
  publish('preview-' + view + '.html', html + '\n')
}
