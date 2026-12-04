import type { ImgHTMLAttributes } from "react";

type CharacterAvatarProps = ImgHTMLAttributes<HTMLImageElement> & { character: "mimi" | "rishi" };

export function CharacterAvatar({ character, className, alt, ...props }: CharacterAvatarProps) {
  const isMimi = character === "mimi";
  return (
    <img
      src={isMimi ? "/images/mimi-avatar.jpg" : "/images/rishi-avatar.jpg"}
      alt={alt ?? (isMimi ? "Mimi, AI teacher" : "Rishi, DPP specialist")}
      className={[className, "block aspect-square overflow-hidden rounded-full object-cover object-center"].filter(Boolean).join(" ")}
      loading="eager"
      decoding="async"
      {...props}
    />
  );
}
