param(
    [Parameter(Mandatory)][string]$AndroidSdk,
    [Parameter(Mandatory)][string]$Jdk,
    [string]$BuildToolsVersion = '35.0.0'
)

$ErrorActionPreference = 'Stop'
function Run-Tool($Tool, [string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Build failed in $Tool (exit $LASTEXITCODE)." }
}

$platform = Join-Path $AndroidSdk 'platforms/android-35/android.jar'
$tools = Join-Path $AndroidSdk "build-tools/$BuildToolsVersion"
$jdkBin = Join-Path $Jdk 'bin'
$build = Join-Path $PSScriptRoot ('build/' + [guid]::NewGuid().ToString('N'))
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
New-Item -ItemType Directory -Force $classes,$dex | Out-Null
$resources = Join-Path $build 'resources.zip'
$archive = Join-Path $build 'classes.jar'
$raw = Join-Path $build 'raw.apk'
$apk = Join-Path $build 'inPump-android-unsigned.apk'

$assets = Join-Path $build 'assets'
Copy-Item -LiteralPath "$PSScriptRoot/assets" -Destination $assets -Recurse
Get-ChildItem -LiteralPath "$PSScriptRoot/../app/starter" -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $assets ('starter-' + $_.Name))
}
$dependencies = @(
    'com/squareup/okhttp3/okhttp/4.12.0/okhttp-4.12.0.jar',
    'com/squareup/okio/okio-jvm/3.6.0/okio-jvm-3.6.0.jar',
    'org/jetbrains/kotlin/kotlin-stdlib/1.9.10/kotlin-stdlib-1.9.10.jar',
    'org/jetbrains/kotlin/kotlin-stdlib-jdk7/1.9.10/kotlin-stdlib-jdk7-1.9.10.jar',
    'org/jetbrains/kotlin/kotlin-stdlib-jdk8/1.9.10/kotlin-stdlib-jdk8-1.9.10.jar'
)
$cache = Join-Path $PSScriptRoot 'build/maven'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
$jars = foreach ($dependency in $dependencies) {
    $jar = Join-Path $cache ($dependency.Split('/')[-1])
    if (!(Test-Path -LiteralPath $jar)) {
        Invoke-WebRequest "https://repo.maven.apache.org/maven2/$dependency" -OutFile "$jar.partial"
        Move-Item -LiteralPath "$jar.partial" -Destination $jar -Force
    }
    $jar
}

$webAssets=@('discovery.js','places.js','covers.js','glass.js','groove.js','turntable-metal.png','turntable-base.png','turntable-arm-reference.png')
foreach($file in $webAssets){
    Copy-Item -LiteralPath "$PSScriptRoot/../app/$file" -Destination $assets
}
Run-Tool "$tools/aapt2.exe" @('compile','--dir',"$PSScriptRoot/res",'-o',$resources)
Run-Tool "$tools/aapt2.exe" @('link','-o',$raw,'-I',$platform,'--manifest',
    "$PSScriptRoot/AndroidManifest.xml",'-A',$assets,$resources)
Run-Tool "$jdkBin/javac.exe" @('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',
    "$platform;$tools/core-lambda-stubs.jar",'-classpath',($jars -join ';'),'-d',$classes,"$PSScriptRoot/src/Player.java","$PSScriptRoot/src/Playback.java","$PSScriptRoot/src/Discovery.java")
Run-Tool "$jdkBin/jar.exe" @('cf',$archive,'-C',$classes,'.')
Run-Tool "$jdkBin/java.exe" (@('-cp',"$tools/lib/d8.jar",'com.android.tools.r8.D8',
    '--min-api','26','--lib',$platform,'--output',$dex,$archive)+$jars)
Run-Tool "$jdkBin/jar.exe" @('uf',$raw,'-C',$dex,'classes.dex')
Run-Tool "$tools/zipalign.exe" @('-f','4',$raw,$apk)
Write-Output $apk
