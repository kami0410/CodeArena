# 重启灰烬群岛 · AI角斗场（5177，试炼场 + /city/ 下的群岛争霸）：
# 停掉占着端口的旧服务（连同 start.bat 的旧窗口），开一个新窗口启动，
# 再把因为重启而中断的赛季续上；群岛争霸被打断的对局由服务启动时自己续上（停止的、打完的不动）。
# 以前单独跑在 5178 的城邦争霸也会被停掉：现在它挂在 5177 里，两个进程同时跑会抢同一份存档。
#
# 用法（双击 restart.bat）：
#   restart.bat                 重启
#   restart.bat all -NoResume   重启后不自动续跑
#   restart.bat city            只单独重启旧的 5178 城邦服务（一般用不到；5177 在跑时它会拒绝启动）
param(
  [ValidateSet('all', 'arena', 'city')][string]$Which = 'all',
  [switch]$NoResume
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$env:ARENA_NO_BROWSER = '1'   # 新窗口继承这个变量，重启时不再弹浏览器

function Get-ListenPid([int]$port) {
  @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
}

function Stop-Server([int]$port, [string]$name) {
  $pids = Get-ListenPid $port
  if (-not $pids.Count) { Write-Host "[$name] 端口 $port 上没有在跑的服务"; return }
  foreach ($id in $pids) {
    $me = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
    # 双击 start.bat 开的窗口：node 一停它会卡在"按任意键"，一起关掉
    if ($me) {
      $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($me.ParentProcessId)" -ErrorAction SilentlyContinue
      if ($parent -and $parent.Name -eq 'cmd.exe' -and $parent.CommandLine -match 'start\.bat') { Stop-Process -Id $parent.ProcessId -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "[$name] 已停止旧服务（进程 $id）"
  }
  for ($i = 0; $i -lt 40 -and (Get-ListenPid $port).Count; $i++) { Start-Sleep -Milliseconds 250 }
}

function Start-Server([string]$dir, [int]$port, [string]$name) {
  # 用完整路径：有的环境（NoDefaultCurrentDirectoryInExePath）不在当前目录找程序
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', ('"' + (Join-Path $dir 'start.bat') + '"') -WorkingDirectory $dir
  for ($i = 0; $i -lt 60; $i++) {
    if ((Get-ListenPid $port).Count) { Write-Host "[$name] 已启动：http://127.0.0.1:$port" -ForegroundColor Green; return $true }
    Start-Sleep -Milliseconds 500
  }
  Write-Host "[$name] 30 秒内没起来，去它的窗口看报错" -ForegroundColor Red
  return $false
}

# 服务启动时会把上次没跑完的标成 interrupted；这里把它们续上
function Resume-Interrupted([string]$listUrl, [string]$resumeFmt, [string]$name) {
  # PowerShell 7 的 Invoke-RestMethod 把 JSON 数组当成一个对象输出，过一遍管道才会拆成一条条
  try { $list = @((Invoke-RestMethod -Uri $listUrl -TimeoutSec 10) | ForEach-Object { $_ }) } catch { Write-Host "[$name] 读不到列表，跳过续跑" -ForegroundColor Yellow; return }
  foreach ($x in $list | Where-Object { $_.status -eq 'interrupted' }) {
    $label = if ($x.title) { $x.title } else { $x.id }
    try {
      Invoke-RestMethod -Method Post -Uri ($resumeFmt -f $x.id) -Body '{}' -ContentType 'application/json' -TimeoutSec 15 | Out-Null
      Write-Host "[$name] 已续跑：$label"
    } catch {
      $msg = if ($_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
      Write-Host "[$name] $label 没能续跑：$msg" -ForegroundColor Yellow
    }
  }
}

if ($Which -in 'all', 'arena') {
  # 服务启动时群岛争霸自己续跑被打断的对局；-NoResume 时让它别续
  $env:CITYSTATE_NO_RESUME = if ($NoResume) { '1' } else { '' }
  Stop-Server 5178 '旧的城邦争霸'
  Stop-Server 5177 '灰烬群岛'
  if ((Start-Server $root 5177 '灰烬群岛') -and -not $NoResume) {
    Resume-Interrupted 'http://127.0.0.1:5177/api/seasons' 'http://127.0.0.1:5177/api/seasons/{0}/resume' '试炼场'
  }
}
if ($Which -eq 'city') {
  $env:CITYSTATE_NO_RESUME = if ($NoResume) { '1' } else { '' }
  Stop-Server 5178 '城邦争霸'
  [void](Start-Server (Join-Path $root 'citystate') 5178 '城邦争霸')
}
