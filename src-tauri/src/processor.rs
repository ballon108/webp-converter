use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::codecs::{gif::GifDecoder, webp::WebPDecoder};
use image::metadata::{LoopCount, Orientation};
use image::{
    AnimationDecoder, DynamicImage, ExtendedColorType, Frames, ImageDecoder, ImageFormat, ImageReader,
    RgbaImage,
};
use moxcms::{ColorProfile, DataColorSpace, Layout, TransformOptions};

use crate::error::{Error, Result};
use crate::files::extension;
use crate::settings::{
    CompressionMode, EncodeInfo, MAX_DIMENSION, Rect, ResizeMode, Selection, Settings, area_to_pixels,
    crop_to_pixels,
};
use crate::webp::{self, Frame, Picture};

const MIN_QUALITY: u32 = 10;
const MAX_AUTO_QUALITY: u32 = 90;
/// Ochrona przed plikami, które po rozpakowaniu zajęłyby całą pamięć.
const MAX_PIXELS: u64 = 268_402_689;

#[derive(Clone, Debug)]
pub struct Source {
    /// Plik, który czyta dekoder. Dla HEIC i AVIF jest to tymczasowa kopia z `sips`.
    pub file: PathBuf,
    pub width: u32,
    pub height: u32,
    pub animated: bool,
}

/// Dekoduje przez ImageIO (narzędzie `sips` wbudowane w macOS) i przelicza kolory na sRGB.
fn convert_with_sips(file: &Path, temp_dir: &Path) -> Result<PathBuf> {
    if !cfg!(target_os = "macos") {
        return Err(Error::user("HEIC files work only on macOS."));
    }
    // PNG zachowuje przezroczystość AVIF, a TIFF zapisuje się szybciej.
    let format = if extension(file) == "avif" { "png" } else { "tiff" };
    let target = tempfile::Builder::new()
        .suffix(&format!(".{format}"))
        .tempfile_in(temp_dir)?
        .into_temp_path()
        .keep()
        .map_err(Error::other)?;
    let output = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", format, "--matchTo", "/System/Library/ColorSync/Profiles/sRGB Profile.icc"])
        .arg(file)
        .arg("--out")
        .arg(&target)
        .output()?;
    if !output.status.success() || fs::metadata(&target)?.len() == 0 {
        return Err(Error::other(String::from_utf8_lossy(&output.stderr)));
    }
    Ok(target)
}

fn reader(file: &Path) -> Result<ImageReader<BufReader<File>>> {
    let mut reader = ImageReader::open(file)?.with_guessed_format()?;
    reader.no_limits();
    Ok(reader)
}

fn frames(file: &Path) -> Result<(Frames<'static>, u32)> {
    let input = BufReader::new(File::open(file)?);
    let loops = |count| match count {
        LoopCount::Infinite => 0,
        LoopCount::Finite(n) => n.get(),
    };
    if reader(file)?.format() == Some(ImageFormat::Gif) {
        // GIF bez tego rozszerzenia odtwarza się raz.
        let looped = fs::read(file)?.windows(11).any(|w| w == b"NETSCAPE2.0" || w == b"ANIMEXTS1.0");
        let decoder = GifDecoder::new(input)?;
        let count = if looped { loops(decoder.loop_count()) } else { 1 };
        Ok((decoder.into_frames(), count))
    } else {
        let decoder = WebPDecoder::new(input)?;
        let count = loops(decoder.loop_count());
        Ok((decoder.into_frames(), count))
    }
}

fn is_animated(file: &Path, format: Option<ImageFormat>) -> Result<bool> {
    Ok(match format {
        Some(ImageFormat::Gif) => frames(file)?.0.take(2).filter(|frame| frame.is_ok()).count() > 1,
        Some(ImageFormat::WebP) => WebPDecoder::new(BufReader::new(File::open(file)?))?.has_animation(),
        _ => false,
    })
}

fn swaps_sides(orientation: Orientation) -> bool {
    use Orientation::*;
    matches!(orientation, Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH)
}

/// Czyta wymiary bez dekodowania pikseli. Drugi element mówi, czy kolory wymagają `sips`.
fn probe(file: &Path) -> Result<(Source, bool)> {
    let reader = reader(file)?;
    let format = reader.format();
    let mut decoder = reader.into_decoder()?;
    let (mut width, mut height) = decoder.dimensions();
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(Error::other("Unsupported image size"));
    }
    let animated = is_animated(file, format)?;
    if !animated && swaps_sides(decoder.orientation()?) {
        (width, height) = (height, width);
    }
    // Bajty 16–19 profilu ICC to przestrzeń barw. CMYK i szarości przelicza ImageIO.
    let special_icc = decoder
        .icc_profile()
        .ok()
        .flatten()
        .is_some_and(|icc| icc.get(16..20).is_some_and(|space| space != b"RGB "));
    let special = special_icc
        || matches!(
            decoder.original_color_type(),
            ExtendedColorType::Cmyk8 | ExtendedColorType::Cmyk16
        );
    Ok((Source { file: file.into(), width, height, animated }, special))
}

