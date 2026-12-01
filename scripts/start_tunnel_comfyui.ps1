# 职责：在 Windows 上建立到 ComfyUI 的 SSH 本地端口转发隧道（前台/后台/状态查询）。
# ============================================================================
# start_tunnel_comfyui.ps1  —  Windows 版 ComfyUI SSH 隧道（本地端口转发）
#
# 作用：把远程 lightcc 机器上 127.0.0.1:7860 的 ComfyUI 服务
#       映射到本地 http://127.0.0.1:8188
#
# 配置来源：env.local（与 qwen 版共用同一数据源，默认 <git根>/env.local）
#   host:     connect.westd.seetacloud.com
#   user:     root
#   port:     <ssh 端口>
#   password: <密码>
#
# 认证：直接读取 env.local 中的密码，通过 SSH_ASKPASS 自动完成，无需交互。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File .\start_tunnel_comfyui.ps1
#   或直接双击 start_tunnel_comfyui.cmd
#
# 环境变量覆盖：
#   $env:WAN22_ENV_FILE               -> 指定 env.local 路径（默认 <git根>/env.local）
#   $env:COMFYUI_API_LOCAL_PORT       -> 本地端口（默认 8188）
#   $env:COMFYUI_SSH_TARGET           -> 形如 user@host，覆盖 env.local 的 host/user
#   $env:COMFYUI_REMOTE_PORT          -> 远端 ComfyUI 端口（默认 7860；也可用 -RemotePort）
# ============================================================================

[CmdletBinding()]
param(
    [string]$LocalPort  = $env:COMFYUI_API_LOCAL_PORT,
    [string]$Target     = $env:COMFYUI_SSH_TARGET,
    [string]$RemotePort = $env:COMFYUI_REMOTE_PORT
)

$ErrorActionPreference = 'Stop'
# 远端 ComfyUI 监听的端口（lightcc 惯例 7860）。
# **已确认真实环境**：lightcc 上的 ComfyUI 就监听 127.0.0.1:7860。
# （曾有一版把这里改成 6006，理由是"7860 是 Gradio 默认端口、必是残留"——那是从注释**推断**的，
#  实测证明推断错了；门禁里那条"不得出现 7860"的断言也因此判错过正确的改动，已改为只断言不变量。）
# 端口已开放 -RemotePort / COMFYUI_REMOTE_PORT——换环境不必再改脚本。
$script:RemotePort = if ($RemotePort) { [int]$RemotePort } else { 7860 }

function Get-RepoRoot {
    $appDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    try {
        $root = (& git -C $appDir rev-parse --show-toplevel 2>$null)
        if ($LASTEXITCODE -eq 0 -and $root) { return $root.Trim() }
    } catch { }
    return $appDir
}

function Read-EnvLocal {
    # 解析 env.local，返回 hashtable：host / user / port / password
    param([string]$Path)

    if (-not (Test-Path $Path)) {
        throw "[FAIL] SSH 配置不存在：$Path"
    }

    $result = @{ host = ''; user = ''; port = ''; password = '' }

    foreach ($rawLine in Get-Content -Path $Path -Encoding UTF8) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrEmpty($line) -or $line.StartsWith('#')) { continue }

        # 新格式：key: value
        if ($line -match '^(host|user|port|password)\s*:\s*(.*)$') {
            $key = $matches[1].ToLower()
            $value = $matches[2].Trim().Trim('"').Trim("'")
            $result[$key] = $value
            continue
        }

        # 兼容旧格式：ssh -p PORT USER@HOST
        if ($line -match '^ssh\s+-p\s+(\d+)\s+([A-Za-z0-9._-]+)@([A-Za-z0-9.-]+)$') {
            $result.port = $matches[1]
            $result.user = $matches[2]
            $result.host = $matches[3]
            continue
        }
        if ($line -eq 'autodl') { continue }
    }

    # 默认值（与 bash 版 ssh_common.sh 对齐）
    if (-not $result.host) { $result.host = 'connect.westd.seetacloud.com' }
    if (-not $result.user) { $result.user = 'root' }
    if (-not $result.port) { $result.port = '22' }

    if ($result.host -notmatch '^[A-Za-z0-9.-]+$') { throw '[FAIL] env.local host 格式错误' }
    if ($result.user -notmatch '^[A-Za-z0-9._-]+$') { throw '[FAIL] env.local user 格式错误' }
    if ($result.port -notmatch '^\d+$' -or [int]$result.port -lt 1 -or [int]$result.port -gt 65535) {
        throw '[FAIL] env.local port 格式错误'
    }

    return $result
}

