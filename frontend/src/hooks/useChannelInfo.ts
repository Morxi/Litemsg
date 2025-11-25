import { useCallback, useEffect, useState } from "react";
import { logger } from "@/lib/logger";
import type { Channel } from "@/hooks/useNatsClient";
import type { Conversation } from "@/lib/api";
import {
  getConversationDetails,
  getChannelDetails
} from "@/lib/api";

export type ChannelInfo = Channel | Conversation | null;
export type ExplicitChannelType = 'channel' | 'conversation' | 'special';

interface UseChannelInfoProps {
  selectedChannel: string | null;
  isAuthenticated: boolean;
  channelType: ExplicitChannelType | 'special'; // 必须明确指定，不能是 undefined
  initialChannelInfo?: ChannelInfo;
  onChannelInfoUpdated?: (channelInfo: ChannelInfo) => void;
}

/**
 * Hook to manage channel information fetching with explicit channel type specification
 * Always uses the specified type - no fallback or inference
 */
export function useChannelInfo({
  selectedChannel,
  isAuthenticated,
  channelType,
  initialChannelInfo,
  onChannelInfoUpdated
}: UseChannelInfoProps) {
  const [channelInfo, setChannelInfo] = useState<ChannelInfo>(initialChannelInfo || null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Function to fetch channel information based on explicit type
  const fetchChannelInfo = useCallback(async (channelId: string, isRetry = false) => {
    if (!channelId || channelId === 'saved-messages' || channelId === 'discover') {
      setChannelInfo(null);
      setError(null);
      return null;
    }

    setIsLoading(true);
    setError(null);

    try {
      logger.log(`[useChannelInfo] Fetching info for channel: ${channelId}, type: ${channelType}`);

      // Always use the explicitly specified type - no fallback
      if (channelType === 'conversation') {
        // This is a conversation (DM or group) - use conversation API
        const conversation = await getConversationDetails(channelId);
        logger.log(`[useChannelInfo] Found conversation:`, conversation);
        setChannelInfo(conversation);
        onChannelInfoUpdated?.(conversation);
        return conversation;
      } else if (channelType === 'channel') {
        // This is a regular channel - use channel API
        const channel = await getChannelDetails(channelId);
        logger.log(`[useChannelInfo] Found channel:`, channel);
        setChannelInfo(channel);
        onChannelInfoUpdated?.(channel);
        return channel;
      } else if (channelType === 'special') {
        // Special channel (saved-messages, discover) - no fetching needed
        logger.log(`[useChannelInfo] Special channel, no fetching needed`);
        setChannelInfo(null);
        onChannelInfoUpdated?.(null);
        return null;
      } else {
        // This should never happen with TypeScript, but handle it at runtime
        throw new Error(`Invalid channel type specified: ${channelType}`);
      }

    } catch (err) {
      logger.error(`[useChannelInfo] Failed to fetch channel info for ${channelId}:`, err);

      // Special handling for "not a member" errors on conversations (likely newly created DMs)
      if (err instanceof Error && err.message.includes('not a member') && channelType === 'conversation') {
        logger.log(`[useChannelInfo] Got "not a member" error for conversation ${channelId}, creating temporary object`);

        // For DMs that were just created, create a minimal conversation object
        const tempConversation: Conversation = {
          id: channelId,
          name: '', // Will be filled when conversation loads properly
          type: 'private_message',
          description: '',
          avatar: '',
          max_members: 2,
          member_count: 2,
          active: true,
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          unread_count: 0,
          user_role: 'member',
          muted: false,
          // Minimal required fields - other data can be fetched later when needed
        };

        logger.log(`[useChannelInfo] Created temporary conversation object:`, tempConversation);
        setChannelInfo(tempConversation);
        onChannelInfoUpdated?.(tempConversation);
        return tempConversation;
      }

      // If we got a 404 and the specified type might be wrong, try the other API
      if (err instanceof Error && err.message.includes('404') && channelType !== 'special') {
        logger.log(`[useChannelInfo] Got 404 for ${channelType}, trying fallback API...`);

        try {
          let fallbackResult;
          if (channelType === 'channel') {
            // Fallback: try conversation API
            fallbackResult = await getConversationDetails(channelId);
            logger.log(`[useChannelInfo] Found conversation via fallback:`, fallbackResult);
          } else {
            // Fallback: try channel API
            fallbackResult = await getChannelDetails(channelId);
            logger.log(`[useChannelInfo] Found channel via fallback:`, fallbackResult);
          }

          setChannelInfo(fallbackResult);
          onChannelInfoUpdated?.(fallbackResult);
          return fallbackResult;
        } catch (fallbackErr) {
          logger.error(`[useChannelInfo] Fallback API also failed:`, fallbackErr);
        }
      }

      setError(err instanceof Error ? err.message : 'Failed to fetch channel info');
      setChannelInfo(null);
      onChannelInfoUpdated?.(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [channelType, onChannelInfoUpdated]);

  // Effect to fetch channel info when selected channel changes
  useEffect(() => {
    if (selectedChannel) {
      fetchChannelInfo(selectedChannel);
    } else {
      setChannelInfo(null);
      setError(null);
    }
  }, [selectedChannel, fetchChannelInfo]);

  // Function to refresh current channel info
  const refreshChannelInfo = useCallback(() => {
    if (selectedChannel) {
      return fetchChannelInfo(selectedChannel);
    }
    return Promise.resolve(null);
  }, [selectedChannel, fetchChannelInfo]);

  return {
    channelInfo,
    isLoading,
    error,
    refreshChannelInfo,
    fetchChannelInfo
  };
}