import { Suspense } from "react";
import { AttachmentGallery } from "@/components/MemoMetadata";
import { useImagePreview } from "@/components/MemoView/hooks";
import { useMemoBlurs } from "@/contexts/MemoBlurContext";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { isImage } from "@/utils/attachment";
import { lazyWithReload } from "@/utils/lazy";

const PreviewImageDialog = lazyWithReload(() => import("@/components/PreviewImageDialog"));

export default function EventAlbum({ rows }: { rows: Memo[] }) {
  const states = useMemoBlurs(rows);
  const { previewState, openPreview, setPreviewOpen } = useImagePreview();
  const images = rows.filter((m) => !states.get(m.name)?.hidden).flatMap((m) => m.attachments.filter((a) => isImage(a.type)));
  if (!images.length) return null;
  return (
    <>
      <AttachmentGallery visual={images} onImagePreview={openPreview} />
      {previewState.items.length > 0 && (
        <Suspense fallback={null}>
          <PreviewImageDialog
            open={previewState.open}
            onOpenChange={setPreviewOpen}
            items={previewState.items}
            initialIndex={previewState.index}
          />
        </Suspense>
      )}
    </>
  );
}