function Get-ListenerProcessIds {
    # 返回占用指定本地端口的进程 PID 列表
    param([int]$Port)
    $pids = @()
    try {
        $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        foreach ($c in $conns) {
            if ($c.OwningProcess -and $c.OwningProcess -ne 0) {
                $pids += [int]$c.OwningProcess
            }
        }
    } catch {
        # Get-NetTCPConnection 不可用时退回 netstat
        $out = (& netstat -ano -p tcp 2>$null)
        foreach ($line in $out) {
            if ($line -match "TCP\s+[^:]+:$Port\s+.*\sLISTENING\s+(\d+)") {
                $pids += [int]$matches[1]
            }
        }
    }
    return ($pids | Select-Object -Unique)
}

function Stop-LocalListener {
    param([int]$Port)
    $pids = Get-ListenerProcessIds -Port $Port
    if (-not $pids) { return }

    Write-Host "[TUNNEL] 本地端口 $Port 已被占用，先停止旧监听进程：$($pids -join ',')"
    # 循环变量不能叫 $pid：$PID 是 PowerShell 的只读自动变量（当前进程 ID），
    # `foreach ($pid in ...)` 会抛 "Cannot overwrite variable PID because it is read-only or constant."
    # ——实测该错误会让 Stop-LocalListener **恰好在端口被占用时**必然失败，
    # 而端口被占用正是它存在的唯一理由；用户只会看到一句莫名其妙的 [FAIL]。
    foreach ($procId in $pids) {
        try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch { }
    }

    # 最多等 2 秒让端口释放
    for ($i = 0; $i -lt 20; $i++) {
        if (-not (Get-ListenerProcessIds -Port $Port)) { break }
        Start-Sleep -Milliseconds 100
    }

    $remaining = Get-ListenerProcessIds -Port $Port
    if ($remaining) {
        Write-Error "[FAIL] 无法释放本地端口：$Port（残留 PID：$($remaining -join ',')）"
        exit 1
    }
}

function Remove-StaleAskpass {
    # 清掉**已退出进程**遗留的 askpass 助手文件。
    # 这些文件里是**明文密码**，此前会永久留在 %TEMP%（实测能翻出多个上次运行的残留）。
    # 文件名带创建它的 PID，据此判断进程是否还在：只删进程已消失的，
    # 不会碰到正在认证中的隧道（PID 被复用时也只是少删一次，不会误删活着的）。
    $removed = 0
    foreach ($file in @(Get-ChildItem -Path $env:TEMP -Filter 'dsh-askpass-*.cmd' -ErrorAction SilentlyContinue)) {
        if ($file.Name -notmatch '^dsh-askpass-(\d+)\.cmd$') { continue }
        $ownerId = [int]$matches[1]
        if (Get-Process -Id $ownerId -ErrorAction SilentlyContinue) { continue }
        try { Remove-Item -LiteralPath $file.FullName -Force -ErrorAction Stop; $removed++ } catch { }
    }
    if ($removed -gt 0) {
        Write-Host "[TUNNEL] 已清理 $removed 个上次遗留的 askpass 文件（内含明文密码）"
    }
}

function New-Askpass {
    # 创建一个输出密码到 stdout 的 cmd 助手，供 Windows OpenSSH 的 SSH_ASKPASS 机制使用。
    # 返回助手文件路径；失败返回 $null。
    param([string]$Password)
    try {
        $askpass = Join-Path $env:TEMP "dsh-askpass-$PID.cmd"
        # 转义 cmd 特殊字符（% ^ & | < >），避免 echo 被解析
        $escaped = $Password -replace '([%^&|<>])', '^$1'
        Set-Content -Path $askpass -Value "@echo off`r`necho $escaped" -Encoding ASCII
        return $askpass
    } catch {
        return $null
    }
}

