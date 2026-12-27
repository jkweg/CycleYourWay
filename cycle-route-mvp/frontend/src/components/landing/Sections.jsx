import cardBridge from '../../assets/landing/card-bridge.avif'
import cardEvening from '../../assets/landing/card-evening.avif'
import cardLake from '../../assets/landing/card-lake.avif'
import apple from '../../assets/landing/sticker-apple.avif'
import bell from '../../assets/landing/sticker-bell.avif'
import butterfly from '../../assets/landing/sticker-butterfly.avif'
import cone from '../../assets/landing/sticker-cone.avif'
import helmet from '../../assets/landing/sticker-helmet.avif'
import map from '../../assets/landing/sticker-map.avif'
import mug from '../../assets/landing/sticker-mug.avif'
import poppy from '../../assets/landing/sticker-poppy.avif'
import { ArrowButton } from './Frame'
import Painting from './Painting'
import { LOOP_MAP, PHONE_MAP, PROFILE_AREA, PROFILE_LINE, STAMP_EDGE, contourLines } from './shapes'
import { tidy } from './text'

function Wave({ d, fill, className = 'wave' }) {
  return (
    <svg className={className} viewBox="0 0 1440 104" preserveAspectRatio="none" aria-hidden="true">
      <path fill={fill} d={d} />
    </svg>
  )
}

function Sticker({ src, width = 340, height }) {
  return <img src={src} width={width} height={height} alt="" loading="lazy" decoding="async" draggable={false} />
}

/* ---- 1. The pass ---- */

const SAMPLE_FLAGS = [
  { route: 2, name: 'Na przełęcz', note: '78 km, ok. 4 h', at: ['58.1%', '44.4%', '57.6%', '44.6%'] },
  { route: 1, name: 'Wokół jeziora', note: '42 km, ok. 2 h', at: ['38%', '67.4%', '51.8%', '64%'] },
  { route: 0, name: 'Przez łąki', note: '8 km, ok. 30 min', at: ['64.4%', '74.8%', '62.6%', '74.6%'] },
]

