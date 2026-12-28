# Save the web app connection locally under the current Windows user's DPAPI key.
# No Google password is required. This script does not deploy or send email.
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Use this helper on Windows.' }
$cache = Join-Path (Split-Path -Parent $PSScriptRoot) '.npm-cache'
$savedUrl = Join-Path $cache 'cafe-mail-url.txt'
if (Test-Path -LiteralPath $savedUrl) {
    $url = (Get-Content -LiteralPath $savedUrl -Raw).Trim()
} else {
    $url = (Read-Host 'Apps Script web app URL (ends with /exec)').Trim()
}
if ($url -cnotmatch '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$') { throw 'Use the deployed /exec URL.' }
Write-Host 'Boardgame Cafe - local Apps Script mail setup'
Write-Host 'Only enter the script property BOARDGAME_MAIL_SECRET, never a Google password.'
Write-Host ('Web app ending in ' + $url.Substring($url.Length-15))
do {
    $secret = Read-Host 'BOARDGAME_MAIL_SECRET (hidden)' -AsSecureString
    if ($secret.Length -eq 0) { return }
    if ($secret.Length -lt 32) { Write-Warning 'Too short. Copy the full value from Script Properties.' }
} while ($secret.Length -lt 32)
New-Item -ItemType Directory -Path $cache -Force | Out-Null
[PSCredential]::new($url,$secret) | Export-Clixml -LiteralPath (Join-Path $cache 'cafe-mail.xml')
Write-Host 'Saved locally. Restart the API with the saved configuration to enable delivery.'
