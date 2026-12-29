# Windows development only. Never restore over the source DB or accept an arbitrary connection string.
[CmdletBinding()]
param([string]$VerifyFile)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Run in PowerShell 7 on the development PC.' }
$compose = Join-Path $PSScriptRoot '../compose.yaml'
function Invoke-LocalPostgres {
    docker compose -f $compose exec -T postgres @args
    if ($LASTEXITCODE -ne 0) { throw "Local PostgreSQL command failed ($LASTEXITCODE)" }
}
function Get-TableCounts([string]$Database) {
    $sql = @'
SELECT format('SELECT %L, count(*) FROM public.%I;', tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
'@
    $counts = $sql | docker compose -f $compose exec -T postgres psql -X -qAt -v ON_ERROR_STOP=1 -U boardgame -d $Database
    if ($LASTEXITCODE -ne 0 -or $counts.Count -lt 1) { throw 'Failed to read table counts' }
    return $counts
}
$id = [guid]::NewGuid().ToString('N')
$scratch = "verify_$id"
$file = "/tmp/$scratch.dump"
$created = $false
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
try {
    if (-not $VerifyFile) {
        $counts = Get-TableCounts boardgame
        $dir = Join-Path $env:LOCALAPPDATA 'BoardgameCafe/Backups'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $VerifyFile = Join-Path $dir ("local-{0:yyyyMMdd-HHmmss}-$id.dpapi" -f (Get-Date))
        Invoke-LocalPostgres pg_dump -U boardgame -d boardgame --schema=public -Fc --no-owner --no-acl -f $file
        $bytes = [Convert]::FromBase64String((Invoke-LocalPostgres base64 -w 0 $file))
        [IO.File]::WriteAllBytes($VerifyFile,[Security.Cryptography.ProtectedData]::Protect($bytes,$null,$scope))
    }
    $saved = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $VerifyFile).Path)
    $decoded = [Security.Cryptography.ProtectedData]::Unprotect($saved,$null,$scope)
    [Convert]::ToBase64String($decoded) | docker compose -f $compose exec -T postgres sh -c 'umask 077; tr -d "\r" | base64 -d > "$1"' sh $file
    if ($LASTEXITCODE -ne 0) { throw 'Could not load the encrypted dump' }
    Invoke-LocalPostgres createdb -U boardgame -T template0 $scratch
    $created = $true
    # A fresh template0 already has public. Only clean within our newly created disposable DB.
    Invoke-LocalPostgres pg_restore -U boardgame --clean --if-exists --single-transaction --no-owner --no-acl -d $scratch $file
    $restored = Get-TableCounts $scratch
    if ($counts -and (Compare-Object $counts $restored)) { throw 'Table counts changed. Retry when the local DB is idle.' }
    $version = Invoke-LocalPostgres psql -U boardgame -d $scratch -XAtc 'SELECT max(installed_rank) FROM flyway_schema_history WHERE success'
    Write-Output "Restore OK ($($restored.Count) tables, V$version) $VerifyFile"
} finally {
    if ($created -and $scratch -match '^verify_[0-9a-f]{32}$') {
        Invoke-LocalPostgres dropdb -U boardgame $scratch
    }
    Invoke-LocalPostgres sh -c 'if test -f "$1"; then unlink "$1"; fi' sh $file
}
