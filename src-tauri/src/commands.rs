use std::collections::{HashMap, HashSet};
use std::fs;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::SeqCst};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::http::{Request, Response, StatusCode, header::CONTENT_TYPE};
use tauri::{AppHandle, Emitter, Manager, UriSchemeResponder, ipc};
use tempfile::TempDir;
use tokio::sync::Semaphore;

use crate::dialog::{self, OpenDialog};
use crate::error::{Error, Result};
use crate::files::{collect_images, save_without_overwrite};
use crate::processor::{DecodeCache, Source, encode, open_source, render_display};
use crate::settings::{ConvertItem, EncodeInfo, Settings};

/// Liczba zdjęć przetwarzanych naraz. Duże zdjęcie po rozpakowaniu zajmuje setki MB.
const PARALLEL: usize = 2;
const PARALLEL_READS: usize = 4;

type CommandResult<T> = std::result::Result<T, String>;

#[derive(Clone, Serialize)]
pub struct ImageInfo {
    id: String,
    name: String,
    size: u64,
    width: u32,
    height: u32,
    animated: bool,
}

struct Entry {
    path: PathBuf,
    info: ImageInfo,
    source: Source,
    output: Mutex<Option<PathBuf>>,
}

#[derive(Default, Serialize)]
pub struct AddResult {
    added: Vec<ImageInfo>,
    failed: Vec<String>,
}

#[derive(Serialize)]
pub struct ConvertSummary {
    done: usize,
    failed: usize,
    cancelled: bool,
}

pub struct AppState {
    images: Mutex<HashMap<String, Arc<Entry>>>,
    thumbs: Mutex<HashMap<String, Arc<Vec<u8>>>>,
    cache: DecodeCache,
    next_id: AtomicU64,
    output_dir: Mutex<Option<PathBuf>>,
    config_file: PathBuf,
    temp_dir: Mutex<Option<TempDir>>,
    renders: Semaphore,
    converting: AtomicBool,
    cancel_requested: AtomicBool,
}

impl AppState {
    pub fn new(app: &AppHandle) -> std::result::Result<Self, Box<dyn std::error::Error>> {
        let config_file = app.path().app_config_dir()?.join("config.json");
        let output_dir = fs::read(&config_file)
            .ok()
            .and_then(|data| serde_json::from_slice::<Value>(&data).ok())
            .and_then(|config| config["outputDir"].as_str().map(PathBuf::from));
        Ok(Self {
            images: Mutex::default(),
            thumbs: Mutex::default(),
            cache: DecodeCache::default(),
            next_id: AtomicU64::new(1),
            output_dir: Mutex::new(output_dir),
            config_file,
            temp_dir: Mutex::new(Some(tempfile::Builder::new().prefix("webp-converter-").tempdir()?)),
            renders: Semaphore::new(PARALLEL),
            converting: AtomicBool::new(false),
            cancel_requested: AtomicBool::new(false),
        })
    }

    pub fn cancel(&self) {
        self.cancel_requested.store(true, SeqCst);
    }

    pub fn reset(&self) {
        self.cancel();
        self.images.lock().unwrap().clear();
        self.thumbs.lock().unwrap().clear();
        self.cache.clear();
    }

    /// Usuwa tylko własny katalog tymczasowy z kopiami HEIC i AVIF.
    pub fn clean_up(&self) {
        drop(self.temp_dir.lock().unwrap().take());
    }

    fn entry(&self, id: &str) -> Result<Arc<Entry>> {
        let images = self.images.lock().unwrap();
        images.get(id).cloned().ok_or_else(|| Error::user("This photo is no longer on the list."))
    }

    fn add(&self, paths: &[PathBuf]) -> Result<AddResult> {
        let known: HashSet<PathBuf> =
            self.images.lock().unwrap().values().map(|entry| entry.path.clone()).collect();
        let fresh: Vec<_> = collect_images(paths).into_iter().filter(|path| !known.contains(path)).collect();
        let temp_dir = match &*self.temp_dir.lock().unwrap() {
            Some(dir) => dir.path().to_owned(),
            None => return Err(Error::other("The application is closing")),
        };

        let opened: Vec<Mutex<Option<(Source, u64)>>> = fresh.iter().map(|_| Mutex::new(None)).collect();
        for_each_parallel(fresh.len(), PARALLEL_READS, |i| {
            let result = guard(|| Ok((open_source(&fresh[i], &temp_dir)?, fs::metadata(&fresh[i])?.len())));
            *opened[i].lock().unwrap() = result.ok();
        });

        let mut result = AddResult::default();
        let mut images = self.images.lock().unwrap();
        for (path, slot) in fresh.into_iter().zip(opened) {
            let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let Some((source, size)) = slot.into_inner().unwrap() else {
                result.failed.push(name);
                continue;
            };
            let id = format!("i{}", self.next_id.fetch_add(1, SeqCst));
            let Source { width, height, animated, .. } = source;
            let info = ImageInfo { id: id.clone(), name, size, width, height, animated };
            result.added.push(info.clone());
            images.insert(id, Arc::new(Entry { path, info, source, output: Mutex::new(None) }));
        }
        Ok(result)
    }

