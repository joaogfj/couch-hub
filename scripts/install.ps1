# Instala a Couch Hub (build mais recente) e cadastra no Sunshine.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\install.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$setup = Get-ChildItem "$root\src-tauri\target\release\bundle\nsis\*-setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) { throw 'Rode "pnpm tauri build" antes.' }

Get-Process couch-hub -ErrorAction SilentlyContinue | Stop-Process -Force
Write-Host "Instalando $($setup.Name)..."
Start-Process $setup.FullName -ArgumentList '/S' -Wait
$exe = Join-Path $env:LOCALAPPDATA 'Couch Hub\couch-hub.exe'
if (-not (Test-Path $exe)) { throw "Instalação não encontrada em $exe" }
Write-Host "Instalado em $exe"

# ---------- Sunshine ----------
$target = Join-Path $env:ProgramFiles 'Sunshine\config\apps.json'
if (-not (Test-Path $target)) { Write-Host 'Sunshine não encontrado; pulando cadastro.'; return }

$data = Join-Path $env:APPDATA 'couch-hub'
New-Item -ItemType Directory -Force $data | Out-Null
$cover = Join-Path $data 'sunshine-cover.png'
Copy-Item "$root\src-tauri\icons\sunshine-cover.png" $cover -Force
$backup = Join-Path $data 'apps.backup.json'
if (-not (Test-Path $backup)) { Copy-Item $target $backup }

$doc = Get-Content $target -Raw | ConvertFrom-Json
$current = $doc.apps | Where-Object { $_.name -eq 'Couch Hub' }
if ($current -and $current.cmd -eq "`"$exe`" --console" -and $current.'image-path' -eq $cover) {
  Write-Host 'Sunshine já está com a Couch Hub cadastrada; nada a mudar.'
  return
}
$apps = [System.Collections.ArrayList]@($doc.apps | Where-Object { $_.name -ne 'Couch Hub' })
$entry = [pscustomobject][ordered]@{
  'name'         = 'Couch Hub'
  'cmd'          = "`"$exe`" --console"
  'prep-cmd'     = @([pscustomobject]@{ do = ''; undo = "`"$exe`" --exit-console" })
  'image-path'   = $cover
  'auto-detach'  = $true
  'wait-all'     = $true
  'exit-timeout' = 5
}
$i = [array]::IndexOf(@($apps | ForEach-Object { $_.name }), 'Desktop')
$apps.Insert($i + 1, $entry)
$doc.apps = $apps.ToArray()
$staged = Join-Path $data 'apps.json'
[IO.File]::WriteAllText($staged, ($doc | ConvertTo-Json -Depth 8))

Write-Host 'Pedindo permissão de administrador para gravar a lista de apps do Sunshine...'
$cmd = "Copy-Item -LiteralPath '$staged' -Destination '$target' -Force; if ((Get-Service SunshineService -ErrorAction SilentlyContinue).Status -eq 'Running') { Restart-Service SunshineService }"
Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', $cmd

$ok = (Get-Content $target -Raw | ConvertFrom-Json).apps | Where-Object { $_.name -eq 'Couch Hub' }
if ($ok) { Write-Host "OK: Couch Hub cadastrada no Sunshine -> $($ok.cmd)" } else { Write-Host 'Sunshine NÃO foi atualizado.' }
