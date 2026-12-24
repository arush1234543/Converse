import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { gsap, reducedMotion, useGSAP } from "../../lib/motion.js";
import { iconButton } from "./styles.js";

// A native <dialog>, so focus trapping and Escape work out of the box.
const Modal = ({ title, onClose, children, wide = false, footer }) => {
  const ref = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.from(panel.current, {
        y: 18,
        scale: 0.97,
        autoAlpha: 0,
        duration: 0.35,
        ease: "power3.out",
        clearProps: "all",
      });
    },
    { scope: ref },
  );

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto max-h-[88dvh] overflow-visible bg-transparent p-0 text-ink backdrop:bg-black/60 backdrop:backdrop-blur-[2px] ${wide ? "w-[min(40rem,calc(100vw-1.5rem))]" : "w-[min(28rem,calc(100vw-1.5rem))]"}`}
    >
      <div
        ref={panel}
        className="flex max-h-[88dvh] flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line py-2.5 pl-5 pr-2.5">
          <h2 className="truncate font-display text-base font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={iconButton}
          >
            <X className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-line p-4">{footer}</div>}
      </div>
    </dialog>
  );
};

export default Modal;
