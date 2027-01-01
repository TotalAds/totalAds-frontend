"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Compass, X } from "lucide-react";
import { Practice } from "./Practice";
import { placeTour, type Box } from "./placement";
import "./tour.css";
import type { Tip } from "./model";

type Props = {
  hiring: boolean;
  practice: () => void;
  tips: Tip[];
  index: number;
  welcome: boolean;
  finish: string;
  move: (index: number) => void;
  close: () => void;
};

export function Walkthrough({
  hiring,
  practice,
  tips,
  index,
  welcome,
  finish,
  move,
  close,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const [person, setPerson] = useState(0);
  const [title, text, anchor] = tips[index];
  const last = index === tips.length - 1;

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    const host = dialog.current!,
      panel = card.current!,
      hole = spot.current!;
    const content = panel.firstElementChild as HTMLElement;
    const viewport = window.visualViewport;
    const selector = anchor === "dashboard" ? "funnel" : anchor;
    const target = selector
      ? document.querySelector<HTMLElement>('[data-guide="' + selector + '"]')
      : null;
    let frame = 0;
    function measure() {
      frame = 0;
      const left = viewport?.offsetLeft ?? 0,
        top = viewport?.offsetTop ?? 0;
      const view = {
        left,
        top,
        right: left + (viewport?.width ?? innerWidth),
        bottom: top + (viewport?.height ?? innerHeight),
      };
      const r = target?.getBoundingClientRect();
      let box: Box | null = null;
      if (r && r.width && r.height) {
        const clipped = {
          left: Math.max(left, r.left - 4),
          right: Math.min(view.right, r.right + 4),
          top: Math.max(top, r.top - 4),
          bottom: Math.min(view.bottom, r.bottom + 4),
        };
        if (
          clipped.right - clipped.left > 20 &&
          clipped.bottom - clipped.top > 18
        ) {
          box = clipped;
          if (
            Math.max(box.left - left, view.right - box.right) < 430 &&
            box.bottom - box.top > 110
          )
            box.bottom = box.top + 100;
        }
      }
      let pos = placeTour(view, box, 0, !box);
      // Fall back to a readable modal if the keyboard leaves too little space.
      if (box && pos.maxHeight < 230) {
        box = null;
        pos = placeTour(view, null, 0, true);
      }
      panel.style.width = pos.width + "px";
      pos = placeTour(view, box, content.scrollHeight, !box);
      panel.style.maxHeight = pos.maxHeight + "px";
      panel.style.transform = "translate3d(" + pos.x + "px," + pos.y + "px,0)";
      panel.style.setProperty("--tip", pos.arrow + "px");
      panel.dataset.side = pos.side;
      host.dataset.mode = box ? "target" : "modal";
      if (box) {
        hole.style.transform =
          "translate3d(" + box.left + "px," + box.top + "px,0)";
        hole.style.width = box.right - box.left + "px";
        hole.style.height = box.bottom - box.top + "px";
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const r = target?.getBoundingClientRect();
    if (
      r &&
      r.right > 0 &&
      r.left < innerWidth &&
      (r.top < 0 || r.bottom > innerHeight || r.right > innerWidth)
    )
      target?.scrollIntoView?.({
        block: r.height > innerHeight ? "start" : "center",
        inline: "nearest",
        behavior: "instant",
      });
    content.scrollTop = 0;
    measure();
    const ready = requestAnimationFrame(() => {
      host.dataset.ready = "true";
    });
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    if (target) observer.observe(target);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(ready);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
    };
  }, [anchor, index]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="guide-title"
      aria-describedby="guide-text"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (
          e.target instanceof HTMLElement &&
          e.target.hasAttribute("aria-pressed")
        )
          return;
        if (e.key === "ArrowLeft" && index) move(index - 1);
        if (e.key === "ArrowRight" && !last) move(index + 1);
      }}
      className="ls-tour fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent"
    >
      <div ref={spot} aria-hidden className="ls-tour-hole" />
      <div
        ref={card}
        className="ls-tour-card bg-white text-slate-900 dark:bg-slate-900 dark:text-white"
      >
        <div className="ls-tour-scroll">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-300">
            <Compass size={18} /> LeadSnipper guide
            <span className="ml-auto text-slate-500">
              {index + 1} / {tips.length}
            </span>
            <button
              aria-label="Close guide"
              onClick={close}
              className="rounded-md p-1 hover:bg-blue-100"
            >
              <X size={17} />
            </button>
          </div>
          <div className="my-4 flex gap-1" aria-hidden>
            {tips.map((_, i) => (
              <span
                key={i}
                className={
                  "h-1 flex-1 rounded-full " +
                  (i <= index ? "bg-blue-600" : "bg-slate-200")
                }
              />
            ))}
          </div>
          <div className="ls-tour-step" key={index}>
            <div aria-live="polite" aria-atomic="true">
              <h2
                id="guide-title"
                className="text-xl font-semibold tracking-tight"
              >
                {title}
              </h2>
              <p
                id="guide-text"
                className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300"
              >
                {text}
              </p>
            </div>
            {anchor && (
              <Practice
                target={anchor}
                person={person}
                select={setPerson}
                hiring={hiring}
                onPractice={practice}
              />
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
            <button
              onClick={() => (index ? move(index - 1) : close())}
              className="py-2"
            >
              {index ? "Back" : "Skip guide"}
            </button>
            <button
              onClick={() => move(index + 1)}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-white hover:bg-blue-700"
            >
              {last ? finish : welcome && !index ? "Show me around" : "Next"}{" "}
              <ArrowRight size={15} />
            </button>
          </div>
          {index > 0 && (
            <button
              onClick={close}
              className="mt-3 text-xs text-slate-500 dark:text-slate-300"
            >
              {welcome ? "Pause and resume later" : "Close lesson"}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
