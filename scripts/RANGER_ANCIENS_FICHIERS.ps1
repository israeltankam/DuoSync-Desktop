# Move only known obsolete release notes and generated validation reports; no recursive deletion.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$names = @('LIRE_AVANT.txt','LIRE_AVANT_AV.txt','LIRE_CORRECTIF_COMPILATION_211.txt','LIRE_CORRECTIF_213.md','validation-Chromium.json','validation-tests-Node.txt')
$files = @($names | ForEach-Object { $p=Join-Path $root $_; if(Test-Path -LiteralPath $p -PathType Leaf){ Get-Item -LiteralPath $p } })
if($files.Count -eq 0){ Write-Host 'Aucun ancien fichier cible a ranger.'; exit 0 }
$backup = Join-Path (Split-Path -Parent $root) ('DuoSync-archives-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
Write-Host 'Les fichiers ci-dessous seront deplaces hors du depot Git :' -ForegroundColor Cyan
$files | ForEach-Object { Write-Host ('  ' + $_.Name) }
Write-Host "Destination : $backup"
if((Read-Host 'Confirmer [O/N]') -notmatch '^[oOyY]$'){ Write-Host 'Annule.'; exit 0 }
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
foreach($file in $files){ Move-Item -LiteralPath $file.FullName -Destination (Join-Path $backup $file.Name) -ErrorAction Stop }
Write-Host "Archive creee : $backup" -ForegroundColor Green
Write-Host 'Aucun secret, fichier de configuration, script de compilation ou dossier de sources n a ete touche.'
