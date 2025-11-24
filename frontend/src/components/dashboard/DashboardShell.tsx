import { useEffect } from "react";
import RegisterDialog from "@/components/RegisterDialog";
import { UserRegistrationDialog } from "@/components/UserRegistrationDialog";
import { useCryptoAuth } from "@/hooks/use-crypto-auth";

interface DashboardShellProps {
    children: (authState: {
        isAuthenticated: boolean;
        isGuest: boolean;
        isLoading: boolean;
        userRegistrationRequired: any;
        nickname: string | null;
        publicKey: string | null;
        userId: string | null;
        avatar: string | null;
        isAdmin: boolean;
        hasLocalKeys: boolean;
        logout: () => void;
        refreshAuth: () => void;
        updateAvatar: (avatar: string) => Promise<void>;
    }) => React.ReactNode;
}

/**
 * DashboardShell - 状态逻辑容器
 * 负责加�� useCryptoAuth / useDashboardStore，只做数据准备与路由守卫
 * 其余 UI 块通过 props/selector 获取所需状态
 */
export function DashboardShell({ children }: DashboardShellProps) {
    const {
        isAuthenticated,
        isGuest,
        isLoading,
        userRegistrationRequired,
        nickname,
        publicKey,
        userId,
        avatar,
        isAdmin,
        hasLocalKeys,
        logout,
        refreshAuth,
        updateAvatar
    } = useCryptoAuth();

    // 初始化认证状态
    useEffect(() => {
        // 认证初始化由 useCryptoAuth 处理
    }, []);

  
    const authState = {
        isAuthenticated,
        isGuest,
        isLoading,
        userRegistrationRequired,
        nickname,
        publicKey,
        userId,
        avatar,
        isAdmin,
        hasLocalKeys,
        logout,
        refreshAuth,
        updateAvatar
    };

    return (
        <>
            {children(authState)}

            {/* 注册对话框 - 新用户注册 */}
            <UserRegistrationDialog
                open={userRegistrationRequired?.required || false}
                onOpenChange={(open) => {
                    if (!open) {
                        // 处理对话框关闭 - 可能需要登出
                        // logout();
                    }
                }}
            />

            {/* 注册对话框 - 显式注册 */}
            <RegisterDialog
                open={false} // 可以通过状态控制显示
                onSuccess={() => {
                    refreshAuth();
                }}
            />
        </>
    );
}