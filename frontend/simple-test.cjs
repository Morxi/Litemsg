#!/usr/bin/env node

/**
 * Simple performance test using existing temp channel
 * No admin privileges required
 */

const WebSocket = require('ws');
const { performance } = require('perf_hooks');

const config = {
    wsUrl: 'ws://localhost:8223',
    httpUrl: 'http://localhost:8090',
    testChannelName: 'temp',
    channelId: 'b9l7u1ye22e0b4q', // temp channel ID from API response
    messageCount: 1000,
    batchSize: 20
};

async function runSimpleTest() {
    console.log('🚀 Simple Performance Test - LiteMsg');
    console.log(`📊 Sending ${config.messageCount} messages to "${config.testChannelName}" channel`);
    console.log(`🔗 WebSocket: ${config.wsUrl}`);
    console.log(`📝 Channel ID: ${config.channelId}\n`);

    // Connect WebSocket and send messages
    const ws = new WebSocket(config.wsUrl);
    let receivedCount = 0;
    let testCompleted = false;

    ws.on('open', () => {
        console.log('🔌 WebSocket connected');

        // Subscribe to channel (NATS protocol)
        const subscribeMsg = {
            type: 'subscribe',
            subject: `chat.${config.channelId}.>`
        };

        ws.send(JSON.stringify(subscribeMsg));

        // Start sending messages after a short delay
        setTimeout(() => {
            console.log('📤 Starting message transmission...');
            sendMessageBatch();
        }, 1000);
    });

    ws.on('message', (data) => {
        try {
            // Parse NATS message format
            const message = JSON.parse(data.toString());

            // Check if it's a message for our channel
            if (message.subject && message.subject.startsWith(`chat.${config.channelId}`)) {
                receivedCount++;
                if (receivedCount % 100 === 0) {
                    console.log(`📨 Received: ${receivedCount}/${config.messageCount}`);
                }

                // If we've received all messages and test is complete, finish
                if (receivedCount >= config.messageCount && !testCompleted) {
                    testCompleted = true;
                    setTimeout(() => {
                        showResults();
                        ws.close();
                    }, 1000);
                }
            }
        } catch (e) {
            // Ignore parsing errors
        }
    });

    ws.on('error', (error) => {
        console.error('❌ WebSocket error:', error.message);
        process.exit(1);
    });

    const startTime = performance.now();
    let sentCount = 0;

    function sendMessageBatch() {
        const sendInterval = setInterval(() => {
            if (sentCount >= config.messageCount) {
                clearInterval(sendInterval);
                return;
            }

            // Send a batch of messages
            for (let i = 0; i < config.batchSize && (sentCount + i) < config.messageCount; i++) {
                const message = {
                    type: 'publish',
                    subject: `chat.${config.channelId}`,
                    payload: {
                        content: `Test message #${sentCount + i + 1} - Performance testing - ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`,
                        timestamp: new Date().toISOString(),
                        testId: sentCount + i,
                        nickname: "Performance Tester",
                        type: "message"
                    }
                };

                try {
                    ws.send(JSON.stringify(message));
                } catch (error) {
                    console.error('❌ Failed to send message:', error.message);
                }
            }

            sentCount += config.batchSize;

            // Progress update
            if (sentCount % 100 === 0) {
                console.log(`📤 Sent: ${sentCount}/${config.messageCount} (${Math.round(sentCount/config.messageCount*100)}%)`);
            }
        }, 50); // Send batch every 50ms
    }

    function showResults() {
        const endTime = performance.now();
        const totalTime = endTime - startTime;
        const messagesPerSecond = (receivedCount / totalTime) * 1000;

        console.log('\n📊 PERFORMANCE TEST RESULTS');
        console.log('=' .repeat(40));
        console.log(`⏱️  Total Time: ${Math.round(totalTime)}ms`);
        console.log(`📤 Messages Sent: ${config.messageCount}`);
        console.log(`📥 Messages Received: ${receivedCount}`);
        console.log(`📈 Messages/Second: ${Math.round(messagesPerSecond)}`);
        console.log(`✅ Success Rate: ${Math.round((receivedCount/config.messageCount)*100)}%`);

        if (receivedCount === config.messageCount) {
            console.log('🎉 All messages successfully sent and received!');
        } else {
            console.log(`⚠️  Only ${receivedCount}/${config.messageCount} messages were received`);
        }
        console.log('=' .repeat(40));
        console.log('✅ Test completed successfully!');
        process.exit(0);
    }

    // Safety timeout
    setTimeout(() => {
        if (!testCompleted) {
            console.log('\n⏱️ Test timeout - showing partial results');
            testCompleted = true;
            showResults();
        }
    }, 60000); // 60 second timeout
}

// Handle errors
process.on('unhandledRejection', (error) => {
    console.error('❌ Unhandled error:', error);
    process.exit(1);
});

// Run the test
runSimpleTest();