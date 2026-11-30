# ACO! - panel treningów personalnych

Panel: https://acofitness.github.io/demo/panel.html

Aplikacja korzysta z Supabase Auth oraz serwerowego API `aco-api`. Dane biznesowe
są zapisywane w PostgreSQL; przeglądarka nie jest bazą i nie ma trybu awaryjnego
z zapisem lokalnym. Sesja Auth jest przechowywana w sessionStorage.

## Praca z kodem

- `pnpm install --frozen-lockfile`
- `pnpm test` - reguły biznesowe, filtrowanie danych, autoryzacja HTTP
- `pnpm --dir tooling/migration install --ignore-workspace --frozen-lockfile`
- `pnpm run test:database` - RLS, transakcje, konflikty rezerwacji, aktywacja
- `pnpm build` - kontrola TypeScript i statyczna strona
- `pnpm run build:server` - samodzielny plik funkcji Edge

GitHub Actions publikuje Pages po ręcznym uruchomieniu workflow. Kod publiczny
zawiera wyłącznie publiczny adres projektu i publishable key. Klucz serwerowy
pochodzi z wbudowanej zmiennej środowiskowej funkcji Supabase.

## Konta i uprawnienia

Pierwszy administrator: `admin@acofitness.pl`; hasło ustawił właściciel projektu
bezpośrednio w Supabase. Nie ma domyślnego hasła ani lokalnego administratora.
Administrator tworzy trenerów z hasłem tymczasowym; pierwsze logowanie wymaga
zmiany. Reset unieważnia istniejące sesje. Usunięcie trenera odbiera dostęp,
zachowując historię; klient musi mieć prowadzącego.

Rejestracja rezerwuje konsultację. Trener może zatwierdzić klienta od 30 minut
po jej początku, wybierając produkt i intensywność. Aktywacja zatwierdzonego konta wymaga e-maila i daty urodzenia, zgodnie z decyzją właściciela. Nie wymaga linku ani SMTP. Te dane nie stanowią silnego dowodu tożsamości; dostępne są limity prób oraz wyłączny, odporny na ponawianie zapis hasła. Role, dostęp zastępcy, ceny, limity treningów i czas są sprawdzane na serwerze.
Klient nie otrzymuje prywatnych notatek ani stawek trenerów. Administrator nie
otrzymuje cudzej prywatnej korespondencji. Administrator może zmieniać wspólny offset czasu biznesowego. Sesje Auth i zabezpieczenia używają czasu rzeczywistego.

## Rozliczenia

Zakupy korzystają z Paynow Sandbox na publicznych danych demonstracyjnych. Kwota zamówienia pochodzi z bazy, a aktywacja wymaga potwierdzenia statusu bezpośrednio w API Paynow. Rozliczenie uruchamia się po powrocie do panelu z zachowanym potwierdzeniem w sessionStorage; zamknięcie całej sesji przeglądarki przed powrotem może wymagać obsługi administratora. Automatyczne powiadomienia bramki wymagają własnego konta Paynow. Klient nie może sam zadeklarować opłaconego pakietu.

Ceny pakietów, promocje, opisy kart, dostępność, ważność, godziny dodatkowe,
wiadomości i notatki korzystają z tego samego API. Zachowano interfejs ACO!,
kadrowanie zdjęć, kalendarz oraz pionowy dziennik.

Szczegóły wdrożenia i ograniczenia: [stan migracji](docs/MIGRATION-STATUS.md).
Zasady bezpieczeństwa: [granice bezpieczeństwa](docs/SECURITY-BOUNDARIES.md).


Raport „Wyniki → Pakiety” zapisuje historię od wdrożenia 30 listopada 2026. Eksport CSV i widok do zapisania jako PDF pokazują stan na wybraną datę i godzinę. Fakturownia nie jest jeszcze podłączona; system nie generuje pozornych numerów faktur. VAT jest zapamiętywany przy zakupie, a wejścia gratis nie zmieniają wartości płatnych sesji.
