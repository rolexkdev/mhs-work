export async function copyHtmlAndPlain(
  htmlText: string,
  plain: string,
): Promise<boolean> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([htmlText], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
    return true;
  } catch {
    // Fallback for browsers that restrict the async clipboard API.
    let handled = false;
    const onCopy = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/html", htmlText);
      e.clipboardData.setData("text/plain", plain);
      handled = true;
    };
    document.addEventListener("copy", onCopy, { once: true });
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    } finally {
      document.removeEventListener("copy", onCopy);
    }
    return ok && handled;
  }
}
