//! Workspace-scoped file tools. Every path must resolve inside the workspace; nothing is ever deleted.

use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

/// The only tools the model is given.
pub const TOOL_NAMES: [&str; 3] = ["list_dir", "read_file", "write_file"];

pub struct Workspace {
    root: PathBuf,
    pub max_read_bytes: usize,
}

impl Workspace {
    pub fn new(root: impl AsRef<Path>) -> Result<Self, String> {
        let root = root.as_ref();
        let canon = fs::canonicalize(root)
            .map_err(|e| format!("workspace is not a folder: {} ({e})", root.display()))?;
        if !canon.is_dir() {
            return Err(format!("workspace is not a folder: {}", root.display()));
        }
        Ok(Self { root: canon, max_read_bytes: 200_000 })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The root as a person would type it (without Windows' `\\?\` prefix).
    pub fn display_root(&self) -> String {
        let s = self.root.display().to_string();
        match s.strip_prefix(r"\\?\") {
            Some(rest) if !rest.starts_with("UNC\\") => rest.to_string(),
            _ => s,
        }
    }

    fn outside(path: &str) -> String {
        format!("path is outside the workspace: {path}")
    }

    /// Resolve a model-supplied relative path to a full path inside the workspace.
    pub fn resolve(&self, path: &str) -> Result<PathBuf, String> {
        if path.trim().is_empty() {
            return Err("path must be a non-empty string".into());
        }
        let p = Path::new(path);
        let b = path.as_bytes();
        let drive_like = b.len() > 1 && b[1] == b':';
        if p.is_absolute() || p.has_root() || drive_like {
            return Err(format!("use a path relative to the workspace, not an absolute path: {path}"));
        }
        let base_depth = self.root.components().count();
        let mut full = self.root.clone();
        for comp in p.components() {
            match comp {
                Component::CurDir => {}
                Component::ParentDir => {
                    if full.components().count() <= base_depth {
                        return Err(Self::outside(path));
                    }
                    full.pop();
                }
                Component::Normal(c) => full.push(c),
                _ => return Err(Self::outside(path)),
            }
        }
        // Links and junctions: the deepest part that exists must still resolve inside the workspace.
        let mut probe = full.clone();
        loop {
            if probe.exists() {
                let canon = fs::canonicalize(&probe).map_err(|e| format!("cannot resolve {path}: {e}"))?;
                if !canon.starts_with(&self.root) {
                    return Err(Self::outside(path));
                }
                break;
            }
            if !probe.pop() {
                break;
            }
        }
        Ok(full)
    }

    pub fn list_dir(&self, path: &str) -> Result<String, String> {
        let full = self.resolve(path)?;
        if !full.is_dir() {
            return Err(format!("not a folder: {path}"));
        }
        let mut entries: Vec<String> = fs::read_dir(&full)
            .map_err(|e| format!("list_dir failed: {e}"))?
            .filter_map(|e| e.ok())
            .map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                if e.path().is_dir() { format!("{name}/") } else { name }
            })
            .collect();
        entries.sort();
        Ok(if entries.is_empty() { "(empty folder)".into() } else { entries.join("\n") })
    }

    pub fn read_file(&self, path: &str) -> Result<String, String> {
        let full = self.resolve(path)?;
        if !full.is_file() {
            return Err(format!("file not found: {path}"));
        }
        let size = fs::metadata(&full).map(|m| m.len()).unwrap_or(0);
        let mut data = Vec::new();
        fs::File::open(&full)
            .and_then(|f| f.take(self.max_read_bytes as u64).read_to_end(&mut data))
            .map_err(|e| format!("read_file failed: {e}"))?;
        let mut text = String::from_utf8_lossy(&data).to_string();
        if size > self.max_read_bytes as u64 {
            text.push_str(&format!("\n[truncated: showed {} of {} bytes]", self.max_read_bytes, size));
        }
        Ok(text)
    }

