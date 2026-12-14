param([switch]$ArchiveOnly)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$outputDir = Join-Path $PSScriptRoot 'entry/build/default/outputs/default'
$archiveDir = Join-Path $PSScriptRoot 'dist/haps'

function Read-HapVersion($path) {
    $zip = [IO.Compression.ZipFile]::OpenRead($path)
    try {
        $reader = [IO.StreamReader]::new($zip.GetEntry('module.json').Open())
        try { $app = ($reader.ReadToEnd() | ConvertFrom-Json).app }
        finally { $reader.Dispose() }
    } finally { $zip.Dispose() }

    if ($app.versionName -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]*$' -or
        $app.versionCode -notmatch '^[0-9]+$') {
        throw "Invalid application version in $path"
    }
    return "$($app.versionName)-$($app.versionCode)"
}

function Save-Hap($hap) {
    [void][IO.Directory]::CreateDirectory($archiveDir)
    $pending = Join-Path $archiveDir "$([guid]::NewGuid()).tmp"
    try {
        [IO.File]::Copy($hap.FullName, $pending)
        $name = "Misaka-Quiz-$(Read-HapVersion $pending)"
        if ($hap.BaseName.EndsWith('-unsigned')) { $name += '-unsigned' }
        $hash = (Get-FileHash -LiteralPath $pending).Hash
        for ($number = 1; ; $number++) {
            $fileName = "$name.hap"
            if ($number -gt 1) { $fileName = "$name-$number.hap" }
            $destination = Join-Path $archiveDir $fileName
            try {
                [IO.File]::Move($pending, $destination)
                return $destination
            } catch [IO.IOException] {
                if (-not [IO.File]::Exists($destination)) { throw }
                if ((Get-FileHash -LiteralPath $destination).Hash -eq $hash) { return $destination }
            }
        }
    } finally { [IO.File]::Delete($pending) }
}

function Save-OutputHaps {
    if (Test-Path -LiteralPath $outputDir) {
        Get-ChildItem -LiteralPath $outputDir -Filter '*.hap' -File | ForEach-Object { Save-Hap $_ }
    }
}

# Preserve the previous DevEco output before it can be overwritten.
$existing = @(Save-OutputHaps)
if ($ArchiveOnly) {
    if (-not $existing.Count) { throw "No HAP found in $outputDir" }
    $existing
    return
}

$buildLog = New-TemporaryFile
$errorLog = New-TemporaryFile
try {
    # Redirect the build so the Hvigor daemon cannot keep the agent's output pipe open.
    $build = Start-Process -FilePath 'cmd.exe' -ArgumentList '/d /c devecocli.cmd build' `
        -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $buildLog.FullName -RedirectStandardError $errorLog.FullName
    # Windows PowerShell needs the process handle to retain its exit code.
    $null = $build.Handle
    $build.WaitForExit()
    Get-Content -LiteralPath $buildLog.FullName
    Get-Content -LiteralPath $errorLog.FullName
    if ($build.ExitCode -ne 0) { throw "DevEco build failed with exit code $($build.ExitCode)" }
} finally {
    [IO.File]::Delete($buildLog.FullName)
    [IO.File]::Delete($errorLog.FullName)
}

$archived = @(Save-OutputHaps)
if (-not $archived.Count) { throw "No HAP found after building in $outputDir" }
$archived
