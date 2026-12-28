# Plan

Jedyna lista zadań projektu. Kolejność w etapie to priorytet. Statusy: `do zrobienia`, `w toku`, `PR`, `gotowe`, `czeka na właściciela`.

Lider prowadzi ten plik. Pozostali zmieniają tylko status swojego zadania. Nowe pomysły trafiają na koniec, do „Poczekalni”.

## Etap 0. Przywrócić produkcję

| Nr | Zadanie | Kto | Status |
| --- | --- | --- | --- |
| 0.1 | Supabase: sprawdzić w panelu, czy projekt jest wstrzymany, i go przywrócić. Od razu po przywróceniu pobrać kopię bazy. Jeśli projektu nie ma na liście, zatrzymać się i zgłosić to Liderowi. | właściciel | gotowe 22.12.2026; kopia bazy niepotwierdzona |
| 0.2 | Render: wznowić usługę API i sprawdzić, dlaczego została zawieszona. | właściciel | gotowe 22.12.2026; przyczyna zawieszenia nieznana |
| 0.3 | Po 0.1 i 0.2 sprawdzić na produkcji: `/api/health`, trasę A → B, pętlę. Logowanie, zapis i udostępnienie sprawdza właściciel na swoim koncie według listy od Kontroli. | Kontrola | API, trasa i pętla działają (22.12.2026); konto sprawdza właściciel |
| 0.4 | Włączyć ochronę `main`: wymagany PR i zielone CI. | właściciel | gotowe 22.12.2026 |
| 0.5 | Zdecydować, jak uniknąć powtórki: płatny plan Supabase (nie jest wstrzymywany) albo świadoma zgoda na wstrzymywanie. Niezależnie od decyzji Kontrola sprawdza produkcję raz dziennie. | właściciel | gotowe: na razie darmowy plan, codzienne sprawdzanie o 9:00 |

## Etap 1. Strona

### Kiedy etap jest skończony

Mierzone tym samym skryptem (`frontend/scripts/measure-web.mjs`), na produkcji:

| | Dziś | Cel |
| --- | --- | --- |
| Pierwsza wizyta: strona widoczna | 6,3 s | poniżej 3 s |
| Pierwsza wizyta: LCP | 3,3 s | poniżej 2,5 s |
| Pierwsza wizyta: CLS | 0,23 | poniżej 0,1 |
| Planer: mapa widoczna (LCP) | 5,0 s | poniżej 3 s |
| Główna paczka JS (gzip) | 231 kB | poniżej 130 kB |

Do tego: testy głównych ścieżek w Chromium i WebKit przechodzą w CI, w PLAN nie ma otwartych zadań W i U, a właściciel zaakceptował wygląd na swoim komputerze i telefonie.

### Wydajność (rola: Wydajność)

