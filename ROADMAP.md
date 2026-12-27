# Roadmapa projektu: Szachy 3-osobowe (Yalta 96)

Dokument podsumowuje obecny stan aplikacji (`v3.0`) i wyznacza plan dalszego rozwoju wersji publikowanej na GitHub Pages. Logika gry, interfejs, bot i pokoje P2P są rozdzielone na spójne moduły SOLID w katalogu `src/`.

---

## 1. Stan obecny — co już jest zrealizowane (`v3.0`)

| Obszar | Zrealizowane funkcje |
| :--- | :--- |
| **Geometria i UI** | Fizyczna plansza 96-polowa (Yalta) w SVG, płynne animacje przejść figur (w tym roszady) z poszanowaniem `prefers-reduced-motion`, płynny obrót perspektywy (0°/120°/240°) z kompensacją pionu figur i napisów, 4 motywy planszy (*Drewno*, *Szmaragd*, *Ocean*, *Noc*) + tryb wysokiego kontrastu (paleta Okabe–Ito przyjazna dla daltonistów), wielojęzyczność **`PL` / `EN`** (`src/i18n/`) z wykrywaniem języka przeglądarki, responsywny layout z dolnymi zakładkami mobilnymi (`< 980px`). |
| **Silnik reguł (`Chess3Engine`)** | Pełny graf ruchów 96 pól, rozgałęzianie przekątnych na centralnej rozetce, symetryczne skoki skoczka, roszady, bicie w przelocie (dla obu rywali), promocja pionka (z zabezpieczeniem przed przypadkowym wyborem i opcją Anuluj/Esc), szach od obu przeciwników, zabezpieczenie przed biciem króla, eliminacja po szach-macie, czasie lub poddaniu z przeliczaniem odkrytych szachów/matów dla pozostałych graczy, rozróżnienie pata (3 os. vs remis 1 na 1), wykrywanie remisów (niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji, porozumienie graczy), konfigurowalne warianty zasad (*Klasyczny*, *Martwe przeszkody* z szarymi pionkami `XP`, *Nagła śmierć*), oś czasu (Replay timeline z pełnymi prawami roszady i `en passant` do analizy silnika), pomocnik rozetki i mapa ataków, eksport/import `FEN3` / `PGN3` (z obsługą `XP` i nagłówka `[RuleVariant]`) oraz linki do powtórek base64url (`?replay=...`). |
| **Bot AI i Analiza (Poziomy 1–8)** | Silnik Next-Gen z *make/unmake* (`src/ai/search-state.js`), szybkim sprawdzaniem legalności ruchów bez klonowania planszy, inkrementalnym haszem Zobrista i **trwałą tablicą transpozycji (65 536 wpisów)** w Web Workerze z separacją perspektywy gracza i strategii; wybór strategii 3-osobowej (**Paranoid**, **Anti-Leader**, **Best-Reply Search / BRS**), przeszukiwanie ciche (*Quiescence Search*), ocena końcówek (*mop-up* z odległością króli BFS), świadomość wariantów (*Nagła śmierć* i *Martwe przeszkody*), 4-rundowa książka debiutów Yalta-96 z filtrem bezpieczeństwa figur, leniwy analizator pozycji i całej partii (`src/ai/analysis.js`, `src/ai/analyzer.js`) zasilający 3-osobowy pasek ewaluacji, strzałkę najlepszego ruchu i wykres przewagi w Replay, konfiguracja ról (Człowiek / Bot AI), pauza, cofanie do tury człowieka, uwzględnianie remisów w ocenie oraz obsługa propozycji remisu. |
| **Trener Rozetki (Zadania taktyczne)** | Wbudowany moduł szkoleniowy (`src/game/puzzles.js`, `src/ui/puzzle-trainer.js`) z 6 zweryfikowanymi zadaniami Yalta-96 (rozgałęzienia rozetki, podwójne szachy, maty z odsłony po eliminacji, *Nagła śmierć*) w języku **PL** i **EN**, 2-poziomowymi podpowiedziami (tekst + strzałka na planszy), automatycznym włączaniem linii rozetki, izolowaną planszą (nie przerywa partii) i trwałym zapisem postępów w `localStorage`. |
| **Multiplayer P2P** | Połączenia WebRTC przez **Trystero** (Nostr / MQTT z ręcznym wyborem przekaźnika) bez backendu, pokoje na link (`?room=KOD`) z generatorem kodu QR SVG (`src/ui/qr-code.js`), opcjonalne lobby gotowości (przycisk „Gotowy” blokujący start i zegar do potwierdzenia przez uczestników), deterministyczny wybór i migracja Hosta, odzyskiwanie sesji pokoju Hosta po odświeżeniu (`F5`) z zachowaniem botów i otwartych miejsc dla gości, hybrydowy stolik (ludzie + boty + obserwatorzy z tagiem `• Obserwator` dla graczy bez miejsca), głosowane cofnięcie ruchu (*takeback* w P2P wymagające jednomyślnej zgody), synchronizowane poddanie, głosowanie za remisem (z czyszczeniem głosów po zmianie miejsca lub wyjściu gracza), rewanż z rotacją kolorów i synchronizowanym bilansem serii, okresowa korekta zegarów z kompensacją RTT, diagnostyka pingu i przekaźnika, czat i szybkie przyciski dyplomacji. |
| **PWA, Dostępność WCAG i UX** | Aplikacja **PWA offline-first** (`public/manifest.webmanifest`, ikony PNG/SVG/maskable, Service Worker `public/sw.js` z automatyczną listą precache generowaną w `vite.config.js`, przycisk instalacji `beforeinstallprompt`), dostępność **WCAG** (link „Przejdź do planszy”, komunikaty `aria-live` `polite`/`assertive` w `src/ui/a11y-announcer.js`, pełna gra z klawiatury na `#boardSvg` z rotacją strzałek w `src/ui/board-keyboard.js` bez pułapki fokusu `Tab`, widoczne obrysy `:focus-visible` oraz fokus w oknie promocji), 3-osobowy zegar szachowy (`Bez limitu`, `3+2`, `5+3`, `10+5`, `15+10` oraz kreator własnego limitu/inkrementu z opcjonalnym bonusem sekundowym za eliminację rywala), kolejkowanie ruchu (*premove*), auto-zapis w `localStorage`, utrwalane preferencje UI i motywu, lokalne archiwum partii (`PGN3`), interaktywny Replay i wykres przewagi, modal importu/eksportu `FEN3` / `PGN3`, udostępnianie powtórki (`?replay=...`), pomocnik rozetki i podgląd „Kto atakuje”, tryb strzałek na dotyku (4 kolory), **Drag & Drop** oraz dźwięki Web Audio API. |
| **Architektura i jakość** | Modularna architektura Clean Code / SOLID z podziałem odpowiedzialności na pakiety: `src/chess/`, `src/ai/`, `src/game/`, `src/online/`, `src/i18n/` oraz `src/ui/`. |
| **Testy i publikacja** | 115 testów automatycznych (51 jednostkowych, 33 integracyjne, 31 Playwright E2E z lokalnym testowym przekaźnikiem Nostr). Vite buduje statyczną paczkę z manifestem PWA, ikonami i Service Workerem, a GitHub Actions (`.github/workflows/pages.yml`) publikuje katalog `dist/` na GitHub Pages. |

