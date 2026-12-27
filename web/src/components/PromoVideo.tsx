import { useEffect, useRef, useState } from "react";
import video from "../../../promo/learning-plan-promo-voiced.mp4";
import poster from "../assets/promo-poster.jpg";

/** The promo video. Nothing but the poster is downloaded until it is played. */
export default function PromoVideo({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  // The play button goes away; keyboard users carry on in the player (focusable once it has controls).
  useEffect(() => {
    if (started) ref.current?.focus();
  }, [started]);

  return (
    <div className={`relative aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm ${className}`}>
      <video
        ref={ref}
        src={video}
        poster={poster}
        preload="none"
        playsInline
        controls={started}
        onPlay={() => setStarted(true)}
        className="h-full w-full"
        aria-label="Learning Plan promo video"
      />
      {!started && (
        <button
          type="button"
          onClick={() => {
            setStarted(true);
            // If it can't start, the player's own controls are there to try again.
            ref.current?.play().catch(() => undefined);
          }}
          className="group absolute inset-0 flex items-end justify-center pb-[5%]"
        >
          <span className="flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg transition-colors group-hover:bg-indigo-700">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
              <path d="M7 4v16l13-8z" />
            </svg>
            Watch the video
            <span className="font-normal text-indigo-200">46 sec</span>
          </span>
        </button>
      )}
    </div>
  );
}
