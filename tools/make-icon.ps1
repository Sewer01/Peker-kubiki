# Рисует иконку игры (кубик) и пишет: src\app.ico (для exe) и web\favicon.png (для окна браузера).
# Запуск: powershell -NoProfile -ExecutionPolicy Bypass -File tools\make-icon.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$src  = Join-Path $root "src"
$web  = Join-Path $root "web"

$bgArgb     = [System.Drawing.Color]::FromArgb(255, 15, 43, 34)     # тёмно-зелёный фон игры
$accentArgb = [System.Drawing.Color]::FromArgb(255, 201, 162, 39)   # жёлтый цвет линий премий
$pipArgb    = [System.Drawing.Color]::FromArgb(255, 244, 248, 240)

# Кубик с пятью точками. Картинку сохраняем внутри функции: Bitmap не должен
# уходить наружу через вывод функции — GDI+ потом отказывается с ним работать.
function Draw-Die {
    param([int]$size, [string]$outFile = "", [switch]$AsBytes, [switch]$FullBleed)

    $bmp = [System.Drawing.Bitmap]::new($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    # maskable-иконка: фон на всю площадь, кубик уменьшен — launcher-ы обрезают край
    if ($FullBleed) {
        $bg = [System.Drawing.SolidBrush]::new($bgArgb)
        $g.FillRectangle($bg, 0, 0, $size, $size)
        $bg.Dispose()
    }

    $padRatio = if ($FullBleed) { 0.24 } else { 0.06 }
    $pad = [int]([math]::Max(2, $size * $padRatio))
    $x = $pad; $y = $pad; $w = $size - 2 * $pad; $h = $size - 2 * $pad
    $radius = [int]($size * 0.22)
    $d = $radius * 2
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    if (-not $FullBleed) {
        $brushBg = [System.Drawing.SolidBrush]::new($bgArgb)
        $g.FillPath($brushBg, $path)
        $brushBg.Dispose()
    }
    $pen = [System.Drawing.Pen]::new($accentArgb, [single]([math]::Max(2, $size * 0.055)))
    $g.DrawPath($pen, $path)

    $r = [float]($size * 0.085)
    $o = [float]($size * 0.27)
    $c = [float]($size / 2)
    $brushPip = [System.Drawing.SolidBrush]::new($pipArgb)
    foreach ($p in @(@(0, 0), @(-1, -1), @(1, -1), @(-1, 1), @(1, 1))) {
        $g.FillEllipse($brushPip, ($c + $p[0] * $o - $r), ($c + $p[1] * $o - $r), ($r * 2), ($r * 2))
    }

    $result = $null
    if ($AsBytes) {
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $result = $ms.ToArray()
        $ms.Dispose()
    }
    if ($outFile) { $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png) }

    $pen.Dispose(); $brushPip.Dispose(); $path.Dispose(); $g.Dispose(); $bmp.Dispose()
    if ($AsBytes) { return ,$result }
}

# ico: контейнер с PNG-картинками внутри (Windows 7+ так умеет)
function New-Ico {
    param([object[]]$images, [string]$file)
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    $sizes = @($images | ForEach-Object { $_.size })
    $blobs = @($images | ForEach-Object { ,$_.bytes })
    for ($i = 0; $i -lt $images.Count; $i++) {
        $s = [int]$sizes[$i]
        $w = if ($s -ge 256) { 0 } else { $s }
        $blob = $blobs[$i]
        $bw.Write([byte]$w); $bw.Write([byte]$w)
        $bw.Write([byte]0); $bw.Write([byte]0)
        $bw.Write([uint16]1); $bw.Write([uint16]32)
        $bw.Write([uint32]$blob.Length); $bw.Write([uint32]$offset)
        $offset += $blob.Length
    }
    for ($i = 0; $i -lt $images.Count; $i++) { $bw.Write($blobs[$i]) }
    $bw.Flush()
    [IO.File]::WriteAllBytes($file, $ms.ToArray())
    $bw.Dispose(); $ms.Dispose()
}

Draw-Die -size 512 -outFile (Join-Path $web "favicon.png")
Draw-Die -size 64 -outFile (Join-Path $web "favicon-64.png")
Draw-Die -size 512 -outFile (Join-Path $web "favicon-maskable.png") -FullBleed

$images = @()
foreach ($s in @(16, 24, 32, 48, 64, 128, 256)) {
    $bytes = Draw-Die -size $s -AsBytes
    $images += @{ size = $s; bytes = [byte[]]$bytes }
}
New-Ico -images $images -file (Join-Path $src "app.ico")

"иконки готовы: app.ico " + (Get-Item (Join-Path $src "app.ico")).Length +
    " байт, favicon.png " + (Get-Item (Join-Path $web "favicon.png")).Length + " байт"
