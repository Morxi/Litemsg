#!/usr/bin/env node

/**
 * Final Performance Test - Practical approach
 * Monitors LiteMsg performance without authentication requirements
 */

const https = require('https');
const http = require('http');
const WebSocket = require('ws');
const { performance } = require('perf_hooks');

const config = {
    wsUrl: 'ws://localhost:8223',
    httpUrl: 'http://localhost:8090',
    testChannelName: 'random',
    channelId: 'zklmuj1bk051tqj', // persistent random channel
    messageCount: 200, // Conservative test size
    batchSize: 5, // Small batches for reliability
    batchDelay: 200 // Longer delays
};

class FinalPerformanceTester {
    constructor() {
        this.ws = null;
        this.sentMessages = 0;
        this.receivedMessages = 0;
        this.startTime = null;
        this.endTime = null;
        this.testCompleted = false;
        this.initialMessageCount = 0;
        this.finalMessageCount = 0;
    }

    async run() {
        console.log('🚀 Final Performance Test - LiteMsg');
        console.log(`📊 Testing ${config.messageCount} messages on "${config.testChannelName}" channel`);
        console.log(`📝 Channel ID: ${config.channelId}`);
        console.log(`🔗 WebSocket: ${config.wsUrl}`);
        console.log(`💾 Method: NATS WebSocket with JetStream persistence\n`);

        try {
            await this.getChannelInfo();
            await this.connectAndSubscribe();
            await this.runTest();
            await this.verifyPersistence();
            this.showFinalResults();
        } catch (error) {
            console.error('❌ Test failed:', error.message);
            this.cleanup();
            process.exit(1);
        }
    }