| Nr | Zadanie i warunek ukończenia | Status |
| --- | --- | --- |
| W1 | **Pamięć podręczna.** W `vercel.json`: pliki `/assets/*` z `public, max-age=31536000, immutable`, a brakujący plik w `/assets/` zwraca 404 zamiast HTML-a. Sprawdzić `curl -I` na podglądzie Vercela oraz że `/privacy` i `/terms` nadal działają. | gotowe 22.12.2026 |
| W2 | **Podział `App.jsx` i głównej paczki.** Okna (profil, logowanie, zapisane trasy, zapis, QR, dokumenty), planer na komputer i Sentry wczytywane dopiero, gdy są potrzebne. Najpierw osobny PR z samym przeniesieniem kodu, bez zmiany działania. Cel: poniżej 130 kB gzip. | część 1 gotowa 22.12.2026; część 2 do zrobienia |
| W3 | **Skakanie układu.** Znaleźć, co przesuwa się przy pierwszej wizycie (podejrzani: wczytanie fontów i litery w hero), i naprawić. Cel: CLS poniżej 0,1. | gotowe 22.12.2026 |
| W4 | **Intro.** Przygotować wersję ok. 1,2 s, która nie czeka na pełne wczytanie strony, i pokazać właścicielowi obie na podglądzie. Wdrożyć dopiero po jego decyzji. | do zrobienia |
| W5 | **Wykres wysokości.** Zastąpić Recharts własnym wykresem SVG o tym samym wyglądzie i zachowaniu (wskazanie punktu, opisy osi). Cel: poniżej 15 kB gzip. | gotowe 27.12.2026 (PR #27) |
| W6 | **Fonty.** Usunąć nieużywany Great Vibes, wczytywać tylko potrzebne odmiany i zestawy znaków (`latin`, `latin-ext`), wstępnie ładować te z pierwszego ekranu. | gotowe 22.12.2026 |
| W7 | **Szybsza mapa.** Wcześniejsze połączenie z MapTilerem i wczytanie kodu planera, zanim użytkownik kliknie (np. gdy strona główna jest bezczynna). Cel: poniżej 3 s. | do zrobienia |
| W8 | **Strażnik rozmiaru.** Krok w CI, który nie przepuszcza PR, gdy główna paczka przekroczy ustalony limit. | do zrobienia |
| W9 | **API.** Po etapie 0 zmierzyć czas wyznaczenia trasy i pętli, także po dłuższej bezczynności serwera. Zaproponować poprawki z liczbami. | do zrobienia |
| W10 | **Wyjątek mapy przy szybkim „Jedź”.** Na telefonie kliknięcie „Jedź” w trakcie przybliżania mapy sporadycznie wywołuje błąd Leaflet `_leaflet_pos` (`PlannerMap.jsx`), choć jazda trwa dalej. Znalezione przy K1. Warunek: test, który wywołuje ten błąd przed poprawką i przechodzi po niej. Zrobić po W2. | gotowe 27.12.2026 (PR #32) |
| W11 | **Ślad jazdy ginie przy dwóch kartach.** Gdy w drugiej karcie wisi „Jazda wstrzymana”, co 10 s nadpisuje ona nowszy ślad z karty, w której trwa jazda (`App.jsx`, `RideView.jsx`, `lib/rideDraftStore.js`). Dotyczy też obecnej produkcji. Warunek: wstrzymana kopia nigdy nie nadpisuje nowszego śladu, jest na to test. Zrobić przed W2. | scalone 22.12.2026, poprawki w W16 |
| W12 | **Późniejszy start service workera.** Po W1 pierwsza wizyta pobiera w tle ok. 180 kB więcej. Zacząć to pobieranie dopiero po intro i zmierzyć przed i po. Przy okazji: po pierwszej wizycie fonty nie trafiają do pamięci service workera, dopiero po drugiej. Mają tam być od razu, bez podwójnego pobierania. Stroną startową offline ma być tylko strona główna: dziś zapisuje się każda otwarta strona, także `/privacy` i `/terms`, które po U6 mają własny HTML. | do zrobienia |
| W13 | **Supabase bez zbędnych części.** Główna paczka zawiera nieużywane moduły Supabase (realtime, storage, functions); szacowany zysk ok. 20 kB gzip. Zmiana dotyczy `supabaseClient.ts`, czyli logowania, więc osobny PR po części 2 zadania W2 i dokładne sprawdzenie logowania, zapisu, udostępniania i odzyskiwania hasła. | do zrobienia |
| W14 | **Lżejsze zgłaszanie błędów.** `lib/monitoring.ts` pobiera całe Sentry (ok. 156 kB gzip) przy każdym błędzie, nawet gdy zgłaszanie jest wyłączone. Bez ustawionego adresu nie pobierać nic, a z nim tylko potrzebne funkcje (szacunek: 29 kB) i po wczytaniu strony. Włączenie zgłaszania na produkcji to osobna decyzja właściciela. | do zrobienia |
| W15 | **Niestabilne testy jazdy w WebKit.** Po połączeniu W11 i K2 testy `e2e/ride-tabs.spec.ts` w WebKit raz przechodzą, raz nie: brakuje jednego, najnowszego punktu śladu. Ustalić, czy winny jest test, czy aplikacja, i naprawić bez osłabiania testu. Warunek: 20 powtórzeń każdego testu w WebKit bez błędu. Blokuje scalanie kolejnych PR-ów. | gotowe 27.12.2026 (PR #29). Winna była aplikacja: punkt GPS tuż po „Wznów” przepadał |
| W16 | **Poprawki po W11.** (1) Gdy przeglądarka wyczyści dane w trakcie jazdy, „Zakończ” gubi ślad, który wciąż jest w pamięci. (2) Gdy baza przeglądarki nie odpowiada, „Zakończ” i „Wznów” nic nie robią. (3) Przerwa po zamknięciu karty dolicza się do czasu jazdy. Warunek: na każdy punkt test, który nie przechodzi przed poprawką. | gotowe 27.12.2026 (PR #30); drobne resztki w W18 |
| W17 | **Kadr mapy po otwarciu linku.** Na komputerze otwarcie `?share=` czasem ustawia mapę tak, że koniec trasy jest poza ekranem (6 na 20 otwarć, na telefonie 0 na 20). Błąd starszy niż W2. Przypuszczalna przyczyna (z czytania kodu, do potwierdzenia): pasek szczegółów zmniejsza mapę już po dopasowaniu trasy, a Leaflet nie dostaje `invalidateSize`. Warunek: 20 otwarć z rzędu z całą trasą na ekranie i test. Robi Interfejs po U8. Wynik PR #45: cała trasa w 20 na 20 otwarć na telefonie i komputerze; mapa rysuje pełną linię także dla tras zapisanych ze starym uproszczeniem 14 m. | PR #45, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| W18 | **Resztki po W16 (drobne).** (1) Zapis jazdy, który trwa ponad 2 s, pokazuje fałszywy błąd, choć ślad się zapisuje. (2) Jazda rozpoczęta przed aktualizacją z PR #30, z przerwami w GPS dłuższymi niż 30 s i z pauzą, może po wznowieniu pokazać za krótki czas; ślad jest cały. Takie szkice znikają same po 30 dniach, więc tego punktu nie naprawiamy. (3) Polityka prywatności nie wspomina o znaczniku zakończonej jazdy na urządzeniu (losowy numer i czas, bez śladu). Warunek: test na punkt 1, zdanie w polityce na punkt 3. | do zrobienia |
| W19 | **Nowa strona główna na komputerze: LCP.** Przy pierwszej wizycie z intro LCP wzrosło z 2,7-2,8 s do 3,3-4,3 s (1900×815, pomiar Wydajności; Kontrola: 2,4-2,6 s do 4,5-5,1 s). Na telefonie spadło z 3,7-3,9 s do 3,3-3,5 s. Przeglądarka raz zgłasza napis, a raz dużą łąkę, dlatego wyniki się różnią: najpierw ustalić dlaczego i mierzyć wspólnym sposobem. Stronę zasłania wtedy intro, dlatego Lider przyjął U11 mimo przekroczenia. Przy okazji: blokowanie głównego wątku na telefonie wzrosło z 1,2-1,4 s do 1,5-1,7 s. Robić razem z częścią 2 zadania W2. Cel: LCP poniżej 2,5 s w 1900×815, 1440×900 i na telefonie. Wynik PR #42 (28.12.2026, pierwsza wizyta, symulacja): cały pierwszy widok 5,04 → 3,77 s (1900×815), 4,97 → 3,77 s (1440×900), 4,14 → 3,39 s (telefon), dane mniejsze o 146 kB. Cel 2,5 s nieosiągnięty: pierwszy napis intro pojawia się dopiero po 2,3-2,4 s, bo czeka na główny kod. Próba z podziałem `App.jsx` dała kolejne 0,2-0,3 s, więc reszta należy do części 2 zadania W2 i do W4. LCP przy tym intro jest niestabilne (Chrome zgłasza raz tytuł, raz obraz); porównywać „cały widok” z `measure-web.mjs`. | PR #42, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| W20 | **Linia trasy ścina zakręty na mapie.** Backend upraszcza linię do rysowania z tolerancją 14 m (`backend/lib/geoSimplify.js`), więc po przybliżeniu trasa idzie przez budynki zamiast ulicami (sprawdzone na produkcji 27.12.2026, Zakopane, trasa 0,4 km). Błąd starszy niż nowy wygląd. Nawigacja i GPX biorą pełną linię, więc ich to nie dotyczy; wykres wysokości w planerze liczy się z uproszczonej. Zmniejszyć tolerancję (propozycja: 3 m) i sprawdzić pętlę 200 km: płynność mapy i rozmiar odpowiedzi. Wykres liczyć z pełnej linii. Warunek: krótka trasa w mieście leży na ulicach, test na największe odchylenie linii. Zmienia backend, więc po scaleniu wdroży się też Render. Wynik PR #43: tolerancja 2 m, koszt uproszczenia ograniczony także dla bardzo gęstych tras, wykres z pełnej linii w równych odstępach. | PR #43, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| W21 | **Znacznik na mapie przy wskazaniu na wykresie wysokości.** Wskazanie miejsca na wykresie nie pokazuje go na mapie (zauważone przez Kontrolę 28.12.2026, tak samo na `main`). Najpierw ustalić, czy to miało działać; jeśli tak, naprawić z testem. Przy okazji: przy szerokości 768 px znacznik startu może trafić pod przyciski przybliżania. | do zrobienia |
| W22 | **Trafne podpowiedzi miejsc.** Prośba właściciela z 28.12.2026. Na produkcji „Kraków” daje punkt ok. 4 km od Rynku (środek granic miasta), a „Tarnów” najpierw powiat tarnowski; „kraków rynek” nie daje nic. Własna lista polskich miejscowości z punktem centrum w backendzie, ulice i adresy dalej z ORS, własna kolejność, bez powiatów i obszarów, odporność na brak polskich znaków i jedną literówkę. Enter daje to samo co pierwsza podpowiedź. Warunek: co najmniej 40 zapytań testowych z właściwym wynikiem na pierwszym miejscu; Kraków, Tarnów, Zakopane i Nowy Sącz najwyżej 500 m od centrum. Wynik PR #46: Kraków 36 m, Tarnów 45 m, Zakopane 116 m, Nowy Sącz 49 m od centrum; lista 122 014 miejsc z OpenStreetMap (ODbL). Zmienia backend; pamięć na Renderze niesprawdzona. Gdy oba źródła adresów milczą, pełne szukanie trwa ok. 11 s. | PR #46, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| W23 | **Warianty tras pod rowerzystów.** Prośba właściciela z 28.12.2026. Warianty mają się różnić sensem: najwięcej dróg rowerowych i oznakowanych szlaków, najszybsza, najspokojniejsza, z widocznym udziałem dróg rowerowych. Dziś warianty to tylko inne przebiegi z ORS, a w próbie Rynek Główny - Plac Centralny w Krakowie domyślny profil dał jedną trasę. Część 1: porównanie na co najmniej 10 trasach (Kraków, Zakopane, inne miasta i teren) ORS i silnika BRouter uruchomionego lokalnie, tą samą miarą z danych OpenStreetMap: drogi rowerowe, szlaki, drogi główne, czas liczenia, pamięć. Część 2: wdrożenie wybranego rozwiązania i opisy wariantów. Własny serwer BRouter na produkcji wymaga zgody właściciela (koszt, konto). Mapa popularności Stravy odpada bez osobnej umowy. Wynik części 1 (12 tras): dziś jeden wariant w 10 z 12 tras; BRouter dał trzy różne warianty w 12, ORS z trzema profilami w 9. Drogi rowerowe w najbardziej rowerowym wariancie w Krakowie: dziś 66%, ORS z trzema profilami 67%, BRouter 79%; poza Krakowem różnica mała. BRouter na komputerze testowym zajmował do 365 MB pamięci i liczył trzy trasy w 1,8-3,4 s (mediana), najdłużej 10 s; na Renderze niesprawdzony. ORS z trzema profilami zużywa trzy razy więcej zapytań. Rekomendacja: własny BRouter z ORS jako zapasem, najpierw próba szybkości na docelowym serwerze. | część 1 gotowa, część 2 czeka na decyzję właściciela |
| W24 | **Trasa Kraków - Tarnów zwraca błąd 500.** Na produkcji style `road` i `mtb` z wariantami nie wyznaczają trasy długości ok. 93-96 km (zauważone 28.12.2026); bez wariantów `road` działa, `mtb` dalej nie. Przyczyna nieznana; ORS liczy warianty tylko do 100 km. Ustalić przyczynę, ponowić zapytanie bez wariantów, a gdy i to zawiedzie, pokazać zrozumiały komunikat. Warunek: test na atrapie z błędem ORS dla wariantów. | do zrobienia |
| W25 | **Spóźniony wynik szukania adresu.** Wynik, który przyjdzie po zmianie tekstu w polu, może ten tekst nadpisać (`App.jsx`, zgłoszone przez Wydajność przy PR #46). Na komputerze kliknięcie „Szukaj” przy punkcie pośrednim nie pokazuje postępu. Warunek: test ze spóźnioną odpowiedzią. | do zrobienia |

### Wygląd i interfejs (rola: Interfejs)

| Nr | Zadanie i warunek ukończenia | Status |
| --- | --- | --- |
| U1 | **Gdy coś nie działa.** Produkcja jest teraz idealnym poligonem: przejść wszystkie ścieżki bez API i bazy, a potem dać każdej czytelny komunikat, możliwość ponowienia i brak wiecznego ładowania. | gotowe 22.12.2026 |
| U2 | **Planer na komputer.** Doprowadzić panel boczny, formularz i pasek szczegółów do poziomu wersji mobilnej, na wspólnych kontrolkach. Ma zostać spokojny i minimalistyczny. Właściciel (22.12.2026): wygląd jest dobry, można dodać niewiele odważniejszych akcentów. Zacząć po W2, bo dotyka tych samych plików. | gotowe w U12 |
| U3 | **Drobiazgi widoczne na ekranach.** Strzałka „↗” wyświetla się na części telefonów jako niebieska emotikona; podwójny tytuł „Profil wysokości / Profil wysokościowy”; ucięte opisy osi wykresu; standardowa niebieska pinezka zamiast znacznika marki; różne nazwy tego samego („wznios”, „podjazdy”, „w górę”). | do zrobienia |
| U4 | **Tablet i nietypowe okna.** 768–1024 px, telefon poziomo, niskie okna na komputerze. Nic nie nachodzi i nic się nie ucina. Także telefon 320 px: nazwa w pasku strony jest tam ucięta („CYCLE YOU…”, `Navbar.jsx`). | do zrobienia |
| U5 | **Dostępność.** Pełna obsługa klawiaturą (także podpowiedzi adresów), widoczny fokus, kontrast tekstu co najmniej 4,5:1, działający tryb ograniczonego ruchu. Po U11 sprawdzić też fokus w przyklejonej stopce strony głównej: w sztucznym teście dało się go zasłonić. | do zrobienia |
| U6 | **Udostępnianie i wyszukiwarki.** Obrazek i opis przy wklejaniu linku, adres kanoniczny, `sitemap.xml`, sensowne tytuły podstron. | gotowe 22.12.2026 |
| U7 | **Strona główna.** Ostatni szlif hero i opowieści przewijaniem na telefonie i na oknie 1900×815, na zrzutach do akceptacji właściciela. | scalone 22.12.2026 (PR #26); sprawdzone przez Kontrolę po scaleniu, bez pilnych uwag; propozycje A i B wchodzą w U10 |
| U8 | **Awarie, część 2 (`App.jsx`).** Czego nie dało się zrobić w U1: na komputerze trasa, pętla i szukanie adresu ładują się bez końca, gdy serwer milczy, a błąd trasy to mały tekst bez ponowienia; udostępniony link przy każdej awarii twierdzi, że mógł zostać wyłączony, i nie da się go otworzyć ponownie; zapis trasy bez limitu czasu, a brak internetu wygląda jak „Sesja wygasła”. Szczegóły w PR #21. Zrobić po W2, przed U2. Po trzeciej rundzie Kontroli (27.12.2026, c665a8a) została jedna blokada: po zamknięciu okna zapisu i zmianie wariantu da się zapisać tę samą trasę drugi raz, zanim skończy się pierwszy zapis, a spóźniony pierwszy cofa nowsze dane. Inne podejście: jeden zapis naraz, jak na `main`, a wynik starego zapisu nie pokazuje błędu w nowo otwartym oknie. Rozstrzygnąć też zapis, który serwer przyjmie już po naszym limicie czasu. Warunek: test tej sytuacji na telefonie i komputerze. Rozwiązane w PR #28: jeden zapis naraz i losowy numer wersji w `geojson.save_id`, więc spóźniony zapis nie cofa nowszej wersji. Zostaje: spóźnione nadpisanie może cofnąć zmianę nazwy, tagów lub ulubionych zrobioną na liście; pełna ochrona wymaga kolumny z wersją w bazie (decyzja właściciela, niski priorytet). | PR #28, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| U9 | **Awarie, część 3 (uwagi Kontroli z 22.12.2026).** (1) Konto usunięte, ale wylogowanie zawodzi: ekran twierdzi, że konta nie udało się usunąć (`ProfileModal.jsx`, `handleDeleteAccount`). (2) Zapisane trasy: „Odśwież listę” i od razu filtr „Ulubione”, a późna odpowiedź pokazuje wszystkie trasy. (3) Logowanie udane po ponad 20 s zostawia okno z „Serwer nie odpowiada”. (4) Po udanym ponowieniu usunięcia jazdy zostaje stary błąd (`LocalRideDrafts.jsx`). (5) „Serwer nie potwierdził zmiany” zostaje po odświeżeniu listy. (6) Spóźniony zapis profilu może nadpisać nowszy. (7) Brak kafelków mapy podczas jazdy to szare tło bez komunikatu. (8) Link właściciela `?ride=` przy awarii sieci radzi sprawdzić link, zamiast powiedzieć o braku połączenia. (9) Wolno wczytywana zapisana trasa otwiera się po zamknięciu listy, choć użytkownik planuje już co innego (`SavedRoutes.jsx`). Punkt 1 najpierw. Warunek: na punkty 1-5 i 7-9 test, który nie przechodzi przed poprawką; punkt 6 naprawić albo opisać, dlaczego nie da się bez zmiany bazy. Robi Interfejs po U8; punkt 7 po W16, bo dotyka jazdy. | do zrobienia |
| U10 | **Strona główna, propozycje A i B z PR #26.** (A) Na komputerze widać całe słowo PRZEJAZD. (B) Na telefonie opis i przycisk „Zaplanuj trasę” są nad makietą, przycisk widać bez przewijania przy 360×740 i 390×844. Propozycja C (krajobraz na telefonie) odpada, bo U11 projektuje tę sekcję od nowa. Zgoda właściciela 22.12.2026, w osobnym PR. Robi Interfejs zaraz po U8. | zastąpione przez U11 (27.12.2026): nowa strona główna nie używa tych sekcji, PR #31 do zamknięcia |
| U11 | **Nowa strona główna „Zjazd”.** Właściciel zaakceptował klikalną makietę (wersja 5) 27.12.2026: „podoba mi się tak, jak jest”. Wdrożyć ją wiernie, jako jedną historię sterowaną przewijaniem, z nową paletą. Warunki: LCP poniżej 2,5 s, CLS poniżej 0,1, tekst czytelny także przy 320 px, pełna treść przy ograniczonym ruchu, tytuł, opis i adres kanoniczny bez zmian. Robi Wydajność, bo to głównie praca nad szybkością; wygląd jest już ustalony. | gotowe i wdrożone 27.12.2026 (PR #37, #38). LCP na komputerze powyżej celu, dalej w W19 |
| U12 | **Planer w stylu nowej strony.** Makieta (wersja 2) zaakceptowana 27.12.2026: nowe kolory, nagłówki z naklejkami, zapisane trasy jako pocztówki, znaczek zamiast gwiazdki przy ulubionych, krzaczki w rogach i kropki w tle. Działanie bez zmian. Robi Interfejs. | gotowe i wdrożone 27.12.2026 (PR #34, #35) |
| U13 | **Okna w tym samym stylu.** Logowanie, rejestracja, hasło, konto (statystyki, profil, prywatność), powitanie, kod QR, eksport, dokumenty, zgoda na lokalizację, ekran ładowania i ekran błędu. Prośba właściciela z 27.12.2026. Działanie bez zmian, poza zgodą na lokalizację: można ją zamknąć także krzyżykiem, Escape, kliknięciem obok i przeciągnięciem, co znaczy „Anuluj”. Robi Interfejs po U12. | gotowe i wdrożone 27.12.2026 (PR #36, #39, #40) |
| U14 | **Konto w planerze na komputerze.** Po zalogowaniu w planerze jest tylko „Wyloguj”; żeby otworzyć konto i statystyki, trzeba wrócić na stronę główną. Dodać przycisk w tym samym miejscu i stylu co na telefonie. | czeka na decyzję właściciela |
| U15 | **Niebieska mapa po jeździe.** Na telefonie po zakończeniu jazdy mapa przez ok. 1 s jest niebieska, zanim wczytają się kafelki. Błąd starszy niż nowy wygląd. | do zrobienia |
| U16 | **Ikona aplikacji.** Ikona na ekranie telefonu jest nadal brązowa (`#2A1A12`), a ekran startowy już zielony. Przygotować ikonę w nowej palecie i pokazać właścicielowi przed zmianą. | czeka na decyzję właściciela |
| U17 | **Ekran ładowania w stylu strony głównej.** Prośba właściciela z 28.12.2026: lekka poprawa, inny rowerek, krzaczki, całość ma pasować do strony głównej. Jasne niebo zamiast ciemnej zieleni, malowany rowerzysta ze strony głównej jedzie po pomarańczowej trasie (nadal pokazuje postęp), na dole krzaki i trawy. Czas trwania, „Pomiń” i dostępność bez zmian. Warunki: bez ciemnego błysku przed intro, przejście w stronę bez skoku, LCP nie gorsze niż po W19, wersja przy ograniczonym ruchu. Ekran startowy Androida zostaje zielony (osobna decyzja). Robi Interfejs. | PR #44, sprawdzony przez Kontrolę 28.12.2026, czeka na scalenie |
| U18 | **Ekran startowy Androida jak nowy ekran ładowania.** `NativeIntro.jsx` jest nadal zielony, z kreskowym rowerem. Przerobić w stylu U17, bez wydłużania startu i bez błysku po ekranie systemowym. Pokazać właścicielowi przed scaleniem. Przy okazji usunąć z `index.css` reguły, których po U17 nikt nie używa (`cyw-grain`, `cyw-letter`, `cyw-fade`, `cyw-rise`, `cyw-breathe`, kurtyna `.intro-screen`; `cyw-spin` zostaje). | czeka na decyzję właściciela |

### Jakość (rola: Kontrola)

| Nr | Zadanie i warunek ukończenia | Status |
| --- | --- | --- |
| K1 | **Testy głównych ścieżek** (Playwright, API na atrapach): strona główna → planer → pętla → szczegóły; trasa A → B; jazda ze sztucznym GPS; zapis bez logowania. Rozmiary: telefon i komputer. Uruchamiane w CI, całość poniżej 5 minut. Zrobić przed W2. | gotowe 22.12.2026 |
| K2 | **Te same testy w WebKit**, czyli silniku Safari. Pierwsze sprawdzenie gruntu pod iPhone'a. | gotowe 22.12.2026 |
| K3 | **Lista do testu w terenie** dla właściciela: 30 minut jazdy, co sprawdzić i co zanotować. | gotowe 22.12.2026 |
| K4 | **Niestabilny test jazdy.** Test „koniec jazdy w trakcie przybliżania mapy nie zgłasza błędu” czasem nie przechodzi na obciążonym komputerze, w CI przechodzi. Ustalić, czy winny jest test, czy aplikacja. Warunek: 20 powtórzeń bez błędu przy obciążonym procesorze. | do zrobienia |
| K5 | **Krótsze CI.** Testy w przeglądarkach trwają ok. 14 min (cały job 15 min 36 s przy limicie 20 na PR #28), a pobieranie przeglądarek raz przekroczyło limit. Rozdzielić Chromium i WebKit na osobne, równoległe zadania i trzymać przeglądarki w pamięci podręcznej CI. Zestaw testów bez zmian. | do zrobienia |

### Przygotowanie do iPhone'a (rola: iOS)

| Nr | Zadanie i warunek ukończenia | Status |
| --- | --- | --- |
| I1 | **Rozpoznanie.** Dokument `docs/IOS.md`: co w kodzie działa tylko na Androidzie, czego wymaga Apple, jak budować bez Maca, ile to kosztuje, czego potrzeba od właściciela. | gotowe 22.12.2026 |
| I2 | **Safari na iPhonie.** Kompas w jeździe nie zadziała: Safari nie ma `deviceorientationabsolute`, wymaga pytania o zgodę i podaje kierunek jako `webkitCompassHeading`. Sprawdzić też głos, wygaszanie ekranu, zapis lokalny i odświeżenie strony w trakcie jazdy (w testowym WebKit po odświeżeniu nie przychodzą nowe pozycje). Poprawki dotyczą też strony otwartej na iPhonie. Gotowy opis: `docs/IOS.md`, rozdział 4. Zrobić po scaleniu #20 i #24, bo dotyka `RideView.jsx` i `App.jsx`. Odbiór wymaga prawdziwego iPhone'a na ok. godzinę. | do zrobienia |

## Etap 2. Aplikacja na iPhone'a

Zaczyna się po zakończeniu etapu 1 i decyzji właściciela.

Rozpoznanie I1 (`docs/IOS.md`, rozdziały 7 i 9) proponuje zmiany: przed I3 przejście na Capacitor 9 osobnym PR-em, minimum iOS 16, Xcode 27 (Apple wymaga SDK iOS 27 od kwietnia 2027) i wewnętrzny TestFlight zaraz po I4. Tabela niżej pokazuje pierwotny plan do czasu decyzji.

**Potrzebne od właściciela:** konto Apple Developer (płatne co roku), iPhone do testów albo ktoś z iPhone'em. Projekt powstaje na Windowsie, więc budowanie musi iść przez maszynę z macOS w chmurze, np. GitHub Actions.

| Nr | Zadanie i warunek ukończenia | Status |
| --- | --- | --- |
| I3 | Projekt iOS w repo (`@capacitor/ios` 8, minimum iOS 15), ikony, ekran startowy, opisy uprawnień po polsku. Ekran startowy chowa na Androidzie własna wtyczka `StartScreen`; bez jej odpowiednika na iOS zostałby do limitu 10 s. | do zrobienia |
| I4 | Budowanie w CI na macOS z Xcode 26, na początek bez podpisu, na symulator, ze zrzutami głównych ekranów. | do zrobienia |
| I5 | Logowanie: Google przez systemową przeglądarkę i „Zaloguj się przez Apple” (sprawdzić aktualny wymóg App Store dla aplikacji z logowaniem Google). | do zrobienia |
| I6 | Jazda na iPhonie: GPS, głos, kompas, ekran niewygaszany. Osobna decyzja właściciela: czy nawigacja ma działać przy zablokowanym ekranie. | do zrobienia |
| I7 | Wygląd: wcięcie i pasek na dole, gest cofania, klawiatura, przewijanie. | do zrobienia |
| I8 | Podpisywanie i TestFlight. Certyfikaty i klucze zakłada i przechowuje właściciel, w CI są jako sekrety. | do zrobienia |
| I9 | Materiały i formularze App Store: opis, zrzuty, prywatność danych, konto testowe dla recenzenta. | do zrobienia |

## Decyzje właściciela

| Pytanie | Rekomendacja | Decyzja |
| --- | --- | --- |
| Czy skrócić intro? (W4) | Tak, do ok. 1,2 s. To największy pojedynczy zysk przy pierwszej wizycie, a animacja zostaje. | |
| Czy przed aplikacją na iPhone'a przejść na Capacitor 9? (przed I3, nie teraz) | Tak. Wsparcie wersji 8 kończy się 30.05.2027. Koszt: ponowny test Androida i koniec obsługi Androida 7. | |
| Płatny plan Supabase? (0.5) | Tak, zanim pojawią się prawdziwi użytkownicy. Dziś strona potrafi przestać działać po tygodniu ciszy. | Na razie nie (22.12.2026). Wrócimy do tego, gdy będzie potrzeba. |
| Nawigacja przy zablokowanym ekranie na iPhonie? (I6) | Zdecydować po teście w terenie. | |
| Czy włączyć zgłaszanie awarii (Sentry) na produkcji? | Tak, po W14 i przed zaproszeniem użytkowników. Dziś o awariach u użytkowników nikt się nie dowie. Wymaga konta Sentry właściciela, `VITE_SENTRY_DSN` w Vercel i sprawdzenia, czy polityka prywatności o tym mówi. | |
| Wejście do konta w planerze na komputerze? (U14) | Tak, mały przycisk jak na telefonie. | |
| Nowa ikona aplikacji w nowych kolorach? (U16) | Tak, ale osobno i przed wydaniem w Google Play. | |

## Poczekalnia

- Wydanie w Google Play (lista braków w `HANDOFF.md`, sekcja „Cele”).
- GPS w tle na Androidzie, mapy offline, import GPX, połączenie ze Stravą.
- Komunikat „Aplikacja się nie wczytała”: gdy błąd wystąpi wewnątrz pliku wczytywanego przez główny, pojawia się po 4 s zamiast od razu (uwaga Kontroli do PR #40).
