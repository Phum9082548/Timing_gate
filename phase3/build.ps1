param(
    [ValidateSet('master','gate1','gate2','gate3')]
    [string[]] $Targets = @('master','gate1','gate2','gate3')
)
$ErrorActionPreference = 'Stop'
$cli = (Get-Command arduino-cli -ErrorAction SilentlyContinue).Source
if (!$cli) {
    $cli = Join-Path $HOME 'AppData\Local\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe'
}
$config = Join-Path $HOME '.arduinoIDE\arduino-cli.yaml'
$out = Join-Path (Split-Path $PSScriptRoot) 'output\phase3'
foreach ($target in $Targets) {
    $board = 'esp32:esp32:esp32s3:CDCOnBoot=default'
    $sketch = 'TimingGateV3'
    $options = @()
    if ($target -eq 'master') {
        $sketch = 'TimingGateMaster'
    } elseif ($target -match '^gate([123])$') {
        $board = 'esp32:esp32:esp32'
        $options = @('--build-property',"compiler.cpp.extra_flags=-DTIMING_GATE_ID=$($Matches[1])")
    }
    Write-Output "Building $target ($board)"
    & $cli compile --config-file $config --fqbn $board --jobs 5 --build-path (Join-Path $out $target) @options (Join-Path $PSScriptRoot $sketch)
    if ($LASTEXITCODE -ne 0) { throw "Build failed for $target" }
}
