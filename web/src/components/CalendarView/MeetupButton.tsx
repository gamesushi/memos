import { Button, Dialog, Spinner } from "@usememos/ui";
import { UsersRoundIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { FanLocale } from "@/lib/fan-locale";
import { meetupCopy } from "@/lib/fan-meetups";

const MeetupBoard = lazy(() => import("./MeetupBoard"));

export function MeetupButton({
  parent,
  viewer,
  lang,
  compact = false,
}: {
  parent: string;
  viewer: string;
  lang: FanLocale;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const l = meetupCopy[lang];
  return (
    <>
      <Button variant="ghost" size="sm" icon={<UsersRoundIcon />} aria-label={l.board} onClick={() => setOpen(true)}>
        {compact && lang === "en" ? "Meet" : l.board}
      </Button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        {open && (
          <Suspense
            fallback={
              <Dialog.Popup>
                <Dialog.Title>{l.board}</Dialog.Title>
                <Spinner />
              </Dialog.Popup>
            }
          >
            <MeetupBoard key={viewer + ":" + parent} parent={parent} viewer={viewer} lang={lang} />
          </Suspense>
        )}
      </Dialog.Root>
    </>
  );
}
