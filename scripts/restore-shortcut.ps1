# 一键恢复原始 Antigravity.exe 快捷方式
$ErrorActionPreference = 'Stop'

$RootDir    = Split-Path -Parent $PSScriptRoot
$BackupPath = Join-Path $RootDir 'backup-shortcuts.json'
$AgyExe     = Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'
$ws         = New-Object -ComObject WScript.Shell

if (Test-Path -LiteralPath $BackupPath) {
  $entries = @(Get-Content -LiteralPath $BackupPath -Raw -Encoding UTF8 | ConvertFrom-Json)
  foreach ($e in $entries) {
    if (-not $e.Path) { continue }
    $sc = $ws.CreateShortcut($e.Path)
    $sc.TargetPath       = if ($e.TargetPath -and (Test-Path -LiteralPath $e.TargetPath)) { $e.TargetPath } else { $AgyExe }
    $sc.Arguments        = if ($e.Arguments) { $e.Arguments } else { '--remote-debugging-port=0' }
    $sc.WorkingDirectory = if ($e.WorkingDirectory) { $e.WorkingDirectory } else { Split-Path -Parent $AgyExe }
    $sc.IconLocation     = if ($e.IconLocation) { $e.IconLocation } else { "$AgyExe,0" }
    $sc.Description      = if ($e.Description) { $e.Description } else { 'Antigravity' }
    $sc.Save()
    Write-Output "已恢复快捷方式: $($e.Path) -> $($sc.TargetPath)"
  }
} else {
  foreach ($lnk in @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Antigravity.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Programs')) 'Antigravity.lnk')
  )) {
    if (Test-Path -LiteralPath $lnk) {
      $sc = $ws.CreateShortcut($lnk)
      $sc.TargetPath       = $AgyExe
      $sc.Arguments        = '--remote-debugging-port=0'
      $sc.WorkingDirectory = Split-Path -Parent $AgyExe
      $sc.IconLocation     = "$AgyExe,0"
      $sc.Description      = 'Antigravity'
      $sc.Save()
      Write-Output "已恢复默认快捷方式: $lnk"
    }
  }
}
