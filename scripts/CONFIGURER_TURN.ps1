# DuoSync v1.0.5 - Cloudflare Realtime TURN setup for Windows PowerShell 5.1+
# IMPORTANT: no credentials are printed or stored locally. This script never requests
# the personal account/global API key; only a scoped Cloudflare Realtime/Edit token.
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project

function Stop-Setup([string]$message) {
  Write-Host ("`n[ERREUR] " + $message) -ForegroundColor Red
  throw 'Configuration interrompue.'
}
function Api-Error([object]$response) {
  if ($null -eq $response -or $null -eq $response.errors) { return 'Reponse non documentee.' }
  $items = @()
  foreach ($e in @($response.errors)) {
    if ($null -ne $e) {
      $code = if ($null -ne $e.code) { [string]$e.code } else { '?' }
      $message = if ($null -ne $e.message) { [string]$e.message } else { 'Erreur sans message' }
      # Defense in depth: never print anything looking like a token.
      $message = [regex]::Replace($message, 'cfut_[A-Za-z0-9_-]+', '[secret masque]')
      $message = [regex]::Replace($message, '(?i)Bearer\s+[A-Za-z0-9_\-\.]{12,}', 'Bearer [secret masque]')
      $items += ('[{0}] {1}' -f $code, $message)
    }
  }
  if ($items.Count) { return ($items -join '; ') }
  return 'Aucun message d erreur.'
}
function Http-Error([object]$err) {
  $status = '?'
  try { $status = [string][int]$err.Exception.Response.StatusCode } catch { }
  try {
    if ($err.ErrorDetails.Message) {
      $obj = $err.ErrorDetails.Message | ConvertFrom-Json
      return ('HTTP {0}: {1}' -f $status, (Api-Error $obj))
    }
  } catch { }
  return ('HTTP ' + $status + ' : reponse non exploitable (aucun secret affiche)')
}
function Request-CF([string]$uri, [string]$method, [string]$token, [string]$body) {
  $headers = @{ Authorization = ('Bearer ' + $token) }
  $requestParams = @{ Uri=$uri; Method=$method; Headers=$headers; TimeoutSec=35; UseBasicParsing=$true }
  if ($null -ne $body -and $body.Length -gt 0) {
    $requestParams.ContentType = 'application/json'
    $requestParams.Body = $body
  }
  $res = Invoke-WebRequest @requestParams
  if ([string]::IsNullOrWhiteSpace($res.Content)) { return $null }
  return ($res.Content | ConvertFrom-Json)
}
function Schema-Only([object]$response) {
  Write-Host ''
  Write-Host 'Diagnostic non secret de la reponse Cloudflare :' -ForegroundColor Yellow
  if ($null -eq $response) { Write-Host '  Reponse : vide'; return }
  Write-Host ('  success = ' + [string]$response.success)
  $fields = @($response.PSObject.Properties | ForEach-Object { $_.Name })
  Write-Host ('  Champs racine = ' + ($fields -join ', '))
  if ($null -eq $response.result) { Write-Host '  result = absent ou nul'; return }
  $rfields = @($response.result.PSObject.Properties | ForEach-Object { $_.Name })
  Write-Host ('  Champs result = ' + ($rfields -join ', '))
  $uid = $response.result.uid
  $key = $response.result.key
  $secretValue = $response.result.secret
  $uidlen = if ($uid -is [string]) { $uid.Length } else { 0 }
  $keylen = if ($key -is [string]) { $key.Length } else { 0 }
  $secretlen = if ($secretValue -is [string]) { $secretValue.Length } else { 0 }
  Write-Host ('  uid longueur = {0}, key longueur = {1}, secret longueur = {2} (valeurs NON affichees)' -f $uidlen,$keylen,$secretlen)
  if ($null -ne $key -and $key -isnot [string]) {
    Write-Host ('  key type = ' + $key.GetType().Name)
  }
  if ($null -ne $secretValue -and $secretValue -isnot [string]) {
    Write-Host ('  secret type = ' + $secretValue.GetType().Name)
  }
}
function Remove-NewUnused([string]$account,[string]$token,[string]$uid) {
  if ($uid -notmatch '^[a-fA-F0-9]{32}$') { return }
  Write-Host 'Nettoyage de la cle creee par CET essai et non installee...' -ForegroundColor Yellow
  try {
    $url = 'https://api.cloudflare.com/client/v4/accounts/' + $account + '/calls/turn_keys/' + $uid
    $del = Request-CF $url 'DELETE' $token ''
    if ($null -eq $del -or $del.success -eq $true) {
      Write-Host 'Cle nouvellement creee supprimee (aucun autre secret touche).' -ForegroundColor Green
    } else { Write-Host ('Suppression refusee : ' + (Api-Error $del)) -ForegroundColor Yellow }
  } catch { Write-Host ('Nettoyage impossible : ' + (Http-Error $_)) -ForegroundColor Yellow }
}
function Put-Secret([string]$name,[string]$value) {
  # Value sent via stdin; never in command arguments or console output.
  $value | & npx.cmd --no-install wrangler secret put $name
  if ($LASTEXITCODE -ne 0) { Stop-Setup ('Impossible d enregistrer ' + $name + ' dans le Worker.') }
}

