# Cycle Your Way — handoff

Stan na **28.12.2026**: na `main` jest PR #41, a PR #28 i #42-#46 (etap 3) są sprawdzone i czekają na scalenie; co zmieniają, opisuje `PLAN.md`. Czyli `main` jest z nowym wyglądem strony głównej, planera i okien (U11-U13) oraz poprawkami z PR #27, #29, #30 i #32. Pomiary niżej są z produkcji z 22.12.2026, sprzed tych zmian; porównanie przed i po na komputerze testowym jest w opisie PR #41. Zastępuje wersję z 07.10.2026 (jest w historii gita).

Szczegóły każdej wcześniejszej zmiany, razem z tym, co faktycznie przetestowano: [`IMPLEMENTATION_PROGRESS.md`](IMPLEMENTATION_PROGRESS.md) (pakiety 1–17). Zadania: [`PLAN.md`](PLAN.md). Zasady pracy: [`AGENTS.md`](../../AGENTS.md).

## Produkcja działa

Przy sprawdzeniu 22.12.2026 API na Renderze było zawieszone, a adres projektu Supabase nie istniał w DNS. Właściciel przywrócił obie usługi tego samego dnia. Sprawdzone po przywróceniu:

| Element | Stan |
| --- | --- |
| Strona `www.cycleyourway.pl` (Vercel) | działa |
| API `cycleyourway-api.onrender.com` (Render) | działa: jedna trasa A → B (382 ms) i jedna pętla (570 ms) z Zakopanego |
| Baza i logowanie (Supabase) | adres odpowiada; logowania, zapisu i udostępniania jeszcze nie sprawdzono |

