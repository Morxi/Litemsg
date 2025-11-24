#!/usr/bin/env node

/**
 * HTTP API Performance Test for LiteMsg
 * Tests message sending through REST API instead of direct WebSocket
 * This will properly test database write performance
 */

const { performance } = require('perf_hooks');

// Import fetch dynamically for ESM module
let fetch;
(async () => {
    fetch = (await import('node-fetch')).default;
})();

const config = {
    httpUrl: 'http://localhost:8090',
    testChannelName: 'general',
    channelId: '25fokk9lurcnrhf', // general persistent channel
    messageCount: 1000,
    batchSize: 20,
    batchDelay: 100 // ms between batches
};

class ApiPerformanceTester {
    constructor() {
        this.sentMessages = 0;
        this.successfulSends = 0;
        this.failedSends = 0;
        this.startTime = null;
        this.endTime = null;
        this.responseTimes = [];
        this.errors = [];
    }

    async run() {
        console.log('🚀 HTTP API Performance Test - LiteMsg');
        console.log(`📊 Sending ${config.messageCount} messages to "${config.testChannelName}" channel`);
        console.log(`📝 Channel ID: ${config.channelId}`);
        console.log(`🔗 API URL: ${config.httpUrl}`);
        console.log(`💾 Testing database writes through HTTP API\n`);

        try {
            await this.testApiConnection();
            await this.runPerformanceTest();
            this.showResults();
        } catch (error) {
            console.error('❌ Test failed:', error.message);
            this.showErrors();
            process.exit(1);
        }
    }

    async testApiConnection() {
        console.log('🔍 Testing API connection...');

        try {
            const response = await fetch(`${config.httpUrl}/api/channels`);
            if (response.ok) {
                const channels = await response.json();
                const testChannel = channels.find(c => c.id === config.channelId);
                if (testChannel) {
                    console.log(`✅ API connection successful`);
                    console.log(`📋 Channel "${testChannel.name}" found (persist: ${testChannel.persist_messages})`);
                } else {
                    throw new Error(`Channel ${config.channelId} not found`);
                }
            } else {
                throw new Error(`API responded with ${response.status}`);
            }
        } catch (error) {
            throw new Error(`API connection failed: ${error.message}`);
        }
    }

    async runPerformanceTest() {
        console.log('📤 Starting API performance test...');
        this.startTime = performance.now();

        // Send messages in batches
        for (let i = 0; i < config.messageCount; i += config.batchSize) {
            await this.sendBatch(i);

            const progress = Math.min(i + config.batchSize, config.messageCount);
            if (progress % 100 === 0 || progress === config.messageCount) {
                console.log(`📤 Sent: ${progress}/${config.messageCount} (${Math.round(progress/config.messageCount*100)}%) - Success: ${this.successfulSends}, Failed: ${this.failedSends}`);
            }

            // Delay between batches to avoid overwhelming the server
            if (i + config.batchSize < config.messageCount) {
                await new Promise(resolve => setTimeout(resolve, config.batchDelay));
            }
        }

        this.endTime = performance.now();
        console.log(`\n✅ All ${config.messageCount} messages sent via HTTP API`);
    }

    async sendBatch(startIndex) {
        const promises = [];

        for (let i = 0; i < config.batchSize && (startIndex + i) < config.messageCount; i++) {
            const messageId = startIndex + i;

            // Create message payload
            const messageData = {
                channel_id: config.channelId,
                content: `Performance test message #${messageId + 1} - ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.`,
                nickname: `Performance Tester ${Math.floor(messageId/100)+1}`,
                message_type: 'text',
                // Add test metadata
                metadata: {
                    test_id: messageId,
                    test_run: Date.now(),
                    performance_test: true
                }
            };

            promises.push(this.sendMessage(messageData, messageId));
            this.sentMessages++;
        }

        await Promise.all(promises);
    }

