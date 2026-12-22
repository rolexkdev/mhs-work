"use client";

import { Fragment, useMemo } from "react";
import { cn } from "@/lib/utils";
import type { Profile } from "@/types/database";
import { parseComment, type InlineNode } from "@/modules/tasks/comment-format";
import { splitMentionSegments } from "./mention-utils";

type MentionProfile = Pick<Profile, "id" | "full_name" | "email">;

function Inline({
  nodes,
  mentionedIds,
  profiles,
}: {
  nodes: InlineNode[];
  mentionedIds: string[];
  profiles: MentionProfile[];
}) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case "text":
            return (
              <Fragment key={i}>
                {splitMentionSegments(n.text, mentionedIds, profiles).map(
                  (seg, j) =>
                    seg.mentioned ? (
                      <span
                        key={j}
                        className="rounded bg-primary/10 px-1 font-medium text-primary"
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <Fragment key={j}>{seg.text}</Fragment>
                    ),
                )}
              </Fragment>
            );
          case "code":
            return (
              <code
                key={i}
                className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
              >
                {n.text}
              </code>
            );
          case "link":
            return (
              <a
                key={i}
                href={n.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:opacity-80"
              >
                {n.href}
              </a>
            );
          default: {
            const Tag =
              n.type === "bold" ? "strong" : n.type === "italic" ? "em" : "s";
            return (
              <Tag key={i} className={n.type === "bold" ? "font-semibold" : undefined}>
                <Inline
                  nodes={n.children}
                  mentionedIds={mentionedIds}
                  profiles={profiles}
                />
              </Tag>
            );
          }
        }
      })}
    </>
  );
}

/** Renders a comment's formatting (see comment-format.ts) and @mentions. */
export function FormattedComment({
  content,
  mentionedIds = [],
  profiles = [],
  className,
}: {
  content: string;
  mentionedIds?: string[];
  profiles?: MentionProfile[];
  className?: string;
}) {
  const blocks = useMemo(() => parseComment(content), [content]);
  const props = { mentionedIds, profiles };

  return (
    <div className={cn("whitespace-pre-wrap break-words text-sm", className)}>
      {blocks.map((b, i) => {
        if (b.type === "line") {
          return (
            <div key={i}>
              {b.children.length ? <Inline nodes={b.children} {...props} /> : <br />}
            </div>
          );
        }
        const List = b.type === "ul" ? "ul" : "ol";
        return (
          <List
            key={i}
            start={b.type === "ol" ? b.start : undefined}
            className={cn(
              "my-0.5 space-y-0.5 pl-5",
              b.type === "ul" ? "list-disc" : "list-decimal",
            )}
          >
            {b.items.map((item, j) => (
              <li key={j}>
                <Inline nodes={item} {...props} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