    fn render(&self, id: &str, kind: &str) -> Result<Option<Arc<Vec<u8>>>> {
        let size = match kind {
            "thumb" => 96,
            "preview" => 1600,
            _ => return Ok(None),
        };
        let Ok(entry) = self.entry(id) else { return Ok(None) };
        if kind == "preview" {
            return Ok(Some(Arc::new(render_display(&entry.source, &self.cache, size)?)));
        }
        if let Some(data) = self.thumbs.lock().unwrap().get(id) {
            return Ok(Some(data.clone()));
        }
        // Osobna pamięć podręczna, żeby miniatury nie wypierały zdjęcia z podglądu.
        let data = Arc::new(render_display(&entry.source, &DecodeCache::default(), size)?);
        self.thumbs.lock().unwrap().insert(id.into(), data.clone());
        Ok(Some(data))
    }
}

/// Uszkodzony plik nie może zamknąć aplikacji, nawet gdy dekoder spanikuje.
fn guard<T>(work: impl FnOnce() -> Result<T>) -> Result<T> {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or_else(|_| Err(Error::other("panic")))
}

fn for_each_parallel(count: usize, limit: usize, work: impl Fn(usize) + Sync) {
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..limit.min(count) {
            scope.spawn(|| {
                loop {
                    let i = next.fetch_add(1, SeqCst);
                    if i >= count {
                        break;
                    }
                    work(i);
                }
            });
        }
    });
}

/// Ciężka praca poza głównym wątkiem, żeby okno się nie zacinało.
async fn background<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppHandle, &AppState) -> Result<T> + Send + 'static,
) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(move || guard(|| work(&app, &app.state::<AppState>())))
        .await
        .unwrap_or_else(|error| Err(Error::other(error)))
        .map_err(|error| error.message())
}

async fn show_dialog(app: &AppHandle, options: OpenDialog) -> CommandResult<Vec<PathBuf>> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = sender.send(dialog::open(&options));
    })
    .map_err(|error| Error::other(error).message())?;
    receiver.await.map_err(|error| Error::other(error).message())
}

pub fn serve_media(app: AppHandle, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    tauri::async_runtime::spawn(async move {
        let id = request.uri().host().unwrap_or_default().to_owned();
        let kind = request.uri().path().trim_matches('/').to_owned();
        let state = app.state::<AppState>();
        let _permit = state.renders.acquire().await;
        let result = background(app.clone(), move |_, state| state.render(&id, &kind)).await;
        let (status, body) = match result {
            Ok(Some(data)) => (StatusCode::OK, data.to_vec()),
            Ok(None) => (StatusCode::NOT_FOUND, vec![]),
            Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, vec![]),
        };
        let mut response = Response::new(body);
        *response.status_mut() = status;
        response.headers_mut().insert(CONTENT_TYPE, "image/webp".parse().unwrap());
        responder.respond(response);
    });
}

#[tauri::command]
pub async fn add_images(app: AppHandle, paths: Vec<PathBuf>) -> CommandResult<AddResult> {
    background(app, move |_, state| state.add(&paths)).await
}

#[tauri::command]
pub async fn pick_images(app: AppHandle) -> CommandResult<AddResult> {
    let options = OpenDialog {
        title: "Add photos or folders",
        button: "Add",
        default_dir: None,
        images: true,
    };
    let paths = show_dialog(&app, options).await?;
    background(app, move |_, state| state.add(&paths)).await
}

/// Usuwa zdjęcia wyłącznie z listy w aplikacji, nigdy z dysku.
#[tauri::command]
pub fn remove_images(state: tauri::State<AppState>, ids: Vec<String>) {
    let (mut images, mut thumbs) = (state.images.lock().unwrap(), state.thumbs.lock().unwrap());
    for id in ids {
        images.remove(&id);
        thumbs.remove(&id);
    }
}

#[tauri::command]
pub fn get_output_dir(state: tauri::State<AppState>) -> Option<PathBuf> {
    state.output_dir.lock().unwrap().clone()
}