pub fn open_source(path: &Path, temp_dir: &Path) -> Result<Source> {
    let mac = cfg!(target_os = "macos");
    if matches!(extension(path).as_str(), "heic" | "heif" | "avif") {
        return Ok(probe(&convert_with_sips(path, temp_dir)?)?.0);
    }
    let probed = probe(path).and_then(|(source, special)| {
        // Nagłówek TIFF nie zdradza, czy umiemy odczytać piksele, więc sprawdzamy od razu.
        if matches!(extension(path).as_str(), "tif" | "tiff") {
            decode(&source)?;
        }
        Ok((source, special))
    });
    match probed {
        Ok((source, special)) if special && !source.animated && mac => {
            match convert_with_sips(path, temp_dir).and_then(|file| probe(&file)) {
                Ok((converted, _)) => Ok(converted),
                Err(_) => Ok(source),
            }
        }
        Ok((source, _)) => Ok(source),
        // Rzadkie odmiany formatów (np. nietypowy TIFF) potrafi odczytać ImageIO.
        Err(Error::Other(_)) if mac => Ok(probe(&convert_with_sips(path, temp_dir)?)?.0),
        Err(error) => Err(error),
    }
}

/// Przelicza piksele z osadzonego profilu (np. Display P3 z iPhone'a) na sRGB.
fn to_srgb(image: &mut RgbaImage, icc: &[u8]) {
    let Ok(profile) = ColorProfile::new_from_slice(icc) else { return };
    if profile.color_space != DataColorSpace::Rgb {
        return;
    }
    let srgb = ColorProfile::new_srgb();
    let Ok(transform) =
        profile.create_transform_8bit(Layout::Rgba, &srgb, Layout::Rgba, TransformOptions::default())
    else {
        return;
    };
    let row = image.width() as usize * 4;
    let mut input = vec![0; row];
    for line in image.chunks_exact_mut(row) {
        input.copy_from_slice(line);
        if transform.transform(&input, line).is_err() {
            line.copy_from_slice(&input);
        }
    }
}

/// Zdjęcie (albo pierwsza klatka) obrócone zgodnie z EXIF, w sRGB.
fn decode(source: &Source) -> Result<RgbaImage> {
    if source.animated {
        let frame = frames(&source.file)?.0.next().ok_or_else(|| Error::other("No frames"))??;
        return Ok(frame.into_buffer());
    }
    let mut decoder = reader(&source.file)?.into_decoder()?;
    let orientation = decoder.orientation()?;
    let icc = decoder.icc_profile().ok().flatten();
    let mut image = DynamicImage::from_decoder(decoder)?;
    image.apply_orientation(orientation);
    let mut image = image.into_rgba8();
    if let Some(icc) = icc {
        to_srgb(&mut image, &icc);
    }
    Ok(image)
}

/// Pamięta ostatnio rozpakowane zdjęcie, żeby podgląd reagował szybko na zmiany ustawień.
#[derive(Default)]
pub struct DecodeCache(Mutex<Option<(PathBuf, SystemTime, Arc<RgbaImage>)>>);

impl DecodeCache {
    pub fn decode(&self, source: &Source) -> Result<Arc<RgbaImage>> {
        let modified = fs::metadata(&source.file)?.modified()?;
        if let Some((file, time, image)) = &*self.0.lock().unwrap()
            && *file == source.file
            && *time == modified
        {
            return Ok(image.clone());
        }
        let image = Arc::new(decode(source)?);
        *self.0.lock().unwrap() = Some((source.file.clone(), modified, image.clone()));
        Ok(image)
    }

    pub fn clear(&self) {
        *self.0.lock().unwrap() = None;
    }
}

struct Plan {
    rect: Rect,
    width: u32,
    height: u32,
}

/// Największy wymiar o tych samych proporcjach, mieszczący się w podanym.
fn fit_inside(
    width: u32,
    height: u32,
    max_w: Option<f64>,
    max_h: Option<f64>,
    enlarge: bool,
) -> (u32, u32) {
    let (w, h) = (f64::from(width), f64::from(height));
    let scale = (max_w.unwrap_or(f64::INFINITY) / w).min(max_h.unwrap_or(f64::INFINITY) / h);
    let scale = if enlarge && scale.is_finite() { scale } else { scale.min(1.0) };
    (((w * scale).round() as u32).max(1), ((h * scale).round() as u32).max(1))
}

