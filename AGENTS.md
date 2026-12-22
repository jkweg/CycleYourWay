# Cycle Your Way — zasady dla agentów

Obowiązują każdego agenta pracującego w tym repozytorium, niezależnie od narzędzia i modelu.

Zanim zaczniesz: przeczytaj [`HANDOFF.md`](cycle-route-mvp/docs/HANDOFF.md) (stan projektu), znajdź swoje zadanie w [`PLAN.md`](cycle-route-mvp/docs/PLAN.md) i instrukcję swojej roli w [`docs/agents/`](cycle-route-mvp/docs/agents/README.md).

## Czego nie wolno

Agenci mogą tu działać bez pytania o zgodę na każdy krok, więc te granice są jedynym zabezpieczeniem.

- Nie scalaj do `main` i nie wysyłaj na `main`. Scalenie od razu wdraża stronę i API. Scala tylko właściciel.
- Nie dotykaj produkcyjnej bazy ani kont: Supabase, Render, Vercel, Google, Apple, OpenBot. Jeśli zadanie tego wymaga, opisz właścicielowi kroki i poczekaj.
- Nie czytaj, nie wypisuj i nie wysyłaj sekretów: `.env.staging.local`, kluczy `service_role`, haseł, kluczy podpisywania, tokenów. Pliki `.env*.local` w katalogu frontendu mogą zostać użyte przez build, ale ich treść nie trafia do rozmów, commitów ani logów.
- Nie używaj prawdziwych kluczy dostawców w testach. Testy działają na atrapach.
- Nie rób `git reset --hard`, `git push --force` ani nie usuwaj cudzych gałęzi, folderów i zmian.
- Nie publikuj zrzutów ani danych z prawdziwą lokalizacją właściciela. Repozytorium jest publiczne; do przykładów służy Zakopane.

## Jak pracujemy

1. Jedno zadanie z planu, jedna gałąź od świeżego `origin/main`: `web/W2-podzial-paczki`, `ui/U2-planer-desktop`, `ios/I3-projekt`.
2. Pracujesz we własnym folderze (git worktree). Nie zmieniasz plików w folderach innych agentów.
3. Małe PR-y. Jeśli zmiana przekracza ok. 400 linii kodu, podziel ją.
4. Przed wysłaniem uruchom te same kroki co CI (niżej). PR ma opis: co, dlaczego, jak sprawdzone, czego nie sprawdzono. Zmiana wyglądu ma zrzuty: telefon i komputer.
5. Rola Kontrola sprawdza PR. Właściciel scala.
6. Po scaleniu zaktualizuj status w `PLAN.md`, a przy większej zmianie dopisz pakiet do `IMPLEMENTATION_PROGRESS.md`.

Pisz tylko o tym, co naprawdę uruchomiłeś. „Nie sprawdziłem” jest w porządku, zgadywanie nie.

## Repozytorium

```
cycle-route-mvp/
  frontend/   React 19 + Vite + Tailwind; ten sam kod to strona i aplikacja (Capacitor 8, android/)
  backend/    Node 22 + Express: trasy, pętle, adresy, limity
  supabase/   schema.sql, migracje, testy RLS
  docs/       HANDOFF, PLAN, postęp prac, wdrożenie, role agentów
```

## Polecenia

Frontend (`cycle-route-mvp/frontend`), wszystkie cztery muszą przejść:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Backend (`cycle-route-mvp/backend`): `npm test`.

Pomiar wydajności strony (ok. 50 s): `node scripts/measure-web.mjs [adres]` w katalogu frontendu.

- `npx tsc -p .` nic nie sprawdza. Typy sprawdza wyłącznie `npm run typecheck`, tak jak CI.
- Nie uruchamiaj Prettiera z domyślną konfiguracją: przepisuje pliki na inny styl. Styl repo: bez średników, pojedyncze cudzysłowy, do 120 znaków w linii.
- Teksty w interfejsie są po polsku. Commity po angielsku, w trybie rozkazującym.

## Język

Z właścicielem rozmawiaj po polsku, prosto i konkretnie: co zrobione, co widać, czego potrzebujesz.
