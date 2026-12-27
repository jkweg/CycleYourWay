import { onIntroDone, prefersReducedMotion } from '../../lib/intro'
import {
  DESCENT_LINE,
  PHONE_MAP,
  SAMPLE_ROUTES,
  clamp,
  loopLevel,
  loopPath,
  measurePath,
  mix,
  profileY,
  progress,
  routePath,
  smooth,
} from './shapes'
import { tidy } from './text'

/** The same condition as in zjazd.css: one column instead of two. */
const NARROW = '(max-width: 760px), (max-aspect-ratio: 1/1)'
const DEFAULT_ROUTE = 1

const TURNS = [
  { arrow: 'M14 42V24Q14 16 22 16H40M31 7l9 9-9 9', distance: '120 m', street: 'w prawo, w Polną', left: '11,2 km' },
  { arrow: 'M24 42V8M13 19 24 8l11 11', distance: '2,4 km', street: 'prosto wzdłuż jeziora', left: '8,7 km' },
  {
    arrow: 'M12 42V22a12 12 0 0 1 24 0V34M27 26l9 9 9-9',
    distance: 'Nowa droga',
    street: 'wracamy na trasę',
    left: '7,9 km',
  },
]

/** Height above sea level on the altimeter: [part of the page, metres]. */
const DESCENT = [[0, 1500], [0.16, 1390], [0.3, 1240], [0.55, 1010], [0.72, 930], [0.9, 838], [1, 838]]

/** Writes styles, attributes and text only when the value is new. */
function createWriter() {
  const written = new Map()
  const isNew = (element, name, value) => {
    let values = written.get(element)
    if (!values) written.set(element, (values = {}))
    if (values[name] === value) return false
    values[name] = value
    return true
  }
  return {
    move(element, transform) {
      if (isNew(element, 'transform', transform)) element.style.transform = transform
    },
    fade(element, opacity) {
      const value = String(Math.round(opacity * 1000) / 1000)
      if (isNew(element, 'opacity', value)) element.style.opacity = value
    },
    show(element, visible) {
      if (isNew(element, 'visibility', visible)) element.style.visibility = visible ? 'visible' : 'hidden'
    },
    text(element, text) {
      if (isNew(element, 'text', text)) element.textContent = text
    },
    attribute(element, name, value) {
      if (isNew(element, name, value)) element.setAttribute(name, value)
    },
    mark(element, className, on) {
      if (isNew(element, className, on)) element.classList.toggle(className, on)
    },
  }
}

/** Springs: an element follows its target with a slight bounce, also after a fast scroll. */
function createSprings(still) {
  const springs = new Map()
  return {
    dt: 0,
    moving: false,
    to(key, wanted, stiffness = 9, damping = 0.68) {
      const target = Number(wanted)
      let spring = springs.get(key)
      if (!spring) springs.set(key, (spring = { value: target, speed: 0 }))
      if (still) return target
      if (this.dt) {
        const steps = Math.ceil(this.dt / 0.008)
        const h = this.dt / steps
        for (let i = 0; i < steps; i++) {
          spring.speed +=
            (stiffness * stiffness * (target - spring.value) - 2 * damping * stiffness * spring.speed) * h
          spring.value += spring.speed * h
        }
      }
      if (Math.abs(target - spring.value) < 0.0008 && Math.abs(spring.speed) < 0.008) {
        spring.value = target
        spring.speed = 0
      } else {
        this.moving = true
      }
      return spring.value
    },
    speed: (key) => (still ? 0 : springs.get(key).speed),
  }
}

/** The three sample routes painted on the opening view. */
function createSampleRoutes({ all, one, write, still, requestFrame }) {
  const lines = all('.route-line')
  const dot = one('#route-dot')
  const flags = all('.flag')
  let started = null
  let length = 0

  return {
    flags,
    select(index) {
      const d = routePath(SAMPLE_ROUTES[index].points)
      for (const line of lines) line.setAttribute('d', d)
      for (const flag of flags) flag.setAttribute('aria-pressed', String(Number(flag.dataset.route) === index))
      length = lines[0].getTotalLength()
      started = -1
      requestFrame()
    },
    /** @returns {boolean} true while the line is still being drawn */
    draw(now) {
      if (started === null) return false
      if (started === -1) started = now
      const u = still ? 1 : clamp((now - started) / (900 + length * 0.7))
      const t = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)
      const { x, y } = lines[0].getPointAtLength(length * t)
      for (const line of lines) line.style.strokeDasharray = t < 1 ? `${t} 2` : 'none'
      write.move(dot, `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`)
      if (u === 1) started = null
      return u < 1
    },
  }
}

