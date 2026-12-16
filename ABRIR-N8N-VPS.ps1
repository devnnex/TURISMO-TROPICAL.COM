$ErrorActionPreference = 'Stop'
$address = 'http://localhost:5688'
try {
  $ready = (Invoke-RestMethod -TimeoutSec 2 "$address/healthz/readiness").status -eq 'ok'
} catch { $ready = $false }
if (-not $ready) {
  $ssh = (Get-Command ssh.exe).Source
  $tunnel = Start-Process $ssh -ArgumentList '-NT -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:5688:127.0.0.1:5688 nod-vps' -WindowStyle Hidden -PassThru
  for ($i=0; $i -lt 15 -and -not $ready; $i++) {
    if ($tunnel.HasExited) { throw 'No se pudo abrir el túnel SSH nod-vps.' }
    Start-Sleep -Milliseconds 500
    try { $ready = (Invoke-RestMethod -TimeoutSec 2 "$address/healthz/readiness").status -eq 'ok' } catch {}
  }
  if (-not $ready) { $tunnel.Kill(); throw 'n8n todavía no responde en el VPS.' }
}
Start-Process "$address/workflow/TurismoTropicalVPS"
