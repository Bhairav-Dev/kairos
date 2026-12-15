# Kairos

A local agent harness for running open-weight models on consumer hardware.

Kairos is an early project. It is not finished. So far it holds the build recipe
for the Strata engine that runs Qwen4-35B-A3B on a 6 GB GPU: see
[docs/BUILD.md](docs/BUILD.md) and [scripts/build-engine.ps1](scripts/build-engine.ps1).

It also has a first agent loop that drives the engine's API with file tools
limited to one workspace folder: see [docs/AGENT.md](docs/AGENT.md).

The Kairos desktop app (Rust, Tauri 2) shows each run live, with file previews
for text, images and HTML: see [docs/APP.md](docs/APP.md).

## Credits

Kairos is based on ideas and code from [Strata](https://github.com/Niko1221/Strata),
an MIT-licensed local AI desktop app by Niko1221 and its contributors. See
[NOTICE.md](NOTICE.md) for the license and attribution details.

## License

MIT. See [LICENSE](LICENSE).
