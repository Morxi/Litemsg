import ChannelExplorerPage from "@/components/dashboard/ChannelExplorerPage";
import type { Conversation } from "@/lib/api";

interface DiscoverChatAreaProps {
  selectedChannel: string;
  onChannelSelected: (channelId: string) => void;
  onChannelJoined?: (channelId: string) => void;
  onDMCreated?: (dm: Conversation) => void;
}

export default function DiscoverChatArea({
  selectedChannel,
  onChannelSelected,
  onChannelJoined,
  onDMCreated,
}: DiscoverChatAreaProps) {
  // Only render when discover is selected
  if (selectedChannel !== "discover") {
    return null;
  }

  return (
    <ChannelExplorerPage
      onChannelSelected={onChannelSelected}
      {...(onChannelJoined && { onChannelJoined })}
      {...(onDMCreated && { onDMCreated })}
    />
  );
}