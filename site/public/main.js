// Copy buttons (command and commandfor, with a click fallback for older browsers)
const timers = new WeakMap()
async function copy(button, target) {
  const tip = button.nextElementSibling
  let message = button.dataset.done
  try {
    await navigator.clipboard.writeText(target.innerText.trim())
  } catch {
    message = button.dataset.failed
  }
  clearTimeout(timers.get(button))
  tip.textContent = message
  timers.set(
    button,
    setTimeout(() => {
      tip.textContent = ''
    }, 2000),
  )
}
if ('CommandEvent' in window) {
  document.addEventListener('command', (event) => copy(event.source, event.target), true)
} else {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[command="--copy"]')
    if (button) copy(button, document.getElementById(button.getAttribute('commandfor')))
  })
}

// Tabs: the arrows move through them and select
for (const list of document.querySelectorAll('[role=tablist]')) {
  const tabs = [...list.children]
  const panels = [...list.parentElement.querySelectorAll(':scope > [role=tabpanel]')]
  const select = (selected) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(tab === selected))
      tab.tabIndex = tab === selected ? 0 : -1
      panels[i].classList.toggle('open', tab === selected)
    })
  }
  list.addEventListener('click', (event) => {
    const tab = event.target.closest('[role=tab]')
    if (tab) select(tab)
  })
  list.addEventListener('keydown', (event) => {
    const from = tabs.indexOf(event.target)
    const to = { ArrowRight: from + 1, ArrowLeft: from - 1, Home: 0, End: tabs.length - 1 }[
      event.key
    ]
    if (to === undefined) return
    event.preventDefault()
    const tab = tabs[(to + tabs.length) % tabs.length]
    tab.focus()
    select(tab)
  })
}

// Hero: which destinations get each call
const logs = ['Console', 'Axiom', 'Datadog', 'Loki']
const events = ['PostHog', 'OpenPanel', 'Sentry', 'OpenTelemetry']
const reach = {
  log: { to: logs, look: 'left' },
  warn: { to: logs, look: 'left' },
  audit: { to: logs, look: 'left' },
  event: { to: events, look: 'right' },
  error: { to: [...logs, ...events.filter((name) => name !== 'OpenPanel')], look: 'down' },
}
const demo = document.querySelector('.demo')
const join = (names) =>
  `${names.slice(0, -1).join(', ')} ${demo.dataset.and} ${names[names.length - 1]}`
let look = ''
function show() {
  const input = demo.querySelector('[name=call]:checked')
  const denied = input.value === 'event' && !demo.elements.consent.checked
  const { to } = denied ? { to: [] } : reach[input.value]
  look = denied ? '' : reach[input.value].look
  demo.dataset.kind = input.value
  demo.querySelector('.call').textContent = input.dataset.code
  demo.querySelector('output').textContent = denied
    ? demo.dataset.denied
    : `${demo.dataset.goes.replace('{list}', join(to))} ${input.dataset.note}`
  const arms = [...demo.querySelectorAll('.arm')]
  for (const arm of arms) arm.classList.remove('lit')
  // Reading the layout makes the arms start again from the dark, also when the same call is sent twice
  demo.getBoundingClientRect()
  for (const arm of arms) arm.classList.toggle('lit', to.includes(arm.dataset.to))
  watch()
}
/** The eyes look at the arms that got the call, or at a point. */
function watch(x, y) {
  for (const eyes of demo.querySelectorAll('.eyes')) {
    eyes.dataset.look = look
    eyes.style.translate = ''
    if (x === undefined) continue
    const box = eyes.ownerSVGElement.getBoundingClientRect()
    const dx = x - (box.left + box.width / 2)
    const dy = y - (box.top + box.height * 0.3)
    const far = Math.hypot(dx, dy) || 1
    const reachOfEyes = eyes.closest('.narrow') ? 4 : 8
    eyes.style.translate = `${(dx / far) * reachOfEyes}px ${(dy / far) * reachOfEyes}px`
  }
}
demo.addEventListener('click', (event) => {
  if (event.target.matches('input')) show()
})
demo.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') watch(event.clientX, event.clientY)
})
demo.addEventListener('pointerleave', () => watch())
demo.addEventListener('submit', (event) => event.preventDefault())
requestAnimationFrame(() => requestAnimationFrame(show))

// Audit: a changed record breaks the check
const tamper = document.getElementById('tamper')
const section = tamper.closest('section')
const verdict = section.querySelector('.verdict')
const outcome = section.querySelector('li:nth-child(2) strong')
const texts = {
  true: [tamper.dataset.restore, verdict.parentElement.dataset.changed, 'success'],
  false: [tamper.textContent, verdict.textContent, outcome.textContent],
}
tamper.addEventListener('click', () => {
  const changed = section.classList.toggle('changed')
  section.classList.toggle('restored', !changed)
  ;[tamper.textContent, verdict.textContent, outcome.textContent] = texts[changed]
})