export function Hero({ onStartPlanning }) {
  return (
    <section id="hero">
      <div className="pin">
        <div className="cloud" id="cloud-left">
          <Painting name="cloudOne" load="now" />
        </div>
        <div className="cloud" id="cloud-right">
          <Painting name="cloudTwo" load="now" />
        </div>
        <h1 id="hero-title">
          <span>Jedź po</span> <span>swojemu</span>
        </h1>
        <div className="world" id="hero-world">
          <Painting
            name="mountains"
            load="first"
            className="full"
            alt="Malowany widok: szczyty, jezioro i szutrowa droga w dolinę"
          />
          <svg className="routes" viewBox="0 0 1600 900" aria-hidden="true">
            <path className="route-line" stroke="#fffdf1" strokeWidth="15" pathLength="1" />
            <path className="route-line" stroke="#ee5a36" strokeWidth="8" pathLength="1" />
            <circle id="route-dot" r="12" fill="#731414" stroke="#fffdf1" strokeWidth="5" />
          </svg>
          <div id="flags" role="group" aria-label="Trzy przykładowe trasy">
            {SAMPLE_FLAGS.map(({ route, name, note, at }) => (
              <button
                key={route}
                type="button"
                className="flag"
                data-route={route}
                aria-pressed={route === 1}
                style={{ '--x': at[0], '--y': at[1], '--mx': at[2], '--my': at[3] }}
              >
                <span>
                  <b>{name}</b>
                  {note}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="grass" id="hero-grass">
          <Painting name="meadow" load="now" />
        </div>
        <p id="downhill">
          {tidy('Dalej już z górki')}
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v15M5.5 13 12 19.5 18.5 13" />
          </svg>
        </p>
        <div className="grass" id="hero-grass-front">
          <Painting name="meadow" load="now" />
        </div>
        <div id="hero-lead">
          <p>{tidy('Ty wybierasz dystans i styl. Trasę i nawigację bierzemy na siebie.')}</p>
          <ArrowButton onClick={onStartPlanning}>Zaplanuj trasę</ArrowButton>
        </div>
      </div>
    </section>
  )
}

/* ---- 2. The meadow: loop length ---- */

const RIDE_STYLES = [
  { name: 'Szosa', tone: '#7ecefd', route: '#119da4' },
  { name: 'Gravel', tone: '#dda15e', route: '#bc6c25' },
  { name: 'MTB', tone: '#b5cf6b', route: '#606c38' },
  { name: 'Miasto', tone: '#f6b8b0', route: '#731414' },
  { name: 'Trekking', tone: '#f0785a', route: '#ee5a36' },
]

function LoopMap() {
  return (
    <div className="loop-map reveal" style={{ '--d': '.05s' }}>
      <svg viewBox="0 0 600 600" aria-label="Przykładowa mapa z pętlą" role="img">
        <path fill="#d9e6a4" d="M0 0H600V600H0Z" />
        <path fill="#b5cf6b" d="M0 0H250C230 70 120 130 60 210S20 330 0 350Z" />
        <path fill="#c6da82" d="M600 260C520 270 500 360 430 420S350 540 380 600H600Z" />
        <path
          d="M0 486C90 456 130 482 235 474S250 380 330 372 380 330 376 270"
          fill="none"
          stroke="#7ecefd"
          strokeWidth="12"
        />
        <path fill="#7ecefd" d="M322 224c36-26 92-26 112 6s-6 60-52 58-72-4-82-26 4-26 22-38Z" />
        <path fill="#a8dcf5" d="M336 232c28-17 68-16 82 6s-6 40-40 38-54-4-60-18 6-18 18-26Z" />
        <path
          d="M92 108c22-20 62-16 66 6s-28 36-52 30-28-22-14-36ZM104 114c14-10 38-8 40 4s-18 20-32 16-18-12-8-20ZM462 470c22-16 58-8 58 14s-34 32-54 22-22-24-4-36Z"
          fill="none"
          stroke="#a9bd63"
          strokeWidth="2.5"
        />
        <g fill="none" stroke="#fffdf1" strokeLinecap="round">
          {LOOP_MAP.roads.map(({ width, d }) => (
            <path key={width} strokeWidth={width} d={d} />
          ))}
        </g>
        {LOOP_MAP.trees.map(({ fill, d }) => (
          <path key={fill} fill={fill} d={d} />
        ))}
        <path className="loop-line" fill="none" stroke="#fffdf1" strokeWidth="17" strokeLinejoin="round" />
        <path
          className="loop-line"
          id="loop"
          fill="#bc6c25"
          fillOpacity=".14"
          stroke="#bc6c25"
          strokeWidth="9"
          strokeLinejoin="round"
        />
        <circle
          cx={LOOP_MAP.start[0]}
          cy={LOOP_MAP.start[1]}
          r="15"
          fill="#731414"
          stroke="#fffdf1"
          strokeWidth="6"
        />
      </svg>
      <div className="charm" id="charm-bell">
        <Sticker src={bell} height={335} />
      </div>
      <div className="charm" id="charm-butterfly">
        <Sticker src={butterfly} height={245} />
      </div>
    </div>
  )
}

export function Plan() {
  return (
    <section id="plan" tabIndex={-1}>
      <Wave
        fill="#fefae0"
        d="M0 62C120 20 236 8 372 34S596 96 760 74s236-70 392-62 214 44 288 34V104H0Z"
      />
      <svg className="trail" viewBox="0 0 1000 1000" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <path
          vectorEffect="non-scaling-stroke"
          d="M590 -22C625 60 470 60 455 130S560 250 520 340 440 520 470 640 560 800 440 860 160 850 -40 950"
          stroke="#f3dfb0"
          strokeWidth="26"
        />
      </svg>
      <div className="plan-grid">
        <div className="plan-intro">
          <h2 className="reveal">Ile dziś kilometrów?</h2>
          <p className="lede reveal" style={{ '--d': '.07s' }}>
            Przesuń suwak, a&nbsp;planer ułoży <em>pętlę po drogach</em>, która wraca tam, skąd ruszasz.
          </p>
          <p className="goal reveal" style={{ '--d': '.14s' }}>
            <svg viewBox="0 0 92 44" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path
                d="M10 34C26 6 40 44 56 26S70 20 76 34"
                stroke="#bc6c25"
                strokeWidth="4"
                strokeDasharray="1 8"
              />
              <circle cx="10" cy="34" r="6" fill="#731414" />
              <path d="M76 38V8l14 6-14 7" stroke="#731414" strokeWidth="4" fill="#731414" />
            </svg>
            <span>{tidy('Masz konkretny cel? Ustaw start, metę i punkty po drodze.')}</span>
          </p>
        </div>
        <div className="plan-controls">
          <div className="distance reveal" aria-hidden="true">
            <span id="loop-km">42</span>
            <small>km</small>
          </div>
          <input
            type="range"
            className="reveal"
            id="loop-length"
            style={{ '--d': '.06s' }}
            min="5"
            max="200"
            defaultValue="42"
            aria-label="Długość pętli w kilometrach"
          />
          <div className="range-ends reveal" style={{ '--d': '.1s' }}>
            <span>5 km na rozruch</span>
            <span>{tidy('200 km z kanapką')}</span>
          </div>
          <fieldset className="ride-styles reveal" style={{ '--d': '.14s' }} aria-label="Styl jazdy">
            {RIDE_STYLES.map(({ name, tone, route }) => (
              <label key={name} style={{ '--k': tone }}>
                <input type="radio" name="landing-ride-style" value={route} defaultChecked={name === 'Gravel'} />
                <span>{name}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <LoopMap />
      </div>
    </section>
  )
}

/* ---- 3. The forest: surface, climbs, heights ---- */

const SIGNPOSTS = [
  { title: 'Asfalt', note: 'jeszcze 1,8 km', left: '26%', tone: '#119da4' },
  { title: 'Szuter', note: 'przez 2,4 km', left: '49%', tone: '#dda15e' },
  { title: 'Podjazd 6%', note: 'długi na 700 m', left: '70%', tone: '#731414' },
]
const FOREST_TAGS = [
  { name: 'Nawierzchnia', d: 'M8 3 4 21M16 3l4 18M12 4v3M12 11v3M12 18v3', tone: '#dda15e', delay: '.05s' },
  { name: 'Podjazdy', d: 'M3 20 20 5M11 5h9v9', tone: '#731414', text: '#fefae0', delay: '.12s' },
  { name: 'Wysokości', d: 'M2 19 8 9l5 6 4-8 5 12', tone: '#b5cf6b', delay: '.19s' },
]

function HeightProfile() {
  return (
    <div className="profile">
      <div>
        <span id="profile-km">0,0 km</span>
        <span id="profile-grade">nachylenie 0%</span>
      </div>
      <div className="profile-chart" aria-hidden="true">
        <svg viewBox="0 0 400 110">
          <path d={PROFILE_AREA} fill="#ece5bb" />
        </svg>
        <div className="profile-done">
          <svg viewBox="0 0 400 110">
            <path d={PROFILE_AREA} fill="#b5cf6b" />
            <path d={PROFILE_LINE} fill="none" stroke="#283618" strokeWidth="4" strokeLinejoin="round" />
          </svg>
        </div>
        <svg viewBox="0 0 400 110">
          <circle id="profile-dot" r="8" fill="#731414" stroke="#fefae0" strokeWidth="4" />
        </svg>
      </div>
    </div>
  )
}

export function Forest() {
  return (
    <section id="forest">
      <div className="pin">
        <div className="reel">
          <Painting name="forest" alt="Malowany las: brzozy, świerki w słońcu, drewniany mostek i polana z makami" />
          {SIGNPOSTS.map(({ title, note, left, tone }) => (
            <div key={title} className="signpost" style={{ left, '--k': tone }}>
              <div>
                <b>{title}</b>
                {note}
              </div>
            </div>
          ))}
        </div>
        <div className="rider">
          <div className="shade" />
          <Painting name="cyclist" />
          <i className="wheel" style={{ left: '20%' }} />
          <i className="wheel" style={{ left: '79.7%' }} />
        </div>
        <HeightProfile />
        <div className="forest-cover">
          <h2 className="reveal">{tidy('Wiesz, co czeka za zakrętem')}</h2>
          <div className="cover-row">
            <ul className="tags">
              {FOREST_TAGS.map(({ name, d, tone, text, delay }) => (
                <li key={name} className="reveal" style={{ '--k': tone, '--t': text, '--d': delay }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={d} />
                  </svg>
                  {name}
                </li>
              ))}
            </ul>
            <p className="lede reveal" style={{ '--d': '.24s' }}>
              Widzisz to wszystko, <em>zanim wsiądziesz na rower.</em>
            </p>
          </div>
          <Wave
            fill="#fefae0"
            d="M0 0H1440V40C1310 92 1210 88 1060 54S800 14 650 44 380 104 230 82 60 40 0 58Z"
          />
        </div>
      </div>
    </section>
  )
}

/* ---- 4. The crossroads: voice navigation in three steps ---- */

const STEPS = [
  {
    colors: { background: '#119da4', color: '#fefae0', '--ln': '#0e8d93' },
    pin: '#ee5a36',
    frame: '#7ecefd',
    words: ['Teraz', 'w prawo'],
    remarks: ['Głos uprzedza o każdym skręcie.', 'Wzrok zostaje tam, gdzie trzeba: na drodze.'],
  },
  {
    colors: { background: '#dda15e', color: '#283618', '--ln': '#d0924c' },
    wave: 'M0 40C150 96 300 92 470 50S790 0 960 30s330 72 480 26V104H0Z',
    pin: '#731414',
    frame: '#dda15e',
    words: ['Ciągle', 'prosto'],
    remarks: ['Na ekranie jest tylko to, co potrzebne.', 'Następny manewr, mapa i ile jeszcze do końca.'],
  },
  {
    colors: { background: '#f6b8b0', color: '#731414', '--ln': '#eea69d' },
    wave: 'M0 70C130 20 270 0 430 28S720 98 900 78s320-86 540-40V104H0Z',
    pin: '#119da4',
    frame: '#f6b8b0',
    words: ['Spokój', 'wracamy'],
    remarks: ['Zły skręt to nie koniec wycieczki.', 'Nową drogę pokazujemy od razu.'],
  },
]
const CONTOURS = STEPS.map((_, i) => contourLines(i))
const STEP_STICKERS = [
  { step: 0, src: helmet, height: 268, tilt: -14, style: { width: '11vw', minWidth: 76, left: '9%', top: '16%' } },
  { step: 0, src: bell, height: 335, tilt: 12, style: { width: '9vw', minWidth: 64, right: '9%', top: '70%' } },
  { step: 1, src: cone, height: 365, tilt: 10, style: { width: '9vw', minWidth: 66, left: '12%', top: '17%' } },
  { step: 1, src: map, height: 292, tilt: -10, style: { width: '11vw', minWidth: 74, right: '8%', top: '69%' } },
  { step: 2, src: mug, height: 313, tilt: -8, style: { width: '10vw', minWidth: 70, left: '10%', top: '16%' } },
  { step: 2, src: apple, height: 420, tilt: 14, style: { width: '7.6vw', minWidth: 56, right: '11%', top: '66%' } },
]

function Remark({ className, text, pin, frame }) {
  return (
    <p className={`remark ${className}`} style={{ '--sk': frame }}>
      <svg viewBox="0 0 38 46" aria-hidden="true">
        <path d="M20 25 26 43" stroke="#283618" strokeWidth="3" strokeLinecap="round" />
        <circle cx="18" cy="16" r="14" fill={pin} />
        <circle cx="13" cy="11" r="4" fill="#fffdf1" opacity=".75" />
      </svg>
      {tidy(text)}
    </p>
  )
}

function Phone() {
  return (
    <div className="phone">
      <div className="screen">
        <svg viewBox="0 0 300 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g id="phone-map">
            <rect x="-900" y="-2300" width="2600" height="3300" fill="#dfe9b0" />
            {PHONE_MAP.blocks.map((block) => (
              <rect key={`${block.x},${block.y}`} rx="34" {...block} />
            ))}
            <path d={PHONE_MAP.trees} fill="#606c38" />
            <path d={PHONE_MAP.roads} stroke="#fffdf1" strokeWidth="26" fill="none" strokeLinecap="round" />
            <path d={PHONE_MAP.planned} fill="none" stroke="#119da4" strokeWidth="13" strokeLinejoin="round" />
            <path
              id="phone-detour"
              d={PHONE_MAP.detour}
              fill="none"
              stroke="#ee5a36"
              strokeWidth="13"
              strokeDasharray="2 22"
              strokeLinecap="round"
            />
          </g>
          <g transform="translate(150 430)">
            <circle r="30" fill="#731414" opacity=".18" />
            <path d="M0-22 17 17 0 8-17 17Z" fill="#731414" stroke="#fffdf1" strokeWidth="5" strokeLinejoin="round" />
          </g>
        </svg>
        <div className="turn">
          <svg
            viewBox="0 0 48 48"
            fill="none"
            stroke="#b5cf6b"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path id="turn-arrow" d="M14 42V24Q14 16 22 16H40M31 7l9 9-9 9" />
          </svg>
          <span>
            <b id="turn-distance">120 m</b>
            <span id="turn-street">{tidy('w prawo, w Polną')}</span>
          </span>
        </div>
        <div className="remaining">
          <span id="remaining-km">11,2 km</span>
          <span>do końca trasy</span>
        </div>
      </div>
    </div>
  )
}

export function Navigation() {
  return (
    <section id="navigation" tabIndex={-1}>
      <Wave fill="#119da4" d="M0 48C150 6 310 4 480 40S800 100 980 72s300-66 460-30V104H0Z" />
      <div className="pin">
        {STEPS.map(({ colors, wave, pin, frame, words, remarks }, i) => (
          <div key={words[0]} className="step" style={colors}>
            {wave && <Wave fill={colors.background} d={wave} />}
            <svg className="contours" viewBox="0 0 1440 810" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <path d={CONTOURS[i]} />
            </svg>
            <p className="word display left">{words[0]}</p>
            <p className="word display right">{tidy(words[1])}</p>
            <Remark className="first" text={remarks[0]} pin={pin} frame={frame} />
            <Remark className="second" text={remarks[1]} pin={pin} frame={frame} />
          </div>
        ))}
        {STEP_STICKERS.map(({ step, src, height, tilt, style }) => (
          <div key={style.width + step} className="sticker" data-step={step} data-tilt={tilt} style={style}>
            <Sticker src={src} height={height} />
          </div>
        ))}
        <Phone />
      </div>
    </section>
  )
}

/* ---- 5. The board: ride history ---- */

const LAKE_TRACK = 'M60 150C30 110 70 70 120 82s60 40 110 26 40 50 6 62-140 24-176-20Z'
const CARDS = [
  {
    title: 'Wokół jeziora',
    note: '42,6 km, 2 h 14 min',
    picture: cardLake,
    track: true,
    stamp: { src: helmet, height: 268, tone: '#7ecefd' },
    drift: -40,
    place: { '--w': 'min(37%,480px)', '--x': '0%', '--y': '4%', '--r': '-4deg' },
  },
  {
    title: 'Przez mostek',
    note: '18,3 km, 1 h 05 min',
    picture: cardBridge,
    stamp: { src: poppy, height: 545, tone: '#dda15e' },
    drift: 60,
    place: { '--w': 'min(31%,410px)', '--x': '35%', '--y': '30%', '--r': '3deg' },
  },
  {
    stamp: { src: butterfly, height: 245, tone: '#fefae0' },
    drift: -70,
    place: { '--w': 'min(30%,400px)', '--x': '69%', '--y': '0%', '--r': '-2.5deg' },
  },
  {
    title: 'Zdążyć na kolację',
    note: '31,0 km, 1 h 48 min',
    picture: cardEvening,
    stamp: { src: mug, height: 313, tone: '#b5cf6b' },
    drift: 20,
    place: { '--w': 'min(32%,420px)', '--x': '66%', '--y': '43%', '--r': '4deg' },
  },
]

function RidePostcard({ title, note, picture, track }) {
  return (
    <>
      <div className="picture">
        <Sticker src={picture} width={640} height={427} />
        {track && (
          <svg viewBox="0 0 300 200" fill="none" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d={LAKE_TRACK} stroke="#fffdf1" strokeWidth="9" />
            <path d={LAKE_TRACK} stroke="#ee5a36" strokeWidth="4.5" />
          </svg>
        )}
      </div>
      <h3>{tidy(title)}</h3>
      <p>{note}</p>
    </>
  )
}

function InvitationPostcard() {
  return (
    <div className="message">
      <b>
        Jadę
        <br />
        {tidy('w sobotę.')}
        <br />
        Ty też?
      </b>
      <span className="url">Otwórz moją trasę</span>
      <i style={{ top: '58%' }} />
      <i style={{ top: '70%' }} />
      <i style={{ top: '82%' }} />
    </div>
  )
}

export function History() {
  return (
    <section id="history" tabIndex={-1}>
      <Wave
        fill="#e4edc0"
        d="M0 34C190 -6 330 14 480 52s300 56 470 20S1290 -8 1440 44V104H0Z"
      />
      <div className="history-head">
        <h2 className="reveal">{tidy('Z każdej jazdy coś zostaje')}</h2>
        <p className="lede reveal" style={{ '--d': '.1s' }}>
          {tidy('Ślad, dystans i czas trafiają do historii przejazdów. Udaną trasę ')}
          <em>wyślesz znajomym jednym linkiem.</em>
        </p>
      </div>
      <div className="board">
        {CARDS.map(({ stamp, drift, place, ...ride }) => (
          <div
            key={ride.title || 'invitation'}
            className={ride.title ? 'card' : 'card back'}
            data-drift={drift}
            style={place}
          >
            <div className="postcard">
              {ride.title ? <RidePostcard {...ride} /> : <InvitationPostcard />}
              <div className="stamp" style={{ '--k': stamp.tone, clipPath: STAMP_EDGE }}>
                <Sticker src={stamp.src} height={stamp.height} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <Wave
        className="wave wave-below"
        fill="#e4edc0"
        d="M0 0H1440V30C1330 84 1210 92 1060 56S800 12 640 46 390 108 230 84 60 34 0 52Z"
      />
    </section>
  )
}

/* ---- 6. The valley in the evening ---- */

const LIT_WINDOWS = [
  ['47.9%', '72.1%'],
  ['49.6%', '72.1%'],
  ['57.3%', '71.8%'],
  ['59.2%', '72%'],
  ['75.4%', '70.9%'],
  ['77.3%', '70.9%'],
]

export function Valley({ onStartPlanning }) {
  return (
    <section id="valley">
      <div className="pin">
        <div className="dusk-sky" />
        <div className="sun" />
        <div className="world" id="valley-world">
          <Painting name="mountains" className="full" />
          <div className="land">
            <Painting name="evening" alt="Ta sama dolina wieczorem, z drewnianymi domami przy drodze" />
            <div className="dusk" />
          </div>
          <div id="lit-windows">
            {LIT_WINDOWS.map(([left, top]) => (
              <i key={left} className="window" style={{ left, top }} />
            ))}
          </div>
        </div>
        <h2>{tidy('Gdzie jedziesz w ten weekend?')}</h2>
        <div id="valley-cta">
          <ArrowButton onClick={onStartPlanning}>Otwórz planer</ArrowButton>
          <br />
          <p>Trasę ułożysz bez konta</p>
        </div>
        <div className="grass" id="valley-grass">
          <Painting name="meadow" />
        </div>
        <div className="grass" id="valley-grass-front">
          <Painting name="meadow" />
        </div>
      </div>
    </section>
  )
}
