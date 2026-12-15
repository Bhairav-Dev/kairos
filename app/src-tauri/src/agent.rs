//! The Kairos agent loop (Rust port of kairos/agent.py, same behaviour).
//!
//! Guards for the failure modes seen in the Strata logs:
//! - undeclared tool names: read `strata_rejected_tool_calls`, tell the model the exact valid names
//!   (and the server's closest match), let it retry; three bad turns in a row stop the run;
//! - unreadable tool markup (`strata_unread_tool_markup`): tell the model the call did not run;
//! - stalls: the same call twice in a row gets a warning, three times stops the run;
//! - paths: file tools only work inside the workspace;
//! - every event goes to the caller (the window) and to a JSONL log.

use crate::client::ChatClient;
use crate::tools::{Workspace, TOOL_NAMES};
use crate::truncate;
use serde::Serialize;
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const SYSTEM_PROMPT: &str = "You are Kairos, a careful local assistant working inside one workspace folder.\n\
You can call these tools and no others: {tools}.\n\
Use paths relative to the workspace folder. Never guess a file's contents: read it first.\n\
When the task is finished, reply with your final answer and do not call a tool.";

const REPEAT_WARNING: &str = "\n[Kairos: you made this exact call just before and got the same result. \
Do something different or give your final answer.]";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    Start { task: String, tools: Vec<String>, workspace: String, max_steps: u32 },
    Model {
        step: u32,
        finish_reason: Value,
        content: String,
        reasoning: String,
        tool_calls: Vec<Value>,
        rejected: Vec<Value>,
        unread: bool,
        usage: Value,
    },
    Tool { step: u32, name: String, arguments: String, result: String },
    ToolError { step: u32, name: String, arguments: String, error: String },
    Correction { step: u32, note: String },
    Stall { step: u32, call: String, repeats: u32 },
    Finish { status: String, steps: u32, tool_errors: u32, answer: String },
}

#[derive(Debug, Clone, Serialize)]
pub struct RunResult {
    pub status: String,
    pub answer: String,
    pub steps: u32,
    pub tool_errors: u32,
    pub log_path: Option<String>,
}

pub struct Agent {
    pub client: ChatClient,
    pub workspace: Workspace,
    pub max_steps: u32,
    pub stall_limit: u32,
    pub log_path: Option<PathBuf>,
}

struct Emitter<'a> {
    file: Option<File>,
    cb: &'a mut dyn FnMut(&Event),
}

impl Emitter<'_> {
    fn emit(&mut self, ev: Event) {
        if let Some(f) = self.file.as_mut() {
            if let Ok(mut v) = serde_json::to_value(&ev) {
                v["t"] = json!(now_secs());
                let _ = writeln!(f, "{v}");
            }
        }
        (self.cb)(&ev);
    }
}

fn now_secs() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

fn new_call_id() -> String {
    static N: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
    format!("call_{:08x}{:04x}", nanos, N.fetch_add(1, Ordering::Relaxed) & 0xffff)
}

/// Name plus arguments with keys sorted, so the same call written two ways still matches.
fn signature(name: &str, arguments: &str) -> String {
    match serde_json::from_str::<Value>(arguments) {
        Ok(v) => format!("{name}:{v}"),
        Err(_) => format!("{name}:{arguments}"),
    }
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map_or(false, |x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => !o.is_empty(),
    }
}

impl Agent {
    pub fn new(client: ChatClient, workspace: Workspace) -> Self {
        Self { client, workspace, max_steps: 25, stall_limit: 3, log_path: None }
    }

    fn correction(&self, rejected: &[Value], unread: bool) -> String {
        let mut parts: Vec<String> = Vec::new();
        for r in rejected {
            let name = r.get("name").and_then(|n| n.as_str()).unwrap_or("?");
            let mut line = format!("The tool '{name}' does not exist.");
            if let Some(near) = r.get("closest_declared").and_then(|n| n.as_str()) {
                line.push_str(&format!(" Did you mean '{near}'?"));
            }
            parts.push(line);
        }
        if unread && rejected.is_empty() {
            parts.push("Your tool call could not be read, so it did not run.".into());
        }
        parts.push(format!(
            "Use exactly one of these tool names: {}. Or give your final answer without a tool call.",
            TOOL_NAMES.join(", ")
        ));
        parts.join(" ")
    }

