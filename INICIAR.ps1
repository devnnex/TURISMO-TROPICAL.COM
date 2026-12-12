$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodePath = if ($nodeCommand) { $nodeCommand.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\n8n-local\node-v24.24.0-win-x64\node.exe' }
if (-not (Test-Path -LiteralPath $nodePath)) {
    Write-Host 'Puedes abrir index.html directamente, o instalar Node.js 24 o superior para usar la vista local.'
    Start-Process -FilePath (Join-Path $projectRoot 'index.html')
    exit
}
$previewUrl = 'http://127.0.0.1:4173'
$ready = $false
try {
    $response = Invoke-WebRequest -Uri $previewUrl -UseBasicParsing -TimeoutSec 2
    if ($response.Content -match 'Turismo Tropical') { $ready = $true }
    else { throw 'El puerto 4173 ya esta en uso por otro proyecto.' }
} catch [System.Net.WebException] { }
if (-not $ready) {
    $serverPath = Join-Path $projectRoot 'server.cjs'
    Start-Process -FilePath $nodePath -ArgumentList @('"' + $serverPath + '"') -WorkingDirectory $projectRoot -WindowStyle Hidden
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        Start-Sleep -Milliseconds 250
        try {
            $response = Invoke-WebRequest -Uri $previewUrl -UseBasicParsing -TimeoutSec 1
            if ($response.Content -match 'Turismo Tropical') { $ready = $true; break }
        } catch [System.Net.WebException] { }
    }
}
if (-not $ready) { throw 'No fue posible iniciar la vista local en el puerto 4173.' }
Start-Process $previewUrl
Write-Host 'Turismo Tropical esta listo en http://127.0.0.1:4173'
