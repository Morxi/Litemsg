import { useCallback, useEffect, useState } from "react";
import { logger } from "@/lib/logger";
import { getChannelType, getUnifiedChannelInfo } from "@/lib/api";
import { useDashboardStore } from "@/store/dashboardStore";
import type { ChannelType } from "@/components/dashboard/ChatArea";
import type { ExplicitChannelType } from "@/hooks/useChannelInfo";

interface ChannelTypeInfo {
  uiType: ChannelType;
  apiType: ExplicitChannelType | 'special';
  isLoading: boolean;
  error: string | null;
}

interface UseChannelTypeInfoProps {
  selectedChannel: string | null;
  isAuthenticated: boolean;
}

/**
 * Hook to get channel type information from backend API
 * Replaces frontend inference logic with explicit backend API calls
 */
export function useChannelTypeInfo({
  selectedChannel,
  isAuthenticated
}: UseChannelTypeInfoProps): ChannelTypeInfo {
  const [info, setInfo] = useState<ChannelTypeInfo>({
    uiType: 'public',
    apiType: 'channel',
    isLoading: false,
    error: null,
  });

  const determineChannelTypes = useCallback((apiType: string, subType: string): {
    uiType: ChannelType;
    apiType: ExplicitChannelType | 'special';
  } => {
    // Handle special channels
    if (selectedChannel === 'saved-messages') {
      return { uiType: 'saved-messages', apiType: 'special' };
    }
    if (selectedChannel === 'discover') {
      return { uiType: 'discover', apiType: 'special' };
    }

    // API type mapping - prioritize sub_type for DM detection
    let apiTypeEnum: ExplicitChannelType | 'special';
    if (subType === 'private_message' || subType === 'dm') {
      // This is a DM/conversation, regardless of what the base type says
      apiTypeEnum = 'conversation';
    } else if (apiType === 'conversation') {
      apiTypeEnum = 'conversation';
    } else {
      apiTypeEnum = 'channel';
    }

    // UI type mapping based on sub_type
    let uiType: ChannelType = 'public';
    switch (subType) {
      case 'public':
        uiType = 'public';
        break;
      case 'private':
      case 'owner':
        uiType = 'private';
        break;
      case 'private_message':
      case 'dm':
        uiType = 'dm';
        break;
      case 'group':
        uiType = 'group';
        break;
      default:
        uiType = 'public';
    }

    return { uiType, apiType: apiTypeEnum };
  }, [selectedChannel]);

  const fetchChannelType = useCallback(async (channelId: string) => {
    // First check the cache for known channel types
    const channelTypeCache = useDashboardStore.getState().channelTypeCache;
    if (channelTypeCache.has(channelId)) {
      const cachedType = channelTypeCache.get(channelId)!;
      logger.log(`[useChannelTypeInfo] Using cached type for ${channelId}:`, cachedType);
      setInfo({
        uiType: cachedType.uiType,
        apiType: cachedType.apiType,
        isLoading: false,
        error: null,
      });
      return;
    }

    if (!channelId || !isAuthenticated) {
      setInfo({
        uiType: channelId === 'saved-messages' ? 'saved-messages' :
               channelId === 'discover' ? 'discover' : 'public',
        apiType: 'special',
        isLoading: false,
        error: null,
      });
      return;
    }

    // Skip API calls for special channels
    if (channelId === 'saved-messages' || channelId === 'discover') {
      const types = determineChannelTypes('special', channelId);
      setInfo({
        uiType: types.uiType,
        apiType: types.apiType,
        isLoading: false,
        error: null,
      });
      return;
    }

    setInfo(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      logger.log(`[useChannelTypeInfo] Fetching type for channel: ${channelId}`);

      // Use the lightweight channel-type endpoint for just type info
      const typeInfo = await getChannelType(channelId);
      const types = determineChannelTypes(typeInfo.type, typeInfo.sub_type);

      logger.log(`[useChannelTypeInfo] Channel ${channelId} type:`, {
        apiType: typeInfo.type,
        subType: typeInfo.sub_type,
        finalApiType: types.apiType,
        finalUiType: types.uiType
      });

      setInfo({
        uiType: types.uiType,
        apiType: types.apiType,
        isLoading: false,
        error: null,
      });

    } catch (err) {
      logger.error(`[useChannelTypeInfo] Failed to get channel type for ${channelId}:`, err);
      setInfo({
        uiType: 'public',
        apiType: 'channel',
        isLoading: false,
        error: err instanceof Error ? err.message : 'Failed to get channel type',
      });
    }
  }, [isAuthenticated, determineChannelTypes]);

  useEffect(() => {
    if (selectedChannel) {
      fetchChannelType(selectedChannel);
    } else {
      setInfo({
        uiType: 'public',
        apiType: 'channel',
        isLoading: false,
        error: null,
      });
    }
  }, [selectedChannel, fetchChannelType]);

  return info;
}