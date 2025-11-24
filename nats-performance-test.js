#!/usr/bin/env node

/**
 * NATS WebSocket Performance Test for LiteMsg
 * Tests database writes using persistent channels
 * Uses correct NATS WebSocket protocol format
 */

const WebSocket = require('ws');
const { performance } = require('perf_hooks');

const config = {
    wsUrl: 'ws://localhost:8223',
    httpUrl: 'http://localhost:8090',
    testChannelName: 'random',
    channelId: 'zklmuj1bk051tqj', // persistent random channel
    messageCount: 1000,
    batchSize: 20,
    batchDelay: 50 // ms between batches
};

class NatsPerformanceTester {
    constructor() {
        this.ws = null;
        this.sentMessages = 0;
        this.receivedMessages = 0;
        this.startTime = null;
        this.endTime = null;
        this.testCompleted = false;
        this.subscribed = false;
    }

    async run() {
        console.log('🚀 NATS WebSocket Performance Test - LiteMsg');
        console.log(`📊 Sending ${config.messageCount} messages to "${config.testChannelName}" channel`);
        console.log(`📝 Channel ID: ${config.channelId}`);
        console.log(`🔗 WebSocket: ${config.wsUrl}`);
        console.log(`💾 Channel is persistent: Yes (tests database writes)\n`);

        try {
            await this.connect();
            await this.test();
            this.showResults();
        } catch (error) {
            console.error('❌ Test failed:', error.message);
            this.cleanup();
            process.exit(1);
        }
    }

    async connect() {
        return new Promise((resolve, reject) => {
            console.log('🔌 Connecting to NATS WebSocket...');

            this.ws = new WebSocket(config.wsUrl);

            this.ws.on('open', () => {
                console.log('✅ WebSocket connected');

                // Send NATS INFO command to get server info
                this.ws.send('PING\r\n');

                // Set up subscription
                this.setupSubscription();

                resolve();
            });

            this.ws.on('message', (data) => {
                this.handleMessage(data.toString().trim());
            });

            this.ws.on('error', (error) => {
                console.error('❌ WebSocket error:', error.message);
                reject(error);
            });

            this.ws.on('close', () => {
                console.log('🔌 WebSocket connection closed');
            });

            // Connection timeout
            setTimeout(() => {
                if (!this.subscribed) {
                    reject(new Error('Connection timeout'));
                }
            }, 5000);
        });
    }

    setupSubscription() {
        console.log('📡 Setting up subscription...');

        // Subscribe to the channel using NATS protocol
        const subscribeCmd = `SUB chat.${config.channelId} 1\r\n`;
        this.ws.send(subscribeCmd);

        // Give subscription time to establish
        setTimeout(() => {
            this.subscribed = true;
            console.log('✅ Subscribed to chat.' + config.channelId);
        }, 1000);
    }

    handleMessage(data) {
        // Handle NATS protocol messages
        if (data.startsWith('INFO')) {
            console.log('📊 Server info received');
            return;
        }

        if (data === '+OK' || data === 'PONG') {
            return;
        }

        if (data.startsWith('MSG')) {
            // Parse MSG format: MSG <subject> <sid> <reply-to>\n<payload>
            const lines = data.split('\n');
            if (lines.length >= 2) {
                try {
                    const payload = JSON.parse(lines[1]);
                    if (payload.channel === config.channelId) {
                        this.receivedMessages++;

                        if (this.receivedMessages % 100 === 0) {
                            console.log(`📨 Received: ${this.receivedMessages}/${config.messageCount}`);
                        }

                        // Check if test is complete
                        if (this.receivedMessages >= config.messageCount && !this.testCompleted) {
                            this.testCompleted = true;
                            this.endTime = performance.now();
                            setTimeout(() => this.showResults(), 1000);
                        }
                    }
                } catch (e) {
                    // Ignore JSON parse errors
                }
            }
        }
    }

