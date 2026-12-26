/**
 * The live dashboards: an invented shop and the numbers that each tool would show. page.mjs uses the
 * same code to write the first state into the page, so it also reads well without JavaScript.
 */
export const SECONDS = 30

/** Name, country, longitude, latitude and its share of the orders */
export const cities = [
  ['São Paulo', 'BR', -46.6, -23.5, 9],
  ['Recife', 'BR', -34.9, -8, 4],
  ['Buenos Aires', 'AR', -58.4, -34.6, 3],
  ['Mexico City', 'MX', -99.1, 19.4, 4],
  ['New York', 'US', -74, 40.7, 6],
  ['San Francisco', 'US', -122.4, 37.8, 4],
  ['Lisbon', 'PT', -9.1, 38.7, 4],
  ['Berlin', 'DE', 13.4, 52.5, 3],
  ['Lagos', 'NG', 3.4, 6.5, 2],
  ['Bengaluru', 'IN', 77.6, 13, 4],
  ['Tokyo', 'JP', 139.7, 35.7, 3],
  ['Sydney', 'AU', 151.2, -33.9, 2],
]
/** The keys of each list with bars, and their weights in the shop */
export const lists = {
  funnel: ['product-viewed', 'checkout-started', 'purchase'],
  method: { pix: 5, card: 6, wallet: 3 },
  country: [...new Set(cities.map((city) => city[1]))],
  city: cities.map((city) => city[0]),
  model: { 'claude-opus-5-6': 2, 'claude-sonnet-5-6': 4, 'claude-haiku-5-5': 5 },
  feature: { 'support-chat': 5, 'product-search': 4, 'review-summary': 2 },
}
/** The series of each chart, from the bottom up */
export const plots = {
  revenue: ['revenue'],
  levels: ['info', 'warn', 'error'],
  p95: ['p95'],
  tokens: ['input', 'output'],
}
export const issues = ['Payment timeout', 'user is undefined']

