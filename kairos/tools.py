"""Workspace-scoped file tools. Every path must resolve inside the workspace; nothing is ever deleted."""

import json
import os


class ToolError(Exception):
    """A tool call that could not be carried out. The message is sent back to the model."""


class Workspace:
    def __init__(self, root, max_read_bytes=200_000):
        self.root = os.path.realpath(os.path.abspath(root))
        if not os.path.isdir(self.root):
            raise ValueError(f"workspace is not a folder: {self.root}")
        self.max_read_bytes = max_read_bytes
        self._handlers = {
            "list_dir": self.list_dir,
            "read_file": self.read_file,
            "write_file": self.write_file,
        }

    # -- path safety -------------------------------------------------------

    def resolve(self, path):
        if not isinstance(path, str) or not path.strip():
            raise ToolError("path must be a non-empty string")
        if os.path.isabs(path) or (len(path) > 1 and path[1] == ":"):
            raise ToolError(f"use a path relative to the workspace, not an absolute path: {path}")
        full = os.path.realpath(os.path.join(self.root, path))
        try:
            inside = os.path.commonpath([self.root, full]) == self.root
        except ValueError:          # different drives on Windows
            inside = False
        if not inside:
            raise ToolError(f"path is outside the workspace: {path}")
        return full

    # -- tools -------------------------------------------------------------

    def list_dir(self, path="."):
        full = self.resolve(path)
        if not os.path.isdir(full):
            raise ToolError(f"not a folder: {path}")
        entries = []
        for name in sorted(os.listdir(full)):
            p = os.path.join(full, name)
            entries.append(name + "/" if os.path.isdir(p) else name)
        return "\n".join(entries) if entries else "(empty folder)"

    def read_file(self, path):
        full = self.resolve(path)
        if not os.path.isfile(full):
            raise ToolError(f"file not found: {path}")
        size = os.path.getsize(full)
        with open(full, "rb") as f:
            data = f.read(self.max_read_bytes)
        text = data.decode("utf-8", "replace")
        if size > self.max_read_bytes:
            text += f"\n[truncated: showed {self.max_read_bytes} of {size} bytes]"
        return text

    def write_file(self, path, content):
        if not isinstance(content, str):
            raise ToolError("content must be a string")
        full = self.resolve(path)
        if os.path.isdir(full):
            raise ToolError(f"path is a folder: {path}")
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8", newline="") as f:
            f.write(content)
        return f"wrote {len(content.encode('utf-8'))} bytes to {path}"

    # -- dispatch ----------------------------------------------------------

    @property
    def names(self):
        return list(self._handlers)

    def run(self, name, arguments):
        """Run a tool. `arguments` is the JSON string (or dict) the model sent."""
        if name not in self._handlers:
            raise ToolError(f"unknown tool: {name}. Valid tools: {', '.join(self.names)}")
        if isinstance(arguments, str):
            try:
                args = json.loads(arguments) if arguments.strip() else {}
            except ValueError as e:
                raise ToolError(f"arguments are not valid JSON: {e}") from e
        else:
            args = arguments or {}
        if not isinstance(args, dict):
            raise ToolError("arguments must be a JSON object")
        try:
            return self._handlers[name](**args)
        except TypeError as e:
            raise ToolError(f"bad arguments for {name}: {e}") from e
        except OSError as e:
            raise ToolError(f"{name} failed: {e}") from e

    def specs(self):
        """OpenAI-format tool declarations."""
        def fn(name, desc, props, required):
            return {"type": "function", "function": {
                "name": name, "description": desc,
                "parameters": {"type": "object", "properties": props, "required": required}}}
        path = {"type": "string", "description": "Path relative to the workspace folder"}
        return [
            fn("list_dir", "List files and folders in a workspace folder. Folders end with /.",
               {"path": {**path, "description": "Folder relative to the workspace; '.' is the workspace itself"}}, []),
            fn("read_file", "Read a UTF-8 text file from the workspace.", {"path": path}, ["path"]),
            fn("write_file", "Create or overwrite a UTF-8 text file in the workspace. Creates parent folders.",
               {"path": path, "content": {"type": "string", "description": "The full file content"}},
               ["path", "content"]),
        ]