    async getChannelInfo() {
        console.log('📋 Getting channel information...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            if (response.statusCode === 200) {
                const channels = JSON.parse(response.data);
                const testChannel = channels.find(c => c.id === config.channelId);
                if (testChannel) {
                    this.initialMessageCount = testChannel.message_count || 0;
                    console.log(`✅ Found channel "${testChannel.name}"`);
                    console.log(`📊 Initial message count: ${this.initialMessageCount}`);
                    console.log(`💾 Persistent: ${testChannel.persist_messages}`);
                } else {
                    throw new Error(`Channel ${config.channelId} not found`);
                }
            }
        } catch (error) {
            throw new Error(`Failed to get channel info: ${error.message}`);
        }
    }

    async connectAndSubscribe() {
        return new Promise((resolve, reject) => {
            console.log('🔌 Connecting to NATS WebSocket...');

            this.ws = new WebSocket(config.wsUrl);

            this.ws.on('open', () => {
                console.log('✅ WebSocket connected');

                // Wait for INFO and setup subscription
                setTimeout(() => {
                    const subscribeCmd = `SUB chat.${config.channelId}.> 1\r\n`;
                    this.ws.send(subscribeCmd);
                    console.log('📡 Subscribed to channel messages');

                    setTimeout(resolve, 1000);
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

    handleMessage(data) {
        if (data.startsWith('MSG') && data.includes('\n')) {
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

    async runTest() {
        console.log('📤 Starting performance test...');
        this.startTime = performance.now();

        // Send messages using proper NATS protocol
        for (let i = 0; i < config.messageCount; i += config.batchSize) {
            await this.sendNatsBatch(i);

            const progress = Math.min(i + config.batchSize, config.messageCount);
            if (progress % 50 === 0 || progress === config.messageCount) {
                console.log(`📤 Sent: ${progress}/${config.messageCount} (${Math.round(progress/config.messageCount*100)}%)`);
            }

            if (i + config.batchSize < config.messageCount) {
                await new Promise(resolve => setTimeout(resolve, config.batchDelay));
            }
        }

        console.log(`✅ All ${config.messageCount} messages sent`);

        // Wait for JetStream processing
        await new Promise(resolve => setTimeout(resolve, 10000));

        this.endTime = performance.now();
    }

    async sendNatsBatch(startIndex) {
        for (let i = 0; i < config.batchSize && (startIndex + i) < config.messageCount; i++) {
            const messageId = startIndex + i;

            const message = {
                id: `perf_test_${messageId}_${Date.now()}`,
                channel: config.channelId,
                nickname: 'Performance Test',
                content: `Performance test message #${messageId + 1} - ${new Date().toISOString()} - Test content for database write performance measurement`,
                timestamp: new Date().toISOString(),
                type: 'message',
                testRun: Date.now()
            };

            const messageStr = JSON.stringify(message);
            const pubCmd = `PUB chat.${config.channelId} ${messageStr.length}\r\n${messageStr}\r\n`;

            this.ws.send(pubCmd);
            this.sentMessages++;

            // Small delay between messages
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    }

    async verifyPersistence() {
        console.log('🔍 Verifying message persistence...');

        // Wait a bit for database to update
        await new Promise(resolve => setTimeout(resolve, 2000));

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            if (response.statusCode === 200) {
                const channels = JSON.parse(response.data);
                const testChannel = channels.find(c => c.id === config.channelId);
                if (testChannel) {
                    this.finalMessageCount = testChannel.message_count || 0;
                    console.log(`📊 Final message count: ${this.finalMessageCount}`);
                }
            }
        } catch (error) {
            console.warn('⚠️  Could not verify final message count:', error.message);
        }
    }

    makeHttpRequest(method, path) {
        return new Promise((resolve, reject) => {
            const url = new URL(`${config.httpUrl}${path}`);
            const options = {
                hostname: url.hostname,
                port: url.port || 80,
                path: url.pathname + url.search,
                method: method,
                headers: {
                    'User-Agent': 'LiteMsg-Performance-Test/1.0'
                }
            };

            const req = http.request(options, (res) => {
                let responseData = '';
                res.on('data', (chunk) => {
                    responseData += chunk;
                });
                res.on('end', () => {
                    resolve({
                        statusCode: res.statusCode,
                        data: responseData
                    });
                });
            });

            req.on('error', reject);
            req.end();
        });
    }

    showFinalResults() {
        const totalTime = this.endTime - this.startTime;
        const messagesPerSecond = (this.sentMessages / totalTime) * 1000;
        const persistedMessages = Math.max(0, this.finalMessageCount - this.initialMessageCount);

        console.log('\n📊 FINAL PERFORMANCE RESULTS');
        console.log('=' .repeat(60));
        console.log(`⏱️  Total Time: ${Math.round(totalTime)}ms`);
        console.log(`📤 Messages Sent: ${this.sentMessages}`);
        console.log(`📥 Messages Received: ${this.receivedMessages}`);
        console.log(`💾 Messages Persisted: ${persistedMessages}`);
        console.log(`📈 Send Rate: ${Math.round(messagesPerSecond)} msg/s`);

        // Persistence verification
        const persistenceRate = Math.round((persistedMessages / this.sentMessages) * 100);
        console.log(`✅ Persistence Rate: ${persistenceRate}%`);

        console.log('\n📋 Channel Statistics:');
        console.log(`   Before test: ${this.initialMessageCount} messages`);
        console.log(`   After test: ${this.finalMessageCount} messages`);
        console.log(`   Net increase: ${persistedMessages} messages`);

        console.log('\n🎯 PERFORMANCE ANALYSIS:');

        if (persistenceRate >= 95) {
            console.log('✅ Excellent persistence (>95%)');
        } else if (persistenceRate >= 80) {
            console.log('🟡 Good persistence (80-95%)');
        } else {
            console.log('❌ Poor persistence (<80%)');
        }

        if (messagesPerSecond >= 20) {
            console.log('✅ Good send rate (>20 msg/s)');
        } else if (messagesPerSecond >= 10) {
            console.log('🟡 Moderate send rate (10-20 msg/s)');
        } else {
            console.log('❌ Low send rate (<10 msg/s)');
        }

        console.log('\n💡 RECOMMENDATIONS:');
        if (persistenceRate < 100) {
            console.log('   • Consider increasing JetStream ack wait timeout');
            console.log('   • Check NATS server resources and disk space');
        }
        if (messagesPerSecond < 20) {
            console.log('   • Consider increasing batch sizes');
            console.log('   • Monitor NATS server CPU and memory usage');
        }

        console.log('=' .repeat(60));

        this.cleanup();
    }

    cleanup() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.close();
        }
    }
}

// Run the test
if (require.main === module) {
    const tester = new FinalPerformanceTester();
    tester.run().catch(console.error);
}

module.exports = FinalPerformanceTester;