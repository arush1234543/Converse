import { useRef } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext.js";
import { gsap, reducedMotion, useGSAP } from "../lib/motion.js";
import { iconButton } from "./chat/styles.js";
import Logo from "./Logo.jsx";
import LazySphere from "./three/LazySphere.jsx";

export const linkClass =
  "font-semibold text-ink underline decoration-faint underline-offset-4 transition-colors hover:decoration-ink";

const HEADLINE = "Every conversation, in one quiet place.";

const AuthLayout = ({ title, subtitle, footer, children }) => {
  const { Theme, toggleTheme } = useTheme();
  const isDark = Theme === "dark";
  const ref = useRef(null);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });
      timeline
        .from("[data-word]", { yPercent: 110, duration: 0.7, stagger: 0.05 })
        .from("[data-rise]", { y: 18, autoAlpha: 0, duration: 0.5, stagger: 0.06 }, 0.1);
    },
    { scope: ref },
  );

  return (
    <main ref={ref} className="relative grid h-dvh w-full overflow-hidden bg-page text-ink lg:grid-cols-[1.1fr_1fr]">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        className={`${iconButton} absolute! right-4 top-4 z-30 border border-line bg-surface`}
      >
        {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>

      <aside className="dotted relative hidden min-h-0 flex-col overflow-hidden border-r border-line p-10 lg:flex">
        <Logo markClass="size-9" textClass="text-xl" />
        <LazySphere className="min-h-0 w-full flex-1" />
        <h2 className="max-w-md font-display text-4xl font-semibold leading-[1.1] tracking-tight xl:text-5xl">
          {HEADLINE.split(" ").map((word, i) => (
            <span key={i} className="mr-[0.25em] inline-block overflow-hidden pb-1 align-bottom">
              <span data-word className="inline-block">{word}</span>
            </span>
          ))}
        </h2>
        <p data-rise className="mt-3 max-w-md text-sm leading-6 text-muted">
          Direct and group chats, voice and video calls, files, polls and an AI assistant.
        </p>
      </aside>

      <section className="flex h-dvh min-h-0 flex-col overflow-y-auto px-4 py-6 sm:px-8">
        <div className="m-auto w-full max-w-[400px]">
          <div data-rise className="mb-8 flex justify-center lg:hidden">
            <Logo markClass="size-10" textClass="text-2xl" />
          </div>
          <div data-rise className="mb-6">
            <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-2 text-sm leading-5 text-muted">{subtitle}</p>
          </div>
          <div data-rise>{children}</div>
          {footer && (
            <div data-rise className="mt-6 border-t border-line pt-4 text-center text-sm text-muted">
              {footer}
            </div>
          )}
        </div>
      </section>
    </main>
  );
};

export default AuthLayout;
