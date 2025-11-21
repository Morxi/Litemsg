#!/usr/bin/env python3
import requests
import json
import time
import sqlite3
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ed25519
from cryptography.hazmat.primitives import serialization
import base64

# 获取用户信息
def get_user_info():
    conn = sqlite3.connect('pb_data/data.db')
    cursor = conn.cursor()
    cursor.execute('SELECT u.id, u.pubkey, u.nickname FROM chat_users u LIMIT 1')
    user = cursor.fetchone()
    conn.close()
    return user

# 获取DM频道信息
def get_dm_channel():
    conn = sqlite3.connect('pb_data/data.db')
    cursor = conn.cursor()
    cursor.execute('SELECT c.id, c.name FROM channels c WHERE c.type = "dm" LIMIT 1')
    channel = cursor.fetchone()
    conn.close()
    return channel

# 生成HTTP请求签名
def sign_request(method, path, body, timestamp, private_key):
    message = f"{method}|{path}|{body}|{timestamp}"
    message_bytes = message.encode('utf-8')
    signature = private_key.sign(message_bytes)
    return signature.hex()

def main():
    print("Testing DM message sending...")

    # 获取用户和频道信息
    user = get_user_info()
    if not user:
        print("No user found!")
        return

    user_id, pubkey, nickname = user
    print(f"User: {nickname} ({user_id})")

    channel = get_dm_channel()
    if not channel:
        print("No DM channel found!")
        return

    channel_id, channel_name = channel
    print(f"Channel: {channel_name} ({channel_id})")

    # 由于无法获取用户的真实私钥，我们先简化测试，使用现有的用户pubkey创建测试私钥
    # 注意：这会导致签名不匹配，但可以帮助我们测试其他部分
    print("Warning: Creating test key pair - this will fail signature verification but helps test flow")

    # 从用户的pubkey生成对应的private key (仅用于测试)
    try:
        pubkey_bytes = bytes.fromhex(pubkey)
        if len(pubkey_bytes) == 32:
            # 创建一个测试用的私钥 (这不是用户的真实私钥)
            private_key = ed25519.Ed25519PrivateKey.generate()
            print("Note: Using generated test private key - auth will fail")
        else:
            private_key = ed25519.Ed25519PrivateKey.generate()
    except:
        private_key = ed25519.Ed25519PrivateKey.generate()

    print(f"Using user's pubkey from DB for auth: {pubkey[:32]}...")

    # 构建消息数据
    message_data = {
        "channel": channel_id,  # 使用频道ID
        "content": "Test DM message for debugging",
        "message_id": f"test_msg_{int(time.time() * 1000)}",
        "timestamp": int(time.time()),
        "message_pubkey": public_key_hex,
        "message_signature": ""  # 消息内容签名，不是HTTP请求签名
    }

    # 生成消息内容的签名
    message_str = json.dumps(message_data, separators=(',', ':'), sort_keys=True)
    message_bytes = message_str.encode('utf-8')
    message_signature = private_key.sign(message_bytes)
    message_data["message_signature"] = base64.b64encode(message_signature).decode('utf-8')

    print(f"Message data: {json.dumps(message_data, indent=2)}")

    # 为HTTP请求生成签名
    timestamp = int(time.time())
    request_body = json.dumps(message_data, separators=(',', ':'))
    request_signature = sign_request("POST", "/api/messages", request_body, str(timestamp), private_key)

    # 发送消息
    try:
        response = requests.post(
            'http://127.0.0.1:8090/api/messages',
            json=message_data,
            headers={
                'Content-Type': 'application/json',
                'X-Pubkey': pubkey,  # 使用数据库中用户的pubkey
                'X-Signature': request_signature,
                'X-Timestamp': str(timestamp),
                'X-Nickname': nickname,
                'X-Site-Host': 'test.local'
            }
        )

        print(f"Response status: {response.status_code}")
        print(f"Response text: {response.text}")

        if response.status_code == 200:
            print("✅ Message sent successfully!")
        else:
            print(f"❌ Failed to send message: {response.status_code}")

    except Exception as e:
        print(f"❌ Error sending message: {e}")

if __name__ == "__main__":
    main()