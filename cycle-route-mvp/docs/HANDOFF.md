# Cycle Your Way — handoff

Stan na **22.12.2026**, commit `bae6579` na `main`. Zastępuje wersję z 07.10.2026 (jest w historii gita).

Szczegóły każdej wcześniejszej zmiany, razem z tym, co faktycznie przetestowano: [`IMPLEMENTATION_PROGRESS.md`](IMPLEMENTATION_PROGRESS.md) (pakiety 1–17). Zadania: [`PLAN.md`](PLAN.md). Zasady pracy: [`AGENTS.md`](../../AGENTS.md).

## Najpilniejsze: produkcja nie działa

Sprawdzone 22.12.2026:

| Element | Stan | Skutek |
| --- | --- | --- |
| Strona `www.cycleyourway.pl` (Vercel) | działa | otwiera się normalnie |
| API `cycleyourway-api.onrender.com` (Render) | **503 „Service Suspended”** | nie wyznacza tras ani adresów |
| Baza i logowanie (Supabase) | **adres projektu nie istnieje w DNS** | nie działa logowanie, zapis, udostępnianie |

Najbardziej prawdopodobne wyjaśnienie dla Supabase: darmowy projekt został wstrzymany z powodu braku ruchu. Według [dokumentacji Supabase](https://supabase.com/docs/guides/platform/free-project-pausing) dzieje się to po tygodniu małej aktywności, a projekt da się przywrócić z panelu przez rok. Nie można jednak wykluczyć, że projekt usunięto. Przyczynę zawieszenia na Renderze widać tylko w panelu.

Naprawić może to wyłącznie właściciel (zadania 0.1 i 0.2). Do tego czasu agenci pracują na atrapach API.

## Czym jest produkt

Planer tras rowerowych z nawigacją: pętle 5–200 km i trasy A → B dopasowane do roweru, nawigacja głosowa po polsku, zapis jazdy na urządzeniu, konta z zapisanymi trasami i historią. Strona i aplikacja Android to ten sam kod React; na telefonie w przeglądarce działa ten sam układ co w aplikacji.

## Cele, w tej kolejności

1. **Strona dopracowana do perfekcji**: przede wszystkim wydajność, potem wygląd i szczegóły interfejsu.
2. **Aplikacja na iPhone'a** z tego samego kodu (Capacitor).

Wydanie w Google Play jest odłożone. Brakuje do niego: podpisywania i AAB, prawdziwego SHA-256 w `public/.well-known/assetlinks.json`, Sentry, materiałów do sklepu i testu zamkniętego.

## Punkt wyjścia: wydajność

Zmierzone na produkcji 22.12.2026 skryptem `frontend/scripts/measure-web.mjs` (telefon 390×844, procesor spowolniony 4×, sieć 1,6 Mb/s, opóźnienie 150 ms):

| | Pierwsza wizyta | Kolejna wizyta | Planer |
| --- | --- | --- | --- |
| Pierwsza treść (FCP) | 2,6 s | 0,3 s | 0,2 s |
| Największy element (LCP) | 3,3 s | 0,3 s | **5,0 s** (kafelek mapy) |
| Strona widoczna po intro | **6,3 s** | 0,2 s | — |
| Przesunięcia układu (CLS) | **0,23** | 0 | 0 |
| Blokowanie głównego wątku | 1,0 s | 0,2 s | 0,05 s |
| Pobrane dane | 510 kB | 0 kB | 1033 kB |

Kolejna wizyta i planer były mierzone w tej samej przeglądarce, więc korzystały z pamięci podręcznej.

Znane przyczyny:

- **Intro.** `LoadingScreen` trwa co najmniej 2,6 s, potem 0,45 s dokończenia i 0,72 s kurtyny, i czeka na pełne wczytanie strony. Właściciel lubi tę animację, więc skrócenie wymaga jego decyzji.
- **Główna paczka JS: 762 kB (231 kB gzip).** `App.jsx` (ok. 2400 linii) wczytuje od razu wszystkie okna, profil, zapisane trasy i planer na komputer, także osobie, która ogląda tylko stronę główną.
- **Wykres wysokości: 333 kB (99 kB gzip)** przez bibliotekę Recharts, dla jednego wykresu.
- **Brak trwałej pamięci podręcznej.** Pliki z hashem w `/assets/` mają `max-age=0, must-revalidate`.
- **Brakujący plik w `/assets/` zwraca 200 z HTML-em** zamiast 404 (reguła przekierowań w `vercel.json`), co utrudnia obsługę starych wersji po wdrożeniu.
- **Font Great Vibes** jest importowany w `main.tsx`, ale nigdzie nieużywany.

## Architektura w skrócie

```
przeglądarka / aplikacja ──► API (Render) ──► openrouteservice, Pelias, Nominatim
          │                      └──► Supabase: wspólny licznik limitów
          ├──► Supabase: logowanie, trasy, jazdy, profile (RLS)
          └──► MapTiler: kafelki
```

| Gdzie | Co |
| --- | --- |
| `frontend/src/App.jsx` | cały stan planera, okna, wejście do jazdy |
| `frontend/src/mobile/MobilePlanner.jsx` | planer na telefonie i w aplikacji: mapa + panele od dołu |
| `frontend/src/PlannerMap.jsx` | mapa planera: kadrowanie, rysowanie trasy, kropka pozycji |
| `frontend/src/RideView.jsx` | nawigacja: GPS, manewry, przeliczanie, podsumowanie |
| `frontend/src/lib/location.ts` | GPS w aplikacji i w przeglądarce |
| `frontend/src/lib/nativeAuth.ts` | logowanie Google w aplikacji przez systemową przeglądarkę |
| `frontend/src/components/ui/Sheet.jsx`, `controls.jsx` | wspólne okna i kontrolki, używaj ich zamiast nowych |
| `frontend/src/components/landing/` | strona główna |
| `backend/server.js`, `backend/lib/` | trasy, pętle, limity |
| `supabase/migrations/` | migracje, na produkcji uruchamia je właściciel |

Wdrożenia: scalenie do `main` publikuje stronę (Vercel) i API (Render). Migracje bazy uruchamia właściciel w edytorze SQL, najpierw na stagingu, **przed** scaleniem kodu, który ich wymaga.

## Pułapki, które już kosztowały czas

**Mapa (Leaflet)**
- Leaflet ignoruje `fitBounds` i `flyTo` w trakcie animacji przybliżania. Kadrowanie trasy czeka na ustabilizowanie panelu i `zoomend`.
- Na telefonie panel zasłania dół mapy. Punkt i trasę centruje się w widocznej części, przez marginesy liczone z wysokości panelu.
- Komponent `GeoJSON` nie reaguje na zmianę danych bez nowego `key`.

**Android**
- Wtyczka GPS kończy nasłuch po każdym błędzie, także po zwykłym braku sygnału. `location.ts` uruchamia go ponownie.
- Bez podanego `interval` wtyczka odświeża pozycję co tyle, ile wynosi `timeout`.
- Gradle wymaga JDK 21. Java z Android Studio na komputerze właściciela jest za nowa: ustaw `JAVA_HOME` na `%USERPROFILE%\.jdks\temurin-21.0.12.1`.
- Zrzut ekranu przez `adb exec-out` bywa czarny; działa `screencap` do pliku i `adb pull`.

**React i styl**
- Lint zabrania `setState` w efekcie. Wzorzec w repo: korekta stanu w trakcie renderu.
- `flex-1` na przycisku w kolumnie ściska jego wysokość. Na telefonie: `w-full sm:flex-1`.
- Klasa z własnym `position` w `index.css` nadpisuje klasy Tailwinda.
- Komponent JSX używany w pliku `.tsx` musi mieć opisane opcjonalne parametry (JSDoc), inaczej wywraca `npm run typecheck`.

**Windows**
- PowerShell 5.1 psuje polskie znaki i cudzysłowy w długich poleceniach. Treść commita i PR zapisuj do pliku (`git commit -F`, `gh pr create --body-file`).
- Lokalny PostgreSQL jest blokowany przez system. Testy SQL uruchamia CI (`supabase/tests/run-local.sh`).

## Wygląd: co ustalił właściciel

- Kolory zostają: wanilia `#FFF4D6`, atrament `#2A1A12`, pomarańcz `#FC6C26`; dodatki: rdza, szałwia, krem.
- Fonty: Anton (plakatowe napisy), Fraunces (nagłówki i liczby), Source Sans 3 (tekst).
- Styl strony: odważny, plakatowy. Planer: minimalistyczny, spokojny, bez nadmiaru bieli.
- Na telefonie mapa jest tłem, opcje są na dole, a szczegóły trasy dopiero po rozwinięciu.
- Odrzucone: przesuwający się pasek haseł, podpis mapy stale na wierzchu, wszystko, co na siebie nachodzi albo ucina się na jego ekranie (okno ok. 1900×815).
- Podpis źródeł mapy musi pozostać dostępny (licencje), jest pod przyciskiem „i”.
- Intro na stronie tylko przy pierwszej wizycie, w aplikacji przy każdym uruchomieniu.

## Otwarte sprawy

| Sprawa | Kto | Uwagi |
| --- | --- | --- |
| Przywrócenie Supabase i Rendera | właściciel | blokuje wszystko, co wymaga danych |
| PR #11, nowe README | właściciel | gotowe do scalenia |
| `main` nie jest chroniona | właściciel | przy kilku agentach warto włączyć wymóg PR i zielonego CI |
| B06: zgoda HeiGIT na dane lokalizacji | właściciel | gotowe pismo: `legal/HEIGIT_ZAPYTANIE_B06.md`; nie wiadomo, czy wysłane |
| Sentry | właściciel, potem agent | kod jest, brakuje `VITE_SENTRY_DSN`; dziś nie widać błędów użytkowników |
| E-maile (Resend) | właściciel | odłożone; domyślna poczta Supabase ma niski limit |
| Test nawigacji w terenie | właściciel | nigdy nie wykonany: manewry w ruchu, zjechanie z trasy, długa jazda |
| `android/settings.gradle` | właściciel | lokalna, niezatwierdzona zmiana w głównym folderze; zostawić |