/** Always the same sequence for a seed: the page and the script start from the same numbers. */
function createRandom(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createShop() {
  const random = createRandom(8)
  const between = (from, to) => from + random() * (to - from)
  const count = (from, to) => Math.round(between(from, to))
  const pick = (weights) => {
    const entries = Object.entries(weights)
    let left = random() * entries.reduce((sum, [, weight]) => sum + weight, 0)
    return entries.find(([, weight]) => {
      left -= weight
      return left < 0
    })[0]
  }
  const cityWeights = Object.fromEntries(cities.map((city, i) => [i, city[4]]))
  const shop = { seconds: [], calls: [], slow: false, tick }
  let slowness = 0
  let time = 0

  /** Lives one more second */
  function tick() {
    time += 1
    slowness += ((shop.slow ? 1 : 0) - slowness) * 0.4
    const views = count(13, 19) + Math.round(3 * Math.sin(time / 5))
    const checkouts = Math.round(views * between(0.35, 0.45))
    const orders = Array.from(
      { length: Math.round(checkouts * between(0.6, 0.8) * (1 - 0.85 * slowness)) },
      () => {
        const city = Number(pick(cityWeights))
        const method = pick(lists.method)
        const isBrazil = cities[city][1] === 'BR'
        return {
          total: count(190, 1490) / 10,
          city,
          method: method === 'pix' && !isBrazil ? 'card' : method,
        }
      },
    )
    const runs = Array.from({ length: count(1, 3) }, () => {
      const model = pick(lists.model)
      const input = count(900, 3200)
      const output = count(150, 700)
      const price = { 'claude-opus-5-6': 6, 'claude-sonnet-5-6': 3, 'claude-haiku-5-5': 1 }[model]
      const cost = (price * (input + 5 * output)) / 1e6
      return { model, feature: pick(lists.feature), input, output, cost }
    })
    const timeouts = Math.round(slowness * between(8, 14))
    const others = random() < 0.12 ? 1 : 0
    const second = {
      views,
      checkouts,
      orders,
      runs,
      revenue: orders.reduce((sum, order) => sum + order.total, 0),
      info: count(58, 72),
      warn: count(0, 2) + Math.round(slowness * between(18, 28)),
      error: timeouts + others,
      issues: [timeouts, others],
      p95: count(175, 215) + Math.round(slowness * between(1700, 2200)),
      input: runs.reduce((sum, run) => sum + run.input, 0),
      output: runs.reduce((sum, run) => sum + run.output, 0),
    }
    shop.seconds = [...shop.seconds, second].slice(-SECONDS)
    // Not every call fits in the list: one or two of each second
    const [order] = orders
    const [run] = runs
    const calls = []
    if (timeouts > 2 && time % 2) {
      calls.push(['error', '[checkout] payment', { message: 'Payment timeout' }])
    } else if (order) {
      const [city, country] = cities[order.city]
      calls.push(['event', 'purchase', { total: order.total, method: order.method, country, city }])
    }
    if (second.warn > 5) calls.push(['warn', 'payment slow', { ms: second.p95 }])
    else if (time % 3 === 0) {
      calls.push(['log', 'ai-complete', { 'ai.name': run.feature, 'ai.calls': 1 }])
    } else if (time % 3 === 1) {
      calls.push([
        'log',
        'request-complete',
        { path: '/checkout', status: 201, durationMs: count(80, 190) },
      ])
    }
    shop.calls = [...calls, ...shop.calls].slice(0, 5)
  }

  // Payments were slow for a moment, so that the first state has something to show
  for (let i = 0; i < SECONDS; i++) {
    shop.slow = i > 9 && i < 17
    tick()
  }
  return shop
}

const total = (shop, value) => shop.seconds.reduce((sum, second) => sum + value(second), 0)
const orders = (shop) => shop.seconds.flatMap((second) => second.orders)
const runs = (shop) => shop.seconds.flatMap((second) => second.runs)

/** A round top for an axis, whose half is round too */
export function getTop(shop, plot) {
  const highest = Math.max(
    ...shop.seconds.map((second) => plots[plot].reduce((sum, name) => sum + second[name], 0)),
  )
  const unit = 10 ** Math.floor(Math.log10(highest))
  return unit * [1, 1.5, 2, 3, 4, 6, 8, 10].find((step) => step * unit >= highest)
}

/** `[key, value, part of the longest bar]`, the largest first unless the order means something */
export function getBars(shop, list) {
  const sum = (items, key, value = () => 1) => {
    const sums = new Map()
    for (const item of items) sums.set(key(item), (sums.get(key(item)) ?? 0) + value(item))
    return [...sums]
  }
  const rows = {
    funnel: () => [
      ['product-viewed', total(shop, (second) => second.views)],
      ['checkout-started', total(shop, (second) => second.checkouts)],
      ['purchase', orders(shop).length],
    ],
    method: () => sum(orders(shop), (order) => order.method),
    country: () => sum(orders(shop), (order) => cities[order.city][1]),
    city: () => sum(orders(shop), (order) => cities[order.city][0]),
    model: () =>
      sum(
        runs(shop),
        (run) => run.model,
        (run) => run.cost,
      ),
    feature: () => sum(runs(shop), (run) => run.feature),
  }[list]()
  if (list !== 'funnel') rows.sort((a, b) => b[1] - a[1])
  const highest = Math.max(...rows.map((row) => row[1]))
  return rows.map(([key, value]) => [key, value, value / highest])
}

export const getOrdersByCity = (shop) =>
  cities.map((_, i) => orders(shop).filter((order) => order.city === i).length)

export const getIssue = (shop, i) => shop.seconds.map((second) => second.issues[i])

/** The number of each figure and list, the way the language writes it */
export function createFormat(lang, currency) {
  const number = new Intl.NumberFormat(lang)
  const money = new Intl.NumberFormat(lang, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  })
  const dollars = new Intl.NumberFormat(lang, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 3,
  })
  const names = new Intl.DisplayNames(lang, { type: 'region' })
  return {
    figure: {
      revenue: (shop) => money.format(total(shop, (second) => second.revenue)),
      orders: (shop) => number.format(orders(shop).length),
      levels: (shop) => number.format(total(shop, (second) => second.error)),
      p95: (shop) => `${number.format(shop.seconds.at(-1).p95)} ms`,
      issues: (shop) => number.format(total(shop, (second) => second.error)),
      tokens: (shop) => number.format(total(shop, (second) => second.input + second.output)),
      cost: (shop) =>
        dollars.format(total(shop, (s) => s.runs.reduce((sum, r) => sum + r.cost, 0))),
      runs: (shop) => number.format(runs(shop).length),
    },
    value: (list, value) => (list === 'model' ? dollars : number).format(value),
    key: (list, key) => (list === 'country' ? names.of(key) : key),
    number: (value) => number.format(Math.round(value)),
  }
}

export const getPoints = (shop, top) =>
  shop.seconds
    .map(({ p95 }, i) => `${((i + 0.5) / SECONDS) * 100},${(100 - (p95 / top) * 100).toFixed(1)}`)
    .join(' ')

export const getRadius = (count) => 0.5 * Math.sqrt(count)

