# Сквозная проверка офлайн-распознавания: синтезируем речь голосом Windows (ru-RU),
# загоняем её в WebSocket программы и смотрим, что вернёт Vosk.
param([string]$Phrase = "иван шанс тридцать")
$ErrorActionPreference = "Continue"
Add-Type -AssemblyName System.Speech

$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
    16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$wav = Join-Path $env:TEMP "say-test.wav"
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$ru = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'ru*' } | Select-Object -First 1
if ($ru) { $synth.SelectVoice($ru.VoiceInfo.Name) }
"голос: " + $synth.Voice.Name + " ; фраза: " + $Phrase
$synth.SetOutputToWaveFile($wav, $fmt)
$synth.Rate = -1
$synth.Speak($Phrase)
$synth.Dispose()

$all = [IO.File]::ReadAllBytes($wav)
$dataAt = -1; $dataLen = 0
for ($i = 12; $i -lt $all.Length - 8; $i++) {
    if ($all[$i] -eq 0x64 -and $all[$i+1] -eq 0x61 -and $all[$i+2] -eq 0x74 -and $all[$i+3] -eq 0x61) {
        $dataAt = $i + 8
        $dataLen = [BitConverter]::ToInt32($all, $i + 4)
        break
    }
}
if ($dataAt -lt 0) { $dataAt = 44; $dataLen = $all.Length - 44 }
"аудио: $dataLen байт с offset $dataAt"

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ws.ConnectAsync([Uri]"ws://127.0.0.1:48117/ws", [Threading.CancellationToken]::None).Wait()
"подключено: " + $ws.State

$received = New-Object System.Collections.ArrayList
$recvBuf = New-Object byte[] 65536
$recvSeg = New-Object System.ArraySegment[byte] -ArgumentList (, $recvBuf)
$script:recvTask = $ws.ReceiveAsync($recvSeg, [Threading.CancellationToken]::None)

function Poll([int]$ms) {
    while ($true) {
        try { if (-not $script:recvTask.Wait($ms)) { return } }
        catch { "  приём прерван: " + $_.Exception.InnerException.Message; return }
        $r = $script:recvTask.Result
        if ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Text) {
            $txt = [Text.Encoding]::UTF8.GetString($recvBuf, 0, $r.Count)
            [void]$received.Add($txt)
            "  <- " + $txt
        } elseif ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) {
            "  сервер закрыл соединение"; return
        }
        $script:recvTask = $ws.ReceiveAsync($recvSeg, [Threading.CancellationToken]::None)
        $ms = 0
    }
}
function Send-Something($bytes, $kind) {
    $seg = New-Object System.ArraySegment[byte] -ArgumentList (, $bytes)
    $t = $ws.SendAsync($seg, $kind, $true, [Threading.CancellationToken]::None)
    try { $t.Wait(5000) } catch { "  отправка не удалась: " + $t.Exception.InnerException.Message; return $false }
    return $true
}

$grammar = @("иван","мария","сергей","игрок","шанс","крест","закрыть","один","два","три","четыре","пять","шесть","семь","восемь",
             "девять","десять","одиннадцать","двадцать","тридцать","сорок","пятьдесят","шестьдесят",
             "сто","двести","триста","четыреста","пятьсот","тысяча","тысячи","тысяч","ноль","минус",
             "пара","пары","две","тройка","каре","фул","малый","большой","стрит","покер","икс",
             "кубик","кубика","кубиков","премия","премии","отмена","партия","новая","итог","итоги",
             "шестьсот","семьсот","сумма","треугольник","квадрат","одинаковые","шестёрки","пятёрки",
             "четвёрки","единички","двойки","тройки","всего","ошибся","откат",
              "вычеркиваем","вычеркнуть","убираем","убрать","отказываюсь","отказаться",
              "питёрки","питёрка","игроков","партии","плюс","малыш","свои") | Sort-Object -Unique
$json = '{"type":"start","rate":16000,"grammar":[' + (($grammar | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']}'
"-> старт, слов: " + $grammar.Count
if (-not (Send-Something ([Text.Encoding]::UTF8.GetBytes($json)) ([System.Net.WebSockets.WebSocketMessageType]::Text))) { "стоп"; return }
Poll 2000

$off = $dataAt
$sent = 0
while ($off -lt ($dataAt + $dataLen)) {
    $n = [Math]::Min(3200, $dataAt + $dataLen - $off)
    $chunk = New-Object byte[] $n
    [Array]::Copy($all, $off, $chunk, 0, $n)
    if (-not (Send-Something $chunk ([System.Net.WebSockets.WebSocketMessageType]::Binary))) { break }
    $sent++
    Poll 0
    Start-Sleep -Milliseconds 40        # темп как у живого микрофона
    $off += $n
}
"кадров аудио отправлено: $sent"
Send-Something ([Text.Encoding]::UTF8.GetBytes('{"type":"stop"}')) ([System.Net.WebSockets.WebSocketMessageType]::Text) | Out-Null
1..10 | ForEach-Object { Poll 400 }

$result = $received | Where-Object { $_ -like '*"type":"result"*' } | Select-Object -Last 1
""
"ИТОГ: " + $(if ($result) { $result } else { "нет финального результата (сообщений: " + $received.Count + ")" })
