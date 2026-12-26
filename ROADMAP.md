# Roadmapa projektu: Szachy 3-osobowe (Yalta 96)

Dokument podsumowuje obecny stan aplikacji i wyznacza plan rozwoju wersji publikowanej na GitHub Pages. Logika gry, interfejs, bot i pokoje P2P są w osobnych modułach w katalogu `src/`.

---

## 1. Stan obecny — co już jest zrealizowane

| Obszar | Zrealizowane funkcje |
| :--- | :--- |
| **Geometria i UI** | Fizyczna plansza 96-polowa (Yalta) w SVG, płynny obrót perspektywy (0°/120°/240°) z kompensacją pionu figur i napisów, ciemny motyw, responsywny layout. |
| **Silnik reguł (`Chess3Engine`)** | Pełny graf ruchów 96 pól, rozgałęzianie przekątnych na centralnej rozetce, symetryczne skoki skoczka, roszady, bicie w przelocie (dla obu rywali), promocja pionka (z zabezpieczeniem przed przypadkowym wyborem i opcją Anuluj/Esc), szach od obu przeciwników, zabezpieczenie przed biciem króla, eliminacja po szach-macie, czasie lub poddaniu z przeliczaniem odkrytych szachów/matów dla pozostałych graczy, rozróżnienie pata (3 os. vs remis 1 na 1), wykrywanie remisów (niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji, porozumienie graczy). |
| **Bot AI (Poziomy 1–8)** | Algorytm *Paranoid Alpha-Beta* wzorowany na poziomach Lichess, działający w Web Workerze z trybem awaryjnym w głównym wątku, konfiguracja ról (Człowiek / Bot AI), pauza, cofanie do tury człowieka, uwzględnianie remisów w ocenie i obsługa propozycji remisu. |
| **Multiplayer P2P** | Połączenia WebRTC przez **Trystero** (Nostr + fallback MQTT) bez backendu, pokoje na link (`?room=KOD`), deterministyczny wybór i migracja Hosta, hybrydowy stolik (ludzie + boty + obserwatorzy), synchronizowane poddanie i głosowanie za remisem (z czyszczeniem głosów po zmianie miejsca lub wyjściu gracza), czat i szybkie przyciski dyplomacji. |
| **Funkcje szachowe i UX** | 3-osobowy zegar szachowy (`Bez limitu`, `3+2`, `5+3`, `10+5`, `15+10`) z alarmem `<30s` i dziesiątymi sekundy `<20s`, przyciski „Poddaj się” i „Zaproponuj remis” z paskiem głosowania, licznik zbitych figur (mini-ikony SVG) i przewagi materiałowej, obsługa **Drag & Drop** (mysz i dotyk), rysowanie strzałek i kółek taktycznych prawym przyciskiem myszy (4 kolory), dźwięki Web Audio API (w tym sygnał remisu). |
| **Testy i publikacja** | Trzy poziomy testów (jednostkowe, integracyjne, Playwright E2E z testowym przekaźnikiem Nostr). Vite buduje statyczną paczkę z favikoną SVG i metatagami Open Graph, a GitHub Actions (`.github/workflows/pages.yml`) publikuje katalog `dist/` na GitHub Pages. |

---

## 2. Analiza braków — czego jeszcze nie ma

### A. Stabilność P2P i trwałość stanu
* **Brak auto-zapisu (`localStorage`):** Odświeżenie karty (F5) przerywa długą partię lokalną lub resetuje stan Hosta w pokoju P2P.
* **Brak przycisku „Rewanż”:** Po zakończeniu partii online gracze muszą ręcznie resetować grę i przesiadać się na inne kolory.
* **Synchronizacja zegarów pod kątem lagu:** Czas odliczany jest lokalnie na każdym kliencie; przy większym opóźnieniu sieciowym może dochodzić do rozjazdu o 1–2 sekundy bez okresowej korekty timestampem od Hosta.
* **Diagnostyka WebRTC:** Brak informacji o jakości połączenia oraz ręcznego przełącznika przekaźnika sygnalizacji (Nostr / MQTT) w razie problemów z NAT/LTE.

### B. Analiza, UX i urządzenia mobilne
* **Brak trybu Replay (przewijania historii):** Lista ruchów jest tylko do odczytu — nie można kliknąć wcześniejszego ruchu ani użyć strzałek `←` / `→`, aby obejrzeć przebieg partii.
* **Brak eksportu/importu partii (`PGN3` / `FEN3`):** Niemożliwe jest skopiowanie zapisu partii lub wklejenie konkretnej pozycji do analizy.
* **Brak wspomagania rozetki dla nowych graczy:** Centralne 6 pól jest trudne do opanowania; brakuje opcjonalnego trybu podświetlania rozgałęzionych przekątnych lub zagrożonych pól (np. kolorowe kropki atakujących).
* **Komfort na ekranach dotykowych (Mobile):** Na telefonie brakuje prawego przycisku myszy (strzałki taktyczne są niedostępne), a długi panel boczny wymaga przewijania zamiast kompaktowych zakładek.

