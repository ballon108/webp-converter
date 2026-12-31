use std::fs;
use std::io::Cursor;
use std::path::Path;

use image::codecs::gif::{GifEncoder, Repeat};
use image::{AnimationDecoder, Delay, Frame, ImageFormat, Rgba, RgbaImage};
use tempfile::TempDir;

use crate::files::{collect_images, save_without_overwrite};
use crate::processor::{encode, open_source};
use crate::settings::{
    CompressionMode::{MaxSize, Quality},
    Area, Crop, EncodeInfo,
    ResizeMode::{self, Fit},
    Selection, Settings, crop_to_pixels,
};

const CENTER: Crop = Crop { cx: 0.5, cy: 0.5, zoom: 1.0 };
const RED: Rgba<u8> = Rgba([255, 0, 0, 255]);
const BLUE: Rgba<u8> = Rgba([0, 0, 255, 255]);

fn base() -> Settings {
    Settings {
        mode: ResizeMode::Crop,
        width: Some(300.0),
        height: Some(300.0),
        enlarge: false,
        compression: Quality,
        quality: 80.0,
        max_size_kb: 200.0,
    }
}

fn fit(width: Option<f64>, height: Option<f64>) -> Settings {
    Settings { mode: Fit, width, height, ..base() }
}

/// Lewa połowa czerwona, prawa niebieska.
fn halves() -> RgbaImage {
    RgbaImage::from_fn(800, 400, |x, _| if x < 400 { RED } else { BLUE })
}

fn noise(width: u32, height: u32) -> RgbaImage {
    let mut seed = 1u32;
    RgbaImage::from_fn(width, height, |_, _| {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let v = 90 + (seed >> 24) as u8 / 3;
        Rgba([v, v, v, 255])
    })
}

fn convert(file: &Path, settings: &Settings, crop: Crop) -> (Vec<u8>, EncodeInfo) {
    let source = open_source(file, file.parent().unwrap()).unwrap();
    encode(&source, None, settings, Selection { crop, area: None }).unwrap()
}

fn read(data: &[u8]) -> RgbaImage {
    image::load_from_memory_with_format(data, ImageFormat::WebP).unwrap().into_rgba8()
}

fn is_red(p: &Rgba<u8>) -> bool {
    p[0] > 200 && p[2] < 60
}

/// JPEG z obrotem 90° w EXIF.
fn rotated_jpeg() -> Vec<u8> {
    let mut jpeg = Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(halves()).into_rgb8().write_to(&mut jpeg, ImageFormat::Jpeg).unwrap();
    let tiff = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
    let mut app1 = vec![0xff, 0xe1];
    app1.extend((8 + tiff.len() as u16).to_be_bytes());
    app1.extend(b"Exif\0\0");
    app1.extend(tiff);
    let mut data = jpeg.into_inner();
    data.splice(2..2, app1);
    data
}

#[test]
fn exact_size_and_chosen_fragment() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("halves.png");
    halves().save(&file).unwrap();
    let (left, info) = convert(&file, &base(), Crop { cx: 0.0, ..CENTER });
    let (right, _) = convert(&file, &base(), Crop { cx: 1.0, ..CENTER });
    assert_eq!((info.width, info.height), (300, 300));
    let (left, right) = (read(&left), read(&right));
    assert_eq!(left.dimensions(), (300, 300));
    assert!(is_red(left.get_pixel(290, 150)));
    assert!(right.get_pixel(10, 150)[2] > 200 && right.get_pixel(10, 150)[0] < 60);
}

#[test]
fn applies_exif_rotation_and_drops_metadata() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("rotated.jpg");
    fs::write(&file, rotated_jpeg()).unwrap();
    let source = open_source(&file, dir.path()).unwrap();
    assert_eq!((source.width, source.height), (400, 800));
    let (data, _) = encode(&source, None, &base(), Selection { crop: Crop { cy: 0.0, ..CENTER }, area: None }).unwrap();
    assert!(is_red(read(&data).get_pixel(150, 150)));
    assert!(!data.windows(4).any(|w| w == b"EXIF" || w == b"Exif"));
}

