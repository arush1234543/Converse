import { request } from "../socket/socket.js";

// Sends a file in chunks over the socket. Returns the upload id to attach.
export async function uploadFile(conversationId, file, { onProgress, signal }) {
  const { uploadId, chunkSize } = await request("media:upload-start", {
    conversationId,
    name: file.name || "file",
    mime: file.type || "application/octet-stream",
    size: file.size,
  });
  try {
    for (let index = 0; index * chunkSize < file.size; index += 1) {
      signal?.throwIfAborted();
      const data = await file
        .slice(index * chunkSize, (index + 1) * chunkSize)
        .arrayBuffer();
      const { received } = await request(
        "media:upload-chunk",
        { uploadId, index, data },
        60_000,
      );
      onProgress?.(received / file.size);
    }
    signal?.throwIfAborted();
    await request("media:upload-complete", { uploadId });
    return uploadId;
  } catch (error) {
    request("media:upload-failed", { uploadId }).catch(() => {});
    throw error;
  }
}

const loaded = (element, event, url) =>
  new Promise((resolve) => {
    const done = () => resolve(element);
    element.addEventListener(event, done, { once: true });
    element.addEventListener("error", done, { once: true });
    setTimeout(done, 4000);
    element.src = url;
  });

// Size and length, so the chat can reserve the right space before loading.
export async function mediaDetails(file, url) {
  if (file.type.startsWith("image/")) {
    const image = await loaded(new Image(), "load", url);
    return { width: image.naturalWidth, height: image.naturalHeight };
  }
  if (file.type.startsWith("video/")) {
    const video = document.createElement("video");
    video.preload = "metadata";
    await loaded(video, "loadedmetadata", url);
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      duration: Number.isFinite(video.duration) ? video.duration : undefined,
    };
  }
  return {};
}
