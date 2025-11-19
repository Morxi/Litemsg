/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_NATS_WS_URL?: string;
    readonly VITE_NATS_WS_PORT?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}

