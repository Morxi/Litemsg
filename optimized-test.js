#!/usr/bin/env node

/**
 * Optimized Performance Test for LiteMsg
 * Tests with different message sizes and timing strategies
 */

const WebSocket = require('ws');
const { performance } = require('perf_hooks');

const config = {
    wsUrl: 'ws://localhost:8223',
    httpUrl: 'http://localhost:8090',
    testChannelName: 'general',
    channelId: '25fokk9lurcnrhf', // general persistent channel
    messageCount: 500, // Reduced for initial test
    smallMessageCount: 1000,
    batchSize: 10, // Smaller batches
    batchDelay: 100 // Longer delay between batches
};

class OptimizedTester {
    constructor() {
        this.ws = null;
        this.sentMessages = 0;
        this.receivedMessages = 0;
        this.startTime = null;
        this.endTime = null;
        this.testCompleted = false;
        this.subscribed = false;
        this.results = [];
    }

    async run() {
        console.log('🚀 Optimized Performance Test - LiteMsg');
        console.log('📊 Testing with different message sizes and strategies\n');

        try {
            await this.connect();

            // Test 1: Small messages
            await this.testSmallMessages();

            // Test 2: Medium messages
            await this.testMediumMessages();

            // Test 3: Large messages
            await this.testLargeMessages();

            this.showComparison();

        } catch (error) {
            console.error('❌ Test failed:', error.message);
            this.cleanup();
            process.exit(1);
        }
    }

    async connect() {
        return new Promise((resolve, reject) => {
            this.ws = new WebSocket(config.wsUrl);

            this.ws.on('open', () => {
                console.log('✅ Connected to NATS WebSocket');

                // Wait for INFO message and setup subscription
                setTimeout(() => {
                    this.setupSubscription();
                    setTimeout(resolve, 1000); // Give subscription time to establish
                }, 500);
            });

            this.ws.on('message', (data) => {
                this.handleMessage(data.toString().trim());
            });

            this.ws.on('error', (error) => {
                console.error('❌ WebSocket error:', error.message);
                reject(error);
            });

            setTimeout(() => reject(new Error('Connection timeout')), 5000);
        });
    }

    setupSubscription() {
        const subscribeCmd = `SUB chat.${config.channelId} 1\r\n`;
        this.ws.send(subscribeCmd);

        setTimeout(() => {
            this.subscribed = true;
            console.log('✅ Subscribed to chat.' + config.channelId);
        }, 500);
    }

    handleMessage(data) {
        if (data.startsWith('MSG')) {
            const lines = data.split('\n');
            if (lines.length >= 2) {
                try {
                    const payload = JSON.parse(lines[1]);
                    if (payload.channel === config.channelId) {
                        this.receivedMessages++;
                    }
                } catch (e) {
                    // Ignore parse errors
                }
            }
        }
    }

    async testSmallMessages() {
        console.log('📤 Test 1: Small messages (100 chars)');
        await this.runTest('small', config.smallMessageCount, () => {
            return {
                id: `small_${this.sentMessages}`,
                channel: config.channelId,
                nickname: 'Tester',
                content: `Small test message #${this.sentMessages + 1} - ${new Date().toISOString()} - short content for performance testing`,
                timestamp: new Date().toISOString(),
                type: 'message'
            };
        });
    }

    async testMediumMessages() {
        console.log('\n📤 Test 2: Medium messages (300 chars)');
        await this.runTest('medium', 500, () => {
            return {
                id: `medium_${this.sentMessages}`,
                channel: config.channelId,
                nickname: 'Performance Tester',
                content: `Medium test message #${this.sentMessages + 1} - ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.`,
                timestamp: new Date().toISOString(),
                type: 'message'
            };
        });
    }

    async testLargeMessages() {
        console.log('\n📤 Test 3: Large messages (600 chars)');
        await this.runTest('large', 200, () => {
            return {
                id: `large_${this.sentMessages}`,
                channel: config.channelId,
                nickname: 'Heavy Tester',
                content: `Large test message #${this.sentMessages + 1} - ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum. This is a much larger message to test database write performance with substantial content that will take more time to process and store.`,
                timestamp: new Date().toISOString(),
                type: 'message',
                metadata: {
                    size: 'large',
                    category: 'performance-test',
                    tags: ['test', 'large', 'database-write']
                }
            };
        });
    }

