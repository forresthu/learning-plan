// Images from the clipboard, as files ready to upload.

const pad = (n: number) => String(n).padStart(2, "0");

/** Screenshots and copied images arrive without a useful name ("image.png"), so name them by date and time. */
function nameImages(images: Blob[]): File[] {
  const d = new Date();
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
  return images.map((img, i) => {
    if (img instanceof File && img.name && !/^image\.\w+$/i.test(img.name)) return img;
    const ext = img.type.slice("image/".length).replace("jpeg", "jpg").replace(/\+.*$/, "");
    return new File([img], `Pasted image ${stamp}${images.length > 1 ? ` (${i + 1})` : ""}.${ext}`, { type: img.type });
  });
}

/**
 * Images in a paste event. Empty if the paste should go ahead as usual: there is no image, or it is text going into a
 * text field (Word and Excel put a picture of the copied text on the clipboard too).
 */
export function imagesFromPaste(e: ClipboardEvent): File[] {
  if (!e.clipboardData || e.defaultPrevented) return [];
  const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
  const inTextField = e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]") !== null;
  if (inTextField && e.clipboardData.getData("text/plain").trim()) return [];
  return nameImages(images);
}

export const canReadClipboard = () => typeof navigator.clipboard?.read === "function";

/** Images on the clipboard, for a "Paste" button (phones have no Ctrl+V). The browser may ask for permission. */
export async function readClipboardImages(): Promise<File[]> {
  let items: ClipboardItem[];
  try {
    items = await navigator.clipboard.read();
  } catch {
    throw new Error("The browser didn't allow reading the clipboard. Allow it and try again, press Ctrl+V (⌘V on a Mac), or use Upload.");
  }
  const images: Blob[] = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) images.push(await item.getType(type));
  }
  if (images.length === 0) throw new Error("There's no image on the clipboard. Copy an image or take a screenshot first.");
  return nameImages(images);
}
