import { Button, Dialog, Spinner } from "@usememos/ui";
import { lazy, Suspense, useState } from "react";
import { formatSpaceUidForDisplay, getDuplicateSpaceTitles } from "@/lib/space-display";

const FanProfile = lazy(() => import("./FanProfile"));

type Props = {
  viewer: string;
  parent?: string;
  user?: string;
  spaces?: readonly { name: string; title: string }[];
  zh: boolean;
  onEvent?: (start: string, uid: string) => void;
};

export function FanProfileButton({ viewer, parent, user = "", spaces = [], zh, onEvent }: Props) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  const space = parent || spaces.find((s) => s.name === chosen)?.name || spaces[0]?.name;
  if (!space || !viewer) return null;
  const title = user && user !== viewer ? (zh ? "群友足迹" : "Member history") : zh ? "我的追星足迹" : "My fan profile";
  const duplicate = getDuplicateSpaceTitles(spaces);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {title}
      </Button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Popup closeLabel={zh ? "关闭" : "Close"}>
          <div className="flex min-w-0 max-h-[78dvh] flex-col gap-3 overflow-y-auto overscroll-contain break-words">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description>
              {zh ? "各群足迹和展示设置相互独立。" : "History and sharing are separate for each space."}
            </Dialog.Description>
            {!parent && (
              <div className="flex max-h-28 shrink-0 flex-wrap gap-1 overflow-y-auto">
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
                  zh={zh}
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
