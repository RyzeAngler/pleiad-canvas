import { useEffect, useRef, useState } from "react";
import { Paperclip, Plus, X } from "@phosphor-icons/react";
import { ROLE_LABELS, type LaunchpadAsset } from "@/features/launchpad/model/launchpad-draft";
import type { SetupReference } from "@/lib/domain/setup";

function AssetThumbnail({
  asset,
  locked,
  onCycle,
  onRemove,
}: {
  asset: LaunchpadAsset;
  locked: boolean;
  onCycle: () => void;
  onRemove: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(asset.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [asset.file]);

  return (
    <div className={`launchpad-asset role-${asset.role}`}>
      <img src={url} alt={asset.file.name} />
      <button
        type="button"
        disabled={locked}
        className="launchpad-asset-role"
        title="点击切换素材角色（商品原图 / 风格参考 / 人物参考）"
        aria-label={`${asset.file.name}：${ROLE_LABELS[asset.role]}，切换角色`}
        onClick={onCycle}
      >
        {ROLE_LABELS[asset.role]}
      </button>
      <button
        type="button"
        disabled={locked}
        className="launchpad-asset-remove"
        aria-label={`移除 ${asset.file.name}`}
        onClick={onRemove}
      >
        <X size={12} />
      </button>
    </div>
  );
}

export function LaunchpadAssets({
  assets,
  busy,
  locked,
  onAdd,
  onCycle,
  onRemove,
}: {
  assets: LaunchpadAsset[];
  busy: boolean;
  locked: boolean;
  onAdd: (files: File[], role: SetupReference) => void;
  onCycle: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hasAssets = assets.length > 0;

  return (
    <div className={hasAssets ? "launchpad-assets has-items" : "launchpad-assets"}>
      {assets.map((asset) => (
        <AssetThumbnail
          key={asset.id}
          asset={asset}
          locked={locked || busy}
          onCycle={() => onCycle(asset.id)}
          onRemove={() => onRemove(asset.id)}
        />
      ))}
      <button
        type="button"
        className={hasAssets ? "launchpad-add-tile" : "launchpad-upload-chip"}
        aria-label={hasAssets ? "再添图" : "选择参考图片"}
        title="上传商品或参考图（支持拖拽或粘贴，上传后点角标可切换角色）"
        disabled={busy || locked}
        onClick={() => input.current?.click()}
      >
        {hasAssets ? <Plus size={18} aria-hidden="true" /> : <Paperclip size={15} aria-hidden="true" />}
        <span>{hasAssets ? "再添图" : "传图"}</span>
      </button>
      <input
        className="sr-only"
        ref={input}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        aria-label="首页选择参考图片"
        disabled={busy}
        onChange={(event) => {
          onAdd(Array.from(event.target.files ?? []), "product");
          event.target.value = "";
        }}
      />
    </div>
  );
}