    /// Run one task to the end. `cancel` is checked before each model turn.
    pub fn run(&self, task: &str, cancel: &AtomicBool, on_event: &mut dyn FnMut(&Event)) -> RunResult {
        let file = self.log_path.as_ref().and_then(|p| {
            if let Some(d) = p.parent() {
                let _ = fs::create_dir_all(d);
            }
            OpenOptions::new().create(true).append(true).open(p).ok()
        });
        let mut em = Emitter { file, cb: on_event };
        let log_path = self.log_path.as_ref().map(|p| p.display().to_string());
        let mut tool_errors: u32 = 0;

        macro_rules! finish {
            ($status:expr, $answer:expr, $steps:expr) => {{
                let answer: String = $answer.into();
                let status: &str = $status;
                em.emit(Event::Finish { status: status.into(), steps: $steps, tool_errors, answer: answer.clone() });
                return RunResult { status: status.into(), answer, steps: $steps, tool_errors, log_path: log_path.clone() };
            }};
        }

        let specs = Workspace::specs();
        let system = SYSTEM_PROMPT.replace("{tools}", &TOOL_NAMES.join(", "));
        let mut messages = vec![json!({"role": "system", "content": system}), json!({"role": "user", "content": task})];
        em.emit(Event::Start {
            task: task.into(),
            tools: TOOL_NAMES.iter().map(|s| s.to_string()).collect(),
            workspace: self.workspace.display_root(),
            max_steps: self.max_steps,
        });

        let (mut last_sig, mut repeats, mut bad_turns) = (String::new(), 0u32, 0u32);

        for step in 1..=self.max_steps {
            if cancel.load(Ordering::SeqCst) {
                finish!("stopped", "stopped by the user", step - 1);
            }
            let resp = match self.client.chat(&messages, &specs) {
                Ok(r) => r,
                Err(e) => finish!("engine_error", e, step),
            };
            let choice = &resp["choices"][0];
            let msg = &choice["message"];
            let content = msg["content"].as_str().unwrap_or("").to_string();
            let reasoning = msg["reasoning_content"].as_str().unwrap_or("").to_string();
            let mut calls: Vec<Value> = msg["tool_calls"]
                .as_array()
                .map(|a| a.iter().filter(|c| c.is_object()).cloned().collect())
                .unwrap_or_default();
            for c in calls.iter_mut() {
                if c.get("type").is_none() {
                    c["type"] = json!("function");
                }
                if c.get("id").and_then(|i| i.as_str()).map_or(true, |s| s.is_empty()) {
                    c["id"] = json!(new_call_id());
                }
            }
            let rejected: Vec<Value> = resp["strata_rejected_tool_calls"].as_array().cloned().unwrap_or_default();
            let unread = truthy(&resp["strata_unread_tool_markup"]);
            em.emit(Event::Model {
                step,
                finish_reason: choice["finish_reason"].clone(),
                content: content.clone(),
                reasoning,
                tool_calls: calls.clone(),
                rejected: rejected.clone(),
                unread,
                usage: resp["usage"].clone(),
            });

            // reasoning_content is left out on purpose: it is not resent
            let mut assistant = json!({"role": "assistant", "content": content});
            if !calls.is_empty() {
                assistant["tool_calls"] = Value::Array(calls.clone());
            }
            messages.push(assistant);

            for c in &calls {
                let name = c["function"]["name"].as_str().unwrap_or("").to_string();
                let arguments = match &c["function"]["arguments"] {
                    Value::String(s) => s.clone(),
                    Value::Null => String::new(),
                    other => other.to_string(),
                };
                let sig = signature(&name, &arguments);
                repeats = if sig == last_sig { repeats + 1 } else { 1 };
                last_sig = sig.clone();
                if repeats >= self.stall_limit {
                    em.emit(Event::Stall { step, call: sig.clone(), repeats });
                    finish!("stalled", format!("stopped: the same call was made {repeats} times in a row: {sig}"), step);
                }
                let mut result = match self.workspace.run(&name, &arguments) {
                    Ok(r) => {
                        em.emit(Event::Tool { step, name: name.clone(), arguments: arguments.clone(), result: truncate(&r, 4000) });
                        r
                    }
                    Err(e) => {
                        tool_errors += 1;
                        em.emit(Event::ToolError { step, name: name.clone(), arguments: arguments.clone(), error: e.clone() });
                        format!("ERROR: {e}")
                    }
                };
                if repeats == 2 {
                    result.push_str(REPEAT_WARNING);
                }
                messages.push(json!({"role": "tool", "tool_call_id": c["id"], "content": result}));
            }

            if !rejected.is_empty() || (unread && calls.is_empty()) {
                bad_turns += 1;
                let note = self.correction(&rejected, unread);
                em.emit(Event::Correction { step, note: note.clone() });
                if bad_turns >= self.stall_limit {
                    finish!("stalled", format!("stopped: {bad_turns} turns in a row used tools that do not exist"), step);
                }
                messages.push(json!({"role": "user", "content": note}));
                continue;
            }
            bad_turns = 0;

            if calls.is_empty() {
                if choice["finish_reason"].as_str() == Some("length") {
                    finish!("cut_off", content, step);
                }
                finish!("done", content, step);
            }
        }
        let max = self.max_steps;
        finish!("max_steps", format!("stopped after {max} steps without a final answer"), max)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::collections::VecDeque;
    use std::io::Read;
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::{Arc, Mutex};
    use std::thread;

    pub(crate) fn tmpdir() -> PathBuf {
        static N: AtomicU64 = AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!(
            "kairos-test-{}-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().subsec_nanos()
        ));
        fs::create_dir_all(p.join("ws")).unwrap();
        p
    }