    async sendMessage(messageData, messageId) {
        const requestStart = performance.now();

        try {
            const response = await fetch(`${config.httpUrl}/api/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(messageData)
            });

            const requestEnd = performance.now();
            const responseTime = requestEnd - requestStart;

            if (response.ok) {
                this.successfulSends++;
                this.responseTimes.push(responseTime);
            } else {
                this.failedSends++;
                const errorText = await response.text().catch(() => 'Unknown error');
                this.errors.push({
                    messageId,
                    status: response.status,
                    error: errorText,
                    responseTime
                });
            }
        } catch (error) {
            this.failedSends++;
            this.errors.push({
                messageId,
                error: error.message,
                networkError: true
            });
        }
    }

    showResults() {
        const totalTime = this.endTime - this.startTime;
        const messagesPerSecond = (this.successfulSends / totalTime) * 1000;
        const successRate = Math.round((this.successfulSends / this.sentMessages) * 100);

        // Calculate response time statistics
        if (this.responseTimes.length > 0) {
            this.responseTimes.sort((a, b) => a - b);
            const avgResponseTime = this.responseTimes.reduce((sum, time) => sum + time, 0) / this.responseTimes.length;
            const minResponseTime = this.responseTimes[0];
            const maxResponseTime = this.responseTimes[this.responseTimes.length - 1];
            const p95ResponseTime = this.responseTimes[Math.floor(this.responseTimes.length * 0.95)];

            this.responseTimeStats = {
                avg: Math.round(avgResponseTime),
                min: Math.round(minResponseTime),
                max: Math.round(maxResponseTime),
                p95: Math.round(p95ResponseTime)
            };
        }

        console.log('\n📊 HTTP API PERFORMANCE RESULTS');
        console.log('=' .repeat(60));
        console.log(`⏱️  Total Time: ${Math.round(totalTime)}ms`);
        console.log(`📤 Messages Sent: ${this.sentMessages}`);
        console.log(`✅ Successful: ${this.successfulSends}`);
        console.log(`❌ Failed: ${this.failedSends}`);
        console.log(`📈 Messages/Second: ${Math.round(messagesPerSecond)}`);
        console.log(`✅ Success Rate: ${successRate}%`);

        if (this.responseTimeStats) {
            console.log('\n🚀 RESPONSE TIME STATISTICS');
            console.log('-' .repeat(30));
            console.log(`📊 Average: ${this.responseTimeStats.avg}ms`);
            console.log(`⚡ Minimum: ${this.responseTimeStats.min}ms`);
            console.log(`🐌 Maximum: ${this.responseTimeStats.max}ms`);
            console.log(`📈 95th Percentile: ${this.responseTimeStats.p95}ms`);
        }

        console.log('\n💾 DATABASE WRITE PERFORMANCE');
        console.log('-' .repeat(30));
        console.log(`🗄️  Database writes: ${this.successfulSends}`);
        console.log(`📊 Write rate: ${Math.round(messagesPerSecond)} writes/sec`);

        if (this.errors.length > 0) {
            console.log(`\n⚠️  Error Summary:`);
            console.log(`   Network errors: ${this.errors.filter(e => e.networkError).length}`);
            console.log(`   HTTP errors: ${this.errors.filter(e => !e.networkError).length}`);
        }

        console.log('=' .repeat(60));

        // Performance assessment
        console.log('\n🎯 PERFORMANCE ASSESSMENT:');
        if (successRate >= 95) {
            console.log('✅ Excellent reliability (>95% success rate)');
        } else if (successRate >= 90) {
            console.log('🟡 Good reliability (90-95% success rate)');
        } else {
            console.log('❌ Poor reliability (<90% success rate)');
        }

        if (messagesPerSecond >= 50) {
            console.log('✅ High throughput (>50 msg/s)');
        } else if (messagesPerSecond >= 20) {
            console.log('🟡 Moderate throughput (20-50 msg/s)');
        } else {
            console.log('❌ Low throughput (<20 msg/s)');
        }

        this.showErrors();
    }

    showErrors() {
        if (this.errors.length === 0) return;

        console.log('\n❌ ERROR DETAILS (showing first 10):');
        this.errors.slice(0, 10).forEach((error, index) => {
            if (error.networkError) {
                console.log(`   ${index + 1}. Message ${error.messageId}: Network error - ${error.error}`);
            } else {
                console.log(`   ${index + 1}. Message ${error.messageId}: HTTP ${error.status} - ${error.error}`);
            }
        });

        if (this.errors.length > 10) {
            console.log(`   ... and ${this.errors.length - 10} more errors`);
        }
    }
}

// Run the test
if (require.main === module) {
    const tester = new ApiPerformanceTester();
    tester.run().catch(console.error);
}

module.exports = ApiPerformanceTester;