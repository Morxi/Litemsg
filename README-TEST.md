# LiteMsg Performance Testing Scripts

These scripts help you test the performance of your LiteMsg instance by sending a large number of messages and measuring various metrics.

## Quick Start

### Prerequisites
- Node.js installed
- LiteMsg server running (default: localhost:8787)

### Installation
```bash
# Install required dependencies
npm install node-fetch

# Or using yarn
yarn add node-fetch
```

## Available Test Scripts

### 1. Quick Test (Recommended for initial testing)
```bash
node quick-test.js
```

**Features:**
- Sends 1000 messages to "Test" channel
- Measures basic performance metrics
- Automatically cleans up after test
- Lightweight and fast

**Customization:**
```bash
# Custom server URL
WS_URL=ws://localhost:8787 HTTP_URL=http://localhost:8787 node quick-test.js

# Modify message count in quick-test.js
```

### 2. Full Performance Test (Detailed analysis)
```bash
node test-script.js
```

**Features:**
- Comprehensive performance testing
- Detailed latency statistics
- Batch processing with configurable rates
- Advanced metrics collection
- Automatic cleanup

**Customization:**
```bash
# Custom configuration
WS_URL=ws://your-server:8787 \
HTTP_URL=http://your-server:8787 \
node test-script.js

# Or modify the config object in test-script.js
```

## Metrics Measured

### Basic Metrics (Quick Test)
- **Total Time**: Overall time to complete the test
- **Messages Sent**: Number of messages transmitted
- **Messages Received**: Number of messages successfully received
- **Messages/Second**: Throughput calculation
- **Success Rate**: Delivery success percentage

### Advanced Metrics (Full Test)
- **Latency Statistics**: Min, Max, Average message latency
- **Delivery Rate**: Message delivery reliability
- **Batch Performance**: Processing efficiency
- **Real-time Monitoring**: Progress updates during test

## Example Output

### Quick Test Output
```
🚀 Quick Performance Test - LiteMsg
📊 Sending 1000 messages to "Test" channel

📝 Creating test channel...
✅ Channel created (ID: abc123)
🔌 WebSocket connected
📤 Sending messages...
📤 Sent: 100/1000 (10%)
📤 Sent: 200/1000 (20%)
...
📨 Received: 100/1000
📨 Received: 200/1000

📊 QUICK TEST RESULTS
==============================
⏱️  Total Time: 15234ms
📤 Messages Sent: 1000
📥 Messages Received: 998
📈 Messages/Second: 65
✅ Success Rate: 99%

🧹 Cleaning up...
✅ Test channel deleted
🎉 Test completed!
```

### Full Test Output
```
📊 PERFORMANCE RESULTS 📊
==================================================
⏱️  Total Time: 15234ms
📈 Messages/Second: 65
📤 Messages Sent: 1000
📥 Messages Received: 998
✅ Delivery Rate: 99%

🚀 LATENCY STATISTICS 🚀
------------------------------
📊 Average Latency: 145ms
⚡ Minimum Latency: 23ms
🐌 Maximum Latency: 512ms
==================================================
```

## Configuration Options

### Environment Variables
- `WS_URL`: WebSocket server URL (default: ws://localhost:8787)
- `HTTP_URL`: HTTP API server URL (default: http://localhost:8787)

### Script Configuration
Modify the `config` object in either script:

```javascript
const config = {
    wsUrl: 'ws://localhost:8787',
    httpUrl: 'http://localhost:8787',
    testChannelName: 'Test',
    messageCount: 1000,        // Number of messages to send
    batchSize: 10,            // Messages per batch (full test only)
    batchDelay: 100           // Delay between batches (full test only)
};
```

## Test Message Content

The scripts send realistic test messages with:
- Sequential numbering
- Timestamps
- Lorem ipsum text content
- Approximately 200-300 characters per message

## Safety Features

### Automatic Cleanup
- Test channel is automatically deleted after testing
- WebSocket connections are properly closed
- No leftover data on the server

### Error Handling
- Connection timeout handling
- Graceful failure on server issues
- Cleanup on script interruption

### Progress Monitoring
- Real-time progress updates
- Message send/receive tracking
- Performance statistics during test

## Troubleshooting

### Common Issues

**Connection Failed**
```bash
# Check if server is running
curl http://localhost:8787/health

# Or verify WebSocket connection
wscat -c ws://localhost:8787
```

**Messages Not Received**
- Check channel subscription
- Verify NATS connection
- Check server logs

**Channel Creation Failed**
- Verify API endpoint is accessible
- Check authentication requirements
- Verify server permissions

### Performance Tuning

**For High-Volume Testing:**
```javascript
// Increase batch size and reduce delays
batchSize: 50,
batchDelay: 10,
messageCount: 10000
```

**For Latency Testing:**
```javascript
// Smaller batches for more accurate timing
batchSize: 1,
batchDelay: 100,
messageCount: 100
```

## Contributing

To enhance these test scripts:
1. Add new metrics collection
2. Implement different test scenarios
3. Add performance regression testing
4. Create automated CI/CD integration

## License

These test scripts are part of the LiteMsg project and follow the same license terms.