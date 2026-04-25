# Ember Mind Light Cloud — Deployment Script (PowerShell)
# Usage: .\deploy.ps1

$ErrorActionPreference = "Stop"

Write-Host "=== Ember Mind Light Cloud — Deploy ===" -ForegroundColor Cyan

# Check wrangler
if (-not (Get-Command wrangler -ErrorAction SilentlyContinue)) {
    Write-Host "ERROR: wrangler not found. Install with: npm install -g wrangler" -ForegroundColor Red
    exit 1
}

# Check auth
Write-Host "Checking Cloudflare authentication..."
wrangler whoami
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Not authenticated. Run: wrangler login" -ForegroundColor Red
    exit 1
}

# Install dependencies
Write-Host "Installing dependencies..."
npm install

# Create D1 database
Write-Host "Creating D1 database 'ember-light'..."
$dbOutput = wrangler d1 create ember-light 2>&1 | Out-String

if ($dbOutput -match 'database_id = "([^"]+)"') {
    $dbId = $Matches[1]
    Write-Host "Database created with ID: $dbId" -ForegroundColor Green

    # Auto-update wrangler.toml
    $toml = Get-Content wrangler.toml -Raw
    $toml = $toml -replace 'YOUR_DATABASE_ID', $dbId
    Set-Content wrangler.toml -Value $toml
    Write-Host "wrangler.toml updated automatically."
} else {
    Write-Host "Database may already exist. Verify wrangler.toml has the correct database_id." -ForegroundColor Yellow
}

# Run migration
Write-Host "Running D1 migration..."
wrangler d1 execute ember-light --remote --file=./migrations/0001_initial.sql

# Set API key secret
Write-Host ""
Write-Host "Setting EMBER_API_KEY secret..."
Write-Host "You will be prompted to enter the API key value."
wrangler secret put EMBER_API_KEY

# Deploy
Write-Host ""
Write-Host "Deploying worker..."
wrangler deploy

Write-Host ""
Write-Host "=== Deployment complete ===" -ForegroundColor Green
Write-Host "Health check: https://ember-light-cloud.<your-subdomain>.workers.dev/health"
