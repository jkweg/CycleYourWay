// Titles, descriptions and canonical addresses of the public pages. One source for the app
// and for the static copies of index.html written by vite.config.ts at build time.
export const SITE_ORIGIN = 'https://www.cycleyourway.pl'

type PageMeta = { path: string; aliases: string[]; title: string; description: string }

export const PAGES = {
  // The same texts are written in index.html. The build fails when they differ.
  home: {
    path: '/',
    aliases: [],
    title: 'Cycle Your Way: planer tras rowerowych i nawigacja',
    description:
      'Zaplanuj trasę rowerową z punktu A do B albo pętlę od 5 do 200 km. Dopasuj ją do roweru, sprawdź profil wysokości i jedź z nawigacją głosową.',
  },
  privacy: {
    path: '/privacy',
    aliases: ['/polityka-prywatnosci'],
    title: 'Polityka prywatności | Cycle Your Way',
    description:
      'Jakie dane przetwarza Cycle Your Way, po co i jak długo: konto, trasy, jazdy i lokalizacja. Sprawdź też swoje prawa i kontakt.',
  },
  terms: {
    path: '/terms',
    aliases: ['/regulamin'],
    title: 'Regulamin | Cycle Your Way',
    description:
      'Zasady korzystania z Cycle Your Way: charakter usługi, dane map i tras, konta użytkowników i odpowiedzialność.',
  },
} satisfies Record<string, PageMeta>

export type PageId = keyof typeof PAGES

export function pageFromPath(pathname: string): PageId {
  const path = (pathname || '').replace(/\/+$/, '') || '/'
  const ids = Object.keys(PAGES) as PageId[]
  return ids.find((id) => [PAGES[id].path, ...(PAGES[id].aliases as string[])].includes(path)) ?? 'home'
}

const headTags = ({ path, title, description }: PageMeta) => [
  `<title>${title}</title>`,
  `<meta name="description" content="${description}" />`,
  `<link rel="canonical" href="${SITE_ORIGIN}${path}" />`,
  `<meta property="og:title" content="${title}" />`,
  `<meta property="og:description" content="${description}" />`,
]

/** Built index.html with the head of another page. Throws when a tag to replace is missing. */
export function renderPageHtml(html: string, id: PageId): string {
  if (!html.includes('src="/assets/')) throw new Error('index.html: brak skryptu z adresem /assets/')
  const next = headTags(PAGES[id])
  return headTags(PAGES.home).reduce((result, tag, index) => {
    if (result.split(tag).length !== 2) throw new Error(`index.html: oczekiwano jednego znacznika ${tag}`)
    return result.replace(tag, () => next[index])
  }, html)
}

/**
 * Sets the same values in the browser: offline, the service worker may serve the HTML of another page.
 * Links to a shared or own route stay out of search engines.
 */
export function applyPageMeta({ pathname, search }: Pick<Location, 'pathname' | 'search'>) {
  const { path, title, description } = PAGES[pageFromPath(pathname)] as PageMeta
  const set = (selector: string, attribute: string, value: string) =>
    document.head.querySelector(selector)?.setAttribute(attribute, value)

  document.title = title
  set('meta[name="description"]', 'content', description)
  set('meta[property="og:title"]', 'content', title)
  set('meta[property="og:description"]', 'content', description)

  if (isRouteLink(search)) {
    document.head.querySelector('link[rel="canonical"]')?.remove()
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.append(robots)
  } else {
    set('link[rel="canonical"]', 'href', `${SITE_ORIGIN}${path}`)
  }
}

export function isRouteLink(search: string): boolean {
  const params = new URLSearchParams(search)
  return params.has('share') || params.has('ride')
}