/** The slider with the loop length and the loop on the map. */
function createLoopPlanner({ all, one, still, requestFrame }) {
  const slider = one('#loop-length')
  const label = one('#loop-km')
  const lines = all('.loop-line')
  const loop = one('#loop')
  let level = loopLevel(Number(slider.value))
  let drawn = null

  const showDistance = () => {
    const km = Number(slider.value)
    label.textContent = String(km)
    slider.style.setProperty('--f', `${(km - 5) / 1.95}%`)
    slider.setAttribute('aria-valuetext', `${km} km`)
    requestFrame()
  }
  const showStyle = (color) => {
    loop.setAttribute('stroke', color)
    loop.setAttribute('fill', color)
    slider.style.setProperty('--c', color)
  }

  return {
    slider,
    showDistance,
    showStyle,
    setDistance(km) {
      slider.value = String(km)
      showDistance()
    },
    /** @returns {boolean} true while the loop is still changing its shape */
    draw(dt) {
      const target = loopLevel(Number(slider.value))
      level = still ? target : level + (target - level) * (1 - Math.exp(-dt * 10.5))
      if (Math.abs(target - level) < 0.015) level = target
      if (level !== drawn) {
        drawn = level
        const d = loopPath(level)
        for (const line of lines) line.setAttribute('d', d)
      }
      return level !== target
    },
  }
}

/** Postcards can be moved with a mouse. */
function enableDragging(cards, offsets, signal, requestFrame) {
  for (const card of cards) {
    const offset = { x: 0, y: 0 }
    let grabbed = null
    offsets.set(card, offset)
    card.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType !== 'mouse') return
        event.preventDefault()
        card.setPointerCapture(event.pointerId)
        grabbed = { x: event.clientX - offset.x, y: event.clientY - offset.y }
      },
      { signal },
    )
    card.addEventListener(
      'pointermove',
      (event) => {
        if (!grabbed) return
        offset.x = event.clientX - grabbed.x
        offset.y = event.clientY - grabbed.y
        requestFrame()
      },
      { signal },
    )
    for (const type of ['pointerup', 'pointercancel']) {
      card.addEventListener(type, () => (grabbed = null), { signal })
    }
  }
}

/** Reads where the parts of the opening view belong. */
function readOpening({ pin, title, world, grass }, small) {
  const V = pin.offsetHeight // height of a pinned view
  const W = document.documentElement.clientWidth
  const worldWidth = world.offsetWidth
  const titleSize = parseFloat(getComputedStyle(title).fontSize)
  const titleTop = title.offsetTop
  const worldHeight = world.offsetHeight
  return {
    V,
    W,
    worldLeft: `${clamp(W / 2 - (small ? 0.57 : 0.6) * worldWidth, W - worldWidth, 0)}px`,
    grassLeft: `${(W - grass.offsetWidth) / 2}px`,
    // The mountains stay below the title, whatever the shape of the screen.
    titleOffset: small
      ? Math.min(V * 0.06, Math.max(V * 0.012, titleTop + titleSize * 2.04 + 92 - (V - worldHeight * 0.554)))
      : Math.min(
          V * 0.15,
          Math.max(V * 0.04, titleTop + titleSize * 0.98 + (W > 1.83 * V ? 94 : 108) - (V - worldHeight * 0.556)),
        ),
  }
}

const GRASS_AT_REST = { small: 22, large: 30 } // % of its height below the edge

/**
 * Sets the opening view as `startScene` will draw it at the top of the page.
 * It needs only the first section, so a slow phone shows it before laying out the rest.
 */
