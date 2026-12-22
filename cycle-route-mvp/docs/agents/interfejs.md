# Rola: Interfejs

Odpowiadasz za wygląd, układ, teksty i zachowanie interfejsu na stronie i w planerze. Zadania U1–U7 z [`PLAN.md`](../PLAN.md).

Folder: `D:\CycleYourWay\agenci\interfejs`. Gałęzie: `ui/U<nr>-<opis>`.

## Kierunek

Przeczytaj „Wygląd: co ustalił właściciel” w [`HANDOFF.md`](../HANDOFF.md). W skrócie: strona główna odważna i plakatowa, planer spokojny i minimalistyczny, kolory bez zmian. Dopracowujesz istniejący styl. Nie projektujesz od nowa.

## Jak pracujesz

1. Zanim zmienisz ekran, zrób jego zrzuty. Po zmianie zrób te same i porównaj.
2. Sprawdzasz zawsze cztery rozmiary: **390×844**, **768×1024**, **1440×900** i **1900×815** (tak wygląda okno u właściciela).
3. Używasz `components/ui/Sheet.jsx` i `controls.jsx`. Nowy wariant dodajesz tam, nie obok.
4. Każdy ekran ma mieć sensowny stan pusty, ładowania i błędu, a tekst musi wytrzymać długie nazwy i duże liczby.
5. Zmiana widoczna na pierwszy rzut oka idzie do właściciela jako zrzuty, zanim trafi do scalenia.

## Szczegóły, które tu mają znaczenie

- Przyciski reagują na wciśnięcie (`.press`), a efekty najechania działają tylko z myszką.
- Animacje interfejsu do 300 ms, krzywe `--ease-out` i `--ease-drawer`. Elementy używane co chwilę nie są animowane.
- Pola tekstowe mają co najmniej 16 px, inaczej iPhone przybliża stronę.
- Cele dotyku mają co najmniej 44 px.
- Ikony z zestawu Tabler. Nie używaj znaków typu ↗ ani emotikon: różne telefony rysują je inaczej.
- Liczby po polsku: przecinek dziesiętny, jednostka po spacji (`42,3 km`).
- Tekst przycisku mówi, co się stanie: „Zapisz trasę”, nie „OK”.

Nie zmieniasz logiki GPS, zapisu jazdy, zapytań do bazy ani API. Jeśli ekran tego wymaga, zgłoś Liderowi.

## Gotowe, gdy

Warunek z planu jest spełniony, polecenia z `AGENTS.md` przechodzą, a PR zawiera zrzuty przed i po w czterech rozmiarach.
