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
      panels[i].hidden = tab !== selected
    })
    const left = selected.offsetLeft - list.offsetLeft
    list.scrollTo({ left: left - (list.clientWidth - selected.offsetWidth) / 2 })
  }
  list.addEventListener('click', (event) => {
    if (tabs.includes(event.target)) select(event.target)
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
  audit: { to: logs, look: 'left' },
  event: { to: events, look: 'right' },
  error: { to: [...logs, ...events.filter((name) => name !== 'OpenPanel')], look: 'down' },
}
const demo = document.querySelector('.demo')
const format = new Intl.ListFormat(demo.dataset.lists)
function show() {
  const input = demo.querySelector('[name=call]:checked')
  const denied = input.value === 'event' && !demo.elements.consent.checked
  const { to, look } = denied ? { to: [] } : reach[input.value]
  demo.querySelector('.call').textContent = input.dataset.code
  demo.querySelector('output').textContent = denied
    ? demo.dataset.denied
    : `${demo.dataset.goes.replace('{list}', format.format(to))} ${input.dataset.note}`
  for (const arm of demo.querySelectorAll('.arm')) {
    arm.classList.toggle('lit', to.includes(arm.dataset.to))
  }
  for (const eyes of demo.querySelectorAll('.eyes')) eyes.dataset.look = look ?? ''
}
demo.addEventListener('change', show)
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
  ;[tamper.textContent, verdict.textContent, outcome.textContent] = texts[changed]
})