function Start-ComfyUITunnel {
    $repoRoot = Get-RepoRoot
    $envFile = if ($env:WAN22_ENV_FILE) { $env:WAN22_ENV_FILE } else { Join-Path $repoRoot 'env.local' }

    Write-Host "[TUNNEL] 读取配置：$envFile"
    $cfg = Read-EnvLocal -Path $envFile

    # 目标主机（允许命令行参数覆盖）
    if (-not $Target) { $Target = "$($cfg.user)@$($cfg.host)" }
    $localPort = if ($LocalPort) { [int]$LocalPort } else { 8188 }
    $sshPort = $cfg.port

    # 权限提示（Windows ACL 没有 600 语义，仅提示）
    try {
        $acl = Get-Acl $envFile
        $open = $acl.Access | Where-Object {
            $_.IdentityReference -match 'Users|Everyone' -and $_.FileSystemRights -match 'Read'
        }
        if ($open) {
            Write-Warning "[WARN] $envFile 对所有用户可读（含明文密码）。建议收紧 ACL，仅当前用户可读。"
        }
    } catch { }

    # 释放本地端口
    Stop-LocalListener -Port $localPort

    Write-Host "[TUNNEL] http://127.0.0.1:$localPort -> $Target`:127.0.0.1:$script:RemotePort"

    $ssh = (Get-Command ssh.exe -ErrorAction SilentlyContinue).Source
    if (-not $ssh) { throw '[FAIL] 未找到 ssh.exe，请确认已安装 OpenSSH Client' }

    $commonArgs = @(
        '-N'
        '-o','ExitOnForwardFailure=yes'
        '-o','ServerAliveInterval=20'
        '-o','ServerAliveCountMax=3'
        '-o','StrictHostKeyChecking=accept-new'
        '-o','ConnectTimeout=10'
        '-p',$sshPort
        '-L',"127.0.0.1:${localPort}:127.0.0.1:${script:RemotePort}"
        $Target
    )

    # ---- 认证：直接用 env.local 密码（SSH_ASKPASS，免交互）----
    if (-not $cfg.password) {
        throw '[FAIL] env.local 未配置 password，无法自动认证。请先在 env.local 中填写密码。'
    }

    Remove-StaleAskpass
    $askpassPath = New-Askpass -Password $cfg.password
    if (-not $askpassPath) {
        throw '[FAIL] 无法创建 SSH_ASKPASS 助手文件。请检查临时目录权限。'
    }

    Write-Host '[TUNNEL] 认证方式：SSH_ASKPASS + env.local 密码（自动，无需交互）'
    $env:SSH_ASKPASS = $askpassPath
    $env:SSH_ASKPASS_REQUIRE = 'force'
    $env:DISPLAY = 'localhost:0'
    $pwArgs = @(
        '-o','PreferredAuthentications=password'
        '-o','PubkeyAuthentication=no'
    ) + $commonArgs
    Start-Process -FilePath $ssh -ArgumentList $pwArgs -WindowStyle Hidden

    Write-Host "[DONE] ComfyUI 通道已后台运行：http://127.0.0.1:$localPort"

    # ---- 验证隧道是否真的建立 ----
    $deadline = (Get-Date).AddSeconds(10)
    $listeners = @()
    while ((Get-Date) -lt $deadline) {
        $listeners = Get-ListenerProcessIds -Port $localPort
        if ($listeners) { break }
        Start-Sleep -Seconds 1
    }
    if ($listeners) {
        Write-Host "[OK] 本地端口 $localPort 已监听（PID $($listeners -join ',')），隧道建立成功"
    } else {
        Write-Warning "[WARN] 10 秒内未检测到本地端口 $localPort 监听，隧道可能未建立。"
        Write-Warning "[WARN] 常见原因：ssh 端口不对（env.local=$sshPort）、密码错误、或对端未监听 127.0.0.1:$script:RemotePort。"
    }
}

try {
    Start-ComfyUITunnel
} catch {
    Write-Host "[FAIL] $_" -ForegroundColor Red
    exit 1
}
