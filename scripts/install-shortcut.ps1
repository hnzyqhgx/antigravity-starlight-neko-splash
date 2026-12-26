# 将桌面与开始菜单的 Antigravity 快捷方式切换为本启动动画版，自动备份原始快捷方式并加只读保护防覆盖
$ErrorActionPreference = 'Stop'

$RootDir    = Split-Path -Parent $PSScriptRoot
$VbsPath    = Join-Path $RootDir 'launch.vbs'
$BackupPath = Join-Path $RootDir 'backup-shortcuts.json'
$AgyExe     = Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'

if (-not (Test-Path -LiteralPath $VbsPath)) {
  throw "缺少启动脚本: $VbsPath"
}

$ws = New-Object -ComObject WScript.Shell
$desktopDir  = [Environment]::GetFolderPath('Desktop')
$programsDir = [Environment]::GetFolderPath('Programs')
$targets = @(
  (Join-Path $desktopDir 'Antigravity.lnk'),
  (Join-Path $programsDir 'Antigravity.lnk')
) | Where-Object { Test-Path -LiteralPath $_ }

if (@($targets).Count -eq 0) {
  throw '未在桌面或开始菜单找到 Antigravity.lnk，请确认已安装 Antigravity。'
}

# 首次安装时保存原始快捷方式信息，不覆盖已有备份
if (-not (Test-Path -LiteralPath $BackupPath)) {
  $backups = @()
  foreach ($lnk in $targets) {
    $sc = $ws.CreateShortcut($lnk)
    $isWrapper = ([string]$sc.TargetPath -match 'wscript\.exe$')
    $backups += [PSCustomObject]@{
      Path             = $lnk
      TargetPath       = if ($isWrapper) { $AgyExe } else { $sc.TargetPath }
      Arguments        = if ($isWrapper) { '--remote-debugging-port=0' } else { $sc.Arguments }
      WorkingDirectory = if ($isWrapper) { Split-Path -Parent $AgyExe } else { $sc.WorkingDirectory }
      IconLocation     = if ($isWrapper) { "$AgyExe,0" } else { $sc.IconLocation }
      Description      = if ($isWrapper) { 'Antigravity' } else { $sc.Description }
    }
  }
  $json = ConvertTo-Json -InputObject @($backups) -Depth 4
  [System.IO.File]::WriteAllText($BackupPath, $json + "`r`n", (New-Object System.Text.UTF8Encoding($false)))
  Write-Output "已备份原始快捷方式至: $BackupPath"
}

foreach ($lnk in $targets) {
  # 写入前先解除可能已有的只读属性，保存后再启用只读以防 Antigravity 启动时重置快捷方式
  $fi = Get-Item -LiteralPath $lnk
  $fi.IsReadOnly = $false

  $sc = $ws.CreateShortcut($lnk)
  $sc.TargetPath       = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $sc.Arguments        = "//nologo `"$VbsPath`""
  $sc.WorkingDirectory = $RootDir
  $sc.IconLocation     = "$AgyExe,0"
  $sc.Description      = 'Antigravity (星光猫娘启动动画版)'
  $sc.Save()

  (Get-Item -LiteralPath $lnk).IsReadOnly = $true
  Write-Output "已更新并开启只读防覆盖保护: $lnk"
}
