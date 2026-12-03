"use client";

import { useEffect } from "react";
import LinkExtension from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  IconBold,
  IconItalic,
  IconLink,
  IconList,
  IconListNumbers,
  IconLoader2,
  IconSend,
  IconUnderline,
} from "@tabler/icons-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { htmlToPlainText } from "@/components/campaign-builder/emailTemplateTextUtils";

type InboxReplyModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toName?: string | null;
  toEmail: string;
  fromEmail?: string | null;
  subject: string;
  sending: boolean;
  onSend: (payload: { bodyHtml: string; bodyText: string }) => Promise<void> | void;
};

function ToolbarButton({
  active,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`rounded-md p-1.5 transition ${
        active
          ? "bg-sky-100 text-sky-800"
          : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      {children}
    </button>
  );
}

export default function InboxReplyModal({
  open,
  onOpenChange,
  toName,
  toEmail,
  fromEmail,
  subject,
  sending,
  onSend,
}: InboxReplyModalProps) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
      }),
      Placeholder.configure({
        placeholder: "Write your reply…",
      }),
    ],
    content: "<p></p>",
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none min-h-[220px] px-3 py-3 focus:outline-none text-slate-900",
      },
    },
  });

  useEffect(() => {
    if (!open || !editor) return;
    editor.commands.setContent("<p></p>");
    editor.commands.focus("end");
  }, [open, editor]);

  const handleAddLink = () => {
    if (!editor) return;
    const previous = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link URL", previous || "https://");
    if (url === null) return;
    const trimmed = url.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: trimmed })
      .run();
  };

  const handleSend = async () => {
    if (!editor || sending) return;
    const bodyHtml = editor.getHTML();
    const bodyText = htmlToPlainText(bodyHtml);
    if (!bodyText.trim()) return;
    await onSend({ bodyHtml, bodyText });
  };

  const canSend =
    !!editor && !editor.isEmpty && htmlToPlainText(editor.getHTML()).trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden border-slate-200 bg-white p-0 shadow-xl">
        <DialogHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <DialogTitle className="text-base font-semibold text-slate-900">
            Reply
          </DialogTitle>
          <DialogDescription className="space-y-1 text-sm text-slate-500">
            <span className="block truncate">
              To{" "}
              <span className="font-medium text-slate-700">
                {toName || toEmail}
              </span>
              {toName ? (
                <span className="text-slate-400"> &lt;{toEmail}&gt;</span>
              ) : null}
            </span>
            <span className="block truncate">
              Subject:{" "}
              <span className="text-slate-700">
                {subject.startsWith("Re:") ? subject : `Re: ${subject}`}
              </span>
            </span>
            {fromEmail ? (
              <span className="block truncate text-xs">From {fromEmail}</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-100 bg-slate-50 px-2 py-1.5">
              <ToolbarButton
                title="Bold"
                active={editor?.isActive("bold")}
                onClick={() => editor?.chain().focus().toggleBold().run()}
              >
                <IconBold size={16} />
              </ToolbarButton>
              <ToolbarButton
                title="Italic"
                active={editor?.isActive("italic")}
                onClick={() => editor?.chain().focus().toggleItalic().run()}
              >
                <IconItalic size={16} />
              </ToolbarButton>
              <ToolbarButton
                title="Underline"
                active={editor?.isActive("underline")}
                onClick={() => editor?.chain().focus().toggleUnderline().run()}
              >
                <IconUnderline size={16} />
              </ToolbarButton>
              <div className="mx-1 h-4 w-px bg-slate-200" />
              <ToolbarButton
                title="Bullet list"
                active={editor?.isActive("bulletList")}
                onClick={() => editor?.chain().focus().toggleBulletList().run()}
              >
                <IconList size={16} />
              </ToolbarButton>
              <ToolbarButton
                title="Numbered list"
                active={editor?.isActive("orderedList")}
                onClick={() =>
                  editor?.chain().focus().toggleOrderedList().run()
                }
              >
                <IconListNumbers size={16} />
              </ToolbarButton>
              <div className="mx-1 h-4 w-px bg-slate-200" />
              <ToolbarButton
                title="Add link"
                active={editor?.isActive("link")}
                onClick={handleAddLink}
              >
                <IconLink size={16} />
              </ToolbarButton>
            </div>
            <EditorContent editor={editor} />
          </div>
        </div>

        <DialogFooter className="border-t border-slate-200 bg-slate-50 px-5 py-3 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={sending}
            className="border-slate-200"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void handleSend()}
            disabled={!canSend || sending}
            className="bg-sky-600 text-white hover:bg-sky-700"
          >
            {sending ? (
              <IconLoader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <IconSend className="mr-1.5 h-4 w-4" />
            )}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
