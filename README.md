# WebP Converter

A macOS app for preparing photos for the web: WebP conversion, cropping to size and compression. It works locally and never uploads your photos.

![WebP Converter app window](docs/webp-app.webp)

- **Input:** JPG, PNG, HEIC, TIFF, GIF (including animated), AVIF, WebP, entire folders
- **Dimensions:** “Crop” (exact dimensions, with a separate crop for each photo) or “Resize” (keeps proportions, also for any area selected with the mouse)
- **Compression:** fixed quality or a file size limit in KB
- **Output:** originals stay unchanged, existing files are not overwritten (`photo-1.webp`), metadata (such as GPS) is removed

## Getting started

Requires Node.js 22.12 or later, [Rust](https://rustup.rs) and the Xcode command line tools (`xcode-select --install`). The built app runs on macOS 13.3 or later.

```bash
npm install
npm run dev        # development mode
npm run dist       # .app and .dmg in src-tauri/target/release/bundle/
```

## Tests

```bash
npm run typecheck
npm test           # crop geometry (TypeScript) and image processing (Rust)
```

## Structure

| Directory | Contents |
| --- | --- |
| `src-tauri` | window, file access, image processing (`processor.rs`): Rust + Tauri |
| `src/renderer` | interface: React + Tailwind |
| `src/shared` | types and crop geometry |

HEIC and AVIF are decoded by `sips`, a tool built into macOS, other formats by the `image` library, and WebP files are written by `libwebp`.

## Sharing with others

Without an Apple Developer ID certificate and notarization, macOS will block the app when it is downloaded from the internet on another computer.

## License

[MIT](LICENSE). Author: Tomasz Ballaun.
