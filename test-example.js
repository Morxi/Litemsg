#!/usr/bin/env node

/**
 * Simple example of how to use the LiteMsg performance test programmatically
 */

const PerformanceTester = require('./test-script.js');

async function runCustomTest() {
    const tester = new PerformanceTester();

    // Override default configuration
    tester.messageCount = 500;        // Send 500 messages instead of 1000
    tester.batchSize = 5;             // Send in smaller batches
    tester.batchDelay = 200;          // More delay between batches

    // Or change the server URLs
    // tester.wsUrl = 'ws://your-server:8787';
    // tester.httpUrl = 'http://your-server:8787';

    console.log('🚀 Running custom test with 500 messages...');
    await tester.run();
}

// Run the custom test
runCustomTest().catch(console.error);