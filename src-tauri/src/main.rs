mod commands;
mod dialog;
mod error;
mod files;
mod processor;
mod settings;
#[cfg(test)]
mod tests;
mod webp;

use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, RunEvent, WebviewWindowBuilder, WindowEvent};

use commands::AppState;

fn create_window(app: &AppHandle) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    let window = WebviewWindowBuilder::from_config(app, config)?
        .on_navigation(|url| url.scheme() == "tauri" || (cfg!(dev) && url.host_str() == Some("localhost")))
        .on_page_load(|window, payload| match payload.event() {
            // Nowa strona zaczyna z pustą listą, więc zwalniamy obrazy z poprzedniej.
            PageLoadEvent::Started => window.state::<AppState>().reset(),
            PageLoadEvent::Finished => {
                let _ = window.show();
            }
        })
        .build()?;
    let app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            app.state::<AppState>().cancel();
        }
    });
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("media", |context, request, responder| {
            commands::serve_media(context.app_handle().clone(), request, responder);
        })
        .invoke_handler(tauri::generate_handler![
            commands::add_images,
            commands::pick_images,
            commands::remove_images,
            commands::get_output_dir,
            commands::choose_output_dir,
            commands::open_output_dir,
            commands::reveal_output,
            commands::preview,
            commands::convert,
            commands::cancel_convert,
        ])
        .setup(|app| {
            app.manage(AppState::new(app.handle())?);
            create_window(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start the application");

    app.run(|app, event| match event {
        // Na macOS zamknięcie okna nie kończy aplikacji, a klik w Docku otwiera nowe.
        #[cfg(target_os = "macos")]
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } if app.webview_windows().is_empty() => {
            if let Err(error) = create_window(app) {
                eprintln!("{error}");
            }
        }
        RunEvent::Exit => app.state::<AppState>().clean_up(),
        _ => {}
    });
}
