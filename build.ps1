param(
    [string]$Version = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$root = $PSScriptRoot
$manifestPath = Join-Path $root "manifest.json"
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json

if (-not $Version) {
    $Version = $manifest.version
}

$distDir = Join-Path $root "dist"
if (-not (Test-Path $distDir)) {
    New-Item -ItemType Directory -Path $distDir | Out-Null
}

$xpiName = "zimbra-soap-connector-$Version.xpi"
$xpiPath = Join-Path $distDir $xpiName
if (Test-Path $xpiPath) {
    Remove-Item $xpiPath -Force
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$includePaths = @("manifest.json", "LICENSE", "_locales", "src", "ui", "icons")
$zip = [System.IO.Compression.ZipFile]::Open($xpiPath, [System.IO.Compression.ZipArchiveMode]::Create)

try {
    foreach ($rel in $includePaths) {
        $full = Join-Path $root $rel
        if (-not (Test-Path $full)) {
            throw "Fichier ou dossier manquant : $rel"
        }
        $item = Get-Item $full
        if ($item.PSIsContainer) {
            $files = Get-ChildItem $full -Recurse -File
            foreach ($f in $files) {
                $entryName = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
                [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                    $zip,
                    $f.FullName,
                    $entryName,
                    [System.IO.Compression.CompressionLevel]::Optimal
                ) | Out-Null
            }
        } else {
            $entryName = $item.Name
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,
                $item.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    }
} finally {
    $zip.Dispose()
}

$hash = (Get-FileHash $xpiPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sumsPath = Join-Path $distDir "SHA256SUMS.txt"
"$hash  $xpiName" | Set-Content -Path $sumsPath -Encoding ascii

Write-Host "Build OK : $xpiPath"
Write-Host "SHA256   : $hash"
