import { useState } from "react";
import type { Me } from "../../../shared/types";

export default function Avatar({ user, size = 32 }: { user: Me; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initial = (user.name ?? user.email).trim().charAt(0).toUpperCase();
  const style = { width: size, height: size };

  if (user.picture_url && !broken) {
    return (
      <img
        src={user.picture_url}
        alt=""
        style={style}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full"
      />
    );
  }
  return (
    <span
      style={style}
      className="flex shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-700"
    >
      {initial}
    </span>
  );
}
