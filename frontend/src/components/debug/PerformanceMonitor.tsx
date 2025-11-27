import { useEffect, useState, useRef } from 'react';
import { useUIStore, useSessionStore, useChannelStore } from '@/store/stores';

/**
 * 性能监控组件 - 验证 Store 优化效果
 *
 * 监控指标：
 * 1. 各 Store 的重渲染次数
 * 2. 重渲染触发的原因
 * 3. 渲染性能指标
 * 4. 内存使用情况
 */
interface PerformanceMetrics {
  uiStoreRerenders: number;
  sessionStoreRerenders: number;
  channelStoreRerenders: number;
  lastRerenderReason: string;
  renderTime: number;
  memoryUsage: number;
}

export function PerformanceMonitor() {
  const [metrics, setMetrics] = useState<PerformanceMetrics>({
    uiStoreRerenders: 0,
    sessionStoreRerenders: 0,
    channelStoreRerenders: 0,
    lastRerenderReason: '',
    renderTime: 0,
    memoryUsage: 0,
  });

  const [isVisible, setIsVisible] = useState(false);
  const renderStartTime = useRef<number>(0);
  const previousStates = useRef({
    ui: {},
    session: {},
    channel: {},
  });

  // 监控 UI Store 重渲染
  const uiState = useUIStore();
  const sessionState = useSessionStore();
  const channelState = useChannelStore();

  useEffect(() => {
    renderStartTime.current = performance.now();
  });

  useEffect(() => {
    if (!renderStartTime.current) return;

    const renderTime = performance.now() - (renderStartTime.current || 0);

    // 检测哪个 store 变化了
    const currentStates = {
      ui: JSON.stringify(uiState),
      session: JSON.stringify(sessionState),
      channel: JSON.stringify(channelState),
    };

    let rerenderReason = '';
    let newMetrics = { ...metrics };

    if (currentStates.ui !== previousStates.current.ui) {
      newMetrics.uiStoreRerenders += 1;
      rerenderReason += 'UI Store changed; ';
    }

    if (currentStates.session !== previousStates.current.session) {
      newMetrics.sessionStoreRerenders += 1;
      rerenderReason += 'Session Store changed; ';
    }

    if (currentStates.channel !== previousStates.current.channel) {
      newMetrics.channelStoreRerenders += 1;
      rerenderReason += 'Channel Store changed; ';
    }

    if (rerenderReason) {
      newMetrics.lastRerenderReason = rerenderReason;
      newMetrics.renderTime = renderTime;

      // 获取内存使用情况
      if ('memory' in performance) {
        newMetrics.memoryUsage = ((performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize || 0) / 1024 / 1024; // MB
      }

      previousStates.current = currentStates;
      setMetrics(newMetrics);
    }
  });

  // 手动触发测试
  const triggerRerenderTest = () => {
    // 模拟多个状态变化
    useUIStore.getState().toggleServerStats();
    useSessionStore.getState().setMessageInput('Test input');
    useChannelStore.getState().setLoadingState(true);

    setTimeout(() => {
      useChannelStore.getState().setLoadingState(false);
    }, 100);
  };

  // 重置计数器
  const resetCounters = () => {
    setMetrics({
      uiStoreRerenders: 0,
      sessionStoreRerenders: 0,
      channelStoreRerenders: 0,
      lastRerenderReason: '',
      renderTime: 0,
      memoryUsage: metrics.memoryUsage,
    });
  };

  if (!isVisible) {
    return (
      <div className="fixed top-4 right-4 z-50">
        <button
          onClick={() => setIsVisible(true)}
          className="bg-blue-500 text-white px-3 py-1 rounded text-sm hover:bg-blue-600"
        >
          🚀 性能监控
        </button>
      </div>
    );
  }

  return (
    <div className="fixed top-4 right-4 z-50 bg-white border border-gray-300 rounded-lg shadow-lg p-4 w-80">
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-lg font-semibold">性能监控 🚀</h3>
        <button
          onClick={() => setIsVisible(false)}
          className="text-gray-500 hover:text-gray-700"
        >
          ✕
        </button>
      </div>

      {/* Store 重渲染统计 */}
      <div className="space-y-2 mb-4">
        <h4 className="font-medium text-sm">Store 重渲染次数</h4>

        <div className="flex justify-between text-sm">
          <span className="text-red-600">UI Store:</span>
          <span className="font-mono">{metrics.uiStoreRerenders}</span>
        </div>

        <div className="flex justify-between text-sm">
          <span className="text-blue-600">Session Store:</span>
          <span className="font-mono">{metrics.sessionStoreRerenders}</span>
        </div>

        <div className="flex justify-between text-sm">
          <span className="text-green-600">Channel Store:</span>
          <span className="font-mono">{metrics.channelStoreRerenders}</span>
        </div>

        <div className="flex justify-between text-sm font-semibold">
          <span>总计:</span>
          <span className="font-mono">
            {metrics.uiStoreRerenders + metrics.sessionStoreRerenders + metrics.channelStoreRerenders}
          </span>
        </div>
      </div>

      {/* 性能指标 */}
      <div className="space-y-2 mb-4">
        <h4 className="font-medium text-sm">性能指标</h4>

        <div className="flex justify-between text-sm">
          <span>渲染时间:</span>
          <span className="font-mono">{metrics.renderTime.toFixed(2)}ms</span>
        </div>

        <div className="flex justify-between text-sm">
          <span>内存使用:</span>
          <span className="font-mono">{metrics.memoryUsage.toFixed(1)}MB</span>
        </div>
      </div>

      {/* 最后重渲染原因 */}
      {metrics.lastRerenderReason && (
        <div className="mb-4">
          <h4 className="font-medium text-sm mb-1">最后重渲染原因</h4>
          <div className="text-xs bg-gray-100 p-2 rounded">
            {metrics.lastRerenderReason}
          </div>
        </div>
      )}

      {/* 控制按钮 */}
      <div className="flex gap-2">
        <button
          onClick={triggerRerenderTest}
          className="flex-1 bg-blue-500 text-white px-3 py-1 rounded text-sm hover:bg-blue-600"
        >
          🧪 测试重渲染
        </button>

        <button
          onClick={resetCounters}
          className="flex-1 bg-gray-500 text-white px-3 py-1 rounded text-sm hover:bg-gray-600"
        >
          🔄 重置计数
        </button>
      </div>

      {/* 优化建议 */}
      <div className="mt-4 pt-3 border-t text-xs text-gray-600">
        <div className="font-medium mb-1">优化建议:</div>
        <ul className="space-y-1">
          {metrics.uiStoreRerenders > 10 && (
            <li className="text-red-600">⚠️ UI Store 重渲染过多</li>
          )}
          {metrics.renderTime > 5 && (
            <li className="text-yellow-600">⚠️ 渲染时间过长</li>
          )}
          {metrics.memoryUsage > 50 && (
            <li className="text-orange-600">⚠️ 内存使用较高</li>
          )}
          {metrics.uiStoreRerenders <= 10 && metrics.renderTime <= 5 && (
            <li className="text-green-600">✅ 性能表现良好</li>
          )}
        </ul>
      </div>
    </div>
  );
}