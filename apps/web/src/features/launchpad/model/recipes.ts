import { CheckCircle, ImageSquare, PencilLine, Star } from "@phosphor-icons/react";
import type { TurnOverrides } from "../../../shared/api/index";

export const LAUNCH_RECIPES = [
  { id: "studio", label: "极简棚拍主图", badge: "1:1 · 主图", desc: "预填主视觉构图与留白叠字", icon: ImageSquare, tone: "blue",
    prompt: "请根据商品实拍制作一张极简棚拍电商主图，保留商品外观与包装细节，突出商品主体，留出标题叠字区域。未经确认的卖点先向我核实。",
    channels: ["ecommerce_main"], aspectRatio: "1:1", textOverlay: "with_text",
    defaultPrompt: "极简棚拍，干净背景，柔和侧光，主体清晰，真实材质与接触阴影，留白构图，不改动商品结构。" },
  { id: "social", label: "小红书种草图文", badge: "3:4 · 种草", desc: "自然氛围封面 + 去 AI 腔正文", icon: PencilLine, tone: "violet",
    prompt: "请根据商品实拍制作小红书种草封面，并撰写自然、具体的分享正文。用真实可见的细节讲清使用场景，不虚构使用体验和功效，不堆砌夸张形容词。",
    channels: ["xiaohongshu"], aspectRatio: "3:4", textOverlay: "with_text",
    defaultPrompt: "自然生活场景，柔和窗光，真实物件比例，竖版留白，低饱和色彩，以商品为视觉重心。" },
  { id: "launch", label: "新品全套上新", badge: "全套上新", desc: "电商主图 + 社媒封面 + 完整文案", icon: Star, tone: "amber",
    prompt: "请根据商品实拍策划一套新品上新图文，包括电商主图、小红书封面和对应发布文案。各渠道保持统一视觉风格与商品身份，先核实卖点和品牌边界，再开展创作。",
    channels: ["ecommerce_main", "xiaohongshu"], aspectRatio: "3:4", textOverlay: "with_text",
    defaultPrompt: "统一上新视觉，简洁高级的商品摄影，自然光影与细腻材质，主体完整，标题与正文层级清晰，跨图保持配色一致。" },
  { id: "audit", label: "实拍卖点核对", badge: "纯分析", desc: "识别实拍细节并输出卖点清单", icon: CheckCircle, tone: "green",
    prompt: "请仅分析商品实拍，列出可直接观察的外观、材质与包装细节，以及需要我核实的参数和卖点。区分事实与推测，不生成图片，不编造功效或规格。",
    channels: [], aspectRatio: null, textOverlay: "auto",
    defaultPrompt: "仅依据实拍核对商品身份、结构与可见细节，不扩写未经确认的规格、成分或功效，不启动图片生成。" },
] satisfies { id: string; label: string; badge: string; desc: string; icon: typeof Star; tone: string;
  prompt: string; channels: string[]; aspectRatio: TurnOverrides["aspect_ratio"];
  textOverlay: NonNullable<TurnOverrides["text_overlay_preference"]>; defaultPrompt: string }[];

export type LaunchRecipe = typeof LAUNCH_RECIPES[number];
