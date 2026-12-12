# Сборка переносимой папки программы. Запуск:  pwsh -File build.ps1
# Нужен .NET SDK (ставится один раз: https://dot.net/v1/dotnet-install.ps1 -Channel 8.0).
param(
    [string]$DotNet = "",
    [switch]$SkipPublish
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pub  = Join-Path $root "build\app"
$out  = Join-Path $root "dist\Покер на кубиках"

if (-not $DotNet) {
    $cand = @(
        (Join-Path $env:TEMP "dotnet\dotnet.exe"),
        "$env:ProgramFiles\dotnet\dotnet.exe",
        "dotnet"
    )
    foreach ($c in $cand) { if ($c -eq "dotnet" -or (Test-Path $c)) { $DotNet = $c; break } }
}
$env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"
$env:DOTNET_NOLOGO = "1"

if (-not $SkipPublish) {
    & $DotNet publish (Join-Path $root "src\DiceScore.csproj") -c Release -r win-x64 --self-contained true `
        -o $pub -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
        -p:EnableCompressionInSingleFile=true -p:DebugType=none -p:DebugSymbols=false -v minimal
    if ($LASTEXITCODE -ne 0) { throw "сборка .NET не удалась" }
}
foreach ($f in @("DiceScore.exe")) {
    if (-not (Test-Path (Join-Path $pub $f))) { throw "в сборке нет $f" }
}
if (-not (Test-Path (Join-Path $root "model\vosk-model-small-ru-0.22\am\final.mdl"))) {
    throw "нет офлайн-модели Vosk в папке model"
}

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null
# В пакете — только файл программы и папки: весь .NET и Vosk упакованы внутрь exe.
# exe переименовываем в человеческое имя: содержимое от имени не зависит.
Copy-Item (Join-Path $pub "DiceScore.exe") (Join-Path $out "Покер на кубиках.exe") -Force
Get-ChildItem $pub -File | Where-Object { $_.Name -ne "createdump.exe" -and $_.Extension -eq ".dll" } |
    Copy-Item -Destination $out -Force
Copy-Item (Join-Path $root "web") (Join-Path $out "web") -Recurse -Force
New-Item -ItemType Directory -Force -Path (Join-Path $out "model") | Out-Null
Copy-Item (Join-Path $root "model\vosk-model-small-ru-0.22") (Join-Path $out "model\vosk-model-small-ru-0.22") -Recurse -Force
foreach ($doc in @("Инструкция.txt")) {
    $src = Join-Path $root $doc
    if (Test-Path $src) { Copy-Item $src (Join-Path $out $doc) -Force }
}

$size = (Get-ChildItem $out -Recurse | Measure-Object -Property Length -Sum).Sum
"Готово: $out"
"Размер: {0:N0} МБ, файлов: {1}" -f ($size / 1MB), (Get-ChildItem $out -Recurse -File).Count
