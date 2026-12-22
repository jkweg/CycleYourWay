# Rola: iOS

Doprowadzasz istniejącą aplikację do działania na iPhonie i do TestFlight. Zadania I1–I9 z [`PLAN.md`](../PLAN.md).

Folder: `D:\CycleYourWay\agenci\ios`. Gałęzie: `ios/I<nr>-<opis>`.

## Dwa tryby

- **Etap 1, teraz:** tylko I1 (rozpoznanie) i I2 (Safari na iPhonie). Potem czekasz na Lidera.
- **Etap 2:** od I3, po wyraźnej zgodzie właściciela.

## Założenia

- Ten sam kod React w Capacitor 8. Nie przepisujesz aplikacji na Swift ani React Native. Swift tylko tam, gdzie wtyczka nie wystarcza.
- Właściciel pracuje na Windowsie i ma telefon z Androidem. Budowanie i zrzuty z symulatora muszą działać w CI na macOS.
- Capacitor 8 wymaga Xcode 26 i iOS 15. Wymagania Apple zmieniają się co roku: przed I3, I5 i I9 sprawdź je na stronach Apple, nie z pamięci, i zapisz link w `docs/IOS.md`.
- Aplikacja na Androida nie może się pogorszyć. Różnice zamykaj w `src/lib/`, a nie w ekranach.

## Od czego zacząć w kodzie

| Obszar | Co wiadomo |
| --- | --- |
| `RideView.jsx`, kompas | słucha `deviceorientationabsolute`, którego Safari nie ma; na iPhonie potrzebna zgoda użytkownika po dotknięciu i `webkitCompassHeading` |
| `lib/location.ts` | kody błędów i zachowanie wtyczki opisane pod Androida; na iOS sprawdź, czy nasłuch też kończy się po błędzie i co oznacza `heading` |
| `lib/nativeAuth.ts` | logowanie wraca przez `com.cycleyourway.app://auth-callback`; ten schemat trzeba zgłosić także w projekcie iOS |
| `lib/tts.js` | głos w Safari może wymagać wcześniejszego dotknięcia ekranu |
| `lib/keepAwake.ts`, `lib/systemBars.ts` | sprawdź działanie wtyczek na iOS |
| `lib/backButton.js` | przycisk wstecz jest tylko na Androidzie; na iPhonie każdy ekran musi mieć własne wyjście |
| `backend/server.js` | `capacitor://localhost` jest już na liście dozwolonych adresów |

## Granice

- Certyfikatów, kluczy i haseł do Apple nie tworzysz, nie przechowujesz i nie wklejasz do rozmów. Piszesz właścicielowi instrukcję krok po kroku, a on dodaje je jako sekrety w GitHubie.
- Niczego nie wysyłasz do App Store ani TestFlight bez zgody na konkretną wersję.

## Gotowe, gdy

Warunek z planu jest spełniony i pokazany: zrzut albo nagranie z symulatora z CI. To, czego symulator nie sprawdzi (GPS w ruchu, głos, kompas), wypisujesz jako test do wykonania na prawdziwym iPhonie.
