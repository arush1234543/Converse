import { useEffect, useRef } from "react";
import { Download, X } from "lucide-react";
import { downloadFile } from "../../chat/files.js";
import { gsap, reducedMotion, useGSAP } from "../../lib/motion.js";

// A picture, full screen.
const Lightbox = ({ view, onClose, onError }) => {
  const ref = useRef(null);
  const image = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  useGSAP(() => {
    if (!reducedMotion()) {
      gsap.from(image.current, { scale: 0.92, autoAlpha: 0, duration: 0.35, ease: "power3.out" });
    }
  });

  const button =
    "grid size-10 cursor-pointer place-items-center rounded-full bg-white/10 text-white hover:bg-white/20";
  return (
    <dialog
      ref={ref}
      aria-label={view.message.attachment.name}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-4 backdrop:bg-black/90 open:grid open:place-items-center"
    >
      <div className="fixed right-4 top-4 flex gap-2">
        {!view.message.status && (
          <button
            type="button"
            aria-label="Download"
            className={button}
            onClick={() => downloadFile(view.message).catch((e) => onError(e.message))}
          >
            <Download className="size-5" />
          </button>
        )}
        <button type="button" aria-label="Close" className={button} onClick={onClose}>
          <X className="size-5" />
        </button>
      </div>
      <img
        ref={image}
        src={view.url}
        alt={view.message.attachment.name}
        className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
      />
    </dialog>
  );
};

export default Lightbox;
