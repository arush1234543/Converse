import { useState } from "react";
import {
  Download,
  File as FileIcon,
  FileAudio,
  FileText,
  ImageOff,
  LoaderCircle,
  Play,
} from "lucide-react";
import { downloadFile } from "../../chat/files.js";
import { fileSize } from "../../chat/format.js";
import useFileUrl from "./useFileUrl.js";

const Picture = ({ message, onView }) => {
  const { url, failed } = useFileUrl(message);
  const { width, height, name } = message.attachment;
  // Reserve the right space before the image arrives, so nothing jumps.
  const scale = width && height ? Math.min(1, 280 / width, 320 / height) : 0;
  const style = scale
    ? { width: Math.max(140, width * scale), aspectRatio: `${width} / ${height}` }
    : { width: 240, height: 180 };

  return (
    <button
      type="button"
      onClick={() => url && onView({ url, message })}
      style={style}
      aria-label={`Open ${name}`}
      className="grid max-w-full cursor-zoom-in place-items-center overflow-hidden rounded-xl bg-current/10"
    >
      {url ? (
        <img src={url} alt={name} className="size-full object-cover" />
      ) : failed ? (
        <ImageOff className="size-6 opacity-60" />
      ) : (
        <LoaderCircle className="size-5 animate-spin opacity-60" />
      )}
    </button>
  );
};

// Video and audio are only downloaded when someone presses play.
const Playable = ({ message, video }) => {
  const [wanted, setWanted] = useState(false);
  const { url } = useFileUrl(message, wanted);
  const { name, size } = message.attachment;

  if (url) {
    return video ? (
      <video src={url} controls autoPlay={wanted} playsInline className="max-h-80 w-72 max-w-full rounded-xl bg-black" />
    ) : (
      <audio src={url} controls autoPlay={wanted} className="w-64 max-w-full" />
    );
  }
  const Icon = wanted ? LoaderCircle : video ? Play : FileAudio;
  return (
    <button
      type="button"
      onClick={() => setWanted(true)}
      className={`flex w-64 max-w-full cursor-pointer items-center gap-3 rounded-xl bg-current/10 p-3 text-left ${video ? "aspect-video flex-col justify-center" : ""}`}
    >
      <Icon className={`size-6 shrink-0 ${wanted ? "animate-spin" : ""}`} />
      <span className="min-w-0 max-w-full">
        <span className="block truncate text-[13px] font-semibold">{name}</span>
        <span className="block text-xs opacity-60">{fileSize(size)}</span>
      </span>
    </button>
  );
};

const Document = ({ message, onError }) => {
  const [busy, setBusy] = useState(false);
  const { name, size, mime } = message.attachment;
  const Icon = mime.startsWith("text/") || mime === "application/pdf" ? FileText : FileIcon;

  const download = async () => {
    setBusy(true);
    try {
      await downloadFile(message);
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={download}
      disabled={busy || Boolean(message.status)}
      className="flex w-64 max-w-full cursor-pointer items-center gap-3 rounded-xl bg-current/10 p-3 text-left disabled:cursor-default"
    >
      <Icon className="size-7 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{name}</span>
        <span className="block text-xs opacity-60">{fileSize(size)}</span>
      </span>
      {!message.status &&
        (busy ? (
          <LoaderCircle className="size-4 shrink-0 animate-spin" />
        ) : (
          <Download className="size-4 shrink-0" />
        ))}
    </button>
  );
};

const SHOWN_IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const Attachment = ({ message, onView, onError }) => {
  const { mime } = message.attachment;
  if (SHOWN_IMAGES.includes(mime)) return <Picture message={message} onView={onView} />;
  if (mime === "video/mp4" || mime === "video/webm") return <Playable message={message} video />;
  if (mime.startsWith("audio/")) return <Playable message={message} />;
  return <Document message={message} onError={onError} />;
};

export default Attachment;
