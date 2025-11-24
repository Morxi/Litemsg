import { useCallback, useRef, useEffect } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { Channel } from '@/hooks/useNatsClient';
import type { Message as DashboardMessage } from '@/components/dashboard/types';

export function useUIState() {
    const {
        isSettingsOpen,
        setIsSettingsOpen,
        isExportKeyOpen,
        setIsExportKeyOpen,
        showPrivateKey,
        setShowPrivateKey,
        copySuccess,
        setCopySuccess,
        channelDialogOpen,
        setChannelDialogOpen,
        editChannelDialogOpen,
        setEditChannelDialogOpen,
        deleteChannelDialogOpen,
        setDeleteChannelDialogOpen,
        botDialogOpen,
        setBotDialogOpen,
        createBotDialogOpen,
        setCreateBotDialogOpen,
        memberDialogOpen,
        setMemberDialogOpen,
        editMessageDialogOpen,
        setEditMessageDialogOpen,
        contextMenu,
        setContextMenu,
        messageContextMenu,
        setMessageContextMenu,
        mobileMenuOpen,
        setMobileMenuOpen
    } = useDashboardStore();

    const contextMenuRef = useRef<HTMLDivElement>(null);
    const messageContextMenuRef = useRef<HTMLDivElement>(null);

    // Close context menus when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
                setContextMenu(null);
            }
            if (messageContextMenuRef.current && !messageContextMenuRef.current.contains(event.target as Node)) {
                setMessageContextMenu(null);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [setContextMenu, setMessageContextMenu]);

    // Modal management helpers
    const openSettings = useCallback(() => setIsSettingsOpen(true), [setIsSettingsOpen]);
    const closeSettings = useCallback(() => setIsSettingsOpen(false), [setIsSettingsOpen]);

    const openExportKey = useCallback(() => setIsExportKeyOpen(true), [setIsExportKeyOpen]);
    const closeExportKey = useCallback(() => setIsExportKeyOpen(false), [setIsExportKeyOpen]);

    const showPrivateKeyHandler = useCallback(() => setShowPrivateKey(true), [setShowPrivateKey]);
    const hidePrivateKey = useCallback(() => setShowPrivateKey(false), [setShowPrivateKey]);

    const openChannelDialog = useCallback(() => setChannelDialogOpen(true), [setChannelDialogOpen]);
    const closeChannelDialog = useCallback(() => setChannelDialogOpen(false), [setChannelDialogOpen]);

    const openEditChannelDialog = useCallback(() => setEditChannelDialogOpen(true), [setEditChannelDialogOpen]);
    const closeEditChannelDialog = useCallback(() => setEditChannelDialogOpen(false), [setEditChannelDialogOpen]);

    const openDeleteDialog = useCallback(() => setDeleteChannelDialogOpen(true), [setDeleteChannelDialogOpen]);
    const closeDeleteDialog = useCallback(() => setDeleteChannelDialogOpen(false), [setDeleteChannelDialogOpen]);

    const openBotDialog = useCallback(() => setBotDialogOpen(true), [setBotDialogOpen]);
    const closeBotDialog = useCallback(() => setBotDialogOpen(false), [setBotDialogOpen]);

    const openCreateBotDialog = useCallback(() => setCreateBotDialogOpen(true), [setCreateBotDialogOpen]);
    const closeCreateBotDialog = useCallback(() => setCreateBotDialogOpen(false), [setCreateBotDialogOpen]);

    const openMemberDialog = useCallback(() => setMemberDialogOpen(true), [setMemberDialogOpen]);
    const closeMemberDialog = useCallback(() => setMemberDialogOpen(false), [setMemberDialogOpen]);

    const openEditMessageDialog = useCallback(() => setEditMessageDialogOpen(true), [setEditMessageDialogOpen]);
    const closeEditMessageDialog = useCallback(() => setEditMessageDialogOpen(false), [setEditMessageDialogOpen]);

    const openMobileMenu = useCallback(() => setMobileMenuOpen(true), [setMobileMenuOpen]);
    const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), [setMobileMenuOpen]);

    // Context menu handlers
    const showContextMenu = useCallback((x: number, y: number, channel: Channel) => {
        setContextMenu({ x, y, channel });
    }, [setContextMenu]);

    const hideContextMenu = useCallback(() => {
        setContextMenu(null);
    }, [setContextMenu]);

    const showMessageContextMenu = useCallback((x: number, y: number, message: DashboardMessage) => {
        setMessageContextMenu({ x, y, message });
    }, [setMessageContextMenu]);

    const hideMessageContextMenu = useCallback(() => {
        setMessageContextMenu(null);
    }, [setMessageContextMenu]);

    return {
        // Modal states
        isSettingsOpen,
        isExportKeyOpen,
        showPrivateKey,
        channelDialogOpen,
        editChannelDialogOpen,
        deleteChannelDialogOpen,
        botDialogOpen,
        createBotDialogOpen,
        memberDialogOpen,
        editMessageDialogOpen,
        mobileMenuOpen,
        copySuccess,

        // Modal setters
        setIsSettingsOpen,
        setIsExportKeyOpen,
        setShowPrivateKey,
        setChannelDialogOpen,
        setEditChannelDialogOpen,
        setDeleteChannelDialogOpen,
        setBotDialogOpen,
        setCreateBotDialogOpen,
        setMemberDialogOpen,
        setEditMessageDialogOpen,
        setMobileMenuOpen,
        setCopySuccess,

        // Modal helpers
        openSettings,
        closeSettings,
        openExportKey,
        closeExportKey,
        showPrivateKeyHandler,
        hidePrivateKey,
        openChannelDialog,
        closeChannelDialog,
        openEditChannelDialog,
        closeEditChannelDialog,
        openDeleteDialog,
        closeDeleteDialog,
        openBotDialog,
        closeBotDialog,
        openCreateBotDialog,
        closeCreateBotDialog,
        openMemberDialog,
        closeMemberDialog,
        openEditMessageDialog,
        closeEditMessageDialog,
        openMobileMenu,
        closeMobileMenu,

        // Context menu states
        contextMenu,
        messageContextMenu,

        // Context menu handlers
        setContextMenu,
        setMessageContextMenu,
        showContextMenu,
        hideContextMenu,
        showMessageContextMenu,
        hideMessageContextMenu,

        // Refs for click outside detection
        contextMenuRef,
        messageContextMenuRef
    };
}