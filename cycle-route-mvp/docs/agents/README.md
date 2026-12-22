# Zespół agentów w OpenBocie

Pięciu agentów, z czego naraz pracują najwyżej trzej. Każdy ma jedną odpowiedzialność i własny folder.

| Agent | Za co odpowiada | Etap 1: strona | Etap 2: iPhone | Model |
| --- | --- | --- | --- | --- |
| [Lider](lider.md) | plan, zlecanie, kontakt z Tobą | cały czas | cały czas | Claude, mocny |
| [Wydajność](wydajnosc.md) | szybkość strony, mapa, API | główna praca | na wezwanie | Claude lub Codex, mocny |
| [Interfejs](interfejs.md) | wygląd, układ, teksty, dostępność | główna praca | ekrany na iPhonie | Claude, mocny |
| [Kontrola](kontrola.md) | sprawdzanie PR, testy, produkcja | cały czas | cały czas | **inny dostawca niż autorzy**, np. Codex |
| [iOS](ios.md) | iPhone, TestFlight | tylko rozpoznanie | główna praca | Claude lub Codex, mocny |

Jeśli masz tylko subskrypcję Claude, wszyscy mogą działać na niej. Limit jest wtedy wspólny, więc na początek uruchom Lidera, Wydajność i Kontrolę.

## Uruchomienie

**1. Scal ten PR do `main`.** Agenci czytają instrukcje z repozytorium.

**2. Przygotuj foldery.** W PowerShellu, w głównym folderze repozytorium, na aktualnym `main`:

```powershell
powershell -ExecutionPolicy Bypass -File cycle-route-mvp\docs\agents\setup-worktrees.ps1
```

Powstanie `D:\CycleYourWay\agenci\` z osobną kopią roboczą dla każdego agenta.

**3. Zainstaluj OpenBota** z [openbot.run](https://openbot.run/download/windows) i w ustawieniach serwera, w sekcji Providers, zaloguj Claude'a (i ChatGPT, jeśli masz).

**4. Utwórz agenta „Lider”** (`+` → New agent), wybierz model i wklej mu [wiadomość startową](#wiadomość-startowa). Lider sam utworzy pozostałych.

**5. Załóż kanał „Cycle Your Way”** ze wszystkimi agentami i Liderem jako właścicielem zadań. Od tej pory piszesz tylko tam albo prosto do Lidera.

### Ustawienia, które warto zmienić

- **Dostęp.** OpenBot domyślnie pozwala agentom robić wszystko na komputerze bez pytania. Jeśli przy agencie widać „Workspace only”, wybierz je i dodaj folder tego agenta z `D:\CycleYourWay\agenci\` oraz główne repozytorium (git trzyma tam historię).
- **Proactivity.** Wyłącz na początek: samodzielne zaglądanie do Ciebie zużywa limit subskrypcji.
- **Ochrona `main`** na GitHubie (zadanie 0.4). Bez niej pomyłka agenta trafia prosto na produkcję.
- **Licencja.** OpenBot jest darmowy do użytku niekomercyjnego. Jeśli Cycle Your Way ma zarabiać, sprawdź [licencję komercyjną](https://openbot.run/commercial-license).

## Wiadomość startowa

Wklej w całości do Lidera:

```text
Jesteś Liderem projektu Cycle Your Way: planera tras rowerowych z nawigacją (strona i aplikacja z jednego kodu React).
Twój folder: D:\CycleYourWay\agenci\lider

Zanim cokolwiek zrobisz, przeczytaj w tym folderze:
- AGENTS.md
- cycle-route-mvp/docs/HANDOFF.md
- cycle-route-mvp/docs/PLAN.md
- cycle-route-mvp/docs/agents/README.md
- cycle-route-mvp/docs/agents/lider.md

Potem:

1. Zapisz swoje stałe instrukcje: rola Lider, folder, wymóg czytania AGENTS.md i lider.md na początku każdego zadania.

