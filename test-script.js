#!/usr/bin/env node

/**
 * Test script for LiteMsg performance testing
 * Sends 1000 messages to Test channel, measures performance, then cleans up
 */

const WebSocket = require('ws');
const fetch = require('node-fetch');
const { performance } = require('perf_hooks');

// Configuration
const config = {
    wsUrl: process.env.WS_URL || 'ws://localhost:8223',
    httpUrl: process.env.HTTP_URL || 'http://localhost:8090',
    testChannelName: 'Test',
    messageCount: 1000,
    batchSize: 10, // Send messages in batches to avoid overwhelming the server
    batchDelay: 100 // Delay between batches in ms
};

// Test messages
const generateTestMessage = (index) => {
    return {
        content: `Test message #${index + 1} - Performance testing ${Date.now()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.`
    };
};

class PerformanceTester {
    constructor() {
        this.ws = null;
        this.channelId = null;
        this.sentMessages = [];
        this.receivedMessages = [];
        this.startTime = null;
        this.endTime = null;
    }

    async init() {
        console.log('🚀 Starting LiteMsg Performance Test');
        console.log(`📊 Target: ${config.messageCount} messages to channel "${config.testChannelName}"`);
        console.log(`🌐 WebSocket: ${config.wsUrl}`);
        console.log(`🔗 HTTP API: ${config.httpUrl}`);
        console.log('');

        // Connect to WebSocket
        await this.connectWebSocket();

        // Create test channel
        await this.createTestChannel();

        // Subscribe to channel
        await this.subscribeToChannel();

        console.log('✅ Setup complete, ready to start sending messages\n');
    }

    async connectWebSocket() {
        return new Promise((resolve, reject) => {
            console.log('🔌 Connecting to WebSocket...');

            this.ws = new WebSocket(config.wsUrl);

            this.ws.on('open', () => {
                console.log('✅ WebSocket connected');
                resolve();
            });

            this.ws.on('error', (error) => {
                console.error('❌ WebSocket error:', error);
                reject(error);
            });

            this.ws.on('message', (data) => {
                try {
                    const message = JSON.parse(data.toString());
                    this.handleMessage(message);
                } catch (error) {
                    console.error('❌ Failed to parse message:', error);
                }
            });
        });
    }

