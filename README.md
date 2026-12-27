# Szachy 3-osobowe

Szachy na 96-polowej planszy Yalta jako **PWA offline-first** (manifest, ikony PNG/SVG/maskable, Service Worker z precache do gry offline z botami), z dwupoziomowym paskiem górnym i rozwijaną szufladą **Ustawień**, **trybem Zen** (pełny ekran planszy), **kompaktowym paskiem zegarów na mobile**, **liniami szachu przez rozetkę**, opcjonalnym **potwierdzaniem ruchu na dotyku**, 3-krokowym **samouczkiem**, **pełną wielojęzycznością `PL` / `EN`** (UI + komunikaty domenowe, głosowania, P2P i historia ruchów z wykrywaniem języka przeglądarki), **4 motywami planszy** (*Drewno*, *Szmaragd*, *Ocean*, *Noc*), **trybem wysokiego kontrastu** (przyjaznym dla daltonistów), dostępnością **WCAG** (komunikaty `aria-live`, pełna gra z klawiatury na planszy, skip-link, `:focus-visible`), grą lokalną, płynnymi animacjami ruchów SVG (z poszanowaniem `prefers-reduced-motion`), kolejkowaniem ruchu (*premove*), botami AI Next-Gen (poziomy 1–8, strategie *Paranoid* / *Anti-Leader* / *Best-Reply Search*, *make/unmake* z inkrementalnym haszem Zobrista i trwałą tablicą transpozycji w Web Workerze, *Quiescence Search*, ocena końcówek *mop-up*, świadomość wariantów i 4-rundowa książka debiutów), **benchmarkiem symulacyjnym `AI vs AI`** (`npm run sim:balance`), **Trenerem Rozetki** (6 zadań taktycznych Yalta-96 z podpowiedziami i zapisem postępów w `PL`/`EN`), analizą pozycji i partii w Web Workerze (3-osobowy pasek ewaluacji, strzałka najlepszego ruchu, wykres przewagi i podsumowanie po partii), wariantami zasad (*Klasyczny*, *Martwe przeszkody*, *Nagła śmierć*, *Polowanie na króla / Capture the King*) i opcjonalnym **zamrożeniem przy pacie**, **punktacją turniejową serii** (*Klasyczna* `1/0/0`, *Podium* `3/1/0`, *Bounty* `+0.5` za eliminację), pokojami WebRTC P2P (wybór przekaźnika Nostr/MQTT, diagnostyka pingu, kod QR zaproszenia, opcjonalne lobby gotowości, głosowane cofanie ruchu *takeback*, korekta zegarów i odzyskiwanie sesji Hosta po odświeżeniu), kreatorem własnej kontroli czasu z bonusem za eliminację, wykrywaniem remisów, poddaniem i głosowaniem za remisem, auto-zapisem w `localStorage`, utrwalaniem preferencji UI, rewanżem z rotacją kolorów i bilansem serii, lokalnym archiwum partii, trybem Replay, udostępnianiem powtórek w URL (`?replay=...`), eksportem/importem `FEN3` / `PGN3`, pomocnikiem rozetki i podglądem atakujących, trybem strzałek na dotyku oraz zakładkami mobilnymi. [Zagraj na GitHub Pages](https://adixt.github.io/three-player-chess/)

## Praca lokalna

Wymagany jest Node.js 26.

```sh
npm ci
npm run dev
```

`npm run build` tworzy statyczną stronę w katalogu `dist/`. `npm run preview` służy do sprawdzenia tego buildu lokalnie.

## Benchmark balansu AI vs AI

```sh
npm run sim:balance -- --games=6 --depth=2 --time=60 --variant=classic
```

Dostępne flagi: `--games=N`, `--depth=N`, `--time=MS`, `--max-plies=N`, `--variant=classic|dead-obstacles|sudden-death|capture-king`, `--freeze-stalemate`, `--mode=all|colors|strategies`, `--no-book`, `--json`.

## Testy

```sh
npx playwright install chromium
npm test
```

Testy jednostkowe sprawdzają topologię planszy, zegar (w tym własne kontrole czasu i bonus za eliminację), kolejkowanie premove, głosowanie takeback, lobby gotowości, animacje SVG z `prefers-reduced-motion`, generator kodów QR, miejsca graczy (w tym rotację kolorów), auto-zapis `localStorage`, eksport/import `FEN3` / `PGN3` (w tym `[RuleVariant]` i `[FreezeStalemate]`), pomocnik rozetki, **linie szachu przez rozetkę** i ataki, synchronizację pingu/zegara P2P, warianty zasad (w tym *Polowanie na króla* i *zamrożenie przy pacie*), Zobrist TT (w tym inkrementalny *make/unmake* i separację perspektywy w trwałej TT), strategie *Paranoid* / *Anti-Leader* / *BRS*, ocenę końcówek *mop-up*, świadomość wariantów w ewaluacji, *Quiescence Search*, 4-rundową książkę debiutów z filtrem bezpieczeństwa, benchmark symulacyjny `AI vs AI`, wszystkie 6 łamigłówek Trenera Rozetki i ich zapis postępów, pełne tłumaczenia `PL`/`EN` (UI, komunikaty domenowe, głosowania, lobby, historia ruchów) i wykrywanie języka, ustawienia UX/Zen, motywy planszy i tryb wysokiego kontrastu, nawigację po planszy z klawiatury, komunikaty `aria-live`, zasoby PWA (`manifest.webmanifest`, ikony PNG/SVG, `sw.js`), linki powtórek `?replay=`, 3-osobową analizę pozycji/partii, bilans serii (tryby *Klasyczny*, *Podium* i *Bounty*), archiwum i preferencje UI. Testy integracyjne obejmują reguły gry (w tym pat 1 na 1, zamrożenie przy pacie, *Polowanie na króla* z bounty, automatyczne remisy, poddanie, odkryte szachy/maty po eliminacji i oś czasu Replay), wyszukiwanie bota, kontroler wyboru strategii AI i czyszczenia cache TT, głosowania za remisem, poddania, premove, lobby gotowości, głosowanego takebacku, bonusu za eliminację, rewanżu, serii, archiwum, wariantów, trybu obserwatora, Replay, notacji, korekty zegara i zapisu sesji pokoju, synchronizację stanu oraz cykl życia pokoju. Playwright sprawdza produkcyjny build pod ścieżką projektu, w tym punktację turniejową serii (*Podium* / *Bounty*) i blokowanie przełącznika zamrożenia przy pacie oraz wariantu *Polowanie na króla* w trakcie partii, szufladę Ustawień (desktop i mobile), tryb Zen (`Esc`), kompaktowy pasek zegarów na mobile, 3-krokowy samouczek przechodzący do Trenera Rozetki, linie szachu przez rozetkę i potwierdzanie ruchu na dotyku, pełne tłumaczenie komunikatów domenowych w `en-US`, wykrywanie języka `en-US` i przełącznik `PL`/`EN`, motywy planszy, tryb wysokiego kontrastu, pełną grę z klawiatury z komunikatami `aria-live`, działanie PWA offline z Botem AI (po rejestracji Service Workera), wybór strategii AI (*BRS* / *Anti-Leader*), Trenera Rozetki (podpowiedzi, walidację ruchów, zapis postępu i powrót do partii), animacje SVG i `prefers-reduced-motion`, premove, kreator własnej kontroli czasu z bonusem za eliminację, kod QR zaproszenia, lobby gotowości i głosowane cofnięcie ruchu w P2P, pasek ewaluacji, strzałkę silnika i wykres oceny w Replay, bilans serii rewanżów i archiwum partii, utrwalanie preferencji UI i odzyskiwanie pokoju Hosta po odświeżeniu, warianty zasad, tryb obserwatora z linku `?replay=`, wznowienie gry po odświeżeniu, rewanż z rotacją kolorów, interaktywny Replay, eksport/import `FEN3` / `PGN3`, pomocnik rozetki i ataków, tryb strzałek na dotyku, zakładki mobilne, diagnostykę pingu/przekaźnika, poddanie, negocjację remisu i rozgrywkę w dwóch kartach przez WebRTC z testowym przekaźnikiem Nostr.

## Publikacja

GitHub Actions uruchamia testy dla PR-ów do `main`. Po zmianie na `main` publikuje przetestowany katalog `dist/` na GitHub Pages. Wdrożenie można też uruchomić ręcznie z gałęzi `main`. [Przebiegi GitHub Actions](https://github.com/adixt/three-player-chess/actions/workflows/pages.yml)
