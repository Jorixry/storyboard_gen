/**
 * Browser-only helpers for the creator export: 3×3 montage drawing and file
 * download. Kept apart from creator-export.ts so the package builder stays
 * pure and Node-testable.
 */
import type { AspectRatio } from "@/domain/schemas";

async function decode(bytes: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }));
}

/**
 * Draws up to nine shot images into a 3×3 grid with S-labels. Empty cells
 * stay blank. Cell size follows the board aspect ratio.
 */
export async function composeMontage(
  cells: readonly { label: string; png: Uint8Array | null }[],
  aspectRatio: AspectRatio,
): Promise<Uint8Array> {
  const cellWidth = aspectRatio === "16:9" ? 640 : 360;
  const cellHeight = aspectRatio === "16:9" ? 360 : 640;
  const caption = 32;
  const gap = 8;
  const canvas = document.createElement("canvas");
  canvas.width = cellWidth * 3 + gap * 4;
  canvas.height = (cellHeight + caption) * 3 + gap * 4;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建拼图画布");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let index = 0; index < 9; index += 1) {
    const cell = cells[index];
    const x = gap + (index % 3) * (cellWidth + gap);
    const y = gap + Math.floor(index / 3) * (cellHeight + caption + gap);
    context.fillStyle = "#e6e6e6";
    context.fillRect(x, y, cellWidth, cellHeight);
    if (cell?.png) {
      const bitmap = await decode(cell.png);
      context.drawImage(bitmap, x, y, cellWidth, cellHeight);
      bitmap.close();
    }
    if (cell) {
      context.fillStyle = "#1c1c1c";
      context.font = "bold 22px sans-serif";
      context.textBaseline = "middle";
      context.fillText(cell.label, x + 6, y + cellHeight + caption / 2);
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("拼图编码失败");
  return new Uint8Array(await blob.arrayBuffer());
}

export function downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