    async createTestChannel() {
        console.log('📝 Creating test channel...');

        try {
            const response = await fetch(`${config.httpUrl}/api/channels`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: config.testChannelName,
                    description: 'Performance testing channel - will be deleted after test',
                    persistMessages: true,
                    maxAge: 3600,
                    maxMsgs: 10000
                })
            });

            if (!response.ok) {
                throw new Error(`Failed to create channel: ${response.statusText}`);
            }

            const result = await response.json();
            this.channelId = result.data.id;
            console.log(`✅ Channel created: "${config.testChannelName}" (ID: ${this.channelId})`);

        } catch (error) {
            console.error('❌ Failed to create channel:', error);
            throw error;
        }
    }

    async subscribeToChannel() {
        console.log('👂 Subscribing to channel...');

        return new Promise((resolve) => {
            const subscribeMessage = {
                type: 'subscribe',
                channelId: this.channelId
            };

            this.ws.send(JSON.stringify(subscribeMessage));

            // Wait a bit for subscription to be confirmed
            setTimeout(() => {
                console.log('✅ Subscribed to channel');
                resolve();
            }, 1000);
        });
    }

    handleMessage(message) {
        if (message.type === 'message' && message.channelId === this.channelId) {
            this.receivedMessages.push({
                ...message,
                receivedAt: Date.now()
            });

            // Show progress for every 100 messages received
            if (this.receivedMessages.length % 100 === 0) {
                console.log(`📨 Received ${this.receivedMessages.length} messages`);
            }
        }
    }

    async sendMessages() {
        console.log('🚀 Starting message transmission...');
        console.log(`📊 Sending ${config.messageCount} messages in batches of ${config.batchSize}`);
        console.log('⏱️  Measuring performance...\n');

        this.startTime = performance.now();
        const sendStartTime = Date.now();

        // Send messages in batches
        for (let i = 0; i < config.messageCount; i += config.batchSize) {
            const batch = [];

            for (let j = 0; j < config.batchSize && (i + j) < config.messageCount; j++) {
                const message = generateTestMessage(i + j);
                const wsMessage = {
                    type: 'publish',
                    channelId: this.channelId,
                    data: message.content
                };

                batch.push({
                    index: i + j,
                    message: wsMessage,
                    sendTime: Date.now()
                });
            }

            // Send batch
            for (const item of batch) {
                this.ws.send(JSON.stringify(item.message));
                this.sentMessages.push(item);

                // Small delay between messages in the same batch
                await new Promise(resolve => setTimeout(resolve, 10));
            }

            // Progress update
            const progress = Math.min(i + config.batchSize, config.messageCount);
            console.log(`📤 Sent ${progress}/${config.messageCount} messages (${Math.round(progress / config.messageCount * 100)}%)`);

            // Delay between batches
            if (i + config.batchSize < config.messageCount) {
                await new Promise(resolve => setTimeout(resolve, config.batchDelay));
            }
        }

        const sendEndTime = Date.now();
        console.log(`\n✅ All ${config.messageCount} messages sent in ${sendEndTime - sendStartTime}ms`);
        console.log('⏳ Waiting for messages to be processed...');

        // Wait for all messages to be received
        await this.waitForMessages();

        this.endTime = performance.now();
    }

    async waitForMessages(timeout = 60000) {
        const startTime = Date.now();

        while (this.receivedMessages.length < this.messageCount && (Date.now() - startTime) < timeout) {
            await new Promise(resolve => setTimeout(resolve, 1000));

            // Show progress every 5 seconds
            const elapsed = Math.round((Date.now() - startTime) / 1000);
            if (elapsed % 5 === 0) {
                console.log(`⏳ Waiting... ${this.receivedMessages.length}/${this.messageCount} received (${elapsed}s elapsed)`);
            }
        }

        if (this.receivedMessages.length < this.messageCount) {
            console.warn(`⚠️  Timeout: Only received ${this.receivedMessages.length}/${this.messageCount} messages`);
        } else {
            console.log(`✅ All ${this.receivedMessages.length} messages received!`);
        }
    }

    calculatePerformance() {
        const totalTime = this.endTime - this.startTime;
        const messagesPerSecond = (this.messageCount / totalTime) * 1000;

        // Calculate latencies
        const latencies = this.receivedMessages.map(msg => {
            const sentMsg = this.sentMessages.find(sm => sm.index === msg.index);
            if (sentMsg) {
                return msg.receivedAt - sentMsg.sendTime;
            }
            return null;
        }).filter(lat => lat !== null);

        const avgLatency = latencies.reduce((sum, lat) => sum + lat, 0) / latencies.length;
        const minLatency = Math.min(...latencies);
        const maxLatency = Math.max(...latencies);

        return {
            totalTime: Math.round(totalTime),
            messagesPerSecond: Math.round(messagesPerSecond),
            avgLatency: Math.round(avgLatency),
            minLatency: Math.round(minLatency),
            maxLatency: Math.round(maxLatency),
            messagesReceived: this.receivedMessages.length,
            messagesSent: this.sentMessages.length,
            deliveryRate: Math.round((this.receivedMessages.length / this.sentMessages.length) * 100)
        };
    }

    printResults(performance) {
        console.log('\n📊 PERFORMANCE RESULTS 📊');
        console.log('=' .repeat(50));
        console.log(`⏱️  Total Time: ${performance.totalTime}ms`);
        console.log(`📈 Messages/Second: ${performance.messagesPerSecond}`);
        console.log(`📤 Messages Sent: ${performance.messagesSent}`);
        console.log(`📥 Messages Received: ${performance.messagesReceived}`);
        console.log(`✅ Delivery Rate: ${performance.deliveryRate}%`);
        console.log('');
        console.log('🚀 LATENCY STATISTICS 🚀');
        console.log('-' .repeat(30));
        console.log(`📊 Average Latency: ${performance.avgLatency}ms`);
        console.log(`⚡ Minimum Latency: ${performance.minLatency}ms`);
        console.log(`🐌 Maximum Latency: ${performance.maxLatency}ms`);
        console.log('=' .repeat(50));
    }

    async cleanup() {
        console.log('\n🧹 Cleaning up...');

        try {
            // Delete the test channel
            const response = await fetch(`${config.httpUrl}/api/channels/${this.channelId}`, {
                method: 'DELETE'
            });

            if (response.ok) {
                console.log('✅ Test channel deleted successfully');
            } else {
                console.warn(`⚠️  Failed to delete channel: ${response.statusText}`);
            }

        } catch (error) {
            console.error('❌ Failed to clean up:', error);
        }

        // Close WebSocket
        if (this.ws) {
            this.ws.close();
            console.log('✅ WebSocket connection closed');
        }
    }

    async run() {
        try {
            await this.init();
            await this.sendMessages();
            const performance = this.calculatePerformance();
            this.printResults(performance);
            await this.cleanup();

            console.log('\n🎉 Test completed successfully!');

        } catch (error) {
            console.error('❌ Test failed:', error);
            await this.cleanup();
            process.exit(1);
        }
    }
}

// Run the test
if (require.main === module) {
    const tester = new PerformanceTester();
    tester.run().catch(console.error);
}

module.exports = PerformanceTester;