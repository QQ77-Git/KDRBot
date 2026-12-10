<#
.SYNOPSIS
    Build KDRBot.exe from the sources. Needs Node.js 22 or newer; downloads nothing.
.NOTES
    KDRBot 1.1.0 - Created by QQ7 ❤️
#>
param([switch]$Release)
$ErrorActionPreference = 'Stop'
# -Release builds the exe to publish: no private aim backup inside, written to release\.
$env:KDR_PUBLIC = if ($Release) { '1' } else { '' }
$target = if ($Release) { Join-Path $PSScriptRoot 'release\KDRBot' } else { $PSScriptRoot }
$out = Join-Path $PSScriptRoot 'build\out'
New-Item -ItemType Directory -Force $out | Out-Null
node "$PSScriptRoot\build\build.mjs"
if ($LASTEXITCODE) { throw 'bundle failed' }
node --experimental-sea-config "$out\sea.json"
if ($LASTEXITCODE) { throw 'blob failed' }
$exe = Join-Path $out 'KDRBot.exe'
Copy-Item -LiteralPath (Get-Command node).Source $exe -Force

# Store the application as an RCDATA resource, where Node looks for it.
Add-Type -Namespace KDR -Name Res -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool UpdateResource(IntPtr handle, IntPtr type, string name, ushort language, byte[] data, uint size);
[DllImport("kernel32.dll", EntryPoint = "UpdateResourceW", SetLastError = true)]
public static extern bool UpdateNumbered(IntPtr handle, IntPtr type, IntPtr name, ushort language, byte[] data, uint size);
[DllImport("kernel32.dll", SetLastError = true)]
public static extern bool EndUpdateResource(IntPtr handle, bool discard);
'@
$blob = [IO.File]::ReadAllBytes("$out\sea.blob")
$handle = [KDR.Res]::BeginUpdateResource($exe, $false)
if ($handle -eq [IntPtr]::Zero) { throw "cannot open $exe" }
if (-not [KDR.Res]::UpdateResource($handle, [IntPtr]10, 'NODE_SEA_BLOB', 0, $blob, $blob.Length)) { throw 'cannot add the resource' }
# Replace node.exe's icon (group 1) with ours. In an .ico file each 16-byte entry ends with the image offset;
# in the exe the same entry ends with the number of the RT_ICON (3) resource that holds the image.
$ico = [IO.File]::ReadAllBytes("$PSScriptRoot\build\icon.ico")
$count = [BitConverter]::ToUInt16($ico, 4)
$group = [Collections.Generic.List[byte]]::new([byte[]]$ico[0..5])
for ($i = 0; $i -lt $count; $i++) {
    $entry = 6 + 16 * $i
    $image = [byte[]]::new([BitConverter]::ToUInt32($ico, $entry + 8))
    [Array]::Copy($ico, [int][BitConverter]::ToUInt32($ico, $entry + 12), $image, 0, $image.Length)
    $group.AddRange([byte[]]$ico[$entry..($entry + 11)])
    $group.AddRange([BitConverter]::GetBytes([uint16]($i + 1)))
    if (-not [KDR.Res]::UpdateNumbered($handle, [IntPtr]3, [IntPtr]($i + 1), 1033, $image, $image.Length)) { throw 'cannot add the icon' }
}
if (-not [KDR.Res]::UpdateNumbered($handle, [IntPtr]14, [IntPtr]1, 1033, $group.ToArray(), $group.Count)) { throw 'cannot add the icon group' }
if (-not [KDR.Res]::EndUpdateResource($handle, $false)) { throw 'cannot write the resource' }
node "$PSScriptRoot\build\build.mjs" fuse $exe
if ($LASTEXITCODE) { throw 'fuse failed' }
New-Item -ItemType Directory -Force $target | Out-Null
Move-Item -LiteralPath $exe (Join-Path $target 'KDRBot.exe') -Force
$env:KDR_PUBLIC = ''
if ($Release) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'config.json') $target -Force
    # The download is the KDRBot folder with exactly these two files.
    $zip = "$PSScriptRoot\release\KDRBot.zip"
    $extra = Get-ChildItem -LiteralPath $target | Where-Object Name -notin 'KDRBot.exe', 'config.json'
    if ($extra) { throw "release folder holds other files: $($extra.Name -join ', ')" }
    Compress-Archive -LiteralPath $target -DestinationPath $zip -Force
}
Write-Host "Built $target\KDRBot.exe"
