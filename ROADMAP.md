# Roadmapa projektu: Szachy 3-osobowe (Yalta 96)

Dokument podsumowuje obecny stan aplikacji (`v2.1`) i wyznacza plan dalszego rozwoju wersji publikowanej na GitHub Pages. Logika gry, interfejs, bot i pokoje P2P są rozdzielone na spójne moduły SOLID w katalogu `src/`.

---

## 1. Stan obecny — co już jest zrealizowane (`v2.1`)

| Obszar | Zrealizowane funkcje |
| :--- | :--- |
| **Geometria i UI** | Fizyczna plansza 96-polowa (Yalta) w SVG, płynny obrót perspektywy (0°/120°/240°) z kompensacją pionu figur i napisów, ciemny motyw, responsywny layout z dolnymi zakładkami mobilnymi (`< 980px`). |
| **Silnik reguł (`Chess3Engine`)** | Pełny graf ruchów 96 pól, rozgałęzianie przekątnych na centralnej rozetce, symetryczne skoki skoczka, roszady, bicie w przelocie (dla obu rywali), promocja pionka (z zabezpieczeniem przed przypadkowym wyborem i opcją Anuluj/Esc), szach od obu przeciwników, zabezpieczenie przed biciem króla, eliminacja po szach-macie, czasie lub poddaniu z przeliczaniem odkrytych szachów/matów dla pozostałych graczy, rozróżnienie pata (3 os. vs remis 1 na 1), wykrywanie remisów (niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji, porozumienie graczy), konfigurowalne warianty zasad (*Klasyczny*, *Martwe przeszkody* z szarymi pionkami `XP`, *Nagła śmierć*), oś czasu (Replay timeline z pełnymi prawami roszady i `en passant` do analizy silnika), pomocnik rozetki i mapa ataków, eksport/import `FEN3` / `PGN3` (z obsługą `XP` i nagłówka `[RuleVariant]`) oraz linki do powtórek base64url (`?replay=...`). |
| **Bot AI i Analiza (Poziomy 1–8)** | Algorytm *Paranoid Alpha-Beta* wzorowany na poziomach Lichess, przeszukiwanie ciche (*Quiescence Search*), 64-bitowa tablica transpozycji (*Zobrist Hashing*) oraz lekka książka debiutów Yalta-96, działanie w Web Workerze z trybem awaryjnym w głównym wątku, leniwy analizator pozycji i całej partii (`src/ai/analysis.js`, `src/ai/analyzer.js`) zasilający 3-osobowy pasek ewaluacji, strzałkę najlepszego ruchu i wykres przewagi w Replay, konfiguracja ról (Człowiek / Bot AI), pauza, cofanie do tury człowieka, uwzględnianie remisów w ocenie, obsługa propozycji remisu oraz ignorowanie martwych przeszkód w ewaluacji. |
| **Multiplayer P2P** | Połączenia WebRTC przez **Trystero** (Nostr / MQTT z ręcznym wyborem przekaźnika) bez backendu, pokoje na link (`?room=KOD`), deterministyczny wybór i migracja Hosta, odzyskiwanie sesji pokoju Hosta po odświeżeniu (`F5`) z zachowaniem botów i otwartych miejsc dla gości, hybrydowy stolik (ludzie + boty + obserwatorzy z tagiem `• Obserwator` dla graczy bez miejsca), synchronizowane poddanie, głosowanie za remisem (z czyszczeniem głosów po zmianie miejsca lub wyjściu gracza), rewanż z rotacją kolorów i synchronizowanym bilansem serii, okresowa korekta zegarów z kompensacją RTT, diagnostyka pingu i przekaźnika, czat i szybkie przyciski dyplomacji. |
| **Funkcje szachowe i UX** | 3-osobowy zegar szachowy (`Bez limitu`, `3+2`, `5+3`, `10+5`, `15+10`) z alarmem `<30s` i dziesiątymi sekundy `<20s`, auto-zapis w `localStorage` i ekran „Wznów ostatnią grę” (w tym „Wróć do pokoju”), utrwalane preferencje UI (`dźwięk`, `auto-obrót`, `przekaźnik`, `wariant`), rewanż z rotacją kolorów i bilansem serii, lokalne archiwum zakończonych partii z otwarciem w Replay i eksportem `PGN3`, interaktywna historia (Replay kliknięciem, na wykresie oceny i klawiszami `←` / `→` / `Home` / `End`), pasek ewaluacji, strzałka podpowiedzi silnika (oddzielona od strzałek użytkownika) oraz wykres przewagi z punktem zwrotnym, modal importu/eksportu `FEN3` / `PGN3`, udostępnianie powtórki przez URL (`?replay=...`) i tryb obserwatora tylko do odczytu, pomocnik linii rozetki i podgląd „Kto atakuje”, tryb rysowania strzałek na dotyku (paleta 4 kolorów), przyciski „Poddaj się” i „Zaproponuj remis” z paskiem głosowania, licznik zbitych figur (mini-ikony SVG) i przewagi materiałowej, obsługa **Drag & Drop** (mysz i dotyk), rysowanie strzałek i kółek taktycznych prawym przyciskiem myszy (4 kolory), dźwięki Web Audio API (w tym sygnał remisu). |
| **Architektura i jakość** | Modularna architektura Clean Code / SOLID z podziałem odpowiedzialności na pakiety: `src/chess/`, `src/ai/`, `src/game/`, `src/online/` oraz `src/ui/`. |
| **Testy i publikacja** | 84 testy automatyczne (34 jednostkowe, 28 integracyjnych, 22 Playwright E2E z lokalnym testowym przekaźnikiem Nostr). Vite buduje statyczną paczkę z favikoną SVG i metatagami Open Graph, a GitHub Actions (`.github/workflows/pages.yml`) publikuje katalog `dist/` na GitHub Pages. |

