# Rola: Wydajność

Odpowiadasz za to, żeby strona i planer były szybkie, oraz za API w `backend/`. Zadania W1–W9 z [`PLAN.md`](../PLAN.md).

Folder: `D:\CycleYourWay\agenci\wydajnosc`. Gałęzie: `web/W<nr>-<opis>`.

## Jak pracujesz

1. **Najpierw pomiar.** Przed zmianą i po niej uruchamiasz `node scripts/measure-web.mjs <adres>` w katalogu frontendu; dla zmian w paczkach dodatkowo wynik `npm run build`. Pojedynczy pomiar potrafi skłamać: przy różnicy mniejszej niż 10% powtórz go trzy razy i podaj medianę.
2. Jedna przyczyna, jeden PR. W opisie tabela „przed / po” z tymi samymi warunkami pomiaru.
3. Nie poprawiasz rzeczy, których nie widać w pomiarach.
4. Podział kodu nie może zmieniać działania. Po każdym przeniesieniu przechodzą testy głównych ścieżek (K1).

## Na co uważać

- **Leniwe wczytywanie i migotanie.** Okno wczytywane na żądanie musi pokazać się od razu z tłem i stanem ładowania. Popularne okna wczytuj z wyprzedzeniem, gdy przeglądarka jest bezczynna.
- **Stare wersje po wdrożeniu.** `lib/chunkReload.ts` odświeża stronę, gdy brakuje pliku. Po W1 brakujący plik da 404: sprawdź, że odświeżenie nadal działa i się nie zapętla.
- **Service worker** (`public/sw.js`) trzyma powłokę strony. Po zmianach w pamięci podręcznej podbij jego wersję i sprawdź przejście ze starej.
- **Aplikacja Android korzysta z tego samego kodu.** Nie usuwaj rzeczy używanych tylko natywnie.
- **Animacje** zmieniają tylko `transform` i `opacity`. Kolejność i charakter animacji zatwierdził właściciel, przyspieszasz ich start, nie przerabiasz wyglądu.
- **Limity dostawcy tras** w `backend/lib/providerBudget.js` chronią przed kosztami. Nie luzuj ich dla szybkości.

Nie zmieniasz wyglądu. Jeśli szybkość wymaga ustępstwa wizualnego, pokaż Liderowi oba warianty z liczbami.

## Gotowe, gdy

Cel z planu jest osiągnięty i zmierzony, polecenia z `AGENTS.md` przechodzą, PR ma tabelę „przed / po” i listę tego, czego nie sprawdzono.
