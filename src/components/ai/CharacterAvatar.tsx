import type { ImgHTMLAttributes } from "react";

type CharacterAvatarProps = ImgHTMLAttributes<HTMLImageElement> & { character: "mimi" | "rishi" };

export function CharacterAvatar({ character, className, alt, ...props }: CharacterAvatarProps) {
  const isMimi = character === "mimi";
  return (
    <img
      src={isMimi ? "/images/mimi-avatar.svg" : "/images/rishi-avatar.svg"}
      alt={alt ?? (isMimi ? "Mimi, AI teacher" : "Rishi, DPP specialist")}
      className={className}
      loading="eager"
      decoding="async"
      {...props}
    />
  );
}