---

## 2. Analiza obecnych ograniczeń i kierunków rozwoju po `v2.0`

### A. Analiza partii i trwałość historii
* **Brak oceny pozycji na żywo w Replay:** Przeglądanie historii partii nie pokazuje paska ewaluacji dla 3 graczy, sugerowanego najlepszego ruchu ani wykresu przebiegu przewagi po zakończeniu gry.
* **Brak archiwum partii i bilansu serii:** `localStorage` przechowuje tylko jedną aktywną grę — nie ma lokalnej historii rozegranych partii ani tabeli wyników w serii rewanżów.
* **Niepełne zapamiętywanie ustawień UI:** Ustawienia takie jak dźwięk, auto-obrót planszy, preferowany przekaźnik P2P czy domyślny wariant zasad nie są utrwalane między sesjami (zapisywany jest wyłącznie nick i stan bieżącej partii).
* **Brak odzyskiwania pokoju Hosta po odświeżeniu:** Mimo że `roomCode` trafia do auto-zapisu, po odświeżeniu (F5) aplikacja pomija wznawianie partii sieciowej zamiast zaproponować powrót do pokoju.

### B. Płynność rozgrywki i komfort P2P
* **Brak animacji ruchu figur:** Figury SVG przeskakują natychmiast między polami bez płynnej interpolacji.
* **Brak premove i głosowanego cofania ruchów:** W szybkich partiach przyda się kolejkowanie ruchu (*premove*), a w partiach towarzyskich online — opcja głosowanego *takeback*.
* **Brak kodu QR i lobby gotowości:** Udostępnianie pokoju odbywa się wyłącznie linkiem tekstowym, a zegar nie czeka na potwierdzenie gotowości przez wszystkich uczestników.
* **Sztywne kontrole czasu:** Dostępne są wyłącznie 5 gotowych presetów bez własnego czasu/inkrementu i bez opcjonalnego bonusu czasowego za eliminację rywala.

### C. Wydajność i inteligencja AI 3-osobowego
* **Reset tablicy transpozycji i kopiowanie stanu:** Worker tworzy nową tablicę transpozycji przy każdym ruchu, a wyszukiwanie klonuje pełny stan planszy zamiast inkrementalnego *make/unmake*.
* **Ograniczenia modelu *Paranoid*:** Bot zawsze zakłada koalicję dwóch rywali przeciwko sobie — brakuje trybu *Anti-Leader* / *Best-Reply Search* oraz dedykowanej oceny końcówek (*mop-up*).
* **Brak modułu szkoleniowego:** Brak wbudowanych zadań taktycznych i treningu specyficznej geometrii rozetki Yalta-96.

### D. Dystrybucja, personalizacja i dostępność
* **Brak PWA offline-first:** Aplikacja nie ma jeszcze `manifest.webmanifest`, ikon instalacyjnych ani Service Workera.
* **Wyłącznie język polski i jeden motyw:** Brak przełącznika `PL` / `EN`, alternatywnych motywów planszy oraz trybu wysokiego kontrastu / przyjaznego dla daltonistów.
* **Niepełna dostępność WCAG:** Brakuje komunikatów `aria-live` (np. o szachu, turze, wyniku) oraz pełnej nawigacji po planszy z klawiatury.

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

