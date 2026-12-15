//! Minimal client for an OpenAI-compatible /v1/chat/completions endpoint.

use crate::truncate;
use serde_json::{json, Value};
use std::time::Duration;

pub struct ChatClient {
    base: String,
    pub model: String,
    pub max_tokens: u32,
    agent: ureq::Agent,
}

impl ChatClient {
    pub fn new(endpoint: &str, timeout_secs: u64, max_tokens: u32) -> Self {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(5))
            .timeout(Duration::from_secs(timeout_secs))
            .build();
        Self {
            base: endpoint.trim().trim_end_matches('/').to_string(),
            model: "local".into(),
            max_tokens,
            agent,
        }
    }

    pub fn chat_url(&self) -> String {
        format!("{}/v1/chat/completions", self.base)
    }

    pub fn chat(&self, messages: &[Value], tools: &Value) -> Result<Value, String> {
        let url = self.chat_url();
        let body = json!({
            "model": self.model, "messages": messages, "max_tokens": self.max_tokens,
            "stream": false, "tools": tools,
        });
        let data: Value = match self.agent.post(&url).send_json(body) {
            Ok(r) => r.into_json().map_err(|e| format!("engine reply is not JSON: {e}"))?,
            Err(ureq::Error::Status(code, r)) => {
                let text = r.into_string().unwrap_or_default();
                return Err(format!("engine returned HTTP {code}: {}", truncate(&text, 500)));
            }
            Err(e) => return Err(format!("could not reach the engine at {url}: {e}")),
        };
        if !data.pointer("/choices/0/message").map_or(false, |m| m.is_object()) {
            return Err(format!("engine reply is not a chat completion: {}", truncate(&data.to_string(), 300)));
        }
        Ok(data)
    }

    /// GET /health: the engine server's status (model name, context size, loaded).
    pub fn health(&self) -> Result<Value, String> {
        let url = format!("{}/health", self.base);
        match self.agent.get(&url).timeout(Duration::from_secs(4)).call() {
            Ok(r) => r.into_json().map_err(|e| format!("health reply is not JSON: {e}")),
            Err(ureq::Error::Status(code, _)) => Err(format!("engine returned HTTP {code}")),
            Err(e) => Err(format!("could not reach the engine: {e}")),
        }
    }
}
