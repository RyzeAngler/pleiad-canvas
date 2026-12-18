import { z } from "zod";
import { publicationPlainText } from "@/lib/domain/publication-text";

const layerSchema = z.object({
  layer_id: z.string(),
  kind: z.enum(["title", "subtitle", "selling_point"]),
  text: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  font_size: z.number(),
  line_height: z.number().optional(),
  font_family: z.enum(["sans", "serif"]),
  color: z.string(),
  align: z.enum(["left", "center", "right"]),
});
const artworkSchema = z.object({
  artwork_id: z.string(),
  title: z.string(),
  asset_version_id: z.string(),
  layers: z.array(layerSchema).default([]),
});
export const deliverySchema = z
  .object({
    delivery_id: z.string(),
    execution_id: z.string(),
    title: z.string(),
    revision: z.number(),
    publication_text: z.string(),
    publication_format: z.literal("plain").optional(),
    artworks: z.array(artworkSchema).default([]),
  })
  .transform((value) => ({
    ...value,
    publication_text:
      value.publication_format === "plain"
        ? value.publication_text
        : publicationPlainText(value.publication_text),
    publication_format: "plain" as const,
  }));
export type Delivery = z.infer<typeof deliverySchema>;
export type Artwork = Delivery["artworks"][number];

// eslint-disable-next-line no-control-regex
const UNSAFE_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f]+/g;

export function artworkDownloadFilename(artwork: Pick<Artwork, "artwork_id" | "title">): string {
  const cleaned = artwork.title
    .replace(UNSAFE_FILENAME_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 80)
    .trim();
  return `${cleaned || artwork.artwork_id}.png`;
}
