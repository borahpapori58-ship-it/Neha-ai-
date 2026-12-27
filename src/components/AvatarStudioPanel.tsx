import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type { AvatarLibraryItem, CustomAvatarConfig } from '../types';
import {
  deleteAvatarLibraryItem,
  listAvatarLibraryItems,
  saveAvatarLibraryItem,
} from '../utils/mediaLibrary';
import { makeId } from '../utils/storage';
import { logIssue } from '../utils/issueLogger';
import { Avatar3DViewer } from './Avatar3DViewer';

interface AvatarStudioPanelProps {
  avatar: CustomAvatarConfig;
  onSaveAvatar: (next: CustomAvatarConfig) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function inferAvatarKind(file: File): 'image' | 'video' | 'model3d' {
  const lower = file.name.toLowerCase();
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/.test(lower)) {
    return 'image';
  }
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v|ogg)$/.test(lower)) {
    return 'video';
  }
  return 'model3d';
}

export function AvatarStudioPanel({ avatar, onSaveAvatar }: AvatarStudioPanelProps) {
  const [status, setStatus] = useState('');
  const [library, setLibrary] = useState<AvatarLibraryItem[]>([]);
  const [saving, setSaving] = useState(false);

  const imgRef = useRef<HTMLInputElement | null>(null);
  const vidRef = useRef<HTMLInputElement | null>(null);
  const modelRef = useRef<HTMLInputElement | null>(null);

  const refreshLibrary = async () => {
    const items = await listAvatarLibraryItems();
    setLibrary(items);
  };

  useEffect(() => {
    void refreshLibrary();
  }, []);

  // Create and revoke object URLs cleanly for gallery previews
  const previewUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of library) {
      if (item.blob instanceof Blob) {
        map.set(item.id, URL.createObjectURL(item.blob));
      }
    }
    return map;
  }, [library]);

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previewUrls]);

  const handleAddFiles = async (
    fileList: FileList | null,
    forcedKind?: 'image' | 'video' | 'model3d'
  ) => {
    if (!fileList || fileList.length === 0) return;
    setSaving(true);
    let addedCount = 0;
    try {
      for (const file of Array.from(fileList)) {
        const kind = forcedKind || inferAvatarKind(file);
        const item: AvatarLibraryItem = {
          id: makeId('av'),
          kind,
          name: file.name,
          mimeType: file.type || (kind === 'model3d' ? 'model/gltf-binary' : `${kind}/*`),
          sizeBytes: file.size,
          blob: file,
          createdAt: Date.now(),
        };
        const ok = await saveAvatarLibraryItem(item);
        if (!ok) {
          logIssue({
            severity: 'error',
            source: 'Avatar Studio',
            message: `Failed to save "${file.name}" (${formatBytes(file.size)}) to device storage.`,
          });
          setStatus(`Could not save "${file.name}". Check available device storage.`);
        } else {
          addedCount += 1;
        }
      }
      await refreshLibrary();
      if (addedCount > 0) {
        setStatus(`Added ${addedCount} avatar file${addedCount > 1 ? 's' : ''}. Tap SELECT to apply as NEHA's avatar.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      logIssue({ severity: 'error', source: 'Avatar Studio', message: msg });
      setStatus(`Error adding file: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSelectItem = async (item: AvatarLibraryItem) => {
    setSaving(true);
    try {
      const url = URL.createObjectURL(item.blob);
      await onSaveAvatar({
        id: item.id,
        kind: item.kind,
        blob: item.blob,
        dataUrl: url,
        mimeType: item.mimeType,
        name: item.name,
        sizeBytes: item.sizeBytes,
        updatedAt: Date.now(),
      });
      setStatus(`Selected "${item.name}" as NEHA's active avatar.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply avatar';
      logIssue({ severity: 'error', source: 'Avatar Studio', message: msg });
      setStatus(`Error selecting avatar: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async (item: AvatarLibraryItem) => {
    await deleteAvatarLibraryItem(item.id);
    if (avatar.id === item.id) {
      await onSaveAvatar({ kind: 'default' });
    }
    await refreshLibrary();
    setStatus(`Removed "${item.name}" from Avatar Studio.`);
  };

  const handleReset = async () => {
    await onSaveAvatar({ kind: 'default' });
    setStatus('Reset complete — original NEHA portrait restored.');
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-50">NEHA Avatar Studio</h2>
        <p className="mt-1 text-sm text-slate-400">
          Add any Image, 3D Model (.glb / .gltf / 3D), or Video with no app file size cap. Tap <strong>SELECT</strong> to set it as NEHA&rsquo;s live avatar, or <strong>RESET</strong> anytime to restore the original portrait.
        </p>
      </div>

      {/* Active Avatar Live Preview */}
      <div className="neha-3d-card grid grid-cols-1 gap-5 rounded-2xl p-5 sm:grid-cols-[260px_1fr]">
        <div className="overflow-hidden rounded-2xl border border-sky-400/30 bg-[#050816]">
          {avatar.kind === 'video' && avatar.dataUrl ? (
            <video
              src={avatar.dataUrl}
              autoPlay
              loop
              muted
              playsInline
              className="aspect-[868/616] w-full object-cover object-top"
            />
          ) : avatar.kind === 'model3d' && avatar.dataUrl ? (
            <Avatar3DViewer
              url={avatar.dataUrl}
              name={avatar.name}
              className="aspect-[868/616] w-full"
            />
          ) : (
            <img
              src={avatar.kind === 'image' && avatar.dataUrl ? avatar.dataUrl : '/assets/neha-portrait.jpg'}
              alt="Active NEHA Avatar Preview"
              className="aspect-[868/616] w-full object-cover object-top"
            />
          )}
        </div>

        <div className="flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-white">
                Active Avatar:{' '}
                {avatar.kind === 'default'
                  ? 'Original NEHA Portrait'
                  : avatar.name || `Custom ${avatar.kind}`}
              </p>
              <span className="rounded-md bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-200">
                {avatar.kind === 'model3d' ? '3D Model' : avatar.kind}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Stored natively as local binary Blobs in IndexedDB so large videos and 3D models load instantaneously offline — both in Web Preview and inside the Android APK.
            </p>
            {avatar.sizeBytes ? (
              <p className="text-[11px] font-mono-tabular text-cyan-200">
                File size: {formatBytes(avatar.sizeBytes)}
              </p>
            ) : null}
          </div>

          <input
            ref={imgRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleAddFiles(e.target.files, 'image');
              e.target.value = '';
            }}
          />
          <input
            ref={vidRef}
            type="file"
            accept="video/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleAddFiles(e.target.files, 'video');
              e.target.value = '';
            }}
          />
          <input
            ref={modelRef}
            type="file"
            accept=".glb,.gltf,.obj,.fbx,model/gltf-binary,model/gltf+json,*/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleAddFiles(e.target.files, 'model3d');
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => imgRef.current?.click()}
              className="neha-3d-btn-cyan inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
            >
              <ImageIcon className="h-4 w-4" />
              <span>Add Image</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => modelRef.current?.click()}
              className="neha-3d-btn-accent inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
            >
              <Box className="h-4 w-4" />
              <span>Add 3D / GLB</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => vidRef.current?.click()}
              className="neha-3d-btn-emerald inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
            >
              <Video className="h-4 w-4" />
              <span>Add Video</span>
            </button>
            <button
              type="button"
              disabled={saving || avatar.kind === 'default'}
              onClick={() => void handleReset()}
              className="neha-3d-btn inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold text-slate-100 disabled:opacity-45"
            >
              <RotateCcw className="h-4 w-4" />
              <span>RESET</span>
            </button>
          </div>

          {status ? (
            <p className="rounded-lg border border-cyan-400/30 bg-cyan-950/25 px-3 py-1.5 text-xs text-cyan-200">
              {status}
            </p>
          ) : null}
        </div>
      </div>

      {/* Saved Avatar Gallery with SELECT buttons */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">
            Added Avatars ({library.length})
          </h3>
          {avatar.kind === 'default' ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
              <Upload className="h-3.5 w-3.5" /> Original Portrait Active
            </span>
          ) : null}
        </div>

        {library.length === 0 ? (
          <div className="neha-3d-card rounded-2xl border-dashed p-6 text-center text-xs text-slate-400">
            No custom avatars added yet. Tap <strong>Add Image</strong>, <strong>Add 3D / GLB</strong>, or <strong>Add Video</strong> above — then tap <strong>SELECT</strong> to display it as NEHA&rsquo;s avatar.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {library.map((item) => {
              const url = previewUrls.get(item.id) || '';
              const isSelected = avatar.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`neha-3d-card flex flex-col overflow-hidden rounded-2xl ${
                    isSelected ? 'ring-2 ring-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.4)]' : ''
                  }`}
                >
                  <div className="relative aspect-[868/616] w-full overflow-hidden bg-[#050816]">
                    {item.kind === 'video' && url ? (
                      <video
                        src={url}
                        muted
                        loop
                        playsInline
                        autoPlay
                        className="h-full w-full object-cover object-top"
                      />
                    ) : item.kind === 'model3d' && url ? (
                      <Avatar3DViewer url={url} name={item.name} compact className="h-full w-full" />
                    ) : url ? (
                      <img
                        src={url}
                        alt={item.name}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : null}
                    <span className="absolute left-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-200 backdrop-blur-sm">
                      {item.kind === 'model3d' ? '3D GLB' : item.kind}
                    </span>
                    {isSelected ? (
                      <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-emerald-500/90 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-950">
                        <Check className="h-3 w-3" /> ACTIVE
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
                    <div>
                      <p className="truncate text-xs font-semibold text-white" title={item.name}>
                        {item.name}
                      </p>
                      <p className="font-mono-tabular text-[10px] text-slate-400">
                        {formatBytes(item.sizeBytes)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={saving || isSelected}
                        onClick={() => void handleSelectItem(item)}
                        className={`flex-1 min-h-[36px] rounded-xl px-3 text-xs font-bold ${
                          isSelected
                            ? 'neha-3d-btn-emerald opacity-95'
                            : 'neha-3d-btn-cyan'
                        }`}
                      >
                        {isSelected ? 'ACTIVE' : 'SELECT'}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteItem(item)}
                        aria-label={`Delete ${item.name}`}
                        className="neha-3d-btn-danger inline-flex h-9 w-9 items-center justify-center rounded-xl"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
