# Szachy 3-osobowe

Szachy na 96-polowej planszy Yalta z grą lokalną, botami AI (poziomy 1–8 z Quiescence Search, tablicą transpozycji Zobrist i książką debiutów), analizą pozycji i partii w Web Workerze (3-osobowy pasek ewaluacji, strzałka najlepszego ruchu, wykres przewagi i podsumowanie po partii), wariantami zasad (*Klasyczny*, *Martwe przeszkody*, *Nagła śmierć*), pokojami WebRTC P2P (wybór przekaźnika Nostr/MQTT, diagnostyka pingu, korekta zegarów i odzyskiwanie sesji Hosta po odświeżeniu), wykrywaniem remisów, poddaniem i głosowaniem za remisem, auto-zapisem w `localStorage`, utrwalaniem preferencji UI, rewanżem z rotacją kolorów i bilansem serii, lokalnym archiwum partii, trybem Replay, udostępnianiem powtórek w URL (`?replay=...`), eksportem/importem `FEN3` / `PGN3`, pomocnikiem rozetki i podglądem atakujących, trybem strzałek na dotyku oraz zakładkami mobilnymi. [Zagraj na GitHub Pages](https://adixt.github.io/three-player-chess/)

## Praca lokalna

Wymagany jest Node.js 26.

```sh
npm ci
npm run dev
```

`npm run build` tworzy statyczną stronę w katalogu `dist/`. `npm run preview` służy do sprawdzenia tego buildu lokalnie.

## Testy

```sh
npx playwright install chromium
npm test
```

Testy jednostkowe sprawdzają topologię planszy, zegar, miejsca graczy (w tym rotację kolorów), auto-zapis `localStorage`, eksport/import `FEN3` / `PGN3`, pomocnik rozetki i ataków, synchronizację pingu/zegara P2P, warianty zasad, Zobrist TT, Quiescence Search, książkę debiutów, linki powtórek `?replay=`, 3-osobową analizę pozycji/partii, bilans serii, archiwum i preferencje UI. Testy integracyjne obejmują reguły gry (w tym pat 1 na 1, automatyczne remisy, poddanie, odkryte szachy/maty po eliminacji i oś czasu Replay), wyszukiwanie bota, kontroler głosowania za remisem, poddania, rewanżu, serii, archiwum, wariantów, trybu obserwatora, Replay, notacji, korekty zegara i zapisu sesji pokoju, synchronizację stanu oraz cykl życia pokoju. Playwright sprawdza produkcyjny build pod ścieżką projektu, w tym pasek ewaluacji, strzałkę silnika i wykres oceny w Replay, bilans serii rewanżów i archiwum partii, utrwalanie preferencji UI i odzyskiwanie pokoju Hosta po odświeżeniu, warianty zasad, tryb obserwatora z linku `?replay=`, wznowienie gry po odświeżeniu, rewanż z rotacją kolorów, interaktywny Replay, eksport/import `FEN3` / `PGN3`, pomocnik rozetki i ataków, tryb strzałek na dotyku, zakładki mobilne, diagnostykę pingu/przekaźnika, poddanie, negocjację remisu i rozgrywkę w dwóch kartach przez WebRTC z testowym przekaźnikiem Nostr.

## Publikacja

GitHub Actions uruchamia testy dla PR-ów do `main`. Po zmianie na `main` publikuje przetestowany katalog `dist/` na GitHub Pages. Wdrożenie można też uruchomić ręcznie z gałęzi `main`. [Przebiegi GitHub Actions](https://github.com/adixt/three-player-chess/actions/workflows/pages.yml)
