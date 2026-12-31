//! Ustawienia konwersji i geometria kadru. Odpowiednik `src/shared/geometry.ts`.

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::error::{Error, Result};

pub const MAX_ZOOM: f64 = 8.0;
/// Największy bok, jaki dopuszcza format WebP.
pub const MAX_DIMENSION: u32 = 16383;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResizeMode {
    Crop,
    Fit,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CompressionMode {
    Quality,
    MaxSize,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Settings {
    pub mode: ResizeMode,
    pub width: Option<f64>,
    pub height: Option<f64>,
    /// Czy powiększać zdjęcia mniejsze od podanego wymiaru.
    #[serde(default)]
    pub enlarge: bool,
    pub compression: CompressionMode,
    pub quality: f64,
    #[serde(rename = "maxSizeKB")]
    pub max_size_kb: f64,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Crop {
    pub cx: f64,
    pub cy: f64,
    pub zoom: f64,
}

/// Prostokąt w ułamkach obrazu (0–1).
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Wybrany fragment zdjęcia.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Selection {
    /// Kadr o proporcjach z ustawień (tryb „crop”).
    pub crop: Crop,
    /// Dowolny kadr (tryb „fit”). `None` oznacza całe zdjęcie.
    pub area: Option<Area>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ConvertItem {
    pub id: String,
    #[serde(flatten)]
    pub selection: Selection,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeInfo {
    pub size: usize,
    pub width: u32,
    pub height: u32,
    pub quality: u32,
    pub limit_met: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

fn parse<T: DeserializeOwned>(value: Value, message: &str) -> Result<T> {
    serde_json::from_value(value).map_err(|_| Error::user(message))
}

impl Settings {
    pub fn parse(value: Value) -> Result<Self> {
        let settings: Self = parse(value, "Invalid settings.")?;
        if !(1.0..=100.0).contains(&settings.quality) {
            return Err(Error::user("Invalid settings."));
        }
        settings.check()?;
        Ok(settings)
    }

    pub fn check(&self) -> Result<()> {
        for side in [self.width, self.height].into_iter().flatten() {
            if side.fract() != 0.0 || !(1.0..=f64::from(MAX_DIMENSION)).contains(&side) {
                return Err(Error::user(format!("Dimensions must be whole numbers from 1 to {MAX_DIMENSION} px.")));
            }
        }
        if self.mode == ResizeMode::Crop && (self.width.is_none() || self.height.is_none()) {
            return Err(Error::user("Enter a width and height to crop photos."));
        }
        if self.compression == CompressionMode::MaxSize && !(self.max_size_kb >= 1.0) {
            return Err(Error::user("Enter a size limit greater than zero."));
        }
        Ok(())
    }
}

impl ConvertItem {
    pub fn parse(value: Value) -> Result<Self> {
        parse(value, "Invalid photo data.")
    }
}

/// Kadr w całych pikselach obrazu, zawsze w jego granicach.
pub fn crop_to_pixels(image_w: u32, image_h: u32, aspect: f64, crop: Crop) -> Rect {
    let (w, h) = (f64::from(image_w), f64::from(image_h));
    let (max_w, max_h) = if w / h > aspect { (h * aspect, h) } else { (w, w / aspect) };
    let zoom = crop.zoom.clamp(1.0, MAX_ZOOM);
    let (width, height) = (max_w / zoom / w, max_h / zoom / h);
    let area = Area { x: crop.cx - width / 2.0, y: crop.cy - height / 2.0, width, height };
    area_to_pixels(image_w, image_h, area)
}

/// Dowolny kadr w całych pikselach obrazu, zawsze w jego granicach.
pub fn area_to_pixels(image_w: u32, image_h: u32, area: Area) -> Rect {
    let (width, height) = (area.width.clamp(0.0, 1.0), area.height.clamp(0.0, 1.0));
    let (x, y) = (area.x.clamp(0.0, 1.0 - width), area.y.clamp(0.0, 1.0 - height));
    let pixels = |fraction: f64, side: u32| (fraction * f64::from(side)).round() as u32;
    let width = pixels(width, image_w).clamp(1, image_w);
    let height = pixels(height, image_h).clamp(1, image_h);
    Rect {
        x: pixels(x, image_w).min(image_w - width),
        y: pixels(y, image_h).min(image_h - height),
        width,
        height,
    }
}
