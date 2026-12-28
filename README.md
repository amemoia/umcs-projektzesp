# MedCalendar

Baza startowa do projektu zespołowego: aplikacja webowa z kalendarzem leków, przypomnieniami i podziałem na konta pacjentów oraz lekarzy. Projekt od początku uwzględnia podstawowe wymogi RODO dla danych o zdrowiu.

## Co już działa

Pacjenci, lekarze i administratorzy mają osobne role. Hasła są haszowane asynchronicznie przez `scrypt`, a sesje siedzą w ciasteczkach `HttpOnly` (`SameSite=Lax`). Samodzielna rejestracja jest wyłączona: konta pacjentów i lekarzy tworzy administrator placówki, a domyślne konto admina można skonfigurować w pliku `.env` (`ADMIN_USERNAME`, `ADMIN_PASSWORD`).

Lekarz nie ma wyszukiwarki wszystkich użytkowników. Dostęp lekarza do pacjenta nadaje administrator placówki w panelu przypisań (sam administrator nie ma wglądu w leki ani historię dawek). Pacjent może w każdej chwili cofnąć dostęp wybranemu lekarzowi. Po przypisaniu lekarz dodaje leki (nazwa, dawka, godziny, zakres dat, uwagi) i widzi dzienny postęp przyjmowania.

Pacjent ma miesięczny kalendarz i listę dawek na wybrany dzień. Każde przyjęcie leku można oznaczyć jako wzięte, pominięte albo cofnąć. W górnym pasku działają przypomnienia o zbliżających się i zaległych dawkach, a po wyrażeniu zgody w przeglądarce również powiadomienia systemowe.

Style są celowo proste i trzymane w `public/css/tokens.css` oraz `public/css/base.css`. Zespół może je łatwo nadpisać własnym wyglądem albo przepiąć frontend na Reacta lub Vue, zostawiając gotowe API po stronie serwera.

Od strony RODO aplikacja zapisuje zgodę przy rejestracji, prowadzi dziennik dostępu do danych (audyt), pozwala pobrać kopię danych w formacie JSON (`GET /api/privacy/export`) oraz trwale usunąć konto z całą historią (`DELETE /api/privacy/account`).

## Technologie

Backend działa na Node.js (`>= 22.5`) z `express`, `zod`, `helmet`, `cookie-parser`, `express-rate-limit` oraz wbudowanym `node:sqlite`, `node:crypto` i `node:test`.

Baza danych to lokalny plik SQLite w `data/medcalendar.db`. Cała logika bazy jest zamknięta w `server/db/`, więc później łatwo ją podmienić na PostgreSQL. Frontend to zwykłe moduły ES w `public/js/` z biblioteką `fullcalendar` (serwowaną lokalnie bez bundlera) rozmawiające z REST API w JSON.

## Uruchomienie lokalne

```bash
# 1. Zainstaluj zależności
npm install

# 2. Załaduj przykładowe konta i leki (opcjonalnie)
npm run seed

# 3. Uruchom serwer developerski z automatycznym restartem
npm run dev

# 4. Otwórz w przeglądarce:
# http://127.0.0.1:3000
```

### Konta testowe (tworzone przez `npm run seed`)

| Rola | Nazwa użytkownika | Hasło |
|------|-------------------|-------|
| Administrator | `TestAdmin` (lub z `.env`) | `admin123` (lub z `.env`) |
| Lekarz | `TestDoctor` | `doctor123` |
| Pacjent | `TestPatient` | `patient123` |

Dane testowe są zmyślone. Nie wrzucaj plików `data/*.db` do repozytorium Git.

## Testy

```bash
npm test
```

## Struktura projektu

```text
umcs-projektzesp/
├── docs/
│   └── RODO.md              # Opis zabezpieczeń RODO i lista rzeczy przed wdrożeniem
├── public/                  # Frontend (HTML, proste CSS, moduły JS)
│   ├── css/
│   │   ├── tokens.css       # Zmienne kolorów, odstępów i fontów
│   │   └── base.css         # Minimalny układ i style komponentów
│   ├── js/
│   │   ├── admin.js         # Panel administratora (przypisywanie lekarzy)
│   │   ├── api.js           # Wrapper na fetch i okna potwierdzenia
│   │   ├── app.js           # Logowanie, rejestracja i nawigacja
│   │   ├── calendar.js      # Kalendarz miesięczny i lista leków pacjenta
│   │   ├── doctor.js        # Panel lekarza i przypisywanie leków
│   │   ├── privacy.js       # Zakładka RODO (eksport, audyt, dostęp, usuwanie konta)
│   │   └── reminders.js     # Przypomnienia w aplikacji i w przeglądarce
│   └── index.html
├── server/                  # Backend REST API
│   ├── db/
│   │   ├── database.js      # Połączenie z SQLite i schemat tabel
│   │   └── seed.js          # Skrypt z danymi testowymi
│   ├── middleware/
│   │   ├── audit.js         # Zapisywanie wpisów do dziennika audytu
│   │   └── auth.js          # Haszowanie haseł, sesje, sprawdzanie ról
│   ├── routes/
│   │   ├── auth.js          # /api/auth/*
│   │   ├── doses.js         # /api/doses/* i /api/schedule
│   │   ├── medications.js   # /api/medications/*
│   │   ├── patients.js      # /api/patients/* (łączenie lekarz-pacjent)
│   │   └── privacy.js       # /api/privacy/* (prawa RODO)
│   ├── utils/
│   │   └── http.js          # Parsowanie JSON i odpowiedzi HTTP
│   ├── config.js            # Konfiguracja ze zmiennych środowiskowych
│   └── index.js             # Serwer HTTP i routing
├── tests/
│   └── api.test.js          # Testy integracyjne API i kontroli dostępu RODO
├── CONTRIBUTING.md          # Zasady pracy w zespole i pomysły na zadania
└── package.json
```

## Współpraca

Zasady pracy na branchach i listę pierwszych zadań dla zespołu znajdziesz w [CONTRIBUTING.md](./CONTRIBUTING.md). Kwestie prawne i techniczne wokół RODO opisano w [docs/RODO.md](./docs/RODO.md).
