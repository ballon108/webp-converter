# WebP Converter

Aplikacja na macOS do przygotowywania zdjęć na strony WWW: konwersja do WebP, kadrowanie do wymiaru i kompresja. Działa lokalnie, nie wysyła zdjęć do sieci.

- **Wejście:** JPG, PNG, HEIC, TIFF, GIF (także animowany), AVIF, WebP, całe foldery
- **Wymiary:** „Crop” (dokładny wymiar, kadr osobno dla każdego zdjęcia) albo „Resize” (z zachowaniem proporcji, także dla dowolnego kadru zaznaczonego myszką)
- **Kompresja:** stała jakość albo limit wagi w KB
- **Zapis:** oryginały zostają bez zmian, istniejące pliki nie są nadpisywane (`zdjecie-1.webp`), metadane (np. GPS) są usuwane

## Uruchomienie

Wymaga Node.js 22.12 lub nowszego, [Rusta](https://rustup.rs) i narzędzi Xcode (`xcode-select --install`). Gotowa aplikacja działa na macOS 13.3 lub nowszym.

```bash
npm install
npm run dev        # tryb deweloperski
npm run dist       # aplikacja .app i .dmg w katalogu src-tauri/target/release/bundle/
```

## Testy

```bash
npm run typecheck
npm test           # geometria kadru (TypeScript) i przetwarzanie obrazów (Rust)
```

## Struktura

| Katalog | Zawartość |
| --- | --- |
| `src-tauri` | okno, dostęp do plików, przetwarzanie obrazów (`processor.rs`): Rust + Tauri |
| `src/renderer` | interfejs: React + Tailwind |
| `src/shared` | typy i geometria kadru |

HEIC i AVIF dekoduje narzędzie `sips` wbudowane w macOS, pozostałe formaty biblioteka `image`, a WebP zapisuje `libwebp`.

## Udostępnianie innym

Bez certyfikatu Apple Developer ID i notaryzacji macOS zablokuje aplikację pobraną z internetu na innym komputerze.

## Licencja

[MIT](LICENSE). Autor: Tomasz Ballaun.
