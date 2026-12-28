# iPhone: rozpoznanie (zadanie I1)

Stan kodu: `origin/main` z commitu `c91ba23`. Źródła w sieci czytane 22.12.2026. Kod czytany, na iPhonie nic nie uruchamiano. Ścieżki plików są względem `cycle-route-mvp/frontend/`.

Oznaczenie **[niepewne]** znaczy: nie potwierdziliśmy tego w źródle albo wymaga próby na telefonie.

## 1. W skrócie dla właściciela

- **Da się.** Ten sam kod, który działa na stronie i Androidzie, trafi do aplikacji na iPhone'a. Większość ekranów nie wymaga przeróbek, a do zrobienia są głównie jazda, logowanie i formalności Apple.
- **Ile kosztuje.** Obowiązkowo 99 USD rocznie za konto Apple Developer. Do tego iPhone do testów: pożyczony (0 zł) albo odnowiony iPhone 12 za ok. 1150–1300 zł. Maca nie trzeba kupować, a budowanie na GitHubie jest przy publicznym repozytorium darmowe.
- **Co najpierw.** Poprawki dla Safari na iPhonie (I2). Nie wymagają konta ani zakupów i od razu pomagają osobom, które otwierają stronę na iPhonie.
- **Kiedy płacić.** Dopiero przed zadaniem I5 (logowanie Apple) i I8 (TestFlight, czyli wersja próbna na prawdziwych telefonach). Wcześniej konto nie jest potrzebne.
- **Największa niewiadoma.** GPS, głos i kompas sprawdzi tylko przejażdżka z prawdziwym iPhone'em.
- **Decyzja techniczna przed I3.** Plan zakłada Capacitor 8 (narzędzie pakujące stronę w aplikację), a od 30.11.2026 jest wersja 9. Proponujemy przejść na nią przed założeniem projektu iOS, żeby nie robić tego dwa razy (rozdział 7).

## 2. Co musisz zrobić i kupić

