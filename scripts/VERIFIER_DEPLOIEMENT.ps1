$ErrorActionPreference = 'Stop'
Write-Host 'DuoSync - Verifier la version reellement publiee sur Cloudflare' -ForegroundColor Cyan
$site = (Read-Host 'Adresse du site (https://...workers.dev, sans salle ni #room)').Trim().TrimEnd('/')
try {
    $u = [Uri]$site
    if ($u.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($u.Host)) { throw 'Une adresse HTTPS valide est necessaire.' }
    $endpoint = "$($u.Scheme)://$($u.Host)/api/health"
    $r = Invoke-RestMethod -Uri $endpoint -Method Get -TimeoutSec 20
    Write-Host "Version publiee: $($r.version)"
    Write-Host "Revision web: $($r.webRevision)"
    if ($r.version -eq '2.1.1' -and $r.webRevision -eq '2026-12-07-av1') {
        Write-Host 'OK - Le correctif Cloudflare audio/diagnostic repond.' -ForegroundColor Green
    } else {
        Write-Host 'ATTENTION - Ancienne version. Relancez INSTALLER.bat, option 2.' -ForegroundColor Yellow
    }
} catch {
    Write-Host "ERREUR - Impossible de verifier le site: $($_.Exception.Message)" -ForegroundColor Red
}
