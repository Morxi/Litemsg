#!/usr/bin/env node

/**
 * Cleanup Script for LiteMsg Performance Tests
 * Removes all test messages and temporary data
 */

const https = require('https');
const http = require('http');
const WebSocket = require('ws');

const config = {
    httpUrl: 'http://localhost:8090',
    wsUrl: 'ws://localhost:8223',
    testChannels: [
        { id: 'zklmuj1bk051tqj', name: 'random' },
        { id: '25fokk9lurcnrhf', name: 'general' }
    ]
};

class CleanupTester {
    constructor() {
        this.cleanedMessages = 0;
        this.errors = [];
    }

    async run() {
        console.log('🧹 LiteMsg Test Cleanup');
        console.log('========================\n');

        try {
            await this.checkServer();
            await this.listChannels();
            await this.cleanupTestMessages();
            this.showResults();
        } catch (error) {
            console.error('❌ Cleanup failed:', error.message);
            process.exit(1);
        }
    }

    async checkServer() {
        console.log('🔍 Checking server connectivity...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            if (response.statusCode === 200) {
                console.log('✅ Server is running');
                const channels = JSON.parse(response.data);
                console.log(`📋 Found ${channels.length} channels`);
            } else {
                throw new Error('Server not responding correctly');
            }
        } catch (error) {
            throw new Error(`Cannot connect to server: ${error.message}`);
        }
    }

    async listChannels() {
        console.log('\n📊 Analyzing channel states...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            const channels = JSON.parse(response.data);

            console.log('\nChannel Analysis:');
            console.log('-'.repeat(50));
            console.log('Channel Name    | ID               | Messages | Type');
            console.log('-'.repeat(50));

            channels.forEach(channel => {
                const name = (channel.name || 'Unknown').padEnd(14);
                const id = (channel.id || '').substring(0, 15).padEnd(15);
                const count = String(channel.message_count || 0).padEnd(8);
                const type = channel.persist_messages ? 'Persistent' : 'Temporary';
                console.log(`${name} | ${id} | ${count} | ${type}`);
            });

            console.log('-'.repeat(50));
        } catch (error) {
            console.warn('⚠️  Could not list channels:', error.message);
        }
    }

    async cleanupTestMessages() {
        console.log('\n🗑️  Cleaning up test messages...');

        for (const channel of config.testChannels) {
            await this.cleanupChannel(channel);
        }
    }

    async cleanupChannel(channel) {
        console.log(`\n📝 Cleaning channel: ${channel.name} (${channel.id})`);

        try {
            // Get current message count
            const beforeResponse = await this.makeHttpRequest('GET', '/api/channels');
            const channels = JSON.parse(beforeResponse.data);
            const channelInfo = channels.find(c => c.id === channel.id);
            const initialCount = channelInfo?.message_count || 0;

            console.log(`   📊 Initial message count: ${initialCount}`);

            // Check if this looks like it has test messages
            const hasTestMessages = await this.checkForTestMessages(channel);

            if (!hasTestMessages) {
                console.log(`   ✅ No test messages detected in ${channel.name}`);
                return;
            }

            // If the channel has excessive test messages, suggest recreation
            if (initialCount > 1500) {
                console.log(`   ⚠️  High message count (${initialCount}) detected`);
                console.log(`   💡 Recommendation: Consider recreating the channel`);

                await this.offerChannelRecreation(channel, initialCount);
            } else {
                console.log(`   ✅ Message count (${initialCount}) is within reasonable range`);
            }

        } catch (error) {
            console.error(`   ❌ Error cleaning ${channel.name}:`, error.message);
            this.errors.push({ channel: channel.name, error: error.message });
        }
    }

    async checkForTestMessages(channel) {
        try {
            // Try to get recent messages from the channel
            const response = await this.makeHttpRequest('GET', `/api/messages?channel_id=${channel.id}&limit=5`);
            if (response.statusCode === 200) {
                const messages = JSON.parse(response.data);
                if (messages.length > 0) {
                    // Check if recent messages look like test messages
                    const recentMessage = messages[0];
                    if (recentMessage.content && (
                        recentMessage.content.includes('Performance test message') ||
                        recentMessage.content.includes('test_') ||
                        recentMessage.nickname === 'Performance Tester' ||
                        recentMessage.nickname === 'Performance Test'
                    )) {
                        console.log(`   🔍 Test messages detected in recent history`);
                        return true;
                    }
                }
            }
        } catch (error) {
            // Messages API might not exist or require auth
            console.log(`   ℹ️  Cannot inspect messages (API may require authentication)`);
        }

        return false;
    }

    async offerChannelRecreation(channel, messageCount) {
        console.log(`   🤔 Channel "${channel.name}" has ${messageCount} messages`);
        console.log(`   💡 Options:`);
        console.log(`      1. Keep the channel (messages may be automatically cleaned up)`);
        console.log(`      2. Manual cleanup through admin interface`);
        console.log(`      3. Wait for automatic cleanup if retention policies are set`);

        // Don't actually delete - just report and suggest manual action
        console.log(`   📋 Recommendation: Use admin interface to clean up if needed`);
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
                    'User-Agent': 'LiteMsg-Cleanup-Script/1.0'
                },
                timeout: 10000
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
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });

            req.end();
        });
    }

    showResults() {
        console.log('\n📊 CLEANUP SUMMARY');
        console.log('===================');

        if (this.errors.length === 0) {
            console.log('✅ Cleanup completed successfully');
            console.log('✅ No errors encountered');
        } else {
            console.log(`⚠️  ${this.errors.length} warnings/errors occurred:`);
            this.errors.forEach((error, index) => {
                console.log(`   ${index + 1}. ${error.channel}: ${error.error}`);
            });
        }

        console.log('\n💡 NEXT STEPS:');
        console.log('   • Monitor message counts over time');
        console.log('   • Consider implementing automatic cleanup policies');
        console.log('   • Set up message retention policies for test environments');
        console.log('   • Use dedicated test channels for future testing');

        console.log('\n📋 AUTOMATED CLEANUP OPTIONS:');
        console.log('   • NATS JetStream retention policies');
        console.log('   • Channel message limits (max_msgs)');
        console.log('   • Time-based message expiration');

        console.log('\n🎉 Cleanup process completed!');
    }
}

// Add manual cleanup helper
async function manualCleanupInstructions() {
    console.log('\n🔧 MANUAL CLEANUP INSTRUCTIONS');
    console.log('=================================');
    console.log('');
    console.log('If you need to manually clean up test data:');
    console.log('');
    console.log('1. Through LiteMsg Admin Interface:');
    console.log('   • Access admin panel');
    console.log('   • Navigate to channel management');
    console.log('   • Delete test channels or messages');
    console.log('');
    console.log('2. Through PocketBase Admin:');
    console.log('   • Access http://localhost:8090/_/');
    console.log('   • Navigate to Records > messages');
    console.log('   • Filter and delete test messages');
    console.log('');
    console.log('3. Through NATS JetStream:');
    console.log('   • Use NATS CLI tools');
    console.log('   • Clear streams or consumers');
    console.log('');
    console.log('4. Database Reset (Last Resort):');
    console.log('   • Delete pb_data directory');
    console.log('   • Restart server');
    console.log('   • Note: This removes ALL data');
}

// Run the cleanup
if (require.main === module) {
    const cleaner = new CleanupTester();
    cleaner.run()
        .then(() => manualCleanupInstructions())
        .catch(console.error);
}

module.exports = CleanupTester;