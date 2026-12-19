import { useState } from 'react';
import { ExternalLink, ImagePlus, Trash2, UploadCloud } from 'lucide-react';
import { uploadsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { MAX_IMAGES_PER_DONATION, validateImageFile } from '../../lib/imageValidation';
import { ConfirmDialog, ErrorBanner } from '../ui/States';
import type { ImageRecord } from '../../types/api';

export interface StagedImage {
  id: string;
  key: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  width?: number | null;
  height?: number | null;
  previewUrl: string;
}

export function DonationImageUploader({
  centreId,
  existingCount = 0,
  staged = [],
  onStagedChange,
  onUploadedForDonation,
  disabled = false,
}: {
  centreId?: string;
  existingCount?: number;
  staged?: StagedImage[];
  onStagedChange?: (next: StagedImage[]) => void;
  onUploadedForDonation?: (verifiedKeys: string[]) => Promise<void>;
  disabled?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remaining = MAX_IMAGES_PER_DONATION - existingCount - staged.length;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);

    const files = Array.from(fileList);
    if (files.length > remaining) {
      setError(`You can attach at most ${MAX_IMAGES_PER_DONATION} images per donation (${remaining} slot(s) remaining).`);
      return;
    }

    for (const f of files) {
      const msg = validateImageFile(f);
      if (msg) {
        setError(msg);
        return;
      }
    }

    setUploading(true);
    const newlyVerified: StagedImage[] = [];
    try {
      for (const file of files) {
        const presigned = await uploadsApi.presign({
          centre_id: centreId || undefined,
          filename: file.name,
          content_type: file.type,
          size_bytes: file.size,
        });
        await uploadsApi.uploadToPresignedUrl(presigned.upload_url, presigned.headers, file);
        const verified = await uploadsApi.verify(presigned.image_id);
        newlyVerified.push({
          id: verified.id,
          key: verified.key,
          filename: verified.filename,
          content_type: verified.content_type,
          size_bytes: verified.verified_size_bytes || verified.size_bytes,
          width: verified.width,
          height: verified.height,
          previewUrl: !onUploadedForDonation && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '',
        });
      }

      if (onUploadedForDonation) {
        await onUploadedForDonation(newlyVerified.map((img) => img.key));
      } else if (onStagedChange) {
        onStagedChange([...staged, ...newlyVerified]);
      }
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setUploading(false);
    }
  };

  const removeStaged = (id: string) => {
    if (!onStagedChange) return;
    const item = staged.find((s) => s.id === id);
    if (item?.previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(item.previewUrl);
    }
    onStagedChange(staged.filter((s) => s.id !== id));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label htmlFor="donation-image-input" className="block text-sm font-medium text-winter-900">
          Donation Photos (optional, up to {MAX_IMAGES_PER_DONATION})
        </label>
        <span className="text-xs text-slate-500">JPEG, PNG, WebP · max 5 MB</span>
      </div>

      {error && <ErrorBanner message={error} />}

      <label
        htmlFor="donation-image-input"
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
          disabled || uploading || remaining <= 0
            ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
            : 'border-winter-200 bg-winter-50/40 hover:border-winter-400 hover:bg-winter-50'
        }`}
      >
        {uploading ? (
          <>
            <UploadCloud className="h-6 w-6 animate-pulse text-winter-600" />
            <p className="mt-2 text-xs font-semibold text-winter-900">Uploading and verifying image...</p>
          </>
        ) : (
          <>
            <ImagePlus className="h-6 w-6 text-winter-600" />
            <p className="mt-2 text-xs font-semibold text-winter-900">
              {remaining > 0 ? 'Click to select donation photos' : 'Maximum 5 images reached'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">{remaining} slot(s) remaining</p>
          </>
        )}
        <input
          id="donation-image-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={disabled || uploading || remaining <= 0}
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </label>

      {staged.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {staged.map((img) => (
            <div key={img.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              {img.previewUrl && (
                <img src={img.previewUrl} alt={img.filename} className="h-24 w-full object-cover" />
              )}
              <div className="flex items-center justify-between gap-2 p-2 text-[11px]">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-winter-900">{img.filename}</p>
                  <p className="text-slate-500">
                    {img.width && img.height ? `${img.width}x${img.height} · ` : ''}
                    {(img.size_bytes / 1024).toFixed(0)} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeStaged(img.id)}
                  aria-label={`Remove ${img.filename}`}
                  className="rounded p-1 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DonationImageGallery({
  images,
  onDelete,
  deletingId,
}: {
  images: ImageRecord[];
  onDelete: (imageId: string) => Promise<void>;
  deletingId?: string | null;
}) {
  const [confirmTarget, setConfirmTarget] = useState<ImageRecord | null>(null);

  if (images.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No verified photos attached to this donation batch yet.
      </p>
    );
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((img) => (
          <div key={img.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card">
            {img.url ? (
              <a href={img.url} target="_blank" rel="noreferrer" className="block bg-slate-100">
                <img src={img.url} alt={img.filename} className="h-40 w-full object-cover" />
              </a>
            ) : (
              <div className="flex h-40 items-center justify-center bg-slate-100 text-xs text-slate-400">
                Preview unavailable
              </div>
            )}
            <div className="flex items-center justify-between gap-2 p-3 text-xs">
              <div className="min-w-0">
                <p className="truncate font-semibold text-winter-900">{img.filename}</p>
                <p className="text-[11px] text-slate-500">
                  {img.width && img.height ? `${img.width}×${img.height} · ` : ''}
                  {(img.size_bytes / 1024).toFixed(0)} KB
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {img.url && (
                  <a
                    href={img.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${img.filename}`}
                    className="rounded p-1.5 text-winter-700 hover:bg-winter-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmTarget(img)}
                  disabled={deletingId === img.id}
                  aria-label={`Delete ${img.filename}`}
                  className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete Donation Photo?"
        message={`Remove "${confirmTarget?.filename ?? ''}" from this donation and delete it from storage?`}
        confirmLabel="Delete Photo"
        loading={deletingId !== null && deletingId === confirmTarget?.id}
        onConfirm={async () => {
          if (!confirmTarget) return;
          const targetId = confirmTarget.id;
          await onDelete(targetId);
          setConfirmTarget(null);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  );
}
