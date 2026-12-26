# Roadmapa projektu: Szachy 3-osobowe (Yalta 96)

Dokument podsumowuje obecny stan aplikacji (`index.html`, `style.css`, `app.js` / `szachy_3_osobowe.html`), identyfikuje braki techniczne i funkcjonalne oraz wyznacza plan rozwoju w kierunku wersji produkcyjnej na GitHub Pages.

---

## 1. Stan obecny — co już jest zrealizowane

| Obszar | Zrealizowane funkcje |
| :--- | :--- |
| **Geometria i UI** | Fizyczna plansza 96-polowa (Yalta) w SVG, płynny obrót perspektywy (0°/120°/240°) z kompensacją pionu figur i napisów, ciemny motyw, responsywny layout. |
| **Silnik reguł (`Chess3Engine`)** | Pełny graf ruchów 96 pól, rozgałęzianie przekątnych na centralnej rozetce, symetryczne skoki skoczka, roszady, bicie w przelocie (dla obu rywali), promocja pionka (z zabezpieczeniem przed przypadkowym wyborem i opcją Anuluj/Esc), szach od obu przeciwników, eliminacja po szach-macie lub przekroczeniu czasu z całkowitym znikaniem pokonanego gracza. |
| **Bot AI (Poziomy 1–8)** | Algorytm *Paranoid Alpha-Beta* wzorowany na poziomach Lichess, działający w tle w inline Web Workerze (z bezpiecznym fallbackiem), konfiguracja ról (Człowiek / Bot AI), pauza, cofanie do tury człowieka, statystyki (głębokość, węzły, ocena). |
| **Multiplayer P2P** | Połączenia WebRTC przez **Trystero** (Nostr + fallback MQTT) bez backendu, pokoje na link (`?room=KOD`), deterministyczny wybór i migracja Hosta, hybrydowy stolik (ludzie + boty + obserwatorzy), czat i szybkie przyciski dyplomacji. |
| **Funkcje szachowe i UX** | 3-osobowy zegar szachowy (`Bez limitu`, `3+2`, `5+3`, `10+5`, `15+10`) z alarmem `<30s` i dziesiątymi sekundy `<20s`, licznik zbitych figur (mini-ikony SVG) i przewagi materiałowej, obsługa **Drag & Drop** (mysz i dotyk), rysowanie strzałek i kółek taktycznych prawym przyciskiem myszy (4 kolory), dźwięki Web Audio API. |
| **Publikacja** | Gotowa paczka 3 plików (`index.html`, `style.css`, `app.js`) bez narzędzi budowania, z favikoną SVG i metatagami Open Graph pod GitHub Pages. |

---

## 2. Analiza braków — czego jeszcze nie ma

### A. Luki w regułach i silniku gry (Priorytet krytyczny)
* **Pat w końcówce 1 na 1:** Obecnie brak legalnych ruchów zawsze eliminuje gracza. Gdy na planszy zostaje już tylko dwóch graczy, pat powinien kończyć partię **remisem**, a nie przyznawać wygraną przeciwnikowi.
* **Automatyczne warunki remisu:** Brak wykrywania:
  * **niewystarczającego materiału** (np. K vs K, K+B vs K, K+N vs K), co w grze z botami może prowadzić do nieskończonych końcówek,
  * **trzykrotnego powtórzenia pozycji**,
  * **zasady 50 ruchów** (bez bicia i ruchu pionkiem).
* **Akcje „Poddaj się” i „Zaproponuj remis”:** Brak możliwości dobrowolnej rezygnacji z partii (z natychmiastowym zniknięciem figur gracza) oraz głosowania za remisem (wymagającego zgody wszystkich żywych graczy).
* **Szach z odsłony po eliminacji:** Gdy gracz odpada na czas lub się poddaje i jego figury znikają, może odsłonić linię ataku jednego rywala na króla drugiego. Silnik powinien po każdej eliminacji ponownie przeliczać stan szacha/mata dla wszystkich pozostałych graczy.

