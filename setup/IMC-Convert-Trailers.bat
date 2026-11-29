<# : IMC convert trailers - a batch file with PowerShell inside: double-click it (or drop a folder onto it)
@echo off
title IMC - convert trailers for the foyer TVs
set "IMC_BAT=%~f0"
set "IMC_ARG=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ([IO.File]::ReadAllText($env:IMC_BAT))"
if not defined IMC_NOPAUSE (echo. & pause)
exit /b
#>
# ---------------------------------------------------------------------------------------------
# IMC convert trailers. The foyer TVs play MP4 trailers. Some trailers arrive as .mpg, .avi, .wmv,
# .mkv or .mxf files (or as .mov files in a format the TVs can't play). This makes an MP4 copy of
# each one, next to it, with the same name, then moves the old file to the Recycle Bin (so it can
# be put back if needed). Files that already play are left alone.
#   Double-click: it finds the IMC TRAILERS folder (or asks you to pick it).
#   Or drag a folder onto this file to convert the trailers in that folder.
#   Afterwards it offers to do this by itself from then on: every 10 minutes, quietly in the
#   background, new trailers in that folder are converted (Task Scheduler: "IMC convert trailers",
#   log in C:\ProgramData\IMC\convert.log). Run it again and answer N to switch that off.
# The first time, it downloads the free FFmpeg converter (about 100 MB) into C:\ProgramData\IMC.
# ---------------------------------------------------------------------------------------------
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$TOOLS = "C:\ProgramData\IMC\ffmpeg"
$CONVERT = '\.(mpg|mpeg|mpe|m2v|vob|avi|wmv|asf|mkv|mxf|ts|m2ts|mts|flv|3gp|divx|ogv)$'
$CHECK = '\.(mp4|m4v|mov)$'
$HOMEDIR = "C:\ProgramData\IMC"
$CFG = Join-Path $HOMEDIR "convert-folder.txt"
$LOG = Join-Path $HOMEDIR "convert.log"
$TASK = "IMC convert trailers"
$AUTO = ($env:IMC_ARG -eq "/auto")
New-Item -ItemType Directory -Force -Path $HOMEDIR | Out-Null
function Log($t) { try { Add-Content -LiteralPath $LOG -Value ((Get-Date -Format "yyyy-MM-dd HH:mm") + "  " + $t); $l = @(Get-Content -LiteralPath $LOG); if ($l.Count -gt 400) { $l | Select-Object -Last 300 | Set-Content -LiteralPath $LOG } } catch {} }
function Say($t, $c = "Gray") { if ($AUTO) { if ($c -ne "Gray" -and $t.Trim() -and $t -notmatch '^\s*=+') { Log $t.Trim() } } else { Write-Host $t -ForegroundColor $c } }
function Ask($q) { while ($true) { $a = Read-Host "$q (Y/N)"; if ($a -match '^[yY]') { return $true }; if ($a -match '^[nN]') { return $false } } }
function Task-On { [bool](Get-ScheduledTask -TaskName $TASK -ErrorAction SilentlyContinue) }
function Install-Auto($folder) {
  Set-Content -LiteralPath $CFG -Value $folder -Encoding UTF8
  $me = Join-Path $HOMEDIR "IMC-Convert-Trailers.bat"
  if ($env:IMC_BAT -ne $me) { Copy-Item -LiteralPath $env:IMC_BAT -Destination $me -Force }
  $vbs = Join-Path $HOMEDIR "convert-hidden.vbs"
  Set-Content -LiteralPath $vbs -Encoding ASCII -Value ('Set s = CreateObject("WScript.Shell")' + "`r`n" + 's.Environment("PROCESS")("IMC_NOPAUSE") = "1"' + "`r`n" + 's.Run "cmd.exe /c ""' + $me + '"" /auto", 0, True')
  $who = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $a = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`""
  $e = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10) -RepetitionDuration (New-TimeSpan -Days 3650)
  $l = New-ScheduledTaskTrigger -AtLogOn -User $who
  $w = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
  $o = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3)
  Register-ScheduledTask -TaskName $TASK -Action $a -Trigger @($e, $l) -Principal $w -Settings $o -Force | Out-Null
  Log "Automatic converting switched on for $folder"
}
function Remove-Auto { Unregister-ScheduledTask -TaskName $TASK -Confirm:$false -ErrorAction SilentlyContinue; Log "Automatic converting switched off" }

if ($AUTO) { try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = "BelowNormal" } catch {} }
if ($env:IMC_ARG -eq "/off") { Remove-Auto; Write-Host "Automatic converting is off." -ForegroundColor Green; exit }
if (-not $AUTO) {
Clear-Host
Say "  =====================================================" Yellow
Say "        IMC  -  CONVERT TRAILERS FOR THE FOYER TVs" Yellow
Say "  =====================================================" Yellow
Say "  Makes an MP4 of any trailer the TVs can't play."
Say "  Keep this window open until it says Finished."
Say ""
}

# ----- 1. which folder -----
$dir = $env:IMC_ARG
$INSTALL = ($dir -eq "/install")
if ($AUTO -or $INSTALL) { $dir = $(if (Test-Path -LiteralPath $CFG) { (Get-Content -LiteralPath $CFG -Raw).Trim() } else { "" }); if ($INSTALL -and $env:IMC_DIR) { $dir = $env:IMC_DIR }
  if (-not $dir -or -not (Test-Path -LiteralPath $dir -PathType Container)) { Log "The trailers folder ($dir) isn't there: nothing done"; exit } }
if ($INSTALL) { Install-Auto $dir; Write-Host "Automatic converting is on for $dir" -ForegroundColor Green; exit }
if ($dir -and -not (Test-Path -LiteralPath $dir -PathType Container)) { $dir = Split-Path -LiteralPath $dir -Parent }
if (-not $dir) {
  $found = New-Object System.Collections.Generic.List[string]
  $tryList = @((Join-Path ([Environment]::GetFolderPath("Desktop")) "IMC TRAILERS"), (Join-Path $env:USERPROFILE "Desktop\IMC TRAILERS"), (Join-Path $env:USERPROFILE "My Drive\IMC TRAILERS"))
  foreach ($d in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) { foreach ($p in @("My Drive\IMC TRAILERS", "IMC TRAILERS")) { $tryList += (Join-Path $d.Root $p) } }
  foreach ($x in $tryList) { if ((Test-Path -LiteralPath $x -PathType Container) -and $x -ne "C:\IMC TRAILERS") { $full = (Resolve-Path -LiteralPath $x).ProviderPath; if (-not $found.Contains($full)) { $found.Add($full) } } }
  if ($found.Count -eq 1) { $dir = $found[0] }
  elseif ($found.Count -gt 1) {
    Say "Found more than one IMC TRAILERS folder:" Cyan
    for ($i = 0; $i -lt $found.Count; $i++) { Say ("   " + ($i + 1) + ".  " + $found[$i]) }
    while (-not $dir) { $a = Read-Host "Type the number of the folder to convert, then press Enter"; if ($a -match '^\d+$' -and [int]$a -ge 1 -and [int]$a -le $found.Count) { $dir = $found[[int]$a - 1] } }
  } else {
    Add-Type -AssemblyName System.Windows.Forms
    $fb = New-Object System.Windows.Forms.FolderBrowserDialog
    $fb.Description = "Pick the folder with the trailers in it"
    if ($fb.ShowDialog() -ne "OK") { Say "No folder picked. Nothing was changed." Yellow; exit }
    $dir = $fb.SelectedPath
  }
}
Say "Folder: $dir" $(if ($AUTO) { "Gray" } else { "Green" })

# ----- 2. the converter (FFmpeg), downloaded once -----
function Find-FF { Get-ChildItem -LiteralPath $TOOLS -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1 }
$ff = Find-FF
if (-not $ff) {
  Say ""
  Say "Downloading the free FFmpeg converter (about 100 MB, one time only)..." Cyan
  New-Item -ItemType Directory -Force -Path $TOOLS | Out-Null
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $zip = Join-Path $env:TEMP "imc-ffmpeg.zip"
  $urls = @("https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
            "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip")
  foreach ($u in $urls) {
    if ($ff) { break }
    try { Invoke-WebRequest $u -OutFile $zip -UseBasicParsing; Expand-Archive -LiteralPath $zip -DestinationPath $TOOLS -Force; Remove-Item $zip -ErrorAction SilentlyContinue; $ff = Find-FF }
    catch { Say "  (that download didn't work, trying another)" DarkGray }
  }
  if (-not $ff) { Say "Couldn't download the converter. Check the internet connection and try again." Red; exit }
  Say "Converter ready." Green
}
$ffmpeg = $ff.FullName
$ffprobe = Join-Path $ff.DirectoryName "ffprobe.exe"

# ----- 3. which files need converting -----
function Video-Codec($path) {
  if (-not (Test-Path -LiteralPath $ffprobe)) { return "h264" }
  try { $c = & $ffprobe -v error -select_streams v:0 -show_entries stream=codec_name -of default=nw=1:nk=1 "$path" 2>$null; return ("" + $c).Trim().ToLower() } catch { return "" }
}
# what the picture is: codec, size, frames per second, colour depth, bit rate
function Video-Info($path) {
  $i = @{ codec = ""; w = 0; h = 0; fps = 0; pix = ""; kbps = 0 }
  if (-not (Test-Path -LiteralPath $ffprobe)) { $i.codec = "h264"; return $i }
  try {
    $lines = & $ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,avg_frame_rate,r_frame_rate,pix_fmt,bit_rate -show_entries format=bit_rate -of default=nw=1 "$path" 2>$null
    foreach ($l in $lines) { $k, $v = ("" + $l).Split("=", 2); if ($null -eq $v) { continue }; $v = $v.Trim()
      switch ($k) { "codec_name" { $i.codec = $v.ToLower() } "width" { $i.w = [int]$v } "height" { $i.h = [int]$v } "pix_fmt" { $i.pix = $v }
        "bit_rate" { if ($v -match '^\d+$' -and [int64]$v -gt $i.kbps * 1000) { $i.kbps = [int]([int64]$v / 1000) } }
        { $_ -eq "avg_frame_rate" -or $_ -eq "r_frame_rate" } { if ($v -match '^(\d+)/(\d+)$' -and [int]$Matches[2] -gt 0) { $f = [double]$Matches[1] / [double]$Matches[2]; if ($f -gt $i.fps -and $f -lt 400) { $i.fps = $f } } } } }
  } catch {}
  return $i
}
# too much for an ordinary foyer PC to play smoothly in a browser (it jumps): not H.264, bigger than Full HD, over 30 frames a second, 10-bit colour or a very high bit rate
function Too-Heavy($i) {
  if (-not $i.codec) { return "" }
  if ($i.codec -ne "h264") { return "not H.264 (" + $i.codec + ")" }
  if ($i.w -gt 1920 -or $i.h -gt 1088) { return "bigger than Full HD (" + $i.w + "x" + $i.h + ")" }
  if ($i.fps -gt 31) { return ([math]::Round($i.fps)).ToString() + " frames a second" }
  if ($i.pix -and $i.pix -notmatch '^yuv(j)?420p$') { return "unusual colour format (" + $i.pix + ")" }
  if ($i.kbps -gt 16000) { return "very high bit rate (" + [math]::Round($i.kbps / 1000) + " Mbps)" }
  return ""
}
# old files go here when the Recycle Bin can't take them (Google Drive folders); folders starting with _ are never looked in
$OLD = Join-Path $dir "_old trailers (converted)"
function Put-Away($f, $why) {
  try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f.FullName, "OnlyErrorDialogs", "SendToRecycleBin"); return "the old file is in the Recycle Bin" } catch {}
  try { New-Item -ItemType Directory -Force -Path $OLD | Out-Null; $t = Join-Path $OLD $f.Name; if (Test-Path -LiteralPath $t) { $t = Join-Path $OLD ([IO.Path]::GetFileNameWithoutExtension($f.Name) + " " + (Get-Date -Format "yyyyMMdd-HHmmss") + $f.Extension) }
        Move-Item -LiteralPath $f.FullName -Destination $t -Force; try { (Get-Item -LiteralPath $t).LastWriteTime = Get-Date } catch {}; return "the old file is in the ""_old trailers (converted)"" folder" } catch { return "" }
}
Add-Type -AssemblyName Microsoft.VisualBasic
# the trailer a file belongs to: "DUNE 3 (foyer) (foyer).mp4" and "DUNE 3.mov" are both "dune 3"
function Trailer-Base($name) { return (($name -replace '\.part\.mp4$', '') -replace '\.[A-Za-z0-9]{2,4}$', '' -replace '(\s*\(foyer\))+$', '').Trim().ToLower() }
function All-Files { @(Get-ChildItem -LiteralPath $dir -File -Recurse -Depth 3 -ErrorAction SilentlyContinue | Where-Object { $_.FullName.Substring($dir.Length) -notmatch '\\_' }) }
# tidy up: half-made files left behind, and repeated copies from an older version of this tool ("X (foyer) (foyer).mp4")
foreach ($f in (All-Files)) {
  if ($f.Name -match '\.part\.mp4$' -and ((Get-Date) - $f.LastWriteTime).TotalMinutes -gt 60) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue; Say ("Removed a half-made file: " + $f.Name) Cyan; continue }
  if ($f.Name -match '( \(foyer\)){2,}') {
    # only put it away when another copy of the same trailer is still in the folder; if it is the last copy, just fix its name
    $tb = Trailer-Base $f.Name; $other = @(All-Files | Where-Object { $_.FullName -ne $f.FullName -and $_.Name -notmatch '\.part\.mp4$' -and $_.Length -gt 200000 -and (Trailer-Base $_.Name) -eq $tb })
    if ($other.Count) { $r = Put-Away $f "repeat"; Say ("Put away a repeated copy: " + $f.Name) Cyan }
    else { $nn = ($f.Name -replace '( \(foyer\))+\.mp4$', ' (foyer).mp4'); if ($nn -ne $f.Name -and -not (Test-Path -LiteralPath (Join-Path $f.DirectoryName $nn))) { try { Rename-Item -LiteralPath $f.FullName -NewName $nn; Say ("Fixed the name: " + $nn) Cyan } catch {} } }
  }
}
# old files that were put away more than 14 days ago are deleted for good
# (never the last copy of a trailer: if the folder has no other copy, it is kept so the hub can bring it back)
if (Test-Path -LiteralPath $OLD) { $live = @{}; foreach ($g in (All-Files)) { if ($g.Name -notmatch '\.part\.mp4$' -and $g.Length -gt 200000) { $live[(Trailer-Base $g.Name)] = 1 } }
  foreach ($f in @(Get-ChildItem -LiteralPath $OLD -File -ErrorAction SilentlyContinue)) { if (((Get-Date) - $f.LastWriteTime).TotalDays -gt 14 -and ($f.Name -match '\.part\.mp4$' -or $live.ContainsKey((Trailer-Base $f.Name)))) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue; Say ("Deleted an old file (put away over 2 weeks ago): " + $f.Name) Cyan } }
  if (-not (Get-ChildItem -LiteralPath $OLD -Force -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $OLD -Force -ErrorAction SilentlyContinue } }
function Done-Mp4($f) {   # an MP4 of this trailer made already?
  $base = [IO.Path]::GetFileNameWithoutExtension($f.Name)
  foreach ($n in @(($base + ".mp4"), ($base + " (foyer).mp4"))) { $p = Join-Path $f.DirectoryName $n
    if ($p -ne $f.FullName -and (Test-Path -LiteralPath $p)) { $g = Get-Item -LiteralPath $p; if ($g.Length -gt 200000 -and ((Get-Date) - $g.LastWriteTime).TotalMinutes -gt 2 -and -not (Too-Heavy (Video-Info $p))) { return $true } } }
  return $false
}
$todo = @()
foreach ($f in (All-Files)) {
  if ($f.Name -match '\.part\.mp4$' -or $f.Length -lt 20000) { continue }
  if ($f.Name -match '\(foyer\)\.mp4$') { continue }
  if ($AUTO -and ((Get-Date) - $f.LastWriteTime).TotalMinutes -lt 3) { continue }   # still being copied in: next time
  $need = ($f.Name -match $CONVERT)
  if (-not $need -and $f.Name -match $CHECK) { $why = Too-Heavy (Video-Info $f.FullName); $need = [bool]$why; if ($why) { Log ("Needs converting (" + $why + "): " + $f.Name) } }
  if (-not $need) { continue }
  if (Done-Mp4 $f) { $r = Put-Away $f "done"; Say ("Already converted, so put the old one away: " + $f.Name) Cyan; continue }
  $todo += $f
}
Say ""
if ($todo.Count -eq 0) { Say "Nothing to convert: every trailer in this folder already plays on the foyer TVs." $(if ($AUTO) { "Gray" } else { "Green" }) }
else {
Say ("" + $todo.Count + " trailer" + $(if ($todo.Count -ne 1) { "s" }) + " to convert:") Cyan
foreach ($f in $todo) { Say ("   " + $f.Name) }
Say ""
Say "Each one takes about a minute (longer on an old PC)." Gray

# ----- 4. convert -----
$ok = 0; $bad = 0; $n = 0
foreach ($f in $todo) {
  $n++
  $base = [IO.Path]::GetFileNameWithoutExtension($f.Name)
  $out = Join-Path $f.DirectoryName ($base + ".mp4")
  if ((Test-Path -LiteralPath $out) -and ($out -ne $f.FullName)) { $out = Join-Path $f.DirectoryName ($base + " (foyer).mp4") }
  if ($out -eq $f.FullName) { $out = Join-Path $f.DirectoryName ($base + " (foyer).mp4") }
  $part = $out + ".part.mp4"
  Say ""
  Say ("[$n of $($todo.Count)]  " + $f.Name + "  ->  " + [IO.Path]::GetFileName($out)) Yellow
  # H.264 + AAC MP4 that every browser plays; interlaced TV-style files are smoothed; fast start for quick playback.
  # Made light enough for an ordinary PC: no bigger than Full HD and no more than 30 frames a second (60 -> 30, 50 -> 25), so it plays without jumping.
  $vi = Video-Info $f.FullName
  $vf = "yadif=deint=interlaced,scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2"
  if ($vi.fps -gt 31) { $vf += ",fps=" + [math]::Round($vi.fps / 2, 3).ToString([Globalization.CultureInfo]::InvariantCulture) }
  $ffa = @("-hide_banner", "-loglevel", "error", "-stats", "-y", "-i", $f.FullName,
            "-map", "0:v:0", "-map", "0:a:0?", "-vf", $vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-maxrate", "8M", "-bufsize", "16M", "-g", "50", "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4", $part)
  $ErrorActionPreference = "Continue"
  if ($AUTO) {   # in the background: quietly (this whole run is at low priority, so the PC stays quick)
    $msg = & $ffmpeg ($ffa | Where-Object { $_ -ne "-stats" }) 2>&1 | Select-Object -Last 3; $code = $LASTEXITCODE
    if ($code -ne 0) { Log ("   FFmpeg said: " + (($msg | ForEach-Object { "$_" }) -join " / ")) }
  } else { & $ffmpeg @ffa; $code = $LASTEXITCODE }
  $ErrorActionPreference = "Stop"
  if ($code -eq 0 -and (Test-Path -LiteralPath $part) -and (Get-Item -LiteralPath $part).Length -gt 20000) {
    Move-Item -LiteralPath $part -Destination $out -Force
    $r = Put-Away $f "converted"
    if ($r) { Say "   Done. $r." Green } else { Say "   Done (couldn't move the old file: delete it yourself)." Green }
    $ok++
  } else {
    Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue
    Say "   This one couldn't be converted (the file may be damaged or still copying). It was left as it was." Red
    $bad++
  }
}
Say ""
Say "  =====================================================" Yellow
Say ("  Finished: " + $ok + " converted" + $(if ($bad) { ", $bad couldn't be" })) Yellow
Say "  =====================================================" Yellow
Say "  In the hub, click Check on the Trailers page to see them."
}

# ----- 5. from now on, by itself -----
if (-not $AUTO) {
  Say ""
  if (Task-On) {
    $was = $(if (Test-Path -LiteralPath $CFG) { (Get-Content -LiteralPath $CFG -Raw).Trim() } else { "" })
    Install-Auto $dir   # (also puts this newer copy in place for the background runs)
    if ($was -ne $dir) { Say "Automatic converting now watches this folder." Green }
    else { Say "Automatic converting is on: new trailers in this folder are converted by themselves every 10 minutes." Green }
  } elseif ($env:IMC_NOASK) { } elseif (Ask "Convert new trailers in this folder by themselves from now on (every 10 minutes, in the background)?") {
    try { Install-Auto $dir; Say "Done. New trailers in this folder will be converted by themselves while this PC is on." Green }
    catch { Say "Couldn't switch that on: $($_.Exception.Message)" Red }
  } else { Say "OK. Double-click this again whenever new trailers arrive." Gray }
}
