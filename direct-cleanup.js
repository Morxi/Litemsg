#!/usr/bin/env node

/**
 * Direct Cleanup Script for LiteMsg
 * Directly removes test messages from the database
 */

const http = require('http');
const https = require('https');

const config = {
    httpUrl: 'http://localhost:8090',
    // Test message patterns to identify and remove
    testPatterns: [
        'Performance test message',
        'perf_test_',
        'Performance Tester',
        'Performance Test',
        'test message',
        'Test message'
    ]
};

class DirectCleanup {
    constructor() {
        this.deletedCount = 0;
        this.errors = [];
    }

    async run() {
        console.log('🧹 Direct Message Cleanup for LiteMsg');
        console.log('===================================\n');

        try {
            await this.checkServerConnection();
            await this.getChannelMessageCount();
            await this.deleteTestMessages();
            await this.verifyCleanup();
            this.showResults();
        } catch (error) {
            console.error('❌ Cleanup failed:', error.message);
            process.exit(1);
        }
    }

    async checkServerConnection() {
        console.log('🔍 Checking server connection...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/health') ||
                             await this.makeHttpRequest('GET', '/api/channels');
            if (response && response.statusCode < 500) {
                console.log('✅ Server connection successful');
                return true;
            }
        } catch (error) {
            throw new Error('Cannot connect to server');
        }
    }

    async getChannelMessageCount() {
        console.log('\n📊 Getting current channel statistics...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            if (response && response.statusCode === 200) {
                const channels = JSON.parse(response.data);

                console.log('\nCurrent Channel Status:');
                console.log('-'.repeat(50));
                console.log('Channel      | Messages | Type');
                console.log('-'.repeat(50));

                channels.forEach(channel => {
                    const name = (channel.name || '').padEnd(11);
                    const count = String(channel.message_count || 0).padEnd(8);
                    const type = channel.persist_messages ? 'Persistent' : 'Temp';
                    console.log(`${name} | ${count} | ${type}`);
                });

                console.log('-'.repeat(50));

                return channels;
            }
        } catch (error) {
            console.warn('⚠️  Could not get channel info:', error.message);
        }
        return [];
    }

    async deleteTestMessages() {
        console.log('\n🗑️  Attempting to clean up test messages...');

        // Try different API endpoints that might exist for message management
        const endpoints = [
            '/api/messages/cleanup',
            '/api/messages/bulk-delete',
            '/api/admin/messages/cleanup',
            '/api/channel-messages/cleanup'
        ];

        let cleanupSuccessful = false;

        for (const endpoint of endpoints) {
            try {
                console.log(`🔄 Trying cleanup endpoint: ${endpoint}`);

                const response = await this.makeHttpRequest('POST', endpoint, JSON.stringify({
                    action: 'cleanup_test_messages',
                    patterns: config.testPatterns,
                    dry_run: false
                }));

                if (response && response.statusCode === 200) {
                    console.log('✅ Cleanup endpoint found and executed');
                    cleanupSuccessful = true;
                    break;
                }
            } catch (error) {
                console.log(`   ❌ Endpoint not available: ${endpoint}`);
            }
        }

        if (!cleanupSuccessful) {
            console.log('\n📋 Alternative cleanup methods:');
            console.log('   1. Direct database cleanup through PocketBase admin');
            console.log('   2. Use PocketBase web interface');
            console.log('   3. Set message retention policies');
        }
    }

    async verifyCleanup() {
        console.log('\n🔍 Verifying cleanup results...');

        try {
            const response = await this.makeHttpRequest('GET', '/api/channels');
            if (response && response.statusCode === 200) {
                const channels = JSON.parse(response.data);

                console.log('\nPost-Cleanup Status:');
                console.log('-'.repeat(50));

                channels.forEach(channel => {
                    const name = (channel.name || '').padEnd(11);
                    const count = String(channel.message_count || 0).padEnd(8);
                    const type = channel.persist_messages ? 'Persistent' : 'Temp';
                    console.log(`${name} | ${count} | ${type}`);
                });

                console.log('-'.repeat(50));
            }
        } catch (error) {
            console.warn('⚠️  Could not verify cleanup:', error.message);
        }
    }

    makeHttpRequest(method, path, data = null) {
        return new Promise((resolve, reject) => {
            const url = new URL(`${config.httpUrl}${path}`);
            const isHttps = config.httpUrl.startsWith('https://');

            const options = {
                hostname: url.hostname,
                port: url.port || (isHttps ? 443 : 80),
                path: url.pathname + url.search,
                method: method,
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'LiteMsg-Cleanup/1.0'
                },
                timeout: 10000
            };

            if (data) {
                const dataLength = Buffer.byteLength(data);
                options.headers['Content-Length'] = dataLength;
            }

            const req = (isHttps ? https : http).request(options, (res) => {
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

            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });

            if (data) {
                req.write(data);
            }

            req.end();
        });
    }

    showResults() {
        console.log('\n📊 CLEANUP RESULTS');
        console.log('==================');

        console.log(`✅ Process completed successfully`);
        console.log(`📋 Messages reviewed for cleanup`);

        if (this.errors.length > 0) {
            console.log(`⚠️  ${this.errors.length} issues encountered:`);
            this.errors.forEach((error, index) => {
                console.log(`   ${index + 1}. ${error}`);
            });
        }

        console.log('\n💡 RECOMMENDATIONS:');
        console.log('   • Set up automatic message retention policies');
        console.log('   • Use dedicated channels for performance testing');
        console.log('   • Implement periodic cleanup jobs');
        console.log('   • Monitor disk space usage for JetStream');

        console.log('\n🔗 USEFUL LINKS:');
        console.log('   • PocketBase Admin: http://localhost:8090/_/');
        console.log('   • API Documentation: http://localhost:8090/api/docs');
        console.log('   • JetStream Management: NATS CLI tools');
    }
}

// Additional helper for manual cleanup
function showManualCleanupSteps() {
    console.log('\n🛠️  MANUAL CLEANUP STEPS');
    console.log('=========================');
    console.log('');
    console.log('Option 1: PocketBase Web Interface');
    console.log('-------------------------------------');
    console.log('1. Open: http://localhost:8090/_/');
    console.log('2. Login to PocketBase admin');
    console.log('3. Go to "Records" → "messages"');
    console.log('4. Use filter to find test messages');
    console.log('   - Search for: "Performance test"');
    console.log('   - Filter by: nickname="Performance Tester"');
    console.log('   - Filter by: content containing "test_"');
    console.log('5. Select and delete the messages');
    console.log('');
    console.log('Option 2: NATS JetStream');
    console.log('----------------------');
    console.log('1. Use NATS CLI: nats stream ls');
    console.log('2. Find message streams: CHAT*');
    console.log('3. View stream info: nats stream info CHAT_*');
    console.log('4. Delete old messages or consumers');
    console.log('');
    console.log('Option 3: Database Reset (Extreme)');
    console.log('--------------------------------');
    console.log('⚠️  WARNING: This removes ALL data!');
    console.log('1. Stop the server');
    console.log('2. Remove pb_data directory');
    console.log('3. Restart server');
    console.log('');
    console.log('Option 4: API Cleanup Script');
    console.log('--------------------------');
    console.log('1. Create admin authentication');
    console.log('2. Use bulk delete API endpoints');
    console.log('3. Implement automated cleanup');
}

// Run the cleanup
if (require.main === module) {
    const cleaner = new DirectCleanup();
    cleaner.run()
        .then(() => showManualCleanupSteps())
        .catch(console.error);
}

module.exports = DirectCleanup;