    pub fn write_file(&self, path: &str, content: &str) -> Result<String, String> {
        let full = self.resolve(path)?;
        if full.is_dir() {
            return Err(format!("path is a folder: {path}"));
        }
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("write_file failed: {e}"))?;
        }
        fs::write(&full, content.as_bytes()).map_err(|e| format!("write_file failed: {e}"))?;
        Ok(format!("wrote {} bytes to {path}", content.len()))
    }

    /// Run a tool by name. `arguments` is the JSON text the model sent.
    pub fn run(&self, name: &str, arguments: &str) -> Result<String, String> {
        if !TOOL_NAMES.contains(&name) {
            return Err(format!("unknown tool: {name}. Valid tools: {}", TOOL_NAMES.join(", ")));
        }
        let args: Value = if arguments.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(arguments).map_err(|e| format!("arguments are not valid JSON: {e}"))?
        };
        let obj = args.as_object().ok_or_else(|| "arguments must be a JSON object".to_string())?;
        let allowed: &[&str] = match name {
            "write_file" => &["path", "content"],
            _ => &["path"],
        };
        if let Some(k) = obj.keys().find(|k| !allowed.contains(&k.as_str())) {
            return Err(format!("bad arguments for {name}: unexpected argument '{k}'"));
        }
        let get = |k: &str| -> Result<String, String> {
            match obj.get(k) {
                Some(Value::String(s)) => Ok(s.clone()),
                Some(_) => Err(format!("bad arguments for {name}: '{k}' must be a string")),
                None => Err(format!("bad arguments for {name}: missing '{k}'")),
            }
        };
        match name {
            "list_dir" => {
                let p = if obj.contains_key("path") { get("path")? } else { ".".to_string() };
                self.list_dir(&p)
            }
            "read_file" => self.read_file(&get("path")?),
            _ => self.write_file(&get("path")?, &get("content")?),
        }
    }

    /// OpenAI-format tool declarations.
    pub fn specs() -> Value {
        let path = json!({"type": "string", "description": "Path relative to the workspace folder"});
        json!([
            {"type": "function", "function": {
                "name": "list_dir",
                "description": "List files and folders in a workspace folder. Folders end with /.",
                "parameters": {"type": "object", "properties": {
                    "path": {"type": "string", "description": "Folder relative to the workspace; '.' is the workspace itself"}},
                    "required": []}}},
            {"type": "function", "function": {
                "name": "read_file",
                "description": "Read a UTF-8 text file from the workspace.",
                "parameters": {"type": "object", "properties": {"path": path}, "required": ["path"]}}},
            {"type": "function", "function": {
                "name": "write_file",
                "description": "Create or overwrite a UTF-8 text file in the workspace. Creates parent folders.",
                "parameters": {"type": "object", "properties": {
                    "path": path,
                    "content": {"type": "string", "description": "The full file content"}},
                    "required": ["path", "content"]}}}
        ])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::tests::tmpdir;

    #[test]
    fn list_and_read_truncation() {
        let tmp = tmpdir();
        let mut ws = Workspace::new(tmp.join("ws")).unwrap();
        ws.max_read_bytes = 10;
        ws.run("write_file", r#"{"path": "sub/b.txt", "content": "0123456789ABCDEF"}"#).unwrap();
        assert_eq!(ws.run("list_dir", r#"{"path": "."}"#).unwrap(), "sub/");
        let out = ws.run("read_file", r#"{"path": "sub/b.txt"}"#).unwrap();
        assert!(out.starts_with("0123456789"));
        assert!(out.contains("truncated"));
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn unknown_tool_lists_valid_names() {
        let tmp = tmpdir();
        let ws = Workspace::new(tmp.join("ws")).unwrap();
        let err = ws.run("delete_file", r#"{"path": "x"}"#).unwrap_err();
        assert!(err.contains("Valid tools: list_dir, read_file, write_file"));
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn unexpected_and_missing_arguments() {
        let tmp = tmpdir();
        let ws = Workspace::new(tmp.join("ws")).unwrap();
        assert!(ws.run("read_file", r#"{"path": "a", "mode": "x"}"#).unwrap_err().contains("unexpected argument 'mode'"));
        assert!(ws.run("write_file", r#"{"path": "a"}"#).unwrap_err().contains("missing 'content'"));
        assert!(ws.run("read_file", r#"[1, 2]"#).unwrap_err().contains("must be a JSON object"));
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn parent_steps_inside_are_fine_outside_are_not() {
        let tmp = tmpdir();
        let ws = Workspace::new(tmp.join("ws")).unwrap();
        ws.write_file("a/b/../c.txt", "x").unwrap();
        assert!(tmp.join("ws").join("a").join("c.txt").is_file());
        assert!(ws.resolve("a/../../x").unwrap_err().contains("outside the workspace"));
        assert!(ws.resolve("C:foo").unwrap_err().contains("relative to the workspace"));
        assert!(ws.resolve("/etc/passwd").unwrap_err().contains("relative to the workspace"));
        let _ = fs::remove_dir_all(tmp);
    }
}
