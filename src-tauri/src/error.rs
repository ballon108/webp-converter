use std::io;

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug)]
pub enum Error {
    /// Komunikat gotowy do pokazania użytkownikowi.
    User(String),
    Io(io::Error),
    Other(String),
}

impl Error {
    pub fn user(message: impl Into<String>) -> Self {
        Self::User(message.into())
    }

    pub fn other(error: impl std::fmt::Display) -> Self {
        Self::Other(error.to_string())
    }

    pub fn message(&self) -> String {
        match self {
            Self::User(message) => return message.clone(),
            Self::Io(error) => match error.kind() {
                io::ErrorKind::NotFound => return "File or folder not found.".into(),
                io::ErrorKind::PermissionDenied => return "No permission to access the file or folder.".into(),
                io::ErrorKind::StorageFull => return "Not enough disk space.".into(),
                _ => eprintln!("{error}"),
            },
            Self::Other(error) => eprintln!("{error}"),
        }
        "Could not process the image.".into()
    }
}

impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<image::ImageError> for Error {
    fn from(error: image::ImageError) -> Self {
        match error {
            image::ImageError::IoError(error) => Self::Io(error),
            other => Self::other(other),
        }
    }
}