try {
  Write-Host '================================================' -ForegroundColor Cyan
  Write-Host 'DuoSync - TURN Cloudflare v1.0.5 (sans fuite)' -ForegroundColor Cyan
  Write-Host '================================================' -ForegroundColor Cyan
  Write-Host 'La voix STUN reste possible si TURN n est pas active.'
  Write-Host 'Accepte result.key OU result.secret, puis verifie les ICE servers.'
  Write-Host ''
  if (-not (Get-Command npx.cmd -ErrorAction SilentlyContinue)) {
    Stop-Setup 'Node.js/npm introuvable. Installe Node.js LTS.'
  }
  if (-not (Test-Path 'node_modules/.bin/wrangler.cmd')) {
    Write-Host 'Installation npm...' -ForegroundColor Yellow
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'npm install a echoue.' }
  }

  $who = & npx.cmd --no-install wrangler whoami 2>&1
  if ($LASTEXITCODE -ne 0) {
    & npx.cmd --no-install wrangler login
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'Authentification Wrangler impossible.' }
    $who = & npx.cmd --no-install wrangler whoami 2>&1
  }
  $ids = @([regex]::Matches(($who -join "`n"), '(?i)\b[a-f0-9]{32}\b') | ForEach-Object { $_.Value.ToLowerInvariant() } | Select-Object -Unique)
  if ($ids.Count -eq 1) {
    Write-Host ('Account ID detecte : ' + $ids[0])
    $answer = (Read-Host 'Entree pour accepter ou coller un autre Account ID').Trim()
    $account = if ($answer) { $answer } else { $ids[0] }
  } else {
    Write-Host 'Recherche Account ID dans Cloudflare Workers & Pages / Overview.'
    $account = (Read-Host 'Account ID Cloudflare (32 caracteres)').Trim()
  }
  if ($account -notmatch '^[a-fA-F0-9]{32}$') { Stop-Setup 'Account ID invalide.' }

  Write-Host ''
  Write-Host 'IMPORTANT : les jetons precedemment partages dans le chat DOIVENT etre revoques.' -ForegroundColor Yellow
  Write-Host '1. https://dash.cloudflare.com/profile/api-tokens'
  Write-Host '2. Create Token > Create Custom Token'
  Write-Host '3. Account > Cloudflare Realtime > Edit (pour ce seul compte)'
  Write-Host 'Le jeton provisoire ne sera ni affiche ni conserve sur le disque.'
  $open = Read-Host 'Ouvrir la page des jetons ? [O/n]'
  if ($open -notmatch '^[nN]') { Start-Process 'https://dash.cloudflare.com/profile/api-tokens' }
  $secure = Read-Host 'Coller le NOUVEAU jeton Cloudflare (saisie masquee)' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  if ([string]::IsNullOrWhiteSpace($token)) { Stop-Setup 'Jeton vide.' }

  Write-Host ''
  Write-Host '1/4 Verification du nouveau jeton Cloudflare...'
  try { $verify = Request-CF 'https://api.cloudflare.com/client/v4/user/tokens/verify' 'GET' $token '' }
  catch { Stop-Setup ('Jeton refuse : ' + (Http-Error $_)) }
  if ($null -eq $verify -or $verify.success -ne $true) {
    Stop-Setup ('Jeton non valide : ' + (Api-Error $verify))
  }
  Write-Host '[OK] Jeton valide.' -ForegroundColor Green

  Write-Host '2/4 Inspection des anciennes cles TURN (sans secrets)...'
  $base = 'https://api.cloudflare.com/client/v4/accounts/' + $account + '/calls/turn_keys'
  try {
    $listed = Request-CF $base 'GET' $token ''
    if ($null -ne $listed -and $listed.success -eq $true) {
      $old = @($listed.result | Where-Object { $null -ne $_ -and $_.name -like 'DuoSync*' })
      Write-Host ('  Cles DuoSync existantes : ' + $old.Count)
      if ($old.Count -gt 0) { Write-Host '  Les cles des anciens essais ne sont pas reutilisables sans leur secret.' -ForegroundColor Yellow }
    } else { Write-Host '  Liste non disponible. La suite reste possible.' }
  } catch { Write-Host ('  Liste non disponible : ' + (Http-Error $_)) -ForegroundColor Yellow }

  Write-Host ''
  Write-Host '3/4 Creation d UNE nouvelle cle TURN...'
  $confirm = Read-Host 'Creer maintenant une nouvelle cle sur ce compte ? [O/n]'
  if ($confirm -match '^[nN]') { Stop-Setup 'Operation annulee avant toute creation.' }
  $created = $null
  try { $created = Request-CF $base 'POST' $token '{"name":"DuoSync-TURN"}' }
  catch { Stop-Setup ('Creation refusee par Cloudflare : ' + (Http-Error $_)) }
  if ($null -eq $created -or $created.success -ne $true) {
    Schema-Only $created
    Stop-Setup ('Creation refusee : ' + (Api-Error $created))
  }
  $uid = $created.result.uid
  # Cloudflare API documents result.key (64 chars), but some live responses
  # expose the same one-time credential under result.secret. Accept either
  # without ever printing or writing the value to a local file.
  $key = $null
  $sourceField = ''
  if ($created.result.key -is [string] -and -not [string]::IsNullOrWhiteSpace($created.result.key)) {
    $key = $created.result.key
    $sourceField = 'key'
  } elseif ($created.result.secret -is [string] -and -not [string]::IsNullOrWhiteSpace($created.result.secret)) {
    $key = $created.result.secret
    $sourceField = 'secret'
  }
  # Do not guess a token from the management API token or from the uid.
  # The selected TURN token must ALSO pass the live generate-ice-servers test.
  if ($uid -isnot [string] -or $uid -notmatch '^[a-fA-F0-9]{32}$' -or
      $key -isnot [string] -or $key.Length -lt 32 -or $key.Length -gt 256 -or $key -match '\s') {
    Schema-Only $created
    if ($uid -is [string]) { Remove-NewUnused $account $token $uid }
    Stop-Setup 'Reponse incomplete : ni result.key ni result.secret ne contiennent un jeton TURN utilisable. Aucun secret enregistre. Envoyer SEULEMENT les noms des champs et longueurs du diagnostic.'
  }
  Write-Host ('  ID et secret TURN recus via result.{0} (valeurs masquees).' -f $sourceField) -ForegroundColor Green

  Write-Host '4/4 Verification des identifiants de relais WebRTC...'
  try {
    $url = 'https://rtc.live.cloudflare.com/v1/turn/keys/' + $uid + '/credentials/generate-ice-servers'
    $ice = Request-CF $url 'POST' $key '{"ttl":3600}'
  } catch {
    $why = Http-Error $_
    Remove-NewUnused $account $token $uid
    Stop-Setup ('Verification TURN impossible : ' + $why)
  }
  if ($null -eq $ice -or $null -eq $ice.iceServers -or @($ice.iceServers).Count -lt 1) {
    Remove-NewUnused $account $token $uid
    Stop-Setup 'La verification TURN a echoue (iceServers vide).'
  }
  Write-Host '[OK] TURN genere bien des ICE servers.' -ForegroundColor Green

  $oldAccount = $env:CLOUDFLARE_ACCOUNT_ID
  try {
    $env:CLOUDFLARE_ACCOUNT_ID = $account
    Put-Secret 'TURN_KEY_ID' $uid
    Put-Secret 'TURN_API_TOKEN' $key
  } finally { $env:CLOUDFLARE_ACCOUNT_ID = $oldAccount }
  Write-Host ''
  Write-Host '[OK] Les DEUX secrets sont dans le Worker DuoSync.' -ForegroundColor Green
  Write-Host 'Rechargez les deux pages DuoSync. Revoquez le jeton provisoire Realtime Edit.'
  $token = $null; $key = $null; $secure.Dispose()
  exit 0
} catch {
  Write-Host ('Configuration non terminee : ' + $_.Exception.Message) -ForegroundColor Red
  Write-Host 'Aucune nouvelle cle TURN ne doit etre considere comme active sans les DEUX secrets.'
  Write-Host 'Ne partagez jamais les jetons ni le JSON brut de Cloudflare.'
  exit 1
}
