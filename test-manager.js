#!/usr/bin/env node

/**
 * LiteMsg Test Manager
 * Complete workflow management for performance testing and cleanup
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

class TestManager {
    constructor() {
        this.testScripts = {
            performance: 'final-performance-test.js',
            cleanup: 'cleanup-test.js',
            directCleanup: 'direct-cleanup.js'
        };
    }

    async run() {
        console.log('🚀 LiteMsg Test Manager');
        console.log('=====================\n');

        this.showMenu();
    }

    showMenu() {
        console.log('📋 Available Actions:');
        console.log('');
        console.log('1. 🧪 Run Performance Test');
        console.log('2. 🧹 Clean Up Test Data');
        console.log('3. 📊 View Current Status');
        console.log('4. 🔧 Configure Test Settings');
        console.log('5. ❌ Exit');
        console.log('');

        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding('utf8');

        process.stdin.on('data', (key) => {
            if (key === '1') {
                this.runPerformanceTest();
            } else if (key === '2') {
                this.showCleanupOptions();
            } else if (key === '3') {
                this.showCurrentStatus();
            } else if (key === '4') {
                this.showConfiguration();
            } else if (key === '5' || key === '\u0003') {
                console.log('\n👋 Goodbye!');
                process.exit(0);
            } else {
                console.log('Invalid option. Please choose 1-5.');
                this.showMenu();
            }
        });
    }

    async runPerformanceTest() {
        console.log('\n🧪 Running Performance Test...\n');

        await this.runScript(this.testScripts.performance);

        console.log('\n✅ Performance test completed!');
        console.log('💡 Consider running cleanup afterwards to remove test data.');

        setTimeout(() => {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            console.log('\nPress any key to return to menu...');
            process.stdin.once('data', () => this.showMenu());
        }, 1000);
    }

    showCleanupOptions() {
        console.log('\n🧹 Cleanup Options:');
        console.log('');
        console.log('1. 🔄 Quick Cleanup (check status)');
        console.log('2. 🗑️  Direct Cleanup (attempt removal)');
        console.log('3. 📋 Manual Cleanup Instructions');
        console.log('4. 🔙 Back to Main Menu');
        console.log('');

        process.stdin.once('data', (key) => {
            if (key === '1') {
                this.runScript(this.testScripts.cleanup).then(() => this.showMenu());
            } else if (key === '2') {
                this.runScript(this.testScripts.directCleanup).then(() => this.showMenu());
            } else if (key === '3') {
                this.showManualInstructions();
            } else if (key === '4') {
                this.showMenu();
            } else {
                this.showCleanupOptions();
            }
        });
    }

    async showCurrentStatus() {
        console.log('\n📊 Current Server Status');
        console.log('=====================\n');

        try {
            // Check if server is running
            const http = require('http');
            const { exec } = require('child_process');

            const checkServer = () => {
                return new Promise((resolve) => {
                    http.get('http://localhost:8090/api/channels', (res) => {
                        let data = '';
                        res.on('data', chunk => data += chunk);
                        res.on('end', () => {
                            try {
                                const channels = JSON.parse(data);
                                resolve(channels);
                            } catch {
                                resolve([]);
                            }
                        });
                    }).on('error', () => resolve([]));
                });
            };

            const channels = await checkServer();

            if (channels.length > 0) {
                console.log('✅ Server is running\n');
                console.log('Channel Status:');
                console.log('-'.repeat(40));
                console.log('Name          | Messages | Type');
                console.log('-'.repeat(40));

                channels.forEach(channel => {
                    const name = (channel.name || '').substring(0, 13).padEnd(13);
                    const count = String(channel.message_count || 0).padEnd(8);
                    const type = channel.persist_messages ? 'Persist' : 'Temp';
                    console.log(`${name} | ${count} | ${type}`);
                });

                console.log('-'.repeat(40));

                // Check for potential test data
                const totalMessages = channels.reduce((sum, ch) => sum + (ch.message_count || 0), 0);
                if (totalMessages > 1000) {
                    console.log('\n⚠️  High message count detected!');
                    console.log('💡 Consider running cleanup to remove test data.');
                } else {
                    console.log('\n✅ Message counts look normal.');
                }
            } else {
                console.log('❌ Server is not running or not accessible');
                console.log('💡 Start the LiteMsg server before continuing.');
            }

        } catch (error) {
            console.log('❌ Could not check server status:', error.message);
        }

        setTimeout(() => {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            console.log('\nPress any key to return to menu...');
            process.stdin.once('data', () => this.showMenu());
        }, 2000);
    }

    showConfiguration() {
        console.log('\n🔧 Test Configuration');
        console.log('===================\n');

        console.log('Current Test Settings:');
        console.log('• WebSocket: ws://localhost:8223');
        console.log('• HTTP API: http://localhost:8090');
        console.log('• Test Channel: random (persistent)');
        console.log('• Message Count: 200');
        console.log('• Batch Size: 5');
        console.log('• Batch Delay: 200ms\n');

        console.log('📝 Available Scripts:');
        console.log('• final-performance-test.js - Main performance test');
        console.log('• cleanup-test.js - Status checking and cleanup');
        console.log('• direct-cleanup.js - Direct cleanup attempts');
        console.log('• nats-performance-test.js - NATS WebSocket test');
        console.log('• simple-api-test.js - HTTP API test\n');

        console.log('⚙️  To modify settings:');
        console.log('• Edit the config object in each script');
        console.log('• Change message count, batch size, or delays');
        console.log('• Modify test channel or server URLs\n');

        setTimeout(() => {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            console.log('Press any key to return to menu...');
            process.stdin.once('data', () => this.showMenu());
        }, 3000);
    }

    showManualInstructions() {
        console.log('\n📋 Manual Cleanup Instructions');
        console.log('===========================\n');

        console.log('Option 1: PocketBase Web Interface');
        console.log('1. Open: http://localhost:8090/_/');
        console.log('2. Login as admin');
        console.log('3. Navigate to Records → messages');
        console.log('4. Filter for test messages:');
        console.log('   • Search: "Performance test"');
        console.log('   • Filter: nickname="Performance Tester"');
        console.log('   • Filter: content contains "test_"');
        console.log('5. Select and delete messages\n');

        console.log('Option 2: Direct Database Access');
        console.log('1. Stop LiteMsg server');
        console.log('2. Access pb_data/messages.db');
        console.log('3. Use SQLite tools to delete test records');
        console.log('4. Restart server\n');

        console.log('Option 3: Reset Everything (⚠️  Extreme)');
        console.log('1. Stop server');
        console.log('2. Remove pb_data directory');
        console.log('3. Restart server (fresh start)\n');

        setTimeout(() => {
            process.stdin.setRawMode(true);
            process.stdin.resume();
            console.log('Press any key to return to menu...');
            process.stdin.once('data', () => this.showMenu());
        }, 5000);
    }

    runScript(scriptPath) {
        return new Promise((resolve, reject) => {
            console.log(`🔄 Running ${scriptPath}...`);

            const child = spawn('node', [scriptPath], {
                stdio: 'inherit',
                cwd: __dirname
            });

            child.on('close', (code) => {
                if (code === 0) {
                    console.log(`✅ ${scriptPath} completed successfully`);
                } else {
                    console.log(`⚠️  ${scriptPath} exited with code ${code}`);
                }
                resolve();
            });

            child.on('error', (error) => {
                console.error(`❌ Error running ${scriptPath}:`, error.message);
                reject(error);
            });
        });
    }
}

// Start the test manager
if (require.main === module) {
    const manager = new TestManager();
    manager.run().catch(console.error);
}

module.exports = TestManager;