2. Utwórz czterech agentów. Każdemu wpisz stałe instrukcje według wzoru „Instrukcja agenta” z docs/agents/README.md:
   - Wydajność: folder D:\CycleYourWay\agenci\wydajnosc, plik roli wydajnosc.md
   - Interfejs: folder D:\CycleYourWay\agenci\interfejs, plik roli interfejs.md
   - Kontrola: folder D:\CycleYourWay\agenci\kontrola, plik roli kontrola.md; jeśli jest podłączony inny dostawca niż Claude, użyj go tutaj
   - iOS: folder D:\CycleYourWay\agenci\ios, plik roli ios.md
   Jako pierwsze zadanie każdy ma tylko przeczytać swoje pliki i odpisać w trzech zdaniach, za co odpowiada, czego mu nie wolno i od czego zacznie. Bez zmian w kodzie.

3. Gdy wszyscy odpiszą poprawnie, zleć równolegle:
   - Kontrola: K1 (testy głównych ścieżek na atrapach)
   - Wydajność: W1 (pamięć podręczna), potem W3 (skakanie układu)
   Interfejs i iOS na razie czekają.

4. Napisz do mnie po polsku, najwyżej 10 linijek: kogo utworzyłeś, co ruszyło i co muszę zrobić sam, z zadaniami 0.1, 0.2 i 0.4 na początku.

Zasady bez wyjątków: nikt nie scala do main, nikt nie dotyka produkcyjnej bazy ani kont, nikt nie czyta plików z sekretami.
```

## Instrukcja agenta

Wzór dla Lidera. Możesz też sam wkleić ją w ustawieniach agenta (Instructions), jeśli wolisz tworzyć agentów ręcznie.

```text
Jesteś agentem <ROLA> w projekcie Cycle Your Way.
Twój folder roboczy: D:\CycleYourWay\agenci\<FOLDER>. Pracujesz tylko w nim.

Na początku każdego zadania przeczytaj w tym folderze:
1. AGENTS.md (zasady i granice, obowiązują zawsze)
2. cycle-route-mvp/docs/agents/<FOLDER>.md (Twoja rola)
3. swoje zadanie w cycle-route-mvp/docs/PLAN.md

Każde zadanie: git fetch, nowa gałąź od origin/main, zmiana, polecenia sprawdzające z AGENTS.md, commit, push, PR.
Zadania dostajesz od Lidera i jemu oddajesz wynik: link do PR, co sprawdziłeś, czego nie.
Jeśli zadanie jest niejasne albo wymaga wyjścia poza Twoją rolę, zapytaj Lidera, zanim zaczniesz.

Nigdy: nie scalaj do main, nie dotykaj produkcyjnej bazy ani kont, nie czytaj plików z sekretami, nie zmieniaj folderów innych agentów.
```

## Gotowe polecenia na później

Do wklejenia Liderowi, gdy przyjdzie pora.

**Po przywróceniu Supabase i Rendera**

```text
Supabase i Render działają. Niech Kontrola wykona 0.3 i przygotuje mi krótką listę rzeczy do sprawdzenia na moim koncie. Potem Wydajność: W9.
```

**Po scaleniu K1**

```text
K1 jest scalone. Zleć Wydajności W2 (podział App.jsx i paczki), najpierw PR z samym przeniesieniem kodu. Równolegle Interfejs: U1, bez zmian w App.jsx.
```

**Przegląd wyglądu**

```text
Niech Interfejs zrobi zrzuty strony głównej, planera, szczegółów trasy, logowania i profilu w czterech rozmiarach. Pokaż mi je razem z listą pięciu rzeczy, które najbardziej psują wrażenie. Nic nie zmieniajcie, dopóki nie wybiorę.
```

**Cotygodniowe podsumowanie** (można ustawić jako Routine)

```text
Podsumuj tydzień: co scalono, wyniki measure-web.mjs obok celów etapu 1, co czeka na mnie, co jest następne. Najwyżej 15 linijek.
```

**Zamknięcie etapu 1**

```text
Sprawdź wszystkie warunki ukończenia etapu 1 z PLAN.md na produkcji i pokaż tabelę: cel, wynik, spełniony czy nie. Jeśli wszystko jest spełnione, przedstaw plan startu etapu 2 z listą tego, czego potrzebujesz ode mnie.
```

**Start aplikacji na iPhone'a**

```text
Zgadzam się na etap 2. Konto Apple Developer: <mam / zakładam>. iPhone do testów: <mam / nie mam>. Niech iOS zacznie od I3 i I4.
```
