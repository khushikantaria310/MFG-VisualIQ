#requires -Version 5.1
# Run in a dedicated Windows PowerShell 5.1 process. No global environment edits.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw 'FAIL Missing backend virtual environment' }

$port = $null
try { $listeners = @(Get-NetTCPConnection -State Listen) }
catch { throw 'BLOCKED Cannot inspect host listeners in this PowerShell session' }
foreach ($candidate in 8000, 8001) {
    $owners = @($listeners | Where-Object { $_.LocalPort -eq $candidate })
    if (!$owners.Count) { $port = $candidate; break }
    foreach ($listener in $owners) {
        $ownerName = (Get-Process -Id $listener.OwningProcess).ProcessName
        Write-Host "BLOCKED port $candidate in use by $ownerName (PID $($listener.OwningProcess))"
    }
}
if (!$port) { throw 'BLOCKED Both runtime ports are occupied' }

# Create the password file with an owner-only ACL before any password bytes are written.
$passFile = Join-Path ([IO.Path]::GetTempPath()) ("s3-" + [guid]::NewGuid().ToString('N') + ".pgpass")
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.FileSecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me, 'FullControl', 'Allow'))
$created = $false
$stream = $null
$secret = $null
try {
    $stream = [IO.FileStream]::new($passFile, [IO.FileMode]::CreateNew,
        [Security.AccessControl.FileSystemRights]::FullControl, [IO.FileShare]::None,
        4096, [IO.FileOptions]::None, $acl)
    $created = $true
    $secret = Read-Host 'PostgreSQL password for postgres at 127.0.0.1 port 5433' -AsSecureString
    if (!$secret.Length) { throw 'FAIL Empty password' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try {
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        if ($plain -match "[\r\n\x00]") { throw 'FAIL Invalid pgpass line character' }
        $escaped = $plain.Replace('\', '\\').Replace(':', '\:')
        foreach ($database in 'mfg_visualiq', 'plantguard_test') {
            $bytes = [Text.Encoding]::UTF8.GetBytes("127.0.0.1:5433:$($database):postgres:$escaped" + [char]10)
            try { $stream.Write($bytes, 0, $bytes.Length) }
            finally { [Array]::Clear($bytes, 0, $bytes.Length) }
        }
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $plain = $escaped = $null
    }
    $stream.Dispose()
    $stream = $null

    $folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VisualIQ\Backups'
    [void][IO.Directory]::CreateDirectory($folder)
    $backup = Join-Path $folder ("mfg_visualiq-" + [guid]::NewGuid().ToString('N') + ".dump")
    $archive = [IO.FileStream]::new($backup, [IO.FileMode]::CreateNew,
        [Security.AccessControl.FileSystemRights]::FullControl, [IO.FileShare]::None,
        4096, [IO.FileOptions]::None, $acl)
    $archive.Dispose()
    Write-Host "Backup destination (use only after PASS verified archive): $backup"
    & $python -I -B (Join-Path $PSScriptRoot 'verify_s3.py') $port $passFile $backup
    if ($LASTEXITCODE -ne 0) { throw "FAIL S3 verification exited with code $LASTEXITCODE" }
} finally {
    try {
        if ($null -ne $secret) { $secret.Dispose() }
        if ($null -ne $stream) { $stream.Dispose() }
    } finally {
        if ($created) {
            [IO.File]::Delete($passFile)
            if ([IO.File]::Exists($passFile)) { throw 'FAIL Temporary credential cleanup' }
            Write-Host 'PASS Temporary credential file removed'
        }
    }
}
Write-Host 'PASS S3 PostgreSQL verification completed'
