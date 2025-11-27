import type { ReactNode, DragEvent, ChangeEvent } from "react";
import { useRef, useState } from "react";
import type { Channel } from "@/hooks/useNatsClient";

interface FileUploadManagerProps {
  children: (props: {
    isDragging: boolean;
    fileInputRef: React.RefObject<HTMLInputElement>;
    onDragEnter: (e: DragEvent<HTMLDivElement>) => void;
    onDragLeave: (e: DragEvent<HTMLDivElement>) => void;
    onDragOver: (e: DragEvent<HTMLDivElement>) => void;
    onDrop: (e: DragEvent<HTMLDivElement>) => void;
    onFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
  }) => ReactNode;

  isAuthenticated: boolean;
  selectedChannel: string | null;
  selectedChannelInfo: Channel | null;
  onUploadFiles: (files: File[]) => Promise<void>;
}

/**
 * FileUploadManager / DragDropBoundary
 * 接管 handleDragEnter/Leave/Drop 与 uploadFiles 的职责
 * 封装文件上传相关的所有逻辑
 */
export default function FileUploadManager({
  children,
  isAuthenticated,
  selectedChannel,
  selectedChannelInfo,
  onUploadFiles
}: FileUploadManagerProps) {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  return children({
    isDragging,
    fileInputRef: fileInputRef as React.RefObject<HTMLInputElement>,
    onDragEnter: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
      if (!selectedChannel || !canUpload) return;
      setIsDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
    },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    },
    onDrop: async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
      if (!selectedChannel || !canUpload) return;

      const files = Array.from(e.dataTransfer.files) as File[];
      await onUploadFiles(files);
    },
    onFileSelect: async (e: ChangeEvent<HTMLInputElement>) => {
      const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
      if (!e.target.files || !selectedChannel || !canUpload) return;
      const files = Array.from(e.target.files);
      await onUploadFiles(files);
      e.target.value = ""; // Reset input
    }
  });
}