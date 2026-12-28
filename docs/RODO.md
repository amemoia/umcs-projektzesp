# Notatki o RODO w projekcie

Ten dokument to techniczna ściągawka dla zespołu, nie porada prawna. Przed uruchomieniem aplikacji dla prawdziwych pacjentów trzeba skonsultować się z prawnikiem lub Inspektorem Ochrony Danych (IOD).

Informacje o lekach i harmonogramie ich przyjmowania to dane dotyczące zdrowia (szczególna kategoria danych z art. 9 RODO). Wymagają ściślejszej kontroli niż zwykłe konto w sklepie czy na forum.

## Co już jest w tej bazie

Zbieramy tylko minimum danych (art. 5 ust. 1 lit. c): imię i nazwisko, nazwę użytkownika, rolę oraz wpisy o lekach i dawkach. Nie ma tu maila, numeru PESEL, adresu ani daty urodzenia.

Przy rejestracji użytkownik musi zaznaczyć wyraźną zgodę na przetwarzanie danych o zdrowiu (art. 6 ust. 1 lit. a oraz art. 9 ust. 2 lit. a). Zgoda zapisuje się w tabeli `consents` z datą i wersją polityki.

Lekarz nie może przeglądać listy wszystkich pacjentów w bazie. Powiązania lekarz-pacjent (`doctor_patients`) tworzy administrator placówki, który z kolei nie ma dostępu do danych medycznych (leków i dawek). Pacjent może cofnąć dostęp wybranemu lekarzowi w dowolnym momencie, a każdy endpoint API sprawdza sesję, rolę i aktywne powiązanie.

Wrażliwe akcje (podgląd harmonogramu, przypisanie lub zmiana leku, eksport danych, cofnięcie dostępu) trafiają do tabeli `audit_logs` bez zapisywania w logach samych nazw leków czy dawek.

Użytkownik może pobrać swoje dane w formacie JSON przez `GET /api/privacy/export` (prawo dostępu i przenoszenia danych, art. 15 i 20) oraz usunąć konto z kaskadowym skasowaniem sesji, powiązań, leków i dawek przez `DELETE /api/privacy/account` (prawo do bycia zapomnianym, art. 17).

Hasła są haszowane przez `crypto.scrypt` z losową solą, a token sesji trafia wyłącznie do ciasteczka `HttpOnly` (`SameSite=Lax`). W `localStorage` ani w adresach URL nie trzymamy żadnych danych medycznych.

## Co trzeba dorobić przed produkcją

- [ ] Wymusić HTTPS/TLS na serwerze (np. za Caddy lub Nginx), włączyć `COOKIE_SECURE=true` i nagłówek HSTS.
- [ ] Przenieść bazę z lokalnego SQLite na szyfrowany PostgreSQL z szyfrowanymi kopiami zapasowymi na serwerach w EOG.
- [ ] Rozważyć szyfrowanie pól `medications.name`, `medications.dosage` i `medications.notes` na poziomie aplikacji kluczem z KMS.
- [ ] Zastąpić roboczy tekst zgody pełną klauzulą informacyjną z art. 13 RODO (dane administratora, okres przechowywania, prawo do skargi do UODO).
- [ ] Ustalić okres przechowywania danych i automatyczne czyszczenie nieaktywnych kont oraz starych logów.
- [ ] Dodać weryfikację dwuetapową (2FA) dla lekarzy i administratorów.
- [ ] Pamiętać o przepisach medycznych: wystawianie wiążących recept w Polsce podlega pod system P1 (e-Recepta) i ustawę o prawach pacjenta. Bez formalnej certyfikacji aplikacja powinna pozostać wyłącznie narzędziem do przypomnień o lekach.
