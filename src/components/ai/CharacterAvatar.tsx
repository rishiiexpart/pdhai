import type { ImgHTMLAttributes } from "react";

type CharacterAvatarProps = ImgHTMLAttributes<HTMLImageElement> & { character: "mimi" | "rishi" };

export function CharacterAvatar({ character, className, alt, ...props }: CharacterAvatarProps) {
  const isMimi = character === "mimi";
  return (
    <span
      data-character-avatar={character}
      className={[className, "relative block aspect-square overflow-hidden rounded-full"].filter(Boolean).join(" ")}
      style={{ isolation: "isolate" }}
    >
      <img
        src={isMimi ? "/images/mimi-avatar.jpg" : "/images/rishi-avatar.jpg"}
        alt={alt ?? (isMimi ? "Mimi, AI teacher" : "Rishi, DPP specialist")}
        className="absolute inset-0 block h-full w-full max-w-none rounded-full object-cover object-top"
        style={isMimi ? undefined : { transform: "scale(1.24)", transformOrigin: "top center" }}
        loading="eager"
        decoding="async"
        {...props}
      />
    </span>
  );
}
