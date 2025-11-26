import { useDashboardStore } from './dashboardStore';

// UI State selectors - for layout, dialogs, and visual states
export const useUIState = () => {
  const store = useDashboardStore();
  return {
    isSettingsOpen: store.isSettingsOpen,
    setIsSettingsOpen: store.setIsSettingsOpen,
    isExportKeyOpen: store.isExportKeyOpen,
    setIsExportKeyOpen: store.setIsExportKeyOpen,
    showPrivateKey: store.showPrivateKey,
    setShowPrivateKey: store.setShowPrivateKey,
    copySuccess: store.copySuccess,
    setCopySuccess: store.setCopySuccess,
    mobileMenuOpen: store.mobileMenuOpen,
    setMobileMenuOpen: store.setMobileMenuOpen,
    contextMenu: store.contextMenu,
    setContextMenu: store.setContextMenu,
    messageContextMenu: store.messageContextMenu,
    setMessageContextMenu: store.setMessageContextMenu,
    showServerStats: store.showServerStats,
    setShowServerStats: store.setShowServerStats,
  };
};

// Message input state selector - for chat input functionality
export const useMessageInput = () => {
  const store = useDashboardStore();
  return {
    messageInput: store.messageInput,
    setMessageInput: store.setMessageInput,
  };
};

// Auto-switch settings selector - for notification behavior
export const useAutoSwitchSettings = () => {
  const store = useDashboardStore();
  return {
    autoSwitchOnNewMessage: store.autoSwitchOnNewMessage,
    toggleAutoSwitch: store.toggleAutoSwitch,
  };
};

// Channel management selectors - for channel operations
export const useChannelManagement = () => {
  const store = useDashboardStore();
  return {
    selectedChannel: store.selectedChannel,
    setSelectedChannel: store.setSelectedChannel,
    channelDialogOpen: store.channelDialogOpen,
    setChannelDialogOpen: store.setChannelDialogOpen,
    editChannelDialogOpen: store.editChannelDialogOpen,
    setEditChannelDialogOpen: store.setEditChannelDialogOpen,
    deleteChannelDialogOpen: store.deleteChannelDialogOpen,
    setDeleteChannelDialogOpen: store.setDeleteChannelDialogOpen,
    channelToDelete: store.channelToDelete,
    setChannelToDelete: store.setChannelToDelete,
    leaveChannelDialogOpen: store.leaveChannelDialogOpen,
    setLeaveChannelDialogOpen: store.setLeaveChannelDialogOpen,
    channelToLeave: store.channelToLeave,
    setChannelToLeave: store.setChannelToLeave,
    errorMessage: store.errorMessage,
    setErrorMessage: store.setErrorMessage,
  };
};

// Channel creation form selector - for new channel form state
export const useChannelCreationForm = () => {
  const store = useDashboardStore();
  return {
    newChannelName: store.newChannelName,
    setNewChannelName: store.setNewChannelName,
    newChannelDescription: store.newChannelDescription,
    setNewChannelDescription: store.setNewChannelDescription,
    persistMessages: store.persistMessages,
    setPersistMessages: store.setPersistMessages,
    maxAge: store.maxAge,
    setMaxAge: store.setMaxAge,
    maxMsgs: store.maxMsgs,
    setMaxMsgs: store.setMaxMsgs,
  };
};

// Channel edit form selector - for channel editing state
export const useChannelEditForm = () => {
  const store = useDashboardStore();
  return {
    editChannelId: store.editChannelId,
    setEditChannelId: store.setEditChannelId,
    editChannelDescription: store.editChannelDescription,
    setEditChannelDescription: store.setEditChannelDescription,
    editPersistMessages: store.editPersistMessages,
    setEditPersistMessages: store.setEditPersistMessages,
  };
};

// Unread counts and timestamp selector - for message notifications
export const useUnreadState = () => {
  const store = useDashboardStore();
  return {
    unreadCounts: store.unreadCounts,
    setUnreadCounts: store.setUnreadCounts,
    setLastReadTimestamp: store.setLastReadTimestamp,
  };
};

// User metadata and channels selector - for user data
export const useUserChannels = () => {
  const store = useDashboardStore();
  return {
    localChannels: store.localChannels,
    setLocalChannels: store.setLocalChannels,
    userChannels: store.userChannels,
    setUserChannels: store.setUserChannels,
    isLoadingUserChannels: store.isLoadingUserChannels,
    setIsLoadingUserChannels: store.setIsLoadingUserChannels,
    enableUserSorting: store.enableUserSorting,
    setEnableUserSorting: store.setEnableUserSorting,
    userMetadataMap: store.userMetadataMap,
    setUserMetadataMap: store.setUserMetadataMap,
  };
};

// Bot management selector - for bot operations
export const useBotManagement = () => {
  const store = useDashboardStore();
  return {
    botDialogOpen: store.botDialogOpen,
    setBotDialogOpen: store.setBotDialogOpen,
    createBotDialogOpen: store.createBotDialogOpen,
    setCreateBotDialogOpen: store.setCreateBotDialogOpen,
    botManageChannel: store.botManageChannel,
    setBotManageChannel: store.setBotManageChannel,
    bots: store.bots,
    setBots: store.setBots,
    newBotName: store.newBotName,
    setNewBotName: store.setNewBotName,
    newBotDescription: store.newBotDescription,
    setNewBotDescription: store.setNewBotDescription,
    botError: store.botError,
    setBotError: store.setBotError,
  };
};

// File upload state selector - for file operations
export const useFileUpload = () => {
  const store = useDashboardStore();
  return {
    uploadingFiles: store.uploadingFiles,
    setUploadingFiles: store.setUploadingFiles,
  };
};

// Message editing selector - for message editing operations
export const useMessageEditing = () => {
  const store = useDashboardStore();
  return {
    editMessageDialogOpen: store.editMessageDialogOpen,
    setEditMessageDialogOpen: store.setEditMessageDialogOpen,
    editingMessage: store.editingMessage,
    setEditingMessage: store.setEditingMessage,
    editMessageContent: store.editMessageContent,
    setEditMessageContent: store.setEditMessageContent,
  };
};

// Member management selector - for channel member operations
export const useMemberManagement = () => {
  const store = useDashboardStore();
  return {
    memberDialogOpen: store.memberDialogOpen,
    setMemberDialogOpen: store.setMemberDialogOpen,
    manageMemberChannel: store.manageMemberChannel,
    setManageMemberChannel: store.setManageMemberChannel,
  };
};