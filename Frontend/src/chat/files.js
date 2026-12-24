// Attachments need the access token, so they are fetched and shown through
// object URLs, which are kept for as long as the page is open.
import { api } from "../api/client.js";
import { request } from "../socket/socket.js";

const cache = new Map(); // message id -> Promise<object URL>

// `clientMessageId` finds the local copy of something sent from this device.
export const fileUrl = (messageId, clientMessageId) => {
  const local = cache.get(clientMessageId);
  if (local) return local;
  if (!cache.has(messageId)) {
    cache.set(
      messageId,
      api
        .get(`/messages/${messageId}/file`, { responseType: "blob" })
        .then(({ data }) => URL.createObjectURL(data))
        .catch((error) => {
          cache.delete(messageId);
          throw error;
        }),
    );
  }
  return cache.get(messageId);
};

// What we just sent is already on this device: no need to download it.
export const rememberFile = (messageId, url) =>
  cache.set(messageId, Promise.resolve(url));

export const clearFiles = () => {
  for (const pending of cache.values()) {
    pending.then(URL.revokeObjectURL).catch(() => {});
  }
  cache.clear();
};

export async function downloadFile(message) {
  // Lets the sender know it was downloaded.
  await request("media:download", { messageId: message.id });
  const link = document.createElement("a");
  link.href = await fileUrl(message.id, message.clientMessageId);
  link.download = message.attachment.name;
  document.body.append(link);
  link.click();
  link.remove();
}