### C. Rozwój Bota AI
* **Efekt horyzontu:** Brak przeszukiwania cichego (*Quiescence Search*) dla sekwencji bić, przez co bot na niższych/średnich poziomach potrafi przeoczyć odbicie na końcu głębokości.
* **Brak tablicy transpozycji (Zobrist Hashing):** Powtarzające się pozycje w drzewie są przeliczane wielokrotnie.
* **Brak książki debiutów:** Bot zawsze liczy pierwsze ruchy od zera, co spowalnia otwarcie i zmniejsza różnorodność partii.

---

## 3. Plan rozwoju (Roadmapa)

### Etap 1 — `v1.0` Stabilność reguł i publikacja (Zrealizowane)
* [x] **Poprawka pata 1v1:** Rozróżnienie pata w 3 osoby (eliminacja/pauza) od pata w 2 osoby (remis).
* [x] **Wykrywanie remisów:** Niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji.
* [x] **Przyciski „Poddaj się” i „Remis”:** Pełna obsługa lokalna oraz głosowanie P2P w pokoju online.
* [x] **Przeliczanie szacha po eliminacji:** Weryfikacja odkrytych szachów/matów po zniknięciu figur gracza, który przegrał na czas lub się poddał.
* [x] **Automatyzacja publikacji na GitHub Pages** przez GitHub Actions po przejściu trzech poziomów testów.

### Etap 2 — `v1.1` Trwałość stanu, Rewanż i Analiza (Najbliższe kroki)
* [ ] **Auto-zapis w `localStorage`:** Automatyczne zapisywanie stanu partii po każdym ruchu i ekran „Wznów ostatnią grę” po odświeżeniu.
* [ ] **Rewanż z rotacją kolorów:** Przycisk po zakończeniu partii, który automatycznie przesuwa graczy (Białe → Czarne → Czerwone) i startuje nową rundę.
* [ ] **Interaktywna historia (Replay):** Przewijanie partii kliknięciem na ruch lub klawiszami `←` / `→` / `Home` / `End`.
* [ ] **Eksport i import (`PGN3` / `FEN3`):** Kopiowanie zapisu partii do schowka oraz wklejanie pozycji do analizy.

### Etap 3 — `v1.2` Mobile UX i Czytelność Planszy
* [ ] **Zakładki mobilne:** Na ekranach `< 980px` zwinięcie panelu bocznego do dolnych zakładek (*Gracze / P2P / Czat / Historia / AI*).
* [ ] **Pomocnik rozetki:** Opcjonalny przełącznik „Pokaż linie rozetki” i podgląd „Kto atakuje to pole”.
* [ ] **Strzałki na dotyku:** Opcjonalny przycisk „Tryb rysowania strzałek” dla użytkowników telefonów i tabletów.
* [ ] **Korekta zegarów P2P:** Okresowa synchronizacja czasu z timestampem Hosta + wskaźnik pingu/połączenia.

### Etap 4 — `v2.0` Zaawansowane AI i Tryby Turniejowe
* [ ] **Ulepszenie silnika AI:** Dodanie *Quiescence Search* (bicia na liściach), tablicy transpozycji (Zobrist) i lekkiej książki debiutów.
* [ ] **Konfigurowalne warianty zasad:** Przełącznik przed startem partii:
  * *Klasyczny* (figury zmatowanego znikają — obecny domyślny),
  * *Martwe przeszkody* (figury zmatowanego zostają jako szare pionki do bicia),
  * *Nagła śmierć* (pierwszy mat natychmiast kończy partię — eliminuje *kingmaking*).
* [ ] **Tryb obserwatora i link do powtórki:** Możliwość dzielenia się zakończoną partią przez zakodowany parametr w URL.

---

## 4. Checklista publikacji na GitHub Pages

* [x] Skonfigurować workflow `.github/workflows/pages.yml` uruchamiający testy (`unit`, `integration`, `e2e`) i publikację `dist/`.
* [ ] Ustawić **GitHub Actions** jako źródło w **Settings → Pages**.
* [ ] Sprawdzić wynik workflow **Test and deploy GitHub Pages** po zmianie na `main`.
* [ ] Przetestować na [stronie produkcyjnej](https://adixt.github.io/three-player-chess/) poniższe scenariusze:
  * połączenie P2P między dwiema kartami/urządzeniami przez link `?room=...`,
  * rozgrywkę hybrydową (2 ludzi + 1 Bot AI),
  * promocję piona oraz zniknięcie pokonanego gracza po macie, czasie lub poddaniu,
  * głosowanie za remisem P2P (propozycja, odrzucenie, jednomyślna akceptacja),
  * automatyczne wykrywanie remisów (pat 1 na 1, niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie).
