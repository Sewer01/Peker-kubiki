param([string]$root = "C:\Users\sergey\Documents\Strata\Workspace\dice-android\web", [int]$port = 47901)
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
$listener.Start()
"static on http://localhost:$port/ root=$root"
$types = @{ ".html" = "text/html; charset=utf-8"; ".css" = "text/css; charset=utf-8"; ".js" = "text/javascript; charset=utf-8";
  ".png" = "image/png"; ".webmanifest" = "application/manifest+json"; ".json" = "application/json"; ".ico" = "image/x-icon" }
while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $stream = $client.GetStream()
    $reader = [System.IO.StreamReader]::new($stream)
    $line = $reader.ReadLine()
    while (-not [string]::IsNullOrEmpty($reader.ReadLine())) { }
    $path = ($line -split ' ')[1]
    if ($path -eq '/' -or [string]::IsNullOrEmpty($path)) { $path = '/index.html' }
    $path = ($path -split '\?')[0]
    $rel = $path.TrimStart('/') -replace '/', '\'
    $file = Join-Path $root $rel
    if (Test-Path $file -PathType Leaf) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $ext = [IO.Path]::GetExtension($file).ToLowerInvariant()
      $type = if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" }
      $head = "HTTP/1.1 200 OK`r`nContent-Type: $type`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-store`r`nAccess-Control-Allow-Origin: *`r`nConnection: close`r`n`r`n"
    } else {
      $bytes = [Text.Encoding]::UTF8.GetBytes("not found")
      $head = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
    }
    $hb = [Text.Encoding]::ASCII.GetBytes($head)
    $stream.Write($hb, 0, $hb.Length)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
  } catch { } finally { $client.Close() }
}
