use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};

pub const SUPPORTED: [&str; 10] =
    ["jpg", "jpeg", "png", "webp", "gif", "avif", "tif", "tiff", "heic", "heif"];

pub fn extension(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Klucz sortowania: polskie litery po swoich odpowiednikach, liczby według wartości.
fn sort_key(name: &str) -> Vec<(u32, u64)> {
    let mut key = Vec::new();
    let mut chars = name.chars().flat_map(char::to_lowercase).peekable();
    while let Some(c) = chars.next() {
        if let Some(digit) = c.to_digit(10) {
            let mut number = u64::from(digit);
            while let Some(next) = chars.peek().and_then(|c| c.to_digit(10)) {
                number = number.saturating_mul(10).saturating_add(u64::from(next));
                chars.next();
            }
            key.push(('0' as u32, number));
            continue;
        }
        let (base, order) = match c {
            'ą' => ('a', 1),
            'ć' => ('c', 1),
            'ę' => ('e', 1),
            'ł' => ('l', 1),
            'ń' => ('n', 1),
            'ó' => ('o', 1),
            'ś' => ('s', 1),
            'ź' => ('z', 1),
            'ż' => ('z', 2),
            other => (other, 0),
        };
        key.push((base as u32, order));
    }
    key
}

fn walk(dir: &Path, add: &mut impl FnMut(PathBuf)) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_cached_key(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        (sort_key(&name), name)
    });
    for entry in entries {
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        match entry.file_type() {
            Ok(kind) if kind.is_dir() => walk(&path, add),
            Ok(kind) if kind.is_file() && SUPPORTED.contains(&extension(&path).as_str()) => add(path),
            _ => {}
        }
    }
}

/// Zamienia pliki i foldery na płaską listę obsługiwanych obrazów. Pomija ukryte i dowiązania.
pub fn collect_images(paths: &[PathBuf]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    let mut add = |path: PathBuf| {
        if seen.insert(path.clone()) {
            found.push(path);
        }
    };
    for path in paths {
        match fs::metadata(path) {
            Ok(info) if info.is_dir() => walk(path, &mut add),
            Ok(info) if info.is_file() => add(path.clone()),
            _ => {}
        }
    }
    found
}

/// Zapisuje pod pierwszą wolną nazwą. `create_new` gwarantuje, że nic nie zostanie nadpisane.
pub fn save_without_overwrite(dir: &Path, original_name: &str, data: &[u8]) -> Result<PathBuf> {
    let name = Path::new(original_name).file_stem().unwrap_or_default().to_string_lossy();
    for i in 0..10_000 {
        let target = dir.join(if i == 0 { format!("{name}.webp") } else { format!("{name}-{i}.webp") });
        match OpenOptions::new().write(true).create_new(true).open(&target) {
            Ok(mut file) => {
                file.write_all(data)?;
                return Ok(target);
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
    }
    Err(Error::user("No free file name in the output folder."))
}
