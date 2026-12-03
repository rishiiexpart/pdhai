import type { SVGProps } from "react";

type CharacterAvatarProps = SVGProps<SVGSVGElement> & { character: "mimi" | "rishi" };

export function CharacterAvatar({ character, ...props }: CharacterAvatarProps) {
  const mimi = character === "mimi";
  const hair = mimi ? "#3B245F" : "#3A2B24";
  const accent = mimi ? "#EC78B7" : "#4D9BE8";
  const shirt = mimi ? "#E98AB8" : "#5799D8";
  return (
    <svg viewBox="0 0 96 96" fill="none" role="img" aria-label={mimi ? "Mimi, AI teacher" : "Rishi, DPP specialist"} {...props}>
      <defs>
        <linearGradient id={mimi ? "mimiSkin" : "rishiSkin"} x1="25" y1="20" x2="70" y2="78" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE2C7"/><stop offset="1" stopColor="#EFB58F"/>
        </linearGradient>
        <linearGradient id={mimi ? "mimiHair" : "rishiHair"} x1="20" y1="8" x2="76" y2="65" gradientUnits="userSpaceOnUse">
          <stop stopColor={mimi ? "#63417D" : "#594137"}/><stop offset="1" stopColor={hair}/>
        </linearGradient>
      </defs>
      <circle cx="48" cy="48" r="46" fill={mimi ? "#FCE7F3" : "#E2F1FF"}/>
      <path d="M16 94c2-19 14-28 32-28s30 9 32 28" fill={shirt}/>
      <path d="M20 48c-3-23 8-39 28-39 21 0 31 16 28 39l-5 14H25z" fill={hair}/>
      <path d="M29 43c0-16 8-25 19-25s19 9 19 25v13c0 14-8 23-19 23S29 70 29 56z" fill={mimi ? "#F8CDAE" : "#F4C5A3"}/>
      <path d={mimi ? "M28 47C20 25 33 10 48 10c18 0 27 13 23 35-5-4-8-12-9-19-8 8-19 12-34 12z" : "M26 43C22 22 33 10 49 10c17 0 25 12 22 31-6-3-9-9-11-15-8 7-19 10-34 10z"} fill={hair}/>
      {mimi && <path d="M28 35c-8-8-9-18-3-25 7 8 12 10 18 10" fill={hair}/>}
      {!mimi && <path d="M28 30c4-13 15-19 28-16 7 2 12 7 14 14-13-5-27-4-42 2" fill={hair}/>}
      <path d="M37 53q4-4 8 0M52 53q4-4 8 0" stroke="#51352D" strokeWidth="2" strokeLinecap="round"/>
      <circle cx="42" cy="54" r="1.5" fill="#34231F"/><circle cx="57" cy="54" r="1.5" fill="#34231F"/>
      <path d="M45 65q3 3 7 0" stroke="#A94F58" strokeWidth="2" strokeLinecap="round"/>
      <ellipse cx="34" cy="62" rx="5" ry="2.5" fill="#F28B91" opacity=".42"/>
      <ellipse cx="63" cy="62" rx="5" ry="2.5" fill="#F28B91" opacity=".42"/>
      <g stroke="#26364A" strokeWidth="2.5" fill="none">
        <rect x="31" y="48" width="19" height="14" rx="6"/>
        <rect x="50" y="48" width="19" height="14" rx="6"/>
        <path d="M50 54h0M31 53l-5-2M69 53l5-2"/>
      </g>
      {mimi && <path d="M62 16l6-7 2 10 8 4-10 2-4 8-2-10-8-4z" fill={accent}/>}
      <path d="M36 80l12 8 12-8" fill="white" opacity=".9"/>
    </svg>
  );
}
