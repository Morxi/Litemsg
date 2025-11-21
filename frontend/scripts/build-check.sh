#!/bin/bash

# Build check script for frontend
echo "🔍 Running frontend build check..."

# Check if dependencies are installed
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm install
fi

# Run TypeScript type checking
echo "🔍 Running TypeScript type check..."
npm run lint

# Clean previous build
echo "🧹 Cleaning previous build..."
rm -rf dist

# Run build
echo "🏗️ Building application..."
npm run build

if [ $? -eq 0 ]; then
    echo "✅ Build successful!"
    echo ""
    echo "📊 Build statistics:"
    ls -lh dist/
    echo ""
    echo "🔍 Generated files:"
    find dist -type f -name "*.js" -o -name "*.css" -o -name "*.html" -o -name "*.json" | head -20
else
    echo "❌ Build failed!"
    exit 1
fi