Baza zostaje na darmowym planie (decyzja właściciela). Według [dokumentacji Supabase](https://supabase.com/docs/guides/platform/free-project-pausing) taki projekt może zostać wstrzymany po tygodniu małej aktywności. Kontrola sprawdza produkcję codziennie o 9:00. Przyczyna zawieszenia na Renderze nie jest znana.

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
- **Wykres wysokości: 333 kB (99 kB gzip)** przez bibliotekę Recharts, dla jednego wykresu. Zastąpiony własnym wykresem w PR #27, bez nowego pomiaru na produkcji.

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
| `frontend/src/components/landing/` | strona główna: `Zjazd.jsx` (całość), `Sections.jsx`, `scene.js` (ruch przy przewijaniu), `jump.js` (skoki z paska), `text.js` (teksty), `zjazd.css` |
| `frontend/index.html`, `frontend/src/lib/nativeStart.ts` | start: ekran startowy Androida i komunikat, gdy aplikacja się nie wczyta |
| `backend/server.js`, `backend/lib/` | trasy, pętle, limity |
| `supabase/migrations/` | migracje, na produkcji uruchamia je właściciel |

Wdrożenia: scalenie do `main` publikuje stronę (Vercel) i API (Render). Migracje bazy uruchamia właściciel w edytorze SQL, najpierw na stagingu, **przed** scaleniem kodu, który ich wymaga.

## Pułapki, które już kosztowały czas

**Mapa (Leaflet)**
- Leaflet ignoruje `fitBounds` i `flyTo` w trakcie animacji przybliżania. Kadrowanie trasy czeka na ustabilizowanie panelu i `zoomend`.
- Na telefonie panel zasłania dół mapy. Punkt i trasę centruje się w widocznej części, przez marginesy liczone z wysokości panelu.
- Komponent `GeoJSON` nie reaguje na zmianę danych bez nowego `key`.
- Linia trasy ma dwie wersje: uproszczoną w `geometry.coordinates` i pełną w `properties.cyw_full_coordinates`. Do rysowania, wykresu, nawigacji i GPX bierz pełną przez `getLineCoordinates`; trasy zapisane od 31.07.2026 mają w `geometry` linię ściętą nawet o 14 m.

**Android**
- Wtyczka GPS kończy nasłuch po każdym błędzie, także po zwykłym braku sygnału. `location.ts` uruchamia go ponownie.
- Bez podanego `interval` wtyczka odświeża pozycję co tyle, ile wynosi `timeout`.
- Gradle wymaga JDK 21. Java z Android Studio na komputerze właściciela jest za nowa: ustaw `JAVA_HOME` na `%USERPROFILE%\.jdks\temurin-21.0.12.1`.
- Zrzut ekranu przez `adb exec-out` bywa czarny; działa `screencap` do pliku i `adb pull`.
- `SplashScreen.hide()` wywołane z JS działa na wątku w tle i rzadko zamykało aplikację przy starcie. Używaj wtyczki `StartScreen` (`StartScreenPlugin.java`).

**React i styl**
- Lint zabrania `setState` w efekcie. Wzorzec w repo: korekta stanu w trakcie renderu.
- `flex-1` na przycisku w kolumnie ściska jego wysokość. Na telefonie: `w-full sm:flex-1`.
- Klasa z własnym `position` w `index.css` nadpisuje klasy Tailwinda.
- Komponent JSX używany w pliku `.tsx` musi mieć opisane opcjonalne parametry (JSDoc), inaczej wywraca `npm run typecheck`.

**Windows**
- PowerShell 5.1 psuje polskie znaki i cudzysłowy w długich poleceniach. Treść commita i PR zapisuj do pliku (`git commit -F`, `gh pr create --body-file`).
- Lokalny PostgreSQL jest blokowany przez system. Testy SQL uruchamia CI (`supabase/tests/run-local.sh`).
- Lokalny WebKit też jest blokowany przez system (błąd 4551). Po K2 lokalnie uruchamia się tylko Chromium: `npm run test:e2e -- --project=chromium-telefon --project=chromium-komputer`. WebKit sprawdza CI.

## Wygląd: co ustalił właściciel

- Od 27.12.2026 obowiązuje nowa paleta, wybrana przez właściciela: mech `#606c38`, atrament `#283618`, krem `#fefae0`, ochra `#dda15e`, rdza `#bc6c25`, wino `#731414`, jezioro `#119da4`, niebo `#7ecefd`. Dodatki: mak `#ee5a36`, liść `#b5cf6b`, róż `#f6b8b0`.
- Fonty: Anton (napisy i liczby), Source Sans 3 (tekst). Fraunces usunięty.
- Strona główna: malowana historia „Zjazd” sterowana przewijaniem (U11). Planer: ten sam styl, ale spokojny, bez zmian w działaniu (U12). Okna: spójne z planerem (U13).
- „Wyloguj” i adres e-mail są tylko w oknie konta, nie w pasku strony głównej.
- Na telefonie mapa jest tłem, opcje są na dole, a szczegóły trasy dopiero po rozwinięciu.
- Odrzucone: przesuwający się pasek haseł, podpis mapy stale na wierzchu, wszystko, co na siebie nachodzi albo ucina się na jego ekranie (okno ok. 1900×815).
- Podpis źródeł mapy musi pozostać dostępny (licencje), jest pod przyciskiem „i”.
- Intro na stronie tylko przy pierwszej wizycie, w aplikacji przy każdym uruchomieniu. Na stronie wygląda jak początek strony głównej, z malowanym rowerzystą i krzakami (U17).

## Otwarte sprawy

| Sprawa | Kto | Uwagi |
| --- | --- | --- |
| Konto na produkcji: logowanie, zapis, udostępnianie | właściciel | według listy od Kontroli (0.3) |
| Kopia bazy i przyczyna zawieszenia Rendera | właściciel | do potwierdzenia |
| B06: zgoda HeiGIT na dane lokalizacji | właściciel | gotowe pismo: `legal/HEIGIT_ZAPYTANIE_B06.md`; nie wiadomo, czy wysłane |
| Sentry | właściciel, potem agent | kod jest, brakuje `VITE_SENTRY_DSN`; dziś nie widać błędów użytkowników |
| E-maile (Resend) | właściciel | odłożone; domyślna poczta Supabase ma niski limit |
| Test nawigacji w terenie | właściciel | nigdy nie wykonany: manewry w ruchu, zjechanie z trasy, długa jazda |
| Nowy wygląd na prawdziwym telefonie i w Safari | właściciel | sprawdzony tylko w przeglądarkach testowych i emulatorze z Androidem 17; na starszych Androidach przy starcie mogą mignąć jasne paski |
| `android/settings.gradle` | właściciel | lokalna, niezatwierdzona zmiana w głównym folderze; zostawić |
