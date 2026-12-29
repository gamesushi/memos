import { Button, Dialog, Spinner } from "@usememos/ui";
import { TicketIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useReachability } from "@/hooks/useReachability";
import { type FanLocale, fanCopy } from "@/lib/fan-locale";
import { formatSpaceUidForDisplay, getDuplicateSpaceTitles } from "@/lib/space-display";

import { StageHeading } from "./StarStage";

const FanProfile = lazy(() => import("./FanProfile"));

type Props = {
  viewer: string;
  parent?: string;
  user?: string;
  spaces?: readonly { name: string; title: string }[];
  lang: FanLocale;
  compactLabel?: string;
  onEvent?: (start: string, uid: string) => void;
};

export function FanProfileButton({ viewer, parent, user = "", spaces = [], lang, onEvent, compactLabel }: Props) {
  const offline = useReachability() === "unreachable";
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  const space = parent || spaces.find((s) => s.name === chosen)?.name || spaces[0]?.name;
  if (!space || !viewer) return null;
  const title = user && user !== viewer ? fanCopy[lang].memberHistory : fanCopy[lang].historyTitle;
  const duplicate = getDuplicateSpaceTitles(spaces);
  return (
    <>
      <Button
        variant={compactLabel ? "ghost" : "neutral"}
        size="sm"
        shape="pill"
        aria-label={title}
        icon={<TicketIcon />}
        disabled={offline}
        onClick={() => setOpen(true)}
      >
        {compactLabel ?? title}
      </Button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Popup variant="bare" className="star-panel w-[46rem]">
          <StageHeading title={title} close={fanCopy[lang].close} description={fanCopy[lang].separate} />
          <div className="flex min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain break-words p-4 sm:px-7 sm:py-5 [&>*]:shrink-0">
            {!parent && (
              <div className="star-chips flex max-h-28 shrink-0 flex-wrap gap-1 overflow-y-auto">
                {spaces.map((s) => (
                  <Button
                    key={s.name}
                    size="sm"
                    className="max-w-full"
                    variant={space === s.name ? "primary" : "ghost"}
                    aria-pressed={space === s.name}
                    onClick={() => setChosen(s.name)}
                  >
                    <span className="truncate">
                      {s.title}
                      {duplicate.has(s.title) ? " · " + formatSpaceUidForDisplay(s.name) : ""}
                    </span>
                  </Button>
                ))}
              </div>
            )}
            {open && (
              <Suspense fallback={<Spinner />}>
                <FanProfile
                  key={JSON.stringify([space, viewer, user])}
                  viewer={viewer}
                  parent={space}
                  initialUser={user}
                  lang={lang}
                  onEvent={
                    onEvent
                      ? (start, uid) => {
                          setOpen(false);
                          onEvent(start, uid);
                        }
                      : undefined
                  }
                />
              </Suspense>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Root>
    </>
  );
}
