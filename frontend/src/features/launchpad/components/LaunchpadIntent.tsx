import { useEffect, useRef, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import type { LaunchpadState } from "@/features/launchpad/model/launchpad-draft";
import { CHANNEL_LABELS, OVERLAY_LABELS, PERSON_LABELS } from "@/lib/domain/setup";

const ASPECT_OPTIONS = ["", "1:1", "4:5", "3:4", "2:3", "9:16", "4:3", "3:2", "16:9"] as const;

export function LaunchpadIntent({
  state,
  disabled,
  onChange,
}: {
  state: LaunchpadState;
  disabled: boolean;
  onChange: (patch: Partial<LaunchpadState>) => void;
}) {
  const settings = state.settings;
  const [channelsOpen, setChannelsOpen] = useState(false);
  const channelBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!channelsOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (channelBox.current && event.target instanceof Node && !channelBox.current.contains(event.target)) {
        setChannelsOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setChannelsOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [channelsOpen]);

  const selectedChannels = settings.default_channels;
  const channelText = selectedChannels.length
    ? selectedChannels
        .slice(0, 2)
        .map((channel) => CHANNEL_LABELS[channel as keyof typeof CHANNEL_LABELS] ?? channel)
        .join(" · ") + (selectedChannels.length > 2 ? ` +${selectedChannels.length - 2}` : "")
    : "待选";

  return (
    <div className="launchpad-intent">
      <label className={`launchpad-pill${settings.default_person_mode !== "none" ? " is-active" : ""}`}>
        <span className="launchpad-pill-prefix">人物：</span>
        <select
          aria-label="人物模式"
          disabled={disabled}
          value={settings.default_person_mode}
          onChange={(event) =>
            onChange({
              settings: {
                ...settings,
                default_person_mode: event.target.value as typeof settings.default_person_mode,
              },
            })
          }
        >
          {Object.entries(PERSON_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <CaretDown size={12} className="launchpad-pill-caret" aria-hidden="true" />
      </label>

      <div className="launchpad-channel-wrap" ref={channelBox}>
        <button
          type="button"
          className={`launchpad-pill${selectedChannels.length > 0 ? " is-active" : ""}`}
          aria-expanded={channelsOpen}
          aria-haspopup="true"
          disabled={disabled}
          onClick={() => setChannelsOpen((open) => !open)}
        >
          <span>渠道：{channelText}</span>
          <CaretDown size={12} className="launchpad-pill-caret" aria-hidden="true" />
        </button>
        {channelsOpen && (
          <div className="launchpad-channels" role="group" aria-label="目标发布渠道">
            <span className="launchpad-channels-heading">目标发布渠道（多选）</span>
            {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
              <label key={value}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={selectedChannels.includes(value)}
                  onChange={(event) =>
                    onChange({
                      settings: {
                        ...settings,
                        default_channels: event.target.checked
                          ? [...selectedChannels, value]
                          : selectedChannels.filter((item) => item !== value),
                      },
                    })
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      <label className={`launchpad-pill${settings.text_overlay_preference !== "auto" ? " is-active" : ""}`}>
        <span className="launchpad-pill-prefix">叠字：</span>
        <select
          aria-label="叠字偏好"
          disabled={disabled}
          value={settings.text_overlay_preference}
          onChange={(event) =>
            onChange({
              settings: {
                ...settings,
                text_overlay_preference: event.target.value as typeof settings.text_overlay_preference,
              },
            })
          }
        >
          {Object.entries(OVERLAY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <CaretDown size={12} className="launchpad-pill-caret" aria-hidden="true" />
      </label>

      <label className={`launchpad-pill${state.aspectRatio ? " is-active" : ""}`}>
        <span className="launchpad-pill-prefix">比例：</span>
        <select
          aria-label="画面比例"
          disabled={disabled}
          value={state.aspectRatio ?? ""}
          onChange={(event) =>
            onChange({
              aspectRatio: (event.target.value || null) as LaunchpadState["aspectRatio"],
            })
          }
        >
          {ASPECT_OPTIONS.map((value) => (
            <option key={value || "auto"} value={value}>
              {value || "自动"}
            </option>
          ))}
        </select>
        <CaretDown size={12} className="launchpad-pill-caret" aria-hidden="true" />
      </label>
    </div>
  );
}
