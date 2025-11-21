#!/usr/bin/env python3
"""
Test script to verify DM conversation creation works after the muted field fix
"""
import requests
import json
import hashlib
import time
from nacl.signing import SigningKey
from nacl.encoding import RawEncoder, HexEncoder

def get_user_info(base_url, nickname):
    """Get user info by nickname"""
    try:
        response = requests.get(f"{base_url}/api/users?nickname={nickname}")
        if response.status_code == 200:
            users = response.json().get("users", [])
            if users:
                return users[0]
        return None
    except Exception as e:
        print(f"Error getting user info: {e}")
        return None

def create_conversation(base_url, creator_pubkey, creator_privkey, target_user_id, conversation_type="dm"):
    """Create a conversation between two users"""

    # Create the payload
    timestamp = int(time.time() * 1000)
    payload = {
        "type": conversation_type,
        "user_ids": [target_user_id]
    }

    if conversation_type == "group":
        payload["name"] = f"Test Group {timestamp}"
        payload["description"] = "Test group conversation"
        payload["max_members"] = 10

    # Create the message to sign
    message_str = f"{creator_pubkey}:{timestamp}:{json.dumps(payload, separators=(',', ':'))}"
    message_hash = hashlib.sha256(message_str.encode()).digest()

    # Sign the message
    signing_key = SigningKey(creator_privkey, encoder=RawEncoder)
    signature = signing_key.sign(message_hash, encoder=HexEncoder).signature.decode()

    # Create headers
    headers = {
        "X-Public-Key": creator_pubkey,
        "X-Timestamp": str(timestamp),
        "X-Signature": signature,
        "Content-Type": "application/json"
    }

    try:
        print(f"Creating {conversation_type} conversation...")
        print(f"Target user ID: {target_user_id}")
        print(f"Payload: {json.dumps(payload, indent=2)}")

        response = requests.post(
            f"{base_url}/api/conversations",
            headers=headers,
            json=payload
        )

        print(f"Response status: {response.status_code}")
        print(f"Response: {response.text}")

        if response.status_code in [200, 201]:
            return response.json()
        else:
            print(f"Error creating conversation: {response.status_code} - {response.text}")
            return None

    except Exception as e:
        print(f"Error creating conversation: {e}")
        return None

def main():
    base_url = "http://127.0.0.1:8090"

    # Get test users
    print("Getting test users...")
    user1 = get_user_info(base_url, "Neko1")
    user2 = get_user_info(base_url, "Neko2")

    if not user1 or not user2:
        print("Could not find both test users. Please create them first.")
        return

    print(f"User 1: {user1['nickname']} (ID: {user1['id']})")
    print(f"User 2: {user2['nickname']} (ID: {user2['id']})")

    # Generate test keys for user1 (creator)
    private_key = SigningKey.generate()
    creator_privkey = private_key.encode(encoder=RawEncoder).hex()
    creator_pubkey = private_key.verify_key.encode(encoder=HexEncoder).decode()

    print(f"Using creator pubkey: {creator_pubkey}")

    # Test DM conversation creation
    print("\n" + "="*50)
    print("TESTING DM CONVERSATION CREATION")
    print("="*50)

    dm_result = create_conversation(
        base_url,
        creator_pubkey,
        creator_privkey,
        user2['id'],
        "dm"
    )

    if dm_result:
        print("\n✅ DM conversation created successfully!")
        print(f"Conversation ID: {dm_result.get('id')}")
        print(f"Conversation name: {dm_result.get('name')}")
        print(f"Conversation type: {dm_result.get('type')}")
    else:
        print("\n❌ Failed to create DM conversation")

    # Test group conversation creation
    print("\n" + "="*50)
    print("TESTING GROUP CONVERSATION CREATION")
    print("="*50)

    group_result = create_conversation(
        base_url,
        creator_pubkey,
        creator_privkey,
        user2['id'],
        "group"
    )

    if group_result:
        print("\n✅ Group conversation created successfully!")
        print(f"Conversation ID: {group_result.get('id')}")
        print(f"Conversation name: {group_result.get('name')}")
        print(f"Conversation type: {group_result.get('type')}")
    else:
        print("\n❌ Failed to create group conversation")

if __name__ == "__main__":
    main()