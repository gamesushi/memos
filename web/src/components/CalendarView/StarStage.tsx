import { Button, Dialog } from "@usememos/ui";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import "./starmeet.css";

export function StarStage({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const japanese = i18n.language?.startsWith("ja");
  return (
    <div className="star-stage">
      <div className="star-copy">
        <div className="star-wordmark flex w-max items-center whitespace-nowrap">
          <svg viewBox="0 0 40 36" aria-hidden="true" className="h-8 w-9">
            <path fill="#ffdf72" d="M20 0 25 12 38 13 28 22 31 35 20 28 9 35 12 22 2 13 15 12Z" />
            <path d="M8 17C-13 39 48 14 35 8" className="stroke-[2.5]" stroke="white" fill="none" strokeLinecap="round" />
          </svg>
          {japanese ? (
            <span className="flex flex-col items-start">
              <span className="mu-heading font-bold tracking-wide">StarMeet</span>
              <span className="mu-caption tracking-widest">スターミート</span>
            </span>
          ) : (
            <>
              <span className="mu-heading font-bold tracking-widest">星遇</span>
              <span className="mu-caption font-bold">STARMEET</span>
            </>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function StageHeading({ title, description, close }: { title: string; description: string; close: string }) {
  return (
    <>
      <StarStage>
        <Dialog.Title className="mu-heading font-bold text-white">{title}</Dialog.Title>
        <Dialog.Description className="m-0 text-white/95">{description}</Dialog.Description>
      </StarStage>
      <Dialog.Close render={<Button className="absolute end-3 top-3 rounded-full bg-mu-surface" aria-label={close} icon={<XIcon />} />} />
    </>
  );
}