| Kiedy | Co | Koszt | Rekomendacja |
|---|---|---|---|
| Do testu I2 | Dostęp do iPhone'a na godzinę | 0 zł | Pożycz od znajomego. Wystarczy Safari, niczego nie instalujemy. |
| Przed I3 | Zgoda na etap 2 i wybór wersji Capacitora | 0 zł | Capacitor 9. |
| Przed I5 | Konto [Apple Developer Program](https://developer.apple.com/programs/whats-included/) | 99 USD rocznie | Załóż je na siebie albo na firmę (niżej). Zacznij wcześniej, bo Apple weryfikuje tożsamość; czasu oczekiwania nie potwierdziliśmy. |
| Przed I6 | iPhone na stałe do testów w terenie | ok. 1150–1300 zł albo 0 zł za pożyczony | Odnowiony iPhone 12. Najstarszy sensowny to iPhone 11, bo tyle [obsługuje iOS 27](https://support.apple.com/guide/iphone/iphone-models-compatible-with-ios-27-iphe3fa5df43/ios). |
| Przed I8 | Certyfikat i klucze do podpisywania, wpisane jako sekrety w GitHubie | 0 zł | Tylko Ty je tworzysz i przechowujesz. Dostaniesz instrukcję krok po kroku. |
| Przed I9 | Skończona polityka prywatności pod publicznym adresem, konto testowe dla recenzenta, status przedsiębiorcy | 0 zł | Szkic polityki ma jeszcze puste miejsca `[[...]]`. |

**Konto na osobę czy firmę?** Przy koncie osobistym w App Store widać Twoje imię i nazwisko jako sprzedawcę. Firma potrzebuje numeru D-U-N-S (identyfikator firmy) i pokazuje swoją nazwę ([zasady zapisu](https://developer.apple.com/support/enrollment/)). Jeśli aplikacja ma zarabiać lub nie chcesz pokazywać nazwiska, wybierz firmę.

**Dane widoczne publicznie.** Unijne przepisy (DSA) wymagają deklaracji, czy jesteś przedsiębiorcą. Jeśli tak, Apple [pokaże adres, telefon i e-mail](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/) na stronie aplikacji. Sama ocena, czy nim jesteś, to pytanie do prawnika lub księgowej.

### Łączny koszt

| Pozycja | Pierwszy rok | Każdy kolejny rok |
|---|---|---|
| Konto Apple | 99 USD | 99 USD |
| Budowanie na GitHubie (repo publiczne) | 0 zł | 0 zł |
| iPhone | 0 zł (pożyczony) albo ok. 1150–1300 zł | 0 zł |
| Mac | niepotrzebny | niepotrzebny |
| **Razem** | **99 USD, ewentualnie plus telefon** | **99 USD** |

Ceny iPhone'a 12 64 GB z 22.12.2026: [Swappie 1149 zł](https://swappie.com/pl-en/iphone/iphone-12/iphone-12-64gb-black-18/), [MediaMarkt 1283 zł](https://mediamarkt.pl/pl/product/_smartphones-apple-iphone-12-5g64-gb-czarny-146530549.html). To pojedyncze oferty i będą się zmieniać. Apple podaje cenę konta w USD „lub w walucie lokalnej, gdzie dostępna”; kwoty w złotych nie znaleźliśmy. Koszty prawnika, map i serwerów nie są tu liczone.

## 3. Co w kodzie działa tylko na Androidzie

Wielkość pracy: **S** do ok. 100 linii, **M** 100–400 linii, **L** więcej niż jeden PR. To szacunki.

| Obszar | Co jest dziś | Co zrobić na iPhonie | Praca | Zadanie |
|---|---|---|---|---|
| **Kompas** | `src/RideView.jsx:519-532` odrzuca zdarzenia bez `absolute` i nigdy nie pyta o zgodę | Zgoda po dotknięciu i odczyt `webkitCompassHeading` (rozdział 4) | S | I2 |
| **Głos** | `src/lib/tts.js:4-19` używa tylko głosu przeglądarki. Pierwszy komunikat rusza z efektu (`RideView.jsx:667-700`), a nie z dotknięcia | Safari: odblokować mowę przy włączeniu głosu (`RideView.jsx:1043`). Aplikacja: wtyczka [text-to-speech](https://github.com/capacitor-community/text-to-speech), jeśli głos zawiedzie w teście | S + M | I2, I6 |
| **Niewygaszany ekran** | `src/lib/keepAwake.ts:7-43` ma wtyczkę i wersję dla przeglądarki | Wtyczka obsługuje iOS. W Safari działa [od 16.4](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/), a na stronie dodanej do ekranu początkowego [od 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/). Potrzebny test | S | I2, I6 |
| **Blokada obrotu** | Na Androidzie pilnuje jej manifest; `lockPortrait` w `keepAwake.ts:46-55` to dodatek | Ustawić orientacje w `Info.plist` | S | I3 |
| **GPS na pierwszym planie** | `src/lib/location.ts` przez `@capacitor/geolocation`. Ponawianie po błędzie (77-113) przyda się też na iOS, bo wtyczka po przekroczeniu czasu kończy śledzenie | Dodać kod błędu iOS `0008` (lokalizacja ograniczona, np. kontrola rodzicielska) do 24-28. Dziś aplikacja próbowałaby od nowa co 2 s. Opcje `interval` i `minimumUpdateInterval` (68-75) działają tylko na Androidzie | S | I6 |
| **Wyłączona lokalizacja** | `location.ts:58`: na iOS prośba o zgodę kończy się wtedy błędem, a kod (139) przechodzi na GPS przeglądarki | Rozpoznać kod `0007` i pokazać instrukcję zamiast przełączać źródło | S | I6 |
| **GPS w tle** | `src/lib/backgroundLocation.js:19-67` oczekuje wtyczki, której **nie ma w `package.json`**. W tle nie działa więc dziś ani na Androidzie, ani na iOS | Osobna decyzja. Trzeba dodać wtyczkę, tryb pracy w tle, opisy uprawnień i przekazać `course`, bo `RideView.jsx:570-578` bierze kierunek właśnie stamtąd | L | I6 |
| **Teksty o ustawieniach** | `src/components/LocationPermissionGate.tsx:84-86` i `RideView.jsx:185-196` opisują Androida | Osobne teksty dla iPhone'a | S | I6 |
| **Paski systemowe** | `src/lib/systemBars.ts:9-14`; `androidScheme` i `androidScaleType` w `capacitor.config.json` | [SystemBars obsługuje iOS](https://capacitorjs.com/docs/apis/system-bars). Sprawdzić wcięcie, dolny pasek i wpis `UIViewControllerBasedStatusBarAppearance` | S | I7 |
| **Przycisk wstecz** | `src/lib/backButton.js:9-20` i `src/App.jsx:1619-1652`, tylko Android | iPhone nie ma tego przycisku. Każdy ekran musi mieć widoczne zamknięcie; sprawdzić gest cofania | M | I7 |
| **Logowanie Google** | `src/lib/nativeAuth.ts` otwiera przeglądarkę systemową i wraca przez `com.cycleyourway.app://auth-callback`; odbiór w `src/AuthContext.tsx:77-105` | Zarejestrować ten adres w `Info.plist` (`CFBundleURLTypes`). Sprawdzić zamykanie okna przeglądarki po powrocie | S | I5 |
| **Logowanie Apple** | Brak; miejsce obok Google w `src/AuthModal.jsx:130` | Przycisk, natywne logowanie i Supabase | M | I5 |
| **Linki do aplikacji** | `src/lib/deepLinks.ts:7-28`, linki w `AndroidManifest.xml:26-46`, `public/.well-known/assetlinks.json` | Plik `apple-app-site-association`, nagłówek w `vercel.json`, Associated Domains. **Uwaga na przekierowanie, niżej** | S | I8 |
| **Zapis lokalny** | `src/lib/rideDraftStore.js` (IndexedDB) i `localStorage` | Safari [kasuje te dane po 7 dniach bez wizyty](https://webkit.org/tracking-prevention/); strona dodana do ekranu początkowego jest z tego wyłączona. W aplikacji raczej nie dotyczy **[niepewne]** | S | I2 |
| **Pobieranie GPX** | `src/exportToGpx.js:49-62`, zwykłe pobranie pliku | W aplikacji może nie zadziałać **[niepewne]**. Zapas: wtyczki `@capacitor/filesystem` i `@capacitor/share` | S–M | I7 |
| **Skrypt budowania** | `package.json:16-17`, tylko Android | Odpowiednik dla iOS i zmienne środowiska bez sekretów w repo | S | I3 |

**Przekierowanie domeny.** Apple wymaga, żeby plik `apple-app-site-association` był dostępny [bez przekierowań](https://developer.apple.com/documentation/xcode/supporting-associated-domains). Adres `cycleyourway.pl` przekierowuje dziś (308) na `www.cycleyourway.pl`. W aplikacji trzeba więc wpisać domenę `www`. Linki bez `www` otworzą aplikację dopiero po zmianie ustawień domeny, którą może zrobić tylko właściciel.

**Co jest już gotowe:** usuwanie konta w aplikacji (`src/components/ProfileModal.jsx:405-430`), wolne miejsce na wcięcie ekranu (`viewport-fit=cover`), grafiki ikon i ekranu startowego w `assets/`, a w domyślnych ustawieniach serwera adres aplikacji iOS (`backend/server.js:68-90`). Jeśli na produkcji ustawiono `ALLOWED_ORIGINS`, zastępuje ono te domyślne i trzeba tam dopisać `capacitor://localhost`. Tej wartości nie sprawdzaliśmy.

## 4. I2: opis zadania i próba na iPhonie

Kod I2 jest gotowy i sprawdzony testami, ale jeszcze nie na prawdziwym iPhonie. Dalsza część rozdziału opisuje stan sprzed zmiany. Jedna różnica: gdy Safari odrzuci prośbę o kompas z braku dotknięcia, `requestCompassPermission()` zwraca `needs-tap` i wtedy widać przycisk „Włącz kompas”.

### Próba na iPhonie w Safari

Najlepiej na dworze. Przy każdym kroku zapisz „tak” albo „nie”.

1. Otwórz stronę w Safari i wyznacz krótką trasę od miejsca, w którym stoisz. **Widać trasę na mapie.**
2. Dotknij „Jedź” i zgódź się na ruch oraz lokalizację. **Pojawia się ekran jazdy z napisem „GPS”.**
3. Stój i obracaj się z telefonem w dłoni. **Strzałka na mapie obraca się razem z Tobą.** Sprawdź też z telefonem trzymanym poziomo.
4. Wyłącz tryb cichy i dotknij przekreślonego głośnika. **Telefon mówi „Komunikaty głosowe włączone”.**
5. Przejdź kawałek trasy do pierwszego skrętu. **Kropka idzie za Tobą, a głos zapowiada skręt.**
6. Zostaw telefon na 5 minut bez dotykania. **Ekran nie gaśnie.**
7. Przejdź do innej aplikacji na minutę i wróć. **Położenie znów się zmienia, a ekran nadal nie gaśnie.** Droga z tej minuty może się nie zapisać: Safari działa tylko na wierzchu.
8. Zamknij kartę i otwórz stronę ponownie. **Widać „Jazda wstrzymana”.** Dotknij „Wznów jazdę” i przejdź kawałek. **Położenie znów się zmienia.** Może brakować ostatnich 10 sekund śladu.
9. Zakończ jazdę, zamknij całe Safari, zacznij nową jazdę i nie zgódź się na ruch. **Jazda działa, a strzałka pokazuje kierunek dopiero, gdy idziesz.**

### Opis zadania

**Cel:** jazda w Safari na iPhonie ma kompas, głos i niewygaszany ekran. Android działa jak dotąd.

### Kompas

Dwie przyczyny, że dziś nie działa:

1. Safari wysyła `deviceorientation` bez `absolute`, a `RideView.jsx:521` takie zdarzenia odrzuca.
2. Safari podaje te dane dopiero po zgodzie, o którą trzeba poprosić [po dotknięciu ekranu i przez HTTPS](https://developer.mozilla.org/en-US/docs/Web/API/DeviceOrientationEvent/requestPermission_static). W kodzie nie ma tej prośby.

Co zmienić:

1. **Nowy plik `src/lib/compass.ts`** z dwiema funkcjami:
   - `requestCompassPermission()`: gdy istnieje `DeviceOrientationEvent.requestPermission`, wywołuje ją i zwraca `granted` lub `denied`. Gdy nie istnieje, zwraca `granted`. Wyjątek oznacza `denied`.
   - `headingFromOrientation(event, screenAngle)`: zwraca kierunek 0–360 albo `null`.
     - iPhone: jeśli `webkitCompassHeading` jest liczbą nieujemną, wynik to `(webkitCompassHeading + screenAngle) % 360`. To już kierunek zgodny z zegarem, więc **bez** `360 - alpha`. [Wartość ujemna oznacza błędny odczyt](https://developer.apple.com/documentation/webkitjs/deviceorientationevent/1804777-webkitcompassheading) i daje `null`.
     - Pozostałe: dotychczasowy warunek z linii 521 i wzór z linii 524.
2. **`src/RideView.jsx:519-532`:** użyć `headingFromOrientation`. Zostają: przerwa po ruchu (`MOVEMENT_HEADING_HOLD_MS`), próg 4° i wybór zdarzenia z linii 529.
3. **Prośba o zgodę** po dotknięciu, przed pierwszym `await`:
   - Przyciski startu jazdy: `src/App.jsx:1183` (`handleStartRide`) i `1287` (`handleRideSavedRoute`).
   - Jazda otwarta z linku (`App.jsx:1484`) rusza po wczytaniu danych, bez dotknięcia. Tam potrzebny jest mały przycisk „Włącz kompas” na ekranie jazdy, widoczny tylko, gdy przeglądarka wymaga zgody, a jeszcze jej nie ma.
   - Sam `LocationPermissionGate` nie wystarczy, bo przy przyznanej lokalizacji nie czeka na dotknięcie.
4. **Odmowa nie blokuje jazdy.** Strzałka korzysta wtedy z kierunku ruchu.

`webkitCompassHeading` wskazuje północ magnetyczną, nie geograficzną. W Polsce różnica to kilka stopni, co nie przeszkadza przy ruszaniu. Dodawanie kąta ekranu trzeba sprawdzić na telefonie obróconym poziomo **[niepewne]**.

### Reszta I2

- **Głos:** w `onClick` przy `RideView.jsx:1043`, podczas włączania, od razu wypowiedzieć krótkie „Komunikaty głosowe włączone”. To odblokowuje mowę i potwierdza działanie. Czy Safari tego wymaga, rozstrzygnie próba **[niepewne]**.
- **Ekran:** sprawdzić, że nie gaśnie przez 5 minut i że blokada wraca po przejściu do innej aplikacji i z powrotem.
- **Zapis:** sprawdzić, że niedokończona jazda wraca po zamknięciu karty. Limitu 7 dni nie obejdziemy, więc ważne dane powinny trafiać na konto.

### Gotowe, gdy

- Testy jednostkowe obejmują: Android z `absolute`, iPhone z kompasem, wartość ujemną, brak danych, zgodę, odmowę i wyjątek.
- Przechodzą lint, typecheck, testy i build.
- Na prawdziwym iPhonie: pojawia się pytanie o zgodę, strzałka na postoju obraca się z telefonem, po odmowie jazda działa, głos mówi, ekran nie gaśnie.
- Na Androidzie kompas działa jak wcześniej.

Testy K2 w WebKit (PR #19) przeszły cztery główne ścieżki według informacji od Lidera. To silnik podobny do Safari, ale nie prawdziwy Safari na iPhonie: nie sprawdzi kompasu, głosu ani ekranu.

## 5. Wymagania Apple

| Temat | Wymaganie | U nas |
|---|---|---|
| **Konto** | Płatne, [99 USD rocznie](https://developer.apple.com/programs/whats-included/). Darmowe pozwala tylko na [próby na 3 urządzeniach przez 7 dni](https://developer.apple.com/support/compare-memberships/) i wymaga Xcode | Do założenia |
| **Xcode** | Dziś [Xcode 26 i SDK iOS 26](https://developer.apple.com/support/upcoming-requirements/). **Od kwietnia 2027 [SDK iOS 27](https://developer.apple.com/news/?id=k1mtkt1k)**, czyli Xcode 27 | Plan (I4) zakłada Xcode 26 |
| **Minimalny iOS** | Apple wymaga celu co najmniej [iOS 13](https://developer.apple.com/support/upcoming-requirements/). Capacitor 8 wymaga iOS 15, [Capacitor 9 iOS 16](https://capacitorjs.com/docs/updating/9-0) | Proponujemy iOS 16 |
| **Opis lokalizacji** | `NSLocationWhenInUseUsageDescription`, jasno i konkretnie. Wtyczka GPS wymaga też [`NSLocationAlwaysAndWhenInUseUsageDescription`](https://capacitorjs.com/docs/apis/geolocation), nawet bez pracy w tle | Do napisania w I3, propozycja niżej |
| **Moment pytania** | Apple zaleca pytać [tuż przed użyciem](https://developer.apple.com/documentation/corelocation/requesting-authorization-to-use-location-services), nie na starcie | Zgodne z `LocationPermissionGate` |
| **Lokalizacja w tle** | Tylko do funkcji, która jej potrzebuje ([2.5.4](https://developer.apple.com/app-store/review/guidelines/)). Apple wymienia nawigację i zapis trasy jako przykłady. Zgoda „podczas używania” [wystarcza](https://developer.apple.com/documentation/corelocation/requesting-authorization-to-use-location-services), jeśli włączono tryb w tle, a śledzenie trwa | Decyzja właściciela (I6) |
| **Logowanie** | Przy logowaniu Google trzeba dać równorzędne logowanie chroniące prywatność ([4.8](https://developer.apple.com/app-store/review/guidelines/)): tylko imię i e-mail, możliwość ukrycia e-maila, brak śledzenia do reklam | Sign in with Apple to najprostsza droga. Przepis nie wymienia go z nazwy; to, że własne logowanie e-mailem nie wystarczy, jest naszą interpretacją |
| **Bez konta** | Funkcje niezwiązane z kontem muszą działać bez logowania ([5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/)) | Sprawdzić przed I9 |
| **Usuwanie konta** | [W aplikacji, łatwe do znalezienia, pełne](https://developer.apple.com/support/offering-account-deletion-in-your-app/). Przy logowaniu Apple trzeba też unieważnić jego tokeny | Jest, brakuje unieważniania tokenów |
| **Dane o prywatności** | [Formularz o zbieranych danych](https://developer.apple.com/app-store/app-privacy-details/) i adres polityki prywatności | Lista niżej |
| **Plik prywatności** | `PrivacyInfo.xcprivacy` z powodami użycia [wybranych funkcji systemu](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api). Capacitor jest na [liście pakietów, które muszą go mieć](https://developer.apple.com/support/third-party-SDK-requirements/) i w wersji 8.5.0 go zawiera | Dodać własny w I3, sprawdzić wtyczki |
| **Nie sama strona** | Aplikacja ma dawać więcej niż opakowana strona ([4.2](https://developer.apple.com/app-store/review/guidelines/)) | Nawigacja, GPS i głos to dobre argumenty, dlatego muszą działać |
| **Recenzja** | Konto testowe i działający serwer ([2.1](https://developer.apple.com/app-store/review/guidelines/)) | Przygotować w I9 |

**Propozycja opisu lokalizacji:** „Cycle Your Way używa lokalizacji, aby pokazać Twoją pozycję na mapie, prowadzić po trasie i zapisać przejazd.” Musi zgadzać się z tym, co aplikacja naprawdę robi.

**Dane do formularza, na podstawie szkicu polityki** (`docs/legal/POLITYKA_PRYWATNOSCI_SZKIC.md`): e-mail, identyfikator konta, dane profilu, dokładna lokalizacja i ślady przejazdów, zapisane trasy i adresy oraz raporty błędów, jeśli zostaną włączone. Przed wysłaniem trzeba to porównać z faktycznym działaniem, także z danymi wysyłanymi do dostawców map i tras.

**Logowanie Google a okno aplikacji.** Google [nie pozwala](https://developers.google.com/identity/protocols/oauth2/policies) logować się w oknie osadzonym w aplikacji. Obecne rozwiązanie z przeglądarką systemową jest więc właściwe.

**Logowanie Apple a Supabase.** Wersja natywna jest wygodniejsza: wersja przez przeglądarkę wymaga [nowego klucza co 6 miesięcy](https://supabase.com/docs/guides/auth/social-login/auth-apple).

## 6. Budowanie bez Maca

Aplikację na iOS można zbudować tylko na macOS, ale może to być komputer wynajęty w chmurze.

| Możliwość | Koszt | Ograniczenia | Ocena |
|---|---|---|---|
| **GitHub Actions** | [0 USD dla repo publicznego](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Prywatne: [0,062 USD za minutę](https://docs.github.com/en/billing/reference/actions-runner-pricing) | [Do 5 zadań macOS naraz, do 6 godzin każde](https://docs.github.com/en/actions/reference/limits) | **Rekomendowane.** CI już tu jest |
| **Codemagic** | [250 minut miesięcznie za darmo, potem 0,095 USD za minutę](https://codemagic.io/pricing/) | Kolejna usługa z dostępem do kluczy | Zapas |
| **Własny Mac** | Zakup, ceny nie sprawdzano | Potrzebna konserwacja | Tylko gdyby debugowanie na telefonie utknęło |

Ionic Appflow odpada: [nie jest już sprzedawany i kończy działanie 31.12.2027](https://ionic.io/blog/important-announcement-the-future-of-ionics-commercial-products).

GitHub ma [obrazy macOS](https://github.com/actions/runner-images) z Xcode 26 (`macos-26`) i Xcode 27 (`xcode-27`). Gdyby repozytorium stało się prywatne, darmowy pakiet starczyłby na ok. 190 minut macOS miesięcznie (nasze wyliczenie: 12 USD / 0,062 USD).

| Co sprawdzimy | Symulator w chmurze | Prawdziwy iPhone |
|---|---|---|
| Czy aplikacja się buduje i uruchamia | ✓ | ✓ |
| Wygląd, wcięcie, zrzuty ekranów | ✓ | ✓ |
| Planowanie trasy i zapis | ✓ | ✓ |
| GPS w ruchu, tunel, słaby sygnał | — | ✓ |
| Kompas | — | ✓ |
| Głos przez słuchawki i przy wyciszeniu | — | ✓ |
| Zużycie baterii, zablokowany ekran | — | ✓ |

**Droga na telefon bez Maca:** GitHub buduje i podpisuje aplikację ([instrukcja](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications)), wysyła ją do Apple, a telefon pobiera ją z TestFlight. [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview) pozwala na 100 testerów wewnętrznych i 10 000 zewnętrznych, wersja działa 90 dni, a pierwsza wersja dla osób z zewnątrz przechodzi recenzję.

Repozytorium jest publiczne, więc podpisywanie może działać wyłącznie na `main` lub ręcznie, nigdy dla PR-ów z obcych kopii.

## 7. Capacitor 8 czy 9

| | Capacitor 8 (w planie) | Capacitor 9 |
|---|---|---|
| Najstarszy iPhone | iOS 15 | [iOS 16](https://capacitorjs.com/docs/updating/9-0) |
| Xcode | 26 lub nowszy | 27 lub nowszy |
| Node | 22 | 24 |
| Najstarszy Android | 7 (`minSdk 24`) | 8 (`minSdk 26`) |
| Wsparcie | [do 30.05.2027](https://capacitorjs.com/docs/main/reference/support-policy) | aktywne |
| Zgodność z wymogiem Apple od kwietnia 2027 | trzeba potwierdzić z Xcode 27 | ✓ |

**Rekomendacja: wersja 9, jako osobny PR przed I3.** Projekt iOS w wersji 9 [startuje inaczej](https://capacitorjs.com/docs/updating/9-0) niż w wersji 8, więc późniejsza zmiana oznaczałaby przeróbkę. Koszt: aktualizacja dotyka też Androida (Gradle, obsługa marginesów SystemBars, zmniejszanie kodu w wersji sklepowej), więc wymaga ponownego sprawdzenia aplikacji na Androidzie. Przestają też działać telefony z Androidem 7. Używane wtyczki społeczności mają już wydania dla wersji 9 (npm, 22.12.2026).

Jeśli aplikacja na Androida ma wyjść najpierw i nie chcemy jej ruszać, można zacząć na wersji 8 i od razu budować w Xcode 27.

## 8. Ryzyka

| Ryzyko | Skutek | Co robimy |
|---|---|---|
| GPS, głos lub kompas zachowają się inaczej na telefonie | Jazda zawodna w terenie | iPhone przed I6 i lista `TEST_W_TERENIE.md` |
| Nawigacja staje po zablokowaniu ekranu | Użytkownik gubi trasę | W pierwszej wersji ekran zostaje włączony i mówimy o tym wprost. Praca w tle to osobna decyzja |
| Zmiana wymagań w kwietniu 2027 | Nie wyślemy nowej wersji | Od razu Xcode 27 |
| Odrzucenie przez Apple | Opóźnienie | Logowanie Apple, działająca jazda, konto testowe i zgodny formularz prywatności |
| Weryfikacja konta trwa długo | Stoją I5 i I8 | Złożyć wniosek na początku etapu 2 |
| Wyciek kluczy z publicznego repo | Ktoś podpisze aplikację jako Ty | Sekrety w GitHubie, podpisywanie tylko z `main` |
| Bez Maca trudniej szukać błędów | Każda próba trwa dłużej | Logi i zrzuty z CI; Mac dopiero w ostateczności |

## 9. Kolejność prac

Kolejność z planu jest dobra. Proponujemy trzy zmiany: aktualizację Capacitora przed I3, I4 zaraz po szkielecie projektu i wcześniejsze podpisywanie, bo bez TestFlight nie da się sprawdzić jazdy na telefonie.

| Kolejność | Zadanie | Zakres | Praca | Czego potrzeba od właściciela |
|---|---|---|---|---|
| 1 | **I2** Safari | Rozdział 4 | S | iPhone na godzinę |
| – | **Decyzja o etapie 2** | | | Zgoda i wybór wersji Capacitora |
| 2 | **I3a** Capacitor 9 | Osobny PR, ponowny test Androida | M | Sprawdzenie na Androidzie |
| 3 | **I3** Projekt iOS | Ikony, ekran startowy, opisy uprawnień, orientacje, plik prywatności, skrypt | M | – |
| 4 | **I4** Budowanie w CI | Symulator, bez podpisu, zrzuty ekranów | M | – |
| 5 | **I8a** Podpisywanie i TestFlight wewnętrzny | Konto, klucze, wysyłka | M | Konto Apple i sekrety |
| 6 | **I5** Logowanie | Google, Apple, usuwanie tokenów | M | Ustawienia Apple i Supabase |
| 7 | **I6** Jazda | GPS, głos, kompas, ekran, teksty | M, z pracą w tle L | iPhone i przejazdy próbne |
| 8 | **I7** Wygląd | Wcięcie, gesty, klawiatura, GPX | M | – |
| 9 | **I8b** TestFlight zewnętrzny i linki | Domena `www`, pierwsi testerzy | S | Zaproszenie testerów |
| 10 | **I9** App Store | Opis, zrzuty, prywatność, konto testowe | M | Polityka prywatności, status przedsiębiorcy |

Po I4 można równolegle robić I7 i części I5 oraz I6 niewymagające telefonu.

## 10. Czego nie potwierdziliśmy

- Zachowania na prawdziwym iPhonie: kompasu, głosu, GPS, pobierania GPX i niewygaszanego ekranu.
- Ceny konta Apple w złotych i czasu jego weryfikacji.
- Czy projekt iOS da się założyć poleceniem Capacitora na Windowsie. Jeśli nie, zrobi to zadanie w chmurze.
- Czy Capacitor 8 działa bez uwag z Xcode 27.
- Ustawień produkcyjnych: `ALLOWED_ORIGINS` i adresów powrotu w Supabase. Nie zaglądaliśmy do kont.
- Czy recenzent Apple uzna samo logowanie e-mailem za wystarczające obok Google. Zakładamy, że nie.
- Limity TestFlight i zasady DSA czytaliśmy przez narzędzie streszczające strony. Przed I8 i I9 warto przeczytać oryginał.
