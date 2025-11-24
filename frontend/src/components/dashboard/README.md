# Dashboard Manager Components

This directory contains specialized manager components that have been extracted from the main Dashboard component to improve code organization and maintainability.

## Components

### 1. ChannelManager
Handles channel-related functionality including:
- Channel selection
- Channel creation
- Channel refresh operations
- Auto-selecting first available channel

```tsx
<ChannelManager
    isConnected={isConnected}
    onChannelSelect={(channelId) => console.log('Selected:', channelId)}
>
    {(channelProps) => (
        // Use channelProps.localChannels, channelProps.handleChannelSelect, etc.
    )}
</ChannelManager>
```

### 2. DashboardCore
Manages core dashboard functionality:
- Message handling and display
- Auto-scroll behavior
- Unread count management
- Message history tracking

```tsx
<DashboardCore>
    {(coreProps) => (
        // Use coreProps.currentMessages, coreProps.selectedChannel, etc.
        <div ref={coreProps.messagesEndRef}>
            {/* Messages will be rendered here */}
        </div>
    )}
</DashboardCore>
```

### 3. StatsManager (Hook)
Handles statistics and metrics:
- Connection status tracking
- Channel-specific statistics
- Active user counts
- Message counts

```tsx
const { stats, refreshStats } = useStatsManager({
    connection,
    selectedChannel,
    onStatsUpdate: setStats
});
```

### 4. FileUploadManager (Hook)
Manages file upload functionality:
- Drag and drop handling
- File type validation
- Upload progress tracking
- Error handling

```tsx
const {
    isDragging,
    uploadingFiles,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleFileSelect
} = useFileUploadManager({
    selectedChannel,
    onFileUploaded: (fileInfo) => console.log('Uploaded:', fileInfo)
});
```

## Usage Example

See `DashboardCompositionExample.tsx` for a complete example of how to compose these managers together.

## Benefits

1. **Separation of Concerns**: Each manager handles a specific domain
2. **Reusability**: Managers can be used independently or together
3. **Testability**: Smaller components are easier to test
4. **Maintainability**: Logic is organized into focused modules
5. **Performance**: Only re-render when relevant state changes

## Migration Strategy

The existing Dashboard component can be gradually refactored to use these managers:

1. Start with ChannelManager for channel operations
2. Add DashboardCore for message handling
3. Integrate stats and file upload managers
4. Gradually move logic from the main Dashboard component

## State Management

All managers use the `useDashboardStore` hook which provides centralized state management using Zustand. This ensures:

- Consistent state across all managers
- Predictable state updates
- Good performance with selective subscriptions
- Easy debugging and state inspection