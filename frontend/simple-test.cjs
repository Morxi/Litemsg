const crypto = require('crypto');
const ed25519 = require('ed25519');

// Configuration
const API_URL = 'http://localhost:5173/api/channel-messages';
const API_PATH = '/api/channel-messages';
const CHANNEL_ID = '9tn6nme04tw8jld'; // General channel ID from database
const MESSAGE_COUNT = 200000;

// Ed25519 key pair for signing (generate once)
let PRIVATE_KEY = null;
let PUBLIC_KEY = null;

// Global sequence counter for message content
let SEQUENCE_COUNTER = 1;

// Generate Ed25519 key pair
function generateKeyPair() {
    // Generate 32-byte seed
    const seed = crypto.randomBytes(32);

    // Use ed25519 library to create key pair
    const keyPair = ed25519.MakeKeypair(seed);

    return {
        privateKey: keyPair.privateKey.toString('hex'),
        publicKey: keyPair.publicKey.toString('hex')
    };
}

// Sign a message using proper Ed25519
function signMessage(message, privateKeyHex) {
    const privateKey = Buffer.from(privateKeyHex, 'hex');
    const messageBytes = Buffer.from(message, 'utf8');

    // Use ed25519 library to sign
    const signature = ed25519.Sign(messageBytes, privateKey);

    return signature.toString('hex');
}

// Utility functions
function generateMessageContent() {
    const now = new Date();
    const timestamp = now.toISOString(); // ISO 8601 format: 2025-11-26T02:23:45.678Z
    const sequence = SEQUENCE_COUNTER++;
    return `${timestamp}#${sequence}`;
}

function generateUUID() {
    return crypto.randomUUID();
}

function generateTimestamp() {
    return Math.floor(Date.now() / 1000);
}

function getPublicKeyString() {
    if (!PUBLIC_KEY) {
        const keyPair = generateKeyPair();
        PRIVATE_KEY = keyPair.privateKey;
        PUBLIC_KEY = keyPair.publicKey;
        console.log('Generated new key pair:');
        console.log('Public Key:', PUBLIC_KEY);
        console.log('Private Key:', PRIVATE_KEY);
    }
    return PUBLIC_KEY;
}

function getPrivateKeyString() {
    if (!PRIVATE_KEY) {
        getPublicKeyString(); // This will generate both keys
    }
    return PRIVATE_KEY;
}

// Function to send a single message
async function sendMessage(messageData) {
    try {
        // Get keys for signing
        const privateKey = getPrivateKeyString();
        const publicKey = getPublicKeyString();

        // Create complete message data with proper fields
        const completeMessageData = {
            ...messageData,
            message_pubkey: publicKey,
            message_signature: signMessage(
                `${messageData.content}|${messageData.message_id}|${messageData.timestamp}`,
                privateKey
            )
        };

        // Prepare body string for signing
        const bodyString = JSON.stringify(completeMessageData);
        const timestamp = Math.floor(Date.now() / 1000).toString();

        // Construct message to sign: METHOD|FULL_PATH|BODY|TIMESTAMP
        const messageToSign = `POST|${API_PATH}|${bodyString}|${timestamp}`;

        // Sign the request
        const requestSignature = signMessage(messageToSign, privateKey);

        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'LiteMsg Test Script',
                'X-Pubkey': publicKey,
                'X-Signature': requestSignature,
                'X-Timestamp': timestamp
            },
            body: bodyString
        });

        if (!response.ok) {
            console.error(`Failed to send message: ${response.status} ${response.statusText}`);
            return false;
        }

        if (messageData.id % 1000 === 0) {
            console.log(`Sent message ${messageData.id}/${MESSAGE_COUNT}`);
        }

        return true;
    } catch (error) {
        console.error(`Error sending message ${messageData.id}:`, error.message);
        return false;
    }
}

// Function to send a single message with detailed logging
async function sendMessageWithDebug(messageData) {
    console.log('\n=== Debug Information ===');
    console.log('API URL:', API_URL);
    console.log('API Path:', API_PATH);
    console.log('Original message data:', JSON.stringify(messageData, null, 2));

    // Get keys for signing
    const privateKey = getPrivateKeyString();
    const publicKey = getPublicKeyString();

    // Create complete message data with proper fields
    const completeMessageData = {
        ...messageData,
        message_pubkey: publicKey,
        message_signature: signMessage(
            `${messageData.content}|${messageData.message_id}|${messageData.timestamp}`,
            privateKey
        )
    };

    console.log('Complete message data:', JSON.stringify(completeMessageData, null, 2));

    // Prepare body string for signing
    const bodyString = JSON.stringify(completeMessageData);
    const timestamp = Math.floor(Date.now() / 1000).toString();

    // Construct message to sign: METHOD|FULL_PATH|BODY|TIMESTAMP
    const messageToSign = `POST|${API_PATH}|${bodyString}|${timestamp}`;

    console.log('Message for request signing:', messageToSign);
    console.log('Private Key:', privateKey);
    console.log('Public Key:', publicKey);
    console.log('Timestamp:', timestamp);

    // Sign the request
    const signature = signMessage(messageToSign, privateKey);
    console.log('Generated request signature:', signature);

    const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'LiteMsg Test Script',
        'X-Pubkey': publicKey,
        'X-Signature': signature,
        'X-Timestamp': timestamp
    };
    console.log('Headers:', JSON.stringify(headers, null, 2));

    try {
        console.log('\n=== Sending Request ===');
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: headers,
            body: bodyString
        });

        console.log('\n=== Response Received ===');
        console.log('Status:', response.status);
        console.log('Status Text:', response.statusText);
        console.log('Headers:', Object.fromEntries(response.headers.entries()));

        const responseText = await response.text();
        console.log('Response Body:', responseText);

        if (!response.ok) {
            console.error(`Failed to send message: ${response.status} ${response.statusText}`);
            return false;
        }

        console.log('\n✅ Message sent successfully!');
        return true;
    } catch (error) {
        console.error('\n❌ Error sending message:');
        console.error('Error type:', error.constructor.name);
        console.error('Error message:', error.message);
        console.error('Stack trace:', error.stack);
        return false;
    }
}

