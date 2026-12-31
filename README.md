# WebP Converter

Aplikacja na macOS do przygotowywania zdjęć na strony WWW: konwersja do WebP, kadrowanie do wymiaru i kompresja. Działa lokalnie, nie wysyła zdjęć do sieci.

- **Wejście:** JPG, PNG, HEIC, TIFF, GIF (także animowany), AVIF, WebP, całe foldery
- **Wymiary:** „Przytnij” (dokładny wymiar, kadr osobno dla każdego zdjęcia) albo „Zmniejsz” (z zachowaniem proporcji)
- **Kompresja:** stała jakość albo limit wagi w KB
- **Zapis:** oryginały zostają bez zmian, istniejące pliki nie są nadpisywane (`zdjecie-1.webp`), metadane (np. GPS) są usuwane

## Uruchomienie

Wymaga Node.js 22.12 lub nowszego.

```bash
npm install
npm run dev        # tryb deweloperski
npm run dist       # aplikacja .dmg i .zip w katalogu dist/
```

## Testy

```bash
npm run typecheck
npm test
npm run build && node tests/smoke.mjs /tmp/webp-smoke   # cała aplikacja, zrzuty w /tmp/webp-smoke/shots
```

## Struktura

| Katalog | Zawartość |
| --- | --- |
| `src/main` | okno, dostęp do plików, przetwarzanie obrazów (`processor.ts`) |
| `src/preload` | bezpieczny most między oknem a procesem głównym |
| `src/renderer` | interfejs: React + Tailwind |
| `src/shared` | typy i geometria kadru wspólne dla obu stron |

HEIC dekoduje narzędzie `sips` wbudowane w macOS, pozostałe formaty biblioteka sharp.

## Udostępnianie innym

Bez certyfikatu Apple Developer ID i notaryzacji macOS zablokuje aplikację pobraną z internetu na innym komputerze.