#[test]
fn shrinks_with_proportions_and_never_enlarges() {
    let dir = TempDir::new().unwrap();
    for name in ["a.png", "a.tiff", "a.webp"] {
        let file = dir.path().join(name);
        halves().save(&file).unwrap();
        let (_, small) = convert(&file, &fit(Some(200.0), None), CENTER);
        assert_eq!((small.width, small.height), (200, 100));
        let (_, same) = convert(&file, &fit(Some(4000.0), Some(4000.0)), CENTER);
        assert_eq!((same.width, same.height), (800, 400));
    }
}

#[test]
fn free_crop_is_cut_before_resizing() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("halves.png");
    halves().save(&file).unwrap();
    let source = open_source(&file, dir.path()).unwrap();
    // Prawa, niebieska połowa: 400×200 px.
    let area = Some(Area { x: 0.5, y: 0.25, width: 0.5, height: 0.5 });
    let size = |settings: &Settings| {
        let (data, info) = encode(&source, None, settings, Selection { crop: CENTER, area }).unwrap();
        let image = read(&data);
        assert_eq!(image.dimensions(), (info.width, info.height));
        assert!(image.pixels().all(|p| p[2] > 200 && p[0] < 60));
        image.dimensions()
    };
    assert_eq!(size(&fit(None, None)), (400, 200));
    assert_eq!(size(&fit(Some(100.0), None)), (100, 50));
}

#[test]
fn enlarges_only_when_asked() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("halves.png");
    halves().save(&file).unwrap();
    let size = |settings: Settings| {
        let info = convert(&file, &settings, CENTER).1;
        (info.width, info.height)
    };
    // Kadr 16:9 ze zdjęcia 800×400 ma 711×400 px.
    let crop = Settings { width: Some(1920.0), height: Some(1080.0), ..base() };
    assert_eq!(size(crop.clone()), (711, 400));
    assert_eq!(size(Settings { enlarge: true, ..crop }), (1920, 1080));
    let wide = fit(Some(1600.0), None);
    assert_eq!(size(wide.clone()), (800, 400));
    assert_eq!(size(Settings { enlarge: true, ..wide }), (1600, 800));
    assert_eq!(size(Settings { enlarge: true, ..fit(None, None) }), (800, 400));
}

#[test]
fn keeps_transparency() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("alpha.png");
    RgbaImage::from_fn(200, 200, |x, _| if x < 100 { RED } else { Rgba([0, 0, 0, 0]) }).save(&file).unwrap();
    let image = read(&convert(&file, &fit(Some(100.0), None), CENTER).0);
    assert_eq!(image.get_pixel(90, 50)[3], 0);
    assert_eq!(image.get_pixel(10, 50)[3], 255);
}

#[test]
fn converts_wide_gamut_to_srgb() {
    use image::ImageEncoder;
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("p3.png");
    let icc = moxcms::ColorProfile::new_display_p3().encode().unwrap();
    let image = RgbaImage::from_pixel(300, 300, Rgba([200, 100, 50, 255]));
    let mut encoder = image::codecs::png::PngEncoder::new(fs::File::create(&file).unwrap());
    encoder.set_icc_profile(icc).unwrap();
    encoder.write_image(&image, 300, 300, image::ExtendedColorType::Rgba8).unwrap();
    let out = read(&convert(&file, &base(), CENTER).0);
    let p = out.get_pixel(150, 150);
    // Wartość referencyjna Display P3 (200, 100, 50) w sRGB to około (213, 96, 36).
    assert!(p[0].abs_diff(213) < 6 && p[1].abs_diff(96) < 6 && p[2].abs_diff(36) < 8, "{p:?}");
}

