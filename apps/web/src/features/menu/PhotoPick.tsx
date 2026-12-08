import { useRef, useState, type ReactNode } from 'react';
import { api } from '../../api.js';
import {
  cropRect,
  decodeImage,
  draw,
  ImageProblem,
  imageProblemText,
  photoBase64,
  type Crop,
  type DecodedImage,
} from '../../controls/image-prepare.js';
import { portalAssetUrl } from '../../portals.js';
import { PhotoCropper } from './PhotoCropper.js';

export const ownerImage = (merchantId: string, id: string) =>
  portalAssetUrl('/api/v1/merchants/' + merchantId + '/assets/' + id);

export async function uploadPhoto(merchantId: string, base64: string) {
  const result = await api<{ asset: { id: string } }>('/merchants/' + merchantId + '/assets', {
    method: 'POST',
    body: { base64, kind: 'photo' },
    timeoutMs: 45000,
  });
  return result.asset.id;
}

/** A small JPEG of the crop, shown while the real photo uploads. */
export function previewOf(image: DecodedImage, crop: Crop) {
  const width = 240;
  return draw(image, {
    width,
    height: Math.round(width / (crop.sw / crop.sh)),
    crop,
    background: '#ffffff',
  }).toDataURL('image/jpeg', 0.7);
}

/** A picked photo, ready to upload: the full JPEG and a small preview. */
export type PickedPhoto = { base64: string; preview: string };

export function problemText(error: unknown, ar: boolean) {
  return imageProblemText(error instanceof ImageProblem ? error.reason : 'unreadable', ar);
}

/** Any photo, centred and cropped to the frame without asking: used when many are picked at once. */
export async function autoCrop(file: File, aspect: number): Promise<PickedPhoto> {
  const image = await decodeImage(file);
  const crop = cropRect(image.width, image.height, aspect);
  return {
    base64: photoBase64(image, crop, aspect > 1 ? 1600 : 1200),
    preview: previewOf(image, crop),
  };
}

/**
 * A button that takes a photo (the phone offers its camera) or picks one, then lets the
 * owner frame it. `multiple` skips framing: every picture is centred and handed over.
 */
export function PhotoPick({
  ar,
  aspect,
  label,
  className = 'secondary small',
  multiple = false,
  onPicked,
  onMany,
  children,
}: {
  ar: boolean;
  aspect: number;
  label: string;
  className?: string;
  multiple?: boolean;
  onPicked?: (photo: PickedPhoto) => void;
  onMany?: (files: File[]) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<DecodedImage>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = async (files: File[]) => {
    setProblem('');
    if (multiple) return onMany?.(files);
    const [file] = files;
    if (!file) return;
    setBusy(true);
    try {
      setImage(await decodeImage(file));
    } catch (error) {
      setProblem(problemText(error, ar));
    } finally {
      setBusy(false);
    }
  };
  if (image)
    return (
      <PhotoCropper
        image={image}
        aspect={aspect}
        ar={ar}
        onCancel={() => {
          setImage(undefined);
          input.current?.click();
        }}
        onDone={(crop) => {
          try {
            const photo = {
              base64: photoBase64(image, crop, aspect > 1 ? 1600 : 1200),
              preview: previewOf(image, crop),
            };
            setImage(undefined);
            onPicked?.(photo);
          } catch (error) {
            setProblem(problemText(error, ar));
            setImage(undefined);
          }
        }}
      />
    );
  return (
    <div className="me-photo-pick">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Clear it, so picking the same file again (after an error) still reacts.
          event.target.value = '';
          void pick(files);
        }}
      />
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {children}
        {busy ? (ar ? 'بنفتح الصورة…' : 'Opening the picture…') : label}
      </button>
      {problem && (
        <small className="me-error" role="alert">
          {problem}
        </small>
      )}
    </div>
  );
}
