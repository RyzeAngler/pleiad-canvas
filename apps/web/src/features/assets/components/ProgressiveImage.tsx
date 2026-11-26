import { CircleNotch } from "@phosphor-icons/react";
import { useState, type ImgHTMLAttributes } from "react";

type ImageState = "loading" | "loaded" | "error";

export function ProgressiveImage({
  src,
  className = "",
  loadingLabel = "正在加载图片",
  errorLabel = "图片加载失败",
  onLoad,
  onError,
  ...props
}: ImgHTMLAttributes<HTMLImageElement> & {
  src: string;
  loadingLabel?: string;
  errorLabel?: string;
}) {
  const [result, setResult] = useState<{ src: string; state: ImageState }>({
    src,
    state: "loading",
  });
  const state = result.src === src ? result.state : "loading";

  return (
    <>
      {state === "loading" && (
        <span className="progressive-image-placeholder" role="status">
          <CircleNotch size={18} className="spinning" />
          {loadingLabel}
        </span>
      )}
      <img
        {...props}
        src={src}
        className={`progressive-image ${className}`.trim()}
        data-image-state={state}
        onLoad={(event) => {
          setResult({ src, state: "loaded" });
          onLoad?.(event);
        }}
        onError={(event) => {
          setResult({ src, state: "error" });
          onError?.(event);
        }}
      />
      {state === "error" && (
        <span className="progressive-image-error" role="alert">
          {errorLabel}
        </span>
      )}
    </>
  );
}