### B. Stabilność P2P i trwałość stanu
* **Brak auto-zapisu (`localStorage`):** Odświeżenie karty (F5) przerywa długą partię lokalną lub resetuje stan Hosta w pokoju P2P.
* **Brak przycisku „Rewanż”:** Po zakończeniu partii online gracze muszą ręcznie resetować grę i przesiadać się na inne kolory.
* **Synchronizacja zegarów pod kątem lagu:** Czas odliczany jest lokalnie na każdym kliencie; przy większym opóźnieniu sieciowym może dochodzić do rozjazdu o 1–2 sekundy bez okresowej korekty timestampem od Hosta.
* **Diagnostyka WebRTC:** Brak informacji o jakości połączenia oraz ręcznego przełącznika przekaźnika sygnalizacji (Nostr / MQTT) w razie problemów z NAT/LTE.

### C. Analiza, UX i urządzenia mobilne
* **Brak trybu Replay (przewijania historii):** Lista ruchów jest tylko do odczytu — nie można kliknąć wcześniejszego ruchu ani użyć strzałek `←` / `→`, aby obejrzeć przebieg partii.
* **Brak eksportu/importu partii (`PGN3` / `FEN3`):** Niemożliwe jest skopiowanie zapisu partii lub wklejenie konkretnej pozycji do analizy.
* **Brak wspomagania rozetki dla nowych graczy:** Centralne 6 pól jest trudne do opanowania; brakuje opcjonalnego trybu podświetlania rozgałęzionych przekątnych lub zagrożonych pól (np. kolorowe kropki atakujących).
* **Komfort na ekranach dotykowych (Mobile):** Na telefonie brakuje prawego przycisku myszy (strzałki taktyczne są niedostępne), a długi panel boczny wymaga przewijania zamiast kompaktowych zakładek.

### D. Rozwój Bota AI
* **Efekt horyzontu:** Brak przeszukiwania cichego (*Quiescence Search*) dla sekwencji bić, przez co bot na niższych/średnich poziomach potrafi przeoczyć odbicie na końcu głębokości.
* **Brak tablicy transpozycji (Zobrist Hashing):** Powtarzające się pozycje w drzewie są przeliczane wielokrotnie.
* **Brak książki debiutów:** Bot zawsze liczy pierwsze ruchy od zera, co spowalnia otwarcie i zmniejsza różnorodność partii.

---

## 3. Plan rozwoju (Roadmapa)

### Etap 1 — `v1.0` Stabilność reguł i publikacja (Najbliższe kroki)
* [ ] **Poprawka pata 1v1:** Rozróżnienie pata w 3 osoby (eliminacja/pauza) od pata w 2 osoby (remis).
* [ ] **Wykrywanie remisów:** Niewystarczający materiał, zasada 50 ruchów, trzykrotne powtórzenie pozycji.
* [ ] **Przyciski „Poddaj się” i „Remis”:** Pełna obsługa lokalna oraz głosowanie P2P w pokoju online.
* [ ] **Przeliczanie szacha po eliminacji:** Weryfikacja odkrytych szachów/matów po zniknięciu figur gracza, który przegrał na czas lub się poddał.
* [ ] **Wdrożenie na GitHub Pages:** Publikacja rozpakowanych 3 plików (`index.html`, `style.css`, `app.js`) na gałęzi `main` i weryfikacja działania P2P po HTTPS.

### Etap 2 — `v1.1` Trwałość stanu, Rewanż i Analiza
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

1. Utworzyć repozytorium na GitHubie (np. `szachy-3-osobowe`).
2. Wrzucić do katalogu głównego pliki `index.html`, `style.css`, `app.js` oraz niniejszy `roadmap.md`.
3. Włączyć **Settings → Pages → Source: Deploy from a branch (`main` / `/ (root)`)**.
4. Przetestować na żywym adresie `https://<twoj-nick>.github.io/szachy-3-osobowe/`:
   * połączenie P2P między dwiema kartami/urządzeniami przez link `?room=...`,
   * rozgrywkę hybrydową (2 ludzi + 1 Bot AI),
   * promocję piona oraz zniknięcie pokonanego gracza po macie/czasie.