#[tauri::command]
pub async fn choose_output_dir(app: AppHandle) -> CommandResult<Option<PathBuf>> {
    let current = app.state::<AppState>().output_dir.lock().unwrap().clone();
    let options = OpenDialog {
        title: "Output folder",
        button: "Choose",
        default_dir: current.or_else(|| app.path().picture_dir().ok()),
        images: false,
    };
    let chosen = show_dialog(&app, options).await?.into_iter().next();
    background(app, move |_, state| {
        if let Some(dir) = chosen {
            *state.output_dir.lock().unwrap() = Some(dir.clone());
            if let Some(parent) = state.config_file.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&state.config_file, json!({ "outputDir": dir }).to_string())?;
        }
        Ok(state.output_dir.lock().unwrap().clone())
    })
    .await
}

#[tauri::command]
pub async fn open_output_dir(app: AppHandle) -> CommandResult<()> {
    background(app, |_, state| {
        let Some(dir) = state.output_dir.lock().unwrap().clone() else { return Ok(()) };
        match Command::new("/usr/bin/open").arg(dir).status() {
            Ok(status) if status.success() => Ok(()),
            _ => Err(Error::user("Could not open the folder.")),
        }
    })
    .await
}

#[tauri::command]
pub async fn reveal_output(app: AppHandle, id: String) -> CommandResult<()> {
    background(app, move |_, state| {
        if let Some(file) = &*state.entry(&id)?.output.lock().unwrap() {
            Command::new("/usr/bin/open").arg("-R").arg(file).status()?;
        }
        Ok(())
    })
    .await
}

/// Odpowiedź binarna: długość opisu (u32, little-endian), opis JSON, plik WebP.
fn pack_preview(info: &EncodeInfo, data: &[u8]) -> Result<Vec<u8>> {
    let header = serde_json::to_vec(info).map_err(Error::other)?;
    let mut packed = Vec::with_capacity(4 + header.len() + data.len());
    packed.extend((header.len() as u32).to_le_bytes());
    packed.extend(header);
    packed.extend(data);
    Ok(packed)
}

#[tauri::command]
pub async fn preview(app: AppHandle, item: Value, settings: Value) -> CommandResult<ipc::Response> {
    let state = app.state::<AppState>();
    let _permit = state.renders.acquire().await;
    background(app.clone(), move |_, state| {
        let ConvertItem { id, selection } = ConvertItem::parse(item)?;
        let settings = Settings::parse(settings)?;
        let (data, info) = encode(&state.entry(&id)?.source, Some(&state.cache), &settings, selection)?;
        Ok(ipc::Response::new(pack_preview(&info, &data)?))
    })
    .await
}

#[tauri::command]
pub async fn convert(app: AppHandle, items: Vec<Value>, settings: Value) -> CommandResult<ConvertSummary> {
    background(app, move |app, state| {
        let items = items.into_iter().map(ConvertItem::parse).collect::<Result<Vec<_>>>()?;
        let settings = Settings::parse(settings)?;
        let dir = state
            .output_dir
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| Error::user("Choose an output folder."))?;
        if !dir.is_dir() {
            return Err(Error::user("The output folder does not exist. Choose another one."));
        }
        if state.converting.swap(true, SeqCst) {
            return Err(Error::user("A conversion is already running."));
        }
        state.cancel_requested.store(false, SeqCst);

        let (done, failed) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let cancelled = AtomicBool::new(false);
        let send = |event: Value| {
            let _ = app.emit("convert:event", event);
        };
        for_each_parallel(items.len(), PARALLEL, |i| {
            if state.cancel_requested.load(SeqCst) {
                cancelled.store(true, SeqCst);
                return;
            }
            let ConvertItem { id, selection } = &items[i];
            send(json!({ "id": id, "status": "processing" }));
            let result = guard(|| {
                let entry = state.entry(id)?;
                let (data, info) = encode(&entry.source, None, &settings, *selection)?;
                let target = save_without_overwrite(&dir, &entry.info.name, &data)?;
                let name = target.file_name().unwrap_or_default().to_string_lossy().into_owned();
                *entry.output.lock().unwrap() = Some(target);
                Ok((name, info))
            });
            match result {
                Ok((name, info)) => {
                    done.fetch_add(1, SeqCst);
                    send(json!({ "id": id, "status": "done", "fileName": name, "info": info }));
                }
                Err(error) => {
                    failed.fetch_add(1, SeqCst);
                    send(json!({ "id": id, "status": "error", "message": error.message() }));
                }
            }
        });
        state.converting.store(false, SeqCst);
        Ok(ConvertSummary {
            done: done.into_inner(),
            failed: failed.into_inner(),
            cancelled: cancelled.into_inner(),
        })
    })
    .await
}

#[tauri::command]
pub fn cancel_convert(state: tauri::State<AppState>) {
    state.cancel();
}