### Etap 6 — `v2.2` Płynność rozgrywki, Animacje i Komfort P2P (Najbliższe kroki)
* [ ] **Animacje ruchów SVG:** Płynne przejścia figur między polami z poszanowaniem ustawienia systemowego `prefers-reduced-motion`.
* [ ] **Premove i głosowane cofnięcie ruchu:** Kolejkowanie ruchu przed własną turą (lokalnie i online) oraz propozycja *takeback* wymagająca zgody rywali w P2P.
* [ ] **Kod QR i lobby gotowości:** Generowanie kodu QR do zaproszenia w pokoju `?room=...` oraz opcjonalny przycisk „Gotowy” przed uruchomieniem zegara.
* [ ] **Własna kontrola czasu i bonus za eliminację:** Kreator dowolnego limitu/inkrementu oraz opcjonalny bonus sekundowy po wyeliminowaniu przeciwnika.

### Etap 7 — `v2.3` Silnik AI nowej generacji i Trening Rozetki
* [ ] **Optymalizacja wyszukiwania:** Wprowadzenie *make/unmake* z inkrementalnym haszem Zobrista oraz utrzymywanie trwałej tablicy transpozycji w Web Workerze między ruchami.
* [ ] **Tryby strategii 3-osobowej i końcówki:** Opcjonalny algorytm *Anti-Leader* / *Best-Reply Search* oraz usprawniona ocena końcówek (*mop-up*).
* [ ] **Rozbudowana książka debiutów i świadomość wariantów:** Rozszerzenie książki do 4. rundy oraz dostosowanie ewaluacji AI do specyfiki *Nagłej śmierci* i *Martwych przeszkód*.
* [ ] **Zadania taktyczne i trener rozetki:** Wbudowany zestaw łamigłówek Yalta-96 (rozgałęzienia rozetki, podwójne szachy, maty po eliminacji) z podpowiedziami i śledzeniem postępów.

### Etap 8 — `v3.0` PWA, Motywy, Dostępność i Wielojęzyczność
* [ ] **PWA offline-first:** Dodanie `manifest.webmanifest`, ikon aplikacji i Service Workera umożliwiających instalację i grę offline z botami.
* [ ] **Wielojęzyczność (`PL` / `EN`):** Wydzielenie słowników tłumaczeń, wykrywanie języka przeglądarki i przełącznik języka w interfejsie.
* [ ] **Motywy planszy i tryb kontrastowy:** Wybór palet kolorystycznych planszy oraz tryb wysokiego kontrastu / przyjazny dla daltonistów (wyraźniejsze rozróżnienie Białych, Czarnych i Czerwonych).
* [ ] **Dostępność WCAG:** Komunikaty `aria-live` o turze, szachu, macie i wyniku oraz pełna obsługa wybierania pól i wykonywania ruchów z klawiatury.

---

## 4. Checklista publikacji na GitHub Pages

* [x] Skonfigurować workflow `.github/workflows/pages.yml` uruchamiający testy (`unit`, `integration`, `e2e`) i publikację `dist/`.
* [ ] Ustawić **GitHub Actions** jako źródło w **Settings → Pages**.
* [ ] Sprawdzić wynik workflow **Test and deploy GitHub Pages** po zmianie na `main`.
* [ ] Przetestować na [stronie produkcyjnej](https://adixt.github.io/three-player-chess/) poniższe scenariusze:
  * połączenie P2P między dwiema kartami/urządzeniami przez link `?room=...`,
  * rozgrywkę hybrydową (2 ludzi + 1 Bot AI) oraz obecność widza z tagiem `• Obserwator`,
  * promocję piona oraz zniknięcie pokonanego gracza po macie, czasie lub poddaniu,
  * głosowanie za remisem P2P (propozycja, odrzucenie, jednomyślna akceptacja),
  * automatyczne wykrywanie remisów (pat 1 na 1, niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie),
  * wznowienie zapisanej partii po odświeżeniu (F5), rewanż z rotacją kolorów, interaktywny Replay oraz eksport/import `FEN3` / `PGN3`,
  * zakładki mobilne (`< 980px`), pomocnik rozetki i podgląd atakujących, tryb strzałek na dotyku oraz wskaźnik pingu/przekaźnika P2P,
  * warianty zasad (*Martwe przeszkody* z szarymi pionkami `XP`, *Nagła śmierć*), ulepszone AI (*Quiescence*, *Zobrist*, książka debiutów) oraz otwieranie linku powtórki `?replay=...` w trybie obserwatora,
  * pasek ewaluacji, strzałkę silnika i wykres oceny w Replay, bilans serii rewanżów, lokalne archiwum partii (`PGN3`), utrwalanie preferencji UI oraz odzyskiwanie sesji pokoju Hosta po odświeżeniu (`F5`).
