#!/usr/bin/env bash
# Ember Mind Light Cloud — Deployment Script
# Usage: bash deploy.sh

set -e

echo "=== Ember Mind Light Cloud — Deploy ==="

# Check wrangler
if ! command -v wrangler &> /dev/null; then
    echo "ERROR: wrangler not found. Install with: npm install -g wrangler"
    exit 1
fi

# Check auth
echo "Checking Cloudflare authentication..."
wrangler whoami || { echo "ERROR: Not authenticated. Run: wrangler login"; exit 1; }

# Install dependencies
echo "Installing dependencies..."
npm install

# Create D1 database (skip if exists)
echo "Creating D1 database 'ember-light'..."
DB_OUTPUT=$(wrangler d1 create ember-light 2>&1 || true)
echo "$DB_OUTPUT"

# Extract database ID
DB_ID=$(echo "$DB_OUTPUT" | sed -n 's/.*database_id = "\([^"]*\)".*/\1/p' || true)
if [ -n "$DB_ID" ]; then
    echo "Database created with ID: $DB_ID"
    echo ""
    echo "UPDATE wrangler.toml with this database_id: $DB_ID"
    echo ""
    # Auto-update wrangler.toml (macOS + Linux compatible)
    sed -i.bak "s/YOUR_DATABASE_ID/$DB_ID/" wrangler.toml && rm -f wrangler.toml.bak
    echo "wrangler.toml updated automatically."
else
    echo "Database may already exist. Check wrangler.toml has the correct database_id."
fi

# Run migration
echo "Running D1 migration..."
wrangler d1 execute ember-light --remote --file=./migrations/0001_initial.sql

# Set API key secret
echo ""
echo "Setting EMBER_API_KEY secret..."
echo "You will be prompted to enter the API key value."
wrangler secret put EMBER_API_KEY

# Deploy
echo ""
echo "Deploying worker..."
wrangler deploy

echo ""
echo "=== Deployment complete ==="
echo "Health check: https://ember-light-cloud.<your-subdomain>.workers.dev/health"
