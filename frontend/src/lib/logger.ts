/**
 * Development-only logging utility
 * Removes all console logs in production builds
 */
const isDevelopment = import.meta.env.DEV;

export const logger = {
    log: (...args: unknown[]) => {
        if (isDevelopment) {
            console.log(...args);
        }
    },
    error: (...args: unknown[]) => {
        if (isDevelopment) {
            console.error(...args);
        }
    },
    warn: (...args: unknown[]) => {
        if (isDevelopment) {
            console.warn(...args);
        }
    },
    info: (...args: unknown[]) => {
        if (isDevelopment) {
            console.info(...args);
        }
    },
    debug: (...args: unknown[]) => {
        if (isDevelopment) {
            console.debug(...args);
        }
    }
};