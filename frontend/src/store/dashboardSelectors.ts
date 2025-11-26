import { useDashboardStore } from './dashboardStore';

// UI State selectors - for layout, dialogs, and visual states
export const useUIState = () => {
  const isSettingsOpen = useDashboardStore(state => state.isSettingsOpen);
  const setIsSettingsOpen = useDashboardStore(state => state.setIsSettingsOpen);
  const isExportKeyOpen = useDashboardStore(state => state.isExportKeyOpen);
  const setIsExportKeyOpen = useDashboardStore(state => state.setIsExportKeyOpen);
  const showPrivateKey = useDashboardStore(state => state.showPrivateKey);
  const setShowPrivateKey = useDashboardStore(state => state.setShowPrivateKey);
  const copySuccess = useDashboardStore(state => state.copySuccess);
  const setCopySuccess = useDashboardStore(state => state.setCopySuccess);
  const mobileMenuOpen = useDashboardStore(state => state.mobileMenuOpen);
  const setMobileMenuOpen = useDashboardStore(state => state.setMobileMenuOpen);
  const contextMenu = useDashboardStore(state => state.contextMenu);
  const setContextMenu = useDashboardStore(state => state.setContextMenu);
  const messageContextMenu = useDashboardStore(state => state.messageContextMenu);
  const setMessageContextMenu = useDashboardStore(state => state.setMessageContextMenu);
  const showServerStats = useDashboardStore(state => state.showServerStats);
  const setShowServerStats = useDashboardStore(state => state.setShowServerStats);

  return {
    isSettingsOpen,
    setIsSettingsOpen,
    isExportKeyOpen,
    setIsExportKeyOpen,
    showPrivateKey,
    setShowPrivateKey,
    copySuccess,
    setCopySuccess,
    mobileMenuOpen,
    setMobileMenuOpen,
    contextMenu,
    setContextMenu,
    messageContextMenu,
    setMessageContextMenu,
    showServerStats,
    setShowServerStats,
  };
};

// Message input state selector - for chat input functionality
export const useMessageInput = () => {
  const messageInput = useDashboardStore(state => state.messageInput);
  const setMessageInput = useDashboardStore(state => state.setMessageInput);
  return {
    messageInput,
    setMessageInput,
  };
};

// Auto-switch settings selector - for notification behavior
export const useAutoSwitchSettings = () => {
  const autoSwitchOnNewMessage = useDashboardStore(state => state.autoSwitchOnNewMessage);
  const toggleAutoSwitch = useDashboardStore(state => state.toggleAutoSwitch);
  return {
    autoSwitchOnNewMessage,
    toggleAutoSwitch,
  };
};

// Channel management selectors - for channel operations
export const useChannelManagement = () => {
  const selectedChannel = useDashboardStore(state => state.selectedChannel);
  const setSelectedChannel = useDashboardStore(state => state.setSelectedChannel);
  const channelDialogOpen = useDashboardStore(state => state.channelDialogOpen);
  const setChannelDialogOpen = useDashboardStore(state => state.setChannelDialogOpen);
  const editChannelDialogOpen = useDashboardStore(state => state.editChannelDialogOpen);
  const setEditChannelDialogOpen = useDashboardStore(state => state.setEditChannelDialogOpen);
  const deleteChannelDialogOpen = useDashboardStore(state => state.deleteChannelDialogOpen);
  const setDeleteChannelDialogOpen = useDashboardStore(state => state.setDeleteChannelDialogOpen);
  const channelToDelete = useDashboardStore(state => state.channelToDelete);
  const setChannelToDelete = useDashboardStore(state => state.setChannelToDelete);
  const leaveChannelDialogOpen = useDashboardStore(state => state.leaveChannelDialogOpen);
  const setLeaveChannelDialogOpen = useDashboardStore(state => state.setLeaveChannelDialogOpen);
  const channelToLeave = useDashboardStore(state => state.channelToLeave);
  const setChannelToLeave = useDashboardStore(state => state.setChannelToLeave);
  const errorMessage = useDashboardStore(state => state.errorMessage);
  const setErrorMessage = useDashboardStore(state => state.setErrorMessage);

  return {
    selectedChannel,
    setSelectedChannel,
    channelDialogOpen,
    setChannelDialogOpen,
    editChannelDialogOpen,
    setEditChannelDialogOpen,
    deleteChannelDialogOpen,
    setDeleteChannelDialogOpen,
    channelToDelete,
    setChannelToDelete,
    leaveChannelDialogOpen,
    setLeaveChannelDialogOpen,
    channelToLeave,
    setChannelToLeave,
    errorMessage,
    setErrorMessage,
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
  const localChannels = useDashboardStore(state => state.localChannels);
  const setLocalChannels = useDashboardStore(state => state.setLocalChannels);
  const userChannels = useDashboardStore(state => state.userChannels);
  const setUserChannels = useDashboardStore(state => state.setUserChannels);
  const isLoadingUserChannels = useDashboardStore(state => state.isLoadingUserChannels);
  const setIsLoadingUserChannels = useDashboardStore(state => state.setIsLoadingUserChannels);
  const enableUserSorting = useDashboardStore(state => state.enableUserSorting);
  const setEnableUserSorting = useDashboardStore(state => state.setEnableUserSorting);
  const userMetadataMap = useDashboardStore(state => state.userMetadataMap);
  const setUserMetadataMap = useDashboardStore(state => state.setUserMetadataMap);

  return {
    localChannels,
    setLocalChannels,
    userChannels,
    setUserChannels,
    isLoadingUserChannels,
    setIsLoadingUserChannels,
    enableUserSorting,
    setEnableUserSorting,
    userMetadataMap,
    setUserMetadataMap,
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