fn plan(source: &Source, settings: &Settings, selection: Selection) -> Result<Plan> {
    let (rect, (width, height)) = match (settings.mode, settings.width, settings.height) {
        (ResizeMode::Crop, Some(w), Some(h)) => {
            let rect = crop_to_pixels(source.width, source.height, w / h, selection.crop);
            let keep = !settings.enlarge && f64::from(rect.width) < w;
            (rect, if keep { (rect.width, rect.height) } else { (w as u32, h as u32) })
        }
        (_, w, h) => {
            let rect = match selection.area {
                Some(area) => area_to_pixels(source.width, source.height, area),
                None => Rect { x: 0, y: 0, width: source.width, height: source.height },
            };
            (rect, fit_inside(rect.width, rect.height, w, h, settings.enlarge))
        }
    };
    if width.max(height) > MAX_DIMENSION {
        return Err(Error::user(format!(
            "WebP allows at most {MAX_DIMENSION} px per side. Enter a smaller size."
        )));
    }
    Ok(Plan { rect, width, height })
}

fn resize(image: &RgbaImage, plan: &Plan) -> Result<Vec<u8>> {
    let Rect { x, y, width, height } = plan.rect;
    if (width, height) == (plan.width, plan.height) && (width, height) == image.dimensions() {
        return Ok(image.as_raw().clone());
    }
    let input = ImageRef::new(image.width(), image.height(), image.as_raw(), PixelType::U8x4)
        .map_err(Error::other)?;
    let mut output = Image::new(plan.width, plan.height, PixelType::U8x4);
    let enlarging = plan.width > width || plan.height > height;
    let filter = if enlarging { FilterType::CatmullRom } else { FilterType::Lanczos3 };
    let options = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(filter))
        .crop(x.into(), y.into(), width.into(), height.into());
    Resizer::new().resize(&input, &mut output, &options).map_err(Error::other)?;
    Ok(output.into_vec())
}

/// Zdjęcie do wyświetlenia w oknie, jako WebP.
pub fn render_display(source: &Source, cache: &DecodeCache, max_side: u32) -> Result<Vec<u8>> {
    let image = cache.decode(source)?;
    let side = Some(f64::from(max_side));
    let (width, height) = fit_inside(image.width(), image.height(), side, side, false);
    let rect = Rect { x: 0, y: 0, width: image.width(), height: image.height() };
    let pixels = resize(&image, &Plan { rect, width, height })?;
    let frames = vec![Frame { pixels, delay_ms: 0 }];
    webp::encode(&Picture { width, height, frames, loop_count: None }, 85, 2)
}

fn transform(source: &Source, cache: Option<&DecodeCache>, plan: &Plan) -> Result<Picture> {
    let (width, height) = (plan.width, plan.height);
    if source.animated {
        let (frames, loop_count) = frames(&source.file)?;
        let frames = frames
            .map(|frame| {
                let frame = frame?;
                let (numerator, denominator) = frame.delay().numer_denom_ms();
                let delay_ms = numerator / denominator.max(1);
                Ok(Frame { pixels: resize(frame.buffer(), plan)?, delay_ms })
            })
            .collect::<Result<_>>()?;
        return Ok(Picture { width, height, frames, loop_count: Some(loop_count) });
    }
    let image = match cache {
        Some(cache) => cache.decode(source)?,
        None => Arc::new(decode(source)?),
    };
    let frames = vec![Frame { pixels: resize(&image, plan)?, delay_ms: 0 }];
    Ok(Picture { width, height, frames, loop_count: None })
}

/// Metadane (EXIF, GPS) nie trafiają do wyniku, bo koder dostaje same piksele.
pub fn encode(
    source: &Source,
    cache: Option<&DecodeCache>,
    settings: &Settings,
    selection: Selection,
) -> Result<(Vec<u8>, EncodeInfo)> {
    settings.check()?;
    // Skalowanie wykonujemy raz, a potem próbujemy tylko różnych jakości.
    let picture = transform(source, cache, &plan(source, settings, selection)?)?;
    let attempt = |quality: u32| Ok::<_, Error>((webp::encode(&picture, quality, 4)?, quality));
    let finish = |(data, quality): (Vec<u8>, u32), limit_met: bool| {
        let info =
            EncodeInfo { size: data.len(), width: picture.width, height: picture.height, quality, limit_met };
        Ok((data, info))
    };

    if settings.compression == CompressionMode::Quality {
        return finish(attempt(settings.quality.round() as u32)?, true);
    }

    let limit = settings.max_size_kb * 1000.0;
    let fits = |data: &[u8]| data.len() as f64 <= limit;
    let best = attempt(MAX_AUTO_QUALITY)?;
    if fits(&best.0) {
        return finish(best, true);
    }
    let mut best = attempt(MIN_QUALITY)?;
    if !fits(&best.0) {
        return finish(best, false);
    }
    let (mut low, mut high) = (MIN_QUALITY + 1, MAX_AUTO_QUALITY - 1);
    while low <= high {
        let middle = (low + high) / 2;
        let result = attempt(middle)?;
        if fits(&result.0) {
            best = result;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    finish(best, true)
}
