$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Join-Path ([IO.Path]::GetTempPath()) "misaka-hap-test-$([guid]::NewGuid())"
$outputDir = Join-Path $root 'entry/build/default/outputs/default'
$source = Join-Path $outputDir 'entry-default-unsigned.hap'
$archiveDir = Join-Path $root 'dist/haps'
$script = Join-Path $root 'build-hap.ps1'

function Write-Hap($version, $code, $content) {
    [IO.File]::Delete($source)
    $zip = [IO.Compression.ZipFile]::Open($source, 'Create')
    try {
        $writer = [IO.StreamWriter]::new($zip.CreateEntry('module.json').Open())
        try {
            $writer.Write((@{ app = @{ versionName = $version; versionCode = $code }; content = $content } | ConvertTo-Json))
        } finally { $writer.Dispose() }
    } finally { $zip.Dispose() }
    (Get-FileHash -LiteralPath $source).Hash
}

try {
    [void][IO.Directory]::CreateDirectory($outputDir)
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../../apps/harmony/build-hap.ps1') -Destination $script

    $firstHash = Write-Hap '1.2.3-harmony' 12 'original'
    $firstPath = Join-Path $archiveDir 'Misaka-Quiz-1.2.3-harmony-12-unsigned.hap'
    if ((& $script -ArchiveOnly) -ne $firstPath -or (& $script -ArchiveOnly) -ne $firstPath) {
        throw 'Identical HAPs should reuse the versioned archive.'
    }

    $updatedHash = Write-Hap '1.2.3-harmony' 12 'updated'
    $updatedPath = Join-Path $archiveDir 'Misaka-Quiz-1.2.3-harmony-12-unsigned-2.hap'
    if ((& $script -ArchiveOnly) -ne $updatedPath -or (& $script -ArchiveOnly) -ne $updatedPath) {
        throw 'Changed content for the same version should get a stable numbered archive.'
    }

    $newHash = Write-Hap '1.2.4-harmony' 13 'new version'
    $newPath = Join-Path $archiveDir 'Misaka-Quiz-1.2.4-harmony-13-unsigned.hap'
    if ((& $script -ArchiveOnly) -ne $newPath -or
        (Get-FileHash -LiteralPath $firstPath).Hash -ne $firstHash -or
        (Get-FileHash -LiteralPath $updatedPath).Hash -ne $updatedHash -or
        (Get-FileHash -LiteralPath $newPath).Hash -ne $newHash -or
        @(Get-ChildItem -LiteralPath $archiveDir -File).Count -ne 3) {
        throw 'Archiving a new version should preserve both previous archives.'
    }
    'HAP archive checks passed.'
} finally {
    if (Test-Path -LiteralPath $root) {
        $resolved = (Resolve-Path -LiteralPath $root).Path
        if ($resolved -eq $root -and (Split-Path -Path $resolved -Leaf) -like 'misaka-hap-test-*') {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