    fn reply(content: Option<&str>, calls: Vec<(&str, Value)>, finish: Option<&str>, extra: Value) -> Value {
        let mut msg = json!({"role": "assistant", "content": content});
        if !calls.is_empty() {
            let tc: Vec<Value> = calls
                .iter()
                .enumerate()
                .map(|(i, (n, a))| {
                    let args = match a { Value::String(s) => s.clone(), other => other.to_string() };
                    json!({"id": format!("call_{i}"), "type": "function", "function": {"name": n, "arguments": args}})
                })
                .collect();
            msg["tool_calls"] = Value::Array(tc);
        }
        let fr = finish.unwrap_or(if calls.is_empty() { "stop" } else { "tool_calls" });
        let mut out = json!({"id": "x", "object": "chat.completion", "model": "fake",
            "choices": [{"index": 0, "message": msg, "finish_reason": fr}],
            "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}});
        if let Value::Object(m) = extra {
            for (k, v) in m {
                out[k] = v;
            }
        }
        out
    }

    fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
        hay.windows(needle.len()).position(|w| w == needle)
    }

    /// Serves scripted chat completions in order and records every request body.
    struct FakeEngine {
        endpoint: String,
        requests: Arc<Mutex<Vec<Value>>>,
    }

    impl FakeEngine {
        fn start(script: Vec<Value>) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let endpoint = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
            let requests = Arc::new(Mutex::new(Vec::new()));
            let reqs = requests.clone();
            let script = Arc::new(Mutex::new(VecDeque::from(script)));
            thread::spawn(move || {
                for stream in listener.incoming() {
                    let Ok(mut s) = stream else { continue };
                    let mut buf = Vec::new();
                    let mut tmp = [0u8; 8192];
                    let mut body_start = None;
                    while body_start.is_none() {
                        let n = s.read(&mut tmp).unwrap_or(0);
                        if n == 0 {
                            break;
                        }
                        buf.extend_from_slice(&tmp[..n]);
                        body_start = find(&buf, b"\r\n\r\n").map(|p| p + 4);
                    }
                    let Some(start) = body_start else { continue };
                    let head = String::from_utf8_lossy(&buf[..start]).to_lowercase();
                    let len: usize = head
                        .lines()
                        .find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse().unwrap_or(0)))
                        .unwrap_or(0);
                    while buf.len() < start + len {
                        let n = s.read(&mut tmp).unwrap_or(0);
                        if n == 0 {
                            break;
                        }
                        buf.extend_from_slice(&tmp[..n]);
                    }
                    let body: Value = serde_json::from_slice(&buf[start..start + len]).unwrap_or(Value::Null);
                    reqs.lock().unwrap().push(body);
                    let data = script
                        .lock()
                        .unwrap()
                        .pop_front()
                        .unwrap_or_else(|| reply(Some("script ran out"), vec![], None, json!({})));
                    let raw = data.to_string();
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        raw.len(),
                        raw
                    );
                }
            });
            Self { endpoint, requests }
        }

        fn request(&self, i: usize) -> Value {
            self.requests.lock().unwrap()[i].clone()
        }

        fn count(&self) -> usize {
            self.requests.lock().unwrap().len()
        }
    }

    struct Run {
        result: RunResult,
        engine: FakeEngine,
        tmp: PathBuf,
        events: Vec<Event>,
    }

    impl Drop for Run {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.tmp);
        }
    }

    fn run_agent(script: Vec<Value>, task: &str, max_steps: u32) -> Run {
        let tmp = tmpdir();
        run_agent_in(tmp, script, task, max_steps, false)
    }

    fn run_agent_in(tmp: PathBuf, script: Vec<Value>, task: &str, max_steps: u32, cancelled: bool) -> Run {
        let engine = FakeEngine::start(script);
        let mut agent = Agent::new(ChatClient::new(&engine.endpoint, 10, 512), Workspace::new(tmp.join("ws")).unwrap());
        agent.max_steps = max_steps;
        agent.log_path = Some(tmp.join("run.jsonl"));
        let mut events = Vec::new();
        let cancel = AtomicBool::new(cancelled);
        let result = agent.run(task, &cancel, &mut |e: &Event| events.push(e.clone()));
        Run { result, engine, tmp, events }
    }

    fn last_message(req: &Value) -> Value {
        req["messages"].as_array().unwrap().last().unwrap().clone()
    }

    #[test]
    fn writes_file_then_answers() {
        let r = run_agent(
            vec![
                reply(None, vec![("write_file", json!({"path": "notes/a.txt", "content": "hello"}))], None, json!({})),
                reply(Some("Done: wrote notes/a.txt"), vec![], None, json!({})),
            ],
            "do it",
            25,
        );
        assert_eq!(r.result.status, "done");
        assert_eq!(r.result.answer, "Done: wrote notes/a.txt");
        assert_eq!(fs::read_to_string(r.tmp.join("ws/notes/a.txt")).unwrap(), "hello");
        let names: Vec<String> = r.engine.request(0)["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["function"]["name"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(names, ["list_dir", "read_file", "write_file"]);
        let tool_msg = last_message(&r.engine.request(1));
        assert_eq!(tool_msg["role"], "tool");
        assert_eq!(tool_msg["tool_call_id"], "call_0");
    }

    #[test]
    fn undeclared_tool_name_gets_exact_names_back() {
        let bad = "mcp__strata-visual-browser__browser_take_screenshot";
        let r = run_agent(
            vec![
                reply(Some("<tool_call>…</tool_call>"), vec![], None, json!({"strata_rejected_tool_calls": [
                    {"name": bad, "reason": "undeclared", "closest_declared": "read_file"}]})),
                reply(Some("ok, answering without that tool"), vec![], None, json!({})),
            ],
            "do it",
            25,
        );
        assert_eq!(r.result.status, "done");
        let note = last_message(&r.engine.request(1));
        assert_eq!(note["role"], "user");
        let text = note["content"].as_str().unwrap();
        assert!(text.contains("does not exist"));
        assert!(text.contains(bad));
        assert!(text.contains("Did you mean 'read_file'"));
        assert!(text.contains("list_dir, read_file, write_file"));
    }

    #[test]
    fn repeated_undeclared_names_stop_the_run() {
        let bad = reply(Some("x"), vec![], None, json!({"strata_rejected_tool_calls": [{"name": "nope", "reason": "undeclared"}]}));
        let r = run_agent(vec![bad.clone(), bad.clone(), bad, reply(Some("never"), vec![], None, json!({}))], "do it", 25);
        assert_eq!(r.result.status, "stalled");
        assert_eq!(r.engine.count(), 3);
    }

    #[test]
    fn unreadable_tool_markup_is_reported() {
        let r = run_agent(
            vec![
                reply(Some("<tool_call>{broken"), vec![], None, json!({"strata_unread_tool_markup": true})),
                reply(Some("final"), vec![], None, json!({})),
            ],
            "do it",
            25,
        );
        assert_eq!(r.result.status, "done");
        assert!(last_message(&r.engine.request(1))["content"].as_str().unwrap().contains("could not be read"));
    }

    #[test]
    fn paths_outside_workspace_are_blocked_and_logged() {
        let tmp = tmpdir();
        let outside = tmp.join("evil.txt");
        let r = run_agent_in(
            tmp.clone(),
            vec![
                reply(None, vec![("write_file", json!({"path": "../evil.txt", "content": "x"}))], None, json!({})),
                reply(None, vec![("read_file", json!({"path": outside.display().to_string()}))], None, json!({})),
                reply(Some("gave up"), vec![], None, json!({})),
            ],
            "do it",
            25,
            false,
        );
        assert_eq!(r.result.status, "done");
        assert!(!Path::new(&outside).exists());
        assert_eq!(r.result.tool_errors, 2);
        let msgs = r.engine.request(2)["messages"].clone();
        assert!(msgs[3]["content"].as_str().unwrap().contains("ERROR: path is outside the workspace"));
        assert!(msgs[5]["content"].as_str().unwrap().contains("ERROR: use a path relative to the workspace"));
        let log = fs::read_to_string(r.tmp.join("run.jsonl")).unwrap();
        assert_eq!(log.lines().filter(|l| l.contains("\"event\":\"tool_error\"")).count(), 2);
        assert_eq!(r.events.iter().filter(|e| matches!(e, Event::ToolError { .. })).count(), 2);
    }

    #[test]
    fn bad_json_arguments_return_an_error() {
        let r = run_agent(
            vec![
                reply(None, vec![("read_file", json!("{not json"))], None, json!({})),
                reply(Some("final"), vec![], None, json!({})),
            ],
            "do it",
            25,
        );
        assert_eq!(r.result.tool_errors, 1);
        assert!(last_message(&r.engine.request(1))["content"].as_str().unwrap().contains("not valid JSON"));
    }

    #[test]
    fn identical_calls_warn_then_stop() {
        let tmp = tmpdir();
        fs::write(tmp.join("ws/a.txt"), "A").unwrap();
        let same = reply(None, vec![("read_file", json!({"path": "a.txt"}))], None, json!({}));
        let r = run_agent_in(tmp, vec![same.clone(), same.clone(), same, reply(Some("never"), vec![], None, json!({}))], "do it", 25, false);
        assert_eq!(r.result.status, "stalled");
        assert!(last_message(&r.engine.request(2))["content"].as_str().unwrap().contains("you made this exact call just before"));
        assert!(r.events.iter().any(|e| matches!(e, Event::Stall { .. })));
    }

    #[test]
    fn max_steps() {
        let mut script = Vec::new();
        for _ in 0..5 {
            script.push(reply(None, vec![("list_dir", json!({"path": "."}))], None, json!({})));
            script.push(reply(None, vec![("list_dir", json!({}))], None, json!({})));
        }
        let r = run_agent(script, "do it", 4);
        assert_eq!(r.result.status, "max_steps");
        assert_eq!(r.engine.count(), 4);
    }

    #[test]
    fn cut_off_reply_is_not_reported_as_done() {
        let r = run_agent(vec![reply(Some("partial answ"), vec![], Some("length"), json!({}))], "do it", 25);
        assert_eq!(r.result.status, "cut_off");
    }

    #[test]
    fn engine_down() {
        let tmp = tmpdir();
        let agent = Agent::new(ChatClient::new("http://127.0.0.1:1", 3, 512), Workspace::new(tmp.join("ws")).unwrap());
        let r = agent.run("hi", &AtomicBool::new(false), &mut |_| {});
        assert_eq!(r.status, "engine_error");
        assert!(r.answer.contains("could not reach the engine"));
        let _ = fs::remove_dir_all(tmp);
    }

    #[test]
    fn reasoning_is_not_resent() {
        let mut first = reply(None, vec![("list_dir", json!({}))], None, json!({}));
        first["choices"][0]["message"]["reasoning_content"] = json!("long private thinking");
        let r = run_agent(vec![first, reply(Some("final"), vec![], None, json!({}))], "do it", 25);
        assert!(!r.engine.request(1)["messages"].to_string().contains("long private thinking"));
        // the window still gets to show it
        assert!(r.events.iter().any(|e| matches!(e, Event::Model { reasoning, .. } if reasoning == "long private thinking")));
    }

    #[test]
    fn stop_before_first_turn() {
        let r = run_agent_in(tmpdir(), vec![reply(Some("never"), vec![], None, json!({}))], "do it", 25, true);
        assert_eq!(r.result.status, "stopped");
        assert_eq!(r.engine.count(), 0);
    }
}
