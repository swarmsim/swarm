import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { t } from "./i18n.ts";

export function Art({ id }: { id: string }) {
  return (
    <img
      alt=""
      className="art"
      src={`${import.meta.env.BASE_URL}art/${id}.webp`}
    />
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // Close before removal so the browser restores focus to the opener.
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="dialogTitle">
          <h2>{title}</h2>
          <button
            className="icon"
            aria-label={t("dialog.close")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}

export function countdown(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