    async runTest(testType, messageCount, messageGenerator) {
        // Reset counters
        this.sentMessages = 0;
        this.receivedMessages = 0;
        this.testCompleted = false;

        const startTime = performance.now();

        // Send messages with smaller batches and longer delays
        for (let i = 0; i < messageCount; i += config.batchSize) {
            await this.sendBatch(messageGenerator, Math.min(config.batchSize, messageCount - i));

            if ((i + config.batchSize) % 100 === 0 || (i + config.batchSize) >= messageCount) {
                const progress = Math.min(i + config.batchSize, messageCount);
                console.log(`   📤 Sent: ${progress}/${messageCount}`);
            }

            if (i + config.batchSize < messageCount) {
                await new Promise(resolve => setTimeout(resolve, config.batchDelay));
            }
        }

        console.log(`   ✅ Sent ${messageCount} messages, waiting for confirmation...`);

        // Wait longer for JetStream confirmation
        await this.waitForConfirmation(messageCount, 45000);

        const endTime = performance.now();
        const totalTime = endTime - startTime;
        const messagesPerSecond = (messageCount / totalTime) * 1000;
        const deliveryRate = Math.round((this.receivedMessages / messageCount) * 100);

        const result = {
            type: testType,
            messageCount,
            totalTime: Math.round(totalTime),
            messagesPerSecond: Math.round(messagesPerSecond),
            deliveryRate,
            receivedCount: this.receivedMessages
        };

        this.results.push(result);

        console.log(`   📊 ${testType.toUpperCase()}: ${messagesPerSecond} msg/s, ${deliveryRate}% delivery rate`);

        // Wait between tests
        await new Promise(resolve => setTimeout(resolve, 2000));
    }

    async sendBatch(messageGenerator, batchSize) {
        for (let i = 0; i < batchSize; i++) {
            const message = messageGenerator();
            const messageStr = JSON.stringify(message);
            const pubCmd = `PUB chat.${config.channelId} ${messageStr.length}\r\n${messageStr}\r\n`;

            this.ws.send(pubCmd);
            this.sentMessages++;

            // Small delay between messages
            await new Promise(resolve => setTimeout(resolve, 20));
        }
    }

    async waitForConfirmation(expectedCount, timeout = 30000) {
        const startTime = Date.now();

        while (this.receivedMessages < expectedCount && (Date.now() - startTime) < timeout) {
            await new Promise(resolve => setTimeout(resolve, 1000));

            const elapsed = Math.round((Date.now() - startTime) / 1000);
            if (elapsed % 10 === 0 && elapsed > 0) {
                console.log(`   ⏳ ${this.receivedMessages}/${expectedCount} confirmed (${elapsed}s)`);
            }
        }
    }

    showComparison() {
        console.log('\n📊 PERFORMANCE COMPARISON');
        console.log('=' .repeat(70));
        console.log('Test Type     | Messages | Time (ms) | Msg/s | Delivery Rate');
        console.log('-' .repeat(70));

        this.results.forEach(result => {
            const type = result.type.padEnd(12);
            const count = result.messageCount.toString().padEnd(8);
            const time = result.totalTime.toString().padEnd(9);
            const rate = result.messagesPerSecond.toString().padEnd(6);
            const delivery = result.deliveryRate + '%';

            console.log(`${type} | ${count} | ${time} | ${rate} | ${delivery}`);
        });

        console.log('=' .repeat(70));

        // Find best performance
        const bestMsgPerSec = Math.max(...this.results.map(r => r.messagesPerSecond));
        const bestDelivery = Math.max(...this.results.map(r => r.deliveryRate));

        console.log(`🏆 Best throughput: ${bestMsgPerSec} messages/second`);
        console.log(`🎯 Best delivery: ${bestDelivery}%`);

        this.cleanup();
        process.exit(0);
    }

    cleanup() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.close();
        }
    }
}

// Run the optimized test
if (require.main === module) {
    const tester = new OptimizedTester();
    tester.run().catch(console.error);
}

module.exports = OptimizedTester;