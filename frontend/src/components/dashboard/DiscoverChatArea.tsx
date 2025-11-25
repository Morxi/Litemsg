import ChannelExplorerPage from "@/components/dashboard/ChannelExplorerPage";

interface DiscoverChatAreaProps {
  selectedChannel: string;
  onChannelSelected: (channelId: string) => void;
  onChannelJoined?: (channelId: string) => void;
}

export default function DiscoverChatArea({
  selectedChannel,
  onChannelSelected,
  onChannelJoined,
}: DiscoverChatAreaProps) {
  // Only render when discover is selected
  if (selectedChannel !== "discover") {
    return null;
  }

  return (
    <ChannelExplorerPage
      onChannelSelected={onChannelSelected}
      {...(onChannelJoined && { onChannelJoined })}
    />
  );
}