const fetch = require('node-fetch');

async function testMessagePagination() {
    const baseUrl = 'http://localhost:8090';

    // 测试获取前10条消息
    console.log('Testing first 10 messages (offset=0, limit=10):');
    const response1 = await fetch(`${baseUrl}/api/channels/test-channel/messages/persisted?limit=10&offset=0`);
    if (response1.ok) {
        const messages1 = await response1.json();
        console.log(`Status: ${response1.status}, Count: ${messages1.length}`);
        if (messages1.length > 0) {
            console.log('First message timestamp:', messages1[0].Timestamp);
            console.log('Last message timestamp:', messages1[messages1.length - 1].Timestamp);
        }
    } else {
        console.error('Failed to fetch first batch:', response1.statusText);
        return;
    }

    console.log('\nTesting next 10 messages (offset=10, limit=10):');
    const response2 = await fetch(`${baseUrl}/api/channels/test-channel/messages/persisted?limit=10&offset=10`);
    if (response2.ok) {
        const messages2 = await response2.json();
        console.log(`Status: ${response2.status}, Count: ${messages2.length}`);
        if (messages2.length > 0) {
            console.log('First message timestamp:', messages2[0].Timestamp);
            console.log('Last message timestamp:', messages2[messages2.length - 1].Timestamp);
        }
    } else {
        console.error('Failed to fetch second batch:', response2.statusText);
    }
}

testMessagePagination().catch(console.error);