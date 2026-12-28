# Zasady współpracy w projekcie

Projekt ma wyraźny podział na katalogi, żeby kilka osób mogło pracować równolegle bez ciągłych konfliktów w Gicie.

## Proponowany podział zadań w zespole

| Obszar | Główne pliki | Zakres |
|--------|--------------|--------|
| Wygląd i CSS | `public/css/tokens.css`, `public/css/base.css`, `public/index.html` | Własny styl, responsywność, dostępność, tryb ciemny |
| Kalendarz i przypomnienia | `public/js/calendar.js`, `public/js/reminders.js` | Widok tygodnia/dnia, drzemka przypomnień, powiadomienia |
| Panel lekarza | `public/js/doctor.js`, `server/routes/medications.js`, `server/routes/patients.js` | Szablony leków, statystyki przyjmowania, wygasanie kodów |
| Backend i RODO | `server/middleware/`, `server/routes/privacy.js`, `docs/RODO.md` | Limity logowań, 2FA, szyfrowanie, polityka retencji |

## Praca z Gitem

1. Zaktualizuj główną gałąź:
   ```bash
   git checkout main && git pull
   ```
2. Utwórz własny branch:
   ```bash
   git checkout -b feat/nazwa-funkcji
   ```
3. Przed commitem puść testy:
   ```bash
   npm test
   ```
4. Otwórz Pull Request do `main` z krótkim opisem zmian i informacją, jak je przetestować.

## Zasady w kodzie

Nie wrzucaj do Gita plików `.env` ani `data/*.db`. Nigdy nie przekazuj danych o lekach ani nazw użytkowników w adresach URL czy w `console.log`.

Każdy nowy endpoint dotykający danych pacjenta musi sprawdzić uprawnienia (własność albo aktywne połączenie lekarz-pacjent) i wywołać `logAudit(...)`.

Kolory i odstępy dopisuj w `public/css/tokens.css` zamiast wpisywać je na sztywno w JS. Do każdej nowej trasy API dopisz przypadek testowy w `tests/api.test.js`, szczególnie dla błędów autoryzacji.

## Pomysły na pierwsze zadania

- [ ] Dodać przełącznik widoku tygodnia obok widoku miesiąca w `public/js/calendar.js`.
- [ ] Dodać przycisk drzemki (15 min) w pasku przypomnień w `public/js/reminders.js`.
- [ ] Dodać możliwość dopisywania krótkiej notatki o samopoczuciu lub skutkach ubocznych przy dawce.
- [ ] Dodać eksport danych do CSV lub PDF obok JSON w `server/routes/privacy.js`.
- [ ] Zastąpić `public/css/base.css` własnym projektem graficznym zespołu.
- [ ] Dodać limit prób logowania i sprawdzanie tokenu CSRF w `server/middleware/auth.js`.
