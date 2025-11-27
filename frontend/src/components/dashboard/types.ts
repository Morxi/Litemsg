export interface BotConfig {
    id: string;
    name: string;
    description: string;
    token: string;
    enabled: boolean;
    created: string;
}

export interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    pubkey?: string | null;
    edited?: boolean;
    messageType?: string;
    natsSequence?: number; // NATS流序列号，用于确保消息顺序
}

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
