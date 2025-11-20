import React from 'react';

export interface AttachmentMeta {
    id?: string;
    filename?: string;
    originalName?: string;
    mimeType?: string;
    size?: number;
    url?: string;
}

export interface AttachmentPayload {
    type?: string;
    text?: string;
    attachment?: AttachmentMeta;
    attachments?: AttachmentMeta[];
}

export const parseAttachmentPayload = (content: string): AttachmentPayload | null => {
    try {
        const data = JSON.parse(content);
        if (typeof data === "object" && data !== null) {
            return data as AttachmentPayload;
        }
    } catch {
        // Ignore parsing errors for non-JSON messages
    }
    return null;
};

export const collectAttachments = (payload: AttachmentPayload | null): AttachmentMeta[] => {
    if (!payload) return [];
    const list: AttachmentMeta[] = [];
    if (payload.attachment) {
        list.push(payload.attachment);
    }
    if (Array.isArray(payload.attachments)) {
        payload.attachments.forEach((attachment) => {
            if (attachment) {
                list.push(attachment);
            }
        });
    }
    return list.filter((attachment) => attachment.url);
};

export const formatFileSize = (size?: number) => {
    if (size === undefined || size === null) return "";
    if (size >= 1024 * 1024) {
        return `${(size / (1024 * 1024)).toFixed(2)} MB`;
    }
    if (size >= 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${size} B`;
};

export const isImageAttachment = (attachment: AttachmentMeta) => {
    const mime = attachment.mimeType?.toLowerCase() ?? "";
    if (mime.startsWith("image/")) return true;
    const name = attachment.originalName ?? attachment.filename ?? "";
    return /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(name);
};

export const getFileExtension = (name?: string) => {
    if (!name) return "";
    const parts = name.split(".");
    return parts.length > 1 ? parts.pop()?.toUpperCase() ?? "" : "";
};

export const getAttachmentName = (attachment: AttachmentMeta) => {
    return attachment.originalName ?? attachment.filename ?? "Attachment";
};

// Helper function to render message content with clickable links
export const renderMessageContent = (content: string) => {
    // URL regex pattern
    const urlPattern = /(https?:\/\/[^\s]+|\/api\/files\/[^\s]+)/g;
    const parts = content.split(urlPattern);

    return parts.map((part, index) => {
        // Check if this part is a URL
        if (typeof part === "string" && (part.startsWith("http://") || part.startsWith("https://") || part.startsWith("/api/files/"))) {
            return React.createElement('a', {
                key: index,
                href: part,
                target: "_blank",
                rel: "noopener noreferrer",
                className: "text-blue-500 hover:text-blue-600 underline break-all",
                onClick: (e: React.MouseEvent) => e.stopPropagation()
            }, part);
        }
        // Regular text - preserve line breaks
        return part.split('\n').map((line, lineIndex, array) =>
            React.createElement('span', {
                key: `${index}-${lineIndex}`
            }, line, lineIndex < array.length - 1 && React.createElement('br'))
        );
    });
};

export const getAvatarColor = (name: string) => {
    const colors = [
        "bg-blue-500",
        "bg-green-500",
        "bg-purple-500",
        "bg-orange-500",
        "bg-pink-500",
        "bg-indigo-500",
        "bg-yellow-500",
        "bg-red-500",
    ];
    const index = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % colors.length;
    return colors[index];
};

export const formatTime = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
};