export function setOpening(root) {
  const one = (selector) => root.querySelector(selector)
  const small = window.matchMedia(NARROW).matches
  root.classList.toggle('is-still', prefersReducedMotion())
  const world = one('#hero-world')
  const grass = one('#hero-grass')
  const front = one('#hero-grass-front')
  const { worldLeft, grassLeft, titleOffset } = readOpening(
    { pin: one('#hero .pin'), title: one('#hero-title'), world, grass },
    small,
  )
  world.style.left = worldLeft
  world.style.transform = `translateY(${titleOffset}px)`
  grass.style.left = grassLeft
  grass.style.transform = `translateY(${small ? GRASS_AT_REST.small : GRASS_AT_REST.large}%)`
  front.style.visibility = 'hidden'
}

/**
 * Runs the scroll story inside `root`. One animation frame loop; it works only while
 * something moves and changes only `transform`, `opacity` and `visibility`
 * (plus texts and the route a person has just chosen).
 *
 * @param {HTMLElement} root
 * @returns {() => void} stops everything
 */
export function startScene(root) {
  const still = prefersReducedMotion()
  const one = (selector) => root.querySelector(selector)
  const all = (selector) => [...root.querySelectorAll(selector)]
  const listeners = new AbortController()
  const { signal } = listeners
  const narrow = window.matchMedia(NARROW)
  const write = createWriter()
  const springs = createSprings(still)
  const spring = (...args) => springs.to(...args)

  let frame = 0
  let stopped = false
  let mustMeasure = true
  const requestFrame = () => {
    if (!frame && !stopped && !document.hidden) frame = requestAnimationFrame(tick)
  }

  root.classList.toggle('is-still', still)

  /* ---- Elements ---- */

  const sections = Object.fromEntries(
    ['hero', 'plan', 'forest', 'navigation', 'history', 'valley'].map((id) => [id, one(`#${id}`)]),
  )
  const hero = {
    pin: one('#hero .pin'),
    world: one('#hero-world'),
    title: one('#hero-title'),
    flags: one('#flags'),
    downhill: one('#downhill'),
    cloudLeft: one('#cloud-left'),
    cloudRight: one('#cloud-right'),
    grass: one('#hero-grass'),
    grassFront: one('#hero-grass-front'),
    lead: one('#hero-lead'),
  }
  const forest = {
    cover: one('.forest-cover'),
    reel: one('.reel'),
    rider: one('.rider'),
    wheels: all('.wheel'),
    signposts: all('.signpost').map((element) => ({ element, left: 0 })),
    profile: one('.profile'),
    done: one('.profile-done'),
    doneChart: one('.profile-done svg'),
    dot: one('#profile-dot'),
    km: one('#profile-km'),
    grade: one('#profile-grade'),
  }
  const navigation = {
    steps: all('.step').map((element) => ({
      element,
      left: element.querySelector('.word.left'),
      right: element.querySelector('.word.right'),
      first: element.querySelector('.remark.first'),
      second: element.querySelector('.remark.second'),
    })),
    stickers: all('.sticker').map((element) => ({
      element,
      step: Number(element.dataset.step),
      tilt: Number(element.dataset.tilt),
    })),
    phone: one('.phone'),
    map: one('#phone-map'),
    detour: one('#phone-detour'),
    arrow: one('#turn-arrow'),
    distance: one('#turn-distance'),
    street: one('#turn-street'),
    left: one('#remaining-km'),
  }
  const cards = all('.card').map((element) => ({ element, drift: Number(element.dataset.drift), top: 0 }))
  const board = one('.board')
  const valley = {
    world: one('#valley-world'),
    mountains: one('#valley-world img.full'),
    land: one('.land'),
    sky: one('.dusk-sky'),
    windows: one('#lit-windows'),
    sun: one('.sun'),
    grass: one('#valley-grass'),
    grassFront: one('#valley-grass-front'),
    title: one('#valley h2'),
    cta: one('#valley-cta'),
  }
  const footer = one('footer')
  const footerParts = [
    ...all('.wordmark b').map((element) => ({ element: element.firstElementChild, frame: element, isWord: true })),
    ...['.footer-top', '.footer-links', '.footer-legal'].map((selector) => ({
      element: one(selector),
      frame: one(selector),
      isWord: false,
    })),
  ].map((part) => ({ ...part, top: 0, shift: 0 }))
  const altimeter = {
    root: one('.altimeter'),
    done: one('.altimeter-done'),
    doneLine: one('.altimeter-done svg'),
    dot: one('#altimeter-dot'),
    text: one('.altimeter b'),
  }
  const menu = all('nav a').map((element) => ({ element, id: element.hash.slice(1) }))
  const nextSection = { plan: 'navigation', navigation: 'history', history: 'valley' }

  const track = measurePath(PHONE_MAP.ridden)
  const descent = measurePath(DESCENT_LINE)

  /* ---- Sizes, read only after a change of layout ---- */

  let V = 1 // height of a pinned view
  let W = 1 // width of the page
  let scrollEnd = 1
  let titleOffset = 0
  let waveHeight = 0
  let footerHeight = 1
  const place = {} // section id -> { top, height } on the page

  function measure() {
    mustMeasure = false
    const page = document.documentElement
    const y = window.scrollY
    const opening = readOpening(hero, narrow.matches)
    ;({ V, W, titleOffset } = opening)
    scrollEnd = Math.max(1, page.scrollHeight - window.innerHeight)
    for (const [id, element] of Object.entries(sections)) {
      const box = element.getBoundingClientRect()
      place[id] = { top: box.top + y, height: box.height }
    }

    const boardTop = place.history.top + board.offsetTop
    for (const card of cards) card.top = boardTop + card.element.offsetTop
    waveHeight = one('#history .wave').getBoundingClientRect().height
    footerHeight = footer.offsetHeight
    const footerTop = footer.getBoundingClientRect().top
    for (const part of footerParts) {
      part.top = part.frame.getBoundingClientRect().top - footerTop - (part.isWord ? 0 : part.shift)
    }

    for (const world of [hero.world, valley.world]) world.style.left = opening.worldLeft
    for (const grass of [hero.grass, hero.grassFront, valley.grass, valley.grassFront]) {
      grass.style.left = opening.grassLeft
    }
    const middleSignpost = forest.signposts[1].element
    middleSignpost.style.left =
      !still && W > 700 ? `${Math.max(V * 1.04 + 270, Math.min(V * 1.9, W - 262))}px` : '49%'
    for (const signpost of forest.signposts) signpost.left = signpost.element.offsetLeft

    // Wavy lower edge of the valley, above the footer.
    const h = place.valley.height
    const a = clamp(W * 0.055, 26, 84)
    sections.valley.style.clipPath =
      `path("M0 -200H${W}V${h - a * 0.35}C${W * 0.9} ${h - a * 1.15} ${W * 0.78} ${h - a * 1.1} ${W * 0.63} ` +
      `${h - a * 0.45}S${W * 0.4} ${h + a * 0.1} ${W * 0.28} ${h - a * 0.3}S${W * 0.08} ${h - a} 0 ${h - a * 0.55}Z")`
  }

  /** How far the view has gone through a pinned section. */
  const through = (id, y) => clamp((y - place[id].top) / (place[id].height - V))
  /** The same, from the first pixel on screen to the last. */
  const across = (id, y) => clamp((y + V - place[id].top) / (place[id].height + V))

  /* ---- Chapters ---- */

  function drawHero(y, small) {
    const h = still ? 0 : y / V // screens scrolled
    const away = smooth(progress(h, 0.35, 1.7))
    const flagsGone = progress(h, 0.05, 0.18)
    write.move(
      hero.world,
      `translateY(${(1 - away) * titleOffset - away * V * 0.34}px) scale(${1 + 0.12 * progress(h, 0, 1.9) + 0.2 * away})`,
    )
    write.move(
      hero.title,
      `translateY(${smooth(progress(h, 0.05, 0.42)) * V * (small ? 0.46 : 0.42) - away * V * 0.3}px)`,
    )
    write.show(hero.title, h <= 0.6)
    write.fade(hero.flags, 1 - flagsGone)
    write.show(hero.flags, flagsGone < 1)

    const sign = spring('downhill', h > 0.44 && h < 0.98, 7.5, 0.62)
    write.move(
      hero.downhill,
      `translateY(${(1 - sign) * V * 0.24}px) rotate(${(1 - sign) * -7 - 1.5}deg) scale(${mix(0.7, 1, sign)})`,
    )
    write.fade(hero.downhill, clamp(sign * 2.2))
    write.show(hero.downhill, sign > 0.02)
    write.move(hero.cloudLeft, `translate(${-h * 12}vw,${-h * 4 - away * 46}vh)`)
    write.move(hero.cloudRight, `translate(${h * 11}vw,${-h * 4 - away * 52}vh)`)

    const grass = spring('grass', h > 0.12, 7.5, 0.5)
    const front = spring('grass-front', h > 0.42, 7, 0.5)
    write.move(
      hero.grass,
      `translateY(${mix(small ? GRASS_AT_REST.small : GRASS_AT_REST.large, small ? 6 : 9, grass)}%) scale(${1 + 0.16 * grass + away * 0.8}) ` +
        `rotate(${springs.speed('grass') * -0.35}deg)`,
    )
    write.move(
      hero.grassFront,
      `translateY(${mix(112, small ? 50 : 52, front)}%) scale(${-1.35 - away * 0.7},${1.35 + away * 0.7}) ` +
        `rotate(${springs.speed('grass-front') * 0.4}deg)`,
    )
    write.show(hero.grassFront, h > 0.4 || front > 0.01)
    const lead = spring('lead', h > 0.07, 9, 0.85)
    write.move(hero.lead, `translateY(${lead * V * 0.42}px)`)
    write.show(hero.lead, lead <= 0.97)
  }

  const charms = { bell: one('#charm-bell'), butterfly: one('#charm-butterfly') }
  function drawPlan(y) {
    const p = across('plan', y)
    const swing = still ? -12 : Math.sin(p * 30) * 10 - 10
    write.move(charms.bell, `translateY(${(p - 0.5) * -90}px) rotate(${swing}deg)`)
    write.move(
      charms.butterfly,
      `translate(${(p - 0.5) * -60}px,${(p - 0.5) * -190}px) rotate(${(p - 0.5) * 40}deg)`,
    )
  }

  function drawForest(y, untilNavigation) {
    const p = still ? 0.6 : through('forest', y)
    if (!still) {
      const { top } = place.forest
      const reelWidth = V * 4
      const ridden = progress(p, 0.05, 0.82)
      write.move(forest.cover, `translateY(${-smooth(progress(p, 0.03, 0.21)) * V * 0.62}px)`)
      write.move(forest.reel, `translateX(${-ridden * (reelWidth - W)}px)`)
      const run = progress(y, top - V, top) * 0.4 + ridden * (reelWidth / V)
      write.move(
        forest.rider,
        `translate(${(1 - spring('rider', y > top - V * 0.55, 5, 0.8)) * -60}vw,${Math.sin(run * 16) * 3}px) ` +
          `rotate(${Math.sin(run * 9) * 0.8}deg)`,
      )
      for (const wheel of forest.wheels) write.move(wheel, `rotate(${run * 900}deg)`)
      forest.signposts.forEach(({ element, left }, i) => {
        const x = left - ridden * (reelWidth - W)
        const up = spring(`signpost-${i}`, (i < 2 || x < W * 0.86) && untilNavigation > V * 0.66, 9, 0.45)
        write.move(element, `rotate(${(1 - up) * (i < 2 ? -12 : 14)}deg) scale(1,${Math.max(0, up)})`)
        write.show(element, up > 0.02)
      })
      const board = spring('profile', p > 0.17 && untilNavigation > V * 0.72, 8, 0.62)
      write.move(forest.profile, `translateY(${(board - 1) * V * 0.6}px) rotate(${(1 - board) * 5}deg)`)
    }
    const t = progress(p, 0.15, 0.8)
    // Two opposite moves uncover the chart from the left without repainting it.
    write.move(forest.done, `translateX(${(t - 1) * 100}%)`)
    write.move(forest.doneChart, `translateX(${(1 - t) * 100}%)`)
    write.move(forest.dot, `translate(${t * 400}px,${profileY(t)}px)`)
    write.text(forest.km, `${(t * 8.6).toFixed(1).replace('.', ',')} km`)
    const grade = Math.round(((profileY(clamp(t - 0.02)) - profileY(clamp(t + 0.02))) / 16) * 8)
    write.text(forest.grade, grade ? `${grade < 0 ? 'zjazd' : 'podjazd'} ${Math.abs(grade)}%` : 'płasko')
  }

  function drawNavigation(y, untilNavigation, small) {
    const p = still ? through('navigation', y) : clamp(-untilNavigation / (V * 1.85))
    const current = p < 0.325 ? 0 : p < 0.655 ? 1 : 2
    const untilHistory = place.history.top - y
    const ending = !still && untilHistory < V + waveHeight * (small ? 1.1 : 0.6)
    const gone = !still && untilHistory < V * (small ? 0.86 : 0.66)
    const near = (distance) => still || untilNavigation < V * distance

    navigation.steps.forEach(({ element, left, right, first, second }, i) => {
      if (i) {
        const up = spring(`step-${i}`, current >= i, 6.6, 0.95)
        write.move(element, `translateY(${(1 - up) * 118}%)`)
      }
      const words = spring(`words-${i}`, current === i && near(small ? 0.82 : 0.56) && !gone, 8, 0.74)
      const apart = (1 - words) * (small ? 88 : 62)
      write.move(left, `translateX(${-apart}vw)`)
      write.move(right, `translateX(${apart}vw)`)
      const a = spring(`first-${i}`, current === i && near(0.12) && !ending, 10, 0.46)
      const b = spring(`second-${i}`, current === i && (still || (a > 0.55 && near(0.12))) && !ending, 10, 0.46)
      for (const [remark, value, tilt] of [[first, a, -4], [second, b, 3.5]]) {
        write.move(
          remark,
          `translateY(${(1 - value) * 70}px) rotate(${tilt + (1 - value) * (tilt < 0 ? -24 : 24)}deg) ` +
            `scale(${mix(0.55, 1, value)})`,
        )
        write.fade(remark, clamp(value * 2.2))
        write.show(remark, value > 0.02)
      }
    })

    navigation.stickers.forEach(({ element, step, tilt }, i) => {
      const second = i % 2
      const value = spring(
        `sticker-${i}`,
        current === step && near(0.75) && !ending && !(small && second),
        7.5 - second,
        0.58,
      )
      const q = clamp(p * 3 - step)
      write.show(element, value > 0.01)
      write.move(
        element,
        still
          ? `translateY(${-(q - 0.5) * V * 0.07}px) rotate(${tilt}deg)`
          : `translateY(${(1 - value) * V * (small || second ? 0.6 : -0.6) - (q - 0.5) * V * 0.07}px) ` +
              `rotate(${tilt + (q - 0.5) * 24 + (1 - value) * 60}deg)`,
      )
    })

    const distance = mix(150, track.length - 560, mix(p, smooth(p), 0.35))
    const at = track.at(distance)
    const before = track.at(distance - 26)
    const after = track.at(distance + 26)
    const heading = Math.atan2(after.x - before.x, before.y - after.y) * 57.296
    write.move(
      navigation.map,
      `translate(150px,430px) rotate(${-heading}deg) translate(${-at.x}px,${-at.y}px)`,
    )
    write.fade(navigation.detour, progress(p, 0.6, 0.66))
    const phone = spring('phone', near(0.7), 6.5, 0.62)
    if (!still) {
      write.move(
        navigation.phone,
        `translateY(${(1 - phone) * V * 0.75}px) rotate(${Math.sin(p * 9.4) * 2.2 + (1 - phone) * 9}deg)`,
      )
    }
    const turn = TURNS[current]
    write.attribute(navigation.arrow, 'd', turn.arrow)
    write.text(navigation.distance, turn.distance)
    write.text(navigation.street, tidy(turn.street))
    write.text(navigation.left, turn.left)
  }

  const cardOffsets = new Map()
  function drawHistory(y, small) {
    if (still) return
    const p = across('history', y)
    cards.forEach(({ element, drift, top }, i) => {
      const { x, y: dragged } = cardOffsets.get(element)
      const shown = spring(`card-${i}`, y + V * 0.93 > top, 7.6 - i * 0.5, 0.6)
      write.move(
        element,
        `translate(${x}px,${dragged + (0.5 - p) * (small ? 0 : drift) * 2.4 + (1 - shown) * V * 0.34}px) ` +
          `rotate(${(1 - shown) * (i % 2 ? -16 : 16)}deg) scale(${mix(0.7, 1, shown)})`,
      )
      write.fade(element, clamp(shown * 3))
    })
  }

  function drawValley(y, small, footerShown) {
    const c = still ? 9 : (y - place.valley.top) / V
    const near = smooth(progress(c, -0.1, 1.15))
    const grass = spring('valley-grass', c > 1.3, 6.8, 0.56)
    const front = spring('valley-grass-front', c > 1.42, 6, 0.46)
    write.move(
      valley.world,
      `translateY(${(1 - near) * V * 0.06}px) scale(${1.24 - 0.24 * near + 0.05 * progress(c, 1.2, 1.85)})`,
    )
    write.fade(valley.land, smooth(progress(c, 0.7, 1.4)))
    write.fade(valley.sky, smooth(progress(c, 0.65, 1.35)))
    write.fade(valley.windows, progress(c, 1.25, 1.5))
    write.move(valley.sun, `translateY(${mix(0.27, 0.62, smooth(progress(c, 0.45, 1.45))) * V}px)`)
    write.move(
      valley.grass,
      `translateY(${still ? 30 : mix(112, small ? 16 : 27, grass)}%) scale(${1 + 0.14 * grass}) ` +
        `rotate(${springs.speed('valley-grass') * -0.4}deg)`,
    )
    write.move(
      valley.grassFront,
      `translateY(${mix(112, small ? 46 : 50, front)}%) scale(-1.3,1.3) ` +
        `rotate(${springs.speed('valley-grass-front') * 0.45}deg)`,
    )
    const title = spring('valley-title', c > (small ? 0.94 : 0.985), 7.5, 0.6)
    const cta = spring('valley-cta', c > 1.08, 8.5, 0.52)
    if (!still) {
      write.move(valley.title, `translateY(${(1 - title) * V * 0.16}px) scale(${mix(0.82, 1, title)})`)
      write.move(valley.cta, `translateY(${(1 - cta) * 90}px) scale(${mix(0.6, 1, cta)})`)
    }
    write.fade(valley.title, clamp(title * 2.4))
    write.fade(valley.cta, !still && footerShown ? 1 - progress(footerShown, 0.55, 0.85) : clamp(cta * 2.4))
    write.show(valley.cta, cta > 0.02)
  }

  function drawFooter(footerShown) {
    footerParts.forEach((part, i) => {
      const from = Math.min(0.95, 1 - (part.top - waveHeight * 0.25) / footerHeight)
      const value = spring(`footer-${i}`, footerShown >= from, 8.5, 0.66)
      if (part.isWord) {
        write.move(part.element, `translateY(${(1 - value) * 105}%)`)
      } else {
        part.shift = (1 - value) * 46
        write.move(part.element, `translateY(${part.shift}px)`)
        write.fade(part.element, clamp(value * 1.6))
      }
    })
  }

  function drawAltimeter(y, footerShown) {
    const t = clamp(y / scrollEnd)
    const next = Math.max(1, DESCENT.findIndex(([part]) => t <= part))
    const [fromPart, fromHeight] = DESCENT[next - 1]
    const [toPart, toHeight] = DESCENT[next]
    const metres = Math.round(mix(fromHeight, toHeight, progress(t, fromPart, toPart)))
    write.text(
      altimeter.text,
      `${metres > 999 ? `1 ${String(metres - 1000).padStart(3, '0')}` : metres} m`,
    )
    write.fade(altimeter.root, progress(y, V * 0.1, V * 0.45) * (1 - progress(footerShown, 0, 0.3)))
    const at = descent.at(t * descent.length)
    const hidden = t === 1 ? 0 : 272 - at.y
    write.move(altimeter.done, `translateY(${-hidden}px)`)
    write.move(altimeter.doneLine, `translateY(${hidden}px)`)
    write.move(altimeter.dot, `translate(${at.x}px,${at.y}px)`)

    const middle = y + V * 0.5
    for (const { element, id } of menu) {
      write.mark(element, 'is-on', middle >= place[id].top && middle < place[nextSection[id]].top)
    }
  }

  function draw(y) {
    const small = narrow.matches
    const untilNavigation = place.navigation.top - y
    const footerShown = still ? 1 : progress(y, scrollEnd - footerHeight, scrollEnd)
    drawHero(y, small)
    drawPlan(y)
    drawForest(y, untilNavigation)
    drawNavigation(y, untilNavigation, small)
    drawHistory(y, small)
    drawValley(y, small, footerShown)
    drawFooter(footerShown)
    drawAltimeter(y, footerShown)
  }

  /* ---- Frame loop ---- */

  const routes = createSampleRoutes({ all, one, write, still, requestFrame })
  const planner = createLoopPlanner({ all, one, still, requestFrame })
  let sceneY = window.scrollY
  let lastFrame = 0

  function tick(now) {
    frame = 0
    if (mustMeasure) measure()
    const passed = now - lastFrame
    const dt = passed > 120 ? 0.016 : clamp(passed / 1000, 0, 0.05)
    lastFrame = now

    // The scene glides after the page; a jump far away (a menu link) lands at once.
    const target = window.scrollY
    const behind = target - sceneY
    const jump = still || Math.abs(behind) < 0.4 || Math.abs(behind) > V * 1.6
    sceneY = jump ? target : sceneY + behind * (1 - Math.exp(-dt * 11))

    springs.dt = dt
    springs.moving = false
    draw(sceneY)
    const drawingRoute = routes.draw(now)
    const drawingLoop = planner.draw(dt)
    if (springs.moving || drawingRoute || drawingLoop || sceneY !== target) requestFrame()
  }

  /* ---- What starts the loop ---- */

  const remeasure = () => {
    mustMeasure = true
    requestFrame()
  }
  window.addEventListener('scroll', requestFrame, { passive: true, signal })
  window.addEventListener('resize', remeasure, { signal })
  document.addEventListener('visibilitychange', requestFrame, { signal })
  const layoutObserver = new ResizeObserver(remeasure)
  layoutObserver.observe(root)
  document.fonts?.ready.then(remeasure)

  for (const flag of routes.flags) {
    flag.addEventListener(
      'click',
      () => {
        const index = Number(flag.dataset.route)
        routes.select(index)
        planner.setDistance(SAMPLE_ROUTES[index].km)
      },
      { signal },
    )
  }
  planner.slider.addEventListener('input', planner.showDistance, { signal })
  for (const radio of all('.ride-styles input')) {
    radio.addEventListener('change', () => planner.showStyle(radio.value), { signal })
    if (radio.checked) planner.showStyle(radio.value)
  }
  planner.showDistance()
  enableDragging(cards.map(({ element }) => element), cardOffsets, signal, requestFrame)

  // The footer waits under the valley: someone moving with the keyboard must see it whole.
  footer.addEventListener(
    'focusin',
    (event) => {
      if (event.target.matches(':focus-visible')) window.scrollTo(0, scrollEnd)
    },
    { signal },
  )

  // Texts slide in once, when they come into view.
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-in')
        revealObserver.unobserve(entry.target)
      }
    },
    { rootMargin: '0px 0px -7% 0px' },
  )
  if (!still) for (const element of all('.reveal')) revealObserver.observe(element)

  // The rider, the stickers and the front grass wait outside the view, where lazy loading
  // would fetch them too late. They load when their section is one screen away.
  const pictureObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        pictureObserver.unobserve(entry.target)
        for (const picture of entry.target.querySelectorAll('img')) {
          const sticker = navigation.stickers.findIndex(({ element }) => element.contains(picture))
          // A phone shows only the first sticker of each step.
          if (narrow.matches && sticker % 2 === 1) continue
          picture.loading = 'eager'
        }
      }
    },
    { rootMargin: '100% 0px' },
  )
  for (const id of ['forest', 'navigation', 'valley']) pictureObserver.observe(sections[id])

  // Clouds drift only while someone can see them.
  const cloudObserver = new IntersectionObserver(([entry]) => {
    hero.pin.classList.toggle('is-paused', !entry.isIntersecting)
  })
  cloudObserver.observe(sections.hero)

  // The evening is painted over the mountains and must not cover the sky, so it is cut
  // to their shape. The mask is the same file as the picture under it.
  const cutEvening = () => {
    const url = valley.mountains.currentSrc
    if (!url) return
    valley.land.style.webkitMaskImage = `url("${url}")`
    valley.land.style.maskImage = `url("${url}")`
  }
  valley.mountains.addEventListener('load', cutEvening, { signal })
  if (valley.mountains.complete) cutEvening()

  const cancelIntro = onIntroDone(() => routes.select(DEFAULT_ROUTE))

  measure()
  draw(sceneY)
  planner.draw(0)

  return () => {
    stopped = true
    cancelAnimationFrame(frame)
    listeners.abort()
    cancelIntro()
    layoutObserver.disconnect()
    revealObserver.disconnect()
    pictureObserver.disconnect()
    cloudObserver.disconnect()
  }
}
