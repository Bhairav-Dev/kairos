//! Kairos core: the agent loop, the engine client and the workspace tools.
//! The desktop window (main.rs) is a thin shell around these.

pub mod agent;
pub mod client;
pub mod tools;

/// Cut a string to at most `n` characters (not bytes), so multi-byte text never splits.
pub fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(n).collect();
        out.push_str(" …");
        out
    }
}
