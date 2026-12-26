// Appearance: the new theme spreads from the button, as color does on the skin of an octopus
{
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
  document.getElementById('scheme').addEventListener('click', (event) => {
    const light = root.dataset.scheme !== 'light'
    store('emit-io-scheme', light ? 'light' : '')
    spread(event.currentTarget, () => {
      if (light) root.dataset.scheme = 'light'
      else delete root.dataset.scheme
      document.querySelector('meta[name=color-scheme]').content = light ? 'light' : 'dark'
    })
  })
}
