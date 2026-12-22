# Creates one git worktree per agent next to the repository, so agents never
# edit each other's files. Safe to run again: existing folders are left alone.
#
#   powershell -ExecutionPolicy Bypass -File setup-worktrees.ps1 [-Root <folder>] [-SkipInstall]
#
# Copies only the frontend's local env files. The staging secrets stay behind.
param(
  [string]$Root,
  [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$repo = (& git -C $PSScriptRoot rev-parse --show-toplevel).Trim()
if (-not $Root) { $Root = Join-Path (Split-Path $repo -Parent) 'agenci' }

$agents = @('lider', 'wydajnosc', 'interfejs', 'kontrola', 'ios')
$frontend = 'cycle-route-mvp/frontend'
$envFiles = @('.env.local', '.env.android.local')

& git -C $repo fetch --quiet origin
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
New-Item -ItemType Directory -Force $Root | Out-Null

foreach ($agent in $agents) {
  $target = Join-Path $Root $agent
  if (Test-Path $target) {
    Write-Host "$agent - already exists, skipped"
    continue
  }
  # Detached: each task starts its own branch from origin/main.
  & git -C $repo worktree add --quiet --detach $target origin/main
  if ($LASTEXITCODE -ne 0) { throw "git worktree add failed for $agent" }

  foreach ($name in $envFiles) {
    $source = Join-Path $repo "$frontend/$name"
    if (Test-Path $source) { Copy-Item $source (Join-Path $target "$frontend/$name") }
  }

  # The lead plans and does not build.
  if (-not $SkipInstall -and $agent -ne 'lider') {
    foreach ($part in @($frontend, 'cycle-route-mvp/backend')) {
      Push-Location (Join-Path $target $part)
      try {
        & npm.cmd ci --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed in $part for $agent" }
      } finally {
        Pop-Location
      }
    }
  }
  Write-Host "$agent - ready: $target"
}

Write-Host ''
& git -C $repo worktree list
