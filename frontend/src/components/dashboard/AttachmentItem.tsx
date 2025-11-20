import { Button } from "@/components/ui/button";
import {
    Item,
    ItemActions,
    ItemContent,
    ItemDescription,
    ItemHeader,
    ItemMedia,
    ItemTitle,
} from "@/components/ui/item";
import type { AttachmentMeta } from "@/components/dashboard/types";
import {
    formatFileSize,
    isImageAttachment,
    getFileExtension,
    getAttachmentName,
} from "@/components/dashboard/utils";

interface AttachmentItemProps {
    attachment: AttachmentMeta;
}

export default function AttachmentItem({ attachment }: AttachmentItemProps) {
    const name = getAttachmentName(attachment);
    const sizeLabel = formatFileSize(attachment.size);
    const isImage = isImageAttachment(attachment);
    const downloadUrl = attachment.url ?? "#";
    const extension = getFileExtension(name);

    return (
        <Item variant="outline" className="flex w-full flex-col gap-3 border-border bg-background/70 p-4">
            {isImage ? (
                <div className="w-full overflow-hidden rounded-md border border-border bg-muted">
                    <img
                        src={downloadUrl}
                        alt={name}
                        className="h-48 w-full object-cover"
                        loading="lazy"
                    />
                </div>
            ) : (
                <ItemMedia
                    variant="icon"
                    className="size-12 rounded-md border border-dashed border-border bg-muted text-xs font-semibold uppercase"
                >
                    {extension || "FILE"}
                </ItemMedia>
            )}
            <ItemContent className="w-full">
                <ItemHeader>
                    <ItemTitle className="flex-1 truncate">{name}</ItemTitle>
                    {sizeLabel && <span className="text-xs text-muted-foreground">{sizeLabel}</span>}
                </ItemHeader>
                {attachment.mimeType && (
                    <ItemDescription>{attachment.mimeType}</ItemDescription>
                )}
            </ItemContent>
            <ItemActions className="w-full justify-end gap-2">
                <Button
                    size="sm"
                    variant="secondary"
                    asChild
                >
                    <a href={downloadUrl} target="_blank" rel="noopener noreferrer" download={name}>
                        下载
                    </a>
                </Button>
                {isImage && (
                    <Button
                        size="sm"
                        variant="outline"
                        asChild
                    >
                        <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                            预览
                        </a>
                    </Button>
                )}
            </ItemActions>
        </Item>
    );
}
