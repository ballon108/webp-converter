//! Bezpieczna nakładka na koder libwebp.

use std::ffi::c_int;
use std::mem::{MaybeUninit, zeroed};

use libwebp_sys::*;

use crate::error::{Error, Result};

pub struct Frame {
    /// Piksele RGBA, 4 bajty na piksel.
    pub pixels: Vec<u8>,
    pub delay_ms: u32,
}

pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub frames: Vec<Frame>,
    /// `None` oznacza zwykłe zdjęcie, a `Some(0)` animację bez końca.
    pub loop_count: Option<u32>,
}

struct RawPicture(WebPPicture);

impl RawPicture {
    fn new(pixels: &[u8], width: u32, height: u32) -> Result<Self> {
        if width == 0 || height == 0 || pixels.len() != width as usize * height as usize * 4 {
            return Err(Error::other("Invalid image buffer size"));
        }
        let picture = WebPPicture::new().map_err(|()| Error::other("WebPPictureInit"))?;
        let mut raw = Self(picture);
        raw.0.use_argb = 1;
        raw.0.width = width as c_int;
        raw.0.height = height as c_int;
        // SAFETY: długość bufora sprawdzona wyżej, a libwebp kopiuje piksele.
        if unsafe { WebPPictureImportRGBA(&mut raw.0, pixels.as_ptr(), width as c_int * 4) } == 0 {
            return Err(Error::other("WebPPictureImportRGBA"));
        }
        Ok(raw)
    }
}

impl Drop for RawPicture {
    fn drop(&mut self) {
        // SAFETY: struktura została zainicjowana w `new`.
        unsafe { WebPPictureFree(&mut self.0) }
    }
}

struct AnimEncoder(*mut WebPAnimEncoder);

impl Drop for AnimEncoder {
    fn drop(&mut self) {
        // SAFETY: wskaźnik pochodzi z WebPAnimEncoderNewInternal i nie jest zerowy.
        unsafe { WebPAnimEncoderDelete(self.0) }
    }
}

fn config(quality: u32, method: u32) -> Result<WebPConfig> {
    let mut config = MaybeUninit::<WebPConfig>::uninit();
    // SAFETY: po udanej inicjalizacji cała struktura jest wypełniona.
    let mut config = unsafe {
        if WebPConfigInitInternal(
            config.as_mut_ptr(),
            WebPPreset::WEBP_PRESET_DEFAULT,
            quality as f32,
            WEBP_ENCODER_ABI_VERSION as c_int,
        ) == 0
        {
            return Err(Error::other("WebPConfigInit"));
        }
        config.assume_init()
    };
    config.method = method as c_int;
    config.use_sharp_yuv = 1;
    config.thread_level = 1;
    Ok(config)
}

fn encode_still(pixels: &[u8], width: u32, height: u32, config: &WebPConfig) -> Result<Vec<u8>> {
    let mut picture = RawPicture::new(pixels, width, height)?;
    // SAFETY: `writer` żyje dłużej niż kodowanie, a jego pamięć zwalniamy po skopiowaniu.
    unsafe {
        let mut writer: WebPMemoryWriter = zeroed();
        WebPMemoryWriterInit(&mut writer);
        picture.0.writer = Some(WebPMemoryWrite);
        picture.0.custom_ptr = (&raw mut writer).cast();
        let ok = WebPEncode(config, &mut picture.0) != 0;
        let data = if ok { std::slice::from_raw_parts(writer.mem, writer.size).to_vec() } else { vec![] };
        WebPMemoryWriterClear(&mut writer);
        if ok { Ok(data) } else { Err(Error::other(format!("WebPEncode: {:?}", picture.0.error_code))) }
    }
}

fn encode_animation(picture: &Picture, loop_count: u32, config: &WebPConfig) -> Result<Vec<u8>> {
    // SAFETY: wszystkie struktury inicjuje libwebp, a zasoby zwalniają typy z `Drop`.
    unsafe {
        let mut options: WebPAnimEncoderOptions = zeroed();
        if WebPAnimEncoderOptionsInitInternal(&mut options, WEBP_MUX_ABI_VERSION as c_int) == 0 {
            return Err(Error::other("WebPAnimEncoderOptionsInit"));
        }
        options.anim_params.loop_count = loop_count.min(65_535) as c_int;
        let raw = WebPAnimEncoderNewInternal(
            picture.width as c_int,
            picture.height as c_int,
            &options,
            WEBP_MUX_ABI_VERSION as c_int,
        );
        if raw.is_null() {
            return Err(Error::other("WebPAnimEncoderNew"));
        }
        let encoder = AnimEncoder(raw);

        let mut timestamp: c_int = 0;
        for frame in &picture.frames {
            let mut raw = RawPicture::new(&frame.pixels, picture.width, picture.height)?;
            if WebPAnimEncoderAdd(encoder.0, &mut raw.0, timestamp, config) == 0 {
                return Err(Error::other("WebPAnimEncoderAdd"));
            }
            timestamp = timestamp.saturating_add(frame.delay_ms.min(c_int::MAX as u32) as c_int);
        }
        // Pusta klatka na końcu ustala czas trwania ostatniej.
        if WebPAnimEncoderAdd(encoder.0, std::ptr::null_mut(), timestamp, std::ptr::null()) == 0 {
            return Err(Error::other("WebPAnimEncoderAdd"));
        }

        let mut data = WebPData::default();
        let ok = WebPAnimEncoderAssemble(encoder.0, &mut data) != 0;
        let bytes = if ok { std::slice::from_raw_parts(data.bytes, data.size).to_vec() } else { vec![] };
        WebPDataClear(&mut data);
        if ok { Ok(bytes) } else { Err(Error::other("WebPAnimEncoderAssemble")) }
    }
}

pub fn encode(picture: &Picture, quality: u32, method: u32) -> Result<Vec<u8>> {
    let config = config(quality, method)?;
    match (picture.loop_count, picture.frames.first()) {
        (Some(loop_count), _) => encode_animation(picture, loop_count, &config),
        (None, Some(frame)) => encode_still(&frame.pixels, picture.width, picture.height, &config),
        (None, None) => Err(Error::other("No frames")),
    }
}
