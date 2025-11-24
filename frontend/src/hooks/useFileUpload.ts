import { useCallback } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import { uploadFile as apiUploadFile } from '@/lib/api';

interface UseFileUploadProps {
    selectedChannel: string | null;
    nickname: string;
    publishMessage: (channel: string, nickname: string, content: string) => Promise<void>;
}

export function useFileUpload({ selectedChannel, nickname, publishMessage }: UseFileUploadProps) {
    const {
        isDragging,
        setIsDragging,
        uploadingFiles,
        setUploadingFiles
    } = useDashboardStore();

    // File type mapping
    const getFileType = useCallback((filename: string): string => {
        const ext = filename.split('.').pop()?.toLowerCase();
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext || '')) return 'image';
        if (['pdf'].includes(ext || '')) return 'pdf';
        if (['doc', 'docx'].includes(ext || '')) return 'word';
        if (['xls', 'xlsx'].includes(ext || '')) return 'excel';
        if (['ppt', 'pptx'].includes(ext || '')) return 'powerpoint';
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext || '')) return 'archive';
        if (['mp4', 'avi', 'mkv', 'mov', 'wmv'].includes(ext || '')) return 'video';
        if (['mp3', 'wav', 'ogg', 'flac'].includes(ext || '')) return 'audio';
        return 'other';
    }, []);

    // Format file size
    const formatFileSize = useCallback((bytes: number): string => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }, []);

    // Validate file
    const validateFile = useCallback((file: File): { valid: boolean; error?: string } => {
        // Check file size (10MB limit)
        const maxSize = 10 * 1024 * 1024;
        if (file.size > maxSize) {
            return { valid: false, error: `File size must be less than ${formatFileSize(maxSize)}` };
        }

        // Check file type (basic validation)
        const allowedTypes = [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
            'application/pdf',
            'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/zip', 'application/x-rar-compressed',
            'video/mp4', 'video/avi', 'video/quicktime', 'video/x-msvideo',
            'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/flac'
        ];

        if (!allowedTypes.includes(file.type) && !file.name.match(/\.(txt|md|log)$/i)) {
            return { valid: false, error: 'File type not supported' };
        }

        return { valid: true };
    }, [formatFileSize]);

    // Handle drag start
    const handleDragEnter = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(true);
    }, [setIsDragging]);

    // Handle drag over
    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
    }, []);

    // Handle drag leave
    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    }, [setIsDragging]);

    // Handle drop
    const handleDrop = useCallback(async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);

        if (!selectedChannel) return;

        const files = Array.from(e.dataTransfer.files);
        await uploadFiles(files);
    }, [selectedChannel, setIsDragging]);

    // Handle file selection
    const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        await uploadFiles(files);
    }, []);

    // Upload files
    const uploadFiles = useCallback(async (files: File[]) => {
        if (!selectedChannel) return;

        for (const file of files) {
            // Validate file
            const validation = validateFile(file);
            if (!validation.valid) {
                alert(`Cannot upload ${file.name}: ${validation.error}`);
                continue;
            }

            const fileName = file.name;
            const fileType = getFileType(fileName);
            const fileSizeLabel = formatFileSize(file.size);

            try {
                // Add to uploading list
                setUploadingFiles(prev => [...prev, fileName]);

                // Upload file
                const attachmentMeta = await apiUploadFile(file);

                // Create attachment message payload
                const messagePayload = {
                    type: 'attachment',
                    text: `[${fileType}] ${fileName} (${fileSizeLabel} KB)`,
                    attachment: attachmentMeta,
                };

                // Send message via NATS
                await publishMessage(selectedChannel, nickname, JSON.stringify(messagePayload));
            } catch (err) {
                console.error('Error uploading file:', err);
                alert(`Failed to upload ${fileName}: ${err instanceof Error ? err.message : 'Unknown error'}`);
            } finally {
                // Remove from uploading list
                setUploadingFiles(prev => prev.filter(f => f !== fileName));
            }
        }
    }, [
        selectedChannel,
        nickname,
        publishMessage,
        validateFile,
        getFileType,
        formatFileSize,
        setUploadingFiles
    ]);

    // Reset dragging state
    const resetDragState = useCallback(() => {
        setIsDragging(false);
    }, [setIsDragging]);

    return {
        // State
        isDragging,
        uploadingFiles,

        // Actions
        handleDragEnter,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleFileSelect,
        uploadFiles,
        resetDragState,

        // Utilities
        getFileType,
        formatFileSize,
        validateFile,

        // State setters
        setIsDragging
    };
}