#[test]
fn keeps_animation() {
    let dir = TempDir::new().unwrap();
    let gif = dir.path().join("anim.gif");
    let mut encoder = GifEncoder::new(fs::File::create(&gif).unwrap());
    encoder.set_repeat(Repeat::Infinite).unwrap();
    for color in [RED, Rgba([0, 255, 0, 255]), BLUE] {
        let image = RgbaImage::from_pixel(300, 200, color);
        encoder.encode_frame(Frame::from_parts(image, 0, 0, Delay::from_numer_denom_ms(100, 1))).unwrap();
    }
    drop(encoder);
    let settings = Settings { width: Some(100.0), height: Some(100.0), ..base() };

    // GIF, a potem powstały z niego animowany WebP.
    let webp = dir.path().join("anim.webp");
    for file in [&gif, &webp] {
        let source = open_source(file, dir.path()).unwrap();
        assert!(source.animated);
        let (data, info) = encode(&source, None, &settings, Selection { crop: CENTER, area: None }).unwrap();
        assert_eq!((info.width, info.height), (100, 100));
        let decoder = image::codecs::webp::WebPDecoder::new(Cursor::new(&data)).unwrap();
        let frames = decoder.into_frames().collect_frames().unwrap();
        assert_eq!(frames.len(), 3);
        assert!(is_red(frames[0].buffer().get_pixel(50, 50)));
        assert!(frames.iter().all(|f| f.delay().numer_denom_ms().0 == 100));
        fs::write(&webp, data).unwrap();
    }
}

#[test]
fn meets_the_size_limit() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("noise.png");
    noise(1200, 800).save(&file).unwrap();
    let limited = |kb| Settings { compression: MaxSize, max_size_kb: kb, ..fit(None, None) };
    let (data, info) = convert(&file, &limited(250.0), CENTER);
    assert!(info.limit_met && data.len() <= 250_000 && data.len() > 200_000, "{info:?}");
    assert!(!convert(&file, &limited(1.0), CENTER).1.limit_met);
}

#[test]
fn reports_broken_files() {
    let dir = TempDir::new().unwrap();
    let file = dir.path().join("uszkodzony.jpg");
    fs::write(&file, "to nie jest obraz").unwrap();
    assert!(open_source(&file, dir.path()).is_err());
}

#[test]
fn never_overwrites_files() {
    let dir = TempDir::new().unwrap();
    fs::write(dir.path().join("a.webp"), "stary").unwrap();
    std::thread::scope(|scope| {
        for _ in 0..2 {
            scope.spawn(|| save_without_overwrite(dir.path(), "a.jpg", b"nowy").unwrap());
        }
    });
    assert_eq!(fs::read(dir.path().join("a.webp")).unwrap(), b"stary");
    assert!(dir.path().join("a-1.webp").exists() && dir.path().join("a-2.webp").exists());
}

#[test]
fn collects_images_in_natural_order() {
    let dir = TempDir::new().unwrap();
    fs::create_dir(dir.path().join("sub")).unwrap();
    for name in ["zdj10.png", "zdj2.JPG", "łąka.png", "las.png", "mapa.png", "x.txt", ".ukryty.png", "sub/c.heic"] {
        fs::write(dir.path().join(name), "").unwrap();
    }
    let found = collect_images(&[dir.path().to_owned()]);
    let names: Vec<_> = found.iter().map(|p| p.strip_prefix(dir.path()).unwrap().to_str().unwrap()).collect();
    assert_eq!(names, ["las.png", "łąka.png", "mapa.png", "sub/c.heic", "zdj2.JPG", "zdj10.png"]);
}

#[test]
fn crop_stays_inside_the_image() {
    for (w, h) in [(4000, 3000), (3, 7000), (1, 1)] {
        for aspect in [1.0, 16.0 / 9.0, 0.1] {
            let r = crop_to_pixels(w, h, aspect, Crop { cx: 2.0, cy: -1.0, zoom: 3.0 });
            assert!(r.x + r.width <= w && r.y + r.height <= h && r.width.min(r.height) >= 1);
        }
    }
    assert!(Settings { height: None, ..base() }.check().is_err());
    assert!(fit(Some(300.0), None).check().is_ok());
}
