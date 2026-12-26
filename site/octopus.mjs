/** Draws the octopus of the hero: a dome and eight arms, each one ending at a destination. */

/** Left arms carry logs and right arms product events; the ids are what main.js switches on. */
export const destinations = {
  logs: ['Console', 'Axiom', 'Datadog', 'Loki'],
  events: ['PostHog', 'OpenPanel', 'Sentry', 'OpenTelemetry'],
}

const round = (value) => Math.round(value * 10) / 10

/** A vertical line, a quarter of a circle and a horizontal line, and the suckers along them. */
function arm({ x, from, y, end, radius, spacing }) {
  const side = Math.sign(end - x)
  const down = y - radius - from
  const curve = (Math.PI / 2) * radius
  const length = down + curve + Math.abs(end - x) - radius
  const pointAt = (distance) => {
    if (distance <= down) return [x, from + distance]
    if (distance <= down + curve) {
      const angle = (distance - down) / radius
      return [x + side * radius * (1 - Math.cos(angle)), y - radius + radius * Math.sin(angle)]
    }
    return [x + side * (radius + distance - down - curve), y]
  }
  const suckers = []
  for (let at = length; at > spacing; at -= spacing) suckers.unshift(pointAt(at).map(round))
  const sweep = side < 0 ? 1 : 0
  return {
    path: `M${x} ${from}V${y - radius}A${radius} ${radius} 0 0 ${sweep} ${x + side * radius} ${y}H${end}`,
    suckers,
  }
}

/** The outermost arm turns first, so the arms never cross. */
export function octopus(layout) {
  const { className, width, height, top, dome, stroke, pitch, rows, ends, radii } = layout
  const { spacing, sucker, tip, eye, label } = layout
  const center = width / 2
  const shoulder = top + dome + eye.drop
  const arms = [-1, 1].flatMap((side) =>
    rows.map((y, index) => {
      const name = destinations[side < 0 ? 'logs' : 'events'][index]
      const x = center + side * pitch * (rows.length - 0.5 - index)
      const end = side < 0 ? ends[index] : width - ends[index]
      const { path, suckers } = arm({
        x,
        from: shoulder - 4,
        y,
        end,
        radius: radii[index],
        spacing,
      })
      const dots = suckers.map(
        ([cx, cy], i) => `<circle style="--i:${i}" cx="${cx}" cy="${cy}" r="${sucker}"/>`,
      )
      const tipX = end + side * (stroke / 2 + tip * 1.6)
      const text =
        label === 'beside'
          ? `x="${tipX + side * tip * 2.4}" y="${y}" dominant-baseline="central" text-anchor="${side < 0 ? 'end' : 'start'}"`
          : `x="${end + (side * stroke) / 2}" y="${y - stroke * 1.5}" text-anchor="${side < 0 ? 'start' : 'end'}"`
      return `<g class="arm" data-to="${name}">
<path d="${path}"/>${dots.join('')}<circle class="tip" style="--i:${suckers.length}" cx="${tipX}" cy="${y}" r="${tip}"/><text ${text}>${name}</text></g>`
    }),
  )
  const edge = pitch * (rows.length - 0.5) + stroke / 2
  return `<svg class="octopus ${className}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
<path class="dome" d="M${center - edge} ${shoulder}V${top + edge}A${edge} ${edge} 0 0 1 ${center + edge} ${top + edge}V${shoulder}Z"/>
${arms.join('\n')}
<g class="eyes"><circle cx="${center - eye.gap}" cy="${top + edge}" r="${eye.radius}"/><circle cx="${center + eye.gap}" cy="${top + edge}" r="${eye.radius}"/></g>
</svg>`
}

export const wide = {
  className: 'wide',
  width: 1200,
  height: 356,
  top: 4,
  dome: 104,
  stroke: 19,
  pitch: 27,
  rows: [182, 234, 286, 338],
  ends: [190, 224, 262, 306],
  radii: [30, 42, 54, 66],
  spacing: 21,
  sucker: 4,
  tip: 9,
  eye: { gap: 40, radius: 15, drop: 34 },
  label: 'beside',
}

export const narrow = {
  className: 'narrow',
  width: 360,
  height: 356,
  top: 2,
  dome: 56,
  stroke: 10,
  pitch: 14,
  rows: [146, 212, 278, 344],
  ends: [22, 22, 22, 22],
  radii: [18, 24, 30, 36],
  spacing: 12,
  sucker: 2.2,
  tip: 4.6,
  eye: { gap: 20, radius: 7.5, drop: 22 },
  label: 'above',
}
