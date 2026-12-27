# inPump for Android

The [GitHub release](https://github.com/Alexa-Perova/inpump/releases/tag/v2.6.17-android) contains the signed APK. Requires Android 8.0 or later. This edition uses the English mobile interface. In radio mode, open the globe and show nearby stations to start online discovery when the list is empty. Open the artwork view from the local playlist bar. The mode button below the artwork switches between Cover, Liquid Glass, Edge Glow, Light Waves, Picture Disc, and Scratch Reveal. The player and playback controls stay visible. Tap the arrow on the equalizer header to expand it.

The project contains the native Java sources, Android manifest and resources, and the editable HTML/CSS/JavaScript UI in `assets/index.html`. The inline hls.js 1.6.13 bundle in that file is a third-party dependency. Its [upstream source](https://github.com/video-dev/hls.js/tree/v1.6.13) and the bundled notices identify its license.

## Build on Windows

Use JDK 17, Android SDK Platform 35, and Android SDK Build Tools 35.0.0. If aapt2 cannot open a directory with non-ASCII characters in its path, build from an ASCII path or map the checkout to a temporary drive letter.

```powershell
.\Build.ps1 -AndroidSdk 'C:\path\to\Android\Sdk' -Jdk 'C:\path\to\jdk-17'
```

The script prints the path to the aligned unsigned APK. To install your contributor build, sign it with your own test key. Android requires the original signing key for in-place updates to the official APK.




The build downloads OkHttp 4.12.0, Okio 3.6.0, and Kotlin 1.9.10 from Maven Central. See the [Android dependency notices](assets/NETWORK-NOTICES.txt).
