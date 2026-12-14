"""Minimal client for an OpenAI-compatible /v1/chat/completions endpoint (standard library only)."""

import json
import urllib.error
import urllib.request


class EngineError(RuntimeError):
    """The engine could not be reached or returned something that is not a chat completion."""


class ChatClient:
    def __init__(self, endpoint="http://127.0.0.1:8099", model="local", timeout=900, max_tokens=4096):
        self.url = endpoint.rstrip("/") + "/v1/chat/completions"
        self.model = model
        self.timeout = timeout
        self.max_tokens = max_tokens

    def chat(self, messages, tools=None):
        body = {"model": self.model, "messages": messages, "max_tokens": self.max_tokens, "stream": False}
        if tools:
            body["tools"] = tools
        req = urllib.request.Request(
            self.url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:500]
            raise EngineError(f"engine returned HTTP {e.code}: {detail}") from e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            raise EngineError(f"could not reach the engine at {self.url}: {e}") from e
        try:
            data = json.loads(raw)
            data["choices"][0]["message"]
        except (ValueError, KeyError, IndexError, TypeError) as e:
            raise EngineError(f"engine reply is not a chat completion: {raw[:300]}") from e
        return data
