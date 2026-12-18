@echo off
rem The Kairos agent and engine tools in a terminal. See docs\TERMINAL.md.
"%~dp0..\node\node.exe" --disable-warning=ExperimentalWarning "%~dp0..\host\cli\kairos.mjs" %*