---

## 2. Podsumowanie stanu po `v3.0`

Wszystkie osiem zaplanowanych etapów roadmapy (`v1.0` → `v3.0`) zostało zrealizowanych. Dalszy rozwój może obejmować np. dodatkowe zestawy łamigłówek taktycznych, turnieje szwajcarskie/kołowe w P2P oraz eksport/import ustawień i archiwum partii.

---

## 3. Plan rozwoju (Roadmapa)

### Etap 1 — `v1.0` Stabilność reguł i publikacja (Zrealizowane)
* [x] **Poprawka pata 1v1:** Rozróżnienie pata w 3 osoby (eliminacja/pauza) od pata w 2 osoby (remis).
* [x] **Wykrywanie remisów:** Niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji.
* [x] **Przyciski „Poddaj się” i „Remis”:** Pełna obsługa lokalna oraz głosowanie P2P w pokoju online.
* [x] **Przeliczanie szacha po eliminacji:** Weryfikacja odkrytych szachów/matów po zniknięciu figur gracza, który przegrał na czas lub się poddał.
* [x] **Automatyzacja publikacji na GitHub Pages** przez GitHub Actions po przejściu trzech poziomów testów.

### Etap 2 — `v1.1` Trwałość stanu, Rewanż i Analiza (Zrealizowane)
* [x] **Auto-zapis w `localStorage`:** Automatyczne zapisywanie stanu partii po każdym ruchu i ekran „Wznów ostatnią grę” po odświeżeniu.
* [x] **Rewanż z rotacją kolorów:** Przycisk po zakończeniu partii, który automatycznie przesuwa graczy (Białe → Czarne → Czerwone) i startuje nową rundę.
* [x] **Interaktywna historia (Replay):** Przewijanie partii kliknięciem na ruch lub klawiszami `←` / `→` / `Home` / `End`.
* [x] **Eksport i import (`PGN3` / `FEN3`):** Kopiowanie zapisu partii do schowka oraz wklejanie pozycji do analizy.

