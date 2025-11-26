#!/usr/bin/env node

/**
 * Simple HTTP API Performance Test using Node.js built-in modules
 */

const https = require('https');
const http = require('http');
const { performance } = require('perf_hooks');

const config = {
    httpUrl: 'http://localhost:8090',
    testChannelName: 'general',
    channelId: '25fokk9lurcnrhf', // general persistent channel
    messageCount: 1000,
    batchSize: 20,
    batchDelay: 100 // ms between batches
};

class SimpleApiTester {
    constructor() {
        this.sentMessages = 0;
        this.successfulSends = 0;
        this.failedSends = 0;
        this.startTime = null;
        this.endTime = null;
        this.responseTimes = [];
        this.isHttps = config.httpUrl.startsWith('https://');
        this.baseUrl = config.httpUrl.replace(/^https?:\/\//, '');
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
            process.exit(1);
        }
    }

    async testApiConnection() {
        console.log('🔍 Testing API connection...');

        try {
            const response = await this.makeRequest('GET', '/api/channels');
            if (response.statusCode === 200) {
                const data = JSON.parse(response.data);
                const testChannel = data.find(c => c.id === config.channelId);
                if (testChannel) {
                    console.log(`✅ API connection successful`);
                    console.log(`📋 Channel "${testChannel.name}" found (persist: ${testChannel.persist_messages})`);
                } else {
                    throw new Error(`Channel ${config.channelId} not found`);
                }
            } else {
                throw new Error(`API responded with ${response.statusCode}`);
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
                content: `Performance test message #${messageId + 1} - ${new Date().toISOString()} - Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.`,
                nickname: `Performance Tester ${Math.floor(messageId/100)+1}`,
                message_type: 'text'
            };

            promises.push(this.sendMessage(messageData, messageId));
            this.sentMessages++;
        }

        await Promise.all(promises);
    }

    async sendMessage(messageData, messageId) {
        const requestStart = performance.now();

        try {
            const response = await this.makeRequest('POST', '/api/messages', JSON.stringify(messageData));
            const requestEnd = performance.now();
            const responseTime = requestEnd - requestStart;

            if (response.statusCode >= 200 && response.statusCode < 300) {
                this.successfulSends++;
                this.responseTimes.push(responseTime);
            } else {
                this.failedSends++;
            }
        } catch (error) {
            this.failedSends++;
        }
    }

    makeRequest(method, path, data = null) {
        return new Promise((resolve, reject) => {
            const url = new URL(`${config.httpUrl}${path}`);
            const options = {
                hostname: url.hostname,
                port: url.port || (this.isHttps ? 443 : 80),
                path: url.pathname + url.search,
                method: method,
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'LiteMsg-Performance-Test/1.0'
                }
            };

            if (data) {
                const dataLength = Buffer.byteLength(data);
                options.headers['Content-Length'] = dataLength;
            }

            const req = this.isHttps ? https.request(options) : http.request(options);

            req.on('response', (res) => {
                let responseData = '';
                res.on('data', (chunk) => {
                    responseData += chunk;
                });
                res.on('end', () => {
                    resolve({
                        statusCode: res.statusCode,
                        headers: res.headers,
                        data: responseData
                    });
                });
            });

            req.on('error', (error) => {
                reject(error);
            });

            if (data) {
                req.write(data);
            }

            req.end();
        });
    }

    showResults() {
        const totalTime = this.endTime - this.startTime;
        const messagesPerSecond = (this.successfulSends / totalTime) * 1000;
        const successRate = Math.round((this.successfulSends / this.sentMessages) * 100);

        // Calculate response time statistics
        let responseTimeStats = null;
        if (this.responseTimes.length > 0) {
            this.responseTimes.sort((a, b) => a - b);
            const avgResponseTime = this.responseTimes.reduce((sum, time) => sum + time, 0) / this.responseTimes.length;
            const minResponseTime = this.responseTimes[0];
            const maxResponseTime = this.responseTimes[this.responseTimes.length - 1];
            const p95ResponseTime = this.responseTimes[Math.floor(this.responseTimes.length * 0.95)];

            responseTimeStats = {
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

        if (responseTimeStats) {
            console.log('\n🚀 RESPONSE TIME STATISTICS');
            console.log('-' .repeat(30));
            console.log(`📊 Average: ${responseTimeStats.avg}ms`);
            console.log(`⚡ Minimum: ${responseTimeStats.min}ms`);
            console.log(`🐌 Maximum: ${responseTimeStats.max}ms`);
            console.log(`📈 95th Percentile: ${responseTimeStats.p95}ms`);
        }

        console.log('\n💾 DATABASE WRITE PERFORMANCE');
        console.log('-' .repeat(30));
        console.log(`🗄️  Database writes: ${this.successfulSends}`);
        console.log(`📊 Write rate: ${Math.round(messagesPerSecond)} writes/sec`);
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
    }
}

// Run the test
if (require.main === module) {
    const tester = new SimpleApiTester();
    tester.run().catch(console.error);
}

module.exports = SimpleApiTester;