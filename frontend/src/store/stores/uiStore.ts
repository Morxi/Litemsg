import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

// UI 状态域 - 只负责 UI 相关的状态管理
interface UIState {
  // Dialog 状态
  dialogs: {
    settings: boolean;
    exportKey: boolean;
    channelCreate: boolean;
    channelEdit: boolean;
    channelDelete: boolean;
    channelLeave: boolean;
    memberManage: boolean;
    botManage: boolean;
    botCreate: boolean;
    messageEdit: boolean;
  };

  // 布局状态
  layout: {
    mobileMenuOpen: boolean;
    showServerStats: boolean;
    showPrivateKey: boolean;
  };

  // 临时状态
  temp: {
    copySuccess: boolean;
    errorMessage: string | null;
    contextMenu: { x: number; y: number; channel: { id: string; name: string } } | null;
    messageContextMenu: { x: number; y: number; message: { id: string; content: string } } | null;
  };
}

interface UIActions {
  // Dialog actions
  openDialog: (dialog: keyof UIState['dialogs']) => void;
  closeDialog: (dialog: keyof UIState['dialogs']) => void;

  // Layout actions
  setMobileMenuOpen: (open: boolean) => void;
  toggleServerStats: () => void;
  togglePrivateKey: () => void;

  // Temp actions
  setCopySuccess: (success: boolean) => void;
  setErrorMessage: (message: string | null) => void;
  setContextMenu: (menu: { x: number; y: number; channel: { id: string; name: string } } | null) => void;
  setMessageContextMenu: (menu: { x: number; y: number; message: { id: string; content: string } } | null) => void;
}

export const useUIStore = create<UIState & UIActions>()(
  subscribeWithSelector((set) => ({
    // Initial state
    dialogs: {
      settings: false,
      exportKey: false,
      channelCreate: false,
      channelEdit: false,
      channelDelete: false,
      channelLeave: false,
      memberManage: false,
      botManage: false,
      botCreate: false,
      messageEdit: false,
    },

    layout: {
      mobileMenuOpen: false,
      showServerStats: false,
      showPrivateKey: false,
    },

    temp: {
      copySuccess: false,
      errorMessage: null,
      contextMenu: null,
      messageContextMenu: null,
    },

    // Dialog actions
    openDialog: (dialog) => set((state) => ({
      dialogs: { ...state.dialogs, [dialog]: true }
    })),

    closeDialog: (dialog) => set((state) => ({
      dialogs: { ...state.dialogs, [dialog]: false }
    })),

    // Layout actions
    setMobileMenuOpen: (open) => set((state) => ({
      layout: { ...state.layout, mobileMenuOpen: open }
    })),

    toggleServerStats: () => set((state) => ({
      layout: { ...state.layout, showServerStats: !state.layout.showServerStats }
    })),

    togglePrivateKey: () => set((state) => ({
      layout: { ...state.layout, showPrivateKey: !state.layout.showPrivateKey }
    })),

    // Temp actions
    setCopySuccess: (success) => set((state) => ({
      temp: { ...state.temp, copySuccess: success }
    })),

    setErrorMessage: (message) => set((state) => ({
      temp: { ...state.temp, errorMessage: message }
    })),

    setContextMenu: (menu) => set((state) => ({
      temp: { ...state.temp, contextMenu: menu }
    })),

    setMessageContextMenu: (menu) => set((state) => ({
      temp: { ...state.temp, messageContextMenu: menu }
    })),
  }))
);

// Selectors for specific UI slices
export const useDialogs = () => useUIStore((state) => state.dialogs);
export const useLayout = () => useUIStore((state) => state.layout);
export const useTempState = () => useUIStore((state) => state.temp);

// Specific dialog selectors
export const useSettingsDialog = () => useUIStore(
  (state) => ({
    isOpen: state.dialogs.settings,
    open: () => state.openDialog('settings'),
    close: () => state.closeDialog('settings'),
  })
);