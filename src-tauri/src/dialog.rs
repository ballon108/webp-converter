//! Systemowe okno wyboru plików i folderów.

use std::path::PathBuf;

pub struct OpenDialog {
    pub title: &'static str,
    pub button: &'static str,
    pub default_dir: Option<PathBuf>,
    /// Pliki i foldery z możliwością zaznaczenia wielu. `false` oznacza wybór jednego folderu.
    pub images: bool,
}

/// Trzeba wywołać w głównym wątku. Pusta lista oznacza rezygnację.
#[cfg(target_os = "macos")]
pub fn open(dialog: &OpenDialog) -> Vec<PathBuf> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::{NSArray, NSString, NSURL};

    let Some(main_thread) = MainThreadMarker::new() else { return vec![] };
    let panel = NSOpenPanel::openPanel(main_thread);
    panel.setTitle(Some(&NSString::from_str(dialog.title)));
    panel.setPrompt(Some(&NSString::from_str(dialog.button)));
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(dialog.images);
    panel.setAllowsMultipleSelection(dialog.images);
    panel.setCanCreateDirectories(!dialog.images);
    if dialog.images {
        let types: Vec<_> = crate::files::SUPPORTED.iter().map(|ext| NSString::from_str(ext)).collect();
        #[allow(deprecated)]
        panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&types)));
    }
    if let Some(dir) = dialog.default_dir.as_ref().and_then(|dir| dir.to_str()) {
        panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(dir))));
    }
    if panel.runModal() != NSModalResponseOK {
        return vec![];
    }
    panel.URLs().iter().filter_map(|url| url.path()).map(|path| PathBuf::from(path.to_string())).collect()
}

/// Aplikacja jest na macOS. Poza nim (testy na Linuksie) wybór podaje zmienna środowiskowa.
#[cfg(not(target_os = "macos"))]
pub fn open(dialog: &OpenDialog) -> Vec<PathBuf> {
    let _ = (dialog.title, dialog.button, &dialog.default_dir);
    let name = if dialog.images { "WEBP_TEST_INPUT" } else { "WEBP_TEST_OUTPUT" };
    std::env::var_os(name).map(PathBuf::from).into_iter().collect()
}
