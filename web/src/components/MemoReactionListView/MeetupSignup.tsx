import { Button } from "@usememos/ui";
import { UsersRoundIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePassedTime } from "@/hooks/usePassedTime";
import { fanLocale } from "@/lib/fan-locale";
import { CLOSE, JOIN, meetupCopy, signupState } from "@/lib/fan-meetups";
import { extractUsernameFromName } from "@/lib/resource-names";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useReactionActions } from "./hooks";

export function MeetupSignup({ memo, viewer, deadline }: { memo: Memo; viewer: string; deadline: number }) {
  const actions = useReactionActions({ memo });
  const { i18n } = useTranslation();
  const l = meetupCopy[fanLocale(i18n.language)];
  const [show, setShow] = useState(false);
  const { people, closed } = signupState(memo);
  const expired = usePassedTime(deadline);
  const joined = people.has(viewer);
  const accepting = !closed && !expired;
  return (
    <div className="flex w-full flex-col gap-2 rounded-mu-xl bg-mu-well p-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button
          size="sm"
          variant="ghost"
          className="min-h-11"
          icon={<UsersRoundIcon />}
          disabled={!people.size}
          aria-expanded={show}
          onClick={() => setShow(!show)}
        >
          {people.size}
          {l.signupSuffix}
        </Button>
        {!accepting && <span className="mu-caption text-mu-text-secondary">{l.closed}</span>}
        {(joined || accepting) && (
          <Button
            size="sm"
            className="min-h-11 px-3"
            variant={joined ? "neutral" : "primary"}
            disabled={actions.isPending || !(joined ? actions.canWithdraw : actions.canReact)}
            onClick={() => {
              if (joined || (Date.now() < deadline && !closed)) actions.handleReactionClick(JOIN);
            }}
          >
            {joined ? l.cancel : l.join}
          </Button>
        )}
      </div>
      {show && people.size > 0 && (
        <p className="mu-body max-h-36 overflow-y-auto wrap-anywhere px-1">
          {Array.from(people, (name) => "@" + extractUsernameFromName(name)).join(" · ")}
        </p>
      )}
      {accepting && !joined && <span className="mu-caption px-1 text-mu-text-secondary">{l.privacy}</span>}
      {viewer === memo.creator && !expired && (
        <Button
          size="sm"
          variant="ghost"
          className="min-h-10 self-end"
          disabled={actions.isPending || !actions.canReact}
          onClick={() => actions.handleReactionClick(CLOSE)}
        >
          {closed ? l.reopen : l.close}
        </Button>
      )}
    </div>
  );
}