// Test function to send just one message first
async function testSingleMessage() {
    console.log('=== Testing Single Message ===');

    const messageData = {
        channel: CHANNEL_ID,
        content: generateMessageContent(),
        message_id: generateUUID(),
        timestamp: generateTimestamp(),
        message_pubkey: '', // Will be filled in sendMessageWithDebug
        message_signature: '', // Will be filled in sendMessageWithDebug
        message_type: 'text',
        id: 1
    };

    const success = await sendMessageWithDebug(messageData);

    if (success) {
        console.log('\n✅ Single message test successful! Ready to send more messages.');
        return true;
    } else {
        console.log('\n❌ Single message test failed. Please check the server and configuration.');
        return false;
    }
}

// Main test function
async function sendMessagesTest() {
    console.log(`Starting to send ${MESSAGE_COUNT} messages to channel: ${CHANNEL_ID}`);

    // First test with a single message
    const singleTestSuccess = await testSingleMessage();
    if (!singleTestSuccess) {
        console.log('Stopping test due to single message failure.');
        return;
    }

    // Ask user if they want to continue with all messages
    console.log('\nPress Ctrl+C to stop, or wait 3 seconds to continue with all messages...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    console.log('\n=== Starting Full Test ===');
    console.log('Press Ctrl+C to stop the test\n');

    const startTime = Date.now();
    let successCount = 0;
    let failureCount = 0;

    // Send messages in batches to avoid overwhelming the server
    const BATCH_SIZE = 10;
    const BATCH_DELAY = 100; // ms between batches

    for (let i = 0; i < MESSAGE_COUNT; i += BATCH_SIZE) {
        const batch = [];

        // Create a batch of messages
        for (let j = 0; j < BATCH_SIZE && (i + j) < MESSAGE_COUNT; j++) {
            const messageData = {
                channel: CHANNEL_ID,
                content: generateMessageContent(),
                message_id: generateUUID(),
                timestamp: generateTimestamp(),
                message_pubkey: '', // Will be filled in sendMessage function
                message_signature: '', // Will be filled in sendMessage function
                message_type: 'text',
                id: i + j + 1 // Add sequential ID for tracking
            };
            batch.push(messageData);
        }

        // Send batch messages concurrently
        const promises = batch.map(message => sendMessage(message));
        const results = await Promise.allSettled(promises);

        // Count successes and failures
        results.forEach(result => {
            if (result.status === 'fulfilled' && result.value) {
                successCount++;
            } else {
                failureCount++;
            }
        });

        // Progress report every 10000 messages
        if ((i + BATCH_SIZE) % 10000 === 0 || (i + BATCH_SIZE) >= MESSAGE_COUNT) {
            const elapsed = Date.now() - startTime;
            const rate = Math.round((successCount / elapsed) * 1000);
            console.log(`Progress: ${Math.min(i + BATCH_SIZE, MESSAGE_COUNT)}/${MESSAGE_COUNT} | Success: ${successCount} | Failed: ${failureCount} | Rate: ${rate} msg/s`);
        }

        // Add delay between batches to prevent server overload
        if (i + BATCH_SIZE < MESSAGE_COUNT) {
            await new Promise(resolve => setTimeout(resolve, BATCH_DELAY));
        }
    }

    const totalTime = (Date.now() - startTime) / 1000;
    console.log('\n=== Test Summary ===');
    console.log(`Total messages: ${MESSAGE_COUNT}`);
    console.log(`Successful: ${successCount}`);
    console.log(`Failed: ${failureCount}`);
    console.log(`Total time: ${totalTime.toFixed(2)} seconds`);
    console.log(`Average rate: ${Math.round(successCount / totalTime)} messages/second`);
}

// Handle Ctrl+C gracefully
process.on('SIGINT', () => {
    console.log('\n\nTest interrupted by user');
    process.exit(0);
});

// Run the test
if (require.main === module) {
    sendMessagesTest().catch(console.error);
}

module.exports = { sendMessagesTest, sendMessage };