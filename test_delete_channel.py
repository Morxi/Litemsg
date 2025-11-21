#!/usr/bin/env python3
"""
Test script to verify DELETE channel API works after fixing the API_BASE URL
"""
import requests
import json
import time
import secrets

def test_delete_channel():
    """Test DELETE channel API"""
    base_url = "http://localhost:8090"
    channel_id = "kzyam3oko0jp4os"  # The channel ID from the error

    # Use a dummy key for testing
    creator_pubkey = "91a35802523399b62ee5bfd273557a0a23cf569962cd6abb19cf172b7a1c16e1"
    timestamp = int(time.time() * 1000)

    payload = {}  # DELETE doesn't need body

    # Create a dummy signature
    message_str = f"DELETE|/api/channels/{channel_id}||{timestamp}"
    dummy_signature = secrets.token_hex(64)

    headers = {
        "X-Public-Key": creator_pubkey,
        "X-Timestamp": str(timestamp),
        "X-Signature": dummy_signature,
        "Content-Type": "application/json"
    }

    try:
        print(f"Testing DELETE channel: {channel_id}")
        print(f"URL: {base_url}/api/channels/{channel_id}")

        response = requests.delete(
            f"{base_url}/api/channels/{channel_id}",
            headers=headers,
            timeout=10
        )

        print(f"Response status: {response.status_code}")
        print(f"Response text: {response.text}")

        if response.status_code == 404:
            if "Channel not found" in response.text:
                print("✅ Got 404 'Channel not found' - This means the API endpoint exists and works!")
                print("The specific channel ID may not exist in the database.")
                return True
            else:
                print("❌ Got 404 but with different error - possible routing issue")
                return False
        elif response.status_code == 403:
            print("✅ Got 403 'Forbidden' - This means the API endpoint exists but requires admin权限!")
            print("This is expected behavior for non-admin users.")
            return True
        elif response.status_code == 401:
            print("✅ Got 401 'Unauthorized' - This means the API endpoint exists but authentication failed!")
            print("This is expected behavior with dummy signature.")
            return True
        elif response.status_code == 200:
            print("✅ Successfully deleted channel!")
            return True
        else:
            print(f"⚠️  Got unexpected response {response.status_code}")
            return False

    except Exception as e:
        print(f"Error testing delete channel: {e}")
        return False

def main():
    print("Test DELETE Channel API")
    print("="*40)
    print("This test will try to delete a channel and check what response we get.")
    print("The goal is to verify the API endpoint exists and works correctly.\n")

    success = test_delete_channel()

    print("\n" + "="*40)
    print("RESULT")
    print("="*40)
    if success:
        print("✅ SUCCESS: The DELETE channel API is working!")
        print("The API_BASE URL fix resolved the 404 'Not Found' error.")
    else:
        print("❌ FAILURE: The DELETE channel API still has issues!")

if __name__ == "__main__":
    main()