function start(root) {
  const shop = createShop()
  const format = createFormat(document.documentElement.lang, root.dataset.currency)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const canHover = matchMedia('(hover: hover)')
  const still = () => document.documentElement.classList.contains('still')
  const [run, slow] = root.querySelectorAll('.controls button')
  const table = root.querySelector('details')
  const slide = { duration: 1000, easing: 'linear' }
  let running = !calm.matches && !still()
  let inView = false
  let isTick = false

  const setText = (element, text) => {
    if (element.textContent !== text) element.textContent = text
  }

  const drawPlot = (plot) => {
    const { plot: name } = plot.dataset
    const top = getTop(shop, name)
    plot.querySelectorAll('.ticks i').forEach((tick, i) => {
      setText(tick, format.number(top * (1 - i / 2)))
    })
    const labels = plot.dataset.labels.split('|')
    plot.querySelectorAll('.columns span').forEach((column, i) => {
      const second = shop.seconds[i]
      column.dataset.tip = plots[name]
        .map((series, j) => `${labels[j]}: ${format.number(second[series])}`)
        .join('\n')
      for (const bar of column.children) {
        bar.style.setProperty('--part', second[bar.className] / top)
      }
    })
    plot.querySelector('polyline')?.setAttribute('points', getPoints(shop, top))
    if (!isTick || calm.matches || still()) return
    // One column to the left during the second, so that time flows instead of jumping
    plot
      .querySelector('.flow')
      .animate([{ translate: `${100 / SECONDS}%` }, { translate: '0' }], slide)
  }

  const drawBars = (list) => {
    const { bars: name } = list.dataset
    const rows = getBars(shop, name)
    ;[...list.children].forEach((row, i) => {
      const [key, value, part] = rows[i] ?? ['', 0, 0]
      row.classList.toggle('empty', !rows[i])
      setText(row.children[0], key && format.key(name, key))
      setText(row.children[1], key && format.value(name, value))
      row.children[2].style.setProperty('--part', part)
    })
  }

  const drawMap = (map) => {
    const counts = getOrdersByCity(shop)
    const latest = new Set(shop.seconds.at(-1).orders.map((order) => order.city))
    map.querySelectorAll('.city').forEach((city, i) => {
      city.querySelector('.dot').setAttribute('r', getRadius(counts[i]))
      setText(city.querySelector('title'), `${cities[i][0]}: ${counts[i]}`)
      if (!isTick || !latest.has(i) || calm.matches || still()) return
      city.querySelector('.ring').animate(
        [
          { r: '0.6px', opacity: 1 },
          { r: '4.5px', opacity: 0 },
        ],
        { duration: 950, easing: 'ease-out' },
      )
    })
  }

  const draw = () => {
    root.querySelectorAll('.feed li').forEach((line, i) => {
      const [kind, name, fields] = shop.calls[i]
      line.dataset.kind = kind
      line.querySelector('use').setAttribute('href', `#k-${kind}`)
      setText(line.querySelector('b'), name)
      setText(line.lastElementChild, JSON.stringify(fields))
    })
    const open = root.querySelector('[role=tabpanel].open')
    for (const figure of open.querySelectorAll('[data-figure]')) {
      setText(figure, format.figure[figure.dataset.figure](shop))
    }
    open.querySelectorAll('[data-plot]').forEach(drawPlot)
    open.querySelectorAll('[data-bars]').forEach(drawBars)
    open.querySelectorAll('.map').forEach(drawMap)
    open.querySelectorAll('[data-issue]').forEach((issue) => {
      const values = getIssue(shop, Number(issue.dataset.issue))
      const highest = Math.max(...values, 4)
      setText(issue.querySelector('.count'), format.number(values.reduce((a, b) => a + b, 0)))
      issue.querySelectorAll('.spark b').forEach((bar, i) => {
        bar.style.setProperty('--part', values[i] / highest)
      })
    })
    if (!table.open) return
    table.querySelectorAll('tbody tr').forEach((row, i) => {
      const second = shop.seconds[SECONDS - 1 - i]
      ;[...row.querySelectorAll('td')].forEach((cell) => {
        setText(cell, format.number(second[cell.dataset.of]))
      })
    })
  }

  const setRunning = (value) => {
    running = value
    setText(run, running ? run.dataset.pause : run.dataset.play)
  }

  setInterval(() => {
    if (!running || !inView || document.hidden) return
    // Holds still while the pointer reads a value
    if (canHover.matches && root.querySelector('.plot:hover')) return
    shop.tick()
    isTick = true
    draw()
    isTick = false
  }, 1000)
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
  }).observe(root)

  run.addEventListener('click', () => setRunning(!running))
  slow.addEventListener('click', () => {
    shop.slow = !shop.slow
    slow.setAttribute('aria-pressed', String(shop.slow))
  })
  root.querySelector('[role=tablist]').addEventListener('change', draw)
  table.addEventListener('toggle', draw)
  // The button in the header pauses this too, and gives back what it stopped
  let stopped = false
  document.getElementById('motion').addEventListener('click', () => {
    if (still()) {
      stopped = running
      setRunning(false)
    } else if (stopped) setRunning(true)
  })
  setRunning(running)
}

if (typeof document !== 'undefined') start(document.querySelector('.live'))