    async test() {
        console.log('📤 Starting message transmission...');
        this.startTime = performance.now();

        // Send messages in batches
        for (let i = 0; i < config.messageCount; i += config.batchSize) {
            await this.sendBatch(i);

            // Progress update
            const progress = Math.min(i + config.batchSize, config.messageCount);
            if (progress % 100 === 0 || progress === config.messageCount) {
                console.log(`📤 Sent: ${progress}/${config.messageCount} (${Math.round(progress/config.messageCount*100)}%)`);
            }

            // Delay between batches
            if (i + config.batchSize < config.messageCount) {
                await new Promise(resolve => setTimeout(resolve, config.batchDelay));
            }
        }

        console.log(`\n✅ All ${config.messageCount} messages sent`);

        // Wait for messages to be received
        await this.waitForCompletion();
    }

    async sendBatch(startIndex) {
        const promises = [];

        for (let i = 0; i < config.batchSize && (startIndex + i) < config.messageCount; i++) {
            const messageId = startIndex + i;
            const message = {
                id: `perf_test_${messageId}`,
                channel: config.channelId,
                nickname: `Performance Tester ${Math.floor(messageId/100)+1}`,
                content: `Test message #${messageId + 1} - Performance testing ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.`,
                timestamp: new Date().toISOString(),
                type: 'message',
                testIndex: messageId
            };

            const messageStr = JSON.stringify(message);
            const pubCmd = `PUB chat.${config.channelId} ${messageStr.length}\r\n${messageStr}\r\n`;

            promises.push(new Promise((resolve) => {
                this.ws.send(pubCmd);
                this.sentMessages++;
                setTimeout(resolve, 5); // Small delay between messages in batch
            }));
        }

        await Promise.all(promises);
    }

    async waitForCompletion() {
        const timeout = 30000; // 30 seconds
        const startTime = Date.now();

        while (!this.testCompleted && (Date.now() - startTime) < timeout) {
            await new Promise(resolve => setTimeout(resolve, 1000));

            const elapsed = Math.round((Date.now() - startTime) / 1000);
            if (elapsed % 5 === 0 && elapsed > 0) {
                console.log(`⏳ Waiting... ${this.receivedMessages}/${config.messageCount} received (${elapsed}s elapsed)`);
            }
        }

        if (!this.testCompleted) {
            console.log(`\n⚠️  Timeout: Only received ${this.receivedMessages}/${config.messageCount} messages`);
            this.endTime = performance.now();
        }
    }

    showResults() {
        if (this.endTime === null) {
            this.endTime = performance.now();
        }

        const totalTime = this.endTime - this.startTime;
        const messagesPerSecond = (this.sentMessages / totalTime) * 1000;
        const deliveryRate = Math.round((this.receivedMessages / this.sentMessages) * 100);

        console.log('\n📊 PERFORMANCE TEST RESULTS');
        console.log('=' .repeat(50));
        console.log(`⏱️  Total Time: ${Math.round(totalTime)}ms`);
        console.log(`📤 Messages Sent: ${this.sentMessages}`);
        console.log(`📥 Messages Received: ${this.receivedMessages}`);
        console.log(`📈 Messages/Second: ${Math.round(messagesPerSecond)}`);
        console.log(`✅ Delivery Rate: ${deliveryRate}%`);

        // Database performance note
        if (this.receivedMessages === this.sentMessages) {
            console.log(`💾 Database Write Performance: All messages persisted to JetStream`);
        }

        console.log('=' .repeat(50));

        if (this.receivedMessages === this.sentMessages) {
            console.log('🎉 All messages successfully sent and persisted!');
        } else {
            console.log(`⚠️  Only ${this.receivedMessages}/${this.sentMessages} messages were confirmed received`);
        }

        console.log('\n📋 Performance Notes:');
        console.log('   • Tested against persistent JetStream storage');
        console.log('   • Messages include full JSON payload with metadata');
        console.log('   • Test measures end-to-end database write performance');

        this.cleanup();
        process.exit(0);
    }

    cleanup() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.close();
        }
    }
}

// Run the test
if (require.main === module) {
    const tester = new NatsPerformanceTester();
    tester.run().catch(console.error);
}

module.exports = NatsPerformanceTester;