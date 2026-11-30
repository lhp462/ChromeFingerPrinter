#Requires -Version 5.1
<#
.SYNOPSIS
  Windows x64/arm64 build, overlay, and GN/Ninja pipeline for ChromeFingerPrinter (Chromium 148).
  Mirrors scripts/build-macos-arm64.sh without modifying any macOS build artifacts or scripts.

.USAGE
  .\scripts\build-windows-x64.ps1 -Phase all
  .\scripts\build-windows-x64.ps1 -Phase overlay
  .\scripts\build-windows-x64.ps1 -Phase gn
  .\scripts\build-windows-x64.ps1 -Phase compile -Jobs 12
  .\scripts\build-windows-x64.ps1 -Phase package
#>
[CmdletBinding()]
param(
  [ValidateSet('prepare', 'overlay', 'gn', 'compile', 'package', 'all')]
  [string]$Phase = 'all',

  [ValidateSet('x64', 'arm64')]
  [string]$TargetCpu = 'x64',

  [int]$Jobs = 0,

  [string]$WinBuildDir = '',

  [string]$ExtraAtlmfcDir = '',

  [switch]$DryRunPatches
)

$ErrorActionPreference = 'Stop'

$StudioRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $WinBuildDir) {
  $WinBuildDir = Join-Path $StudioRoot 'windows-build'
}
$SrcDir = Join-Path $WinBuildDir 'build\src'
$MainRepo = Join-Path $WinBuildDir 'ungoogled-chromium'
$OverlayDir = Join-Path $StudioRoot 'scripts\src_overlay'
$PatchHelper = Join-Path $StudioRoot 'scripts\apply-windows-patches.py'
$BuildLog = Join-Path $WinBuildDir 'build.log'
$ToolsBinDir = Join-Path $WinBuildDir 'tools\bin'

if (-not $ExtraAtlmfcDir) {
  $defaultAtlmfc = Join-Path $WinBuildDir 'tools\atlmfc'
  if (Test-Path (Join-Path $defaultAtlmfc 'include\atldef.h')) {
    $ExtraAtlmfcDir = $defaultAtlmfc
  }
}

