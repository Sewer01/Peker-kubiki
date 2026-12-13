# Кладёт модель Vosk в assets приложения. Модель в git не хранится — она весит 87 МБ.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$candidates = @(
    (Join-Path $root "model\vosk-model-small-ru-0.22"),
    (Join-Path $root "..\dice-score\model\vosk-model-small-ru-0.22"),
    (Join-Path $root "..\dice-score\dist\Покер на кубиках\model\vosk-model-small-ru-0.22")
)
$src = $candidates | Where-Object { Test-Path (Join-Path $_ "am\final.mdl") } | Select-Object -First 1
if (-not $src) { throw "Не нашёл модель vosk-model-small-ru-0.22. Искал здесь: " + ($candidates -join ' | ') }
$dst = Join-Path $here "app\src\main\assets\model"
New-Item -ItemType Directory -Force -Path $dst | Out-Null
$target = Join-Path $dst "vosk-model-small-ru-0.22"
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
Copy-Item $src $target -Recurse -Force
"Модель на месте: " + $target + " (" + [math]::Round(((Get-ChildItem $target -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1) + " МБ)"