### Etap 3 — `v1.2` Mobile UX i Czytelność Planszy (Zrealizowane)
* [x] **Zakładki mobilne:** Na ekranach `< 980px` zwinięcie panelu bocznego do dolnych zakładek (*Gracze / P2P / Czat / Historia / AI*).
* [x] **Pomocnik rozetki:** Opcjonalny przełącznik „Linie rozetki” i podgląd „Kto atakuje”.
* [x] **Strzałki na dotyku:** Opcjonalny przycisk „Tryb strzałek” z paletą 4 kolorów dla użytkowników telefonów i tabletów.
* [x] **Korekta zegarów P2P:** Okresowa synchronizacja czasu z timestampem Hosta + wskaźnik pingu i ręczny wybór przekaźnika (`Auto / Nostr / MQTT`).

### Etap 4 — `v2.0` Zaawansowane AI i Tryby Turniejowe (Zrealizowane)
* [x] **Ulepszenie silnika AI:** Dodanie *Quiescence Search* (bicia na liściach), tablicy transpozycji (Zobrist) i lekkiej książki debiutów Yalta-96.
* [x] **Konfigurowalne warianty zasad:** Przełącznik przed startem partii:
  * *Klasyczny* (figury zmatowanego znikają),
  * *Martwe przeszkody* (figury zmatowanego zostają jako szare pionki `XP` do bicia),
  * *Nagła śmierć* (pierwszy mat natychmiast kończy partię — eliminuje *kingmaking*).
* [x] **Tryb obserwatora i link do powtórki:** Dzielenie się zakończoną partią przez zakodowany parametr `?replay=...` (base64url) oraz oznaczenie `• Obserwator` dla graczy bez miejsca w pokoju P2P.

### Etap 5 — `v2.1` Analiza partii, Archiwum i Seria Rewanżów (Zrealizowane)
* [x] **Pasek ewaluacji i podpowiedź silnika w Replay:** 3-osobowy wskaźnik oceny pozycji i strzałka najlepszego ruchu wyliczane asynchronicznie w Web Workerze.
* [x] **Wykres oceny i podsumowanie po partii:** Interaktywny wykres przewagi w całej partii z przejściem kliknięciem do wybranego półruchu.
* [x] **Bilans serii rewanżów i archiwum partii:** Tablica wyników w serii oraz lokalna lista zakończonych partii z szybkim otwarciem w Replay i eksportem `PGN3`.
* [x] **Utrwalanie preferencji UI i powrót do pokoju:** Zapis ustawień (dźwięk, auto-obrót, przekaźnik, wariant) w `localStorage` oraz propozycja odzyskania sesji pokoju Hosta po odświeżeniu (F5).

### Etap 6 — `v2.2` Płynność rozgrywki, Animacje i Komfort P2P (Zrealizowane)
* [x] **Animacje ruchów SVG:** Płynne przejścia figur między polami z poszanowaniem ustawienia systemowego `prefers-reduced-motion`.
* [x] **Premove i głosowane cofnięcie ruchu:** Kolejkowanie ruchu przed własną turą (lokalnie i online) oraz propozycja *takeback* wymagająca zgody rywali w P2P.
* [x] **Kod QR i lobby gotowości:** Generowanie kodu QR do zaproszenia w pokoju `?room=...` oraz opcjonalny przycisk „Gotowy” przed uruchomieniem zegara.
* [x] **Własna kontrola czasu i bonus za eliminację:** Kreator dowolnego limitu/inkrementu oraz opcjonalny bonus sekundowy po wyeliminowaniu przeciwnika.

### Etap 7 — `v2.3` Silnik AI nowej generacji i Trening Rozetki (Zrealizowane)
* [x] **Optymalizacja wyszukiwania:** Wprowadzenie *make/unmake* z inkrementalnym haszem Zobrista oraz utrzymywanie trwałej tablicy transpozycji w Web Workerze między ruchami.
* [x] **Tryby strategii 3-osobowej i końcówki:** Opcjonalny algorytm *Anti-Leader* / *Best-Reply Search* oraz usprawniona ocena końcówek (*mop-up*).
* [x] **Rozbudowana książka debiutów i świadomość wariantów:** Rozszerzenie książki do 4. rundy oraz dostosowanie ewaluacji AI do specyfiki *Nagłej śmierci* i *Martwych przeszkód*.
* [x] **Zadania taktyczne i trener rozetki:** Wbudowany zestaw łamigłówek Yalta-96 (rozgałęzienia rozetki, podwójne szachy, maty po eliminacji) z podpowiedziami i śledzeniem postępów.

