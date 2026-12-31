"""Runs Strata's Terminal tools (strata.py of the Control folder) as `kairos TOOL ...`.

The tools and their text are Strata's own. People read "Kairos" and type `kairos`, so the words on the screen are swapped
on the way out; both names have six letters, so tables and full-screen views keep their layout. Nothing is swapped in
machine output (JSON, completion scripts), in paths, or where Strata's own parts are named.

    python engine_tools.py CONTROL_FOLDER TOOL [ARGS...]
"""
import re
import runpy
import sys

NAME = re.compile(r"(?<![\w\\/.-])Strata(?![\w\\/]|\.\w| (?:engine|Control)\b)")
TITLE = re.compile(r"\bSTRATA(?=  )")                 # the heading of a full-screen view
COMMAND = re.compile(r"(?<![\w\\/.-])strata(?=:? (?:\[|-|[a-z]))")


def rebrand(text):
    text = TITLE.sub("KAIROS", text)
    return COMMAND.sub("kairos", NAME.sub("Kairos", text)) if "trata" in text else text


class Screen:
    """A text stream that shows Kairos's name; everything else goes to the real stream."""

    def __init__(self, stream):
        self._stream = stream

    def write(self, text):
        self._stream.write(rebrand(text) if isinstance(text, str) else text)
        return len(text)

    def writelines(self, lines):
        for line in lines:
            self.write(line)

    def __getattr__(self, name):
        return getattr(self._stream, name)


def machine_output(args):
    joined = " ".join(args)
    return "json" in joined or (args[:1] or [""])[0] == "complete"


def main():
    folder, args = sys.argv[1], sys.argv[2:]
    if not machine_output(args):
        sys.stdout, sys.stderr = Screen(sys.stdout), Screen(sys.stderr)
    script = f"{folder}\\strata.py" if "\\" in folder else f"{folder}/strata.py"
    sys.argv = [script, *args]
    sys.path[0] = folder
    runpy.run_path(script, run_name="__main__")


if __name__ == "__main__":
    main()