// Appearance: the new color spreads from the button, as on the skin of an octopus
const root = document.documentElement
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const store = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // Storage can be blocked: the choice then lasts until the page closes
  }
}
function spread(from, change) {
  if (!document.startViewTransition || calm.matches || root.classList.contains('still')) {
    change()
    return
  }
  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document
    .startViewTransition(change)
    .ready.then(() =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' },
      ),
    )
    .catch(() => {})
}
const paintBar = () => {
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root)
    .getPropertyValue('--water')
    .trim()
}
const colors = document.querySelector('.colors')
const chosen = root.dataset.color || 'glow'
for (const input of colors.querySelectorAll('input')) input.checked = input.value === chosen
paintBar()
colors.addEventListener('change', (event) => {
  const color = event.target.value
  store('emit-io-color', color)
  spread(event.target, () => {
    root.dataset.color = color
    paintBar()
  })
})
document.getElementById('scheme').addEventListener('click', (event) => {
  const light = root.dataset.scheme !== 'light'
  store('emit-io-scheme', light ? 'light' : '')
  spread(event.currentTarget, () => {
    if (light) root.dataset.scheme = 'light'
    else delete root.dataset.scheme
    document.querySelector('meta[name=color-scheme]').content = light ? 'light' : 'dark'
  })
})
const motion = document.getElementById('motion')
motion.addEventListener('click', () => {
  root.classList.toggle('still')
  const label = motion.getAttribute('aria-label')
  motion.setAttribute('aria-label', motion.dataset.other)
  motion.dataset.other = label
})

// Calls that fly from the app to the tools that get them
const stage = document.querySelector('.stage')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const moves = () => !calm.matches && !root.classList.contains('still')
let turn = 0
async function deliver(row, button) {
  const tool = row.closest('.tool')
  const shape = button.querySelector('svg')
  if (moves() && shape.animate) {
    const area = stage.getBoundingClientRect()
    const from = shape.getBoundingClientRect()
    const to = tool.querySelector('.icon').getBoundingClientRect()
    const x = [from.left - area.left - 5, to.left - area.left - 2]
    const y = [from.top - area.top - 5, to.top - area.top - 2]
    const token = shape.cloneNode(true)
    token.setAttribute('class', `token ${row.dataset.kind}`)
    stage.append(token)
    const flight = token.animate(
      [
        { transform: `translate(${x[0]}px, ${y[0]}px)` },
        {
          transform: `translate(${(x[0] + x[1]) / 2}px, ${(y[0] + y[1]) / 2 - 46}px) scale(1.35)`,
        },
        { transform: `translate(${x[1]}px, ${y[1]}px)` },
      ],
      { duration: 850, easing: 'ease-in-out' },
    )
    await flight.finished.catch(() => {})
    token.remove()
  }
  row.classList.add('in', 'hit')
  tool.classList.add('got')
  await wait(900)
  row.classList.remove('hit')
  tool.classList.remove('got')
}
async function send(button) {
  const rows = [...stage.querySelectorAll(`.tool [data-kind=${button.dataset.kind}]`)]
  button.classList.add('sending')
  await Promise.all(rows.map((row) => deliver(row, button)))
  button.classList.remove('sending')
}
async function playAll() {
  turn += 1
  const mine = turn
  stage.classList.remove('done')
  for (const row of stage.querySelectorAll('.tool .in')) row.classList.remove('in')
  for (const button of stage.querySelectorAll('.app li button')) {
    // Another click, the pause button and reduced motion end the sequence with everything in place
    if (mine !== turn || !moves()) break
    await send(button)
  }
  if (mine === turn) stage.classList.add('done')
}
stage.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.classList.contains('replay')) {
    playAll()
    return
  }
  turn += 1
  stage.classList.add('done')
  send(button)
})

// Parts that play once when they come into view, and the hero, which rests when it is out of view
const once = document.querySelectorAll('.stage, .tools, .timeline, .pair, .audit')
const hero = document.querySelector('.hero')
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        target.classList.add('seen')
        observer.unobserve(target)
        if (target === stage) playAll()
      }
    },
    { rootMargin: '0px 0px -20%' },
  )
  for (const part of once) observer.observe(part)
  new IntersectionObserver(([entry]) => {
    hero.classList.toggle('away', !entry.isIntersecting)
  }).observe(hero)
} else {
  for (const part of once) part.classList.add('seen')
  stage.classList.add('done')
}
