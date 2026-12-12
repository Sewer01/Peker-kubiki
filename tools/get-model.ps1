# Скачивает офлайн-модель распознавания Vosk (русский, маленькая ~91 МБ)
# и раскладывает её в .\model рядом с DiceScore.exe. Нужна один раз.
# Запуск: powershell -NoProfile -ExecutionPolicy Bypass -File tools\get-model.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dst = Join-Path $root 'model'
$zip = Join-Path $env:TEMP 'vosk-model-small-ru-0.22.zip'
$url = 'https://raw.githubusercontent.com/alphacep/vosk-unity-asr/master/Assets/StreamingAssets/vosk-model-small-ru-0.22.zip'

if (Test-Path (Join-Path $dst 'vosk-model-small-ru-0.22')) {
  Write-Host 'Модель уже на месте: ' (Join-Path $dst 'vosk-model-small-ru-0.22')
  return
}
Write-Host 'Качаю модель…'
Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
New-Item -ItemType Directory -Path $dst -Force | Out-Null
Expand-Archive $zip -DestinationPath $dst -Force
Remove-Item $zip -Force
Write-Host 'Готово: ' (Get-ChildItem $dst | Select-Object -ExpandProperty Name)