if ($Jobs -le 0) {
  # Conservative default to prevent OOM/pagefile thrashing when compiling Blink with clang-cl.
  $ramGB = [math]::Floor((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  $cores = [Environment]::ProcessorCount
  if ($ramGB -le 16) {
    $Jobs = [math]::Min(3, $cores)
  } elseif ($ramGB -le 24) {
    $Jobs = [math]::Min(4, $cores)
  } elseif ($ramGB -le 32) {
    $Jobs = [math]::Min(8, $cores)
  } else {
    $Jobs = [math]::Max(4, [math]::Min(12, $cores - 2))
  }
}

$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

function Write-BuildLog {
  param([string]$Message)
  $line = "[$(Get-Date -Format 'HH:mm:ss')] $Message"
  Write-Host $line
  $logDir = Split-Path -Parent $BuildLog
  if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
  }
  [System.IO.File]::AppendAllText($BuildLog, "$line`r`n", $Utf8NoBom)
}

function Find-Python {
  foreach ($candidate in @('python', 'py')) {
    $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
    if ($cmd) {
      try {
        $probe = @'
import sys
if sys.version_info.major >= 3:
    print(sys.executable)
'@
        $raw = $probe | & $cmd.Source - 2>$null
        $resolved = if ($raw) { ([string]($raw | Select-Object -First 1)).Trim() } else { '' }
        if ($resolved -and (Test-Path $resolved)) {
          return $resolved
        }
      } catch {}
    }
  }
  throw "Python 3 not found in PATH. Install Python 3.11+ and ensure 'python' is available."
}

function Find-VisualStudio {
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  if (-not (Test-Path $vswhere)) {
    throw "vswhere.exe not found at $vswhere. Install Visual Studio 2022 Build Tools (Desktop C++ + Windows 11 SDK + ATL)."
  }
  $raw = & $vswhere -products * -prerelease -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
  $vsPath = if ($raw) { ([string]($raw | Select-Object -First 1)).Trim() } else { '' }
  if (-not $vsPath) {
    $rawFallback = & $vswhere -products * -prerelease -latest -property installationPath 2>$null
    $vsPath = if ($rawFallback) { ([string]($rawFallback | Select-Object -First 1)).Trim() } else { '' }
  }
  if (-not $vsPath -or -not (Test-Path (Join-Path $vsPath 'VC\Auxiliary\Build\vcvars64.bat'))) {
    throw "Visual Studio 2022 VC++ tools (vcvars64.bat) not found under: $vsPath"
  }
  return $vsPath
}

function Ensure-Python3Shim {
  param([string]$PythonExe)
  New-Item -ItemType Directory -Path $ToolsBinDir -Force | Out-Null
  $shim = Join-Path $ToolsBinDir 'python3.cmd'
  [System.IO.File]::WriteAllText($shim, "@`"$PythonExe`" %*`r`n", $Utf8NoBom)
  return $ToolsBinDir
}

function Invoke-Checked {
  param(
    [string]$FilePath,
    [string[]]$ArgumentList
  )
  Write-BuildLog "Running: $FilePath $($ArgumentList -join ' ')"
  & $FilePath @ArgumentList
  if ($LASTEXITCODE -ne 0) {
    throw "Command failed with exit code ${LASTEXITCODE}: $FilePath"
  }
}

function Invoke-InVsEnv {
  param(
    [string]$CommandBody,
    [switch]$TeeToBuildLog
  )
  $vsPath = Find-VisualStudio
  $pyExe = Find-Python
  $shimDir = Ensure-Python3Shim $pyExe
  $vcvars = Join-Path $vsPath 'VC\Auxiliary\Build\vcvars64.bat'
  $ninjaDir = Join-Path $SrcDir 'third_party\ninja'
  $gitCmdDir = Join-Path $SrcDir 'third_party\git\cmd'
  $extraAtlLine = if ($ExtraAtlmfcDir) { "set EXTRA_ATLMFC_DIR=$ExtraAtlmfcDir" } else { "rem no EXTRA_ATLMFC_DIR override" }

  $tmpBat = Join-Path $WinBuildDir '_vs_step.cmd'
  $batContent = @"
@echo off
chcp 65001 >nul
call "$vcvars" >nul
if errorlevel 1 exit /b 1
set DEPOT_TOOLS_WIN_TOOLCHAIN=0
set vs2022_install=$vsPath
$extraAtlLine
set NINJA_STATUS=[%%f/%%t %%p %%es] 
set PATH=$shimDir;$ninjaDir;$gitCmdDir;%PATH%
cd /d "$SrcDir"
$CommandBody
exit /b %errorlevel%
"@
  [System.IO.File]::WriteAllText($tmpBat, $batContent, $Utf8NoBom)

  if ($TeeToBuildLog) {
    $pyRunner = @'
import subprocess, sys
with open(sys.argv[1], 'a', encoding='utf-8', buffering=1) as log:
    p = subprocess.Popen(['cmd.exe', '/c', sys.argv[2]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
    for line in p.stdout:
        sys.stdout.write(line)
        sys.stdout.flush()
        log.write(line)
    sys.exit(p.wait())
'@
    $pyRunner | & $pyExe -u - $BuildLog $tmpBat
  } else {
    & cmd.exe /c $tmpBat
  }
  $rc = $LASTEXITCODE
  Remove-Item -Path $tmpBat -Force -ErrorAction SilentlyContinue
  if ($rc -ne 0) {
    throw "VS build step failed with exit code $rc"
  }
}

function Invoke-PythonStdin {
  param(
    [string]$PythonExe,
    [string]$Code,
    [string[]]$ScriptArgs = @()
  )
  $Code | & $PythonExe - @ScriptArgs
  if ($LASTEXITCODE -ne 0) {
    throw "Python helper failed with exit code $LASTEXITCODE"
  }
}

function Ensure-RustToolchain {
  param([string]$PythonExe)
  $rustDst = Join-Path $SrcDir 'third_party\rust-toolchain'
  $flagFile = Join-Path $rustDst 'INSTALLED_VERSION'
  if (Test-Path $flagFile) {
    return
  }
  $rust64 = Join-Path $SrcDir 'third_party\rust-toolchain-x64'
  if (-not (Test-Path $rust64)) {
    return
  }
  Write-BuildLog "Merging unpacked rust-toolchain-{x64,x86,arm} into third_party\rust-toolchain..."
  $mergeCode = @'
import pathlib, shutil, subprocess, sys
src = pathlib.Path(sys.argv[1])
dst = src / 'third_party' / 'rust-toolchain'
sources = [
    src / 'third_party' / 'rust-toolchain-x64',
    src / 'third_party' / 'rust-toolchain-x86',
    src / 'third_party' / 'rust-toolchain-arm',
]
for rust_src in sources:
    if not rust_src.exists():
        continue
    for sub in ('bin', 'lib'):
        if sub == 'bin' and rust_src != sources[0]:
            continue
        target_dir = dst / sub
        target_dir.mkdir(parents=True, exist_ok=True)
        for item in rust_src.glob(f'*/{sub}/*'):
            out = target_dir / item.name
            if item.is_dir():
                shutil.copytree(item, out, dirs_exist_ok=True)
            else:
                shutil.copy2(item, out)
rustc = sources[0] / 'rustc' / 'bin' / 'rustc.exe'
with open(dst / 'INSTALLED_VERSION', 'w', encoding='utf-8') as f:
    subprocess.run([str(rustc), '--version'], stdout=f, check=True)
'@
  Invoke-PythonStdin -PythonExe $PythonExe -Code $mergeCode -ScriptArgs @($SrcDir)
}

function Ensure-V8TestTorque {
  param([string]$PythonExe)
  $tq = Join-Path $SrcDir 'v8\test\torque\test-torque.tq'
  if (Test-Path $tq) {
    return
  }
  # Chromium -lite tarballs strip v8/test/torque/, yet v8/BUILD.gn references test-torque.tq unconditionally.
  Write-BuildLog "Restoring v8/test/torque/test-torque.tq omitted by Chromium -lite tarball..."
  $fetchCode = @'
import base64, pathlib, re, sys, urllib.request
src = pathlib.Path(sys.argv[1])
deps = (src / 'DEPS').read_text(encoding='utf-8', errors='ignore')
m = re.search(r"'v8_revision'\s*:\s*'([0-9a-f]+)'", deps)
if not m:
    raise SystemExit('Could not parse v8_revision from DEPS')
rev = m.group(1)
dst = src / 'v8' / 'test' / 'torque' / 'test-torque.tq'
dst.parent.mkdir(parents=True, exist_ok=True)
for url, is_b64 in [
    (f'https://raw.githubusercontent.com/v8/v8/{rev}/test/torque/test-torque.tq', False),
    (f'https://chromium.googlesource.com/v8/v8/+/{rev}/test/torque/test-torque.tq?format=TEXT', True),
]:
    try:
        raw = urllib.request.urlopen(url, timeout=30).read()
        dst.write_bytes(base64.b64decode(raw) if is_b64 else raw)
        print(f'Restored {dst} ({dst.stat().st_size} bytes) from v8@{rev[:8]}')
        sys.exit(0)
    except Exception as e:
        print('Fetch attempt failed:', e)
raise SystemExit('Failed to fetch v8/test/torque/test-torque.tq')
'@
  Invoke-PythonStdin -PythonExe $PythonExe -Code $fetchCode -ScriptArgs @($SrcDir)
}

function Run-Prepare {
  Write-BuildLog "=== Phase 1: Prune binaries, apply ungoogled-chromium patches, domain substitution ==="
  if (-not (Test-Path $SrcDir)) {
    throw "Chromium source directory not found at $SrcDir"
  }
  if (-not (Test-Path $MainRepo)) {
    throw "ungoogled-chromium repo not found at $MainRepo"
  }

  $python = Find-Python
  $outDir = Join-Path $SrcDir 'out\Default'
  New-Item -ItemType Directory -Path $outDir -Force | Out-Null

  # Preserve Windows toolchain binaries if downloads.ini was already unpacked into $SrcDir
  Invoke-Checked $python @(
    (Join-Path $MainRepo 'utils\prune_binaries.py'),
    '--keep-contingent-paths',
    $SrcDir,
    (Join-Path $MainRepo 'pruning.list')
  )

  $patchExe = Join-Path $SrcDir 'third_party\git\usr\bin\patch.exe'
  $patchArgs = @((Join-Path $MainRepo 'utils\patches.py'), 'apply')
  if (Test-Path $patchExe) {
    $patchArgs += @('--patch-bin', $patchExe)
  }
  $patchArgs += @($SrcDir, (Join-Path $MainRepo 'patches'))
  $winPatches = Join-Path $WinBuildDir 'patches'
  if (Test-Path $winPatches) {
    $patchArgs += $winPatches
  }
  Invoke-Checked $python $patchArgs

  Invoke-Checked $python @(
    (Join-Path $MainRepo 'utils\domain_substitution.py'), 'apply',
    '-r', (Join-Path $MainRepo 'domain_regex.list'),
    '-f', (Join-Path $MainRepo 'domain_substitution.list'),
    $SrcDir
  )

  Ensure-RustToolchain $python
  Ensure-V8TestTorque $python

  $argsGn = Join-Path $outDir 'args.gn'
  $chunks = @()
  $baseFlags = Join-Path $MainRepo 'flags.gn'
  if (Test-Path $baseFlags) {
    $chunks += Get-Content -Path $baseFlags -Raw -Encoding UTF8
  }
  $winFlags = Join-Path $WinBuildDir 'flags.windows.gn'
  if (Test-Path $winFlags) {
    $chunks += Get-Content -Path $winFlags -Raw -Encoding UTF8
  }
  $chunks += @"

# Local Windows ($TargetCpu) fast release build overrides (matches macOS studio build flags)
target_cpu = "$TargetCpu"
is_debug = false
is_official_build = false
is_component_build = false
dcheck_always_on = false
symbol_level = 0
blink_symbol_level = 0
v8_symbol_level = 0
use_thin_lto = false
chrome_pgo_phase = 0
devtools_skip_typecheck = false
"@

  # Write UTF-8 WITHOUT BOM (gn rejects UTF-8 BOM at byte 0)
  $gnText = (($chunks -join "`n") -replace "`r`n", "`n")
  [System.IO.File]::WriteAllText($argsGn, $gnText, $Utf8NoBom)
  Write-BuildLog "Generated $argsGn (UTF-8 no BOM)"
}

function Run-Overlay {
  Write-BuildLog "=== Phase 1.5: Apply changed C++ fingerprint kernel overlay from $OverlayDir ==="
  if (-not (Test-Path $SrcDir)) {
    throw "Chromium source directory not found at $SrcDir"
  }

  $python = Find-Python
  $syncCode = @'
import filecmp, shutil, sys
from pathlib import Path
overlay = Path(sys.argv[1])
src = Path(sys.argv[2])
copied = 0
total = 0
for f in sorted(overlay.rglob('*')):
    if not f.is_file():
        continue
    total += 1
    rel = f.relative_to(overlay)
    dst = src / rel
    if not dst.exists() or not filecmp.cmp(f, dst, shallow=False):
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, dst)
        copied += 1
print(f'Applied {copied} changed overlay file(s) out of {total} into {src} (unchanged files preserved)')
'@
  Invoke-PythonStdin -PythonExe $python -Code $syncCode -ScriptArgs @($OverlayDir, $SrcDir)

  $patchArgs = @($PatchHelper, '--platform', 'windows', $SrcDir)
  if ($DryRunPatches) {
    $patchArgs += '--dry-run'
  }
  Invoke-Checked $python $patchArgs
}

function Run-Gn {
  Write-BuildLog "=== Phase 2: Bootstrap GN, run gn gen, and build bindgen.exe ==="
  if (-not (Test-Path $SrcDir)) {
    throw "Chromium source directory not found at $SrcDir"
  }
  $pyExe = Find-Python
  Ensure-RustToolchain $pyExe
  Ensure-V8TestTorque $pyExe

  $gnSteps = @"
if not exist out\Default\gn.exe (
  echo --- Bootstrapping out\Default\gn.exe ---
  "$pyExe" tools\gn\bootstrap\bootstrap.py -o out\Default\gn.exe --skip-generate-buildfiles
  if errorlevel 1 exit /b 1
)
echo --- Running gn gen out\Default --fail-on-unused-args ---
out\Default\gn.exe gen out\Default --fail-on-unused-args --script-executable="$pyExe"
if errorlevel 1 exit /b 1
if not exist third_party\rust-toolchain\bin\bindgen.exe (
  echo --- Building third_party\rust-toolchain\bin\bindgen.exe ---
  "$pyExe" tools\rust\build_bindgen.py --skip-test
  if errorlevel 1 exit /b 1
)
"@
  Invoke-InVsEnv -CommandBody $gnSteps
  Write-BuildLog "gn gen + bindgen completed successfully"
}

function Run-Compile {
  Write-BuildLog "=== Phase 3: Compile chrome.exe with ninja -j$Jobs ==="
  if (-not (Test-Path $SrcDir)) {
    throw "Chromium source directory not found at $SrcDir"
  }
  $bundledNinja = Join-Path $SrcDir 'third_party\ninja\ninja.exe'
  $ninjaExe = if (Test-Path $bundledNinja) {
    $bundledNinja
  } else {
    $cmd = Get-Command 'ninja.exe' -ErrorAction SilentlyContinue
    if (-not $cmd) { $cmd = Get-Command 'ninja' -ErrorAction SilentlyContinue }
    if (-not $cmd) { throw "ninja.exe not found in third_party\ninja or PATH." }
    $cmd.Source
  }

  Invoke-InVsEnv -CommandBody "`"$ninjaExe`" -C out\Default -j $Jobs chrome" -TeeToBuildLog

  $chromeExe = Join-Path $SrcDir 'out\Default\chrome.exe'
  if (-not (Test-Path $chromeExe)) {
    throw "Build finished without producing $chromeExe"
  }
  Write-BuildLog "Build complete: $chromeExe"
}

function Run-Package {
  Write-BuildLog "=== Phase 4: Package portable Windows ($TargetCpu) ZIP + SHA-256 ==="
  $outDir = Join-Path $SrcDir 'out\Default'
  $chromeExe = Join-Path $outDir 'chrome.exe'
  if (-not (Test-Path $chromeExe)) {
    throw "chrome.exe not found at $chromeExe. Run -Phase compile first."
  }
  $python = Find-Python
  $distDir = Join-Path $StudioRoot 'dist'
  $pkgCode = @'
import hashlib, re, sys, zipfile
from pathlib import Path

main_repo = Path(sys.argv[1])
src_dir = Path(sys.argv[2])
dist_dir = Path(sys.argv[3])
target_cpu = sys.argv[4]

sys.path.insert(0, str(main_repo / 'utils'))
import filescfg

out_dir = src_dir / 'out' / 'Default'
files_cfg = src_dir / 'chrome' / 'tools' / 'build' / 'win' / 'FILES.cfg'
ver_file = src_dir / 'chrome' / 'VERSION'
ver = '148.0.7778.215'
if ver_file.is_file():
    kv = dict(re.findall(r'^([A-Z]+)=(\d+)$', ver_file.read_text(encoding='utf-8'), re.M))
    if all(k in kv for k in ('MAJOR', 'MINOR', 'BUILD', 'PATCH')):
        ver = f"{kv['MAJOR']}.{kv['MINOR']}.{kv['BUILD']}.{kv['PATCH']}"

cpu_arch = 'arm' if target_cpu == 'arm64' else '64bit'
excluded = {
    Path('mini_installer.exe'),
    Path('mini_installer_exe_version.rc'),
    Path('setup.exe'),
    Path('chrome.packed.7z'),
}
entries = []
seen = set()
for rel in filescfg.filescfg_generator(files_cfg, out_dir, cpu_arch, excluded):
    rel_p = Path(rel)
    p = rel_p if rel_p.is_absolute() else (out_dir / rel_p)
    if not p.is_file() or p.suffix.lower() in ('.pdb', '.lib', '.exp'):
        continue
    rel_clean = p.relative_to(out_dir)
    key = str(rel_clean).lower()
    if key in seen:
        continue
    seen.add(key)
    entries.append((p, Path(f'chrome-win{64 if target_cpu == "x64" else "-" + target_cpu}') / rel_clean))

if len(entries) < 30:
    raise SystemExit(f'Unexpectedly few files matched by FILES.cfg: {len(entries)}')

dist_dir.mkdir(parents=True, exist_ok=True)
zip_name = f'ChromeFingerPrinter-{ver}-win{"64" if target_cpu == "x64" else target_cpu}.zip'
zip_path = dist_dir / zip_name
if zip_path.exists():
    zip_path.unlink()

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for src_file, arc_rel in sorted(entries, key=lambda x: x[1].as_posix()):
        zf.write(src_file, arcname=arc_rel.as_posix())

h = hashlib.sha256()
with zip_path.open('rb') as f:
    for chunk in iter(lambda: f.read(1024 * 1024), b''):
        h.update(chunk)
sha256 = h.hexdigest()
(dist_dir / f'{zip_name}.sha256').write_text(f'{sha256}  {zip_name}\n', encoding='utf-8')
print(f'Packaged: {zip_path} ({zip_path.stat().st_size / (1024 * 1024):.2f} MB, {len(entries)} files)')
print(f'SHA-256:  {sha256}')
'@
  Invoke-PythonStdin -PythonExe $python -Code $pkgCode -ScriptArgs @($MainRepo, $SrcDir, $distDir, $TargetCpu)
}

switch ($Phase) {
  'prepare' { Run-Prepare }
  'overlay' { Run-Overlay }
  'gn'      { Run-Gn }
  'compile' { Run-Compile }
  'package' { Run-Package }
  'all' {
    Run-Prepare
    Run-Overlay
    Run-Gn
    Run-Compile
    Run-Package
  }
}
