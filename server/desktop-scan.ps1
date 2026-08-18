# Desktop app scan script
# Walk root-level .lnk and classified-dir files on Desktop, resolve target,
# extract real icon to data/icons/, write UTF-8 JSON to data/apps.json
$ErrorActionPreference = 'SilentlyContinue'

$desktop = [Environment]::GetFolderPath('Desktop')
$results = [System.Collections.ArrayList]::new()
$shell = New-Object -ComObject WScript.Shell

$dataDir = Join-Path $PSScriptRoot '..\data'
$iconDir = Join-Path $dataDir 'icons'
if (-not (Test-Path $iconDir)) { New-Item -ItemType Directory -Path $iconDir -Force | Out-Null }

Add-Type -AssemblyName System.Drawing

# Extract icon from a file (.exe/.ico/.dll/.lnk), fallback to lnk itself
function Get-IconPng($targetPath, $fallbackPath) {
    if (-not $targetPath -or -not (Test-Path $targetPath)) { $targetPath = $fallbackPath }
    if (-not $targetPath -or -not (Test-Path $targetPath)) { return '' }
    $ext = [System.IO.Path]::GetExtension($targetPath).ToLower()
    if ($ext -notin '.exe', '.ico', '.dll', '.lnk') { return '' }
    $fileName = [System.IO.Path]::GetFileName($targetPath)
    $safeName = [System.IO.Path]::GetFileNameWithoutExtension($fileName)
    $outPng = Join-Path $iconDir ($safeName + '.png')
    # 已提取过直接返回
    if (Test-Path $outPng) { return 'icons/' + $safeName + '.png' }
    try {
        $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($targetPath)
        if ($icon) {
            $bmp = $icon.ToBitmap()
            $bmp.Save($outPng, [System.Drawing.Imaging.ImageFormat]::Png)
            $bmp.Dispose(); $icon.Dispose()
            return 'icons/' + $safeName + '.png'
        }
    } catch { <# Ignore shortcuts that cannot be resolved. #> }
    return ''
}

function Get-Target($lnkPath) {
    try {
        $shortcut = $shell.CreateShortcut($lnkPath)
        return $shortcut.TargetPath
    } catch {
        return ''
    }
}

# Root-level .lnk shortcuts
Get-ChildItem -Path $desktop -Filter *.lnk -File | ForEach-Object {
    $target = Get-Target $_.FullName
    $icon = Get-IconPng $target $_.FullName
    $entry = [PSCustomObject]@{
        name = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
        path = $_.FullName
        target = $target
        icon = $icon
        category = 'common'
    }
    [void]$results.Add($entry)
}

# Classified top-level folders
Get-ChildItem -Path $desktop -Directory | ForEach-Object {
    $catName = $_.Name -replace '^[^\p{L}\p{N}]+\s*', ''  # strip leading emoji/punct
    $files = Get-ChildItem -Path $_.FullName -Recurse -File | Where-Object { $_.Extension -in '.lnk', '.exe' }
    foreach ($f in $files) {
        if ($f.Extension -eq '.lnk') { $target = Get-Target $f.FullName } else { $target = $f.FullName }
        $icon = Get-IconPng $target $f.FullName
        $entry = [PSCustomObject]@{
            name = [System.IO.Path]::GetFileNameWithoutExtension($f.Name)
            path = $f.FullName
            target = $target
            icon = $icon
            category = $catName
        }
        [void]$results.Add($entry)
    }
}

# Start Menu shortcuts (public + user), depth 2
$startMenuDirs = @(
    'C:\ProgramData\Microsoft\Windows\Start Menu\Programs',
    "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
)
$seenNames = @{}
foreach ($r in $results) { $seenNames[$r.name] = $true }
foreach ($menuRoot in $startMenuDirs) {
    if (-not (Test-Path $menuRoot)) { continue }
    $menuLinks = Get-ChildItem -Path $menuRoot -Recurse -Depth 2 -Filter *.lnk -File |
        Where-Object { $_.Name -notmatch '卸载|uninstall|readme|自述|官网|website|Homepage|进入安装目录' }
    foreach ($link in $menuLinks) {
        $name = [System.IO.Path]::GetFileNameWithoutExtension($link.Name)
        # 桌面/已扫过同名则跳过
        if ($seenNames.ContainsKey($name)) { continue }
        $seenNames[$name] = $true
        $target = Get-Target $link.FullName
        $icon = Get-IconPng $target $link.FullName
        $entry = [PSCustomObject]@{
            name = $name
            path = $link.FullName
            target = $target
            icon = $icon
            category = 'common'
        }
        [void]$results.Add($entry)
    }
}

$json = $results | ConvertTo-Json -Depth 3
$outPath = Join-Path $dataDir 'apps.json'
[System.IO.File]::WriteAllText($outPath, $json, (New-Object System.Text.UTF8Encoding $false))
Write-Output ("scanned: " + $results.Count)
