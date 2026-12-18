# The wiki's source

The GitHub wiki at <https://github.com/Bhairav-Dev/kairos/wiki> is published from this folder. Edit the pages here, in the same
commit or pull request as the change they describe (see [AGENTS.md](../../AGENTS.md)); do not edit the wiki on GitHub, or the
next publish overwrites it.

## Pages

One Markdown file per wiki page. The file name is the page name with dashes for spaces (`Getting-Started.md` is the page
"Getting Started"). `Home.md` is the front page; `_Sidebar.md` and `_Footer.md` appear on every page. Links between pages use the
page name without `.md`, for example `[Getting started](Getting-Started)`. Links to the repository use full GitHub addresses.

The pages follow [Diátaxis](https://diataxis.fr/): one tutorial (Getting-Started), how-to guides, reference, and explanation.
Keep each page to one kind. Write only what is true and was checked; say "not verified" or "not yet" where that is the case.
Nothing private: no personal names, no paths with a user name (use `C:\models`, `D:\Models`, `%LOCALAPPDATA%\Kairos`), no keys.

## Publishing

The wiki is its own git repository. From a terminal:

```powershell
$wiki = Join-Path $env:TEMP 'kairos-wiki'
git clone https://github.com/Bhairav-Dev/kairos.wiki.git $wiki     # or: git -C $wiki pull
Copy-Item docs\wiki\*.md $wiki -Exclude README.md
git -C $wiki add -A
git -C $wiki commit -m "Publish the wiki from docs/wiki at <commit>"
git -C $wiki push origin master
```

Run it from the repository root. A page deleted here must also be deleted in the wiki clone (`git -C $wiki rm Old-Page.md`).
Before you push, search the pages for anything private.
