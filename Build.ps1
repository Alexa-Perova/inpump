param(
    [Parameter(Mandatory)]
    [string]$WebView2Sdk,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'dist')
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$sdk = Get-Item -LiteralPath $WebView2Sdk
$managed = Join-Path $sdk.FullName 'lib/net462'
$core = Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $sdk.FullName 'runtimes/win-x64/native/WebView2Loader.dll'
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$exe = Join-Path $OutputDirectory 'inPump.exe'
$icon = Join-Path $PSScriptRoot 'src/inPump.ico'

& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$exe" "/win32icon:$icon" "/reference:$core" "/reference:$forms" /reference:System.Web.Extensions.dll (Join-Path $PSScriptRoot 'src/Player.cs') (Join-Path $PSScriptRoot 'src/Discovery.cs') (Join-Path $PSScriptRoot 'src/PlayerChrome.cs') (Join-Path $PSScriptRoot 'src/PlayerRadio.cs') (Join-Path $PSScriptRoot 'src/RadioStream.cs')
if ($LASTEXITCODE -ne 0) { throw "C# compilation failed with exit code $LASTEXITCODE." }

Copy-Item -LiteralPath $core,$forms,$loader -Destination $OutputDirectory -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'app') -Destination $OutputDirectory -Recurse -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md'),(Join-Path $PSScriptRoot 'LICENSE') -Destination $OutputDirectory -Force
Copy-Item -LiteralPath (Join-Path $sdk.FullName 'LICENSE.txt') -Destination (Join-Path $OutputDirectory 'WebView2-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $sdk.FullName 'NOTICE.txt') -Destination (Join-Path $OutputDirectory 'WebView2-NOTICE.txt') -Force