### Etap 8 — `v3.0` PWA, Motywy, Dostępność i Wielojęzyczność (Zrealizowane)
* [x] **PWA offline-first:** Dodanie `manifest.webmanifest`, ikon aplikacji (`192`/`512` PNG + SVG + maskable) i Service Workera z precache zasobów budowanych przez Vite umożliwiających instalację i grę offline z botami.
* [x] **Wielojęzyczność (`PL` / `EN`):** Wydzielenie słowników tłumaczeń (`src/i18n/`), wykrywanie języka przeglądarki i przełącznik języka w interfejsie (w tym tłumaczenia wszystkich 6 zadań Trenera Rozetki).
* [x] **Motywy planszy i tryb kontrastowy:** Wybór palet kolorystycznych planszy (*Drewno*, *Szmaragd*, *Ocean*, *Noc*) oraz tryb wysokiego kontrastu / przyjazny dla daltonistów (wyraźniejsze rozróżnienie Białych, Czarnych i Czerwonych).
* [x] **Dostępność WCAG:** Komunikaty `aria-live` (`polite` / `assertive`) o turze, szachu, macie i wyniku, skip-link, `:focus-visible` oraz pełna obsługa wybierania pól i wykonywania ruchów z klawiatury.

---

## 4. Checklista publikacji na GitHub Pages

* [x] Skonfigurować workflow `.github/workflows/pages.yml` uruchamiający testy (`unit`, `integration`, `e2e`) i publikację `dist/`.
* [ ] Ustawić **GitHub Actions** jako źródło w **Settings → Pages**.
* [ ] Sprawdzić wynik workflow **Test and deploy GitHub Pages** po zmianie na `main`.
* [ ] Przetestować na [stronie produkcyjnej](https://adixt.github.io/three-player-chess/) poniższe scenariusze:
  * instalację PWA, rejestrację Service Workera oraz grę offline z Botem AI po wyłączeniu sieci,
  * przełączanie języka `PL` / `EN` (i automatyczne wykrywanie `navigator.language`), motywów planszy oraz trybu wysokiego kontrastu,
  * grę z klawiatury na planszy (`Tab` → `#boardSvg` → Strzałki → `Enter`/`Spacja`) i komunikaty `aria-live`,
  * połączenie P2P między dwiema kartami/urządzeniami przez link `?room=...` oraz kod QR,
  * opcjonalne lobby gotowości („Gotowy” przed startem) i głosowane cofnięcie ruchu (*takeback*) w P2P,
  * rozgrywkę hybrydową (2 ludzi + 1 Bot AI) oraz obecność widza z tagiem `• Obserwator`,
  * wybór strategii AI (*Paranoid* / *Anti-Leader* / *BRS*), trwałą tablicę transpozycji w Workerze oraz **Trenera Rozetki** (6 łamigłówek, podpowiedzi i zapis postępów),
  * płynne animacje ruchów SVG (i brak animacji przy `prefers-reduced-motion: reduce`), kolejkowanie premove i własną kontrolę czasu z bonusem za eliminację,
  * promocję piona oraz zniknięcie pokonanego gracza po macie, czasie lub poddaniu,
  * głosowanie za remisem P2P (propozycja, odrzucenie, jednomyślna akceptacja),
  * automatyczne wykrywanie remisów (pat 1 na 1, niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie),
  * wznowienie zapisanej partii po odświeżeniu (F5), rewanż z rotacją kolorów, interaktywny Replay oraz eksport/import `FEN3` / `PGN3`,
  * zakładki mobilne (`< 980px`), pomocnik rozetki i podgląd atakujących, tryb strzałek na dotyku oraz wskaźnik pingu/przekaźnika P2P,
  * warianty zasad (*Martwe przeszkody* z szarymi pionkami `XP`, *Nagła śmierć*), ulepszone AI (*Quiescence*, *Zobrist*, książka debiutów) oraz otwieranie linku powtórki `?replay=...` w trybie obserwatora,
  * pasek ewaluacji, strzałkę silnika i wykres oceny w Replay, bilans serii rewanżów, lokalne archiwum partii (`PGN3`), utrwalanie preferencji UI oraz odzyskiwanie sesji pokoju Hosta po odświeżeniu (`F5`).
