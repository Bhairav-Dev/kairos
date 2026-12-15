// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine as _;
use kairos::agent::{Agent, Event};
use kairos::client::ChatClient;
use kairos::tools::Workspace;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
struct RunState {
    running: Arc<AtomicBool>,
    cancel: Mutex<Arc<AtomicBool>>,
}

/// Start a run in the background. Events arrive in the window as "kairos-event";
/// "kairos-idle" follows the last one. Returns the path of the run's JSONL log.
#[tauri::command]
fn start_run(
    app: AppHandle,
    state: State<'_, RunState>,
    task: String,
    workspace: String,
    endpoint: String,
    max_steps: u32,
    max_tokens: u32,
) -> Result<String, String> {
    if task.trim().is_empty() {
        return Err("Type a task first.".into());
    }
    if workspace.trim().is_empty() {
        return Err("Choose a workspace folder first.".into());
    }
    let ws = Workspace::new(workspace.trim())?;
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("A run is already going.".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *state.cancel.lock().unwrap() = cancel.clone();

    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let log_dir = app
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("kairos-logs"));
    let log_path = log_dir.join(format!("kairos-{secs}.jsonl"));

    let mut agent = Agent::new(ChatClient::new(&endpoint, 900, max_tokens.clamp(256, 32768)), ws);
    agent.max_steps = max_steps.clamp(1, 200);
    agent.log_path = Some(log_path.clone());

    let running = state.running.clone();
    std::thread::spawn(move || {
        let emitter = app.clone();
        agent.run(&task, &cancel, &mut |ev: &Event| {
            let _ = emitter.emit("kairos-event", ev);
        });
        running.store(false, Ordering::SeqCst);
        let _ = app.emit("kairos-idle", ());
    });
    Ok(log_path.display().to_string())
}

/// Ask the run to stop. It stops before the next model turn (a reply already being written finishes first).
#[tauri::command]
fn stop_run(state: State<'_, RunState>) {
    state.cancel.lock().unwrap().store(true, Ordering::SeqCst);
}

#[tauri::command(async)]
fn engine_health(endpoint: String) -> Result<Value, String> {
    ChatClient::new(&endpoint, 5, 1).health()
}

#[derive(Serialize)]
struct FileEntry {
    path: String,
    depth: usize,
    is_dir: bool,
    size: u64,
}

fn walk(root: &Path, dir: &Path, depth: usize, out: &mut Vec<FileEntry>) {
    if depth > 6 || out.len() >= 2000 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut items: Vec<_> = rd.filter_map(|e| e.ok()).collect();
    items.sort_by_key(|e| (!e.path().is_dir(), e.file_name().to_string_lossy().to_lowercase()));
    for e in items {
        let p = e.path();
        let rel = p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/");
        let is_dir = p.is_dir();
        let size = if is_dir { 0 } else { e.metadata().map(|m| m.len()).unwrap_or(0) };
        out.push(FileEntry { path: rel, depth, is_dir, size });
        if is_dir {
            walk(root, &p, depth + 1, out);
        }
    }
}

/// Every file and folder in the workspace (up to 2000 entries, 7 levels deep).
#[tauri::command(async)]
fn list_workspace(workspace: String) -> Result<Vec<FileEntry>, String> {
    let ws = Workspace::new(workspace.trim())?;
    let mut out = Vec::new();
    walk(ws.root(), ws.root(), 0, &mut out);
    Ok(out)
}

#[derive(Serialize)]
struct Preview {
    kind: String, // "text" | "html" | "image" | "binary"
    text: Option<String>,
    data_url: Option<String>,
    size: u64,
    truncated: bool,
}

/// A file from the workspace for the preview pane. Uses the same path checks as the agent's tools.
#[tauri::command(async)]
fn read_workspace_file(workspace: String, path: String) -> Result<Preview, String> {
    let ws = Workspace::new(workspace.trim())?;
    let full = ws.resolve(&path)?;
    if !full.is_file() {
        return Err(format!("file not found: {path}"));
    }
    let size = fs::metadata(&full).map(|m| m.len()).unwrap_or(0);
    let ext = full.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let image_mime = match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        _ => None,
    };
    if let Some(mime) = image_mime {
        if size > 20_000_000 {
            return Err("image is over 20 MB; open it outside Kairos".into());
        }
        let bytes = fs::read(&full).map_err(|e| e.to_string())?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(Preview { kind: "image".into(), text: None, data_url: Some(format!("data:{mime};base64,{b64}")), size, truncated: false });
    }
    let limit: u64 = 400_000;
    let mut data = Vec::new();
    fs::File::open(&full)
        .and_then(|f| f.take(limit).read_to_end(&mut data))
        .map_err(|e| e.to_string())?;
    if data.iter().take(8192).any(|b| *b == 0) {
        return Ok(Preview { kind: "binary".into(), text: None, data_url: None, size, truncated: false });
    }
    let kind = if ext == "html" || ext == "htm" { "html" } else { "text" };
    Ok(Preview {
        kind: kind.into(),
        text: Some(String::from_utf8_lossy(&data).to_string()),
        data_url: None,
        size,
        truncated: size > limit,
    })
}

fn main() {
    tauri::Builder::default()
        .manage(RunState::default())
        .invoke_handler(tauri::generate_handler![start_run, stop_run, engine_health, list_workspace, read_workspace_file])
        .run(tauri::generate_context!())
        .expect("error while running Kairos");
}
