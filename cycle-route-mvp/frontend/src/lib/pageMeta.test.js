import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PAGES, SITE_ORIGIN, isRouteLink, pageFromPath, renderPageHtml } from './pageMeta'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const built = read('index.html').replace('src="/src/main.tsx"', 'src="/assets/index-abc.js"')

describe('pageMeta', () => {
  it('finds the page for every address, with or without a trailing slash', () => {
    expect(['/', '/privacy', '/privacy/', '/polityka-prywatnosci'].map(pageFromPath)).toEqual([
      'home',
      'privacy',
      'privacy',
      'privacy',
    ])
    expect(['/terms', '/regulamin/', '/inne'].map(pageFromPath)).toEqual(['terms', 'terms', 'home'])
  })

  it('gives documents their own head and keeps the rest of index.html', () => {
    const html = renderPageHtml(built, 'terms')
    expect(html).toContain('<title>Regulamin | Cycle Your Way</title>')
    expect(html).toContain('<link rel="canonical" href="https://www.cycleyourway.pl/terms" />')
    expect(html).not.toContain(PAGES.home.title)
    expect(html).not.toContain(PAGES.home.description)
    expect(html).toContain('src="/assets/index-abc.js"')
    expect(renderPageHtml(built, 'home')).toBe(built)
  })

  it('stops the build when a tag or an absolute asset path is missing', () => {
    expect(() => renderPageHtml(built.replace(/<title>.*<\/title>/, ''), 'terms')).toThrow('<title>')
    expect(() => renderPageHtml(built.replace('/assets/', './assets/'), 'terms')).toThrow('/assets/')
  })

  it('recognises links to a route', () => {
    expect(isRouteLink('?share=abc')).toBe(true)
    expect(isRouteLink('?ride=abc')).toBe(true)
    expect(isRouteLink('?mobile=1')).toBe(false)
  })

  it('lists only the public pages in the sitemap', () => {
    const urls = [...read('public/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])
    expect(urls).toEqual(Object.values(PAGES).map((page) => SITE_ORIGIN + page.path))
  })
})
