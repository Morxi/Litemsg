#!/usr/bin/env node

/**
 * Quick performance test script for LiteMsg
 * Lightweight version for quick testing
 */

const WebSocket = require('ws');
const { performance } = require('perf_hooks');

const config = {
    wsUrl: process.env.WS_URL || 'ws://localhost:8223',
    httpUrl: process.env.HTTP_URL || 'http://localhost:8090',
    testChannelName: 'Test',
    messageCount: 1000,
    batchSize: 20
};

async function runQuickTest() {
    console.log('🚀 Quick Performance Test - LiteMsg');
    console.log(`📊 Sending ${config.messageCount} messages to "${config.testChannelName}" channel\n`);

    // First, create the channel
    console.log('📝 Creating test channel...');
    let channelId;
    try {
        const response = await fetch(`${config.httpUrl}/api/channels`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: config.testChannelName,
                description: 'Quick performance test',
                persistMessages: true
            })
        });

        if (!response.ok) throw new Error('Failed to create channel');
        const result = await response.json();
        channelId = result.data.id;
        console.log(`✅ Channel created (ID: ${channelId})`);
    } catch (error) {
        console.error('❌ Failed to create channel:', error.message);
        process.exit(1);
    }

    // Connect WebSocket and send messages
    const ws = new WebSocket(config.wsUrl);
    let receivedCount = 0;

    ws.on('open', () => {
        console.log('🔌 WebSocket connected');

        // Subscribe to channel
        ws.send(JSON.stringify({ type: 'subscribe', channelId }));

        // Start sending messages after a short delay
        setTimeout(() => sendMessageBatch(), 1000);
    });

    ws.on('message', (data) => {
        try {
            const message = JSON.parse(data.toString());
            if (message.type === 'message' && message.channelId === channelId) {
                receivedCount++;
                if (receivedCount % 100 === 0) {
                    console.log(`📨 Received: ${receivedCount}/${config.messageCount}`);
                }
            }
        } catch (e) {
            // Ignore parsing errors
        }
    });

    const sentTimes = [];
    const startTime = performance.now();

    function sendMessageBatch() {
        console.log('📤 Sending messages...');

        let sentCount = 0;
        const sendInterval = setInterval(() => {
            if (sentCount >= config.messageCount) {
                clearInterval(sendInterval);
                return;
            }

            for (let i = 0; i < config.batchSize && (sentCount + i) < config.messageCount; i++) {
                const message = {
                    type: 'publish',
                    channelId: channelId,
                    data: `Test message #${sentCount + i + 1} - ${new Date().toISOString()}`
                };

                ws.send(JSON.stringify(message));
                sentTimes.push(sentCount + i);
            }

            sentCount += config.batchSize;

            // Progress
            if (sentCount % 100 === 0) {
                console.log(`📤 Sent: ${sentCount}/${config.messageCount} (${Math.round(sentCount/config.messageCount*100)}%)`);
            }
        }, 50);
    }

    // Wait for completion and show results
    setTimeout(() => {
        const endTime = performance.now();
        const totalTime = endTime - startTime;
        const messagesPerSecond = (receivedCount / totalTime) * 1000;

        console.log('\n📊 QUICK TEST RESULTS');
        console.log('=' .repeat(30));
        console.log(`⏱️  Total Time: ${Math.round(totalTime)}ms`);
        console.log(`📤 Messages Sent: ${config.messageCount}`);
        console.log(`📥 Messages Received: ${receivedCount}`);
        console.log(`📈 Messages/Second: ${Math.round(messagesPerSecond)}`);
        console.log(`✅ Success Rate: ${Math.round((receivedCount/config.messageCount)*100)}%`);

        // Cleanup
        cleanup();
    }, 30000); // Wait 30 seconds for messages to be processed

    async function cleanup() {
        console.log('\n🧹 Cleaning up...');

        try {
            // Delete channel
            const response = await fetch(`${config.httpUrl}/api/channels/${channelId}`, {
                method: 'DELETE'
            });

            if (response.ok) {
                console.log('✅ Test channel deleted');
            } else {
                console.warn('⚠️  Failed to delete channel');
            }
        } catch (error) {
            console.error('❌ Cleanup failed:', error.message);
        }

        ws.close();
        console.log('🎉 Test completed!');
        process.exit(0);
    }
}

// Handle errors
process.on('unhandledRejection', (error) => {
    console.error('❌ Unhandled error:', error);
    process.exit(1);
});

// Run the test
runQuickTest();