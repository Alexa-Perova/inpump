# inPump

Hi, I’m Alexa. I do a bit of everything. I make music in Suno, do a little vibe coding, and somewhere along the way I built inPump, a cozy player for anyone who misses old-school music players. Well… my take on one, anyway.

inPump plays local audio and internet radio. Explore stations by city, genre, or location on the globe.

| Platform | Download | Source |
| --- | --- | --- |
| Windows x64 · English | [Portable ZIP](https://github.com/Alexa-Perova/inpump/releases/tag/v2.7.1-windows) | [Windows host](src) and [player interface](app) |
| Android · Russian | [Signed APK](https://github.com/Alexa-Perova/inpump/releases/tag/v2.6.10-android) | [Android source and build instructions](android) |

## Windows

Extract the entire ZIP and launch **inPump.exe**. Requires x64 Windows, .NET Framework 4.6.2 or later, and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Automatic web discovery uses the Windows-provided curl.exe.

Double-click the center of the top bar to switch between full and compact views. Compact mode keeps the display, graphic equalizer, and playback controls. Double-click the graphic equalizer, playlist, or radio tuner header to collapse or expand that block. The player remembers each setting.

In **RADIO** mode, open **GLOBE** and select **NEARBY STATIONS**. An empty list starts a search for a nearby city through Radio Browser, Online Radio Box, web results, and Top Radio in supported Russian cities. Public HTTPS streams that pass a muted playback check are added to your local map with a **SOURCE** link. Positions from city listings are approximate. Coverage depends on public listings and compatible streams.

## Build Windows

Extract the Microsoft.Web.WebView2 SDK identified below, then run Build.ps1 in Windows PowerShell with -WebView2Sdk followed by the path to the extracted SDK. The portable build is written to the dist folder.

SDK: [Microsoft.Web.WebView2 1.0.3537.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3537.50)

## Contribute

inPump is free and open source under GPL-3.0. If you’d like to help shape it, come try it out. Bug reports, translations, local radio sources, and pull requests are all welcome. [Read the contribution guide](CONTRIBUTING.md).

## Licenses and credits

inPump source is released under [GPL-3.0-only](LICENSE). Third-party components and data retain their own terms.

- [GeoNames](https://www.geonames.org/export/) city data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The global table keeps populated-place names, ASCII names, coordinates, and country codes. The separate Top Radio city table keeps a Russian subset.
- [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) supplies the rounded and simplified land map and administrative areas.
- [Radio Browser](https://www.radio-browser.info/), [Online Radio Box](https://onlineradiobox.com/), and [Top Radio](https://top-radio.ru/) provide station metadata and links. Broadcasts and station logos belong to their respective owners.
- Windows bundles Microsoft WebView2 SDK redistributables with their notices. The WebView2 Runtime is installed separately.
- Android includes hls.js 1.6.13 under the [Apache License 2.0](android/assets/Apache-2.0.txt). See the [hls.js notice](android/assets/HLS-LICENSE.txt).

## Starter playlist and covers

Both editions include six original songs from Alexa-Perova, created with Suno. The owner includes the tracks with this project under GPL-3.0-only to the extent rights apply. See [the playlist](app/starter/playlist.js) for the track names and order. On Windows, the cover button shows embedded MP3 artwork in the playlist area. The playlist header shows the title, then the artist and album when present. Android uses its own cover screen. Automatic globe search is available on Windows and Android. Windows switches radio streams without an artificial sound and fades in the new stream. Android keeps optional tuning noise off by default.
