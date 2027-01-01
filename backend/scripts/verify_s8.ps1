#requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Verify')]
param(
    [Parameter(ParameterSetName='Offline')][switch]$SQLite,
    [Parameter(ParameterSetName='Upgrade')][switch]$UpgradeDevelopment
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$python = Join-Path $PSScriptRoot '..\.venv\Scripts\python.exe'
$helper = Join-Path $PSScriptRoot 'verify_s8.py'
if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw 'BLOCKED Missing backend virtual environment' }
if ($SQLite) {
    & $python -I -B $helper --sqlite
    if ($LASTEXITCODE -ne 0) { throw 'FAIL S8 SQLite verification' }
    return
}
if ($PSVersionTable.PSEdition -ne 'Desktop') {
    throw 'BLOCKED Use powershell.exe (Windows PowerShell 5.1) for the private file ACL constructor.'
}

# Create the password file with an owner-only ACL before any password bytes are written.
$passFile = Join-Path ([IO.Path]::GetTempPath()) ("s8-" + [guid]::NewGuid().ToString('N') + ".pgpass")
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

    $options = @('--passfile', $passFile)
    if ($UpgradeDevelopment) {
        $folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VisualIQ\Backups'
        [void][IO.Directory]::CreateDirectory($folder)
        $backup = Join-Path $folder ("mfg_visualiq-" + [guid]::NewGuid().ToString('N') + ".dump")
        $archive = [IO.FileStream]::new($backup, [IO.FileMode]::CreateNew,
            [Security.AccessControl.FileSystemRights]::FullControl, [IO.FileShare]::None,
            4096, [IO.FileOptions]::None, $acl)
        $archive.Dispose()
        $options += @('--upgrade', $backup)
    }
    try {
        & $python -I -B $helper @options
        if ($LASTEXITCODE -ne 0) { throw "S8 exited with code $LASTEXITCODE. See the last check above." }
    } finally {
        if ($UpgradeDevelopment -and (Get-Item -LiteralPath $backup).Length -eq 0) {
            [IO.File]::Delete($backup)
        }
    }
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
