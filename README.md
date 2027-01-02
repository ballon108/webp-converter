# WebP Converter

A macOS app for preparing photos for the web: WebP conversion, cropping to size and compression. It works locally and never uploads your photos.

![WebP Converter app window](docs/webp-app.webp)

- **Input:** JPG, PNG, HEIC, TIFF, GIF (including animated), AVIF, WebP, entire folders
- **Dimensions:** “Crop” (exact dimensions, with a separate crop for each photo) or “Resize” (keeps proportions, also for any area selected with the mouse)
- **Compression:** fixed quality or a file size limit in KB
- **Output:** originals stay unchanged, existing files are not overwritten (`photo-1.webp`), metadata (such as GPS) is removed

## Installation

Requires macOS 13.3 or later, on a Mac with Apple Silicon or Intel.

1. Download the `.dmg` file from the [latest release](https://github.com/ballon108/webp-converter/releases/latest).
2. Open it and drag **WebP Converter** to the **Applications** folder.
3. Open the app. macOS will block it the first time, because it is not notarized by Apple. Close the message.
4. Go to **System Settings → Privacy & Security**, scroll down, click **Open Anyway** and confirm.

You only need to do steps 3 and 4 once for each downloaded version.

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

To unblock it:

1. Try to open the app, then close the message from macOS.
2. Go to **System Settings → Privacy & Security** and scroll down.
3. Click **Open Anyway** next to the message about WebP Converter and confirm.

After that, the app opens normally.

## License

[MIT](LICENSE). Author: Tomasz Ballaun.
