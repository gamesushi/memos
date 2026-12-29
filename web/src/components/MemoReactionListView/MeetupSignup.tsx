import { Button, Spinner } from "@usememos/ui";
import { UsersRoundIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useFanMeetup } from "@/hooks/useFanSocial";
import { usePassedTime } from "@/hooks/usePassedTime";
import { fanLocale } from "@/lib/fan-locale";
import { CLOSE, JOIN, meetupCopy, parseMeetup, signupState } from "@/lib/fan-meetups";
import { socialCopy } from "@/lib/fan-social";
import { extractMemoIdFromName, extractUsernameFromName } from "@/lib/resource-names";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useReactionActions } from "./hooks";

type Props = { memo: Memo; viewer: string; deadline: number };

export function MeetupSignup(props: Props) {
  return parseMeetup(props.memo)?.moderated ? <ModeratedSignup {...props} /> : <LegacySignup {...props} />;
}

function ModeratedSignup({ memo, viewer }: Props) {
  const { i18n } = useTranslation();
  const lang = fanLocale(i18n.language);
  const l = meetupCopy[lang];
  const copy = socialCopy[lang];
  const { query, action } = useFanMeetup(viewer, memo.space ?? "", extractMemoIdFromName(memo.name), lang);
  const [show, setShow] = useState(false);
  const data = query.data;
  const past = usePassedTime(data ? Date.parse(data.meetingTime) : undefined);
  if (query.isError || query.isPaused)
    return (
      <Button variant="ghost" onClick={() => void query.refetch()}>
        {copy.unavailable} {l.retry}
      </Button>
    );
  if (!data) return <Spinner />;
  const { host, place, myStatus, closed, approved, pending } = data;
  const busy = action.isPending;
  const active = myStatus === "APPROVED" || myStatus === "PENDING";
  const accepting = !closed && !past;
  return (
    <div className="flex w-full flex-col gap-2 rounded-mu-xl bg-mu-well p-3 wrap-anywhere">
      {place ? (
        <div className="flex flex-col gap-1 rounded-mu-lg bg-mu-surface p-3">
          <span className="mu-caption text-mu-text-secondary">{l.where}</span>
          <strong className="mu-label font-bold">{place}</strong>
        </div>
      ) : (
        <p className="mu-caption text-mu-text-secondary">{copy.private}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button
          size="sm"
          variant="ghost"
          icon={<UsersRoundIcon />}
          className="min-h-11"
          disabled={!approved.length}
          aria-expanded={show}
          onClick={() => setShow(!show)}
        >
          {approved.length}
          {l.signupSuffix}
        </Button>
        {!accepting && <span className="mu-caption">{l.closed}</span>}
        {host && !past && (
          <Button size="sm" className="min-h-11" disabled={busy} onClick={() => action.mutate({ action: closed ? "REOPEN" : "CLOSE" })}>
            {closed ? l.reopen : l.close}
          </Button>
        )}
      </div>
      {show && approved.length > 0 && (
        <p className="mu-body max-h-36 overflow-y-auto">{approved.map((u) => "@" + extractUsernameFromName(u)).join(" · ")}</p>
      )}
      {host && pending.length > 0 && !past && (
        <>
          <strong className="mu-label">
            {copy.requests} ({pending.length})
          </strong>
          {pending.map((user) => (
            <div key={user} className="flex flex-wrap items-center gap-2 border-t border-mu-line pt-2">
              <span className="mu-body min-w-0 flex-1">@{extractUsernameFromName(user)}</span>
              <Button className="min-h-11" size="sm" disabled={busy} onClick={() => action.mutate({ action: "DECLINE", user })}>
                {copy.decline}
              </Button>
              <Button
                className="min-h-11"
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => action.mutate({ action: "APPROVE", user })}
              >
                {copy.approve}
              </Button>
            </div>
          ))}
        </>
      )}
      {!host && myStatus && (
        <strong className="mu-label">
          {myStatus === "APPROVED" ? copy.accepted : myStatus === "DECLINED" ? copy.declined : past ? l.closed : copy.pending}
        </strong>
      )}
      {!host && active && (
        <Button className="min-h-11" disabled={busy} onClick={() => action.mutate({ action: "WITHDRAW" })}>
          {l.cancel}
        </Button>
      )}
      {!host && !myStatus && accepting && (
        <>
          <Button className="min-h-11" variant="primary" disabled={busy} onClick={() => action.mutate({ action: "APPLY" })}>
            {copy.apply}
          </Button>
          <p className="mu-caption text-mu-text-secondary">{copy.requestHint}</p>
        </>
      )}
    </div>
  );
}

function LegacySignup({ memo, viewer, deadline }: Props) {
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
      <p className="mu-caption text-mu-text-secondary">{socialCopy[fanLocale(i18n.language)].legacy}</p>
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
